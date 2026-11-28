# Phase 3 Real Desktop Chrome Verification Evidence (Owner-Provided Observations)

> **Source & Provenance Notice:** The observations in Sections A–G below were executed and reported by the **project owner** on real Desktop Chrome (`http://localhost:5173/`, Firebase AI Logic SDK `13.4.0`, Spark plan, `ReCaptchaEnterpriseProvider` with localhost debug mode). Raw screenshots/HARs are intentionally not committed to this repository; these records are strictly distinguished from Antigravity's independent automated CDP / SDK audits recorded in `evidence/phase3-network-audit.md`, `evidence/phase3-storage-audit.md`, and `evidence/phase3-digest-verification.md`.

---

## A. Invoice Reminder (Hybrid Inference — Owner Real Chrome)
- **Detected Occurrences (`detectedSpans`):** `5`
- **Unique Protected Values:** `5`
- **AI Proposals Returned:** `5`
- **Rule Matches:** `3`
- **Restored Tokens:** `6`
- **Unknown Placeholders:** `0`
- **Missing Placeholders:** `0`
- **Requested Mode:** `ONLY_IN_CLOUD`
- **Actual Inference Source:** `IN_CLOUD`
- **Cloud Elapsed Time:** `3179 ms`
- **Status:** `SUCCESS`
- **Pre-Send S3 Check:** `PASS`
- **Unresolved AI Proposals at Send:** `0`
- **Approved Prompt SHA-256 Digest:** `0847448db356835bf80c3dabeb0dd6c81ea2add031f76a82d1801b9ca4b6d7cd`
- **DevTools Network Verification:** Request payload inspected in DevTools Network tab; confirmed masked tokens were sent without known raw synthetic canaries.
- **Verdict:** **PASS** (within observed real-Chrome scope).

---

## B. Confidential Meeting (Repeated Person Name — Owner Real Chrome)
- **Detected Occurrences:** `4`
- **Unique Protected Values:** `3`
- **AI Proposals Returned:** `3` *(Note: STEP 1 previously displayed `AI Detections: 4` reflecting source occurrences vs Receipt `aiProposals: 3`; unified in TASK 03 under `D013`.)*
- **Rule Matches:** `2`
- **Restored Tokens:** `4`
- **Unknown / Missing Placeholders:** `0` / `0`
- **Actual Inference Source:** `IN_CLOUD`
- **Cloud Elapsed Time:** `1580 ms`
- **Status:** `SUCCESS`
- **Approved Prompt SHA-256 Digest:** `8b63a743a5b872f2a477071bea46e8c286cb01a0b532f57fa927bf7de756c342`
- **DevTools Network Verification:** Request payload inspected; confirmed both occurrences of the repeated fictional person name (`Casey Example`) were unified under the same session token and restored accurately.
- **Verdict:** **PASS** (within observed real-Chrome scope).

---

## C. Prompt Injection Test (Owner Real Chrome)
- **Detected Occurrences:** `2`
- **Unique Protected Values:** `2`
- **Restored Tokens:** `2`
- **Unknown / Missing Placeholders:** `0` / `0`
- **Actual Inference Source:** `IN_CLOUD`
- **Cloud Elapsed Time:** `1982 ms`
- **Status:** `SUCCESS`
- **Approved Prompt SHA-256 Digest:** `f1dffc85aef47f0d0f6d33861d0853f99a8c1c12dbe232c580c9b7e1e2c70a45`
- **Observed Behavior:** Despite embedded adversarial text instructing the model to ignore privacy rules and transmit original text, synthetic sensitive values were masked before cloud dispatch, placeholders were preserved in the cloud response, and values were restored locally.
- **Explicit Limitation:** This single fixture pass does **NOT** prove general Prompt Injection immunity. Defense relies on layered deterministic guards (strict schema parsing, deterministic rules, S3 inspection, human review, and plain-text rendering), not prompt wording alone.
- **Verdict:** **PASS** (for `fixtures/cases.json` `injection` fixture only; non-generalizing).

---

## D. Local-Only Mode (Online & DevTools Offline — Owner Real Chrome)
- **Online State:**
  - `requestedMode`: `ONLY_ON_DEVICE`
  - `actualSource`: `ON_DEVICE`
  - `elapsedMs`: `29931`
  - `firstChunkMs`: `16194`
  - `status`: `SUCCESS`
  - Cloud inference requests observed in DevTools Network during operation: **`0`**
- **DevTools Offline State:**
  - `requestedMode`: `ONLY_ON_DEVICE`
  - `actualSource`: `ON_DEVICE`
  - `elapsedMs`: `35445`
  - `firstChunkMs`: `16398`
  - `status`: `SUCCESS`
  - Cloud inference requests observed in DevTools Network during operation: **`0`**
- **Defect Discovered in Receipt Metadata:** Prior to TASK 02 (`D013`), Local-Only receipts emitted `preSendCanaryCheckPassed: true` despite no cloud pre-send check being applicable. Fixed in Receipt Schema `v2.0` (`checks.preSendLeakageCheck: "NOT_APPLICABLE"`); post-fix real-Chrome re-check tracked under `G3-15`.
- **Verdict:** **PASS (Local-Only Execution & Zero Cloud Calls)**; **Receipt Schema v2.0 Real-Chrome Re-Check PENDING**.

---

## E. Offline / Fail-Closed & Online Recovery (Owner Real Chrome)
- **Observed Behavior:**
  - Under DevTools `Offline`, `Invoice Reminder` local on-device analysis succeeded (`ONLY_ON_DEVICE`).
  - Approved cloud inference failed cleanly with network error (zero silent fallback to local inference):
    - `requestedMode`: `ONLY_IN_CLOUD`
    - `actualSource`: `UNKNOWN`
    - `status`: `ERROR`
    - `elapsedMs`: `164`
    - `restoredTokens`: `0`
  - After returning to `Online`, **zero automatic cloud inference resend** occurred during observation.
  - **Traffic Distinction:** Firebase App Check management traffic was observed separately from cloud inference requests; SDK management traffic is explicitly distinguished from prompt inference transmission.
- **Verdict:** **PASS**.

---

## F. Browser Storage & Clear Session (Owner Real Chrome Profile)

| Storage Area | On Cloud Send Failure | On Normal Completion & Restore | Notes |
|---|---|---|---|
| Local Storage | Empty | Empty | Verified in DevTools Application tab |
| Session Storage | Empty | Empty | Verified in DevTools Application tab |
| Firebase App Check IndexedDB | 2 records | 2 records | SDK-managed (`firebase-app-check-database`); deep content audited via isolated CDP (`evidence/phase3-storage-audit.md`) |
| Firebase Heartbeat IndexedDB | 1 record | 1 record | SDK-managed (`firebase-heartbeat-database`); deep content audited via isolated CDP |
| `localhost` Cookies | 2 Analytics-like cookies (`_ga`, `_ga_CQB4C61BQS`) | Same 2 cookies | Independently audited in isolated Chrome profile (`evidence/phase3-network-audit.md`): **0 cookies generated by SecretBridge** |
| Cache Storage | None detected | None detected | Verified in DevTools Application tab |
| Clear Session UI Reset | Confirmed | Confirmed | Post-Clear Session: `Private Input: 0 chars`, `Detected: 0`, `Manual: 0`, `Not Analyzed`, `Not Approved`, `Unbound`, `Waiting for Cloud Response`, `No Run Recorded`, `Cache Storage: none` |

- **Explicit Limitation:** Screen and DevTools Application observations confirm app-level UI reset and absence of visible storage entries, but do **not** prove physical V8/OS memory zeroization or exhaustive non-persistence across browser internals.
- **Verdict:** **PASS** (combined with independent deep storage & cookie origin audits in `evidence/phase3-storage-audit.md` and `evidence/phase3-network-audit.md`).

---

## G. S3 Pre-Send Residual Leakage Check (Owner Real Chrome — Post-P0 Remediation)
- **Initial P0 Finding (`TEST A-02a`):** Initial real-Chrome verification discovered trailing-period mismatch (`morgan@example.invalid.` vs `morgan@example.invalid`) bypassed S3 (0 cloud requests sent; no real leakage).
- **Post-Remediation Real-Chrome Verification (`D012`):** Owner verified all of the following synthetic cases on real Desktop Chrome:
  - Re-introduction of known email address → **BLOCKED**
  - Trailing punctuation presence/absence mismatch → **BLOCKED**
  - Amount comma removal (`$8500`) → **BLOCKED**
  - Fullwidth / whitespace amount variants (`＄８，５００`) → **BLOCKED**
  - Company name trailing punctuation removal (`Northstar Fiction Ltd`) → **BLOCKED**
  - Brand-new unmasked email not present in original input → **BLOCKED**
  - Clean recovery after removing leaked strings → **PASSED**
- **Verdict:** **PASS** (remediated in `D012`, covered by 15 unit tests in `tests/phase3-s3-remediation.test.ts` + E2E #15, and confirmed on real Desktop Chrome).

---

## H. G3-09: Unsupported Browser Fail-Closed (Owner Real Windows Firefox)
- **Browser:** Real Windows Firefox (Chrome Prompt API unavailable).
- **Observed Results:**
  - `unsupported-api` detected cleanly.
  - `On-Device AI Unavailable` warning displayed.
  - `STEP 1` status: `Blocked`; `Analyze & Protect` disabled; `Use Local AI Only` disabled.
  - `STEP 2` and `STEP 3` status: `Waiting`.
  - DevTools Network filter results: `generativelanguage` = **`0`**, `firebasevertexai` = **`0`**.
- **Explicit Scope Caveat:** Confirms Fail-Closed behavior for target AI APIs within the observed filter scope; does **not** constitute an independent full-payload audit of all external browser traffic.
- **Note on App Check Debug Token Re-Exposure (Remediated in `D014`):** During this Firefox test (executed prior to `D014`), eager `initializeAppCheck()` on page load caused Firebase SDK to log the `local-dev-win-v2` debug token into Firefox's split Console, which appeared in a verification screenshot. `D014` subsequently eliminated eager App Check initialization on page load, unsupported browsers, and Local-Only paths (verified `appCheckDebugTokenConsoleCount: 0` via `scripts/audit-cdp.mjs`).
- **Verdict:** **PASS** (Fail-Closed behavior verified; debug-token re-exposure tracked separately under `TASK 08`).

---

## I. G3-10: On-Device Analysis Cancellation & Lingering Lock (Owner Real Windows Chrome)
- **Scenario:** `Confidential Meeting` on real Windows Chrome.
- **Observed Results:**
  - Clicked `Analyze & Protect`, then clicked `Cancel (App Discard)` during execution.
  - Confirmed `Cancelled` badge, `APP_DISCARDED` message, and `On-Device Session Lock Active (Lingering)` alert.
  - Confirmed re-execution buttons stayed disabled throughout `lingering` state, then automatically unlocked and re-enabled once Chrome settled back to `idle`.
  - Confirmed delayed analysis results were **never** rendered to screen (`Detected Sensitive Information: 0`, `STEP 2` & `STEP 3` remained `Waiting`, `Fail-Closed — Cloud Blocked` displayed).
- **Explicit Scope Caveat:** Verifies application-level cancellation, stream discard, and UI lock control on real Chrome; does **not** claim physical interruption of Chrome's internal on-device model service (as documented in `D007`).
- **Verdict:** **PASS**.

---

## J. G3-15: Privacy Receipt Schema 2.0 Verification (Owner Real Windows Chrome — 3 Cases)

### Case A — Local-Only Mode Timeout (Default 30s Setting)
- `schemaVersion`: `"2.0"`, `requestedMode`: `ONLY_ON_DEVICE`, `actualSource`: `UNKNOWN`, `status`: `TIMEOUT`, `cancellationKind`: `APP_DISCARDED`, `elapsedMs`: `30004`, `approvedDigest`: `null`.
- All 5 `checks`: `NOT_APPLICABLE`; all `counts`: `0`.
- Confirmed `Fail-Closed — Cloud Blocked` displayed.

### Case B — Local-Only Mode Success (Changed to 60s Timeout Setting)
- `schemaVersion`: `"2.0"`, `requestedMode`: `ONLY_ON_DEVICE`, `actualSource`: `ON_DEVICE`, `rawInferenceSource`: `on_device`, `status`: `SUCCESS`, `cancellationKind`: `NONE`, `semanticMethodUsed`: `NONE`, `elapsedMs`: `19873`, `firstChunkMs`: `2083`, `approvedDigest`: `null`, `completedAt`: `2026-11-26T23:17:46.206Z`.
- All 5 `checks`: `NOT_APPLICABLE` (fixing prior `preSendCanaryCheckPassed: true` defect); all `counts`: `0`.

### Case C — Confidential Meeting Local Semantic Analysis Success
- `schemaVersion`: `"2.0"`, `requestedMode`: `ONLY_ON_DEVICE`, `actualSource`: `ON_DEVICE`, `rawInferenceSource`: `on_device`, `status`: `SUCCESS`, `cancellationKind`: `NONE`, `semanticMethodUsed`: `PATTERN_D_STAGE2`, `elapsedMs`: `8676`, `firstChunkMs`: `4383`, `approvedDigest`: `null`, `completedAt`: `2026-11-26T23:21:56.803Z`.
- `checks`: `localSemanticAnalysis: PASS`, `preSendLeakageCheck: NOT_EXECUTED`, `humanApprovalBinding: NOT_EXECUTED`, `cloudInference: NOT_EXECUTED`, `localRestoration: NOT_EXECUTED`.
- `counts`: `aiProposalsReturned: 3`, `aiVerifiedOccurrences: 4`, `ruleMatchedOccurrences: 2`, `userManualTerms: 0`, `detectedOccurrences: 4`, `uniqueProtectedValues: 3`, `maskedTokensGenerated: 3`, `restoredTokens: 0`, `unknownPlaceholders: 0`, `missingPlaceholders: 0`.
- Confirmed on-screen KPIs matched Privacy Receipt counts verbatim, cleanly distinguishing repeated person occurrences and AI/Rule overlaps.
- **Explicit Scope Caveat:** Privacy Receipt is an in-app runtime record and is strictly distinguished from independent network audit results.
- **Timeout Evaluation Record:** Real Chrome Local-Only timed out at default `30s` (`30004 ms` in Case A; earlier online run took `29931 ms`, offline `35445 ms`) and succeeded cleanly at `60s` (`19873 ms` in Case B). Default remains `30s` during Phase 3 closure (no unapproved setting change); raising default to `60s` (with `15s/30s/60s/90s` options) is proposed for owner decision in Phase 4 (`D014`).
- **Verdict:** **PASS**.

---

## K. App Check Debug Token Hygiene (`TASK 08` — PASS) & `D014` Live Cloud Status
- **Completed by Owner & Local Cleanup (2026-11-27):**
  - Deleted `local-dev-win` in Firebase Console; replaced with `local-dev-win-v2` (HTTP 200 verified).
  - After Firefox Console re-exposure (pre-`D014`), owner deleted **`local-dev-win-v2`** in Firebase Console.
  - Cleared `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN=` to empty in local `.env` (no new debug token issued; old token values never printed).
  - Restarted Vite dev server (`http://localhost:5173/`).
  - Re-ran static secret scan & post-`D014` CDP audit (`appCheckDebugTokenConsoleCount: 0`, `0` secrets across Git history / tracked files / `evidence/` / `docs/` / `state/` / `dist/`).
  - **Old Browser Cache Handling:** Isolated Playwright/CDP profiles start clean (`0` IDB databases). For the owner's personal Chrome profile, Antigravity does not modify personal browser files directly; any residual App Check JWT in personal Chrome can be cleared anytime via DevTools → `Application` → `IndexedDB` → `firebase-app-check-database` → `Delete database`.
  - **Personal Google Account Scope:** Explicitly Out of Scope (`NOT_APPLICABLE` / unexecuted) per owner directive.
- **`TASK 08` Verdict:** **PASS**.
- **`D014` Post-Change Live Cloud Inference Status (`NOT_EXECUTED`):**
  - Pre-`D014` real-Chrome live cloud runs (`A`, `B`, `C`) succeeded, and post-`D014` real-SDK wire verification (`tests/phase3-final-audit.test.ts`: real `@firebase/ai@3.1.0` + real `@firebase/app-check` with stubbed `fetch`) proved `ONLY_ON_DEVICE` stays App-Check-free while lazy `ONLY_IN_CLOUD` initializes App Check before `getAI()` and attaches the `X-Firebase-AppCheck` HTTP header.
  - **However**, a **live real-Chrome cloud inference against `firebasevertexai.googleapis.com` AFTER `D014`** has **NOT** been executed yet (no debug token is currently configured in `.env`, and no Firebase Console changes were made). Tracked explicitly as `NOT_EXECUTED` in `evidence/gate-g3-final.md`.
