# APP-038 Windows配布評価候補（未導入）

App Factory参照HEAD 3f03293681cd914422b4d05681436696d79bd8bf。START HERE・限定MIT・adapter contract・profile schemaを確認。個別導入、インストーラ利用条件、署名、正式配布は別承認。今回コードはコピーしない。

- profile候補: distribution/app-dist.candidate.json。app_id は既存データパス TimeEstimateChecker とWindowsで大小文字のみ異なる timeestimatechecker。repo名と異なるが移行を避ける判断。GUIDは本候補で新規固定（既存インストーラなし、他アプリとの重複は採用時確認）。publisherは公開GitHubハンドルを候補にする（署名発行元の証明ではない）。
- install: %LOCALAPPDATA%\\Programs\\timeestimatechecker、managed: %LOCALAPPDATA%\\timeestimatechecker\\managed、data: 既存 %LOCALAPPDATA%\\TimeEstimateChecker\\data。別々の領域を維持。現行仮想オリジンを変更しない。
- 評価版はunsigned-preview/offline-fixtureに限定。署名済みチャンネルへの代替として使わない。rollback-policyはデータバックアップ必須を候補とする。実データでの互換性を確認するまでrollback可能と断定しない。
- 次の工程: 1) 個別導入・ツール条件承認、限定MITの実blob一致とNOTICE、kit CI照合。2) profile生成・allowlist・SBOMと固定toolchain、--af-update-smokeの接続。3) 隔離した初回Setup、A→B→A、破損/中断/データcanary、削除/再導入。4) 普通ユーザー物理実機。5) 署名・正式配布の承認。今回の評価ホストCIと混同しない。

## 実アプリ評価CI（正式導入ではない）
最新版参照HEAD 3f032936… の fixture.iss.tpl は許諾レビュー時のblobと異なるため使用しない。レビュー対象 a3c305f207b3dd64a675352b46f4275344d65b3a（App Factory CI 47984616987成功）を評価専用で固定。使用8ファイルのblobを限定MIT一覧と照合し、最新のMIT文を同梱する。App Factoryコードの個別Repoへのコピーなし。CI上で隔離識別子を使い、互換性を試験する同じv1記録形式に限りrollback-policyをcompatibleとした別profileを生成。候補profileはbackup-requiredのまま。旧アプリcommit 181b8b6と現行をx64ビルドし、評価版のPE版番号0.5.1/0.5.2で共通package、Setup、bootstrap、誤digest拒否、A→BとB→Aの中断記録、reinstall、uninstall、canaryを検証。CI試験用Setupを公開成果物にしない。実機/非管理者/実データ/署名/正式版の導入は別ゲート。Innoは評価利用、PyInstaller 6.22.3の推移依存固定・NOTICE/SBOM・ツール利用条件の正式確認は残る。
