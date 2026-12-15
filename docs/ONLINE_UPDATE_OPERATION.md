# v0.6.12 オンライン更新の実運用ゲート

## 目的
使用者側では Setup、ZIP、SHA-256 の手動ダウンロード・入力を不要にする。既存版の「アップデート → 最新版を確認・取得 → 再起動して適用」を使用する。通常起動時の強制ダウンロード・計測中の勝手な再起動は行わない。既存の独立承認署名、バックアップ、AF workerの検証、rollback、固定インストール先を保持する。App Factory WIN資産の再利用を継続する。正式コード署名とは別の個人検収用Preview。

## 正本と凍結
- [次期作業セット設計](TIMER_AND_WORK_SETS.md) B1〜B6を維持。Q1一覧、Q2 AI取込、Q3予測、Q4アダプターはオンライン更新実地成功後に再開。実装しない。
- バイナリ正本は 7e2d5483aabf64aa45cf97a6c806cb1abb84dc16、CI checkout 8ab72996d74efe32a58e208e49a74312fd2443aa（同tree 26bb5237d79322fc5f47dc8e1f087c01c01277df）。
- CI 49471442415 success、artifact 16847612281（API確認済み保持期限 2026-12-22 14:33:45 JST。期限後の同版再ビルド禁止）。同版を再ビルドして差し替えない。
- manifest SHA256 2f357c4a08c7d58440bd678d430d64626d3d4fd44a2a90b880dcb91b5d0bd019、ZIP SHA256 d2ae2736b4e77b3231eee4fd2f112cd233252d5e28dff9c9c3d9b89f9651c1df。
- この運用ブランチの変更は既存のCI合格バイナリには入れない。タグはバイナリ正本のcommitに付与する。Setupは公開しない。

## 自動化した発行側手順（未実行）
所有者の信頼済みWindowsアカウント、PowerShell 7、既存のGitHub CLI認証を使用。固定した運用スクリプト distribution/Publish-Preview0612FromCI.ps1 をレビューして実行する。

    pwsh -NoProfile -File distribution/Publish-Preview0612FromCI.ps1

既定は固定CIの確認・自動取得・独立ハッシュ照合まで。実行ファイルを起動しない。鍵・Releaseを変更しない。人間がZIPをダウンロード/展開する作業は不要。

    pwsh -NoProfile -File distribution/Publish-Preview0612FromCI.ps1 -PublishApproved -InitializeTrust

上記は所有者がapp-only再配布条件を確認し、公開Preview発行を承認した場合だけ。鍵登録済みなら -InitializeTrust を省略可能。既存鍵の置換、既存タグ/Releaseの上書き、権限拡大、別の鍵の生成による迂回は禁止。スクリプトはCIの固定run/artifact/source/tree、manifest/ZIPハッシュ、署名スクリプトの固定blob、登録済み公開鍵との一致を確認し、非exportable CNG鍵で署名する。3資産だけdraftにアップロードし、サイズ/digest確認後にprerelease化、公開Releaseとタグを読戻す。途中失敗でdraftが残る場合は手動で状態を照合し、無断削除・再発行しない。CI artifactが期限切れなら同版再ビルドで代替しない。

## 権利確認の材料
固定notice artifact 16847362204を取得・照合済み。実際の.NET runtime 10.0.16とWindowsDesktop runtime 10.0.16のMIT通知、WebView2 SDK 1.0.4370.26の再配布許諾/通知条件、AF-Windows MITの通知をapp-only ZIP内で照合済み。公開する3資産にSetup/Python frozen worker/feedは含めない。通知の存在は全面的な権利承認や正式コード署名ではない。公開前の所有者判断は維持する。

## 使用者側の実地検収
1. 既に導入したv0.6.11を残し、署名用公開鍵登録後に一度アプリを閉じて開く。計測記録を保全。
2. 履歴・分析 → アップデート → 最新版を確認・取得。認証不要の公開GitHub Releaseから固定のmanifest/signature/ZIPを取得する。照合値の貼付やSetup不要。鍵未登録なら自動承認ができないため、ローカル署名鍵の公開部分を独立経路で登録する。
3. 取得・検証後、再起動して適用。v0.6.12の表示・過去記録・中断中の記録・インストール先・旧版保全を確認。
4. オフライン/通信失敗/不正署名では変更せず旧版維持。別の端末は信頼済み同一公開鍵の登録が必要。
5. 今後の版も同じ3資産と独立承認を発行側で作る。一般化する際はレビュー済みリリース受領証を入力にする共通publisherを検討。固定値をダウンロードしたmanifestで自己置換しない。実地検収前に自動更新完成と報告しない。

## 状態
固定CI成果物と通知照合・既存in-app codeの確認済み。発行スクリプトはソース保存のみ、所有者Windows・PowerShell実行試験、公開鍵登録、署名、実Release、実機更新は未検証。公開Releaseは照合時点で0件。GitHub連携はRelease読取のみ確認、所有者環境で既存gh認証を使用する。

## 追加の配布運用CI
所有者用publisherの既定（read-only）経路をWindows hosted CIでも実際に実行し、固定CI artifactの取得・照合を試験する。CIはcontents/actions readのみ。鍵生成・署名発行・Release変更のswitchはCIで拒否。PowerShell構文、拒否境界、実際のasset検証関数に対する合成正常/異常ケースも試験する。公開・署名の実地成功とは区別する。
