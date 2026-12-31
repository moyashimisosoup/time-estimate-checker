# Googleログインの同期（手元で組み込み、未公開）

2026-12-29 JST。公開版には設定がなく、雲ボタンも通信も現れない。試験はすべて架空の記録、架空のログイン、架空のサーバーで行った。

画面：[スマホ](images/google-sync-phone.png) / [PC](images/google-sync-pc.png)

| ファイル | 役割 |
|---|---|
| `sync/google-login.mjs` | google-login-kit の `src/client.mjs` の写し。直すときは kit が先 |
| `sync/auto-sync.mjs` | 順番の制御。初回の同意まで1件も送らない。通信失敗は1〜15分の間隔で再試行 |
| `sync/sync-panel.mjs` | 雲ボタンとカード |
| `sync/google-entry.mjs` | 接続。設定 null なら何もしない |
| `sync/google-gateway.mjs` | 同期サーバー。ログイン部品の証明だけを受け付ける。メール方式の `pilot-gateway.mjs` は変えていない |
| `evaluation/supabase/google-activation.mjs` | サーバーの起動条件。設定が1つでも欠けると503のまま |
| `evaluation/google/build.mjs` | 公開ページとWindows版で共通の画面一式を作る。Supabase のSDKは含まない |
| `desktop/LoopbackLogin.cs` | Windows版のログインの戻り先。127.0.0.1 の空いた番号で1回だけ受け取る |

## 決まり
- 利用者に聞くのは、アカウントへの初回の送信前と、2台が互いの訂正を知らずに同じ記録を直したときだけ。
- 相手がこの端末の版を知った上で直した記録は、聞かずに反映する。前の版は訂正の履歴に残る。
- 計測中のタイマーは送らず、受信でも変えない。編集欄が開いている間は受信した記録を書き込まない。
- ログアウトしても端末の記録は残る。別のアカウントでは改めて同意を取る。

## 検査の条件を変えた箇所
- `sync/conflict-review.mjs`：サーバーが断った後に端末でさらに訂正した記録は、これまで端末側を選べなかった。断られた版の続きで、予測も同じときに限り選べるようにした。
- `applyReviewedServerVersion` は、利用者が選んだ版に加えて上の自動反映でも使う。書き込み直前の照合は同じ。

- Windows版は、これまで分析の窓だけに許していた通信を、Google用の設定があるときだけ計測の窓にも許す。作業は計測の窓で終わるため。相手先は、ログイン3種、公開鍵、送信、受信の完全一致だけ。

## Windows版のログイン
1. 分析の窓で「Googleでログイン」を押すと、アプリが 127.0.0.1 で待ち始め、番号を画面に渡す。
2. 画面が作ったアドレスを、アプリが検査してから普段のブラウザーで開く。設定したログインサーバー以外は開かない。
3. ブラウザーが戻した1回限りのコードを、合言葉（state）が一致するときだけ画面に渡す。10分で待つのをやめる。
4. 計測の窓は画面を出さずに同期する。2つの窓は同じ保存場所を使い、同時には動かない。

## 配備のときに決めること（未承認）
- サーバーの環境変数：`TEC_SYNC_ACTIVATION=google-login-v1`、`TEC_SYNC_LOGIN_ORIGIN`、`TEC_SYNC_ALLOWED_ORIGINS`、`TEC_SYNC_EXPECTED_PROJECT_URL`、`TEC_RUNTIME_DB_PASSWORD`、`TEC_RUNTIME_DB_CA`。Supabase 側の証明の確認は切る（このサーバーが自分で確かめる）。
- 利用者の一覧はサーバーに置かない。登録できる人数はログイン部品の `MAX_ACCOUNTS` で決まる。初期は1。
- 今の公開ページは github.io にある。同じ持ち主のほかのページと保存場所を共有するので、それらに不正なコードが入るとログインの値を読まれうる。移すとスマホの記録を移し替える手間が出る。
- ログイン部品の `origins` に `https://time-estimate-checker.local` を入れ、`loopback` を有効にする。

## 残り
- 同期先の記録を消す窓口がサーバーにないので、画面にも出していない。
- 本物のGoogleログイン、実通信、iPhone実機、Windows実機は未確認。Windows版は GitHub の Windows 上で、存在しないログインサーバーを相手に試験する。
