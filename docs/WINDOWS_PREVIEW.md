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
