# BigBBoy Agent Pulse UI

[简体中文](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.md) · [English](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.en.md) · **日本語** · [한국어](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ko.md) · [Deutsch](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.de.md) · [Français](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.fr.md) · [Español](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.es.md) · [Português](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.pt-BR.md)

**Obsidian ネイティブのグラフビュー（Graph View）** にそのまま重ねて表示する、マルチ Agent リアルタイム読み書きパルス可視化プラグインです。

![BigBBoy Agent Pulse UI — ネイティブグラフビュー上のリアルタイムパルス表示](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/preview.png)

## 主な特徴

- **100% ネイティブのグラフビュー基盤**：独自の偽ノードや別キャンバスは一切使いません。ご自身の Vault の実ノート、色グループ（`.obsidian/graph.json`）、ズーム・パン、物理ドラッグの操作感をそのまま維持します。
- **汎用ダイナミック Agent 一覧＆実アバター表示**：どのユーザーでも自分の Grok Bot やローカル AI Agent をそのまま接続できます。`POST /agents/sync` での同期または初回イベント時の自動登録に対応し、`https://` やオフライン `data:image` の丸型アバターを表示します（未設定時は絵文字・頭文字にフォールバック）。
- **読み取り / 書き込みと並列稼働を一目で識別**：
  - **書き込み（`Agent → ノート`）**：発光実線のベジェ曲線＋Agent カードからノートへ流れる光球。
  - **読み取り（`ノート → Agent`）**：発光破線のベジェ曲線＋ノートから Agent カードへ流れる光球。
  - **同時並列＆共有ノード**：稼働中の Agent だけが同時接続され、同じノートに複数 Agent がアクセスすると同心円状のマルチカラーリングが点灯します。待機中の Agent は静かに消灯します。
- **3段階の自然なアニメーション**：接続時（220ms 曲線伸長＋350ms 波紋）、稼働中（定速の指向性光流）、完了・切替時（300ms その場フェードアウト、無負荷時は完全静止）。
- **ライト / ダークテーマ自動追従**：Obsidian 標準の CSS 変数に完全追従します。

## クイックスタート（3 ステップ）

1. **インストール＆有効化**：Obsidian の **設定 → コミュニティプラグイン → 閲覧** から **BigBBoy Agent Pulse UI** を検索してインストール・有効化し、ネイティブの **グラフビュー** を開きます。
2. **Agent を同期（任意）**：`POST http://127.0.0.1:18923/agents/sync` に Bot 一覧とアバターを送信します（省略しても初回イベントで自動登録されます）。
3. **ライブイベントを送信**：AI Agent がノートを読み書きするたびに `POST http://127.0.0.1:18923/event` へ JSON を送信すると、実ノード中心へビームがロックし、完了後にその場でフェードアウトします。

## ローカルイベント API（`http://127.0.0.1:18923`）

プラグインは `127.0.0.1` 限定で軽量 HTTP サーバーを起動します（ポートは設定で変更可能、初期値 `18923`）：

- `GET /health` — バージョン、稼働状態、接続中のグラフビュー数、アクティブな Agent 一覧。
- `POST /agents/sync` — Agent 一覧とアバターを同期：`{ "agents": [{ "id", "name", "duty", "avatar_url", "color" }] }`。
- `POST /event` — リアルタイム読み書きイベントを送信：`{ "bot_id", "bot_name", "avatar_url", "direction": "read"|"write", "target_notes": ["path/note.md"], "process_label", "stage": "processing"|"done"|"error", "ttl_ms" }`。

```bash
curl http://127.0.0.1:18923/health

curl -X POST http://127.0.0.1:18923/event \
  -H "Content-Type: application/json" \
  -d '{"bot_id":"architect","bot_name":"Architect","direction":"write","target_notes":["Architecture.md"],"stage":"processing"}'
```

## プライバシーと完全ローカル設計

- 待受アドレスは **`127.0.0.1`** に厳格限定（LAN・外部ネットワークへ一切公開しません）。
- **外部通信ゼロ**・テレメトリゼロ・データ送信ゼロ。
- **Vault のノートは一切変更しません**（読み取り専用の描画オーバーレイ）。
- 設定のみ `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/data.json` に保存します。

## インストールと更新

- **公式コミュニティプラグイン（推奨）**：**設定 → コミュニティプラグイン → 閲覧** から **BigBBoy Agent Pulse UI** をインストール。更新は **アップデートを確認** でワンクリック完了します。
- **手動インストール**：[最新リリース](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest) から `main.js`、`manifest.json`、`styles.css` を取得し、`<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/` へ配置してください。

> **デスクトップ版専用**：ローカル `127.0.0.1` HTTP サーバーの起動に Node.js が必要です。
