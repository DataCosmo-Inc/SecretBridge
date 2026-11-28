import type { GenerativeModel } from 'firebase/ai';
import { runCloudInference } from '../ai/cloud';
import type { Phase0InferenceResult } from '../ai/types';
import { computeSha256Hex, scanOutboundForKnownSecrets } from '../domain/policy';
import type {
  ApprovedPayload,
  LeakageFinding,
  ReplacementMap,
  SanitizedDraft,
} from '../domain/types';

export type GatewayErrorCode =
  | 'SEMANTIC_ANALYSIS_REQUIRED'
  | 'UNRESOLVED_PROPOSALS_PENDING'
  | 'APPROVAL_REQUIRED'
  | 'APPROVAL_ALREADY_USED'
  | 'STALE_APPROVAL_REVISION'
  | 'PAYLOAD_MISMATCH'
  | 'DIGEST_MISMATCH'
  | 'EMPTY_PAYLOAD'
  | 'KNOWN_SECRET_LEAK_DETECTED'
  | 'DOUBLE_SEND_BLOCKED'
  | 'TRANSPORT_ABORTED'
  | 'LATE_RESULT_DISCARDED';

export class CloudGatewayError extends Error {
  readonly code: GatewayErrorCode;
  readonly findings?: LeakageFinding[];

  constructor(code: GatewayErrorCode, message: string, findings?: LeakageFinding[]) {
    super(message);
    this.name = 'CloudGatewayError';
    this.code = code;
    this.findings = findings;
  }
}

export interface CreateApprovalParams {
  draft: SanitizedDraft;
  semanticAnalysisOk: boolean;
  pendingUnresolvedCount: number;
  replacementMap: ReplacementMap;
  extraProtectedTerms?: readonly string[];
}

/**
 * Creates an immutable, digest-bound Approval Snapshot for the exact logical prompt.
 * Fails closed if semantic analysis has not succeeded, unresolved AI proposals remain,
 * payload is empty, or known sensitive values are still present in the outbound prompt.
 */
export async function createApprovalSnapshot(
  params: CreateApprovalParams,
): Promise<ApprovedPayload> {
  if (!params.semanticAnalysisOk) {
    throw new CloudGatewayError(
      'SEMANTIC_ANALYSIS_REQUIRED',
      'Local Semantic Firewall analysis must succeed before approving a cloud payload.',
    );
  }

  if (params.pendingUnresolvedCount > 0) {
    throw new CloudGatewayError(
      'UNRESOLVED_PROPOSALS_PENDING',
      `${params.pendingUnresolvedCount} unresolved AI detection proposal(s) require manual review before cloud approval.`,
    );
  }

  if (!params.draft.sanitizedText.trim() || !params.draft.logicalPrompt.trim()) {
    throw new CloudGatewayError('EMPTY_PAYLOAD', 'Sanitized cloud payload must not be empty.');
  }

  const findings = scanOutboundForKnownSecrets(
    params.draft.logicalPrompt,
    params.replacementMap,
    params.extraProtectedTerms,
  );
  if (!Array.isArray(findings) || findings.length > 0) {
    const safeFindings = Array.isArray(findings) ? findings : [];
    throw new CloudGatewayError(
      'KNOWN_SECRET_LEAK_DETECTED',
      `Blocked approval: ${safeFindings.length || 'inspection failure'} known/structured sensitive value issue(s) detected in outbound logical prompt.`,
      safeFindings,
    );
  }

  const approvalDigest = await computeSha256Hex(params.draft.logicalPrompt);
  return {
    logicalPrompt: params.draft.logicalPrompt,
    revision: params.draft.revision,
    approvalDigest,
    approvedAt: new Date().toISOString(),
    consumed: false,
  };
}

export interface SendApprovedParams {
  draft: SanitizedDraft;
  approval: ApprovedPayload | null;
  replacementMap: ReplacementMap;
  extraProtectedTerms?: readonly string[];
  semanticAnalysisOk: boolean;
  pendingUnresolvedCount: number;
  cloudModel: Pick<GenerativeModel, 'generateContent'>;
  signal?: AbortSignal;
}

/**
 * Fail-Closed Cloud Gateway (S1/S3).
 * Sole authorized caller of `src/ai/cloud.ts`. Enforces:
 * - Single-use approval & double-send lock
 * - Immutable payload + revision + SHA-256 digest binding
 * - Zero pending unresolved AI proposals
 * - Pre-send exact & normalized known-secret leakage check
 * - Monotonic sessionEpoch guard discarding late results after Clear Session or cancel
 */
export class CloudGateway {
  private inFlight = false;
  private sessionEpoch = 0;

  isInFlight(): boolean {
    return this.inFlight;
  }

  getSessionEpoch(): number {
    return this.sessionEpoch;
  }

  /**
   * Invalidates any in-flight cloud request (e.g. on Clear Session or user reset).
   * Any late response from a prior epoch is strictly discarded.
   */
  invalidateSession(): void {
    this.sessionEpoch += 1;
  }

  async sendApproved(params: SendApprovedParams): Promise<Phase0InferenceResult> {
    if (this.inFlight) {
      throw new CloudGatewayError(
        'DOUBLE_SEND_BLOCKED',
        'A cloud request is already in flight. Double-send is blocked.',
      );
    }

    // Lock synchronously before ANY await (eliminates double-click TOCTOU during SHA-256 hashing)
    this.inFlight = true;
    const capturedEpoch = this.sessionEpoch;

    try {
      if (!params.semanticAnalysisOk) {
        throw new CloudGatewayError(
          'SEMANTIC_ANALYSIS_REQUIRED',
          'Local Semantic Firewall analysis must succeed before sending to cloud.',
        );
      }

      if (params.pendingUnresolvedCount > 0) {
        throw new CloudGatewayError(
          'UNRESOLVED_PROPOSALS_PENDING',
          `Cloud send blocked: ${params.pendingUnresolvedCount} unresolved AI proposal(s) must be manually resolved or dismissed first.`,
        );
      }

      if (!params.approval) {
        throw new CloudGatewayError(
          'APPROVAL_REQUIRED',
          'Explicit user approval snapshot is required before sending to cloud.',
        );
      }

      if (params.approval.consumed) {
        throw new CloudGatewayError(
          'APPROVAL_ALREADY_USED',
          'This approval snapshot has already been consumed. Create a fresh approval to send again.',
        );
      }

      if (params.approval.revision !== params.draft.revision) {
        throw new CloudGatewayError(
          'STALE_APPROVAL_REVISION',
          'Sanitized draft was edited after approval. Review and approve the updated payload.',
        );
      }

      if (params.draft.logicalPrompt !== params.approval.logicalPrompt) {
        throw new CloudGatewayError(
          'PAYLOAD_MISMATCH',
          'Outbound logical prompt does not match approved snapshot verbatim.',
        );
      }

      if (!params.draft.sanitizedText.trim() || !params.approval.logicalPrompt.trim()) {
        throw new CloudGatewayError('EMPTY_PAYLOAD', 'Approved cloud payload must not be empty.');
      }

      // Snapshot immutable primitive fields synchronously BEFORE any await to eliminate
      // async TOCTOU mutation between digest/leakage validation and actual dispatch.
      const approvedPrompt = params.approval.logicalPrompt;
      const approvedRevision = params.approval.revision;
      const approvedDigest = params.approval.approvalDigest;

      const recomputedDigest = await computeSha256Hex(approvedPrompt);
      if (recomputedDigest !== approvedDigest) {
        throw new CloudGatewayError(
          'DIGEST_MISMATCH',
          'Approved payload SHA-256 digest mismatch. Re-approve before sending.',
        );
      }

      // Re-verify draft and approval were NOT mutated while async SHA-256 hashing was suspended
      if (params.draft.revision !== approvedRevision) {
        throw new CloudGatewayError(
          'STALE_APPROVAL_REVISION',
          'Sanitized draft revision changed during async validation. Re-approve before sending.',
        );
      }

      if (
        params.draft.logicalPrompt !== approvedPrompt ||
        params.approval.logicalPrompt !== approvedPrompt
      ) {
        throw new CloudGatewayError(
          'PAYLOAD_MISMATCH',
          'Outbound logical prompt changed during async validation. Re-approve before sending.',
        );
      }

      const findings = scanOutboundForKnownSecrets(
        approvedPrompt,
        params.replacementMap,
        params.extraProtectedTerms,
      );
      if (!Array.isArray(findings) || findings.length > 0) {
        const safeFindings = Array.isArray(findings) ? findings : [];
        throw new CloudGatewayError(
          'KNOWN_SECRET_LEAK_DETECTED',
          `Cloud transmission blocked: ${safeFindings.length || 'inspection failure'} known/structured sensitive value issue(s) detected in outbound logical prompt.`,
          safeFindings,
        );
      }

      if (params.signal?.aborted) {
        throw new CloudGatewayError(
          'TRANSPORT_ABORTED',
          'Cloud request was aborted prior to dispatch.',
        );
      }

      if (this.sessionEpoch !== capturedEpoch) {
        throw new CloudGatewayError(
          'LATE_RESULT_DISCARDED',
          'Session was cleared before cloud dispatch; request discarded.',
        );
      }

      // Single-use approval mark before awaiting network call; dispatch immutable approvedPrompt
      params.approval.consumed = true;

      const result = await runCloudInference(
        params.cloudModel,
        approvedPrompt,
        true,
        { signal: params.signal },
      );

      if (params.signal?.aborted) {
        throw new CloudGatewayError(
          'TRANSPORT_ABORTED',
          'Cloud request was aborted; late response discarded.',
        );
      }

      if (this.sessionEpoch !== capturedEpoch) {
        throw new CloudGatewayError(
          'LATE_RESULT_DISCARDED',
          'Session was cleared or reset while cloud request was in flight; late response discarded.',
        );
      }

      return result;
    } catch (error) {
      if (error instanceof CloudGatewayError) {
        throw error;
      }
      if (params.signal?.aborted) {
        throw new CloudGatewayError(
          'TRANSPORT_ABORTED',
          'Cloud request cancelled (transport abort).',
        );
      }
      if (this.sessionEpoch !== capturedEpoch) {
        throw new CloudGatewayError(
          'LATE_RESULT_DISCARDED',
          'Session was cleared while cloud request was in flight; late error discarded.',
        );
      }
      throw error;
    } finally {
      this.inFlight = false;
    }
  }
}
