import type {
  ApprovedPayload,
  LeakageFinding,
  ReplacementMap,
  SanitizedDraft,
} from '../domain/types';

export type CloudStageStatus = 'idle' | 'sending' | 'done' | 'cancelled' | 'error';

interface Step2CollaborateProps {
  draft: SanitizedDraft | null;
  detectedCount: number;
  replacementMap: ReplacementMap;
  semanticAnalysisOk: boolean;
  pendingUnresolvedCount: number;
  liveLeakFindings: readonly LeakageFinding[];
  reviewChecked: boolean;
  activeApproval: ApprovedPayload | null;
  cloudStatus: CloudStageStatus;
  envConfigured: boolean;
  gatewayError: string | null;
  onSanitizedDraftEdit: (nextSanitizedText: string) => void;
  onReviewCheckedChange: (checked: boolean) => void;
  onApproveAndSend: () => void;
  onCancelCloud: () => void;
  onContinueToStep3: () => void;
}

export function Step2Collaborate({
  draft,
  detectedCount,
  replacementMap,
  semanticAnalysisOk,
  pendingUnresolvedCount,
  liveLeakFindings,
  reviewChecked,
  activeApproval,
  cloudStatus,
  envConfigured,
  gatewayError,
  onSanitizedDraftEdit,
  onReviewCheckedChange,
  onApproveAndSend,
  onCancelCloud,
  onContinueToStep3,
}: Step2CollaborateProps) {
  const mappingEntries = Array.from(replacementMap.tokenToOriginal.entries());
  const hasLeak = liveLeakFindings.length > 0;
  const cloudBusy = cloudStatus === 'sending';
  const isBlocked = hasLeak || pendingUnresolvedCount > 0;
  const checkboxDisabled = !draft || !semanticAnalysisOk || isBlocked || cloudBusy;
  const canSend = !checkboxDisabled && envConfigured && reviewChecked;

  // Dynamic STEP 2 header badge
  const stepBadge = !draft
    ? { text: '○ Waiting for STEP 1', tone: 'badge-neutral' }
    : cloudBusy
      ? { text: '● Sending to Cloud', tone: 'badge-cloud' }
      : isBlocked
        ? { text: '✕ Blocked', tone: 'badge-error' }
        : cloudStatus === 'cancelled'
          ? { text: '⚠ Cancelled', tone: 'badge-warn' }
          : cloudStatus === 'error'
            ? { text: '✕ Cloud Failed', tone: 'badge-error' }
            : cloudStatus === 'done'
              ? { text: '✓ Approved & Sent', tone: 'badge-ok' }
              : reviewChecked
                ? { text: '● Ready to Send', tone: 'badge-boundary' }
                : { text: '● Not Approved', tone: 'badge-boundary' };

  // Independent Security Gateway states (never displays PASS/Bound before verified!)
  const leakGate = !draft
    ? { text: 'Not Verified', tone: 'badge-neutral' }
    : hasLeak
      ? { text: `✕ Blocked (${liveLeakFindings.length} Found)`, tone: 'badge-error' }
      : { text: '✓ 0 Known Values', tone: 'badge-ok' };

  const approvalGate = !draft
    ? { text: 'Not Approved', tone: 'badge-neutral' }
    : isBlocked
      ? { text: '✕ Blocked', tone: 'badge-error' }
      : activeApproval?.consumed && cloudStatus === 'done'
        ? { text: '✓ Approved & Consumed', tone: 'badge-ok' }
        : cloudBusy
          ? { text: '● Consumed (In Flight)', tone: 'badge-cloud' }
          : reviewChecked
            ? { text: '● Reviewed (Pending Send)', tone: 'badge-boundary' }
            : { text: '○ Not Approved', tone: 'badge-warn' };

  const bindingGate = !draft
    ? { text: 'Unbound', tone: 'badge-neutral' }
    : isBlocked
      ? { text: '✕ Blocked', tone: 'badge-error' }
      : activeApproval && activeApproval.revision === draft.revision
        ? { text: `✓ Bound (SHA-256 · Rev #${activeApproval.revision})`, tone: 'badge-ok' }
        : { text: `○ Unbound (Rev #${draft.revision})`, tone: 'badge-neutral' };

  return (
    <section
      id="step-2-collaborate"
      className="panel panel-boundary"
      aria-labelledby="step2-heading"
    >
      <div className="panel-header">
        <div className="panel-heading-group">
          <span className="eyebrow eyebrow-boundary">STEP 2 — COLLABORATE</span>
          <h2 id="step2-heading" className="panel-title">
            Trust Boundary &amp; Controlled Cloud Disclosure
          </h2>
        </div>
        <span className={`badge ${stepBadge.tone}`}>{stepBadge.text}</span>
      </div>

      {/* Iconic 3-Column Trust Boundary Architecture */}
      <div className="trust-arch" role="region" aria-label="SecretBridge Trust Boundary">
        <div className="trust-col trust-col-local">
          <span className="trust-col-eyebrow">Your Device / Private Environment</span>
          <ul className="trust-item-list">
            <li>Original Input</li>
            <li>Sensitive Values</li>
            <li>Replacement Map</li>
            <li>Gemini Nano (<code>ONLY_ON_DEVICE</code>)</li>
          </ul>
        </div>

        <div className="trust-col trust-col-gateway">
          <span className="trust-col-eyebrow">🔒 SecretBridge Security Gateway</span>
          <div className="gateway-checks">
            <div className="gateway-check-row">
              <span>Known-Value Leakage Check</span>
              <span className={`badge ${leakGate.tone}`}>{leakGate.text}</span>
            </div>
            <div className="gateway-check-row">
              <span>Human Approval</span>
              <span className={`badge ${approvalGate.tone}`}>{approvalGate.text}</span>
            </div>
            <div className="gateway-check-row">
              <span>Approval Payload Binding</span>
              <span className={`badge ${bindingGate.tone}`}>{bindingGate.text}</span>
            </div>
          </div>
        </div>

        <div className="trust-col trust-col-cloud">
          <span className="trust-col-eyebrow">Cloud AI / Controlled Disclosure</span>
          <ul className="trust-item-list">
            <li>Sanitized Prompt</li>
            <li>Replacement Tokens</li>
            <li>Approved Request Only</li>
            <li>Gemini Cloud (<code>ONLY_IN_CLOUD</code>)</li>
          </ul>
        </div>
      </div>

      {!draft ? (
        <div className="empty-state">
          Complete <strong>STEP 1 — Analyze &amp; Protect</strong> to build a sanitized payload for
          review. Cloud transmission remains disabled until local analysis succeeds.
        </div>
      ) : (
        <>
          {/* STEP 2 Quantitative Summary */}
          <div className="kpi-strip kpi-strip-3" aria-label="Disclosure summary">
            <div className="kpi-card">
              <span className="kpi-label">Detected Occurrences</span>
              <span className="kpi-value">{detectedCount}</span>
              <span className="kpi-sub">Deduplicated spans in source text</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Unique Protected Values</span>
              <span className="kpi-value">{mappingEntries.length}</span>
              <span className="kpi-sub">{mappingEntries.length} unique session token(s) generated</span>
            </div>
            <div className={`kpi-card ${hasLeak ? 'kpi-card-error' : 'kpi-card-ok'}`}>
              <span className="kpi-label">Known Sensitive Values Remaining</span>
              <span className="kpi-value">{hasLeak ? liveLeakFindings.length : 0}</span>
              <span className="kpi-sub">
                {hasLeak
                  ? 'Blocked by S3 check — remove before send'
                  : 'Verified against known masked values only'}
              </span>
            </div>
          </div>

          {/* Side-by-side comparison: Protected Locally vs Sanitized Cloud Payload */}
          <div className="two-col" style={{ marginTop: 14 }}>
            <div className="subpanel subpanel-local-tint">
              <div className="subpanel-header">
                <h3>Protected Locally (Retained in Browser)</h3>
                <span className="badge badge-local">{mappingEntries.length} masked</span>
              </div>
              {mappingEntries.length === 0 ? (
                <p className="muted-sm">
                  No masked mappings in this draft. Verify no private details remain on the right.
                </p>
              ) : (
                <ul className="mapping-list" aria-label="Protected local values">
                  {mappingEntries.map(([token, original]) => (
                    <li key={token} className="mapping-row">
                      <code className="token-code">{token}</code>
                      <span aria-hidden="true">→</span>
                      <code className="secret-local">{original}</code>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="subpanel subpanel-cloud-tint">
              <div className="subpanel-header">
                <label className="subpanel-title-label" htmlFor="sanitized-payload">
                  Sanitized Cloud Payload (Editable)
                </label>
                <span className="badge badge-cloud">Revision #{draft.revision}</span>
              </div>
              <p className="muted-sm">
                Editing this text immediately increments the revision and revokes prior approval.
              </p>
              <textarea
                id="sanitized-payload"
                className="textarea-input"
                value={draft.sanitizedText}
                onChange={(e) => onSanitizedDraftEdit(e.target.value)}
              />
            </div>
          </div>

          {/* S3 Residual Leakage Scan Result */}
          {hasLeak ? (
            <div className="callout callout-error" role="alert">
              <strong>
                ✕ S3 Pre-Send Leakage Check Blocked ({liveLeakFindings.length} Known Sensitive Value
                {liveLeakFindings.length === 1 ? '' : 's'} Detected)
              </strong>
              <ul className="bullet-list">
                {liveLeakFindings.map((finding, idx) => (
                  <li key={`${finding.tokenRef}-${idx}`}>{finding.message}</li>
                ))}
              </ul>
              <p className="callout-hint">
                Action required: Remove or re-mask the leaked value in the Sanitized Cloud Payload
                above. Approval and transmission stay locked until 0 known sensitive values remain.
              </p>
            </div>
          ) : (
            <div className="callout callout-ok" role="status">
              <strong>
                ✓ S3 Pre-Send Leakage Check Passed (0 Known Sensitive Values Detected)
              </strong>
              <p>
                No known masked values or normalized variants were found in the outbound logical
                prompt. This check covers known detected/manual values only and does not guarantee
                complete anonymization.
              </p>
            </div>
          )}

          {pendingUnresolvedCount > 0 && (
            <div className="callout callout-warn" role="alert">
              <strong>
                ⚠ Approval Locked: {pendingUnresolvedCount} Unresolved AI Proposal
                {pendingUnresolvedCount === 1 ? '' : 's'} in STEP 1
              </strong>
              <p>
                Return to STEP 1 to manually protect or dismiss every pending AI suggestion before
                sending to cloud.
              </p>
            </div>
          )}

          {/* Complete Logical Prompt Preview */}
          <details className="details-box" open>
            <summary className="details-summary">
              Exact Complete Logical Prompt to Transmit (Includes Instruction Wrapper)
            </summary>
            <pre className="code-surface" aria-label="Exact logical prompt to send to cloud">
              {draft.logicalPrompt}
            </pre>
          </details>

          {/* Explicit Single-Use Approval & Send */}
          <div className="approval-box">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={reviewChecked}
                disabled={checkboxDisabled}
                onChange={(e) => onReviewCheckedChange(e.target.checked)}
              />
              <span>
                I reviewed the exact complete logical prompt above (Revision #{draft.revision}) and
                explicitly approve sending it once to Firebase AI Logic (
                <code>ONLY_IN_CLOUD</code>). I understand that redaction and review reduce risk but
                do not guarantee complete anonymity or prevent contextual re-identification.
              </span>
            </label>

            <div className="action-row">
              <button
                type="button"
                className="btn btn-primary-cloud"
                onClick={onApproveAndSend}
                disabled={!canSend}
              >
                {cloudBusy ? 'Sending Approved Payload to Cloud…' : 'Approve & Send to Cloud'}
              </button>

              {cloudBusy && (
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  onClick={onCancelCloud}
                >
                  Cancel Cloud Request (Transport Abort)
                </button>
              )}

              {cloudStatus === 'done' && (
                <button type="button" className="btn btn-guide" onClick={onContinueToStep3}>
                  View Restored Response ↓
                </button>
              )}
            </div>

            {cloudBusy && (
              <div
                className="progress-banner progress-banner-cloud"
                role="status"
                aria-live="polite"
              >
                <div className="progress-banner-top">
                  <span>
                    <span aria-hidden="true">●</span> Calling Firebase AI Logic Cloud (
                    <code>ONLY_IN_CLOUD</code>)…
                  </span>
                  <span>Single-use approval bound &amp; locked</span>
                </div>
                <div className="progress-track" aria-hidden="true">
                  <div className="progress-indeterminate progress-indeterminate-cloud" />
                </div>
              </div>
            )}
          </div>

          {gatewayError && (
            <div className="callout callout-error" role="alert">
              <strong>✕ Cloud Gateway Blocked / Error</strong>
              <p>{gatewayError}</p>
              <p className="callout-hint">
                Next step: Resolve the reported issue and grant fresh explicit approval before
                retrying.
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
