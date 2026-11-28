import { useMemo } from 'react';
import type { DeviceAvailabilityStatus, OnDeviceEngineState } from '../ai/types';
import type {
  CandidateSource,
  MergedSpan,
  ReplacementMap,
  UnresolvedProposal,
} from '../domain/types';
import { buildSourceHighlightSegments } from './highlight';

interface Step1ProtectProps {
  availability: { status: DeviceAvailabilityStatus; detail: string };
  engineState: OnDeviceEngineState;
  envConfigured: boolean;
  rawInput: string;
  localTimeoutMs: number;
  localBusy: boolean;
  localCancelled: boolean;
  liveElapsedMs: number;
  streamProgress: { chunks: number; chars: number; firstChunkMs: number | null } | null;
  semanticAnalysisOk: boolean;
  semanticEmptyWarning: boolean;
  localAnalysisError: string | null;
  mergedSpans: readonly MergedSpan[];
  aiProposalCount: number;
  unresolvedProposals: readonly UnresolvedProposal[];
  pendingUnresolvedCount: number;
  replacementMap: ReplacementMap;
  manualTerms: readonly string[];
  manualTermInput: string;
  localOnlyResponse: string | null;
  onRawInputChange: (next: string) => void;
  onTimeoutChange: (ms: number) => void;
  onAnalyzePatternD: () => void;
  onAnalyzePatternB: () => void;
  onRunLocalOnly: () => void;
  onCancelLocal: () => void;
  onManualTermInputChange: (next: string) => void;
  onAddManualTerm: () => void;
  onRemoveManualTerm: (term: string) => void;
  onResolveProposalProtect: (proposal: UnresolvedProposal) => void;
  onDismissProposal: (proposalId: string) => void;
  onContinueToStep2: () => void;
}

function sourceLabel(source: CandidateSource): string {
  switch (source) {
    case 'ai':
      return 'AI';
    case 'rule':
      return 'Rules';
    case 'user':
      return 'Manual';
  }
}

export function Step1Protect({
  availability,
  engineState,
  envConfigured,
  rawInput,
  localTimeoutMs,
  localBusy,
  localCancelled,
  liveElapsedMs,
  streamProgress,
  semanticAnalysisOk,
  semanticEmptyWarning,
  localAnalysisError,
  mergedSpans,
  aiProposalCount,
  unresolvedProposals,
  pendingUnresolvedCount,
  replacementMap,
  manualTerms,
  manualTermInput,
  localOnlyResponse,
  onRawInputChange,
  onTimeoutChange,
  onAnalyzePatternD,
  onAnalyzePatternB,
  onRunLocalOnly,
  onCancelLocal,
  onManualTermInputChange,
  onAddManualTerm,
  onRemoveManualTerm,
  onResolveProposalProtect,
  onDismissProposal,
  onContinueToStep2,
}: Step1ProtectProps) {
  const isUnsupportedEnv =
    availability.status === 'unavailable' || availability.status === 'unsupported-api';
  const onDeviceBlockedByLock = engineState !== 'idle' || localBusy;

  const highlightSegments = useMemo(
    () => buildSourceHighlightSegments(rawInput, mergedSpans),
    [rawInput, mergedSpans],
  );

  // Deduplicated unique-span breakdown (avoids double-counting AI + Rule overlap)
  const aiSpanCount = useMemo(
    () => mergedSpans.filter((s) => s.sources.includes('ai')).length,
    [mergedSpans],
  );
  const ruleSpanCount = useMemo(
    () => mergedSpans.filter((s) => s.sources.includes('rule')).length,
    [mergedSpans],
  );
  const overlapCount = useMemo(
    () => mergedSpans.filter((s) => s.sources.includes('ai') && s.sources.includes('rule')).length,
    [mergedSpans],
  );

  // Dynamic STEP 1 status badge (never displays stale success after Clear Session)
  const stepBadge = useMemo(() => {
    if (isUnsupportedEnv) {
      return { text: '✕ Local AI Unavailable', tone: 'badge-error' };
    }
    if (localBusy) {
      return { text: '● Analyzing Locally', tone: 'badge-warn' };
    }
    if (localCancelled) {
      return { text: '⚠ Cancelled', tone: 'badge-warn' };
    }
    if (localAnalysisError) {
      return { text: '✕ Analysis Failed', tone: 'badge-error' };
    }
    if (pendingUnresolvedCount > 0) {
      return { text: '⚠ Review Needed (Cloud Blocked)', tone: 'badge-warn' };
    }
    if (semanticAnalysisOk) {
      return { text: '✓ Protected Locally', tone: 'badge-ok' };
    }
    if (localOnlyResponse !== null) {
      return { text: '✓ Local-Only Complete', tone: 'badge-ok' };
    }
    return { text: '○ On-Device Workspace', tone: 'badge-local' };
  }, [
    isUnsupportedEnv,
    localAnalysisError,
    localBusy,
    localCancelled,
    localOnlyResponse,
    pendingUnresolvedCount,
    semanticAnalysisOk,
  ]);

  return (
    <section id="step-1-protect" className="panel panel-local" aria-labelledby="step1-heading">
      <div className="panel-header">
        <div className="panel-heading-group">
          <span className="eyebrow eyebrow-local">STEP 1 — PROTECT</span>
          <h2 id="step1-heading" className="panel-title">
            Private Input &amp; Local Sensitive-Data Protection
          </h2>
        </div>
        <span className={`badge ${stepBadge.tone}`}>{stepBadge.text}</span>
      </div>

      <p className="panel-desc">
        Your text is scanned locally with on-device Gemini Nano (<code>ONLY_ON_DEVICE</code>) and
        deterministic rules. Raw input and replacement mappings remain in browser memory and are not
        transmitted by app-controlled channels.
      </p>

      {isUnsupportedEnv && (
        <div className="callout callout-error" role="alert">
          <strong>✕ On-Device AI Unavailable in This Browser ({availability.status})</strong>
          <p>
            SecretBridge requires desktop Chrome (&gt;= 139) with Gemini Nano enabled (at least 22 GB
            free disk space and supported GPU/RAM; mobile devices are not supported by Chrome Prompt
            API).{' '}
            <strong>
              Fail-Closed Policy: SecretBridge will NOT automatically send your raw input to cloud
              AI.
            </strong>{' '}
            Check <code>chrome://settings/help</code> and{' '}
            <code>chrome://flags/#prompt-api-for-gemini-nano-multimodal-input</code>, then reload.
          </p>
        </div>
      )}

      {engineState === 'lingering' && (
        <div className="callout callout-error" role="alert">
          <strong>⚠ On-Device Session Lock Active (Lingering)</strong>
          <p>
            A previously cancelled or timed-out on-device run is still settling inside Chrome&apos;s
            local model service (<code>APP_DISCARDED</code>). Subsequent local runs are paused until
            the lock returns to <code>idle</code> to prevent session contention, or reload the tab
            to reset. Cloud fallback is never used.
          </p>
        </div>
      )}

      <div className="field-block">
        <div className="field-label-row">
          <label className="field-label" htmlFor="private-input">
            Private Input ({rawInput.length} chars)
          </label>
          <span className="muted-inline">App-controlled on-device processing</span>
        </div>
        <textarea
          id="private-input"
          className="textarea-input"
          value={rawInput}
          onChange={(e) => onRawInputChange(e.target.value)}
          placeholder="Enter synthetic text containing fictional personal, financial, or project details..."
        />
      </div>

      <div className="action-row">
        <button
          type="button"
          className="btn btn-primary-local"
          onClick={onAnalyzePatternD}
          disabled={!envConfigured || onDeviceBlockedByLock || !rawInput.trim() || isUnsupportedEnv}
        >
          {localBusy
            ? `Analyzing Locally… (${(liveElapsedMs / 1000).toFixed(1)}s)`
            : 'Analyze & Protect'}
        </button>

        <button
          type="button"
          className="btn btn-secondary"
          onClick={onRunLocalOnly}
          disabled={!envConfigured || onDeviceBlockedByLock || !rawInput.trim() || isUnsupportedEnv}
        >
          Use Local AI Only
        </button>

        {localBusy && (
          <button type="button" className="btn btn-danger-outline" onClick={onCancelLocal}>
            Cancel (App Discard)
          </button>
        )}

        {semanticAnalysisOk && (
          <button
            type="button"
            className="btn btn-guide"
            onClick={onContinueToStep2}
          >
            Continue to Payload Review ↓
          </button>
        )}
      </div>

      {/* P1: Developer / Advanced Local Settings */}
      <details className="details-box details-compact">
        <summary className="details-summary">
          Advanced Settings (Timeout, Local Retry &amp; Technical Mode)
        </summary>
        <div className="advanced-grid">
          <label className="timeout-control">
            <span>Local Inference Timeout:</span>
            <select
              aria-label="Local inference timeout"
              value={localTimeoutMs}
              onChange={(e) => onTimeoutChange(Number(e.target.value))}
              disabled={onDeviceBlockedByLock}
            >
              <option value={15000}>15s</option>
              <option value={30000}>30s</option>
              <option value={60000}>60s (Default)</option>
              <option value={90000}>90s</option>
            </select>
          </label>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onAnalyzePatternB}
            disabled={
              !envConfigured || onDeviceBlockedByLock || !rawInput.trim() || isUnsupportedEnv
            }
            title="Alternative local-only retry without responseConstraint (Pattern B); requires idle session lock"
          >
            Retry Analysis (Prompt-Only JSON)
          </button>

          <span className="muted-inline">
            Mode: <code>ONLY_ON_DEVICE</code> · Primary: <code>Pattern D × Stage 2</code> ·
            Availability: <code>{availability.status}</code>
          </span>
        </div>
      </details>

      {localBusy && streamProgress && (
        <div className="progress-banner" role="status" aria-live="polite">
          <div className="progress-banner-top">
            <span>
              <span aria-hidden="true">●</span> Running on-device Gemini Nano (
              <code>ONLY_ON_DEVICE</code>)
            </span>
            <span>
              {(liveElapsedMs / 1000).toFixed(1)}s elapsed · {streamProgress.chunks} chunks ·{' '}
              {streamProgress.chars} chars
              {streamProgress.firstChunkMs !== null
                ? ` · TTFT ${streamProgress.firstChunkMs}ms`
                : ''}
            </span>
          </div>
          <div className="progress-track" aria-hidden="true">
            <div className="progress-indeterminate" />
          </div>
        </div>
      )}

      {localAnalysisError && (
        <div className="callout callout-error" role="alert">
          <strong>✕ Local Analysis Stopped (Fail-Closed — Cloud Blocked)</strong>
          <p>{localAnalysisError}</p>
          <div className="action-row" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onAnalyzePatternB}
              disabled={
                !envConfigured || onDeviceBlockedByLock || !rawInput.trim() || isUnsupportedEnv
              }
            >
              Retry Analysis
            </button>
            <span className="callout-hint">
              Ensure Local AI is enabled and Engine lock is <code>idle</code> before retrying.
            </span>
          </div>
        </div>
      )}

      {localOnlyResponse !== null && (
        <div className="subpanel" aria-live="polite" style={{ marginTop: 14 }}>
          <div className="subpanel-header">
            <h3>Local-Only Response (Zero Cloud Requests)</h3>
            <span className="badge badge-ok">✓ On-Device Complete</span>
          </div>
          <pre className="code-surface prose-surface">{localOnlyResponse}</pre>
        </div>
      )}

      {/* Prominent Analysis Summary Metrics (Unified Occurrence vs Proposal vs Unique Value Counts — TASK 03) */}
      {semanticAnalysisOk && (
        <div className="kpi-strip" aria-label="Local detection summary" aria-live="polite">
          <div className="kpi-card kpi-card-primary">
            <span className="kpi-label">Detected Occurrences</span>
            <span className="kpi-value">{mergedSpans.length}</span>
            <span className="kpi-sub">
              {replacementMap.originalToToken.size} unique value
              {replacementMap.originalToToken.size === 1 ? '' : 's'}
              {overlapCount > 0 ? ` · ${overlapCount} AI+Rule overlap` : ''}
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">AI-Matched Occurrences</span>
            <span className="kpi-value">{aiSpanCount}</span>
            <span className="kpi-sub">
              From {aiProposalCount} AI proposal{aiProposalCount === 1 ? '' : 's'} returned
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Rule-Matched Occurrences</span>
            <span className="kpi-value">{ruleSpanCount}</span>
            <span className="kpi-sub">Deterministic pattern scans</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Manual Protection</span>
            <span className="kpi-value">{manualTerms.length}</span>
            <span className="kpi-sub">User-specified unique terms</span>
          </div>
        </div>
      )}

      {/* Highlighted Original Text Preview */}
      {semanticAnalysisOk && (
        <div className="subpanel" style={{ marginTop: 14 }} aria-live="polite">
          <div className="subpanel-header">
            <h3>Source Text Highlights</h3>
            <div className="legend-row" aria-label="Detection source legend">
              <span className="source-pill source-ai">AI</span>
              <span className="source-pill source-rule">Rules</span>
              <span className="source-pill source-user">Manual</span>
            </div>
          </div>
          <div
            className="highlight-surface prose-surface"
            aria-label="Original input with sensitive spans highlighted"
          >
            {highlightSegments.map((seg) =>
              seg.span ? (
                <mark
                  key={seg.key}
                  className={`hl-span hl-kind-${seg.span.kind}`}
                  title={`Kind: ${seg.span.kind} | Detected by: ${seg.span.sources.map(sourceLabel).join(', ')}`}
                >
                  {seg.text}
                  <span className="hl-tag">{seg.span.sources.map(sourceLabel).join('+')}</span>
                </mark>
              ) : (
                <span key={seg.key}>{seg.text}</span>
              ),
            )}
          </div>
        </div>
      )}

      {/* Unresolved AI Proposals Gate */}
      {unresolvedProposals.length > 0 && (
        <div className="callout callout-warn" role="alert">
          <strong>
            ⚠ Manual Resolution Required ({pendingUnresolvedCount} pending unresolved AI proposal
            {pendingUnresolvedCount === 1 ? '' : 's'} — Cloud Send Blocked)
          </strong>
          <p>
            Analysis completed, but local AI proposed text that did not cleanly match the source.
            Cloud approval stays strictly blocked until every pending proposal is protected or
            dismissed.
          </p>
          <div className="proposal-list">
            {unresolvedProposals.map((item) => (
              <div key={item.id} className="proposal-item">
                <div className="proposal-meta">
                  <span>
                    Proposed: <code>{item.proposedText}</code>
                  </span>
                  <span className="badge badge-warn">{item.reason}</span>
                  {item.suggestedMatch && (
                    <span>
                      Source match: <code>{item.suggestedMatch}</code>
                    </span>
                  )}
                  <span
                    className={`badge ${item.status === 'pending' ? 'badge-error' : 'badge-ok'}`}
                  >
                    {item.status}
                  </span>
                </div>
                {item.status === 'pending' && (
                  <div className="action-row" style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className="btn btn-primary-local btn-sm"
                      onClick={() => onResolveProposalProtect(item)}
                    >
                      Protect &quot;{item.suggestedMatch ?? item.proposedText}&quot;
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => onDismissProposal(item.id)}
                    >
                      Dismiss as False Positive
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Detected Values Table + Manual Protection */}
      <div className="two-col" style={{ marginTop: 16 }}>
        <div className="subpanel">
          <div className="subpanel-header">
            <h3>Detected Sensitive Information ({mergedSpans.length})</h3>
            {semanticAnalysisOk ? (
              pendingUnresolvedCount > 0 ? (
                <span className="badge badge-warn">⚠ Unresolved Items</span>
              ) : (
                <span className="badge badge-ok">✓ Verified Locally</span>
              )
            ) : (
              <span className="badge badge-neutral">○ Not Analyzed</span>
            )}
          </div>

          {semanticAnalysisOk && semanticEmptyWarning && (
            <div className="callout callout-warn" style={{ marginTop: 8 }}>
              <strong>⚠ Empty AI Detection List (items: [])</strong>
              <p>
                Valid JSON output does not guarantee zero sensitive information. Review your text
                manually and add Manual Protection if any sensitive detail was missed.
              </p>
            </div>
          )}

          {mergedSpans.length === 0 ? (
            <p className="muted-sm">
              {semanticAnalysisOk
                ? 'No spans currently masked. Add any sensitive phrase via Manual Protection.'
                : 'Click "Analyze & Protect" to scan locally on-device.'}
            </p>
          ) : (
            <div className="table-scroll">
              <table className="data-table" aria-label="Detected sensitive spans">
                <thead>
                  <tr>
                    <th>Value (Local Memory)</th>
                    <th>Kind</th>
                    <th>Detected By</th>
                    <th>Token</th>
                  </tr>
                </thead>
                <tbody>
                  {mergedSpans.map((span) => (
                    <tr key={span.id}>
                      <td data-label="Value">
                        <code className="wrap-code">{span.text}</code>
                      </td>
                      <td data-label="Kind">
                        <span className="badge badge-neutral badge-kind">{span.kind}</span>
                      </td>
                      <td data-label="Detected By">
                        <span className="source-group">
                          {span.sources.map((src) => (
                            <span key={src} className={`source-pill source-${src}`}>
                              {sourceLabel(src)}
                            </span>
                          ))}
                        </span>
                      </td>
                      <td data-label="Token">
                        <code className="token-code">
                          {replacementMap.originalToToken.get(span.text) ?? '-'}
                        </code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="subpanel">
          <div className="subpanel-header">
            <h3>Manual Protection</h3>
            <span className="badge badge-neutral">{manualTerms.length} added</span>
          </div>
          <p className="muted-sm">
            Protect any exact name, organization, or phrase missed by local AI or rules. Changes
            re-tokenize the draft and invalidate prior approval.
          </p>
          <div className="inline-form">
            <input
              type="text"
              className="text-input"
              aria-label="Exact sensitive term to protect manually"
              value={manualTermInput}
              onChange={(e) => onManualTermInputChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onAddManualTerm();
                }
              }}
              placeholder="Exact term from Private Input..."
            />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onAddManualTerm}
              disabled={!manualTermInput.trim()}
            >
              Add
            </button>
          </div>

          {manualTerms.length > 0 && (
            <div className="chip-list" aria-label="Manually protected terms">
              {manualTerms.map((term) => (
                <span key={term} className="chip">
                  <code className="wrap-code">{term}</code>
                  <button
                    type="button"
                    className="chip-remove"
                    onClick={() => onRemoveManualTerm(term)}
                    aria-label={`Remove manual protection for ${term}`}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
