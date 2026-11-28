# Phase 2 Real-Device Verification Evidence

## Summary Status (2026-11-26)
- **Verified Baseline:** Phase 2 Product UI (`npm run test` 40/40 PASS, `npm run test:e2e` 8/8 PASS mocked).
- **Functional E2E Status (Real Desktop Chrome 158):** **PASS (Basic Workflow)**
- **Responsive Layout Status (DevTools 319 × 680px Emulation):** **NEEDS IMPROVEMENT (NOT PASS — Phase 2.1 target)**
- **Verification Scope (Explicit Distinction):**
  - Basic functional UI/workflow check performed by project owner via real Chrome interaction, screenshots, Notepad++ clipboard paste test, and Privacy Receipt inspection.
  - **Distinct from:** Independent DevTools wire-level network auditing and comprehensive adversarial security testing (Gate G3, Phase 3).
  - **Mobile Emulation Distinction:** Chrome DevTools `319 × 680px` viewport emulation tests narrow-width CSS layout only; it does **not** verify or claim on-device Gemini Nano inference support on physical mobile devices (Android/iOS are unsupported by Chrome Prompt API).

## Observed Functional Results (Real Desktop Chrome 158)

| Check | Result | Observed Details |
|---|---|---|
| Product UI Startup | **PASS** | Dark Cybersecurity SaaS theme & 3-step layout rendered cleanly |
| Invoice Reminder Demo (`Pattern D × Stage 2`) | **PASS** | 5 sensitive spans extracted and highlighted inline |
| Detection Breakdown | **PASS** | AI: 5, Rules: 3 (overlapping with AI), Manual: 0; 5 masked tokens assigned |
| Trust Boundary Display | **PASS** | Local memory vs Sanitized Cloud Payload comparison rendered |
| S3 Leakage Check (Intentional Re-Introduction) | **PASS** | Re-introducing a known sensitive value blocked approval checkbox & send button in UI |
| Approved Cloud Inference (`ONLY_IN_CLOUD`) | **PASS** | Succeeded after removing leaked value (`actualSource: IN_CLOUD`, `elapsedMs: 3723`) |
| Local Secure Reconstruction | **PASS** | `restoredTokens: 6`, `unknownPlaceholders: 0`, `missingPlaceholders: 0` |
| Privacy Receipt & Technical Details | **PASS** | Receipt generated, Technical Verification Details expanded, Redacted Receipt JSON copied |
| Copy Restored Text | **PASS** | Plain text pasted successfully into Notepad++ |
| Clear Session | **PASS (with UI status bug noted)** | Session data cleared on screen; Device Model stayed `Ready`. **UI Defect Found:** STEP 3 top-right static badge `✓ Restored Locally · Plain Text Only` remained visible after Clear Session (targeted in Phase 2.1 TASK 09). |

## Captured Privacy Receipt (Redacted Metadata Only)

```yaml
requestedMode: ONLY_IN_CLOUD
actualSource: IN_CLOUD
rawInferenceSource: in_cloud
status: SUCCESS
cancellationKind: NONE
semanticMethodUsed: PATTERN_D_STAGE2
elapsedMs: 3723
firstChunkMs: null
approvedDigest: 4d49fe218c7aa46c175dd0384ef876d6c497846909a7a29c968751dc2571632b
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
completedAt: 2026-11-26T02:38:09.648Z
```

## Observed Responsive Defects (Chrome DevTools 319 × 680px — NOT PASS)
- Vertical card reflow occurred, **however** the following layout defects failed responsive acceptance:
  1. STEP 1 long status badge overflowed its parent card (`white-space: nowrap`).
  2. `Detected Sensitive Information` subpanel overflowed its parent card (`minmax(320px, 1fr)` > 319px).
  3. `Manual Protection` subpanel overflowed its parent card.
  4. Content area did not efficiently utilize available viewport width.
- **Remediation:** Addressed in Phase 2.1 (TASK 11) with automated Playwright overflow assertions across `319px`–`1920px`.
