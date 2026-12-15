# 開発ロードマップ

| 段階 | 作業 | 受入条件 |
|---|---|---|
| M0 | 先行調査・設計 | 公開安全な文書と台帳。未決事項・検証計画を明記 |
| M1 | Web最小タイマー | 開始/中断/再開/完了/超過、任意入力、当初見積もり固定、ローカル永続化・再読込、合成テスト |
| M2 | Windowsミニ表示 | 通常/極小表示、最前面、DPI/再起動/スリープ、スマホWeb操作確認 |
| M3 | 履歴・基本統計・出力 | 事後/訂正/欠測、履歴、CSV/JSON、基本統計の既知解テスト。Excel出力を検討 |
| M4 | 同期・配布 | オフライン・認証・重複/競合・復元テスト、日本語Setup、更新/旧版復帰、データ保護、配布CI |
| M5 | 個人適応予測 | 時系列検証、本人とモデル独立評価、少数データfallback、予測提示は任意 |
| M6 | 高度分析 | 作業/時間帯/曜日、数量、任意気象、回帰/分位点等の妥当性検証 |
| M7 | 継続利用と改善 | 操作負担・未記録・予測精度・UIの実利用評価。公開は別承認 |

M1時点：単一HTMLの試作品・合成テストをPR #1でmain統合。PR CI成功、実機検収待ち。[試用方法・制約](M1_PROTOTYPE.md)。次の1操作はPC・スマホで操作と記録復元を試す。同期・Windows・配布は後続工程。Pagesはv0.6.2公開済み（PR #21）。初期画面固定・質感改善・事後記録・訂正・基本分析拡充をPR #4でmain統合、PR/統合後CIとPages配信成功、公開ページ取得確認。次の分析拡張は時系列推移・予測モデル・データ復元を優先する案（詳細未決）。先行アプリの実機比較、名称/商標、ライセンス、同期サービス、Windows実装技術、正式署名は未決。

2026-12-11：v0.4（PR #5）で吹き出しの重なりを構造的に解消する変更、専用分析画面、実測散布図・日別中央値・基準線・バッジを導入。PR/main CI・Pages成功、公開取得確認。実機検収待ち。

2026-12-11：v0.4.1（PR #7）で実機フィードバックを反映。白いプリセット、独自期間選択、分析画面の情報階層を整理。PR/main CI・Pages成功、公開取得確認。実機検収待ち。

2026-12-11：v0.4.2（PR #8）指定配色、v0.4.3（PR #9）完了画面のミニグラフ・アニメーションを公開。PR/main CI・Pages成功、実機検収待ち。次：個人予測、データ再取込等を検討。

2026-12-11：v0.5（PR #10）で％表示、AI向け分析資料、M3記録取り込みとM5個人予測の初期実装。PR/main CI成功。予測提示の履歴保存・自動補正は未実装。実機検収後、Windowsミニ表示・同期方式・予測改善へ。倍/分数等の自然な表現は全体UI検収時に再検討。

2026-12-11：M2初期Windows評価ホストをPR #11で統合。WebView2内蔵HTML、最前面ミニ切替、ローカル保存、合成データ実プロセスsmoke・x64 publishがPR CIで成功。[評価実装](WINDOWS_PREVIEW.md)。[同期設計](SYNC_DESIGN.md)を保存、サービス未選定・未実装。共通配布キットの正式採用、Setup/署名/更新、物理実機・再起動検収は未完。Web版はv0.5のまま。

2026-12-11：v0.5.1 PR #12で再起動復元試験・AF health契約試験・完了記録の双方向比較を追加。初回AF一時プロファイル削除失敗を修正し、PRのWindows/Web CI成功。main統合済み。共通kit正式採用前の評価、認証付き同期サービス未選定、実機未検収。次：配布候補のSDK/警告監査・共通kit個別導入、同期の版番号/キュー設計。

2026-12-11：v0.5.1の統合後Windows/Web CI・Pages配信成功。PR #13で独立した同期改訂プロトコル（sync/protocol.mjs）、非破壊移行preview、仮想サーバーCAS・再送冪等・競合解決・変更カーソル、合成試験7件を追加。PR CI 48615850726成功、main 0d8f5e5c0c3c0994a85788abd20a5959e63262b5に統合・主要ファイル一致確認。統合後CI 48615954767：completed/success。本番HTML・v1保存は変更せず、認証・実DB・永続キュー・実ネットワーク同期は未実装。次は採用サービスの承認、DB権限・原子更新・クライアント永続化の評価、Windows共通kit採用と実機検収。

2026-12-11：PR #14で使い捨てPostgreSQL 16の永続化評価・2接続CAS・再送・rollback・カーソル・role権限拒否を実装、global.jsonで.NET SDK 10.0.405を固定。PRの[DB CI](https://github.com/moyashimisosoup/time-estimate-checker/actions/runs/48618012528)・[Web CI](https://github.com/moyashimisosoup/time-estimate-checker/actions/runs/48618012467)・[Windows CI](https://github.com/moyashimisosoup/time-estimate-checker/actions/runs/48618012312)成功。実SDK固定をログで確認、WindowsBase MSB3277警告は残存。main 2c9d59b76734c16ec668136d979e00bfc4172e95統合、主要ファイル・公開HTML一致。統合後DB CI 48618447834・Web CI 48618447854成功、Windows CI 48618447806 completed/success。認証済みgateway/完全な入力検証・hash再計算・本番RLS/永続クライアントキューは未実装。実サービス登録・実データ送信・正式配布なし。次：Windows参照警告解消・共通Kit採用、同期gateway/クライアント永続化と実認証の検証。

2026-12-11：PR #15で本人確認adapterからscopeを導くgateway評価・v1検証/hash再計算・パラメータSQL adapter・IndexedDB snapshot CASと実Chrome検査、WinFormsの不要WPF参照除外を実装。PR Web/Chrome CI 48626660947、DB CI 48626660972、Windows CI 48626660848成功。MSB3277をエラー化したpublishと実プロセス起動/復元/AF health成功、ログにMSB/NU/CS警告なし。main ce1ada055fb87401424792cd7717b29cf4ca25cd統合・主要ファイル一致。main Web CI 48627051011、DB CI 48627051192成功、Windows CI 48627051026 in_progress/未確定。本番HTML/v1不変。実認証/HTTP/実DBとのgateway統合/同期UI/共通Kit/署名/Setup/物理端末は未完。次は認証・通信adapterの結合評価と共通Kit採用ゲート、並行してM5/M6分析拡張。

2026-12-11：PR #15統合後Windows CI 48627051026成功を確認。PR #16で署名付き合成JWT（RS256/ES256）・HTTP境界・受領hash検証・再送/競合・PostgreSQL実結合を実装。PR Web 48632659276、DB 48632659308、main Web 48632893126、DB 48632893263成功。main 12646d3e1799a14e96c03a8c723b27f9a207fdbe。PR #17ではレビュー済み固定AF kitを隔離CIで参照、実A/BアプリのSetup/更新/復帰評価。初回CI 48634072225はSDK XML許可リスト不足で失敗、2b8dce654d74f8f7c1830b2a8f5f660e22a03d03で既知3ファイルのみ追加。PR #17修正後CI成功・main統合済み。 [再検査](https://github.com/moyashimisosoup/time-estimate-checker/actions/runs/48634484369)。公開Web v0.5.1とv1保存不変。実サービス接続、同期UI/認証provider/本番移行、正式インストーラー採用・署名・物理実機検収、M6/M7は残る。正式配布やサービス登録なし。

2026-12-11 05:01 JST（PR CI完了時刻）：[PR #17](https://github.com/moyashimisosoup/time-estimate-checker/pull/17) 修正HEAD 2b8dce654d74f8f7c1830b2a8f5f660e22a03d03、[Windows lifecycle CI](https://github.com/moyashimisosoup/time-estimate-checker/actions/runs/48634484369)成功。A commit 181b8b6232fe39e78397b9c46f71a4557f560b2f、B PR checkout 8aa3c58d4b4676af2b206249ed60d9b68e6f109c、固定kit a3c305f207b3dd64a675352b46f4275344d65b3a。package/Setup bootstrap/誤digest拒否/A→B更新/中断記録A→B/再導入でB維持/rollback/中断記録B→A/uninstall/reinstall canary成功。Setup SHA256 cc0c322b295fce2ab22e4192b9875c771fd49dc92d4bb6a830994ec06e8911b7、A ZIP 4e414296c831f1d9d398ef98051a3d9fa9e10c0989c35518367c1d51d0785689、B ZIP 0bfe48cf8f18d785d455056e733007ad55ed6eaa04da11cb19147f37a3bd77e5。証拠のみartifact、CI専用Setup非配布。main 144bfcc71adbaf7fd6601b92d1dae388c293e19c、主要3ファイル一致、main Web CI 48635142136成功、main Windows lifecycle CI 48635142259 completed/success（後日確認）。安定ランチャーの通常GUI起動・実機・正式採用・署名・ユーザー実データ移行は別途。

2026-12-11 05:20 JST（Pages記録）：並行PR #18の週別・前後・同名比較、中断分析、予測比較をmain f06fd4ca985905de363ae5186b1fe162a63d8f5fへ統合、v0.6公開を確認。重複PR #19の取込実操作試験失敗を踏まえ、独自部分をPR #20へ再構成し#19閉鎖。v0.6.1で実績/見積分布、長さ区分優先補正の過去検証、storage通知の現値確認・取込失敗表示、実Chrome検査。PR Web CI 48637903582（単体49件、実Chrome3種成功）、Windows CI 48637903621、配布評価CI 48637903562成功。main 1cc8b49d0ee95c0682b796b40294a8940e1dca2e、gh-pages 17bcc1af95ae5b002fe2e3078df7aaa81a351a9bのHTML一致、Pages 48638611412成功・新版文言取得確認。統合後CI 48638583838 completed/success、48638583795 completed/success、48638583893 completed/success。物理端末・外部AI回答品質は未検収。保存v1/初期3要素不変、正式署名・配布・本番同期、数量/気象・予測採用履歴は未完。

2026-12-11：PR #21でv0.6.2根拠付き改善ヒントと任意の前向き予測評価を実装。独立sidecarに開始時のモデル・母数・元見積・P50/P80を固定、元見積を変えず開始。ID/開始時刻/見積一致の完了・訂正なし記録を評価。PR Web CI 48661549073（単体52件、実Chrome3種成功）、Windows CI 48661548953、配布評価CI 48661548933成功。main d21ad87ceae9b4f499178fb5502b7bab01fee0ba、gh-pages 91fb267899aa4fc23b4959d61715a8feab941d6d のHTML一致、Pages配信成功・新版の改善ヒント/予測評価見出し取得確認。main/Pages CI 48662188173 completed/success、48662188166 completed/success、48662188254 completed/success（2026-12-11 07:28:43 JST、GitHub Actions更新時刻）、48662270886 completed/success。v1タイマー・通常開始・初期3要素は不変。sidecarは二キー原子性なし、専用JSON出力のみ、再取込/同期/AI出力未対応。物理実機・正式署名/配布・本番同期・数量/気象は未完。

## 次期作業の保全（2026-12-15）

- 優先ゲート：既存Windows版のGitHub直接取得によるオンライン更新。固定v0.6.12の検収・発行手順は[ONLINE_UPDATE_OPERATION.md](ONLINE_UPDATE_OPERATION.md)。インストーラーや手動ダウンロードを通常更新に使わない。実機成功までは次期機能の実装を保留。
- 次期Q1〜Q4の[作業セット設計正本](TIMER_AND_WORK_SETS.md#b-作業セット提案まだ未実装)を維持。Q1：一覧貼付・任意順実行・進捗保存。Q2：共通JSON・AI Bridge。Q3：過去実績・作業量による推定。Q4：必要に応じて分野別adapter。単発タイマーの初期3要素維持。実データの外部送信や専用連携は別承認。
