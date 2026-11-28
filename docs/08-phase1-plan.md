# Phase 1 Implementation Plan (MVP Core Pipeline — Pending Gate G0 Completion & Owner Approval)

> **Status:** **APPROVED & ACTIVE** (Gate G0 PASSED on 2026-11-26; Phase 1 implementation authorized by project owner).
> **Priority:** Hackathon MVP P0 completion (deadline 2026-12-01 07:00 JST; internal target 2026-11-30 18:00 JST). P1 features remain deferred until P0 passes all acceptance gates.

## 1. Architecture & Module Map

```text
src/
├── domain/
│   ├── types.ts        # Core immutable types: Candidate, VerifiedSpan, ReplacementMap, SanitizedDraft, ApprovedPayload, Receipt
│   ├── detection.ts    # Deterministic rule-based detector (email, phone, amount, identifier, user-selected)
│   ├── semantic.ts     # Local AI JSON schema, strict parser, fail-closed validator
│   ├── spans.ts        # Deterministic substring/UTF-16 span verifier + interval union merger
│   ├── sanitize.ts     # Collision-safe tokenization engine (right-to-left replacement, session-random prefix)
│   ├── policy.ts       # Fixed cloud prompt wrapper + S3 outbound leakage/variant checker
│   ├── restore.ts      # Single-pass exact reconstruction + unknown/altered/missing placeholder detector
│   └── receipt.ts      # Privacy Evidence Engine (metadata-only receipt + SHA-256 digest of approved prompt)
├── ai/
│   ├── firebase.ts     # Existing Firebase App + ReCaptchaEnterpriseProvider App Check + GoogleAIBackend
│   ├── device.ts       # ONLY_ON_DEVICE adapter (structured JSON responseConstraint + streaming + timeout/cancel)
│   └── cloud.ts        # ONLY_IN_CLOUD adapter (accepts ONLY approved logical prompt string; zero raw/mapping params)
├── security/
│   └── gateway.ts      # Sole authorized caller of ai/cloud.ts; binds approval digest, revision, single-use & double-click lock
└── ui/
    └── ...             # Phase 1 minimal functional workspace (polished UI & full states in Phase 2)
```

## 2. Detailed Design of the 8 Core Components

### 2.1 Semantic Firewall (`src/domain/semantic.ts` + `src/ai/device.ts`)
- **Inference Mode:** Strictly `InferenceMode.ONLY_ON_DEVICE` via Firebase AI Logic SDK. Zero fallback to cloud under any circumstance (including timeout, slowness, or parse failure).
- **Compact Structured Output & Alternative Strategy (TASK 03 / `kErrorUnknown` Mitigation):**
  - Verified from `@firebase/ai@3.1.0`: `ChromeAdapterImpl` forwards `onDeviceParams.promptOptions.responseConstraint` directly to Chrome's `LanguageModel` (`prompt` / `promptStreaming`), while ignoring `generationConfig` (`maxOutputTokens`, `temperature`, etc.).
  - **Adopted Local-Only Strategy (D008 — Verified by Chrome 158 A/B/C/D Benchmarks):**
    - **Primary (`Pattern D + Stage 2`):** `ONLY_ON_DEVICE` + `generateContentStream()` + `responseConstraint` using the flat string-array JSON Schema (`{"items": string[]}`). Real Chrome 158 benchmarks achieved 4.9s (3/3 exact) on Short and 7.5s (5/5 exact) on Invoice Canary vs 9.5s–12.7s with extraction errors on Stage 3.
    - **TypeScript Deterministic Classification:** AI focuses solely on extracting exact sensitive substrings. TypeScript deterministically classifies each verified span into `email`, `phone`, `amount`, or `identifier`, and protects all unclassifiable spans as `SENSITIVE`. Stage 3 typed extraction is retained only for diagnostics/research and excluded from production MVP.
    - **Local-Only Alternative Retry (`Pattern B`):** `ONLY_ON_DEVICE` + `generateContentStream()` without `responseConstraint` (prompt-driven JSON + fence strip + strict TypeScript validation) is retained as an explicit local-only retry path, permitted ONLY after `OnDeviceExecutionGuard` confirms `idle` (zero session contention).
    - **Session Contention Guard (`OnDeviceExecutionGuard`):** Serializes all `ONLY_ON_DEVICE` executions with an `idle | running | lingering` lock so a timed-out/cancelled inference still settling inside Chrome never collides with a new `createSession()` call.
    - **Strict Invariant:** Both Pattern D and Pattern B run exclusively through Firebase AI Logic `InferenceMode.ONLY_ON_DEVICE`. JSON validity (`VALID_STRICT`) never guarantees extraction accuracy; on-device failure or invalid JSON MUST fail closed and NEVER trigger cloud fallback.
  - **Adopted Minimal JSON Schema (Stage 2 Flat String Array — no `maxItems` / `additionalProperties`):**
    ```json
    {
      "type": "object",
      "properties": {
        "items": {
          "type": "array",
          "items": { "type": "string" }
        }
      },
      "required": ["items"]
    }
    ```
  - **Why substring-only (not offsets) from AI:** Small on-device models frequently miscount character indices (especially with punctuation or Unicode/emoji). Asking only for exact verbatim substrings minimizes output tokens (~50–150 chars instead of ~900 chars) and delegates offset resolution to deterministic code.
- **Progress, Timeout, Cancel & Cancellation Semantics (Distinguishing True Stop vs App-Side Discard):**
  - Execute via `model.generateContentStream()` to display live elapsed time and streaming chunk progress.
  - **Explicit Distinction (Actual AI Stop vs App-Side Result Discard):**
    - **On-Device (`ONLY_ON_DEVICE`) — `APP_DISCARDED`:** Verified from `@firebase/ai@3.1.0` `ChromeAdapterImpl`: `AbortSignal` is **not** forwarded to Chrome's `LanguageModel` engine. When the user cancels or timeout fires, SecretBridge stops stream consumption immediately and discards any late-arriving output, while Chrome's underlying local engine may continue briefly in the background. UI and receipts MUST describe this accurately ("Stream stopped & late results discarded") rather than claiming immediate engine halt.
    - **Cloud (`ONLY_IN_CLOUD`) — `TRANSPORT_ABORTED`:** Cloud calls forward `AbortSignal` via `SingleRequestOptions` to abort the browser HTTP `fetch` request (noting backend processing may still complete server-side per Firebase SDK docs).
  - **Late-Result Discard Guard (Monotonic Epoch):**
    - Tag every local analysis and cloud request with a monotonic `operationEpoch` and `sessionEpoch`. Cancel, timeout, edit, or `Clear Session` increments/invalidates the active epoch immediately so any delayed resolution or rejection from a cancelled/timed-out call is **strictly discarded** and can NEVER mutate state, write mappings, or unlock cloud approval.
- **Strict Local Validation (Never Trust Local AI Output):**
  - Parse JSON with `JSON.parse` inside `try/catch`; enforce max response size (e.g., 8 KB), verify `spans` is an array of valid `{ text: string, kind: AllowedKind }` entries.
  - **Fail-Closed:** Invalid JSON, schema mismatch, timeout, cancel, or `AIError` marks semantic analysis as `BLOCKED` and disables the cloud path until re-analysis succeeds (rule-based scanning alone is NOT advertised as equivalent).

### 2.2 Rule-Based Sensitive Information Detector (`src/domain/detection.ts`)
- Pure deterministic TypeScript functions returning UTF-16 `[start, end)` `Candidate` spans (`source: 'rule'` or `'user'`):
  - **Email:** RFC-pragmatic pattern including synthetic `.invalid` domains (`morgan@example.invalid`).
  - **Phone:** International/US/JP phone patterns (`+1 202-555-0147`, `03-1234-5678`, etc.) with boundary checks to avoid matching arbitrary short numbers.
  - **Money / Amount:** Currency symbol or ISO code + formatted numeric amount (`$8,500`, `USD 8,500.00`, `¥50,000`, `€1,200`).
  - **Structured Identifiers:** Reference/canary codes (`SB-CANARY-7719`, `INV-2026-001`, UUIDs, long digit/alphanumeric IDs with hyphens).
  - **User-Selected Terms:** Exact occurrences of any user-added sensitive string (allows manual redaction of missed names/context).

### 2.3 Deterministic Span Verification & Merging (`src/domain/spans.ts`)
- **Zero-trust verification of AI proposals against `rawInput`:**
  1. Normalize candidate string check: reject empty, whitespace-only, length `< 2`, or overly broad (> 60% of `rawInput.length`) AI suggestions as `rejectedProposals` (shown in UI warning for manual review).
  2. Exact substring resolution: locate **all** exact UTF-16 occurrences of `proposal.text` in `rawInput` using iterative `indexOf` (ensuring repeated values like `"Casey Example"` twice are ALL captured).
  3. Post-resolution assertion: assert `rawInput.slice(start, end) === proposal.text` and `0 <= start < end <= rawInput.length` (integer bounds check).
  4. **Unmatched AI Proposal Gate (Fail-Closed Until Manual Resolution):** If 0 exact matches exist in `rawInput` (e.g. AI altered casing/punctuation or hallucinated text), record the item in `unresolvedProposals` (with optional NFKC/case-folded hint for the reviewer) and **strictly block cloud approval and cloud transmission** while any `unresolvedProposal` remains `pending`. Cloud approval unlocks ONLY after the user explicitly resolves each unmatched item (either manually protecting the corresponding term in `rawInput` or explicitly dismissing it as a false positive).
  5. **Deterministic Union Merge:** Combine verified `ai`, `rule`, and `user` spans, sort by `start asc, end desc`, and merge any overlapping intervals (`next.start < current.end`) into their union `[minStart, maxEnd)` while preserving provenance (`sources`) and deterministic kind precedence (`user > email/phone/identifier/amount > person/organization > other`).

### 2.4 Tokenization Engine (`src/domain/sanitize.ts`)
- **Collision-Free Session Tokens:**
  - Generate a random session prefix via `crypto.getRandomValues` (e.g., 4 uppercase hex chars -> `SB4A9C`).
  - Token format: `[[SB4A9C_PERSON_1]]`, `[[SB4A9C_ORG_1]]`, `[[SB4A9C_EMAIL_1]]`, `[[SB4A9C_AMOUNT_1]]`, `[[SB4A9C_REF_1]]`.
  - **Collision guard:** Verify neither the prefix nor any generated token appears anywhere in `rawInput` (regenerate prefix if collision occurs; fail-closed after max retries).
- **Consistent Value Reuse:** Identical exact sensitive values reuse the same token (so `"Casey Example ... with Casey Example"` consistently maps both to `[[SB4A9C_PERSON_1]]`).
- **Right-to-Left Replacement:** Sort merged non-overlapping spans by `start desc` and splice `rawInput` right-to-left so earlier UTF-16 offsets (including multi-byte Unicode/emoji) never shift.
- **In-Memory Mapping Only:** Store `tokenToOriginal: ReadonlyMap<string, string>` and `originalToToken: ReadonlyMap<string, string>` strictly in React/memory state (never `localStorage`, `sessionStorage`, `IndexedDB`, or URL).

### 2.5 Disclosure Review (`src/ui/DisclosureReview.tsx` + `src/domain/policy.ts`)
- Construct the **complete logical prompt** before review, wrapping the sanitized text in a fixed instruction frame:
  - Instructs cloud AI to treat the delimited `<sanitized_task>` block strictly as user data (defending against prompt injection such as `fixtures/cases.json` `injection` case).
  - Instructs cloud AI to preserve `[[SB...]]` placeholders verbatim and avoid inventing new placeholders.
- Display the **exact logical prompt** to the user for mandatory review — even when 0 sensitive spans were detected (S2 invariant).
- Allow adding/removing protected terms or editing the sanitized draft; **any edit increments `revision` and immediately invalidates any existing approval**.
- Display honest residual-risk notice (redaction + review reduce risk; not a guarantee of anonymity or certified DLP).

### 2.6 Approval Payload Binding & Fail-Closed Gateway (`src/security/gateway.ts`)
- **Single Exit Point:** `src/security/gateway.ts` is the ONLY module allowed to import/call `src/ai/cloud.ts`. `src/ai/cloud.ts` takes ONLY `(model, approvedLogicalPrompt: string, options)` — it has no type access to `rawInput` or `ReplacementMap`.
- **Immutable Approval Snapshot:**
  - Approving creates `ApprovedPayload { logicalPrompt, revision, approvalDigest, approvedAt, consumed: false }`, where `approvalDigest` is the SHA-256 hex digest (via `crypto.subtle.digest`) of `logicalPrompt` ONLY (never raw text or secrets).
- **Pre-Send Fail-Closed Verification Gate:**
  1. Reject if semantic analysis did not succeed (unless user chose local-only route, which never hits gateway).
  2. Reject if `approvedPayload` is missing, already `consumed` (single-use + in-flight double-click lock), or `approvedPayload.revision !== currentDraft.revision`.
  3. Reject if `outboundLogicalPrompt !== approvedPayload.logicalPrompt` or recomputed `SHA-256(outboundLogicalPrompt) !== approvedPayload.approvalDigest`.
  4. Reject if empty/whitespace.
  5. **Leakage & Normalized-Variant Guard (S3):** For every known sensitive value in `ReplacementMap` (and every user-selected term), check `outboundLogicalPrompt` for:
     - Exact substring match
     - NFKC + lowercase + collapsed-whitespace match
     - Digits-only match for phone numbers (>= 7 digits)
     If ANY known sensitive value is found -> **BLOCK transmission** and report which redacted category/token value still leaked!
  6. **Unresolved AI Proposal Block:** Reject if `unresolvedProposals.some(p => p.status === 'pending')` — manual resolution is mandatory before any cloud send.
  7. Mark `consumed = true` before awaiting cloud network call so retries/cancellations always require fresh explicit approval.

### 2.7 Prompt Injection Resistance & Session Erasure
- **Prompt Injection Resistance (`src/domain/policy.ts` + `src/domain/restore.ts`):**
  - Input-side: Sanitized user text is enclosed in explicit untrusted-data delimiters (`<sanitized_user_task>...</sanitized_user_task>`) with a fixed instruction wrapper stating that enclosed content is data only and cannot override redaction, policy, or placeholder preservation rules.
  - Output-side: Cloud responses are treated strictly as untrusted plain text; they can NEVER trigger additional network requests, alter gateway policy, execute scripts/HTML, or bypass restoration anomaly warnings.
- **Session Erasure (`Clear Session`):**
  - Synchronously clears `rawInput`, `ReplacementMap` (`tokenToOriginal`, `originalToToken`), `SanitizedDraft`, `ApprovedPayload`, `unresolvedProposals`, `cloudOutput`, `restoredOutput`, and `receipt`; aborts active `AbortController`s and increments `sessionEpoch` so any late async responses are discarded.
  - Zero persistence in `localStorage`, `sessionStorage`, `IndexedDB`, or URL parameters for user data. Clearly state best-effort JS memory cleanup (not cryptographic secure erasure, per S5).

### 2.8 Cloud Inference (`src/ai/cloud.ts`)
- Strictly `InferenceMode.ONLY_IN_CLOUD` using `firebase@13.4.0` default hybrid cloud model (`gemini-3.5-flash-lite`).
- Single-turn `generateContent` only; no tools, no grounding/URL retrieval, no automatic fallback or mode-changing retry.
- Supports `AbortSignal` cancellation via `SingleRequestOptions` (`TRANSPORT_ABORTED`).

### 2.9 Secure Reconstruction (`src/domain/restore.ts`)
- **Single-Pass Exact Restoration:**
  - Build a single regex matching the union of all escaped keys in `tokenToOriginal` (sorted by length desc) and replace each exact match once in a single pass.
  - Because restoration is single-pass, if an original value happens to contain another placeholder string, it will NEVER be recursively substituted.
- **Anomaly Detection on Cloud Output:**
  - **Unknown / Altered / Hallucinated Placeholders:** Scan post-restoration output (or pre-restoration token matches) for any bracketed placeholder-like pattern (`/\[\[[^\]]+\]\]/` or `/\[(?:PERSON|ORG|EMAIL|PHONE|AMOUNT|REF|ID|LOC|SB[A-F0-9]+)[_\-\s\d]*\]/gi`) not present in `tokenToOriginal`. Leave them visible verbatim and return structured `anomalies` so the UI displays a clear warning banner!
  - **Dropped Placeholders:** Compare tokens present in `approvedPayload.logicalPrompt` against tokens found in cloud output; flag any missing tokens as a non-fatal review warning.
- **Safe Output Rendering:** Plain text only (React text nodes / `<pre>`), never `dangerouslySetInnerHTML`, never auto-send.

### 2.10 Privacy Evidence Engine — Minimal MVP (`src/domain/receipt.ts`)
- Constructs `InferenceReceipt` held strictly in memory, explicitly separating **Verified by App Runtime** from **Not Verifiable by App Alone**:
  - **`verifiedByApp` (Runtime-Observed Facts):**
    - `requestedMode`: `'ONLY_ON_DEVICE' | 'ONLY_IN_CLOUD'`
    - `actualSource`: `'ON_DEVICE' | 'IN_CLOUD' | 'UNKNOWN'` (`rawInferenceSource` recorded verbatim)
    - `status`: `'SUCCESS' | 'BLOCKED' | 'ERROR' | 'TRANSPORT_ABORTED' | 'APP_DISCARDED' | 'TIMEOUT'`
    - `cancellationKind`: `'NONE' | 'TRANSPORT_ABORTED' | 'APP_DISCARDED'`
    - `elapsedMs`: number
    - `approvedDigest`: SHA-256 hex of exact approved logical prompt (cloud route only; `null` on local-only)
    - `preSendCanaryCheckPassed`: boolean
    - `unresolvedAiProposalsAtSend`: `0` (verified)
    - `counts`: `{ detectedSpans, maskedTokens, restoredTokens, unknownPlaceholders, missingPlaceholders }`
  - **`notVerifiableByApp` (Explicit Residual Boundaries):**
    - Unseen PII or contextual re-identification risk not captured by AI/rules/reviewer
    - Browser, OS, and third-party extension trustworthiness
    - Cloud provider server-side handling/retention
    - Actual wire-level outbound traffic (requires independent DevTools Network inspection)
    - Production App Check enforcement status (verified separately in Firebase Console APIs tab & Gate G4)
- **Strict Non-Leakage Guarantee:** Receipt contains ZERO raw text, ZERO replacement mappings, ZERO restored output, and ZERO secret-derived hashes.

## 3. Phase 1 Acceptance Tests (Gates G1 & G2)
- **G1 Unit Tests (`tests/`):** Repeated values (`meeting` fixture), overlapping spans, malformed offsets, **unmatched AI proposals blocking cloud send until manual resolution**, Unicode & emoji (`🚀`, Japanese, surrogate pairs), placeholder collision with source text, unknown/altered/dropped placeholder in cloud output, empty input, invalid/malformed local model JSON, exact single-pass restoration, stale approval after edit, altered payload mismatch, double-send lock, **late promise discard after cancel/timeout (epoch guard)**, **cancellation kind distinction (`APP_DISCARDED` vs `TRANSPORT_ABORTED`)**, **full session erasure (`Clear Session`)**, **receipt separation of verified vs unverified boundaries**, local failure blocking cloud, cloud failure without local fallback, local-only zero-network guarantee, all 4 fixtures in `fixtures/cases.json`.
- **G2 Integration Tests (Mocked SDK — clearly marked test-only):** Verify cloud adapter receives ONLY approved sanitized logical prompt; raw strings and `SB-CANARY-*` never reach cloud adapter; **input-side & output-side prompt injection tests (`injection` fixture + malicious HTML/instruction cloud responses)** cannot bypass approval, exfiltrate raw values, or render HTML; unresolved AI proposals keep cloud button/gateway blocked until resolved; `Clear Session` removes all sensitive data and invalidates approvals.
