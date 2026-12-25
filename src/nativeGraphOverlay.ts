import { App, TFile, WorkspaceLeaf } from "obsidian";
import { BeamRenderer } from "./beamRenderer";
import { DockPanel, HealthInfo } from "./dockPanel";
import {
  GraphPhysicsOptions,
  NativeGraphRendererLike,
  ScreenPoint,
  applyTribalPackingAndFit,
  panToNode,
  readNativeNodeCoords,
  syncLiveEnginePhysics,
} from "./graphLayout";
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
  private lastFitW = 0;
  private lastFitH = 0;
  private frozenPerfNow: number | null = null;

  private hostClickHandler: (e: MouseEvent) => void;

  constructor(leaf: WorkspaceLeaf, manager: NativeGraphOverlayManager) {
    this.leaf = leaf;
    this.manager = manager;
    this.hostEl = leaf.view.containerEl.querySelector<HTMLElement>(".view-content") || leaf.view.containerEl;
    this.hostEl.addClass("t1p-graph-host");
    this.applySoftLinksClass();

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
      isFrozen: () => this.manager.isFrozen(),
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
    });

    this.hostClickHandler = (e: MouseEvent) => this.handleHostClick(e);
    this.hostEl.addEventListener("click", this.hostClickHandler);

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
      getOneHopNeighbors: (p) => this.manager.getOneHopNeighbors(p),
    });

    const hasStaticOverlay =
      Boolean(settings.showHeatmap) ||
      Boolean(settings.showOrphans) ||
      Boolean(settings.showMissingLinks);
    return hasMotion || hasStaticOverlay;
  }

  public destroy(): void {
    this.destroyed = true;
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
    this.hostEl.removeEventListener("click", this.hostClickHandler);
    this.hostEl.removeClass("t1p-graph-host");
    this.hostEl.removeClass("t1p-soft-links");
    this.hostEl.removeClass("t1p-links-busy");
    this.renderer.clearAll();
    this.dock.destroy();
    this.canvasEl.remove();
  }
}

export class NativeGraphOverlayManager {
  private app: App;
  private cb: OverlayManagerCallbacks;
  private store: SessionStore;
  private overlays = new Map<WorkspaceLeaf, GraphLeafOverlay>();

  private focusedBotId: string | null = null;
  private hoveredBotId: string | null = null;
  private frozen = false;
  private sweepTimer: number | null = null;

  constructor(app: App, cb: OverlayManagerCallbacks) {
    this.app = app;
    this.cb = cb;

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
    flag: "showHeatmap" | "showOrphans" | "showMissingLinks"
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

  public openNoteByPath(rawPath: string): void {
    const path = this.store.resolveVaultPath(rawPath);
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) {
      void this.app.workspace.getLeaf(false).openFile(file);
    }
  }

  public async syncAgents(incoming: AgentProfile[], replace: boolean): Promise<void> {
    await this.store.syncAgents(incoming, replace);
  }

  public handleEvent(event: ConstellationEvent, fromReplay = false): void {
    this.store.handleEvent(event, fromReplay);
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
    if (this.sweepTimer !== null) {
      window.clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    this.store.destroy();
    this.destroyAllOverlays();
  }
}
