# SecretBridge — Phase 4 Detailed Implementation & Release Plan (Gate G4 & Hackathon Submission)

> **Execution Hold:** This document is the proposed Phase 4 implementation plan submitted upon Phase 3 completion (`D015`). **No Phase 4 implementation, production Firebase Hosting deployment, or App Check Enforcement changes will be executed until explicit owner approval is granted.**  
> **Target Schedule:** Internal release candidate target `2026-11-30 18:00 JST` / Official Firebase Hybrid AI Hackathon deadline `2026-12-01 07:00 JST` (`Nov 30, 2026 2:00 PM PST`).

---

## 1. Firebase Hosting デプロイ手順（Spark プラン・最小権限）
1. **前提確認（ローカル）:**
   - Clean checkout / clean build（`npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e`, `npm run build`）がすべて exit `0` で成功すること。
   - `.env` に `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN=` が空欄であること、および `dist/` バンドル監査でデバッグトークン・モックハーネスが `0` 件であることを確認。
2. **Firebase Hosting 設定ファイル整備（Phase 4 承認後に作成）:**
   - `firebase.json` を作成し、`public: "dist"`、SPA rewrite（`"**" -> "/index.html"`）、キャッシュポリシー（`assets/**` immutable、`index.html` no-cache）、およびセキュリティ HTTP ヘッダー（本番 CSP、`X-Content-Type-Options: nosniff`、`Referrer-Policy: strict-origin`（`D017`：HTTP リファラー制限整合・パス／クエリ非送信）、`X-Frame-Options: DENY`、`Permissions-Policy`）を定義。
   - `.firebaserc` は `.gitignore` 対象を維持し、プロジェクト ID はローカル設定または `firebase use <project-id>` でオーナー環境にて紐付け。
3. **Firebase Hosting プレビューチャンネル → 本番チャンネルの段階デプロイ（オーナー実行または承認後）:**
   - Step A: `firebase hosting:channel:deploy g4-staging --expires 7d`（プレビュー URL 上で CSP と基本表示を確認、または本番ドメインの Fraud Defense ドメイン許可設定に合わせ本番チャンネルへ直接デプロイ）。
   - Step B: `firebase deploy --only hosting` により公開ドメイン（`https://<project-id>.web.app` / `https://<project-id>.firebaseapp.com`）へ公開。
   - Step C: 公開 URL に対し、**別 Chrome プロファイル**から Gate G4 の全 12 P0 必須検証を実行（デバッグトークンなし）。

---

## 2. 本番環境変数および Firebase 設定
- **使用する環境変数（ビルド時 Vite 注入、クライアント公開設定のみ）:**
  - `VITE_FIREBASE_API_KEY`（必須）
  - `VITE_FIREBASE_AUTH_DOMAIN`（必須）
  - `VITE_FIREBASE_PROJECT_ID`（必須）
  - `VITE_FIREBASE_APP_ID`（必須）
  - `VITE_FIREBASE_APPCHECK_SITE_KEY`（必須：reCAPTCHA Enterprise / Fraud Defense サイトキー）
  - `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN`：**本番ビルドでは空欄／未設定**（さらにコード上 `import.meta.env.DEV` ガードにより本番 `dist/` では `void 0` へ定数畳み込み＆代入処理が完全除去される）。
- **厳守事項:**
  - サービスアカウント JSON、スタンドアロン Gemini API キー、Analytics `measurementId` は一切設定・コミットしない。
  - `.env` は `.gitignore` 厳守（`.env.example` のみテンプレートとして Git 管理）。

---

## 3. App Check / Fraud Defense 設定
1. **Firebase Console / Google Cloud reCAPTCHA Enterprise 確認（オーナー操作）:**
   - App Check → Apps → `SecretBridge Web` が `ReCaptchaEnterpriseProvider`（Fraud Defense）で紐付いていること。
   - reCAPTCHA Enterprise キーの許可ドメインに公開 Hosting ドメイン（`<project-id>.web.app` および `<project-id>.firebaseapp.com`）が含まれていること（不要なワイルドカードや `localhost` 恒久許可は避ける）。
   - 登録済みデバッグトークンが `0` 件であること（`local-dev-win` / `local-dev-win-v2` 削除済み、新規発行なし）。
2. **App Check Enforcement 確認（オーナー操作）:**
   - Firebase Console → App Check → **APIs** → **Firebase AI Logic** で **Enforce（強制適用）** の状態を確認（基本保護→強制適用切替はオーナー明示承認後のみ）。
   - Gate G4 で以下 2 点を実測検証：
     - **正規リクエスト成功:** 公開ドメイン上の別 Chrome プロファイルから承認済みクラウド推論が HTTP `200` で成功し、`X-Firebase-AppCheck` ヘッダーが付与され、Firebase Console APIs タブで検証済みリクエストとして計上されること。
     - **不正・未認証リクエスト拒否:** `X-Firebase-AppCheck` ヘッダーなし（または無効トークン）の直接 HTTP リクエストが HTTP `401` / `403` で拒否されること（テスト用ダミー本文のみ、実データ・秘密値不使用）。

---

## 4. Gate G4 全検証項目（12 P0 必須条件）と合格基準（`D015` 正式移管分を含む）

> **合否ルール:** 下記 **12 項目（G4-01〜G4-12）すべてが実機公開環境および監査で `PASS`** しない限り、Gate G4 は `PASS` とせず、正式公開完了およびハッカソン提出準備完了と判定しない。

| ID | P0 必須検証項目 | 合格基準（PASS 条件） | 証跡 |
|---|---|---|---|
| **G4-01** | Firebase Hosting 公開環境での実 On-Device AI 推論 | 公開 URL を別 Chrome プロファイルで開き、`Enable Local AI` → `Analyze & Protect` (`ONLY_ON_DEVICE`, `actualSource: ON_DEVICE`) が成功 | Redacted Privacy Receipt JSON |
| **G4-02** | 明示承認前のクラウド AI 初期化・推論通信の不存在 | 初期ロード・`Enable Local AI`・`Analyze & Protect`・承認前待機中に `firebasevertexai.googleapis.com`・`firebaseappcheck.googleapis.com`・`recaptcha` 通信がすべて **`0` 件** | DevTools Network 記録 |
| **G4-03** | 承認後の App Check 遅延初期化（`D014`） | 初回 `Approve & Send to Cloud` クリック後にのみ `ReCaptchaEnterpriseProvider` / App Check 初期化が発火すること | DevTools Network 時系列記録 |
| **G4-04** | Fraud Defense による正式な App Check 認証 | デバッグトークンなし・別 Chrome プロファイルで `ReCaptchaEnterpriseProvider` による正式トークン交換が HTTP `200` 成功（Console デバッグトークン出力 `0` 件） | DevTools Network（トークン値除外）+ Firebase Console APIs タブ |
| **G4-05** | `D014` 変更後の実 Cloud AI 推論成功 | 承認済みペイロードの `ONLY_IN_CLOUD` 推論が HTTP `200` 成功し、`actualSource: IN_CLOUD`（`rawInferenceSource: in_cloud`）を返すこと | Redacted Privacy Receipt JSON |
| **G4-06** | 実クラウド推論リクエストへの `X-Firebase-AppCheck` ヘッダー付与 | `firebasevertexai.googleapis.com` 宛て実リクエストの Request Headers に `X-Firebase-AppCheck` が存在すること（トークン実値は証跡非掲載） | DevTools Network Headers 目視記録 |
| **G4-07** | 承認済み論理ペイロードと実 HTTP 送信内容の独立 SHA-256 照合 | 画面表示の完全論理プロンプト、実 HTTP JSON 本文の `contents[0].parts[0].text`、独立実装（Node `node:crypto`）の SHA-256、および Privacy Receipt `approvedDigest` の 4 者完全一致＋合成カナリア `0` 件 | `evidence/phase4-g4.md` 照合記録 |
| **G4-08** | クラウド応答のローカル復元 | 返却トークンが端末内で正確復元され、`unknownPlaceholders: 0`, `missingPlaceholders: 0`、プレーンテキスト描画、連動ハイライト正常動作 | 画面確認 + Receipt JSON |
| **G4-09** | Privacy Receipt Schema 2.0 最終状態確認 | Hybrid 成功で 5 項目すべて `PASS`、Local-Only で 5 項目すべて `NOT_APPLICABLE`、統一 7 指標が画面表示と完全一致、秘密値非混入 | Redacted Receipt JSON ×2 |
| **G4-10** | App Check Enforcement 有効化後の正規成功＆未認証拒否 | 正規公開ブラウザからの推論は `200` 成功、App Check ヘッダーなし／無効ヘッダーの直接呼出は `401`/`403` 拒否 | 検証コマンド結果 + Firebase Console APIs タブ |
| **G4-11** | 本番バンドルにおけるデバッグトークン・Mock 機能非混入 | `dist/` 監査で `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN` が `void 0`、代入処理・`__SECRETBRIDGE_E2E_MOCK__`・`VITE_E2E_MOCK`・`TEST HARNESS`・`@grpc/grpc-js` がすべて `0` 件 | バンドル監査ログ |
| **G4-12** | Local-Only Mode における不要な外部通信の不存在 | 公開 URL 上で `Local-Only Mode` → `Use Local AI Only` 実行中、クラウド推論・App Check・reCAPTCHA・Analytics・外部フォント通信がすべて **`0` 件** | DevTools Network 記録 |

- **併せて実施する標準 G4 再現性・品質ゲート:** Clean checkout (`npm ci`)、全自動テスト（`typecheck`, `lint`, `test`, `test:e2e`, `build`）、アクセシビリティスモーク（キーボード操作・フォーカス可視・ラベル）、全 Git 履歴シークレットスキャン、本番 CSP 違反 0 件確認。

---

## 5. タイムアウト設定改善案（実測データに基づく提案・承認制）
- **Phase 3 実測根拠（GTX 745 2GB VRAM / Chrome 158）:**
  - Stage 2 ローカル解析（構造化 JSON）：`7,500 ms`〜`8,676 ms`（30s で十分余裕あり）。
  - Local-Only 自由記述：オンライン `29,931 ms`、オフライン `35,445 ms`、`G3-15` Case A（デフォルト 30s）で **`30,004 ms` タイムアウト**、Case B（60s 変更後）で **`19,873 ms` 成功**。
- **提案内容（Phase 4 承認後に適用可）:**
  - `src/App.tsx` の `localTimeoutMs` デフォルト値を `30000`（30s）→ **`60000`（60s）** へ変更。
  - `Advanced Settings` の選択肢を `15s / 30s / 60s / 90s` へ拡張（`15s` は既存 E2E #5 タイムアウト回帰テスト互換のため維持）。
  - **トレードオフ:** 低 VRAM GPU での初回 Local-Only 誤タイムアウトを防止できる一方、万一 Chrome 内部推論がハングした場合の自動タイムアウト待機が 30s→60s へ延びる（手動 `Cancel (App Discard)` は常時利用可能）。

---

## 6. セキュリティ対策（本番公開向け強化）
- **本番 HTTP セキュリティヘッダー（`firebase.json` にて配信・実機テスト必須）:**
  - `Content-Security-Policy`（実測 Firebase/App Check/reCAPTCHA Enterprise エンドポイントに基づく最小許可。`unsafe-eval` 禁止、不要な外部スクリプト/フォント/Analytics ドメイン一切不許可）：
    - `default-src 'self'`
    - `script-src 'self' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/`
    - `frame-src https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/`
    - `connect-src 'self' https://firebasevertexai.googleapis.com https://content-firebaseappcheck.googleapis.com https://firebaseappcheck.googleapis.com https://firebaseinstallations.googleapis.com https://www.google.com/recaptcha/`
    - `style-src 'self' 'unsafe-inline'`（最小範囲；可能なら `unsafe-inline` 削減を検討）
    - `img-src 'self' data:` / `object-src 'none'` / `base-uri 'self'` / `frame-ancestors 'none'`
  - `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: strict-origin`（`D017`：HTTP リファラー制限と整合させつつ URL パス・クエリ文字列は一切送信しない）
  - **必須検証:** 本番公開後に Chrome DevTools Console で **CSP 違反エラー 0 件** かつ Fraud Defense + Cloud AI が正常動作することを実測確認（不備があればドキュメント検証済み公式エンドポイントのみ調整）。
- **既存不変条件維持:** S1〜S5（Fail-Closed、明示承認、TOCTOU 防止、P0 S3 正規化、Schema v2.0 Receipt、D014 遅延 App Check、デザイン凍結）。
- **残存リスク記録維持:** `npm audit` High 4 件（`@grpc/grpc-js@1.9.16`：`dist/` 非混入・開発環境存在）、過去 `_ga` Cookie（隔離環境 0 件・発生元未特定）、個人 Google アカウント対象外。

---

## 7. コスト管理・利用制限
- **Firebase 料金プラン:** **Spark（無料枠）を維持**。Blaze への切替・課金有効化はオーナー明示承認なしに行わない。
- **無料枠保護対策:**
  - App Check Enforcement（Fraud Defense）によりボット・スクリプトによる API 濫用を遮断。
  - アプリ側単回承認・二重送信ロック（`CloudGateway.inFlight`）・自動再送禁止により意図しない連続 API 消費を防止。
  - ハッカソン審査期間中（審査完了まで無料公開維持が必要）は Firebase Console の Usage / Quota ダッシュボードをオーナーが定期確認し、想定外急増時は即座に Hosting 無効化またはロールバック可能な体制を維持。

---

## 8. ハッカソン提出用成果物（[docs/07-submission.md](07-submission.md) 準拠）
1. **公開デモ URL:** Firebase Hosting 公開 URL（審査期間中、無料アクセス維持）。
2. **公開ソースリポジトリ:**
   - `README.md`（英語：概要、Chrome >=139 要件、アーキテクチャ、セキュリティ不変条件と限界、セットアップ手順、テストコマンド、公開デモリンク、非機密スクリーンショット）。
   - `LICENSE`（Apache-2.0 本文 — オーナー承認後に配置）。
   - `THIRD_PARTY_NOTICES.md`（React, Firebase JS SDK, Vite 等の帰属表記）。
   - 全履歴・追跡ファイルに実キー・デバッグトークン・実 PII・HAR が 0 件であることの最終証明。
3. **提出支援資料（`submission/`）:**
   - `submission/DEVPOST.md`（Devpost 提出文面ドラフト：Title, Tagline, Inspiration, What it does, How we built it, Challenges, Accomplishments, What we learned, What's next, Limitations — 実測値のみ記載、誇張・未検証主張禁止）。
   - `submission/VIDEO_SCRIPT.md`（英語ナレーション／字幕台本、タイムスタンプ付き）。
   - `submission/CHECKLIST.md`（公式ルール `https://firebasehybridaihackathon.devpost.com/rules` 照合チェックリスト）。

---

## 9. デモシナリオおよびデモ動画構成（目標 2:45・英語／英語字幕・実機録画のみ）
> すべての録画は **合成フィクスチャのみ** を使用し、DevTools Console・API キー・認証トークン・個人ブラウザ履歴を一切映さないこと。

| 時間 | シーン | 内容・訴求ポイント |
|---|---|---|
| `0:00–0:20` | **Problem** | クラウド AI の便利さと、社外秘・個人情報をそのまま送信するリスクを端的に提示（SecretBridge Hero 画面）。 |
| `0:20–0:55` | **Step 1: On-Device Protect** | 合成 `Invoice Reminder` で `Analyze & Protect` 実行（`ONLY_ON_DEVICE` / Gemini Nano + 決定論ルール）。5 件検出・ハイライト・`0` クラウド通信（D014 分離により承認前は App Check 通信すら 0 件）。 |
| `0:55–1:25` | **Step 2: Trust Boundary & S3 Guard** | 3 領域 Trust Boundary 提示。既知機密値（例：`morgan@example.invalid` や `$8500`）を再混入→S3 即時ブロックを実演。削除後に完全論理プロンプトを確認し明示承認チェック。 |
| `1:25–1:55` | **Step 3: Cloud Inference & Local Restore** | `Approve & Send to Cloud`（`ONLY_IN_CLOUD` / Fraud Defense App Check 付き）→マスク済み応答の受領→端末内 1 パス復元＆青/緑の連動ハイライト→Schema v2.0 Privacy Receipt 提示。 |
| `1:55–2:25` | **Evidence: Network, Local-Only & Fail-Closed** | DevTools Network で送信本文に合成カナリア 0 件であることを提示。続けて Local-Only Mode（クラウド 0 件）と非対応環境 / オフラインの Fail-Closed 挙動を紹介。 |
| `2:25–2:45` | **Architecture & Honest Limitations** | Hybrid AI アーキテクチャ（Firebase AI Logic + Gemini Nano + Gemini Cloud + Fraud Defense）と、未検出 PII への人間レビュー必須・完全匿名化非保証という誠実な限界明示で締めくくる。 |

---

## 10. README および技術アーキテクチャ資料
- 現在の開発用スタブ `README.md` を、ハッカソン審査員・OSS 閲覧者向けの **英語本番 README** へ刷新：
  - Project overview & value proposition（*SecretBridge — Powerful AI. Less disclosure.*）
  - Architecture diagram (Mermaid) showing `secretbridge-local` (`ONLY_ON_DEVICE`) vs lazy `[DEFAULT]` (`ONLY_IN_CLOUD` + `ReCaptchaEnterpriseProvider`) + Fail-Closed `CloudGateway`
  - Security model, Privacy Receipt Schema 2.0, and **Honest Threat Model & Limitations**（完全匿名化や一般的 Prompt Injection 完全防御を主張しない）
  - Browser & hardware prerequisites（Desktop Chrome >= 139, Gemini Nano flags/storage）
  - Local setup (`.env.example`), automated tests (`npm test`, `npm run test:e2e`, `node scripts/audit-cdp.mjs`), and verified real-device evidence links.

---

## 11. 障害時のロールバック手順
1. **Firebase Hosting 即時ロールバック:**
   - Firebase Console → Hosting → リリース履歴から直前の正常バージョンへワンクリック Rollback、または CLI で `firebase hosting:clone` / 前リリース復元。
   - 深刻な障害・異常課金懸念時は `firebase hosting:disable` で公開を一時停止。
2. **コード・設定ロールバック:**
   - Phase 3 完了ローカル Git チェックポイントまたは直前の安定コミットへ `git revert`（破壊的 `reset --hard` や force-push は禁止）。
   - 本番 CSP エラー発生時は、App Check Enforcement を無効化するのではなく、Console の CSP エラー対象ドメインが Firebase/Google 公式ドキュメント記載エンドポイントであることを確認した上で `firebase.json` の CSP のみを最小修正→再デプロイ。
3. **App Check / Fraud Defense 異常時の切り分け:**
   - **禁止:** エラー回避のために App Check Enforcement を無断解除しない（[docs/06-firebase.md](06-firebase.md)）。
   - 切り分け順：① reCAPTCHA Enterprise 許可ドメインに Hosting ドメイン登録済みか → ② 本番 CSP の `script-src`/`frame-src`/`connect-src` でブロックされていないか → ③ 公開ドメインの `VITE_FIREBASE_APPCHECK_SITE_KEY` が正しいか。

---

## 12. オーナー操作が必要な項目一覧（Phase 4 承認後）
1. **Phase 4 開始承認**（併せて以下 2 点の可否決定）：
   - タイムアウトデフォルト `30s → 60s`（+ `90s` 選択肢）変更の可否
   - OSS ライセンスを `Apache-2.0` とすることの承認
2. **Firebase Console / Google Cloud 操作（オーナー権限必須）：**
   - reCAPTCHA Enterprise キーの許可ドメインに公開 Hosting ドメイン確認・登録
   - App Check Enforcement（Firebase AI Logic）状態確認／有効化
   - Firebase CLI ログイン（`firebase login`）および公開 Hosting デプロイ承認
3. **Gate G4 実機公開検証（別 Chrome プロファイル、約 5〜8 分）：**
   - 公開 URL 上での `G4-01`〜`G4-12` の実機確認（特に Fraud Defense 認証・`X-Firebase-AppCheck` ヘッダー・独立 SHA-256 照合・Enforcement 拒否テスト）
4. **デモ動画録画・GitHub 公開 push・Devpost 提出（すべてオーナー最終確認・実行）：**
   - リモート GitHub への push、デモ動画の公開アップロード、Devpost フォームへの最終提出。
