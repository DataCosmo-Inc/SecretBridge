# SecretBridge — Gate G4 & Hackathon Submission Checklist

> **Official Deadline:** `2026-12-01 07:00 JST` (`Nov 30, 2026 2:00 PM PST`)  
> **Internal Target:** `2026-11-30 18:00 JST`  
> **Rule:** Never check off an unexecuted item. Gate G4 cannot PASS until all 12 P0 live public-origin items (`G4-01`–`G4-12`) succeed on Firebase Hosting.

## Phase 4-A: Production Preparation (Local)
- [x] On-device timeout default updated to `60s` with `15s / 30s / 60s / 90s` options (`src/App.tsx`, `src/ui/Step1Protect.tsx`)
- [x] Safe fail-closed quota / rate-limit (`429` / `RESOURCE_EXHAUSTED`) error message added without silent fallback or auto-retry
- [x] `firebase.json` created (Hosting `public: "dist"`, SPA rewrite, cache headers, strict production CSP, `nosniff`, `DENY`, `strict-origin` per `D017`, `Permissions-Policy`)
- [x] `LICENSE` (Apache-2.0) created (runtime dependency license compatibility verified: MIT / Apache-2.0 / 0BSD / ISC)
- [x] `THIRD_PARTY_NOTICES.md` created
- [x] Production English `README.md` created (with Mermaid architecture, Chrome >= 139 setup, Fail-Closed unsupported browser explanation, honest limitations)
- [x] `submission/DEVPOST.md`, `submission/VIDEO_SCRIPT.md`, `submission/CHECKLIST.md` drafted
- [x] Full automated regression checks (`typecheck`, `lint`, `test`, `test:e2e`, `build`, bundle audit, secret scan) executed

## Phase 4-B: Public Environment Readiness & Deployment (COMPLETE — `2026-11-27`)
- [x] Upgrade or invoke modern Firebase CLI (`npx --yes firebase-tools@15.37.0` on Node `v24.19.0`; local global CLI `6.5.0` unused)
- [x] Confirm Firebase Spark (no-cost) plan active; zero billing upgrades
- [x] Confirm public Hosting domain (`secretbridge.web.app` & `secretbridge.firebaseapp.com`) in Google Cloud reCAPTCHA Enterprise (Fraud Defense) allowed domains & Browser API key HTTP referrer restrictions (excluding `localhost`) + 3 allowed APIs (`Firebase AI Logic`, `Firebase App Check`, `Firebase Installations`; `Generative Language API` excluded)
- [x] Confirm Firebase Console → App Check → Debug Tokens = `0` registered tokens
- [x] Confirm Firebase Console → App Check → APIs → Firebase AI Logic Enforcement status (basic protection ON, verified via live `401`/`200` probes)
- [x] Confirm `.env` has all 5 public production keys and `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN=` is empty
- [x] Owner approves and executes Firebase Hosting deploy (`npx --yes firebase-tools@15.37.0 deploy --only hosting --project secretbridge` → `https://secretbridge.web.app`)

## Phase 4-C: Gate G4 Mandatory Live Public-Origin Verification (COMPLETE — `12/12` P0 PASS, `2026-11-28`)
- [x] **G4-01:** Real On-Device AI inference (`ONLY_ON_DEVICE`) succeeds on public Firebase Hosting URL (`https://secretbridge.web.app`)
- [x] **G4-02:** Zero Cloud AI init and zero cloud/App Check/reCAPTCHA traffic before explicit human approval (automated CDP + owner real Chrome)
- [x] **G4-03:** App Check initializes lazily only after explicit approval (`D014`)
- [x] **G4-04:** Real Fraud Defense (reCAPTCHA Enterprise) attestation succeeds without debug token (`HTTP 200`, `0` Console debug-token logs)
- [x] **G4-05:** Post-`D014` real Cloud AI inference (`ONLY_IN_CLOUD`) succeeds (`HTTP 200`, `actualSource: IN_CLOUD`, `3827ms`)
- [x] **G4-06:** Real outbound `firebasevertexai.googleapis.com` request includes `X-Firebase-AppCheck` header (owner presence-only confirmation; value never saved/shared)
- [x] **G4-07:** Independent `node:crypto` SHA-256 verification matches live HTTP `contents[0].parts[0].text` (`710 B`, 8 LF) and Privacy Receipt `approvedDigest` (`4f5c1600...cbe52f23`) verbatim; `g4-approved-prompt.txt` (`718 B`, 8 CRLF, `0` non-EOL byte diff, untouched) confirms Windows file-save CRLF conversion only; `0` synthetic canaries & `0` unapproved extra prompts
- [x] **G4-08:** Local reconstruction restores all tokens accurately (`restoredTokens: 6`, `unknownPlaceholders: 0`, `missingPlaceholders: 0`)
- [x] **G4-09:** Privacy Receipt Schema 2.0 independently validated across Hybrid (`5/5 PASS`) and Local-Only (`5/5 NOT_APPLICABLE`, all counts `0`, `approvedDigest: null`) runs
- [x] **G4-10:** With App Check Enforcement & HTTP referrer restrictions enabled, legitimate public-origin requests succeed (`200`), unauthorized referrers rejected (`403 API_KEY_HTTP_REFERRER_BLOCKED`), and missing/invalid App Check rejected (`401 UNAUTHENTICATED`)
- [x] **G4-11:** Production `dist/` & live deployed JS verified free of debug tokens and mock harness (`0` hits)
- [x] **G4-12:** Local-Only Mode produces zero unnecessary external traffic (`0` requests in DevTools, `37834ms`, `ON_DEVICE`)
- [x] Production CSP causes `0` console CSP violation errors on public URL (`scripts/audit-g4-public.mjs`)
- [x] Clean checkout (`npm ci`, `typecheck`, `lint`, `test`, `test:e2e`, `build` without `.env`) & dedicated keyboard-only accessibility smoke test (`scripts/audit-a11y-keyboard.mjs`) verified (`2026-11-28`)
- [x] Record redacted Gate G4 evidence in `evidence/phase4-g4.md`

## Phase 4-D: Public Release & Official Hackathon Submission (COMPLETE — `2026-11-28`–`2026-11-29 JST`)
- [x] Back up 4 untouched owner evidence originals outside project with SHA-256 verification & add `.gitignore` protection
- [x] Update `README.md` & `submission/DEVPOST.md` with live public demo URL (`https://secretbridge.web.app`), public GitHub URL, public YouTube URL, Devpost URL, and Gate G4 real measurements
- [x] Finalize `submission/VIDEO_SCRIPT.md` (`2:45` <= 3:00 official limit; EN narration, EN SRT subtitles, JP shooting/editing guide)
- [x] Verify official Devpost rules (`https://firebasehybridaihackathon.devpost.com/` — `2026-11-28`: deadline `Nov 30, 2026 2:00 PM PT` / `2026-12-01 07:00 JST`, video `<= 3:00`, public GitHub/GitLab + OSS license, free judging access `Dec 10–16, 2026`)
- [x] Final tracked-files & full Git history security audit (`0` secrets, `0` `.env`, `0` `.har`, `0` local `file:///` paths)
- [x] Clean public release repository published to `https://github.com/DataCosmo-Inc/SecretBridge` (`main`, initial public commit `c28ade8`, verified unauthenticated clone & Apache-2.0 license)
- [x] YouTube demo video Version 1.2 (`https://youtu.be/B_LbwK-BmCg`) publicly live; unauthenticated playback & English subtitles confirmed by owner (full-length & HD re-check not executed; description external URLs non-clickable, accepted limitation since Devpost provides clickable links)
- [x] Official Devpost submission completed (`https://devpost.com/software/secretbridge`, `"Project submitted!"` confirmed `2026-11-29 JST`; unauthenticated incognito access verified by owner)
- [ ] Maintain free public demo availability (`https://secretbridge.web.app`) and conduct Phase 5 judging-period quota/security monitoring through `2026-12-16`
