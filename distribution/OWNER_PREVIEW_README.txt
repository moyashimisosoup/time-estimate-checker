時間の見積もりの甘さチェッカー Windows 個人検収用 v0.6.4

未署名の評価版です。Windows 11 x64、WebView2 Evergreen Runtimeが必要。
本番配布・署名済みチャネルではありません。出所をGitHubの固定CIで照合してください。
Windowsの保護機能を無効にしないでください。

1. ZIPを展開して TimeEstimateChecker-Preview-Setup.exe を実行。
2. 日本語セットアップの案内に従い、デスクトップのショートカットを作成。
3. ショートカット timeestimatechecker-preview から起動。Pythonや.NET SDK不要。
4. 最初は架空の作業で検収。計測中の「小さく」で最前面表示。
5. 履歴・分析 → 記録管理 → Windows版の更新 → バックアップして更新画面へ。
   記録の保存を確認後、開発者から別経路で取得した照合値と更新ファイルを指定。
   更新ファイルは manifest.json と timeestimatechecker-preview-update.zip の組。
   付属のSetupは初回版のみ。次の実更新ファイルはまだ提供していません。
   自動通信・自動適用はありません。署名済み版への代替にはできません。
6. 本体が起動できないときは、インストール先の Maintenance.exe を起動。
   中断した更新の復旧、互換性を確認した直前版への切替を利用できます。
   破損した本体の同一版修復は未対応です。
7. Windowsの「インストールされているアプリ」から削除できます。
   データと管理版を保持します。

既定のインストール先: %LOCALAPPDATA%\Programs\timeestimatechecker-preview
管理版: %LOCALAPPDATA%\timeestimatechecker-preview\managed
記録: %LOCALAPPDATA%\TimeEstimateChecker\data
既存portable版と記録領域を共用します。並行起動・更新は避けてください。
Web版とは独立した保存領域です。同期なし。
詳細: evidence.json の検収結果・Setup SHA-256 を参照。
