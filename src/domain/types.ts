import type { NormalizedInferenceSource, Phase0InferenceMode } from '../ai/types';

export type SensitiveKind = 'email' | 'phone' | 'amount' | 'identifier' | 'sensitive';

export type CandidateSource = 'ai' | 'rule' | 'user';

export interface SpanCandidate {
  start: number;
  end: number;
  text: string;
  kind: SensitiveKind;
  source: CandidateSource;
}

export interface MergedSpan {
  id: string;
  start: number;
  end: number;
  text: string;
  kind: SensitiveKind;
  sources: CandidateSource[];
}

export type UnresolvedProposalReason =
  | 'not-found'
  | 'case-or-nfkc-mismatch'
  | 'partial-overlap'
  | 'invalid-length'
  | 'overly-broad';

export type UnresolvedProposalStatus = 'pending' | 'resolved-manual' | 'dismissed';

export interface UnresolvedProposal {
  id: string;
  proposedText: string;
  reason: UnresolvedProposalReason;
  suggestedMatch?: string;
  status: UnresolvedProposalStatus;
}

export interface PreMergeSensitiveTerm {
  readonly text: string;
  readonly kind: SensitiveKind | 'manual';
  readonly source: CandidateSource;
}

export interface ReplacementMap {
  readonly prefix: string;
  readonly tokenToOriginal: ReadonlyMap<string, string>;
  readonly originalToToken: ReadonlyMap<string, string>;
  readonly protectedTerms: readonly string[];
  /**
   * Pre-merge verified AI, deterministic rule, and manual candidate terms preserved
   * strictly in memory for S3 leakage inspection (never used for local restoration
   * and never serialized into receipts, logs, cloud requests, or storage).
   */
  readonly preMergeTerms?: readonly PreMergeSensitiveTerm[];
}

export interface SanitizedDraft {
  readonly sanitizedText: string;
  readonly logicalPrompt: string;
  readonly revision: number;
  readonly maskedTokens: readonly string[];
}

export interface ApprovedPayload {
  readonly logicalPrompt: string;
  readonly revision: number;
  readonly approvalDigest: string;
  readonly approvedAt: string;
  consumed: boolean;
}

export type CancellationKind = 'NONE' | 'TRANSPORT_ABORTED' | 'APP_DISCARDED';

export type SemanticMethodId = 'PATTERN_D_STAGE2' | 'PATTERN_B_STAGE2_LOCAL_RETRY' | 'NONE';

export interface LeakageFinding {
  kind: 'exact' | 'normalized' | 'digits' | 'rule-rescan' | 'inspection-error';
  tokenRef: string;
  category: SensitiveKind | 'manual' | 'system';
  message: string;
}

export interface RestorationAnomaly {
  type: 'unknown-placeholder' | 'missing-placeholder';
  token: string;
  message: string;
}

export interface RestorationResult {
  restoredText: string;
  restoredTokenCount: number;
  anomalies: RestorationAnomaly[];
}

export type ReceiptStatus =
  | 'SUCCESS'
  | 'BLOCKED'
  | 'ERROR'
  | 'TRANSPORT_ABORTED'
  | 'APP_DISCARDED'
  | 'TIMEOUT';

/**
 * Explicit 4-state verification model (TASK 02).
 * Prevents unexecuted or inapplicable checks (e.g. pre-send cloud check during Local-Only)
 * from ever being recorded as PASS or true.
 */
export type VerificationCheckStatus = 'PASS' | 'FAIL' | 'NOT_EXECUTED' | 'NOT_APPLICABLE';

export interface ReceiptVerificationChecks {
  readonly localSemanticAnalysis: VerificationCheckStatus;
  readonly preSendLeakageCheck: VerificationCheckStatus;
  readonly humanApprovalBinding: VerificationCheckStatus;
  readonly cloudInference: VerificationCheckStatus;
  readonly localRestoration: VerificationCheckStatus;
}

/**
 * Unified detection, protection, and restoration counts (TASK 03).
 * Explicitly distinguishes raw AI proposals, source occurrences, unique protected values,
 * unique tokens generated, and cloud-response restoration replacements.
 */
export interface ReceiptCounts {
  readonly aiProposalsReturned: number;
  readonly aiVerifiedOccurrences: number;
  readonly ruleMatchedOccurrences: number;
  readonly userManualTerms: number;
  readonly detectedOccurrences: number;
  readonly uniqueProtectedValues: number;
  readonly maskedTokensGenerated: number;
  readonly restoredTokens: number;
  readonly unknownPlaceholders: number;
  readonly missingPlaceholders: number;
}

export interface InferenceReceipt {
  readonly schemaVersion: '2.0';
  verifiedByApp: {
    requestedMode: Phase0InferenceMode;
    actualSource: NormalizedInferenceSource;
    rawInferenceSource: string | undefined;
    status: ReceiptStatus;
    cancellationKind: CancellationKind;
    semanticMethodUsed: SemanticMethodId;
    elapsedMs: number;
    firstChunkMs: number | null;
    approvedDigest: string | null;
    checks: ReceiptVerificationChecks;
    unresolvedProposalsAtSend: number;
    counts: ReceiptCounts;
    completedAt: string;
  };
  notVerifiableByApp: readonly string[];
}
