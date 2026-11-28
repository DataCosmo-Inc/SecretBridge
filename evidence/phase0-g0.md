# Phase 0 (Gate G0) Real-Device Verification Evidence

## Final Gate G0 Verdict (2026-11-26)
- **Overall Gate G0 Status:** **PASS** (All 5 sub-checks T01–T05 + App Check APIs tab inspection completed by owner on real desktop Chrome 158 with `firebase@13.4.0`; Phase 1 implementation unlocked).
- **Observation Boundary (Important Distinction):**
  - Evidence below is from **user-operated real desktop Chrome runs and manual DevTools/Firebase Console visual inspection** (distinct from mocked automated unit/integration tests).
  - **App Check Verification Boundary:**
    - Firebase Console → App Check → APIs → `Firebase AI Logic`: **Basic protection applied (基本保護適用済み)**; Verified requests: **100%**; Unverified requests: **0%**; Replay protection: **OFF**.
    - Local development debug token (`localhost` + `ReCaptchaEnterpriseProvider`): **VERIFIED PASS**.
    - **Production Fraud Defense (reCAPTCHA Enterprise) attestation on public origin (no debug token): NOT YET VERIFIED** (deferred to Phase 4 / Gate G4 public deployment).
  - **Storage Inspection Boundary:**
    - `localhost:5173` DevTools Application tab verified 0 Local Storage entries, 0 Session Storage entries, and only Firebase SDK internal IndexedDB databases (`firebase-app-check-database`, `firebase-heartbeat-database`); no SecretBridge-owned database observed. Record-level audit of all IndexedDB entries was not performed.

## Verified Test Environment
- OS: Windows
- Browser: Chrome 158 (`Chrome/158.0.0.0`)
- Hardware: NVIDIA GeForce GTX 745 (VRAM 2 GB), RAM ~16 GB
- Firebase JS SDK: `firebase@13.4.0` (`@firebase/ai@3.1.0`), Spark (free) plan
- App Check Provider: `ReCaptchaEnterpriseProvider` (Fraud Defense / reCAPTCHA Enterprise), localhost-only debug mode

## Gate G0 Verification Matrix

| Test ID | Check | Status | Actual Real-Device Evidence | Scope & Limitations |
|---|---|---|---|---|
| **T01** | Real Desktop Chrome `ONLY_ON_DEVICE` init (user gesture) + synthetic inference | **PASS** | `SUCCESS`, `actualSource=ON_DEVICE` (`on_device`), `89,035 ms` (initial cold freeform), `909 chars` | Cold freeform latency 89s; subsequent warm Pattern D / Stage 2 runs measured 4.9s–7.5s. |
| **T02** | Real Desktop Chrome `ONLY_IN_CLOUD` synthetic inference + App Check | **PASS** | `SUCCESS`, `actualSource=IN_CLOUD` (`in_cloud`), `2,682 ms`, `304 chars` | Default hybrid cloud model (`gemini-3.5-flash-lite`); localhost debug token used (production attestation deferred to G4). |
| **App Check APIs** | Firebase Console → App Check → APIs → `Firebase AI Logic` | **PASS (Local Dev Scope)** | Basic protection applied; Verified requests `100%`, Unverified `0%`; Replay protection `OFF` | Visually verified in Firebase Console. Production Fraud Defense attestation on public origin remains unverified until G4. |
| **T03** | Offline On-Device Inference (Chrome DevTools Network = Offline) | **PASS (Simulated Offline Page Scope)** | `Online: No`, Pattern D / Stage 2, `20,898 ms`, `TTFT 17,065 ms`, `actualSource=ON_DEVICE`, `VALID_STRICT`, 3/3 expected items extracted, DevTools Network `0` requests | Verified after model initialized and page loaded (offline cold start is not promised). |
| **T04** | Fail-Closed Real-Device Verification (Online + Offline) | **PASS** | **Online:** Unsupported `ONLY_ON_DEVICE` probe threw `FirebaseError: AI/api-not-enabled` in `61 ms`, Network `0` requests (no cloud fallback observed). **Offline:** `ONLY_IN_CLOUD` threw `FirebaseError: Failed to fetch` in `174 ms`, Network `2` entries (1 failed + 1 preflight, `0 B` transferred; no local fallback observed on UI). | Verified fail-closed behavior in both directions. |
| **T05 (Network)** | All Observable External Traffic Inspection (DevTools Network: No filter, All, Preserve log) | **PASS** | **On-Device (154-char synthetic Invoice Canary):** `Init 39 ms`, `Elapsed 20,482 ms`, `TTFT 2,202 ms`, `Output 525 chars`, `ON_DEVICE`, Network `0` records. **Cloud (153-char pre-sanitized prompt):** `Elapsed 2,205 ms`, `Output 243 chars`, `IN_CLOUD`, HTTP `200`, Network `1` record. Request Payload visually matched approved sanitized prompt; raw person/org/email/amount/ref absent; cloud preserved `PERSON_1`, `ORG_1`, `AMOUNT_1`, `REF_1`. | Visually verified by owner via DevTools Network & Request Payload source. |
| **T05 (Storage)** | DevTools Application Storage Inspection (`localhost:5173`) | **PASS (With Boundary Note)** | Local Storage `0`, Session Storage `0`, IndexedDB: `firebase-app-check-database` & `firebase-heartbeat-database` only; no SecretBridge database observed. | Firebase SDK auth/heartbeat storage distinguished from app-controlled secret storage; full record-level IndexedDB audit not executed. |

## A/B/C/D & Stage 1–3 On-Device Comparison Results (2026-11-26)

### Stage 1 (`{ ok, label }`, Shared Synthetic Input)
| Pattern | Method | `responseConstraint` | ElapsedMs | TTFTMs | Actual Source | JSON Validity | Status |
|---|---|---|---|---|---|---|---|
| **A** | `generateContent` | OFF | 19,947 ms | n/a | `ON_DEVICE` | `VALID_STRICT` | PASS |
| **B** | `generateContentStream` | OFF | 3,550 ms | 2,104 ms | `ON_DEVICE` | `VALID_STRICT` | PASS |
| **C** | `generateContent` | ON | 3,774 ms | n/a | `ON_DEVICE` | `VALID_STRICT` | PASS |
| **D** | `generateContentStream` | ON | 3,412 ms | 2,349 ms | `ON_DEVICE` | `VALID_STRICT` | PASS |

### Stage 2 (`{ items: string[] }`) vs Stage 3 (`{ spans: [{ text, kind }] }`) — Extraction Accuracy Separate from JSON Validity
| Stage | Input | ElapsedMs | TTFTMs | JSON Validity | Extraction Accuracy | Observed Error / Limitation |
|---|---|---|---|---|---|---|
| **Stage 2** | Short (3 targets) | 4,910 ms | 2,320 ms | `VALID_STRICT` | **3 / 3 exact** | None |
| **Stage 3** | Short (3 targets) | 9,459 ms | 3,752 ms | `VALID_STRICT` | 2 / 3 exact | Mis-extracted `"Morgan Example"` as `"morgan"` |
| **Stage 2** | Invoice (5 targets) | 7,464 ms | 2,554 ms | `VALID_STRICT` | **5 / 5 exact** | None |
| **Stage 3** | Invoice (5 targets) | 12,711 ms | 3,539 ms | `VALID_STRICT` | 4 / 5 exact | Dropped trailing `.` from `"Northstar Fiction Ltd."` |

> **Key Engineering Conclusion (D008):** JSON structural validity (`VALID_STRICT`) does NOT guarantee sensitive-span extraction accuracy. Stage 2 (`{ items: string[] }`) with Pattern D (`generateContentStream` + `responseConstraint`, `ONLY_ON_DEVICE`) is both ~2x faster and achieved 100% exact extraction (3/3 and 5/5), so it is adopted as the production MVP Semantic Firewall strategy; deterministic classification is performed in TypeScript (`email`/`phone`/`amount`/`identifier`, fallback `SENSITIVE`), and Pattern B is retained as a local-only retry option (only when session lock is `idle`; never cloud fallback).

*Redaction confirmation: No Firebase API keys, App Check debug tokens, raw sensitive user text, or real PII are present in this file.*
