# Phase 2.1 Real-Device Verification Evidence

## Summary Status (2026-11-26)
- **Verified Baseline:** Phase 2.1 Final Product Design Polish (`npm test` 41/41 PASS, `npm run test:e2e` 10/10 PASS mocked, `npm run build` PASS).
- **Basic Real Desktop Chrome E2E Status:** **PASS (Observed Items Listed Below)**
- **Unconfirmed Items Status:** **NOT CONFIRMED / NOT PASS** (carried into Phase 3 / Gate G3 verification — explicitly listed below).
- **Design Status:** **FROZEN** after Phase 2.1; subsequent changes restricted to security issues, critical bugs, or misleading display fixes.

## Confirmed Items (Real Desktop Chrome 158)

| Check | Result | Observed Details |
|---|---|---|
| Executive Hero & Brand Design | **PASS** | New compact Hero (`Powerful AI. Less disclosure.`) and brand identity rendered cleanly |
| Expanded Desktop Workspace Width | **PASS** | Wider 1440px max-width workspace rendered without cramped columns |
| Simplified Action Button Labels | **PASS** | `Enable Local AI`, `Analyze & Protect`, `Use Local AI Only`, `Approve & Send to Cloud`, `Copy Completed Response` verified |
| Local AI Initialization | **PASS** | `Ready` (`13ms`) |
| Local Sensitive Information Extraction (`Pattern D × Stage 2`) | **PASS** | 5 sensitive spans extracted (`aiProposals: 5`, `ruleMatches: 3`, `userManualTerms: 0`) |
| Detection Summary Display | **PASS** | Deduplicated KPI counters displayed cleanly |
| Source Highlighting | **PASS** | Original sensitive spans highlighted inline in STEP 1 |
| Advanced Settings & 60s Timeout | **PASS** | Collapsible `Advanced Settings` disclosure and 60s timeout option displayed |
| Continue to Payload Review | **PASS** | Guided navigation cue rendered in STEP 1 without auto-approval or auto-send |
| Trust Boundary 3-Region Display | **PASS** | Local / SecretBridge Security Gateway / Cloud 3-column boundary rendered |
| S3 Leakage Check Block on Re-Introduction | **PASS** | Re-introducing a known sensitive value triggered S3 block display |
| Human Approval & Payload Binding Block | **PASS** | Independent Gateway status badges blocked Human Approval & Payload Binding during S3 leak |
| Cloud Inference (`ONLY_IN_CLOUD`) | **PASS** | Succeeded after removing leaked value (`actualSource: IN_CLOUD`, `elapsedMs: 1955`) |
| Local Secure Reconstruction | **PASS** | Restored locally (`restoredTokens: 6`, `unknownPlaceholders: 0`, `missingPlaceholders: 0`) |
| Cloud & Restored Side Highlights | **PASS** | Token highlights in Cloud Response and restored value highlights in Restored Response rendered |
| Privacy Receipt Generation | **PASS** | Cohesive verification receipt rendered with app-verified metadata & non-verifiable boundaries |
| Redacted Receipt JSON Copy | **PASS** | Copy action succeeded |
| Clear Session Screen Erasure | **PASS** | Session data cleared from UI |
| Clear Session Status Reset | **PASS** | Step statuses properly reset after Clear Session (fixing Phase 2 stale `Restored Locally` badge) |
| Narrow Viewport Initial Layout Overflow | **PASS** | Initial narrow-screen overflow defects from Phase 2 resolved |
| Footer Clipboard Retention Notice | **PASS** | Explicit OS clipboard retention notice displayed in footer |

## Captured Privacy Receipt (Redacted Metadata Only)

```yaml
requestedMode: ONLY_IN_CLOUD
actualSource: IN_CLOUD
rawInferenceSource: in_cloud
status: SUCCESS
cancellationKind: NONE
semanticMethodUsed: PATTERN_D_STAGE2
elapsedMs: 1955
firstChunkMs: null
approvedDigest: 458af4a4c0f22499864fa018107b0f69732ebcbb99b9070ccec8e4415f8392a8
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
completedAt: 2026-11-26T03:41:58.888Z
```

## Unconfirmed Items (NOT PASS — Carried Into Phase 3 / Gate G3)

The following items were **NOT confirmed on real Chrome** during the Phase 2.1 basic check and are explicitly **NOT PASS**:

| Item | Status | Phase 3 Plan |
|---|---|---|
| Hover & keyboard-focus synchronized highlight between Cloud Response and Restored Response (real Chrome interaction) | **NOT CONFIRMED** | Verify in Phase 3 real Chrome walkthrough (alongside `G3-01` / `G3-12`) |
| Inline clipboard retention notice displayed upon clicking `Copy Completed Response` (real Chrome interaction) | **NOT CONFIRMED** | Verify in Phase 3 real Chrome walkthrough (alongside `G3-01` / `G3-11`) |
| Narrow viewport (`319 × 680px`) post-completion display states (all cards populated after cloud inference & restoration) | **NOT CONFIRMED** | Verify in Phase 3 real Chrome DevTools narrow emulation after completing `G3-01` |
| On-device AI inference on physical mobile hardware (Android/iOS) | **NOT CONFIRMED (Out of Scope / Unsupported)** | Chrome Prompt API is desktop-only; mobile devices are explicitly unsupported and must fail closed |
| Independent wire-level DevTools Network audit for Phase 2.1 | **NOT CONFIRMED** | Execute as `G3-06` in Phase 3 real Chrome verification |
