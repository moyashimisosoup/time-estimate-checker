# Windows配布計画（評価ホスト実装済み・配布未実装）

[App Factory Windows Kit START HERE](https://github.com/moyashimisosoup/app-factory/blob/main/docs/WINDOWS_KIT_START_HERE.md)、[標準仕様](https://github.com/moyashimisosoup/app-factory/blob/main/docs/WINDOWS_DISTRIBUTION_STANDARD.md)、[検収](https://github.com/moyashimisosoup/app-factory/blob/main/docs/WINDOWS_KIT_ACCEPTANCE.md) に従い評価キットの不変commitを選定する。正式導入・コード再利用・署名・公開は権利および承認を確認する。

日本語per-user Setup、アプリ内更新、安定ランチャー、更新検証、旧版保全と復旧、利用者データ保護付きアンインストール、Windows配布CIを必須タスクにする。署名済みチャネルの未署名fallbackは禁止。署名方式・配布先・ダウンローダ型Setupの実現方式は別途決定。Windows最前面表示、タスクトレイ、DPI、マルチモニタ、スリープ/再起動復元、IME、更新中の計測記録保全を検収。共通ミニタイマーの再利用は出典・権利・独立性確認後。評価CIと物理実機検収と正式配布を分ける。

## APP-038評価段階
2026-12-11：PR #11のWindows x64評価ホストは同梱HTML・最前面切替のPR CI成功。App Factory参照時HEAD eb191c32539b8fb3c1aed7ee66c3cb65e32464ab、限定MIT適用範囲とadapter contractを確認。共通Kitのファイルは未導入。次の工程は利用者による個別導入承認、固定した対象ファイル/CI/依存物の照合、独立app ID/GUID・managed/data/install root・--af-update-smoke契約の設計、評価用Setup/旧版更新の検収。署名・正式配布は別ゲート。
