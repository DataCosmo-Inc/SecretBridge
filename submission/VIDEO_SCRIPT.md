# SecretBridge — Demo Video Script, English Subtitles & Japanese Shooting Guide (Target: 2:45 / Official Max: 3:00)

> **公式ルール準拠（2026-11-28 確認）：**
> - 最大再生時間：**3 分 00 秒以内**（超過時は先頭 3 分のみ審査対象）→ 本台本は **2 分 45 秒** で完結。
> - 公開先：**YouTube**（公開設定 / Public）へアップロードし Devpost フォームへリンク提出。
> - 言語：英語ナレーション + 英語字幕（下記 SRT を YouTube 字幕トラックまたは焼込みで使用）。
> - **撮影安全ルール（厳守）：**
>   - 公開本番 URL（`https://secretbridge.web.app`）を **クリーンな別 Chrome プロファイル**（デバッグトークンなし・個人ブックマーク／拡張機能なし）で撮影すること。
>   - 使用データは **合成フィクスチャ（`Invoice Reminder` 等）のみ**。実個人情報・社外秘は一切入力しない。
>   - **API キー、App Check トークン実値、Cookie、認証ヘッダー実値（`X-Firebase-AppCheck` の値等）、Firebase Console 認証情報、個人メールアドレスを絶対に画面に映さないこと。**
>   - DevTools `Network` を映す場合は **Request 一覧（URL・Status・件数）のみ** または **Payload タブの合成本文のみ** とし、**`Headers` タブの認証ヘッダー実値や `Console` タブは展開しないこと。**
>   - 推論待ち時間（特に Local-Only 約 `37.8s` やローカル解析約 `8s`）を編集で早送り／カットする場合は、画面上に **`[Time-lapse / Edited for length — actual run: 37.8s]`** 等の明示テロップを必ず入れること。
>   - 「完全匿名化」「漏洩ゼロ保証」「第三者認証」等の誇張表現は禁止。

---

## シーン構成・日本語撮影指示・英語ナレーション（合計 2:45）

### Scene 1 | `0:00 – 0:18`（18秒）— 問題提起 & SecretBridge のコンセプト
- **撮影対象（日本語指示）：**
  - `https://secretbridge.web.app` を 1920×1080（ズーム 100%）で表示。Hero 見出し `Powerful AI. Less disclosure.` と 3 ステップ構造（`1. Protect`, `2. Collaborate`, `3. Restore`）をゆっくり見せる。
  - **クリック箇所：** なし（画面提示のみ）。
  - **編集指示：** 画面下部に小テロップで `Live on Firebase Hosting: secretbridge.web.app` を表示可。
- **Narration (EN):**
  > "People paste raw invoices and meeting notes into cloud AI every day—disclosing far more sensitive context than the task requires. SecretBridge uses on-device AI not merely as an alternative to cloud AI, but as a privacy protection layer that makes cloud AI safer to use."

### Scene 2 | `0:18 – 0:50`（32秒）— Invoice Reminder デモ & オンデバイス機密情報検出 & 承認前通信 0 件
- **撮影対象（日本語指示）：**
  - 画面下部に DevTools `Network` タブをコンパクトに開いた状態で開始（`Fetch/XHR` フィルタまたは全リクエスト表示で、初期ロードが `HTML / JS / CSS` の 3 件・**外部 API 通信 0 件**であることを一瞬見せる）。
  - **クリック箇所：**
    1. `Enable Local AI` をクリック → `Local AI Ready` 表示を確認。
    2. サンプル `Invoice Reminder`（合成：`Morgan Example`, `Northstar Fiction Ltd.`, `morgan@example.invalid`, `$8,500`, `SB-CANARY-7719`）が選択されていることを確認。
    3. `Analyze & Protect` をクリック。
  - **表示内容：** 原文ハイライト、検出サマリー（5 件検出・AI 5/5・ルール 3・ユニーク保護値 5・置換トークン 5）、および **Network タブで外部 API 通信が依然 0 件**であること。
  - **編集指示：** ローカル解析待ち（約 7〜9 秒）を短縮する場合は、画面右上に **`[Edited: local analysis ~8s]`** と明記し、処理完了画面へ繋ぐ。
- **Narration (EN):**
  > "Watch our synthetic Invoice Reminder demo. On page load, SecretBridge makes zero external API calls. We enable local Gemini Nano in Firebase AI Logic's `ONLY_ON_DEVICE` mode—isolated on a dedicated local app so neither Cloud AI nor App Check initializes yet. Local AI plus deterministic rules detect five sensitive items and mask them into random session tokens in browser memory, still with zero outbound network requests."

### Scene 3 | `0:50 – 1:18`（28秒）— クラウド送信前の可視化・S3 漏洩検査・明示承認
- **撮影対象（日本語指示）：**
  - **クリック箇所：**
    1. `Continue to Payload Review`（または Step 2 表示領域へスクロール）。
    2. 3 領域の Trust Boundary（`Your Device` → `SecretBridge Security Gateway` → `Cloud AI`）と **Exact Complete Logical Prompt** を 3 秒間映す。
    3. 編集可能な Sanitized Payload 欄に、保護済みの合成値（例：`$8500` または `morgan@example.invalid`）をあえて一時入力 → 赤い **S3 Pre-Send Leakage Check Blocked** 警告と、承認チェックボックス／送信ボタンが無効化される様子を 4 秒間見せる。
    4. 再混入した文字を削除 → 緑の `S3 Passed (0 Known Sensitive Values Detected)` に戻ることを確認。
    5. 明示承認チェックボックスを ON にする。
  - **編集指示：** カットなし（リアルタイム撮影推奨）。
- **Narration (EN):**
  > "Step 2 enforces a verifiable disclosure boundary. You inspect the exact complete logical prompt before anything leaves your browser. If a protected secret—or even a normalized variant like a comma-less dollar amount—is re-introduced, our S3 pre-send guard blocks approval immediately. Once clean, you grant explicit single-use approval bound to the prompt's revision and SHA-256 digest."

### Scene 4 | `1:18 – 1:55`（37秒）— 正式な App Check 認証・クラウド推論・ローカル復元
- **撮影対象（日本語指示）：**
  - **クリック箇所：**
    1. `Approve & Send to Cloud` をクリック。
    2. **Network タブに注目（Headers タブは絶対に開かないこと！）：** 承認後に初めて `recaptcha` → `content-firebaseappcheck.googleapis.com` (`200`) → `firebasevertexai.googleapis.com` (`200`) が発火する時系列を 5 秒見せる（実測クラウド推論約 `3.8s`）。
    3. `firebasevertexai.googleapis.com` の **Payload タブのみ** を 3 秒映し、送信本文が `[[SB_...]]` トークンのみ（既知合成機密情報 0 件）であることを示す。**※Headers タブは開かない（トークン実値保護）。**
    4. **STEP 3 — Restore** へスクロールし、青色のクラウド応答プレースホルダーにマウスホバーして、緑色のローカル復元値（`Morgan Example`, `Northstar Fiction Ltd.`, `$8,500` 等、計 6 箇所復元・未知 0・欠落 0）が連動ハイライトされる様子を見せる。
  - **編集指示：** クラウド応答は約 `3.8s` なのでリアルタイム再生推奨。Network 行の `200` 部分に控えめな赤枠ハイライト可。
- **Narration (EN):**
  > "Only after explicit approval does SecretBridge lazily initialize Firebase App Check with Fraud Defense—no debug tokens—and send the sanitized prompt to Gemini Cloud in `ONLY_IN_CLOUD` mode. The outbound payload contains only placeholders. Back in the browser, the cloud response renders strictly as plain text, and all six token occurrences restore locally with synchronized highlighting and zero unknown or missing placeholders."

### Scene 5 | `1:55 – 2:25`（30秒）— Privacy Receipt Schema 2.0 & Local-Only Mode
- **撮影対象（日本語指示）：**
  - **前半（12秒）— Privacy Receipt：**
    - **クリック箇所：** **Privacy Receipt (Schema 2.0)** セクションへスクロールし、`Technical Verification Details` を開く。
    - **表示内容：** `IN_CLOUD`, `3827ms`, 独立 5 項目すべて `PASS`, 統一カウント, `Approved Digest (SHA-256)`（独立 `node:crypto` で実 HTTP 本文と一致検証済み）, および非保証境界（`notVerifiableByApp`）を 4 秒表示。
  - **後半（18秒）— Local-Only Mode：**
    - **クリック箇所：** Network タブをクリア（🚫）→ `Local-Only Mode` へ切替 → `Use Local AI Only` をクリック。
    - **表示内容：** `ON_DEVICE` 応答完了、`Network` 通信 **`0` 件**、および Local-Only Privacy Receipt で 5 項目が `N/A (NOT_APPLICABLE)` になることを表示。
  - **編集指示：** Local-Only 推論（実測約 `37.8s`）は中盤をカット／早送りし、画面に必ず **`[Time-lapse: actual on-device run 37.8s, first chunk 19.2s — 0 network requests]`** と明記すること。
- **Narration (EN):**
  > "Every run generates a metadata-only Privacy Receipt Schema 2.0—recording independent check states, the approved prompt's SHA-256 digest independently verified against the wire payload, and honest scope limits. Need zero cloud traffic? Local-Only Mode runs entirely on-device—shortened here from its 37.8-second GPU run—with zero network requests and honestly marks cloud checks Not Applicable."

### Scene 6 | `2:25 – 2:45`（20秒）— Fail-Closed 保証・技術的価値と将来性
- **撮影対象（日本語指示）：**
  - 最初の 5 秒：Firefox（または非対応ブラウザ）の静止画／短クリップで `On-Device AI Unavailable`（Fail-Closed：生入力をクラウドへ自動送信しない）を提示。
  - 残り 15 秒：クリーンなまとめスライド（アーキテクチャ図 + Gate G4 `12/12 PASS` 実測ハイライト + 誠実な限界明示：「人間レビュー必須・完全匿名化非保証」+ 今後：多言語 on-device 拡張・カスタムポリシープロファイル + End Card `SecretBridge — Powerful AI. Less disclosure. | https://secretbridge.web.app | Apache-2.0`）。
  - **編集指示：** 総尺が **2:45〜2:50**（必ず 3:00 未満）に収まることを確認。
- **Narration (EN):**
  > "On unsupported browsers, SecretBridge fails closed instead of silently forwarding raw data to the cloud. Redaction and human review reduce disclosure risk while staying transparent about real boundaries. Next, we plan to expand multilingual on-device models and domain templates. Built with Firebase AI Logic—this is SecretBridge: powerful AI, with less disclosure."

---

## English Subtitles (SRT — Ready for YouTube Upload)

```srt
1
00:00:00,000 --> 00:00:08,500
People paste raw invoices and meeting notes into cloud AI every day,
disclosing far more sensitive context than the task requires.

2
00:00:08,500 --> 00:00:18,000
SecretBridge uses on-device AI not merely as an alternative to cloud AI,
but as a privacy protection layer that makes cloud AI safer to use.

3
00:00:18,000 --> 00:00:32,000
On page load, SecretBridge makes zero external API calls.
Local Gemini Nano runs in ONLY_ON_DEVICE mode on an isolated local app.

4
00:00:32,000 --> 00:00:50,000
Neither Cloud AI nor App Check initializes yet. Local AI and deterministic rules
mask five synthetic items in memory with zero outbound requests.

5
00:00:50,000 --> 00:01:06,000
Step 2 enforces a verifiable disclosure boundary. If a protected secret or
normalized variant is re-introduced, our S3 guard blocks approval immediately.

6
00:01:06,000 --> 00:01:18,000
Once clean, you grant explicit single-use approval bound to the exact
logical prompt's revision and SHA-256 digest.

7
00:01:18,000 --> 00:01:36,000
Only after approval does SecretBridge lazily initialize App Check with
Fraud Defense and call Gemini Cloud in ONLY_IN_CLOUD mode with placeholders only.

8
00:01:36,000 --> 00:01:55,000
The cloud reply renders strictly as plain text, and all six token occurrences
restore locally with synchronized highlights and zero unknown placeholders.

9
00:01:55,000 --> 00:02:10,000
Privacy Receipt Schema 2.0 records independent check states, the approved SHA-256
digest verified against the wire payload, and honest scope limits.

10
00:02:10,000 --> 00:02:25,000
Local-Only Mode runs completely on-device (edited from 37.8s) with zero network
requests and honestly marks cloud checks Not Applicable.

11
00:02:25,000 --> 00:02:35,000
On unsupported browsers, SecretBridge fails closed instead of silently
forwarding raw input to the cloud.

12
00:02:35,000 --> 00:02:45,000
Built with Firebase AI Logic, expanding next to multilingual local models.
SecretBridge: Powerful AI. Less disclosure.
```
