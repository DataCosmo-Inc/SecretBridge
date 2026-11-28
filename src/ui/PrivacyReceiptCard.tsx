import { useState } from 'react';
import type { InferenceReceipt, VerificationCheckStatus } from '../domain/types';

interface PrivacyReceiptCardProps {
  receipt: InferenceReceipt | null;
  liveLeakCount: number;
}

function formatCheckBadge(
  status: VerificationCheckStatus,
  passLabel = '✓ Verified (PASS)',
): { text: string; tone: string } {
  switch (status) {
    case 'PASS':
      return { text: passLabel, tone: 'badge-ok' };
    case 'FAIL':
      return { text: '✕ Failed / Blocked (FAIL)', tone: 'badge-error' };
    case 'NOT_EXECUTED':
      return { text: '○ Not Executed (NOT_EXECUTED)', tone: 'badge-neutral' };
    case 'NOT_APPLICABLE':
      return { text: 'N/A (NOT_APPLICABLE)', tone: 'badge-local' };
  }
}

export function PrivacyReceiptCard({ receipt, liveLeakCount }: PrivacyReceiptCardProps) {
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

  const handleCopyJson = async () => {
    if (!receipt) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(receipt, null, 2));
      setCopyStatus(
        'Copied redacted Privacy Receipt JSON (metadata only; zero raw text or secret mappings).',
      );
    } catch {
      setCopyStatus('Clipboard unavailable; inspect or copy from Technical Verification Details.');
    }
  };

  if (!receipt) {
    return (
      <section
        id="privacy-receipt"
        className="panel panel-evidence"
        aria-labelledby="receipt-heading"
      >
        <div className="panel-header">
          <div className="panel-heading-group">
            <span className="eyebrow eyebrow-evidence">PRIVACY RECEIPT</span>
            <h2 id="receipt-heading" className="panel-title">
              Runtime Verification Record (Metadata Only)
            </h2>
          </div>
          <span className="badge badge-neutral">○ No Run Recorded</span>
        </div>
        <div className="empty-state">
          No inference has been executed in this session yet. Run local analysis or approved cloud
          inference to record a metadata-only Privacy Receipt. Unexecuted checks are never displayed
          as PASS or Verified.
        </div>
      </section>
    );
  }

  const v = receipt.verifiedByApp;
  const c = v.checks;
  const isLocalOnly = v.requestedMode === 'ONLY_ON_DEVICE';
  const hasAnomalies = v.counts.unknownPlaceholders > 0 || v.counts.missingPlaceholders > 0;

  // Dynamic receipt header badge
  const receiptBadge =
    v.status === 'BLOCKED'
      ? { text: '✕ Blocked Pre-Send', tone: 'badge-error' }
      : v.status === 'TRANSPORT_ABORTED' || v.status === 'APP_DISCARDED'
        ? { text: '⚠ Cancelled', tone: 'badge-warn' }
        : v.status === 'TIMEOUT'
          ? { text: '⚠ Timed Out', tone: 'badge-warn' }
          : v.status === 'ERROR'
            ? { text: '✕ Failed', tone: 'badge-error' }
            : hasAnomalies
              ? { text: '⚠ Review Required', tone: 'badge-warn' }
              : isLocalOnly
                ? { text: '✓ Recorded (Local-Only)', tone: 'badge-local' }
                : { text: '✓ Recorded (Hybrid)', tone: 'badge-ok' };

  // Headline 1: Unique Values Protected (uses unified TASK 03 counts)
  const protectedHeadline =
    c.localSemanticAnalysis === 'NOT_APPLICABLE'
      ? { value: 'N/A', sub: 'Direct local-only run (no cloud masking)' }
      : c.localSemanticAnalysis === 'FAIL'
        ? { value: 'Not Verified', sub: 'Local analysis did not complete' }
        : c.cloudInference === 'FAIL'
          ? {
              value: String(v.counts.uniqueProtectedValues),
              sub: `Local masking completed (${v.counts.detectedOccurrences} occurrences); cloud request did not finish`,
            }
          : {
              value: String(v.counts.uniqueProtectedValues),
              sub: `${v.counts.detectedOccurrences} occurrences · ${v.counts.maskedTokensGenerated} tokens · AI: ${v.counts.aiProposalsReturned} proposals (${v.counts.aiVerifiedOccurrences} matches) · Rules: ${v.counts.ruleMatchedOccurrences} · Manual: ${v.counts.userManualTerms}`,
            };

  // Headline 2: Known Values Remaining (strictly reflects 4-state preSendLeakageCheck!)
  const remainingHeadline = (() => {
    if (c.preSendLeakageCheck === 'NOT_APPLICABLE') {
      return {
        value: 'N/A (Local-Only)',
        sub: 'No outbound cloud payload dispatched',
        tone: 'receipt-kpi-neutral',
      };
    }
    if (c.preSendLeakageCheck === 'FAIL' || liveLeakCount > 0) {
      const n = Math.max(liveLeakCount, c.preSendLeakageCheck === 'FAIL' ? 1 : 0);
      return {
        value: `${n} Blocked`,
        sub: 'Known/structured sensitive value detected pre-send',
        tone: 'receipt-kpi-error',
      };
    }
    if (c.preSendLeakageCheck === 'NOT_EXECUTED') {
      return {
        value: 'Not Executed',
        sub: 'Cloud send gate has not run yet',
        tone: 'receipt-kpi-neutral',
      };
    }
    return {
      value: '0',
      sub:
        c.cloudInference === 'PASS'
          ? 'Checked against known/structured patterns pre-send'
          : 'Pre-send check passed; cloud request did not complete',
      tone: 'receipt-kpi-ok',
    };
  })();

  // Headline 3: Local Token Restorations (strictly reflects 4-state localRestoration!)
  const restoredHeadline =
    c.localRestoration === 'NOT_APPLICABLE'
      ? { value: 'N/A', sub: 'Local-only run (no cloud tokens)' }
      : c.localRestoration === 'NOT_EXECUTED'
        ? { value: 'Not Verified', sub: 'Cloud response not restored' }
        : {
            value: String(v.counts.restoredTokens),
            sub: hasAnomalies
              ? `${v.counts.unknownPlaceholders} unknown · ${v.counts.missingPlaceholders} missing`
              : '0 unknown · 0 missing tokens',
          };

  // Independent 4-state ledger badges (TASK 02)
  const approvalBadge = formatCheckBadge(c.humanApprovalBinding, '✓ Verified (Single-Use Bound)');
  const leakCheckBadge =
    liveLeakCount > 0 && c.preSendLeakageCheck !== 'NOT_APPLICABLE'
      ? { text: '✕ Blocked — Known Value Detected (FAIL)', tone: 'badge-error' }
      : formatCheckBadge(c.preSendLeakageCheck, '✓ Checked — 0 Known Values Remaining (PASS)');
  const cloudBadge = formatCheckBadge(c.cloudInference, '✓ Completed (PASS)');
  const restorationBadge = formatCheckBadge(
    c.localRestoration,
    '✓ Restored Locally — 0 Anomalies (PASS)',
  );

  const anomalyTokensLabel =
    c.localRestoration === 'NOT_APPLICABLE'
      ? 'N/A (Local-Only)'
      : c.localRestoration === 'NOT_EXECUTED'
        ? 'Not Executed'
        : `${v.counts.unknownPlaceholders} unknown / ${v.counts.missingPlaceholders} missing`;

  const cloudTimeLabel = isLocalOnly
    ? `N/A (On-Device: ${v.elapsedMs} ms${v.firstChunkMs !== null ? `, TTFT ${v.firstChunkMs} ms` : ''})`
    : c.cloudInference === 'PASS'
      ? `${v.elapsedMs} ms`
      : `Not Completed (${v.elapsedMs} ms)`;

  return (
    <section
      id="privacy-receipt"
      className="panel panel-evidence"
      aria-labelledby="receipt-heading"
    >
      <div className="panel-header">
        <div className="panel-heading-group">
          <span className="eyebrow eyebrow-evidence">PRIVACY RECEIPT</span>
          <h2 id="receipt-heading" className="panel-title">
            Runtime Verification Record (Metadata Only · Schema v{receipt.schemaVersion})
          </h2>
        </div>
        <div className="receipt-header-actions">
          <span className={`badge ${receiptBadge.tone}`}>{receiptBadge.text}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void handleCopyJson()}
          >
            Copy Redacted Receipt JSON
          </button>
        </div>
      </div>

      {/* Cohesive Verification Record Card */}
      <div className="receipt-document" aria-live="polite">
        <div className="receipt-headline-row">
          <div className="receipt-kpi">
            <span className="kpi-label">Unique Values Protected</span>
            <span className="receipt-kpi-num">{protectedHeadline.value}</span>
            <span className="kpi-sub">{protectedHeadline.sub}</span>
          </div>

          <div className={`receipt-kpi ${remainingHeadline.tone}`}>
            <span className="kpi-label">Known Values Remaining</span>
            <span className="receipt-kpi-num">{remainingHeadline.value}</span>
            <span className="kpi-sub">{remainingHeadline.sub}</span>
          </div>

          <div className="receipt-kpi">
            <span className="kpi-label">Local Token Restorations</span>
            <span className="receipt-kpi-num">{restoredHeadline.value}</span>
            <span className="kpi-sub">{restoredHeadline.sub}</span>
          </div>
        </div>

        <dl className="receipt-ledger">
          <div className="ledger-row">
            <dt>Actual Inference Source</dt>
            <dd>
              <strong>{v.actualSource}</strong>{' '}
              <span className="muted-inline">
                (SDK raw: <code>{String(v.rawInferenceSource ?? 'none')}</code> · Requested:{' '}
                <code>{v.requestedMode}</code>)
              </span>
            </dd>
          </div>
          <div className="ledger-row">
            <dt>Pre-Send Leakage Check</dt>
            <dd>
              <span className={`badge ${leakCheckBadge.tone}`}>{leakCheckBadge.text}</span>
            </dd>
          </div>
          <div className="ledger-row">
            <dt>Single-Use Approval Verification</dt>
            <dd>
              <span className={`badge ${approvalBadge.tone}`}>{approvalBadge.text}</span>
            </dd>
          </div>
          <div className="ledger-row">
            <dt>Cloud Inference / Local Restoration</dt>
            <dd>
              <span className={`badge ${cloudBadge.tone}`}>{cloudBadge.text}</span>{' '}
              <span className={`badge ${restorationBadge.tone}`}>{restorationBadge.text}</span>
            </dd>
          </div>
          <div className="ledger-row">
            <dt>Unknown / Missing Tokens</dt>
            <dd>{anomalyTokensLabel}</dd>
          </div>
          <div className="ledger-row">
            <dt>Cloud Processing Time</dt>
            <dd>{cloudTimeLabel}</dd>
          </div>
          <div className="ledger-row">
            <dt>Status / Cancellation Kind</dt>
            <dd>
              <code>{v.status}</code> / <code>{v.cancellationKind}</code>
            </dd>
          </div>
        </dl>

        <div className="receipt-disclaimer">
          <strong>Important Scope Notice:</strong> This Privacy Receipt is an in-app runtime record
          containing metadata only (zero raw input, zero secret mappings, zero restored output). It
          is <strong>not</strong> an independent third-party audit, a cryptographic proof of
          non-leakage, or a guarantee of complete anonymization.
        </div>
      </div>

      <details className="details-box" style={{ marginTop: 14 }}>
        <summary className="details-summary">
          Technical Verification Details (SHA-256 Digest, Verified Scope &amp; Limitations)
        </summary>
        <div className="two-col" style={{ marginTop: 12 }}>
          <div className="subpanel">
            <h3>Verified by App Runtime (Schema v{receipt.schemaVersion})</h3>
            <dl className="kv-list">
              <dt>Approved Prompt SHA-256</dt>
              <dd>
                <code className="digest-code">
                  {v.approvedDigest ?? 'N/A (local-only or not dispatched)'}
                </code>
              </dd>
              <dt>Semantic Firewall Method</dt>
              <dd>
                <code>{v.semanticMethodUsed}</code>
              </dd>
              <dt>Independent Check States</dt>
              <dd>
                <code>
                  local={c.localSemanticAnalysis}, preSend={c.preSendLeakageCheck}, approval=
                  {c.humanApprovalBinding}, cloud={c.cloudInference}, restore={c.localRestoration}
                </code>
              </dd>
              <dt>Unified Counts</dt>
              <dd>
                <code>
                  aiProposals={v.counts.aiProposalsReturned}, aiOccurrences=
                  {v.counts.aiVerifiedOccurrences}, ruleOccurrences=
                  {v.counts.ruleMatchedOccurrences}, detectedOccurrences=
                  {v.counts.detectedOccurrences}, uniqueProtected={v.counts.uniqueProtectedValues},
                  tokensGenerated={v.counts.maskedTokensGenerated}, restored=
                  {v.counts.restoredTokens}
                </code>
              </dd>
              <dt>Unresolved AI Items at Send</dt>
              <dd>{v.unresolvedProposalsAtSend}</dd>
              <dt>Completed At</dt>
              <dd>
                <code className="wrap-code">{v.completedAt}</code>
              </dd>
            </dl>
          </div>

          <div className="subpanel">
            <h3>Not Verifiable by App Alone (Explicit Boundaries)</h3>
            <ul className="bullet-list">
              {receipt.notVerifiableByApp.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      </details>

      {copyStatus && (
        <p className="muted-sm" role="status" aria-live="polite" style={{ marginTop: 8 }}>
          {copyStatus}
        </p>
      )}
    </section>
  );
}
