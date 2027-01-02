# BigBBoy Agent Pulse UI

[简体中文](./README.md) · [English](./README.en.md) · **日本語** · [한국어](./README.ko.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Español](./README.es.md) · [Português](./README.pt-BR.md)

**0.20.6 · デスクトップ専用**

## ローカル操作履歴

設定で AI や MCP クライアントごとにキーを発行、取り消しできます。最長 7 日間の操作記録、ノートの変更、セッションツリー、時間別トークン使用量を確認できます。署名と自己申告は申告として区別し、費用と上限にデータがない場合は取得不可と表示します。元の時刻に沿って 0.5× / 1× / 2× で再生できます。

[0.20.6 · MCP / REST / JSON](./docs/local-monitoring.md#individual-clients)

## 基本機能

外部 AI がなくてもグラフと点検を利用できます。3 ファイルを同じプラグインフォルダーに配置します。更新前にプラグインと設定をバックアップしてください。

`.obsidian/plugins/bigbboy-agent-pulse-ui/` · `manifest.json` · `main.js` · `styles.css`

グラフの目のアイコンでパネルを開きます。スキャンを押すとすぐに点検し、完了後に結果を一か所に表示します。緑は修復済み、赤い警告は問題を示します。

点検は読み取り専用です。選択した修復のみがノートを変更し、修復ごとに元に戻せます。保護パスの初期値は空です。設定にファイルやフォルダーを 1 行ずつ指定してください。

パネルから履歴を再生して日報を作成できます。目のメニューのフラスコか設定からテストを開始します。再クリック、テスト終了、再起動でライブに戻ります。カメラのロックは手動で解除するまで続きます。星の大きさはリンク数と、過去7日間に確認された AI の読み取り、書き込み、検索回数で決まります。

## ホストとプライバシー

右側には実行中の Codex 会話と現在の Grok Bot の役割ごとにアバターが表示されます。読み取りは水色、書き込みは回転する緑、待機は灰色です。ホバーでタイトルの先頭20文字、+N で全一覧を表示します。クリックで強調し、再クリックで解除します。目のメニューで作業の詳細を展開できます。作業中のアバターは上に移り、待機中は小さく半透明になります。折れ線はアバター間の回路です。この保管庫のノートに対する操作がなければ、有効時に自動巡回を再開します。

- ChatGPT · Claude · Grok / Grok Bot
- Codex `~/.codex/sessions` · Claude Code `~/.claude/projects` · Cursor `~/.cursor/projects/*/agent-transcripts` · Gemini CLI `~/.gemini/tmp/*/chats`

血管は目から確認済みのノートだけにつながります。書き込みは赤で外向き、読み取りは青で内向き、検索は細い線です。ホバーで実行者を確認できます。グラフにフォーカスしてスペースを長押しすると追従をロックし、Esc で解除します。検出したアバターもテストに参加し、ロック時は画面外を含むすべてのノートを巡回します。目のパネルのアクティビティで実行者、ノート、時間を絞り込み、右クリックで改名前の履歴を確認できます。確認済み操作を集計し、署名は別に表示します。録画は操作後に再生画面だけを保存します。

デスクトップでは保管庫外のインストール情報、プロセス、開発ツールの操作記録、スキルとプラグインの一覧を読み取ります。Codex の目標状態は読み取り専用です。対話ホストの会話履歴、ブラウザキャッシュ、ログイン情報は読みません。デスクトップ版専用です。ホスト検出、ログ読み取り、ローカル受信には Node.js が必要です。端末内の IndexedDB に直近7日間、最大5万件を保持し、起動時と稼働中に消去します。外部の分析サービスには送信しません。

設定でホストの無効化とフォルダー指定ができます。明示的な許可の後にのみ下記のユーザーフックを追加します。既存の Node.js とローカル Rust モジュールで入力を絞り込みます。Claude Code と Gemini CLI の任意の計測は端末内に限定し、プロンプトや不要な本文を無効化します。既存設定を維持し、信頼確認はホスト側で行います。解除時または通常の終了時は追加した項目だけを削除します。

`~/.codex/hooks.json` · `~/.claude/settings.json` · `~/.cursor/hooks.json` · `~/.gemini/settings.json`

認証情報は保管庫と呼び出し元ごとに分け、下記のユーザーフォルダーにフィルターと保存します。確認できるのは経路だけです。自動接続と外部報告は初期状態で無効で、同一のローカルポートを使います。戻すときは許可を解除し、3ファイルと設定のバックアップを復元します。

`~/.local/share/bigbboy-agent-pulse-ui/` · `127.0.0.1` · [Hooks, OTLP, MCP, REST](./docs/local-monitoring.md)

Grok Bot デスクトップ版はローカルのプロセス、インストール先、アプリデータから検出します。設定 → ホスト → Grok Bot またはアバターのヒントで現在のボット名を確認できます。選択中の対象と照合し、グループや削除済み、非表示の項目は除外します。確認できない場合はその旨を表示します。アバターのキャッシュは使わず、名前をノートや設定に保存しません。

[Claude Code](https://code.claude.com/docs/en/sessions) · [Gemini CLI](https://geminicli.com/docs/cli/session-management/) · [Obsidian](https://docs.obsidian.md/Developer%20policies#Disclosures)

## サブエージェント

設定で MCP 経路とローカルの報告元を確認できます。ログは名前、サイズ、変更日時だけを確認し、本文は読みません。接続状態には明示的な情報が必要です。保管庫の AI プラグインはマニフェストと有効化リストから Obsidian グループに表示します。有効化だけでは変更元は不明です。タイムラインで履歴を確認できます。

ローカル報告または個別経路を有効にし、登録先と認証情報をコピーします。アバターの活動は外輪だけで表します。登録先はメタデータのみを受け取り、ノートの送信や変更はしません。

`POST /check-in` · [MCP / REST](./docs/local-monitoring.md#subagents)

## 任意のローカルイベント

初期状態は無効です。設定で有効にしてトークンをコピーします。同じローカルアドレスで JSON、配列、JSONL を受信します。報告された役割は完了時に消え、対話アプリは接続状態に従います。タスクの割り当てや受信コマンドの実行はありません。

```http
POST /event HTTP/1.1
Host: 127.0.0.1:18923
Authorization: Bearer <TOKEN>
Content-Type: application/x-ndjson

{"actor":"Editor","action":"reading","note":"Notes/Outline.md","task_id":"example-1","phase":"start"}
{"actor":"Editor","action":"idle","task_id":"example-1","phase":"done"}
```

## ビルドとテスト

```sh
npm ci
npm run build
npm test
npm run test:rust
```

[LICENSE](./LICENSE) · [Rust dependencies](./rust/THIRD_PARTY_NOTICES.txt)
