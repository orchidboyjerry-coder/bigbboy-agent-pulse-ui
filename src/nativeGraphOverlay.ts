import { stepElasticCameraFollow } from "./jellyfishPhysics";
import { App, Menu, Notice, TFile, WorkspaceLeaf } from "obsidian";
import { getExtStrings, getFeatureStrings, getRuntimeStrings, getStrings, SUPPORTED_LANGS, type LangCode } from "./i18n";
import { computeAdaptiveDriftStride } from "./jellyfishPhysics";
import { BeamRenderer } from "./beamRenderer";
import { CodexJellyfishHoverInfo, CodexJellyfishInspectSnapshot, CodexJellyfishRenderer, CodexJellyfishSignal } from "./codexJellyfish";
import {
  applyAutoFixes,
  applyYellowCandidate,
  loadUndoHistoryFromPluginDir,
  loadUndoSnapshotFromPluginDir,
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
  getNodeConflicts,
  mergeUnifiedTimeline,
  saveRoundBattleReportToVault,
} from "./interactiveBridge";
import { DockPanel, HealthInfo } from "./dockPanel";
import {
  GraphPhysicsOptions,
  NativeGraphRendererLike,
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

class GraphLeafOverlay {
  private leaf: WorkspaceLeaf;
  private manager: NativeGraphOverlayManager;
  private hostEl: HTMLElement;
  private veilCanvasEl: HTMLCanvasElement;
  private veilCtx: CanvasRenderingContext2D | null;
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
  private pendingTimers = new Set<number>();

  private scheduleTimeout(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.pendingTimers.delete(id);
      if (this.destroyed) return;
      fn();
    }, ms);
    this.pendingTimers.add(id);
  }

  private captureFrameCanvasMetrics(): void {
    try {
      const nativeCanvas = this.hostEl.querySelector<HTMLCanvasElement>("canvas:not(.t1p-overlay-canvas)");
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
  private jellyPopTab: "live" | "reconcile" = "live";
  private botLedgerEl: HTMLDivElement;
  private botLedgerBotId: string | null = null;
  private codexReplayBarEl: HTMLDivElement;
  private repairPanelEl: HTMLDivElement;
  private repairModeOpen = false;
  private repairUndoRounds = 0;
  private driftFrameTick = 0;
  private repairScanning = false;
  private repairReport: RepairScanReport | null = null;
  private repairFilter: "all" | RepairTier = "all";
  private repairUndoSnap: RepairUndoSnapshot | null = null;
  private repairLastSummary = "";
  private healedFlashes = new Map<string, number>();
  private codexReplaySliderEl: HTMLInputElement;
  private codexReplayPauseBtn: HTMLButtonElement;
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

  constructor(leaf: WorkspaceLeaf, manager: NativeGraphOverlayManager) {
    this.leaf = leaf;
    this.manager = manager;
    this.hostEl = leaf.view.containerEl.querySelector<HTMLElement>(".view-content") || leaf.view.containerEl;
    this.hostEl.addClass("t1p-graph-host");
    this.applySoftLinksClass();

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
      getActiveSessions: () => this.manager.getActiveSessions(),
      getActivityTrail: () => this.manager.getActivityTrail(),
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
    this.botLedgerEl = this.hostEl.createDiv({ cls: "t1p-popover t1p-bot-ledger-pop is-hidden" });
    this.repairPanelEl = this.hostEl.createDiv({ cls: "t1p-popover t1p-repair-panel is-hidden" });

    // Compact floating 5-second Codex construction replay bar (hidden unless replaying)
    this.codexReplayBarEl = this.hostEl.createDiv({ cls: "t1p-codex-replay-bar is-hidden" });
    this.codexReplayPauseBtn = this.codexReplayBarEl.createEl("button", {
      cls: "t1p-crb-btn",
      text: "⏸",
      attr: { type: "button", title: getFeatureStrings(this.getLang()).replayPauseTitle },
    });
    this.codexReplayLabelEl = this.codexReplayBarEl.createSpan({
      cls: "t1p-crb-label",
      text: getFeatureStrings(this.getLang()).btnReplay5s,
    });
    this.codexReplaySliderEl = this.codexReplayBarEl.createEl("input", {
      cls: "t1p-crb-slider",
      attr: { type: "range", min: "0", max: "100", value: "0" },
    });
    const crbClose = this.codexReplayBarEl.createEl("button", {
      cls: "t1p-crb-btn",
      text: "×",
      attr: { type: "button", title: getFeatureStrings(this.getLang()).replayExitTitle },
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
    this.hostLeaveHandler = () => this.scheduleHideHoverCard(140);
    this.hostPointerDownHandler = (e: PointerEvent) => this.handleHostPointerDown(e);
    this.hostPointerMoveHandler = (e: PointerEvent) => this.handleHostPointerMove(e);
    this.hostPointerUpHandler = (e: PointerEvent) => this.handleHostPointerUp(e);
    this.hostEl.addEventListener("click", this.hostClickHandler);
    this.hostEl.addEventListener("dblclick", this.hostDblClickHandler);
    this.hostEl.addEventListener("contextmenu", this.hostContextMenuHandler);
    this.hostEl.addEventListener("mousemove", this.hostMoveHandler);
    this.hostEl.addEventListener("mouseleave", this.hostLeaveHandler);
    this.hostEl.addEventListener("pointerdown", this.hostPointerDownHandler, true);
    window.addEventListener("pointermove", this.hostPointerMoveHandler, true);
    window.addEventListener("pointerup", this.hostPointerUpHandler, true);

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
      const nativeCanvas = this.hostEl.querySelector<HTMLCanvasElement>("canvas:not(.t1p-overlay-canvas)");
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
    if (target && target.closest(".t1p-dock, .t1p-popover, .t1p-orb-wrap, .t1p-hover-card, .t1p-codex-replay-bar")) {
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
    if (target && target.closest(".t1p-dock, .t1p-popover, .t1p-orb-wrap, .t1p-hover-card, .t1p-codex-replay-bar")) {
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
          .onClick(() => {
            this.eyeballFollowLocked = !this.eyeballFollowLocked;
            this.eyeballFollowVelX = 0;
            this.eyeballFollowVelY = 0;
            this.eyeballFollowLastPerf = performance.now();
            this.codexJellyfish.setFollowLocked(this.eyeballFollowLocked);
            this.wakeLoop();
          });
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
    const target = e.target as HTMLElement | null;
    if (target && (target.closest(".t1p-dock") || target.closest(".t1p-popover") || target.closest(".t1p-bottom") || target.closest(".t1p-hover-card"))) {
      return;
    }

    this.dock.closePopovers();
    this.hideInteractivePopovers();
    const rect = this.hostEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // 0a. Click on Codex Jellyfish eyeball -> toggle elastic drag-follow camera lock (Shift+Click opens inspector)
    const jellyBrainHit = this.codexJellyfish.hitTest(x, y);
    if (jellyBrainHit) {
      e.stopPropagation();
      this.hideHoverCard();
      if (e.shiftKey) {
        this.showJellyfishInspectPopover(x, y);
      } else {
        this.eyeballFollowLocked = !this.eyeballFollowLocked;
        this.eyeballFollowVelX = 0;
        this.eyeballFollowVelY = 0;
        this.eyeballFollowLastPerf = performance.now();
        this.codexJellyfish.setFollowLocked(this.eyeballFollowLocked);
        this.wakeLoop();
      }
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
    this.veilCanvasEl.width = Math.round(w * dpr);
    this.veilCanvasEl.height = Math.round(h * dpr);
    this.veilCanvasEl.style.width = `${w}px`;
    this.veilCanvasEl.style.height = `${h}px`;
    if (this.veilCtx) this.veilCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public fitGraphToViewport(rebalanceNodes: boolean): boolean {
    if (this.destroyed) return false;
    this.lastFitW = this.hostEl.clientWidth;
    this.lastFitH = this.hostEl.clientHeight;
    const ok = applyTribalPackingAndFit(
      this.leaf,
      this.hostEl,
      this.manager.getSettings().dockSide || "right",
      this.dock.getDockMode(),
      rebalanceNodes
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

  public addHandoffArc(
    fromBotId: string,
    toBotId: string,
    color: string,
    rgb: string,
    isTest: boolean
  ): void {
    this.renderer.addHandoffArc(fromBotId, toBotId, color, rgb, isTest);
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
    const dockReserve = this.dock.getDockMode() === "full" ? 240 : 68;
    const minLeftX = dockSide === "left" ? dockReserve + 10 : 8;
    const maxRightX = dockSide === "right" ? this.lastCanvasWidth - dockReserve - 10 : this.lastCanvasWidth - 8;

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
      const clampY = (y: number) => Math.max(8, Math.min(this.lastCanvasHeight - ph - 8, y));
      const preferAbove = eyeballPt ? pt.y < eyeballPt.y : false;
      const preferLeft = eyeballPt ? pt.x < eyeballPt.x : false;
      const candidates: Array<{ x: number; y: number }> = preferAbove
        ? [
            { x: pt.x - pw * 0.5, y: pt.y - 32 },
            { x: pt.x - pw * 0.5, y: pt.y - 54 },
            { x: preferLeft ? pt.x - pw - 14 : pt.x + 14, y: pt.y - ph * 0.5 },
            { x: pt.x - pw * 0.5, y: pt.y + 14 },
            { x: pt.x - pw * 0.5, y: pt.y - 76 },
          ]
        : [
            { x: pt.x - pw * 0.5, y: pt.y + 14 },
            { x: pt.x - pw * 0.5, y: pt.y + 38 },
            { x: preferLeft ? pt.x - pw - 14 : pt.x + 14, y: pt.y - ph * 0.5 },
            { x: pt.x - pw * 0.5, y: pt.y - 32 },
            { x: pt.x - pw * 0.5, y: pt.y + 62 },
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
      ctx.fillStyle = isDarkTheme ? "rgba(11, 18, 30, 0.88)" : "rgba(255, 255, 255, 0.94)";
      ctx.strokeStyle = entry.isPrimary
        ? isDarkTheme ? "rgba(162, 224, 232, 0.68)" : "rgba(15, 23, 42, 0.52)"
        : isDarkTheme ? "rgba(162, 224, 232, 0.36)" : "rgba(51, 65, 85, 0.34)";
      ctx.lineWidth = entry.isPrimary ? 1.2 : 1;
      ctx.beginPath();
      ctx.roundRect(px, py, pw, ph, 10);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.fillStyle = entry.color;
      ctx.arc(px + 9, py + ph * 0.5, 3.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isDarkTheme ? "#eaf4f8" : "#0f172a";
      ctx.fillText(text, px + 16, py + ph * 0.5 + 0.5);
    }

    ctx.restore();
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

      const nativeCanvas = this.hostEl.querySelector<HTMLCanvasElement>(
        "canvas:not(.t1p-overlay-canvas)"
      );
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
      const nativeCanvas = this.hostEl.querySelector<HTMLCanvasElement>(
        "canvas:not(.t1p-overlay-canvas)"
      );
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

    const nodeFloating = this.nodeFloat.step(this.leaf, effPerf, frozen);
    const { coords, count, tier } = readNativeNodeCoords(this.leaf, this.hostEl);
    this.lastCoords = coords;
    this.lastNativeNodeCount = count;
    this.lastCoordTier = tier;

    const settings = this.manager.getSettings();
    const isDarkTheme = document.body.classList.contains("theme-dark") || document.body.dataset.lgTheme === "dark" || document.documentElement.dataset.lgTheme === "dark";

    const hasMotion = this.renderer.render(this.ctx, {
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
      heatMap: settings.showHeatmap ? this.manager.getNodeHeatMap() : new Map(),
      orphanIds: settings.showOrphans ? this.manager.getOrphanNodeIds() : new Set(),
      missingLinks: settings.showMissingLinks ? this.manager.getMissingLinkCandidates() : [],
      resolveTargetNodeIds: (s, c) => this.resolveTargetNodeIds(s, c),
      getBotAnchorPoint: (id) => this.dock.getBotAnchorPoint(id),
      getBotHandoffAnchorPoint: (id) => this.dock.getBotHandoffAnchorPoint(id),
      getOneHopNeighbors: (p) => this.manager.getOneHopNeighbors(p),
      veilCtx: this.veilCtx,
      getNodeTelemetry: (nodeId) => this.manager.getNodeTelemetry(nodeId),
      humanFocusNodeId: this.manager.getHumanFocusPath(),
      graphScale: this.readGraphScale(),
    });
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
    const graphScale = this.readGraphScale();
    const spotlightId = this.manager.getSpotlightBotId();

    // Phase 1: Advance eyeball physics & coordinates BEFORE labels & blood-droplet pulses (zero 1-frame lag)
    this.codexJellyfish.setLanguage(settings.language);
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
      nowMs,
      perfNow: effPerf,
      isDarkTheme,
      brainPt: this.codexJellyfish.getPupilScreenPoint(),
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
    });

    const hasRelaySparks = this.manager.renderRelaySparks(this.ctx, coords, effPerf, nowMs, isDarkTheme);
    const hasPhysicalFeedback = this.manager.renderPhysicalFeedback(this.ctx, coords, effPerf, nowMs, isDarkTheme);

    // Phase 2: Paint eyeball STRICTLY TOPMOST above all map elements & blood-droplet paths
    const hasJellyfish = hasJellyStep ? this.codexJellyfish.draw(this.ctx) : false;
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
        this.ctx.lineDashOffset = -(effPerf * 0.018);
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
          this.ctx.arc(nPt.x, nPt.y, 7.5, 0, Math.PI * 2);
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
          this.ctx.lineDashOffset = -(effPerf * 0.03);
          for (const nb of this.summonHighlight.neighbors) {
            const nbPt = coords.get(nb);
            if (!nbPt) continue;
            this.ctx.globalAlpha = 0.52 * remain;
            this.ctx.beginPath();
            this.ctx.moveTo(srcPt.x, srcPt.y);
            this.ctx.lineTo(nbPt.x, nbPt.y);
            this.ctx.stroke();
            this.ctx.globalAlpha = 0.78 * remain;
            this.ctx.beginPath();
            this.ctx.arc(nbPt.x, nbPt.y, 8.5, 0, Math.PI * 2);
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
      const endPt = brainSnap || botSnap || this.dragCursorPt;
      if (nPt && endPt) {
        const F = getFeatureStrings(this.getLang());
        const lockedColor = this.dragDropEyeball ? "#059669" : this.dragDropBotId ? "#0284c7" : "#64748b";
        const targetBot = this.dragDropBotId ? this.manager.getAgents().find((a) => a.id === this.dragDropBotId) : null;
        const hintText = this.dragDropEyeball
          ? F.dragHintEyeball
          : targetBot
            ? F.dragHintBot(targetBot.name)
            : F.dragHintShiftGuide;
        this.ctx.save();
        this.ctx.beginPath();
        this.ctx.moveTo(nPt.x, nPt.y);
        this.ctx.lineTo(endPt.x, endPt.y);
        this.ctx.strokeStyle = lockedColor;
        this.ctx.lineWidth = this.dragDropBotId || this.dragDropEyeball ? 2.6 : 1.8;
        this.ctx.setLineDash([6, 4]);
        this.ctx.lineDashOffset = -(effPerf * 0.055);
        this.ctx.stroke();
        this.ctx.setLineDash([]);
        this.ctx.globalAlpha = 0.85;
        this.ctx.beginPath();
        this.ctx.arc(endPt.x, endPt.y, this.dragDropBotId || this.dragDropEyeball ? 9 : 5, 0, Math.PI * 2);
        this.ctx.stroke();
        const mxPill = (nPt.x + endPt.x) * 0.5;
        const myPill = (nPt.y + endPt.y) * 0.5 - 14;
        this.ctx.font = "600 11px system-ui, -apple-system, sans-serif";
        const tw = this.ctx.measureText(hintText).width;
        const pw = tw + 14;
        const ph = 20;
        this.ctx.fillStyle = isDarkTheme ? "rgba(15, 23, 42, 0.90)" : "rgba(255, 255, 255, 0.94)";
        this.ctx.strokeStyle = lockedColor;
        this.ctx.lineWidth = 1;
        this.ctx.beginPath();
        this.ctx.roundRect(mxPill - pw / 2, myPill - ph / 2, pw, ph, 10);
        this.ctx.fill();
        this.ctx.stroke();
        this.ctx.fillStyle = isDarkTheme ? "#f1f5f9" : "#0f172a";
        this.ctx.textAlign = "center";
        this.ctx.textBaseline = "middle";
        this.ctx.fillText(hintText, mxPill, myPill + 0.5);
        this.ctx.restore();
        hasDragGuide = true;
      }
    }

    if (this.codexJellyfish.isReplaying()) {
      this.syncCodexReplayBar();
    }

    for (const jId of this.codexJellyfish.getActiveNodeIds()) {
      activeLinkedIds.add(jId);
    }
    this.nodesDimmed = applyNativeNodeDimming(this.leaf, activeLinkedIds, this.nodesDimmed);

    const hasStaticOverlay =
      Boolean(settings.showHeatmap) ||
      Boolean(settings.showOrphans) ||
      Boolean(settings.showMissingLinks) ||
      Boolean(settings.showHealthAudit) ||
      Boolean(this.manager.getHumanFocusPath());
    return hasMotion || hasJellyfish || hasCross || hasRelaySparks || hasPhysicalFeedback || hasRepairOverlay || hasDragGuide || hasIdleFootprint || hasSummonHighlight || hasStaticOverlay || hasHarvestLabels || followMoving || this.eyeballFollowLocked;
  }

  public ingestCodexSignal(signal: CodexJellyfishSignal): void {
    this.codexJellyfish.ingestSignal(signal);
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

  public resetEyeballFollow(): void {
    this.eyeballFollowLocked = false;
    this.eyeballFollowVelX = 0;
    this.eyeballFollowVelY = 0;
    this.codexJellyfish.setFollowLocked(false, true);
    this.wakeLoop();
  }

  public destroy(): void {
    this.destroyed = true;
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
    this.hostEl.removeClass("t1p-graph-host");
    this.hostEl.removeClass("t1p-soft-links");
    this.hostEl.removeClass("t1p-links-busy");
    this.nodeFloat.reset(this.leaf);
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
    this.veilCanvasEl.remove();
    this.canvasEl.remove();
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
    if (target && target.closest(".t1p-dock, .t1p-orb-wrap, .t1p-popover, .t1p-codex-replay-bar")) {
      this.hideHoverCard();
      return;
    }
    const rect = this.hostEl.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const jellyHit = this.codexJellyfish.hitTest(mx, my);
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

  private showCodexHoverCard(info: CodexJellyfishHoverInfo, mx: number, my: number): void {
    this.hoverNodeId = "__codex_eyeball__";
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
    const top = Math.max(12, Math.min(hostH - 150, my - 12));
    this.hoverCardEl.style.left = `${Math.round(left)}px`;
    this.hoverCardEl.style.top = `${Math.round(top)}px`;
    this.hoverCardEl.addClass("is-visible");
  }

  private showHoverCard(nodeId: string, mx: number, my: number): void {
    const snap = this.manager.getNodeTelemetry(nodeId);
    if (!snap) return;

    this.hoverCardEl.empty();
    const Fw2 = getFeatureStrings(this.getLang());

    // Wave 2: Top Conflict Shield alert banner for active Bot<->Codex or Bot<->Bot write collisions
    const nodeConflicts = getNodeConflicts(this.lastPlanDiff, snap.path);
    if (nodeConflicts.length > 0) {
      const banner = this.hoverCardEl.createDiv({ cls: "t1p-hc-conflict-banner" });
      banner.createDiv({
        cls: "t1p-hc-conflict-title",
        text: `⚠ ${Fw2.conflictShieldTitle}`,
      });
      for (const col of nodeConflicts.slice(0, 2)) {
        banner.createDiv({ cls: "t1p-hc-conflict-item", text: col.reason });
      }
      const cActs = banner.createDiv({ cls: "t1p-hc-conflict-actions" });
      const inspBtn = cActs.createEl("button", {
        cls: "t1p-hover-action-btn is-danger",
        text: Fw2.conflictActionInspect,
        attr: { type: "button" },
      });
      inspBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.jellyPopTab = "reconcile";
        this.showJellyfishInspectPopover(mx, my);
        this.hideHoverCard();
      });
      const cTraceBtn = cActs.createEl("button", {
        cls: "t1p-hover-action-btn is-secondary",
        text: Fw2.conflictActionTrace,
        attr: { type: "button" },
      });
      cTraceBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const entries = this.manager.getNodeTouchHistory(snap.path);
        const total = this.manager.getNodeTotalTouchCount(snap.path);
        this.dock.showNodeTracePopover(snap.path, total, entries, mx, my);
        this.hideHoverCard();
      });
    }

    const title = basenameOf(nodeId);
    const head = this.hoverCardEl.createDiv({ cls: "t1p-hc-head" });
    head.createSpan({ cls: "t1p-hc-title", text: title });

    const ext = getExtStrings(this.manager.getSettings().language);
    const badges = head.createDiv({ cls: "t1p-hc-badges" });
    if (snap.isHumanFocused) badges.createSpan({ cls: "t1p-hc-tag is-human", text: ext.hcHumanEdit });
    if (snap.aiUnread) badges.createSpan({ cls: "t1p-hc-tag is-human", text: ext.hcUnread });
    if (snap.unpersistedWrite) badges.createSpan({ cls: "t1p-hc-tag is-warn", text: ext.hcUnpersisted });
    if (snap.ghostExternalEdit) badges.createSpan({ cls: "t1p-hc-tag is-warn", text: ext.hcGhost });
    if (snap.concurrentConflict) badges.createSpan({ cls: "t1p-hc-tag is-danger", text: ext.hcConflict });
    if (snap.hasSecretRisk) badges.createSpan({ cls: "t1p-hc-tag is-danger", text: ext.hcSecret });
    if (snap.isProtected) badges.createSpan({ cls: "t1p-hc-tag is-warn", text: ext.hcProtected });
    if (snap.brokenLinks > 0) badges.createSpan({ cls: "t1p-hc-tag is-warn", text: `${ext.hcBroken} ${snap.brokenLinks}` });
    if (snap.isBloated) badges.createSpan({ cls: "t1p-hc-tag is-warn", text: ext.hcBloated });
    if (snap.isErrorHotspot) badges.createSpan({ cls: "t1p-hc-tag is-danger", text: `${"⚠"} ×${snap.errorCount}` });

    const deltaStr =
      snap.deltaLines !== 0
        ? ` (${snap.deltaLines > 0 ? "+" : ""}${snap.deltaLines}${"L"})`
        : snap.deltaWords !== 0
          ? ` (${snap.deltaWords > 0 ? "+" : ""}${snap.deltaWords}${ext.hcWords})`
          : "";
    const srcMap: Record<string, string> = { human: ext.hcHumanEdit, bot: "Bot", external: ext.hcGhost };
    const srcLabel = snap.lastChangeSource ? ` · ${srcMap[snap.lastChangeSource] || snap.lastChangeSource}` : "";
    this.hoverCardEl.createDiv({
      cls: "t1p-hc-row",
      text: `${snap.words} ${ext.hcWords} · ${snap.lines} ${"L"}${deltaStr}${srcLabel}`,
    });

    const parts: string[] = [`${ext.hcLinks} ${snap.outLinks}↗/${snap.inLinks}↙`];
    if (snap.tasksTotal > 0) {
      parts.push(
        `${ext.hcTasks} ${snap.tasksDone}/${snap.tasksTotal}${snap.tasksOverdue > 0 ? ` (${ext.hcOverdue} ${snap.tasksOverdue})` : ""}`
      );
    }
    if (snap.frontmatterStatus) parts.push(`${"Status"}:${snap.frontmatterStatus}`);
    if (snap.isStale) parts.push(ext.hcStale);
    else if (snap.isEmptyStub) parts.push(ext.hcEmpty);
    this.hoverCardEl.createDiv({ cls: "t1p-hc-row", text: parts.join(" · ") });

    const recentRelays = this.manager.getRecentRelaysForNode(snap.path);
    if (recentRelays.length > 0) {
      const rel = recentRelays[0];
      const relRow = this.hoverCardEl.createDiv({ cls: "t1p-hc-relay-row" });
      relRow.createSpan({ cls: "t1p-hc-relay-badge", text: Fw2.relayBadge });
      relRow.createSpan({
        cls: "t1p-hc-relay-text",
        text: rel.direction === "bot-to-codex" ? Fw2.relayBotToCodex(rel.botName) : Fw2.relayCodexToBot(rel.botName),
      });
    }

    const r3 = this.hoverCardEl.createDiv({ cls: "t1p-hc-foot" });
    r3.createSpan({
      cls: "t1p-hc-meta",
      text: `${"R"} ${snap.readCount} · ${"W"} ${snap.writeCount}${snap.errorCount > 0 ? ` · ${"E"} ${snap.errorCount}` : ""}`,
    });

    const missingForNode = this.manager
      .getMissingLinkCandidates()
      .find((c) => c.fromPath === snap.path);
    const F = getFeatureStrings(this.getLang());
    const actBar = this.hoverCardEl.createDiv({ cls: "t1p-hover-actions" });
    if (snap.firstIssueLine > 0) {
      const jumpBtn = actBar.createEl("button", {
        cls: "t1p-hover-action-btn",
        text: `${ext.hcJumpIssue} L${snap.firstIssueLine}`,
        attr: { type: "button" },
      });
      jumpBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.manager.openNoteByPath(snap.path, snap.firstIssueLine);
      });
    }
    if (missingForNode && !snap.isProtected) {
      const fixBtn = actBar.createEl("button", {
        cls: "t1p-hover-action-btn",
        text: `${ext.hcQuickLink} [[${missingForNode.toPath.split("/").pop()?.replace(/\.md$/i, "") || ""}]]`,
        attr: { type: "button" },
      });
      fixBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        void this.manager.appendMissingLink(missingForNode.fromPath, missingForNode.toPath);
        this.hideHoverCard();
      });
    }
    const dispatchBtn = actBar.createEl("button", {
      cls: "t1p-hover-action-btn is-primary",
      text: F.hcBtnDispatch,
      attr: { type: "button" },
    });
    dispatchBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.openDispatchBotPickerMenu(snap.path, e);
    });
    const summonBtn = actBar.createEl("button", {
      cls: "t1p-hover-action-btn is-primary",
      text: F.hcBtnSummon,
      attr: { type: "button" },
    });
    summonBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.summonEyeballToNode(snap.path);
      this.hideHoverCard();
    });
    const traceBtn = actBar.createEl("button", {
      cls: "t1p-hover-action-btn is-secondary",
      text: F.hcBtnTrace,
      attr: { type: "button" },
    });
    traceBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const entries = this.manager.getNodeTouchHistory(snap.path);
      const total = this.manager.getNodeTotalTouchCount(snap.path);
      this.dock.showNodeTracePopover(snap.path, total, entries, mx, my);
      this.hideHoverCard();
    });
    const openBtn = actBar.createEl("button", {
      cls: "t1p-hover-action-btn is-secondary",
      text: F.hcBtnOpen,
      attr: { type: "button" },
    });
    openBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.manager.openNoteByPath(snap.path);
      this.hideHoverCard();
    });
    if (snap.recentActors.length > 0) {
      const dots = r3.createDiv({ cls: "t1p-hc-actors" });
      for (const a of snap.recentActors.slice(0, 4)) {
        const d = dots.createSpan({ cls: "t1p-hc-dot" });
        d.style.backgroundColor = a.color;
        d.setAttribute("title", `${a.botName} (${a.action})`);
      }
    }

    const hostW = this.hostEl.clientWidth || 800;
    const hostH = this.hostEl.clientHeight || 600;
    const cardW = 248;
    const cardH = 104;
    const left = mx + 18 + cardW > hostW - 16 ? Math.max(12, mx - cardW - 16) : mx + 18;
    const top = my + 12 + cardH > hostH - 16 ? Math.max(12, my - cardH - 12) : my + 12;
    this.hoverCardEl.style.left = `${Math.round(left)}px`;
    this.hoverCardEl.style.top = `${Math.round(top)}px`;
    this.hoverCardEl.addClass("is-visible");
  }

  private showTentacleHoverCard(
    tent: { nodeId: string; label: string; mode: string; dashed: boolean },
    mx: number,
    my: number
  ): void {
    this.hoverNodeId = `__codex_tentacle__:${tent.nodeId}`;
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
    this.hoverCardEl.style.top = `${Math.round(Math.max(12, Math.min(hostH - 96, my - 10)))}px`;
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
    const closeBtn = head.createEl("button", { cls: "t1p-ip-close", text: "×", attr: { type: "button" } });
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
        const nameBtn = row.createEl("button", {
          cls: "t1p-ip-link",
          text: it.label,
          attr: { type: "button", title: it.path },
        });
        nameBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.manager.openNoteByPath(it.path);
        });
        const flyBtn = row.createEl("button", {
          cls: "t1p-ip-mini",
          text: getFeatureStrings(this.getLang()).btnLocate,
          attr: { type: "button" },
        });
        flyBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.panToNote(it.path);
        });
      }
    }

    const actions = this.botLedgerEl.createDiv({ cls: "t1p-ip-actions" });
    const copyCtxBtn = actions.createEl("button", {
      cls: "t1p-ip-btn",
      text: getFeatureStrings(this.getLang()).btnCopyAudit,
      attr: { type: "button" },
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

    const unfocusBtn = actions.createEl("button", {
      cls: "t1p-ip-btn",
      text: getFeatureStrings(this.getLang()).btnClearSolo,
      attr: { type: "button" },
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

  private showJellyfishInspectPopover(mx: number, my: number): void {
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
    const closeBtn = head.createEl("button", { cls: "t1p-ip-close", text: "×", attr: { type: "button" } });
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.jellyPopEl.addClass("is-hidden");
    });

    // Two clean tabs: Live Scene vs Plan/Actual Reconciliation & Risk Guard
    const tabs = this.jellyPopEl.createDiv({ cls: "t1p-ip-tabs" });
    const tabLive = tabs.createEl("button", {
      cls: `t1p-ip-tab ${this.jellyPopTab === "live" ? "is-active" : ""}`,
      text: getFeatureStrings(this.getLang()).tabLiveSite,
      attr: { type: "button" },
    });
    const tabRec = tabs.createEl("button", {
      cls: `t1p-ip-tab ${this.jellyPopTab === "reconcile" ? "is-active" : ""}`,
      text: `${getFeatureStrings(this.getLang()).tabReconcile}${diff.collisions.length > 0 ? ` (${diff.collisions.length}⚠)` : ""}`,
      attr: { type: "button" },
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
        const cpErr = alertBox.createEl("button", {
          cls: "t1p-ip-mini",
          text: getFeatureStrings(this.getLang()).btnCopyDebug,
          attr: { type: "button" },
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
          const btn = row.createEl("button", {
            cls: "t1p-ip-link",
            text: t.label,
            attr: { type: "button", title: t.nodeId },
          });
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            this.manager.openNoteByPath(t.nodeId);
          });
          const fly = row.createEl("button", {
            cls: "t1p-ip-mini",
            text: getFeatureStrings(this.getLang()).btnLocate,
            attr: { type: "button" },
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
          const btn = row.createEl("button", {
            cls: "t1p-ip-link",
            text: basenameOf(r.path),
            attr: { type: "button", title: r.path },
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
    const replayBtn = actions.createEl("button", {
      cls: "t1p-ip-btn is-primary",
      text: getFeatureStrings(this.getLang()).btnReplay5sCount(snap.history.length),
      attr: { type: "button" },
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

    const reportBtn = actions.createEl("button", {
      cls: "t1p-ip-btn",
      text: getFeatureStrings(this.getLang()).btnGenBattleReport,
      attr: { type: "button" },
    });
    reportBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.jellyPopEl.addClass("is-hidden");
      void this.manager.generateRoundBattleReport(snap);
    });

    const hostW = this.hostEl.clientWidth || 900;
    const hostH = this.hostEl.clientHeight || 600;
    const left = Math.max(12, Math.min(hostW - 310, mx + 18));
    const top = Math.max(12, Math.min(hostH - 290, my - 24));
    this.jellyPopEl.style.left = `${Math.round(left)}px`;
    this.jellyPopEl.style.top = `${Math.round(top)}px`;
    this.jellyPopEl.removeClass("is-hidden");
  }

  private syncCodexReplayBar(): void {
    const active = this.codexJellyfish.isReplaying();
    this.codexReplayBarEl.toggleClass("is-hidden", !active);
    if (!active) return;
    const prog = Math.round(this.codexJellyfish.getReplayProgress() * 100);
    this.codexReplaySliderEl.value = String(prog);
    this.codexReplayPauseBtn.setText(this.codexJellyfish.isReplayPaused() ? "▶" : "⏸");
    this.codexReplayLabelEl.setText(getFeatureStrings(this.getLang()).replayBarLabel(prog));
  }

  private handleHostPointerDown(e: PointerEvent): void {
    if (this.destroyed || e.button !== 0 || this.lastCoords.size === 0) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest(".t1p-dock, .t1p-popover, .t1p-orb-wrap, .t1p-hover-card, .t1p-codex-replay-bar")) {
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
    this.wakeLoop();
  }

  private handleHostPointerUp(_e: PointerEvent): void {
    this.manualPanStartPt = null;
    if (!this.dragNodeId) return;
    const nodeId = this.dragNodeId;
    const botId = this.dragDropBotId;
    const droppedOnEyeball = this.dragDropEyeball;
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
    }
  }
  private getLang(): LangCode {
    return (this.manager.getSettings().language as LangCode) || "zh";
  }

  private async switchLanguageLive(lang: LangCode): Promise<void> {
    const settings = this.manager.getSettings();
    settings.language = lang;
    await this.manager.saveSettings();
    this.syncDomState();
    if (this.repairModeOpen) {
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
    if (!this.repairUndoSnap) {
      this.repairUndoSnap = await loadUndoSnapshotFromPluginDir(this.manager.getApp());
    }
    await this.runRepairScan(true);
  }

  private async runRepairScan(triggerJellySweep = false): Promise<void> {
    const lang = this.getLang();
    const F = getFeatureStrings(lang);
    this.repairScanning = true;
    this.dock.setRepairPhase("scan");
    this.renderRepairPanel();
    const settings = this.manager.getSettings();
    const report = await scanVaultForRepair(this.manager.getApp(), settings.protectedPaths || [], lang);
    this.repairReport = report;
    this.repairScanning = false;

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
    this.renderRepairPanel();
    this.wakeLoop();
  }

  private async handleRunAutoFix(): Promise<void> {
    if (!this.repairReport) return;
    const lang = this.getLang();
    const F = getFeatureStrings(lang);
    const beforeTotal = this.repairReport.counts.total;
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
    const now = performance.now();
    for (const fp of res.fixedPaths) {
      this.healedFlashes.set(fp, now);
    }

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
    const res = await applyYellowCandidate(
      this.manager.getApp(),
      issue,
      cand,
      settings.protectedPaths || [],
      this.repairUndoSnap
    );
    if (!res.ok) return;
    this.repairUndoSnap = res.undoSnapshot;
    this.healedFlashes.set(issue.path, performance.now());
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
    this.repairLastSummary = F.yellowFixResult(issue.title, before, afterReport.counts.total);
    this.renderRepairPanel();
    this.wakeLoop();
  }

  private async handleUndoRepair(): Promise<void> {
    const F = getFeatureStrings(this.getLang());
    const restored = await undoLastRepair(this.manager.getApp(), this.repairUndoSnap, this.manager.getSettings().protectedPaths || []);
    this.repairUndoSnap = null;
    if (restored > 0) {
      this.repairLastSummary = F.undoResult(restored);
      await this.runRepairScan(false);
    } else {
      this.repairLastSummary = F.undoEmpty;
      this.renderRepairPanel();
    }
  }

  private renderRepairOverlayRings(
    ctx: CanvasRenderingContext2D,
    coords: Map<string, { x: number; y: number }>,
    perfNow: number,
    isDark: boolean
  ): boolean {
    let drew = false;
    ctx.save();

    // 1. 3-Color Lesion Perspective Rings while Repair Mode is open
    if (this.repairModeOpen && this.repairReport && this.repairReport.nodeSeverity.size > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(perfNow * 0.0055);
      for (const [path, tier] of this.repairReport.nodeSeverity.entries()) {
        const pt = coords.get(path);
        if (!pt) continue;
        drew = true;
        const col =
          tier === "blocked"
            ? isDark ? "#F87171" : "#DC2626"
            : tier === "confirm"
              ? isDark ? "#FBBF24" : "#D97706"
              : isDark ? "#22D3EE" : "#0284C7";
        const r = tier === "blocked" ? 13 + pulse * 4 : tier === "confirm" ? 11 + pulse * 2.5 : 9.5 + pulse * 1.5;
        ctx.globalAlpha = tier === "blocked" ? 0.85 : 0.72;
        ctx.strokeStyle = col;
        ctx.lineWidth = tier === "blocked" ? 2.4 : 1.8;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        ctx.stroke();

        if (tier === "blocked") {
          ctx.globalAlpha = 0.22;
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r * 0.85, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 2. Emerald Healing Ripples on freshly repaired nodes (2.2s fade)
    for (const [path, startAt] of Array.from(this.healedFlashes.entries())) {
      const elapsed = perfNow - startAt;
      if (elapsed > 2200) {
        this.healedFlashes.delete(path);
        continue;
      }
      const pt = coords.get(path);
      if (!pt) continue;
      drew = true;
      const u = elapsed / 2200;
      const r = 10 + u * 28;
      ctx.globalAlpha = (1 - u) * 0.9;
      ctx.strokeStyle = isDark ? "#34D399" : "#059669";
      ctx.lineWidth = 2.6 * (1 - u * 0.5);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
    return drew;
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
    const langSel = headRight.createEl("select", { cls: "t1p-rp-lang-select", attr: { title: F.orbLangTitle } });
    for (const item of SUPPORTED_LANGS) {
      const opt = langSel.createEl("option", { value: item.code, text: `🌐 ${item.shortLabel}` });
      if (item.code === lang) opt.selected = true;
    }
    langSel.addEventListener("change", (e) => {
      e.stopPropagation();
      void this.switchLanguageLive(langSel.value as LangCode);
    });

    const closeBtn = headRight.createEl("button", { cls: "t1p-ip-close", text: "×", attr: { type: "button" } });
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.repairModeOpen = false;
      this.dock.setRepairPhase("idle");
      this.repairPanelEl.addClass("is-hidden");
      this.syncDomState();
      this.wakeLoop();
    });

    if (this.repairScanning || !this.repairReport) {
      el.createDiv({ cls: "t1p-ip-empty", text: F.repairScanning });
      return;
    }

    const r = this.repairReport;
    el.createDiv({
      cls: "t1p-rp-stats",
      text: F.repairStats(r.totalNotes, r.counts.auto, r.counts.confirm, r.counts.blocked),
    });

    if (this.repairLastSummary) {
      el.createDiv({ cls: "t1p-ip-ok", text: this.repairLastSummary });
    }

    const actRow = el.createDiv({ cls: "t1p-ip-actions t1p-rp-actions" });
    const autoBtn = actRow.createEl("button", {
      cls: `t1p-ip-btn ${r.counts.auto > 0 ? "is-primary" : ""}`,
      text: r.counts.auto > 0 ? F.btnFixAuto(r.counts.auto) : F.btnAutoZero,
      attr: { type: "button" },
    });
    autoBtn.disabled = r.counts.auto === 0;
    autoBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      void this.handleRunAutoFix();
    });

    const rescanBtn = actRow.createEl("button", {
      cls: "t1p-ip-btn",
      text: F.btnRescan,
      attr: { type: "button" },
    });
    rescanBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      void this.runRepairScan(true);
    });

    if (this.repairUndoSnap && this.repairUndoSnap.entries.length > 0) {
      const rt = getRuntimeStrings(this.manager.getSettings().language);
      const undoLabel =
        this.repairUndoRounds > 1
          ? `${F.btnUndo(this.repairUndoSnap.entries.length)} (${rt.undoStackBadge(this.repairUndoRounds)})`
          : F.btnUndo(this.repairUndoSnap.entries.length);
      const undoBtn = actRow.createEl("button", {
        cls: "t1p-ip-btn",
        text: undoLabel,
        attr: { type: "button" },
      });
      undoBtn.addEventListener("click", (e) => {
        e.stopPropagation();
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
      const tb = tabs.createEl("button", {
        cls: `t1p-ip-tab ${this.repairFilter === td.key ? "is-active" : ""}`,
        text: td.label,
        attr: { type: "button" },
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

      const locBtn = top.createEl("button", {
        cls: "t1p-ip-link",
        text: it.title,
        attr: { type: "button", title: it.path },
      });
      locBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.panToNote(it.path);
      });

      const openBtn = top.createEl("button", { cls: "t1p-ip-mini", text: F.btnOpen, attr: { type: "button" } });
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
          const cb = foot.createEl("button", {
            cls: "t1p-rp-cand-btn",
            text: `✓ ${cand.label}`,
            attr: { type: "button" },
          });
          cb.addEventListener("click", (e) => {
            e.stopPropagation();
            void this.handleApplyYellowCandidate(it, cand);
          });
        }
      }
      if (it.tier !== "auto") {
        const copyBtn = foot.createEl("button", {
          cls: "t1p-ip-mini",
          text: F.btnCopyToBot,
          attr: { type: "button" },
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

  public getActiveSessions(): Map<string, BotSession> {
    return this.store.getActiveSessions();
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
    const md = this.telemetry.generateDailyWarReport();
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
    const md = this.telemetry.generateDailyWarReport();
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
    const indexPath = folder ? `${folder}/${rt.reportIndexFile}` : rt.reportIndexFile;
    if (!isPathProtected(indexPath, protectedPaths)) {
      try {
        const entryLine = `- [[${stem}]]`;
        const existingIdx = this.app.vault.getAbstractFileByPath(indexPath);
        if (existingIdx instanceof TFile) {
          const cur = await this.app.vault.read(existingIdx);
          if (!cur.includes(entryLine)) {
            const sepNl = cur.endsWith("\n") ? "" : "\n";
            await this.app.vault.modify(existingIdx, `${cur}${sepNl}${entryLine}\n`);
          }
        } else {
          await this.app.vault.create(indexPath, `---\ntype: agent-pulse-report-index\n---\n\n# Agent Pulse Reports\n\n${entryLine}\n`);
        }
      } catch {
        // Non-fatal index append
      }
    }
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
    if (fromReplay || event.is_test) return;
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

  public handleCodexSignal(signal: CodexJellyfishSignal): void {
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
    this.clearUnifiedReplayTimers();
    this.physicalFeedback.clear();
    window.removeEventListener("keydown", this.keydownHandler);
    if (this.sweepTimer !== null) {
      window.clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    this.telemetry.destroy();
    this.store.destroy();
    this.destroyAllOverlays();
  }
}
