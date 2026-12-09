# 先行アプリ調査（2026-12-09 初期整理）

公開説明・利用者レビュー・開発者の公開情報をもとにした設計参考。実機、最新仕様、料金、レビュー母集団、開発者の所在地、予測精度は実装着手前に再確認する。未確認事項を非対応と断定しない。UIやコードの無断複製は行わない。

| 事例 | 参考にする点 | 今回の検討課題 |
|---|---|---|
| ミタテ（日本語） | 見積もりの答え合わせ、入力の少なさ、事後入力 | Windows/Web、詳細分析は別途調査 |
| [Flash Log](https://nambu.dev/flashlog/)（国内個人開発事例） | 見積もり・実績、少ない操作、任意タグ、出力 | タグ管理を強制しない、Windowsとの共有 |
| [Timlin](https://timlinlp.saiki.app/)（国内個人開発事例） | 予定と実績の時系列、予定変更 | 一日の事前入力なしで始める、スマホUI |
| [TaskChute Cloud 2](https://www.taskchute.cloud/)（日本発） | 実績を重視、終了予定時刻の再計算 | 全行動の記録を必須としない |
| [Estimeter](https://play.google.com/store/apps/details?id=com.estimeter.app) | 個人補正、見積もり精度・理由の分析 | スコアや機能増加による負担を避ける |
| [Time Reality Checker](https://play.google.com/store/apps/details?id=com.uikey.timerealitychecker) | 非懲罰的な設計、実績を活用 | 当初見積もりと補正値の独立評価 |
| [Amazing Marvin](https://amazingmarvin.com/) / [Sunsama](https://www.sunsama.com/) | 行動開始支援、計画と実績の比較 | 総合タスク管理に拡張しすぎない |
| [Super Productivity](https://github.com/super-productivity/super-productivity) | OSS、時間計測、デスクトップ/Web、同期の参考 | 最前面ミニ表示、時刻復旧、ライセンス確認 |

[Flash Log開発者のタグ設計記事](https://note.com/snanbu/n/n1167e92fc99d) も参考候補。過去のレビュー/Issueで報告された操作上の問題は現行版で解決済みの可能性がある。実機で開始までの操作数/秒数、事後入力、止め忘れ、再起動・スリープ、IME、同期、エクスポート、数日継続した負担を比較する。ミタテの公式ストアURLと各レビューの個別出典は再確認して追記する。

差別化は機能の数ではなく、日常の極小タイマーと深い分析の分離、事前見積もり・補正・実績の独立測定、任意同期、着手/中断を区別するデータ基盤。独自性・市場性・実用効果は未検証。
