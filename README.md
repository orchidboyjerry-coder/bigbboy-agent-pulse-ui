# BigBBoy Agent Pulse UI (`v0.13.0`)

[简体中文](./README.md) · [English](./README.en.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Español](./README.es.md) · [Português (BR)](./README.pt-BR.md)

> **把你的 Obsidian 原生关系图谱（Graph View / Local Graph）变成多 AI Agent 实时工作指挥台：真实头像、并发读写光束、动态排名、6 维节点遥测、5 倍速回放与知识库体检，一步到位。**

- **作者**：`orchidboy92jerry`（品牌 **BigBBoy**）
- **当前版本**：`0.13.0`（支持 Obsidian `1.7.2+` 桌面端）
- **官方商城**：[Obsidian Community Plugins · BigBBoy Agent Pulse UI](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui)
- **版权协议**：**All Rights Reserved（保留所有权利）** — 免费供个人在 Obsidian 中安装使用；禁止商用、二次分发与衍生修改（详见底部版权声明）

- **v0.13.0 交互与协同升级**：新增节点悬停快捷卡、右键菜单、`Shift + 拖拽` 派单给 Bot 头像或 Codex 眼球、`Bot ↔ 节点 ↔ Codex` 三方接力火花、并发写冲突盾环、读/写/删错差异化物理反馈与 `Bot + Codex` 统一时间轴回放（严格 8 语言 1:1 同步，零繁体）。

![浅色模式全景展示](./assets/hero-light.png)
![深色模式全景展示](./assets/hero-dark.png)

---


### v0.13.0 更新亮点
- **赛博电路眼球全维度重构**：取消眼睑眨眼，改为 18 扇区 3D 球面巩膜电路血丝实时电流供给（含焊盘过流点亮与负载浪涌脉冲）；新增视线先行、弧线弹性巡航、待机好奇巡检、图谱 1:1 缩放与点击弹性跟随。
- **全量真随机连续测试模式**：移除固定 5 套剧本与齐拍连线；Bot 活跃数量、全视口随机目标节点、单条连线时长（`3.6s–10.8s`）及眼球远距巡游节奏全部独立真随机。
- **8 国语言严格 1:1 对齐与视觉升级**：插件本体与 8 份文档全面对齐（默认简体中文、零硬编码、零繁体），升级官方 BigBBoy Logo 图标与深色模式高对比度连线。

## 全功能一览

### 1. 原生 Graph View 无缝叠加（绝不破坏原有手感）
- 直接挂载在 Obsidian 原生 **Graph View** 与 **Local Graph** 之上，保留原生力导向物理引擎与节点拖拽体验，光束实时死锁在真实笔记节点圆心，缩放、拖拽零漂移、不断线。
- 高对比景深遮罩（浅色 `0.46` / 深色 `0.52`），无关未连线节点自动暗化退后，无多余发光光晕，只突出正在工作的核心节点。

### 2. 右侧动态排名 Bot 坞 + 真实头像映射
- 支持**真实 Bot 头像映射**（如 Grok Bot / 多 Agent 团队头像），同时支持 **无框头像列** 与 **44px 同心圆胶囊卡片** 一键切换。
- **实时动态排名**：哪个 Agent 正在干活就自动顶到最上面，按最新活跃状态动态重排；空闲的 Agent 自动暗下且零连线，一眼看清谁在干活、谁在摸鱼。
- 底部模式栏严格单选互斥（`实时` / `动态` / `窄条`），适配各种 Obsidian 窗口比例。

### 3. 并发多 Bot 实况光束 & 左右功能分区
- **左侧（Agent → Obsidian 笔记节点）**：所有正在工作的 Agent 同时向各自读写的真实 Vault 笔记发射脉冲光束，支持 **6–8+ Agent 高并发** 同时展现，不排队、不轮播。
- **右侧（Agent ↔ Agent 协作弧）**：跨 Bot 协同派工与回传关系在右侧以专属协作弧呈现，与左侧笔记光束完全分流、清爽不打架。
- **视觉语言一一对应**：实线光束（明确读/写/编排）对应实线边框与实心浮动端口点；虚线光束（思考/检索/等待）对应虚线边框与空心浮动端口点。
- **严格按排名分层遮盖**：顶部排名最高的 Agent 光束始终在最上层，向下依次叠加，多线并发也不杂乱。

### 4. 6 维节点遥测卡片 & 悬停聚光灯
![6 维节点遥测与悬停聚光灯](./assets/telemetry-card.png)
- 悬停或点击任意被监控的笔记节点，即可查看 **6 维实时遥测**：当前工作状态、关联 Agent 列表、读写频次统计、最近耗时、内容变化摘要、上下游依赖链路。
- **悬停聚光灯**：鼠标悬停到某个 Agent 卡片上，其他无关光束自动淡化至 18%。
- **单击独奏 & 异常直飞笔记**：单击锁定单个 Agent 独奏视角；异常 / 卡顿 / 待确认状态卡片单击直接飞向对应真实笔记，`Ctrl / Cmd + 单击` 直接打开编辑。

### 5. 真 1Hz 走表、90 秒卡顿预警、5 倍速回放与知识库体检
![5 倍速回放与知识库体检](./assets/audit-replay.png)
- **真 1Hz 实时走表 + 90s 心跳卡顿预警**：实时计算每个任务已耗时，超过 90 秒无心跳自动标黄预警；左上角连接健康灯一键查看端口、最近收包、JSONL 追尾与一键重连。
- **5 倍速电影级回放**：在「动态」页签点击 `▶ 5x 回放今天` 或按 `task_id` 回放整条跨 Agent 协作轨迹。
- **三大知识库体检模式**：
  - `🔥 热力`：7 天节点读写热力外圈，一眼找出高频核心笔记；
  - `🧭 孤岛`：标出零连接的孤立笔记；
  - `🔗 缺链`：当 Agent 反复「读 A → 写 B」但 A/B 之间还没有双链时，自动画出淡虚线提示，点击确认即可一键补写 `[[wikilink]]`。

### 6. 不停歇 6–8 并发实况演示（真假数据双桶严格隔离）
- 点击面板上的 **演示（Demo）** 按钮，即可驱动 **6–8 个不同角色 Agent** 在你自己的真实 Vault 笔记上持续并发运行（涵盖读写、思考、编码、跨 Bot 协作弧等全状态），**不会自动暂停**，直到你再次点击按钮才停止。
- **真假双桶隔离**：`realSessions` 与 `testSessions` 完全隔离，停止演示瞬间清场且绝不污染真实记录；一旦收到真实 Agent 事件会自动退出演示态。

### 7. 30 秒零门槛接入（HTTP API + 免端口 JSONL 追尾）
- **本地 HTTP 服务**（默认 `http://127.0.0.1:18923`）：支持 `GET /health`、`GET /agents`、`GET /telemetry`、`GET /graph/context?node=<path>`、`GET /stream` (SSE)、`POST /agents/sync`、`POST /event`、`POST /events/batch`。
- **免端口文件追尾**：直接往插件目录的 `live-events.jsonl` 追加一行 JSON 也能实时上屏，无需开放任何端口。
- 插件设置页内置 **Grok Bot / Claude Code / Codex / Python / PowerShell / cURL** 一键复制接入模板。

---

## 安装流程（两步搞定）

### 方式一：Obsidian 官方插件商城一键安装（推荐）
1. 打开 Obsidian 桌面端，点击左下角 **设置（Settings）**。
2. 在左侧菜单进入 **第三方插件（Community plugins）**，点击 **关闭安全模式（Turn on community plugins）**。
3. 点击 **浏览（Browse）**，在搜索框输入 **`BigBBoy Agent Pulse UI`**。
4. 点进插件详情页，依次点击 **安装（Install）** → **启用（Enable）**。
5. 以后有新版本时，直接在「第三方插件」页面点 **检查更新（Check for updates）** 即可一键升级。

### 方式二：GitHub Release 手动安装
1. 打开 [Releases 页面](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest)，下载最新版本的三个文件：`main.js`、`manifest.json`、`styles.css`。
2. 打开你本地 Obsidian 仓库（Vault）目录，新建文件夹：
   `<你的 Vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/`
3. 将上面三个文件放进该文件夹。
4. 回到 Obsidian → **设置 → 第三方插件**，点右上角刷新图标，找到 **BigBBoy Agent Pulse UI** 并打开开关。

---

## 首次上手 3 步走
1. **打开关系图谱**：按 `Ctrl + G`（macOS 为 `Cmd + G`）打开 Obsidian 原生 Graph View，右侧会自动出现 Bot 坞与顶部状态栏。
2. **先看 6–8 并发实况演示**：点击状态栏的 **演示** 按钮，立刻看到多 Agent 在你的真实笔记间并发连线与协作；再点一次即可停止。
3. **接入你自己的 AI Agent**：打开 **设置 → BigBBoy Agent Pulse UI**，直接一键复制对应工具（Grok Bot / Claude Code / Codex / Python / PowerShell / cURL）的接入代码即可开始实时监控。

---

## 版权与使用声明（All Rights Reserved）
Copyright © 2026 **`orchidboy92jerry`**（Brand: **BigBBoy**）. All Rights Reserved.

- **个人免费使用**：允许所有用户通过 Obsidian 官方插件商城或本仓库 Release 免费安装并在个人 Obsidian 中使用本插件。
- **源码可见说明**：本仓库公开源码仅用于透明展示及配合 Obsidian 官方社区插件安全审核，**不代表放弃版权或授予开源许可**。
- **禁止行为**：未经作者 `orchidboy92jerry` 书面许可，严禁将本插件及其代码用于商业用途、收费服务、二次分发、打包镜像或衍生修改发布。
