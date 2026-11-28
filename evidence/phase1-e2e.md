# Phase 1 End-to-End Real-Device Verification Evidence

## Summary Status (2026-11-26)
- **Verified Git Checkpoint:** `62ba19a` (`feat(phase1): core semantic firewall, fail-closed cloud gateway, restoration, and verification UI`)
- **Verification Scope (Explicit Distinction):**
  - Basic End-to-End real desktop Chrome verification performed by project owner based on live UI operation, screenshots, and generated Privacy Receipt.
  - **Distinct from:** Independent DevTools wire-level network/storage auditing across all adversarial scenarios (scheduled for Gate G3 in Phase 3) and automated mocked unit/E2E tests (G1/G2).

## Observed End-to-End Results (Real Desktop Chrome 158)

| Step / Check | Result | Observed Details |
|---|---|---|
| Gemini Nano Device Model Init | **PASS** | Ready (`4 ms`) |
| Local Semantic Firewall (`Pattern D × Stage 2`) | **PASS** | 5 sensitive items extracted (`aiProposals: 5`) |
| Deterministic Rule Detector | **PASS** | 3 matches (`ruleMatches: 3`, overlapping with AI detections merged cleanly) |
| Manual Protection | **PASS** | `0` manual terms required on invoice fixture |
| Tokenization Engine | **PASS** | 5 unique masked tokens assigned (`maskedTokens: 5`) |
| Sanitized Cloud Payload Generation | **PASS** | Generated cleanly with revision tracking |
| S3 Pre-Send Leakage Check (Intentional Re-Introduction) | **PASS** | Re-introducing a known sensitive value triggered S3 Outbound Leakage Check; approval checkbox and Approve & Send button were disabled |
| Approved Cloud Inference (`ONLY_IN_CLOUD`) | **PASS** | After removing the re-introduced value and approving, cloud inference succeeded (`actualSource: IN_CLOUD`, `elapsedMs: 6256`) |
| Local Secure Reconstruction | **PASS** | Restored locally (`restoredTokens: 6`, `unknownPlaceholders: 0`, `missingPlaceholders: 0`) |
| Privacy Receipt Generation | **PASS** | Metadata-only receipt generated with SHA-256 digest of approved sanitized logical prompt |
| Clear Session | **PASS** | All session UI data cleared; Device Model remained `Ready` |

## Captured Privacy Receipt (Redacted Metadata Only)

```yaml
requestedMode: ONLY_IN_CLOUD
actualSource: IN_CLOUD
rawInferenceSource: in_cloud
status: SUCCESS
cancellationKind: NONE
semanticMethodUsed: PATTERN_D_STAGE2
elapsedMs: 6256
approvedDigest: 1e89e4787546ec99b5232b95979ecc76386b09ded6abcc6bafbd4fa224b489d8
preSendCanaryCheckPassed: true
unresolvedProposalsAtSend: 0
detectedSpans: 5
aiProposals: 5
ruleMatches: 3
userManualTerms: 0
maskedTokens: 5
restoredTokens: 6
unknownPlaceholders: 0
missingPlaceholders: 0
completedAt: 2026-11-26T00:50:34.883Z
```

## Notes Carried into Phase 2
- UI trust-boundary labels (e.g., `LOCAL ONLY — NEVER LEAVES BROWSER`) will be refined in Phase 2 to accurately describe app-controlled on-device processing without implying absolute leakage prevention.
- Independent wire-level adversarial network checks (Gate G3) and production Fraud Defense App Check attestation (Gate G4) remain explicitly tracked as not yet executed.
