# SecretBridge — Devpost Submission Copy (English)

> **Status:** Final submission draft prepared in Phase 4-D after Gate G4 `12/12 PASS` (`2026-11-28`; generated from verified RC `5b8d8bb`). YouTube demo video Version 1.2 is uploaded and scheduled for public release on `2026-11-29 00:00 JST` (public availability verification pending). GitHub public push and Devpost final submission require separate owner approval.

---

## Project Title
**SecretBridge**

## Tagline
**Powerful AI. Less disclosure.** — A local-first hybrid AI disclosure boundary built on Firebase AI Logic that uses on-device Gemini Nano to make Gemini Cloud safer to use.

## Links
- **Live Demo:** https://secretbridge.web.app
- **Repository URL (Apache-2.0):** https://github.com/DataCosmo-Inc/SecretBridge
- **Demo Video (YouTube, <= 3 min, English):** https://youtu.be/B_LbwK-BmCg *(Scheduled for public release `2026-11-29 00:00 JST` — public verification pending)*
- **YouTube Channel:** https://www.youtube.com/@DataCosmo

---

## Inspiration
Every day, people paste client emails, overdue invoices, meeting notes, and internal project identifiers into cloud AI assistants just to draft a clearer reply or summarize a discussion. Doing so routinely sends far more sensitive information to remote servers than the task requires. Meanwhile, running solely on smaller local models can feel limiting for complex writing or slow on modest hardware.

We asked a different question about hybrid AI: **what if on-device AI wasn't treated merely as a fallback or lightweight alternative to cloud AI, but as a local privacy protection layer that makes cloud AI safer to use?** That insight became **SecretBridge**—a browser-native hybrid AI workspace built on **Firebase AI Logic** that places an explicit, human-approved, and verifiable disclosure boundary between your device and the cloud.

---

## What It Does
SecretBridge is not just a regex redaction widget. It establishes an auditable, **fail-closed 3-step disclosure boundary** between on-device AI (`ONLY_ON_DEVICE`) and cloud AI (`ONLY_IN_CLOUD`):

1. **STEP 1 — Protect (On-Device Only):**
   - Runs **Gemini Nano** strictly on-device via Firebase AI Logic (`InferenceMode.ONLY_ON_DEVICE`, streaming JSON with `responseConstraint`) alongside deterministic TypeScript scanners (emails, phone numbers, formatted/unformatted amounts, UUIDs, structured reference IDs) and user **Manual Protection**.
   - Deterministically validates every AI suggestion against exact UTF-16 character offsets, trims non-essential trailing punctuation and outer brackets (while preserving meaningful periods like `Ltd.` and decimals like `$8,500.50`), and blocks cloud progression if any AI proposal cannot be matched cleanly until manually resolved.
   - Replaces verified spans with collision-safe random session tokens (`[[SB_<HEX>_<KIND>_<N>]]`) kept strictly in browser memory.
2. **STEP 2 — Collaborate (Verifiable Trust Boundary & S3 Guard):**
   - Displays the **exact complete logical prompt** (including its anti-injection instruction wrapper) alongside the local token mapping before anything leaves the browser.
   - Runs a category-aware **S3 Pre-Send Leakage Check** over merged spans, pre-merge AI/rule candidates, and manual terms—blocking re-introduced secrets across exact, NFKC/fullwidth, case, whitespace, punctuation, compact-currency (`$8500`), and phone-digit variants, plus newly typed emails, phones, or UUIDs.
   - Requires explicit, single-use human approval cryptographically bound to the prompt's revision and **SHA-256 digest** inside a fail-closed `CloudGateway` with double-send locking and async TOCTOU mutation re-verification.
3. **STEP 3 — Restore (Local Reconstruction & Privacy Receipt Schema 2.0):**
   - Sends only the approved sanitized prompt to **Gemini Cloud** (`InferenceMode.ONLY_IN_CLOUD`) protected by lazily initialized **Firebase App Check (Fraud Defense / reCAPTCHA Enterprise)**.
   - Renders cloud output strictly as inert plain text (never HTML) and restores known tokens once in browser memory with synchronized cloud-to-restored highlighting—flagging unknown, altered, broken-bracket, or missing placeholders verbatim.
   - Generates a metadata-only **Privacy Receipt (Schema 2.0)** with 4-state checks (`PASS`, `FAIL`, `NOT_EXECUTED`, `NOT_APPLICABLE`), unified counts, approved SHA-256 digest, and explicit non-verifiable boundaries.
   - Offers **Local-Only Mode** (`ONLY_ON_DEVICE`, zero cloud/App Check traffic) and **Clear Session** (best-effort in-app memory wipe with explicit OS clipboard notice).

---

## How We Built It
- **Firebase Hybrid AI Runtime:** React 19, TypeScript, Vite 6, and the official **Firebase JS SDK `13.4.0` (`@firebase/ai@3.1.0`)** using separate `InferenceMode.ONLY_ON_DEVICE` and `InferenceMode.ONLY_IN_CLOUD` model instances (`gemini-3.5-flash-lite` default cloud model on the Spark free plan).
- **Isolated Local vs. Lazy Cloud App Check (`D014`):** `ONLY_ON_DEVICE` runs on a dedicated named `FirebaseApp` (`secretbridge-local`) with zero App Check initialization. The default cloud app (`[DEFAULT]`) lazily initializes `ReCaptchaEnterpriseProvider` strictly **before** `getAI()` only on the first explicitly approved cloud request—eliminating all pre-approval external network traffic, cookies, and IndexedDB entries on load, unsupported browsers, and Local-Only Mode.
- **Production Hardening on Firebase Hosting:** Strict Content Security Policy (zero `unsafe-eval`, zero external fonts or Analytics), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Permissions-Policy`, and `Referrer-Policy: strict-origin` (`D017`: origin-only, zero URL path/query leakage, aligned with Google Cloud Browser API key HTTP referrer restrictions and 3 minimal allowed APIs excluding `Generative Language API`), paired with Firebase App Check Enforcement.
- **Verification Discipline:** 71 Vitest unit/security/real-SDK wire tests, 18 Playwright mocked-SDK E2E & responsive (`319px–1920px`) tests, a dedicated keyboard accessibility smoke test, an independent Chrome DevTools Protocol audit (`scripts/audit-cdp.mjs`), an automated public-origin audit (`scripts/audit-g4-public.mjs`), and live public-origin verification across all 12 Gate G4 P0 criteria.

---

## Challenges We Ran Into
1. **On-Device Session Contention & Low-VRAM Timing:** Real Chrome testing on a 2 GB VRAM GPU showed that `@firebase/ai`'s Chrome adapter does not forward `AbortSignal` into Chrome's `LanguageModel`, meaning a timed-out local run could linger and trigger `kErrorUnknown` on the next call. We built a single-flight `OnDeviceExecutionGuard` (`idle | running | lingering`), switched extraction to streaming `Pattern D x Stage 2` flat JSON arrays, distinguished `APP_DISCARDED` from cloud `TRANSPORT_ABORTED`, and raised the default local timeout from `30s` to `60s`—which directly enabled live production Local-Only runs (`37.8 s` total, `19.2 s` first chunk) to succeed cleanly.
2. **Real-Device S3 Trailing-Punctuation Bypass:** Adversarial real-Chrome testing caught Gemini Nano including trailing periods (`morgan@example.invalid.`, `$8,500.`), which caused naive substring matching to miss re-introduced `morgan@example.invalid` without the period. We solved this fundamentally via deterministic boundary refinement (preserving `Ltd.` and `$8,500.50`), in-memory pre-merge candidate retention, and category-aware S3 normalization kept strictly separate from verbatim restoration.
3. **Eager App Check Traffic & `Referrer-Policy` Interaction:** Early Firefox tests showed eager `initializeAppCheck()` creating unnecessary pre-approval activity on unsupported browsers (fixed via `D014` isolated local/cloud apps). Later, preparing Google Cloud Browser API key HTTP referrer restrictions revealed that `Referrer-Policy: no-referrer` strips the `Referer` header and causes `403 API_KEY_HTTP_REFERRER_BLOCKED` on SDK `fetch()` calls. Switching to `Referrer-Policy: strict-origin` (`D017`) kept paths and queries private while enabling layered HTTP referrer (`403`) + App Check Enforcement (`401`) protection.

---

## Accomplishments That We're Proud Of
- **Gate G4 `12 / 12 PASS` on Live Production Hosting (`https://secretbridge.web.app`):** Verified from a separate clean Chrome profile with zero debug tokens, real Fraud Defense App Check attestation (`HTTP 200`), real Gemini Cloud inference (`3,827 ms`, `IN_CLOUD`), `6` local token restorations (`0` unknown/missing), `0` pre-approval external requests, and `0` Local-Only network requests (`37,834 ms`, `ON_DEVICE`).
- **Independent Cryptographic Payload Verification:** Using Node.js `node:crypto` on the captured live outbound HTTP wire JSON (`contents[0].parts[0].text`), we independently verified an exact bit-for-bit SHA-256 match (`4f5c1600...cbe52f23`) with the Hybrid Privacy Receipt's `approvedDigest`, confirmed zero unapproved system instructions or tools, and confirmed `0` known synthetic sensitive values in the outbound payload.
- **Verified Layered Rejection:** Independently proved that unauthorized/empty/localhost referrers fail with `HTTP 403 API_KEY_HTTP_REFERRER_BLOCKED` while valid-origin requests lacking valid App Check tokens fail with `HTTP 401 UNAUTHENTICATED`, and legitimate public-origin browser sessions succeed with `HTTP 200`.
- **Honest Security Posture:** Privacy Receipt Schema `2.0` explicitly separates what the app verifies from what browser software cannot guarantee—never marking unexecuted checks as `PASS` and never claiming complete anonymization, certified DLP, or zero-leakage guarantees.

---

## What We Learned
- Hybrid AI shines when local and cloud models play **complementary architectural roles**—not just identical prompts routed by latency or cost.
- Real-device testing on desktop Chrome and Firefox uncovers failure modes (trailing punctuation in local LLM spans, lingering `LanguageModel` sessions, `Referrer-Policy` vs. API key referrer blocks, cold GPU latency) that mocked unit tests alone never reveal.
- Transparency builds more trust than hype: clearly stating scope limits (human review remains required for unseen PII; unsupported browsers fail closed; `Clear Session` cannot wipe external OS clipboards) makes a privacy tool genuinely useful and inspectable.

---

## What's Next for SecretBridge
- Expand on-device language support (such as Japanese and additional languages) as Chrome Built-in AI `LanguageModel` language packs mature beyond the current English-first MVP.
- Explore customizable synthetic policy profiles (e.g., finance, legal, support workflows) and optional redacted JSON audit exports while keeping zero-persistence defaults intact.
- Continue monitoring upstream Firebase JS SDK releases to eliminate the dev-only transitive `@grpc/grpc-js` advisory (`GHSA-m9gg-hp2v-232j`, absent from the browser bundle) once Firebase updates `@firebase/firestore`.

---

## Built With
`firebase-ai-logic`, `gemini-nano`, `gemini-cloud`, `firebase-app-check`, `recaptcha-enterprise`, `firebase-hosting`, `react`, `typescript`, `vite`, `vitest`, `playwright`
