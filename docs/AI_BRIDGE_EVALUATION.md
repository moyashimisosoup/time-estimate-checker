# APP-038 AI Bridge 適合性評価（Experimental / 2026-12-12）

## 結論
[App Factory #64](https://github.com/moyashimisosoup/app-factory/issues/64) の薄い入出力契約を採用候補とする。既存のタイマー・保存・予測・同期を置換しない。APP-040の[先行提案](https://github.com/moyashimisosoup/weather-wellness-checker/blob/c3c2b5c6f8f79316c328f6388b072cc229deb8ae/docs/AI_BRIDGE_PROPOSAL.md) と[技術資産カタログ](https://github.com/moyashimisosoup/app-factory/blob/main/docs/TECH_ASSETS.md) を参照。本評価の基準は main ec91159c1a90014c2c3b2776b2dbd48c8c0298cc、index.html blob f94574351b5d4222ce0e8726955f2ed4c73942bd。既存公開版 v0.6.4 を変更しない。Supabase試験環境への接続承認はAI接続・実記録転送を含まない。

## 重複と不足
| 領域 | 既存 | 判断 |
|---|---|---|
| DATA・分析出力 | index.html makeCore.aiPacket / aiInstruction、Markdown指示＋JSON、作業名の仮名化が既定、本人が手動で共有 | 新分析基盤不要。期間指定・集計のみの最小パケットを追加候補。現行の全期間の個票は再識別リスクあり。 |
| DATA・入力 | retrospective / revise / importPlan / archivePlan、復元プレビュー、追加のみ、既存ID競合拒否 | AI用の下書きスキーマだけ新設候補。バックアップ形式をAIに直接生成させない。 |
| SYNC | sync/migration.mjs, revision-review.mjs, conflict-review.mjs, protocol.mjs, outbox.mjs, reflection.mjs | preview/CAS/再送・受領・競合の考え方を再利用。同期outboxを新規入力の正本にせず、通常の保存に接続。 |
| AUTH | sync/account.mjs, supabase-auth.mjs, web-identity.mjs、試験専用認証 | ローカル貼付はログイン不要。将来外部接続では認証とAI操作権限を分離、既存トークンをAIへ渡さない。 |
| QUALITY | coreの統計・既存Node/Chrome/DB CI | 合成データで契約・確認・競合・保存失敗の検査を追加。 |

## 具体的な価値と優先順位
A1 採用候補（最優先）：既に終えた作業を自然文でAIに整理させ、1件または少数の事後記録案をJSONで受け取る。例「架空の資料整理を12/12 14:10〜14:40」。本人が作業名・日付・開始終了・30分を確認し、既存retrospectiveで追加する。見積もり精度の対象外、実作業・中断不明。AIの推測で欠測を埋めない。
A2 採用候補：これから行う作業の作業名と時間の提案を通常の開始欄に下書き反映。AIの推定と本人の見積もりを混同しない。初期評価はフィールドの候補表示まで。本人が明示的に採用し通常の開始操作をする。AI推奨値の由来を記録する場合は既存prediction sidecarと混同せず別設計・別検証。AIによる自動開始、中断、完了は禁止。
A3 採用候補：既存の分析書き出しに、期間/集計粒度を本人が選べる集計のみのパケットを追加。C.stats等の既知解を使用、AIは説明・助言に限定。分母、欠測、除外、訂正、期間、単位、少数標本、予測の検証条件を明示。作業名・正確な日時・個票は既定で出さない。
B 保留：AIからの直接検索、訂正・確定操作、MCP等。ローカルの実用価値が確認できてから合成評価。プラン、提供条件、認証、主体・範囲、外部AIのデータ処理、費用、明示承認を先に照合。
対象外（初期）：削除、全消去、全復元、バックグラウンド計測、代理ログイン、クラウド自動送信、作業名の自動共有、実績に合わせた事前見積もりの捏造。

## ローカル下書き契約案（未実装）
AIが返すのは versioned draft のみ。初期は draftVersion=1、kind=retrospective、items（最大20件）を想定。項目は title（nullは未指定、空文字を許すかは通常UIとの整合で決定）、start/end（RFC3339 offset付き日時、精度は分または秒）、zone（IANA zone、明示できない場合は未確定）に限定。曖昧な日時/時差、DST不整合、終了が開始以前、未来の事後記録、管理フィールド、余計なキー、過大入力、矛盾を拒否または要確認。相対時刻・「30分くらい」は本人が確認するまで確定値にしない。元の自然文は保存不要。AIからid、owner、event、revision、trial、entryMode、estimateBasis、qualityFlags、保存日時、既存記録の上書き指示を受け取らない。
将来の prospective draft は別kindとし、事後記録にestimateを付けて見積もり精度の母数を汚染しない。現行v1の実測と予測の意味を保存。

## 確認と保存
入口は履歴 > 記録管理の任意「AI入力案を取り込む」（名称案）。開始画面3要素固定、AI未利用時は従来のUI/オフライン動作。既存の復元ボタンとは分けるが検証・保存関数は再利用。貼付→厳密検証→編集可能なプレビュー→本人確定→保存読戻し→受領表示。未確定案は端末メモリに置き、取消/期限切れで破棄。確定時に対象ハッシュ、期限、既存state/revisionを照合し既存writer lock内で最新状態を再検証。再送冪等性は入力案に対するアプリ生成の受領ID等を検討（同じ内容の別作業を誤って排除しない）。受領証と記録を同じ原子的保存単位で扱えることを設計してから採用。複数タブでロックなしの場合はAI確定を停止する。失敗時の成功表示禁止、既存activeを変更しない。同期は別途本人の既存明示同期手順のみ。
AIの文言やタイトル中の命令を実行しない。textContent等で表示、URLクエリ/ログ/GitHub/CIに実データを書かない。新たな外部依存は不要。

## 最小評価と受入
まず独立のJSON draft validator/preview を合成fixtureで評価（保存UIや公開は含めない）。その後、既存coreに結合し、1件/複数件追加、日付/時差、曖昧/無効値、未知キー、管理項目拒否、事後の統計除外、保存失敗、期限切れ、取消、古いpreview、再送、同名同時刻の意図的再記録、active維持、ロック不能、オフライン、名前なし集計、実行不能なメモの扱いを検証する。実装開始/公開は個別判断。実記録の外部AI転送やMCP登録は今回承認範囲外。ライセンス確認と第二アプリでの再利用評価後に共通契約候補をFactoryへ還元し、専用Repoや共通基盤を先に作らない。

## E2a: 承認後の隔離合成実モデル評価（2026-12-13 JST）
App Factory共通契約 [PR #63](https://github.com/moyashimisosoup/app-factory/pull/63) 固定HEAD e4813d13978268e53a4c357a5e26233eb0d20053、APP-040 [PR #8](https://github.com/moyashimisosoup/weather-wellness-checker/pull/8) HEAD 59e1f81275c48862714c6766aad499c9e0bf2d07 を照合。共通envelope単件を先行し、複数件・prospective・実確定は保留。evaluation/ai-bridge.mjs は本番index.htmlに接続せず、既存テストと同じ方法でmakeCoreを注入。実retrospective/importPlanで候補検証、statsの既存定義で7/30/90日の集計候補を生成。作業名・個票・正確な日時・IDを集計に含めず、5件未満の対象または完了件数は集計を抑止（匿名性の保証ではない）。分析対象と期間は本人選択を前提。事後記録は見積・実作業・中断をnullに維持、タイマー操作不可。通常UI・同期・永続store・公開設定を変更しない。独立に記述した厳格JSON scannerと日時検査をAPP-040の同等境界と比較する。共通SDK/汎用schema validator/永続transaction/実AI接続ではない。schemaと例はevaluation配下、試験は node --test tests/ai-bridge.test.mjs。CI成功と移植性・正式採用は区別する。

共通境界の固定合成fixture：[App Factory正本](https://github.com/moyashimisosoup/app-factory/blob/08f595db5eba5ad9bed157b4c2f85e5224c0fb88/evaluation/ai-bridge/lexical-vectors.synthetic.json) blob `abd6af1686d5183908de122faa463c52bd49b887`（31ケース）。評価用に同一JSONを配置しCIで実adapterを検証する。アプリコードの複製・本番SDK導入ではない。権利確認・汎用schema検証・永続保存・実環境検収は別。
