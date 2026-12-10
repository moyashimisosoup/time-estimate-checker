# データ仕様 v0.1（実装前の案）

日時はUTCのISO 8601、タイムゾーンと当時のoffsetを別保存。時間量は整数ミリ秒、UIのみ丸める。UUIDとschema_versionを付ける。欠測はnullであり0と区別。

## タスク記録（集約ビュー）
task_id, title(nullable), category_id(nullable), planned_start_at(nullable), initial_estimate_ms(nullable), initial_estimate_recorded_at, estimate_basis (elapsed/active/unknown), planned_end_at(nullable), predicted_p50_ms/p80_ms(nullable), prediction_version, prediction_generated_at, accepted_estimate_ms(nullable), actual_start_at, completed_at, status(draft/running/paused/completed/canceled), entry_mode(prospective/retrospective/no_estimate), time_source, timezone, offset, optional_quantity/unit, optional_reason, created_at, updated_at, revision, quality_flags.

## イベント（正本）
event_id, task_id, device_id（ランダム識別子）、event_type, occurred_at, recorded_at, payload, schema_version, revision。予定・元見積もり・提案・採用・見積変更・開始・中断・再開・完了・中止・訂正を区別。訂正は元値と理由/時刻を保持。削除は同期用tombstoneを設計し、完全削除の扱いは別途決める。集約ビューはイベントから再構築できる。

## 時間の定義
- 経過時間＝完了−実開始。記録された中断の重複区間を統合した長さを引いた値を記録上の作業時間とする。未記録中断は検出できない。
- 着手遅延＝実開始−予定開始（予定がある場合のみ）。完了遅延＝実完了−当初予定終了（定義できる場合のみ）。
- 当初見積もりと、実績を知った後の再構成を区別。元見積もりを上書きしない。完了後の訂正は分析の対象可否を明示。
- 開始・停止時刻の差で表示を再計算。スリープ、強制終了、時計逆行、時刻補正、日跨ぎ、DST、中断中完了をテストする。単調時計は同一稼働中の検査に利用する案。異常時刻は確認フラグを付け、勝手に修正しない。

## 同期案
ローカル永続化を先に行う。認証付き保存先、ユーザー分離、冪等event_id、revision競合検出、オフラインキュー、復旧、重複・順序逆転・二端末同時操作の解決を設計する。同期の衝突を黙って上書きしない。初期版では一端末一稼働タスクを基本案とする。端末横断の開始/終了は同期確認後。

## 分析用派生情報
曜日、時間帯、季節、祝日、記録済み累積作業、前記録との間隔（休憩と断定しない）、作業分類、任意地域の気象。集計値は再計算可能にする。生の記録と予測モデル版を保持。CSVはUTF-8、JSONはschema_version付き、Excelは後続で仕様決定。CSV数式注入を防ぐ。全出力・復元・匿名化を別テスト。

## v0.5 ローカル取り込み
既存v1 JSON出力の完了記録を追加する。10MB/10000件まで、稼働中のタイマーを含むファイルは拒否。既存IDの同一・競合を区別し、いずれも上書きしない。時刻・時間・イベント状態遷移・訂正履歴の整合性を検査し、確認ボタン後に既存保存処理で追加。同期・完全復元ではない。AI資料は別の分析用抽出で取り込み非対応。

## v0.6.2 予測評価sidecar（ローカルのみ）
`time-estimate-checker.prediction-trial.v1.<recordId>` に schema_version, recordId, model, at, estimateMs, p50Ms, p80Ms, n, scope を保存。作業名は複製しない。元のv1記録形式を変更せず、ID・開始時刻・元見積もりで結合。個別の予測JSON出力のみ、通常JSON/同期/AI資料/再取込対象外。二キー書込が原子的ではないため、孤立したsidecarを未対応と明示し、既存データへの上書きはしない。端末の保存領域を消すと失われる。

## v0.6.3 候補：非破壊予測アーカイブ
v1 envelopeに任意の predictionTrials 配列を追加。新規予測開始と取込はタイマー状態・予測を同じ localStorage setItem で保存。従来の sidecar は削除しない。読取時に同一ID・同一内容を重複排除し、異内容は評価対象から除外して読取不可件数に含める。旧sidecarは通常JSON出力に統合し、新規予測開始または正常な取込で追加的に保存。新規予測は旧版UIでは見えないため、旧版復帰での予測表示は互換対象外。既存記録キーと各タイマーレコード形式は不変。
通常JSONと従来の予測専用JSONを追加取込可能。競合は上書きせず、同梱タイマー記録が競合する場合はその予測も追加しない。孤立予測は保持するがID・開始時刻・見積もりの一致条件を満たさなければ評価しない。稼働中のタイマーを含む通常JSONは従来通り取込拒否。読取不可時は通常JSONをタイマーのみと明示して出力し、予測の取込・予測開始・AI資料出力を停止する。破損元データを自動消去しない。複数タブの完全排他やクラウド同期は別工程。
