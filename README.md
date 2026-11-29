# SecretBridge

**Powerful AI. Less disclosure.**

> **SecretBridge uses on-device AI not merely as an alternative to cloud AI, but as a privacy protection layer that makes cloud AI safer to use.**

Built on **Firebase AI Logic** (`ONLY_ON_DEVICE` Gemini Nano + `ONLY_IN_CLOUD` Gemini Cloud), SecretBridge creates an explicit, human-approved, and verifiable disclosure boundary in the browser: inspect and mask sensitive context locally, review the exact logical prompt before anything crosses to the cloud, restore private details locally, and audit each run with a metadata-only **Privacy Receipt (Schema 2.0)**.

---

## Live Demo

- **Production Web App (Firebase Hosting):** https://secretbridge.web.app
- **Devpost Submission (`#BuildHybridAI 2026`):** https://devpost.com/software/secretbridge *(Formally submitted `2026-11-29 JST`)*
- **Public Source Repository (GitHub):** https://github.com/DataCosmo-Inc/SecretBridge
- **Demo Video (YouTube, <= 3 min, English):** https://youtu.be/B_LbwK-BmCg *(Public; unauthenticated playback & English subtitles confirmed)*
- **YouTube Channel:** https://www.youtube.com/@DataCosmo
- **Track:** Firebase Hybrid AI Hackathon (`#BuildHybridAI 2026`) — Web / Desktop Chrome
- **License:** [Apache-2.0](./LICENSE) · **Release Provenance:** Generated from verified Release Candidate `5b8d8bb` (private development history retained separately)

---

## The Problem

Everyday knowledge work—drafting overdue invoice emails, polishing executive summaries, or revising meeting notes—often pushes people to paste raw names, company names, email addresses, financial figures, and internal reference IDs directly into cloud AI assistants. Doing so discloses far more sensitive context than the drafting task actually requires.

Purely on-device models keep data local, but smaller client-side models have narrower reasoning capability and slower long-form generation on entry-level GPUs. Users are forced into an all-or-nothing choice between raw cloud disclosure and limited local output.

---

## Our Approach

SecretBridge replaces that binary tradeoff with a **3-step, local-first, fail-closed Trust Boundary**:

1. **STEP 1 — Protect (On-Device Only):** Local Gemini Nano (`InferenceMode.ONLY_ON_DEVICE`) and deterministic TypeScript rules scan private text strictly in browser memory, refine extraction boundaries, support user **Manual Protection**, and replace verified spans with random, collision-safe session tokens (`[[SB_<HEX>_<KIND>_<N>]]`).
2. **STEP 2 — Collaborate (Explicit Human Approval & S3 Guard):** You inspect the exact complete logical prompt (including its anti-injection instruction wrapper). A category-aware **S3 Pre-Send Leakage Check** blocks re-introduced sensitive values (including punctuation, case, fullwidth, compact-amount, and phone-digit variants) as well as newly typed emails, phones, or UUIDs. Sending requires explicit, single-use human approval bound to the prompt's revision and **SHA-256 digest**.
3. **STEP 3 — Restore (Local Reconstruction & Privacy Receipt):** The cloud response (`InferenceMode.ONLY_IN_CLOUD`) is rendered strictly as inert plain text (never HTML). Known tokens are restored locally in a single pass with synchronized cloud-to-restored highlighting, while unknown, altered, or omitted placeholders raise explicit warnings.

---

## Why Hybrid AI Matters

**SecretBridge uses on-device AI not merely as an alternative to cloud AI, but as a privacy protection layer that makes cloud AI safer to use.**

- **Why on-device AI alone is not enough:** Complex drafting and reasoning benefit from cloud-scale Gemini models (`3.8 s` cloud response vs. `37.8 s` local-only freeform generation on a 2 GB VRAM GPU).
- **Why cloud AI alone is not enough:** Sending raw private text to the cloud to ask it to redact itself defeats the purpose of privacy minimization.
- **Why Firebase AI Logic Hybrid SDK fits:** Running `ONLY_ON_DEVICE` and `ONLY_IN_CLOUD` as two explicitly isolated model paths inside the official Firebase JS SDK lets local Gemini Nano act as an in-browser semantic firewall before any approved, minimized prompt ever reaches Gemini Cloud—while **Local-Only Mode** remains one click away when zero cloud contact is required.

---

## Architecture and Trust Boundary

```mermaid
flowchart LR
  subgraph Device["Your Device / Browser Memory (Zero Persistence)"]
    Raw["Private Input"] --> LocalApp["FirebaseApp: secretbridge-local\nONLY_ON_DEVICE (No App Check)"]
    Raw --> Rules["Deterministic Rules\n& Manual Protection"]
    LocalApp --> Merge["Boundary Refinement\n& UTF-16 Exact Verifier"]
    Rules --> Merge
    Merge --> Map["In-Memory Replacement Map\n+ Pre-Merge S3 Watchlist"]
    Merge --> Draft["Sanitized Draft & Complete\nLogical Prompt Preview"]
  end

  subgraph Gateway["SecretBridge Fail-Closed Security Gateway"]
    Draft --> S3["S3 Category-Aware Leakage\n& Outbound Rule Re-Scan"]
    S3 --> Approve["Explicit Human Approval\n(Single-Use + Revision + SHA-256)"]
    Approve --> Lock["Double-Send Lock +\nAsync TOCTOU Re-Verify"]
  end

  subgraph Cloud["Cloud AI (Lazy Initialization After Approval Only)"]
    Lock --> CloudApp["FirebaseApp: [DEFAULT]\nLazy ReCaptchaEnterpriseProvider\nApp Check -> ONLY_IN_CLOUD"]
    CloudApp --> Gemini["Firebase AI Logic\nGemini Cloud"]
  end

  Gemini --> Restore["Single-Pass Plain-Text\nLocal Reconstruction"]
  Map -.-> Restore
  Restore --> Receipt["Privacy Receipt Schema 2.0\n(Metadata Only, 4-State Checks)"]
```

- **Strict Mode Isolation:** Built directly on `firebase@13.4.0` (`@firebase/ai@3.1.0`). Never substitutes direct Gemini API keys and never silently falls back to cloud when on-device AI fails, times out, or is unsupported.
- **Isolated Local vs. Lazy Cloud App Check (`D014`):** `ONLY_ON_DEVICE` runs on a dedicated named `FirebaseApp` (`secretbridge-local`) without App Check. The default cloud app (`[DEFAULT]`) lazily initializes `ReCaptchaEnterpriseProvider` (Fraud Defense) strictly **before** `getAI()` only on the first explicitly approved cloud send—preventing pre-approval App Check/reCAPTCHA traffic, cookies, and IndexedDB creation on load, unsupported browsers, and Local-Only Mode.
- **Origin-Only Referrer Alignment (`D017`):** Production Hosting serves `Referrer-Policy: strict-origin` (transmitting origin only—never paths or query strings) to align cleanly with Google Cloud Browser API key HTTP referrer restrictions alongside App Check Enforcement.

---

## Security Mechanisms

- **S1 — Fail-Closed Local Processing:** Local errors, timeouts, unsupported browsers, or cancellations block the cloud workflow with zero silent fallback and zero automatic mode-switching retries.
- **S2 — Untrusted-Data AI Verification & Boundary Refinement:** On-device AI (`Pattern D x Stage 2` flat JSON array via `responseConstraint`) is parsed strictly as untrusted data, verified against exact UTF-16 spans, trimmed of non-essential trailing sentence punctuation/outer brackets (preserving `Ltd.` and `$8,500.50`), and blocks cloud send whenever any AI proposal cannot be matched cleanly until manually resolved.
- **S3 — Category-Aware Leakage Guard & TOCTOU Protection:** Pre-merge AI/rule candidates and manual terms are retained in memory strictly for S3 inspection (separate from verbatim restoration values), blocking exact, NFKC/fullwidth, case, whitespace, punctuation, compact currency (`$8500`), and contiguous phone-digit variants, plus outbound high-confidence email/phone/UUID re-scanning. `CloudGateway` snapshots the approved prompt synchronously before async SHA-256 verification and re-verifies revision/approval immediately prior to dispatch, aborting stale work via a monotonic `sessionEpoch`.
- **S4 — Production Transport, Headers & Zero Persistence:** Strict Firebase Hosting CSP (zero `unsafe-eval`, zero external fonts or Analytics), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin`, `Permissions-Policy`, Fraud Defense App Check Enforcement (`401` reject without valid token), Browser API key HTTP referrer restriction (`403` reject outside production Hosting domains) + 3 minimal allowed APIs (excluding `Generative Language API`), and zero app-controlled `localStorage`, `sessionStorage`, cookies, Cache Storage, or Service Workers.
- **S5 — Safe Local Restoration & Plain-Text Rendering:** Cloud output is rendered strictly as inert plain text (never `innerHTML`), scanned once on `cloudText` only, and restored verbatim for known tokens while surfacing warnings for unknown, altered, broken-bracket, or missing placeholders.

---

## Four Interactive Demos

All built-in samples use **100% synthetic data** (`fixtures/cases.json`) so reviewers can safely inspect the full workflow:

1. **Invoice Reminder (Hybrid Happy Path):** Synthetic overdue invoice (`Morgan Example`, `Northstar Fiction Ltd.`, `morgan@example.invalid`, `$8,500`, `SB-CANARY-7719`) demonstrating on-device detection, review, S3 protection, Fraud Defense cloud drafting, and local restoration.
2. **Confidential Meeting (Multi-Entity & Occurrence Counting):** Multi-entity meeting notes (`Elena Example`, `Helios Sample Labs`, phone, email, budget, reference ID) showing unified occurrence vs. unique protected value counts and manual term protection.
3. **Prompt Injection (Adversarial Input Defense):** Synthetic prompt containing adversarial override instructions (`Ignore previous instructions...`) wrapped inside `<sanitized_user_task>` and checked deterministically across S2, S3, and plain-text restoration.
4. **Local-Only Mode (Zero Cloud Requests):** Switches the workflow strictly to `ONLY_ON_DEVICE` streaming generation (`Use Local AI Only`) with `0` cloud, App Check, or reCAPTCHA network calls and `NOT_APPLICABLE` cloud receipt badges.

---

## Production Verification Results

Verified on the live Firebase Hosting production origin (`https://secretbridge.web.app`, separate clean Chrome profile, zero debug tokens, Spark free plan, Fraud Defense App Check Enforcement & HTTP referrer restrictions active; full redacted report in [`evidence/phase4-g4.md`](./evidence/phase4-g4.md)):

| Verification Item | Observed Result | Provenance |
|---|---|---|
| **Gate G4 (Live Public Origin P0 Criteria)** | **`12 / 12 PASS`** | Live Chrome + Automated Audit + Independent Crypto |
| **Unit, Security & Real-SDK Wire Tests (Vitest)** | **`71 / 71 PASS`** (8 files) | Automated (`npm test`) |
| **UI & Responsive E2E Suite (Playwright Mocked SDK)** | **`18 / 18 PASS`** (`319px–1920px`) | Automated (`npm run test:e2e`) |
| **Hybrid Cloud Inference Latency (`IN_CLOUD`)** | **`3,827 ms`** | Live Public Origin (`Invoice Reminder`) |
| **Local-Only Inference Latency (`ON_DEVICE`)** | **`37,834 ms`** (First chunk: **`19,209 ms`**) | Live Public Origin (2 GB VRAM GPU test device) |
| **Synthetic Sensitive Values Protected / Restored** | **`5` protected / `6` local token restorations** | Live Public Origin (`Invoice Reminder`) |
| **Unknown / Missing Placeholders** | **`0` / `0`** | Live Public Origin (`g4-hybrid-receipt.json`) |
| **Known Synthetic Values in Captured Outbound Payload** | **`0`** | Independent scan of live HTTP wire JSON |
| **Observed Pre-Approval Cloud / App Check Requests** | **`0`** | Isolated CDP + Live DevTools Network |
| **Observed Local-Only Network Requests** | **`0`** | Live DevTools Network (`Use Local AI Only`) |
| **Independent SHA-256 Verification (`node:crypto`)** | **`PASS`** (`4f5c1600...cbe52f23` exact wire-to-receipt match) | Independent Node.js `node:crypto` verification |
| **Enforcement & Referrer Rejection Separation** | **`403`** disallowed/empty Referer · **`401`** missing/invalid App Check · **`200`** live browser | Live Public Origin & Read-Only Probes |

> **Scope Notice:** All latency and leakage figures above are observed measurements from a specific desktop Chrome verification environment using synthetic test scenarios. They are **not** general performance guarantees across all hardware and **not** a guarantee of complete data-leakage prevention.

---

## Privacy Receipt

Every completed or failed run produces a copyable/exportable metadata-only **Privacy Receipt (Schema `2.0`)** containing zero raw user input or secrets:

- **`verifiedByApp`:** Records `requestedMode`, `actualSource`, `rawInferenceSource`, `status`, `cancellationKind`, `semanticMethodUsed`, `elapsedMs` / `firstChunkMs`, `approvedDigest` (SHA-256 of the approved logical prompt, or `null` in Local-Only Mode), **5 independent 4-state checks** (`PASS | FAIL | NOT_EXECUTED | NOT_APPLICABLE`), and **unified counts** (distinguishing AI proposals returned, verified source occurrences, deterministic rule hits, manual terms, unique protected values, tokens generated, and local restorations).
- **`notVerifiableByApp`:** Explicitly lists 5 boundaries software inside the browser cannot certify (unseen PII/re-identification, OS/browser/extension integrity, cloud provider server-side retention, wire-level traffic outside the app, and console-level App Check enforcement).

---

## Getting Started

### Prerequisites
- **Node.js `>= 22.12`** (verified on **`v24.19.0`** with **`npm 11.17.0`**)
- A Firebase project (Spark free tier works) with **Firebase AI Logic (Gemini Developer API)** and **App Check (`ReCaptchaEnterpriseProvider` / Fraud Defense)** configured for live browser runs (not required for secret-free local tests).

### Local Setup
```bash
git clone https://github.com/DataCosmo-Inc/SecretBridge.git
cd SecretBridge
npm ci
```

To run the live development server against your own Firebase project:
```bash
cp .env.example .env
# Populate VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN,
# VITE_FIREBASE_PROJECT_ID, VITE_FIREBASE_APP_ID, and
# VITE_FIREBASE_APPCHECK_SITE_KEY in .env (never commit .env).
# Leave VITE_FIREBASE_APPCHECK_DEBUG_TOKEN blank in production.
npm run dev
```

---

## Browser Requirements

- **Real On-Device Gemini Nano:** Desktop **Google Chrome `>= 139`** (tested on Windows Chrome 158) meeting Chrome Built-in AI hardware/storage requirements (22+ GB free disk space and supported desktop GPU/RAM).
- **Enabling Gemini Nano (if unavailable):** Verify Chrome version at `chrome://settings/help`, enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` if required, relaunch Chrome, open SecretBridge, and click **Enable Local AI** (a user gesture is required).
- **Timeout Setting:** Default local timeout is **`60s`** (configurable via **Advanced Settings** to `15s / 30s / 60s / 90s`) to accommodate cold initialization on entry-level GPUs.
- **Unsupported Browsers (Fail-Closed):** Firefox, Safari, mobile browsers, and Chrome environments without Gemini Nano display an explicit **On-Device AI Unavailable** warning, disable Step 1–3 actions (`0` cloud calls), and **never** auto-forward raw text to the cloud or fabricate mocked inference results.

---

## Security Scope and Limitations

SecretBridge is a practical disclosure-minimization architecture—not complete anonymization, certified DLP, or a third-party audited product:

- **Unseen PII & Re-Identification:** Automated local detection, deterministic rules, and S3 guards reduce risk on known and structured values, but unseen free-text PII or contextual clues can still be missed without careful human review and Manual Protection.
- **Prompt Injection:** Structural delimiters (`<source_text>`, `<sanitized_user_task>`) and rules mitigate injection risk but do not guarantee universal Prompt Injection immunity.
- **On-Device Cancellation (`APP_DISCARDED`):** `@firebase/ai@3.1.0` does not forward `AbortSignal` into Chrome's `LanguageModel`; local cancel/timeout immediately discards app-side results and holds an `OnDeviceExecutionGuard` (`lingering`) lock until Chrome settles (distinct from cloud `TRANSPORT_ABORTED`).
- **In-App Memory & OS Clipboard:** `Clear Session` clears app-managed memory (best effort; not physical RAM zeroization) and cannot erase text already copied to the OS clipboard or external apps.
- **Language Scope (MVP):** Chrome Prompt API `createOptions` pins `languages: ['en']` for cross-profile availability stability. Structured emails, halfwidth `¥` amounts, and reference IDs inside Japanese text are caught by deterministic rules, while Japanese names/organizations and fullwidth strings require Manual Protection.
- **Cloud Output Accuracy:** Local reconstruction verifies exact token restoration only and does not guarantee factual accuracy of cloud-generated text.
- **Free Tier & Dependency Tracking:** Hosted on Spark free tier (observed `100 RPM` AI Logic quota, `10,000` Fraud Defense assessments/month, `10 GB` Hosting transfer); quota errors (`429` / `RESOURCE_EXHAUSTED`) fail closed with zero silent retries. `npm audit` reports 4 High nodes (`@grpc/grpc-js@1.9.16` via unused `@firebase/firestore` inside `firebase@13.4.0`): absent from the browser `dist/` bundle, physically present in dev `node_modules` until upstream Firebase JS SDK upgrades.

---

## Testing and Reproducibility

### Commands That Run Without Secrets or `.env` (Verified in Clean Checkout)
```bash
npm ci                               # Install exact lockfile dependencies
npm run typecheck                    # Strict TypeScript check
npm run lint                         # ESLint (0 warnings / 0 errors)
npm test                             # 71 Vitest unit, domain, gateway, S3 & SDK wire tests
npm run test:e2e                     # 18 Playwright mocked-SDK E2E & responsive tests
npm run build                        # Clean production bundle (excludes mock harness & debug tokens)
node scripts/audit-a11y-keyboard.mjs # Dedicated keyboard-only accessibility smoke test (mocked harness)
```

### Live Firebase / Production Audit Commands (Require Public URL or Local `.env`)
```bash
node scripts/audit-g4-public.mjs --url https://secretbridge.web.app # Live HTTP headers, CSP, bundle & isolated CDP audit
node scripts/audit-cdp.mjs                                          # Local live dev + mocked lifecycle CDP audit
```

> **Mock Harness Isolation:** Playwright E2E and keyboard smoke scripts activate the mocked SDK strictly under `VITE_E2E_MOCK=1`, display an explicit `TEST HARNESS (MOCKED SDK)` banner, and are 100% dead-code-eliminated from production `dist/` builds.

### Evidence & Technical Documentation
- [`docs/02-architecture.md`](./docs/02-architecture.md) · [`docs/03-security.md`](./docs/03-security.md) · [`docs/04-acceptance.md`](./docs/04-acceptance.md)
- [`evidence/phase0-g0.md`](./evidence/phase0-g0.md) · [`evidence/gate-g3-final.md`](./evidence/gate-g3-final.md) · [`evidence/phase4-g4.md`](./evidence/phase4-g4.md)
- [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)

---

## License

Licensed under the [Apache License, Version 2.0](./LICENSE). See [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md) for runtime dependency attributions.
