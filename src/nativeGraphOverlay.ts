import { drawVessel, vesselCurve, vesselWidth, drawHealWrap, drawTouchFlash, trimEnds, vesselGroupReach, vesselExtendEase, vesselRetractRemain, vesselRetractAlpha, VESSEL_EXTEND_MS, VESSEL_RETRACT_MS, VESSEL_STAGGER_MS } from "./livingVessel";
import { redactExportText, isL3UuidProjectPath, isL3Mc04LockedFile } from "./v24Guard";
import { GargantuaRenderer, GARGANTUA_WORLD_ANCHOR, coreRepulsionOffset, hitTestCore, makeCoreField } from "./gargantuaCore";
import { V24WarRoom, scoreForSeverity, type WarRoomModel, type WarRoomItem } from "./v24WarRoom";
import { getV24Strings, resolveV24Lang } from "./v24I18n";
import { stepElasticCameraFollow } from "./jellyfishPhysics";
import { EYEBALL_RADIUS } from "./jellyfishPhysics";
import {
  buildPatrolActivationLinks,
  choosePatrolStation,
  folderOf,
  patrolVisualRevealTimes,
  pickPatrolBatch,
  recordPatrolResult,
  type PatrolCompletion,
  type PatrolNodeInput,
  type PatrolNodeState,
} from "./patrolScheduler";
import { App, Menu, Notice, TFile, WorkspaceLeaf, setIcon } from "obsidian";
import {
  BeamBudget,
  HaloTween,
  RecycleLog,
  SnoozeStore,
  haloAmberMix,
  isOfflineEvent,
  l1AutoCandidates,
  rgbOf,
  warRoomSummary,
  RADAR_DIMS,
  REPAIR_RIPPLE_MS,
  RecurrenceTracker,
  buildNodeStatuses,
  nodeScore,
  placeCard,
  radarValues,
  scoreColor,
  v25Palette,
  verifiedRepairs,
  type NodeStatus,
  type V25Issue,
} from "./v25Model";
import {
  PARTICLE_MS,
  drawCoreHover,
  drawEyeArc,
  drawPendingRing,
  drawSnooze,
  type CoreParticle,
  drawDashedLink,
  drawL3Ring,
  drawNodeStatus,
  drawParticle,
  drawRepairRipple,
  drawScoreRing,
} from "./v25Render";
import { Phase1Runtime, findingLabel } from "./phase1Runtime";
import {
  Phase2Tracker,
  WORKFLOW_STYLE,
  aggregateBeams,
  bundleDetails,
  classifyWorkflowPhase,
  detectDispatchArc,
  effectiveFlags,
  type WorkflowPhase,
} from "./phase2Ecosystem";
import { getPhase2Strings, getPhase3Strings, getPhase4Strings } from "./featureI18n";
import { P4AckStore, buildOverview, collectAlerts, countBySeverity, formatAlertSummary, worstP4, type P4Alert, type P4Inputs } from "./phase4Center";
import { isBlockedOrAwaiting } from "./phase2Ecosystem";
import { Phase3Runtime } from "./phase3Runtime";
import { Phase4InsightsRuntime } from "./phase4InsightsRuntime";
import { heatColor } from "./phase4Insights";
import { radarOverall, testSeverity, type RadarSeverity } from "./phase3Radar";
import { getPhase1Strings } from "./featureI18n";
import { getExtStrings, getFeatureStrings, getRuntimeStrings, getStrings, resolveLang, SUPPORTED_LANGS, type LangCode } from "./i18n";
import { computeAdaptiveDriftStride } from "./jellyfishPhysics";
import { BeamRenderer } from "./beamRenderer";
import { CodexJellyfishHoverInfo, CodexJellyfishInspectSnapshot, CodexJellyfishRenderer, CodexJellyfishSignal } from "./codexJellyfish";
import {
  applyAutoFixes,
  applyYellowCandidate,
  loadUndoHistoryFromPluginDir,
  MAX_UNDO_ROUNDS,
  RepairCandidateAction,
  RepairIssue,
  RepairScanReport,
  RepairTier,
  RepairUndoSnapshot,
  scanVaultForRepair,
  undoLastRepair,
} from "./vaultRepairEngine";
import {
  CrossEnginePulseLayer,
  CrossPulseKind,
  NodePhysicalFeedbackLayer,
  PlanActualDiff,
  TriPartyRelayEvent,
  TriPartyRelayTracker,
  buildRoundBattleReportMarkdown,
  computePlanVsActual,
  dispatchNodesToBot,
  mergeUnifiedTimeline,
  saveRoundBattleReportToVault,
} from "./interactiveBridge";
import { DockPanel, HealthInfo } from "./dockPanel";
import { ix } from "./interactionI18n";
import {
  HealthListItem,
  HealthView,
  MissingOverlay,
  VaultFileStamp,
  buildCalendarMatrix,
  buildHeatOverlay,
  buildMissingOverlay,
  buildOrphanItems,
  buildOrphanOverlay,
  formatHms,
} from "./healthOverlay";
import {
  GraphPhysicsOptions,
  NativeGraphRendererLike,
  EyeballZones,
  NativeNodeAmbientFloat,
  ScreenPoint,
  applyNativeNodeDimming,
  applyTribalPackingAndFit,
  panToNode,
  readNativeNodeCoords,
  syncLiveEnginePhysics,
} from "./graphLayout";
import { MonitorRoleHint, NodeTelemetrySnapshot, NodeTelemetryStore, TelemetryMonitorPulse } from "./nodeTelemetry";
import { SessionStore } from "./sessionStore";
import {
  ActivityRecord,
  AgentProfile,
  BotSession,
  ConstellationEvent,
  ConstellationSettings,
  DockMode,
  GraphLayoutPreset,
  basenameOf,
  extractFallbackGlyph,
  hexToRgbString,
  isPathProtected,
  normalizePathSlash,
} from "./types";

export interface OverlayManagerCallbacks {
  getVersion: () => string;
  getSettings: () => ConstellationSettings;
  saveSettings: () => Promise<void>;
  getServerStatus: () => {
    listening: boolean;
    port: number;
    error: string;
    lastPacketAt: number;
    jsonlEnabled: boolean;
    jsonlPath: string;
  };
  onActivityChange: () => void;
  onTriggerTest: () => void;
  onStopTest: (clearSessions: boolean) => void;
  isTestLoopRunning: () => boolean;
  onReconnectServer: () => void;
  onApplyPreset: (preset: GraphLayoutPreset | "restore") => void;
}

const EMPTY_HEAT_MAP: Map<string, number> = new Map();
const EMPTY_ORPHAN_IDS: Set<string> = new Set();
const EMPTY_MISSING_LINKS: never[] = [];

const CHROME_EXCLUSION = ".t1p-orb-stage, .t1p-orb-panel, .ap-lang-popover, .t1p-more-popover, .t1p-health-panel";

const HEALTH_FLAGS: Record<HealthView, "showHeatmap" | "showMissingLinks" | "showOrphans"> = {
  heat: "showHeatmap",
  missing: "showMissingLinks",
  orphan: "showOrphans",
};

class GraphLeafOverlay {
  private leaf: WorkspaceLeaf;
  private manager: NativeGraphOverlayManager;
  private hostEl: HTMLElement;
  private veilCanvasEl: HTMLCanvasElement;
  private veilCtx: CanvasRenderingContext2D | null;
  private gargantuaCanvasEl: HTMLCanvasElement;
  private gargantuaCtx: CanvasRenderingContext2D | null;
  private gargantua = new GargantuaRenderer();
  private gargantuaLegendEl: HTMLDivElement;
  // Fixed world-space anchor + live projected screen frame.
  private gargantuaWorldAnchor: { x: number; y: number } = { x: GARGANTUA_WORLD_ANCHOR.x, y: GARGANTUA_WORLD_ANCHOR.y };
  private gargantuaFieldWidth = 0;
  private gargantuaScreen: { sx: number; sy: number; horizonR: number; hitR: number; scale: number } | null = null;
  private gargantuaHover = false;
  private gargantuaPillEl: HTMLDivElement | null = null;
  private gargantuaPillSig = "";
  private gargantuaDownPt: { x: number; y: number } | null = null;
  private warRoom!: V24WarRoom;
  private v24UndoLog: Array<{ ts: number; path: string }> = [];
  private canvasEl: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private renderer: BeamRenderer;
  private nodeFloat = new NativeNodeAmbientFloat();
  private codexJellyfish: CodexJellyfishRenderer;
  private dock: DockPanel;

  private rafId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private initFitTimer: number | null = null;
  private resizeFitTimer: number | null = null;
  private destroyed = false;

  private lastCanvasWidth = 0;
  private lastCanvasHeight = 0;
  private lastDpr = 1;
  private lastNativeNodeCount = 0;
  private lastCoordTier = "none";
  private lastFollowNote = "";
  private nodesDimmed = false;
  private lastFitW = 0;
  private lastFitH = 0;
  private frozenPerfNow: number | null = null;

  private hostClickHandler: (e: MouseEvent) => void;
  private hostMoveHandler: (e: MouseEvent) => void;
  private hostLeaveHandler: () => void;
  private hostDblClickHandler: (e: MouseEvent) => void;
  private hostContextMenuHandler: (e: MouseEvent) => void;
  private hoverCardEl: HTMLDivElement;
  private hoverTimer: number | null = null;
  private hoverLeaveTimer: number | null = null;
  private hoverNodeId: string | null = null;
  private summonHighlight: { nodeId: string; neighbors: string[]; untilMs: number } | null = null;
  private lastCoords: Map<string, ScreenPoint> = new Map();
  private harvestLabelFade: Map<string, { lastActiveMs: number; color: string; isPrimary?: boolean }> = new Map();
  private frameCanvasMetrics: { offsetX: number; offsetY: number; bufferRatio: number; invRatio: number } | null = null;
  private nativeCanvasEl: HTMLCanvasElement | null = null;
  private pendingTimers = new Set<number>();

  private scheduleTimeout(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.pendingTimers.delete(id);
      if (this.destroyed) return;
      fn();
    }, ms);
    this.pendingTimers.add(id);
  }

  /** Reuse the native graph canvas element; re-query only if Obsidian replaced it. */
  private nativeGraphCanvas(): HTMLCanvasElement | null {
    const cached = this.nativeCanvasEl;
    if (cached && cached.isConnected && this.hostEl.contains(cached)) return cached;
    this.nativeCanvasEl = this.hostEl.querySelector<HTMLCanvasElement>("canvas:not(.t1p-overlay-canvas)");
    return this.nativeCanvasEl;
  }

  private captureFrameCanvasMetrics(): void {
    try {
      const nativeCanvas = this.nativeGraphCanvas();
      if (!nativeCanvas || nativeCanvas.clientWidth <= 0 || nativeCanvas.width <= 0) {
        this.frameCanvasMetrics = null;
        return;
      }
      const hostRect = this.hostEl.getBoundingClientRect();
      const canvasRect = nativeCanvas.getBoundingClientRect();
      const bufferRatio = nativeCanvas.width / nativeCanvas.clientWidth;
      this.frameCanvasMetrics = {
        offsetX: canvasRect.left - hostRect.left,
        offsetY: canvasRect.top - hostRect.top,
        bufferRatio,
        invRatio: nativeCanvas.clientWidth / nativeCanvas.width,
      };
    } catch {
      this.frameCanvasMetrics = null;
    }
  }

  // Interactive 5-feature bridge state (zero permanent heavy panels!)
  private crossPulse = new CrossEnginePulseLayer();
  private lastPlanDiff: PlanActualDiff | null = null;
  private jellyPopEl: HTMLDivElement;
  private phase1AgentBadgeEl!: HTMLDivElement;
  private jellyPopTab: "live" | "reconcile" = "live";
  private botLedgerEl: HTMLDivElement;
  private botLedgerBotId: string | null = null;
  private codexReplayBarEl: HTMLDivElement;
  private repairPanelEl: HTMLDivElement;
  private repairModeOpen = false;
  private repairUndoRounds = 0;
  private driftFrameTick = 0;
  private isRepairScanning = false;
  private repairScanPromise: Promise<void> | null = null;
  private healthCacheAt = 0;
  private healthCacheReport: RepairScanReport | null = null;
  private healthHeat = new Map<string, number>();
  private healthMissing: MissingOverlay | null = null;
  private healthOrphans = new Set<string>();
  private healthViewSig = "";
  private repairReport: RepairScanReport | null = null;
  private ambientHealth: RepairScanReport | null = null;
  private ambientHealthScanning = false;
  private ambientHealthScannedAt = 0;
  private ambientHealthDirty = false;
  private idleQuietSinceMs = 0;
  private patrolActive = false;
  private patrolSlot = -1;
  private patrolBots = new Map<string, number>();
  private patrolTargets = new Map<string, string>();
  private patrolRotateSeed = 0;
  // Eyeball-only idle health patrol (3-5 concurrent real nodes per stop)
  private patrolInspectKey = "";
  private patrolInspectNodes: string[] = [];
  private patrolInspectAnchor = "";
  private patrolInspectStartedAt = 0;
  private patrolInspectDoneAt = 0;
  private patrolInspectBusy = false;
  private patrolInspectGen = 0;
  private patrolInspectedAt = new Map<string, number>();
  private patrolHealthLabel = "";
  /** Structured source of the canvas patrol label so a live language switch can re-localize it. */
  private patrolLabelSpec:
    | { kind: "scan"; n: number }
    | { kind: "summary"; n: number; healthy: number; orphan: number; broken: number; other: number }
    | null = null;
  private patrolNodeResult = new Map<string, { at: number; kind: "green" | "yellow" | "red" }>();
  private patrolBeamFadeAt = 0;
  // Four-tier smart patrol scheduler state (in-memory only; never written to the Vault)
  private patrolNodeStates = new Map<string, PatrolNodeState>();
  private patrolPhase: "glide" | "extend" | "check" | "retract" = "glide";
  private patrolPhaseAt = 0;
  private patrolPhaseDur = 1200;
  private patrolExtendDur = 180;
  private patrolBatchTier = 0;
  public patrolBatchLog: Array<{ primary: string; tier: number; nodes: string[]; at: number }> = [];
  public patrolInspectLog: Array<{ anchor: string; nodes: string[]; results: Record<string, string>; at: number }> = [];
  /** Current batch completions in real asynchronous completion order (performance.now ms). */
  public patrolCompletedOrder: PatrolCompletion[] = [];
  private patrolStation: { x: number; y: number } | null = null;
  private patrolStationBatch = "";
  /** Snapshot of idle patrol visuals fading out (~180ms) after a real Codex task preempts patrol. */
  private patrolYield: {
    at: number;
    nodes: string[];
    order: PatrolCompletion[];
    reach: number;
    phase: "glide" | "extend" | "check" | "retract";
    label: string;
    labelSpec:
      | { kind: "scan"; n: number }
      | { kind: "summary"; n: number; healthy: number; orphan: number; broken: number; other: number }
      | null;
    results: Map<string, { at: number; kind: "green" | "yellow" | "red" }>;
    startedAt: number;
  } | null = null;
  private repairFilter: "all" | RepairTier = "all";
  private repairUndoSnap: RepairUndoSnapshot | null = null;
  private repairLastSummary = "";
  private healedFlashes = new Map<string, number>();
  private healedFrom = new Map<string, number>();
  private v25Halo = new HaloTween();
  private v25Particles: CoreParticle[] = [];
  private v25WaveBars: HTMLElement[] = [];
  private v25TakeoverAt = 0;
  private v25L2: { path: string; until: number } | null = null;
  private v25L2Seen = new Set<string>();
  private v25Heal: { paths: string[]; at: number } | null = null;
  private dragDropCore = false;
  private v25SuppressClickUntil = 0;
  private v25L1Pending = false;
  private v25Budget = new BeamBudget();
  private v25Radii = new Map<string, number>();
  private v25Statuses = new Map<string, NodeStatus>();
  private v25StatusAt = 0;
  private v25StatusSrc: RepairScanReport | null = null;
  private v25StatusSrcAt = -1;
  private v25L3: string[] = [];
  private v25L3At = 0;
  private v25Hollow = new Map<string, { circle: { visible?: boolean; tint?: number; alpha?: number }; color: string }>();
  private codexReplaySliderEl: HTMLInputElement;
  private codexReplayPauseBtn: HTMLElement;
  private codexReplayLabelEl: HTMLSpanElement;
  private dragNodeId: string | null = null;
  private dragDropBotId: string | null = null;
  private dragDropEyeball = false;
  private dragCursorPt: ScreenPoint | null = null;
  private eyeballFollowLocked = false;
  private eyeballFollowVelX = 0;
  private eyeballFollowVelY = 0;
  private eyeballFollowLastPerf = 0;
  private manualPanStartPt: ScreenPoint | null = null;
  private hostPointerDownHandler: (e: PointerEvent) => void;
  private hostPointerMoveHandler: (e: PointerEvent) => void;
  private hostPointerUpHandler: (e: PointerEvent) => void;
  private hostWheelHandler: (e: WheelEvent) => void;

  constructor(leaf: WorkspaceLeaf, manager: NativeGraphOverlayManager) {
    this.leaf = leaf;
    this.manager = manager;
    this.hostEl = leaf.view.containerEl.querySelector<HTMLElement>(".view-content") || leaf.view.containerEl;
    this.hostEl.addClass("t1p-graph-host");
    this.applySoftLinksClass();

    // v2.4 Gargantua underlay: first child, lowest layer -> behind native graph + overlay canvases.
    this.gargantuaCanvasEl = this.hostEl.createEl("canvas", { cls: "t1p-gargantua-canvas" });
    this.hostEl.insertBefore(this.gargantuaCanvasEl, this.hostEl.firstChild);
    this.gargantuaCtx = this.gargantuaCanvasEl.getContext("2d");
    this.veilCanvasEl = this.hostEl.createEl("canvas", { cls: "t1p-veil-canvas" });
    this.veilCtx = this.veilCanvasEl.getContext("2d");
    this.canvasEl = this.hostEl.createEl("canvas", { cls: "t1p-overlay-canvas" });
    this.ctx = this.canvasEl.getContext("2d");
    this.renderer = new BeamRenderer();
    this.codexJellyfish = new CodexJellyfishRenderer();

    this.dock = new DockPanel(this.hostEl, {
      getVersion: () => this.manager.getVersion(),
      getSettings: () => this.manager.getSettings(),
      getAgents: () => this.manager.getAgents(),
      getDomainFolders: () => this.manager.getDomainFolders(),
      getPhase3Avatars: () => [], // v2.4: Phase 3 local hardware radar removed
      getActiveSessions: () => this.manager.getActiveSessions(),
      getActivityTrail: () => this.manager.getActivityTrail(),
      getOfflineBotIds: () => this.manager.getOfflineBotIds(),
      getFocusedBotId: () => this.manager.getFocusedBotId(),
      getHealthInfo: () => this.manager.getHealthInfo(),
      isTestLoopRunning: () => this.manager.isTestLoopRunning(),
      isReplaying: () => this.manager.isReplaying(),
      getReplayProgress: () => this.manager.getReplayProgress(),
      isPresentationMode: () => this.manager.isPresentationMode(),
      isFrozen: () => this.manager.isFrozen(),
      onTogglePresentationMode: () => this.manager.togglePresentationMode(),
      onSetDockSide: (side) => void this.manager.setDockSide(side),
      onToggleRepair: () => void this.toggleRepairMode(),
      isRepairModeOpen: () => this.repairModeOpen,
      onSelectLanguage: (lang: LangCode) => { void this.switchLanguageLive(lang); },
      onFitTribes: () => this.fitGraphToViewport(true),
      onApplyPreset: (preset) => this.manager.applyPreset(preset),
      onToggleTest: () => this.manager.triggerTestPulse(),
      onToggleFreeze: () => this.manager.toggleFreeze(),
      onReplay: (taskId) => this.manager.replayRecentActivity(taskId),
      onReconnect: () => this.manager.reconnectServer(),
      onToggleOverlayFlag: (flag) => void this.manager.toggleOverlayFlag(flag),
      onToggleIdlePatrol: () => void this.manager.toggleIdlePatrol(),
      onToggleNodeHealthMarkers: () => void this.manager.toggleNodeHealthMarkers(),
      onToggleSoloBot: (botId) => this.handleToggleSoloWithLedger(botId),
      onHoverBot: (botId) => this.manager.setHoveredBotId(botId),
      onFlyToNote: (path) => this.panToNote(path),
      onOpenNote: (path) => this.manager.openNoteByPath(path),
      onPersistDockMode: (mode) => this.manager.setPersistedDockMode(mode),
      onDockModeChanged: () => this.wakeLoop(),
      onDismissLegend: () => void this.manager.dismissColorLegend(),
      onToggleAuditSubFlag: (sub) => void this.manager.toggleAuditSubFlag(sub),
      onToggleFollowBot: (botId) => void this.manager.toggleFollowBot(botId),
      onToggleMuteBot: (botId) => this.manager.toggleMuteBot(botId),
      isBotMuted: (botId) => this.manager.isBotMuted(botId),
      onCopyDailyReport: () => void this.manager.copyDailyWarReport(),
      onSaveDailyReport: () => void this.manager.saveDailyWarReport(),
      isReplayPaused: () => this.manager.isReplayPaused(),
      onReplayTogglePause: () => this.manager.toggleReplayPause(),
      onReplaySeek: (frac) => this.manager.seekReplay(frac),
      onReplayStop: () => this.manager.stopReplay(),
    });

    this.hoverCardEl = this.hostEl.createDiv({ cls: "t1p-hover-card" });
    this.jellyPopEl = this.hostEl.createDiv({ cls: "t1p-popover t1p-jelly-inspect-pop is-hidden" });
    this.phase1AgentBadgeEl = this.hostEl.createDiv({ cls: "t1p-p1-eyeball-badge is-hidden" });
    this.botLedgerEl = this.hostEl.createDiv({ cls: "t1p-popover t1p-bot-ledger-pop is-hidden" });
    this.repairPanelEl = this.hostEl.createDiv({ cls: "t1p-popover t1p-repair-panel t1p-health-panel is-hidden" });
    this.gargantuaLegendEl = this.hostEl.createDiv({ cls: "t1p-v24-legend" });
    this.gargantuaPillEl = this.hostEl.createDiv({ cls: "t1p-v24-core-pill is-hidden" });
    this.gargantuaPillEl.setAttribute("aria-hidden", "true");
    this.warRoom = new V24WarRoom(this.hostEl, {
      getModel: () => this.buildWarRoomModel(),
      onOpenNote: (p) => this.manager.openNoteByPath(p),
      onUndo: () => void this.handleUndoRepair(),
      onCopyDaily: () => void this.manager.copyDailyWarReport(),
      onSaveDaily: () => void this.manager.saveDailyWarReport(),
      onExportDiag: () => void this.exportV24Diagnostics(),
    });

    // Compact floating 5-second Codex construction replay bar (hidden unless replaying)
    this.codexReplayBarEl = this.hostEl.createDiv({ cls: "t1p-codex-replay-bar is-hidden" });
    this.codexReplayPauseBtn = this.codexReplayBarEl.createDiv({
      cls: "t1p-crb-btn",
      text: "⏸",
      attr: { role: "button", tabindex: "0", title: getFeatureStrings(this.getLang()).replayPauseTitle },
    });
    this.codexReplayLabelEl = this.codexReplayBarEl.createSpan({
      cls: "t1p-crb-label",
      text: getFeatureStrings(this.getLang()).btnReplay5s,
    });
    const wave = this.codexReplayBarEl.createDiv({ cls: "t1p-v25-wave" });
    for (let i = 0; i < 40; i++) this.v25WaveBars.push(wave.createSpan({ cls: "t1p-v25-wave-bar" }));
    this.codexReplaySliderEl = wave.createEl("input", {
      cls: "t1p-crb-slider",
      attr: { type: "range", min: "0", max: "100", value: "0" },
    });
    const crbClose = this.codexReplayBarEl.createDiv({
      cls: "t1p-crb-btn",
      text: "×",
      attr: { role: "button", tabindex: "0", title: getFeatureStrings(this.getLang()).replayExitTitle },
    });
    this.codexReplayPauseBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.codexJellyfish.toggleReplayPause();
      this.syncCodexReplayBar();
      this.wakeLoop();
    });
    this.codexReplaySliderEl.addEventListener("input", (e) => {
      e.stopPropagation();
      const val = Number(this.codexReplaySliderEl.value) / 100;
      this.codexJellyfish.seekReplay(val);
      this.wakeLoop();
    });
    crbClose.addEventListener("click", (e) => {
      e.stopPropagation();
      this.codexJellyfish.stopReplay();
      this.syncCodexReplayBar();
      this.wakeLoop();
    });

    this.hoverCardEl.addEventListener("mouseenter", () => {
      this.cancelHoverLeaveTimer();
    });
    this.hoverCardEl.addEventListener("mouseleave", () => {
      this.scheduleHideHoverCard(140);
    });

    this.hostClickHandler = (e: MouseEvent) => this.handleHostClick(e);
    this.hostDblClickHandler = (e: MouseEvent) => this.handleHostDblClick(e);
    this.hostContextMenuHandler = (e: MouseEvent) => this.handleHostContextMenu(e);
    this.hostMoveHandler = (e: MouseEvent) => this.handleHostMouseMove(e);
    this.hostLeaveHandler = () => { this.setGargantuaHover(false); this.scheduleHideHoverCard(140); };
    this.hostPointerDownHandler = (e: PointerEvent) => this.handleHostPointerDown(e);
    this.hostPointerMoveHandler = (e: PointerEvent) => this.handleHostPointerMove(e);
    this.hostPointerUpHandler = (e: PointerEvent) => this.handleHostPointerUp(e);
    this.hostWheelHandler = () => {
      if (this.eyeballFollowLocked) this.releaseEyeballFollow();
    };
    this.hostEl.addEventListener("click", this.hostClickHandler);
    this.hostEl.addEventListener("dblclick", this.hostDblClickHandler);
    this.hostEl.addEventListener("contextmenu", this.hostContextMenuHandler);
    this.hostEl.addEventListener("mousemove", this.hostMoveHandler);
    this.hostEl.addEventListener("mouseleave", this.hostLeaveHandler);
    this.hostEl.addEventListener("pointerdown", this.hostPointerDownHandler, true);
    window.addEventListener("pointermove", this.hostPointerMoveHandler, true);
    window.addEventListener("pointerup", this.hostPointerUpHandler, true);
    this.hostEl.addEventListener("wheel", this.hostWheelHandler, { passive: true, capture: true });

    this.resizeCanvas();
    this.resizeObserver = new ResizeObserver(() => {
      if (this.destroyed) return;
      this.resizeCanvas();
      this.wakeLoop();
      const w = this.hostEl.clientWidth;
      const h = this.hostEl.clientHeight;
      if (
        this.manager.getSettings().autoFitGraphViewport &&
        (Math.abs(w - this.lastFitW) > 60 || Math.abs(h - this.lastFitH) > 60)
      ) {
        if (this.resizeFitTimer !== null) window.clearTimeout(this.resizeFitTimer);
        this.resizeFitTimer = window.setTimeout(() => {
          this.resizeFitTimer = null;
          if (!this.destroyed) this.fitGraphToViewport(false);
        }, 280);
      }
    });
    this.resizeObserver.observe(this.hostEl);

    if (this.manager.getSettings().autoFitGraphViewport) {
      this.initFitTimer = window.setTimeout(() => {
        this.initFitTimer = null;
        if (!this.destroyed) this.fitGraphToViewport(false);
      }, 420);
    }

    this.wakeLoop();
  }

  private applySoftLinksClass(): void {
    const settings = this.manager.getSettings();
    const activeCount = this.manager.getActiveSessions().size;
    this.hostEl.toggleClass("t1p-soft-links", Boolean(settings.softGraphLinks));
    this.hostEl.toggleClass("t1p-links-busy", Boolean(settings.softGraphLinks) && activeCount > 0);
    this.hostEl.toggleClass("t1p-zen-mode", this.manager.isPresentationMode());
  }

  public closeAllChrome(): void {
    this.dock.closeAllChrome();
    this.hideInteractivePopovers();
    if (this.repairModeOpen) this.closeRepairPanel();
  }

  public dismissOpenPopover(): boolean {
    return this.dock.dismissOpenPopover();
  }

  public setActiveEditorNode(nodePath: string | null): void {
    this.codexJellyfish.setActiveEditorNode(nodePath);
    this.wakeLoop();
  }

  private getScaledNodeHitRadius(): number {
    const graphScale = this.readGraphScale();
    return Math.max(10, Math.min(26, 18 * Math.sqrt(Math.max(0.25, graphScale))));
  }

  private findNearestNodeAt(x: number, y: number, maxRadius?: number): string | null {
    const coords = this.lastCoords.size > 0 ? this.lastCoords : readNativeNodeCoords(this.leaf, this.hostEl).coords;
    let bestId: string | null = null;
    let bestDist = maxRadius ?? this.getScaledNodeHitRadius();
    for (const [nodeId, pt] of coords.entries()) {
      const d = Math.hypot(pt.x - x, pt.y - y);
      if (d < bestDist) {
        bestDist = d;
        bestId = nodeId;
      }
    }
    return bestId;
  }

  private summonEyeballToNode(nodeId: string): void {
    const resolved = this.manager.resolveVaultPath(nodeId);
    const label = resolved.split("/").pop()?.replace(/\.md$/i, "") || resolved;
    const F = getFeatureStrings(this.getLang());
    const neighbors = this.manager.getOneHopNeighbors(resolved);
    this.codexJellyfish.summonToNode(resolved, label, F.summonEyeballDetail(label));
    this.summonHighlight = {
      nodeId: resolved,
      neighbors,
      untilMs: Date.now() + 5500,
    };
    this.crossPulse.push("codex", "dispatch", F.pulseSummonEyeball(label), 3000, "send", resolved);
    new Notice(F.summonEyeballNotice(label, neighbors.length), 3600);
    this.wakeLoop();
  }

  private fitEyeballAndTargets(): void {
    try {
      const view = this.leaf.view as { renderer?: NativeGraphRendererLike } | null;
      const renderer = view?.renderer;
      if (!renderer || typeof renderer.panX !== "number" || typeof renderer.panY !== "number") return;
      const nativeCanvas = this.nativeGraphCanvas();
      if (!nativeCanvas || nativeCanvas.clientWidth <= 0) return;
      const pts: ScreenPoint[] = [];
      const brainPt = this.codexJellyfish.getBrainScreenPoint();
      if (brainPt) pts.push(brainPt);
      for (const id of this.codexJellyfish.getActiveNodeIds()) {
        const pt = this.lastCoords.get(id);
        if (pt) pts.push(pt);
      }
      if (pts.length === 0) {
        this.fitGraphToViewport(true);
        return;
      }
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const hostW = this.hostEl.clientWidth || 900;
      const hostH = this.hostEl.clientHeight || 600;
      const dockSide = this.manager.getSettings().dockSide || "right";
      const dockMode = this.dock.getDockMode();
      const reserve = dockMode === "collapsed" ? 0 : dockMode === "mini" ? 64 : 264;
      const targetCx = dockSide === "left" ? (hostW + reserve) * 0.5 : (hostW - reserve) * 0.5;
      const targetCy = hostH * 0.5;
      const curCx = (minX + maxX) * 0.5;
      const curCy = (minY + maxY) * 0.5;
      const bufferRatio = nativeCanvas.width / nativeCanvas.clientWidth;
      const dx = targetCx - curCx;
      const dy = targetCy - curCy;
      renderer.panX += dx * bufferRatio;
      renderer.panY += dy * bufferRatio;
      renderer.changed?.();
      this.codexJellyfish.nudgeScreenOffset(dx, dy);
      this.wakeLoop();
    } catch {
      // safe no-op
    }
  }

  private openDispatchBotPickerMenu(nodeId: string, evt: MouseEvent): void {
    const agents = this.manager.getAgents();
    if (agents.length === 0) return;
    if (agents.length === 1) {
      const bot = agents[0];
      void dispatchNodesToBot(this.manager.getApp(), bot, [nodeId], undefined, this.getLang());
      this.crossPulse.push(bot.id, "dispatch", getFeatureStrings(this.getLang()).pulseDispatch(bot.name), 3000, "send", nodeId);
      this.wakeLoop();
      return;
    }
    const menu = new Menu();
    for (const bot of agents) {
      menu.addItem((item) => {
        item.setTitle(bot.name || bot.id).setIcon("send").onClick(() => {
          void dispatchNodesToBot(this.manager.getApp(), bot, [nodeId], undefined, this.getLang());
          this.crossPulse.push(bot.id, "dispatch", getFeatureStrings(this.getLang()).pulseDispatch(bot.name), 3000, "send", nodeId);
          this.wakeLoop();
        });
      });
    }
    menu.showAtMouseEvent(evt);
  }

  private handleHostDblClick(e: MouseEvent): void {
    if (this.destroyed) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest(`.t1p-dock, .t1p-popover, ${CHROME_EXCLUSION}, .t1p-hover-card, .t1p-codex-replay-bar`)) {
      return;
    }
    const rect = this.hostEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (this.codexJellyfish.hitTest(x, y)) {
      e.preventDefault();
      e.stopPropagation();
      this.hideHoverCard();
      this.showJellyfishInspectPopover(x, y);
    }
  }

  private handleHostContextMenu(e: MouseEvent): void {
    if (this.destroyed) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest(`.t1p-dock, .t1p-popover, ${CHROME_EXCLUSION}, .t1p-hover-card, .t1p-codex-replay-bar`)) {
      return;
    }
    const rect = this.hostEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const F = getFeatureStrings(this.getLang());

    if (this.codexJellyfish.hitTest(x, y)) {
      e.preventDefault();
      e.stopPropagation();
      this.hideHoverCard();
      const menu = new Menu();
      menu.addItem((item) => {
        item.setTitle(F.menuEyeballInspect).setIcon("eye").onClick(() => {
          this.showJellyfishInspectPopover(x, y);
        });
      });
      menu.addItem((item) => {
        item.setTitle(F.menuEyeballReplay).setIcon("history").onClick(() => {
          this.codexJellyfish.startReplay();
          this.syncCodexReplayBar();
          this.wakeLoop();
        });
      });
      menu.addItem((item) => {
        item.setTitle(F.menuEyeballBestFit).setIcon("maximize").onClick(() => {
          this.fitEyeballAndTargets();
        });
      });
      menu.addSeparator();
      menu.addItem((item) => {
        item
          .setTitle(this.eyeballFollowLocked ? F.menuEyeballFollowOff : F.menuEyeballFollowOn)
          .setIcon(this.eyeballFollowLocked ? "unlock" : "lock")
          .onClick(() => this.toggleEyeballFollow());
      });
      menu.showAtMouseEvent(e);
      return;
    }

    const hitNodeId = this.findNearestNodeAt(x, y);
    if (hitNodeId) {
      e.preventDefault();
      e.stopPropagation();
      this.hideHoverCard();
      const menu = new Menu();
      const agents = this.manager.getAgents();
      if (agents.length > 0) {
        for (const bot of agents.slice(0, 6)) {
          menu.addItem((item) => {
            item.setTitle(`${F.menuNodeDispatch}: ${bot.name || bot.id}`).setIcon("send").onClick(() => {
              void dispatchNodesToBot(this.manager.getApp(), bot, [hitNodeId], undefined, this.getLang());
              this.crossPulse.push(bot.id, "dispatch", F.pulseDispatch(bot.name), 3000, "send", hitNodeId);
              this.wakeLoop();
            });
          });
        }
        menu.addSeparator();
      }
      menu.addItem((item) => {
        item.setTitle(F.menuNodeSummonEyeball).setIcon("eye").onClick(() => {
          this.summonEyeballToNode(hitNodeId);
        });
      });
      menu.addItem((item) => {
        item.setTitle(F.menuNodeTrace).setIcon("clock").onClick(() => {
          const entries = this.manager.getNodeTouchHistory(hitNodeId);
          const total = this.manager.getNodeTotalTouchCount(hitNodeId);
          this.dock.showNodeTracePopover(hitNodeId, total, entries, x, y);
        });
      });
      menu.addItem((item) => {
        item.setTitle(F.menuNodeOpen).setIcon("file-text").onClick(() => {
          this.manager.openNoteByPath(hitNodeId);
        });
      });
      menu.showAtMouseEvent(e);
    }
  }

  private handleHostClick(e: MouseEvent): void {
    if (Date.now() < this.v25SuppressClickUntil) {
      this.v25SuppressClickUntil = 0;
      e.stopPropagation();
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target && (target.closest(CHROME_EXCLUSION) || target.closest(".t1p-dock") || target.closest(".t1p-popover") || target.closest(".t1p-bottom") || target.closest(".t1p-hover-card"))) {
      return;
    }

    this.dock.closePopovers();
    this.hideInteractivePopovers();
    const rect = this.hostEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (this.handlePhase2CapsuleClick(x, y)) {
      e.stopPropagation();
      return;
    }

    // 0a. Click on the eyeball opens the inspection overlay (follow lock lives inside it).
    const jellyBrainHit = this.codexJellyfish.hitTest(x, y);
    if (jellyBrainHit) {
      e.stopPropagation();
      this.hideHoverCard();
      this.showJellyfishInspectPopover(x, y);
      void this.v25LoadUndo().then(() => {
        if (!this.destroyed && !this.jellyPopEl.hasClass("is-hidden")) this.showJellyfishInspectPopover(x, y);
      });
      return;
    }

    // 0b. Click on any Jellyfish harvesting tentacle -> Open target note directly (or copy external path)
    const tentacleHit = this.codexJellyfish.hitTestTentacle(x, y);
    if (tentacleHit) {
      e.stopPropagation();
      this.hideHoverCard();
      const resolved = this.manager.resolveVaultPath(tentacleHit.nodeId);
      const file = this.manager.getVaultFileByPath(resolved);
      if (file) {
        this.manager.openNoteByPath(resolved);
      } else {
        void navigator.clipboard?.writeText(tentacleHit.nodeId).catch(() => {});
        new Notice(getFeatureStrings(this.getLang()).copiedTargetPath(tentacleHit.label), 3000);
      }
      return;
    }

    // 0-core. Plan B: click (not drag) on the world-anchored black hole -> toggle the right war-room drawer.
    {
      const down = this.gargantuaDownPt;
      this.gargantuaDownPt = null;
      const moved = down ? Math.hypot(x - down.x, y - down.y) : 0;
      if (moved < 6 && this.gargantuaHitAt(x, y)) {
        e.stopPropagation();
        this.hideHoverCard();
        this.warRoom?.toggle();
        this.wakeLoop();
        return;
      }
    }

    // 0. Alt+Click any graph node -> Reverse Trace Popover
    if (e.altKey) {
      const { coords } = readNativeNodeCoords(this.leaf, this.hostEl);
      let bestId: string | null = null;
      let bestDist = 22;
      for (const [nodeId, pt] of coords.entries()) {
        const d = Math.hypot(pt.x - x, pt.y - y);
        if (d <= bestDist) {
          bestDist = d;
          bestId = nodeId;
        }
      }
      if (bestId) {
        e.preventDefault();
        e.stopPropagation();
        const entries = this.manager.getNodeTouchHistory(bestId);
        const total = this.manager.getNodeTotalTouchCount(bestId);
        this.dock.showNodeTracePopover(bestId, total, entries, x, y);
        return;
      }
    }

    // 1. Missing-link suggestion pill click
    for (const ml of this.renderer.clickableMissingLinks) {
      if (x >= ml.x1 && x <= ml.x2 && y >= ml.y1 && y <= ml.y2) {
        e.stopPropagation();
        this.dock.showMissingLinkPopover(
          ml.candidate,
          ml.cx,
          ml.cy,
          () => {
            void this.manager.appendMissingLink(ml.candidate.fromPath, ml.candidate.toPath);
          },
          () => {
            this.manager.dismissMissingLink(ml.candidate.key);
          }
        );
        return;
      }
    }

    // 2. Active title pill click (Ctrl/Cmd+Click opens note, Click pans to note)
    for (const pill of this.renderer.clickablePills) {
      if (x >= pill.x1 && x <= pill.x2 && y >= pill.y1 && y <= pill.y2) {
        e.stopPropagation();
        if (e.ctrlKey || e.metaKey) {
          this.manager.openNoteByPath(pill.nodeId);
        } else {
          this.panToNote(pill.nodeId);
        }
        return;
      }
    }

    // 3. Offscreen radar arrow click -> fly to note
    for (const rad of this.renderer.clickableRadars) {
      if (x >= rad.x1 && x <= rad.x2 && y >= rad.y1 && y <= rad.y2) {
        e.stopPropagation();
        this.panToNote(rad.nodeId);
        return;
      }
    }
  }

  public resizeCanvas(): void {
    const w = Math.max(1, this.hostEl.clientWidth);
    const h = Math.max(1, this.hostEl.clientHeight);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === this.lastCanvasWidth && h === this.lastCanvasHeight && dpr === this.lastDpr) return;
    this.lastCanvasWidth = w;
    this.lastCanvasHeight = h;
    this.lastDpr = dpr;
    this.canvasEl.width = Math.round(w * dpr);
    this.canvasEl.height = Math.round(h * dpr);
    this.canvasEl.style.width = `${w}px`;
    this.canvasEl.style.height = `${h}px`;
    if (this.ctx) this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.gargantuaCanvasEl.width = Math.round(w * dpr);
    this.gargantuaCanvasEl.height = Math.round(h * dpr);
    this.gargantuaCanvasEl.style.width = `${w}px`;
    this.gargantuaCanvasEl.style.height = `${h}px`;
    if (this.gargantuaCtx) this.gargantuaCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.veilCanvasEl.width = Math.round(w * dpr);
    this.veilCanvasEl.height = Math.round(h * dpr);
    this.veilCanvasEl.style.width = `${w}px`;
    this.veilCanvasEl.style.height = `${h}px`;
    if (this.veilCtx) this.veilCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private galaxyFitted = false;

  public fitGraphToViewport(rebalanceNodes: boolean): boolean {
    if (this.destroyed) return false;
    this.lastFitW = this.hostEl.clientWidth;
    this.lastFitH = this.hostEl.clientHeight;
    const galaxyRadius = this.nodeFloat.galaxy.outerRadius();
    if (rebalanceNodes && !galaxyRadius) this.nodeFloat.restoreBase(this.leaf);
    const ok = applyTribalPackingAndFit(
      this.leaf,
      this.hostEl,
      this.manager.getSettings().dockSide || "right",
      this.dock.getDockMode(),
      rebalanceNodes && !galaxyRadius,
      galaxyRadius
    );
    if (ok) this.wakeLoop();
    return ok;
  }

  public panToNote(rawPath: string): void {
    const resolved = this.manager.resolveVaultPath(rawPath);
    const ok = panToNode(
      this.leaf,
      this.hostEl,
      this.manager.getSettings().dockSide || "right",
      this.dock.getDockMode(),
      resolved
    );
    if (ok) this.wakeLoop();
  }

  public syncPhysics(physics: Partial<GraphPhysicsOptions>): void {
    syncLiveEnginePhysics(this.leaf, physics);
    this.wakeLoop();
  }

  public expandDock(): void {
    this.dock.setDockMode("full", false);
  }

  private v25SeenArcs = new WeakSet<object>();

  /** Feed new dispatch arcs into the PCB traces and expand their endpoints before geometry is read. */
  private syncHandoffTraces(perfNow: number): void {
    const tracker = this.manager.phase2;
    if (tracker && effectiveFlags(this.manager.getSettings()).dispatchArcs) {
      for (const arc of tracker.activeArcs()) {
        if (this.v25SeenArcs.has(arc)) continue;
        this.v25SeenArcs.add(arc);
        const ag = this.manager.getAgents().find((x) => x.id === arc.from);
        const color = ag?.color || "#0284c7";
        this.renderer.addDispatchTrace(arc.from, arc.to, color, ag?.accentRgb || hexToRgbString(color));
      }
    }
    this.dock.setLayoutHold(this.renderer.shouldHoldAvatarLayout(perfNow));
    this.dock.setHandoffBots(this.renderer.getHandoffEndpoints(perfNow));
  }

  public addHandoffArc(
    fromBotId: string,
    toBotId: string,
    color: string,
    rgb: string,
    isTest: boolean
  ): void {
    this.renderer.addHandoffArc(fromBotId, toBotId, color, rgb, isTest);
    // Hold the avatar order before the same event re-sorts the dock.
    this.syncHandoffTraces(this.frozenPerfNow ?? performance.now());
    this.wakeLoop();
  }

  public clearTestVisuals(): void {
    this.renderer.clearTestVisuals();
    this.wakeLoop();
  }

  public syncDomState(): void {
    if (this.destroyed) return;
    this.applySoftLinksClass();
    this.dock.syncDomState();
    this.syncV24Chrome();
    if (this.repairModeOpen && this.repairReport && !this.isRepairScanning && this.healthViewSig !== this.currentHealthSig()) {
      this.renderRepairPanel();
    }
    this.wakeLoop();
  }

  public updateLiveTimersInPlace(): void {
    if (this.destroyed) return;
    this.dock.updateLiveTimersInPlace();
  }

  public triggerNativeRendererRedraw(): void {
    try {
      const view = this.leaf.view as unknown as { renderer?: NativeGraphRendererLike };
      view?.renderer?.changed?.();
    } catch {
      // ignore
    }
    this.wakeLoop();
  }

  public getDiagnostics(): { nativeNodesCount: number; coordTier: string } {
    return {
      nativeNodesCount: this.lastNativeNodeCount,
      coordTier: this.lastCoordTier,
    };
  }

  public wakeLoop(): void {
    if (this.destroyed || this.rafId !== null) return;
    const tick = (perfNow: number) => {
      this.rafId = null;
      if (this.destroyed) return;
      const keepGoing = this.renderFrame(perfNow);
      if (keepGoing) {
        this.rafId = window.requestAnimationFrame(tick);
      }
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private resolveTargetNodeIds(session: BotSession, coords: Map<string, ScreenPoint>): string[] {
    if (coords.size === 0) return [];
    const allIds = Array.from(coords.keys());
    const matched: string[] = [];
    const seen = new Set<string>();

    const queries = [...session.targetQueries];
    const fallbackByMeta = this.manager.resolvePathsViaMetadataCache(
      session.recordId,
      session.aliases
    );
    for (const p of fallbackByMeta) {
      if (!queries.includes(p)) queries.push(p);
    }

    for (const raw of queries) {
      const q = raw.trim().replace(/\\/g, "/");
      if (!q) continue;
      let hit: string | undefined;
      if (coords.has(q)) {
        hit = q;
      } else if (coords.has(`${q}.md`)) {
        hit = `${q}.md`;
      } else {
        const lower = q.toLowerCase();
        const baseLower = basenameOf(q).toLowerCase();
        hit =
          allIds.find((id) => id.toLowerCase() === lower) ||
          allIds.find((id) => basenameOf(id).toLowerCase() === baseLower) ||
          allIds.find((id) => id.toLowerCase().includes(baseLower));
      }
      if (hit && !seen.has(hit)) {
        seen.add(hit);
        matched.push(hit);
      }
    }
    return matched;
  }

  private renderHarvestedNodeLabels(
    ctx: CanvasRenderingContext2D,
    coords: Map<string, ScreenPoint>,
    allActiveIds: Set<string>,
    codexIds: Set<string>,
    primaryIds: Set<string>,
    eyeballPt: ScreenPoint | null,
    graphScale: number,
    nowMs: number,
    isDarkTheme: boolean,
    showLabels: boolean
  ): boolean {
    if (!showLabels) {
      this.harvestLabelFade.clear();
      this.labelPillBoxes = [];
      return false;
    }
    const FADE_MS = 420;
    const MAX_LABELS = 12;

    for (const id of allActiveIds) {
      const isPrimary = primaryIds.has(id);
      const color = codexIds.has(id) ? "#00d2ff" : isPrimary ? "#38bdf8" : "#10b981";
      this.harvestLabelFade.set(id, { lastActiveMs: nowMs, color, isPrimary });
    }

    // Build duplicate basename set across Vault markdown files for same-name disambiguation
    const baseCounts = new Map<string, number>();
    for (const mf of this.manager.getApp().vault.getMarkdownFiles()) {
      const b = mf.basename.toLowerCase();
      baseCounts.set(b, (baseCounts.get(b) || 0) + 1);
    }

    const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const eyeSafeR = eyeballPt
      ? Math.max(46, 56 * Math.min(1.8, Math.max(0.55, graphScale)))
      : 0;
    if (eyeballPt) {
      placed.push({
        x1: eyeballPt.x - eyeSafeR,
        y1: eyeballPt.y - eyeSafeR,
        x2: eyeballPt.x + eyeSafeR,
        y2: eyeballPt.y + eyeSafeR,
      });
    }

    // Reserve sidebar dock safe margin according to dockSide and expanded/mini mode
    const settings = this.manager.getSettings();
    const dockSide = settings.dockSide || "right";
    const dockReserve = 96;
    const minLeftX = Math.max(12, dockSide === "left" ? dockReserve + 10 : 12);
    const maxRightX = Math.min(this.lastCanvasWidth - 12, dockSide === "right" ? this.lastCanvasWidth - dockReserve - 10 : this.lastCanvasWidth - 12);

    // Collect valid entries and apply high-density soft cap (12), prioritizing primary > active > fading
    const activeList: Array<{ id: string; entry: { lastActiveMs: number; color: string; isPrimary?: boolean }; elapsed: number }> = [];
    for (const [id, entry] of Array.from(this.harvestLabelFade.entries())) {
      const elapsed = nowMs - entry.lastActiveMs;
      if (elapsed > FADE_MS) {
        this.harvestLabelFade.delete(id);
        continue;
      }
      if (!coords.has(id)) continue;
      activeList.push({ id, entry, elapsed });
    }
    activeList.sort((a, b) => {
      const aPri = a.entry.isPrimary ? 2 : a.elapsed <= 0 ? 1 : 0;
      const bPri = b.entry.isPrimary ? 2 : b.elapsed <= 0 ? 1 : 0;
      if (bPri !== aPri) return bPri - aPri;
      return a.elapsed - b.elapsed;
    });
    const visibleList = activeList.slice(0, MAX_LABELS);

    let stillFading = false;
    ctx.save();
    ctx.font = "600 11px var(--font-interface, sans-serif)";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    for (const { id, entry, elapsed } of visibleList) {
      const pt = coords.get(id)!;
      const alpha = elapsed <= 0 ? 1 : Math.max(0, 1 - elapsed / FADE_MS);
      if (elapsed > 0) stillFading = true;

      const rawBase = basenameOf(id).replace(/\.md$/i, "");
      let displayName = rawBase;
      if ((baseCounts.get(rawBase.toLowerCase()) || 0) > 1) {
        const parts = id.replace(/\\/g, "/").split("/");
        const parentDir = parts.length >= 2 ? parts[parts.length - 2] : "";
        if (parentDir) displayName = `${parentDir}/${rawBase}`;
      }
      const text = displayName.length > 22 ? `${displayName.slice(0, 21)}…` : displayName;
      if (!text) continue;

      const tw = ctx.measureText(text).width;
      const pw = tw + 22;
      const ph = 20;
      const clampX = (x: number) => Math.max(minLeftX, Math.min(Math.max(minLeftX, maxRightX - pw), x));
      const clampY = (y: number) => Math.max(28, Math.min(Math.max(28, this.lastCanvasHeight - 32 - ph), y));
      const preferLeft = eyeballPt ? pt.x < eyeballPt.x : false;
      const candidates: Array<{ x: number; y: number }> = [
        { x: pt.x - pw * 0.5, y: pt.y - 24 - ph * 0.5 },
        { x: pt.x - pw * 0.5, y: pt.y - 46 - ph * 0.5 },
        { x: preferLeft ? pt.x - pw - 14 : pt.x + 14, y: pt.y - ph * 0.5 },
        { x: pt.x - pw * 0.5, y: pt.y + 18 },
        { x: pt.x - pw * 0.5, y: pt.y - 68 - ph * 0.5 },
      ];

      let px = clampX(candidates[0].x);
      let py = clampY(candidates[0].y);
      let foundClean = false;
      for (const c of candidates) {
        const cx = clampX(c.x);
        const cy = clampY(c.y);
        const collides = placed.some(
          (b) => !(cx + pw < b.x1 - 4 || cx > b.x2 + 4 || cy + ph < b.y1 - 3 || cy > b.y2 + 3)
        );
        if (!collides) {
          px = cx;
          py = cy;
          foundClean = true;
          break;
        }
      }

      // Outward push fallback: if all 5 candidates collide, push along normalize(pt - eyeballPt) clear of eyeball
      if (!foundClean && eyeballPt) {
        const vx = pt.x - eyeballPt.x;
        const vy = pt.y - eyeballPt.y;
        const vLen = Math.hypot(vx, vy) || 1;
        const ux = vx / vLen;
        const uy = vy / vLen;
        const pushDist = eyeSafeR + 12 + Math.max(pw * 0.35, ph * 0.6);
        px = clampX(eyeballPt.x + ux * pushDist - pw * 0.5);
        py = clampY(eyeballPt.y + uy * pushDist - ph * 0.5);
      }

      placed.push({ x1: px, y1: py, x2: px + pw, y2: py + ph });

      ctx.globalAlpha = alpha;
      ctx.fillStyle = isDarkTheme ? "rgba(9, 15, 24, 0.86)" : "rgba(255, 255, 255, 0.94)";
      ctx.strokeStyle = isDarkTheme
        ? "rgba(160, 215, 235, 0.24)"
        : entry.isPrimary ? "rgba(15, 23, 42, 0.52)" : "rgba(51, 65, 85, 0.34)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(px, py, pw, ph, ph * 0.5);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.fillStyle = entry.color;
      ctx.arc(px + 9, py + ph * 0.5, 3.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isDarkTheme ? "#f1f5f9" : "#0f172a";
      ctx.fillText(text, px + 16, py + ph * 0.5 + 0.5);
    }

    ctx.restore();
    // Publish placed label boxes (incl. eyeball safe zone) so handoff/dispatch capsules avoid them.
    this.labelPillBoxes = placed.map((b) => ({ ...b }));
    return stillFading;
  }

  private screenToGraphWorld(pt: ScreenPoint): ScreenPoint | null {
    try {
      const renderer = (
        this.leaf.view as unknown as {
          renderer?: { panX?: number; panY?: number; scale?: number };
        }
      )?.renderer;
      if (!this.frameCanvasMetrics) this.captureFrameCanvasMetrics();
      const m = this.frameCanvasMetrics;
      if (
        !renderer ||
        !m ||
        typeof renderer.panX !== "number" ||
        typeof renderer.panY !== "number" ||
        typeof renderer.scale !== "number" ||
        renderer.scale === 0
      ) {
        return null;
      }
      return {
        x: ((pt.x - m.offsetX) * m.bufferRatio - renderer.panX) / renderer.scale,
        y: ((pt.y - m.offsetY) * m.bufferRatio - renderer.panY) / renderer.scale,
      };
    } catch {
      return null;
    }
  }

  private graphWorldToScreen(pt: ScreenPoint): ScreenPoint | null {
    try {
      const renderer = (
        this.leaf.view as unknown as {
          renderer?: { panX?: number; panY?: number; scale?: number };
        }
      )?.renderer;
      if (!this.frameCanvasMetrics) this.captureFrameCanvasMetrics();
      const m = this.frameCanvasMetrics;
      if (
        !renderer ||
        !m ||
        typeof renderer.panX !== "number" ||
        typeof renderer.panY !== "number" ||
        typeof renderer.scale !== "number"
      ) {
        return null;
      }
      return {
        x: m.offsetX + (pt.x * renderer.scale + renderer.panX) * m.invRatio,
        y: m.offsetY + (pt.y * renderer.scale + renderer.panY) * m.invRatio,
      };
    } catch {
      return null;
    }
  }

  private readGraphScale(): number {
    try {
      const renderer = (
        this.leaf.view as unknown as {
          renderer?: {
            scale?: number;
            hanger?: { scale?: { x?: number; y?: number } };
            px?: { renderer?: { resolution?: number } };
            nodes?: Array<{ id?: string; x?: number; y?: number }>;
          };
        }
      )?.renderer;
      if (!renderer) return 1;

      const nativeCanvas = this.nativeGraphCanvas();
      const bufferRatio =
        nativeCanvas && nativeCanvas.clientWidth > 0
          ? nativeCanvas.width / nativeCanvas.clientWidth
          : 1;
      const resolution = renderer.px?.renderer?.resolution || 1;
      const pixiToCss = bufferRatio > 0 ? resolution / bufferRatio : 1;

      // Primary: live PixiJS container scale (tracks smooth wheel/pinch zoom every frame)
      const hangerScale = renderer.hanger?.scale?.x;
      if (typeof hangerScale === "number" && Number.isFinite(hangerScale) && hangerScale > 0) {
        return hangerScale * pixiToCss;
      }

      // Secondary: Obsidian renderer.scale normalized to CSS pixels
      if (typeof renderer.scale === "number" && Number.isFinite(renderer.scale) && renderer.scale > 0) {
        return renderer.scale / (bufferRatio > 0 ? bufferRatio : 1);
      }

      // Fallback: direct geometric screen/world distance ratio from two live nodes
      if (Array.isArray(renderer.nodes) && renderer.nodes.length >= 2 && this.lastCoords.size >= 2) {
        let first: { wx: number; wy: number; sx: number; sy: number } | null = null;
        for (const n of renderer.nodes) {
          if (!n || typeof n.id !== "string" || typeof n.x !== "number" || typeof n.y !== "number") continue;
          const sp = this.lastCoords.get(n.id);
          if (!sp) continue;
          if (!first) {
            first = { wx: n.x, wy: n.y, sx: sp.x, sy: sp.y };
          } else {
            const wd = Math.hypot(n.x - first.wx, n.y - first.wy);
            if (wd > 20) {
              const sd = Math.hypot(sp.x - first.sx, sp.y - first.sy);
              const ratio = sd / wd;
              if (Number.isFinite(ratio) && ratio > 0) return ratio;
            }
          }
        }
      }
    } catch {
      // ignore
    }
    return 1;
  }

  private stepEyeballCameraFollow(perfNow: number): boolean {
    if (!this.eyeballFollowLocked) return false;
    const brainPt = this.codexJellyfish.getBrainScreenPoint();
    if (!brainPt) return false;

    const dt = this.eyeballFollowLastPerf > 0
      ? Math.max(0.001, Math.min(0.05, (perfNow - this.eyeballFollowLastPerf) / 1000))
      : 0.016;
    this.eyeballFollowLastPerf = perfNow;

    try {
      const view = this.leaf.view as unknown as {
        renderer?: { panX?: number; panY?: number; changed?: () => void };
      };
      const renderer = view?.renderer;
      if (!renderer || typeof renderer.panX !== "number" || typeof renderer.panY !== "number") {
        return false;
      }
      const nativeCanvas = this.nativeGraphCanvas();
      if (!nativeCanvas || nativeCanvas.clientWidth <= 0) return false;

      const bufferRatio = nativeCanvas.width / nativeCanvas.clientWidth;
      const hostW = this.hostEl.clientWidth;
      const hostH = this.hostEl.clientHeight;
      const dockSide = this.manager.getSettings().dockSide || "right";
      const dockMode = this.dock.getDockMode();
      const reserve = dockMode === "collapsed" ? 0 : dockMode === "mini" ? 64 : 264;
      const cx = dockSide === "left" ? (hostW + reserve) * 0.5 : (hostW - reserve) * 0.5;
      const cy = hostH * 0.5;

      const step = stepElasticCameraFollow(
        cx - brainPt.x,
        cy - brainPt.y,
        this.eyeballFollowVelX,
        this.eyeballFollowVelY,
        dt
      );
      this.eyeballFollowVelX = step.vx;
      this.eyeballFollowVelY = step.vy;

      if (Math.abs(step.dx) > 0.01 || Math.abs(step.dy) > 0.01) {
        renderer.panX += step.dx * bufferRatio;
        renderer.panY += step.dy * bufferRatio;
        renderer.changed?.();
        this.codexJellyfish.nudgeScreenOffset(step.dx, step.dy);
      }
      return step.moving;
    } catch {
      return false;
    }
  }

  private readNativeLinks(): Array<[string, string]> {
    const out: Array<[string, string]> = [];
    try {
      const renderer = (this.leaf.view as unknown as { renderer?: NativeGraphRendererLike })?.renderer;
      const links = renderer?.links;
      if (!Array.isArray(links)) return out;
      for (let i = 0; i < links.length; i++) {
        const lk = links[i];
        const src = typeof lk.source === "string" ? lk.source : lk.source?.id;
        const dst = typeof lk.target === "string" ? lk.target : lk.target?.id;
        if (src && dst) out.push([src, dst]);
      }
    } catch {
      // ignore
    }
    return out;
  }

  private renderFrame(perfNow: number): boolean {
    if (!this.ctx) return false;
    this.resizeCanvas();
    this.captureFrameCanvasMetrics();

    const frozen = this.manager.isFrozen();
    if (frozen) {
      if (this.frozenPerfNow === null) this.frozenPerfNow = perfNow;
    } else {
      this.frozenPerfNow = null;
    }
    const effPerf = this.frozenPerfNow ?? perfNow;

    const fieldWidth = this.gargantua.baseWidth(this.lastCanvasWidth, this.lastCanvasHeight);
    if (fieldWidth !== this.gargantuaFieldWidth) {
      this.gargantuaFieldWidth = fieldWidth;
      const field = makeCoreField(fieldWidth);
      this.nodeFloat.setRepulsion((x, y, seed) => coreRepulsionOffset(field, x, y, seed));
      this.nodeFloat.setGalaxy(true, field.rx);
      (this.leaf.view as unknown as { renderer?: NativeGraphRendererLike })?.renderer?.changed?.();
    }
    const nodeFloating = this.nodeFloat.step(this.leaf, effPerf, frozen);
    if (!this.galaxyFitted && this.nodeFloat.galaxy.outerRadius() > 0) {
      this.galaxyFitted = true;
      if (this.manager.getSettings().autoFitGraphViewport) this.fitGraphToViewport(false);
    }
    const { coords, count, tier } = readNativeNodeCoords(this.leaf, this.hostEl);
    this.lastCoords = coords;
    this.lastNativeNodeCount = count;
    this.lastCoordTier = tier;

    const settings = this.manager.getSettings();
    const isDarkTheme = this.detectDarkTheme();
    this.hostEl.classList.toggle("t1p-bg-dark", isDarkTheme);
    // One scale read per frame: follow-pan only changes pan, never zoom.
    const frameGraphScale = this.readGraphScale();

    this.v25Budget.reset();
    this.syncHandoffTraces(effPerf);
    this.v25Radii = this.readNodeRadii();
    const hasMotion = this.renderer.render(this.ctx, {
      beamBudget: this.v25Budget,
      perfNow: effPerf,
      nowMs: Date.now(),
      isDarkTheme,
      width: this.lastCanvasWidth,
      height: this.lastCanvasHeight,
      settings,
      sessions: this.manager.getActiveSessions(),
      coords,
      spotlightBotId: this.manager.getSpotlightBotId(),
      repairModeOpen: this.repairModeOpen,
      heatMap: settings.showHeatmap ? this.getHealthOverlays().heat : EMPTY_HEAT_MAP,
      orphanIds: settings.showOrphans ? this.getHealthOverlays().orphans : EMPTY_ORPHAN_IDS,
      missingLinks: settings.showMissingLinks ? this.getHealthOverlays().missing.candidates : EMPTY_MISSING_LINKS,
      missingNodes: settings.showMissingLinks ? this.getHealthOverlays().missing.brokenNodes : undefined,
      nodeRadii: this.v25Radii,
      resolveTargetNodeIds: (s, c) => this.resolveTargetNodeIds(s, c),
      getBotAnchorPoint: (id) => this.dock.getBotAnchorPoint(id),
      getBotHandoffAnchorPoint: (id) => this.dock.getBotHandoffAnchorPoint(id),
      getOneHopNeighbors: (p) => this.manager.getOneHopNeighbors(p),
      veilCtx: this.veilCtx,
      getNodeTelemetry: (nodeId) => this.manager.getNodeTelemetry(nodeId),
      humanFocusNodeId: this.manager.getHumanFocusPath(),
      graphScale: frameGraphScale,
      conflictLabel: getFeatureStrings(this.getLang()).conflictShieldTitle,
      codexScreenPt: this.codexJellyfish.getBrainScreenPoint(),
      codexEyeR: this.codexJellyfish.getEyeballScreenRadius() || EYEBALL_RADIUS,
      codexWriteNodeIds: this.codexJellyfish.getActiveWriteNodeIds(),
      nativeLinks: isDarkTheme ? this.readNativeLinks() : undefined,
    });
    this.drawGargantuaUnderlay(isDarkTheme, effPerf, frozen);
    const hasCoreMarks = this.renderV25CoreMarks(this.ctx, coords, effPerf, isDarkTheme);

    const followId = settings.followBotId;
    if (followId) {
      const fs = this.manager.getActiveSessions().get(followId);
      const fNote = fs?.outputPath || fs?.inputPath || fs?.targetQueries?.[0];
      if (fNote && fNote !== this.lastFollowNote) {
        this.lastFollowNote = fNote;
        this.panToNote(fNote);
      }
    }

    const nowMs = Date.now();
    const graphScale = frameGraphScale;
    const spotlightId = this.manager.getSpotlightBotId();

    // Phase 1: Advance eyeball physics & coordinates BEFORE labels & blood-droplet pulses (zero 1-frame lag)
    this.codexJellyfish.setLanguage(settings.language);
    this.codexJellyfish.setKeepOutZones(this.screenGalaxyZones(coords, graphScale));
    {
      const l2Live = this.v25L2 && Date.now() < this.v25L2.until ? this.v25L2.path : null;
      const dragPt = this.dragNodeId && this.dragDropEyeball ? coords.get(this.dragNodeId) ?? null : null;
      this.codexJellyfish.setEyeContext(l2Live, dragPt);
    }
    const hasJellyStep = this.codexJellyfish.step({
      perfNow: effPerf,
      nowMs,
      isDarkTheme,
      width: this.lastCanvasWidth,
      height: this.lastCanvasHeight,
      coords,
      graphScale,
    });

    const activeLinkedIds = this.renderer.getActiveLinkedNodeIds(spotlightId);
    const codexIds = this.codexJellyfish.getActiveNodeIds();
    for (const jId of codexIds) {
      activeLinkedIds.add(jId);
    }
    for (const epId of this.crossPulse.getActiveEndpointNodeIds()) {
      activeLinkedIds.add(epId);
    }
    const hasHarvestLabels = this.renderHarvestedNodeLabels(
      this.ctx,
      coords,
      activeLinkedIds,
      new Set(codexIds),
      this.renderer.getPrimaryLabeledNodeIds(spotlightId),
      this.codexJellyfish.getBrainScreenPoint(),
      graphScale,
      nowMs,
      isDarkTheme,
      settings.showNodeLabelsOnActive !== false
    );
    const hasRepairOverlay = this.renderRepairOverlayRings(this.ctx, coords, perfNow, isDarkTheme);
    if (this.ambientHealthDirty && Date.now() - this.ambientHealthScannedAt > 4000) {
      void this.refreshAmbientHealth(false);
    }
    const hasHealthMarkers = this.renderAmbientHealthMarkers(this.ctx, coords, isDarkTheme, effPerf);
    const hasPhase1 = this.renderPhase1Markers(this.ctx, coords, effPerf);
    this.renderPhase4InsightMarkers(this.ctx, coords);
    const hasPhase2 = this.renderPhase2Visuals(this.ctx, coords, perfNow);
    const hasIdlePatrol = this.stepIdlePatrol(this.ctx, coords, effPerf, nowMs, isDarkTheme);
    this.drawEyeballPatrolBeams(this.ctx, coords, effPerf);
    // Cross-engine map-fixed blood-droplet paths render BELOW the eyeball so nothing ever covers the eyeball
    const codexSnap = this.codexJellyfish.isVisible()
      ? this.codexJellyfish.getInspectSnapshot()
      : null;
    const planDiff = computePlanVsActual(
      this.manager.getActiveSessions(),
      codexSnap,
      (raw) => this.manager.resolveVaultPath(raw),
      settings.language
    );
    this.lastPlanDiff = planDiff;
    const hasCross = this.crossPulse.render(this.ctx, {
      takeBeam: () => this.v25Budget.take(),
      nowMs,
      perfNow: effPerf,
      isDarkTheme,
      brainPt: this.codexJellyfish.getPupilScreenPoint(),
      eyeR: this.codexJellyfish.getEyeballScreenRadius() || EYEBALL_RADIUS,
      onDropletFlow: (send, receive, activeRgb) => this.codexJellyfish.noteBloodDropletFlow(send, receive, nowMs, activeRgb),
      getBotAnchorPoint: (id) => this.dock.getBotAnchorPoint(id),
      getBotTargetNodeId: (id) => {
        const s = this.manager.getActiveSessions().get(id);
        if (!s) return null;
        const ids = this.resolveTargetNodeIds(s, coords);
        return ids[0] || null;
      },
      codexNodeIds: this.codexJellyfish.getActiveNodeIds(),
      screenToWorld: (pt) => this.screenToGraphWorld(pt),
      worldToScreen: (pt) => this.graphWorldToScreen(pt),
      graphScale,
      collisions: planDiff?.collisions || [],
      coords,
      spotlightBotId: this.manager.getSpotlightBotId(),
      repairModeOpen: this.repairModeOpen,
      avoidBoxes: this.labelPillBoxes,
    });

    const hasRelaySparks = this.manager.renderRelaySparks(this.ctx, coords, effPerf, nowMs, isDarkTheme);
    const hasPhysicalFeedback = this.manager.renderPhysicalFeedback(this.ctx, coords, effPerf, nowMs, isDarkTheme);

    // Phase 2: Paint eyeball STRICTLY TOPMOST above all map elements & blood-droplet paths
    this.codexJellyfish.takeBeam = null;
    const hasHealBeam = this.renderV25HealBeam(this.ctx, coords, nowMs, isDarkTheme);
    const hasJellyfish = hasJellyStep ? this.codexJellyfish.draw(this.ctx) : false;
    const hasEyeMarks = this.renderV25EyeMarks(this.ctx, coords, nowMs, isDarkTheme);
    const followMoving = this.stepEyeballCameraFollow(effPerf);

    // Idle avatar hover -> faint dashed recent footprint lines
    let hasIdleFootprint = false;
    const hoveredBotId = this.manager.getHoveredBotId();
    if (hoveredBotId && !this.manager.getActiveSessions().has(hoveredBotId)) {
      const bPt = this.dock.getBotAnchorPoint(hoveredBotId);
      const recentNodes = this.manager.getRecentNodesForBot(hoveredBotId, 6);
      const agent = this.manager.getAgents().find((a) => a.id === hoveredBotId);
      const fpColor = agent?.color || "#38bdf8";
      if (bPt && recentNodes.length > 0) {
        this.ctx.save();
        this.ctx.strokeStyle = fpColor;
        this.ctx.fillStyle = fpColor;
        this.ctx.lineWidth = 1.25;
        this.ctx.setLineDash([4, 5]);
        this.ctx.lineDashOffset = this.v25Budget.take() ? -(effPerf * 0.018) : 0;
        for (const nid of recentNodes) {
          const nPt = coords.get(nid);
          if (!nPt) continue;
          this.ctx.globalAlpha = isDarkTheme ? 0.36 : 0.32;
          this.ctx.beginPath();
          this.ctx.moveTo(bPt.x, bPt.y);
          this.ctx.lineTo(nPt.x, nPt.y);
          this.ctx.stroke();
          this.ctx.globalAlpha = isDarkTheme ? 0.58 : 0.50;
          this.ctx.beginPath();
          this.ctx.arc(nPt.x, nPt.y, this.v25BodyR(nid) + 3, 0, Math.PI * 2);
          this.ctx.stroke();
          hasIdleFootprint = true;
        }
        this.ctx.restore();
      }
    }

    // Summoned eyeball 1-hop neighbor highlight ring & arcs
    let hasSummonHighlight = false;
    if (this.summonHighlight) {
      if (nowMs >= this.summonHighlight.untilMs) {
        this.summonHighlight = null;
      } else {
        const srcPt = coords.get(this.summonHighlight.nodeId);
        if (srcPt) {
          const remain = Math.min(1, (this.summonHighlight.untilMs - nowMs) / 900);
          this.ctx.save();
          this.ctx.strokeStyle = "#10b981";
          this.ctx.lineWidth = 1.6;
          this.ctx.setLineDash([4, 4]);
          this.ctx.lineDashOffset = this.v25Budget.take() ? -(effPerf * 0.03) : 0;
          for (const nb of this.summonHighlight.neighbors) {
            const nbPt = coords.get(nb);
            if (!nbPt) continue;
            // Section 18: no extra summon lines after the drop.
            this.ctx.globalAlpha = 0.78 * remain;
            this.ctx.beginPath();
            this.ctx.arc(nbPt.x, nbPt.y, this.v25BodyR(nb) + 3, 0, Math.PI * 2);
            this.ctx.stroke();
          }
          this.ctx.restore();
          hasSummonHighlight = true;
        }
      }
    }

    // Live Shift+drag magnetic dispatch guide beam (starts immediately on drag; snaps to Bot avatar or Codex eyeball)
    let hasDragGuide = false;
    if (this.dragNodeId && this.dragCursorPt) {
      const nPt = coords.get(this.dragNodeId);
      const brainSnap = this.dragDropEyeball ? this.codexJellyfish.getBrainScreenPoint() : null;
      const botSnap = this.dragDropBotId ? this.dock.getBotAnchorPoint(this.dragDropBotId) : null;
      const core = this.dragDropCore ? this.gargantuaScreen : null;
      const endPt = brainSnap || botSnap || (core ? { x: core.sx, y: core.sy } : this.dragCursorPt);
      if (nPt && endPt) {
        const F = getFeatureStrings(this.getLang());
        const lockedColor = this.dragDropEyeball ? "#22d3a8" : this.dragDropBotId ? "#34e5b8" : "#34e5b8";
        const targetBot = this.dragDropBotId ? this.manager.getAgents().find((a) => a.id === this.dragDropBotId) : null;
        const hintText = core
          ? getV24Strings(this.v24Lang()).dragSnooze
          : this.dragDropEyeball
          ? F.dragHintEyeball
          : targetBot
            ? F.dragHintBot(targetBot.name)
            : F.dragHintShiftGuide;
        this.ctx.save();
        const eyeR = this.codexJellyfish.getEyeballScreenRadius() || EYEBALL_RADIUS;
        const ends = brainSnap ? trimEnds(brainSnap, nPt, eyeR * 0.8, this.v25BodyR(this.dragNodeId) + 2) : null;
        if (ends) {
          // Section 18: dragging a node toward the eyeball draws no line; the eyeball itself reacts.
        } else {
          this.ctx.beginPath();
          this.ctx.moveTo(nPt.x, nPt.y);
          this.ctx.lineTo(endPt.x, endPt.y);
          this.ctx.strokeStyle = isDarkTheme ? "#34e5b8" : (this.dragDropBotId ? "#0284c7" : "#059669");
          this.ctx.lineWidth = this.dragDropBotId || this.dragDropEyeball ? 1.8 : 1.5;
          this.ctx.setLineDash([5, 5]);
          this.ctx.lineDashOffset = -(effPerf * 0.045);
          this.ctx.stroke();
          this.ctx.setLineDash([]);
        }
        const ghostR = this.dragDropBotId || this.dragDropEyeball ? 8 : 5.5;
        this.ctx.beginPath();
        this.ctx.fillStyle = isDarkTheme ? "rgba(52, 229, 184, 0.92)" : "rgba(5, 150, 105, 0.90)";
        this.ctx.arc(endPt.x, endPt.y, ghostR * 0.55, 0, Math.PI * 2);
        this.ctx.fill();
        this.ctx.beginPath();
        this.ctx.strokeStyle = isDarkTheme ? "rgba(52, 229, 184, 0.78)" : "rgba(5, 150, 105, 0.78)";
        this.ctx.lineWidth = 1.25;
        this.ctx.arc(endPt.x, endPt.y, ghostR + 3, 0, Math.PI * 2);
        this.ctx.stroke();
        this.ctx.beginPath();
        this.ctx.strokeStyle = isDarkTheme ? "rgba(52, 229, 184, 0.28)" : "rgba(5, 150, 105, 0.28)";
        this.ctx.lineWidth = 0.8;
        this.ctx.arc(endPt.x, endPt.y, ghostR + 7.5, 0, Math.PI * 2);
        this.ctx.stroke();

        const mxPill = (nPt.x + endPt.x) * 0.5;
        const myPill = (nPt.y + endPt.y) * 0.5 - 16;
        this.ctx.font = "600 11.5px var(--font-interface, sans-serif)";
        const tw = this.ctx.measureText(hintText).width;
        const pw = tw + 18;
        const ph = 22;
        this.ctx.fillStyle = isDarkTheme ? "rgba(9, 15, 24, 0.86)" : "rgba(255, 255, 255, 0.94)";
        this.ctx.strokeStyle = isDarkTheme ? "rgba(34, 211, 168, 0.45)" : lockedColor;
        this.ctx.lineWidth = 1;
        this.ctx.beginPath();
        this.ctx.roundRect(mxPill - pw / 2, myPill - ph / 2, pw, ph, ph * 0.5);
        this.ctx.fill();
        this.ctx.stroke();
        this.ctx.fillStyle = isDarkTheme ? "#e8f3fa" : "#0f172a";
        this.ctx.textAlign = "center";
        this.ctx.textBaseline = "middle";
        this.ctx.fillText(hintText, mxPill, myPill + 0.5);
        this.ctx.restore();
        hasDragGuide = true;
      }
    }

    if (this.codexJellyfish.isReplaying() || !this.codexReplayBarEl.hasClass("is-hidden")) {
      this.syncCodexReplayBar();
    }

    for (const jId of this.codexJellyfish.getActiveNodeIds()) {
      activeLinkedIds.add(jId);
    }
    const soloId = this.manager.getFocusedBotId();
    if (soloId) {
      const solo = this.renderer.getActiveLinkedNodeIds(soloId);
      const ss = this.manager.getActiveSessions().get(soloId);
      if (ss) for (const id of this.resolveTargetNodeIds(ss, coords)) solo.add(id);
      for (const id of this.manager.getRecentNodesForBot(soloId, 24)) {
        const r = this.manager.resolveVaultPath(id);
        if (coords.has(r)) solo.add(r); else if (coords.has(id)) solo.add(id);
      }
      // An avatar with no known nodes still isolates: every node dims.
      if (solo.size === 0) solo.add("\u0000solo");
      this.nodesDimmed = applyNativeNodeDimming(this.leaf, solo, this.nodesDimmed, 0.2);
    } else {
      this.nodesDimmed = applyNativeNodeDimming(this.leaf, activeLinkedIds, this.nodesDimmed);
    }

    const hasStaticOverlay =
      Boolean(settings.showHeatmap) ||
      Boolean(settings.showOrphans) ||
      Boolean(settings.showMissingLinks) ||
      Boolean(settings.showHealthAudit) ||
      Boolean(this.manager.getHumanFocusPath());
    return hasMotion || hasJellyfish || hasCross || hasRelaySparks || hasPhysicalFeedback || hasRepairOverlay || hasDragGuide || hasIdleFootprint || hasSummonHighlight || hasStaticOverlay || hasHarvestLabels || hasIdlePatrol || hasHealthMarkers || hasPhase1 || hasPhase2 || hasCoreMarks || hasEyeMarks || hasHealBeam || followMoving || this.eyeballFollowLocked || nodeFloating;
  }

  public ingestCodexSignal(signal: CodexJellyfishSignal): void {
    const wasIdle = this.patrolActive || this.codexJellyfish.getActiveNodeIds().length === 0;
    this.codexJellyfish.ingestSignal(signal);
    if (wasIdle && (signal.targets?.length || 0) > 0 && signal.state !== "error" && signal.state !== "complete" && !signal.protectedHit) {
      this.v25TakeoverAt = Date.now();
      this.v25L2 = null;
      this.codexJellyfish.tintPupil(this.v25Rgb(v25Palette(this.detectDarkTheme()).write), 1200);
    }
    // Auto-emit Avatar <-> Jellyfish relay pulse on real/demo handoffs
    const sessions = this.manager.getActiveSessions();
    if (sessions.size > 0) {
      const agents = this.manager.getAgents();
      const pickByRole = (re: RegExp) =>
        agents.find((a) => re.test(`${a.id} ${a.name} ${a.duty}`) && sessions.has(a.id)) ||
        agents.find((a) => sessions.has(a.id));
      if (signal.state === "reading" || signal.state === "command") {
        const sender = pickByRole(/a01|e01|总控|工程|lead|exec/i);
        if (sender) this.crossPulse.push(sender.id, "dispatch", getFeatureStrings(this.getLang()).pulseBotDispatch(sender.name));
      } else if (signal.state === "writing" || signal.state === "complete") {
        const reviewer = pickByRole(/e04|a03|e03|测试|复核|知识|qa|review/i);
        if (reviewer) this.crossPulse.push(reviewer.id, "handoff", getFeatureStrings(this.getLang()).pulseHandoff(reviewer.name));
      } else if (signal.state === "error" || signal.protectedHit) {
        const guard = pickByRole(/a01|a04|a03|风控|复核|总控/i);
        if (guard) this.crossPulse.push(guard.id, "conflict", getFeatureStrings(this.getLang()).pulseConflict(guard.name));
      }
    }
    this.wakeLoop();
  }

  public triggerCrossPulse(botId: string, kind: CrossPulseKind, label: string): void {
    this.crossPulse.push(botId, kind, label);
    this.wakeLoop();
  }

  public getCodexInspectSnapshot(): CodexJellyfishInspectSnapshot {
    return this.codexJellyfish.getInspectSnapshot();
  }

  public clearCodexTestSignals(): void {
    this.codexJellyfish.clearTestSignals();
    this.wakeLoop();
  }

  private recentDemoAnchors: string[] = [];

  private shuffleInPlace<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  public pickRandomVisibleNodes(count = 4): string[] {
    const { coords } = readNativeNodeCoords(this.leaf, this.hostEl);
    const w = this.lastCanvasWidth || this.hostEl.clientWidth || 900;
    const h = this.lastCanvasHeight || this.hostEl.clientHeight || 600;
    const visible: string[] = [];
    for (const [id, pt] of coords.entries()) {
      if (pt.x >= 55 && pt.x <= w - 105 && pt.y >= 55 && pt.y <= h - 55) {
        visible.push(id);
      }
    }
    if (visible.length === 0) return [];
    this.shuffleInPlace(visible);
    return visible.slice(0, Math.min(count, visible.length));
  }

  public pickVisibleCluster(_seedIdx: number, count = 4): string[] {
    const { coords } = readNativeNodeCoords(this.leaf, this.hostEl);
    const w = this.lastCanvasWidth || this.hostEl.clientWidth || 900;
    const h = this.lastCanvasHeight || this.hostEl.clientHeight || 600;
    const visible: Array<{ id: string; x: number; y: number }> = [];
    for (const [id, pt] of coords.entries()) {
      if (pt.x >= 65 && pt.x <= w - 115 && pt.y >= 65 && pt.y <= h - 65) {
        visible.push({ id, x: pt.x, y: pt.y });
      }
    }
    if (visible.length === 0) return [];

    // True cross-graph random roaming: prefer far nodes (>30% viewport span from current eyeball)
    const eye = this.codexJellyfish.getBrainScreenPoint();
    const minSpan = Math.min(w, h) * 0.30;
    const recent = new Set(this.recentDemoAnchors);

    let anchorPool = visible.filter((v) => {
      if (recent.has(v.id)) return false;
      if (!eye) return true;
      return Math.hypot(v.x - eye.x, v.y - eye.y) >= minSpan;
    });
    if (anchorPool.length === 0 && eye) {
      anchorPool = visible.filter((v) => Math.hypot(v.x - eye.x, v.y - eye.y) >= minSpan * 0.55);
    }
    if (anchorPool.length === 0) {
      anchorPool = visible.filter((v) => !recent.has(v.id));
    }
    if (anchorPool.length === 0) anchorPool = visible;

    const anchor = anchorPool[Math.floor(Math.random() * anchorPool.length)];
    this.recentDemoAnchors.push(anchor.id);
    if (this.recentDemoAnchors.length > 5) this.recentDemoAnchors.shift();

    if (count <= 1) return [anchor.id];

    // Pick companion targets randomly across a loose wide radius (not always nearest neighbors)
    const maxSpread = Math.max(320, Math.min(w, h) * 0.44);
    const companions = visible.filter(
      (v) => v.id !== anchor.id && Math.hypot(v.x - anchor.x, v.y - anchor.y) <= maxSpread
    );
    this.shuffleInPlace(companions);
    const picked: string[] = [anchor.id];
    for (const c of companions) {
      if (picked.length >= count) break;
      picked.push(c.id);
    }
    if (picked.length < count) {
      const rest = visible.filter((v) => !picked.includes(v.id));
      this.shuffleInPlace(rest);
      for (const r of rest) {
        if (picked.length >= count) break;
        picked.push(r.id);
      }
    }
    return picked;
  }

  private toggleEyeballFollow(): void {
    this.eyeballFollowLocked = !this.eyeballFollowLocked;
    this.eyeballFollowVelX = 0;
    this.eyeballFollowVelY = 0;
    this.eyeballFollowLastPerf = performance.now();
    this.codexJellyfish.setFollowLocked(this.eyeballFollowLocked);
    this.wakeLoop();
  }

  private screenGalaxyZones(coords: Map<string, { x: number; y: number }>, scale: number): EyeballZones | null {
    const g = this.nodeFloat.galaxy.zones();
    if (!g) return null;
    const nodes = (this.leaf.view as unknown as { renderer?: NativeGraphRendererLike })?.renderer?.nodes;
    if (!Array.isArray(nodes)) return null;
    const w = this.lastCanvasWidth, h = this.lastCanvasHeight;
    let ref: { x: number; y: number } | null = null;
    let rc: { x: number; y: number } | null = null;
    let bestD = Infinity;
    for (const n of nodes) {
      if (!n || typeof n.id !== "string" || typeof n.x !== "number" || typeof n.y !== "number") continue;
      const c = coords.get(n.id);
      if (!c) continue;
      const d = Math.hypot(c.x - w / 2, c.y - h / 2);
      if (d < bestD) { bestD = d; ref = { x: n.x, y: n.y }; rc = c; }
    }
    if (!ref || !rc) return null;
    const ox = rc.x - ref.x * scale, oy = rc.y - ref.y * scale;
    return { owner: g.owner, zones: g.zones.map((z) => ({ key: z.key, x: ox + z.x * scale, y: oy + z.y * scale, r: z.r * scale })) };
  }

  public isEyeballFollowLocked(): boolean {
    return this.eyeballFollowLocked;
  }

  /** Exit eyeball camera follow (manual pan/drag, wheel zoom, Escape, re-click). */
  public releaseEyeballFollow(): void {
    if (!this.eyeballFollowLocked) return;
    this.eyeballFollowLocked = false;
    this.eyeballFollowVelX = 0;
    this.eyeballFollowVelY = 0;
    this.codexJellyfish.setFollowLocked(false);
    this.wakeLoop();
  }

  public resetEyeballFollow(): void {
    this.eyeballFollowLocked = false;
    this.eyeballFollowVelX = 0;
    this.eyeballFollowVelY = 0;
    this.codexJellyfish.setFollowLocked(false, true);
    this.scheduleTimeout(() => void this.refreshAmbientHealth(true), 900);

    this.wakeLoop();
  }

  public markHealthDirty(): void {
    this.ambientHealthDirty = true;
    this.v25L1Pending = true;
  }

  public destroy(): void {
    this.destroyed = true;
    this.syncHollowNodes(new Set());
    if (this.nodesDimmed) {
      this.nodesDimmed = applyNativeNodeDimming(this.leaf, new Set(), true);
    }
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.initFitTimer !== null) {
      window.clearTimeout(this.initFitTimer);
      this.initFitTimer = null;
    }
    if (this.resizeFitTimer !== null) {
      window.clearTimeout(this.resizeFitTimer);
      this.resizeFitTimer = null;
    }
    for (const tid of this.pendingTimers) window.clearTimeout(tid);
    this.pendingTimers.clear();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.hideHoverCard();
    this.hostEl.removeEventListener("click", this.hostClickHandler);
    this.hostEl.removeEventListener("dblclick", this.hostDblClickHandler);
    this.hostEl.removeEventListener("contextmenu", this.hostContextMenuHandler);
    this.hostEl.removeEventListener("mousemove", this.hostMoveHandler);
    this.hostEl.removeEventListener("mouseleave", this.hostLeaveHandler);
    this.hostEl.removeEventListener("pointerdown", this.hostPointerDownHandler, true);
    window.removeEventListener("pointermove", this.hostPointerMoveHandler, true);
    window.removeEventListener("pointerup", this.hostPointerUpHandler, true);
    this.hostEl.removeEventListener("wheel", this.hostWheelHandler, true);
    this.hostEl.removeClass("t1p-graph-host");
    this.hostEl.removeClass("t1p-soft-links");
    this.hostEl.removeClass("t1p-links-busy");
    this.nodeFloat.reset(this.leaf);
    this.renderer.clearAll();
    this.codexJellyfish.clearAll();
    this.dock.destroy();
    this.hoverCardEl.remove();
    this.jellyPopEl.remove();
    this.phase1AgentBadgeEl?.remove();
    this.botLedgerEl.remove();
    this.codexReplayBarEl.remove();
    this.repairPanelEl.remove();
    this.healedFlashes.clear();
    this.crossPulse.clear();
    this.veilCanvasEl.remove();
    this.canvasEl.remove();
    this.gargantuaCanvasEl?.remove();
    this.gargantuaLegendEl?.remove();
    this.gargantuaPillEl?.remove();
    this.warRoom?.destroy();
  }

  private cancelHoverLeaveTimer(): void {
    if (this.hoverLeaveTimer !== null) {
      window.clearTimeout(this.hoverLeaveTimer);
      this.hoverLeaveTimer = null;
    }
  }

  private scheduleHideHoverCard(delayMs = 140): void {
    if (!this.hoverCardEl || !this.hoverCardEl.hasClass("is-visible")) {
      this.hideHoverCard();
      return;
    }
    if (this.hoverLeaveTimer !== null) return;
    this.hoverLeaveTimer = window.setTimeout(() => {
      this.hoverLeaveTimer = null;
      if (!this.destroyed) {
        this.hideHoverCard();
      }
    }, delayMs);
  }

  private handleHostMouseMove(e: MouseEvent): void {
    if (this.destroyed || this.lastCoords.size === 0) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest(".t1p-hover-card")) {
      this.cancelHoverLeaveTimer();
      return;
    }
    if (target && target.closest(`${CHROME_EXCLUSION}, .t1p-dock, .t1p-popover, .t1p-codex-replay-bar`)) {
      this.hideHoverCard();
      return;
    }
    const rect = this.hostEl.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const jellyHit = this.codexJellyfish.hitTest(mx, my);
    this.codexJellyfish.setHovered(Boolean(jellyHit));
    if (jellyHit) {
      this.cancelHoverLeaveTimer();
      this.dock.setNodeRelatedBots(new Set());
      if (this.hoverNodeId === "__codex_eyeball__" && this.hoverCardEl.hasClass("is-visible")) {
        return;
      }
      this.showCodexHoverCard(jellyHit, mx, my);
      return;
    }

    const tentHit = this.codexJellyfish.hitTestTentacle(mx, my);
    if (tentHit) {
      this.cancelHoverLeaveTimer();
      const tentKey = `__codex_tentacle__:${tentHit.nodeId}`;
      this.dock.setNodeRelatedBots(new Set(this.manager.getBotsForNode(tentHit.nodeId)));
      if (this.hoverNodeId === tentKey && this.hoverCardEl.hasClass("is-visible")) {
        return;
      }
      this.showTentacleHoverCard(tentHit, mx, my);
      return;
    }

    const coreHover = this.gargantuaHitAt(mx, my);
    this.setGargantuaHover(coreHover);
    if (coreHover) {
      this.hideHoverCard();
      return;
    }

    const hitId = this.findNearestNodeAt(mx, my, Math.max(14, this.getScaledNodeHitRadius()));

    if (!hitId) {
      if (this.hoverTimer !== null) {
        window.clearTimeout(this.hoverTimer);
        this.hoverTimer = null;
      }
      this.scheduleHideHoverCard(140);
      return;
    }
    this.cancelHoverLeaveTimer();
    this.dock.setNodeRelatedBots(new Set(this.manager.getBotsForNode(hitId)));
    if (hitId === this.hoverNodeId && this.hoverCardEl.hasClass("is-visible")) {
      return;
    }
    this.hoverNodeId = hitId;
    if (this.hoverTimer !== null) window.clearTimeout(this.hoverTimer);
    const snapX = mx;
    const snapY = my;
    this.hoverTimer = window.setTimeout(() => {
      this.hoverTimer = null;
      if (!this.destroyed && this.hoverNodeId === hitId) {
        this.showHoverCard(hitId, snapX, snapY);
      }
    }, 350);
  }

  private hideHoverCard(): void {
    this.cancelHoverLeaveTimer();
    if (this.hoverTimer !== null) {
      window.clearTimeout(this.hoverTimer);
      this.hoverTimer = null;
    }
    this.hoverNodeId = null;
    this.dock.setNodeRelatedBots(new Set());
    if (this.hoverCardEl) {
      this.hoverCardEl.removeClass("is-visible");
    }
  }

  /** Keep hover cards clear of the top toolbar capsule (and below the host top edge). */
  private clampHoverCardTop(top: number, left: number, cardW: number): number {
    let floor = 12;
    try {
      const hostRect = this.hostEl.getBoundingClientRect();
      const panels = this.hostEl.querySelectorAll<HTMLElement>(".t1p-orb-panel, .t1p-orb-stage");
      panels.forEach((p) => {
        const r = p.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        const pl = r.left - hostRect.left;
        const pr = r.right - hostRect.left;
        const overlapsX = left < pr + 6 && left + cardW > pl - 6;
        if (overlapsX) floor = Math.max(floor, r.bottom - hostRect.top + 8);
      });
    } catch {
      // keep default floor
    }
    return Math.max(floor, top);
  }

  private showCodexHoverCard(info: CodexJellyfishHoverInfo, mx: number, my: number): void {
    this.hoverNodeId = "__codex_eyeball__";
    this.hoverCardEl.removeClass("is-v25");
    this.hoverCardEl.style.removeProperty("width");
    this.hoverCardEl.empty();
    const head = this.hoverCardEl.createDiv({ cls: "t1p-hc-head" });
    head.createSpan({ cls: "t1p-hc-title", text: info.title });
    const badges = head.createDiv({ cls: "t1p-hc-badges" });
    if (info.isTest) badges.createSpan({ cls: "t1p-hc-tag is-warn", text: getFeatureStrings(this.getLang()).badgeDemo });
    if (info.alertReason) badges.createSpan({ cls: "t1p-hc-tag is-danger", text: getFeatureStrings(this.getLang()).badgeAxisAlert });
    this.hoverCardEl.createDiv({ cls: "t1p-hc-meta", text: getFeatureStrings(this.getLang()).contextLoad(info.stateLabel, info.contextLoadPct) });
    if (info.detail) {
      this.hoverCardEl.createDiv({ cls: "t1p-hc-meta", text: info.detail });
    }
    if (info.alertReason) {
      this.hoverCardEl.createDiv({ cls: "t1p-hc-meta", text: `⚠ ${info.alertReason}` });
    }
    if (info.targets.length > 0) {
      const tText = info.targets
        .map((t) => { const F = getFeatureStrings(this.getLang()); return `${t.mode === "read" ? F.ledgerRead : t.mode === "amber" ? F.ledgerExternal : F.ledgerWrite}:${t.label}`; })
        .join(" · ");
      this.hoverCardEl.createDiv({ cls: "t1p-hc-meta", text: tText });
    }
    const hostW = this.hostEl.clientWidth || 900;
    const hostH = this.hostEl.clientHeight || 600;
    const left = Math.max(12, Math.min(hostW - 260, mx + 16));
    const top = this.clampHoverCardTop(Math.max(12, Math.min(hostH - 150, my - 12)), left, 260);
    this.hoverCardEl.style.left = `${Math.round(left)}px`;
    this.hoverCardEl.style.top = `${Math.round(top)}px`;
    this.hoverCardEl.addClass("is-visible");
  }

  private showHoverCard(nodeId: string, mx: number, my: number): void {
    const snap = this.manager.getNodeTelemetry(nodeId);
    if (!snap) return;
    const card = this.hoverCardEl;
    card.empty();
    card.addClass("is-v25");
    const F = getFeatureStrings(this.getLang());
    const V = getV24Strings(this.v24Lang());
    const pal = v25Palette(this.detectDarkTheme());
    const status = this.v25NodeStatuses().get(snap.path) || this.v25NodeStatuses().get(nodeId);
    const issues = new Map<V25Issue, number>(status?.issues || []);
    if (snap.hasSecretRisk && !issues.has("secrets")) issues.set("secrets", 1);
    if (snap.brokenLinks > 0 && !issues.has("brokenLinks")) issues.set("brokenLinks", snap.brokenLinks);
    const score = nodeScore(issues);
    const radar = radarValues(issues);
    const col = scoreColor(score, pal);
    const svg = (parent: Element, tag: string, attrs: Record<string, string | number>): SVGElement => {
      const el = document.createElementNS("http://www.w3.org/2000/svg", tag) as SVGElement;
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      parent.appendChild(el);
      return el;
    };

    const head = card.createDiv({ cls: "t1p-hc-head" });
    const title = head.createSpan({ cls: "t1p-hc-title", text: basenameOf(nodeId), attr: { role: "button", tabindex: "0", title: F.hcBtnOpen } });
    title.addEventListener("click", (e) => {
      e.stopPropagation();
      this.manager.openNoteByPath(snap.path);
      this.hideHoverCard();
    });
    const ringEl = svg(head, "svg", { class: "t1p-v25-score", viewBox: "0 0 32 32" });
    const circ = 2 * Math.PI * 13;
    svg(ringEl, "circle", { cx: 16, cy: 16, r: 13, fill: "none", stroke: pal.track, "stroke-width": 3 });
    svg(ringEl, "circle", {
      cx: 16, cy: 16, r: 13, fill: "none", stroke: col, "stroke-width": 3,
      "stroke-dasharray": (circ * score) / 100 + " " + circ, transform: "rotate(-90 16 16)",
    });
    svg(ringEl, "text", { x: 16, y: 19.5, "text-anchor": "middle" }).textContent = String(score);

    const body = card.createDiv({ cls: "t1p-v25-hc-body" });
    const R = 44;
    const radarEl = svg(body, "svg", { class: "t1p-v25-radar", viewBox: "0 0 176 124" });
    const cx = 88, cy = 62;
    const at = (i: number, r: number) => {
      const a = -Math.PI / 2 + (i * Math.PI) / 3;
      return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
    };
    const poly = (vals: number[]) => vals.map((v, i) => { const p = at(i, R * v); return p.x.toFixed(1) + "," + p.y.toFixed(1); }).join(" ");
    for (const k of [0.5, 1]) svg(radarEl, "polygon", { points: poly(RADAR_DIMS.map(() => k)), fill: "none", stroke: pal.line, "stroke-width": 1 });
    RADAR_DIMS.forEach((d, i) => {
      const p = at(i, R);
      svg(radarEl, "line", { x1: cx, y1: cy, x2: p.x, y2: p.y, stroke: pal.line, "stroke-width": 1 });
      const l = at(i, R + 6);
      const anchor = Math.abs(l.x - cx) < 2 ? "middle" : l.x > cx ? "start" : "end";
      const label = V[d.key];
      const t = svg(radarEl, "text", { x: l.x, y: l.y + (i === 0 ? -2 : i === 3 ? 8 : 3), "text-anchor": anchor });
      t.textContent = label;
      if (anchor !== "middle" && label.length > 8) {
        t.setAttribute("textLength", "38");
        t.setAttribute("lengthAdjust", "spacingAndGlyphs");
      }
    });
    svg(radarEl, "polygon", { points: poly(radar), fill: col, "fill-opacity": 0.25, stroke: col, "stroke-width": 1.6, "stroke-linejoin": "round" });

    const side = body.createDiv({ cls: "t1p-v25-touch" });
    const touchers: Array<{ id: string; name: string; color: string; ts: number }> = [];
    const seen = new Set<string>();
    const hist = [
      ...this.manager.getNodeTouchHistory(snap.path).map((e) => ({ id: e.botId, name: e.botName, color: e.botColor, ts: e.ts })),
      ...snap.recentActors.map((a) => ({ id: a.botId, name: a.botName, color: a.color, ts: a.ts })),
    ].sort((a, b) => b.ts - a.ts);
    for (const t of hist) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      touchers.push(t);
      if (touchers.length === 3) break;
    }
    if (touchers.length > 0) {
      side.createDiv({ cls: "t1p-v25-hc-note", text: V.recentTouch });
      const row = side.createDiv({ cls: "t1p-v25-touch-row" });
      const agents = this.manager.getAgents();
      for (const t of touchers) {
        const ag = agents.find((a) => a.id === t.id);
        const av = row.createSpan({ cls: "t1p-v25-touch-av", attr: { title: t.name } });
        if (ag?.avatarUrl) {
          const img = av.createEl("img", { attr: { src: ag.avatarUrl, alt: t.name } });
          img.addEventListener("error", () => { img.remove(); av.setText(extractFallbackGlyph(t.name, t.id)); });
        } else {
          av.setText(extractFallbackGlyph(t.name, t.id));
          av.style.background = ag?.color || t.color || pal.off;
        }
      }
    }
    const notes: string[] = [];
    const ext = getExtStrings(this.manager.getSettings().language);
    if (status?.tier === "l3" || snap.isProtected || this.v25Protected(snap.path)) notes.push(ext.hcProtected);
    if (issues.has("writeConflict")) notes.push(ext.hcConflict);
    if (issues.has("secrets")) notes.push(ext.hcSecret);
    if (notes.length) side.createDiv({ cls: "t1p-v25-hc-note", text: notes.join(" · ") });

    const actBar = card.createDiv({ cls: "t1p-hover-actions" });
    const action = (icon: string, label: string, run: (e: MouseEvent) => void) => {
      const btn = actBar.createDiv({ cls: "t1p-hover-action-btn", attr: { role: "button", tabindex: "0", title: label } });
      setIcon(btn.createSpan({ cls: "t1p-v25-act-ico" }), icon);
      btn.createSpan({ text: label });
      btn.addEventListener("click", (e) => { e.stopPropagation(); run(e); });
      btn.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); btn.click(); }
      });
    };
    action("eye", F.hcBtnSummon, () => { this.summonEyeballToNode(snap.path); this.hideHoverCard(); });
    action("send", F.hcBtnDispatch, (e) => this.openDispatchBotPickerMenu(snap.path, e));
    action("clock", F.hcBtnTrace, () => {
      const entries = this.manager.getNodeTouchHistory(snap.path);
      const total = this.manager.getNodeTotalTouchCount(snap.path);
      this.dock.showNodeTracePopover(snap.path, total, entries, mx, my);
      this.hideHoverCard();
    });

    const hostW = this.hostEl.clientWidth || 800;
    const hostH = this.hostEl.clientHeight || 600;
    const cardW = card.offsetWidth || 280;
    const cardH = card.offsetHeight || 220;
    const anchor = this.lastCoords.get(nodeId) || { x: mx, y: my };
    const g = this.gargantuaScreen;
    const nodes: Array<{ x: number; y: number }> = [];
    for (const [id, p] of this.lastCoords) {
      if (id !== nodeId && Math.abs(p.x - anchor.x) < cardW + 40 && Math.abs(p.y - anchor.y) < cardH + 40) nodes.push(p);
    }
    const pos = placeCard({
      ax: anchor.x, ay: anchor.y, w: cardW, h: cardH, vw: hostW, vh: hostH,
      core: g ? { x: g.sx, y: g.sy, r: g.horizonR * 1.6 } : null, nodes,
    });
    card.style.left = Math.round(pos.left) + "px";
    card.style.top = Math.round(this.clampHoverCardTop(pos.top, pos.left, cardW)) + "px";
    card.addClass("is-visible");
  }

  private showTentacleHoverCard(
    tent: { nodeId: string; label: string; mode: string; dashed: boolean },
    mx: number,
    my: number
  ): void {
    this.hoverNodeId = `__codex_tentacle__:${tent.nodeId}`;
    this.hoverCardEl.removeClass("is-v25");
    this.hoverCardEl.style.removeProperty("width");
    this.hoverCardEl.empty();
    const head = this.hoverCardEl.createDiv({ cls: "t1p-hc-head" });
    head.createSpan({ cls: "t1p-hc-title", text: tent.label });
    const tagTxt =
      tent.mode === "read"
        ? getFeatureStrings(this.getLang()).tentacleRead
        : tent.mode === "write"
          ? getFeatureStrings(this.getLang()).tentacleWrite
          : tent.mode === "amber"
            ? getFeatureStrings(this.getLang()).tentacleExternal
            : getFeatureStrings(this.getLang()).tentacleError;
    head
      .createDiv({ cls: "t1p-hc-badges" })
      .createSpan({ cls: `t1p-hc-tag ${tent.mode === "error" ? "is-danger" : ""}`, text: tagTxt });
    this.hoverCardEl.createDiv({ cls: "t1p-hc-meta", text: getFeatureStrings(this.getLang()).tentacleHint });
    const hostW = this.hostEl.clientWidth || 900;
    const hostH = this.hostEl.clientHeight || 600;
    this.hoverCardEl.style.left = `${Math.round(Math.max(12, Math.min(hostW - 250, mx + 14)))}px`;
    this.hoverCardEl.style.top = `${Math.round(
      this.clampHoverCardTop(
        Math.max(12, Math.min(hostH - 96, my - 10)),
        Math.max(12, Math.min(hostW - 250, mx + 14)),
        250
      )
    )}px`;
    this.hoverCardEl.addClass("is-visible");
  }

  private hideInteractivePopovers(): void {
    this.jellyPopEl.addClass("is-hidden");
    this.botLedgerEl.addClass("is-hidden");
    this.botLedgerBotId = null;
  }

  private handleToggleSoloWithLedger(botId: string): void {
    this.manager.toggleFocusBot(botId);
    const focused = this.manager.getFocusedBotId();
    if (focused === botId) {
      this.showBotLedgerPopover(botId);
    } else {
      this.botLedgerEl.addClass("is-hidden");
      this.botLedgerBotId = null;
    }
  }

  private showBotLedgerPopover(botId: string): void {
    const agent = this.manager.getAgents().find((a) => a.id === botId);
    if (!agent) return;
    this.botLedgerBotId = botId;
    this.jellyPopEl.addClass("is-hidden");
    this.botLedgerEl.empty();

    const sess = this.manager.getActiveSessions().get(botId);
    const trail = this.manager
      .getActivityTrail()
      .filter((r) => r.botId === botId)
      .slice(0, 6);

    const head = this.botLedgerEl.createDiv({ cls: "t1p-ip-head" });
    const titleWrap = head.createDiv({ cls: "t1p-ip-title-wrap" });
    const dot = titleWrap.createSpan({ cls: "t1p-ip-dot" });
    dot.style.backgroundColor = agent.color;
    titleWrap.createSpan({ cls: "t1p-ip-title", text: getFeatureStrings(this.getLang()).botLedgerTitle(agent.name) });
    const closeBtn = head.createDiv({ cls: "t1p-ip-close", text: "×", attr: { role: "button", tabindex: "0" } });
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.botLedgerEl.addClass("is-hidden");
      this.botLedgerBotId = null;
    });

    const statusLine = this.botLedgerEl.createDiv({ cls: "t1p-ip-sub" });
    statusLine.setText(
      sess
        ? getFeatureStrings(this.getLang()).botLedgerActive(sess.state, sess.processLabel || sess.statusText || "")
        : getFeatureStrings(this.getLang()).botLedgerIdle
    );

    const list = this.botLedgerEl.createDiv({ cls: "t1p-ip-list" });
    if (trail.length === 0 && !sess) {
      list.createDiv({ cls: "t1p-ip-empty", text: getFeatureStrings(this.getLang()).botLedgerNoRecords });
    } else {
      const seen = new Set<string>();
      const items: Array<{ path: string; label: string; dir: string; ts: number }> = [];
      if (sess) {
        for (const p of [...(sess.writeTargets || []), ...(sess.readTargets || [])]) {
          if (!seen.has(p)) {
            seen.add(p);
            items.push({
              path: p,
              label: basenameOf(p),
              dir: sess.writeTargets?.includes(p) ? "write" : "read",
              ts: sess.startedAt,
            });
          }
        }
      }
      for (const r of trail) {
        if (r.notePath && !seen.has(r.notePath)) {
          seen.add(r.notePath);
          items.push({
            path: r.notePath,
            label: r.noteLabel || basenameOf(r.notePath),
            dir: r.direction === "write" ? "write" : "read",
            ts: r.ts,
          });
        }
      }
      for (const it of items.slice(0, 6)) {
        const row = list.createDiv({ cls: "t1p-ip-row" });
        row.createSpan({
          cls: `t1p-ip-badge ${it.dir === "write" ? "is-write" : "is-read"}`,
          text: it.dir === "write" ? getFeatureStrings(this.getLang()).ledgerWrite : getFeatureStrings(this.getLang()).ledgerRead,
        });
        const nameBtn = row.createDiv({
          cls: "t1p-ip-link",
          text: it.label,
          attr: { role: "button", tabindex: "0", title: it.path },
        });
        nameBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.manager.openNoteByPath(it.path);
        });
        const flyBtn = row.createDiv({
          cls: "t1p-ip-mini",
          text: getFeatureStrings(this.getLang()).btnLocate,
          attr: { role: "button", tabindex: "0" },
        });
        flyBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.panToNote(it.path);
        });
      }
    }

    const actions = this.botLedgerEl.createDiv({ cls: "t1p-ip-actions" });
    const copyCtxBtn = actions.createDiv({
      cls: "t1p-ip-btn",
      text: getFeatureStrings(this.getLang()).btnCopyAudit,
      attr: { role: "button", tabindex: "0" },
    });
    copyCtxBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const paths = [
        ...(sess?.writeTargets || []),
        ...(sess?.readTargets || []),
        ...trail.map((r) => r.notePath).filter(Boolean),
      ];
      void dispatchNodesToBot(this.manager.getApp(), agent, paths, getFeatureStrings(this.getLang()).dispatchCheckPrompt, this.getLang());
    });

    const unfocusBtn = actions.createDiv({
      cls: "t1p-ip-btn",
      text: getFeatureStrings(this.getLang()).btnClearSolo,
      attr: { role: "button", tabindex: "0" },
    });
    unfocusBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.manager.toggleFocusBot(botId);
      this.botLedgerEl.addClass("is-hidden");
      this.botLedgerBotId = null;
    });

    const side = this.manager.getSettings().dockSide || "right";
    this.botLedgerEl.toggleClass("is-left-dock", side === "left");
    this.botLedgerEl.removeClass("is-hidden");
  }

  private phase1DispatchBot = "";

  private p4Ack = new P4AckStore();
  private p4ShowHidden = false;

  private p4Inputs(): P4Inputs {
    const p1 = this.manager.phase1;
    const p3 = this.manager.phase3;
    return {
      health: p1 ? p1.findings : undefined,
      conflicts: p1 ? p1.getConflicts() : undefined,
      sessions: this.manager.getActiveSessions(),
      radar: p3 ? p3.snapshot : null,
      platform: p3 ? p3.snapshot.avatars : [],
      isBlocked: isBlockedOrAwaiting,
      gotchas: this.manager.phase4i ? this.manager.phase4i.gotchas : undefined,
      similar: this.manager.phase4i ? this.manager.phase4i.similar : undefined,
    };
  }

  private p4Label(a: P4Alert, F: ReturnType<typeof getPhase4Strings>, lang: string): string {
    const base = a.subject.split("/").pop() || a.subject;
    if (a.source === "health") return findingLabel({ path: a.subject, check: a.code as never, rule: a.detail, severity: a.severity === "alert" ? "alert" : "warn", detail: "", count: 1 } as never, lang as never) + " \u00b7 " + base;
    const codeMap: Record<string, string> = {
      conflict: F.conflict, error: F.error, blocked: F.blocked, portDown: F.portDown, testsFailed: F.testsFailed,
      buildFailed: F.buildFailed, diskLow: F.diskLow, cpuHigh: F.cpuHigh, memHigh: F.memHigh,
    };
    if (a.source === "gotcha") return F.srcGotcha + " \u00b7 " + F.gotchaAlert + " \u00b7 " + a.detail;
    if (a.source === "duplicate") return F.srcDuplicate + " \u00b7 " + F.duplicateAlert + " \u00b7 " + base;
    const srcMap: Record<string, string> = { conflict: F.srcConflict, blocked: F.srcBlocked, radar: F.srcRadar, platform: F.srcPlatform };
    const what = codeMap[a.code] || (F.srcPlatform + " \u00b7 " + a.code);
    const subj = a.source === "radar" && ["disk", "cpu", "mem", "tests"].includes(a.subject) ? "" : " \u00b7 " + base;
    return (srcMap[a.source] || "") + " \u00b7 " + what + subj;
  }

  /** Phase 4: unified alert center + cross-phase overview inside the eyeball inspector. */
  private renderPhase4CenterSection(): void {
    const st = this.manager.getSettings();
    if (st.phase4Enabled === false) return;
    const lang = this.getLang();
    const F = getPhase4Strings(lang);
    const inp = this.p4Inputs();
    const sec = this.jellyPopEl.createDiv({ cls: "t1p-p4-center" });

    if (st.phase4Overview !== false) {
      const ov = buildOverview(inp);
      const strip = sec.createDiv({ cls: "t1p-p4-overview" });
      strip.createDiv({ cls: "t1p-p4-title", text: F.ovTitle });
      const chips = strip.createDiv({ cls: "t1p-p4-chips" });
      const chip = (text: string, cls = "") => chips.createSpan({ cls: "t1p-p4-chip " + cls, text });
      chip(F.ovHealth(ov.healthNotes), ov.healthNotes ? "is-warn" : "");
      chip(F.ovConflicts(ov.conflicts), ov.conflicts ? "is-alert" : "");
      chip(F.ovActive(ov.activeSessions));
      if (ov.portsTotal) chip(F.ovPorts(ov.portsUp) + "/" + ov.portsTotal, ov.portsUp < ov.portsTotal ? "is-warn" : "");
      if (ov.gitDirty !== null) chip(F.ovGit(ov.gitDirty), ov.gitDirty ? "is-warn" : "");
      if (ov.passRate !== null) chip(F.ovPass(ov.passRate), ov.passRate < 100 ? "is-alert" : "");
      if (ov.diskFreePct !== null) chip(F.ovDisk(ov.diskFreePct), ov.diskFreePct <= 15 ? "is-warn" : "");
      if (ov.platformTotal) chip(F.ovPlatform(ov.platformOnline) + "/" + ov.platformTotal);
      if (st.phase4GotchaRadar !== false) chip(F.ovGotchas(ov.gotchaClusters), ov.gotchaClusters ? "is-warn" : "");
      if (st.phase4SimilarNotes !== false) chip(F.ovSimilar(ov.similarPairs));
    }

    if (st.phase4AlertCenter === false) return;
    const now = Date.now();
    const all = collectAlerts(inp, st, now);
    this.p4Ack.prune(all, now);
    const visible = this.p4ShowHidden ? all : this.p4Ack.visible(all, now);
    const hidden = this.p4Ack.hiddenCount(all, now);
    const counts = countBySeverity(visible);
    const worst = worstP4(visible);

    const head = sec.createDiv({ cls: "t1p-p4-head" });
    head.createSpan({ cls: "t1p-p4-title", text: F.centerTitle });
    head.createSpan({ cls: "t1p-p4-pill is-" + worst, text: visible.length ? String(counts.alert) + " / " + String(counts.warn) : F.noAlerts });
    const rerender = () => {
      const y = this.jellyPopEl.style.top;
      void y;
      this.showJellyfishInspectPopover(this.p4LastMx, this.p4LastMy);
    };
    if (visible.length) {
      const list = sec.createDiv({ cls: "t1p-p4-list" });
      for (const a of visible.slice(0, 30)) {
        const row = list.createDiv({ cls: "t1p-p4-row is-" + a.severity, attr: { "data-alert-key": a.key } });
        row.createSpan({ cls: "t1p-p4-dot" });
        const txt = row.createSpan({ cls: "t1p-p4-text", text: this.p4Label(a, F, lang) + (a.detail && a.source !== "health" ? " \u00b7 " + a.detail : "") });
        txt.setAttribute("title", a.subject);
        if (a.source === "health" || a.source === "conflict" || a.source === "gotcha" || a.source === "duplicate") {
          row.addClass("is-clickable");
          row.addEventListener("click", (e) => { e.stopPropagation(); this.manager.openNoteByPath(a.subject); });
        }
        const ack = row.createSpan({ cls: "t1p-p4-btn", text: "\u2713", attr: { role: "button", tabindex: "0", title: F.ack, "aria-label": F.ack } });
        ack.addEventListener("click", (e) => { e.stopPropagation(); this.p4Ack.acknowledge(a.key); rerender(); });
        const snz = row.createSpan({ cls: "t1p-p4-btn", text: "\u23f8", attr: { role: "button", tabindex: "0", title: F.snooze, "aria-label": F.snooze } });
        snz.addEventListener("click", (e) => { e.stopPropagation(); this.p4Ack.snooze(a.key, st.phase4SnoozeMin ?? 30); rerender(); });
      }
    } else {
      sec.createDiv({ cls: "t1p-p4-empty", text: F.noAlerts });
    }
    const actions = sec.createDiv({ cls: "t1p-p4-actions" });
    if (visible.length) {
      const all1 = actions.createSpan({ cls: "t1p-p4-action", text: F.ackAll, attr: { role: "button", tabindex: "0" } });
      all1.addEventListener("click", (e) => { e.stopPropagation(); for (const a of visible) this.p4Ack.acknowledge(a.key); rerender(); });
      const cp = actions.createSpan({ cls: "t1p-p4-action", text: F.copy, attr: { role: "button", tabindex: "0" } });
      cp.addEventListener("click", (e) => {
        e.stopPropagation();
        const text = formatAlertSummary(visible, (a) => this.p4Label(a, F, lang), F.summaryHeader);
        void navigator.clipboard?.writeText(text).then(() => cp.setText(F.copied)).catch(() => undefined);
      });
    }
    if (hidden > 0 || this.p4ShowHidden) {
      const h = actions.createSpan({ cls: "t1p-p4-action", text: this.p4ShowHidden ? F.reset : F.hidden(hidden), attr: { role: "button", tabindex: "0" } });
      h.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.p4ShowHidden) { this.p4Ack.reset(); this.p4ShowHidden = false; } else { this.p4ShowHidden = true; }
        rerender();
      });
    }
  }

  private renderPhase3RadarSection(): void {
    const rt = this.manager.phase3;
    const st = this.manager.getSettings();
    if (!rt || st.phase3Enabled === false) return;
    const R = getPhase3Strings(this.getLang());
    const snap = rt.snapshot;
    const sec = this.jellyPopEl.createDiv({ cls: "t1p-p3-radar" });
    const sevText = (v: RadarSeverity) => (v === "ok" ? R.sevOk : v === "warn" ? R.sevWarn : v === "alert" ? R.sevAlert : R.sevUnknown);
    const head = sec.createDiv({ cls: "t1p-p3-radar-head" });
    head.createSpan({ cls: "t1p-p3-radar-title", text: R.radarSection });
    const overall = snap.available ? radarOverall(snap) : "unknown";
    head.createSpan({ cls: "t1p-p3-pill is-" + overall, text: snap.available ? sevText(overall) : R.unavailable });
    if (!snap.available) return;
    const row = (label: string, value: string, sev: RadarSeverity) => {
      const r = sec.createDiv({ cls: "t1p-p3-row is-" + sev });
      r.createSpan({ cls: "t1p-p3-row-label", text: label });
      r.createSpan({ cls: "t1p-p3-row-value", text: value });
    };
    if (snap.ports.length) {
      const down = snap.ports.filter((p) => p.up === false).length;
      row(R.rPorts, snap.ports.map((p) => p.label + (p.up === null ? " ?" : p.up ? " \u25cf" : " \u25cb")).join("  "), down ? "warn" : "ok");
    }
    if (snap.git) row(R.rGit, snap.git.dirty === 0 ? R.gitClean : R.gitDirty(snap.git.dirty) + (snap.git.branch ? " \u00b7 " + snap.git.branch : ""), snap.git.dirty > 0 ? "warn" : "ok");
    if (snap.tests) {
      const t = snap.tests;
      const parts: string[] = [];
      if (t.passRate !== null) parts.push(R.passRate(t.passRate) + (t.tests !== null ? " (" + (t.pass ?? 0) + "/" + t.tests + ")" : ""));
      if (t.buildOk !== null) parts.push(R.rBuild + ": " + (t.buildOk ? R.sevOk : R.sevAlert));
      row(R.rTests, parts.join(" \u00b7 ") || R.sevUnknown, testSeverity(t));
    }
    const res = snap.resources;
    const v = snap.resourceVerdict;
    if (res.cpuPct !== null) row(R.rCpu, res.cpuPct + "%", v.cpu);
    if (res.memPct !== null) row(R.rMem, res.memPct + "%", v.mem);
    if (res.diskFreePct !== null) row(R.rDisk, res.diskFreePct + "%" + (res.diskFreeGb !== null ? " \u00b7 " + res.diskFreeGb + " GB" : ""), v.disk);
    if (snap.hotChanges.length) row(R.rHot, R.hotCount(snap.hotChanges.length), "ok");
  }

  private renderPhase1PopoverSection(): void {
    const p1 = this.manager.phase1;
    if (!p1) return;
    const lang = this.getLang();
    const P = getPhase1Strings(lang);
    const sec = this.jellyPopEl.createDiv({ cls: "t1p-p1-section" });
    const agentName = p1.activeAgentName();
    const agentRow = sec.createDiv({ cls: "t1p-p1-agent" });
    agentRow.createSpan({ cls: "t1p-p1-agent-label", text: P.activeAgent + ": " });
    agentRow.createSpan({ cls: "t1p-ip-badge t1p-p1-agent-badge" + (agentName ? " is-read" : ""), text: agentName || P.noAgent });

    sec.createDiv({ cls: "t1p-p1-title", text: P.healthSection });
    const entries = [...p1.findings.entries()].sort((a, b) => {
      const sa = a[1].some((f) => f.severity === "alert") ? 0 : 1;
      const sb = b[1].some((f) => f.severity === "alert") ? 0 : 1;
      return sa - sb || (a[0] < b[0] ? -1 : 1);
    });
    const conflicts = p1.getConflicts();
    const conflictPaths = Array.from(new Set(conflicts.map((c) => c.path)));
    if (entries.length === 0 && conflictPaths.length === 0) {
      sec.createDiv({ cls: "t1p-ip-ok", text: P.noFindings });
    }
    const settings = this.manager.getSettings();
    const agents = this.manager.getAgents();
    const addDispatch = (parent: HTMLElement, path: string) => {
      if (settings.synergyDispatch === false || agents.length === 0) return;
      const wrap = parent.createDiv({ cls: "t1p-p1-dispatch" });
      const sel = wrap.createEl("select", { cls: "dropdown t1p-p1-bot-select", attr: { "aria-label": P.dispatchTo, title: P.dispatchTo } });
      for (const a of agents) {
        const o = sel.createEl("option", { text: a.name || a.id, value: a.id });
        if (a.id === this.phase1DispatchBot) o.selected = true;
      }
      sel.addEventListener("change", (e) => { e.stopPropagation(); this.phase1DispatchBot = sel.value; });
      sel.addEventListener("click", (e) => e.stopPropagation());
      const btn = wrap.createDiv({ cls: "t1p-ip-mini t1p-p1-dispatch-btn", text: P.dispatchBtn, attr: { role: "button", tabindex: "0" } });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const bot = agents.find((a) => a.id === sel.value) || agents[0];
        void p1.dispatchIssue(bot, path);
      });
    };
    const list = sec.createDiv({ cls: "t1p-p1-list" });
    for (const [path, fs] of entries.slice(0, 12)) {
      const alert = fs.some((f) => f.severity === "alert");
      const row = list.createDiv({ cls: "t1p-p1-row " + (alert ? "is-alert" : "is-warn") });
      const top = row.createDiv({ cls: "t1p-p1-row-top" });
      top.createSpan({ cls: "t1p-ip-badge " + (alert ? "is-danger" : "is-warn"), text: alert ? P.sevAlert : P.sevWarn });
      const link = top.createSpan({ cls: "t1p-ip-link", text: path.split("/").pop() || path, attr: { role: "button", tabindex: "0", title: path } });
      link.addEventListener("click", (e) => { e.stopPropagation(); this.manager.openNoteByPath(path); });
      row.createDiv({ cls: "t1p-p1-anoms", text: fs.map((f) => findingLabel(f, lang)).join(" · ") });
      addDispatch(row, path);
    }
    if (conflictPaths.length > 0) {
      sec.createDiv({ cls: "t1p-p1-title", text: P.conflictsTitle });
      for (const cp of conflictPaths.slice(-6).reverse()) {
        const c = conflicts.filter((x) => x.path === cp).slice(-1)[0];
        const row = sec.createDiv({ cls: "t1p-p1-row is-alert" });
        row.createDiv({ cls: "t1p-p1-anoms", text: P.conflictToast(cp.split("/").pop() || cp, c.actors.map((a) => a.name).join(" + ")) });
        addDispatch(row, cp);
      }
    }
  }


  private renderPhase4InsightMarkers(ctx: CanvasRenderingContext2D, coords: Map<string, { x: number; y: number }>): void {
    const st = this.manager.getSettings();
    const rt = this.manager.phase4i;
    // Gotchas feed the recurrence mark; reading heat only shows in the heat view.
    if (!rt || st.phase4Enabled === false || coords.size === 0 || !st.showHeatmap || st.phase4ReadingHeat === false) return;
    const pal = v25Palette(this.detectDarkTheme());
    ctx.save();
    ctx.strokeStyle = pal.warn;
    for (const h of rt.reading.topHeat(12)) {
      const pt = coords.get(h.path);
      if (!pt) continue;
      const ratio = rt.reading.heatRatio(h.path);
      const lw = 2 + 3 * ratio;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, this.v25BodyR(h.path) + lw / 2 + 1, 0, Math.PI * 2);
      ctx.lineWidth = lw;
      ctx.globalAlpha = 0.15 + 0.3 * ratio;
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Phase 4: knowledge evolution & smart insights (read-only lists). */
  private renderPhase4InsightsSection(): void {
    const st = this.manager.getSettings();
    const rt = this.manager.phase4i;
    if (!rt || st.phase4Enabled === false) return;
    const F = getPhase4Strings(this.getLang());
    const base = (p: string) => p.split("/").pop()?.replace(/\.md$/i, "") || p;
    const sec = this.jellyPopEl.createDiv({ cls: "t1p-p4-insights" });
    const head = sec.createDiv({ cls: "t1p-p4-head" });
    head.createSpan({ cls: "t1p-p4-title", text: F.insightsTitle });
    const rs = head.createSpan({ cls: "t1p-p4-action", text: F.rescan, attr: { role: "button", tabindex: "0" } });
    rs.addEventListener("click", (e) => {
      e.stopPropagation();
      void rt.scan().then(() => this.showJellyfishInspectPopover(this.p4LastMx, this.p4LastMy));
    });
    const link = (parent: HTMLElement, path: string, text: string) => {
      const el = parent.createSpan({ cls: "t1p-p4-link", text });
      el.setAttribute("title", path);
      el.addEventListener("click", (e) => { e.stopPropagation(); this.manager.openNoteByPath(path); });
      return el;
    };
    if (st.phase4GotchaRadar !== false) {
      sec.createDiv({ cls: "t1p-p4-sub", text: F.gotchaTitle + " (" + rt.gotchas.length + ")" });
      if (!rt.gotchas.length) sec.createDiv({ cls: "t1p-p4-empty", text: F.gotchaEmpty });
      for (const g of rt.gotchas.slice(0, 12)) {
        const row = sec.createDiv({ cls: "t1p-p4-ins-row", attr: { "data-gotcha": g.signature } });
        row.createSpan({ cls: "t1p-p4-ins-label", text: g.label + " \u00b7 " + F.gotchaNotes(g.notes.length) });
        const paths = row.createDiv({ cls: "t1p-p4-ins-paths" });
        for (const p of g.notes.slice(0, 6)) link(paths, p, base(p));
      }
    }
    if (st.phase4SimilarNotes !== false) {
      sec.createDiv({ cls: "t1p-p4-sub", text: F.similarTitle + " (" + rt.similar.length + ")" });
      sec.createDiv({ cls: "t1p-p4-hint", text: F.mergeHint });
      if (!rt.similar.length) sec.createDiv({ cls: "t1p-p4-empty", text: F.similarEmpty });
      for (const m of rt.similar.slice(0, 12)) {
        const row = sec.createDiv({ cls: "t1p-p4-ins-row", attr: { "data-similar": m.a + "|" + m.b } });
        link(row, m.a, base(m.a));
        row.createSpan({ text: " \u2248 " });
        link(row, m.b, base(m.b));
        row.createSpan({ cls: "t1p-p4-score", text: " " + Math.round(m.score * 100) + "%" });
        if (m.shared.length) row.createDiv({ cls: "t1p-p4-hint", text: m.shared.join(", ") });
      }
    }
    if (st.phase4ReadingHeat !== false) {
      const top = rt.reading.topHeat(8);
      sec.createDiv({ cls: "t1p-p4-sub", text: F.heatTitle });
      if (!top.length) sec.createDiv({ cls: "t1p-p4-empty", text: F.heatEmpty });
      for (const h of top) {
        const row = sec.createDiv({ cls: "t1p-p4-ins-row" });
        const dot = row.createSpan({ cls: "t1p-p4-heat-dot" });
        dot.style.background = heatColor(rt.reading.heatRatio(h.path));
        link(row, h.path, base(h.path));
        row.createSpan({ cls: "t1p-p4-score", text: " " + F.heatReads(h.count) });
      }
      const co = rt.coRead();
      sec.createDiv({ cls: "t1p-p4-sub", text: F.linkTitle + " (" + co.length + ")" });
      if (!co.length) sec.createDiv({ cls: "t1p-p4-empty", text: F.linkEmpty });
      for (const c of co.slice(0, 12)) {
        const row = sec.createDiv({ cls: "t1p-p4-ins-row", attr: { "data-coread": c.a + "|" + c.b } });
        link(row, c.a, base(c.a));
        row.createSpan({ text: " \u2194 " });
        link(row, c.b, base(c.b));
        row.createSpan({ cls: "t1p-p4-score", text: " \u00d7" + c.count });
        row.createDiv({ cls: "t1p-p4-hint", text: F.suggestLink + ": [[" + base(c.b) + "]]" });
      }
    }
  }

  private p4LastMx = 0;
  private p4LastMy = 0;

  private showJellyfishInspectPopover(mx: number, my: number): void {
    this.p4LastMx = mx;
    this.p4LastMy = my;
    const snap = this.codexJellyfish.getInspectSnapshot();
    const diff = computePlanVsActual(
      this.manager.getActiveSessions(),
      snap,
      (raw) => this.manager.resolveVaultPath(raw),
      this.getLang()
    );
    this.botLedgerEl.addClass("is-hidden");
    this.jellyPopEl.empty();

    const head = this.jellyPopEl.createDiv({ cls: "t1p-ip-head" });
    const tw = head.createDiv({ cls: "t1p-ip-title-wrap" });
    tw.createSpan({ cls: "t1p-ip-title", text: getFeatureStrings(this.getLang()).jellySiteTitle });
    if (snap.isTest) {
      tw.createSpan({ cls: "t1p-ip-badge is-warn", text: getFeatureStrings(this.getLang()).badgeDemo });
    }
    const closeBtn = head.createDiv({ cls: "t1p-ip-close", text: "×", attr: { role: "button", tabindex: "0" } });
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.jellyPopEl.addClass("is-hidden");
    });

    // Two clean tabs: Live Scene vs Plan/Actual Reconciliation & Risk Guard
    const tabs = this.jellyPopEl.createDiv({ cls: "t1p-ip-tabs" });
    const tabLive = tabs.createDiv({
      cls: `t1p-ip-tab ${this.jellyPopTab === "live" ? "is-active" : ""}`,
      text: getFeatureStrings(this.getLang()).tabLiveSite,
      attr: { role: "button", tabindex: "0" },
    });
    const tabRec = tabs.createDiv({
      cls: `t1p-ip-tab ${this.jellyPopTab === "reconcile" ? "is-active" : ""}`,
      text: `${getFeatureStrings(this.getLang()).tabReconcile}${diff.collisions.length > 0 ? ` (${diff.collisions.length}⚠)` : ""}`,
      attr: { role: "button", tabindex: "0" },
    });
    tabLive.addEventListener("click", (e) => {
      e.stopPropagation();
      this.jellyPopTab = "live";
      this.showJellyfishInspectPopover(mx, my);
    });
    tabRec.addEventListener("click", (e) => {
      e.stopPropagation();
      this.jellyPopTab = "reconcile";
      this.showJellyfishInspectPopover(mx, my);
    });

    this.renderPhase1PopoverSection();
    // v2.4: Phase 3 hardware radar section removed from the eyeball inspector.
    this.renderPhase4CenterSection();
    this.renderPhase4InsightsSection();
    if (this.jellyPopTab === "live") {
      this.jellyPopEl.createDiv({
        cls: "t1p-ip-sub",
        text: getFeatureStrings(this.getLang()).contextLoad(snap.stateLabel, snap.contextLoadPct),
      });
      if (snap.detail) {
        this.jellyPopEl.createDiv({ cls: "t1p-ip-detail", text: snap.detail });
      }
      if (snap.hasAlert && snap.alertReason) {
        const alertBox = this.jellyPopEl.createDiv({ cls: "t1p-ip-alert" });
        alertBox.createDiv({ text: `⚠ ${snap.alertReason}` });
        const cpErr = alertBox.createDiv({
          cls: "t1p-ip-mini",
          text: getFeatureStrings(this.getLang()).btnCopyDebug,
          attr: { role: "button", tabindex: "0" },
        });
        cpErr.addEventListener("click", (e) => {
          e.stopPropagation();
          const txt = `[Codex Alert] ${snap.alertReason}
State: ${snap.stateLabel}
Detail: ${snap.detail}
Nodes: ${snap.targets.map((t) => t.nodeId).join(", ")}`;
          void navigator.clipboard?.writeText(txt).catch(() => {});
          new Notice(getFeatureStrings(this.getLang()).copiedDebugNotice, 2600);
        });
      }

      const list = this.jellyPopEl.createDiv({ cls: "t1p-ip-list" });
      if (snap.targets.length === 0) {
        list.createDiv({ cls: "t1p-ip-empty", text: getFeatureStrings(this.getLang()).jellyNoActiveTargets });
      } else {
        for (const t of snap.targets.slice(0, 6)) {
          const row = list.createDiv({ cls: "t1p-ip-row" });
          const bCls =
            t.mode === "write"
              ? "is-write"
              : t.mode === "read"
                ? "is-read"
                : t.mode === "error"
                  ? "is-danger"
                  : "is-warn";
          const F = getFeatureStrings(this.getLang());
          const bTxt = t.mode === "write" ? F.ledgerWrite : t.mode === "read" ? F.ledgerRead : t.mode === "amber" ? F.ledgerExternal : F.ledgerError;
          row.createSpan({ cls: `t1p-ip-badge ${bCls}`, text: bTxt });
          const btn = row.createDiv({
            cls: "t1p-ip-link",
            text: t.label,
            attr: { role: "button", tabindex: "0", title: t.nodeId },
          });
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            this.manager.openNoteByPath(t.nodeId);
          });
          const fly = row.createDiv({
            cls: "t1p-ip-mini",
            text: getFeatureStrings(this.getLang()).btnLocate,
            attr: { role: "button", tabindex: "0" },
          });
          fly.addEventListener("click", (e) => {
            e.stopPropagation();
            this.panToNote(t.nodeId);
          });
        }
      }
    } else {
      // Reconciliation & Collision Guard Tab
      const recSummary = this.jellyPopEl.createDiv({ cls: "t1p-ip-sub" });
      recSummary.setText(
        getFeatureStrings(this.getLang()).reconcileSummary(diff.matched.length, diff.missed.length, diff.unplanned.length)
      );
      if (diff.collisions.length > 0) {
        const colBox = this.jellyPopEl.createDiv({ cls: "t1p-ip-alert" });
        for (const c of diff.collisions) {
          colBox.createDiv({ text: `⚠ ${basenameOf(c.nodeId)}：${c.reason}` });
        }
      } else {
        this.jellyPopEl.createDiv({ cls: "t1p-ip-ok", text: getFeatureStrings(this.getLang()).reconcileCleanOk });
      }
      const list = this.jellyPopEl.createDiv({ cls: "t1p-ip-list" });
      const rows: Array<{ tag: string; cls: string; path: string }> = [
        ...diff.matched.slice(0, 3).map((p) => ({ tag: getFeatureStrings(this.getLang()).tagMatched, cls: "is-write", path: p })),
        ...diff.missed.slice(0, 3).map((p) => ({ tag: getFeatureStrings(this.getLang()).tagMissed, cls: "is-warn", path: p })),
        ...diff.unplanned.slice(0, 3).map((p) => ({ tag: getFeatureStrings(this.getLang()).tagUnplanned, cls: "is-danger", path: p })),
      ];
      if (rows.length === 0) {
        list.createDiv({ cls: "t1p-ip-empty", text: getFeatureStrings(this.getLang()).reconcileNoDiff });
      } else {
        for (const r of rows) {
          const row = list.createDiv({ cls: "t1p-ip-row" });
          row.createSpan({ cls: `t1p-ip-badge ${r.cls}`, text: r.tag });
          const btn = row.createDiv({
            cls: "t1p-ip-link",
            text: basenameOf(r.path),
            attr: { role: "button", tabindex: "0", title: r.path },
          });
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            this.panToNote(r.path);
          });
        }
      }
    }

    // Bottom action bar: 5s Construction Replay + One-click Battle Report Note
    const actions = this.jellyPopEl.createDiv({ cls: "t1p-ip-actions" });
    const replayBtn = actions.createDiv({
      cls: "t1p-ip-btn is-primary",
      text: getFeatureStrings(this.getLang()).btnReplay5sCount(snap.history.length),
      attr: { role: "button", tabindex: "0" },
    });
    replayBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.codexJellyfish.startReplay()) {
        this.jellyPopEl.addClass("is-hidden");
        this.syncCodexReplayBar();
        this.wakeLoop();
      } else {
        new Notice(getFeatureStrings(this.getLang()).replayNoHistory, 2600);
      }
    });

    const Fv = getFeatureStrings(this.getLang());
    actions.addClass("is-wrap");
    const followBtn = actions.createDiv({
      cls: "t1p-ip-btn" + (this.eyeballFollowLocked ? " is-primary" : ""),
      text: this.eyeballFollowLocked ? Fv.menuEyeballFollowOff : Fv.menuEyeballFollowOn,
      attr: { role: "button", tabindex: "0", "data-v25": "follow" },
    });
    followBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleEyeballFollow();
      this.jellyPopEl.addClass("is-hidden");
    });
    const undoN = this.repairUndoSnap?.entries.length || 0;
    if (undoN > 0) {
      const rounds = Math.min(MAX_UNDO_ROUNDS, Math.max(1, this.repairUndoRounds));
      const undoBtn = actions.createDiv({
        cls: "t1p-ip-btn t1p-v25-undo",
        attr: { role: "button", tabindex: "0", "data-v25": "undo", title: Fv.btnUndo(undoN) + " · " + getRuntimeStrings(this.getLang()).undoStackBadge(rounds) },
      });
      setIcon(undoBtn.createSpan({ cls: "t1p-v25-act-ico" }), "rotate-ccw");
      undoBtn.createSpan({ text: rounds + "/" + MAX_UNDO_ROUNDS });
      undoBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.jellyPopEl.addClass("is-hidden");
        void this.handleUndoRepair();
      });
    }

    const reportBtn = actions.createDiv({
      cls: "t1p-ip-btn",
      text: getFeatureStrings(this.getLang()).btnGenBattleReport,
      attr: { role: "button", tabindex: "0" },
    });
    reportBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.jellyPopEl.addClass("is-hidden");
      void this.manager.generateRoundBattleReport(snap);
    });

    const hostW = this.hostEl.clientWidth || 900;
    const hostH = this.hostEl.clientHeight || 600;
    const left = Math.max(12, Math.min(hostW - 310, mx + 18));
    this.jellyPopEl.style.left = `${Math.round(left)}px`;
    this.jellyPopEl.style.maxHeight = `${Math.max(160, hostH - 24)}px`;
    this.jellyPopEl.removeClass("is-hidden");
    const popH = this.jellyPopEl.offsetHeight || 280;
    const top = Math.max(12, Math.min(hostH - popH - 12, my - 24));
    this.jellyPopEl.style.top = `${Math.round(top)}px`;
  }

  private syncCodexReplayBar(): void {
    const active = this.codexJellyfish.isReplaying();
    this.codexReplayBarEl.toggleClass("is-hidden", !active);
    if (!active) return;
    const prog = Math.round(this.codexJellyfish.getReplayProgress() * 100);
    this.codexReplaySliderEl.value = String(prog);
    const loads = this.codexJellyfish.getHistoryLoads();
    const n = this.v25WaveBars.length;
    for (let i = 0; i < n; i++) {
      const v = loads.length ? loads[Math.min(loads.length - 1, Math.floor((i / n) * loads.length))] || 0 : 0;
      const bar = this.v25WaveBars[i];
      bar.style.height = Math.round(3 + Math.max(0, Math.min(1, v)) * 19) + "px";
      bar.toggleClass("is-played", (i / n) * 100 < prog);
    }
    this.codexReplayPauseBtn.setText(this.codexJellyfish.isReplayPaused() ? "▶" : "⏸");
    this.codexReplayLabelEl.setText(getFeatureStrings(this.getLang()).replayBarLabel(prog));
  }

  private handleHostPointerDown(e: PointerEvent): void {
    if (this.destroyed || e.button !== 0 || this.lastCoords.size === 0) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest(`.t1p-dock, .t1p-popover, ${CHROME_EXCLUSION}, .t1p-hover-card, .t1p-codex-replay-bar`)) {
      return;
    }
    const rect = this.hostEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (e.shiftKey) {
      const bestId = this.findNearestNodeAt(x, y);
      if (bestId) {
        e.preventDefault();
        e.stopPropagation();
        if (this.eyeballFollowLocked) {
          this.eyeballFollowLocked = false;
          this.eyeballFollowVelX = 0;
          this.eyeballFollowVelY = 0;
          this.codexJellyfish.setFollowLocked(false);
        }
        this.dragNodeId = bestId;
        this.dragDropCore = false;
        this.dragDropBotId = null;
        this.dragDropEyeball = false;
        this.dragCursorPt = { x, y };
        this.manualPanStartPt = null;
        this.hideHoverCard();
        this.wakeLoop();
        return;
      }
    }

    this.dragNodeId = null;
    this.dragDropBotId = null;
    this.dragDropEyeball = false;
    this.dragCursorPt = null;
    this.manualPanStartPt = !this.codexJellyfish.hitTest(x, y) ? { x, y } : null;
    this.gargantuaDownPt = { x, y };
  }

  private handleHostPointerMove(e: PointerEvent): void {
    if (this.destroyed) return;
    if (this.manualPanStartPt && this.eyeballFollowLocked) {
      const rect = this.hostEl.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      if (Math.hypot(mx - this.manualPanStartPt.x, my - this.manualPanStartPt.y) > 8) {
        this.eyeballFollowLocked = false;
        this.eyeballFollowVelX = 0;
        this.eyeballFollowVelY = 0;
        this.manualPanStartPt = null;
        this.codexJellyfish.setFollowLocked(false);
      }
    }
    if (!this.dragNodeId) return;
    const rect = this.hostEl.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    this.dragCursorPt = { x: cx, y: cy };

    const elUnder = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const cardEl = elUnder?.closest<HTMLElement>(".t1p-card[data-bot-id]") || null;
    const hitBotId = cardEl?.getAttribute("data-bot-id") || null;
    const hitEyeball = !hitBotId && Boolean(this.codexJellyfish.hitTest(cx, cy));

    if (hitBotId !== this.dragDropBotId) {
      this.hostEl.querySelectorAll(".t1p-card.is-drop-target").forEach((el) => el.removeClass("is-drop-target"));
      this.dragDropBotId = hitBotId;
      if (cardEl) cardEl.addClass("is-drop-target");
    }
    this.dragDropEyeball = hitEyeball;
    const g = this.gargantuaScreen;
    this.dragDropCore = !hitBotId && !hitEyeball && Boolean(g && hitTestCore(cx, cy, g.sx, g.sy, Math.max(g.hitR, g.horizonR * 1.6)));
    this.wakeLoop();
  }

  private handleHostPointerUp(_e: PointerEvent): void {
    this.manualPanStartPt = null;
    if (!this.dragNodeId) return;
    const nodeId = this.dragNodeId;
    const botId = this.dragDropBotId;
    const droppedOnEyeball = this.dragDropEyeball;
    const droppedOnCore = this.dragDropCore;
    this.dragDropCore = false;
    this.dragNodeId = null;
    this.dragDropBotId = null;
    this.dragDropEyeball = false;
    this.dragCursorPt = null;
    this.hostEl.querySelectorAll(".t1p-card.is-drop-target").forEach((el) => el.removeClass("is-drop-target"));

    if (botId) {
      const bot = this.manager.getAgents().find((a) => a.id === botId);
      if (bot) {
        void dispatchNodesToBot(this.manager.getApp(), bot, [nodeId], undefined, this.getLang());
        this.crossPulse.push(
          bot.id,
          "dispatch",
          getFeatureStrings(this.getLang()).pulseDispatch(bot.name),
          3000,
          "send",
          nodeId
        );
        this.wakeLoop();
      }
    } else if (droppedOnEyeball) {
      this.summonEyeballToNode(nodeId);
    } else if (droppedOnCore) {
      this.manager.v25Snooze.snooze(nodeId, Date.now());
      this.v25CoreAt = 0;
      this.gargantuaDownPt = null;
      this.v25SuppressClickUntil = Date.now() + 400;
      new Notice(getV24Strings(this.v24Lang()).snoozed, 2800);
      this.warRoom?.sync();
      this.wakeLoop();
    }
  }
  private getLang(): LangCode {
    const pref = this.manager.getSettings().language;
    if (pref && SUPPORTED_LANGS.some((l) => l.code === pref)) return pref as LangCode;
    if (pref === "auto") {
      const raw =
        (typeof window !== "undefined" && window.localStorage?.getItem("language")) ||
        (typeof navigator !== "undefined" && navigator.language) ||
        "";
      const lower = raw.toLowerCase();
      if (SUPPORTED_LANGS.some((l) => lower.startsWith(l.code))) return resolveLang(pref);
    }
    return "zh";
  }


  private v24Lang(): string {
    let obs = "";
    try {
      obs = (window as unknown as { localStorage?: Storage }).localStorage?.getItem("language") || document.documentElement.lang || "";
    } catch {
      obs = "";
    }
    return resolveV24Lang(this.manager.getSettings().language, obs);
  }

  private v24LegendSig = "";

  /** Live graph renderer (nodes + camera), or null. */
  private graphRenderer(): { scale?: number; panX?: number; panY?: number } | null {
    try {
      return (this.leaf.view as unknown as { renderer?: { scale?: number; panX?: number; panY?: number } })?.renderer ?? null;
    } catch {
      return null;
    }
  }

  /** CSS px per world unit, consistent with graphWorldToScreen (renderer.scale * invRatio). */
  private graphWorldToCssScale(): number {
    const r = this.graphRenderer();
    if (!this.frameCanvasMetrics) this.captureFrameCanvasMetrics();
    const m = this.frameCanvasMetrics;
    if (r && m && typeof r.scale === "number" && Number.isFinite(r.scale) && r.scale > 0) return r.scale * m.invRatio;
    return Math.max(0.01, this.readGraphScale());
  }

  private drawGargantuaUnderlay(isDarkTheme: boolean, perfNow: number, frozen: boolean): void {
    const ctx = this.gargantuaCtx;
    if (!ctx) return;
    const w = this.lastCanvasWidth;
    const h = this.lastCanvasHeight;
    ctx.clearRect(0, 0, w, h);
    this.gargantuaCanvasEl.removeClass("is-hidden");
    const S = getV24Strings(this.v24Lang());

    // 1. Fixed world-space anchor.
    const anchor = this.gargantuaWorldAnchor;

    // 2. Project into screen every frame; size follows live zoom.
    const proj = this.graphWorldToScreen(anchor);
    const worldScale = this.graphWorldToCssScale();
    const zoom = proj ? worldScale : this.readGraphScale();
    const center = proj ?? { x: w / 2, y: h / 2 };
    const frame = this.gargantua.layoutAt(w, h, center.x, center.y, zoom);
    this.gargantuaScreen = {
      sx: center.x,
      sy: center.y,
      horizonR: frame.horizonR,
      hitR: Math.max(14, frame.horizonR * 1.35),
      scale: zoom,
    };

    this.gargantua.draw(ctx, {
      width: w,
      height: h,
      isDarkTheme,
      perfNow,
      frozen,
      l3Label: S.l3Orbit,
      onReady: () => this.wakeLoop(),
      center: { x: center.x, y: center.y },
      graphScale: zoom,
      hoverBoost: this.gargantuaHover,
      haloAmber: this.v25HaloValue(perfNow),
    });
    this.syncGargantuaPill(S.recycled + " " + this.manager.v25Recycle.lastHour(Date.now()) + " · " + S.corePill);
  }

  private v25Rgb(hex: string): [number, number, number] {
    const [r, g, b] = rgbOf(hex).split(",").map((v) => Number(v.trim()));
    return [r, g, b];
  }

  private v25Core: { l1: number; l2: number; l3: number; health: number } = { l1: 0, l2: 0, l3: 0, health: 100 };
  private v25CoreAt = 0;
  private v25CoreSummary(): { l1: number; l2: number; l3: number; health: number } {
    const now = Date.now();
    if (now - this.v25CoreAt >= 1000) {
      this.v25CoreAt = now;
      const wm = this.buildWarRoomModel();
      this.v25Core = warRoomSummary(wm.items, wm.totalNotes);
    }
    return this.v25Core;
  }

  private v25HaloValue(perfNow: number): number {
    this.v25Halo.set(haloAmberMix(this.v25CoreSummary().health), perfNow);
    return this.v25Halo.value(perfNow);
  }

  public addV25Recycle(records: ActivityRecord[]): void {
    const at = performance.now();
    let i = 0;
    for (const r of records) {
      const p = this.manager.resolveVaultPath(r.notePath || "");
      if (!p || !this.lastCoords.has(p) || this.v25Protected(p)) continue;
      this.v25Particles.push({ from: p, at, kind: "recycle", delay: i * 120 });
      if (++i >= 8) break;
    }
    if (this.v25Particles.length > 24) this.v25Particles.splice(0, this.v25Particles.length - 24);
    this.wakeLoop();
  }

  private renderV25CoreMarks(ctx: CanvasRenderingContext2D, coords: Map<string, { x: number; y: number }>, perfNow: number, dark: boolean): boolean {
    const g = this.gargantuaScreen;
    if (!g) return false;
    const pal = v25Palette(dark);
    const c = { x: g.sx, y: g.sy };
    const counts = this.v25CoreSummary();
    drawPendingRing(ctx, c, g.horizonR, counts, pal);
    if (this.gargantuaHover || this.dragDropCore) drawCoreHover(ctx, c, g.horizonR, this.dragDropCore ? pal.warn : pal.read);
    const t = performance.now();
    this.v25Particles = this.v25Particles.filter((p) => t - p.at - p.delay < PARTICLE_MS);
    for (const p of this.v25Particles) {
      const from = coords.get(p.from);
      const u = (t - p.at - p.delay) / PARTICLE_MS;
      if (from && u >= 0) drawParticle(ctx, from, c, u, p.kind, pal);
    }
    return this.v25Particles.length > 0 || this.v25Halo.moving(perfNow) || counts.l1 + counts.l2 + counts.l3 > 0;
  }

  private renderV25HealBeam(ctx: CanvasRenderingContext2D, coords: Map<string, { x: number; y: number }>, now: number, dark: boolean): boolean {
    const h = this.v25Heal;
    if (!h) return false;
    const u = (now - h.at) / REPAIR_RIPPLE_MS;
    if (u >= 1) { this.v25Heal = null; return false; }
    const eye = this.codexJellyfish.isVisible() ? this.codexJellyfish.getBrainScreenPoint() : null;
    if (!eye) return true;
    const R = this.codexJellyfish.getEyeballScreenRadius() || EYEBALL_RADIUS;
    for (const p of h.paths) {
      const pt = coords.get(p);
      if (!pt) continue;
      const body = this.v25BodyR(p) + 2;
      const ends = trimEnds(eye, pt, R * 0.8, body);
      if (!ends) continue;
      const t = Math.max(0, u);
      const live = this.v25Budget.take();
      const tnow = live ? performance.now() : 0;
      // Section 20: extend 0.18s from the root, retract along the same curve in the last 0.22s.
      const el = Math.max(0, now - h.at);
      const idx = h.paths.indexOf(p);
      let reach = vesselExtendEase((el - idx * VESSEL_STAGGER_MS) / VESSEL_EXTEND_MS);
      let a = 1;
      const retractStart = REPAIR_RIPPLE_MS - VESSEL_RETRACT_MS;
      if (el > retractStart) {
        const ru = (el - retractStart - (h.paths.length - 1 - idx) * VESSEL_STAGGER_MS * 0.5) / VESSEL_RETRACT_MS;
        reach *= vesselRetractRemain(ru);
        a = vesselRetractAlpha(ru);
      }
      if (reach <= 0.005) continue;
      drawVessel(ctx, { pts: vesselCurve(ends[0], ends[1], "heal", tnow, p.length, reach), style: "heal", dark, width: vesselWidth(R), alpha: a, now: tnow, seed: p.length, reach, concurrent: h.paths.length });
      if (reach >= 0.999) drawHealWrap(ctx, pt, body, eye, dark, a, tnow);
      // Section 22: the touch flash starts once the vessel is fully extended and plays its full 0.32s.
      if (el < retractStart) drawTouchFlash(ctx, pt, body, el - idx * VESSEL_STAGGER_MS - VESSEL_EXTEND_MS, dark ? "#34d399" : "#059669", a);
    }
    return true;
  }

  private renderV25EyeMarks(ctx: CanvasRenderingContext2D, coords: Map<string, { x: number; y: number }>, now: number, dark: boolean): boolean {
    if (!this.codexJellyfish.isVisible()) return false;
    const eye = this.codexJellyfish.getBrainScreenPoint();
    if (!eye) return false;
    const R = this.codexJellyfish.getEyeballScreenRadius() || EYEBALL_RADIUS;
    const pal = v25Palette(dark);
    let moving = false;
    const take = now - this.v25TakeoverAt;
    if (this.v25TakeoverAt && take < 1200) {
      const a = Math.min(1, take / 180) * (take > 800 ? (1200 - take) / 400 : 1);
      drawEyeArc(ctx, eye, R, 1, pal.write, pal, a);
      moving = true;
    }
    if (this.patrolActive && this.patrolInspectNodes.length > 0) {
      const total = this.patrolInspectNodes.length;
      const t = performance.now();
      const done = patrolVisualRevealTimes(this.patrolCompletedOrder).filter((x) => x <= t).length;
      const frac = this.patrolPhase === "glide" || this.patrolPhase === "extend" ? 0 : done / total;
      drawEyeArc(ctx, eye, R, frac, this.v25L2 ? pal.warn : pal.ok, pal, 0.9);
    }
    if (this.v25L2) {
      // Section 18: pending confirmation is shown by the eyeball itself (no vessel).
      moving = true;
    }
    return moving;
  }

  /** Pointer is over the black-hole core and not over a real Obsidian note node. */
  private gargantuaHitAt(x: number, y: number): boolean {
    const g = this.gargantuaScreen;
    if (!g || !hitTestCore(x, y, g.sx, g.sy, g.hitR)) return false;
    return !this.findNearestNodeAt(x, y, Math.max(10, this.getScaledNodeHitRadius()));
  }

  private syncGargantuaPill(text: string): void {
    const el = this.gargantuaPillEl;
    const g = this.gargantuaScreen;
    if (!el) return;
    if (!this.gargantuaHover || !g) {
      el.addClass("is-hidden");
      return;
    }
    if (this.gargantuaPillSig !== text) {
      this.gargantuaPillSig = text;
      el.setText(text);
    }
    const w = this.lastCanvasWidth;
    const h = this.lastCanvasHeight;
    const left = Math.max(6, Math.min(w - 6 - el.offsetWidth, g.sx - el.offsetWidth / 2));
    let top = g.sy - g.horizonR * 2.2 - el.offsetHeight - 8;
    if (top < 6) top = Math.min(h - el.offsetHeight - 6, g.sy + g.horizonR * 2.2 + 8);
    el.style.left = Math.round(left) + "px";
    el.style.top = Math.round(top) + "px";
    el.removeClass("is-hidden");
  }

  private setGargantuaHover(on: boolean): void {
    if (this.gargantuaHover === on) return;
    this.gargantuaHover = on;
    this.hostEl.toggleClass("is-gargantua-hover", on);
    if (!on) this.gargantuaPillEl?.addClass("is-hidden");
    this.wakeLoop();
  }

  private syncV24Chrome(): void {
    if (this.destroyed || !this.gargantuaLegendEl) return;
    const S = getV24Strings(this.v24Lang());
    const sig = this.v24Lang();
    if (sig !== this.v24LegendSig) {
      this.v24LegendSig = sig;
      const el = this.gargantuaLegendEl;
      el.empty();
      const items: Array<[string, string]> = [
        ["is-active", S.legendActive], ["is-healed", S.legendHealed], ["is-stalled", S.legendStalled],
        ["is-conflict", S.legendConflict], ["is-recur", S.legendRecur], ["is-l3", "🔒 " + S.legendL3], ["is-core", S.legendCore],
      ];
      for (const [cls, label] of items) {
        const it = el.createSpan({ cls: "t1p-v24-legend-item" });
        it.createSpan({ cls: "t1p-v24-legend-dot " + cls });
        it.createSpan({ text: label });
      }
    }
    this.warRoom?.sync();
  }

  private buildWarRoomModel(): WarRoomModel {
    const settings = this.manager.getSettings();
    const custom = settings.protectedPaths || [];
    const items: WarRoomItem[] = [];
    const seen = new Set<string>();
    const report = this.repairReport || this.ambientHealth;
    const byPath = new Map<string, { tier: string; titles: string[] }>();
    for (const iss of report?.issues || []) {
      const cur = byPath.get(iss.path) || { tier: iss.tier, titles: [] };
      if (iss.tier === "blocked") cur.tier = "blocked";
      else if (iss.tier === "confirm" && cur.tier !== "blocked") cur.tier = "confirm";
      cur.titles.push(iss.title || iss.code);
      byPath.set(iss.path, cur);
    }
    const p1 = this.manager.phase1;
    if (p1) {
      for (const [path, fs] of p1.findings.entries()) {
        const cur = byPath.get(path) || { tier: "auto", titles: [] };
        if (fs.some((f) => f.severity === "alert")) cur.tier = cur.tier === "auto" ? "confirm" : cur.tier;
        for (const f of fs) cur.titles.push(f.check);
        byPath.set(path, cur);
      }
      for (const c of p1.getConflicts()) {
        const cur = byPath.get(c.path) || { tier: "confirm", titles: [] };
        cur.tier = "confirm";
        cur.titles.push(getV24Strings(this.v24Lang()).conflict);
        byPath.set(c.path, cur);
      }
    }
    const S = getV24Strings(this.v24Lang());
    for (const [path, v] of byPath) {
      if (this.manager.v25Snooze.isSnoozed(path, Date.now())) continue;
      const l3 = isL3UuidProjectPath(path) || isL3Mc04LockedFile(path) || isPathProtected(path, custom);
      const tier: WarRoomItem["tier"] = l3 ? "l3" : v.tier === "auto" ? "l1" : "l2";
      seen.add(path);
      items.push({
        path,
        label: (path.split("/").pop() || path).replace(/\.md$/i, ""),
        tier,
        badge: tier === "l3" ? S.readOnly : v.titles[0] || (tier === "l1" ? S.l1Short : S.l2Short),
        score: tier === "l3" ? 0 : scoreForSeverity(v.tier !== "auto"),
      });
    }
    // L3 built-in protected objects present in the Vault (shown as locked, never actionable)
    let uuidShown = false;
    let mc04 = 0;
    try {
      for (const f of this.manager.getApp().vault.getMarkdownFiles()) {
        if (seen.has(f.path)) continue;
        if (!uuidShown && isL3UuidProjectPath(f.path)) {
          uuidShown = true;
          items.push({ path: f.path, label: "Vault/…/" + S.l3Uuid, tier: "l3", badge: S.readOnly, score: 0 });
        } else if (mc04 < 2 && isL3Mc04LockedFile(f.path)) {
          mc04++;
          items.push({ path: f.path, label: (f.path.split("/").pop() || f.path).replace(/\.md$/i, ""), tier: "l3", badge: S.readOnly, score: 0 });
        }
      }
    } catch {
      // ignore
    }
    const order = { l2: 0, l1: 1, l3: 2 } as const;
    items.sort((a, b) => order[a.tier] - order[b.tier]);

    const now = Date.now();
    const trail = Array.from({ length: 12 }, () => ({ read: 0, write: 0, error: 0 }));
    let read = 0, write = 0;
    for (const a of this.manager.getActivityTrail()) {
      const age = now - a.ts;
      if (age < 0 || age > 3600_000) continue;
      const idx = Math.min(11, 11 - Math.floor(age / 300_000));
      if (a.isError) trail[idx].error++;
      else if (a.direction === "write") { trail[idx].write++; write++; }
      else { trail[idx].read++; read++; }
    }
    const undo = (this.repairUndoSnap?.entries || []).map((e) => ({ ts: this.repairUndoSnap?.createdAt || now, path: e.path, before: null, after: null }));
    let totalNotes = report?.totalNotes || 0;
    try { totalNotes = totalNotes || this.manager.getApp().vault.getMarkdownFiles().length; } catch { /* ignore */ }
    return {
      lang: this.v24Lang(),
      totalNotes,
      items,
      trail,
      undo,
      canUndo: Boolean(this.repairUndoSnap && this.repairUndoSnap.entries.length > 0),
      customProtected: custom,
      daily: { read, write, fix: undo.length },
    };
  }

  private async exportV24Diagnostics(): Promise<void> {
    const m = this.buildWarRoomModel();
    const payload = {
      plugin: "bigbboy-agent-pulse-ui",
      version: this.manager.getVersion(),
      generatedAt: new Date().toISOString(),
      totalNotes: m.totalNotes,
      queue: m.items.map((i) => ({ path: i.path, tier: i.tier })),
      trail: m.trail,
      daily: m.daily,
    };
    const text = redactExportText(JSON.stringify(payload, null, 2));
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // clipboard unavailable: nothing is written to disk
    }
    new Notice(getV24Strings(this.v24Lang()).exportDiag);
  }

  private async switchLanguageLive(lang: LangCode): Promise<void> {
    const settings = this.manager.getSettings();
    settings.language = lang;
    await this.manager.saveSettings();
    this.syncDomState();
    this.syncV24Chrome();
    if (this.repairModeOpen) {
      this.repairLastSummary = "";
      await this.runRepairScan(false);
    }
    this.wakeLoop();
  }

  private pickRepairBotId(kind: "scan" | "heal" | "blocked"): string | null {
    const agents = this.manager.getAgents();
    if (agents.length === 0) return null;
    if (kind === "blocked") {
      return (agents.find((a) => /A03|复核|风控|A04/i.test(a.id + a.name)) || agents[0]).id;
    }
    if (kind === "scan") {
      return (agents.find((a) => /E03|E04|知识|测试/i.test(a.id + a.name)) || agents[0]).id;
    }
    return (agents.find((a) => /E01|A01|工程|总/i.test(a.id + a.name)) || agents[0]).id;
  }

  private emitRepairBubbleChoreography(kind: "scan" | "heal" | "blocked", count: number): void {
    const F = getFeatureStrings(this.getLang());
    const botId = this.pickRepairBotId(kind);
    if (!botId) return;
    this.dock.setRepairPhase(kind, [botId]);
    if (kind === "scan") {
      this.crossPulse.push(botId, "scan", F.pulseScan(count));
    } else if (kind === "heal") {
      this.crossPulse.push(botId, "heal", F.pulseHeal(count));
    } else {
      this.crossPulse.push(botId, "shield", F.pulseRedShield(count));
    }
  }


  private async toggleRepairMode(): Promise<void> {
    this.repairModeOpen = !this.repairModeOpen;
    this.repairPanelEl.toggleClass("is-hidden", !this.repairModeOpen);
    this.syncDomState();
    if (!this.repairModeOpen) {
      this.dock.setRepairPhase("idle");
      this.wakeLoop();
      return;
    }
    this.jellyPopEl.addClass("is-hidden");
    this.botLedgerEl.addClass("is-hidden");
    this.repairLastSummary = "";
    await this.v25LoadUndo();
    await this.runRepairScan(true);
  }

  private closeRepairPanel(): void {
    this.repairModeOpen = false;
    this.dock.setRepairPhase("idle");
    this.repairPanelEl.addClass("is-hidden");
    const settings = this.manager.getSettings();
    if (settings.showHealthAudit) {
      settings.showHealthAudit = false;
      void this.manager.saveSettings();
    }
    this.syncDomState();
    this.wakeLoop();
  }

  private async runRepairScan(triggerJellySweep = false, manual = false): Promise<void> {
    if (this.isRepairScanning) {
      if (manual) return;
      await this.repairScanPromise;
      if (this.destroyed || !this.repairModeOpen || this.isRepairScanning) return;
    }
    this.isRepairScanning = true;
    const job = this.performRepairScan(triggerJellySweep, manual);
    this.repairScanPromise = job;
    await job;
  }

  private async performRepairScan(triggerJellySweep: boolean, manual: boolean): Promise<void> {
    const lang = this.getLang();
    const F = getFeatureStrings(lang);
    try {
      this.dock.setRepairPhase("scan");
      this.renderRepairPanel();
      if (manual) {
        // Let the scanning state paint before the scan work starts.
        await new Promise<void>((resolve) => window.setTimeout(resolve, 180));
      }
      const settings = this.manager.getSettings();
      const report = await scanVaultForRepair(this.manager.getApp(), settings.protectedPaths || [], lang);
      if (this.destroyed) return;
      this.repairReport = report;
      this.ambientHealth = report;
      this.ambientHealthScannedAt = Date.now();
      this.healthCacheAt = 0;

      if (manual) {
        this.repairLastSummary = ix(lang, "rescanDone", report.totalNotes, report.counts.confirm, formatHms(Date.now()));
        new Notice(this.repairLastSummary, 3200);
      }

      if (triggerJellySweep && report.issues.length > 0) {
        this.emitRepairBubbleChoreography("scan", report.counts.total);
        const topPaths = Array.from(report.nodeSeverity.keys()).slice(0, 6);
        this.codexJellyfish.ingestSignal({
          state: "reading",
          targets: topPaths.map((path) => ({ query: path, mode: "read" as const })),
          label: F.jellyScanLabel(report.counts.total, report.counts.auto, report.counts.confirm, report.counts.blocked),
          isTest: false,
        });
        if (report.counts.blocked > 0) {
          this.scheduleTimeout(() => {
            if (!this.repairModeOpen) return;
            this.emitRepairBubbleChoreography("blocked", report.counts.blocked);
            this.wakeLoop();
          }, 1150);
        }
      } else if (report.counts.blocked > 0) {
        this.dock.setRepairPhase("blocked");
      } else {
        this.dock.setRepairPhase("idle");
      }
    } catch (err) {
      const msg = ix(lang, "actionFailed", err instanceof Error ? err.message : String(err));
      this.repairLastSummary = msg;
      new Notice(msg, 4000);
      if (!this.destroyed) this.dock.setRepairPhase("idle");
    } finally {
      this.isRepairScanning = false;
      this.repairScanPromise = null;
      if (!this.destroyed) {
        if (!this.repairModeOpen) this.dock.setRepairPhase("idle");
        try {
          this.renderRepairPanel();
        } catch {
          // keep the guard released even if the panel cannot be redrawn
        }
        this.wakeLoop();
      }
    }
  }

  private vaultStamps(): VaultFileStamp[] {
    return this.manager.getApp().vault.getMarkdownFiles().map((f) => ({ path: f.path, mtime: f.stat.mtime }));
  }

  private getHealthOverlays(force = false): { heat: Map<string, number>; missing: MissingOverlay; orphans: Set<string> } {
    const now = Date.now();
    const report = this.healthSource();
    if (force || !this.healthMissing || report !== this.healthCacheReport || now - this.healthCacheAt > 1000) {
      this.healthCacheAt = now;
      this.healthCacheReport = report;
      this.healthHeat = buildHeatOverlay(this.manager.getNodeHeatMap(), this.vaultStamps(), now).heat;
      this.healthMissing = buildMissingOverlay(
        this.manager.getMissingLinkCandidates(),
        report,
        this.manager.getApp().metadataCache.unresolvedLinks
      );
      this.healthOrphans = buildOrphanOverlay(this.manager.getOrphanNodeIds(), report);
    }
    return { heat: this.healthHeat, missing: this.healthMissing, orphans: this.healthOrphans };
  }

  private activeHealthView(): HealthView | null {
    const s = this.manager.getSettings();
    if (s.showHeatmap) return "heat";
    if (s.showMissingLinks) return "missing";
    if (s.showOrphans) return "orphan";
    return null;
  }

  private currentHealthSig(): string {
    return `${this.activeHealthView() || "off"}|${this.getLang()}`;
  }

  private selectHealthView(view: HealthView): void {
    const s = this.manager.getSettings();
    const next = this.activeHealthView() === view ? null : view;
    for (const v of Object.keys(HEALTH_FLAGS) as HealthView[]) s[HEALTH_FLAGS[v]] = v === next;
    void this.manager.saveSettings();
    this.healthCacheAt = 0;
    this.renderRepairPanel();
    this.manager.broadcastDomSync();
    this.wakeLoop();
  }

  private focusHealthItem(item: HealthListItem, open: boolean): void {
    const resolved = this.manager.resolveVaultPath(item.path);
    this.panToNote(item.path);
    if (open || !this.lastCoords.has(resolved)) {
      this.manager.openNoteByPath(item.path, typeof item.line === "number" ? item.line + 1 : undefined);
    }
  }

  private renderHealthList(wrap: HTMLElement, view: HealthView, items: HealthListItem[], lang: LangCode): void {
    const list = wrap.createDiv({ cls: `t1p-health-list is-${view}` });
    const F = getFeatureStrings(lang);
    for (const item of items.slice(0, 60)) {
      const row = list.createDiv({ cls: "t1p-health-item", attr: { "data-path": item.path } });
      const txt = row.createDiv({
        cls: "t1p-health-item-txt",
        attr: { role: "button", tabindex: "0", title: ix(lang, "cellLocate", item.path) },
      });
      txt.createSpan({ cls: "t1p-health-item-name", text: item.label });
      txt.createSpan({ cls: "t1p-health-item-detail", text: item.detail });
      row.addEventListener("click", (e) => {
        e.stopPropagation();
        this.focusHealthItem(item, e.ctrlKey || e.metaKey);
      });
      const openBtn = row.createDiv({ cls: "t1p-ip-mini t1p-health-item-open", text: F.btnOpen, attr: { role: "button", tabindex: "0" } });
      openBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.focusHealthItem(item, true);
      });
    }
    if (items.length > 60) list.createDiv({ cls: "t1p-ip-empty", text: F.truncNotice(60, items.length) });
  }

  private async handleRunAutoFix(): Promise<void> {
    if (!this.repairReport) return;
    const lang = this.getLang();
    const F = getFeatureStrings(lang);
    const beforeTotal = this.repairReport.counts.total;
    const beforeIssues = this.repairReport.issues.slice();
    const beforeScores = this.v25Scores(beforeIssues.map((i) => i.path));
    const settings = this.manager.getSettings();
    this.dock.setRepairPhase("heal");
    const res = await applyAutoFixes(
      this.manager.getApp(),
      this.repairReport,
      settings.protectedPaths || []
    );

    if (res.fixedCount === 0) {
      this.repairLastSummary = F.noAutoLeftMsg;
      this.dock.setRepairPhase(this.repairReport.counts.blocked > 0 ? "blocked" : "idle");
      this.renderRepairPanel();
      return;
    }

    this.repairUndoSnap = res.undoSnapshot;
    await this.v25LoadUndo();

    this.emitRepairBubbleChoreography("heal", res.fixedCount);
    this.codexJellyfish.ingestSignal({
      state: "writing",
      targets: res.fixedPaths.slice(0, 6).map((path) => ({ query: path, mode: "write" as const })),
      label: F.jellyHealLabel(res.fixedCount, res.fixedPaths.length),
      isTest: false,
    });

    // Mandatory post-fix re-scan verification (anti-fake-PASS closure)
    const afterReport = await scanVaultForRepair(this.manager.getApp(), settings.protectedPaths || [], lang);
    this.repairReport = afterReport;
    this.ambientHealth = afterReport;
    this.ambientHealthScannedAt = Date.now();
    await this.verifyRepairs(res.fixedPaths, beforeIssues, afterReport, beforeScores);
    const remUnauto = afterReport.counts.confirm + afterReport.counts.blocked;
    this.repairLastSummary = F.autoFixResult(res.fixedCount, res.fixedPaths.length, beforeTotal, afterReport.counts.total, remUnauto);
    if (remUnauto > 0 && afterReport.counts.auto === 0 && this.repairFilter === "auto") {
      this.repairFilter = "all";
    }
    this.scheduleTimeout(() => {
      if (!this.repairModeOpen) return;
      this.dock.setRepairPhase(afterReport.counts.blocked > 0 ? "blocked" : "idle");
    }, 1500);
    this.renderRepairPanel();
    this.wakeLoop();
  }

  private async handleApplyYellowCandidate(
    issue: RepairIssue,
    cand: RepairCandidateAction
  ): Promise<void> {
    const lang = this.getLang();
    const F = getFeatureStrings(lang);
    const settings = this.manager.getSettings();
    const beforeIssues = (this.healthSource()?.issues || [issue]).slice();
    const beforeScores = this.v25Scores([issue.path]);
    let res: Awaited<ReturnType<typeof applyYellowCandidate>>;
    try {
      res = await applyYellowCandidate(
        this.manager.getApp(),
        issue,
        cand,
        settings.protectedPaths || [],
        this.repairUndoSnap
      );
    } catch (err) {
      new Notice(ix(lang, "actionFailed", err instanceof Error ? err.message : String(err)), 4000);
      return;
    }
    if (!res.ok) {
      new Notice(ix(lang, "fixFailed"), 3200);
      return;
    }
    this.repairUndoSnap = res.undoSnapshot;
    await this.v25LoadUndo();
    this.emitRepairBubbleChoreography("heal", 1);
    this.codexJellyfish.ingestSignal({
      state: "writing",
      targets: [{ query: issue.path, mode: "write" }],
      label: F.jellySingleFixLabel(`${issue.title} (${cand.label})`),
      isTest: false,
    });
    const before = this.repairReport?.counts.total ?? 0;
    const afterReport = await scanVaultForRepair(this.manager.getApp(), settings.protectedPaths || [], lang);
    this.repairReport = afterReport;
    this.ambientHealth = afterReport;
    this.ambientHealthScannedAt = Date.now();
    await this.verifyRepairs([issue.path], beforeIssues, afterReport, beforeScores);
    this.repairLastSummary = F.yellowFixResult(issue.title, before, afterReport.counts.total);
    this.renderRepairPanel();
    this.wakeLoop();
  }

  private async v25LoadUndo(): Promise<void> {
    const hist = await loadUndoHistoryFromPluginDir(this.manager.getApp());
    if (this.destroyed) return;
    if (hist.length > 0) {
      this.repairUndoSnap = hist[hist.length - 1];
      this.repairUndoRounds = hist.length;
    } else {
      this.repairUndoRounds = this.repairUndoSnap?.entries.length ? 1 : 0;
    }
  }

  private async handleUndoRepair(): Promise<void> {
    const F = getFeatureStrings(this.getLang());
    await this.v25LoadUndo();
    const paths = (this.repairUndoSnap?.entries || []).map((en) => en.path);
    for (const p of paths) {
      this.manager.v25Recurrence.forget(p);
      // An undone repair is not re-applied automatically in this session.
      this.manager.v25L1Tried.add(p);
    }
    const restored = await undoLastRepair(this.manager.getApp(), this.repairUndoSnap, this.manager.getSettings().protectedPaths || []);
    this.repairUndoSnap = null;
    await this.v25LoadUndo();
    if (restored > 0) {
      this.repairLastSummary = F.undoResult(restored);
      if (this.repairModeOpen) await this.runRepairScan(false);
      else {
        this.repairReport = null;
        await this.refreshAmbientHealth(true);
        new Notice(this.repairLastSummary, 3000);
      }
      if (this.manager.phase1) void this.manager.phase1.inspectPaths(paths, false);
    } else {
      this.repairLastSummary = F.undoEmpty;
      if (this.repairModeOpen) this.renderRepairPanel();
      else new Notice(this.repairLastSummary, 2600);
    }
    this.wakeLoop();
  }

  /** Opt-in L1 auto-repair: only existing mechanical fixes, through the repair engine and its undo stack. */
  public async runV25L1Auto(): Promise<void> {
    const settings = this.manager.getSettings();
    const m = this.manager;
    if (settings.enableL1AutoRepair !== true || this.destroyed || m.v25L1Busy || this.repairModeOpen) return;
    if (m.isTestLoopRunning() || m.isReplaying() || m.isFrozen()) return;
    const now = Date.now();
    const gap = this.ambientHealthDirty || this.v25L1Pending ? 15000 : 120000;
    if (now - m.v25L1At < gap) return;
    this.v25L1Pending = false;
    m.v25L1At = now;
    m.v25L1Busy = true;
    try {
      const app = m.getApp();
      const prot = settings.protectedPaths || [];
      const report = await scanVaultForRepair(app, prot, this.getLang());
      if (this.destroyed || m.getSettings().enableL1AutoRepair !== true) return;
      m.v25Recurrence.observe(report.issues);
      const conflicts = new Set(m.phase1?.activeConflictPaths() || []);
      const busy = new Set<string>(this.codexJellyfish.getActiveWriteNodeIds());
      for (const s of m.getRealSessions().values()) for (const id of this.resolveTargetNodeIds(s, this.lastCoords)) busy.add(id);
      const focus = m.getHumanFocusPath();
      if (focus) busy.add(focus);
      const issues = l1AutoCandidates(report.issues, {
        enabled: m.getSettings().enableL1AutoRepair === true,
        isProtected: (p) => isPathProtected(p, prot) || /(^|\/)brain\//i.test(normalizePathSlash(p)) || /(^|\/)anu(\/|$)/i.test(normalizePathSlash(p)),
        blocked: (p) => m.v25L1Tried.has(p) || conflicts.has(p) || busy.has(p) || m.v25Snooze.isSnoozed(p, now) || this.v25Recur(p) > 0,
      });
      if (issues.length === 0) return;
      for (const i of issues) m.v25L1Tried.add(i.path);
      this.v25L1Pending = true;
      const before = report.issues.slice();
      this.ambientHealth = report;
      this.ambientHealthScannedAt = Date.now();
      const scores = this.v25Scores(issues.map((i) => i.path));
      const res = await applyAutoFixes(app, { ...report, issues }, prot);
      if (res.fixedCount === 0) return;
      this.repairUndoSnap = res.undoSnapshot;
      await this.v25LoadUndo();
      const after = await scanVaultForRepair(app, prot, this.getLang());
      if (this.destroyed) return;
      this.ambientHealth = after;
      if (this.repairReport) this.repairReport = after;
      this.ambientHealthScannedAt = Date.now();
      await this.verifyRepairs(res.fixedPaths, before, after, scores);
      const ok = res.fixedPaths.filter((p) => this.healedFlashes.has(p));
      if (ok.length) this.v25Heal = { paths: ok, at: Date.now() };
      this.wakeLoop();
    } catch {
      // leave the vault as is; the next window retries other notes
    } finally {
      m.v25L1Busy = false;
    }
  }


  /** Lightweight read-only health scan shared with Repair Mode (same engine, same 3 tiers). */
  private async refreshAmbientHealth(force = false): Promise<void> {
    if (this.destroyed || this.ambientHealthScanning) return;
    const now = Date.now();
    if (!force && !this.ambientHealthDirty && now - this.ambientHealthScannedAt < 45000) return;
    this.ambientHealthScanning = true;
    try {
      const settings = this.manager.getSettings();
      const report = await scanVaultForRepair(this.manager.getApp(), settings.protectedPaths || [], this.getLang());
      if (this.destroyed) return;
      this.ambientHealth = report;
      this.ambientHealthScannedAt = Date.now();
      this.ambientHealthDirty = false;
      this.wakeLoop();
    } catch {
      // stay silent: markers simply keep the previous cache
    } finally {
      this.ambientHealthScanning = false;
    }
  }

  private healthSource(): RepairScanReport | null {
    if (this.repairReport && (!this.ambientHealth || this.repairReport.scannedAt >= this.ambientHealth.scannedAt)) {
      return this.repairReport;
    }
    return this.ambientHealth;
  }

  /** 3-tier health, 1:1 with Repair Mode: blocked = red, confirm or orphan = yellow, otherwise green. */
  private updatePhase1AgentBadge(): void {
    const el = this.phase1AgentBadgeEl;
    if (!el) return;
    const name = this.manager.phase1?.activeAgentName() || null;
    const pt = name ? this.codexJellyfish.getBrainScreenPoint() : null;
    if (!name || !pt) {
      if (!el.hasClass("is-hidden")) el.addClass("is-hidden");
      return;
    }
    const label = getPhase1Strings(this.getLang()).activeAgent + " · " + name;
    if (el.textContent !== label) el.setText(label);
    el.removeClass("is-hidden");
    const rad = this.codexJellyfish.getEyeballScreenRadius();
    el.style.left = Math.round(pt.x) + "px";
    el.style.top = Math.round(pt.y + rad + 10) + "px";
  }

  /** Phase 1: deep-inspection markers (amber warn / crimson alert) and concurrent-write collision pulses. Healthy nodes stay clean. */
  private labelPillBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

  /**
   * Dark-theme detection with a luminance fallback: when a custom theme skin (or another skin)
   * paints a dark canvas without Obsidian's theme-dark / data-lg-theme markers, judge by the
   * actual graph background luminance (bgLuma < 0.45 => dark high-contrast rendering).
   */
  private detectDarkTheme(): boolean {
    if (
      document.body.classList.contains("theme-dark") ||
      document.body.dataset.lgTheme === "dark" ||
      document.documentElement.dataset.lgTheme === "dark"
    ) {
      return true;
    }
    const luma = this.readGraphBackgroundLuma();
    return luma !== null && luma < 0.45;
  }

  private readGraphBackgroundLuma(): number | null {
    const parseCss = (value: string): { r: number; g: number; b: number; a: number } | null => {
      const m = value.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const parts = m[1].split(/[\s,\/]+/).filter(Boolean).map((v) => parseFloat(v));
      if (parts.length < 3 || parts.slice(0, 3).some((v) => !Number.isFinite(v))) return null;
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 && Number.isFinite(parts[3]) ? parts[3] : 1 };
    };
    const lumaOf = (r: number, g: number, b: number) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const nativeCanvas = this.nativeGraphCanvas();
    // 1) Direct pixel sample of the native graph canvas corners (only works for 2D canvases
    //    or WebGL canvases with preserved buffers; opaque samples only).
    if (nativeCanvas && nativeCanvas.width > 4 && nativeCanvas.height > 4) {
      try {
        const c2d = nativeCanvas.getContext("2d");
        if (c2d) {
          const w = nativeCanvas.width;
          const h = nativeCanvas.height;
          const pts: Array<[number, number]> = [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3]];
          let sum = 0;
          let n = 0;
          for (const [x, y] of pts) {
            const d = c2d.getImageData(x, y, 1, 1).data;
            if (d[3] > 200) {
              sum += lumaOf(d[0], d[1], d[2]);
              n++;
            }
          }
          if (n > 0) return sum / n;
        }
      } catch {
        // Tainted or unreadable canvas: fall through to CSS background.
      }
    }
    // 2) Walk computed CSS backgrounds from the canvas (or host) upward to the first opaque one.
    let el: HTMLElement | null = nativeCanvas ?? this.hostEl;
    while (el) {
      const bg = parseCss(getComputedStyle(el).backgroundColor);
      if (bg && bg.a > 0.5) return lumaOf(bg.r, bg.g, bg.b);
      el = el.parentElement;
    }
    return null;
  }

  /** Shift a centered pill vertically until it clears every box in avoid (labels, eyeball, other capsules). */
  private avoidPillCollisions(
    cx: number,
    cy: number,
    pw: number,
    ph: number,
    avoid: Array<{ x1: number; y1: number; x2: number; y2: number }>
  ): { x: number; y: number } {
    const hits = (y: number) =>
      avoid.some((b) => !(cx + pw / 2 < b.x1 - 4 || cx - pw / 2 > b.x2 + 4 || y + ph / 2 < b.y1 - 3 || y - ph / 2 > b.y2 + 3));
    if (!hits(cy)) return { x: cx, y: cy };
    const step = ph + 6;
    for (let k = 1; k <= 6; k++) {
      for (const dir of [-1, 1]) {
        const y = cy + dir * k * step;
        if (y - ph / 2 < 6 || y + ph / 2 > this.lastCanvasHeight - 6) continue;
        if (!hits(y)) return { x: cx, y };
      }
    }
    return { x: cx, y: cy };
  }

  private p2CapsuleHits: Array<{ x1: number; y1: number; x2: number; y2: number; botId: string; nodeId: string }> = [];
  private p2CapsuleEl: HTMLElement | null = null;
  private p2CapsuleKey = "";

  private p2PhaseLabel(phase: WorkflowPhase, Q: ReturnType<typeof getPhase2Strings>): string {
    if (phase === "research") return Q.w_research;
    if (phase === "draft") return Q.w_draft;
    if (phase === "archive") return Q.w_archive;
    if (phase === "reviewReturn") return Q.w_reviewReturn;
    return Q.w_other;
  }

  /** Phase 2: workflow-phase beam styling, aggregated bundle capsules, dispatch/handoff light arcs. */
  private renderPhase2Visuals(ctx: CanvasRenderingContext2D, coords: Map<string, { x: number; y: number }>, perfNow: number): boolean {
    this.p2CapsuleHits = [];
    const settings = this.manager.getSettings();
    const flags = effectiveFlags(settings);
    const tracker = this.manager.phase2;
    if (!tracker) return false;
    const now = Date.now();
    const Q = getPhase2Strings(settings.language);
    ctx.save();
    ctx.shadowBlur = 0;

    if (flags.workflowBeams && coords.size > 0) {
      const beams = tracker.recentBeams(now);
      const bundles = flags.beamAggregation
        ? aggregateBeams(beams, tracker.windowMs, now)
        : beams.map((b) => ({ botId: b.botId, nodeId: b.nodeId, phase: b.phase, count: 1, phases: {}, lastTs: b.ts }));
      const mergedStage = new Set<string>();
      for (const bd of bundles) {
        const from = this.dock.getBotAnchorPoint(bd.botId);
        const to = coords.get(bd.nodeId) || coords.get(bd.nodeId + ".md");
        if (!from || !to) continue;
        const style = WORKFLOW_STYLE[bd.phase] || WORKFLOW_STYLE.other;
        const age = Math.max(0, now - bd.lastTs);
        const fade = Math.max(0.25, 1 - age / tracker.windowMs);
        const mx = (from.x + to.x) / 2;
        const my = (from.y + to.y) / 2 - Math.min(60, Math.abs(to.x - from.x) * 0.12);
        const body = this.v25BodyR(bd.nodeId);
        const stageAt = this.manager.v25StageBeams.get(bd.botId + "\u0000" + bd.nodeId);
        if (stageAt !== undefined && now - stageAt <= tracker.windowMs) {
          const live = this.v25Budget.take();
          if (live || !mergedStage.has(bd.botId)) {
            if (!live) mergedStage.add(bd.botId);
            const d = Math.hypot(to.x - mx, to.y - my) || 1;
            ctx.beginPath();
            ctx.moveTo(from.x, from.y);
            ctx.quadraticCurveTo(mx, my, to.x - ((to.x - mx) / d) * (body + 2), to.y - ((to.y - my) / d) * (body + 2));
            ctx.setLineDash(style.dash);
            ctx.lineDashOffset = live ? -(perfNow * 0.02) : 0;
            ctx.lineWidth = bd.phase === "reviewReturn" ? 1.3 : 1.0;
            ctx.strokeStyle = style.color;
            ctx.globalAlpha = (live ? 0.85 : 0.4) * fade;
            ctx.stroke();
            ctx.setLineDash([]);
          }
          ctx.beginPath();
          ctx.arc(to.x, to.y, body + 3, 0, Math.PI * 2);
          ctx.strokeStyle = style.color;
          ctx.lineWidth = 1.6;
          ctx.globalAlpha = 0.9 * fade;
          ctx.stroke();
        }
        if (bd.count > 1) {
          const text = Q.bundled(bd.count);
          ctx.font = "600 10px sans-serif";
          const w = Math.ceil(ctx.measureText(text).width) + 12;
          const h = 16;
          const cx = (from.x + 2 * mx + to.x) / 4;
          const cy = (from.y + 2 * my + to.y) / 4;
          const spot = this.avoidPillCollisions(cx, cy, w, h, this.labelPillBoxes);
          const x1 = spot.x - w / 2;
          const y1 = spot.y - h / 2;
          ctx.globalAlpha = 0.95;
          ctx.beginPath();
          const rr = 8;
          ctx.moveTo(x1 + rr, y1);
          ctx.arcTo(x1 + w, y1, x1 + w, y1 + h, rr);
          ctx.arcTo(x1 + w, y1 + h, x1, y1 + h, rr);
          ctx.arcTo(x1, y1 + h, x1, y1, rr);
          ctx.arcTo(x1, y1, x1 + w, y1, rr);
          ctx.closePath();
          ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = style.color;
          ctx.stroke();
          ctx.fillStyle = "#f8fafc";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(text, spot.x, spot.y + 0.5);
          this.labelPillBoxes.push({ x1, y1, x2: x1 + w, y2: y1 + h });
          this.p2CapsuleHits.push({ x1, y1, x2: x1 + w, y2: y1 + h, botId: bd.botId, nodeId: bd.nodeId });
        }
      }
    }

    ctx.restore();
    if (this.p2CapsuleEl && !this.p2CapsuleEl.hasClass("is-hidden")) this.refreshPhase2Capsule();
    return flags.workflowBeams && tracker.recentBeams(now).length > 0;
  }

  public handlePhase2CapsuleClick(x: number, y: number): boolean {
    for (const hit of this.p2CapsuleHits) {
      if (x >= hit.x1 && x <= hit.x2 && y >= hit.y1 && y <= hit.y2) {
        const key = hit.botId + "\u0000" + hit.nodeId;
        if (this.p2CapsuleEl && !this.p2CapsuleEl.hasClass("is-hidden") && this.p2CapsuleKey === key) {
          this.p2CapsuleEl.addClass("is-hidden");
          return true;
        }
        this.p2CapsuleKey = key;
        if (!this.p2CapsuleEl) this.p2CapsuleEl = this.hostEl.createDiv({ cls: "t1p-p2-capsule" });
        this.p2CapsuleEl.style.left = String(Math.round(hit.x2 + 6)) + "px";
        this.p2CapsuleEl.style.top = String(Math.round(hit.y2 + 4)) + "px";
        this.p2CapsuleEl.removeClass("is-hidden");
        this.refreshPhase2Capsule();
        return true;
      }
    }
    if (this.p2CapsuleEl && !this.p2CapsuleEl.hasClass("is-hidden")) this.p2CapsuleEl.addClass("is-hidden");
    return false;
  }

  private refreshPhase2Capsule(): void {
    const el = this.p2CapsuleEl;
    if (!el) return;
    const parts = this.p2CapsuleKey.split("\u0000");
    const botId = parts[0] || "";
    const nodeId = parts[1] || "";
    const Q = getPhase2Strings(this.manager.getSettings().language);
    const details = bundleDetails(this.manager.phase2.recentBeams(), botId, nodeId);
    if (details.length === 0) {
      el.addClass("is-hidden");
      return;
    }
    el.empty();
    const agent = this.manager.getAgents().find((a) => a.id === botId);
    el.createDiv({ cls: "t1p-p2-capsule-title", text: (agent ? agent.name : botId) + " \u2192 " + (nodeId.split("/").pop() || nodeId) });
    for (const d of details.slice(0, 8)) {
      const row = el.createDiv({ cls: "t1p-p2-capsule-row" });
      const dot = row.createSpan({ cls: "t1p-p2-capsule-dot" });
      dot.style.background = (WORKFLOW_STYLE[d.phase] || WORKFLOW_STYLE.other).color;
      row.createSpan({ cls: "t1p-p2-capsule-phase", text: this.p2PhaseLabel(d.phase, Q) });
      if (d.label) row.createSpan({ cls: "t1p-p2-capsule-label", text: d.label });
    }
  }

  private v25BodyR(id: string): number {
    return Math.max(2, this.v25Radii.get(id) ?? 6 * Math.max(0.25, this.readGraphScale()));
  }

  private v25Protected(path: string): boolean {
    return isPathProtected(path, this.manager.getSettings().protectedPaths || []);
  }

  /** Node statuses from the existing health, repair and conflict data, rebuilt at most twice a second. */
  private v25NodeStatuses(force = false): Map<string, NodeStatus> {
    const src = this.healthSource();
    const now = Date.now();
    const srcAt = src?.scannedAt ?? 0;
    if (!force && this.v25StatusAt && src === this.v25StatusSrc && srcAt === this.v25StatusSrcAt && now - this.v25StatusAt < 500) {
      return this.v25Statuses;
    }
    const p1 = this.manager.phase1;
    const repairs = src?.issues || [];
    if (src && (src !== this.v25StatusSrc || srcAt !== this.v25StatusSrcAt)) this.manager.v25Recurrence.observe(repairs);
    const conflicts = new Set<string>(p1 ? p1.activeConflictPaths() : []);
    for (const c of this.lastPlanDiff?.collisions || []) conflicts.add(c.nodeId);
    const st = buildNodeStatuses({
      findings: p1 ? p1.findings : new Map(),
      repairs,
      conflicts,
      orphans: src ? this.manager.getOrphanNodeIds() : undefined,
      isProtected: (p) => this.v25Protected(p),
    });
    const groups = new Map<string, string[]>();
    for (const it of repairs) {
      let key = "";
      if (it.code === "duplicate-basename") key = "b:" + basenameOf(it.path).toLowerCase();
      else if (it.code === "duplicate-record-id") key = "r:" + it.id.slice(0, it.id.length - it.path.length);
      if (!key) continue;
      const g = groups.get(key) || [];
      g.push(it.path);
      groups.set(key, g);
    }
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const head = st.get(g[0]);
      if (head) for (const p of g.slice(1, 5)) if (!head.duplicates.includes(p)) head.duplicates.push(p);
    }
    this.v25Statuses = st;
    this.v25StatusAt = now;
    this.v25StatusSrc = src;
    this.v25StatusSrcAt = srcAt;
    return st;
  }

  private v25Recur(path: string): number {
    let n = this.manager.v25Recurrence.count(path);
    const s = this.manager.getSettings();
    const rt = this.manager.phase4i;
    if (rt && s.phase4Enabled !== false && s.phase4GotchaRadar !== false) {
      for (const g of rt.gotchas) if (g.occurrences > 1 && g.notes.includes(path)) n = Math.max(n, g.occurrences);
    }
    return n;
  }

  /** Hide the native fill of hollow nodes; their outline is redrawn in the same native color. */
  private syncHollowNodes(want: Set<string>): void {
    const renderer = (this.leaf.view as unknown as { renderer?: NativeGraphRendererLike })?.renderer;
    let dirty = false;
    for (const [id, h] of this.v25Hollow) {
      if (want.has(id)) continue;
      h.circle.visible = true;
      this.v25Hollow.delete(id);
      dirty = true;
    }
    if (want.size > 0 && renderer && Array.isArray(renderer.nodes)) {
      for (const node of renderer.nodes) {
        const id = node.id || "";
        const c = node.circle;
        if (!c || !want.has(id) || typeof c.visible !== "boolean") continue;
        const nc = (node as unknown as { color?: { rgb?: number; r?: number; g?: number; b?: number } | number }).color;
        let rgb: number | null = null;
        if (typeof nc === "number") rgb = nc;
        else if (nc && typeof nc.rgb === "number") rgb = nc.rgb;
        else if (nc && typeof nc.r === "number" && typeof nc.g === "number" && typeof nc.b === "number") {
          const k = nc.r <= 1 && nc.g <= 1 && nc.b <= 1 ? 255 : 1;
          rgb = (Math.round(nc.r * k) << 16) | (Math.round(nc.g * k) << 8) | Math.round(nc.b * k);
        } else if (typeof c.tint === "number") rgb = c.tint;
        if (rgb === null || !Number.isFinite(rgb)) continue;
        const color = "#" + (rgb & 0xffffff).toString(16).padStart(6, "0");
        const prev = this.v25Hollow.get(id);
        if (prev && prev.circle !== c) prev.circle.visible = true;
        if (c.visible) { c.visible = false; dirty = true; }
        this.v25Hollow.set(id, { circle: c, color });
      }
    }
    if (dirty) renderer?.changed?.();
  }

  private renderPhase1Markers(ctx: CanvasRenderingContext2D, coords: Map<string, { x: number; y: number }>, perfNow: number): boolean {
    this.updatePhase1AgentBadge();
    if (coords.size === 0) { this.syncHollowNodes(new Set()); return false; }
    const settings = this.manager.getSettings();
    const markersOn = settings.enableNodeHealthMarkers !== false || this.repairModeOpen;
    const pal = v25Palette(this.detectDarkTheme());
    const statuses = this.v25NodeStatuses();
    const w = this.lastCanvasWidth, h = this.lastCanvasHeight;
    const onScreen = (p: { x: number; y: number }) => p.x > -40 && p.y > -40 && p.x < w + 40 && p.y < h + 40;
    let drew = false;
    const hollow = new Set<string>();
    const shown: NodeStatus[] = [];
    for (const s of statuses.values()) {
      const pt = coords.get(s.path);
      if (!pt) continue;
      if (!markersOn && !s.issues.has("writeConflict")) continue;
      if (this.manager.v25Snooze.isSnoozed(s.path, Date.now())) continue;
      if (this.healedFlashes.has(s.path)) continue;
      shown.push(s);
      if (s.tier !== "l3" && (s.issues.has("emptyNotes") || s.issues.has("orphans") || s.issues.has("staleOverdue"))) hollow.add(s.path);
    }
    this.syncHollowNodes(hollow);
    ctx.save();
    ctx.shadowBlur = 0;
    for (const [id, hn] of this.v25Hollow) {
      const pt = coords.get(id);
      if (!pt || !onScreen(pt)) continue;
      const r = this.v25BodyR(id);
      ctx.globalAlpha = 0.6 * (hn.circle.alpha ?? 1);
      ctx.strokeStyle = hn.color;
      ctx.lineWidth = Math.max(1, Math.min(2, r * 0.3));
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, Math.max(1, r - ctx.lineWidth / 2), 0, Math.PI * 2);
      ctx.stroke();
      drew = true;
    }
    ctx.restore();

    if (markersOn) {
      const now = Date.now();
      if (now - this.v25L3At > 5000) {
        this.v25L3At = now;
        this.v25L3 = [];
        for (const id of coords.keys()) if (this.v25Protected(id)) this.v25L3.push(id);
      }
      for (const id of this.v25L3) {
        const pt = coords.get(id);
        if (!pt || statuses.has(id) || !onScreen(pt)) continue;
        drawL3Ring(ctx, pt, this.v25BodyR(id), pal);
        drew = true;
      }
      const linked = new Set<string>();
      for (const s of shown) {
        if (s.tier === "l3") continue;
        const a = coords.get(s.path)!;
        for (const d of s.duplicates) {
          const b = coords.get(d);
          const key = s.path < d ? s.path + "\u0000" + d : d + "\u0000" + s.path;
          if (!b || d === s.path || linked.has(key)) continue;
          linked.add(key);
          drawDashedLink(ctx, a, b, this.v25BodyR(s.path) + 8, this.v25BodyR(d) + 8, pal.warn, 0.75);
          drew = true;
        }
      }
      const g = this.gargantuaScreen;
      if (g) {
        let n = 0;
        for (const s of shown) {
          if (s.tier === "l3" || !s.issues.has("secrets")) continue;
          if (n >= 6) break;
          const a = coords.get(s.path)!;
          const to = { x: g.sx, y: g.sy };
          for (let k = 0; k < 2; k++) {
            const u = ((perfNow + n * 370 + k * (PARTICLE_MS / 2)) % PARTICLE_MS) / PARTICLE_MS;
            drawParticle(ctx, a, to, u, "secret", pal);
          }
          n++;
          drew = true;
        }
      }
    }
    const nowS = Date.now();
    for (const p of this.manager.v25Snooze.paths(nowS)) {
      const pt = coords.get(p);
      if (!pt || !onScreen(pt)) continue;
      drawSnooze(ctx, pt, this.v25BodyR(p), this.manager.v25Snooze.remaining(p, nowS), pal);
      drew = true;
    }
    for (const s of shown) {
      const pt = coords.get(s.path)!;
      if (!onScreen(pt)) continue;
      drawNodeStatus(ctx, s, pt, this.v25BodyR(s.path), pal, perfNow, this.v25Recur(s.path));
      drew = true;
    }
    return drew;
  }

  /** Rendered CSS radius of each native graph node circle (for zoom-adaptive markers). */
  private readNodeRadii(): Map<string, number> {
    const out = new Map<string, number>();
    try {
      const renderer = (
        this.leaf.view as unknown as {
          renderer?: {
            nodes?: Array<{
              id?: string;
              getSize?: () => number;
              circle?: {
                width?: number;
                visible?: boolean;
                getBounds?: () => { width: number };
                worldTransform?: { a?: number; d?: number };
              };
            }>;
            nodeScale?: number;
            hanger?: { scale?: { x?: number } };
            px?: { renderer?: { resolution?: number } };
          };
        }
      )?.renderer;
      if (!renderer || !Array.isArray(renderer.nodes)) return out;
      const nativeCanvas = this.nativeGraphCanvas();
      const resolution = renderer.px?.renderer?.resolution || 1;
      const bufferRatio =
        nativeCanvas && nativeCanvas.clientWidth > 0 ? nativeCanvas.width / nativeCanvas.clientWidth : 1;
      const pixiToCss = bufferRatio > 0 ? resolution / bufferRatio : 1;
      for (const n of renderer.nodes) {
        if (!n || typeof n.id !== "string" || !n.circle) continue;
        const c = n.circle;
        let diameterPx: number | null = null;
        // A hidden circle (off-screen, or hollowed by the plugin) may keep a stale transform/size.
        // Use the node's own size instead: world radius = getSize() * nodeScale.
        if (c.visible === false && typeof n.getSize === "function") {
          try {
            const gs = n.getSize();
            const ns = typeof renderer.nodeScale === "number" && renderer.nodeScale > 0 ? renderer.nodeScale : 1;
            const hs = renderer.hanger?.scale?.x;
            const sc = typeof hs === "number" && Number.isFinite(hs) && hs > 0 ? hs : 1;
            if (Number.isFinite(gs) && gs > 0) diameterPx = 2 * gs * ns * sc * pixiToCss;
          } catch {
            // fall back to the circle measurement
          }
        }
        if (diameterPx === null && typeof c.getBounds === "function") {
          const b = c.getBounds();
          if (b && Number.isFinite(b.width) && b.width > 0) diameterPx = b.width * pixiToCss;
        }
        if (diameterPx === null && typeof c.width === "number" && Number.isFinite(c.width)) {
          const ws = Math.abs(c.worldTransform?.a ?? 1);
          diameterPx = c.width * ws * pixiToCss;
        }
        if (diameterPx !== null) out.set(n.id, diameterPx / 2);
      }
    } catch {
      // fall back to scale estimate below
    }
    return out;
  }

  /** Suggested links from co-reading, shown with the missing-link view. */
  private renderAmbientHealthMarkers(
    ctx: CanvasRenderingContext2D,
    coords: Map<string, { x: number; y: number }>,
    isDark: boolean,
    _perfNow: number
  ): boolean {
    const s = this.manager.getSettings();
    const rt = this.manager.phase4i;
    if (!s.showMissingLinks || !rt || s.phase4Enabled === false || s.phase4ReadingHeat === false || coords.size === 0) return false;
    const pal = v25Palette(isDark);
    let drew = false;
    for (const c of rt.coRead().slice(0, 12)) {
      const a = coords.get(c.a), b = coords.get(c.b);
      if (!a || !b) continue;
      drawDashedLink(ctx, a, b, this.v25BodyR(c.a) + 2, this.v25BodyR(c.b) + 2, pal.ok, 0.45);
      drew = true;
    }
    return drew;
  }

  /**
   * Idle auto-patrol scheduler. Runs inside the existing frame loop.
   * Returns true while patrol visuals need continuous frames.
   */

  /** Build read-only scheduler inputs from graph coords + vault metadata (no Vault writes). */
  private buildPatrolGraphInput(coords: Map<string, { x: number; y: number }>): {
    nodes: Array<PatrolNodeInput & { x: number; y: number }>;
    links: Map<string, string[]>;
    now: number;
  } {
    const app = this.manager.getApp();
    const resolved = app.metadataCache.resolvedLinks || {};
    const nodes: Array<PatrolNodeInput & { x: number; y: number }> = [];
    const links = new Map<string, string[]>();
    for (const [id, pt] of coords) {
      const f = this.manager.getVaultFileByPath(id);
      if (!f) continue;
      const cache = app.metadataCache.getFileCache(f);
      const tags: string[] = [];
      for (const t of cache?.tags || []) tags.push(String(t.tag || "").replace(/^#/, "").toLowerCase());
      const fmTags = (cache?.frontmatter as { tags?: unknown } | undefined)?.tags;
      if (Array.isArray(fmTags)) for (const t of fmTags) tags.push(String(t).replace(/^#/, "").toLowerCase());
      else if (typeof fmTags === "string") for (const t of fmTags.split(/[,\s]+/)) if (t) tags.push(t.replace(/^#/, "").toLowerCase());
      let botTouchedAt = 0;
      for (const e of this.manager.getNodeTouchHistory(id)) botTouchedAt = Math.max(botTouchedAt, e.ts || 0);
      nodes.push({ id, mtime: f.stat?.mtime || 0, folder: folderOf(id), tags, botTouchedAt, x: pt.x, y: pt.y });
      const outs = resolved[id];
      if (outs) links.set(id, Object.keys(outs).filter((k) => outs[k] > 0));
    }
    return { nodes, links, now: Date.now() };
  }

  /** Four-tier smart batch: 1 primary + up to 4 companions (see patrolScheduler.ts). */
  private pickPatrolCluster(_anchor: string, coords: Map<string, { x: number; y: number }>): string[] {
    const batch = pickPatrolBatch(this.buildPatrolGraphInput(coords), this.patrolNodeStates);
    if (!batch) return [];
    this.patrolBatchTier = batch.tier;
    this.patrolBatchLog.push({ primary: batch.primary, tier: batch.tier, nodes: [...batch.nodes], at: Date.now() });
    if (this.patrolBatchLog.length > 80) this.patrolBatchLog.shift();
    return batch.nodes;
  }

  private beginPatrolBatch(coords: Map<string, { x: number; y: number }>): void {
    const nodes = this.pickPatrolCluster("", coords);
    if (nodes.length === 0) return;
    const now = Date.now();
    this.patrolInspectNodes = nodes;
    this.patrolInspectAnchor = nodes[0];
    this.patrolInspectKey = nodes[0];
    this.patrolInspectStartedAt = 0;
    this.patrolInspectDoneAt = 0;
    this.patrolBeamFadeAt = 0;
    this.patrolHealthLabel = "";
    this.patrolLabelSpec = null;
    this.patrolPhase = "glide";
    this.patrolPhaseAt = now;
    this.patrolPhaseDur = 700;
    this.patrolCompletedOrder = [];
    this.patrolStation = null;
    this.patrolStationBatch = nodes.join("\u0001");
    this.codexJellyfish.pinIdlePatrolSpot(nodes[0], "approach");
    this.updatePatrolStation(coords);
  }

  /**
   * Recompute the avoidance station for the current batch from live screen coords (pan/zoom/glide),
   * and hand it to the eyeball. Keeps the previous station while it is still valid (no jitter).
   */
  private updatePatrolStation(coords: Map<string, { x: number; y: number }>): void {
    const ids = this.patrolInspectNodes.filter((id) => coords.has(id));
    if (ids.length === 0) {
      this.codexJellyfish.setIdlePatrolStation(null);
      return;
    }
    const radii = this.readNodeRadii();
    const targets = ids.map((id) => ({ x: coords.get(id)!.x, y: coords.get(id)!.y, r: radii.get(id) ?? 8 }));
    const tset = new Set(ids);
    const others: Array<{ x: number; y: number; r: number }> = [];
    const w = Math.max(1, this.hostEl.clientWidth || 900);
    const h = Math.max(1, this.hostEl.clientHeight || 600);
    for (const [id, pt] of coords) {
      if (tset.has(id)) continue;
      if (pt.x < -60 || pt.y < -60 || pt.x > w + 60 || pt.y > h + 60) continue;
      others.push({ x: pt.x, y: pt.y, r: radii.get(id) ?? 8 });
    }
    const R = this.codexJellyfish.getEyeballScreenRadius() || EYEBALL_RADIUS;
    const batchKey = this.patrolInspectNodes.join("\u0001");
    const prev = batchKey === this.patrolStationBatch ? this.patrolStation : null;
    const st = choosePatrolStation({ targets, others, eyeballRadius: R, viewport: { width: w, height: h }, previous: prev, unbounded: this.eyeballFollowLocked });
    if (!st) {
      this.codexJellyfish.setIdlePatrolStation(null);
      return;
    }
    this.patrolStation = { x: st.ox, y: st.oy };
    this.patrolStationBatch = batchKey;
    let gx = 0, gy = 0;
    for (const t of targets) { gx += t.x; gy += t.y; }
    this.codexJellyfish.setIdlePatrolStation({ x: st.x, y: st.y }, { x: gx / targets.length, y: gy / targets.length });
  }

  /** Energetic 4-beat cadence: glide 1.0-1.4s -> extend 0.28s -> check 1.6-2.0s -> retract 0.28s -> next glide. */
  private stepEyeballHealthPatrol(
    _spot: { id: string; inspecting: boolean } | null,
    coords: Map<string, { x: number; y: number }>,
    _nowMs: number
  ): void {
    if (!this.patrolActive) return;
    const now = Date.now();
    if (!this.patrolInspectAnchor || !coords.has(this.patrolInspectAnchor)) {
      this.beginPatrolBatch(coords);
      return;
    }
    const elapsed = now - this.patrolPhaseAt;
    if (this.v25L2 && now < this.v25L2.until && coords.has(this.v25L2.path)) {
      const p = coords.get(this.v25L2.path)!;
      const R = this.codexJellyfish.getEyeballScreenRadius() || EYEBALL_RADIUS;
      const off = R + this.v25BodyR(this.v25L2.path) + 18;
      const sx = p.x + off + R > this.lastCanvasWidth ? p.x - off : p.x + off;
      this.codexJellyfish.pinIdlePatrolSpot(this.v25L2.path, "inspect");
      this.codexJellyfish.setIdlePatrolStation({ x: sx, y: p.y }, { x: p.x, y: p.y });
      this.patrolPhaseAt = now;
      return;
    }
    this.v25L2 = null;
    this.updatePatrolStation(coords);
    if (this.patrolPhase === "glide") {
      this.codexJellyfish.pinIdlePatrolSpot(this.patrolInspectAnchor, "approach");
      const brainNow = this.codexJellyfish.getBrainScreenPoint();
      const stNow = this.patrolStation;
      const arrived = !!brainNow && !!stNow && Math.hypot(brainNow.x - stNow.x, brainNow.y - stNow.y) < Math.max(10, (this.codexJellyfish.getEyeballScreenRadius() || EYEBALL_RADIUS) * 0.35);
      if (arrived || elapsed >= Math.min(700, this.patrolPhaseDur)) {
        this.patrolPhase = "extend";
        this.patrolPhaseAt = now;
        this.patrolPhaseDur = VESSEL_EXTEND_MS + Math.max(0, this.patrolInspectNodes.length - 1) * VESSEL_STAGGER_MS;
        this.patrolExtendDur = this.patrolPhaseDur;
        this.codexJellyfish.pinIdlePatrolSpot(this.patrolInspectAnchor, "inspect");
      }
      return;
    }
    this.codexJellyfish.pinIdlePatrolSpot(this.patrolInspectAnchor, "inspect");
    if (this.patrolPhase === "extend") {
      if (elapsed >= this.patrolPhaseDur) {
        this.patrolPhase = "check";
        this.patrolPhaseAt = now;
        this.patrolPhaseDur = 1600 + Math.random() * 400;
        this.patrolInspectStartedAt = now;
        this.patrolLabelSpec = { kind: "scan", n: this.patrolInspectNodes.length };
        this.patrolHealthLabel = getFeatureStrings(this.getLang()).patrolInspectScanning(this.patrolInspectNodes.length);
        void this.inspectNodesAtStop(this.patrolInspectNodes);
      }
      return;
    }
    if (this.patrolPhase === "check") {
      if (elapsed >= this.patrolPhaseDur && !this.patrolInspectBusy) {
        this.patrolPhase = "retract";
        this.patrolPhaseAt = now;
        this.patrolPhaseDur = VESSEL_RETRACT_MS + Math.max(0, this.patrolInspectNodes.length - 1) * VESSEL_STAGGER_MS;
      }
      return;
    }
    if (this.patrolPhase === "retract" && elapsed >= this.patrolPhaseDur) {
      // Follow lock keeps the camera settled: hold the current station instead of gliding away.
      // Section 21: follow lock never holds the patrol; it continues to the next stop.
      this.beginPatrolBatch(coords);
    }
  }

  /** Vessel extension progress 0..1 for the current beat (0 while gliding: fully retracted, no trailing lines). */
  private patrolVesselReach(now: number): number {
    const e = now - this.patrolPhaseAt;
    const n = Math.max(1, this.patrolInspectNodes.length);
    if (this.patrolPhase === "extend") return vesselGroupReach(0, n, e, -1).reach;
    if (this.patrolPhase === "check") return 1;
    // Section 22: the vessel that finishes last is index 0 (retract runs in reverse order).
    if (this.patrolPhase === "retract") return vesselGroupReach(0, n, 0, e).reach;
    return 0;
  }

  /** Per-vessel reach/alpha for patrol vessel i of n (staggered 0.03s, reverse order on retract). */
  private patrolVesselMotion(i: number, n: number, now: number): { reach: number; alpha: number } {
    const e = now - this.patrolPhaseAt;
    if (this.patrolPhase === "extend") { const g = vesselGroupReach(i, n, e, -1); return { reach: g.reach, alpha: g.alpha }; }
    if (this.patrolPhase === "check") return { reach: 1, alpha: 1 };
    if (this.patrolPhase === "retract") { const g = vesselGroupReach(i, n, 0, e); return { reach: g.reach, alpha: g.alpha }; }
    return { reach: 0, alpha: 0 };
  }

  /**
   * Eyeball-only real health inspection for one stop. Read-only: cachedRead + metadataCache via the
   * same scanVaultForRepair engine used by the health panel re-scan, so results match 1:1.
   * Accepts 1..5 paths (default stop uses 3-5 concurrent nodes).
   */
  public async inspectNodesAtStop(paths: string[]): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    const gen = ++this.patrolInspectGen;
    this.patrolInspectBusy = true;
    this.patrolCompletedOrder = [];
    try {
      const app = this.manager.getApp();
      const targets = paths.slice(0, 5);
      const settings = this.manager.getSettings();
      // Authoritative vault-wide health scan runs alongside the per-note checks (read-only).
      const scanPromise: Promise<RepairScanReport | null> = scanVaultForRepair(app, settings.protectedPaths || [], this.getLang()).catch(() => null);
      let scanDone: RepairScanReport | null = null;
      void scanPromise.then((r) => { scanDone = r; });
      const orphans = this.manager.getOrphanNodeIds();
      const stale = () => this.destroyed || gen !== this.patrolInspectGen || !this.patrolActive;

      // Each of the 5 notes is inspected independently and asynchronously; whichever real check
      // finishes first is appended to completedOrder first (callback order, never re-sorted).
      await Promise.all(
        targets.map(async (p) => {
          const startedAt = performance.now();
          const f = app.vault.getAbstractFileByPath(p);
          let content = "";
          if (f instanceof TFile) {
            try {
              content = await app.vault.cachedRead(f);
            } catch {
              content = "";
            }
          }
          // Real per-note parse: frontmatter, outlinks/embeds from metadataCache, wikilinks in the body.
          const cache = f instanceof TFile ? app.metadataCache.getFileCache(f) : null;
          const fm = cache?.frontmatter;
          const fmKeys = fm ? Object.keys(fm).length : 0;
          const metaLinks = (cache?.links?.length || 0) + (cache?.embeds?.length || 0);
          const bodyLinks = (content.match(/\[\[[^\]]+\]\]/g) || []).length;
          const resolved = app.metadataCache.resolvedLinks?.[p] || {};
          const unresolved = app.metadataCache.unresolvedLinks?.[p] || {};
          const unresolvedCount = Object.keys(unresolved).filter((k) => (unresolved[k] || 0) > 0).length;
          const resolvedCount = Object.keys(resolved).filter((k) => (resolved[k] || 0) > 0).length;
          void fmKeys; void metaLinks; void bodyLinks; void resolvedCount;
          if (stale()) return;
          const src = scanDone ?? this.healthSource();
          const issues = src ? src.issues.filter((it) => it.path === p) : [];
          const tier = src ? src.nodeSeverity.get(p) : undefined;
          const isBroken = issues.some((it) => it.code.startsWith("broken-link") || it.tier === "blocked") || tier === "blocked" || unresolvedCount > 0;
          const isOrphan = issues.some((it) => it.code === "orphan-node") || orphans.has(p);
          let kind: "green" | "yellow" | "red";
          if (isBroken) kind = "red";
          else if (isOrphan || issues.length > 0 || tier === "confirm") kind = "yellow";
          else kind = "green";
          const finishedAt = performance.now();
          const status = kind === "green" ? "healthy" : isBroken ? "broken" : isOrphan ? "orphan" : "issue";
          out[p] = status;
          this.patrolCompletedOrder.push({
            nodeId: p,
            startedAt,
            finishedAt,
            completedAtMs: finishedAt,
            durationMs: finishedAt - startedAt,
            status,
          });
          const now = Date.now();
          this.patrolInspectedAt.set(p, now);
          this.patrolNodeResult.set(p, { at: now, kind });
          recordPatrolResult(
            this.patrolNodeStates,
            p,
            now,
            f instanceof TFile ? f.stat?.mtime || 0 : 0,
            kind === "green" ? "ok" : kind === "red" ? "error" : "warn"
          );
          this.wakeLoop();
        })
      );
      const fresh = await scanPromise;
      if (stale()) return out;
      const now = Date.now();
      let healthy = 0, orphan = 0, broken = 0, other = 0;
      for (const p of targets) {
        if (fresh) {
          // Reconcile with the authoritative scan so markers follow the latest health (recovery clears them).
          const issues = fresh.issues.filter((it) => it.path === p);
          const isBroken = issues.some((it) => it.code.startsWith("broken-link") || it.tier === "blocked");
          const isOrphan = issues.some((it) => it.code === "orphan-node") || orphans.has(p);
          let kind: "green" | "yellow" | "red";
          if (isBroken) kind = "red";
          else if (isOrphan) kind = "yellow";
          else if (issues.length > 0) kind = "yellow";
          else kind = "green";
          const status = kind === "green" ? "healthy" : isBroken ? "broken" : isOrphan ? "orphan" : "issue";
          out[p] = status;
          const prev = this.patrolNodeResult.get(p);
          if (!prev || prev.kind !== kind) this.patrolNodeResult.set(p, { at: prev?.at ?? now, kind });
          const c = this.patrolCompletedOrder.find((x) => x.nodeId === p);
          if (c) c.status = status;
          const pf = app.vault.getAbstractFileByPath(p);
          recordPatrolResult(
            this.patrolNodeStates,
            p,
            now,
            pf instanceof TFile ? pf.stat?.mtime || 0 : 0,
            kind === "green" ? "ok" : kind === "red" ? "error" : "warn"
          );
        }
        const k = this.patrolNodeResult.get(p)?.kind;
        if (k === "red") broken++;
        else if (k === "yellow") { if (out[p] === "orphan") orphan++; else other++; }
        else if (k === "green") healthy++;
      }
      if (fresh) {
        this.ambientHealth = this.ambientHealth || fresh;
        this.ambientHealthScannedAt = now;
        if (this.repairReport) {
          for (const p of targets) this.mergeReportNode(this.repairReport, fresh, p);
        }
        if (this.ambientHealth !== fresh) {
          for (const p of targets) this.mergeReportNode(this.ambientHealth, fresh, p);
        }
      }
      this.patrolInspectDoneAt = now;
      const st25 = this.v25NodeStatuses(true);
      const l2 = targets.find((p) => st25.get(p)?.tier === "l2" && !this.v25L2Seen.has(p) && !this.manager.v25Snooze.isSnoozed(p, now));
      if (l2) {
        this.v25L2Seen.add(l2);
        this.v25L2 = { path: l2, until: now + 4000 };
        this.codexJellyfish.tintPupil(this.v25Rgb(v25Palette(this.detectDarkTheme()).warn), 4000);
      }
      this.patrolLabelSpec = { kind: "summary", n: targets.length, healthy, orphan, broken, other };
      this.patrolHealthLabel = getFeatureStrings(this.getLang()).patrolInspectSummary(targets.length, healthy, orphan, broken, other);
      this.patrolInspectLog.push({ anchor: this.patrolInspectAnchor, nodes: [...targets], results: { ...out }, at: now });
      if (this.patrolInspectLog.length > 50) this.patrolInspectLog.shift();
      if (this.repairModeOpen) this.renderRepairPanel();
      this.dock.syncDomState?.();
      this.wakeLoop();
    } catch {
      // read-only scan failure: keep previous health cache
    } finally {
      if (gen === this.patrolInspectGen) this.patrolInspectBusy = false;
    }
    return out;
  }

  private mergeNodeHealth(_fresh: RepairScanReport, _p: string): void {
    // placeholder kept for clarity; merging happens in mergeReportNode
  }

  private mergeReportNode(target: RepairScanReport, fresh: RepairScanReport, path: string): void {
    target.issues = target.issues.filter((i) => i.path !== path).concat(fresh.issues.filter((i) => i.path === path));
    const tier = fresh.nodeSeverity.get(path);
    if (tier) target.nodeSeverity.set(path, tier);
    else target.nodeSeverity.delete(path);
    const counts = { auto: 0, confirm: 0, blocked: 0, total: target.issues.length };
    for (const i of target.issues) counts[i.tier]++;
    target.counts = counts;
    target.scannedAt = Date.now();
  }

  private stepIdlePatrol(
    ctx: CanvasRenderingContext2D,
    coords: Map<string, { x: number; y: number }>,
    perfNow: number,
    nowMs: number,
    isDark: boolean
  ): boolean {
    const settings = this.manager.getSettings();
    const enabled = settings.enableIdlePatrol !== false;
    const realBusy =
      this.manager.getRealSessions().size > 0 ||
      this.codexJellyfish.getActiveNodeIds().length > 0 ||
      this.manager.isTestLoopRunning() ||
      this.manager.isReplaying();
    const clearPatrol = (yieldFade = false) => {
      this.v25L2 = null;
      if (yieldFade && this.patrolActive && this.patrolInspectNodes.length > 0 && !this.patrolYield) {
        const reachNow = this.patrolVesselReach(Date.now());
        if (reachNow > 0.001) {
          this.patrolYield = {
            at: Date.now(),
            nodes: [...this.patrolInspectNodes],
            order: [...this.patrolCompletedOrder],
            reach: reachNow,
            phase: this.patrolPhase,
            label: this.patrolHealthLabel,
            labelSpec: this.patrolLabelSpec,
            results: new Map(this.patrolNodeResult),
            startedAt: this.patrolInspectStartedAt,
          };
        }
      }
      if (this.patrolActive || this.patrolBots.size > 0) {
        this.patrolActive = false;
        this.patrolBots = new Map();
        this.patrolTargets = new Map();
        this.patrolSlot = -1;
        this.dock.setPatrolBots(this.patrolBots);
      }
      this.codexJellyfish.setIdlePatrolHold(false);
      this.codexJellyfish.pinIdlePatrolSpot(null);
      this.codexJellyfish.setIdlePatrolStation(null);
      this.patrolStation = null;
      this.patrolCompletedOrder = [];
      this.patrolInspectAnchor = "";
      this.patrolPhase = "glide";
      this.patrolInspectGen++;
      this.patrolInspectKey = "";
      this.patrolInspectNodes = [];
      this.patrolHealthLabel = "";
      this.patrolLabelSpec = null;
      this.patrolBeamFadeAt = 0;
      this.patrolInspectBusy = false;
    };
    if (!enabled || realBusy || coords.size === 0) {
      this.idleQuietSinceMs = realBusy || !enabled ? 0 : this.idleQuietSinceMs;
      // Real Codex task: control yields on this very frame; idle vessels only fade out over ~180ms.
      clearPatrol(realBusy);
      if (this.patrolYield) {
        if (Date.now() - this.patrolYield.at < VESSEL_RETRACT_MS + 8 * VESSEL_STAGGER_MS) return true;
        this.patrolYield = null;
      }
      return false;
    }
    this.patrolYield = null;
    if (this.idleQuietSinceMs === 0) this.idleQuietSinceMs = nowMs;
    if (nowMs - this.idleQuietSinceMs < 3000) {
      clearPatrol();
      return true; // keep frames coming until the 3s quiet gate opens
    }
    this.patrolActive = true;
    this.codexJellyfish.setIdlePatrolHold(true);

    // Refresh health cache gently during idle patrol
    if (nowMs - this.ambientHealthScannedAt > 45000 || this.ambientHealthDirty) {
      void this.refreshAmbientHealth(false);
    }

    // Idle bots stay strictly silent: no bot patrol assignment, no bot patrol lines.
    if (this.patrolBots.size > 0 || this.patrolTargets.size > 0) {
      this.patrolBots = new Map();
      this.patrolTargets = new Map();
      this.dock.setPatrolBots(this.patrolBots);
    }
    // Fine 1px cool-silver dashed patrol lines (alpha 0.30), never write lightning
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = isDark ? "#cbd5e1" : "#64748b";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 5]);
    ctx.lineDashOffset = -(perfNow * 0.012);
    for (const [botId, nodeId] of this.patrolTargets) {
      const bPt = this.dock.getBotAnchorPoint(botId);
      const nPt = coords.get(nodeId);
      if (!bPt || !nPt) continue;
      ctx.globalAlpha = 0.3;
      ctx.beginPath();
      ctx.moveTo(bPt.x, bPt.y);
      ctx.lineTo(nPt.x, nPt.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(nPt.x, nPt.y, 6.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Eyeball soft ice-cyan scan ring on the node it inspects (alpha 0.28)
    const spot = this.codexJellyfish.getIdlePatrolSpot();
    this.stepEyeballHealthPatrol(spot, coords, nowMs);
    if (spot) {
      const sPt = coords.get(spot.id);
      if (sPt) {
        const breathe = 0.5 + 0.5 * Math.sin(perfNow * 0.003);
        ctx.save();
        ctx.shadowBlur = 0;
        ctx.setLineDash([]);
        ctx.strokeStyle = isDark ? "#a5f3fc" : "#0891b2";
        ctx.globalAlpha = 0.28;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(sPt.x, sPt.y, Math.max(12, this.v25BodyR(spot.id) + 4) + breathe * 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
    return true;
  }

  private formatPatrolHealthLabel(): string {
    const spec = this.patrolLabelSpec;
    if (!spec) return this.patrolHealthLabel;
    const F = getFeatureStrings(this.getLang());
    if (spec.kind === "scan") return F.patrolInspectScanning(spec.n);
    return F.patrolInspectSummary(spec.n, spec.healthy, spec.orphan, spec.broken, spec.other);
  }

  private drawEyeballPatrolBeams(
    ctx: CanvasRenderingContext2D,
    coords: Map<string, { x: number; y: number }>,
    perfNow: number
  ): void {
    const y = !this.patrolActive ? this.patrolYield : null;
    const yieldK = y ? (Date.now() - y.at < VESSEL_RETRACT_MS + (y.nodes.length) * VESSEL_STAGGER_MS ? 1 : 0) : 1;
    if (y && yieldK <= 0) { this.patrolYield = null; return; }
    if (!y && (!this.patrolActive || this.patrolInspectNodes.length === 0)) return;
    const saved = y
      ? {
          nodes: this.patrolInspectNodes,
          order: this.patrolCompletedOrder,
          phase: this.patrolPhase,
          label: this.patrolHealthLabel,
          labelSpec: this.patrolLabelSpec,
          results: this.patrolNodeResult,
          startedAt: this.patrolInspectStartedAt,
        }
      : null;
    if (y) {
      this.patrolInspectNodes = y.nodes;
      this.patrolCompletedOrder = y.order;
      this.patrolPhase = y.phase === "glide" ? "retract" : y.phase;
      this.patrolHealthLabel = y.label;
      this.patrolLabelSpec = y.labelSpec;
      this.patrolNodeResult = y.results;
      this.patrolInspectStartedAt = y.startedAt;
    }
    try {
      this.drawEyeballPatrolBeamsInner(ctx, coords, perfNow, y ? -2 : -1, yieldK, y ? Date.now() - y.at : -1);
    } finally {
      if (saved) {
        this.patrolInspectNodes = saved.nodes;
        this.patrolCompletedOrder = saved.order;
        this.patrolPhase = saved.phase;
        this.patrolHealthLabel = saved.label;
        this.patrolLabelSpec = saved.labelSpec;
        this.patrolNodeResult = saved.results;
        this.patrolInspectStartedAt = saved.startedAt;
      }
    }
  }

  private drawEyeballPatrolBeamsInner(
    ctx: CanvasRenderingContext2D,
    coords: Map<string, { x: number; y: number }>,
    perfNow: number,
    reachOverride: number,
    alphaK: number,
    yieldMs = -1
  ): void {
    const brain = this.codexJellyfish.getBrainScreenPoint();
    if (!brain) return;
    const now = Date.now();
    const reach = yieldMs >= 0 ? 1 : reachOverride >= 0 ? reachOverride : this.patrolVesselReach(now);
    const isDark = this.detectDarkTheme();
    const R = this.codexJellyfish.getEyeballScreenRadius() || EYEBALL_RADIUS;
    ctx.save();
    ctx.globalAlpha = alphaK;
    ctx.shadowBlur = 0;
    ctx.setLineDash([]);
    if (reach > 0.001) {
      const easeAll = reach;
      const nV = this.patrolInspectNodes.length;
      this.patrolInspectNodes.forEach((id, i) => {
        const pt = coords.get(id);
        if (!pt) return;
        const mo = yieldMs >= 0
          ? (() => { const g = vesselGroupReach(i, nV, 0, yieldMs, this.patrolYield ? this.patrolYield.reach : 1); return { reach: g.reach, alpha: g.alpha }; })()
          : this.patrolVesselMotion(i, nV, now);
        const ease = mo.reach;
        if (ease <= 0.005) return;
        const vAlpha = alphaK * mo.alpha;
        const dx = pt.x - brain.x;
        const dy = pt.y - brain.y;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist;
        const uy = dy / dist;
        // Root anchored on the sclera rim, 0.88R toward the target.
        const rim = Math.min(0.88 * R, dist * 0.5);
        const p0 = { x: brain.x + ux * rim, y: brain.y + uy * rim };
        const bodyR = this.v25BodyR(id);
        const p3 = { x: pt.x - ux * (bodyR + 2), y: pt.y - uy * (bodyR + 2) };
        const pts = vesselCurve(p0, p3, "patrol", perfNow, i, Math.max(0.02, ease));
        const res = this.patrolNodeResult.get(id);
        const flashAge = res ? now - res.at : Infinity;
        const flashDur = res && res.kind === "green" ? 350 : 450;
        const flashing = !!res && flashAge < flashDur && res.at >= this.patrolInspectStartedAt;
        const flashCol = res ? (res.kind === "green" ? "#38d9a9" : res.kind === "yellow" ? "#f5b942" : "#ff5c77") : "";
        const flashK = flashing ? 1 - flashAge / flashDur : 0;
        const tube = isDark ? "148, 38, 56" : "138, 34, 52";
        drawVessel(ctx, {
          pts,
          style: "patrol",
          dark: isDark,
          width: vesselWidth(R),
          alpha: vAlpha,
          now: perfNow,
          seed: i,
          reach: Math.max(0.02, ease),
          core: flashing ? flashCol : undefined,
          concurrent: nV,
        });
        if (ease >= 0.999 && yieldMs < 0 && (this.patrolPhase === "extend" || this.patrolPhase === "check")) {
          // Section 22: the touch flash plays its full 0.32s, continuing into the check phase.
          const extDur = VESSEL_EXTEND_MS + i * VESSEL_STAGGER_MS;
          const since = this.patrolPhase === "extend" ? now - this.patrolPhaseAt - extDur : now - this.patrolPhaseAt + (this.patrolExtendDur - extDur);
          drawTouchFlash(ctx, pt, Math.max(9, bodyR + 3), since, isDark ? "#56e4d6" : "#22c7b8", vAlpha);
        }
        // Docking ring lights only once the vessel tip has just reached the node (ease > 0.82).
        // Healthy nodes show it only for the brief result flash; problem nodes keep it while docked.
        const tip = pts[pts.length - 1];
        const healthyDone = !!res && res.kind === "green" && !flashing;
        if (ease > 0.82 && !healthyDone) {
          const baseCol = res ? (res.kind === "green" ? "#38d9a9" : res.kind === "yellow" ? "#f5b942" : "#ff5c77") : `rgba(${tube}, 0.6)`;
          ctx.strokeStyle = baseCol;
          ctx.lineWidth = flashing ? 1.4 + 1.4 * flashK : 1.1;
          ctx.globalAlpha = (flashing ? 0.6 + 0.4 * flashK : 0.7) * vAlpha;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, Math.max(9, bodyR + 3) + (flashing ? flashK * 4 : 0), 0, Math.PI * 2);
          ctx.stroke();
        }
        void tip;
      });
    }
    if (this.patrolPhase === "check" || this.patrolPhase === "retract" || yieldMs >= 0) {
      this.drawPatrolCompletionLinks(ctx, coords, reach, isDark, perfNow, alphaK, yieldMs >= 0 ? yieldMs : this.patrolPhase === "retract" ? now - this.patrolPhaseAt : -1);
    }
    const patrolLabel = this.formatPatrolHealthLabel();
    if (patrolLabel && reach > 0.2) {
      ctx.font = "600 11px var(--font-interface, sans-serif)";
      const tw = ctx.measureText(patrolLabel).width;
      const pw = tw + 16;
      const ph = 20;
      const tx = brain.x - pw / 2;
      const ty = brain.y + R + 14;
      ctx.globalAlpha = (0.95 * Math.min(1, reach)) * alphaK;
      ctx.fillStyle = "rgba(11, 18, 30, 0.88)";
      ctx.beginPath();
      ctx.roundRect(tx, ty, pw, ph, 10);
      ctx.fill();
      ctx.fillStyle = "#dff7f4";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(patrolLabel, brain.x, ty + ph / 2 + 0.5);
    }
    ctx.restore();
  }

  /**
   * Real Obsidian wikilink edges among the inspected batch, lit in real completion order.
   * Only edges that really exist in metadataCache.resolvedLinks between two batch nodes are drawn,
   * and only once both endpoints have really finished (activated by the later real finish).
   * No synthetic completion-order chain is ever drawn; with no real edges nothing is drawn here.
   * Each link extends 0->1 along the native straight line over ~220ms from its visual reveal time
   * (real finish, staggered only for display).
   */
  private drawPatrolCompletionLinks(
    ctx: CanvasRenderingContext2D,
    coords: Map<string, { x: number; y: number }>,
    reach: number,
    isDark: boolean,
    perfNow: number,
    linkAlphaK = 1,
    retractMs = -1
  ): void {
    const order = this.patrolCompletedOrder;
    if (order.length < 2) return;
    const resolved = this.manager.getApp().metadataCache.resolvedLinks || {};
    const ids = new Set(this.patrolInspectNodes);
    const edges: Array<[string, string]> = [];
    // Real Obsidian links only, and only between the inspected batch nodes (both directions).
    for (const a of ids) {
      const outs = resolved[a];
      if (!outs) continue;
      for (const b of Object.keys(outs)) if (b !== a && ids.has(b) && outs[b] > 0) edges.push([a, b]);
    }
    if (edges.length === 0) return;
    const links = buildPatrolActivationLinks(order, edges);
    const reveal = patrolVisualRevealTimes(order);
    const nowPerf = performance.now();
    void reach;
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineCap = "round";
    for (const l of links) {
      const a = coords.get(l.from), b = coords.get(l.to);
      if (!a || !b) continue;
      const t0 = reveal[l.activateIndex] ?? l.activateAt;
      const u = Math.max(0, (nowPerf - t0) / VESSEL_EXTEND_MS);
      if (u <= 0) continue;
      let e = vesselExtendEase(u);
      let la = 1;
      if (retractMs >= 0) {
        const ru = retractMs / VESSEL_RETRACT_MS;
        e *= vesselRetractRemain(ru);
        la = vesselRetractAlpha(ru);
      }
      if (e <= 0.005) continue;
      const R = this.codexJellyfish.getEyeballScreenRadius() || EYEBALL_RADIUS;
      drawVessel(ctx, {
        pts: vesselCurve(a, b, "capillary", perfNow, l.activateIndex, Math.max(0.02, e), 14),
        style: "capillary",
        dark: isDark,
        width: vesselWidth(R),
        alpha: la * linkAlphaK,
        now: perfNow,
        seed: l.activateIndex,
        reach: Math.max(0.02, e),
      });
    }
    ctx.restore();
  }

  private renderRepairOverlayRings(
    ctx: CanvasRenderingContext2D,
    coords: Map<string, { x: number; y: number }>,
    perfNow: number,
    isDark: boolean
  ): boolean {
    let drew = false;
    const pal = v25Palette(isDark);
    for (const [path, startAt] of Array.from(this.healedFlashes.entries())) {
      const elapsed = perfNow - startAt;
      if (elapsed >= REPAIR_RIPPLE_MS) {
        this.healedFlashes.delete(path);
        this.healedFrom.delete(path);
        continue;
      }
      const pt = coords.get(path);
      if (!pt) continue;
      const body = this.v25BodyR(path);
      const from = this.healedFrom.get(path) ?? 100;
      const to = this.v25NodeStatuses().get(path)?.score ?? 100;
      const u = Math.max(0, elapsed / REPAIR_RIPPLE_MS);
      ctx.save();
      ctx.globalAlpha = 1 - u * 0.5;
      drawScoreRing(ctx, pt, body + 4, from + (to - from) * u, pal);
      ctx.restore();
      if (drawRepairRipple(ctx, pt, body, elapsed, pal)) drew = true;
    }
    return drew;
  }

  /** After a repair: re-check the repaired notes and ripple only those whose issues really dropped. */
  private async verifyRepairs(fixed: string[], before: RepairIssue[], after: RepairScanReport, beforeScores: Map<string, number>): Promise<void> {
    const ok = verifiedRepairs(fixed, before, after.issues);
    if (ok.length > 0 && this.manager.phase1) {
      try { await this.manager.phase1.inspectPaths(ok, false); } catch { /* keep previous findings */ }
    }
    if (this.destroyed) return;
    for (const p of ok) {
      const left = new Set(after.issues.filter((i) => i.path === p).map((i) => i.code));
      const gone = before.filter((i) => i.path === p && !left.has(i.code)).map((i) => i.code);
      if (gone.length) this.manager.v25Recurrence.noteRepaired(p, gone);
    }
    this.v25NodeStatuses(true);
    const now = performance.now();
    for (const p of ok) {
      this.healedFlashes.set(p, now);
      this.healedFrom.set(p, beforeScores.get(p) ?? 100);
    }
    this.wakeLoop();
  }

  private v25Scores(paths: Iterable<string>): Map<string, number> {
    const st = this.v25NodeStatuses(true);
    const out = new Map<string, number>();
    for (const p of paths) out.set(p, st.get(p)?.score ?? 100);
    return out;
  }

  private renderRepairPanel(): void {
    const el = this.repairPanelEl;
    el.empty();
    const lang = this.getLang();
    const F = getFeatureStrings(lang);
    const isLeft = this.manager.getSettings().dockSide === "left";
    el.toggleClass("is-left-dock", isLeft);

    const head = el.createDiv({ cls: "t1p-ip-head" });
    const titleWrap = head.createDiv({ cls: "t1p-ip-title-wrap" });
    titleWrap.createSpan({ cls: "t1p-ip-title", text: F.repairTitle });

    const headRight = head.createDiv({ cls: "t1p-rp-head-right" });
    const closeBtn = headRight.createDiv({ cls: "t1p-ip-close", text: "×", attr: { role: "button", tabindex: "0" } });
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.closeRepairPanel();
    });

    if (!this.repairReport) {
      el.createDiv({ cls: "t1p-ip-empty", text: this.isRepairScanning || !this.repairLastSummary ? F.repairScanning : this.repairLastSummary });
      return;
    }

    const r = this.repairReport;
    const rtHealth = getRuntimeStrings(lang);
    const view = this.activeHealthView();
    this.healthViewSig = this.currentHealthSig();
    const overlays = this.getHealthOverlays(true);

    const matrixWrap = el.createDiv({ cls: `t1p-health-matrix-wrap is-${view || "off"}`, attr: { "data-view": view || "off" } });
    const matrixTop = matrixWrap.createDiv({ cls: "t1p-health-matrix-head" });
    const radioDefs: Array<{ view: HealthView; label: string }> = [
      { view: "heat", label: rtHealth.healthRadioHeatmap },
      { view: "missing", label: rtHealth.healthRadioMissing },
      { view: "orphan", label: rtHealth.healthRadioOrphans },
    ];
    const activeDef = radioDefs.find((d) => d.view === view);
    if (activeDef) {
      matrixTop.createSpan({ cls: `t1p-health-mode-pill is-${activeDef.view}`, text: ix(lang, "modeStatus", activeDef.label) });
    }
    const subKey = view === "missing" ? "matrixMissing" : view === "orphan" ? "matrixOrphan" : "matrixHeat";
    matrixTop.createSpan({ cls: "t1p-health-matrix-sub", text: ix(lang, subKey) });
    const radioRow = matrixWrap.createDiv({ cls: "t1p-health-matrix-radios" });
    for (const rd of radioDefs) {
      const active = rd.view === view;
      const rb = radioRow.createDiv({
        cls: `t1p-health-radio is-${rd.view}${active ? " is-active" : ""}`,
        attr: { role: "button", tabindex: "0", "aria-pressed": active ? "true" : "false", "data-view": rd.view },
      });
      rb.createSpan({ cls: "t1p-health-radio-dot" });
      rb.createSpan({ text: rd.label });
      rb.addEventListener("click", (e) => {
        e.stopPropagation();
        this.selectHealthView(rd.view);
      });
    }

    const body = matrixWrap.createDiv({ cls: `t1p-health-view is-${view || "off"}`, attr: { "data-view": view || "off" } });
    const banner = (text: string, count: number) =>
      body.createDiv({
        cls: `t1p-health-banner is-${view}${count === 0 ? " is-empty" : ""}`,
        text,
        attr: { role: "status", "aria-live": "polite", "data-count": String(count) },
      });

    if (view === "missing") {
      const items = overlays.missing.items;
      banner(items.length > 0 ? ix(lang, "missingOn", items.length) : ix(lang, "missingEmpty"), items.length);
      if (items.length > 0) this.renderHealthList(body, "missing", items, lang);
    } else if (view === "orphan") {
      const items = buildOrphanItems(overlays.orphans);
      banner(items.length > 0 ? ix(lang, "orphanOn", items.length) : ix(lang, "orphanEmpty"), items.length);
      if (items.length > 0) this.renderHealthList(body, "orphan", items, lang);
    } else {
      const now = Date.now();
      const cells = buildCalendarMatrix(this.vaultStamps(), now);
      if (view === "heat") {
        const activeCount = cells.reduce((sum, c) => sum + c.count, 0);
        banner(ix(lang, "heatOn", activeCount), activeCount);
        if (activeCount === 0) body.createDiv({ cls: "t1p-health-empty", text: ix(lang, "heatEmpty") });
      }
      const weekRow = body.createDiv({ cls: "t1p-health-matrix-weekdays" });
      for (const wd of rtHealth.healthWeekdays) {
        weekRow.createSpan({ cls: "t1p-health-weekday", text: wd });
      }
      const gridEl = body.createDiv({ cls: "t1p-health-matrix-grid" });
      for (const c of cells) {
        const day = new Date(c.day ?? now);
        const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
        const future = (c.day ?? 0) > now;
        const cell = gridEl.createDiv({
          cls: `t1p-health-cell is-l${c.level}${future ? " is-future" : ""}${c.path ? " is-clickable" : ""}`,
          attr: { title: ix(lang, "cellDay", iso, c.count), "data-day": iso },
        });
        const p = c.path;
        if (p) {
          cell.addEventListener("click", (e) => {
            e.stopPropagation();
            this.panToNote(p);
          });
        }
      }
    }

    el.createDiv({
      cls: "t1p-rp-stats",
      text: F.repairStats(r.totalNotes, r.counts.auto, r.counts.confirm, r.counts.blocked),
    });

    if (this.repairLastSummary) {
      el.createDiv({ cls: "t1p-ip-ok t1p-rp-summary", text: this.repairLastSummary, attr: { role: "status", "aria-live": "polite" } });
    }

    const actRow = el.createDiv({ cls: "t1p-ip-actions t1p-rp-actions" });
    const autoBtn = actRow.createDiv({
      cls: `t1p-ip-btn ${r.counts.auto > 0 ? "is-primary" : "is-disabled"}`,
      text: r.counts.auto > 0 ? F.btnFixAuto(r.counts.auto) : F.btnAutoZero,
      attr: { role: "button", tabindex: r.counts.auto > 0 ? "0" : "-1", "aria-disabled": r.counts.auto === 0 ? "true" : "false" },
    });
    autoBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (r.counts.auto === 0 || this.isRepairScanning) return;
      void this.handleRunAutoFix();
    });

    const scanning = this.isRepairScanning;
    const rescanBtn = actRow.createDiv({
      cls: `t1p-ip-btn t1p-rp-rescan${scanning ? " is-scanning" : ""}`,
      text: scanning ? ix(lang, "rescanning") : F.btnRescan,
      attr: { role: "button", tabindex: "0", "aria-busy": scanning ? "true" : "false" },
    });
    rescanBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.isRepairScanning) return;
      void this.runRepairScan(true, true);
    });

    if (this.repairUndoSnap && this.repairUndoSnap.entries.length > 0) {
      const rt = getRuntimeStrings(this.manager.getSettings().language);
      const undoLabel =
        this.repairUndoRounds > 1
          ? `${F.btnUndo(this.repairUndoSnap.entries.length)} (${rt.undoStackBadge(this.repairUndoRounds)})`
          : F.btnUndo(this.repairUndoSnap.entries.length);
      const undoBtn = actRow.createDiv({
        cls: "t1p-ip-btn",
        text: undoLabel,
        attr: { role: "button", tabindex: "0" },
      });
      undoBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.isRepairScanning) return;
        void this.handleUndoRepair();
      });
    }

    const tabs = el.createDiv({ cls: "t1p-ip-tabs" });
    const tabDefs: Array<{ key: "all" | RepairTier; label: string }> = [
      { key: "all", label: F.tabAll(r.counts.total) },
      { key: "blocked", label: F.tabBlocked(r.counts.blocked) },
      { key: "confirm", label: F.tabConfirm(r.counts.confirm) },
      { key: "auto", label: F.tabAuto(r.counts.auto) },
    ];
    for (const td of tabDefs) {
      const tb = tabs.createDiv({
        cls: `t1p-ip-tab ${this.repairFilter === td.key ? "is-active" : ""}`,
        text: td.label,
        attr: { role: "button", tabindex: "0" },
      });
      tb.addEventListener("click", (e) => {
        e.stopPropagation();
        this.repairFilter = td.key;
        this.renderRepairPanel();
      });
    }

    const listEl = el.createDiv({ cls: "t1p-rp-list" });
    const filtered =
      this.repairFilter === "all"
        ? r.issues
        : r.issues.filter((it) => it.tier === this.repairFilter);

    if (filtered.length === 0) {
      listEl.createDiv({
        cls: "t1p-ip-ok",
        text: r.counts.total === 0 ? F.emptyHealthy : F.emptyFilter,
      });
      return;
    }

    for (const it of filtered.slice(0, 60)) {
      const card = listEl.createDiv({ cls: `t1p-rp-card is-${it.tier}` });

      const top = card.createDiv({ cls: "t1p-rp-card-top" });
      const badgeCls = it.tier === "blocked" ? "is-danger" : it.tier === "confirm" ? "is-warn" : "is-write";
      const badgeTxt = it.tier === "blocked" ? F.badgeRed : it.tier === "confirm" ? F.badgeYellow : F.badgeGreen;
      top.createSpan({ cls: `t1p-ip-badge ${badgeCls}`, text: badgeTxt });

      const locBtn = top.createDiv({
        cls: "t1p-ip-link",
        text: it.title,
        attr: { role: "button", tabindex: "0", title: it.path },
      });
      locBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.panToNote(it.path);
      });

      const openBtn = top.createDiv({ cls: "t1p-ip-mini", text: F.btnOpen, attr: { role: "button", tabindex: "0" } });
      openBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.manager.openNoteByPath(it.path, typeof it.line === "number" ? it.line + 1 : undefined);
      });

      card.createDiv({ cls: "t1p-rp-path", text: `📍 ${it.path}` });
      card.createDiv({ cls: "t1p-rp-what", text: `🩺 ${it.summary}` });

      if (it.whyCannotAutoFix) {
        card.createDiv({
          cls: "t1p-rp-why",
          text: `${F.whyPrefix}${it.whyCannotAutoFix}`,
        });
      }

      const foot = card.createDiv({ cls: "t1p-rp-foot" });
      if (it.candidates && it.candidates.length > 0) {
        for (const cand of it.candidates) {
          const cb = foot.createDiv({
            cls: "t1p-rp-cand-btn",
            text: `✓ ${cand.label}`,
            attr: { role: "button", tabindex: "0" },
          });
          cb.addEventListener("click", (e) => {
            e.stopPropagation();
            void this.handleApplyYellowCandidate(it, cand);
          });
        }
      }
      if (it.tier !== "auto") {
        const copyBtn = foot.createDiv({
          cls: "t1p-ip-mini",
          text: F.btnCopyToBot,
          attr: { role: "button", tabindex: "0" },
        });
        copyBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          const txt = `${F.copyPromptHeader}
- ${F.copyPromptPath}: ${it.path}
- ${F.copyPromptIssue}: ${it.summary}
- ${F.copyPromptWhy}: ${it.whyCannotAutoFix}
- ${F.copyPromptHint}: ${it.suggestedNextStep}`;
          void navigator.clipboard?.writeText(txt);
          copyBtn.setText(F.btnCopied);
          this.scheduleTimeout(() => copyBtn.setText(F.btnCopyToBot), 1500);
        });
      }
    }
    if (filtered.length > 60) {
      listEl.createDiv({ cls: "t1p-ip-empty", text: F.truncNotice(60, filtered.length) });
    }
  }
}

export class NativeGraphOverlayManager {
  public phase1!: Phase1Runtime;
  public phase2 = new Phase2Tracker(6000, 2600);
  public v25Recurrence = new RecurrenceTracker();
  public v25Snooze = new SnoozeStore();
  public v25Recycle = new RecycleLog();
  public v25L1Tried = new Set<string>();
  public v25L1Busy = false;
  public v25L1At = 0;
  public getOfflineBotIds(): Set<string> {
    return this.store.getOfflineBotIds();
  }
  public v25StageBeams = new Map<string, number>();
  public phase3!: Phase3Runtime;
  public phase4i!: Phase4InsightsRuntime;
  private app: App;
  private cb: OverlayManagerCallbacks;
  private store: SessionStore;
  private telemetry: NodeTelemetryStore;
  private overlays = new Map<WorkspaceLeaf, GraphLeafOverlay>();

  private focusedBotId: string | null = null;
  private hoveredBotId: string | null = null;
  private relayTracker = new TriPartyRelayTracker(120_000);
  private physicalFeedback = new NodePhysicalFeedbackLayer();
  private unifiedReplayTimers: number[] = [];
  private unifiedReplaying = false;
  private frozen = false;
  private presentationMode = false;
  private mutedBotIds = new Set<string>();
  private replayPaused = false;
  private streamListener: ((payload: Record<string, unknown>) => void) | null = null;
  private keydownHandler: (e: KeyboardEvent) => void;
  private sweepTimer: number | null = null;
  private managerDestroyed = false;

  constructor(app: App, cb: OverlayManagerCallbacks) {
    this.app = app;
    this.cb = cb;

    this.telemetry = new NodeTelemetryStore(
      app,
      () => this.cb.getSettings(),
      () => {
        for (const ov of this.overlays.values()) ov.wakeLoop();
      },
      (pulse) => this.dispatchTelemetryPulse(pulse)
    );
    this.telemetry.init();
    this.phase1 = new Phase1Runtime(app, {
      getSettings: () => this.cb.getSettings(),
      resolveVaultPath: (raw) => this.store.resolveVaultPath(raw),
      wake: () => { for (const ov of this.overlays.values()) ov.wakeLoop(); },
      isSnoozed: (p) => this.v25Snooze.isSnoozed(p, Date.now()),
    });
    this.phase1.setAgentSignalSink((sig) => this.handleCodexSignal(sig, true));
    this.phase1.start();
    this.phase3 = new Phase3Runtime(() => this.cb.getSettings(), () => {
      for (const ov of this.overlays.values()) ov.wakeLoop();
      this.broadcastDomSync();
    });
    // v2.4: Phase 3 local hardware radar removed — runtime never started (no port/CPU/disk probes).
    this.phase4i = new Phase4InsightsRuntime(app, () => this.cb.getSettings(), () => {
      for (const ov of this.overlays.values()) ov.wakeLoop();
    });
    this.phase4i.start();

    this.store = new SessionStore(app, {
      getSettings: () => this.cb.getSettings(),
      saveSettings: () => this.cb.saveSettings(),
      isTestLoopRunning: () => this.cb.isTestLoopRunning(),
      onAutoStopTest: () => this.cb.onStopTest(true),
      isFrozen: () => this.frozen,
      onSessionEvent: () => {
        for (const ov of this.overlays.values()) ov.wakeLoop();
      },
      onHandoff: (fromId, toId, color, rgb, isTest) => {
        for (const ov of this.overlays.values()) {
          ov.addHandoffArc(fromId, toId, color, rgb, isTest);
        }
      },
      onStateChanged: () => {
        this.broadcastDomSync();
        this.cb.onActivityChange();
      },
    });

    // True 1Hz live elapsed timer & expiry/stalled sweeper
    this.keydownHandler = (e: KeyboardEvent) => {
      // Enter / Space activates our <div role="button"> controls (native <button> semantics)
      if ((e.key === "Enter" || e.key === " ") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const kt = e.target as HTMLElement | null;
        if (
          kt &&
          kt.tagName !== "BUTTON" &&
          kt.getAttribute("role") === "button" &&
          kt.getAttribute("aria-disabled") !== "true" &&
          kt.closest(".t1p-graph-host, .t1p-portal-root")
        ) {
          e.preventDefault();
          kt.click();
          return;
        }
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "P" || e.key === "p")) {
        if (this.overlays.size === 0) return;
        e.preventDefault();
        this.togglePresentationMode();
        return;
      }
      if (e.key === "Escape") {
        for (const ov of this.overlays.values()) {
          if (ov.dismissOpenPopover()) {
            e.preventDefault();
            return;
          }
        }
        let releasedFollow = false;
        for (const ov of this.overlays.values()) {
          if (ov.isEyeballFollowLocked()) {
            ov.releaseEyeballFollow();
            releasedFollow = true;
          }
        }
        if (releasedFollow) {
          e.preventDefault();
          return;
        }
        if (this.presentationMode) {
          this.setPresentationMode(false);
        } else if (this.focusedBotId) {
          this.focusedBotId = null;
          this.broadcastDomSync();
        } else {
          for (const ov of this.overlays.values()) ov.closeAllChrome();
        }
      }
    };
    window.addEventListener("keydown", this.keydownHandler);

    this.sweepTimer = window.setInterval(() => {
      const now25 = Date.now();
      const expired = this.v25Recycle.take(this.store.getRealTrail(), now25);
      if (expired.length) {
        const prot = this.cb.getSettings().protectedPaths || [];
        this.v25Recycle.add(expired.filter((r) => !r.notePath || !isPathProtected(r.notePath, prot)).length, now25);
        for (const ov of this.overlays.values()) ov.addV25Recycle(expired);
      }
      if (this.cb.getSettings().enableL1AutoRepair === true) {
        const first = this.overlays.values().next().value;
        if (first) void first.runV25L1Auto();
      }
      const res = this.store.sweepExpiredSessions();
      if (res.expired || res.stalledChanged) {
        this.broadcastDomSync();
        this.cb.onActivityChange();
      } else if (res.hasActive) {
        for (const ov of this.overlays.values()) ov.updateLiveTimersInPlace();
      }
    }, 1000);
  }

  public getVersion(): string {
    return this.cb.getVersion();
  }

  public async saveSettings(): Promise<void> {
    await this.cb.saveSettings();
  }

  public getSettings(): ConstellationSettings {
    return this.cb.getSettings();
  }

  public getAgents(): AgentProfile[] {
    return this.cb.getSettings().agents;
  }

  /** Phase 2: top-level vault folders for non-AI domain avatars (read-only listing). */
  public getDomainFolders(): string[] {
    try {
      const root = this.app.vault.getRoot();
      return (root.children || [])
        .filter((c) => !("extension" in c) && !c.name.startsWith("."))
        .map((c) => c.name)
        .sort();
    } catch {
      return [];
    }
  }

  public getActiveSessions(): Map<string, BotSession> {
    return this.store.getActiveSessions();
  }

  public getRealSessions(): Map<string, BotSession> {
    return this.store.getRealSessions();
  }

  public getActivityTrail(): ActivityRecord[] {
    return this.store.getActivityTrail();
  }

  public getFocusedBotId(): string | null {
    return this.focusedBotId;
  }

  public getSpotlightBotId(): string | null {
    return this.hoveredBotId || this.focusedBotId;
  }

  public getHoveredBotId(): string | null {
    return this.hoveredBotId;
  }

  public getBotsForNode(nodeId: string): string[] {
    return this.store.getBotsForNode(nodeId);
  }

  public getRecentNodesForBot(botId: string, limit = 8): string[] {
    return this.store.getRecentNodesForBot(botId, limit);
  }

  public setActiveEditorNote(nodePath: string | null): void {
    const resolved = nodePath ? this.store.resolveVaultPath(nodePath) : null;
    if (resolved) this.phase4i?.recordOpen(resolved);
    for (const ov of this.overlays.values()) {
      ov.setActiveEditorNode(resolved);
    }
  }

  public getRecentRelaysForNode(nodeId: string): TriPartyRelayEvent[] {
    return this.relayTracker.getRecentRelaysForNode(nodeId);
  }

  public renderRelaySparks(
    ctx: CanvasRenderingContext2D,
    coords: Map<string, ScreenPoint>,
    perfNow: number,
    nowMs: number,
    isDarkTheme: boolean
  ): boolean {
    return this.relayTracker.renderSparks(ctx, coords, perfNow, nowMs, isDarkTheme);
  }

  public renderPhysicalFeedback(
    ctx: CanvasRenderingContext2D,
    coords: Map<string, ScreenPoint>,
    perfNow: number,
    nowMs: number,
    isDarkTheme: boolean
  ): boolean {
    return this.physicalFeedback.render(ctx, coords, perfNow, nowMs, isDarkTheme);
  }

  public handleVaultDelete(rawPath: string): void {
    this.store.handleNoteDeleted(rawPath);
    this.relayTracker.handleNoteDeleted(rawPath);
    this.physicalFeedback.trigger(rawPath, "delete");
    for (const ov of this.overlays.values()) ov.wakeLoop();
  }

  public handleVaultRename(oldPath: string, newPath: string): void {
    this.store.handleNoteRenamed(oldPath, newPath);
    this.relayTracker.handleNoteRenamed(oldPath, newPath);
    this.physicalFeedback.trigger(newPath, "write");
    for (const ov of this.overlays.values()) ov.wakeLoop();
  }

  public setHoveredBotId(botId: string | null): void {
    if (this.hoveredBotId === botId) return;
    this.hoveredBotId = botId;
    for (const ov of this.overlays.values()) ov.wakeLoop();
  }

  public toggleFocusBot(botId: string): void {
    this.focusedBotId = this.focusedBotId === botId ? null : botId;
    this.broadcastDomSync();
  }

  public isTestLoopRunning(): boolean {
    return this.cb.isTestLoopRunning();
  }

  public isReplaying(): boolean {
    return this.store.isReplaying();
  }

  public getReplayProgress(): number {
    return this.store.getReplayProgress();
  }

  public isPresentationMode(): boolean {
    return this.presentationMode;
  }

  public setPresentationMode(enabled: boolean): void {
    if (this.presentationMode === enabled) return;
    this.presentationMode = enabled;
    const str = getStrings(this.cb.getSettings().language);
    if (enabled) {
      for (const ov of this.overlays.values()) ov.closeAllChrome();
      new Notice(str.noticeZenEntered, 2000);
    } else {
      new Notice(str.noticeZenExited, 1500);
    }
    this.broadcastDomSync();
  }

  public togglePresentationMode(): void {
    this.setPresentationMode(!this.presentationMode);
  }

  public getNodeTouchHistory(nodePath: string) {
    return this.store.getNodeTouchHistory(nodePath);
  }

  public getNodeTotalTouchCount(nodePath: string): number {
    return this.store.getNodeTotalTouchCount(nodePath);
  }

  public isFrozen(): boolean {
    return this.frozen;
  }

  public toggleFreeze(): void {
    this.frozen = !this.frozen;
    this.broadcastDomSync();
  }

  public unfreeze(): void {
    if (!this.frozen) return;
    this.frozen = false;
    this.broadcastDomSync();
  }

  public triggerTestPulse(): void {
    this.store.stopReplay();
    this.cb.onTriggerTest();
  }

  public reconnectServer(): void {
    this.cb.onReconnectServer();
  }

  public applyPreset(preset: GraphLayoutPreset | "restore"): void {
    this.cb.onApplyPreset(preset);
  }

  public async toggleOverlayFlag(
    flag: "showHeatmap" | "showOrphans" | "showMissingLinks" | "showHealthAudit"
  ): Promise<void> {
    const s = this.cb.getSettings();
    s[flag] = !s[flag];
    await this.cb.saveSettings();
    this.broadcastDomSync();
  }

  public async toggleIdlePatrol(): Promise<void> {
    const s = this.cb.getSettings();
    s.enableIdlePatrol = s.enableIdlePatrol === false;
    await this.cb.saveSettings();
    this.broadcastDomSync();
    for (const ov of this.overlays.values()) ov.wakeLoop();
  }

  public async toggleNodeHealthMarkers(): Promise<void> {
    const s = this.cb.getSettings();
    s.enableNodeHealthMarkers = s.enableNodeHealthMarkers === false;
    await this.cb.saveSettings();
    this.broadcastDomSync();
    for (const ov of this.overlays.values()) ov.wakeLoop();
  }

  public markAmbientHealthDirty(): void {
    for (const ov of this.overlays.values()) ov.markHealthDirty();
  }

  public setPersistedDockMode(mode: DockMode): void {
    this.cb.getSettings().dockMode = mode;
    void this.cb.saveSettings();
  }

  public getHealthInfo(): HealthInfo {
    const srv = this.cb.getServerStatus();
    return {
      listening: srv.listening,
      port: srv.port,
      error: srv.error,
      lastPacketAt: srv.lastPacketAt,
      jsonlEnabled: srv.jsonlEnabled,
      jsonlPath: srv.jsonlPath,
      realActive: this.store.getRealSessions().size,
      testActive: this.store.getTestSessions().size,
      stalledCount: this.store.getStalledCount(),
    };
  }

  public getNodeHeatMap(): Map<string, number> {
    return this.store.getNodeHeatMap();
  }

  public getMissingLinkCandidates() {
    return this.store.getMissingLinkCandidates();
  }

  public dismissMissingLink(key: string): void {
    this.store.dismissMissingLink(key);
  }

  public async appendMissingLink(fromPath: string, toPath: string): Promise<boolean> {
    return this.store.appendMissingLink(fromPath, toPath);
  }

  public getOrphanNodeIds(): Set<string> {
    const linked = new Set<string>();
    const resolved = this.app.metadataCache.resolvedLinks || {};
    for (const [src, targets] of Object.entries(resolved)) {
      const keys = Object.keys(targets || {}).filter((k) => targets[k] > 0);
      if (keys.length > 0) {
        linked.add(src);
        for (const k of keys) linked.add(k);
      }
    }
    const orphans = new Set<string>();
    for (const f of this.app.vault.getMarkdownFiles()) {
      if (!linked.has(f.path)) orphans.add(f.path);
    }
    return orphans;
  }

  public getOneHopNeighbors(nodePath: string): string[] {
    return this.store.getOneHopNeighbors(nodePath);
  }

  public resolvePathsViaMetadataCache(recordId?: string, aliases?: string[]): string[] {
    return this.store.resolvePathsViaMetadataCache(recordId, aliases);
  }

  public resolveVaultPath(raw: string): string {
    return this.store.resolveVaultPath(raw);
  }

  public wasRecentlyReportedViaEvent(path: string, withinMs = 3000): boolean {
    return this.store.wasRecentlyReportedViaEvent(path, withinMs);
  }

  public getApp(): App {
    return this.app;
  }

  public getVaultFileByPath(resolvedPath: string): TFile | null {
    const f = this.app.vault.getAbstractFileByPath(resolvedPath);
    return f instanceof TFile ? f : null;
  }

  public triggerCrossPulse(botId: string, kind: CrossPulseKind, label: string): void {
    for (const ov of this.overlays.values()) {
      ov.triggerCrossPulse(botId, kind, label);
    }
  }

  public async generateRoundBattleReport(codexSnap?: CodexJellyfishInspectSnapshot | null): Promise<void> {
    let snap = codexSnap || null;
    if (!snap) {
      for (const ov of this.overlays.values()) {
        snap = ov.getCodexInspectSnapshot();
        break;
      }
    }
    const lang = this.cb.getSettings().language;
    const diff = computePlanVsActual(
      this.store.getActiveSessions(),
      snap,
      (raw) => this.store.resolveVaultPath(raw),
      lang
    );
    const md = buildRoundBattleReportMarkdown({
      agents: this.getAgents(),
      sessions: this.store.getActiveSessions(),
      trail: this.store.getActivityTrail(),
      codexSnap: snap,
      diff,
      language: lang,
      allVaultPaths: this.app.vault.getMarkdownFiles().map((f) => f.path),
    });
    await saveRoundBattleReportToVault(this.app, md, {
      folder: this.cb.getSettings().reportFolder,
      language: lang,
      protectedPaths: this.cb.getSettings().protectedPaths || [],
    });
  }

  public openNoteByPath(rawPath: string, line?: number): void {
    const path = this.store.resolveVaultPath(rawPath);
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) {
      const state = typeof line === "number" && line > 0 ? { eState: { line: Math.max(0, line - 1) } } : undefined;
      void this.app.workspace.getLeaf(false).openFile(file, state);
    }
  }

  public setStreamListener(fn: ((payload: Record<string, unknown>) => void) | null): void {
    this.streamListener = fn;
    this.telemetry.onStreamEvent = fn || undefined;
  }

  public getGraphContext(nodePath: string): unknown {
    const resolved = this.store.resolveVaultPath(nodePath);
    return this.telemetry.getGraphContext(resolved);
  }

  public async dismissColorLegend(): Promise<void> {
    this.cb.getSettings().hideColorLegend = true;
    await this.cb.saveSettings();
  }

  public async toggleAuditSubFlag(
    sub: "auditShowOrphans" | "auditShowMissingLinks" | "auditShowBrokenStale" | "auditShowConflicts" | "auditShowBloated"
  ): Promise<void> {
    const s = this.cb.getSettings();
    s[sub] = s[sub] === false ? true : false;
    s.showHealthAudit = true;
    await this.cb.saveSettings();
    for (const ov of this.overlays.values()) ov.wakeLoop();
    this.broadcastDomSync();
  }

  public async toggleFollowBot(botId: string): Promise<void> {
    const s = this.cb.getSettings();
    s.followBotId = s.followBotId === botId ? "" : botId;
    await this.cb.saveSettings();
    this.broadcastDomSync();
  }

  public toggleMuteBot(botId: string): void {
    if (this.mutedBotIds.has(botId)) this.mutedBotIds.delete(botId);
    else this.mutedBotIds.add(botId);
    this.broadcastDomSync();
  }

  public isBotMuted(botId: string): boolean {
    return this.mutedBotIds.has(botId);
  }

  public isReplayPaused(): boolean {
    return this.replayPaused;
  }

  public toggleReplayPause(): void {
    this.replayPaused = !this.replayPaused;
    this.frozen = this.replayPaused;
    this.broadcastDomSync();
  }

  public seekReplay(fraction: number): void {
    const clamped = Math.max(0, Math.min(1, fraction));
    const trail = this.store.getActivityTrail();
    if (trail.length === 0) return;
    const idx = Math.min(trail.length - 1, Math.floor(clamped * trail.length));
    const rec = trail[idx];
    if (rec && rec.notePath) {
      this.store.handleEvent(
        {
          bot_id: rec.botId,
          bot_name: rec.botName,
          state: rec.state,
          direction: rec.direction,
          target_path: rec.notePath,
          process_label: rec.noteLabel,
          ttl_ms: 4000,
        },
        true
      );
      this.broadcastDomSync();
    }
  }

  private clearUnifiedReplayTimers(): void {
    for (const id of this.unifiedReplayTimers) window.clearTimeout(id);
    this.unifiedReplayTimers = [];
    this.unifiedReplaying = false;
  }

  public stopReplay(): void {
    this.replayPaused = false;
    this.frozen = false;
    this.clearUnifiedReplayTimers();
    this.store.stopReplay();
    for (const ov of this.overlays.values()) {
      ov.clearCodexTestSignals();
    }
    this.broadcastDomSync();
  }

  public async copyDailyWarReport(): Promise<void> {
    const md = redactExportText(this.telemetry.generateDailyWarReport());
    const ext = getExtStrings(this.cb.getSettings().language);
    try {
      await navigator.clipboard.writeText(md);
      new Notice(ext.reportCopied);
    } catch {
      new Notice(ext.reportCopied);
    }
  }

  public async saveDailyWarReport(): Promise<void> {
    const settings = this.cb.getSettings();
    const md = redactExportText(this.telemetry.generateDailyWarReport());
    const ext = getExtStrings(settings.language);
    const rt = getRuntimeStrings(settings.language);
    const protectedPaths = settings.protectedPaths || [];
    const rawFolder = (settings.reportFolder ?? "Agent-Pulse-Reports").trim();
    const folder = normalizePathSlash(rawFolder);
    const d = new Date();
    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const stem = `BigBBoy-War-Report-${dateStr}`;
    const filePath = folder ? `${folder}/${stem}.md` : `${stem}.md`;
    if (isPathProtected(filePath, protectedPaths)) {
      new Notice(rt.reportFailedNotice("protected path"), 4500);
      return;
    }
    if (folder && !(await this.app.vault.adapter.exists(folder))) {
      await this.app.vault.createFolder(folder);
    }
    const existing = this.app.vault.getAbstractFileByPath(filePath);
    if (existing instanceof TFile) {
      await this.app.vault.modify(existing, md);
    } else {
      await this.app.vault.create(filePath, md);
    }
    // v2.4: automatic "索引.md" index generation removed (reports never create/append an index).
    new Notice(`${ext.reportSaved}: ${filePath}`);
  }

  public async syncAgents(incoming: AgentProfile[], replace: boolean): Promise<void> {
    await this.store.syncAgents(incoming, replace);
  }

  public handleEvent(event: ConstellationEvent, fromReplay = false): void {
    const evBotId = String(event.bot_id || "");
    if (evBotId && this.mutedBotIds.has(evBotId)) return;
    this.store.handleEvent(event, fromReplay);
    if (!fromReplay && !event.is_test && this.streamListener) {
      this.streamListener({ type: "bot_event", bot_id: evBotId, state: event.state, target_path: event.target_path || event.output_path || event.input_path, ts: Date.now() });
    }
    if (fromReplay || event.is_test || isOfflineEvent(event)) return;
    this.recordPhase2(event);
    const rawPaths: string[] = [];
    for (const p of [
      event.target_path,
      event.output_path,
      event.input_path,
      event.source_note,
      event.output_note,
    ]) {
      if (p && p.trim()) rawPaths.push(p.trim());
    }
    if (Array.isArray(event.target_paths)) rawPaths.push(...event.target_paths);
    if (Array.isArray(event.context_paths)) rawPaths.push(...event.context_paths);
    if (Array.isArray(event.target_notes)) rawPaths.push(...event.target_notes);

    if (rawPaths.length === 0) return;
    const botId = String(event.bot_id || "unknown");
    const agent = this.getAgents().find((a) => a.id === botId);
    const botName = event.bot_name || agent?.name || botId;
    const color = event.color || agent?.color || "#0284c7";
    const st = String(event.state || event.activity || "").toLowerCase();
    const dir = String(event.direction || "").toLowerCase();
    const action: "read" | "write" | "think" | "error" =
      st === "error"
        ? "error"
        : st === "writing" || dir === "write"
          ? "write"
          : st === "thinking" || st === "coding"
            ? "think"
            : "read";
    const uniquePaths = Array.from(new Set(rawPaths.map((p) => this.store.resolveVaultPath(p))));
    const nowMs = Date.now();
    if (action === "write" && botId !== "local-edit" && !event.is_local_edit) {
      const outs = [event.output_path, event.target_path].filter((x): x is string => !!x && !!x.trim());
      const writePaths = outs.length ? Array.from(new Set(outs.map((p) => this.store.resolveVaultPath(p.trim())))) : uniquePaths.slice(0, 1);
      for (const wp of writePaths) {
        if (wp) this.phase1.noteWrite(wp, { actorId: "avatar:" + botId, actorName: botName, kind: "avatar", ts: nowMs });
      }
    }
    for (const resolved of uniquePaths) {
      this.telemetry.recordBotEvent(resolved, botId, botName, color, action, uniquePaths.length);
      this.physicalFeedback.trigger(resolved, action, nowMs);
      const rel = this.relayTracker.recordBotTouch(resolved, botId, botName, action, nowMs);
      if (rel) {
        const F = getFeatureStrings((this.cb.getSettings().language as LangCode) || "zh");
        for (const ov of this.overlays.values()) {
          ov.triggerCrossPulse(botId, "handoff", F.relayCodexToBot(botName));
        }
      }
    }
  }

  private recordPhase2(event: ConstellationEvent): void {
    const flags = effectiveFlags(this.cb.getSettings());
    const botId = String(event.bot_id || "").trim();
    if (!botId) return;
    const now = Date.now();
    if (flags.dispatchArcs) {
      const arc = detectDispatchArc({
        bot_id: botId,
        handoff_to: event.handoff_to,
        parent_bot_id: event.parent_bot_id,
        action: event.action || event.action_text,
        stage: event.stage,
        process_label: event.process_label,
      }, now);
      if (arc) {
        this.phase2.recordArc(arc, event.process_label || event.action_text || "");
        for (const ov of this.overlays.values()) ov.wakeLoop();
      }
    }
    if (!flags.workflowBeams) return;
    const paths: string[] = [];
    for (const p of [event.target_path, event.output_path, event.input_path, event.source_note, event.output_note]) {
      if (p && p.trim()) paths.push(p.trim());
    }
    if (Array.isArray(event.target_paths)) paths.push(...event.target_paths);
    const phase = classifyWorkflowPhase({
      state: String(event.state || event.activity || ""),
      stage: [event.stage, event.phase].filter(Boolean).join(" "),
      direction: event.direction,
      processLabel: event.process_label,
      action: event.action || event.action_text,
      statusText: event.status_text,
    });
    const label = String(event.process_label || event.action_text || event.status_text || event.stage || "").trim();
    const explicit = classifyWorkflowPhase({
      stage: [event.stage, event.phase].filter(Boolean).join(" "),
      processLabel: event.process_label,
      action: event.action || event.action_text,
      statusText: event.status_text,
      state: String(event.state || "") === "rejected" ? "rejected" : "",
    });
    for (const [k, t] of this.v25StageBeams) if (now - t > this.phase2.windowMs) this.v25StageBeams.delete(k);
    for (const p of Array.from(new Set(paths.map((x) => this.store.resolveVaultPath(x))))) {
      if (p) this.phase2.recordBeam(botId, p, phase, label, now);
      if (p && explicit !== "other") this.v25StageBeams.set(botId + "\u0000" + p, now);
    }
    for (const ov of this.overlays.values()) ov.wakeLoop();
  }

  private pickBotForRole(hint: MonitorRoleHint): AgentProfile | null {
    const agents = this.getAgents();
    if (agents.length === 0) return null;
    const matchers: Record<MonitorRoleHint, RegExp> = {
      lead: /a01|总控|总经理|lead|coord|orchestr/i,
      exec: /e01|工程|执行|codex|dev|exec|build/i,
      knowledge: /e03|知识|图谱|obsidian|brain|wiki|doc/i,
      qa: /e04|e02|测试|质检|qa|test|verify/i,
      guard: /a04|a03|风控|复核|安全|guard|audit|risk|review/i,
    };
    const re = matchers[hint];
    const found = agents.find((a) => re.test(`${a.id} ${a.name} ${a.duty}`));
    return found || agents[0];
  }

  private dispatchTelemetryPulse(pulse: TelemetryMonitorPulse): void {
    if (!this.cb.getSettings().watchVaultWrites) return;
    const bot = this.pickBotForRole(pulse.roleHint);
    if (!bot) return;
    this.store.handleEvent(
      {
        bot_id: bot.id,
        bot_name: bot.name,
        state: pulse.state,
        direction: pulse.direction,
        target_path: pulse.nodePath,
        process_label: pulse.label,
        ttl_ms: pulse.ttlMs || 12000,
        is_local_edit: true,
      },
      false
    );
  }

  public getNodeTelemetry(nodeId: string): NodeTelemetrySnapshot | null {
    return this.telemetry.getSnapshot(nodeId);
  }

  public getHumanFocusPath(): string | null {
    return this.telemetry.getHumanFocusPath();
  }

  public getTelemetry(nodePath?: string): unknown {
    if (nodePath) {
      const resolved = this.store.resolveVaultPath(nodePath);
      return {
        ok: true,
        node: this.telemetry.getSnapshot(resolved),
        humanFocusNode: this.telemetry.getHumanFocusPath(),
      };
    }
    return {
      ok: true,
      summary: this.telemetry.getSummary(),
      nodes: this.telemetry.getAllSnapshots(),
    };
  }

  public handleCodexSignal(signal: CodexJellyfishSignal, fromAgentWatcher = false): void {
    if (!fromAgentWatcher) this.phase1?.noteCodexSignal(signal);
    const nowMs = Date.now();
    for (const t of signal.targets || []) {
      const resolved = this.store.resolveVaultPath(t.query);
      if (!resolved) continue;
      const fbKind = signal.state === "error" || signal.protectedHit || t.mode === "error" ? "error" : t.mode;
      this.physicalFeedback.trigger(resolved, fbKind, nowMs);
      const rel = this.relayTracker.recordCodexTouch(resolved, t.mode, nowMs);
      if (rel) {
        const F = getFeatureStrings((this.cb.getSettings().language as LangCode) || "zh");
        for (const ov of this.overlays.values()) {
          ov.triggerCrossPulse(rel.botId, "handoff", F.relayBotToCodex(rel.botName));
        }
      }
    }
    for (const ov of this.overlays.values()) {
      ov.ingestCodexSignal(signal);
    }
  }

  public clearCodexTestSignals(): void {
    for (const ov of this.overlays.values()) {
      ov.clearCodexTestSignals();
    }
  }

  public pickVisibleDemoCluster(seedIdx: number, count = 4): string[] {
    for (const ov of this.overlays.values()) {
      const cluster = ov.pickVisibleCluster(seedIdx, count);
      if (cluster.length > 0) return cluster;
    }
    return [];
  }

  public pickRandomVisibleDemoNodes(count = 4): string[] {
    for (const ov of this.overlays.values()) {
      const nodes = ov.pickRandomVisibleNodes(count);
      if (nodes.length > 0) return nodes;
    }
    return [];
  }

  public async setDockSide(side: "left" | "right"): Promise<void> {
    const settings = this.cb.getSettings();
    if (settings.dockSide === side) return;
    settings.dockSide = side;
    await this.cb.saveSettings();
    this.broadcastDomSync();
    for (const ov of this.overlays.values()) {
      ov.wakeLoop();
    }
  }

  public clearTestBucketAndVisuals(): void {
    this.unfreeze();
    this.store.clearTestBucket();
    for (const ov of this.overlays.values()) {
      ov.clearTestVisuals();
      ov.clearCodexTestSignals();
    }
    this.broadcastDomSync();
  }

  public replayRecentActivity(taskId?: string): void {
    if (this.unifiedReplaying || this.store.isReplaying()) {
      this.stopReplay();
      return;
    }
    const botRecords = this.store.getReplayBufferSnapshot(taskId);
    let codexHistory: CodexJellyfishInspectSnapshot["history"] = [];
    for (const ov of this.overlays.values()) {
      codexHistory = ov.getCodexInspectSnapshot().history || [];
      break;
    }
    const relays = this.relayTracker.getAllRelays();
    const unified = mergeUnifiedTimeline({
      botRecords,
      codexHistory,
      relays,
      filterTaskId: taskId,
      maxItems: 120,
    });
    if (unified.length === 0) {
      this.store.replayRecentActivity(taskId);
      this.broadcastDomSync();
      return;
    }
    // If there are Codex or Relay entries, run chronological Joint Bot + Codex Unified Replay
    const codexCount = unified.filter((u) => u.source === "codex" || u.source === "conflict").length;
    const botCount = unified.filter((u) => u.source === "bot").length;
    if (codexCount === 0 && relays.length === 0) {
      this.store.replayRecentActivity(taskId);
      this.broadcastDomSync();
      return;
    }

    this.unifiedReplaying = true;
    const F = getFeatureStrings((this.cb.getSettings().language as LangCode) || "zh");
    new Notice(F.unifiedReplayNotice(unified.length, botCount, codexCount), 3800);

    const totalMs = Math.min(10000, Math.max(2600, unified.length * 380));
    const firstTs = unified[0].ts;
    const spanTs = Math.max(1, unified[unified.length - 1].ts - firstTs);

    unified.forEach((entry, idx) => {
      const delayMs =
        unified.length === 1
          ? 0
          : spanTs > 500
            ? Math.round(((entry.ts - firstTs) / spanTs) * totalMs)
            : Math.round((idx / (unified.length - 1)) * totalMs);
      const tid = window.setTimeout(() => {
        if (this.frozen || !this.unifiedReplaying) return;
        if (entry.source === "bot" && entry.botRecord) {
          this.store.handleEvent({ ...entry.botRecord.event, is_test: false, ttl_ms: 3600 }, true);
          for (const nid of entry.nodeIds) {
            this.physicalFeedback.trigger(nid, entry.botRecord.state || "read");
          }
        } else if ((entry.source === "codex" || entry.source === "conflict") && entry.codexEntry) {
          const ce = entry.codexEntry;
          this.handleCodexSignal({
            state: ce.state,
            label: ce.label,
            alertReason: ce.alertReason,
            protectedHit: ce.protectedHit,
            cwd: ce.cwd,
            contextLoad: ce.contextLoad,
            targets: ce.targets.map((t) => ({
              query: t.nodeId || t.query,
              mode: t.mode,
              dashed: t.dashed,
              label: t.label,
              protectedHit: t.protectedHit,
            })),
            ttlMs: 3600,
          });
        } else if (entry.source === "relay" && entry.relayEvent) {
          this.physicalFeedback.trigger(entry.relayEvent.nodeId, "write");
        }
        for (const ov of this.overlays.values()) ov.wakeLoop();
        if (idx === unified.length - 1) {
          const endTid = window.setTimeout(() => {
            this.clearUnifiedReplayTimers();
            this.broadcastDomSync();
          }, 900);
          this.unifiedReplayTimers.push(endTid);
        }
      }, delayMs);
      this.unifiedReplayTimers.push(tid);
    });
    this.broadcastDomSync();
  }

  public syncLeaves(): void {
    if (this.managerDestroyed) return;
    const settings = this.cb.getSettings();
    if (!settings.overlayEnabled) {
      this.destroyAllOverlays();
      return;
    }

    const leaves: WorkspaceLeaf[] = [...this.app.workspace.getLeavesOfType("graph")];
    if (settings.enableLocalGraph) {
      leaves.push(...this.app.workspace.getLeavesOfType("localgraph"));
    }

    const keep = new Set(leaves);
    for (const [leaf, ov] of Array.from(this.overlays.entries())) {
      if (!keep.has(leaf)) {
        ov.destroy();
        this.overlays.delete(leaf);
      }
    }

    for (const leaf of leaves) {
      if (!this.overlays.has(leaf)) {
        this.overlays.set(leaf, new GraphLeafOverlay(leaf, this));
      }
    }
  }

  public expandAllDocks(): void {
    for (const ov of this.overlays.values()) ov.expandDock();
  }

  public resetEyeballView(): void {
    for (const overlay of this.overlays.values()) {
      overlay.resetEyeballFollow();
    }
    this.fitAllGraphs(true);
  }

  public fitAllGraphs(rebalanceNodes = true): void {
    for (const ov of this.overlays.values()) ov.fitGraphToViewport(rebalanceNodes);
  }

  public syncLivePhysicsToAllGraphs(physics: Partial<GraphPhysicsOptions>): void {
    for (const ov of this.overlays.values()) ov.syncPhysics(physics);
  }

  public triggerNativeRedraw(): void {
    for (const ov of this.overlays.values()) ov.triggerNativeRendererRedraw();
  }

  public broadcastDomSync(): void {
    for (const ov of this.overlays.values()) ov.syncDomState();
  }

  public getDiagnostics(): {
    vaultNotesCount: number;
    attachedGraphViews: number;
    nativeNodesCount: number;
    activeAgents: string[];
    coordTier: string;
    jsonlPath: string;
  } {
    let nativeNodesCount = 0;
    let coordTier = "none";
    for (const ov of this.overlays.values()) {
      const d = ov.getDiagnostics();
      if (d.nativeNodesCount >= nativeNodesCount) {
        nativeNodesCount = d.nativeNodesCount;
        coordTier = d.coordTier;
      }
    }
    return {
      vaultNotesCount: this.app.vault.getMarkdownFiles().length,
      attachedGraphViews: this.overlays.size,
      nativeNodesCount,
      activeAgents: Array.from(this.store.getActiveSessions().keys()),
      coordTier,
      jsonlPath: this.cb.getSettings().jsonlPath || "",
    };
  }

  private destroyAllOverlays(): void {
    for (const ov of this.overlays.values()) ov.destroy();
    this.overlays.clear();
  }

  public destroy(): void {
    this.managerDestroyed = true;
    this.clearUnifiedReplayTimers();
    this.physicalFeedback.clear();
    window.removeEventListener("keydown", this.keydownHandler);
    if (this.sweepTimer !== null) {
      window.clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    this.phase1?.destroy();
    this.phase3?.stop();
    this.phase4i?.stop();
    this.telemetry.destroy();
    this.store.destroy();
    this.destroyAllOverlays();
  }
}
