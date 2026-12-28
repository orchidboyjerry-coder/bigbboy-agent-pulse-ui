import { isL3ProtectedPath } from "./v24Guard";
export type BeamDirection = "read" | "write";
export type DockMode = "full" | "mini" | "collapsed";
export type DockSide = "right" | "left";
export type GraphLayoutPreset = "tribal" | "compact";

export type AgentActivityState =
  | "idle"
  | "thinking"
  | "coding"
  | "reading"
  | "searching"
  | "writing"
  | "testing"
  | "reviewing"
  | "waiting"
  | "error";

export interface AgentProfile {
  id: string;
  name: string;
  duty: string;
  avatarUrl: string;
  color: string;
  accentRgb: string;
  aliases?: string[];
}

export interface GraphBackupSnapshot {
  lineSizeMultiplier?: number;
  nodeSizeMultiplier?: number;
  centerStrength?: number;
  repelStrength?: number;
  linkStrength?: number;
  linkDistance?: number;
}

export interface NodeTouchEntry {
  botId: string;
  botName: string;
  botColor: string;
  action: "read" | "write" | "think" | "error";
  processLabel: string;
  ts: number;
}

export interface NodeHeatEntry {
  r: number;
  w: number;
  ts: number;
}

export interface ConstellationSettings {
  port: number;
  authToken: string;
  jsonlPath: string;
  overlayEnabled: boolean;
  enableLocalGraph: boolean;
  dockSide: DockSide;
  dockMode?: DockMode;
  language: string;
  watchVaultWrites: boolean;
  showNodeLabelsOnActive: boolean;
  softGraphLinks: boolean;
  autoFitGraphViewport: boolean;
  afterglowMinutes: number;
  liveTtlMs?: number;
  stalledAfterSec?: number;
  /** v25: unattended L1 mechanical repairs. Default off. */
  enableL1AutoRepair?: boolean;
  enableHandoffArcs: boolean;
  enableOffscreenRadar: boolean;
  enableIdlePatrol?: boolean;
  enableNodeHealthMarkers?: boolean;
  showHeatmap?: boolean;
  showOrphans?: boolean;
  showMissingLinks?: boolean;
  showHealthAudit?: boolean;
  auditShowOrphans?: boolean;
  auditShowMissingLinks?: boolean;
  auditShowBrokenStale?: boolean;
  auditShowConflicts?: boolean;
  auditShowBloated?: boolean;
  hideColorLegend?: boolean;
  followBotId?: string;
  massDeletionPct?: number;
  oscillationThreshold?: number;
  staleDays?: number;
  emptyStubWords?: number;
  bloatedWords?: number;
  exemptFolders?: string[];
  enableCodexWatcher?: boolean;
  codexSessionsDir?: string;
  protectedPaths: string[];
  // Phase 1: deep health inspection, multi-agent watchers, dual-core synergy
  phase1Preset?: "minimal" | "standard" | "full" | "custom";
  healthChecks?: Partial<Record<string, boolean>>;
  healthRequiredFrontmatterKeys?: string[];
  healthProtectedPrefixes?: string[];
  localAgentEnabled?: Partial<Record<string, boolean>>;
  localAgentDirs?: Partial<Record<string, string>>;
  synergyPostEditInspect?: boolean;
  synergyConflictAlert?: boolean;
  synergyConflictWindowSec?: number;
  synergyDispatch?: boolean;
  // Phase 2: cross-platform avatar ecosystem, grouped bar, workflow visuals
  phase2Preset?: "minimal" | "standard" | "full" | "custom";
  phase2Sources?: Partial<Record<string, boolean>>;
  phase2GroupedBar?: boolean;
  phase2WorkflowBeams?: boolean;
  phase2BeamAggregation?: boolean;
  phase2DispatchArcs?: boolean;
  phase2BlockedBadge?: boolean;
  phase2LoadRing?: boolean;
  // Phase 3: local engineering radar + platform/device/channel avatars
  phase3Enabled?: boolean;
  phase3PortMonitor?: boolean;
  phase3Ports?: string[];
  phase3GitTracker?: boolean;
  phase3RepoPath?: string;
  phase3TestSummaryFile?: string;
  phase3ResourceRadar?: boolean;
  phase3CpuWarnPct?: number;
  phase3MemWarnPct?: number;
  phase3DiskPath?: string;
  phase3DiskWarnFreePct?: number;
  phase3DiskAlertFreePct?: number;
  phase3HotDirWatcher?: boolean;
  phase3HotDirs?: string[];
  phase3GithubAvatar?: boolean;
  phase3GithubSnapshotFile?: string;
  phase3HostAvatars?: boolean;
  phase3HostsFile?: string;
  phase3HostOfflineSec?: number;
  phase3ProcessAvatars?: boolean;
  phase3Processes?: string[];
  phase3ChannelAvatars?: boolean;
  phase3ChannelEventsFile?: string;
  phase3PollSec?: number;
  // Phase 4: unified operations center (alert center + cross-phase overview)
  phase4Enabled?: boolean;
  phase4AlertCenter?: boolean;
  phase4IncludeHealth?: boolean;
  phase4IncludeConflicts?: boolean;
  phase4IncludeBlocked?: boolean;
  phase4IncludeRadar?: boolean;
  phase4IncludePlatform?: boolean;
  phase4SnoozeMin?: number;
  phase4Overview?: boolean;
  phase4GotchaRadar?: boolean;
  phase4GotchaMinNotes?: number;
  phase4SimilarNotes?: boolean;
  phase4SimilarThreshold?: number;
  phase4ReadingHeat?: boolean;
  phase4CoReadMin?: number;
  phase4IncludeGotcha?: boolean;
  phase4IncludeSimilar?: boolean;
  reportFolder?: string;
  graphBackup?: GraphBackupSnapshot;
  nodeHeat7d?: Record<string, NodeHeatEntry>;
  agents: AgentProfile[];
}

export interface EventMetrics {
  tokens?: number;
  duration_ms?: number;
  retries?: number;
}

export interface ConstellationEvent {
  bot_id?: string;
  bot_name?: string;
  duty?: string;
  avatar?: string;
  avatar_url?: string;
  color?: string;
  state?: AgentActivityState | string;
  activity?: AgentActivityState | string;
  stage?: string;
  phase?: string;
  status?: string;
  direction?: "read" | "write" | "bidirectional" | "none" | string;
  input_path?: string;
  context_paths?: string[];
  input_label?: string;
  source_note?: string;
  output_path?: string;
  output_label?: string;
  output_note?: string;
  target_path?: string;
  target_paths?: string[];
  target_notes?: string[];
  record_id?: string;
  aliases?: string[];
  task_id?: string;
  parent_bot_id?: string;
  handoff_to?: string;
  process_label?: string;
  action_text?: string;
  status_text?: string;
  summary?: string;
  detail?: string;
  action?: string;
  task_summary?: string;
  tool_name?: string;
  retry_count?: number;
  model?: string;
  metrics?: EventMetrics;
  started_at?: number | string;
  is_local_edit?: boolean;
  is_test?: boolean;
  ttl_ms?: number;
  duration_ms?: number;
  timestamp?: string;
}

export interface NormalizedEvent {
  botId: string;
  botName?: string;
  duty?: string;
  avatarUrl?: string;
  color?: string;
  state: AgentActivityState;
  phase: "start" | "progress" | "done" | "error" | "";
  direction: BeamDirection | "none";
  isWriteAction: boolean;
  isError: boolean;
  isTest: boolean;
  isLocalEdit: boolean;
  inputPath: string;
  inputLabel: string;
  outputPath: string;
  outputLabel: string;
  readTargets: string[];
  writeTargets: string[];
  targetQueries: string[];
  recordId?: string;
  aliases?: string[];
  taskId?: string;
  parentBotId?: string;
  handoffTo?: string;
  processLabel: string;
  statusText: string;
  workSummary: string;
  toolName?: string;
  startedAt?: number;
  ttlMs?: number;
  metrics?: EventMetrics;
  raw: ConstellationEvent;
}

export interface BotSession {
  bot: AgentProfile;
  state: AgentActivityState;
  direction: BeamDirection;
  isError: boolean;
  isProtectedAlert: boolean;
  isStalled: boolean;
  inputLabel: string;
  inputPath: string;
  contextPaths?: string[];
  processLabel: string;
  outputLabel: string;
  outputPath: string;
  statusText: string;
  workSummary?: string;
  isTest: boolean;
  taskId?: string;
  toolName?: string;
  readTargets: string[];
  writeTargets: string[];
  targetQueries: string[];
  recordId?: string;
  aliases?: string[];
  startedAt: number;
  updatedAt: number;
  expiresAt: number;
}

export interface ActivityRecord {
  id: string;
  ts: number;
  botId: string;
  botName: string;
  botColor: string;
  botRgb: string;
  state: AgentActivityState;
  direction: BeamDirection;
  isError: boolean;
  isProtectedAlert: boolean;
  isTest: boolean;
  notePath: string;
  noteLabel: string;
  taskId?: string;
  handoffFrom?: string;
  handoffTo?: string;
  event: ConstellationEvent;
}

export interface MissingLinkCandidate {
  key: string;
  fromPath: string;
  toPath: string;
  count: number;
  lastTs: number;
  isTest: boolean;
  dismissed?: boolean;
}

// Neutral & semantic steel/cyan/emerald/amber/crimson palette — zero purple defaults
export const COLOR_PALETTE: Array<{ color: string; rgb: string }> = [
  { color: "#0284c7", rgb: "2, 132, 199" },
  { color: "#10b981", rgb: "16, 185, 129" },
  { color: "#d97706", rgb: "217, 119, 6" },
  { color: "#e07a8f", rgb: "224, 122, 143" },
  { color: "#0891b2", rgb: "8, 145, 178" },
  { color: "#0d9488", rgb: "13, 148, 136" },
  { color: "#2563eb", rgb: "37, 99, 235" },
  { color: "#ca8a04", rgb: "202, 138, 4" },
  { color: "#dc2626", rgb: "220, 38, 38" },
  { color: "#475569", rgb: "71, 85, 105" },
];

export const DEFAULT_SETTINGS: ConstellationSettings = {
  port: 18923,
  authToken: "",
  jsonlPath: "",
  overlayEnabled: true,
  enableLocalGraph: true,
  dockSide: "right",
  dockMode: "full",
  language: "zh",
  watchVaultWrites: true,
  showNodeLabelsOnActive: true,
  softGraphLinks: true,
  autoFitGraphViewport: true,
  afterglowMinutes: 4,
  liveTtlMs: 60000,
  stalledAfterSec: 90,
  enableL1AutoRepair: false,
  enableHandoffArcs: true,
  enableOffscreenRadar: true,
  enableIdlePatrol: true,
  enableNodeHealthMarkers: true,
  showHeatmap: false,
  showOrphans: false,
  showMissingLinks: false,
  showHealthAudit: false,
  auditShowOrphans: true,
  auditShowMissingLinks: true,
  auditShowBrokenStale: true,
  auditShowConflicts: true,
  auditShowBloated: true,
  hideColorLegend: false,
  followBotId: "",
  massDeletionPct: 50,
  oscillationThreshold: 5,
  staleDays: 30,
  emptyStubWords: 15,
  bloatedWords: 3000,
  exemptFolders: ["templates", "drafts", "模板", "草稿"],
  enableCodexWatcher: true,
  codexSessionsDir: "",
  protectedPaths: [],
  phase1Preset: "standard",
  healthChecks: {},
  healthRequiredFrontmatterKeys: [],
  healthProtectedPrefixes: [],
  localAgentEnabled: {},
  localAgentDirs: {},
  synergyPostEditInspect: true,
  synergyConflictAlert: true,
  synergyConflictWindowSec: 15,
  synergyDispatch: true,
  phase2Preset: "standard",
  phase2Sources: {},
  phase3Enabled: true,
  phase3PortMonitor: true,
  phase3Ports: [],
  phase3GitTracker: true,
  phase3RepoPath: "",
  phase3TestSummaryFile: "",
  phase3ResourceRadar: true,
  phase3CpuWarnPct: 85,
  phase3MemWarnPct: 90,
  phase3DiskPath: "",
  phase3DiskWarnFreePct: 15,
  phase3DiskAlertFreePct: 5,
  phase3HotDirWatcher: true,
  phase3HotDirs: [],
  phase3GithubAvatar: true,
  phase3GithubSnapshotFile: "",
  phase3HostAvatars: true,
  phase3HostsFile: "",
  phase3HostOfflineSec: 120,
  phase3ProcessAvatars: true,
  phase3Processes: [],
  phase3ChannelAvatars: true,
  phase3ChannelEventsFile: "",
  phase3PollSec: 15,
  phase4Enabled: true,
  phase4AlertCenter: true,
  phase4SnoozeMin: 30,
  phase4Overview: true,
  phase4GotchaRadar: true,
  phase4GotchaMinNotes: 2,
  phase4SimilarNotes: true,
  phase4SimilarThreshold: 0.72,
  phase4ReadingHeat: true,
  phase4CoReadMin: 3,
  reportFolder: "Agent-Pulse-Reports",
  nodeHeat7d: {},
  agents: [],
};

export function basenameOf(raw: string): string {
  const clean = (raw || "").trim().replace(/\\/g, "/");
  const last = clean.split("/").pop() || clean;
  return last.replace(/\.md$/i, "");
}

export function normalizePathSlash(raw: string): string {
  return (raw || "").trim().replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
}

export function normalizeActivityState(
  rawState?: string,
  rawStage?: string,
  rawDirection?: string
): AgentActivityState {
  const s = (rawState || rawStage || "").trim().toLowerCase();
  if (
    s === "idle" ||
    s === "done" ||
    s === "finished" ||
    s === "complete" ||
    s === "completed" ||
    s === "clear" ||
    s === "end"
  ) {
    return "idle";
  }
  if (s === "thinking" || s === "think" || s === "reasoning" || s === "planning") return "thinking";
  if (s === "coding" || s === "code" || s === "building" || s === "compiling" || s === "running") {
    return "coding";
  }
  if (s === "searching" || s === "search" || s === "query") return "searching";
  if (s === "reading" || s === "read" || s === "input") return "reading";
  if (s === "writing" || s === "write" || s === "output" || s === "edit" || s === "editing") {
    return "writing";
  }
  if (s === "testing" || s === "test") return "testing";
  if (s === "reviewing" || s === "review") return "reviewing";
  if (s === "waiting" || s === "wait" || s === "approval") return "waiting";
  if (s === "error" || s === "fail" || s === "failed" || s === "blocked") return "error";

  const d = (rawDirection || "").trim().toLowerCase();
  if (d === "read") return "reading";
  if (d === "bidirectional") return "reviewing";
  if (d === "none") return "thinking";
  return "writing";
}

export function normalizeEvent(raw: ConstellationEvent): NormalizedEvent {
  const botId = String(raw.bot_id || "").trim();
  const rawPhase = String(raw.phase || "").trim().toLowerCase();
  const phase: NormalizedEvent["phase"] =
    rawPhase === "start" || rawPhase === "progress" || rawPhase === "done" || rawPhase === "error"
      ? rawPhase
      : "";

  const rawStateCandidate = raw.state || raw.activity || raw.status || (phase === "done" ? "idle" : phase === "error" ? "error" : "");
  const state = normalizeActivityState(rawStateCandidate, raw.stage, raw.direction);
  const rawDir = String(raw.direction || "").trim().toLowerCase();

  const explicitInput = (raw.input_path || raw.source_note || "").trim();
  const explicitOutput = (raw.output_path || raw.output_note || "").trim();

  const extraTargets: string[] = [];
  if (raw.target_path) extraTargets.push(raw.target_path);
  if (Array.isArray(raw.target_paths)) extraTargets.push(...raw.target_paths);
  if (Array.isArray(raw.target_notes)) extraTargets.push(...raw.target_notes);

  const isError =
    state === "error" ||
    phase === "error" ||
    String(raw.stage || "").toLowerCase() === "error";

  // Strict write determination: ONLY writing state, explicit direction==="write", or explicit output_path
  const isExplicitWriteDir = rawDir === "write";
  const isExplicitReadDir = rawDir === "read";
  const isNoBeamState =
    (state === "thinking" || state === "coding" || state === "waiting") &&
    !explicitInput &&
    !explicitOutput &&
    extraTargets.length === 0;

  const isWriteAction =
    state === "writing" || isExplicitWriteDir || Boolean(explicitOutput);

  const readTargets: string[] = [];
  const writeTargets: string[] = [];
  const targetQueries: string[] = [];

  const pushUnique = (arr: string[], val: string) => {
    const clean = val.trim();
    if (clean && !arr.includes(clean)) arr.push(clean);
  };

  if (explicitInput) {
    pushUnique(readTargets, explicitInput);
    pushUnique(targetQueries, explicitInput);
  }
  if (explicitOutput) {
    pushUnique(writeTargets, explicitOutput);
    pushUnique(targetQueries, explicitOutput);
  }

  for (const t of extraTargets) {
    const clean = String(t || "").trim();
    if (!clean) continue;
    pushUnique(targetQueries, clean);
    if (state === "writing" || isExplicitWriteDir) {
      if (clean !== explicitInput) pushUnique(writeTargets, clean);
    } else if (
      state === "reading" ||
      state === "searching" ||
      state === "reviewing" ||
      state === "testing" ||
      isExplicitReadDir
    ) {
      pushUnique(readTargets, clean);
    } else if (isWriteAction && !explicitOutput) {
      pushUnique(writeTargets, clean);
    } else {
      pushUnique(readTargets, clean);
    }
  }

  // Zero self-loop: inputPath only from readTargets/explicitInput, outputPath only from writeTargets/explicitOutput
  const inputPath = explicitInput || (readTargets[0] || "");
  const outputPath = explicitOutput || (writeTargets[0] || "");
  const inputLabel = raw.input_label || (inputPath ? basenameOf(inputPath) : "");
  const outputLabel = raw.output_label || (outputPath ? basenameOf(outputPath) : "");

  const direction: BeamDirection | "none" = isNoBeamState
    ? "none"
    : isWriteAction
      ? "write"
      : "read";

  let startedAt: number | undefined;
  if (typeof raw.started_at === "number" && Number.isFinite(raw.started_at)) {
    startedAt = raw.started_at > 1e12 ? raw.started_at : raw.started_at * 1000;
  } else if (typeof raw.started_at === "string" && raw.started_at.trim()) {
    const parsed = Date.parse(raw.started_at);
    if (Number.isFinite(parsed)) startedAt = parsed;
  }

  return {
    botId,
    botName: raw.bot_name,
    duty: raw.duty,
    avatarUrl: sanitizeAvatarUrl(raw.avatar_url || raw.avatar) || undefined,
    color: raw.color,
    state,
    phase,
    direction,
    isWriteAction,
    isError,
    isTest: Boolean(raw.is_test),
    isLocalEdit: Boolean(raw.is_local_edit),
    inputPath,
    inputLabel,
    outputPath,
    outputLabel,
    readTargets,
    writeTargets,
    targetQueries,
    recordId: raw.record_id,
    aliases: Array.isArray(raw.aliases) ? raw.aliases.map(String) : undefined,
    taskId: raw.task_id,
    parentBotId: raw.parent_bot_id,
    handoffTo: raw.handoff_to,
    processLabel: (raw.process_label || raw.action_text || raw.status_text || "").trim(),
    statusText: (raw.status_text || raw.action_text || raw.process_label || "").trim(),
    workSummary: pickWorkSummary(raw),
    toolName: raw.tool_name,
    startedAt,
    ttlMs: raw.ttl_ms ?? raw.duration_ms,
    metrics: raw.metrics,
    raw,
  };
}

/** Concrete work description carried by an event payload (summary / detail / task_summary / action). */
export function pickWorkSummary(raw: ConstellationEvent): string {
  const cands: unknown[] = [raw.summary, raw.detail, raw.task_summary, raw.action];
  for (const c of cands) {
    if (typeof c !== "string") continue;
    const t = c.trim();
    if (!t) continue;
    if (/^(read|write|think|error|edit|modify|create)$/i.test(t)) continue;
    return t;
  }
  return "";
}

export function extractFallbackGlyph(name: string, id: string): string {
  const clean = (name || id || "A").trim();
  const cjk = clean.match(/[\u4e00-\u9fff]/);
  if (cjk) return cjk[0];
  const alnum = clean.replace(/[^A-Za-z0-9]/g, "");
  return (alnum.slice(0, 2) || "AI").toUpperCase();
}

export function sanitizeAvatarUrl(raw: string | undefined | null): string {
  const s = (raw || "").trim();
  if (!s) return "";
  if (/^https:\/\//i.test(s)) return s;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)) return s;
  return "";
}

export function pickPaletteColor(index: number): { color: string; rgb: string } {
  return COLOR_PALETTE[((index % COLOR_PALETTE.length) + COLOR_PALETTE.length) % COLOR_PALETTE.length];
}

export function hexToRgbString(hex: string): string {
  const cleaned = (hex || "").trim().replace("#", "");
  if (cleaned.length === 3) {
    const r = Number.parseInt(cleaned[0] + cleaned[0], 16);
    const g = Number.parseInt(cleaned[1] + cleaned[1], 16);
    const b = Number.parseInt(cleaned[2] + cleaned[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return `${r}, ${g}, ${b}`;
  }
  if (cleaned.length === 6) {
    const r = Number.parseInt(cleaned.slice(0, 2), 16);
    const g = Number.parseInt(cleaned.slice(2, 4), 16);
    const b = Number.parseInt(cleaned.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return `${r}, ${g}, ${b}`;
  }
  return "2, 132, 199";
}

export interface UnifiedVisualStyle {
  color: string;
  dashed: boolean;
  particleDir: "in" | "out" | "pulse" | "alert";
  particleSpeed: number;
}

export function getUnifiedVisualStyle(
  state: AgentActivityState,
  direction?: "read" | "write" | string
): UnifiedVisualStyle {
  if (state === "error") {
    return { color: "#dc2626", dashed: true, particleDir: "alert", particleSpeed: 2.2 };
  }
  if (state === "waiting") {
    return { color: "#d97706", dashed: true, particleDir: "pulse", particleSpeed: 0.9 };
  }
  if (state === "thinking" || state === "reviewing") {
    return { color: "#d97706", dashed: true, particleDir: "pulse", particleSpeed: 1.1 };
  }
  if (state === "writing" || state === "coding" || direction === "write") {
    return { color: "#059669", dashed: false, particleDir: "out", particleSpeed: 1.5 };
  }
  return { color: "#0284c7", dashed: false, particleDir: "in", particleSpeed: 2.1 };
}

/**
 * Single source of truth for protected-path checking across jellyfish,
 * collision bridge, node telemetry, watcher, and vault repair engine.
 */
export function isPathProtected(filePath: string, protectedPaths: string[]): boolean {
  // v2.4 built-in L3 hard lock: UUID-named project directories + built-in locked files (cannot be disabled).
  if (filePath && isL3ProtectedPath(filePath)) return true;
  if (!filePath || !protectedPaths || protectedPaths.length === 0) return false;
  const norm = normalizePathSlash(filePath).toLowerCase();
  for (const raw of protectedPaths) {
    const rule = normalizePathSlash(raw).toLowerCase();
    if (!rule) continue;
    if (norm === rule || norm.startsWith(rule + "/") || norm.includes(rule)) {
      return true;
    }
  }
  return false;
}
