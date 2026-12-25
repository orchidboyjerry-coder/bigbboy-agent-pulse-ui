# BigBBoy Agent Pulse UI

直接叠加在 **Obsidian 原生关系图谱（Graph View）** 之上的多 Agent 实时读写脉冲可视化插件。  
*Real-time multi-agent read/write pulse visualization overlaid directly onto Obsidian's native Graph View.*

[中文说明](#核心亮点) · [English](#english)

![BigBBoy Agent Pulse UI — 原生关系图谱实时脉冲叠加效果](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/preview.png)

## 核心亮点

- **100% 原生关系图谱底座**：不替换画布、不造假节点，完整保留你自己的真实笔记节点、颜色分组（`.obsidian/graph.json`）、缩放平移和原生力导向弹簧拖拽手感。
- **通用动态 Agent 列表与真实头像映射**：任何用户下载后都能直接接入自己的 Grok Bot 或本地 AI Agent。支持 `POST /agents/sync` 同步或在首次推送事件时自动注册，自动映射圆形真实头像（支持 `https://` 与离线 `data:image`），无头像时优雅降级为 Emoji 或首字母。
- **一眼分清读 / 写与多 Agent 并发**：
  - **写入（`Agent → 笔记`）**：实线发光贝塞尔曲线 + 从 Agent 卡片流向笔记节点的定向光球；
  - **读取（`笔记 → Agent`）**：虚线发光贝塞尔曲线 + 从笔记节点流向 Agent 卡片的定向光球；
  - **多 Agent 并发与共享节点**：哪个 Agent 在干活就同时连线，多个 Agent 访问同一篇笔记时节点外圈亮起同心多色光环，待机 Agent 保持静默不连线。
- **三段式自然动效生命周期**：接通时 220ms 曲线生长 + 350ms 节点涟漪，运行中匀速定向光流，完成或切换笔记时 300ms 原地淡出（零跨屏漂移，无任务时 100% 静止省电）。
- **浅色 / 深色主题自适应**：完全跟随 Obsidian 原生 CSS 变量，自动融入你的当前主题。

## 快速上手（3 步）

1. **安装并启用**：在 Obsidian 打开 **设置 → 第三方插件 → 浏览**，搜索 **BigBBoy Agent Pulse UI**，点击 **安装** 并 **启用**，然后打开原生 **关系图谱**。
2. **同步你的 Agent（可选）**：向 `POST http://127.0.0.1:18923/agents/sync` 推送你的 Bot 列表与真实头像（也可跳过，首个事件到达时会自动注册）。
3. **推送实时事件**：当 AI Agent 读取或写入库内笔记时，向 `POST http://127.0.0.1:18923/event` 发送 JSON 事件，光束会实时锁死到真实笔记节点中心，任务结束自动原地淡出。

## 本地事件接口（`http://127.0.0.1:18923`）

插件仅在本机 `127.0.0.1` 启动轻量 HTTP 监听服务（端口可在插件设置中修改，默认 `18923`）：

- `GET /health` — 查看插件版本、状态、已挂载的原生图谱数量及当前活跃 Agent。
- `POST /agents/sync` — 同步 Agent 列表与真实头像：`{ "agents": [{ "id", "name", "duty", "avatar_url", "color" }] }`。
- `POST /event` — 推送实时读写脉冲事件：`{ "bot_id", "bot_name", "avatar_url", "direction": "read"|"write", "target_notes": ["路径/笔记.md"], "process_label", "stage": "processing"|"done"|"error", "ttl_ms" }`。

```bash
# 1. 检查本地监听状态
curl http://127.0.0.1:18923/health

# 2. 同步 Agent 列表（头像支持 https:// 或本地 data:image）
curl -X POST http://127.0.0.1:18923/agents/sync \
  -H "Content-Type: application/json" \
  -d '{"agents":[{"id":"architect","name":"架构师","duty":"系统设计","avatar_url":"data:image/png;base64,..."}]}'

# 3. 推送一条实时读写脉冲事件
curl -X POST http://127.0.0.1:18923/event \
  -H "Content-Type: application/json" \
  -d '{"bot_id":"architect","bot_name":"架构师","direction":"write","target_notes":["系统架构.md"],"stage":"processing"}'
```

## 隐私与纯本地安全承诺

- 本地监听严格绑定 **`127.0.0.1`**，绝不对局域网或公网开放。
- 插件自身**零外部网络请求**、零遥测、零数据上传。
- **绝不修改你的任何笔记**（只读渲染叠加层，不新建、不改写、不删除任何 Vault 文件）。
- 仅将端口与 Agent 列表保存在插件自身目录 `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/data.json`。
- 如希望头像 100% 离线加载，直接传入 `data:image` 格式即可。

## 安装与更新

### 通过 Obsidian 官方插件商城（推荐）
1. 打开 **设置 → 第三方插件 → 浏览**，搜索 **BigBBoy Agent Pulse UI**。
2. 点击 **安装**，随后点击 **启用**。
3. 后续版本更新，直接在 **设置 → 第三方插件** 点 **检查更新** 即可一键升级。

### 从 GitHub Releases 手动安装
1. 前往 [最新发布页](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest) 下载 `main.js`、`manifest.json`、`styles.css`。
2. 将三个文件放入 `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/`。
3. 在 **设置 → 第三方插件** 中启用 **BigBBoy Agent Pulse UI**。

> **仅限桌面端**：需要桌面端 Node.js 环境运行本地 `127.0.0.1` 事件接收服务。

---

## English

Real-time multi-agent activity visualization overlaid directly onto **Obsidian's native Graph View**.

### Highlights
- **100% Native Graph View Base**: Zero fake nodes or replacement canvas. Keeps your real vault notes, `.obsidian/graph.json` color groups, zoom, pan, and native force-directed drag physics.
- **Universal Dynamic Agent Roster & Real Avatars**: Works out of the box with any user's Grok Bots or local AI agents. Automatically registers agents from live events or `POST /agents/sync`, maps real circular avatars (`avatar_url` / `data:image`), and falls back cleanly to Emoji or initials.
- **Clear Read / Write Visual Language**:
  - **Write (`Agent → Note`)**: Solid luminous Bezier curve with directional light orbs flowing from the agent card to the note node.
  - **Read (`Note → Agent`)**: Dashed luminous Bezier curve with directional light orbs flowing from the note node to the agent card.
  - **Shared Nodes**: Concentric multi-color rings when multiple agents access the same note concurrently; idle agents stay quiet with zero beams.
- **3-Stage Animation Lifecycle**: 220ms curve growth + 350ms node ripple on connect, steady directional flow while active, and 300ms in-place fade-out on completion or note switch.
- **Theme Adaptive**: Follows Obsidian's native CSS variables for both light and dark themes.

### Quick Start (3 Steps)
1. **Install & Enable**: Install **BigBBoy Agent Pulse UI** from **Settings → Community plugins → Browse**, enable it, and open the native **Graph View**.
2. **Sync Your Agents (optional)**: Push your bots and avatars to `POST http://127.0.0.1:18923/agents/sync` (or skip — agents auto-register on their first event).
3. **Stream Live Events**: Send read/write JSON events to `POST http://127.0.0.1:18923/event`. Beams lock onto real note nodes in real time and fade out cleanly when done.

### Local Event API (`http://127.0.0.1:18923`)
- `GET /health` — Plugin version, status, attached Graph View count, and active agent IDs.
- `POST /agents/sync` — Push agent roster `{ "agents": [{ "id", "name", "duty", "avatar_url", "color" }] }`.
- `POST /event` — Push live event `{ "bot_id", "bot_name", "avatar_url", "direction": "read"|"write", "target_notes": ["path/to/note.md"], "process_label", "stage": "processing"|"done"|"error", "ttl_ms" }`.

### Privacy & Local-Only Guarantee
- Listens strictly on **`127.0.0.1`** — never exposed to LAN or the internet.
- **Zero external network calls** and **zero vault note writes**.
- Stores only plugin settings in `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/data.json`.

> **Desktop only**: requires Node.js for the local `127.0.0.1` HTTP event server.
