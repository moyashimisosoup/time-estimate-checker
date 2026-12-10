# 時間の見積もりの甘さチェッカー

自分の「30分」は、本当に30分？

作業時間の見積もりと実績を簡単に記録し、時間感覚の傾向を分析・補正するWeb・Windows向けタイマー。**操作は軽く、分析は深く。** 日常は小さなタイマー、振り返りは本格的な分析画面。

## 現状
2026-12-11: Web試作 v0.6.1 をmainに統合（初期版PR #1、v0.4は初期画面固定、不透明な吹き出し、専用分析画面・実測散布図・日別推移・記録バッジを追加）。[index.html](index.html) は単一HTMLの試作品。[試用方法と制約](docs/M1_PROTOTYPE.md)。実Chromeの計測復元・分析・AI出力・JSON取込・狭幅試験成功。物理端末の検収は別。Windows x64評価ホストはPR #11で統合し、PR Windows CIでビルド・実プロセスsmoke成功。正式Setup/更新/署名・同期サービスは未実装。Pagesは公開済み（[公開URL](https://moyashimisosoup.github.io/time-estimate-checker/)、v0.6.1、配信CI成功・公開ページ取得確認）。名称は採用案（商標未調査）。ライセンスは別途決定する。

## 設計文書
- [基本設計](docs/DESIGN.md) / [UI](docs/UI_DESIGN.md)
- [先行事例](docs/PRIOR_ART_RESEARCH.md) / [心理学](docs/PSYCHOLOGY_RESEARCH.md)
- [データ仕様](docs/DATA_MODEL.md) / [分析・予測](docs/ANALYTICS.md)
- [プライバシー](docs/PRIVACY.md) / [Windows配布](docs/WINDOWS_DISTRIBUTION.md)
- [ロードマップ](docs/ROADMAP.md) / [開発規則](AGENTS.md)

診断・治療や生産性の競争を目的としない。記録を責めず、利用者がデータを所有する。

[Windows評価実装](docs/WINDOWS_PREVIEW.md) / [同期設計](docs/SYNC_DESIGN.md)

2026-12-11：PR #12で再起動復元試験・App Factory health契約試験・記録比較を追加。修正後PRのWeb/Windows CI成功。正式配布・クラウド同期は未実施。

Windows配布・同期の結合評価：PR #16/#17で署名付き合成JWT→HTTP→実PostgreSQL、旧/新版実アプリのCI専用Setup・更新/復帰・中断記録互換を検証。Web公開v0.5.1は不変。正式配布と本番同期は未実施。[配布候補・検証](docs/WINDOWS_ADOPTION_PLAN.md) / [同期設計](docs/SYNC_DESIGN.md)。

PR #18/#20：時間感覚の週別推移、前後/同名比較、中断、誤差分布、長さ別予測比較。記録形式維持。
