import type { NormalizedInferenceSource, Phase0InferenceMode } from '../ai/types';
import type {
  CancellationKind,
  InferenceReceipt,
  ReceiptCounts,
  ReceiptStatus,
  ReceiptVerificationChecks,
  SemanticMethodId,
} from './types';

export const RECEIPT_SCHEMA_VERSION = '2.0' as const;

export const DEFAULT_NOT_VERIFIABLE_BOUNDARIES: readonly string[] = [
  'Unseen PII or contextual re-identification risks not flagged by local AI, deterministic rules, or human review.',
  'Integrity of the operating system, browser binaries, or installed third-party browser extensions.',
  'Server-side retention, logging, or internal handling by the cloud inference provider after approved text is sent.',
  'Wire-level outbound HTTP traffic verification (requires independent DevTools Network inspection outside the app).',
  'Production App Check enforcement attestation on a public origin (requires Firebase Console APIs tab & separate-profile G4 check).',
];

export interface BuildReceiptParams {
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
}

/**
 * Privacy Evidence Engine (Schema v2.0 — TASK 02 & TASK 03).
 * - Uses explicit 4-state verification statuses (`PASS` | `FAIL` | `NOT_EXECUTED` | `NOT_APPLICABLE`)
 *   so unexecuted or inapplicable checks (e.g. cloud pre-send check during Local-Only) are NEVER recorded as PASS.
 * - Tracks unified counts separating raw AI proposals, source occurrences, unique protected values,
 *   unique session tokens, and cloud token restorations.
 * - Strictly excludes raw input, replacement maps, normalized leak-check terms, restored responses, and credentials.
 */
export function buildPrivacyReceipt(params: BuildReceiptParams): InferenceReceipt {
  return {
    schemaVersion: RECEIPT_SCHEMA_VERSION,
    verifiedByApp: {
      requestedMode: params.requestedMode,
      actualSource: params.actualSource,
      rawInferenceSource: params.rawInferenceSource,
      status: params.status,
      cancellationKind: params.cancellationKind,
      semanticMethodUsed: params.semanticMethodUsed,
      elapsedMs: params.elapsedMs,
      firstChunkMs: params.firstChunkMs,
      approvedDigest: params.approvedDigest,
      checks: { ...params.checks },
      unresolvedProposalsAtSend: params.unresolvedProposalsAtSend,
      counts: { ...params.counts },
      completedAt: new Date().toISOString(),
    },
    notVerifiableByApp: [...DEFAULT_NOT_VERIFIABLE_BOUNDARIES],
  };
}

/**
 * Invariant helper verifying serialized receipt contains none of the forbidden raw/normalized strings.
 */
export function assertReceiptContainsNoSecrets(
  receipt: InferenceReceipt,
  forbiddenValues: readonly string[],
): { clean: boolean; leakedCount: number } {
  const serialized = JSON.stringify(receipt);
  let leakedCount = 0;
  for (const val of forbiddenValues) {
    if (val && val.trim().length > 0 && serialized.includes(val)) {
      leakedCount += 1;
    }
  }
  return { clean: leakedCount === 0, leakedCount };
}
