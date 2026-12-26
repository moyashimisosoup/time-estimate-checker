# 同期の有効化 第1段階（Dotへの引き継ぎ）

**合格（2026-12-26 21:15 JST、[記録](https://github.com/moyashimisosoup/time-estimate-checker/pull/99#issuecomment-8092750890)）。** 本人のログイン、認証済みの受信、0件の維持を確かめた。この文書は当時の手順の記録で、コードと照合値は `31039cd` のもの。続きは[第2段階の計画](SYNC_STAGE2_PLAN.md)。

2026-12-23 JST。本人の承認範囲は次のとおり。

- 対象は既存の試験用 Supabase（Free・東京）だけ。
- 本人アカウント1つと接続元2つだけを許可する。
- **0件の受信で、認証済みの接続を確かめるところまで。**
- 手順1〜4がすべて期待どおりに終わったあと、接続設定を入れた Safari 用ビルドを、既存のステージング（app038-tec-owner-staging）へ Dot が配備する（追加承認、2026-12-23）。

範囲外：架空記録A・Bを含むすべての記録の送信、実記録、一般公開、有料化、プロジェクトの再開、新しいサービスの契約。必要になったら止めて本人に確認する。

## 注意
サーバーを有効にすると、A・Bの2件の送信もサーバー側では受け付ける状態になる。受信だけを許す設定はない。この段階では、画面の送信操作をしないことで「書き込みなし」を守る。確認が終わったら、手順6で件数が0のままであることを読み戻す。

## 使うもの
- コード：`31039cd`（メールのリンクの貼り付けに対応）。以後の変更はこの文書だけ。**手順4に入る前に、PR #99 のチェックがすべて成功していることを確かめる。** サーバー一式の内容は `63c6dc3` と同じ。
- サーバー一式：`node evaluation/supabase/edge-driver/build-edge-bundle.mjs <新しいフォルダー> --activation-candidate`
- 照合用 SHA256：`index.ts` = `059bdf98af19822ae9a782d8f9d68809b2da029a6083c95ff90f8d5e48add9c0`、`gateway.mjs` = `8eb115f7f9b95a10c5d5d01abb045f064b95cc03bd07d0b9307e628b83531d14`、`deno.lock` = `bce2f06390f204cd600dfb4275e3f27887f305f117ba5fc94fd445c46448cbf6`
- 接続元：`https://app038-tec-owner-staging.pages.dev` と `https://time-estimate-checker.local`

プロジェクト名、アカウントのID、メールアドレス、キー、パスワードは、このリポジトリ、PR、会話、ログに書かない。

## 手順
1. **変更前の読み取り（Dot）**：プロジェクトが稼働中であること、新規登録が無効であること、アプリの利用者（Authentication → Users）の人数（12/13 時点では0人。本人の1人だけなら続行し、それ以外の利用者がいれば止める）、`tec_archive_runtime` が LOGIN なしであること、記録が0件であること、`tec-staging-sync` が無効版であることを確かめる。2026-12-13 の記録と違えば止める。
2. **利用者の登録（本人の依頼で Dot が代行可、2026-12-23）と、パスワードの登録（本人だけ）**：
   - アプリにサインインする利用者を1人登録する（管理画面の Authentication → Users）。手順1で本人の利用者がすでに1人だけ登録されていれば、それを使い、追加しない。
   - Dot が登録する場合は「Send invitation」で本人のメールアドレスへ1通だけ招待を送る。パスワードは作らず、入力もしない。新規登録は無効のままにし、設定を変えないと招待できないときは止めて報告する。本人が招待メールのリンクを開いたあと、利用者が1人で、メールが確認済みになったことを読み取る。
   - 管理画面に入るための Supabase アカウントは既存のものを使う。これはアプリの利用者とは別のもので、新しく作らない。
   - 本人だけが行う：`pwsh -NoProfile -File evaluation/supabase/set-runtime-password.ps1` でパスワードを作り、案内どおりに2か所へ貼り付ける。SQL エディターに入るのは SCRAM-SHA-256 の検証値だけで、`psql` の `\password` と同じくパスワードそのものは送らない。パスワードは Edge の秘密設定 `TEC_RUNTIME_DB_PASSWORD` にだけ入る。ロールは LOGIN なしのまま変わらない。
3. **設定（Dot）**：`TEC_SYNC_ACTIVATION` 以外を先に入れる。
   - `TEC_SYNC_EXPECTED_PROJECT_URL`：試験用プロジェクトのURL。`SUPABASE_URL` と一致すること
   - `TEC_SYNC_ALLOWED_ORIGINS`：`["https://app038-tec-owner-staging.pages.dev","https://time-estimate-checker.local"]`
   - `TEC_SYNC_ALLOWED_SUBJECT`：手順2の利用者のUUIDを1つ（小文字）
   - `TEC_RUNTIME_DB_CA`：管理画面から取得したCA証明書（PEM）
   - 確認メールの本文は標準のまま使う。変更もカスタムSMTPの設定もしない。Magic Link の文面に標準のリンク（`{{ .ConfirmationURL }}`）が入っていることだけを読み取る。
4. **配備と有効化（Dot）**：上の一式を `tec-staging-sync` に `verify_jwt=true` で配備し、まだ503であることを確かめる。次に `alter role tec_archive_runtime login;` を実行し、最後に `TEC_SYNC_ACTIVATION=owner-pilot-fixture-v2` を入れる。
5. **確認（Dotと本人）**：
   | 確認 | 期待する結果 |
   |---|---|
   | 未認証の要求 | 401 |
   | 許可していない接続元からの要求 | 403 |
   | 許可した接続元からの事前確認（OPTIONS） | 成功する。`verify_jwt` を外して通してはいけない |
   | 本人がサインインして受信（cursor 0） | 成功し、0件 |
6. **読み戻し（Dot）**：記録が0件のままで、アカウントが1つだけであることを確かめる。結果を合否と日時だけで [PR #99](https://github.com/moyashimisosoup/time-estimate-checker/pull/99) に残す。

手順5の本人の受信には、次の配備が要る。

## Safari 用ステージングの配備（手順4のあと、手順5の受信の前）
**開始条件**：手順1〜4がすべて期待どおり。1つでも違えば配備しない。

1. `31039cd` を改行 LF のまま新しく取得し、`evaluation/supabase` で `npm ci --ignore-scripts --no-audit --no-fund` を実行する。
2. リポジトリの外に、項目が4つだけの設定ファイルを Safari 用と Windows 用に作る。`frontendOrigin` だけが違う。
   - `frontendOrigin`：上の接続元のどちらか（末尾の `/` なし）
   - `projectUrl`：試験用プロジェクトのURL（末尾の `/` なし）
   - `publishableKey`：公開用キー（`sb_publishable_` で始まるもの）。secret や service_role のキーは入れない
   - `baseUrl`：`projectUrl` に `/functions/v1/tec-staging-sync/` を付けたもの
3. それぞれ `node build-pilot.mjs --private-config <設定ファイル>` で作る。`pilot-dist` が残っていると止まるので、1回ごとにリポジトリの外へ移す。
4. `node compare-pilot-builds.mjs <Safari用> <Windows用> https://app038-tec-owner-staging.pages.dev` を実行し、`enabled` が `true`、`fingerprint` が次の値と一致することを確かめる。違えば配備しない。
   `0ea7b51d333afb544c740efa2945ef4220eec0f64c7ab427e4c1fb469902e545`
5. 配備の前に、未認証の要求が Cloudflare Access のログインへ回されることを確かめる。Safari 用のフォルダーだけを既存のステージングへ配備し、同じ確認をもう一度行う。配備ごとの個別URLも遮断されていることを確かめる。遮断されていなければ、すぐに配備 `b923103e` へ戻す。
6. Windows 用のフォルダーは照合にだけ使い、配布しない。設定ファイルと2つのフォルダーは公開の場所に置かない。

戻し方：配備 `b923103e`（同期なしの v0.6.18）へ戻す。接続元は変えないので、Safari 側の記録は残る。

## メールのリンクでのサインイン（本人、手順5）
無料プランの標準メールは文面を変えられず、リンクだけが届く。アプリは、リンクを開かずに貼り付ける方式に対応した。

1. アプリでメールアドレスを入れ、「ログイン用メールを送る」を押す。
2. 届いたメールのリンクを**開かずに**コピーし、アプリの欄に貼り付けて「ログイン」を押す。
3. 「状態を確認」を押し、「未送信 0件」であることを見てから「同期を実行」を押す。未送信が0件なら受信だけが行われる。0件でなければ押さずに止める。「この端末の記録を確認」と「確認して確定」は、送信待ちを作る操作なので押さない。

- リンクは1回だけ使え、開くと使えなくなる。iPhone の標準の「メール」は、長押しのプレビューでページを読み込み、リンクを使ってしまうおそれがある。Gmail アプリか、PC のメール画面でコピーするほうが安全。
- 標準のメールは1時間に送れる数が少ない。失敗しても続けて送らず、間をあける。
- リンクはログインの鍵と同じなので、Dot にも Claude にも貼らない。

## 止まりやすい点
- 接続先は `db.<プロジェクト>.supabase.co:5432` の直接接続。IPv6 の到達性が原因で失敗する可能性がある。失敗しても、プーラーへの切り替え、有料の IPv4、管理者用の接続情報で代用しない。止めて Claude に戻す。
- 503 の本文が `staging_disabled` なら設定の不足か不一致、`staging_unavailable` なら起動後の処理の失敗。

## 止め方
1. `TEC_SYNC_ACTIVATION` を削除し、503を確かめる。
2. `alter role tec_archive_runtime nologin;`
3. ステージングを配備 `b923103e`（同期なし）へ戻す。

記録、アカウント、保存領域は削除しない。確認が途中で失敗したときも、この順で止めてから原因を調べる。
