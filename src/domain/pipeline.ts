import type { GenerativeModel } from 'firebase/ai';
import {
  OnDeviceExecutionGuard,
  runOnDeviceInferenceStream,
} from '../ai/device';
import type { NormalizedInferenceSource } from '../ai/types';
import { detectRuleCandidates, detectUserManualCandidates } from './detection';
import { buildLogicalCloudPrompt } from './policy';
import { tokenizeSpans, type TokenizeOptions } from './sanitize';
import { buildSemanticStage2Prompt, parseSemanticStage2Output } from './semantic';
import { mergeSpansDeterministically, verifyAiProposals } from './spans';
import type {
  MergedSpan,
  ReplacementMap,
  SanitizedDraft,
  SemanticMethodId,
  SpanCandidate,
  UnresolvedProposal,
} from './types';

export interface LocalAnalysisSuccess {
  ok: true;
  semanticMethodUsed: SemanticMethodId;
  actualSource: NormalizedInferenceSource;
  rawInferenceSource: string | undefined;
  elapsedMs: number;
  firstChunkMs: number | null;
  emptyItemsWarning: boolean;
  strippedFence: boolean;
  aiProposalCount: number;
  ruleMatchCount: number;
  aiCandidates: SpanCandidate[];
  ruleCandidates: SpanCandidate[];
  userCandidates: SpanCandidate[];
  missingManualTerms: string[];
  unresolvedProposals: UnresolvedProposal[];
  mergedSpans: MergedSpan[];
  replacementMap: ReplacementMap;
  draft: SanitizedDraft;
}

export interface LocalAnalysisFailure {
  ok: false;
  semanticMethodUsed: SemanticMethodId;
  actualSource: NormalizedInferenceSource | 'ERROR';
  rawInferenceSource: string | undefined;
  elapsedMs: number;
  firstChunkMs: number | null;
  errorCode: string;
  errorMessage: string;
}

export type LocalAnalysisResult = LocalAnalysisSuccess | LocalAnalysisFailure;

export interface RunLocalAnalysisParams {
  rawInput: string;
  manualTerms: readonly string[];
  method: 'PATTERN_D_STAGE2' | 'PATTERN_B_STAGE2_LOCAL_RETRY';
  model: Pick<GenerativeModel, 'generateContentStream'>;
  guard: OnDeviceExecutionGuard;
  signal?: AbortSignal;
  timeoutMs?: number;
  initMs?: number | null;
  revision?: number;
  tokenizeOptions?: TokenizeOptions;
  onChunk?: (accumulatedText: string, chunkCount: number, firstChunkMs: number) => void;
}

/**
 * Executes the local Semantic Firewall (Pattern D Stage 2 primary; Pattern B local-only retry).
 * Strictly ONLY_ON_DEVICE — never falls back to cloud.
 * Fails closed on invalid JSON, timeout, cancel, session contention, or SDK error.
 */
export async function runLocalSemanticAnalysis(
  params: RunLocalAnalysisParams,
): Promise<LocalAnalysisResult> {
  const rawInput = params.rawInput;
  if (!rawInput.trim()) {
    return {
      ok: false,
      semanticMethodUsed: params.method,
      actualSource: 'ERROR',
      rawInferenceSource: undefined,
      elapsedMs: 0,
      firstChunkMs: null,
      errorCode: 'EMPTY_INPUT',
      errorMessage: 'Private input must not be empty.',
    };
  }

  const prompt = buildSemanticStage2Prompt(rawInput);
  const startedAt = performance.now();

  try {
    const inference = await runOnDeviceInferenceStream(params.model, prompt, {
      signal: params.signal,
      timeoutMs: params.timeoutMs,
      initMs: params.initMs,
      guard: params.guard,
      onChunk: params.onChunk,
    });

    const parsed = parseSemanticStage2Output(inference.text, {
      allowFenceStrip: params.method === 'PATTERN_B_STAGE2_LOCAL_RETRY',
    });

    if (!parsed.ok) {
      return {
        ok: false,
        semanticMethodUsed: params.method,
        actualSource: inference.actualSource,
        rawInferenceSource: inference.rawInferenceSource,
        elapsedMs: inference.elapsedMs,
        firstChunkMs: inference.firstChunkMs ?? null,
        errorCode: 'INVALID_SEMANTIC_JSON',
        errorMessage: `${parsed.error} Cloud workflow remains blocked (fail-closed).`,
      };
    }

    const ruleCandidates = detectRuleCandidates(rawInput);
    const { verifiedCandidates: aiCandidates, unresolvedProposals } = verifyAiProposals(
      rawInput,
      parsed.items,
      ruleCandidates,
    );
    const { candidates: userCandidates, missingTerms: missingManualTerms } =
      detectUserManualCandidates(rawInput, params.manualTerms);

    const allPreMergeCandidates = [...ruleCandidates, ...aiCandidates, ...userCandidates];
    const mergedSpans = mergeSpansDeterministically(allPreMergeCandidates, rawInput);

    const tokenized = tokenizeSpans(rawInput, mergedSpans, {
      ...params.tokenizeOptions,
      extraProtectedTerms: params.manualTerms,
      preMergeCandidates: allPreMergeCandidates,
    });

    const draft: SanitizedDraft = {
      sanitizedText: tokenized.sanitizedText,
      logicalPrompt: buildLogicalCloudPrompt(tokenized.sanitizedText),
      revision: params.revision ?? 1,
      maskedTokens: tokenized.maskedTokens,
    };

    return {
      ok: true,
      semanticMethodUsed: params.method,
      actualSource: inference.actualSource,
      rawInferenceSource: inference.rawInferenceSource,
      elapsedMs: inference.elapsedMs,
      firstChunkMs: inference.firstChunkMs ?? null,
      emptyItemsWarning: parsed.emptyItemsWarning,
      strippedFence: parsed.strippedFence,
      aiProposalCount: parsed.items.length,
      ruleMatchCount: ruleCandidates.length,
      aiCandidates,
      ruleCandidates,
      userCandidates,
      missingManualTerms,
      unresolvedProposals,
      mergedSpans,
      replacementMap: tokenized.replacementMap,
      draft,
    };
  } catch (error) {
    const elapsedMs = Math.round(performance.now() - startedAt);
    const maybeCode =
      error instanceof Error ? (error as { code?: unknown }).code : undefined;
    const code = typeof maybeCode === 'string' ? maybeCode : 'ON_DEVICE_ERROR';
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      semanticMethodUsed: params.method,
      actualSource: 'ERROR',
      rawInferenceSource: undefined,
      elapsedMs,
      firstChunkMs: null,
      errorCode: code,
      errorMessage: message,
    };
  }
}

export interface RebuildDraftParams {
  rawInput: string;
  aiCandidates: readonly SpanCandidate[];
  manualTerms: readonly string[];
  nextRevision: number;
  tokenizeOptions?: TokenizeOptions;
}

/**
 * Deterministically re-merges and re-tokenizes when the user adds/removes manual protection
 * terms or resolves an AI suggestion — always increments draft revision (invalidating approval).
 */
export function rebuildSanitizedDraft(params: RebuildDraftParams): {
  ruleCandidates: SpanCandidate[];
  userCandidates: SpanCandidate[];
  missingManualTerms: string[];
  mergedSpans: MergedSpan[];
  replacementMap: ReplacementMap;
  draft: SanitizedDraft;
} {
  const ruleCandidates = detectRuleCandidates(params.rawInput);
  const { candidates: userCandidates, missingTerms: missingManualTerms } =
    detectUserManualCandidates(params.rawInput, params.manualTerms);

  const allPreMergeCandidates = [...ruleCandidates, ...params.aiCandidates, ...userCandidates];
  const mergedSpans = mergeSpansDeterministically(allPreMergeCandidates, params.rawInput);

  const tokenized = tokenizeSpans(params.rawInput, mergedSpans, {
    ...params.tokenizeOptions,
    extraProtectedTerms: params.manualTerms,
    preMergeCandidates: allPreMergeCandidates,
  });

  const draft: SanitizedDraft = {
    sanitizedText: tokenized.sanitizedText,
    logicalPrompt: buildLogicalCloudPrompt(tokenized.sanitizedText),
    revision: params.nextRevision,
    maskedTokens: tokenized.maskedTokens,
  };

  return {
    ruleCandidates,
    userCandidates,
    missingManualTerms,
    mergedSpans,
    replacementMap: tokenized.replacementMap,
    draft,
  };
}
