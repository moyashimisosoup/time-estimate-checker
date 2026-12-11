# M4 端末間同期 基本設計（実サービス未選定）

目的：Web・Windowsで同じ完了記録を利用し、オフラインでも計測を継続する。初期画面3要素は増やさない。同期は分析画面の設定から明示的に有効化。アカウントなしのローカル利用が既定。

現行v0.5 JSON移行はIDによる追加・同一/競合の区別・非上書きを行う。これは手動移行であって同期ではない。異なる端末で同じ作業を個別計測した場合の意味上の重複は自動解消しない。

## 同期候補
| 方式 | 利点 | 注意 |
|---|---|---|
| 認証付きDB/API | Web/Windows共通、個別レコード同期 | 認証、アクセス制御、料金、運用責任 |
| ユーザー所有のクラウドファイル | ファイル単位バックアップ、管理簡便 | OAuth・競合・同時書込・トークン保護 |
| 手動JSON | 外部通信なし、現行で利用可能 | 自動同期ではない、バックアップ保管責任 |

初期採用候補は認証付きDB/API。具体的事業者・料金・データ保存地域・暗号鍵方式は別途調査と利用者承認。公開Pagesに秘密鍵や管理用資格情報を埋め込まない。外部サービスは未作成。

## 安全な段階導入
1. 完了記録の読み取り専用比較（ID、版、内容ハッシュ）。同一、ローカルのみ、リモートのみ、競合を分類。
2. 端末ごとの安定IDと操作ID、改訂番号、元の改訂番号、更新時刻を追加するv2移行。現行v1から合成データ移行、バックアップと復元を検証。端末時計だけで新旧を決定しない。
3. 楽観的排他・冪等リクエスト、オフラインキュー、再試行・同期カーソル、端末をまたぐ訂正は衝突として利用者が解決。削除は墓標と保持方針を別設計。全件削除は別確認。
4. 認証・ユーザー別アクセス制御をサーバーで強制。TLS、トークン保存・失効、ユーザーの出力/削除/同期解除、同意、サービス側ログ最小化を検収。
5. 初期同期対象は完了記録のみ。稼働中タイマーの引継ぎは単独所有・リース・時計ずれ・オフライン競合の設計後。端末A/Bで並行試験、ネットワーク断、クラッシュ、重複、訂正、リプレイ、他ユーザーへの越境を合成データで検証。

AI分析用の仮名化Markdownは同期や復元の正本にはしない。

## v0.5.1 比較の初期実装
既存JSON取込時の読み取り専用比較に両側件数、同一ID同一内容、ID競合、片側のみの分類を追加。内容は正規化したJSONの完全一致で比較し、ハッシュ・改訂番号はまだ使わない。追加前に確認、同一と競合は上書きしない。比較自体は不変の合成試験で確認する。認証・通信・削除・自動同期は未実装。現行v1形式維持。

## サービス候補の予備比較（2026-12-11、未採用）
- Supabase：AuthとPostgres RLSを組み合わせた利用者別権限、版番号による比較更新が設計しやすい。Tokyoリージョン候補あり。公式 https://supabase.com/docs/guides/auth 、https://supabase.com/docs/guides/database/postgres/row-level-security 、https://supabase.com/regions 、https://supabase.com/pricing 。既存ローカル計測を維持し独自の未送信操作キューを作る場合の第一評価候補（選定・契約ではない）。
- Firebase Cloud Firestore：公式オフライン同期があるが、同じドキュメントへの複数変更は既定でlast-write-wins。現行の非上書き方針を維持するには版管理等の追加設計が必要。公式 https://firebase.google.com/docs/firestore/manage-data/enable-offline 、https://firebase.google.com/docs/firestore/security/rules-conditions 、https://firebase.google.com/pricing 。
- いずれも無料枠は存在するが、容量/料金/停止条件/認証/データ所在・契約・ログ/バックアップを採用時に再確認。現時点では外部サービスへの登録、通信、認証鍵生成は行わない。

## M4 改訂プロトコルの評価
本番v1保存を変更しない独立protocol:2。既存完了記録をimportPlanで検証し正規化JSONのSHA-256、端末ID、操作ID、baseRevisionを付ける移行preview。稼働中タイマーを対象外にし元データを保全。仮想サーバーは改訂比較、同内容重複排除、再送の冪等性、操作ID異内容再利用拒否、変更カーソル、同時訂正の排他を評価。ローカルsnapshotは未送信・受領・競合を分離し、明示的な再送またはサーバー値採用を扱う。1記録1未確定操作。合成テストで同時競合・再送・カーソル・scope分離・非破壊移行を確認する。UI、端末IDの実生成/永続化、更新日時、本番v1移行、DB、認証、通信、削除は未実装。scopeは認証済みサーバーadapterが決める前提で認証の証明ではない。実DBではCAS/操作ID一意制約/変更履歴の原子性と保持期限、クライアントではsnapshotの原子保存・応答検証・操作IDの再利用防止が必要。実際のデータは外部送信しない。

## PostgreSQL評価用永続化
sync/db/evaluation.sql は使い捨てDB専用。ユーザー単位の行ロック内で改訂比較・操作ID receipt・変更カーソルを一つのトランザクションで保存し、同一JSONBの再送と異内容競合を区別。所有者/信頼済みサーバーgateway/一般roleを分離し、一般roleへの関数実行とgatewayの直接テーブル操作を拒否。RLS有効だが所有者のSECURITY DEFINER関数が明示的に所有者で絞る。gatewayへ渡すUUIDは将来の認証済みサーバーが決定するもので、クライアント入力を信頼してはならない。実認証、RLSの利用者ポリシー、本番RPC、完全なv1検証とSHA-256再計算のサーバーadapterは未実装。CIは合成レコードで実DBの2接続競合、rollback、再送、カーソル、権限拒否を検証。Docker postgres:16 は評価用可変タグ。実サービス、実利用データ、公開UIには未接続。PostgreSQL SECURITY DEFINER設計参照 https://www.postgresql.org/docs/16/sql-createfunction.html 。

## M4 gateway・端末永続化評価
sync/gateway.mjsは信頼済み本人確認adapterのsubject UUIDからscopeを決定し、クライアント指定ownerを拒否。既存v1検証を注入し正規化hashを再計算、パラメータ化SQL adapterを用意。実認証provider・HTTP境界（bodyサイズ、rate limit、CORS、TLS、token検証）・実DB接続設定は未実装。sync/outbox.mjsは独立IndexedDBのsnapshot CAS（版番号比較・トランザクション完了後に成功）で未送信操作と受領状態の原子保存を評価。実ブラウザの別接続競合、閉じて再開、応答消失相当の再送、受領とキュー削除を合成試験。ブラウザデータ消去・電源断耐性は保証しない。v1本番保存と画面は変更せず、実データ送信なし。参照 https://developer.mozilla.org/en-US/docs/Web/API/IDBDatabase/transaction 。

## HTTP/本人確認・クライアント結合評価
sync/identity.mjs は設定済み公開JWKS・RS256/ES256、issuer/audience/sub UUID、iat/exp/nbfと上限有効期間を署名検証する。実プロバイダ登録、鍵取得/ローテーション、失効、アカウント連携は未実装。HTTPは明示origin許可、POST JSON、Bearer、本文/ヘッダ上限、エラーの秘匿、認証subjectでscopeを決定。DB障害時は503。sync/client.mjs は明示的な単発同期とIDB CAS契約を利用、受領レコードのv1検証・hash照合、再送、競合保留。テストは合成署名・loopback実HTTP・ReferenceStoreとメモリCAS、既存DB/実IndexedDB試験は別。認証付き外部HTTP、本番UI/永続ID/自動同期、TLS終端、rate limit、運用鍵、同期とv1の原子移行は未完成。実利用記録・鍵・トークンはコミットしない。

追加評価：署名済み合成JWT→HTTP→gateway→使い捨てPostgreSQLの結合CIを追加。psqlの値展開は合成専用試験adapterで、本番DB driverではない。transport単位で認証トークンを固定、アカウント切替時の混在を避ける。実運用時は主体に紐づくoutboxの分離と認証更新が必要。応答受信はバイト上限で停止する。

## Cloudflare CLI / Workers 候補（2026-12-11、評価のみ）
公式Cloudflare CLI cf 1.0は2026-12-08にGA（https://developers.cloudflare.com/changelog/post/2026-12-08-general-availability/）。開発・build・deploy、アカウント資源管理を統合。プロジェクト固定バージョンとlockfile、GitHub Actionsのlocal/build検査をApp Factory共通方針と照合する。参照 https://developers.cloudflare.com/cf/get-started/ 、https://developers.cloudflare.com/cf/projects/ 、https://developers.cloudflare.com/cf/agents/ 。この段階ではCLIをインストール・実行せず、アカウント資源、API token、デプロイ設定を作らない。
GitHub PagesのWeb配信・Windows配布を移行しない。sync/fetch.mjs は標準Request/ResponseとstreamのHTTP境界を追加し、既存gateway/protocolと注入された本人確認・storeを再利用。Node実行の合成JWT・ReferenceStoreテスト（署名、scope、再送、競合、CORS、本文/header制限、エラー秘匿）。既存Node HTTP経路は不変。Worker実runtime、strict v1 validatorの共有bundle、WebCrypto/JWT互換、real providerの鍵更新・失効、DB driver、rate limit、応答サイズ、監査ログ方針は別のゲート。同期には明示opt-inとv1/予測記録の原子移行が必要。WebView2は現在外部通信を拒否するので、Windows同期は限定origin/TLS/認証・別途レビューが必要。
第一候補はWorkers API + Hyperdrive + 既存PostgreSQL/Supabase等。既存CAS/receipt/cursorのDB transactionを維持し、Hyperdriveのキャッシュを同期の鮮度要件に合わせ無効化する構成を検証する。HyperdriveはDBそのものではない。D1はSQLiteでbatch transactionを提供するが既存Postgres RPCの移植・再検収が必要なので比較候補。参照 https://developers.cloudflare.com/hyperdrive/ 、https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/ 、https://developers.cloudflare.com/d1/sql-api/sql-statements/ 。料金・データ所在・運用責任・認証方式は採用前に確認。無料枠に限定する方針でも別DBの条件は独立。実利用記録は送信しない。
次の検証: App Factoryの共通cf固定・local-only/build/dry-run手順に合わせた隔離Worker実runtime、合成JWKS/DB adapterを使用するステージング、認証とDB隔離検証、別承認後の限定権限CIデプロイ。API tokenやアカウントIDを公開repoに埋めない。開発者CLIと利用者ログインは別。実サービス作成・有料契約・本番デプロイは承認前に行わない。
