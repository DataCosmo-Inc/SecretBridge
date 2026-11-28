import { useMemo, useState } from 'react';
import type { ReplacementMap, RestorationResult } from '../domain/types';
import { buildSynchronizedResponseSegments } from './highlight';
import type { CloudStageStatus } from './Step2Collaborate';

interface Step3RestoreProps {
  cloudStatus: CloudStageStatus;
  cloudResponseText: string | null;
  restoration: RestorationResult | null;
  replacementMap: ReplacementMap;
}

export function Step3Restore({
  cloudStatus,
  cloudResponseText,
  restoration,
  replacementMap,
}: Step3RestoreProps) {
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [activePairId, setActivePairId] = useState<string | null>(null);

  const { cloudSegments, restoredSegments } = useMemo(() => {
    if (cloudResponseText === null) {
      return { cloudSegments: [], restoredSegments: [] };
    }
    return buildSynchronizedResponseSegments(cloudResponseText, replacementMap);
  }, [cloudResponseText, replacementMap]);

  // Dynamic STEP 3 header badge (TASK 09: never displays stale ✓ after Clear Session!)
  const stepBadge = useMemo(() => {
    if (cloudStatus === 'sending') {
      return { text: '● Generating Cloud Response', tone: 'badge-cloud' };
    }
    if (cloudStatus === 'cancelled') {
      return { text: '⚠ Cancelled', tone: 'badge-warn' };
    }
    if (cloudStatus === 'error') {
      return { text: '✕ Failed', tone: 'badge-error' };
    }
    if (restoration === null || cloudResponseText === null) {
      return { text: '○ Waiting for Cloud Response', tone: 'badge-neutral' };
    }
    if (restoration.anomalies.length > 0) {
      return { text: '⚠ Review Required', tone: 'badge-warn' };
    }
    return { text: '✓ Restored Locally', tone: 'badge-ok' };
  }, [cloudResponseText, cloudStatus, restoration]);

  const handleCopyCompleted = async () => {
    if (!restoration) return;
    try {
      await navigator.clipboard.writeText(restoration.restoredText);
      setCopyFeedback(
        'Copied completed plain text to clipboard. Copied text may remain in your system clipboard or clipboard history. Clear Session clears in-app memory only and does not erase copies outside SecretBridge.',
      );
    } catch {
      setCopyFeedback(
        'Clipboard unavailable; select and copy the plain text manually. Note: Clear Session does not erase copies saved outside SecretBridge.',
      );
    }
  };

  return (
    <section id="step-3-restore" className="panel panel-cloud" aria-labelledby="step3-heading">
      <div className="panel-header">
        <div className="panel-heading-group">
          <span className="eyebrow eyebrow-cloud">STEP 3 — RESTORE</span>
          <h2 id="step3-heading" className="panel-title">
            Cloud Response &amp; Local Secure Reconstruction
          </h2>
        </div>
        <span className={`badge ${stepBadge.tone}`}>{stepBadge.text}</span>
      </div>

      <p className="panel-desc">
        Cloud responses are rendered strictly as untrusted plain text (never HTML, never
        auto-sent). Known tokens are restored once locally in browser memory. Exact placeholder
        restoration does not verify factual or semantic accuracy of the cloud AI&apos;s prose. Hover
        or focus any highlighted token to inspect its exact paired restoration.
      </p>

      {cloudStatus === 'sending' ? (
        <div className="empty-state" role="status" aria-live="polite">
          ● Generating Cloud Response… waiting for approved <code>ONLY_IN_CLOUD</code> completion
          before local reconstruction.
        </div>
      ) : cloudResponseText === null || restoration === null ? (
        <div className="empty-state">
          {cloudStatus === 'cancelled'
            ? 'Cloud request was cancelled before restoration. Grant fresh approval in STEP 2 to run again.'
            : cloudStatus === 'error'
              ? 'Cloud request did not complete. Check the STEP 2 error message and retry with fresh approval.'
              : 'Approve and send a sanitized payload in STEP 2 to inspect the cloud response and local reconstruction here.'}
        </div>
      ) : (
        <>
          {/* Prominent Restoration Count Banner & Primary Copy Action */}
          <div className="restore-hero">
            <div className="restore-hero-metric">
              <span className="kpi-label">Local Token Restorations</span>
              <span className="restore-hero-count">{restoration.restoredTokenCount}</span>
              <span className="kpi-sub">
                {restoration.anomalies.length === 0
                  ? 'All returned tokens matched known session placeholders'
                  : `${restoration.anomalies.length} placeholder anomaly warning(s) — review before using`}
              </span>
            </div>
            <div className="restore-hero-actions">
              <button
                type="button"
                className="btn btn-primary-local"
                onClick={() => void handleCopyCompleted()}
              >
                Copy Completed Response
              </button>
            </div>
          </div>

          {copyFeedback && (
            <div className="callout callout-neutral" role="status" aria-live="polite">
              <strong>Clipboard Notice:</strong> {copyFeedback}
            </div>
          )}

          {restoration.anomalies.length > 0 && (
            <div className="callout callout-warn" role="alert">
              <strong>
                ⚠ Placeholder Anomaly Detected ({restoration.anomalies.length}) — Review Required
              </strong>
              <ul className="bullet-list">
                {restoration.anomalies.map((anomaly, idx) => (
                  <li key={`${anomaly.token}-${idx}`}>{anomaly.message}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="two-col" style={{ marginTop: 14 }}>
            <div className="subpanel subpanel-cloud-tint">
              <div className="subpanel-header">
                <h3>Cloud Response (Masked Placeholders)</h3>
                <span className="badge badge-cloud">From ONLY_IN_CLOUD</span>
              </div>
              <div
                className="highlight-surface prose-surface"
                aria-label="Raw sanitized response returned by cloud AI"
              >
                {cloudSegments.map((seg) => {
                  if (seg.kind === 'known-token' && seg.pairId) {
                    const isLinked = activePairId === seg.pairId;
                    return (
                      <mark
                        key={seg.key}
                        tabIndex={0}
                        data-pair-id={seg.pairId}
                        className={`hl-cloud-token ${isLinked ? 'hl-pair-active' : ''}`}
                        onMouseEnter={() => setActivePairId(seg.pairId ?? null)}
                        onMouseLeave={() => setActivePairId(null)}
                        onFocus={() => setActivePairId(seg.pairId ?? null)}
                        onBlur={() => setActivePairId(null)}
                        title={`Cloud placeholder ${seg.token ?? ''}`}
                      >
                        {seg.text}
                      </mark>
                    );
                  }
                  if (seg.kind === 'unknown-token') {
                    return (
                      <mark
                        key={seg.key}
                        className="hl-unknown"
                        title="Unknown or altered placeholder returned by cloud"
                      >
                        {seg.text}
                      </mark>
                    );
                  }
                  return <span key={seg.key}>{seg.text}</span>;
                })}
              </div>
            </div>

            <div className="subpanel subpanel-local-tint">
              <div className="subpanel-header">
                <h3>Restored Response (Local Browser Only)</h3>
                <span
                  className={`badge ${
                    restoration.anomalies.length > 0 ? 'badge-warn' : 'badge-ok'
                  }`}
                >
                  {restoration.anomalies.length > 0
                    ? `⚠ ${restoration.anomalies.length} Anomaly`
                    : `✓ ${restoration.restoredTokenCount} Restored`}
                </span>
              </div>

              <div
                className="highlight-surface prose-surface"
                aria-label="Locally restored response with restored values highlighted"
              >
                {restoredSegments.map((seg) => {
                  if (seg.kind === 'restored' && seg.pairId) {
                    const isLinked = activePairId === seg.pairId;
                    return (
                      <mark
                        key={seg.key}
                        tabIndex={0}
                        data-pair-id={seg.pairId}
                        className={`hl-restored ${isLinked ? 'hl-pair-active' : ''}`}
                        onMouseEnter={() => setActivePairId(seg.pairId ?? null)}
                        onMouseLeave={() => setActivePairId(null)}
                        onFocus={() => setActivePairId(seg.pairId ?? null)}
                        onBlur={() => setActivePairId(null)}
                        title={`Restored locally from ${seg.token ?? 'known token'}`}
                      >
                        {seg.text}
                      </mark>
                    );
                  }
                  if (seg.kind === 'unknown') {
                    return (
                      <mark
                        key={seg.key}
                        className="hl-unknown"
                        title="Unknown or altered placeholder left verbatim"
                      >
                        {seg.text}
                      </mark>
                    );
                  }
                  return <span key={seg.key}>{seg.text}</span>;
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
