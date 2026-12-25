import { App, Notice, TFile, WorkspaceLeaf } from "obsidian";
import { getExtStrings, getStrings } from "./i18n";
import { BeamRenderer } from "./beamRenderer";
import { DockPanel, HealthInfo } from "./dockPanel";
import {
  GraphPhysicsOptions,
  NativeGraphRendererLike,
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
  private hoverCardEl: HTMLDivElement;
  private hoverTimer: number | null = null;
  private hoverNodeId: string | null = null;
  private lastCoords: Map<string, ScreenPoint> = new Map();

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
      onFitTribes: () => this.fitGraphToViewport(true),
      onApplyPreset: (preset) => this.manager.applyPreset(preset),
      onToggleTest: () => this.manager.triggerTestPulse(),
      onToggleFreeze: () => this.manager.toggleFreeze(),
      onReplay: (taskId) => this.manager.replayRecentActivity(taskId),
      onReconnect: () => this.manager.reconnectServer(),
      onToggleOverlayFlag: (flag) => void this.manager.toggleOverlayFlag(flag),
      onToggleSoloBot: (botId) => this.manager.toggleFocusBot(botId),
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
    this.hostClickHandler = (e: MouseEvent) => this.handleHostClick(e);
    this.hostMoveHandler = (e: MouseEvent) => this.handleHostMouseMove(e);
    this.hostLeaveHandler = () => this.hideHoverCard();
    this.hostEl.addEventListener("click", this.hostClickHandler);
    this.hostEl.addEventListener("mousemove", this.hostMoveHandler);
    this.hostEl.addEventListener("mouseleave", this.hostLeaveHandler);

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
  }

  private handleHostClick(e: MouseEvent): void {
    const target = e.target as HTMLElement | null;
    if (target && (target.closest(".t1p-dock") || target.closest(".t1p-popover") || target.closest(".t1p-bottom"))) {
      return;
    }

    this.dock.closePopovers();
    const rect = this.hostEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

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

  private readGraphScale(): number {
    try {
      const renderer = (this.leaf.view as unknown as { renderer?: { scale?: number } })?.renderer;
      if (renderer && typeof renderer.scale === "number" && Number.isFinite(renderer.scale)) {
        return renderer.scale;
      }
    } catch {
      // ignore
    }
    return 1;
  }

  private renderFrame(perfNow: number): boolean {
    if (!this.ctx) return false;
    this.resizeCanvas();

    const frozen = this.manager.isFrozen();
    if (frozen) {
      if (this.frozenPerfNow === null) this.frozenPerfNow = perfNow;
    } else {
      this.frozenPerfNow = null;
    }
    const effPerf = this.frozenPerfNow ?? perfNow;

    const { coords, count, tier } = readNativeNodeCoords(this.leaf, this.hostEl);
    this.lastCoords = coords;
    this.lastNativeNodeCount = count;
    this.lastCoordTier = tier;

    const settings = this.manager.getSettings();
    const isDarkTheme = document.body.classList.contains("theme-dark");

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

    const activeLinkedIds = this.renderer.getActiveLinkedNodeIds(
      this.manager.getSpotlightBotId()
    );
    this.nodesDimmed = applyNativeNodeDimming(this.leaf, activeLinkedIds, this.nodesDimmed);

    const hasStaticOverlay =
      Boolean(settings.showHeatmap) ||
      Boolean(settings.showOrphans) ||
      Boolean(settings.showMissingLinks) ||
      Boolean(settings.showHealthAudit) ||
      Boolean(this.manager.getHumanFocusPath());
    return hasMotion || hasStaticOverlay;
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
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.hideHoverCard();
    this.hostEl.removeEventListener("click", this.hostClickHandler);
    this.hostEl.removeEventListener("mousemove", this.hostMoveHandler);
    this.hostEl.removeEventListener("mouseleave", this.hostLeaveHandler);
    this.hostEl.removeClass("t1p-graph-host");
    this.hostEl.removeClass("t1p-soft-links");
    this.hostEl.removeClass("t1p-links-busy");
    this.renderer.clearAll();
    this.dock.destroy();
    this.hoverCardEl.remove();
    this.veilCanvasEl.remove();
    this.canvasEl.remove();
  }

  private handleHostMouseMove(e: MouseEvent): void {
    if (this.destroyed || this.lastCoords.size === 0) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest(".t1p-dock, .t1p-orb-wrap, .t1p-hover-card")) {
      this.hideHoverCard();
      return;
    }
    const rect = this.hostEl.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    let hitId: string | null = null;
    let bestDist = 17;
    for (const [nodeId, pt] of this.lastCoords.entries()) {
      const d = Math.hypot(pt.x - mx, pt.y - my);
      if (d < bestDist) {
        bestDist = d;
        hitId = nodeId;
      }
    }

    if (!hitId) {
      this.hideHoverCard();
      return;
    }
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
    if (this.hoverTimer !== null) {
      window.clearTimeout(this.hoverTimer);
      this.hoverTimer = null;
    }
    this.hoverNodeId = null;
    if (this.hoverCardEl) {
      this.hoverCardEl.removeClass("is-visible");
    }
  }

  private showHoverCard(nodeId: string, mx: number, my: number): void {
    const snap = this.manager.getNodeTelemetry(nodeId);
    if (!snap) return;

    this.hoverCardEl.empty();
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

    const r3 = this.hoverCardEl.createDiv({ cls: "t1p-hc-foot" });
    r3.createSpan({
      cls: "t1p-hc-meta",
      text: `${"R"} ${snap.readCount} · ${"W"} ${snap.writeCount}${snap.errorCount > 0 ? ` · ${"E"} ${snap.errorCount}` : ""}`,
    });

    const missingForNode = this.manager
      .getMissingLinkCandidates()
      .find((c) => c.fromPath === snap.path);
    if (snap.firstIssueLine > 0 || missingForNode) {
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
    }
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
}

export class NativeGraphOverlayManager {
  private app: App;
  private cb: OverlayManagerCallbacks;
  private store: SessionStore;
  private telemetry: NodeTelemetryStore;
  private overlays = new Map<WorkspaceLeaf, GraphLeafOverlay>();

  private focusedBotId: string | null = null;
  private hoveredBotId: string | null = null;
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

  public stopReplay(): void {
    this.replayPaused = false;
    this.frozen = false;
    this.store.stopReplay();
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
    const md = this.telemetry.generateDailyWarReport();
    const ext = getExtStrings(this.cb.getSettings().language);
    const d = new Date();
    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const filePath = `BigBBoy-War-Report-${dateStr}.md`;
    const existing = this.app.vault.getAbstractFileByPath(filePath);
    if (existing instanceof TFile) {
      await this.app.vault.modify(existing, md);
    } else {
      await this.app.vault.create(filePath, md);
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
    for (const resolved of uniquePaths) {
      this.telemetry.recordBotEvent(resolved, botId, botName, color, action, uniquePaths.length);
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

  public clearTestBucketAndVisuals(): void {
    this.unfreeze();
    this.store.clearTestBucket();
    for (const ov of this.overlays.values()) ov.clearTestVisuals();
    this.broadcastDomSync();
  }

  public replayRecentActivity(taskId?: string): void {
    this.store.replayRecentActivity(taskId);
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
