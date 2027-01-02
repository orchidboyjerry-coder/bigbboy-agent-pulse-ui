import {protectSurface} from "./surface";
import {isWrite,type OperationMonitor} from "./operationMonitor";
import {eyeAction,productName,type Operation} from "./evidenceLedger";
import {tr as pulseText} from "./operationI18n";
import {activityReport} from "./operationReport";
import { kernel, floats } from "./pulseKernel";
import { VesselClock, drawVessel, vesselPalette, vesselCurve, vesselWidth, drawHealWrap, drawTouchFlash, trimEnds, vesselGroupReach, vesselExtendEase, vesselRetractRemain, vesselRetractAlpha, VESSEL_EXTEND_MS, VESSEL_RETRACT_MS, VESSEL_STAGGER_MS } from "./livingVessel";
import { redactExportText } from "./v24Guard";
import { coreText } from "./coreI18n";
import { hostText } from "./hostI18n";
import type { HostSnapshot } from "./hostModel";
import type { DiscoveryCue } from "./codexJellyfish";
import { ink } from "./theme";
import { GargantuaRenderer, GARGANTUA_WORLD_ANCHOR, hitTestCore, makeCoreField } from "./gargantuaCore";
import { getV24Strings, resolveV24Lang } from "./v24I18n";
import { cx as codexText } from "./codexI18n";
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
  repairCodeToIssue,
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
import { getPhase2Strings, getPhase4Strings } from "./featureI18n";
import { P4AckStore, buildOverview, collectAlerts, countBySeverity, formatAlertSummary, worstP4, type P4Alert, type P4Inputs } from "./phase4Center";
import { isBlockedOrAwaiting } from "./phase2Ecosystem";
import { Phase4InsightsRuntime } from "./phase4InsightsRuntime";
import { heatColor } from "./phase4Insights";
import { getPhase1Strings } from "./featureI18n";
import { getExtStrings, getFeatureStrings, getRuntimeStrings, getStrings, resolveLang, SUPPORTED_LANGS, type LangCode } from "./i18n";
import { BeamRenderer } from "./beamRenderer";
import { CodexJellyfishHoverInfo, CodexJellyfishInspectSnapshot, CodexJellyfishRenderer, CodexJellyfishSignal } from "./codexJellyfish";
import {
  applyAutoFixes,
  applyYellowCandidate,
  loadUndoHistoryFromPluginDir,
  RepairCandidateAction,
  RepairIssue,
  RepairScanReport,
  RepairTier,
  RepairUndoSnapshot,
  RepairUndoResult,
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
  mergeUnifiedTimeline,
  saveRoundBattleReportToVault,
  createFreshReport,
} from "./interactiveBridge";
import { DockPanel } from "./dockPanel";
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
  NativeGraphNodeLike,
  EyeballZones,
  NativeNodeAmbientFloat,
  NativeNodeLabels,
  ScreenPoint,
  applyNativeNodeDimming,
  applyTribalPackingAndFit,
  panToNode,
  findNativeCanvas,
  readNativeNodeCoords,
  syncLiveEnginePhysics,
} from "./graphLayout";
import { GraphLinks, NodeSignals, Action } from "./graphLinks";
import { linkDegrees, patrolFormatIssue } from "./vaultHealth";
import { healthFiles, healthScope } from "./healthScope";
import { observeNote, scanState } from "./scanReads";
import { detectSecretRisk, NodeTelemetrySnapshot, NodeTelemetryStore } from "./nodeTelemetry";
import { SessionStore } from "./sessionStore";
import {
  ActivityRecord,
  AgentProfile,
  BotSession,
  ConstellationEvent,
  ConstellationSettings,
  DockMode,
  ToolbarPosition,
  GraphLayoutPreset,
  basenameOf,
  hexToRgbString,
  isPathProtected,
  normalizeEvent,
} from "./types";

import { ChangedNotes } from "./changedNotes";
export interface OverlayManagerCallbacks {
  monitor?:OperationMonitor;
  getHosts?: () => readonly HostSnapshot[];
  onHostTick?: () => void;
  isCodexAvailable?: () => boolean;
  getVersion: () => string;
  getSettings: () => ConstellationSettings;
  saveSettings: () => Promise<void>;
  onActivityChange: () => void;
  onToggleTest?: () => void;
  onStopDemo?: () => void;
  isTestLoopRunning: () => boolean;
  onApplyPreset: (preset: GraphLayoutPreset | "restore") => void;
}

const EMPTY_GRAPH_SESSIONS = new Map<string,BotSession>();
const EMPTY_HEAT_MAP: Map<string, number> = new Map();
const EMPTY_ORPHAN_IDS: Set<string> = new Set();
const EMPTY_MISSING_LINKS: never[] = [];

const CHROME_EXCLUSION = ".t1p-v24-legend, .t1p-orb-core, .t1p-native-toolbar, .t1p-orb-stage, .t1p-orb-panel, .ap-lang-popover, .t1p-more-popover, .t1p-health-panel";

const HEALTH_FLAGS: Record<HealthView, "showHeatmap" | "showMissingLinks" | "showOrphans"> = {
  heat: "showHeatmap",
  missing: "showMissingLinks",
  orphan: "showOrphans",
};

type EyePage = "live" | "reconcile" | "health" | "alerts" | "insights";

class GraphLeafOverlay {
  private leaf: WorkspaceLeaf;
  private readonly mountedView: WorkspaceLeaf["view"];

  // Obsidian can reuse a leaf while replacing both the view and its canvas.
  // A disconnected tab alone is not proof of a replacement.
  public mountedOn(leaf: WorkspaceLeaf): boolean {
    const container = leaf.view.containerEl;
    return this.mountedView === leaf.view && this.hostEl === (container.querySelector(".view-content") || container);
  }
  private manager: NativeGraphOverlayManager;
  private hostEl: HTMLElement;
  private gargantuaCanvasEl: HTMLCanvasElement;
  private gargantuaCtx: CanvasRenderingContext2D | null;
  private gargantua = new GargantuaRenderer();
  private readonly flow=new VesselClock();
  public noteTraffic(count:number){this.flow.signal(count)}
  private gargantuaLegendEl: HTMLDivElement;
  private legendKeysEl: HTMLSpanElement;
  private legendStatusEl: HTMLSpanElement;
  private legendDotEl: HTMLSpanElement;
  // Fixed world-space anchor + live projected screen frame.
  private gargantuaWorldAnchor: { x: number; y: number } = { x: GARGANTUA_WORLD_ANCHOR.x, y: GARGANTUA_WORLD_ANCHOR.y };
  private gargantuaFieldWidth = 0;
  private gargantuaScreen: { sx: number; sy: number; horizonR: number; hitR: number; scale: number } | null = null;
  private gargantuaHover = false;
  private gargantuaPillEl: HTMLDivElement | null = null;
  private gargantuaPillSig = "";
  private gargantuaDownPt: { x: number; y: number } | null = null;
  private canvasEl: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private renderer: BeamRenderer;
  private nodeFloat = new NativeNodeAmbientFloat();
  private readonly codexJellyfish: CodexJellyfishRenderer;
  private discoveryQueue: Array<{ host?: HostSnapshot; at?: number; node?: string }> = [];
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
  private botFollowNode = "";
  private viewportClaimed = false;
  private botFollowPaused = false;
  private frameOrigin: ScreenPoint | null = null;
  private lockedEyeOffset: ScreenPoint | null = null;
  private lastFollowBot = "";
  private nodesDimmed = false;
  private readonly graphLinks = new GraphLinks();
  private readonly harvestNodes = new Set<string>();
  private readonly nodeSignals = new NodeSignals();
  private readonly motionPreference?: MediaQueryList;
  private lastFitW = 0;
  private lastFitH = 0;
  private restoreSurface?:()=>void;
  private panelObserver?:MutationObserver;
  private panelPaused=false;
  private frozenPerfNow: number | null = null;
  private frozenAt = 0;

  private hostClickHandler: (e: MouseEvent) => void;
  private hostMoveHandler: (e: MouseEvent) => void;
  private hostLeaveHandler: () => void;
  private hostDblClickHandler: (e: MouseEvent) => void;
  private hostContextMenuHandler: (e: MouseEvent) => void;
  private menuContext?: { x: number; y: number; attached: boolean };
  private recordContext = (e: MouseEvent): void => {
    const r = this.hostEl.getBoundingClientRect();
    const context = { x: e.clientX - r.left, y: e.clientY - r.top, attached: false };
    // Obsidian may construct its file menu on right-button down, before contextmenu bubbles.
    if (e.type === "contextmenu" && this.menuContext?.attached &&
        Math.hypot(this.menuContext.x - context.x, this.menuContext.y - context.y) < 8) return;
    this.menuContext = context;
    this.scheduleTimeout(() => { if (this.menuContext === context) this.menuContext = undefined; }, 1200);
  };
  private hoverCardEl: HTMLDivElement;
  private hoverTimer: number | null = null;
  private hoverLeaveTimer: number | null = null;
  private hoverNodeId: string | null = null;
  private summonHighlight: { nodeId: string; neighbors: string[]; untilMs: number } | null = null;
  private lastCoords: Map<string, ScreenPoint> = new Map();
  private frameCanvasMetrics: { offsetX: number; offsetY: number; bufferRatio: number; invRatio: number } | null = null;
  private nativeCanvasEl: HTMLCanvasElement | null = null;
  private frameDark?: boolean;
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
    this.nativeCanvasEl = findNativeCanvas(this.hostEl);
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
  private jellyPopTab: EyePage = "live";
  private eyePane!: HTMLDivElement;
  private eyeSignature = "";
  private botLedgerEl: HTMLDivElement;
  private codexReplayBarEl: HTMLDivElement;
  private repairPanelEl: HTMLDivElement;
  private repairModeOpen = false;
  private repairUndoRounds = 0;
  private isRepairScanning = false;
  private scanPulse = false;
  private scanFailed = false;
  private writingRepair = false;
  private previousDuty: ReturnType<GraphLeafOverlay["eyeDuty"]> = null;
  private previousObserver?: string;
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
  private patrolBots = new Map<string, number>();
  private patrolTargets = new Map<string, string>();
  // Eyeball-only idle health patrol (3-5 concurrent real nodes per stop)
  private patrolInspectNodes: string[] = [];
  private patrolInspectAnchor = "";
  private patrolInspectStartedAt = 0;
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
  // Four-tier smart patrol scheduler state (in-memory only; never written to the Vault)
  private patrolNodeStates = new Map<string, PatrolNodeState>();
  private patrolPhase: "glide" | "extend" | "check" | "retract" = "glide";
  private patrolPhaseAt = 0;
  private patrolPhaseDur = 1200;
  private patrolExtendDur = 180;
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
  private v25Budget = new BeamBudget();
  private v25Radii = new Map<string, number>();
  private v25Statuses = new Map<string, NodeStatus>();
  private v25StatusAt = 0;
  private v25StatusSrc: RepairScanReport | null = null;
  private v25StatusSrcAt = -1;
  private v25L3: string[] = [];
  private v25L3At = 0;
  private readonly nativeNodeLabels = new NativeNodeLabels();
  private readonly systemPaint = new Map<number, string>();
  private codexReplaySliderEl: HTMLInputElement;
  private codexReplayPauseBtn: HTMLElement;
  private codexReplayCloseBtn: HTMLElement;
  private codexReplayLabelEl: HTMLSpanElement;
  private plainDrag?: { id: string; x: number; y: number; pointer: number; dx: number; dy: number; moving: boolean };
  private restoreNodeClick?: () => void;
  private blockDragClick = false;
  private consumeDragClick = (event: MouseEvent) => {
    if (!this.blockDragClick || event.detail === 0) return;
    this.blockDragClick = false;
    event.stopPropagation();
    event.preventDefault();
  };
  // The vault owns this preference. Camera offsets and gestures belong to the leaf.
  private get eyeballFollowLocked() { return this.manager.getSettings().eyeFollowLocked === true; }
  private eyeballFollowVelX = 0;
  private eyeballFollowVelY = 0;
  private eyeballFollowLastPerf = 0;
  private manualPanStartPt: ScreenPoint | null = null;
  private motionSample?: {pointer:number; x:number; y:number; at:number; vx:number; vy:number; moving:boolean};
  private coast?: {node?:NativeGraphNodeLike; at:number; vx:number; vy:number; gap:number};
  private hostPointerDownHandler: (e: PointerEvent) => void;
  private hostPointerMoveHandler: (e: PointerEvent) => void;
  private hostPointerUpHandler: (e: PointerEvent) => void;
  private hostWheelHandler: (e: WheelEvent) => void;
  private lockHold?: number;
  private graphFocus(target:EventTarget|null):boolean{
    const doc=this.hostEl.ownerDocument;
    const el=target as HTMLElement|null;
    if(this.destroyed||!this.hostEl.isConnected||!this.hostEl.clientHeight)return false;
    if(el?.isContentEditable||el?.closest?.('input,textarea,select,button,[contenteditable=true],[role=textbox],[role=button],.cm-editor,.modal-container,.menu,.popover,.t1p-popover,.graph-controls,.t1p-dock,.t1p-orb-stage'))return false;
    if(el&&el!==doc.body&&el!==doc.documentElement&&(el as Node).nodeType===1)return this.hostEl.contains(el);
    return this.manager.getApp().workspace.activeLeaf===this.leaf&&
      !doc.querySelector(".modal-container,.menu:not(.is-hidden),.suggestion-container");
  }
  private cancelLockHold=()=>{
    if(this.lockHold!==undefined)this.hostEl.ownerDocument.defaultView?.clearTimeout(this.lockHold);
    this.lockHold=undefined;
  };
  private graphKeys=(e:KeyboardEvent)=>{
    if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||
      !this.graphFocus(e.target)||!this.graphFocus(this.hostEl.ownerDocument.activeElement))return;
    if(e.key==="Escape"){
      this.cancelLockHold();
      if(!this.eyeballFollowLocked)return;
      e.preventDefault();e.stopPropagation();
      if(!e.repeat)this.manager.setEyeLock(false);
    }else if(e.key===" "||e.code==="Space"){
      e.preventDefault();e.stopPropagation();
      if(e.repeat||this.eyeballFollowLocked||this.lockHold!==undefined)return;
      const doc=this.hostEl.ownerDocument;
      this.lockHold=doc.defaultView?.setTimeout(()=>{
        this.lockHold=undefined;
        if(this.graphFocus(doc.activeElement))this.manager.setEyeLock(true);
      },220);
    }
  };
  private graphKeyUp=(e:KeyboardEvent)=>{if(e.key===" "||e.code==="Space")this.cancelLockHold()};

  constructor(leaf: WorkspaceLeaf, manager: NativeGraphOverlayManager) {
    this.leaf = leaf;
    this.mountedView = leaf.view;
    this.manager = manager;
    this.hostEl = leaf.view.containerEl.querySelector<HTMLElement>(".view-content") || leaf.view.containerEl;
    this.motionPreference = this.hostEl.ownerDocument?.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)");
    this.hostEl.addClass("t1p-graph-host");
    this.applySoftLinksClass();

    // v2.4 Gargantua underlay: first child, lowest layer -> behind native graph + overlay canvases.
    this.gargantuaCanvasEl = this.hostEl.createEl("canvas", { cls: "t1p-gargantua-canvas" });
    this.hostEl.insertBefore(this.gargantuaCanvasEl, this.hostEl.firstChild);
    this.gargantuaCtx = this.gargantuaCanvasEl.getContext("2d");
    this.canvasEl = this.hostEl.createEl("canvas", { cls: "t1p-overlay-canvas" });
    this.ctx = this.canvasEl.getContext("2d");
    this.renderer = new BeamRenderer();
    this.codexJellyfish = new CodexJellyfishRenderer();
    this.codexJellyfish.setFollowLocked(this.eyeballFollowLocked, true);

    this.dock = new DockPanel(this.hostEl, {
      getVersion: () => this.manager.getVersion(),
      getSettings: () => this.manager.getSettings(),
      getHosts: () => this.manager.getHosts(),
      getPeers:()=>this.manager.monitor?.peers.view,
      getRail:()=>this.manager.monitor?.rail,
      openPeer:key=>this.manager.monitor?.open(undefined,key),
      getActiveAgents: () => this.manager.getActiveAgents(),
      getActiveSessions: () => this.manager.getActiveSessions(),
      getActivityTrail: () => this.manager.getActivityTrail(),
      getOfflineBotIds: () => this.manager.getOfflineBotIds(),
      getFocusedBotId: () => this.manager.getFocusedBotId(),
      isTestLoopRunning: () => this.manager.isTestLoopRunning(),
      isReplaying: () => this.manager.isReplaying(),
      getReplayProgress: () => this.manager.getReplayProgress(),
      isPresentationMode: () => this.manager.isPresentationMode(),
      isFrozen: () => this.manager.isFrozen(),
      onScan: () => void this.scanNow(),
      onToggleTest: () => {
        this.manager.toggleTest();
        if(this.manager.isTestLoopRunning()){
          // Return keyboard control to the graph after a toolbar click.
          const canvas=this.nativeGraphCanvas();
          if(canvas){
            const temporary=!canvas.hasAttribute("tabindex");
            if(temporary)canvas.setAttribute("tabindex","-1");
            canvas.focus({preventScroll:true});
            if(temporary)canvas.addEventListener("blur",()=>{
              if(canvas.getAttribute("tabindex")==="-1")canvas.removeAttribute("tabindex");
            },{once:true});
          }
        }
      },
      onOperations:this.manager.monitor ? ()=>this.manager.monitor?.open():undefined,
      onTogglePresentationMode: () => this.manager.togglePresentationMode(),
      onSetDockSide: (side) => void this.manager.setDockSide(side),
      onToggleRepair: () => void this.toggleRepairMode(),
      isRepairModeOpen: () => this.repairModeOpen,
      onSelectLanguage: (lang: LangCode) => { void this.switchLanguageLive(lang); },
      onFitTribes: () => this.fitGraphToViewport(true),
      onApplyPreset: (preset) => this.manager.applyPreset(preset),
      onToggleFreeze: () => this.manager.toggleFreeze(),
      onReplay: (taskId) => this.manager.replayRecentActivity(taskId),
      onToggleOverlayFlag: (flag) => void this.manager.toggleOverlayFlag(flag),
      onToggleIdlePatrol: () => void this.manager.toggleIdlePatrol(),
      onToggleNodeHealthMarkers: () => void this.manager.toggleNodeHealthMarkers(),
      onToggleSoloBot: (botId) => this.handleToggleSoloWithLedger(botId),
      onHoverBot: (botId) => this.manager.setHoveredBotId(botId),
      onFlyToNote: (path) => this.panToNote(path),
      onOpenNote: (path) => this.manager.openNoteByPath(path),
      onPersistDockMode: (mode) => this.manager.setPersistedDockMode(mode),
      onToolbarPosition: position => this.manager.setToolbarPosition(position),
      onDockModeChanged: () => this.wakeLoop(),
      onToggleAuditSubFlag: (sub) => void this.manager.toggleAuditSubFlag(sub),
      isFollowingBot: id => !this.eyeballFollowLocked && !this.botFollowPaused && this.manager.getSettings().followBotId === id,
      onToggleFollowBot: id => {
        // Manual navigation pauses only this leaf. One click restores it
        // without changing the selection on another open graph.
        if (this.botFollowPaused && this.manager.getSettings().followBotId === id) {
          this.botFollowPaused = false;
          this.dock.syncDomState();
          this.wakeLoop();
        } else void this.manager.toggleFollowBot(id);
      },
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
    this.botLedgerEl = this.hostEl.createDiv({ cls: "t1p-popover t1p-bot-ledger-pop is-hidden" });
    this.repairPanelEl = this.hostEl.createDiv({ cls: "t1p-popover t1p-repair-panel t1p-health-panel is-hidden" });
    this.panelObserver=new MutationObserver(()=>this.syncPanelLayer());
    for(const panel of [this.jellyPopEl,this.repairPanelEl,this.botLedgerEl])
      this.panelObserver.observe(panel,{attributes:true,attributeFilter:["class"]});
    const legend = this.gargantuaLegendEl = this.hostEl.createDiv({
      cls: "t1p-v24-legend", attr: { role: "button", tabindex: "0" },
    });
    this.legendKeysEl = legend.createSpan({ cls: "t1p-v24-keys" });
    const status = legend.createSpan({ cls: "t1p-v24-status" });
    this.legendDotEl = status.createSpan({ cls: "t1p-sb-dot", attr: { "aria-hidden": "true" } });
    this.legendStatusEl = status.createSpan();
    setIcon(legend.createSpan({ cls: "t1p-v24-chevron", attr: { "aria-hidden": "true" } }), "chevron-down");
    legend.addEventListener("click", (e) => {
      e.stopPropagation();
      void this.manager.toggleColorLegend();
    });
    legend.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.stopPropagation();
      e.preventDefault();
      if (!e.repeat) legend.click();
    });
    this.syncGraphStatus();
    this.gargantuaPillEl = this.hostEl.createDiv({ cls: "t1p-v24-core-pill is-hidden" });
    this.gargantuaPillEl.setAttribute("aria-hidden", "true");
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
    this.codexReplayCloseBtn = this.codexReplayBarEl.createDiv({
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
    this.codexReplayCloseBtn.addEventListener("click", (e) => {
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
    this.hostWheelHandler = (e) => {
      if ((e.target as Element | null)?.closest?.(`.t1p-dock, .t1p-popover, ${CHROME_EXCLUSION}, .t1p-bottom, .t1p-hover-card, .graph-controls`)) return;
      this.cancelCoast();
      this.noteManualViewport();
    };
    const ownerWindow=this.hostEl.ownerDocument.defaultView;
    ownerWindow?.addEventListener("keydown",this.graphKeys,true);
    ownerWindow?.addEventListener("keyup",this.graphKeyUp,true);
    ownerWindow?.addEventListener("blur",this.cancelLockHold);
    this.hostEl.addEventListener("click", this.hostClickHandler);
    this.hostEl.addEventListener("click", this.consumeDragClick, true);
    this.hostEl.addEventListener("dblclick", this.hostDblClickHandler);
    this.hostEl.addEventListener("contextmenu", this.recordContext, true);
    this.hostEl.addEventListener("contextmenu", this.hostContextMenuHandler);
    this.hostEl.addEventListener("mousemove", this.hostMoveHandler);
    this.hostEl.addEventListener("mouseleave", this.hostLeaveHandler);
    this.hostEl.addEventListener("pointerdown", this.hostPointerDownHandler, true);
    window.addEventListener("pointermove", this.hostPointerMoveHandler, true);
    window.addEventListener("pointerup", this.hostPointerUpHandler, true);
    window.addEventListener("pointercancel", this.abortNodeDrag, true);
    window.addEventListener("blur", this.abortNodeDrag);
    this.hostEl.addEventListener("wheel", this.hostWheelHandler, { passive: true, capture: true });

    this.resizeCanvas();
    this.resizeObserver = new ResizeObserver(() => {
      if (this.destroyed) return;
      this.resizeCanvas();
      this.dock.fitToolbar();
      this.syncGraphStatus();
      if (!this.jellyPopEl.hasClass("is-hidden")) this.placeEyePanel();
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
    this.restoreSurface=protectSurface(this.hostEl,"graph");
    this.resizeObserver.observe(this.hostEl);
    this.hostEl.ownerDocument.addEventListener("visibilitychange", this.onVisibility);

    if (this.manager.getSettings().autoFitGraphViewport) {
      this.initFitTimer = window.setTimeout(() => {
        this.initFitTimer = null;
        if (!this.destroyed) this.fitGraphToViewport(false);
      }, 420);
    }

    this.syncEyeStatus();
    this.wakeLoop();
  }

  private applySoftLinksClass(): void {
    const settings = this.manager.getSettings();
    if (!settings.softGraphLinks) this.graphLinks.reset();
    const soft = !!settings.softGraphLinks && !this.manager.isTestLoopRunning();
    this.hostEl.toggleClass("t1p-soft-links", soft);
    this.hostEl.toggleClass("t1p-links-busy", soft && this.manager.getActiveSessions().size > 0);
    this.hostEl.toggleClass("t1p-zen-mode", this.manager.isPresentationMode());
  }

  public closeAllChrome(): void {
    this.dock.closeAllChrome();
    this.hideInteractivePopovers();
    if (this.repairModeOpen) this.closeRepairPanel();
  }

  public dismissOpenPopover(): boolean {
    if (!this.jellyPopEl.hasClass("is-hidden")) {
      this.jellyPopEl.addClass("is-hidden");
      return true;
    }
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
    const radius = maxRadius ?? this.getScaledNodeHitRadius();
    const v = floats(coords.size * 2);
    let j = 0;
    for (const p of coords.values()) { v[j++] = p.x; v[j++] = p.y; }
    const index = kernel().nearest(coords.size, x, y, radius);
    return index < 0 ? null : Array.from(coords.keys())[index];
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
    this.crossPulse.push("local-edit", "scan", F.pulseSummonEyeball(label), 3000, "suck", resolved);
    new Notice(coreText(this.getLang(), "eye") + " · " + label, 3600);
    this.wakeLoop();
  }

  private fitEyeballAndTargets(): void {
    this.noteManualViewport();
    try {
      const view = this.leaf.view as { renderer?: NativeGraphRendererLike } | null;
      const renderer = view?.renderer;
      if (!renderer || typeof renderer.panX !== "number" || typeof renderer.panY !== "number") return;
      const nativeCanvas = this.nativeGraphCanvas();
      if (!nativeCanvas || nativeCanvas.clientWidth <= 0) return;
      const pts: ScreenPoint[] = [];
      const brainPt = this.codexJellyfish.getBrainScreenPoint();
      if (brainPt) pts.push(brainPt);
      const active = this.codexJellyfish.getActiveNodeIds();
      for (const id of active.length || !this.patrolActive ? active : this.patrolInspectNodes) {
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
      const targetCx = (hostW + this.dockReserve()) * 0.5;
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
    if (this.menuContext?.attached) { this.menuContext = undefined; this.hideHoverCard(); return; }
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
        item.setTitle(coreText(this.getLang(), "eye")).setIcon("eye").onClick(() => {
          this.showJellyfishInspectPopover(x, y);
        });
      });
      if (this.manager.isCodexAvailable()) menu.addItem((item) => {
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
      this.appendGraphActions(menu, hitNodeId, x, y);
      menu.showAtMouseEvent(e);
    }
  }

  /** Add the existing graph controls to Obsidian's own file menu when the renderer provides one. */
  public extendFileMenu(menu: Menu, path: string): void {
    const c = this.menuContext;
    if (!c || c.attached || !this.lastCoords.has(path)) return;
    c.attached = true;
    this.appendGraphActions(menu, path, c.x, c.y);
  }

  private appendGraphActions(menu: Menu, hitNodeId: string, x: number, y: number): void {
      const F = getFeatureStrings(this.getLang());
      menu.addItem((item) => {
        item.setTitle(coreText(this.getLang(), "eye")).setIcon("eye").onClick(() => {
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
  }

  private handleHostClick(e: MouseEvent): void {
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

    // The black hole and the toolbar share the same health results.
    {
      const down = this.gargantuaDownPt;
      this.gargantuaDownPt = null;
      const moved = down ? Math.hypot(x - down.x, y - down.y) : 0;
      if (moved < 6 && this.gargantuaHitAt(x, y)) {
        e.stopPropagation();
        this.hideHoverCard();
        void this.toggleRepairMode();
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
        void this.openHealthResults();
        return;
      }
    }

    // 2. Offscreen radar arrow click -> fly to note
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
  }

  private galaxyFitted = false;

  public flashGraphLinks(): void {
    if (this.destroyed || this.manager.isFrozen() || !this.manager.getSettings().softGraphLinks) return;
    const win = this.hostEl.ownerDocument.defaultView;
    this.graphLinks.trigger(performance.now(), !!win?.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    this.wakeLoop();
  }

  /** A late startup timer or resize must never take the camera from a gesture or a live track. */
  private noteManualViewport(): void {
    this.viewportClaimed = true;
    this.botFollowPaused = true;
  }

  public fitGraphToViewport(rebalanceNodes: boolean): boolean {
    if (this.destroyed || (!rebalanceNodes && (this.viewportClaimed || this.eyeballFollowLocked ||
        (!!this.lastFollowBot && !this.botFollowPaused)))) return false;
    if (rebalanceNodes) {
      this.botFollowPaused = true;
      this.viewportClaimed = false;
    }
    this.lastFitW = this.hostEl.clientWidth;
    this.lastFitH = this.hostEl.clientHeight;
    const galaxyRadius = this.nodeFloat.galaxy.outerRadius();
    if (rebalanceNodes && !galaxyRadius) this.nodeFloat.restoreBase(this.leaf);
    const ok = applyTribalPackingAndFit(
      this.leaf,
      this.hostEl,
      this.dock.dockEl.classList.contains("is-rail-left") ? "left" : "right",
      this.dockReserve() ? "mini" : "collapsed",
      rebalanceNodes && !galaxyRadius,
      galaxyRadius
    );
    if(ok&&galaxyRadius)this.gargantua.fitScale=this.graphWorldToCssScale();
    if (ok && rebalanceNodes) this.flashGraphLinks();
    if (ok) this.wakeLoop();
    return ok;
  }

  public panToNote(rawPath: string): void {
    const resolved = this.manager.resolveVaultPath(rawPath);
    const ok = panToNode(
      this.leaf,
      this.hostEl,
      this.dock.dockEl.classList.contains("is-rail-left") ? "left" : "right",
      this.dockReserve() ? "mini" : "collapsed",
      resolved
    );
    if (ok) { this.noteManualViewport(); this.wakeLoop(); }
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
        const ag = this.manager.getActiveAgents().find((x) => x.id === arc.from);
        const color = ag?.color || ink("cyan");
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
    this.demoEyes.clear();
    this.renderer.clearTestVisuals();
    this.wakeLoop();
  }

  // Recognition is a gaze cue only: no synthetic events, replay entries,
  // links or camera movement. The marker never enters the graph node map.
  public presentHosts(hosts: readonly HostSnapshot[], sweep: boolean, hands: HostSnapshot[]): void {
    const observer = this.codexJellyfish.getObserverName();
    const lost = hosts.some(h => h.role === "hand" && (!h.enabled || h.status === "missing") &&
      (observer === h.name || observer?.startsWith(h.name + " · ")));
    if (lost && !this.manager.isTestLoopRunning() && !this.manager.isReplaying()) this.codexJellyfish.clearAll();
    this.discoveryQueue = this.discoveryQueue.filter(cue => !cue.host ||
      hosts.some(h => h.id === cue.host!.id && h.enabled && h.detected && h.directory === cue.host!.directory));
    if (sweep) this.discoveryQueue.push({});
    for (const host of hands) this.discoveryQueue.push({host});
    this.syncDomState();
  }

  private hostProjectNote(project: string | undefined, coords: Map<string, ScreenPoint>): string | undefined {
    if (!project) return;
    let location = project.replace(/\\/g, "/").replace(/\/+$/, "");
    const adapter = this.manager.getApp().vault.adapter as { getBasePath?: () => string };
    const root = adapter.getBasePath?.().replace(/\\/g, "/").replace(/\/+$/, "");
    if (root && location.startsWith(root + "/")) location = location.slice(root.length + 1);
    if (!location || /^(?:\/|[a-z]:|\.\.(?:\/|$))/i.test(location)) return;
    const segment = location.split("/").pop();
    const paths = [location, location + ".md", location + "/" + segment + ".md", location + "/index.md"];
    return paths.find(p => coords.has(p) && !!this.manager.markdownFile(p));
  }

  private discoveryCue(now: number, coords: Map<string, ScreenPoint>): DiscoveryCue | undefined {
    if (!this.discoveryQueue.length) return;
    if (this.scanPulse || this.codexJellyfish.hasWork() || this.manager.isReplaying() ||
        this.manager.isTestLoopRunning() || this.eyeballFollowLocked || this.plainDrag?.moving || this.summonHighlight) {
      this.discoveryQueue.length = 0;
      return;
    }
    const reduced = !!this.motionPreference?.matches;
    while (this.discoveryQueue.length) {
      const part = this.discoveryQueue[0];
      const duration = part.host ? 720 : reduced ? 240 : 900;
      const elapsed = Math.max(0, now - (part.at ??= now));
      if (elapsed >= duration) {
        this.discoveryQueue.shift();
        continue;
      }
      const progress = elapsed / duration;
      if (!part.host) return {phase:"sweep", hostId:null, anchorKind:"none", target:null, elapsed, progress, reduced};
      if (part.node === undefined && coords.size) part.node = this.hostProjectNote(part.host.project, coords) ?? "";
      const point = part.node ? coords.get(part.node) : null;
      const w = this.lastCanvasWidth, h = this.lastCanvasHeight;
      const visible = point && point.x >= 12 && point.x <= w-12 && point.y >= 12 && point.y <= h-12;
      const target = visible ? {x: point.x, y: point.y} : {x: w * .66, y: h * .39};
      return {phase:"glance", hostId:part.host.id, anchorKind:visible ? "project" : "host", target, elapsed, progress, reduced};
    }
  }

  private drawHostCue(ctx: CanvasRenderingContext2D): void {
    const cue = this.codexJellyfish.getDiscoveryFrame();
    const part = this.discoveryQueue[0];
    if (!cue?.target || !part?.host || cue.hostId !== part.host.id) return;
    const {x, y} = cue.target;
    // A hand has no avatar, even briefly. Only highlight a real project
    // node. Without a matching note the gaze itself is the connection cue.
    if (cue.anchorKind !== "project" || !part.node) return;
    const radius = this.v25BodyR(part.node) + 6;
    ctx.save();
    ctx.globalAlpha = cue.intensity;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = ink("cyan");
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  public syncDomState(): void {
    if (this.destroyed) return;
    this.applySoftLinksClass();
    this.codexJellyfish.setLanguage(this.getLang());
    this.syncEyeStatus();
    this.dock.syncDomState();
    this.syncCodexReplayBar();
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

  public syncPanelLayer(){
    const paused=this.manager.panelActive||[this.jellyPopEl,this.repairPanelEl,this.botLedgerEl].some(el=>!el.hasClass("is-hidden"));
    if(this.panelPaused===paused)return;
    this.panelPaused=paused;
    this.hostEl.toggleClass("bbp-panel-open",paused);
    if(paused){
      this.cancelFrame();
      this.frozenPerfNow??=performance.now();this.frozenAt=Date.now();
    }else this.wakeLoop();
  }
  public getDiagnostics(): { nativeNodesCount: number; coordTier: string } {
    return {
      nativeNodesCount: this.lastNativeNodeCount,
      coordTier: this.lastCoordTier,
    };
  }

  // Every call, including those made inside renderFrame (auto-fit, follow,
  // changing demo targets), goes through this single pending slot per leaf.
  private readonly tick = (perfNow: number): void => {
    this.rafId = null;
    if (this.destroyed || this.panelPaused || this.hostEl.ownerDocument.hidden ||
        !this.hostEl.clientWidth || !this.hostEl.clientHeight) return;
    let keepGoing: boolean;
    try { keepGoing = this.renderFrame(perfNow); }
    finally { this.frameDark = undefined; }
    if (keepGoing) this.wakeLoop();
  };

  private readonly onVisibility = (): void => {
    if (this.hostEl.ownerDocument.hidden) {
      this.cancelFrame();
    } else {
      this.wakeLoop();
    }
  };

  private cancelFrame(): void {
    if (this.rafId === null) return;
    (this.hostEl.ownerDocument.defaultView ?? window).cancelAnimationFrame(this.rafId);
    this.rafId = null;
  }

  public wakeLoop(): void {
    if (this.destroyed || this.panelPaused || this.rafId !== null || this.hostEl.ownerDocument.hidden) return;
    this.rafId = (this.hostEl.ownerDocument.defaultView ?? window).requestAnimationFrame(this.tick);
  }

  private resolveTargetNodeIds(session: BotSession, coords: Map<string, ScreenPoint>): string[] {
    if (coords.size === 0 || session.state==="unknown") return [];
    const matched: string[] = [];
    const seen = new Set<string>();

    // SessionStore has already resolved metadata and unambiguous paths
    // at event time. Never rescan the vault from the frame loop.
    for (const q of session.targetQueries) {
      const hit=coords.has(q)?q:coords.has(q+".md")?q+".md":undefined;
      if (hit && !seen.has(hit)) {
        seen.add(hit);
        matched.push(hit);
      }
    }
    return matched;
  }

  /** Leave the eye clear of moving handoff badges. */
  private reserveEyeSpace(pt: ScreenPoint | null): void {
    this.labelPillBoxes.length = 0;
    if (!pt) return;
    const r = this.codexJellyfish.getEyeballScreenRadius() + 10;
    this.labelPillBoxes.push({x1:pt.x-r,y1:pt.y-r,x2:pt.x+r,y2:pt.y+r});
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

  private dockReserve(): number {
    const dock = this.dock.dockEl;
    if (!dock?.isConnected || dock.classList.contains("is-obstructed")) return 0;
    return dock.classList.contains("is-rail-left") ? 64 : -64;
  }

  private stepCameraFollow(perfNow: number, frozen: boolean): boolean {
    const eye = this.eyeballFollowLocked;
    const target = eye ? this.codexJellyfish.getBrainScreenPoint() :
      (!this.botFollowPaused && this.botFollowNode ? this.lastCoords.get(this.botFollowNode) : null);
    const m = this.frameCanvasMetrics;
    const r = (this.leaf.view as { renderer?: NativeGraphRendererLike })?.renderer;
    if (frozen || this.motionSample?.moving || this.coast || !target || !m || !r || typeof r.panX !== "number" || typeof r.panY !== "number" ||
        !Number.isFinite(r.panX + r.panY + target.x + target.y)) {
      this.lockedEyeOffset = null;
      this.eyeballFollowLastPerf = 0;
      this.eyeballFollowVelX = this.eyeballFollowVelY = 0;
      return false;
    }
    const dt = this.eyeballFollowLastPerf > 0 ? (perfNow - this.eyeballFollowLastPerf) / 1000 : 0.016;
    if (!(dt > 0)) return false;
    this.eyeballFollowLastPerf = perfNow;
    // Use the actually drawn camera, including a possibly lagging PIXI
    // transform. Subtract pan already sent so no catch-up frame is counted twice.
    const origin = this.frameOrigin;
    const pendingX = origin ? m.offsetX + r.panX * m.invRatio - origin.x : 0;
    const pendingY = origin ? m.offsetY + r.panY * m.invRatio - origin.y : 0;
    const w = this.lastCanvasWidth, h = this.lastCanvasHeight;
    // A moved or folded dock changes the usable centre. Feed the new target
    // into the same rate-limited camera step without restarting the current batch.
    const reserve = this.dockReserve();
    const ex = (w + Math.max(-w * .55, Math.min(w * .55, reserve))) / 2 - target.x - pendingX;
    const ey = h / 2 - target.y - pendingY;
    let dx: number, dy: number;
    if (eye) {
      const at = origin ? {x: target.x - origin.x, y: target.y - origin.y} : null;
      const prev = this.lockedEyeOffset;
      const output = floats(2);
      kernel().eye_lock(ex, ey, at && prev ? at.x - prev.x : 0, at && prev ? at.y - prev.y : 0, dt);
      dx = output[0]; dy = output[1];
      this.lockedEyeOffset = at;
    } else {
      const step = stepElasticCameraFollow(ex, ey, this.eyeballFollowVelX, this.eyeballFollowVelY, dt,
        { stiffness: 48, damping: 14, deadzonePx: 12, maxSpeed: 630 });
      this.eyeballFollowVelX = step.vx;
      this.eyeballFollowVelY = step.vy;
      dx = step.dx; dy = step.dy;
    }
    if (Math.abs(dx) + Math.abs(dy) <= 0.01 || !Number.isFinite(dx + dy)) return false;
    r.panX += dx * m.bufferRatio;
    r.panY += dy * m.bufferRatio;
    r.changed?.();
    return true;
  }

  private renderFrame(perfNow: number): boolean {
    if (!this.ctx) return false;
    this.resizeCanvas();
    this.captureFrameCanvasMetrics();

    const frozen = this.manager.isFrozen();
    if (frozen) {
      if (this.frozenPerfNow === null) {
        this.frozenPerfNow = perfNow;
        this.frozenAt = Date.now();
      }
    } else {
      if (this.frozenPerfNow !== null) {
        const pause = Math.max(0,Date.now()-this.frozenAt);
        if(this.patrolActive) this.patrolPhaseAt += pause;
        if(this.patrolYield) this.patrolYield.at += pause;
        this.frozenAt = 0;
      }
      this.frozenPerfNow = null;
    }
    const effPerf = this.frozenPerfNow ?? perfNow;

    this.stepCoast(perfNow, frozen);
    const fieldWidth = this.gargantua.baseWidth(this.lastCanvasWidth, this.lastCanvasHeight);
    if (fieldWidth !== this.gargantuaFieldWidth) {
      this.gargantuaFieldWidth = fieldWidth;
      const field = makeCoreField(fieldWidth);
      this.nodeFloat.setRepulsion(field);
      this.nodeFloat.setGalaxy(true, field.rx);
      (this.leaf.view as unknown as { renderer?: NativeGraphRendererLike })?.renderer?.changed?.();
    }
    if (this.manager.monitor) this.nodeFloat.galaxy.activity = this.manager.getNodeHeatMap();
    this.nodeFloat.galaxy.cssZoom = this.readGraphScale();
    const nodeFloating = this.nodeFloat.step(this.leaf, effPerf, frozen);
    if (!this.galaxyFitted && this.nodeFloat.galaxy.outerRadius() > 0) {
      this.galaxyFitted = true;
      if (this.manager.getSettings().autoFitGraphViewport) this.fitGraphToViewport(false);
    }
    const { coords, count, tier } = readNativeNodeCoords(this.leaf, this.hostEl, this.nativeGraphCanvas());
    this.lastCoords = coords;
    this.lastNativeNodeCount = count;
    this.lastCoordTier = tier;

    const settings = this.manager.getSettings();
    // One consistent palette for this draw, including health and patrol.
    // Calls outside this frame still see the latest theme immediately.
    const isDarkTheme = this.frameDark = this.detectDarkTheme();
    this.hostEl.classList.toggle("t1p-bg-dark", isDarkTheme);
    // One scale read per frame: follow-pan only changes pan, never zoom.
    const frameGraphScale = this.nodeFloat.galaxy.cssZoom;
    const demo = this.manager.isTestLoopRunning();
    if (demo && !frozen && !this.manager.isReplaying()) this.refreshDemoViewport(effPerf);

    this.v25Budget.reset();
    this.syncHandoffTraces(effPerf);
    this.v25Radii = this.readNodeRadii();
    const nowMs = Date.now();
    const graphScale = frameGraphScale;

    // Phase 1: Advance eyeball physics & coordinates BEFORE labels & blood-droplet pulses (zero 1-frame lag)
    this.codexJellyfish.setLanguage(settings.language);
    this.codexJellyfish.setKeepOutZones(this.screenGalaxyZones(coords, graphScale), this.v25Radii, !!this.motionPreference?.matches);
    {
      const l2Live = this.v25L2 && Date.now() < this.v25L2.until ? this.v25L2.path : null;
      this.codexJellyfish.setEyeContext(l2Live, null);
    }
    const patrolNodeIds = this.patrolActive && !this.patrolYield && this.patrolPhase !== "glide"
        ? this.patrolInspectNodes.filter((_, i) => this.patrolVesselMotion(i, this.patrolInspectNodes.length, this.frozenAt || nowMs).reach > 0.005)
        : undefined;
    const duty=this.manager.monitor && this.manager.graphEye;
    const live=duty && !this.manager.isTestLoopRunning() && !this.manager.isReplaying() && !this.codexJellyfish.isReplaying() &&
      (duty.ongoing.length>0 || (!!duty.completed && duty.until>nowMs));
    this.flow.step(effPerf,!!(demo||live||this.scanPulse||this.manager.getActiveSessions().size),!!this.motionPreference?.matches);
    this.codexJellyfish.flow=this.flow;
    const rail=this.manager.monitor?.rail;
    this.codexJellyfish.demoOwners=demo?this.dock.people.assignments:[];
    this.codexJellyfish.focusedOwner=this.dock.people.focus;
    const anchored=(r:Operation)=>!!r.path && !!rail?.owners[r.id] && eyeAction(r).target &&
      coords.has(r.path) && this.visibleNote(r.path,coords.get(r.path)!);
    this.codexJellyfish.operationInput=live&&rail?{flow:this.flow,jobs:duty.ongoing.filter(anchored),language:settings.language,
      owners:rail.owners,focus:this.dock.people.focus,
      coords,width:this.lastCanvasWidth,height:this.lastCanvasHeight,reduced:!!this.motionPreference?.matches}:undefined;
    const discovery = live?undefined:this.discoveryCue(effPerf, coords);
    const hasJellyStep = this.codexJellyfish.step({
      discovery,
      // Off-screen notes can steer a locked camera, but drawing requires a visible sprite.
      realNode:demo&&this.eyeballFollowLocked?this.routableNote:this.realNode,
      visibleNode:this.realNode,
      patrolNodeIds,
      cameraOrigin: this.frameOrigin,
      perfNow: effPerf,
      nowMs,
      isDarkTheme,
      width: this.lastCanvasWidth,
      height: this.lastCanvasHeight,
      coords,
      graphScale,
    });

    const eyeWork = this.codexJellyfish.getActiveNodeIds();
    const eyeVesselIds = eyeWork.length ? eyeWork : patrolNodeIds ?? eyeWork;
    this.harvestNodes.clear();
    if (hasJellyStep) for (const id of eyeVesselIds) this.harvestNodes.add(id);
    const eyeWrites = this.codexJellyfish.getActiveWriteNodeIds();
    const signals = this.nodeSignals;
    signals.clear();
    const reduced = !!this.motionPreference?.matches;
    const native = (this.leaf.view as unknown as { renderer?: NativeGraphRendererLike })?.renderer;
    let adjacency: Map<string,Set<string>> | undefined;
    const neighbors = (id:string) => demo ? undefined : (adjacency ??= this.graphLinks.adjacency(native,this.harvestNodes)).get(id);
    const hasMotion = this.renderer.render(this.ctx, {
      codexVesselNodeIds: eyeVesselIds,
      demo,
      beamBudget: this.v25Budget,
      perfNow: effPerf,
      nowMs: Date.now(),
      isDarkTheme,
      width: this.lastCanvasWidth,
      height: this.lastCanvasHeight,
      settings,
      sessions: this.manager.monitor?EMPTY_GRAPH_SESSIONS:this.manager.getActiveSessions(),
      coords,
      spotlightBotId: this.manager.getSpotlightBotId(),
      repairModeOpen: this.repairModeOpen,
      heatMap: settings.showHeatmap ? this.getHealthOverlays().heat : EMPTY_HEAT_MAP,
      orphanIds: settings.showOrphans ? this.getHealthOverlays().orphans : EMPTY_ORPHAN_IDS,
      missingLinks: settings.showMissingLinks ? this.getHealthOverlays().missing.candidates : EMPTY_MISSING_LINKS,
      missingNodes: settings.showMissingLinks ? this.getHealthOverlays().missing.brokenNodes : undefined,
      nodeRadii: this.v25Radii,
      reducedMotion: reduced,
      resolveTargetNodeIds: (s, c) => this.resolveTargetNodeIds(s, c),
      getBotAnchorPoint: () => null,
      getBotHandoffAnchorPoint: (id) => this.dock.getBotHandoffAnchorPoint(id),
      getOneHopNeighbors: (p) => Array.from(neighbors(p) ?? []),
      hasNativeLink: (a,b) => neighbors(a)?.has(b) === true,
      getNodeTelemetry: (nodeId) => this.manager.getNodeTelemetry(nodeId),
      humanFocusNodeId: this.manager.getHumanFocusPath(),
      graphScale: frameGraphScale,
      conflictLabel: getFeatureStrings(this.getLang()).conflictShieldTitle,
      codexScreenPt: this.codexJellyfish.getBrainScreenPoint(),
      codexEyeR: this.codexJellyfish.getEyeballScreenRadius() || EYEBALL_RADIUS,
      codexWriteNodeIds: eyeWrites,
    });
    for (const edge of this.renderer.getRenderedLinks()) {
      const state = edge.state;
      const role = kernel().beam_signal(+(edge.isError || edge.isProtectedAlert || state === "error"),
        +(state === "waiting" || edge.isStalled), +edge.isContext, +(edge.direction === "write"),
        +(state === "reviewing" || state === "testing"), +(state === "thinking"));
      signals.add(edge.nodeId,role);
    }
    this.drawGargantuaUnderlay(isDarkTheme, effPerf, frozen);
    // The underlay was repainted. The rest of this frame shares the
    // current contrast; the preceding pass used the previous drawing.
    this.frameDark = undefined;
    this.frameDark = this.detectDarkTheme();
    const hasCoreMarks = this.renderV25CoreMarks(this.ctx, coords, effPerf, isDarkTheme);

    const followId = settings.followBotId || "";
    if (this.lastFollowBot !== followId) {
      this.lastFollowBot = followId;
      this.lastFollowNote = this.botFollowNode = "";
      this.botFollowPaused = false;
      this.eyeballFollowVelX = this.eyeballFollowVelY = 0;
    }
    if (followId && !this.eyeballFollowLocked && !frozen) {
      const fs = this.manager.getActiveSessions().get(followId);
      const fNote = fs?.outputPath || fs?.inputPath || fs?.targetQueries?.[0] || fs?.contextPaths?.[0];
      if (!fNote) this.lastFollowNote = this.botFollowNode = "";
      if (fNote && fNote !== this.lastFollowNote) {
        this.lastFollowNote = fNote;
        this.botFollowNode = this.manager.resolveVaultPath(fNote);
      }
    }

    const codexSnap = this.codexJellyfish.isVisible()
      ? this.codexJellyfish.getInspectSnapshot()
      : null;
    const activeLinkedIds = this.renderer.getActiveLinkedNodeIds(null);
    const codexIds = eyeVesselIds;
    for (const jId of codexIds) {
      activeLinkedIds.add(jId);
    }
    for (const epId of this.crossPulse.getActiveEndpointNodeIds()) {
      activeLinkedIds.add(epId);
    }
    this.reserveEyeSpace(codexSnap?.brainPt ?? null);
    const hasRepairOverlay = this.renderRepairOverlayRings(this.ctx, coords, perfNow, isDarkTheme);
    if (this.ambientHealthDirty && Date.now() - this.ambientHealthScannedAt > 4000) {
      void this.refreshAmbientHealth(false);
    }
    const hasHealthMarkers = this.renderAmbientHealthMarkers(this.ctx, coords, isDarkTheme, effPerf);
    const hasPhase1 = this.renderPhase1Markers(this.ctx, coords, effPerf);
    this.renderPhase4InsightMarkers(this.ctx, coords);
    const hasPhase2 = this.renderPhase2Visuals(this.ctx, coords);
    const hasIdlePatrol = frozen ? this.patrolActive : this.stepIdlePatrol(this.ctx, coords, effPerf, nowMs, isDarkTheme);
    if(!live&&!demo)this.drawEyeballPatrolBeams(this.ctx, coords, effPerf);
    // Cross-engine map-fixed blood-droplet paths render BELOW the eyeball so nothing ever covers the eyeball
    const planDiff = computePlanVsActual(
      this.manager.getActiveSessions(),
      codexSnap,
      (raw) => this.manager.resolveVaultPath(raw),
      settings.language
    );
    this.lastPlanDiff = planDiff;
    const hasCross = this.crossPulse.render(this.ctx, {
      takeBeam: () => this.v25Budget.take(),
      onEndpoint: (id,kind) => {
        activeLinkedIds.add(id);
        signals.add(id,kind === "heal" ? Action.Heal : kind === "scan" ? Action.Patrol :
          kind === "shield" || kind === "conflict" ? Action.Alert : Action.Context);
      },
      nowMs,
      perfNow: effPerf,
      isDarkTheme,
      brainPt: this.codexJellyfish.getPupilScreenPoint(),
      eyeR: this.codexJellyfish.getEyeballScreenRadius() || EYEBALL_RADIUS,
      onDropletFlow: (send, receive, activeRgb) => this.codexJellyfish.noteBloodDropletFlow(send, receive, nowMs, activeRgb),
      getBotAnchorPoint: () => null,
      getBotTargetNodeId: (id) => {
        const s = this.manager.getActiveSessions().get(id);
        if (!s) return null;
        const ids = this.resolveTargetNodeIds(s, coords);
        return ids[0] || null;
      },
      codexNodeIds: eyeWork,
      harvestNodes: this.harvestNodes,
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
    const hasHealBeam = !live&&!demo&&this.renderV25HealBeam(this.ctx, coords, nowMs, isDarkTheme);
    if (hasJellyStep) {
      const selected=this.dock.people.focus?new Set(this.dock.people.paths):undefined;
      for (const id of eyeWork) if(!selected||selected.has(id))signals.add(id,eyeWrites.includes(id)?Action.Write:Action.Read);
      if (this.patrolActive && !this.patrolYield && !eyeWork.length) {
        for (const id of patrolNodeIds ?? []) signals.add(id,Action.Patrol);
      }
    }
    signals.draw(this.ctx,coords,this.v25Radii,effPerf,isDarkTheme,reduced,this.lastCanvasWidth,this.lastCanvasHeight);
    if (discovery) this.drawHostCue(this.ctx);
    const hasJellyfish = hasJellyStep ? this.codexJellyfish.draw(this.ctx) : false;
    const tips = !hasJellyStep ? [] : eyeWork.length ? this.codexJellyfish.getLinkedTips() :
      patrolNodeIds?.length ? this.patrolInspectNodes.filter((id,i) => this.harvestNodes.has(id) &&
        this.patrolVesselMotion(i,this.patrolInspectNodes.length,this.frozenAt || nowMs).reach >= .8) : [];
    if(demo&&hasJellyfish)for(const id of tips){
      if(this.demoEyes.has(id)&&coords.has(id)&&this.visibleNote(id,coords.get(id)!))this.demoContacts.add(id);
    }
    if(!live&&!demo&&!eyeWork.length)this.graphLinks.drawHarvest(this.ctx,tips,coords,this.v25Radii,isDarkTheme,
      this.lastCanvasWidth,this.lastCanvasHeight,this.patrolCompletedEdges(tips));
    const hasEyeMarks = this.renderV25EyeMarks(this.ctx, nowMs, isDarkTheme);
    const followMoving = this.stepCameraFollow(effPerf, frozen);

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
          this.ctx.strokeStyle = ink("cyan");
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

    if (this.codexJellyfish.isReplaying() || !this.codexReplayBarEl.hasClass("is-hidden")) {
      this.syncCodexReplayBar();
    }

    let linkFocus = activeLinkedIds;
    const soloId = this.manager.getFocusedBotId();
    if(this.dock.people.focus){
      const focus=new Set(this.dock.people.paths);
      if(!focus.size)focus.add("\u0000selected");
      linkFocus=focus;
      this.nodesDimmed=applyNativeNodeDimming(this.leaf,focus,this.nodesDimmed,0.16);
    }else if (soloId) {
      const solo = this.renderer.getActiveLinkedNodeIds(soloId);
      linkFocus = solo;
      const ss = this.manager.getActiveSessions().get(soloId);
      if (ss) for (const id of this.resolveTargetNodeIds(ss, coords)) solo.add(id);
      for (const id of this.manager.getRecentNodesForBot(soloId, 24)) {
        const r = this.manager.resolveVaultPath(id);
        if (coords.has(r)) solo.add(r); else if (coords.has(id)) solo.add(id);
      }
      // An avatar with no known nodes still isolates: every node dims.
      if (solo.size === 0) solo.add("\u0000solo");
      this.nodesDimmed = applyNativeNodeDimming(this.leaf, solo, this.nodesDimmed, 0.2);
    } else if (this.nodesDimmed) {
      this.nodesDimmed = applyNativeNodeDimming(this.leaf, new Set(), true);
    }

    this.nativeNodeLabels.update(native, activeLinkedIds, eyeVesselIds);
    // The demo has no real active graph edges. The collection stays isolated even on hover.
    if (demo&&!this.dock.people.focus) linkFocus = this.harvestNodes;
    const linkFlash = this.graphLinks.render(this.ctx, native, settings.softGraphLinks, linkFocus, coords,
      native?.links || demo ? undefined : this.manager.getApp().metadataCache.resolvedLinks, effPerf, isDarkTheme, demo,
      !frozen && !reduced && !this.manager.isReplaying() && !this.codexJellyfish.isReplaying() &&
      !this.hostEl.ownerDocument?.hidden && !this.plainDrag?.moving, this.harvestNodes);

    const hasStaticOverlay =
      Boolean(settings.showHeatmap) ||
      Boolean(settings.showOrphans) ||
      Boolean(settings.showMissingLinks) ||
      Boolean(settings.showHealthAudit) ||
      Boolean(this.manager.getHumanFocusPath());
    return linkFlash || hasMotion || hasJellyfish || hasCross || hasRelaySparks || hasPhysicalFeedback || hasRepairOverlay || hasSummonHighlight || hasStaticOverlay || hasIdlePatrol || hasHealthMarkers || hasPhase1 || hasPhase2 || hasCoreMarks || hasEyeMarks || hasHealBeam || followMoving || this.eyeballFollowLocked || nodeFloating;
  }

  public ingestCodexSignal(signal: CodexJellyfishSignal): void {
    const wasIdle = this.patrolActive || this.codexJellyfish.getActiveNodeIds().length === 0;
    this.codexJellyfish.ingestSignal(signal);
    this.syncEyeStatus();
    if (signal.activityOnly || signal.replayOnly) {
      this.wakeLoop();
      return;
    }
    if (wasIdle && (signal.targets?.length || 0) > 0 && signal.state !== "error" && signal.state !== "complete" && !signal.protectedHit) {
      this.v25TakeoverAt = Date.now();
      this.v25L2 = null;
      const colors=v25Palette(this.detectDarkTheme());
      if(signal.targets.some(t=>!t.dashed && (t.mode==="write" || t.mode==="read")))
        this.codexJellyfish.tintPupil(this.v25Rgb(signal.targets.some(t=>!t.dashed&&t.mode==="write") ? colors.write : colors.read),1200);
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

  public endTimelinePreview(): void {
    this.codexJellyfish.endTimelinePreview();
    this.wakeLoop();
  }

  public clearCodexTestSignals(): void {
    this.demoEyes.clear();
    this.demoOffers?.clear();
    this.demoContacts?.clear();
    this.dock.people?.end();
    this.demoRequested = 0;
    this.demoWrite = false;
    this.codexJellyfish.clearTestSignals();
    this.codexJellyfish.endTimelinePreview();
    this.wakeLoop();
  }

  private demoEyes = new Set<string>();
  private demoOffers = new Set<string>();
  private demoContacts = new Set<string>();
  private demoWrite = false;
  private demoRequested = 0;
  private demoCheckAt = 0;

  // Follow a pan/zoom without reshuffling a healthy batch. Check only our
  // 3–5 anchors first. A sparse viewport may legitimately have fewer.
  private refreshDemoViewport(now: number): void {
    if (!this.demoRequested || now < this.demoCheckAt) return;
    this.demoCheckAt = now + 900;
    let visible = 0;
    for (const id of this.demoEyes) {
      const p = this.lastCoords.get(id);
      if (p && p.x >= 6 && p.x <= this.lastCanvasWidth - 6 &&
          p.y >= 6 && p.y <= this.lastCanvasHeight - 6) visible++;
    }
    // Auto-pan is not a user gesture. Keep the current focus until the
    // scheduled round ends unless its files disappeared from this leaf.
    if (this.eyeballFollowLocked && this.demoEyes.size &&
        [...this.demoEyes].every(id => this.lastCoords.has(id))) return;
    if (visible === this.demoEyes.size && visible >= 3) return;
    if (visible === this.demoEyes.size && this.lastCoords.size <= visible) return;
    this.demoHarvest(this.demoRequested, visible === this.demoEyes.size, false);
  }

  /** Each leaf hands the complete native graph to Rust. A lock change can
   * never inherit a camera-clipped list from an earlier unlocked round. */
  public pickRandomVisibleNodes(count:number,forEye=false,refresh=false):string[]{
    if(this.destroyed||!this.hostEl.clientWidth||!this.hostEl.clientHeight)return [];
    const coords=this.lastCoords.size?this.lastCoords:readNativeNodeCoords(this.leaf,this.hostEl).coords;
    const bounds=this.hostEl.getBoundingClientRect(),dock=this.dock.dockEl.getBoundingClientRect();
    const tracking=forEye&&this.eyeballFollowLocked;
    const busy=forEye?this.renderer.getActiveLinkedNodeIds(null):null;
    const files=Array.from(coords.keys()).filter(id=>this.manager.markdownFile(id));
    const samples=floats(Math.max(6,files.length*6));
    for(let i=0;i<files.length;i++){
      const id=files[i],pt=coords.get(id)!,k=i*6;
      const behind=pt.x+bounds.left>dock.left-8&&pt.x+bounds.left<dock.right+8&&
        pt.y+bounds.top>dock.top-8&&pt.y+bounds.top<dock.bottom+8;
      samples[k]=pt.x;samples[k+1]=pt.y;
      samples[k+2]=+(forEye&&!!this.demoOffers?.has(id)&&!(refresh&&this.demoEyes.has(id)));
      samples[k+3]=+!!this.demoContacts?.has(id);
      samples[k+4]=(behind?8:0)+(busy?.has(id)?2.7:0);
      samples[k+5]=Math.random();
    }
    const eye=this.codexJellyfish.getBrainScreenPoint?.();
    const n=kernel().demo_route(files.length,count,+tracking,eye?.x??bounds.width/2,eye?.y??bounds.height/2,bounds.width,bounds.height);
    return Array.from({length:n},(_,i)=>files[samples[i]]);
  }

  public demoHarvest(count: number, expandOnly = false, newBatch = true): number {
    const paths = this.pickRandomVisibleNodes(count, true, !newBatch);
    if (expandOnly && paths.length <= this.demoEyes.size) return this.demoEyes.size;
    if (!paths.length) {
      this.dock.people?.end();
      if (newBatch) {
        this.demoRequested = 0;
      }
      this.demoEyes.clear();
      this.codexJellyfish.clearTestSignals();
      this.codexJellyfish.endTimelinePreview();
      return 0;
    }
    if (!this.demoRequested) this.codexJellyfish.stopReplay();
    for(const path of paths)(this.demoOffers??=new Set()).add(path);
    this.demoRequested = count;
    this.demoCheckAt = performance.now() + 900;
    const demoRound = newBatch;
    // Advance direction on a scheduled demo batch only. Viewport
    // replacements keep the current action. No demo signal edits a note.
    if (newBatch) this.demoWrite = !!this.demoEyes.size && !this.demoWrite;
    this.demoEyes = new Set(paths);
    if(newBatch)this.flow?.signal(paths.length);
    const modes=paths.map((_,i)=>this.demoWrite!==(i%2===1)?"write" as const:"read" as const);
    this.dock.people?.demo(paths,modes);
    this.ingestCodexSignal({
      state:this.demoWrite ? "writing" : "reading", isTest:true, replayOnly:true, demoRound, ttlMs:12000,
      label:(this.demoWrite ? getStrings(this.getLang()).writing : getRuntimeStrings(this.getLang()).demoHarvestLabel) + " ×" + paths.length,
      targets:paths.map((query,i)=>({query,label:basenameOf(query),mode:modes[i],dashed:false})),
    });
    return paths.length;
  }

  private toggleEyeballFollow(): void {
    this.manager.toggleEyeLock();
  }

  public syncEyeLock(): void {
    this.lockedEyeOffset = null;
    this.botFollowPaused = true;
    this.viewportClaimed = true;
    this.eyeballFollowVelX = 0;
    this.eyeballFollowVelY = 0;
    this.eyeballFollowLastPerf = 0;
    this.codexJellyfish.setFollowLocked(this.eyeballFollowLocked);
    this.wakeLoop();
  }

  private screenGalaxyZones(coords: Map<string, { x: number; y: number }>, scale: number): EyeballZones | null {
    const g = this.nodeFloat.galaxy.zones();
    this.frameOrigin = null;
    const nodes = (this.leaf.view as unknown as { renderer?: NativeGraphRendererLike })?.renderer?.nodes;
    if (!Array.isArray(nodes)) return null;
    // The same native node in world and screen coordinates supplies the
    // true origin. A rotating arm must not be mistaken for a camera pan.
    if (this.lastCoordTier !== "circle.getGlobalPosition") for (const n of nodes) {
      if (!n || typeof n.id !== "string" || typeof n.x !== "number" || typeof n.y !== "number") continue;
      const pt = coords.get(n.id);
      if (!pt || !Number.isFinite(n.x+n.y+pt.x+pt.y)) continue;
      this.frameOrigin = { x: pt.x - n.x * scale, y: pt.y - n.y * scale };
      break;
    }
    this.frameOrigin ??= this.graphWorldToScreen({x:0, y:0});
    if (!g || !this.frameOrigin) return null;
    const {x: ox, y: oy} = this.frameOrigin;
    return { owner: g.owner, zones: g.zones.map((z) => ({ key: z.key, x: ox + z.x * scale, y: oy + z.y * scale, r: z.r * scale })) };
  }

  public isEyeballFollowLocked(): boolean {
    return this.eyeballFollowLocked;
  }

  public resetEyeCamera(): void {
    this.lockedEyeOffset = null;
    this.eyeballFollowLastPerf = 0;
    this.eyeballFollowVelX = this.eyeballFollowVelY = 0;
    this.scheduleTimeout(() => void this.refreshAmbientHealth(true), 900);
    this.wakeLoop();
  }

  public markHealthDirty(): void {
    this.ambientHealthDirty = true;
  }

  public destroy(): void {
    this.destroyed = true;
    this.cancelCoast();
    this.restoreSurface?.();
    this.panelObserver?.disconnect();this.hostEl.removeClass("bbp-panel-open");
    this.nativeNodeLabels.reset();
    this.graphLinks.reset();
    if (this.nodesDimmed) {
      this.nodesDimmed = applyNativeNodeDimming({ view: this.mountedView }, new Set(), true);
    }
    this.cancelFrame();
    this.hostEl.ownerDocument.removeEventListener("visibilitychange", this.onVisibility);
    this.p2CapsuleEl?.remove();
    this.p2CapsuleEl = null;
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
    this.cancelLockHold();
    const ownerWindow=this.hostEl.ownerDocument.defaultView;
    ownerWindow?.removeEventListener("keydown",this.graphKeys,true);
    ownerWindow?.removeEventListener("keyup",this.graphKeyUp,true);
    ownerWindow?.removeEventListener("blur",this.cancelLockHold);
    this.hostEl.removeEventListener("click", this.hostClickHandler);
    this.restoreNodeClick?.();
    this.endPlainGrab();
    this.hostEl.removeEventListener("click", this.consumeDragClick, true);
    this.hostEl.removeEventListener("dblclick", this.hostDblClickHandler);
    this.hostEl.removeEventListener("contextmenu", this.recordContext, true);
    this.hostEl.removeEventListener("contextmenu", this.hostContextMenuHandler);
    this.hostEl.removeEventListener("mousemove", this.hostMoveHandler);
    this.hostEl.removeEventListener("mouseleave", this.hostLeaveHandler);
    this.hostEl.removeEventListener("pointerdown", this.hostPointerDownHandler, true);
    window.removeEventListener("pointermove", this.hostPointerMoveHandler, true);
    window.removeEventListener("pointerup", this.hostPointerUpHandler, true);
    window.removeEventListener("pointercancel", this.abortNodeDrag, true);
    window.removeEventListener("blur", this.abortNodeDrag);
    this.hostEl.removeEventListener("wheel", this.hostWheelHandler, true);
    this.hostEl.removeClass("t1p-graph-host");
    this.hostEl.removeClass("t1p-soft-links");
    this.hostEl.removeClass("t1p-links-busy");
    this.nodeFloat.reset({ view: this.mountedView });
    this.renderer.clearAll();
    this.codexJellyfish.clearAll();
    this.dock.destroy();
    this.hoverCardEl.remove();
    this.jellyPopEl.remove();
    this.botLedgerEl.remove();
    this.codexReplayBarEl.remove();
    this.repairPanelEl.remove();
    this.healedFlashes.clear();
    this.crossPulse.clear();
    this.canvasEl.remove();
    this.gargantuaCanvasEl?.remove();
    this.gargantuaLegendEl?.remove();
    this.gargantuaPillEl?.remove();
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
    if (this.destroyed || this.plainDrag?.moving || this.lastCoords.size === 0) return;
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
    if(jellyHit)this.dock.people.pointAt();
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
      this.dock.people.pointAt(tentHit.ownerKey);
      const tentKey = `__codex_tentacle__:${tentHit.nodeId}:${tentHit.workId??""}`;
      this.dock.setNodeRelatedBots(new Set(this.manager.getBotsForNode(tentHit.nodeId)));
      if (this.hoverNodeId === tentKey && this.hoverCardEl.hasClass("is-visible")) {
        return;
      }
      this.showTentacleHoverCard(tentHit, mx, my);
      return;
    }

    this.dock.people.pointAt();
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
    this.dock.people?.pointAt();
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
    const observed = this.observingCodex();
    head.createSpan({ cls: "t1p-hc-title", text: observed ? info.title : coreText(this.getLang(), "eye") });
    const badges = head.createDiv({ cls: "t1p-hc-badges" });
    const lang = this.getLang(), F = getFeatureStrings(lang);
    if (this.manager.isReplaying() || this.codexJellyfish.isReplaying()) {
      badges.createSpan({ cls: "t1p-hc-tag", text: getStrings(lang).replay });
    } else if (this.manager.isTestLoopRunning()) {
      badges.createSpan({ cls: "t1p-hc-tag is-warn", text: F.badgeDemo + (this.demoEyes.size ? " · " + this.demoEyes.size : "") });
      this.hoverCardEl.createDiv({ cls: "t1p-hc-meta", text: F.demoEyeHint });
    } else if (this.patrolActive || this.isRepairScanning) {
      badges.createSpan({ cls: "t1p-hc-tag", text: coreText(lang, "scanning") });
    }
    const follow = this.codexJellyfish.followCaption(Date.now());
    if (follow) this.hoverCardEl.createDiv({ cls: "t1p-hc-meta", text: follow });
    if (observed && info.alertReason) badges.createSpan({ cls: "t1p-hc-tag is-danger", text: F.badgeAxisAlert });
    if (observed) {
      this.hoverCardEl.createDiv({ cls: "t1p-hc-meta", text: info.contextLoadPct >= 0 ? F.contextLoad(info.stateLabel, info.contextLoadPct) : info.stateLabel });
      if (info.detail) this.hoverCardEl.createDiv({ cls: "t1p-hc-meta", text: info.detail });
    }
    if (observed && info.alertReason) {
      this.hoverCardEl.createDiv({ cls: "t1p-hc-meta", text: `⚠ ${info.alertReason}` });
    }
    if ((observed || this.manager.isTestLoopRunning()) && info.targets.length > 0) {
      const tText = info.targets
        .map((t) => `${t.mode === "read" ? F.ledgerRead : t.mode === "amber" ? F.ledgerExternal : F.ledgerWrite}:${t.label}`)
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
    const title = head.createSpan({ cls: "t1p-hc-title", text: this.manager.getSettings().showNodeLabelsOnActive === false ? F.hcBtnOpen : basenameOf(nodeId), attr: { role: "button", tabindex: "0", title: F.hcBtnOpen } });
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
      const agents = this.manager.getActiveAgents();
      for (const t of touchers) {
        const ag = agents.find((a) => a.id === t.id);
        const av = row.createSpan({ cls: "t1p-v25-touch-av", attr: { title: t.name } });
        if (ag?.avatarUrl) {
          const img = av.createEl("img", { attr: { src: ag.avatarUrl, alt: t.name } });
          img.addEventListener("error", () => { img.remove(); setIcon(av, "bot"); });
        } else {
          setIcon(av, "bot");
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
    action("eye", coreText(this.getLang(), "eye"), () => { this.summonEyeballToNode(snap.path); this.hideHoverCard(); });
    action("heart-pulse", coreText(this.getLang(), "results"), () => { this.hideHoverCard(); void this.openHealthResults(); });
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
    tent: { nodeId: string; label: string; mode: string; dashed: boolean; action?:string;workId?:string },
    mx: number,
    my: number
  ): void {
    this.hoverNodeId = `__codex_tentacle__:${tent.nodeId}:${tent.workId??""}`;
    this.hoverCardEl.removeClass("is-v25");
    this.hoverCardEl.style.removeProperty("width");
    this.hoverCardEl.empty();
    const head = this.hoverCardEl.createDiv({ cls: "t1p-hc-head" });
    head.createSpan({ cls: "t1p-hc-title", text: tent.label });
    const tagTxt = tent.action ?? (
      tent.mode === "read"
        ? getFeatureStrings(this.getLang()).tentacleRead
        : tent.mode === "write"
          ? getFeatureStrings(this.getLang()).tentacleWrite
          : tent.mode === "amber"
            ? getFeatureStrings(this.getLang()).tentacleExternal
            : getFeatureStrings(this.getLang()).tentacleError);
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
  }

  private handleToggleSoloWithLedger(botId: string): void {
    this.manager.toggleFocusBot(botId);
    const focused = this.manager.getFocusedBotId();
    if (focused === botId) {
      this.showBotLedgerPopover(botId);
    } else {
      this.botLedgerEl.addClass("is-hidden");
    }
  }

  private showBotLedgerPopover(botId: string): void {
    const agent = this.manager.getActiveAgents().find((a) => a.id === botId);
    if (!agent) return;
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
    const unfocusBtn = actions.createDiv({
      cls: "t1p-ip-btn",
      text: getFeatureStrings(this.getLang()).btnClearSolo,
      attr: { role: "button", tabindex: "0" },
    });
    unfocusBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.manager.toggleFocusBot(botId);
      this.botLedgerEl.addClass("is-hidden");
    });

    const side = this.manager.getSettings().dockSide || "left";
    this.botLedgerEl.toggleClass("is-left-dock", side === "left");
    this.botLedgerEl.removeClass("is-hidden");
  }


  private p4Ack = new P4AckStore();
  private p4ShowHidden = false;

  private p4Inputs(): P4Inputs {
    const p1 = this.manager.phase1;
    return {
      conflicts: p1 ? p1.getConflicts() : undefined,
      sessions: this.manager.getActiveSessions(),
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
    if (a.source === "gotcha") return F.srcGotcha + " \u00b7 " + a.detail;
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
    const sec = this.eyePane.createDiv({ cls: "t1p-p4-center" });

    if (st.phase4Overview !== false) {
      const ov = buildOverview(inp);
      const strip = sec.createDiv({ cls: "t1p-p4-overview" });
      strip.createDiv({ cls: "t1p-p4-title", text: F.ovTitle });
      const chips = strip.createDiv({ cls: "t1p-p4-chips" });
      const chip = (icon: string, n: number | string, label: string, cls = "") => {
        const stat = chips.createSpan({cls: "t1p-p4-chip " + cls, attr: {title: label, "aria-label": label, role: "img"}});
        setIcon(stat.createSpan(), icon);
        stat.createSpan({text: String(n)});
      };
      chip("alert-triangle", ov.conflicts, F.ovConflicts(ov.conflicts), ov.conflicts ? "is-alert" : "");
      chip("users", ov.activeSessions, F.ovActive(ov.activeSessions));
      if (st.phase4GotchaRadar !== false) chip("repeat", ov.gotchaClusters, F.ovGotchas(ov.gotchaClusters), ov.gotchaClusters ? "is-warn" : "");
      if (st.phase4SimilarNotes !== false) chip("copy", ov.similarPairs, F.ovSimilar(ov.similarPairs));
    }

    if (st.phase4AlertCenter === false) return;
    const now = Date.now();
    const all = collectAlerts(inp, st, now);
    this.p4Ack.prune(all, now);
    const visible = this.p4ShowHidden ? all : this.p4Ack.visible(all, now);
    const hidden = this.p4ShowHidden ? this.p4Ack.hiddenCount(all, now) : all.length - visible.length;
    const counts = countBySeverity(visible);
    const worst = worstP4(visible);

    const head = sec.createDiv({ cls: "t1p-p4-head" });
    head.createSpan({ cls: "t1p-p4-title", text: F.centerTitle });
    const severity = getPhase1Strings(lang);
    const totals = severity.sevAlert + " " + counts.alert + " · " + severity.sevWarn + " " + counts.warn + " · " + F.centerTitle + " " + counts.total;
    head.createSpan({ cls: "t1p-p4-pill is-" + worst, text: String(counts.total), attr: {title: totals, "aria-label": totals} });
    if (counts.total) this.eyeBar(sec, [[counts.alert, "error"], [counts.warn, "amber"], [counts.info, "read"]], totals);
    const rerender = () => this.showJellyfishInspectPopover(this.p4LastMx, this.p4LastMy);
    if (visible.length) {
      const list = sec.createDiv({ cls: "t1p-p4-list" });
      for (const a of visible.slice(0, 30)) {
        const row = list.createDiv({ cls: "t1p-p4-row is-" + a.severity, attr: { "data-alert-key": a.key } });
        row.createSpan({ cls: "t1p-p4-dot" });
        const txt = row.createSpan({ cls: "t1p-p4-text", text: this.p4Label(a, F, lang) + (a.detail && a.source !== "health" && a.source !== "gotcha" ? " \u00b7 " + a.detail : "") });
        txt.setAttribute("title", txt.textContent + " · " + a.subject);
        if (a.source === "health" || a.source === "conflict" || a.source === "gotcha" || a.source === "duplicate") {
          row.addClass("is-clickable");
          txt.setAttribute("role","button");
          txt.tabIndex = 0;
          row.addEventListener("click", (e) => { e.stopPropagation(); this.manager.openNoteByPath(a.subject); });
        }
        const ack = this.eyeButton(row, "check", F.ack, "t1p-p4-btn");
        ack.addEventListener("click", (e) => { e.stopPropagation(); this.p4Ack.acknowledge(a.key); rerender(); });
        const snz = this.eyeButton(row, "pause", F.snooze, "t1p-p4-btn");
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
    const sec = this.eyePane.createDiv({ cls: "t1p-p4-insights" });
    const head = this.eyePane.querySelector<HTMLElement>(".t1p-eye-heading") || sec;
    const rs = this.eyeButton(head, "refresh-cw", F.rescan, "t1p-p4-action");
    rs.addEventListener("click", (e) => {
      e.stopPropagation();
      if (rt.scanning) return;
      rs.setAttribute("aria-busy", "true");
      void rt.scan().then(() => {
        if (!this.destroyed && rs.isConnected && !this.jellyPopEl.hasClass("is-hidden")) {
          this.showJellyfishInspectPopover(this.p4LastMx, this.p4LastMy);
        }
      }).catch(() => new Notice(coreText(this.getLang(), "scanFailed"))).finally(() => rs.removeAttribute("aria-busy"));
    });
    const link = (parent: HTMLElement, path: string, text: string) => {
      const el = parent.createSpan({ cls: "t1p-p4-link", text, attr: { role: "button", tabindex: "0" } });
      el.setAttribute("title", path);
      el.addEventListener("click", (e) => { e.stopPropagation(); this.manager.openNoteByPath(path); });
      return el;
    };
    let opened = false;
    const group = (icon: string, label: string, count: number) => {
      const block = sec.createEl("details", {cls:"t1p-eye-group"});
      const summary = block.createEl("summary");
      setIcon(summary.createSpan(), icon);
      summary.createSpan({text: label});
      summary.createSpan({text: String(count), cls:"t1p-eye-count"});
      setIcon(summary.createSpan({cls:"t1p-eye-arrow"}), "chevron-down");
      block.open = !opened && count > 0;
      opened ||= block.open;
      return block;
    };
    if (st.phase4GotchaRadar !== false) {
      const section = group("repeat", F.gotchaTitle, rt.gotchas.length);
      if (!rt.gotchas.length) section.createDiv({ cls: "t1p-p4-empty", text: F.gotchaEmpty });
      for (const g of rt.gotchas.slice(0, 12)) {
        const row = section.createDiv({ cls: "t1p-p4-ins-row", attr: { "data-gotcha": g.signature } });
        row.createSpan({ cls: "t1p-p4-ins-label", text: g.label + " \u00b7 " + F.gotchaNotes(g.notes.length) });
        const paths = row.createDiv({ cls: "t1p-p4-ins-paths" });
        for (const p of g.notes.slice(0, 6)) link(paths, p, base(p));
      }
    }
    if (st.phase4SimilarNotes !== false) {
      const section = group("copy", F.similarTitle, rt.similar.length);
      section.createDiv({ cls: "t1p-p4-hint", text: F.mergeHint });
      if (!rt.similar.length) section.createDiv({ cls: "t1p-p4-empty", text: F.similarEmpty });
      for (const m of rt.similar.slice(0, 12)) {
        const row = section.createDiv({ cls: "t1p-p4-ins-row", attr: { "data-similar": m.a + "|" + m.b } });
        link(row, m.a, base(m.a));
        row.createSpan({ text: " \u2248 " });
        link(row, m.b, base(m.b));
        row.createSpan({ cls: "t1p-p4-score", text: " " + Math.round(m.score * 100) + "%" });
        this.eyeBar(row, [[m.score, "matched"], [1 - m.score, "muted"]], Math.round(m.score * 100) + "%");
        if (m.shared.length) row.createDiv({ cls: "t1p-p4-hint", text: m.shared.join(", ") });
      }
    }
    if (st.phase4ReadingHeat !== false) {
      const top = rt.reading.topHeat(8);
      const heat = group("flame", F.heatTitle, top.length);
      if (!top.length) heat.createDiv({ cls: "t1p-p4-empty", text: F.heatEmpty });
      for (const h of top) {
        const row = heat.createDiv({ cls: "t1p-p4-ins-row" });
        const dot = row.createSpan({ cls: "t1p-p4-heat-dot" });
        const ratio = rt.reading.heatRatio(h.path);
        dot.style.background = heatColor(ratio);
        this.eyeBar(row, [[ratio, "read"], [1 - ratio, "muted"]], F.heatReads(h.count));
        link(row, h.path, base(h.path));
        row.createSpan({ cls: "t1p-p4-score", text: " " + F.heatReads(h.count) });
      }
      const co = rt.coRead();
      const related = group("link", F.linkTitle, co.length);
      if (!co.length) related.createDiv({ cls: "t1p-p4-empty", text: F.linkEmpty });
      for (const c of co.slice(0, 12)) {
        const row = related.createDiv({ cls: "t1p-p4-ins-row", attr: { "data-coread": c.a + "|" + c.b } });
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

  private eyeButton(parent: HTMLElement, icon: string, label: string, cls: string, attr: Record<string,string> = {}): HTMLDivElement {
    const btn = parent.createDiv({cls, attr: {role:"button", tabindex:"0", title:label, "aria-label":label, ...attr}});
    setIcon(btn.createSpan({cls:"t1p-eye-symbol", attr:{"aria-hidden":"true"}}), icon);
    return btn;
  }

  /** Every segment represents a measured value, including an empty track at zero. */
  private eyeBar(parent: HTMLElement, segments: Array<[number,string]>, label: string): void {
    const bar = parent.createDiv({cls:"t1p-eye-bar", attr:{role:"img", title:label, "aria-label":label}});
    for (const [value, tone] of segments) {
      if (value > 0 && Number.isFinite(value)) bar.createSpan({cls:"is-" + tone}).style.flexGrow = String(value);
    }
  }

  private placeEyePanel(): void {
    const w = this.hostEl.clientWidth, h = this.hostEl.clientHeight;
    const box = this.jellyPopEl;
    const left = this.p4LastMx + box.offsetWidth + 30 <= w ? this.p4LastMx + 18 : this.p4LastMx - box.offsetWidth - 18;
    box.style.left = Math.round(Math.max(12, Math.min(w - box.offsetWidth - 12, left))) + "px";
    box.style.top = Math.round(Math.max(12, Math.min(h - box.offsetHeight - 12, this.p4LastMy - 24))) + "px";
  }

  /** The host's 1 Hz clock updates the two live pages. Do not rebuild stationary UI or interrupt input. */
  public refreshEyePanel(): void {
    const duty = this.eyeDuty();
    const observer = this.codexJellyfish.getObserverName();
    if (this.previousDuty !== duty || this.previousObserver !== observer) {
      this.previousDuty = duty;
      this.previousObserver = observer;
      this.syncGraphStatus();
    }
    if (!this.destroyed) this.syncEyeStatus();
    if (this.destroyed || this.jellyPopEl.hasClass("is-hidden") || this.hostEl.ownerDocument.hidden ||
        (this.jellyPopTab !== "live" && this.jellyPopTab !== "reconcile") || this.jellyPopEl.matches(":active")) return;
    const focus = this.jellyPopEl.ownerDocument.activeElement;
    if (focus && this.jellyPopEl.contains(focus) && focus.matches(":focus-visible") && !focus.hasAttribute("data-eye-tab")) return;
    this.showJellyfishInspectPopover(this.p4LastMx, this.p4LastMy, true);
  }

  private showJellyfishInspectPopover(mx: number, my: number, refresh = false): void {
    this.p4LastMx = mx;
    this.p4LastMy = my;
    const snap = this.codexJellyfish.getInspectSnapshot();
    const lang = this.getLang(), Fv = getFeatureStrings(lang), P = getPhase4Strings(lang);
    const st = this.manager.getSettings(), eye = this.jellyPopEl;
    const diff = computePlanVsActual(this.manager.getActiveSessions(), snap, raw => this.manager.resolveVaultPath(raw), lang);
    const observed = this.observingCodex();
    const pages: Array<[EyePage, string, string, number?]> = [
      ["live", "activity", Fv.tabLiveSite, observed ? snap.targets.length : 0],
    ];
    if (this.manager.isCodexAvailable() && this.manager.getActiveSessions().size)
      pages.push(["reconcile", "shield-check", Fv.tabReconcile, diff.collisions.length]);
    if (st.phase4Enabled !== false) {
      if (st.phase4AlertCenter !== false || st.phase4Overview !== false) {
        pages.push(["alerts", st.phase4AlertCenter !== false ? "bell" : "bar-chart-2",
          st.phase4AlertCenter !== false ? P.centerTitle : P.ovTitle]);
      }
      if (this.manager.phase4i && (st.phase4GotchaRadar !== false || st.phase4SimilarNotes !== false || st.phase4ReadingHeat !== false)) {
        pages.push(["insights", "layers", P.insightsTitle]);
      }
    }
    if (eye.hasClass("is-hidden") || !pages.some(([id]) => id === this.jellyPopTab)) this.jellyPopTab = "live";
    const duty = this.eyeDuty();
    const signature = JSON.stringify([lang, pages, duty, snap.observerName, snap.isTest, snap.stateLabel, snap.contextLoadPct,
      snap.detail, snap.hasAlert, snap.alertReason, snap.targets, snap.history.length, this.eyeballFollowLocked,
      this.jellyPopTab === "reconcile" ? diff : null]);
    if (refresh && signature === this.eyeSignature) return;
    this.eyeSignature = signature;
    const active = eye.ownerDocument.activeElement;
    const focus = !eye.hasClass("is-hidden") && active && eye.contains(active) ? (active as HTMLElement).dataset.eyeTab : null;
    const scrollTop = !eye.hasClass("is-hidden") && eye.dataset.page === this.jellyPopTab ? this.eyePane.scrollTop : 0;
    this.botLedgerEl.addClass("is-hidden");
    eye.empty();
    eye.dataset.page = this.jellyPopTab;
    const head = eye.createDiv({ cls: "t1p-ip-head" });
    const tw = head.createDiv({ cls: "t1p-ip-title-wrap" });
    setIcon(tw.createSpan({cls:"t1p-eye-agent"}), "eye");
    const source = observed ? snap.observerName || coreText(lang, "codexActive") : coreText(lang, "eye");
    tw.createSpan({cls:"t1p-ip-title", text:source, attr:{title:source}});
    this.eyeButton(head, "heart-pulse", coreText(lang, "results"), "t1p-ip-mini").addEventListener("click", e => {
      e.stopPropagation();
      void this.openHealthResults();
    });
    this.eyeButton(head, "x", getStrings(lang).nodeTraceClose, "t1p-ip-close").addEventListener("click", e => {
      e.stopPropagation(); eye.addClass("is-hidden");
    });
    const tabs = eye.createDiv({ cls:"t1p-ip-tabs" });
    const controls = pages.map(([id, icon, label, count]) => {
      const selected = this.jellyPopTab === id;
      const tab = this.eyeButton(tabs, icon, label, "t1p-ip-tab");
      tab.dataset.eyeTab = id;
      tab.setAttribute("aria-pressed", String(selected));
      tab.toggleClass("is-active", selected);
      if (count) {
        tab.createSpan({cls:id === "reconcile" ? "is-error" : "", text:String(count)});
        tab.setAttribute("aria-label", label + " · " + count);
      }
      tab.addEventListener("click", e => {
        e.stopPropagation(); this.jellyPopTab = id; this.showJellyfishInspectPopover(mx, my);
      });
      return tab;
    });
    const pane = this.eyePane = eye.createDiv({cls:"t1p-eye-pane"});
    const title = pages.find(([id]) => id === this.jellyPopTab)![2];
    if (this.jellyPopTab !== "alerts") {
      const heading = pane.createDiv({cls:"t1p-eye-heading"});
      heading.createSpan({text:title});
      if (this.jellyPopTab === "live") heading.createSpan({text:observed ? snap.stateLabel : duty ? coreText(lang, duty) : getStrings(lang).idle, cls:"t1p-eye-state"});
    }
    if (this.jellyPopTab === "alerts") this.renderPhase4CenterSection();
    else if (this.jellyPopTab === "insights") this.renderPhase4InsightsSection();
    else if (this.jellyPopTab === "live" && !observed) {
      const list = pane.createDiv({ cls: "t1p-ip-list" });
      const paths = snap.isTest ? [...this.demoEyes] : this.patrolInspectNodes;
      for (const path of paths) {
        const button = list.createDiv({cls:"t1p-ip-link", text:basenameOf(path), attr:{role:"button", tabindex:"0", title:path}});
        button.addEventListener("click", () => this.panToNote(path));
      }
      if (!paths.length) list.createDiv({cls:"t1p-ip-empty",text:coreText(lang,"readOnly")});
    } else if (this.jellyPopTab === "live") {
      if (snap.contextLoadPct >= 0) {
        const load = Fv.contextLoad(snap.stateLabel, snap.contextLoadPct);
        const meter = pane.createDiv({cls:"t1p-eye-meter", attr:{title:load}});
        setIcon(meter.createSpan(), "activity");
        this.eyeBar(meter, [[snap.contextLoadPct,"read"],[100 - snap.contextLoadPct,"muted"]], load);
        meter.createSpan({text:"≈" + snap.contextLoadPct + "%"});
      }
      if (snap.detail && snap.detail !== snap.stateLabel) {
        pane.createDiv({ cls: "t1p-ip-detail", text: snap.detail });
      }
      if (snap.hasAlert && snap.alertReason) {
        const alertBox = pane.createDiv({ cls: "t1p-ip-alert" });
        alertBox.createDiv({ text: `⚠ ${snap.alertReason}` });
        const cpErr = alertBox.createDiv({
          cls: "t1p-ip-mini",
          text: getFeatureStrings(this.getLang()).btnCopyDebug,
          attr: { role: "button", tabindex: "0" },
        });
        cpErr.addEventListener("click", (e) => {
          e.stopPropagation();
          const txt = [snap.alertReason, snap.stateLabel, snap.detail, ...snap.targets.map(t => t.nodeId)].filter(Boolean).join("\n");
          void navigator.clipboard?.writeText(txt).then(() => new Notice(Fv.copiedDebugNotice, 2600))
            .catch(() => new Notice(codexText(this.getLang(), "copyFail")));
        });
      }

      const list = pane.createDiv({ cls: "t1p-ip-list" });
      if (snap.targets.length === 0) {
        list.createDiv({ cls: "t1p-ip-empty", text: getFeatureStrings(this.getLang()).jellyNoActiveTargets });
      } else {
        for (const t of snap.targets) {
          const row = list.createDiv({ cls: "t1p-ip-row" });
          const bCls =
            t.mode === "write"
              ? "is-write"
              : t.mode === "read"
                ? "is-read"
                : t.mode === "error"
                  ? "is-danger"
                  : "is-warn";
          const bTxt = t.mode === "write" ? Fv.ledgerWrite : t.mode === "read" ? Fv.ledgerRead : t.mode === "amber" ? Fv.ledgerExternal : Fv.ledgerError;
          const badge = row.createSpan({ cls: `t1p-ip-badge ${bCls}`, attr:{title:bTxt,"aria-label":bTxt,role:"img"} });
          setIcon(badge, t.mode === "write" ? "edit-3" : t.mode === "read" ? "book-open" : t.mode === "amber" ? "external-link" : "alert-circle");
          const btn = row.createDiv({
            cls: "t1p-ip-link",
            text: t.label,
            attr: { role: "button", tabindex: "0", title: t.nodeId },
          });
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            this.manager.openNoteByPath(t.nodeId);
          });
          const fly = this.eyeButton(row, "crosshair", Fv.btnLocate, "t1p-ip-mini");
          fly.addEventListener("click", (e) => {
            e.stopPropagation();
            this.panToNote(t.nodeId);
          });
        }
      }
    } else {
      // Reconciliation & Collision Guard Tab
      const rec = pane.createDiv({cls:"t1p-eye-diff"});
      const total = Fv.reconcileSummary(diff.matched.length, diff.missed.length, diff.unplanned.length);
      this.eyeBar(rec, [[diff.matched.length, "matched"], [diff.missed.length, "amber"], [diff.unplanned.length, "error"]], total);
      const legend = rec.createDiv({cls:"t1p-eye-key"});
      for (const [label, n, tone] of [[Fv.tagMatched, diff.matched.length, "matched"], [Fv.tagMissed, diff.missed.length, "amber"], [Fv.tagUnplanned, diff.unplanned.length, "error"]] as const) {
        legend.createSpan({cls:"is-" + tone, text:label + " " + n});
      }
      if (diff.collisions.length > 0) {
        const colBox = pane.createDiv({ cls: "t1p-ip-alert" });
        for (const c of diff.collisions) {
          colBox.createDiv({ text: `⚠ ${basenameOf(c.nodeId)}：${c.reason}` });
        }
      } else {
        pane.createDiv({ cls: "t1p-ip-ok", text: getFeatureStrings(this.getLang()).reconcileCleanOk });
      }
      const list = pane.createDiv({ cls: "t1p-ip-list" });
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

    const actions = this.jellyPopEl.createDiv({ cls: "t1p-ip-actions" });
    if (this.manager.isCodexAvailable() && snap.history.length) {
      const replayBtn = this.eyeButton(actions, "history", Fv.btnReplay5sCount(snap.history.length), "t1p-ip-btn is-primary");
      replayBtn.createSpan({ text: "5s" });
      replayBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.codexJellyfish.startReplay()) {
          this.jellyPopEl.addClass("is-hidden");
          this.syncCodexReplayBar();
          this.wakeLoop();
        } else {
          new Notice(Fv.replayNoHistory, 2600);
        }
      });
    }

    const followBtn = this.eyeButton(actions, "focus", this.eyeballFollowLocked ? Fv.menuEyeballFollowOff : Fv.menuEyeballFollowOn, "t1p-ip-btn", { "data-v25": "follow" });
    followBtn.title+=" · "+coreText(lang,"followKeys");
    followBtn.toggleClass("is-primary", this.eyeballFollowLocked);
    followBtn.setAttribute("aria-pressed", String(this.eyeballFollowLocked));
    followBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleEyeballFollow();
      this.jellyPopEl.addClass("is-hidden");
    });
    this.eyeButton(actions, "file-plus", getExtStrings(lang).ctxReport, "t1p-ip-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      this.jellyPopEl.addClass("is-hidden");
      void this.manager.saveDailyWarReport();
    });

    this.jellyPopEl.removeClass("is-hidden");
    this.placeEyePanel();
    pane.scrollTop = scrollTop;
    if (focus) controls.find(c => c.dataset.eyeTab === focus)?.focus({preventScroll:true});
  }

  private syncCodexReplayBar(): void {
    const active = this.codexJellyfish.isReplaying();
    this.codexReplayBarEl.toggleClass("is-hidden", !active);
    const f = getFeatureStrings(this.getLang());
    for (const [btn, label] of [[this.codexReplayPauseBtn, f.replayPauseTitle],
      [this.codexReplayCloseBtn, f.replayExitTitle]] as const) {
      if (btn.title !== label) btn.title = label;
      if (btn.getAttribute("aria-label") !== label) btn.setAttribute("aria-label", label);
    }
    if (!active) {
      if (this.codexReplayLabelEl.textContent !== f.btnReplay5s) this.codexReplayLabelEl.setText(f.btnReplay5s);
      return;
    }
    const prog = Math.round(this.codexJellyfish.getReplayProgress() * 100);
    this.codexReplaySliderEl.value = String(prog);
    const loads = this.codexJellyfish.getHistoryLoads();
    const n = this.v25WaveBars.length;
    for (let i = 0; i < n; i++) {
      const v = loads.length ? loads[Math.min(loads.length - 1, Math.floor((i / n) * loads.length))] || 0 : 0;
      const bar = this.v25WaveBars[i];
      bar.style.height = v < 0 ? "0px" : Math.round(3 + Math.max(0, Math.min(1, v)) * 19) + "px";
      bar.toggleClass("is-played", (i / n) * 100 < prog);
    }
    this.codexReplayPauseBtn.setText(this.codexJellyfish.isReplayPaused() ? "▶" : "⏸");
    this.codexReplayLabelEl.setText(f.replayBarLabel(prog));
  }

  private handleHostPointerDown(e: PointerEvent): void {
    if (!this.destroyed && e.button === 2) this.recordContext(e);
    if (this.destroyed || e.button !== 0 || this.lastCoords.size === 0) return;
    this.blockDragClick = false;
    const target = e.target as HTMLElement | null;
    if(target?.closest(".graph-controls, .graph-controls-button, .t1p-repair-panel, input, button, textarea, select"))return;
    if (target && target.closest(`.t1p-dock, .t1p-popover, ${CHROME_EXCLUSION}, .t1p-hover-card, .t1p-codex-replay-bar`)) {
      return;
    }
    const rect = this.hostEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (this.plainDrag && this.plainDrag.pointer !== e.pointerId) return;
    this.cancelCoast();
    this.endPlainGrab();
    // Use the actual projected disc, including enlarged hub hit areas.
    // Do not consume a click, a native shortcut or a pan on empty space.
    if (!e.shiftKey && !e.ctrlKey && !e.metaKey && !this.codexJellyfish.hitTest(x,y)) {
      let distance = Infinity;
      for (const [id, pt] of this.lastCoords) {
        const dx = pt.x - x, dy = pt.y - y;
        const d = dx * dx + dy * dy;
        const radius = Math.max(6, (this.v25Radii.get(id) ?? 6) + 2);
        if (d > radius * radius || d >= distance) continue;
        distance = d;
        this.plainDrag = { id, x, y, pointer: e.pointerId, dx, dy, moving: false };
      }
    }
    this.manualPanStartPt = !this.codexJellyfish.hitTest(x, y) ? { x, y } : null;
    this.motionSample=this.manualPanStartPt && !e.shiftKey && !e.ctrlKey && !e.metaKey && (e.pointerType!=="touch"||e.isPrimary)
      ? {pointer:e.pointerId,x:e.clientX,y:e.clientY,at:e.timeStamp,vx:0,vy:0,moving:false}:undefined;
    this.gargantuaDownPt = { x, y };
  }

  private samplePointer(e: PointerEvent){
    const p=this.motionSample;
    if(!p||p.pointer!==e.pointerId)return;
    const v=floats(2);
    kernel().drag_sample(p.vx,p.vy,e.clientX-p.x,e.clientY-p.y,e.timeStamp-p.at);
    p.vx=v[0];p.vy=v[1];p.x=e.clientX;p.y=e.clientY;p.at=e.timeStamp;p.moving=true;
  }

  private cancelCoast(){
    if(this.coast?.node && this.coast.node===this.nodeFloat.galaxy.grab?.node)this.nodeFloat.galaxy.releaseGrab();
    this.coast=undefined;
  }

  private stepCoast(now:number,frozen:boolean){
    const c=this.coast;
    if(!c)return;
    const v=floats(4);
    if(frozen||this.motionPreference?.matches||!kernel().drag_coast(c.vx,c.vy,now-c.at,c.gap)){
      this.cancelCoast();return;
    }
    const [dx,dy,vx,vy]=v;
    c.vx=vx;c.vy=vy;c.at=now;c.gap=0;
    if(c.node){
      const g=this.nodeFloat.galaxy,grip=g.grab,zoom=this.graphWorldToCssScale();
      if(!grip || grip.node!==c.node || !g.grabAt(grip.id,grip.x+dx/zoom,grip.y+dy/zoom))this.cancelCoast();
    }else{
      const r=this.graphRenderer(),m=this.frameCanvasMetrics;
      if(!r||!m||r.panX==null||r.panY==null){this.cancelCoast();return}
      r.panX+=dx*m.bufferRatio;r.panY+=dy*m.bufferRatio;
      r.changed?.();
    }
  }

  private handleHostPointerMove(e: PointerEvent): void {
    if (this.destroyed) return;
    if (this.plainDrag) {
      const drag = this.plainDrag;
      if (e.pointerId !== drag.pointer) return;
      if (!(e.buttons & 1)) { this.abortNodeDrag(); return; }
      const bounds = this.hostEl.getBoundingClientRect();
      const x = e.clientX - bounds.left, y = e.clientY - bounds.top;
      const travel = Math.hypot(x - drag.x, y - drag.y);
      if (travel < 4 && !drag.moving) return;
      if (drag.moving && !this.nodeFloat.galaxy.grab) { this.abortNodeDrag(); return; }
      // Invert the same projection used for picking, even if the host is
      // still easing toward a new zoom or pan.
      const origin = this.frameOrigin, scale = this.readGraphScale();
      const pt = origin && scale > 0
        ? {x: (x + drag.dx - origin.x) / scale, y: (y + drag.dy - origin.y) / scale}
        : this.screenToGraphWorld({ x: x + drag.dx, y: y + drag.dy });
      if (pt && this.nodeFloat.galaxy.grabAt(drag.id, pt.x, pt.y)) {
        this.samplePointer(e);
        if (!drag.moving) {
          drag.moving = true;
          this.noteManualViewport();
          this.manualPanStartPt = null;
          this.gargantuaDownPt = null;
          this.hideHoverCard();
          try { this.nativeGraphCanvas()?.setPointerCapture(e.pointerId); } catch { /* window capture remains active */ }
        }
        e.preventDefault();
        e.stopPropagation();
        this.wakeLoop();
      }
      return;
    }
    if(this.motionSample && this.motionSample.pointer!==e.pointerId)return;
    if (this.motionSample?.moving) {
      if(!(e.buttons&1)){this.abortNodeDrag();return}
      this.samplePointer(e);
    }
    if (this.manualPanStartPt) {
      const rect = this.hostEl.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      if (Math.hypot(mx - this.manualPanStartPt.x, my - this.manualPanStartPt.y) > 4) {
        this.samplePointer(e);
        this.noteManualViewport();
        this.manualPanStartPt = null;
      }
    }
  }

  private suppressNodeClickForRelease(up: PointerEvent): void {
    this.restoreNodeClick?.();
    const renderer = (this.leaf.view as { renderer?: { onNodeClick?: (...args: unknown[]) => unknown } }).renderer;
    if (typeof renderer?.onNodeClick !== "function") return;
    const original = renderer.onNodeClick;
    // Obsidian opens the note during pointerup, before DOM click. Keep its drag cleanup.
    const filtered = function (this: unknown, ...args: unknown[]) {
      if (args.some(arg => {
        const wrapped = arg as { nativeEvent?: Event; originalEvent?: Event } | undefined;
        return arg === up || wrapped?.nativeEvent === up || wrapped?.originalEvent === up;
      })) return;
      return original.apply(this, args);
    };
    const restore = () => {
      if (renderer.onNodeClick === filtered) renderer.onNodeClick = original;
      if (this.restoreNodeClick === restore) this.restoreNodeClick = undefined;
    };
    renderer.onNodeClick = filtered;
    this.restoreNodeClick = restore;
    this.scheduleTimeout(restore, 0);
  }

  private endPlainGrab(): void {
    const drag = this.plainDrag;
    this.plainDrag = undefined;
    if (!drag?.moving) return;
    this.blockDragClick = true;
    if(!this.coast?.node)this.nodeFloat.galaxy.releaseGrab();
    const canvas = this.nativeGraphCanvas();
    if (canvas?.hasPointerCapture?.(drag.pointer)) canvas.releasePointerCapture(drag.pointer);
  }

  private abortNodeDrag = (event?: Event):void => {
    const active = this.plainDrag?.pointer ?? this.motionSample?.pointer;
    if (active != null && event?.type === "pointercancel" && (event as PointerEvent).pointerId !== active) return;
    this.motionSample=undefined;
    this.cancelCoast();
    this.endPlainGrab();
    this.manualPanStartPt = null;
    this.gargantuaDownPt = null;
  };

  private handleHostPointerUp(e: PointerEvent): void {
    if (this.plainDrag && this.plainDrag.pointer !== e.pointerId) return;
    const plain = this.plainDrag;
    const p=this.motionSample;
    if(p&&p.pointer!==e.pointerId)return;
    this.motionSample=undefined;
    if(p?.moving&&!this.motionPreference?.matches&&!this.manager.isFrozen()){
      this.coast={node:plain?.moving?this.nodeFloat.galaxy.grab?.node:undefined,
        at:performance.now(),gap:e.timeStamp-p.at,vx:p.vx,vy:p.vy};
      this.wakeLoop();
    }
    if (plain?.moving) this.suppressNodeClickForRelease(e);
    if (plain?.moving && !this.nodeFloat.galaxy.grab) { this.abortNodeDrag(); return; }
    this.endPlainGrab();
    this.manualPanStartPt = null;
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
  private graphRenderer(): NativeGraphRendererLike | null {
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
      reduced: !!this.motionPreference?.matches,
      haloAmber: this.v25HaloValue(perfNow),
    });
    this.syncGargantuaPill(coreText(this.getLang(), "results"));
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
      const statuses = [...this.v25NodeStatuses().values()];
      this.v25Core = warRoomSummary(statuses, this.healthSource()?.totalNotes ?? 0);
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
    const event=this.manager.isTestLoopRunning()||this.manager.isReplaying()||
      !!this.manager.monitor?.eye.ongoing.length||this.manager.getActiveSessions().size>0||!!this.scanPulse||!!this.v25Heal;
    if(event)drawPendingRing(ctx,c,g.horizonR,counts,pal);
    if (this.gargantuaHover) drawCoreHover(ctx, c, g.horizonR, pal.read);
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
      if (!pt||!this.visibleNote(p,pt)||!kernel().graph_visible(eye.x,eye.y,this.lastCanvasWidth,this.lastCanvasHeight)) continue;
      const body = this.v25BodyR(p);
      const ends = trimEnds(eye, pt, R * 0.8, body);
      if (!ends) continue;
      const live = this.v25Budget.take();
      const tnow = live ? performance.now() : 0;
      // The contact stays anchored throughout its fade.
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
      const pts=vesselCurve(ends[0],ends[1],"heal",0,p.length);
      drawVessel(ctx,{pts,style:"heal",dark,width:vesselWidth(R),alpha:a*reach,now:tnow,seed:p.length,flow:this.flow,forks:0});
      this.nodeSignals.add(p,Action.Heal);
      if (reach >= 0.999) drawHealWrap(ctx, pt, body, eye, dark, a, tnow);
      // Section 22: the touch flash starts once the vessel is fully extended and plays its full 0.32s.
      if (el < retractStart) drawTouchFlash(ctx, pt, body, el - idx * VESSEL_STAGGER_MS - VESSEL_EXTEND_MS, ink("green"), a);
    }
    return true;
  }

  private renderV25EyeMarks(ctx: CanvasRenderingContext2D, now: number, dark: boolean): boolean {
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
      drawEyeArc(ctx, eye, R, frac, this.v25L2 ? pal.warn : pal.read, pal, 0.9);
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
    this.syncGraphStatus();
  }

  public syncGraphStatus(status = this.manager.getPulseStatus()): void {
    if (this.destroyed || !this.gargantuaLegendEl) return;
    const S = getV24Strings(this.v24Lang());
    const sig = this.v24Lang();
    if (sig !== this.v24LegendSig) {
      this.v24LegendSig = sig;
      const el = this.legendKeysEl;
      el.empty();
      const items: Array<[string, string]> = [
        ["is-active", S.legendActive], ["is-healed", S.legendHealed], ["is-stalled", S.legendStalled],
        ["is-conflict", S.legendConflict], ["is-recur", S.legendRecur], ["is-l3", "🔒 " + S.legendL3], ["is-core", S.legendCore],
      ];
      for (const [cls, label] of items) {
        const it = el.createSpan({ cls: "t1p-v24-legend-item" });
        it.createSpan({ cls: "t1p-v24-legend-dot " + cls });
        it.createSpan({ text: label, cls:"bbp-legend-caption" });
        it.title=label;it.setAttribute("aria-label",label);
      }
    }
    const expanded = !this.manager.getSettings().hideColorLegend;
    const lang = this.getLang();
    const actions = getPhase2Strings(lang);
    const title = (expanded ? actions.collapse : actions.expand)
      + " · " + getRuntimeStrings(lang).legendTitle + "\n" + status.title;
    const dot = "t1p-sb-dot " + status.state;
    if (this.gargantuaLegendEl.getAttribute("aria-expanded") !== String(expanded)) {
      this.gargantuaLegendEl.setAttribute("aria-expanded", String(expanded));
    }
    if (this.gargantuaLegendEl.title !== title) this.gargantuaLegendEl.title = title;
    if (this.legendDotEl.className !== dot) this.legendDotEl.className = dot;
    const width = this.hostEl.clientWidth;
    const tight = width < 660;
    this.gargantuaLegendEl.classList.toggle("is-narrow", tight);
    const label = tight ? status.short : width < 850 ? status.compact : status.label;
    if (this.legendStatusEl.title !== status.label) this.legendStatusEl.title = status.label;
    if (this.legendStatusEl.getAttribute("aria-label") !== status.label) {
      this.legendStatusEl.setAttribute("aria-label", status.label);
    }
    if (this.legendStatusEl.textContent !== label) this.legendStatusEl.textContent = label;
  }

  private async switchLanguageLive(lang: LangCode): Promise<void> {
    const settings = this.manager.getSettings();
    settings.language = lang;
    await this.manager.saveSettings();
    this.manager.refreshLanguage();
    if (this.repairModeOpen) {
      this.repairLastSummary = "";
      await this.runRepairScan(false);
    }
    this.wakeLoop();
  }

  private observingCodex(): boolean {
    if(this.manager.monitor)return !!this.manager.graphEye.ongoing.length&&!this.manager.isReplaying()&&!this.codexJellyfish.isReplaying()&&!this.manager.isTestLoopRunning();
    if (!this.manager.isCodexAvailable() || this.manager.isTestLoopRunning() ||
      this.manager.isReplaying() || !this.codexJellyfish.hasObservedWork()) return false;
    const name = this.observerLabel();
    return this.manager.getHosts().some(h => h.role === "hand" && h.enabled && h.detected &&
      h.name === name && h.evidence.includes("session"));
  }

  public observerLabel(): string | undefined {
    const jobs=this.manager.monitor && this.manager.graphEye.ongoing;
    if(jobs?.length)return productName(jobs[0].actor);
    return this.codexJellyfish.getObserverName()?.split(" · ")[0];
  }

  public eyeDuty(): "scanning" | "codexActive" | "demo" | null {
    if (this.manager.isTestLoopRunning()) return "demo";
    if (this.observingCodex()) return "codexActive";
    if (this.scanPulse || this.patrolActive) return "scanning";
    return null;
  }

  private syncEyeStatus(): void {
    const report = this.healthSource();
    const live = this.observingCodex() ? this.codexJellyfish.getInspectSnapshot() : null;
    const error = this.scanFailed || live?.state === "error" || !!report?.issues.some(i => i.code.startsWith("broken-link") || i.code === "missing-attachment" || i.code === "secret-risk");
    const confirm = live?.state === "waiting" || !!this.manager.monitor?.eye.ongoing.some(r=>r.state==="waiting") || !!report?.counts.confirm;
    this.dock.setEyeStatus(this.manager.isTestLoopRunning() ? "confirm" : error ? "error" : confirm ? "confirm" : "idle");
  }

  private async toggleRepairMode(): Promise<void> {
    if (this.repairModeOpen) this.closeRepairPanel();
    else await this.openHealthResults();
  }

  private async openHealthResults(): Promise<void> {
    if (this.destroyed) return;
    this.jellyPopEl.addClass("is-hidden");
    this.botLedgerEl.addClass("is-hidden");
    this.repairModeOpen = true;
    this.repairPanelEl.removeClass("is-hidden");
    this.renderRepairPanel();
    this.syncDomState();
    if (this.isRepairScanning || this.writingRepair) return;
    await this.runRepairScan(true);
  }

  private closeRepairPanel(): void {
    this.repairModeOpen = false;
    this.repairPanelEl.addClass("is-hidden");
    const settings = this.manager.getSettings();
    if (settings.showHealthAudit) {
      settings.showHealthAudit = false;
      void this.manager.saveSettings();
    }
    this.syncDomState();
  }

  public async scanNow(): Promise<void> {
    if (this.destroyed || this.writingRepair || this.isRepairScanning) return;
    this.manager.prepareScan();
    this.codexJellyfish.stopReplay();
    this.hideHoverCard();
    this.hideInteractivePopovers();
    this.dock.closeAllChrome();
    const wasOpen = this.repairModeOpen;
    this.repairModeOpen = true;
    this.repairFilter = "all";
    this.repairLastSummary = "";
    this.repairPanelEl.toggleClass("is-hidden", !wasOpen);
    await this.runRepairScan(false, true);
  }

  private async runRepairScan(reuse = false, manual = false): Promise<void> {
    if (this.destroyed || this.isRepairScanning) return;
    this.isRepairScanning = true;
    this.scanFailed = false;
    const lang = this.getLang();
    try {
      this.dock.setScanRunning(true);
      this.renderRepairPanel();
      const read = this.manager.observeHealth(lang, !reuse);
      const [report] = await Promise.all([read, this.v25LoadUndo(), manual ? this.scanVisibleNodes(read) : undefined]);
      if (this.destroyed) return;
      if (!report) throw new Error(coreText(lang,"scanFailed"));
      this.repairReport = report;
      this.ambientHealth = report;
      this.manager.monitor?.health(report.issues);
      this.ambientHealthScannedAt = Date.now();
      this.ambientHealthDirty = false;
      this.healthCacheAt = this.v25CoreAt = 0;
      if (manual) this.repairLastSummary = report.totalNotes
        ? coreText(lang,"results") + " · " + formatHms(report.scannedAt)
        : coreText(lang,"noNotes");
    } catch {
      if (this.destroyed) return;
      this.scanFailed = true;
      this.repairReport = null;
      this.repairLastSummary = coreText(lang,"scanFailed");
    } finally {
      this.isRepairScanning = false;
      if (!this.destroyed) {
        this.dock.setScanRunning(false);
        this.syncEyeStatus();
        if (this.repairModeOpen) {
          this.repairPanelEl.removeClass("is-hidden");
          this.renderRepairPanel();
        }
        this.wakeLoop();
      }
    }
  }

  // Manual scans animate eligible nodes immediately, even when idle patrol is off.
  private async scanVisibleNodes(read: Promise<RepairScanReport | null>): Promise<void> {
    const coords = this.lastCoords.size ? this.lastCoords : readNativeNodeCoords(this.leaf, this.hostEl).coords;
    const visible = new Map<string, ScreenPoint>();
    for (const [id, p] of coords) {
      if (p.x >= 0 && p.y >= 0 && p.x <= this.hostEl.clientWidth && p.y <= this.hostEl.clientHeight) visible.set(id, p);
    }
    this.patrolInspectGen++;
    this.patrolInspectNodes = [];
    this.patrolInspectAnchor = "";
    this.patrolYield = null;
    this.v25L2 = null;
    this.beginPatrolBatch(visible);
    const nodes = this.patrolInspectNodes;
    if (!nodes.length) return;
    const wait = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms));
    const stagger = (nodes.length - 1) * VESSEL_STAGGER_MS;
    this.scanPulse = true;
    this.patrolActive = true;
    this.codexJellyfish.setIdlePatrolHold(true);
    this.patrolPhase = "extend";
    this.patrolExtendDur = this.patrolPhaseDur = VESSEL_EXTEND_MS + stagger;
    this.patrolPhaseAt = Date.now();
    this.codexJellyfish.pinIdlePatrolSpot(nodes[0], "inspect");
    this.syncGraphStatus();
    this.wakeLoop();
    try {
      await wait(this.patrolExtendDur);
      if (this.destroyed) return;
      this.patrolPhase = "check";
      this.patrolInspectStartedAt = this.patrolPhaseAt = Date.now();
      const report = await read;
      if (this.destroyed || !report) return;
      this.ambientHealth = report;
      this.manager.monitor?.health(report.issues);
      this.repairReport = report;
      await this.inspectNodesAtStop(nodes);
      if (this.destroyed) return;
      await wait(350);
      if (this.destroyed) return;
      this.patrolPhase = "retract";
      this.patrolPhaseAt = Date.now();
      this.patrolPhaseDur = VESSEL_RETRACT_MS + stagger;
      await wait(this.patrolPhaseDur);
    } finally {
      this.scanPulse = false;
      this.patrolActive = false;
      this.patrolInspectBusy = false;
      this.patrolInspectAnchor = "";
      this.patrolInspectNodes = [];
      this.patrolPhase = "glide";
      this.patrolStation = null;
      if (!this.destroyed) {
        this.codexJellyfish.pinIdlePatrolSpot(null);
        this.codexJellyfish.setIdlePatrolStation(null);
        this.codexJellyfish.setIdlePatrolHold(false);
        this.syncGraphStatus();
      }
    }
  }

  private async userRepair(action: () => Promise<void>): Promise<void> {
    if (this.destroyed || this.isRepairScanning || this.writingRepair || !this.repairModeOpen) return;
    this.writingRepair = true;
    try {
      await action();
    } catch (err) {
      this.scanFailed = true;
      if (!this.destroyed) new Notice(ix(this.getLang(), "actionFailed", err instanceof Error ? err.message : String(err)));
    } finally {
      this.writingRepair = false;
      if (!this.destroyed) this.syncEyeStatus();
    }
  }

  private vaultStamps(): VaultFileStamp[] {
    return healthFiles(this.manager.getApp()).map((f) => ({ path: f.path, mtime: f.stat.mtime }));
  }

  private getHealthOverlays(force = false): { heat: Map<string, number>; missing: MissingOverlay; orphans: Set<string> } {
    const now = Date.now();
    const report = this.healthSource();
    if (force || !this.healthMissing || report !== this.healthCacheReport || now - this.healthCacheAt > 1000) {
      this.healthCacheAt = now;
      this.healthCacheReport = report;
      this.healthHeat = buildHeatOverlay(this.manager.getNodeHeatMap(), this.vaultStamps(), now).heat;
      const { excludes } = healthScope(this.manager.getApp());
      this.healthMissing = buildMissingOverlay(
        this.manager.getMissingLinkCandidates(),
        report,
        this.manager.getApp().metadataCache.unresolvedLinks,
        excludes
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
    const res = await applyAutoFixes(
      this.manager.getApp(),
      this.repairReport,
      () => this.manager.getSettings().protectedPaths || []
    );

    if (res.historyError) {
      this.repairLastSummary = codexText(lang, res.historyError);
      new Notice(this.repairLastSummary, 6500);
      if (res.historyError === "undoPending") await this.v25LoadUndo();
      this.renderRepairPanel();
      return;
    }
    if (res.skippedChanged) {
      new Notice(codexText(this.getLang(), "rescanChanged"));
      if (!res.fixedCount) { await this.runRepairScan(false); return; }
    }
    if (res.fixedCount === 0) {
      this.repairLastSummary = F.noAutoLeftMsg;
      this.renderRepairPanel();
      return;
    }

    this.repairUndoSnap = res.undoSnapshot;
    await this.v25LoadUndo();

    // Mandatory post-fix re-scan verification (anti-fake-PASS closure)
    const afterReport = await scanVaultForRepair(this.manager.getApp(), settings.protectedPaths || [], lang);
    this.repairReport = afterReport;
    this.ambientHealth = afterReport;
    this.manager.monitor?.health(afterReport.issues);
    this.ambientHealthScannedAt = Date.now();
    await this.verifyRepairs(res.fixedPaths, beforeIssues, afterReport, beforeScores);
    const remUnauto = afterReport.counts.confirm + afterReport.counts.blocked;
    this.repairLastSummary = F.autoFixResult(res.fixedCount, res.fixedPaths.length, beforeTotal, afterReport.counts.total, remUnauto);
    if (remUnauto > 0 && afterReport.counts.auto === 0 && this.repairFilter === "auto") {
      this.repairFilter = "all";
    }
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
        () => this.manager.getSettings().protectedPaths || [],
        this.repairUndoSnap
      );
    } catch (err) {
      new Notice(ix(lang, "actionFailed", err instanceof Error ? err.message : String(err)), 4000);
      return;
    }
    if (!res.ok) {
      if (res.historyError === "undoPending") await this.v25LoadUndo();
      new Notice(res.historyError ? codexText(lang,res.historyError) : ix(lang, "fixFailed"), 6000);
      return;
    }
    this.repairUndoSnap = res.undoSnapshot;
    await this.v25LoadUndo();
    const before = this.repairReport?.counts.total ?? 0;
    const afterReport = await scanVaultForRepair(this.manager.getApp(), settings.protectedPaths || [], lang);
    this.repairReport = afterReport;
    this.ambientHealth = afterReport;
    this.manager.monitor?.health(afterReport.issues);
    this.ambientHealthScannedAt = Date.now();
    await this.verifyRepairs([issue.path], beforeIssues, afterReport, beforeScores);
    this.repairLastSummary = F.yellowFixResult(issue.title, before, afterReport.counts.total);
    this.renderRepairPanel();
    this.wakeLoop();
  }

  private async v25LoadUndo(): Promise<boolean> {
    let failed = false;
    const hist = await loadUndoHistoryFromPluginDir(this.manager.getApp(), reason => {
      failed = true;
      if (!this.destroyed) new Notice(codexText(this.getLang(), reason), 6000);
    });
    if (this.destroyed || failed) return false;
    if (hist.length > 0) {
      this.repairUndoSnap = hist[hist.length - 1];
      this.repairUndoRounds = hist.length;
    } else {
      this.repairUndoSnap = null;
      this.repairUndoRounds = 0;
    }
    return true;
  }

  private async handleUndoRepair(): Promise<void> {
    const F = getFeatureStrings(this.getLang());
    if (!await this.v25LoadUndo()) return;
    const result: RepairUndoResult = {restored: [], conflicts: [], unavailable: []};
    const restored = await undoLastRepair(this.manager.getApp(), this.repairUndoSnap,
      () => this.manager.getSettings().protectedPaths || [], report => Object.assign(result, report));
    const paths = result.restored;
    for (const p of paths) {
      this.manager.v25Recurrence.forget(p);
    }
    this.repairUndoSnap = null;
    await this.v25LoadUndo();
    if (result.historyError) {
      this.repairLastSummary = codexText(this.getLang(),result.historyError);
      new Notice(this.repairLastSummary,6500);
      this.renderRepairPanel();
      return;
    }
    const skipped = [...result.conflicts, ...result.unavailable];
    this.repairLastSummary = skipped.length ? ix(this.getLang(), "undoPartial",
      restored, result.conflicts.length, result.unavailable.length, skipped.slice(0, 3).join(", ")) :
      restored ? F.undoResult(restored) : F.undoEmpty;
    if (restored > 0) {
      if (this.repairModeOpen) await this.runRepairScan(false);
      else {
        this.repairReport = null;
        await this.refreshAmbientHealth(true);
      }
      if (this.manager.phase1) void this.manager.phase1.inspectPaths(paths, false);
    } else if (this.repairModeOpen) this.renderRepairPanel();
    if (skipped.length || !this.repairModeOpen) new Notice(this.repairLastSummary, skipped.length ? 6500 : 3000);
    this.wakeLoop();
  }

  private async refreshAmbientHealth(force = false): Promise<void> {
    if (this.destroyed || this.ambientHealthScanning || this.isRepairScanning || this.writingRepair) return;
    const now = Date.now();
    if (!force && !this.ambientHealthDirty && now - this.ambientHealthScannedAt < 45000) return;
    this.ambientHealthScanning = true;
    try {
      const report = await this.manager.observeHealth(this.getLang());
      if (this.destroyed || !report || this.isRepairScanning || this.writingRepair) return;
      this.ambientHealth = report;
      this.manager.monitor?.health(report.issues);
      this.ambientHealthScannedAt = Date.now();
      this.ambientHealthDirty = false;
      this.syncEyeStatus();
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

  /** Phase 1: deep-inspection markers (amber warn / crimson alert) and concurrent-write collision pulses. Healthy nodes stay clean. */
  private labelPillBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

  private detectDarkTheme(): boolean {
    if (this.frameDark !== undefined) return this.frameDark;
    const body = this.hostEl?.ownerDocument?.body ?? document.body;
    if (body.classList.contains("theme-light")) return false;
    if (body.classList.contains("theme-dark") || body.dataset.lgTheme === "dark") return true;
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
    // The projected horizon can itself make a corner dark. Preserve this
    // contrast signal separately from the native graph. The opaque part of
    // either texture is inside four horizon radii, including the hover ring.
    // Never force a readback of the full underlay for an empty corner.
    const core=this.gargantuaScreen, underlay=this.gargantuaCanvasEl;
    if (core && this.gargantuaCtx && underlay.width>4 && underlay.height>4) {
      const x=core.sx*this.lastDpr, y=core.sy*this.lastDpr;
      const radius=4*core.horizonR*this.lastDpr+5;
      const dx=Math.min(Math.abs(x-2),Math.abs(x-(underlay.width-3)));
      const dy=Math.min(Math.abs(y-2),Math.abs(y-(underlay.height-3)));
      if (kernel().hit(dx,dy,radius)) {
        try {
          let sum=0, count=0;
          for (const cx of [2,underlay.width-3]) for (const cy of [2,underlay.height-3]) {
            if (!kernel().hit(cx-x,cy-y,radius)) continue;
            const d=this.gargantuaCtx.getImageData(cx,cy,1,1).data;
            if (d[3]>200) {sum+=lumaOf(d[0],d[1],d[2]); count++;}
          }
          if (count) return sum/count;
        } catch { /* fall through to the actual graph background */ }
      }
    }
    // Never acquire a context on Obsidian's canvas. On a new graph that
    // could select 2D before the native renderer has chosen its backend.
    // A transparent renderer exposes the CSS background directly. Opaque
    // custom backgrounds can still supply an already-bound 2D context.
    const renderer = (this.leaf.view as unknown as { renderer?: NativeGraphRendererLike }).renderer;
    const px = renderer?.px?.renderer as {
      background?: { alpha?: number; color?: number };
      backgroundAlpha?: number; backgroundColor?: number;
      rootContext?: CanvasRenderingContext2D; context?: CanvasRenderingContext2D;
    } | undefined;
    const alpha = px?.background?.alpha ?? px?.backgroundAlpha;
    if (nativeCanvas && alpha !== 0 && nativeCanvas.width > 4 && nativeCanvas.height > 4) {
      try {
        const ctx = px?.rootContext ?? px?.context;
        if (ctx?.canvas === nativeCanvas && typeof ctx.getImageData === "function") {
          let sum = 0, count = 0;
          for (const x of [2, nativeCanvas.width - 3]) for (const y of [2, nativeCanvas.height - 3]) {
            const d = ctx.getImageData(x, y, 1, 1).data;
            if (d[3] > 200) { sum += lumaOf(d[0], d[1], d[2]); count++; }
          }
          if (count) return sum / count;
        }
        const color = px?.background?.color ?? px?.backgroundColor;
        if (typeof alpha === "number" && alpha > 200 / 255 &&
            typeof color === "number" && Number.isInteger(color) && color >= 0 && color <= 0xffffff)
          return lumaOf((color >>> 16) & 255, (color >>> 8) & 255, color & 255);
      } catch { /* unbound or unreadable native surface */ }
    }
    // Walk computed CSS backgrounds from the canvas (or host) upward to the first opaque one.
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
    if (!avoid.length) return { x: cx, y: cy };
    const v = floats(avoid.length * 4);
    let i = 0;
    for (const b of avoid) { v[i++] = b.x1; v[i++] = b.y1; v[i++] = b.x2; v[i++] = b.y2; }
    return { x: cx, y: kernel().avoid_labels(avoid.length, cx, cy, pw, ph, this.lastCanvasHeight) };
  }

  private p2CapsuleHits: Array<{ x1: number; y1: number; x2: number; y2: number; botId: string; nodeId: string }> = [];
  private p2CapsuleEl: HTMLElement | null = null;
  private p2CapsuleKey = "";
  private p2CapsuleContent = "";

  private p2PhaseLabel(phase: WorkflowPhase, Q: ReturnType<typeof getPhase2Strings>): string {
    if (phase === "research") return Q.w_research;
    if (phase === "draft") return Q.w_draft;
    if (phase === "archive") return Q.w_archive;
    if (phase === "reviewReturn") return Q.w_reviewReturn;
    return Q.w_other;
  }

  /** Phase 2: workflow-phase beam styling, aggregated bundle capsules, dispatch/handoff light arcs. */
  private renderPhase2Visuals(ctx: CanvasRenderingContext2D, coords: Map<string, { x: number; y: number }>): boolean {
    this.p2CapsuleHits = [];
    const settings = this.manager.getSettings();
    const flags = effectiveFlags(settings);
    const tracker = this.manager.phase2;
    if (!tracker) return false;
    const now = Date.now();
    const Q = getPhase2Strings(settings.language);
    ctx.save();
    ctx.shadowBlur = 0;

    const visible = this.renderer.getRenderedLinks();
    let shown = false;
    if (flags.workflowBeams && visible.length && !this.manager.isTestLoopRunning() && !this.manager.isReplaying()) {
      // One route per endpoint. Never reconnect a Bot to previous files in its history window.
      const beams = tracker.recentBeams(now).filter(b => visible.some(link =>
        !link.isTest && !link.isContext && link.botId === b.botId && (link.nodeId === b.nodeId || link.nodeId === b.nodeId+".md")));
      const bundles = flags.beamAggregation
        ? aggregateBeams(beams, tracker.windowMs, now)
        : beams.map((b) => ({ botId: b.botId, nodeId: b.nodeId, phase: b.phase, count: 1, phases: {}, lastTs: b.ts }));
      for (const bd of bundles) {
        const route=visible.find(link => link.botId===bd.botId &&
          (link.nodeId===bd.nodeId || link.nodeId===bd.nodeId+".md"));
        if(!route) continue;
        const style = WORKFLOW_STYLE[bd.phase] || WORKFLOW_STYLE.other;
        const id = coords.has(bd.nodeId) ? bd.nodeId : bd.nodeId+".md";
        if (bd.phase === "reviewReturn") this.nodeSignals.add(id,Action.Verify);
        if (bd.count > 1) {
          shown = true;
          // A small, segmented arc is the hit target for grouped workflow details.
          const x=route.arcX,y=route.arcY,w=20,h=20,x1=x-w/2,y1=y-h/2;
          ctx.beginPath();ctx.setLineDash([3,2]);ctx.lineWidth=2;
          ctx.strokeStyle=style.color;ctx.arc(x,y,6,0,2*Math.PI);ctx.stroke();ctx.setLineDash([]);
          this.p2CapsuleHits.push({ x1, y1, x2: x1 + w, y2: y1 + h, botId: bd.botId, nodeId: bd.nodeId });
        }
      }
    }

    ctx.restore();
    if (this.p2CapsuleEl && !this.p2CapsuleEl.hasClass("is-hidden")) this.refreshPhase2Capsule();
    return shown;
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
    const language = this.manager.getSettings().language;
    const details = bundleDetails(this.manager.phase2.recentBeams(), botId, nodeId).slice(0,8);
    if (details.length === 0) {
      el.addClass("is-hidden");
      return;
    }
    const agent = this.manager.getActiveAgents().find((a) => a.id === botId);
    const content = JSON.stringify([this.p2CapsuleKey,language,agent?.name,details.map(d=>[d.label,d.phase])]);
    if (content === this.p2CapsuleContent) return;
    this.p2CapsuleContent = content;
    const Q = getPhase2Strings(language);
    el.empty();
    el.createDiv({ cls: "t1p-p2-capsule-title", text: (agent ? agent.name : botId) + " \u2192 " + (nodeId.split("/").pop() || nodeId) });
    for (const d of details) {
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

  private renderPhase1Markers(ctx: CanvasRenderingContext2D, coords: Map<string, { x: number; y: number }>, perfNow: number): boolean {
    if (coords.size === 0) return false;
    const settings = this.manager.getSettings();
    const markersOn = settings.enableNodeHealthMarkers !== false || this.repairModeOpen;
    const dark = this.detectDarkTheme();
    const pal = v25Palette(dark);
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
    // Obsidian owns node sprites, visibility, group colours and hit tests.
    // Tint only its neutral bodies, under existing marks. A narrow inset
    // preserves the hollow health cue without erasing the native fill.
    const renderer = (this.mountedView as unknown as { renderer?: NativeGraphRendererLike })?.renderer;
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.globalCompositeOperation = "destination-over";
    for (const node of renderer?.nodes ?? []) {
      const id = node.id, c = node.circle;
      if (!id || !c || c.visible === false || (c.alpha ?? 1) <= 0) continue;
      const pt = coords.get(id);
      if (!pt || !onScreen(pt)) continue;
      const accent = this.nodeFloat.galaxy.accent(node, dark);
      const r = this.v25Radii.get(id) ?? this.v25BodyR(id);
      if (this.nodeFloat.galaxy.paintWake(ctx, node, pt, r, accent, dark)) drew = true;
      if (node === renderer?.highlightNode || id === renderer?.highlightNode) continue;
      const inset = hollow.has(id);
      if (!accent && !inset) continue;
      if (inset && r > 2) {
        ctx.strokeStyle = pal.panel;
        ctx.globalAlpha = 0.68 * (c.alpha ?? 1);
        ctx.lineWidth = Math.min(1.5, r * 0.24);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r * 0.63, 0, Math.PI * 2);
        ctx.stroke();
        drew = true;
      }
      if (!accent) continue;
      let paint = this.systemPaint.get(accent);
      if (!paint) {
        paint = "#" + accent.toString(16).padStart(6, "0");
        this.systemPaint.set(accent, paint);
      }
      ctx.fillStyle = paint;
      ctx.globalAlpha = 0.97 * (c.alpha ?? 1);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, Math.max(0.5, r - 0.12), 0, Math.PI * 2);
      ctx.fill();
      // Only actual centres get the film's faint corona. Draw behind the
      // opaque body and telemetry. No extra particles, hit targets or loop.
      if (r > 1 && this.nodeFloat.galaxy.isHub(id) && ctx.createRadialGradient) {
        const reach = r * 3.8;
        const halo = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, reach);
        halo.addColorStop(0, paint);
        halo.addColorStop(0.38, paint + "8a");
        halo.addColorStop(1, paint + "00");
        ctx.fillStyle = halo;
        ctx.globalAlpha = (dark ? 0.20 : 0.105) * (c.alpha ?? 1);
        ctx.fillRect(pt.x - reach, pt.y - reach, reach * 2, reach * 2);
      }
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
  private hiddenNodes = new Set<string>();
  private routableNote=(id:string)=>this.manager.markdownFile(id)?.path===id;
  private realNode=(id:string)=>!this.hiddenNodes.has(id)&&this.routableNote(id);
  private visibleNote(id:string,pt:ScreenPoint){
    return this.realNode(id) && !!kernel().graph_visible(pt.x,pt.y,this.lastCanvasWidth,this.lastCanvasHeight);
  }

  private readNodeRadii(): Map<string, number> {
    this.hiddenNodes.clear();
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
        if(c.visible===false || (c as {alpha?:number}).alpha===0)this.hiddenNodes.add(n.id);
        let diameterPx: number | null = null;
        // A hidden circle (off-screen) may keep a stale transform/size.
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
      if (this.harvestNodes.has(c.a) || this.harvestNodes.has(c.b)) continue;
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
    const protectedPaths = this.manager.getSettings().protectedPaths || [];
    const { excludes } = healthScope(app);
    for (const [id, pt] of coords) {
      const f = this.manager.getVaultFileByPath(id);
      if (!f || f.extension !== "md" || excludes(f.path) || isPathProtected(f.path, protectedPaths)) continue;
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
      if (outs) links.set(id, Object.keys(outs).filter((k) => outs[k] > 0 && !excludes(k)));
    }
    return { nodes, links, now: Date.now() };
  }

  /** Four-tier smart batch: 1 primary + up to 4 companions (see patrolScheduler.ts). */
  private pickPatrolCluster(_anchor: string, coords: Map<string, { x: number; y: number }>): string[] {
    const pending = this.manager.changes?.visible(coords) || [];
    const batch = pickPatrolBatch(this.buildPatrolGraphInput(coords), this.patrolNodeStates);
    if (pending.length) return [...new Set([...pending, ...(batch?.nodes||[])])].slice(0,5);
    if (!batch) return [];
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
    this.patrolInspectStartedAt = 0;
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
    const radii = this.v25Radii; // Same frame, already measured before eye physics.
    const targets = ids.map((id) => ({ x: coords.get(id)!.x, y: coords.get(id)!.y, r: radii.get(id) ?? 8 }));
    const tset = new Set(ids);
    const others: Array<{ x: number; y: number; r: number }> = [];
    const w = this.lastCanvasWidth || 900;
    const h = this.lastCanvasHeight || 600;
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

  /** Stay at the inspection station until every connected note had a turn. */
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
        this.patrolPhaseDur = kernel().focus_window(this.patrolInspectNodes.length, 0, Math.random());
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

  /** Patrol is a narrow observation. Only the explicit repair scan prepares write plans. */
  public async inspectNodesAtStop(paths: string[]): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    const gen = ++this.patrolInspectGen;
    this.patrolInspectBusy = true;
    this.patrolCompletedOrder = [];
    try {
      const app = this.manager.getApp();
      const scope = healthScope(app);
      const candidates = [...new Set(paths)].filter(path => !scope.excludes(path)).slice(0, 5);
      const state = scanState(app), revision = state.revision;
      const orphans = this.manager.getOrphanNodeIds();
      const stale = () => this.destroyed || gen !== this.patrolInspectGen || !this.patrolActive ||
        this.manager.isTestLoopRunning() || this.manager.isReplaying() || revision !== state.revision || scope !== healthScope(app);
      if (stale()) return out;

      // Each of the 5 notes is inspected independently and asynchronously; whichever real check
      // finishes first is appended to completedOrder first (callback order, never re-sorted).
      await Promise.all(
        candidates.map(async (p) => {
          const startedAt = performance.now();
          const f = app.vault.getAbstractFileByPath(p);
          if (!(f instanceof TFile) || f.extension !== "md") return;
          if (isPathProtected(f.path, this.manager.getSettings().protectedPaths || [])) return;
          const content = await observeNote(app,f).catch(() => null);
          if (stale() || app.vault.getAbstractFileByPath(p) !== f) return;
          const src = this.healthSource();
          const issues = src?.issues.filter(it => it.path === p) ?? [];
          const tier = src?.nodeSeverity.get(p);
          const local = this.manager.phase1?.findings.get(p) ?? [];
          const unresolved = Object.values(app.metadataCache.unresolvedLinks?.[p] || {}).some(n => n > 0);
          const blocked = tier === "blocked" || issues.some(it => it.tier === "blocked" || it.code.startsWith("broken-link"));
          const format = content === null ? null : patrolFormatIssue(content);
          const flag = kernel().patrol_status(+(content !== null), +unresolved, +(blocked || (content !== null && detectSecretRisk(content))),
            +(!format && orphans.has(p)), +(!!issues.length || !!local.length || !!tier || !!format));
          const status = (["issue","broken","orphan","healthy"] as const)[flag];
          const kind = status === "healthy" ? "green" : status === "broken" ? "red" : "yellow";
          const finishedAt = performance.now();
          out[p] = status;
          this.patrolCompletedOrder.push({
            nodeId: p,
            rule: unresolved ? issues.find(it => it.code.startsWith("broken-link"))?.code ?? "broken-wikilink"
              : format ?? issues[0]?.code ?? local[0]?.rule,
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
      if (stale()) return out;
      const targets = candidates.filter(path => Object.prototype.hasOwnProperty.call(out, path));
      if (!targets.length) return out;
      const now = Date.now();
      let healthy = 0, orphan = 0, broken = 0, other = 0;
      for (const p of targets) {
        if (out[p] === "healthy") healthy++;
        else if (out[p] === "orphan") orphan++;
        else if (out[p] === "broken") broken++;
        else other++;
      }
      const st25 = this.v25NodeStatuses(true);
      const l2 = targets.find((p) => st25.get(p)?.tier === "l2" && !this.v25L2Seen.has(p) && !this.manager.v25Snooze.isSnoozed(p, now));
      if (l2) {
        this.v25L2Seen.add(l2);
        this.v25L2 = { path: l2, until: now + 4000 };
        this.codexJellyfish.tintPupil(this.v25Rgb(v25Palette(this.detectDarkTheme()).warn), 4000);
      }
      this.patrolLabelSpec = { kind: "summary", n: targets.length, healthy, orphan, broken, other };
      this.patrolHealthLabel = getFeatureStrings(this.getLang()).patrolInspectSummary(targets.length, healthy, orphan, broken, other);
      this.patrolInspectLog.push({ anchor: targets[0], nodes: targets, results: { ...out }, at: now });
    if (this.patrolInspectLog.length > 50) this.patrolInspectLog.shift();
      this.syncEyeStatus();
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

  private stepIdlePatrol(
    ctx: CanvasRenderingContext2D,
    coords: Map<string, { x: number; y: number }>,
    perfNow: number,
    nowMs: number,
    isDark: boolean
  ): boolean {
    if (this.scanPulse) {
      if (!this.codexJellyfish.hasWork()) this.updatePatrolStation(coords);
      return true;
    }
    const settings = this.manager.getSettings();
    const enabled = settings.enableIdlePatrol !== false;
    const realBusy =
      Boolean(this.summonHighlight && Date.now() < this.summonHighlight.untilMs) ||
      (this.codexJellyfish.hasWork?.(Date.now()) ?? this.codexJellyfish.getActiveNodeIds().length>0) ||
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
      this.patrolInspectNodes = [];
      this.patrolHealthLabel = "";
      this.patrolLabelSpec = null;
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
        ctx.strokeStyle = ink("cyan");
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

  private drawEyeballPatrolBeams(
    ctx: CanvasRenderingContext2D,
    coords: Map<string, { x: number; y: number }>,
    perfNow: number
  ): void {
    const y = !this.patrolActive ? this.patrolYield : null;
    const yieldK = y ? ((this.frozenAt || Date.now()) - y.at < VESSEL_RETRACT_MS + (y.nodes.length) * VESSEL_STAGGER_MS ? 1 : 0) : 1;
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
    const now = this.frozenAt || Date.now();
    const reach = yieldMs >= 0 ? 1 : reachOverride >= 0 ? reachOverride : this.patrolVesselReach(now);
    const isDark = this.detectDarkTheme();
    const R = this.codexJellyfish.getEyeballScreenRadius() || EYEBALL_RADIUS;
    ctx.save();
    ctx.globalAlpha = alphaK;
    ctx.shadowBlur = 0;
    ctx.setLineDash([]);
    if (reach > 0.001) {
      const nV = this.patrolInspectNodes.length;
      this.patrolInspectNodes.forEach((id, i) => {
        const pt = coords.get(id);
        if (!pt||!this.visibleNote(id,pt)||!kernel().graph_visible(brain.x,brain.y,this.lastCanvasWidth,this.lastCanvasHeight)) return;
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
        const p3 = { x: pt.x - ux * bodyR, y: pt.y - uy * bodyR };
        const pts = vesselCurve(p0, p3, "patrol", 0, i);
        const result = this.patrolNodeResult.get(id);
        const res = result && this.patrolInspectStartedAt && result.at >= this.patrolInspectStartedAt ? result : null;
        const problem = !!res && res.kind !== "green";
        const flashAge = res ? now - res.at : Infinity;
        const flashDur = problem ? 450 : 350;
        const flashing = !!res && flashAge < flashDur;
        const flashK = flashing ? 1 - flashAge / flashDur : 0;
        if(this.manager?.monitor&&!this.scanPulse&&!this.manager.isTestLoopRunning()){
          // The automatic health sweep has no AI executor. Preserve its
          // gaze, progress, contact glow and result colour at the note.
          const a=perfNow*.002+i;
          ctx.save();ctx.globalAlpha=vAlpha*ease;
          ctx.strokeStyle=ink(problem?"red":"cyan");ctx.lineWidth=1.7;
          ctx.beginPath();ctx.arc(pt.x,pt.y,bodyR+6+(1-ease)*8,a,a+Math.PI*1.65);ctx.stroke();
          ctx.restore();
        }else {
          drawVessel(ctx, {
          pts,
          style: "patrol",
          dark: isDark,
          width: vesselWidth(R),
          alpha:vAlpha*ease,
          now:perfNow,
          seed:i,forks:0,flow:this.flow,
          palette: problem ? vesselPalette("error", isDark) : undefined,
          concurrent:nV,
          });
        }
        if (ease >= 0.999 && yieldMs < 0 && (this.patrolPhase === "extend" || this.patrolPhase === "check")) {
          // Section 22: the touch flash plays its full 0.32s, continuing into the check phase.
          const extDur = VESSEL_EXTEND_MS + i * VESSEL_STAGGER_MS;
          const since = this.patrolPhase === "extend" ? now - this.patrolPhaseAt - extDur : now - this.patrolPhaseAt + (this.patrolExtendDur - extDur);
          drawTouchFlash(ctx, pt, Math.max(9, bodyR + 3), since, ink(problem ? "red" : "cyan"), vAlpha);
        }
        // Docking ring lights only once the vessel tip has just reached the node (ease > 0.82).
        // Healthy nodes show it only for the brief result flash; problem nodes keep it while docked.
        const healthyDone = !!res && res.kind === "green" && !flashing;
        if (ease > 0.82 && !healthyDone) {
          ctx.strokeStyle = ink(problem ? "red" : "cyan");
          ctx.lineWidth = flashing ? 1.4 + 1.4 * flashK : 1.1;
          ctx.globalAlpha = (flashing ? 0.6 + 0.4 * flashK : 0.7) * vAlpha;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, Math.max(9, bodyR + 3) + (flashing ? flashK * 4 : 0), 0, Math.PI * 2);
          ctx.stroke();
        }
      });
    }
    ctx.restore();
  }

  /** Only verified finished pairs tint the corresponding part of the collection perimeter.
   * An interior wikilink cannot introduce a diagonal or a second network. */
  private patrolCompletedEdges(ids: readonly string[]): Set<string> | undefined {
    const order = this.patrolCompletedOrder;
    if (ids.length < 2 || order.length < 2 || this.manager.isTestLoopRunning()) return;
    const resolved = this.manager.getApp().metadataCache.resolvedLinks || {};
    const edges: Array<[string, string]> = [];
    for (const a of ids) for (const b of ids) {
      if (a !== b && resolved[a]?.[b] > 0) edges.push([a, b]);
    }
    if (!edges.length) return;
    const reveal = patrolVisualRevealTimes(order);
    const now = performance.now();
    const ready = new Set<string>();
    for (const pair of buildPatrolActivationLinks(order, edges)) {
      if (now >= (reveal[pair.activateIndex] ?? pair.activateAt)) ready.add(pair.from+"\0"+pair.to);
    }
    return ready;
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
    if (ok.length > 0) this.v25Heal = { paths: ok.slice(0, 5), at: Date.now() };
    this.syncEyeStatus();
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

  private panelReport(report: RepairScanReport, lang: LangCode): RepairScanReport {
    const findings = this.manager.phase1?.findings;
    if (!findings?.size) return report;
    const known = new Set(report.issues.map(i => i.path + "\0" + repairCodeToIssue(i.code)));
    const extra: RepairIssue[] = [];
    const counts = { ...report.counts };
    const { excludes } = healthScope(this.manager.getApp());
    for (const [path, rows] of findings) {
      if (excludes(path)) continue;
      for (const row of rows) {
        const id = path + "\0" + row.check;
        if (known.has(id)) continue;
        known.add(id);
        const tier = row.severity === "alert" || this.v25Protected(path) ? "blocked" : "confirm";
        extra.push({
          id: "health:" + path + ":" + row.check, path, title: basenameOf(path),
          category: row.check === "secrets" || row.check === "protectedGuard" ? "security" : "structure",
          tier, code: row.rule, summary: findingLabel(row, lang),
          whyCannotAutoFix: "", suggestedNextStep: "",
        });
        counts[tier]++;
        counts.total++;
      }
    }
    return extra.length ? { ...report, counts, issues: report.issues.concat(extra) } : report;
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
    titleWrap.createSpan({ cls: "t1p-ip-title", text: coreText(lang, this.isRepairScanning ? "scanning" : "results") });
    const headRight = head.createDiv({ cls: "t1p-rp-head-right" });
    el.createDiv({cls:"t1p-rp-readonly",text:coreText(lang,"readOnly")});

    const closeBtn = headRight.createDiv({ cls: "t1p-ip-close", text: "×", attr: { role: "button", tabindex: "0" } });
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.closeRepairPanel();
    });

    if (!this.repairReport || this.isRepairScanning) {
      el.createDiv({ cls: "t1p-ip-empty", text: this.isRepairScanning || !this.repairLastSummary ? F.repairScanning : this.repairLastSummary });
      return;
    }

    const r = this.panelReport(this.repairReport, lang);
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
      void this.userRepair(() => this.handleRunAutoFix());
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
      void this.scanNow();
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
        void this.userRepair(() => this.handleUndoRepair());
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
            void this.userRepair(() => this.handleApplyYellowCandidate(it, cand));
          });
        }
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
  public getOfflineBotIds(): Set<string> {
    return this.store.getOfflineBotIds();
  }
  public phase4i!: Phase4InsightsRuntime;
  private app: App;
  public changes?: ChangedNotes;
  public changedNote(file:TFile|null,old?:string){
    if(!this.changes && this.cb.getSettings().enableIdlePatrol===false)return;
    this.changes ??= new ChangedNotes(this.app,()=>this.cb.getSettings());
    this.changes.queue(file,old);
  }
  private cb: OverlayManagerCallbacks;
  private store: SessionStore;
  private telemetry: NodeTelemetryStore;
  private overlays = new Map<WorkspaceLeaf, GraphLeafOverlay>();

  private focusedBotId: string | null = null;
  private hoveredBotId: string | null = null;
  private relayTracker = new TriPartyRelayTracker(120_000);
  private physicalFeedback = new NodePhysicalFeedbackLayer();
  private frozen = false;
  public panelActive=false;
  public setPanelActive(active:boolean){
    this.panelActive=active;
    for(const overlay of this.overlays.values())overlay.syncPanelLayer();
  }
  private presentationMode = false;
  private mutedBotIds = new Set<string>();
  private keydownHandler: (e: KeyboardEvent) => void;
  private sweepTimer: number | null = null;
  private managerDestroyed = false;
  private sweptHosts = false;
  private seenHosts = new Map<string, {directory: string; detectedAt: number}>();

  constructor(app: App, cb: OverlayManagerCallbacks) {
    this.app = app;
    this.cb = cb;

    this.telemetry = new NodeTelemetryStore(
      app,
      () => this.cb.getSettings(),
      () => {
        for (const ov of this.overlays.values()) ov.wakeLoop();
      }, undefined, this.cb.monitor ? (file,body)=>this.cb.monitor?.baseline(file,body):undefined
    );
    this.telemetry.init();
    this.phase1 = new Phase1Runtime(app, {
      getSettings: () => this.cb.getSettings(),
      resolveVaultPath: (raw) => this.store.resolveVaultPath(raw),
      wake: () => { for (const ov of this.overlays.values()) ov.wakeLoop(); },
      isSnoozed: (p) => this.v25Snooze.isSnoozed(p, Date.now()),
    });
    this.phase1.start();
    this.phase4i = new Phase4InsightsRuntime(app, () => this.cb.getSettings(), () => {
      for (const ov of this.overlays.values()) ov.wakeLoop();
    });
    this.phase4i.start();

    this.store = new SessionStore(app, {
      getSettings: () => this.cb.getSettings(),
      saveSettings: () => this.cb.saveSettings(),
      isTestLoopRunning: () => this.cb.isTestLoopRunning(),
      isFrozen: () => this.frozen,
      onSessionEvent: () => {
        for (const ov of this.overlays.values()) ov.wakeLoop();
      },
      onHandoff: (fromId, toId, color, rgb, isTest) => {
        if (isTest !== this.isTestLoopRunning()) return;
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
        if(e.defaultPrevented || target?.closest?.(".modal-container"))return;
        for (const ov of this.overlays.values()) {
          if (ov.dismissOpenPopover()) {
            e.preventDefault();
            return;
          }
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
      this.cb.onHostTick?.();
      const now25 = Date.now();
      const expired = this.v25Recycle.take(this.store.getRealTrail(), now25);
      if (expired.length) {
        const prot = this.cb.getSettings().protectedPaths || [];
        this.v25Recycle.add(expired.filter((r) => !r.notePath || !isPathProtected(r.notePath, prot)).length, now25);
        for (const ov of this.overlays.values()) ov.addV25Recycle(expired);
      }
      const res = this.store.sweepExpiredSessions();
      for (const ov of this.overlays.values()) ov.refreshEyePanel();
      if (res.expired || res.stalledChanged || (this.store.isReplaying() && !this.store.isReplayPaused())) {
        this.broadcastDomSync();
        this.cb.onActivityChange();
      } else if (res.hasActive) {
        for (const ov of this.overlays.values()) ov.updateLiveTimersInPlace();
      }
    }, 1000);
  }

  get monitor(){return this.cb?.monitor}
  private peerRevision=-1;
  // A host can be busy without touching this vault. Only the graph's note
  // projection may take the eye away from the idle health scheduler.
  graphEye: {ongoing:Operation[];completed?:Operation;until:number}={ongoing:[],until:0};
  private armSignature="";
  private pulseHeat=new Map<string,number>();
  private pulseHeatAt=0;
  public monitorChanged(changes:Operation[],force=false){
    const monitor=this.monitor;
    if(!monitor||this.managerDestroyed)return;
    if(this.peerRevision!==monitor.peers.revision){
      this.peerRevision=monitor.peers.revision;
      this.broadcastDomSync();
    }
    const {completed,until}=monitor.eye;
    const inVault=(r:Operation)=>!!r.path && eyeAction(r).target && this.markdownFile(r.path)?.path===r.path;
    const ongoing=monitor.eye.ongoing.filter(inVault);
    const recent=completed&&Date.now()<until&&inVault(completed)?completed:undefined;
    this.graphEye={ongoing,completed:recent,until};
    for(const r of changes){
      if(r.past||r.joined||!r.path)continue;
      const real=r.state==="success"&&["direct","correlated"].includes(r.evidence);
      if(r.applied&&isWrite(r.op)){
        this.telemetry.setEvidence(r.path,!real?"external":r.actor==="human"?"human":"bot",r.at);
      }
      if(real&&(r.op==="read"||isWrite(r.op)||r.op==="image")){
        const kind=isWrite(r.op)?"write":"read";
        if(kind==="write"&&r.applied&&r.actor!=="human"){
          this.phase1?.noteWrite(r.path,{actorId:r.actor,actorName:productName(r.actor),kind:"avatar",ts:r.at});
        }
        this.physicalFeedback.trigger(r.path,kind,Date.now());
        if(r.handoff&&r.delegator)for(const ov of this.overlays.values())ov.triggerCrossPulse(r.delegator,"handoff",productName(r.delegator)+" → "+productName(r.actor));
      }
    }
    if(changes.length){
      this.pulseHeatAt=0;
      const traffic=changes.filter(inVault);
      if(traffic.length)for(const ov of this.overlays.values())ov.noteTraffic(traffic.length);
    }
    const signature=ongoing.map(r=>r.id+"-"+r.state+"-"+r.path).join(",")+(recent?.id??"");
    if(!this.isReplaying()&&!this.isTestLoopRunning()&&(force||signature!==this.armSignature)){
      const lead=ongoing[0]??recent;
      if(lead){
        const items=ongoing.length?ongoing:[lead];
        const goal=items.flatMap(j=>j.path?
          [{query:j.path,mode:"amber" as const,dashed:true,label:productName(j.actor)+" · "+basenameOf(j.path)}]:[]);
        const sig:CodexJellyfishSignal={taskId:lead.id,threadId:lead.session,observerName:productName(lead.actor),targets:goal,
          state:!ongoing.length?"complete":lead.state==="waiting"?"waiting":isWrite(lead.op)?"writing":lead.op==="read"?"reading":lead.op==="command"?"command":"thinking",
          label:productName(lead.actor)+" · "+monitor.label(lead.op)+" · "+monitor.label(lead.state),
          terminal:!ongoing.length,isTest:false,ttlMs:ongoing.length?1800000:1400};
        for(const ov of this.overlays.values())ov.ingestCodexSignal(sig);
      }else if(this.armSignature){
        for(const ov of this.overlays.values())ov.ingestCodexSignal({state:"complete",targets:[],terminal:true,isTest:false,activityOnly:true,ttlMs:5});
      }
      this.armSignature=signature;
      this.cb.onActivityChange();
    }
    if(changes.some(r=>r.ambiguous||r.limited||r.state==="failed"||r.state==="waiting"||r.op==="risk")){
      for(const ov of this.overlays.values())ov.syncDomState();
    }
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

  public getActiveAgents(): AgentProfile[] {
    return this.store.getActiveAgents();
  }

  public getHosts(): readonly HostSnapshot[] {
    return this.cb?.getHosts?.() ?? [];
  }

  public hostsChanged(): void {
    if (this.managerDestroyed) return;
    const views = [...this.overlays.values()];
    if (!views.length) return;
    const hosts = this.getHosts();
    const sweep = !this.sweptHosts && hosts.some(h => h.enabled && h.startedAt > 0);
    this.sweptHosts ||= sweep;
    const hands: HostSnapshot[] = [];
    for (const h of hosts) {
      if (h.role !== "hand") continue;
      if (!h.enabled || h.status === "missing" || h.status === "disabled") {
        this.seenHosts.delete(h.id);
        continue;
      }
      if (!h.detected) continue;
      const stamp = h.detectedAt ?? h.startedAt;
      const prior = this.seenHosts.get(h.id);
      if (prior && (prior.directory === h.directory || prior.detectedAt > stamp)) continue;
      this.seenHosts.set(h.id, {directory:h.directory, detectedAt:stamp});
      hands.push(h);
    }
    const recent = this.app.workspace.getMostRecentLeaf?.();
    const lead = (recent && this.overlays.get(recent)) || views[0];
    for (const view of views) view.presentHosts(hosts, sweep && view === lead, view === lead ? hands : []);
  }

  public isCodexAvailable(): boolean {
    return this.cb.isCodexAvailable?.() ?? false;
  }

  public getActiveSessions(): Map<string, BotSession> {
    return this.store.getActiveSessions();
  }

  public getLiveAgentCount(): number {
    return this.getLiveAgentIds().length;
  }

  private getLiveAgentIds(): string[] {
    const ids: string[] = [];
    const now = Date.now();
    for (const [id, row] of this.store.getRealSessions()) {
      if (id !== "local-edit" && !row.isTest && row.expiresAt > now) ids.push(id);
    }
    return ids;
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
    return this.frozen || this.panelActive || this.store.isReplayPaused();
  }

  public toggleFreeze(): void {
    if (this.store.isReplaying()) return this.toggleReplayPause();
    this.frozen = !this.frozen;
    this.broadcastDomSync();
  }

  public unfreeze(): void {
    this.store.pauseReplay(false);
    if (!this.frozen) return;
    this.frozen = false;
    this.broadcastDomSync();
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

  public prepareScan(): void {
    if (this.isTestLoopRunning()) this.cb.onStopDemo?.();
    if (this.isReplaying()) this.stopReplay();
    this.unfreeze();
  }

  private observedHealth?: {key: string; at: number; work: Promise<RepairScanReport | null>};
  /** All leaves of this vault share the read-only report. Explicit repairs bypass it. */
  public observeHealth(lang: LangCode, fresh = false): Promise<RepairScanReport | null> {
    const app = this.app, st = this.cb.getSettings();
    const state = scanState(app), rev = state.revision;
    const paths = st.protectedPaths || [];
    const scope = healthScope(app);
    const key = JSON.stringify([rev,lang,paths,scope.folder]);
    const old = this.observedHealth;
    if (!fresh && old?.key === key && Date.now() - old.at < 45000) return old.work;
    const work: Promise<RepairScanReport | null> = scanVaultForRepair(app,paths,lang, fresh ? undefined : f=>observeNote(app,f))
      .then(v=>this.observedHealth?.work === work && state === scanState(app) && rev === state.revision && healthScope(app) === scope ? v : null)
      .catch(() => {
        if (this.observedHealth?.work === work) this.observedHealth = undefined;
        return null;
      });
    this.observedHealth = {key,at:Date.now(),work};
    return work;
  }

  public markAmbientHealthDirty(): void {
    this.observedHealth = undefined;
    for (const ov of this.overlays.values()) ov.markHealthDirty();
  }

  public setPersistedDockMode(mode: DockMode): void {
    this.cb.getSettings().dockMode = mode;
    void this.cb.saveSettings();
  }

  public setToolbarPosition(position: ToolbarPosition): void {
    const settings = this.cb.getSettings();
    if (settings.toolbarPosition?.edge === position.edge && settings.toolbarPosition.offset === position.offset) return;
    settings.toolbarPosition = position;
    void this.cb.saveSettings();
    this.broadcastDomSync();
  }

  public getNodeHeatMap(): Map<string, number> {
    if(!this.monitor)return this.store.getNodeHeatMap();
    if(!this.pulseHeatAt || Date.now()-this.pulseHeatAt>60000){
      this.pulseHeatAt=Date.now();
      this.pulseHeat=this.monitor.book.stars();
    }
    return this.pulseHeat;
  }

  public getMissingLinkCandidates() {
    const { excludes } = healthScope(this.app);
    return this.store.getMissingLinkCandidates().filter(c => !excludes(c.fromPath) && !excludes(c.toPath));
  }


  private orphanCache?: { revision:number; folder:string; links:App["metadataCache"]["resolvedLinks"]; ids:Set<string> };
  public linksResolved(): void {
    this.orphanCache = undefined;
    this.markAmbientHealthDirty();
  }
  public getOrphanNodeIds(): Set<string> {
    const links=this.app.metadataCache.resolvedLinks;
    const revision=scanState(this.app).revision, last=this.orphanCache;
    const { folder, excludes } = healthScope(this.app);
    if(last && last.links===links && last.revision===revision && last.folder===folder) return last.ids;
    const files=healthFiles(this.app);
    const {incoming,outgoing}=linkDegrees(links,files,excludes);
    const ids=new Set<string>();
    for(const f of files) if (!incoming.has(f.path) && !outgoing.has(f.path)) ids.add(f.path);
    this.orphanCache={revision,folder,links,ids};
    return ids;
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

  public markdownFile(node: string): TFile | null {
    const file = this.app.vault.getAbstractFileByPath(node) || this.app.vault.getAbstractFileByPath(node + ".md");
    return file instanceof TFile && file.extension.toLowerCase() === "md" ? file : null;
  }

  public extendFileMenu(menu: Menu, path: string): void {
    for (const overlay of this.overlays.values()) overlay.extendFileMenu(menu, path);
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
      agents: this.getActiveAgents(),
      sessions: this.store.getActiveSessions(),
      trail: this.store.getActivityTrail(),
      codexSnap: this.isCodexAvailable() ? snap : null,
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

  public getGraphContext(nodePath: string): unknown {
    const resolved = this.store.resolveVaultPath(nodePath);
    return this.telemetry.getGraphContext(resolved);
  }

  public getPulseStatus() {
    const settings = this.cb.getSettings();
    const str = getStrings(settings.language);
    const events = this.getLiveAgentCount();
    const duties = new Set<string>();
    let shortDuty = "";
    for (const ov of this.overlays.values()) {
      const key = ov.eyeDuty();
      if (!key) continue;
      const host = key === "codexActive" ? ov.observerLabel() : undefined;
      if (host) shortDuty = host;
      else if (!shortDuty) shortDuty = coreText(settings.language, key === "demo" ? "demoShort" : "scanShort");
      duties.add(host && host !== "Codex"
        ? host + " · " + hostText(settings.language, "working")
        : coreText(settings.language, key));
    }
    const activity = [events ? str.statusBarActive(events) : "", ...duties];
    const label = activity.filter(Boolean).join(" · ") || str.idle;
    // The full status remains in the tooltip and the Obsidian status bar.
    const short = shortDuty || (events ? "× " + events : str.idle);
    const compact = duties.size > 1 || (events && duties.size) ? short : events ? "× " + events : label;
    return { state: activity.some(Boolean) ? "is-active" : "is-ok", label, short, compact, title: label };
  }

  public syncGraphStatus() {
    const status = this.getPulseStatus();
    for (const ov of this.overlays.values()) ov.syncGraphStatus(status);
    return status;
  }

  public hasGraphStatus(leaf: WorkspaceLeaf): boolean {
    return this.overlays.has(leaf);
  }

  public async toggleColorLegend(): Promise<void> {
    const settings = this.cb.getSettings();
    settings.hideColorLegend = !settings.hideColorLegend;
    this.syncGraphStatus();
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
    return this.store.isReplayPaused();
  }

  public toggleReplayPause(): void {
    this.store.pauseReplay(!this.store.isReplayPaused());
  }

  public seekReplay(fraction: number): void {
    this.store.seekReplay(fraction);
  }

  public stopReplay(): void {
    this.frozen = false;
    this.store.stopReplay();
    this.broadcastDomSync();
  }

  public async copyDailyWarReport(): Promise<void> {
    const md = redactExportText(this.monitor?activityReport(this.monitor):this.telemetry.generateDailyWarReport());
    const ext = getExtStrings(this.cb.getSettings().language);
    try {
      await navigator.clipboard.writeText(md);
      new Notice(ext.reportCopied);
    } catch {
      new Notice(codexText(this.cb.getSettings().language,"copyFail"));
    }
  }

  public async saveDailyWarReport(): Promise<void> {
    const s = this.cb.getSettings(), d = new Date();
    const pad = (i:number)=>String(i).padStart(2,"0");
    const stem = `BigBBoy-War-Report-${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
    const created = await createFreshReport(this.app, this.monitor?activityReport(this.monitor):this.telemetry.generateDailyWarReport(), stem,
      s.reportFolder, s.language, s.protectedPaths);
    if (created) new Notice(`${getExtStrings(s.language).reportSaved}: ${created.path}`);
  }

  public handleEvent(event: ConstellationEvent, fromReplay = false): void {
    const evBotId = String(event.bot_id || "");
    if (evBotId && this.mutedBotIds.has(evBotId)) return;
    const norm=normalizeEvent(event);
    if (!this.store.handleEvent(event, fromReplay, false, norm)) return;
    if (fromReplay || event.is_test || isOfflineEvent(event)) return;
    if(norm.state==="unknown")return;
    this.recordPhase2(event);
    const reads=new Set(norm.readTargets.map(p=>this.store.resolveVaultPath(p)));
    const writes=new Set(norm.writeTargets.map(p=>this.store.resolveVaultPath(p)));
    const uniquePaths=Array.from(new Set([...reads,...writes])).filter(Boolean);
    if(!uniquePaths.length)return;
    const botId=norm.botId;
    const agent=this.getActiveAgents().find(a=>a.id===botId);
    const botName=event.bot_name||agent?.name||botId;
    const color=agent?.color||ink("cyan");
    const nowMs = Date.now();
    for (const resolved of uniquePaths) {
      const action=norm.isError?"error":writes.has(resolved)?"write":
        norm.state==="thinking"||norm.state==="coding"?"think":"read";
      if(this.monitor)continue;
      if(action==="write"&&botId!=="local-edit"&&!event.is_local_edit){
        this.phase1.noteWrite(resolved,{actorId:"avatar:"+botId,actorName:botName,kind:"avatar",ts:nowMs});
      }
      this.telemetry.recordBotEvent(resolved, botId, botName, color, action, uniquePaths.length);
      this.physicalFeedback.trigger(resolved, action, nowMs);
      if (event.is_local_edit || botId === "local-edit") continue;
      const rel = this.relayTracker.recordBotTouch(resolved, botId, botName, action, nowMs, event.task_id);
      if (rel) {
        const F = getFeatureStrings((this.cb.getSettings().language as LangCode) || "zh");
        for (const ov of this.overlays.values()) {
          const host = ov.observerLabel();
          ov.triggerCrossPulse(botId, "handoff", host && host !== "Codex" ? host + " + " + botName : F.relayCodexToBot(botName));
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
    for (const p of Array.from(new Set(paths.map((x) => this.store.resolveVaultPath(x))))) {
      if (p) this.phase2.recordBeam(botId, p, phase, label, now);
    }
    for (const ov of this.overlays.values()) ov.wakeLoop();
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

  public handleCodexSignal(signal: CodexJellyfishSignal): void {
    if (signal.activityOnly || signal.replayOnly) {
      for (const ov of this.overlays.values()) ov.ingestCodexSignal(signal);
      return;
    }
    this.phase1?.noteCodexSignal(signal);
    const nowMs = Date.now();
    for (const t of signal.targets || []) {
      const resolved = this.store.resolveVaultPath(t.query);
      if (!resolved) continue;
      const fbKind = signal.state === "error" || signal.protectedHit || t.mode === "error" ? "error" : t.mode;
      this.physicalFeedback.trigger(resolved, fbKind, nowMs);
      if (this.monitor || signal.isTest || t.dashed) continue;
      const rel = this.relayTracker.recordCodexTouch(resolved, t.mode, nowMs, signal.taskId);
      if (rel) {
        const F = getFeatureStrings((this.cb.getSettings().language as LangCode) || "zh");
        for (const ov of this.overlays.values()) {
          const host = signal.observerName?.split(" · ")[0];
          ov.triggerCrossPulse(rel.botId, "handoff", host && host !== "Codex" ? rel.botName + " + " + host : F.relayBotToCodex(rel.botName));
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

  public demoHarvest(count: number): number {
    let size = 0;
    for (const ov of this.overlays.values()) size = Math.max(size, ov.demoHarvest(count));
    return size;
  }

  public async setDockSide(side: "left" | "right"): Promise<void> {
    const settings = this.cb.getSettings();
    if (settings.dockSide === side) return;
    settings.dockSide = side;
    this.broadcastDomSync();
    await this.cb.saveSettings();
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
    if (this.store.isReplaying()) {
      this.stopReplay();
      return;
    }
    if (this.isTestLoopRunning()) this.cb.onStopDemo?.();
    this.frozen = false;
    const botRecords = this.store.getReplayBufferSnapshot(taskId);
    let codexHistory: CodexJellyfishInspectSnapshot["history"] = [];
    if (this.isCodexAvailable()) for (const ov of this.overlays.values()) {
      codexHistory = ov.getCodexInspectSnapshot().history || [];
      break;
    }
    const relays = this.cb?.isTestLoopRunning?.() ? [] : this.relayTracker.getAllRelays();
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
    if (codexCount === 0 && !unified.some(u => u.source === "relay")) {
      this.store.replayRecentActivity(taskId);
      this.broadcastDomSync();
      return;
    }

    const F = getFeatureStrings((this.cb.getSettings().language as LangCode) || "zh");
    const names = new Set(unified.flatMap(e => e.codexEntry?.observerName ? [e.codexEntry.observerName.split(" · ")[0]] : []));
    const work = names.size === 1 ? [...names][0] : hostText(this.cb.getSettings().language, "hand");
    new Notice(F.unifiedReplayNotice(unified.length, botCount, codexCount).replace("Codex", () => work), 3800);

    const totalMs = Math.min(10000, Math.max(2600, unified.length * 380));
    this.store.playTimeline(unified, totalMs, (idx, silent, seekEnd) => {
      const entry = unified[idx];
      if (entry.botRecord) {
        const r = entry.botRecord;
        this.store.handleEvent({ ...r.event, is_test: r.isTest, ttl_ms: 3600 }, true, silent);
        if (!silent) for (const nid of entry.nodeIds) this.physicalFeedback.trigger(nid, r.state || "read");
      } else if (entry.codexEntry) {
        const ce = entry.codexEntry;
        // Seek only needs the most recent eye frame. This path never enters live
        // telemetry, relay detection, the action journal or a model client.
        if (!silent || !unified.slice(idx + 1, seekEnd).some(u => u.codexEntry)) {
          this.handleCodexSignal({
            replayOnly: true, taskId: ce.taskId, isTest: ce.isTest, observerName: ce.observerName,
            state: ce.state, label: ce.label, alertReason: ce.alertReason,
            protectedHit: ce.protectedHit, cwd: ce.cwd, contextLoad: ce.contextLoad,
            targets: ce.targets.map(t => ({ ...t, query: t.nodeId || t.query })),
            ttlMs: 3600,
          });
        }
      } else if (!silent && entry.relayEvent) {
        this.physicalFeedback.trigger(entry.relayEvent.nodeId, "write");
      }
      if (!silent) for (const ov of this.overlays.values()) ov.wakeLoop();
    }, () => {
      for (const ov of this.overlays.values()) ov.endTimelinePreview();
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
      if (!keep.has(leaf) || !ov.mountedOn(leaf)) {
        ov.destroy();
        this.overlays.delete(leaf);
      }
    }

    let attached = false;
    for (const leaf of leaves) {
      if (!this.overlays.has(leaf)) {
        this.overlays.set(leaf, new GraphLeafOverlay(leaf, this));
        attached = true;
      }
    }
    if (attached && this.cb?.getHosts) this.hostsChanged();
    if(attached&&this.monitor)this.monitorChanged([],true);
  }

  public expandAllDocks(): void {
    for (const ov of this.overlays.values()) ov.expandDock();
  }

  public toggleTest(): void { this.cb.onToggleTest?.(); }

  public toggleEyeLock(): void { this.setEyeLock(!this.getSettings().eyeFollowLocked); }

  public setEyeLock(locked:boolean):void{
    const prefs=this.getSettings();
    if(!!prefs.eyeFollowLocked===locked)return;
    prefs.eyeFollowLocked=locked;
    for (const ov of this.overlays.values()) ov.syncEyeLock();
    void this.saveSettings();
  }

  public resetEyeballView(): void {
    for (const overlay of this.overlays.values()) {
      overlay.resetEyeCamera();
    }
    this.fitAllGraphs(true);
  }

  public flashGraphLinks(): void {
    for (const ov of this.overlays.values()) ov.flashGraphLinks();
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

  public refreshLanguage(): void {
    this.broadcastDomSync();
    this.cb.onActivityChange();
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
      activeAgents: this.getLiveAgentIds(),
      coordTier,
    };
  }

  private destroyAllOverlays(): void {
    for (const ov of this.overlays.values()) ov.destroy();
    this.overlays.clear();
  }

  public destroy(): void {
    this.managerDestroyed = true;
    this.changes?.close();
    this.store.stopReplay();
    this.physicalFeedback.clear();
    window.removeEventListener("keydown", this.keydownHandler);
    if (this.sweepTimer !== null) {
      window.clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    this.phase1?.destroy();
    this.phase4i?.stop();
    this.telemetry.destroy();
    this.store.destroy();
    this.destroyAllOverlays();
  }
}
