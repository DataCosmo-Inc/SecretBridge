# Phase 3 Independent Network & Cookie Origin Audit Evidence (TASK 04 & TASK 07)

## Audit Methodology & Scope Boundaries
- **Tooling:** Automated independent Chrome DevTools Protocol (`Network.enable`, `Network.requestWillBeSent`, `Network.responseReceivedExtraInfo`, `Network.getAllCookies`) via `scripts/audit-cdp.mjs` (Node `v24.19.0`, Playwright Chrome headless, brand-new isolated browser contexts — **never reading or altering the user's existing Chrome profile**).
- **Two Strictly Separated Execution Modes:**
  1. **Mode 1 — Real Live App (`http://localhost:5173/`, real Firebase SDK `13.4.0` + `ReCaptchaEnterpriseProvider` App Check):** Independent CDP capture of actual Firebase / App Check / reCAPTCHA Enterprise network requests and cookies in a fresh isolated Chrome profile.
  2. **Mode 2 — Full 12-Scenario Lifecycle Audit (`VITE_E2E_MOCK=1`, `http://127.0.0.1:4175/`):** Independent CDP capture across initial load, model init, local analysis, pre-approval, S3 block, approval + cloud send, restoration, cloud failure, Local-Only, offline/online recovery, and Clear Session. *(Explicitly marked Mocked Harness; never substituted for real Gemini Nano / real Gemini Cloud execution.)*
- **Redaction Policy:** Raw HAR files and unredacted logs are **not** saved to Git. No API keys, App Check tokens, debug tokens, or cookie values are recorded.
- **Explicit Scope Limitation (CDP vs OS/Browser Level):** Chrome DevTools Protocol observes page/context-initiated HTTP/Fetch/XHR/script requests and browser cookie jar entries for the inspected context, but does **not** audit Chrome's internal binary component/model-download channels, OS-level network stacks, or installed third-party extensions in other browser profiles.

---

## 1. TASK 04 — Independent Cookie Origin Investigation (`_ga`, `_ga_CQB4C61BQS`)

### 1.1 Static Source, Dependency & Production Bundle Audit
- **`src/`, `index.html`, `package.json`:** **0 occurrences** of `firebase/analytics`, `getAnalytics`, `google-analytics`, `googletagmanager`, `gtag(`, `measurementId`, `_ga`, `_ga_CQB4C61BQS`, `doubleclick`, or external font URLs.
- **Firebase Initialization (`src/ai/firebase.ts`):** Imports ONLY `firebase/app`, `firebase/ai`, and `firebase/app-check` (`ReCaptchaEnterpriseProvider`). Does NOT configure `measurementId` or call `getAnalytics`.
- **Production Bundle (`dist/assets/index-C4_TaVa7.js`):** Inspected all string hits:
  - `DoubleClick` → React DOM's `onDoubleClick` / `onDoubleClickCapture` synthetic event names.
  - `@firebase/analytics` → `@firebase/app` internal component-name registry string constant (module is NOT bundled or executed).
  - `googletagmanager` → `@firebase/util` internal TrustedTypes allowlist string constant (never fetched or executed).
  - Zero Analytics initialization code or beacon endpoints exist in `dist/`.

### 1.2 Isolated Fresh Chrome Profile Reproduction (`http://localhost:5173/` — Real Firebase + App Check)
Executed `node scripts/audit-cdp.mjs` (Mode 1) on 2026-11-27:
- **Cookies before navigation (`Network.getAllCookies`):** `0` (`[]`)
- **Cookies after full load + 5s App Check / reCAPTCHA Enterprise settle:** **`0` (`[]`)**
  - `localhost` cookies: **`0`**
  - `_ga` / `_ga_CQB4C61BQS` cookies anywhere: **`0`**
  - `Set-Cookie` response headers observed: **`0`**
- **Cookies after `Clear Session`:** **`0` (`[]`)**
- **Cookies across full 12-scenario lifecycle (Mode 2):** **`0`**

### 1.3 Verified Conclusion (TASK 04)
- **Fact:** SecretBridge (including its live Firebase `13.4.0` AI Logic + App Check `ReCaptchaEnterpriseProvider` setup) creates **zero cookies** on `localhost` and makes **zero requests** to Google Analytics or Google Tag Manager.
- **Boundary on Attribution:** Because a clean isolated Chrome profile running live SecretBridge produces `0` `_ga` cookies and `0` Analytics requests, the `_ga` and `_ga_CQB4C61BQS` cookies observed in the owner's existing Chrome profile are **empirically verified NOT to originate from SecretBridge**. Because browser `localhost` cookies are shared across ports and past sessions within the same profile, the specific external origin app that previously set those cookies in the owner's profile remains **undetermined / outside SecretBridge's audit scope** (not asserted without evidence). Existing user profile cookies were **not** modified or deleted.

---

## 2. TASK 07 — Independent External Network Classification

### 2.1 Mode 1 (Pre-`D014` Eager Init & Post-`D014` Lazy Cloud App Check Separation)
Executed `node scripts/audit-cdp.mjs` against live `http://localhost:5173/` in fresh isolated Chrome contexts:

| Run | Total Reqs | Local Dev Origin | `recaptcha-enterprise` | `firebase-app-check` | `firebase-ai-logic` | Analytics / Fonts / Other | Debug Token Console Logs | Canary Hits |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Pre-`D014` (2026-11-27 01:11, eager init)** | 44 | 39 | 3 (`google.com`, `gstatic.com`) | 2 (`content-firebaseappcheck.googleapis.com`) | **0** | **0** | *(eagerly invoked)* | **0** |
| **Post-`D014` (2026-11-27 08:35, lazy cloud App Check)** | 39 | 39 | **0** | **0** | **0** | **0** | **`0`** | **0** |

- **Security Improvement Verified (`D014`):** Separating `getOrInitOnDeviceFirebaseAI()` (`secretbridge-local`, no App Check) from lazy `getOrInitCloudFirebaseAI()` (`[DEFAULT]`, App Check initialized before `getAI()` ONLY on explicit `Approve & Send to Cloud`) reduced external network requests on page load, unsupported browsers, and Local-Only workflows to **`0`**, reduced IndexedDB creation on load/unsupported browsers to **`0`**, and reduced App Check debug token console output on load/unsupported browsers to **`0`**!
- **Real Cloud App Check Verification Note:** When the user explicitly approves a cloud request (`ONLY_IN_CLOUD`), `getOrInitCloudFirebaseAI()` initializes `ReCaptchaEnterpriseProvider` before `getAI(cloudApp)` so `AIService.appCheck` binds non-null and attaches `X-Firebase-AppCheck` (production Fraud Defense enforcement attestation remains Gate G4).

### 2.2 Mode 2: 12-Scenario Full Lifecycle CDP Audit (`VITE_E2E_MOCK=1`) + Owner Real Chrome Corroboration
- **External UI/CDN/Font/Analytics requests across all 12 lifecycle states (CDP Mode 2):** **`0`** (`externalRequestCount: 0`).
- **Pre-approval / Local-Only / S3-blocked / Offline / Online-Recovery cloud inference requests:**
  - Automated E2E #2, #8, #11, #15, #17: **`0`** unauthorized cloud calls; **`0`** automatic resends after `offline` → `online` transition.
  - Owner Real Chrome (`evidence/phase3-real-chrome.md` A–G): **`0`** cloud inference calls during local analysis, S3 block, Local-Only (online & offline), and online recovery; exact masked payload confirmed in DevTools Network for Invoice, Meeting, and Injection runs; App Check management traffic explicitly distinguished from `firebasevertexai.googleapis.com` cloud inference traffic.
