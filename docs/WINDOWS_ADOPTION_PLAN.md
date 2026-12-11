# APP-038 Windows配布評価候補（未導入）

App Factory参照HEAD 3f03293681cd914422b4d05681436696d79bd8bf。START HERE・限定MIT・adapter contract・profile schemaを確認。個別導入、インストーラ利用条件、署名、正式配布は別承認。今回コードはコピーしない。

- profile候補: distribution/app-dist.candidate.json。app_id は既存データパス TimeEstimateChecker とWindowsで大小文字のみ異なる timeestimatechecker。repo名と異なるが移行を避ける判断。GUIDは本候補で新規固定（既存インストーラなし、他アプリとの重複は採用時確認）。publisherは公開GitHubハンドルを候補にする（署名発行元の証明ではない）。
- install: %LOCALAPPDATA%\\Programs\\timeestimatechecker、managed: %LOCALAPPDATA%\\timeestimatechecker\\managed、data: 既存 %LOCALAPPDATA%\\TimeEstimateChecker\\data。別々の領域を維持。現行仮想オリジンを変更しない。
- 評価版はunsigned-preview/offline-fixtureに限定。署名済みチャンネルへの代替として使わない。rollback-policyはデータバックアップ必須を候補とする。実データでの互換性を確認するまでrollback可能と断定しない。
- 次の工程: 1) 個別導入・ツール条件承認、限定MITの実blob一致とNOTICE、kit CI照合。2) profile生成・allowlist・SBOMと固定toolchain、--af-update-smokeの接続。3) 隔離した初回Setup、A→B→A、破損/中断/データcanary、削除/再導入。4) 普通ユーザー物理実機。5) 署名・正式配布の承認。今回の評価ホストCIと混同しない。

## 実アプリ評価CI（正式導入ではない）
最新版参照HEAD 3f032936… の fixture.iss.tpl は許諾レビュー時のblobと異なるため使用しない。レビュー対象 a3c305f207b3dd64a675352b46f4275344d65b3a（App Factory CI 47984616987成功）を評価専用で固定。使用8ファイルのblobを限定MIT一覧と照合し、最新のMIT文を同梱する。App Factoryコードの個別Repoへのコピーなし。CI上で隔離識別子を使い、互換性を試験する同じv1記録形式に限りrollback-policyをcompatibleとした別profileを生成。候補profileはbackup-requiredのまま。旧アプリcommit 181b8b6と現行をx64ビルドし、評価版のPE版番号0.5.1/0.5.2で共通package、Setup、bootstrap、誤digest拒否、A→BとB→Aの中断記録、reinstall、uninstall、canaryを検証。CI試験用Setupを公開成果物にしない。実機/非管理者/実データ/署名/正式版の導入は別ゲート。Innoは評価利用、PyInstaller 6.22.3の推移依存固定・NOTICE/SBOM・ツール利用条件の正式確認は残る。

2026-12-11 05:01 JST（PR CI完了時刻）：[PR #17](https://github.com/moyashimisosoup/time-estimate-checker/pull/17) 修正HEAD 2b8dce654d74f8f7c1830b2a8f5f660e22a03d03、[Windows lifecycle CI](https://github.com/moyashimisosoup/time-estimate-checker/actions/runs/48634484369)成功。A commit 181b8b6232fe39e78397b9c46f71a4557f560b2f、B PR checkout 8aa3c58d4b4676af2b206249ed60d9b68e6f109c、固定kit a3c305f207b3dd64a675352b46f4275344d65b3a。package/Setup bootstrap/誤digest拒否/A→B更新/中断記録A→B/再導入でB維持/rollback/中断記録B→A/uninstall/reinstall canary成功。Setup SHA256 cc0c322b295fce2ab22e4192b9875c771fd49dc92d4bb6a830994ec06e8911b7、A ZIP 4e414296c831f1d9d398ef98051a3d9fa9e10c0989c35518367c1d51d0785689、B ZIP 0bfe48cf8f18d785d455056e733007ad55ed6eaa04da11cb19147f37a3bd77e5。証拠のみartifact、CI専用Setup非配布。main 144bfcc71adbaf7fd6601b92d1dae388c293e19c、主要3ファイル一致、main Web CI 48635142136成功、main Windows lifecycle CI 48635142259 in_progress/未確定。安定ランチャーの通常GUI起動・実機・正式採用・署名・ユーザー実データ移行は別途。

## v0.6.4 Windows更新要求adapter（評価）
App Factory最新HEAD 996373493e2ba9c8a6e3788b1a58297e26e67932の標準仕様と追加51ファイルの限定MITを照合。固定参照 2e2b5631c367dabf07cc6eb50e43ade84f3a62d6 のCI 48636054878/48636054764成功。windows_fixed_setup.py blob bd47b37ba8ea6ae1ca9837e852e0c3495e04c6e / windows_online_install.py ff96fb0558854aeff5153ec578cb91868b5b8e78。共通コードはコピーせず、予約終了コード0xAF51のアプリ固有adapterを評価実装。新しい固定controllerの専用評価配置 %LOCALAPPDATA%/AppFactoryEvaluation/timeestimatechecker/managed/versions/<version>/ の場合のみ記録管理側に更新要求ボタンを追加（配置判定は署名検証ではない）。Web・通常portable・旧offline fixtureは表示しない。
計測中、編集中、保存内容変化、壊れた予測記録、復元不能なバックアップは更新を拒否。確認後、利用者指定の新規JSONへタイマー/予測を保存・flush・読戻し。同名ファイルは上書きしない。保存後に記録を再確認し、WebView2を閉じてから予約終了コードを返す。キャンセル/失敗は更新要求なし。既存データrootと仮想origin不変。テストは隔離一時プロファイルの合成データのみ。実controllerとの起動結合・正式署名・配布・物理端末のダイアログ操作は未検証。PE版を0.6.4へ整合（Web表示v0.6.4）。正式版への昇格や既存インストール移行は行わない。

## 固定controllerと実アプリの接続境界（評価）
旧offlineライフサイクル検査を維持し、追加で固定controllerソース 2e2b5631c367dabf07cc6eb50e43ade84f3a62d6 と限定MIT記録 996373493e2ba9c8a6e3788b1a58297e26e67932 の14ファイルblob・通知をCIで照合する。別の隔離rootへ現行実アプリBを配置、正式署名gateの未署名拒否を改変なしで検査する。別テストではcontrollerの起動境界全体をfixtureに置換（署名gate自体は変更しない）。実アプリの隔離smokeプロセスが予約終了コード44881を返すこと、実coreの排他lockが子プロセス生存期間中に別プロセスから取得できないこと、終了後に解放されること、controllerがSetupの呼出しへ分岐すること、通常終了/エラーでは分岐しないことを検証する。Setup呼出しはmockであり、実GUI操作・署名済みpositive E2E・オンライン更新ではない。ダウンロード・適用・管理状態変更を伴わず、CIに残すのは証拠JSONのみ。自作コード・共通コードの権利、依存PEの署名方針、正式provider、物理端末、利用者による更新操作の検収を別途必要とする。
