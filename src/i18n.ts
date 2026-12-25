export type LangCode = "zh" | "en" | "ja" | "ko" | "de" | "fr" | "es" | "pt";

export interface I18nStrings {
  dockTitle: string;
  agentCount: (n: number) => string;
  fit: string;
  fitTitle: string;
  collapse: string;
  expand: string;
  mini: string;
  miniTitle: string;
  tabLive: string;
  tabTrail: string;
  replay: string;
  replayTitle: string;
  replayToday: string;
  replayTask: (taskId: string) => string;
  testPulse: string;
  testPulseTitle: string;
  stopTest: string;
  stopTestTitle: string;
  demoBadge: string;
  emptyAgents: (port: number) => string;
  emptyTrail: string;
  idle: string;
  stateThinking: string;
  stateCoding: string;
  stateSearching: string;
  stateTesting: string;
  stateReviewing: string;
  stateWaiting: string;
  stateError: string;
  stalledLabel: string;
  btnFreeze: string;
  btnResume: string;
  freezeTitle: string;
  tipAction: string;
  tipTool: string;
  tipTask: string;
  tipNote: string;
  tipElapsed: string;
  tipStalled: string;
  procReading: string;
  procWriting: string;
  procReviewing: string;
  procThinking: string;
  procCoding: string;
  procWaiting: string;
  procProtected: string;
  reading: string;
  writing: string;
  error: string;
  warning: string;
  idleBanner: string;
  idleSummary: (port: number, notes: number) => string;
  input: string;
  process: string;
  output: string;
  concurrentLabel: (count: number, botId: string, dir: string) => string;
  readDir: string;
  writeDir: string;
  statusBarIdle: (count: number) => string;
  statusBarActive: (active: number) => string;
  statusBarError: string;
  localEditName: string;
  localEditDuty: string;
  cmdOpen: string;
  cmdToggle: string;
  cmdFit: string;
  cmdSoftLinks: string;
  cmdReplay: string;
  noticeCopied: (label: string) => string;
  noticePortApplied: (port: number) => string;
  noticeSelfTestSent: string;
  noticeGraphSaved: string;
  noticeGraphRestored: string;
  noticeNoReplayHistory: string;
  noticeReplayStarted: (count: number) => string;
  noticeLinkAdded: (from: string, to: string) => string;
  healthTitle: string;
  healthPort: string;
  healthLastPacket: string;
  healthJsonl: string;
  healthSessions: string;
  healthStalled: string;
  healthReconnect: string;
  healthNever: string;
  healthOff: string;
  healthOn: string;
  toggleHeatmap: string;
  toggleOrphans: string;
  toggleMissingLinks: string;
  presetTribal: string;
  presetCompact: string;
  presetRestore: string;
  presetMenuTitle: string;
  missingLinkTitle: string;
  missingLinkDesc: (from: string, to: string, count: number) => string;
  missingLinkAdd: string;
  missingLinkDismiss: string;
  settingsHeading: (v: string) => string;
  setLang: string;
  setLangDesc: string;
  setOverlay: string;
  setOverlayDesc: string;
  setLocalGraph: string;
  setLocalGraphDesc: string;
  setDockSide: string;
  setDockSideDesc: string;
  sideRight: string;
  sideLeft: string;
  setLabels: string;
  setLabelsDesc: string;
  setSoftLinks: string;
  setSoftLinksDesc: string;
  setAutoFit: string;
  setAutoFitDesc: string;
  setAfterglow: string;
  setAfterglowDesc: string;
  setStalledSec: string;
  setStalledSecDesc: string;
  setOneHop: string;
  setOneHopDesc: string;
  setHandoff: string;
  setHandoffDesc: string;
  setRadar: string;
  setRadarDesc: string;
  setWatchVault: string;
  setWatchVaultDesc: string;
  setPort: string;
  setPortDesc: (status: string) => string;
  applyPort: string;
  setToken: string;
  setTokenDesc: string;
  genToken: string;
  setJsonl: string;
  setJsonlDesc: string;
  setProtected: string;
  setProtectedDesc: string;
  secQuickConnect: string;
  quickConnectDesc: string;
  btnSelfTest: string;
  btnCopyDiag: string;
  secPresets: string;
  secAgents: (n: number) => string;
  addAgent: string;
  addAgentDesc: string;
  btnAddAgent: string;
  btnDelete: string;
}

const ZH: I18nStrings = {
  dockTitle: "PULSE",
  agentCount: (n) => `${n} 在线`,
  fit: "部落排版",
  fitTitle: "按连通部落横竖铺平并居中适配画面（右键切预设）",
  collapse: "收起",
  expand: "展开",
  mini: "窄条",
  miniTitle: "切换 48px 迷你头像窄条 / 完整卡片",
  tabLive: "实时",
  tabTrail: "动态",
  replay: "回放",
  replayTitle: "5 倍速电影级回放真实工作轨迹",
  replayToday: "▶ 5x 回放今天",
  replayTask: (id) => `▶ 回放 ${id}`,
  testPulse: "测试",
  testPulseTitle: "开启全维度连续测试演示（真实事件一来自动退出）",
  stopTest: "停止",
  stopTestTitle: "停止连续测试并彻底清场（不影响真实会话）",
  demoBadge: "演示中",
  emptyAgents: (p) => `等待接入 Agent（监听 127.0.0.1:${p}）`,
  emptyTrail: "暂无近期真实动态",
  idle: "待机",
  stateThinking: "思考中",
  stateCoding: "敲代码中",
  stateSearching: "检索中",
  stateTesting: "测试中",
  stateReviewing: "复核中",
  stateWaiting: "待确认",
  stateError: "受阻",
  stalledLabel: "疑似卡顿",
  btnFreeze: "定格",
  btnResume: "继续",
  freezeTitle: "冻结当前光束与状态帧，方便细看或截图",
  tipAction: "动作",
  tipTool: "工具",
  tipTask: "任务",
  tipNote: "笔记",
  tipElapsed: "耗时",
  tipStalled: "状态：超过阈值未收到新心跳，点击可定位笔记",
  procReading: "读取笔记上下文",
  procWriting: "写入笔记产出",
  procReviewing: "对照审阅笔记",
  procThinking: "深度推演方案中",
  procCoding: "正在编写并编译代码",
  procWaiting: "等待你的拍板确认",
  procProtected: "拦截：命中受保护路径",
  reading: "读取中",
  writing: "写入中",
  error: "异常",
  warning: "预警",
  idleBanner: "待机中",
  idleSummary: (p, n) => `原生关系图谱 · 监听 127.0.0.1:${p} · ${n} 篇笔记`,
  input: "输入",
  process: "处理",
  output: "产出",
  concurrentLabel: (c, id, d) => `${c} 并发 · ${id} ${d}`,
  readDir: "读取 ←",
  writeDir: "写入 →",
  statusBarIdle: (c) => `Pulse · ${c} 待机`,
  statusBarActive: (a) => `Pulse · ${a} 工作中`,
  statusBarError: "Pulse · 端口冲突",
  localEditName: "本地编辑",
  localEditDuty: "Vault 手动修改",
  cmdOpen: "打开关系图谱并展开 Agent Pulse",
  cmdToggle: "切换原生关系图谱 Agent 叠加层",
  cmdFit: "按部落横竖重排并适配图谱画面",
  cmdSoftLinks: "切换轻量化淡细原生连线",
  cmdReplay: "5 倍速回放最近 Agent 读写轨迹",
  noticeCopied: (l) => `已复制 ${l} 到剪贴板`,
  noticePortApplied: (p) => `本地事件监听端口已切换至 127.0.0.1:${p}`,
  noticeSelfTestSent: "已发送 1 次连通性自检脉冲",
  noticeGraphSaved: "已应用部落星群排版预设并同步刷新当前图谱（原参数已备份）",
  noticeGraphRestored: "已还原你原来的 graph.json 图谱参数（含节点大小）",
  noticeNoReplayHistory: "暂无真实历史动态可供回放",
  noticeReplayStarted: (c) => `开始 5x 电影回放（共 ${c} 条轨迹）`,
  noticeLinkAdded: (f, t) => `已向「${f}」补充双向链接 [[${t}]]`,
  healthTitle: "本地事件通道自检",
  healthPort: "监听端口",
  healthLastPacket: "最近收包",
  healthJsonl: "JSONL 追尾",
  healthSessions: "活跃会话",
  healthStalled: "卡顿预警",
  healthReconnect: "一键重连",
  healthNever: "尚无收包",
  healthOff: "未开启",
  healthOn: "监听中",
  toggleHeatmap: "热力",
  toggleOrphans: "孤岛",
  toggleMissingLinks: "缺链",
  presetTribal: "部落星群（默认）",
  presetCompact: "紧凑总览",
  presetRestore: "还原原生",
  presetMenuTitle: "切换图谱物理排版预设",
  missingLinkTitle: "发现隐性知识缺链",
  missingLinkDesc: (f, t, c) => `Agent 已 ${c} 次「读《${f}》→ 写《${t}》」，但两篇笔记间尚无 [[wikilink]]。`,
  missingLinkAdd: "追加 [[链接]]",
  missingLinkDismiss: "忽略",
  settingsHeading: (v) => `BigBBoy Agent Pulse UI（v${v}）`,
  setLang: "界面语言",
  setLangDesc: "默认自动跟随 Obsidian 客户端语言，也可手动指定。",
  setOverlay: "在原生关系图谱上开启 Agent 实时叠加层",
  setOverlayDesc: "100% 沿用真实笔记节点、颜色分组与原生力导向弹簧拖拽。",
  setLocalGraph: "同时支持侧栏局部关系图谱（Local Graph）",
  setLocalGraphDesc: "写笔记时在侧栏局部图谱也能看到实时脉冲光束。",
  setDockSide: "Agent 面板停靠方向",
  setDockSideDesc: "可切换停靠在图谱右侧或左侧。",
  sideRight: "右侧",
  sideLeft: "左侧",
  setLabels: "活跃节点置顶显示标题胶囊（带 Bot 色点）",
  setLabelsDesc: "自动防重叠避让，点击胶囊可直接打开对应笔记。",
  setSoftLinks: "轻量化淡细原生连线",
  setSoftLinksDesc: "常态连线退成极淡细丝，并发工作时自动再降噪一档。",
  setAutoFit: "打开图谱时自动舒展铺满可用画面",
  setAutoFitDesc: "自动扣除 Agent 面板宽度并按部落居中铺满可用画面。",
  setAfterglow: "节点余温光晕时长（分钟，0=关闭）",
  setAfterglowDesc: "光束退场后在刚被修改的节点保留一层渐隐余温。",
  setStalledSec: "心跳卡顿预警阈值（秒，默认 90）",
  setStalledSecDesc: "工作中的 Agent 超过该秒数未发新心跳时，卡片亮琥珀脉冲提示疑似卡顿。",
  setOneHop: "写入时触发双链一跳轻涟漪",
  setOneHopDesc: "顺着 Obsidian 原生 resolvedLinks 向直接关联笔记荡出微光。",
  setHandoff: "显示 Bot 间派工交接弧线",
  setHandoffDesc: "事件携带 handoff_to / parent_bot_id 时在两张卡片间闪过交接脉冲。",
  setRadar: "离屏活跃节点边缘雷达箭头",
  setRadarDesc: "放大看局部时，屏幕外有活跃节点会在边缘指示方向，点击平滑飞过去。",
  setWatchVault: "监听库内手动笔记变动",
  setWatchVaultDesc: "3 秒内已有真实 /event 推送会自动去重，人工编辑单独标为「本地编辑」。",
  setPort: "本地事件接收端口（127.0.0.1）",
  setPortDesc: (s) => `点「应用」生效。当前状态：${s}`,
  applyPort: "应用端口",
  setToken: "可选本地访问令牌（Bearer / X-Pulse-Token）",
  setTokenDesc: "留空则免配即用（仅限本机 127.0.0.1）；填值后需携带令牌才能推送事件。",
  genToken: "随机生成",
  setJsonl: "可选本地 JSONL 事件文件只读监听路径",
  setJsonlDesc: "留空关闭；填写本地 .jsonl 绝对路径后自动追尾读取新事件，不修改原文件。",
  setProtected: "受保护目录前缀（每行一条，仅真实写入触发红圈预警）",
  setProtectedDesc: "精确路径前缀匹配（如 项目/1e82c2e2-），只读复核绝不误报。",
  secQuickConnect: "30 秒一键接入脚本与实时诊断",
  quickConnectDesc: "自动填入当前端口与令牌，一键复制给 Grok Bot / Claude Code / Codex / Python / PowerShell / cURL。",
  btnSelfTest: "发送连通自检",
  btnCopyDiag: "复制诊断快照",
  secPresets: "部落星群排版预设（自动备份原 graph.json，实时生效并可一键还原）",
  secAgents: (n) => `已接入的 Agent 列表（共 ${n} 个）`,
  addAgent: "新增一个 Agent",
  addAgentDesc: "也可通过 POST /agents/sync 或 POST /event 自动注册并映射真实头像。",
  btnAddAgent: "+ 新增 Agent",
  btnDelete: "删除",
};

const EN: I18nStrings = {
  dockTitle: "PULSE",
  agentCount: (n) => `${n} online`,
  fit: "Tribes",
  fitTitle: "Pack connected tribes to fit viewport (right-click for presets)",
  collapse: "Hide",
  expand: "Show",
  mini: "Mini",
  miniTitle: "Toggle 48px mini avatar rail / full cards",
  tabLive: "Live",
  tabTrail: "Trail",
  replay: "Replay",
  replayTitle: "Replay recent real activity at 5x speed",
  replayToday: "▶ 5x Replay Today",
  replayTask: (id) => `▶ Replay ${id}`,
  testPulse: "Test",
  testPulseTitle: "Start continuous multi-agent demo (auto-exits on real event)",
  stopTest: "Stop",
  stopTestTitle: "Stop demo and clear test visuals (keeps real sessions intact)",
  demoBadge: "DEMO",
  emptyAgents: (p) => `Waiting for agents (127.0.0.1:${p})`,
  emptyTrail: "No recent activity yet",
  idle: "Idle",
  stateThinking: "Thinking",
  stateCoding: "Coding",
  stateSearching: "Searching",
  stateTesting: "Testing",
  stateReviewing: "Reviewing",
  stateWaiting: "Waiting",
  stateError: "Blocked",
  stalledLabel: "Stalled?",
  btnFreeze: "Freeze",
  btnResume: "Resume",
  freezeTitle: "Freeze live beams and animations for inspection",
  tipAction: "Action",
  tipTool: "Tool",
  tipTask: "Task",
  tipNote: "Note",
  tipElapsed: "Elapsed",
  tipStalled: "No heartbeat past threshold — click to locate note",
  procReading: "Reading note context",
  procWriting: "Writing note output",
  procReviewing: "Reviewing note",
  procThinking: "Reasoning & planning",
  procCoding: "Writing & building code",
  procWaiting: "Waiting for your approval",
  procProtected: "Blocked: protected path hit",
  reading: "Reading",
  writing: "Writing",
  error: "Error",
  warning: "Alert",
  idleBanner: "Idle",
  idleSummary: (p, n) => `Native Graph · 127.0.0.1:${p} · ${n} notes`,
  input: "Input",
  process: "Process",
  output: "Output",
  concurrentLabel: (c, id, d) => `${c} live · ${id} ${d}`,
  readDir: "Read ←",
  writeDir: "Write →",
  statusBarIdle: (c) => `Pulse · ${c} idle`,
  statusBarActive: (a) => `Pulse · ${a} active`,
  statusBarError: "Pulse · Port Error",
  localEditName: "Local Edit",
  localEditDuty: "Manual vault edit",
  cmdOpen: "Open Graph View with Agent Pulse",
  cmdToggle: "Toggle Native Graph Agent Pulse Overlay",
  cmdFit: "Pack Tribes & Fit Graph Viewport",
  cmdSoftLinks: "Toggle Subtle Native Graph Links",
  cmdReplay: "Replay Recent Agent Activity (5x)",
  noticeCopied: (l) => `Copied ${l} to clipboard`,
  noticePortApplied: (p) => `Event server switched to 127.0.0.1:${p}`,
  noticeSelfTestSent: "Sent 1 self-test pulse",
  noticeGraphSaved: "Applied Tribal Galaxy preset & synced live graph (original backed up)",
  noticeGraphRestored: "Restored original graph.json settings (including node size)",
  noticeNoReplayHistory: "No real activity history to replay yet",
  noticeReplayStarted: (c) => `Replaying ${c} events at 5x speed`,
  noticeLinkAdded: (f, t) => `Appended [[${t}]] to "${f}"`,
  healthTitle: "Local Event Channel Health",
  healthPort: "Listening Port",
  healthLastPacket: "Last Packet",
  healthJsonl: "JSONL Tail",
  healthSessions: "Active Sessions",
  healthStalled: "Stalled Alerts",
  healthReconnect: "Reconnect",
  healthNever: "None yet",
  healthOff: "Off",
  healthOn: "Active",
  toggleHeatmap: "Heat",
  toggleOrphans: "Orphans",
  toggleMissingLinks: "Links",
  presetTribal: "Tribal Galaxy (Default)",
  presetCompact: "Compact Overview",
  presetRestore: "Restore Original",
  presetMenuTitle: "Switch graph physics preset",
  missingLinkTitle: "Implicit Missing Link",
  missingLinkDesc: (f, t, c) => `Agent read "${f}" → wrote "${t}" ${c}x with no [[wikilink]] yet.`,
  missingLinkAdd: "Append [[link]]",
  missingLinkDismiss: "Dismiss",
  settingsHeading: (v) => `BigBBoy Agent Pulse UI (v${v})`,
  setLang: "Language",
  setLangDesc: "Auto-follows Obsidian language by default, or pick manually.",
  setOverlay: "Enable live Agent Pulse overlay on native Graph View",
  setOverlayDesc: "Preserves 100% of real notes, color groups, and physics.",
  setLocalGraph: "Also enable on Local Graph sidebar views",
  setLocalGraphDesc: "Watch live read/write beams while editing notes.",
  setDockSide: "Agent dock side",
  setDockSideDesc: "Dock the agent panel on the right or left edge.",
  sideRight: "Right",
  sideLeft: "Left",
  setLabels: "Floating title pills on active notes",
  setLabelsDesc: "Anti-overlap labels with agent color dot; click to open.",
  setSoftLinks: "Subtle hairline native links",
  setSoftLinksDesc: "Keeps native graph links soft and dims further under load.",
  setAutoFit: "Auto-fit graph on open",
  setAutoFitDesc: "Reserves dock width and centers the core tribal clusters.",
  setAfterglow: "Node afterglow duration (minutes, 0 = off)",
  setAfterglowDesc: "Leaves a gentle fading halo on recently touched notes.",
  setStalledSec: "Heartbeat stalled warning (seconds, default 90)",
  setStalledSecDesc: "Highlights active agents in amber if no heartbeat arrives past threshold.",
  setOneHop: "One-hop wikilink ripple on write",
  setOneHopDesc: "Sends a soft ripple along directly linked neighbors.",
  setHandoff: "Show inter-agent handoff arcs",
  setHandoffDesc: "Flashes a pulse arc when events specify handoff_to / parent_bot_id.",
  setRadar: "Off-screen active node radar arrows",
  setRadarDesc: "Points toward active notes outside the viewport; click to pan.",
  setWatchVault: "Watch manual Vault markdown edits",
  setWatchVaultDesc: "Deduplicates real /event pushes within 3s; tags manual edits separately.",
  setPort: "Local HTTP event port (127.0.0.1)",
  setPortDesc: (s) => `Click Apply to switch port. Current: ${s}`,
  applyPort: "Apply",
  setToken: "Optional local access token (Bearer / X-Pulse-Token)",
  setTokenDesc: "Leave empty for zero-config localhost; set to require auth on POST.",
  genToken: "Generate",
  setJsonl: "Optional read-only JSONL event file path",
  setJsonlDesc: "Leave blank to disable; tails appended JSONL lines without modifying file.",
  setProtected: "Protected path prefixes (one per line, write-only red alert)",
  setProtectedDesc: "Exact path-segment prefix matching; read-only reviews never false-alarm.",
  secQuickConnect: "30-Second Integration Snippets & Diagnostics",
  quickConnectDesc: "Pre-filled with your current port & token. One-click copy for any AI agent.",
  btnSelfTest: "Send Self-Test",
  btnCopyDiag: "Copy Diagnostic Snapshot",
  secPresets: "Tribal Galaxy Layout Presets (auto-backups graph.json, live-synced)",
  secAgents: (n) => `Connected Agents (${n})`,
  addAgent: "Add an Agent",
  addAgentDesc: "Agents also auto-register via POST /agents/sync or POST /event.",
  btnAddAgent: "+ Add Agent",
  btnDelete: "Delete",
};

const JA: I18nStrings = {
  ...EN,
  agentCount: (n) => `${n} 稼働`,
  fit: "部族整列",
  collapse: "隠す",
  expand: "展開",
  mini: "ミニ",
  tabLive: "ライブ",
  tabTrail: "履歴",
  replay: "再生",
  replayToday: "▶ 5倍速再生",
  testPulse: "テスト",
  stopTest: "停止",
  demoBadge: "デモ",
  idle: "待機",
  stateThinking: "思考中",
  stateCoding: "コード中",
  stateSearching: "検索中",
  stateTesting: "テスト中",
  stateReviewing: "レビュー中",
  stateWaiting: "確認待ち",
  stateError: "エラー",
  stalledLabel: "停滞?",
  btnFreeze: "固定",
  btnResume: "再開",
  tipAction: "動作",
  tipTool: "ツール",
  tipTask: "タスク",
  tipNote: "ノート",
  tipElapsed: "経過",
  reading: "読込中",
  writing: "書込中",
  error: "エラー",
  warning: "警告",
  input: "入力",
  process: "処理",
  output: "出力",
  toggleHeatmap: "熱量",
  toggleOrphans: "孤立",
  toggleMissingLinks: "未連携",
  presetTribal: "部族ギャラクシー",
  presetCompact: "コンパクト",
  presetRestore: "元に戻す",
  sideRight: "右",
  sideLeft: "左",
  btnDelete: "削除",
};

const KO: I18nStrings = {
  ...EN,
  agentCount: (n) => `${n} 온라인`,
  fit: "부족 정렬",
  collapse: "접기",
  expand: "펼치기",
  mini: "미니",
  tabLive: "실시간",
  tabTrail: "기록",
  replay: "재생",
  replayToday: "▶ 5배속 재생",
  testPulse: "테스트",
  stopTest: "중지",
  demoBadge: "데모",
  idle: "대기",
  stateThinking: "사고 중",
  stateCoding: "코딩 중",
  stateSearching: "검색 중",
  stateTesting: "테스트 중",
  stateReviewing: "검토 중",
  stateWaiting: "확인 대기",
  stateError: "오류",
  stalledLabel: "지연?",
  btnFreeze: "정지",
  btnResume: "재개",
  tipAction: "동작",
  tipTool: "도구",
  tipTask: "작업",
  tipNote: "노트",
  tipElapsed: "경과",
  reading: "읽는 중",
  writing: "쓰는 중",
  error: "오류",
  warning: "경고",
  input: "입력",
  process: "처리",
  output: "출력",
  toggleHeatmap: "히트맵",
  toggleOrphans: "고립",
  toggleMissingLinks: "누락링크",
  presetTribal: "부족 갤럭시",
  presetCompact: "컴팩트",
  presetRestore: "원본 복원",
  sideRight: "오른쪽",
  sideLeft: "왼쪽",
  btnDelete: "삭제",
};

const DE: I18nStrings = {
  ...EN,
  agentCount: (n) => `${n} aktiv`,
  fit: "Cluster",
  collapse: "Ausblenden",
  expand: "Anzeigen",
  tabLive: "Live",
  tabTrail: "Verlauf",
  replay: "Replay",
  testPulse: "Test",
  stopTest: "Stopp",
  demoBadge: "DEMO",
  idle: "Bereit",
  stateThinking: "Denkt",
  stateCoding: "Codet",
  stateSearching: "Sucht",
  stateTesting: "Testet",
  stateReviewing: "Prüft",
  stateWaiting: "Wartet",
  stateError: "Fehler",
  stalledLabel: "Stockt?",
  btnFreeze: "Pause",
  btnResume: "Weiter",
  tipAction: "Aktion",
  tipTool: "Tool",
  tipTask: "Aufgabe",
  tipNote: "Notiz",
  tipElapsed: "Dauer",
  reading: "Liest",
  writing: "Schreibt",
  error: "Fehler",
  warning: "Warnung",
  input: "Eingabe",
  process: "Prozess",
  output: "Ausgabe",
  toggleHeatmap: "Hitze",
  toggleOrphans: "Waisen",
  toggleMissingLinks: "Links",
  sideRight: "Rechts",
  sideLeft: "Links",
  btnDelete: "Löschen",
};

const FR: I18nStrings = {
  ...EN,
  agentCount: (n) => `${n} en ligne`,
  fit: "Tribus",
  collapse: "Masquer",
  expand: "Afficher",
  tabLive: "Direct",
  tabTrail: "Journal",
  replay: "Rejouer",
  testPulse: "Test",
  stopTest: "Arrêter",
  demoBadge: "DÉMO",
  idle: "Inactif",
  stateThinking: "Réflexion",
  stateCoding: "Code",
  stateSearching: "Recherche",
  stateTesting: "Test",
  stateReviewing: "Revue",
  stateWaiting: "Attente",
  stateError: "Erreur",
  stalledLabel: "Bloqué ?",
  btnFreeze: "Figer",
  btnResume: "Reprendre",
  tipAction: "Action",
  tipTool: "Outil",
  tipTask: "Tâche",
  tipNote: "Note",
  tipElapsed: "Durée",
  reading: "Lecture",
  writing: "Écriture",
  error: "Erreur",
  warning: "Alerte",
  input: "Entrée",
  process: "Traitement",
  output: "Sortie",
  toggleHeatmap: "Chaleur",
  toggleOrphans: "Orphelins",
  toggleMissingLinks: "Liens",
  sideRight: "Droite",
  sideLeft: "Gauche",
  btnDelete: "Supprimer",
};

const ES: I18nStrings = {
  ...EN,
  agentCount: (n) => `${n} en línea`,
  fit: "Tribus",
  collapse: "Ocultar",
  expand: "Mostrar",
  tabLive: "En vivo",
  tabTrail: "Historial",
  replay: "Repetir",
  testPulse: "Probar",
  stopTest: "Detener",
  demoBadge: "DEMO",
  idle: "Inactivo",
  stateThinking: "Pensando",
  stateCoding: "Programando",
  stateSearching: "Buscando",
  stateTesting: "Probando",
  stateReviewing: "Revisando",
  stateWaiting: "Esperando",
  stateError: "Error",
  stalledLabel: "¿Detenido?",
  btnFreeze: "Fijar",
  btnResume: "Seguir",
  tipAction: "Acción",
  tipTool: "Herramienta",
  tipTask: "Tarea",
  tipNote: "Nota",
  tipElapsed: "Tiempo",
  reading: "Leyendo",
  writing: "Escribiendo",
  error: "Error",
  warning: "Alerta",
  input: "Entrada",
  process: "Proceso",
  output: "Salida",
  toggleHeatmap: "Calor",
  toggleOrphans: "Huérfanos",
  toggleMissingLinks: "Enlaces",
  sideRight: "Derecha",
  sideLeft: "Izquierda",
  btnDelete: "Eliminar",
};

const PT: I18nStrings = {
  ...EN,
  agentCount: (n) => `${n} online`,
  fit: "Tribos",
  collapse: "Ocultar",
  expand: "Mostrar",
  tabLive: "Ao vivo",
  tabTrail: "Histórico",
  replay: "Rever",
  testPulse: "Testar",
  stopTest: "Parar",
  demoBadge: "DEMO",
  idle: "Inativo",
  stateThinking: "Pensando",
  stateCoding: "Codando",
  stateSearching: "Buscando",
  stateTesting: "Testando",
  stateReviewing: "Revisando",
  stateWaiting: "Aguardando",
  stateError: "Erro",
  stalledLabel: "Travado?",
  btnFreeze: "Pausar",
  btnResume: "Retomar",
  tipAction: "Ação",
  tipTool: "Ferramenta",
  tipTask: "Tarefa",
  tipNote: "Nota",
  tipElapsed: "Tempo",
  reading: "Lendo",
  writing: "Gravando",
  error: "Erro",
  warning: "Alerta",
  input: "Entrada",
  process: "Processo",
  output: "Saída",
  toggleHeatmap: "Calor",
  toggleOrphans: "Órfãos",
  toggleMissingLinks: "Links",
  sideRight: "Direita",
  sideLeft: "Esquerda",
  btnDelete: "Excluir",
};

const MAP: Record<LangCode, I18nStrings> = {
  zh: ZH,
  en: EN,
  ja: JA,
  ko: KO,
  de: DE,
  fr: FR,
  es: ES,
  pt: PT,
};

export function resolveLang(pref?: string): LangCode {
  if (pref && pref !== "auto" && pref in MAP) {
    return pref as LangCode;
  }
  const raw =
    (typeof window !== "undefined" && window.localStorage?.getItem("language")) ||
    (typeof navigator !== "undefined" && navigator.language) ||
    "en";
  const lower = raw.toLowerCase();
  if (lower.startsWith("zh")) return "zh";
  if (lower.startsWith("ja")) return "ja";
  if (lower.startsWith("ko")) return "ko";
  if (lower.startsWith("de")) return "de";
  if (lower.startsWith("fr")) return "fr";
  if (lower.startsWith("es")) return "es";
  if (lower.startsWith("pt")) return "pt";
  return "en";
}

export function getStrings(pref?: string): I18nStrings {
  return MAP[resolveLang(pref)];
}
