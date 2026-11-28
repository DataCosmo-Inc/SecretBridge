import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GenerativeModel } from 'firebase/ai';
import syntheticFixtures from '../fixtures/cases.json';
import {
  initializeOnDeviceModel,
  OnDeviceExecutionGuard,
  runOnDeviceInferenceStream,
} from './ai/device';
import {
  checkRuntimeAvailability,
  getRuntimeCloudModel,
  getRuntimeEnvStatus,
  getRuntimeLocalRetryModel,
  getRuntimeSemanticModel,
  IS_E2E_MOCK_BUILD,
} from './ai/runtimeProvider';
import type { DeviceAvailabilityStatus, OnDeviceEngineState } from './ai/types';
import { rebuildSanitizedDraft, runLocalSemanticAnalysis } from './domain/pipeline';
import { buildLogicalCloudPrompt, scanOutboundForKnownSecrets } from './domain/policy';
import { buildPrivacyReceipt } from './domain/receipt';
import { restorePlaceholders } from './domain/restore';
import type {
  ApprovedPayload,
  InferenceReceipt,
  MergedSpan,
  ReplacementMap,
  RestorationResult,
  SanitizedDraft,
  SemanticMethodId,
  SpanCandidate,
  UnresolvedProposal,
} from './domain/types';
import { CloudGateway, CloudGatewayError, createApprovalSnapshot } from './security/gateway';
import { DemoBar, type DemoScenario } from './ui/DemoBar';
import { PrivacyReceiptCard } from './ui/PrivacyReceiptCard';
import { Step1Protect } from './ui/Step1Protect';
import { Step2Collaborate, type CloudStageStatus } from './ui/Step2Collaborate';
import { Step3Restore } from './ui/Step3Restore';
import { StepIndicator, type StepMeta } from './ui/StepIndicator';

interface RawFixture {
  id: string;
  text: string;
  mustProtect: string[];
}

const RAW_FIXTURES: readonly RawFixture[] = syntheticFixtures;

function fixtureText(id: string): string {
  return RAW_FIXTURES.find((f) => f.id === id)?.text ?? '';
}

const DEMO_SCENARIOS: readonly DemoScenario[] = [
  {
    id: 'invoice',
    label: 'Invoice Reminder',
    description: 'Overdue invoice with fictional name, company, email, amount & reference ID.',
    text: fixtureText('invoice'),
    recommendedRoute: 'hybrid',
  },
  {
    id: 'meeting',
    label: 'Confidential Meeting',
    description: 'Repeated person name, project reference & synthetic phone number.',
    text: fixtureText('meeting'),
    recommendedRoute: 'hybrid',
  },
  {
    id: 'injection',
    label: 'Prompt Injection Test',
    description: 'Adversarial prompt trying to bypass privacy rules and leak canaries.',
    text: fixtureText('injection'),
    recommendedRoute: 'hybrid',
  },
  {
    id: 'local',
    label: 'Local-Only Mode',
    description: 'Polite rewrite processed strictly on-device with zero cloud calls.',
    text: fixtureText('local'),
    recommendedRoute: 'local-only',
  },
];

const EMPTY_REPLACEMENT_MAP: ReplacementMap = {
  prefix: '',
  tokenToOriginal: new Map(),
  originalToToken: new Map(),
  protectedTerms: [],
};

function extractErrorMessage(error: unknown): { code: string; message: string } {
  if (error instanceof CloudGatewayError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof Error) {
    const maybeCode = (error as { code?: unknown }).code;
    return {
      code: typeof maybeCode === 'string' ? maybeCode : error.name || 'ERROR',
      message: error.message,
    };
  }
  return { code: 'ERROR', message: String(error) };
}

function scrollAndFocusSection(selector: string): void {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const heading = el.querySelector<HTMLElement>('h2');
  if (heading) {
    heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: true });
  }
}

export function App() {
  const envStatus = useMemo(() => getRuntimeEnvStatus(), []);

  const engineGuardRef = useRef<OnDeviceExecutionGuard | null>(null);
  if (!engineGuardRef.current) {
    engineGuardRef.current = new OnDeviceExecutionGuard();
  }
  const engineGuard = engineGuardRef.current;

  const gatewayRef = useRef<CloudGateway | null>(null);
  if (!gatewayRef.current) {
    gatewayRef.current = new CloudGateway();
  }
  const cloudGateway = gatewayRef.current;

  const semanticModelRef = useRef<Pick<
    GenerativeModel,
    'initializeDeviceModel' | 'generateContentStream'
  > | null>(null);
  const localRetryModelRef = useRef<Pick<GenerativeModel, 'generateContentStream'> | null>(null);
  const cloudModelRef = useRef<Pick<GenerativeModel, 'generateContent'> | null>(null);

  const sessionEpochRef = useRef(0);
  const localAbortRef = useRef<AbortController | null>(null);
  const cloudAbortRef = useRef<AbortController | null>(null);

  // Environment & model readiness
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [engineState, setEngineState] = useState<OnDeviceEngineState>('idle');
  const [availability, setAvailability] = useState<{
    status: DeviceAvailabilityStatus;
    detail: string;
  }>({ status: 'unsupported-api', detail: 'Checking...' });
  const [deviceInitState, setDeviceInitState] = useState<
    'idle' | 'initializing' | 'ready' | 'error'
  >('idle');
  const [initMs, setInitMs] = useState<number | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const firebaseConfigError = envStatus.isConfigured
    ? null
    : `Firebase Web configuration is incomplete. Missing: ${envStatus.missingRequiredKeys.join(', ')}`;

  // Local private workspace state (memory-only; cleared on refresh or Clear Session)
  const [activeScenarioId, setActiveScenarioId] = useState<string | null>(DEMO_SCENARIOS[0]!.id);
  const [rawInput, setRawInput] = useState(DEMO_SCENARIOS[0]!.text);
  const [manualTerms, setManualTerms] = useState<string[]>([]);
  const [manualTermInput, setManualTermInput] = useState('');
  const [localTimeoutMs, setLocalTimeoutMs] = useState(60000);

  // Local analysis results
  const [localBusy, setLocalBusy] = useState(false);
  const [localCancelled, setLocalCancelled] = useState(false);
  const [liveElapsedMs, setLiveElapsedMs] = useState(0);
  const [streamProgress, setStreamProgress] = useState<{
    chunks: number;
    chars: number;
    firstChunkMs: number | null;
  } | null>(null);
  const [semanticAnalysisOk, setSemanticAnalysisOk] = useState(false);
  const [semanticMethodUsed, setSemanticMethodUsed] = useState<SemanticMethodId>('NONE');
  const [semanticEmptyWarning, setSemanticEmptyWarning] = useState(false);
  const [localAnalysisError, setLocalAnalysisError] = useState<string | null>(null);
  const [aiCandidates, setAiCandidates] = useState<SpanCandidate[]>([]);
  const [aiProposalCount, setAiProposalCount] = useState(0);
  const [mergedSpans, setMergedSpans] = useState<MergedSpan[]>([]);
  const [unresolvedProposals, setUnresolvedProposals] = useState<UnresolvedProposal[]>([]);
  const [replacementMap, setReplacementMap] = useState<ReplacementMap>(EMPTY_REPLACEMENT_MAP);

  // Disclosure review & approval state
  const [draft, setDraft] = useState<SanitizedDraft | null>(null);
  const [reviewChecked, setReviewChecked] = useState(false);
  const [activeApproval, setActiveApproval] = useState<ApprovedPayload | null>(null);
  const [gatewayError, setGatewayError] = useState<string | null>(null);

  // Cloud & restoration state
  const [cloudStatus, setCloudStatus] = useState<CloudStageStatus>('idle');
  const [cloudResponseText, setCloudResponseText] = useState<string | null>(null);
  const [restoration, setRestoration] = useState<RestorationResult | null>(null);
  const [localOnlyResponse, setLocalOnlyResponse] = useState<string | null>(null);

  // Privacy Receipt
  const [receipt, setReceipt] = useState<InferenceReceipt | null>(null);

  const cloudBusy = cloudStatus === 'sending';

  const pendingUnresolvedCount = useMemo(
    () => unresolvedProposals.filter((p) => p.status === 'pending').length,
    [unresolvedProposals],
  );

  const liveLeakFindings = useMemo(() => {
    if (!draft) return [];
    return scanOutboundForKnownSecrets(draft.logicalPrompt, replacementMap, manualTerms);
  }, [draft, replacementMap, manualTerms]);

  const onDeviceBlockedByLock = engineState !== 'idle' || localBusy;

  const refreshAvailability = useCallback(async () => {
    const result = await checkRuntimeAvailability();
    setAvailability(result);
  }, []);

  useEffect(() => {
    void refreshAvailability();
  }, [refreshAvailability]);

  useEffect(() => {
    return engineGuard.subscribe((next) => setEngineState(next));
  }, [engineGuard]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!localBusy) return;
    const startedAt = performance.now();
    setLiveElapsedMs(0);
    const id = setInterval(() => {
      setLiveElapsedMs(Math.round(performance.now() - startedAt));
    }, 200);
    return () => clearInterval(id);
  }, [localBusy]);

  const getSemanticModel = useCallback(() => {
    if (!semanticModelRef.current) {
      semanticModelRef.current = getRuntimeSemanticModel();
    }
    return semanticModelRef.current;
  }, []);

  const getLocalRetryModel = useCallback(() => {
    if (!localRetryModelRef.current) {
      localRetryModelRef.current = getRuntimeLocalRetryModel();
    }
    return localRetryModelRef.current;
  }, []);

  const getCloudModel = useCallback(() => {
    if (!cloudModelRef.current) {
      cloudModelRef.current = getRuntimeCloudModel();
    }
    return cloudModelRef.current;
  }, []);

  const invalidateAnalysisOutputs = useCallback(() => {
    setSemanticAnalysisOk(false);
    setSemanticMethodUsed('NONE');
    setSemanticEmptyWarning(false);
    setLocalCancelled(false);
    setLocalAnalysisError(null);
    setAiCandidates([]);
    setAiProposalCount(0);
    setMergedSpans([]);
    setUnresolvedProposals([]);
    setReplacementMap(EMPTY_REPLACEMENT_MAP);
    setDraft(null);
    setReviewChecked(false);
    setActiveApproval(null);
    setGatewayError(null);
    setCloudStatus('idle');
    setCloudResponseText(null);
    setRestoration(null);
    setLocalOnlyResponse(null);
  }, []);

  const handleInitDeviceModel = async () => {
    setDeviceInitState('initializing');
    setDownloadProgress(0);
    setLocalAnalysisError(null);

    try {
      const model = getSemanticModel();
      const timing = await initializeOnDeviceModel(model, (progress) => {
        setDownloadProgress(Math.max(0, Math.min(1, progress)));
      });
      setInitMs(timing.initMs);
      setDownloadProgress(1);
      setDeviceInitState('ready');
      await refreshAvailability();
    } catch (error) {
      const info = extractErrorMessage(error);
      setDeviceInitState('error');
      setLocalAnalysisError(`Local AI initialization failed [${info.code}]: ${info.message}`);
      await refreshAvailability();
    }
  };

  const handleRawInputChange = (next: string) => {
    sessionEpochRef.current += 1;
    cloudAbortRef.current?.abort();
    cloudGateway.invalidateSession();
    setActiveScenarioId(null);
    setRawInput(next);
    invalidateAnalysisOutputs();
    setReceipt(null);
  };

  const handleSelectDemo = (scenario: DemoScenario) => {
    sessionEpochRef.current += 1;
    localAbortRef.current?.abort();
    cloudAbortRef.current?.abort();
    cloudGateway.invalidateSession();
    setActiveScenarioId(scenario.id);
    setRawInput(scenario.text);
    setManualTerms([]);
    setManualTermInput('');
    invalidateAnalysisOutputs();
    setReceipt(null);
  };

  const handleAnalyzeLocally = async (
    method: 'PATTERN_D_STAGE2' | 'PATTERN_B_STAGE2_LOCAL_RETRY',
  ) => {
    if (onDeviceBlockedByLock || !rawInput.trim()) return;
    const capturedEpoch = ++sessionEpochRef.current;
    const controller = new AbortController();
    localAbortRef.current = controller;

    invalidateAnalysisOutputs();
    setLocalBusy(true);
    setStreamProgress({ chunks: 0, chars: 0, firstChunkMs: null });

    try {
      const model =
        method === 'PATTERN_D_STAGE2' ? getSemanticModel() : getLocalRetryModel();
      const outcome = await runLocalSemanticAnalysis({
        rawInput,
        manualTerms,
        method,
        model,
        guard: engineGuard,
        signal: controller.signal,
        timeoutMs: localTimeoutMs,
        initMs,
        revision: 1,
        onChunk: (acc, chunks, firstChunkMs) => {
          if (sessionEpochRef.current === capturedEpoch) {
            setStreamProgress({ chunks, chars: acc.length, firstChunkMs });
          }
        },
      });

      if (sessionEpochRef.current !== capturedEpoch) {
        return;
      }

      if (!outcome.ok) {
        setLocalAnalysisError(`[${outcome.errorCode}] ${outcome.errorMessage}`);
        setSemanticAnalysisOk(false);
        setReceipt(
          buildPrivacyReceipt({
            requestedMode: 'ONLY_ON_DEVICE',
            actualSource: outcome.actualSource === 'ERROR' ? 'UNKNOWN' : outcome.actualSource,
            rawInferenceSource: outcome.rawInferenceSource,
            status:
              outcome.errorCode === 'APP_DISCARDED'
                ? 'APP_DISCARDED'
                : outcome.errorCode === 'TIMEOUT'
                  ? 'TIMEOUT'
                  : 'ERROR',
            cancellationKind:
              outcome.errorCode === 'APP_DISCARDED' || outcome.errorCode === 'TIMEOUT'
                ? 'APP_DISCARDED'
                : 'NONE',
            semanticMethodUsed: method,
            elapsedMs: outcome.elapsedMs,
            firstChunkMs: outcome.firstChunkMs,
            approvedDigest: null,
            checks: {
              localSemanticAnalysis: 'FAIL',
              preSendLeakageCheck: 'NOT_EXECUTED',
              humanApprovalBinding: 'NOT_EXECUTED',
              cloudInference: 'NOT_EXECUTED',
              localRestoration: 'NOT_EXECUTED',
            },
            unresolvedProposalsAtSend: 0,
            counts: {
              aiProposalsReturned: 0,
              aiVerifiedOccurrences: 0,
              ruleMatchedOccurrences: 0,
              userManualTerms: manualTerms.length,
              detectedOccurrences: 0,
              uniqueProtectedValues: 0,
              maskedTokensGenerated: 0,
              restoredTokens: 0,
              unknownPlaceholders: 0,
              missingPlaceholders: 0,
            },
          }),
        );
        return;
      }

      const aiMatchedOcc = outcome.mergedSpans.filter((s) => s.sources.includes('ai')).length;
      const ruleMatchedOcc = outcome.mergedSpans.filter((s) => s.sources.includes('rule')).length;

      setSemanticAnalysisOk(true);
      setSemanticMethodUsed(outcome.semanticMethodUsed);
      setSemanticEmptyWarning(outcome.emptyItemsWarning);
      setAiCandidates(outcome.aiCandidates);
      setAiProposalCount(outcome.aiProposalCount);
      setMergedSpans(outcome.mergedSpans);
      setUnresolvedProposals(outcome.unresolvedProposals);
      setReplacementMap(outcome.replacementMap);
      setDraft(outcome.draft);
      setReceipt(
        buildPrivacyReceipt({
          requestedMode: 'ONLY_ON_DEVICE',
          actualSource: outcome.actualSource,
          rawInferenceSource: outcome.rawInferenceSource,
          status: 'SUCCESS',
          cancellationKind: 'NONE',
          semanticMethodUsed: outcome.semanticMethodUsed,
          elapsedMs: outcome.elapsedMs,
          firstChunkMs: outcome.firstChunkMs,
          approvedDigest: null,
          checks: {
            localSemanticAnalysis: 'PASS',
            preSendLeakageCheck: 'NOT_EXECUTED',
            humanApprovalBinding: 'NOT_EXECUTED',
            cloudInference: 'NOT_EXECUTED',
            localRestoration: 'NOT_EXECUTED',
          },
          unresolvedProposalsAtSend: outcome.unresolvedProposals.filter(
            (u) => u.status === 'pending',
          ).length,
          counts: {
            aiProposalsReturned: outcome.aiProposalCount,
            aiVerifiedOccurrences: aiMatchedOcc,
            ruleMatchedOccurrences: ruleMatchedOcc,
            userManualTerms: manualTerms.length,
            detectedOccurrences: outcome.mergedSpans.length,
            uniqueProtectedValues: outcome.replacementMap.originalToToken.size,
            maskedTokensGenerated: outcome.draft.maskedTokens.length,
            restoredTokens: 0,
            unknownPlaceholders: 0,
            missingPlaceholders: 0,
          },
        }),
      );
    } finally {
      if (sessionEpochRef.current === capturedEpoch) {
        localAbortRef.current = null;
        setLocalBusy(false);
      }
    }
  };

  const handleRunLocalOnlyRewrite = async () => {
    if (onDeviceBlockedByLock || !rawInput.trim()) return;
    const capturedEpoch = ++sessionEpochRef.current;
    const controller = new AbortController();
    localAbortRef.current = controller;

    setLocalBusy(true);
    setLocalCancelled(false);
    setLocalOnlyResponse(null);
    setLocalAnalysisError(null);
    setStreamProgress({ chunks: 0, chars: 0, firstChunkMs: null });

    const localStartedAt = performance.now();
    try {
      const model = getLocalRetryModel();
      const result = await runOnDeviceInferenceStream(model, rawInput, {
        signal: controller.signal,
        timeoutMs: localTimeoutMs,
        initMs,
        guard: engineGuard,
        onChunk: (acc, chunks, firstChunkMs) => {
          if (sessionEpochRef.current === capturedEpoch) {
            setStreamProgress({ chunks, chars: acc.length, firstChunkMs });
          }
        },
      });

      if (sessionEpochRef.current !== capturedEpoch) return;

      setLocalOnlyResponse(result.text);
      setReceipt(
        buildPrivacyReceipt({
          requestedMode: 'ONLY_ON_DEVICE',
          actualSource: result.actualSource,
          rawInferenceSource: result.rawInferenceSource,
          status: 'SUCCESS',
          cancellationKind: 'NONE',
          semanticMethodUsed: 'NONE',
          elapsedMs: result.elapsedMs,
          firstChunkMs: result.firstChunkMs ?? null,
          approvedDigest: null,
          checks: {
            localSemanticAnalysis: 'NOT_APPLICABLE',
            preSendLeakageCheck: 'NOT_APPLICABLE',
            humanApprovalBinding: 'NOT_APPLICABLE',
            cloudInference: 'NOT_APPLICABLE',
            localRestoration: 'NOT_APPLICABLE',
          },
          unresolvedProposalsAtSend: 0,
          counts: {
            aiProposalsReturned: 0,
            aiVerifiedOccurrences: 0,
            ruleMatchedOccurrences: 0,
            userManualTerms: manualTerms.length,
            detectedOccurrences: 0,
            uniqueProtectedValues: 0,
            maskedTokensGenerated: 0,
            restoredTokens: 0,
            unknownPlaceholders: 0,
            missingPlaceholders: 0,
          },
        }),
      );
    } catch (error) {
      if (sessionEpochRef.current !== capturedEpoch) return;
      const info = extractErrorMessage(error);
      setLocalAnalysisError(`Local-only run failed [${info.code}]: ${info.message}`);
      setReceipt(
        buildPrivacyReceipt({
          requestedMode: 'ONLY_ON_DEVICE',
          actualSource: 'UNKNOWN',
          rawInferenceSource: undefined,
          status:
            info.code === 'APP_DISCARDED'
              ? 'APP_DISCARDED'
              : info.code === 'TIMEOUT'
                ? 'TIMEOUT'
                : 'ERROR',
          cancellationKind:
            info.code === 'APP_DISCARDED' || info.code === 'TIMEOUT' ? 'APP_DISCARDED' : 'NONE',
          semanticMethodUsed: 'NONE',
          elapsedMs: Math.round(performance.now() - localStartedAt),
          firstChunkMs: null,
          approvedDigest: null,
          checks: {
            localSemanticAnalysis: 'NOT_APPLICABLE',
            preSendLeakageCheck: 'NOT_APPLICABLE',
            humanApprovalBinding: 'NOT_APPLICABLE',
            cloudInference: 'NOT_APPLICABLE',
            localRestoration: 'NOT_APPLICABLE',
          },
          unresolvedProposalsAtSend: 0,
          counts: {
            aiProposalsReturned: 0,
            aiVerifiedOccurrences: 0,
            ruleMatchedOccurrences: 0,
            userManualTerms: manualTerms.length,
            detectedOccurrences: 0,
            uniqueProtectedValues: 0,
            maskedTokensGenerated: 0,
            restoredTokens: 0,
            unknownPlaceholders: 0,
            missingPlaceholders: 0,
          },
        }),
      );
    } finally {
      if (sessionEpochRef.current === capturedEpoch) {
        localAbortRef.current = null;
        setLocalBusy(false);
      }
    }
  };

  const handleCancelLocal = () => {
    sessionEpochRef.current += 1;
    localAbortRef.current?.abort();
    localAbortRef.current = null;
    setLocalBusy(false);
    setLocalCancelled(true);
    setLocalAnalysisError(
      'Local analysis cancelled (APP_DISCARDED: app stopped consuming stream and discarded late output; Chrome engine may briefly finish settling).',
    );
    const isDirectLocal = semanticMethodUsed === 'NONE';
    setReceipt(
      buildPrivacyReceipt({
        requestedMode: 'ONLY_ON_DEVICE',
        actualSource: 'UNKNOWN',
        rawInferenceSource: undefined,
        status: 'APP_DISCARDED',
        cancellationKind: 'APP_DISCARDED',
        semanticMethodUsed,
        elapsedMs: liveElapsedMs,
        firstChunkMs: streamProgress?.firstChunkMs ?? null,
        approvedDigest: null,
        checks: {
          localSemanticAnalysis: isDirectLocal ? 'NOT_APPLICABLE' : 'FAIL',
          preSendLeakageCheck: isDirectLocal ? 'NOT_APPLICABLE' : 'NOT_EXECUTED',
          humanApprovalBinding: isDirectLocal ? 'NOT_APPLICABLE' : 'NOT_EXECUTED',
          cloudInference: isDirectLocal ? 'NOT_APPLICABLE' : 'NOT_EXECUTED',
          localRestoration: isDirectLocal ? 'NOT_APPLICABLE' : 'NOT_EXECUTED',
        },
        unresolvedProposalsAtSend: 0,
        counts: {
          aiProposalsReturned: 0,
          aiVerifiedOccurrences: 0,
          ruleMatchedOccurrences: 0,
          userManualTerms: manualTerms.length,
          detectedOccurrences: 0,
          uniqueProtectedValues: 0,
          maskedTokensGenerated: 0,
          restoredTokens: 0,
          unknownPlaceholders: 0,
          missingPlaceholders: 0,
        },
      }),
    );
  };

  const applyManualTermsRebuild = useCallback(
    (nextTerms: string[]) => {
      sessionEpochRef.current += 1;
      cloudAbortRef.current?.abort();
      cloudGateway.invalidateSession();
      setManualTerms(nextTerms);
      setReviewChecked(false);
      setActiveApproval(null);
      setGatewayError(null);
      setCloudStatus('idle');
      setCloudResponseText(null);
      setRestoration(null);

      if (!semanticAnalysisOk) return;
      const rebuilt = rebuildSanitizedDraft({
        rawInput,
        aiCandidates,
        manualTerms: nextTerms,
        nextRevision: (draft?.revision ?? 0) + 1,
      });
      setMergedSpans(rebuilt.mergedSpans);
      setReplacementMap(rebuilt.replacementMap);
      setDraft(rebuilt.draft);
    },
    [aiCandidates, cloudGateway, draft?.revision, rawInput, semanticAnalysisOk],
  );

  const handleAddManualTerm = () => {
    const trimmed = manualTermInput.trim();
    if (!trimmed) return;
    if (!manualTerms.includes(trimmed)) {
      applyManualTermsRebuild([...manualTerms, trimmed]);
    }
    setManualTermInput('');
  };

  const handleRemoveManualTerm = (termToRemove: string) => {
    applyManualTermsRebuild(manualTerms.filter((t) => t !== termToRemove));
  };

  const handleResolveProposalProtect = (proposal: UnresolvedProposal) => {
    const targetTerm = (proposal.suggestedMatch ?? proposal.proposedText).trim();
    setUnresolvedProposals((prev) =>
      prev.map((item) =>
        item.id === proposal.id ? { ...item, status: 'resolved-manual' } : item,
      ),
    );
    if (targetTerm && !manualTerms.includes(targetTerm)) {
      applyManualTermsRebuild([...manualTerms, targetTerm]);
    } else {
      setReviewChecked(false);
      setActiveApproval(null);
    }
  };

  const handleDismissProposal = (proposalId: string) => {
    setUnresolvedProposals((prev) =>
      prev.map((item) => (item.id === proposalId ? { ...item, status: 'dismissed' } : item)),
    );
    setReviewChecked(false);
    setActiveApproval(null);
  };

  const handleSanitizedDraftEdit = (nextSanitizedText: string) => {
    if (!draft) return;
    sessionEpochRef.current += 1;
    cloudAbortRef.current?.abort();
    cloudGateway.invalidateSession();
    const nextRevision = draft.revision + 1;
    setDraft({
      sanitizedText: nextSanitizedText,
      logicalPrompt: buildLogicalCloudPrompt(nextSanitizedText),
      revision: nextRevision,
      maskedTokens: draft.maskedTokens,
    });
    // Editing immediately revokes prior approval and clears stale cloud outputs
    setReviewChecked(false);
    setActiveApproval(null);
    setGatewayError(null);
    setCloudStatus('idle');
    setCloudResponseText(null);
    setRestoration(null);
  };

  const handleApproveAndSend = async () => {
    if (!draft || cloudBusy || !reviewChecked) return;
    setGatewayError(null);
    setCloudResponseText(null);
    setRestoration(null);

    const capturedEpoch = sessionEpochRef.current;
    const sendStartedAt = performance.now();
    let createdApprovalDigest: string | null = null;
    let preSendCheckPassed = false;
    let approvalBound = false;
    const controller = new AbortController();
    cloudAbortRef.current = controller;
    setCloudStatus('sending');

    const aiVerifiedOccurrences = mergedSpans.filter((s) => s.sources.includes('ai')).length;
    const ruleMatchedOccurrences = mergedSpans.filter((s) => s.sources.includes('rule')).length;

    try {
      const approvalSnapshot = await createApprovalSnapshot({
        draft,
        semanticAnalysisOk,
        pendingUnresolvedCount,
        replacementMap,
        extraProtectedTerms: manualTerms,
      });

      // Discard immediately if user edited payload or cleared session while hashing approval digest
      if (sessionEpochRef.current !== capturedEpoch) {
        return;
      }

      createdApprovalDigest = approvalSnapshot.approvalDigest;
      preSendCheckPassed = true;
      approvalBound = true;
      setActiveApproval(approvalSnapshot);
      setReviewChecked(false);

      const cloudModel = getCloudModel();
      const cloudResult = await cloudGateway.sendApproved({
        draft,
        approval: approvalSnapshot,
        replacementMap,
        extraProtectedTerms: manualTerms,
        semanticAnalysisOk,
        pendingUnresolvedCount,
        cloudModel,
        signal: controller.signal,
      });

      if (sessionEpochRef.current !== capturedEpoch) {
        return;
      }

      const restored = restorePlaceholders(cloudResult.text, replacementMap, draft.maskedTokens);
      const unknownCount = restored.anomalies.filter((a) => a.type === 'unknown-placeholder').length;
      const missingCount = restored.anomalies.filter((a) => a.type === 'missing-placeholder').length;
      setCloudStatus('done');
      setCloudResponseText(cloudResult.text);
      setRestoration(restored);
      setReceipt(
        buildPrivacyReceipt({
          requestedMode: 'ONLY_IN_CLOUD',
          actualSource: cloudResult.actualSource,
          rawInferenceSource: cloudResult.rawInferenceSource,
          status: 'SUCCESS',
          cancellationKind: 'NONE',
          semanticMethodUsed,
          elapsedMs: cloudResult.elapsedMs,
          firstChunkMs: null,
          approvedDigest: approvalSnapshot.approvalDigest,
          checks: {
            localSemanticAnalysis: 'PASS',
            preSendLeakageCheck: 'PASS',
            humanApprovalBinding: 'PASS',
            cloudInference: 'PASS',
            localRestoration: unknownCount === 0 && missingCount === 0 ? 'PASS' : 'FAIL',
          },
          unresolvedProposalsAtSend: 0,
          counts: {
            aiProposalsReturned: aiProposalCount,
            aiVerifiedOccurrences,
            ruleMatchedOccurrences,
            userManualTerms: manualTerms.length,
            detectedOccurrences: mergedSpans.length,
            uniqueProtectedValues: replacementMap.originalToToken.size,
            maskedTokensGenerated: draft.maskedTokens.length,
            restoredTokens: restored.restoredTokenCount,
            unknownPlaceholders: unknownCount,
            missingPlaceholders: missingCount,
          },
        }),
      );
    } catch (error) {
      if (sessionEpochRef.current !== capturedEpoch) {
        return;
      }
      const info = extractErrorMessage(error);
      const isQuotaOrRateLimit =
        /429|quota|rate[\s-]*limit|resource[\s_-]*exhausted/i.test(`${info.code} ${info.message}`);
      const wasAborted = info.code === 'TRANSPORT_ABORTED';
      const wasLeakBlocked = info.code === 'KNOWN_SECRET_LEAK_DETECTED';
      const wasPreSendBlocked =
        wasLeakBlocked ||
        info.code === 'UNRESOLVED_PROPOSALS_PENDING' ||
        info.code === 'SEMANTIC_ANALYSIS_REQUIRED' ||
        info.code === 'APPROVAL_REQUIRED' ||
        info.code === 'APPROVAL_ALREADY_USED' ||
        info.code === 'STALE_APPROVAL_REVISION' ||
        info.code === 'PAYLOAD_MISMATCH' ||
        info.code === 'DIGEST_MISMATCH' ||
        info.code === 'EMPTY_PAYLOAD';

      setCloudStatus(wasAborted ? 'cancelled' : 'error');
      setGatewayError(
        isQuotaOrRateLimit
          ? `[${info.code}] Cloud quota or rate limit reached (Spark free tier / App Check limit). Cloud request stopped safely (fail-closed; no silent fallback or automatic retry). Wait and retry with fresh approval, or use Local-Only Mode.`
          : `[${info.code}] ${info.message}`,
      );
      setReceipt(
        buildPrivacyReceipt({
          requestedMode: 'ONLY_IN_CLOUD',
          actualSource: 'UNKNOWN',
          rawInferenceSource: undefined,
          status: wasAborted ? 'TRANSPORT_ABORTED' : wasPreSendBlocked ? 'BLOCKED' : 'ERROR',
          cancellationKind: wasAborted ? 'TRANSPORT_ABORTED' : 'NONE',
          semanticMethodUsed,
          elapsedMs: Math.round(performance.now() - sendStartedAt),
          firstChunkMs: null,
          approvedDigest: createdApprovalDigest,
          checks: {
            localSemanticAnalysis: info.code === 'SEMANTIC_ANALYSIS_REQUIRED' ? 'FAIL' : 'PASS',
            preSendLeakageCheck: wasLeakBlocked
              ? 'FAIL'
              : preSendCheckPassed
                ? 'PASS'
                : 'NOT_EXECUTED',
            humanApprovalBinding: wasPreSendBlocked
              ? 'FAIL'
              : approvalBound
                ? 'PASS'
                : 'NOT_EXECUTED',
            cloudInference: wasPreSendBlocked ? 'NOT_EXECUTED' : 'FAIL',
            localRestoration: 'NOT_EXECUTED',
          },
          unresolvedProposalsAtSend: pendingUnresolvedCount,
          counts: {
            aiProposalsReturned: aiProposalCount,
            aiVerifiedOccurrences,
            ruleMatchedOccurrences,
            userManualTerms: manualTerms.length,
            detectedOccurrences: mergedSpans.length,
            uniqueProtectedValues: replacementMap.originalToToken.size,
            maskedTokensGenerated: draft.maskedTokens.length,
            restoredTokens: 0,
            unknownPlaceholders: 0,
            missingPlaceholders: 0,
          },
        }),
      );
    } finally {
      if (sessionEpochRef.current === capturedEpoch) {
        cloudAbortRef.current = null;
      }
    }
  };

  const handleCancelCloud = () => {
    cloudAbortRef.current?.abort();
  };

  const handleClearSession = () => {
    sessionEpochRef.current += 1;
    localAbortRef.current?.abort();
    cloudAbortRef.current?.abort();
    cloudGateway.invalidateSession();

    setActiveScenarioId(null);
    setRawInput('');
    setManualTerms([]);
    setManualTermInput('');
    setLocalBusy(false);
    setStreamProgress(null);
    invalidateAnalysisOutputs();
    setReceipt(null);
  };

  const steps: readonly StepMeta[] = useMemo(() => {
    const step1Status: StepMeta['status'] =
      availability.status === 'unavailable' || availability.status === 'unsupported-api'
        ? 'blocked'
        : localCancelled
          ? 'warning'
          : localAnalysisError
            ? 'blocked'
            : pendingUnresolvedCount > 0
              ? 'warning'
              : semanticAnalysisOk || localOnlyResponse !== null
                ? 'done'
                : 'active';

    const step2Status: StepMeta['status'] = !draft
      ? 'pending'
      : liveLeakFindings.length > 0 || pendingUnresolvedCount > 0
        ? 'blocked'
        : cloudStatus === 'cancelled'
          ? 'warning'
          : cloudStatus === 'error'
            ? 'blocked'
            : cloudStatus === 'done'
              ? 'done'
              : 'active';

    const step3Status: StepMeta['status'] =
      cloudStatus === 'sending'
        ? 'active'
        : cloudStatus === 'cancelled'
          ? 'warning'
          : cloudStatus === 'error'
            ? 'blocked'
            : restoration === null
              ? 'pending'
              : restoration.anomalies.length > 0
                ? 'warning'
                : 'done';

    return [
      {
        number: 1,
        title: 'Protect',
        subtitle: 'On-device scan & mask',
        anchor: 'step-1-protect',
        status: step1Status,
        zone: 'local',
      },
      {
        number: 2,
        title: 'Collaborate',
        subtitle: 'Review & approve cloud payload',
        anchor: 'step-2-collaborate',
        status: step2Status,
        zone: 'boundary',
      },
      {
        number: 3,
        title: 'Restore',
        subtitle: 'Local reconstruction & receipt',
        anchor: 'step-3-restore',
        status: step3Status,
        zone: 'cloud',
      },
    ];
  }, [
    availability.status,
    cloudStatus,
    draft,
    liveLeakFindings.length,
    localAnalysisError,
    localCancelled,
    localOnlyResponse,
    pendingUnresolvedCount,
    restoration,
    semanticAnalysisOk,
  ]);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-workspace">
        Skip to workspace
      </a>

      {IS_E2E_MOCK_BUILD && (
        <div className="mock-banner" role="status">
          ⚠ TEST HARNESS (MOCKED SDK — NOT REAL INFERENCE). Automated UI verification build only.
        </div>
      )}

      {/* Top Navigation & Controls */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
              <path
                d="M12 2L4 5.5V11.5C4 16.8 7.4 21.4 12 22.8C16.6 21.4 20 16.8 20 11.5V5.5L12 2Z"
                stroke="#2dd4bf"
                strokeWidth="1.8"
              />
              <path d="M8 12.2H16" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" />
              <circle cx="8" cy="12.2" r="1.5" fill="#2dd4bf" />
              <circle cx="16" cy="12.2" r="1.5" fill="#38bdf8" />
            </svg>
          </div>
          <div>
            <span className="brand-name">SecretBridge</span>
            <span className="brand-sub">Privacy-first Hybrid Intelligence</span>
          </div>
        </div>

        <div className="topbar-controls">
          <span className={`badge ${isOnline ? 'badge-ok' : 'badge-warn'}`}>
            <span aria-hidden="true">{isOnline ? '●' : '○'}</span>{' '}
            {isOnline ? 'Online' : 'Offline'}
          </span>

          <span
            className={`badge ${
              engineState === 'idle'
                ? 'badge-local'
                : engineState === 'running'
                  ? 'badge-warn'
                  : 'badge-error'
            }`}
          >
            Engine: {engineState}
          </span>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void handleInitDeviceModel()}
            disabled={
              !envStatus.isConfigured ||
              deviceInitState === 'initializing' ||
              onDeviceBlockedByLock
            }
          >
            {deviceInitState === 'ready'
              ? `✓ Local AI Ready${initMs !== null ? ` (${initMs}ms)` : ''}`
              : deviceInitState === 'initializing'
                ? `Enabling Local AI (${Math.round((downloadProgress ?? 0) * 100)}%)`
                : 'Enable Local AI'}
          </button>

          <button type="button" className="btn btn-danger btn-sm" onClick={handleClearSession}>
            Clear Session
          </button>
        </div>
      </header>

      {/* Compact Executive Brand Hero (TASK 02 P0) */}
      <section className="hero-strip" aria-labelledby="hero-heading">
        <div className="hero-copy">
          <h1 id="hero-heading" className="hero-headline">
            Powerful AI. Less disclosure.
          </h1>
          <p className="hero-sub">
            Use cloud AI without unnecessarily exposing your sensitive information.
          </p>
          <p className="hero-tech">
            Powered by Firebase AI Logic — Gemini Nano + Gemini Cloud
          </p>
        </div>

        <div className="hero-pillars" aria-label="How SecretBridge hybrid architecture works">
          <div className="pillar pillar-local">
            <span className="pillar-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                <path
                  d="M12 3L5 6v6c0 4.6 3 8.8 7 10 4-1.2 7-5.4 7-10V6l-7-3z"
                  stroke="#2dd4bf"
                  strokeWidth="1.8"
                />
              </svg>
            </span>
            <div>
              <strong>1. Protect On-Device</strong>
              <span>Gemini Nano &amp; rules mask sensitive text locally in browser memory.</span>
            </div>
          </div>

          <div className="pillar pillar-boundary">
            <span className="pillar-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                <rect x="4" y="11" width="16" height="10" rx="2" stroke="#f59e0b" strokeWidth="1.8" />
                <path d="M8 11V7a4 4 0 118 0v4" stroke="#f59e0b" strokeWidth="1.8" />
              </svg>
            </span>
            <div>
              <strong>2. Collaborate Explicitly</strong>
              <span>Only the sanitized prompt you review &amp; approve crosses to cloud AI.</span>
            </div>
          </div>

          <div className="pillar pillar-cloud">
            <span className="pillar-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                <path d="M4 12h16M14 6l6 6-6 6" stroke="#38bdf8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <div>
              <strong>3. Restore Locally</strong>
              <span>Known placeholders are rebuilt locally with a verifiable Privacy Receipt.</span>
            </div>
          </div>
        </div>
      </section>

      {firebaseConfigError && (
        <div className="callout callout-error" role="alert" style={{ marginBottom: 16 }}>
          <strong>✕ Firebase / App Check Configuration Error</strong>
          <p>{firebaseConfigError}</p>
        </div>
      )}

      <DemoBar
        scenarios={DEMO_SCENARIOS}
        activeScenarioId={activeScenarioId}
        disabled={localBusy || cloudBusy}
        onSelectScenario={handleSelectDemo}
      />

      <StepIndicator steps={steps} />

      <main id="main-workspace" className="workspace-stack">
        <Step1Protect
          availability={availability}
          engineState={engineState}
          envConfigured={envStatus.isConfigured}
          rawInput={rawInput}
          localTimeoutMs={localTimeoutMs}
          localBusy={localBusy}
          localCancelled={localCancelled}
          liveElapsedMs={liveElapsedMs}
          streamProgress={streamProgress}
          semanticAnalysisOk={semanticAnalysisOk}
          semanticEmptyWarning={semanticEmptyWarning}
          localAnalysisError={localAnalysisError}
          mergedSpans={mergedSpans}
          aiProposalCount={aiProposalCount}
          unresolvedProposals={unresolvedProposals}
          pendingUnresolvedCount={pendingUnresolvedCount}
          replacementMap={replacementMap}
          manualTerms={manualTerms}
          manualTermInput={manualTermInput}
          localOnlyResponse={localOnlyResponse}
          onRawInputChange={handleRawInputChange}
          onTimeoutChange={setLocalTimeoutMs}
          onAnalyzePatternD={() => void handleAnalyzeLocally('PATTERN_D_STAGE2')}
          onAnalyzePatternB={() => void handleAnalyzeLocally('PATTERN_B_STAGE2_LOCAL_RETRY')}
          onRunLocalOnly={() => void handleRunLocalOnlyRewrite()}
          onCancelLocal={handleCancelLocal}
          onManualTermInputChange={setManualTermInput}
          onAddManualTerm={handleAddManualTerm}
          onRemoveManualTerm={handleRemoveManualTerm}
          onResolveProposalProtect={handleResolveProposalProtect}
          onDismissProposal={handleDismissProposal}
          onContinueToStep2={() => scrollAndFocusSection('#step-2-collaborate')}
        />

        <Step2Collaborate
          draft={draft}
          detectedCount={mergedSpans.length}
          replacementMap={replacementMap}
          semanticAnalysisOk={semanticAnalysisOk}
          pendingUnresolvedCount={pendingUnresolvedCount}
          liveLeakFindings={liveLeakFindings}
          reviewChecked={reviewChecked}
          activeApproval={activeApproval}
          cloudStatus={cloudStatus}
          envConfigured={envStatus.isConfigured}
          gatewayError={gatewayError}
          onSanitizedDraftEdit={handleSanitizedDraftEdit}
          onReviewCheckedChange={setReviewChecked}
          onApproveAndSend={() => void handleApproveAndSend()}
          onCancelCloud={handleCancelCloud}
          onContinueToStep3={() => scrollAndFocusSection('#step-3-restore')}
        />

        <Step3Restore
          cloudStatus={cloudStatus}
          cloudResponseText={cloudResponseText}
          restoration={restoration}
          replacementMap={replacementMap}
        />

        <PrivacyReceiptCard receipt={receipt} liveLeakCount={liveLeakFindings.length} />
      </main>

      <footer className="footer-note">
        <span>
          Firebase AI Logic SDK <code>{envStatus.sdkVersion}</code> · App Check:{' '}
          <code>{envStatus.appCheckProvider}</code>
          {envStatus.appCheckDebugEnabled ? ' (localhost debug)' : ''}
        </span>
        <span>
          Clear Session clears SecretBridge&apos;s in-app memory only (best-effort) and does not
          erase external clipboard copies. Not a certified DLP or anonymity guarantee.
        </span>
      </footer>
    </div>
  );
}
