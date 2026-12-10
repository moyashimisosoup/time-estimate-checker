# M2 Windowsミニ表示の評価実装

同じindex.htmlをWindows Forms + WebView2でローカル内蔵する。Web版とロジック・表示を共通化し、ネットワーク上のページを実行しない。Windows 11 x64を初期対象。WebView2 Evergreen Runtimeは端末に必要。SDKはMicrosoft.Web.WebView2 1.0.4370.26固定（NuGet公式 https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4370.26 ）、.NET 10評価。Runtime自体の更新はOS/管理者のポリシーに従う。

- 内蔵HTMLは固定仮想オリジン https://time-estimate-checker.local/index.html から読み込む。ホストオブジェクト公開なし、外部ナビゲーション・新規窓・権限要求・外部Webリソースを拒否（OS/WebView2自身の通信まで遮断する保証ではない）。ネイティブ橋渡しは同一ページからのmini:on/offのみ。
- 計測中の「小さく」で320×240論理px程度の最前面表示、戻す・完了で通常ウィンドウへ。通常ウィンドウは固定最前面ではない。初期画面3要素は変更なし。タスクトレイ、超小型表示、DPI/複数画面の完全検収は後続。
- データは %LOCALAPPDATA%\TimeEstimateChecker\data\webview2 の同一オリジン内localStorage。Webブラウザと独立。終了時にタイマーを強制完了させず、再起動後に日時差で復元。手動JSON移行はv0.5機能を使用。ユーザーSID単位の同一セッションで二重起動を抑制。
- CIはWindows x64 publish、内蔵HTMLハッシュ照合、別の一時プロファイルで実プロセス起動・開始・最前面切替・完了・解除を検査。合成データのみ。RuntimeやGUI制約で失敗した場合は合格扱いしない。非管理者物理端末、スリープ、長時間、再起動永続化、ファイル出力/取込、アクセシビリティは未検収。
- 評価用CI artifactは署名なし、配布版ではない。Setup・署名・安定ランチャー・updaterはApp Factoryの共通仕様と権利/承認を確認後。共通kitコードを今回コピーしていない。評価成果物は正式公開しない。

## PR検証記録
2026-12-11 03:06 JST：PR #11のHEAD 4fdf3855b9842d89ff5f938c488dab74c6f2940e、[Windows CI](https://github.com/moyashimisosoup/time-estimate-checker/actions/runs/48611793716)成功、[Web CI](https://github.com/moyashimisosoup/time-estimate-checker/actions/runs/48611793765)成功。CI評価artifact 16434374418（51,898,018 bytes、CI報告digest sha256:a4a4a54bab48adff639eb400e5918b3e54e15aaa4a48f456c04144b0463a4b54）。7日保持、署名なし・正式releaseではない。統合commit a46990ce48b9dd92fd0e3db4c671815c11f7971f の主要5ファイルとHTMLのblob一致を確認。物理Windows未検収。

## v0.5.1 検証拡張
二つの別プロセスで開始・中断・通常終了、再起動・中断復元・再開・完了を検査する合成smoke。CI専用に作成したTemp配下のGUID名プロファイルのみ使用。App Factory adapter仕様（参照HEAD eb191c32539b8fb3c1aed7ee66c3cb65e32464ab）に合わせた --af-update-smoke と隔離環境・30秒以内の正確な標準出力を検証。既存本番データにアクセスしない。共通kit本体は未導入、Setup/署名/更新の承認・実装は別。通常終了での復元試験であり突然の電源断やスリープ試験ではない。

## v0.5.1 検証結果
[初回PR CI](https://github.com/moyashimisosoup/time-estimate-checker/actions/runs/48613617240)：EXE・HTML・最前面・別プロセス再起動復元は成功したが、AFの一時フォルダ削除でWebView2子プロセスのファイルロック（WinError 32）により失敗。正常終了前に評価プロファイル削除を最大7秒再試行し、削除失敗なら成功を返さないよう修正。修正HEAD e62fb008242c43063552ce5835f9807c0b3889cc の[Windows CI](https://github.com/moyashimisosoup/time-estimate-checker/actions/runs/48614227982)と[Web CI](https://github.com/moyashimisosoup/time-estimate-checker/actions/runs/48614228022)成功、main統合 181b8b6232fe39e78397b9c46f71a4557f560b2f。評価artifact 16436214623、51,900,493 bytes、CI報告digest sha256:4c173dcef4250cce0dde3842b4ff772fe27fb0035e955589438395de40fcdbdb。7日保持・未署名。実機/異常終了/スリープ未検収。前回PR #11統合後Windows CI 48612253783 も成功を確認。
初回ログにSDK 11.0.100によるnet10ビルドとWindowsBase参照競合の警告あり。SDK選択固定・警告解消・依存物/SBOM確認は配布前の課題。共通kit本体未導入。

## SDK監査
統合後Windows CI 48614654716 のログで .NET 10.0.405 がインストールされても SDK 11.0.100 で実際にビルドされていたことを確認。WindowsBase 4.0/5.0 の MSB3277 警告は WebView2.Wpf 参照由来。global.json に 10.0.405、rollForward:disable、allowPrerelease:false を明記しCIで dotnet --version を検証する。警告を隠さない。SDK固定は再現性の基礎であり依存脆弱性監査・警告解消・正式配布の合格を意味しない。固定版の更新は別PRで検証する。参照 https://learn.microsoft.com/dotnet/core/tools/global-json 。

## WinForms参照監査
WebView2の不要WPF参照によるMSB3277を、WinForms専用条件の参照除外で解消する評価。既知報告 https://github.com/MicrosoftEdge/WebView2Feedback/issues/5219 および https://github.com/MicrosoftEdge/WebView2Feedback/issues/4860 を参照。警告抑制ではなくMSB3277をエラー化し、既存実プロセス検査を維持。正式配布・共通kit導入・依存脆弱性監査は別工程。
