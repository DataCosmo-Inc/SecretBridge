# Phase 3 Independent SHA-256 Digest Verification Evidence (TASK 06)

## 1. Hashing & Serialization Specification (Explicit Distinction)
- **What `approvedDigest` Hashes:** The exact **complete logical prompt string** (`draft.logicalPrompt` built by `buildLogicalCloudPrompt(sanitizedText)`), encoded strictly as **UTF-8 bytes**, using **LF (`\n`) line endings** (`lines.join('\n')`), with **zero normalization** (no trim, no NFKC, no whitespace collapsing, no CRLF conversion).
- **Distinction From Wire HTTP Body:** Firebase AI Logic SDK (`@firebase/ai@3.1.0`) wraps the logical prompt inside a JSON HTTP request envelope (`{"contents":[{"role":"user","parts":[{"text":"<logicalPrompt>"}]}]}`) when calling `https://firebasevertexai.googleapis.com/...`. Therefore, `approvedDigest` equals `SHA-256(UTF-8(parsedHttpBody.contents[0].parts[0].text))` — **NOT** `SHA-256(rawHttpJsonEnvelope)`.
- **Independent Verification Implementation:** Uses Node.js `node:crypto` `createHash('sha256').update(Buffer.from(prompt, 'utf8')).digest('hex')` — completely independent of the browser `crypto.subtle.digest('SHA-256', ...)` implementation in `src/domain/policy.ts`.

---

## 2. Independent 5-Way Verification Results

### 2.1 Real `@firebase/ai@3.1.0` SDK HTTP Wire Serialization (`tests/phase3-final-audit.test.ts`)
- Instantiated real `initializeApp` + `getAI` + `getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD })` from installed `firebase@13.4.0`, intercepting only `globalThis.fetch` to capture the real wire HTTP JSON body without spending cloud quota.
- **Verified Exact 5-Way Byte-for-Byte Match:**
  1. Approved `draft.logicalPrompt` === `approval.logicalPrompt` (**PASS**)
  2. Exact string passed to real `GenerativeModel.generateContent()` === `approval.logicalPrompt` (**PASS**)
  3. Real `@firebase/ai@3.1.0` wire HTTP JSON body field `JSON.parse(body).contents[0].parts[0].text` === `approval.logicalPrompt` (and explicitly `body !== wireLogicalPrompt`, distinguishing JSON envelope from logical prompt) (**PASS**)
  4. Independent `node:crypto` SHA-256(`wireLogicalPrompt`) === `approval.approvalDigest` (**PASS**, 64 lowercase hex chars)
  5. `receipt.verifiedByApp.approvedDigest` === Independent `node:crypto` SHA-256(`wireLogicalPrompt`) (**PASS**)
- **Encoding / Newline Sensitivity Proof:** Verified `SHA-256(wireLogicalPrompt.replace(/\n/g, '\r\n')) !== independentDigest` (**PASS**).
- **Zero Synthetic Canary Leakage in Entire Serialized HTTP Body:** Confirmed all 5 `invoice.mustProtect` values are absent from the entire raw HTTP JSON body (**PASS**).

### 2.2 Browser UI ↔ SDK ↔ Privacy Receipt CDP Verification (`scripts/audit-cdp.mjs` Mode 2)
Executed on 2026-11-27 in isolated headless Chrome:
- `uiMatchesSdkVerbatim`: **`true`** (`Exact logical prompt` `<pre>` text === string passed to cloud adapter)
- `independentUiSha256`: `0651b698fe1f1df39bc9c3e993a925023c7320ab4a6b3441795ed242988c0f4b`
- `independentSdkSha256`: `0651b698fe1f1df39bc9c3e993a925023c7320ab4a6b3441795ed242988c0f4b`
- `receiptApprovedDigest`: `0651b698fe1f1df39bc9c3e993a925023c7320ab4a6b3441795ed242988c0f4b`
- `allThreeMatch`: **`true`**

### 2.3 Note on Historical Owner Real-Chrome Digests
In `evidence/phase3-real-chrome.md`, the owner recorded 3 live real-Chrome digests (`0847448d...`, `8b63a743...`, `f1dffc85...`). Because SecretBridge intentionally generates a random ephemeral 6-hex session prefix (`SB_<HEX>`) per session and never persists raw mappings or sanitized prompts after Clear Session, re-computing those exact historical digests offline requires the ephemeral session prompt text (which is intentionally discarded). The exact cryptographic binding between UI logical prompt, real `@firebase/ai@3.1.0` HTTP wire JSON `contents[0].parts[0].text`, independent Node SHA-256, and `approvedDigest` is verified directly by 2.1 and 2.2 above.

---

## 3. Approval-Gate Abuse & Race Condition Verification

All 7 required abuse/race scenarios verified with automated regression tests (`tests/phase1-gateway.test.ts`, `tests/phase3-security.test.ts`, `tests/phase3-s3-remediation.test.ts`, `tests/phase3-final-audit.test.ts`, `e2e/secretbridge.spec.ts`):

| Scenario | Enforced Behavior | Test Coverage | Result |
|---|---|---|---|
| Post-approval text edit | Increments revision, clears checkbox & `activeApproval`, gateway throws `STALE_APPROVAL_REVISION` | Vitest + E2E #2 | **PASS** |
| Approval invalidation on raw input / manual term change | Bumps `sessionEpochRef`, invalidates gateway, clears draft/approval | Vitest + E2E #14 | **PASS** |
| Approval reuse (`consumed: true`) | Gateway throws `APPROVAL_ALREADY_USED` (0 cloud calls) | Vitest (`phase1-gateway`, `phase3-final-audit`) | **PASS** |
| Double-click / concurrent send | Synchronous `this.inFlight = true` lock before first `await`; throws `DOUBLE_SEND_BLOCKED` | Vitest (`phase1-gateway`) | **PASS** |
| Async mutation during SHA-256 hashing | Pre-await snapshot + post-await re-verification throws `PAYLOAD_MISMATCH`; dispatches immutable local constant | Vitest (`phase3-security`, `phase3-s3-remediation`) | **PASS** |
| Clear Session late cloud response | `gateway.invalidateSession()` + `sessionEpochRef` discards late response (`LATE_RESULT_DISCARDED`) | Vitest (`phase1-gateway`, `phase3-security`) | **PASS** |
| Prior-session approval reuse | Consumed/stale approval rejected across retries & epochs | Vitest (`phase3-final-audit`, `phase3-security`) | **PASS** |

## 4. Explicit Scope Limitation
SHA-256 `approvedDigest` binds the exact approved logical prompt string within app runtime and supports independent wire-payload verification, but is **not** a third-party audit certificate or a cryptographic proof that unseen PII was absent from the text.
