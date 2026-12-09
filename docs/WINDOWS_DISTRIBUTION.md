# Windows配布計画（未実装）

[App Factory Windows Kit START HERE](https://github.com/moyashimisosoup/app-factory/blob/main/docs/WINDOWS_KIT_START_HERE.md)、[標準仕様](https://github.com/moyashimisosoup/app-factory/blob/main/docs/WINDOWS_DISTRIBUTION_STANDARD.md)、[検収](https://github.com/moyashimisosoup/app-factory/blob/main/docs/WINDOWS_KIT_ACCEPTANCE.md) に従い評価キットの不変commitを選定する。正式導入・コード再利用・署名・公開は権利および承認を確認する。

日本語per-user Setup、アプリ内更新、安定ランチャー、更新検証、旧版保全と復旧、利用者データ保護付きアンインストール、Windows配布CIを必須タスクにする。署名済みチャネルの未署名fallbackは禁止。署名方式・配布先・ダウンローダ型Setupの実現方式は別途決定。Windows最前面表示、タスクトレイ、DPI、マルチモニタ、スリープ/再起動復元、IME、更新中の計測記録保全を検収。共通ミニタイマーの再利用は出典・権利・独立性確認後。評価CIと物理実機検収と正式配布を分ける。
