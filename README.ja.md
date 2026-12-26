# BigBBoy Agent Pulse UI (`v0.13.0`)

[简体中文](./README.md) · [English](./README.en.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Español](./README.es.md) · [Português (BR)](./README.pt-BR.md)

> **Obsidian ネイティブのグラフビュー（Graph View / Local Graph）上で、複数 AI Agent の読み書きパルス光線、リアルアバター、動的ランキング、6次元ノードテレメトリ、5倍速リプレイをリアルタイム可視化。**

- **作者**：`orchidboy92jerry`（ブランド **BigBBoy**）
- **バージョン**：`0.13.0`（Obsidian `1.7.2+` デスクトップ対応）
- **公式ストア**：[Obsidian Community Plugins · BigBBoy Agent Pulse UI](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui)
- **ライセンス**：**All Rights Reserved**（個人利用無料／商用利用・再配布・改変配布禁止）

- **v0.13.0 対話 & 連携アップデート**：ホバークイックカード、右クリックメニュー、`Shift+ドラッグ` による Bot アバター / Codex アイボールへの直接割当、`Bot ↔ ノード ↔ Codex` 三者リレースパーク、同時書き込み競合シールド、読取/書込/エラー物理フィードバック、統合タイムライン再生（8言語 1:1 対応）。

![Light Mode](./assets/hero-light.png)
![Dark Mode](./assets/hero-dark.png)

---


### v0.13.0 の主な更新
- **サイバー回路アイボール全面刷新**：まばたきを廃止し、3D球面強膜の回路血管を流れるリアルタイム電流供給（ハンダパッド発光・負荷サージ対応）へ置換。視線先行・曲線スプリング移動・待機探索・1:1 ズーム連動・クリック弾性追従を搭載。
- **完全ランダム連続デモモード**：固定5シナリオと一斉接続を撤廃し、稼働Bot数・全ノードからのランダム接続先・接続時間（`3.6s–10.8s`）・アイボールの遠距離巡回をすべて独立ランダム化。
- **8言語 1:1 完全統一とビジュアル強化**：プラグイン本体と8言語ドキュメントを完全一致させ、公式 BigBBoy アイコンおよびダークモード高コントラスト接続線を実装。

## 全機能ガイド

- **ネイティブ Graph View 透過オーバーレイ**：Obsidian 標準の力学レイアウトとドラッグ操作を維持したまま、実際のノート中心に誤差ゼロで光線をロック。高コントラスト遮罩（ライト `0.46` / ダーク `0.52`）で非関連ノードを静かに暗化。
- **右側動的ランキング Bot ドック & リアルアバター**：フレームレス表示と `44px` 同心カプセル表示をワンクリック切替。稼働中の Agent が自動で最上位に並び、待機中は消灯・光線ゼロ。
- **並列マルチ Bot 光線 & 左右チャネル分離**：左側に Obsidian 実ノートへの読み書き光線（**6〜8体以上の同時稼働**対応）、右側に Bot 間連携アークを分離表示。実線（読み書き）と破線（思考・検索）を枠線・ポート点まで統一し、順位順にレイヤー重なりを制御。
- **6次元ノードテレメトリ & スポットライト**：状態・担当 Bot・読み書き回数・所要時間・変更概要・依存リンクをホバー表示。ホバーで無関係な光線を 18% に減光、クリックでソロ表示、異常カードクリックで該当ノートへ即ジャンプ。
- **1Hz ライブ計測・90秒停滞警告・5倍速リプレイ・Vault 健康診断**：`▶ 5x` リプレイ、`🔥 7日間ヒートマップ`、`🧭 孤立ノート`、`🔗 潜在リンク欠落（ワンクリック [[wikilink]] 補完）` を搭載。
- **連続 6〜8 並列デモ & 真偽データ完全分離**：デモボタン押下で再押下まで連続稼働。`realSessions` と `testSessions` を厳格分離し、実イベント受信時は自動でデモ終了。
- **30秒導入（HTTP API + ポート不要 JSONL）**：`http://127.0.0.1:18923` と `live-events.jsonl` に対応。Grok Bot / Claude Code / Codex / Python / PowerShell / cURL テンプレート内蔵。

![Telemetry](./assets/telemetry-card.png)
![Audit & Replay](./assets/audit-replay.png)

---

## インストール手順

### 方法 1：Obsidian 公式コミュニティプラグイン（推奨）
1. Obsidian の **設定（Settings）→ コミュニティプラグイン（Community plugins）** を開き、制限モードを解除。
2. **閲覧（Browse）** から **`BigBBoy Agent Pulse UI`** を検索して **インストール → 有効化**。
3. 更新時は「アップデートを確認」ボタンでワンクリック更新。

### 方法 2：GitHub Release 手動インストール
1. [最新 Release](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest) から `main.js`、`manifest.json`、`styles.css` をダウンロード。
2. `<Vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/` に配置し、コミュニティプラグイン一覧を更新して有効化。

### 3ステップ初回起動
1. `Ctrl + G`（macOS は `Cmd + G`）でグラフビューを開く。
2. 上部バーの **デモ** を押して 6〜8 並列動作を確認（もう一度押すと停止）。
3. **設定 → BigBBoy Agent Pulse UI** から連携テンプレートをコピーして Agent を接続。

---

## 著作権・利用規約（All Rights Reserved）

Copyright © 2026 **`orchidboy92jerry`**（Brand: **BigBBoy**）. All Rights Reserved. 個人・非商用での Obsidian インストールおよび利用は無料です。公開ソースコードは透明性と Obsidian 公式セキュリティ審査のみを目的としており、書面による許可なく商用利用・再配布・派生版の公開を禁じます。
