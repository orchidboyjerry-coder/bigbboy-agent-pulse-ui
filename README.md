# BigBBoy Agent Pulse UI

**简体中文** · [English](./README.en.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Español](./README.es.md) · [Português](./README.pt-BR.md)

**0.20.6 · 仅桌面端**

## 本机操作记录

在设置中为 AI 和 MCP 客户端分别签发或撤销密钥。可查看七天内的回执、笔记变更、会话树和按小时统计的 Token 用量。文件署名和主动上报会标为声明。没有数据的费用和额度会标为不可用。回放按原始时间支持 0.5× / 1× / 2×。

[0.20.6 · MCP / REST / JSON](./docs/local-monitoring.md#individual-clients)

## 核心功能

图谱和巡检不需要外部 AI。把三个插件文件放在同一个插件目录。升级前请备份插件和设置。

`.obsidian/plugins/bigbboy-agent-pulse-ui/` · `manifest.json` · `main.js` · `styles.css`

打开图谱，点工具栏眼睛图标打开面板。点扫描图标立即检查，巡检结束后会显示唯一的结果面板。绿色表示已修复，红色警示标记表示查出了问题。

检查默认只读。只有你选择修复时才会更改笔记，每轮修复都可以撤销。受保护路径列表默认为空。如需保护文件或目录，请先在设置中逐行填写。

回放和日报可从面板打开。点击眼球菜单的试管或设置里的演示开关，即可测试一轮。再次点击、测试结束或重启后返回实况。只有手动解锁才会解除镜头跟随。节点大小同时反映链接数和近七天可核实的 AI 读、写和搜索次数。

## 宿主与隐私

右侧头像栏按本机运行中的 Codex 对话和当前 Grok Bot 岗位逐个显示。青环表示读，绿色转环表示写，灰环表示空闲。悬停查看标题前 20 个字，点击只突出它的操作，再点取消。空间不足时悬停「+N」查看全部。在眼球面板点「展开」切换工作胶囊。工作中的头像排在前面，待命头像缩小变淡。头像间的折线是电路。没有本库笔记任务时，眼球会按设置自动巡检。

- ChatGPT · Claude · Grok / Grok Bot
- Codex `~/.codex/sessions` · Claude Code `~/.claude/projects` · Cursor `~/.cursor/projects/*/agent-transcripts` · Gemini CLI `~/.gemini/tmp/*/chats`

血管只从图谱眼球连接到已核实的笔记。红色外送写入，蓝色内收读取，搜索使用更细的回流。悬停可核对执行者。同一篇笔记上的并行操作各有一条线。图谱获得焦点后长按空格锁定跟随，按 Esc 解锁。测试时，已识别的头像会参与动画。锁定后眼球会巡视全图中的实际笔记，包括最初在屏幕外的节点。打开眼球面板的「活动」，可以按执行者、文件和时间筛选。右键笔记可查改名前后的记录。统计只计可核实的动作，署名单列。录像仅在点击后保存回放画布。

桌面版在库外读取安装与进程元数据、编程工具的执行记录、技能和插件目录。Codex 的目标状态只读。对话应用只用非会话信号，不读聊天、浏览器缓存或登录资料。本插件仅支持 Obsidian 桌面端。宿主识别、日志与本机端口需要 Node.js。最近七天的操作元数据留在本机 IndexedDB，最多五万条，启动和使用中自动清理。没有向外部发送数据的统计服务。

在「宿主」里可以关闭识别或指定目录。只有明确授权后才会追加下列用户级钩子。钩子通过已有 Node.js 和本机 Rust 模块过滤输入。Claude Code、Gemini CLI 的可选遥测只发往本机，禁用提示词和无关原文。已有配置冲突时保留原值。宿主要求信任时请在宿主内确认。关闭授权或正常卸载时只移除本插件的配置。

`~/.codex/hooks.json` · `~/.claude/settings.json` · `~/.cursor/hooks.json` · `~/.gemini/settings.json`

本机凭证按库和调用方隔离，配置和过滤器位于下方用户目录。凭证只能识别上报通道。自动接入和外部事件接收均默认关闭，共用回环端口。回退前先撤销接入，再恢复备份的三个插件文件和设置。

`~/.local/share/bigbboy-agent-pulse-ui/` · `127.0.0.1` · [Hooks, OTLP, MCP, REST](./docs/local-monitoring.md)

Windows 下，OpenAI.Codex 包内的 ChatGPT.exe 归入 Codex。只有独立的 ChatGPT 应用会被识别为 ChatGPT。编程应用的进程用于识别安装和连接状态，眼球只根据实际会话显示工作状态。本地事件保留活动与回放，不会添加新的宿主头像。

Grok Bot 桌面版可通过本机进程、程序安装目录和应用数据目录识别。在「设置 → 宿主 → Grok Bot」或头像提示中查看当前 Bot 名称。插件只读本机名单，核对当前桌面所选身份，排除群组和已移除、隐藏的条目。无法确认当前名单时会显示提示，不以头像缓存代替，不把名单写入笔记或设置。

[Claude Code](https://code.claude.com/docs/en/sessions) · [Gemini CLI](https://geminicli.com/docs/cli/session-management/) · [Obsidian](https://docs.obsidian.md/Developer%20policies#Disclosures)

## 子智能体

在插件设置中查看 MCP 通道和本地报到者。只检查逐通道日志的文件名、大小和修改时间，不读取日志内容。需要明确的本机信号才能确认连接。库内 AI 插件按安装清单和启用列表归入 Obsidian 组。仅凭安装或启用不能认定谁改了笔记。点击「时间线」查看记录。

在设置里启用本机上报或经授权的独立通道，复制报到地址和对应凭证。头像只通过外环显示活动。只接受操作元数据，不提供笔记读写服务。

`POST /check-in` · [MCP / REST](./docs/local-monitoring.md#subagents)

## 可选的本地事件入口

本地事件入口默认关闭。开启后可在设置中复制令牌。同一回环地址接收单条 JSON、数组或逐行 JSONL。外部上报的角色随任务结束退出，已识别的聊天应用按各自连接状态显示。入口不分配任务，也不会执行收到的命令。

```http
POST /event HTTP/1.1
Host: 127.0.0.1:18923
Authorization: Bearer <TOKEN>
Content-Type: application/x-ndjson

{"actor":"Editor","action":"reading","note":"Notes/Outline.md","task_id":"example-1","phase":"start"}
{"actor":"Editor","action":"idle","task_id":"example-1","phase":"done"}
```

## 构建与测试

```sh
npm ci
npm run build
npm test
npm run test:rust
```

[LICENSE](./LICENSE) · [Rust dependencies](./rust/THIRD_PARTY_NOTICES.txt)
