# BigBBoy Agent Pulse UI (v0.9.0)

[简体中文](./README.md) · [English](./README.en.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Español](./README.es.md) · [Português (BR)](./README.pt-BR.md)

> **在 Obsidian 原生关系图谱（Graph View / Local Graph）上，实时可视化多 AI Agent 读写脉冲光束、真实头像、部落星群排版与知识缺链发现。**

- **作者**：`orchidboy92jerry`（品牌 **BigBBoy**）
- **版本**：`0.9.0`（支持 Obsidian `1.7.2+` 桌面端）
- **许可证**：MIT License

## v0.9.0 核心能力
- **部落星群布局（Tribal Galaxy）**：默认采用弱中心 + 强连线 + 中高斥力，按笔记总数自动微调节点比例；点击 `⊞` 按连通部落横竖错落铺平并居中适配，右键切换「部落星群 / 紧凑总览 / 还原原生」并实时生效。
- **真假数据双桶严格隔离**：`realSessions` 与 `testSessions` 独立分桶，停止演示秒清场且绝不抹掉真实会话；真实事件一来自动退出测试态。
- **悬停聚光灯 + 单击独奏 + 故障一键飞向笔记**：悬停 Bot 卡片将无关光束淡化至 18%，单击锁独奏，异常/待确认/卡顿卡片单击直接定位到对应真实笔记，`Ctrl/Cmd + 单击` 直达编辑。
- **真 1Hz 走表 + 90s 心跳卡顿预警 + 顶部连接健康灯自检**：点左上角状态灯一键查看端口、最近收包、JSONL 追尾、活跃会话与一键重连。
- **5 倍速电影级回放**：在「动态」页签一键 `▶ 5x 回放今天` 或按 `task_id` 回放跨 Bot 协作轨迹。
- **7 天节点读写热力外圈 + 孤岛体检 + 隐性缺链发现**：`🔥 热力` 展示近 7 天高频核心笔记，`🧭 孤岛` 标出零连接笔记，`🔗 缺链` 在 Agent 反复「读 A → 写 B」且尚无双链时弹出淡虚线提示，点击确认即可补写 `[[wikilink]]`。
- **30 秒一键接入**：设置页内置 Grok Bot / Claude Code / Codex / Python / PowerShell / cURL 一键复制模板与实时诊断快照。
