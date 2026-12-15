# GitHub配布元を信頼するPreview更新 (v0.6.13)

## 方針変更（2026-12-15）
APP-034 KOMU DESKの既存方式をAPP-038にも採用する。参照: https://github.com/yama-books/komu-desk/blob/main/docs/UPDATE.md と UpdateClient.cs。既存のAF feed/worker、固定repo、HTTPS、API asset digest必須、サイズ・manifest・ZIP・パス・版検証、バックアップ、health/rollbackを維持する。コードの移植ではなく同等の信頼方針。評価版に限り登録済み独立承認鍵がない場合、本人がアプリ内で新版を確認・取得する操作をGitHub配布元のdigestを使う承認とする。独立署名や正式コード署名とは異なり、GitHub配布アカウント侵害を防げない。署名鍵が登録済みなら従来の独立署名必須を維持し、不正/欠落署名でGitHub方式へfallbackしない。鍵削除や置換を行わない。

## UIと既存版の移行
v0.6.13以降、更新画面の「最新版を確認・取得」で直接取得し、適用は別の「再起動して適用」。日常操作に手動SHA入力なし。手元ファイルは任意の復旧操作のみ。起動時無断通信なし。旧v0.6.11/v0.6.12のバイナリは同じ版のまま変更不可。未登録鍵の旧版で一度だけ既存UIの独立したmanifest SHA-256入力と取得・適用を行えば、Setup・手動ZIP取得・所有者PCでの署名鍵生成なしで移行可能。登録済み鍵の旧版は有効な独立署名が必要（信頼を迂回しない）。

## 配布と検証
旧0.6.12を基準に一意の0.6.13を評価。GitHub Actionsがapp-only manifest/ZIPを生成し、検証済み成果物のみを公開Previewに用いる。別文書の0.6.12署名用publisherは凍結・履歴保存。本版では鍵なしPreviewに署名を必須にしない。Setup、凍結worker/feed、実記録は公開しない。正式配布・署名済み端末の更新は別工程。既存Q1〜Q4の作業セット設計を維持し、オンライン更新実地検証まで機能実装は保留。

検証: 新規版のdigest方針（GitHubモード、登録済み鍵の有効/欠落/改変/誤鍵、形式違反）、既存AF feedのmock試験、Windows実プロセス・旧版→新版更新・rollback。公開後に実GitHub取得と利用中アプリでの再起動を確認する。CI成功を物理端末成功と混同しない。
