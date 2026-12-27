import { Menu, setIcon } from "obsidian";
import {
  getExtStrings,
  getFeatureStrings,
  getRuntimeStrings,
  getStrings,
  I18nStrings,
  LangCode,
  resolveLang,
  SUPPORTED_LANGS,
} from "./i18n";
import {
  ActivityRecord,
  AgentActivityState,
  AgentProfile,
  BotSession,
  ConstellationSettings,
  DockMode,
  GraphLayoutPreset,
  MissingLinkCandidate,
  NodeTouchEntry,
  basenameOf,
  extractFallbackGlyph,
} from "./types";
import { patrolPhrase, resolveCapsuleWorkLine } from "./capsuleWork";

export interface HealthInfo {
  listening: boolean;
  port: number;
  error: string;
  lastPacketAt: number;
  jsonlEnabled: boolean;
  jsonlPath: string;
  realActive: number;
  testActive: number;
  stalledCount: number;
}

export interface DockPanelCallbacks {
  getVersion: () => string;
  getSettings: () => ConstellationSettings;
  getAgents: () => AgentProfile[];
  getActiveSessions: () => Map<string, BotSession>;
  getActivityTrail: () => ActivityRecord[];
  getFocusedBotId: () => string | null;
  getHealthInfo: () => HealthInfo;
  isTestLoopRunning: () => boolean;
  isReplaying: () => boolean;
  getReplayProgress: () => number;
  isPresentationMode: () => boolean;
  isFrozen: () => boolean;
  onTogglePresentationMode: () => void;
  onFitTribes: () => void;
  onApplyPreset: (preset: GraphLayoutPreset | "restore") => void;
  onToggleTest: () => void;
  onToggleFreeze: () => void;
  onReplay: (taskId?: string) => void;
  onReconnect: () => void;
  onToggleOverlayFlag: (flag: "showHeatmap" | "showOrphans" | "showMissingLinks" | "showHealthAudit") => void;
  onToggleSoloBot: (botId: string) => void;
  onHoverBot: (botId: string | null) => void;
  onFlyToNote: (nodePath: string) => void;
  onOpenNote: (nodePath: string) => void;
  onPersistDockMode: (mode: DockMode) => void;
  onDockModeChanged: () => void;
  onDismissLegend?: () => void;
  onToggleAuditSubFlag?: (sub: "auditShowOrphans" | "auditShowMissingLinks" | "auditShowBrokenStale" | "auditShowConflicts" | "auditShowBloated") => void;
  onToggleFollowBot?: (botId: string) => void;
  onToggleMuteBot?: (botId: string) => void;
  isBotMuted?: (botId: string) => boolean;
  onCopyDailyReport?: () => void;
  onSaveDailyReport?: () => void;
  isReplayPaused?: () => boolean;
  onReplayTogglePause?: () => void;
  onReplaySeek?: (fraction: number) => void;
  onReplayStop?: () => void;
  onSetDockSide?: (side: "left" | "right") => void;
  onToggleRepair?: () => void;
  isRepairModeOpen?: () => boolean;
  onToggleIdlePatrol?: () => void;
  onToggleNodeHealthMarkers?: () => void;
  onSelectLanguage?: (lang: LangCode) => void;
}

type OrbAction = "test" | "mode" | "healthCenter" | "lang" | "more" | "trail" | "heat" | "audit" | "repair" | "replay" | "zen" | "report" | "patrol" | "healthMarkers";

interface OrbControlDom {
  el: HTMLElement;
  iconEl: HTMLElement;
  labelEl: HTMLElement;
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function formatElapsed(startedAt: number, now: number): string {
  const sec = Math.max(0, Math.floor((now - startedAt) / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m${s < 10 ? "0" : ""}${s}s`;
}

export class DockPanel {
  private patrolByBot = new Map<string, number>();

  /** Idle auto-patrol: map of patrolling bot id -> patrol phrase index (empty clears). */
  public setPatrolBots(next: Map<string, number>): void {
    let same = next.size === this.patrolByBot.size;
    if (same) {
      for (const [k, v] of next) {
        if (this.patrolByBot.get(k) !== v) {
          same = false;
          break;
        }
      }
    }
    if (same) return;
    this.patrolByBot = new Map(next);
    this.syncDomState();
  }

  private hostEl: HTMLElement;
  private cb: DockPanelCallbacks;

  public dockEl: HTMLElement;
  public bottomEl: HTMLElement;
  private healthPopoverEl: HTMLElement;
  private missingLinkPopoverEl: HTMLElement;
  private trailPopoverEl: HTMLElement;
  private trailContainerEl: HTMLElement;
  private nodeTracePopoverEl: HTMLElement;
  private soloPillEl: HTMLElement;
  private lastActivityOrHoverAt = Date.now();
  private dockHovered = false;

  // Frosted liquid-glass control orb + left/right expanding control panel
  private orbStageEl: HTMLElement;
  private orbCoreEl: HTMLElement;
  private orbCountEl: HTMLElement;
  private orbStatusDotEl: HTMLElement;
  private orbPanelEl: HTMLElement;
  private panelOpen = false;
  private langPopoverEl: HTMLElement | null = null;
  private langPopoverOpen = false;
  private morePopoverEl: HTMLElement;
  private morePopoverOpen = false;
  private portalRootEl: HTMLElement;
  private popoverCleanup: (() => void) | null = null;
  private popoverAnchor: HTMLElement | null = null;
  private repairPhase: "idle" | "scan" | "heal" | "blocked" = "idle";
  private repairHighlightBots = new Set<string>();
  private controls = new Map<OrbAction, OrbControlDom>();
  private lastTestIconState: boolean | null = null;

  private cardsContainerEl: HTMLElement;
  private bottomTabsEl: HTMLElement;
  private stageBadgeEl: HTMLElement;
  private bottomDetailEl: HTMLElement;
  private stageInputWrapEl: HTMLElement;
  private stageInputLblEl: HTMLElement;
  private stageInputEl: HTMLElement;
  private stageProcessLblEl: HTMLElement;
  private stageProcessEl: HTMLElement;
  private stageOutputWrapEl: HTMLElement;
  private stageOutputLblEl: HTMLElement;
  private stageOutputEl: HTMLElement;

  private cardEls = new Map<string, HTMLElement>();
  private anchorEls = new Map<string, HTMLElement>();
  private handoffAnchorEls = new Map<string, HTMLElement>();
  private badgeEls = new Map<string, HTMLElement>();
  private elapsedEls = new Map<string, HTMLElement>();
  private flipTimers = new Map<string, number>();

  private dockMode: DockMode = "mini";
  private trailOpen = false;
  private lastRosterSignature = "";
  private lastTrailSignature: string | null = null;
  private legendEl: HTMLElement | null = null;
  private replayBarEl: HTMLElement | null = null;
  private replayPauseBtn: HTMLElement | null = null;
  private replaySliderEl: HTMLInputElement | null = null;
  private replayTimeEl: HTMLElement | null = null;
  private replayWaveBars: HTMLElement[] = [];
  private replayTabDemoBtn: HTMLElement | null = null;
  private replayTabSetupBtn: HTMLElement | null = null;
  private replayTabLangBtn: HTMLElement | null = null;
  private prevActiveBotIds = new Set<string>();
  private lastCardOrderKey = "";
  private lastRankAt = 0;
  private rankFlushTimer: number | null = null;
  private pendingRankIds: string[] | null = null;
  private pendingRankOrderKey = "";
  private currentInputPath = "";
  private currentOutputPath = "";
  private healthOpen = false;
  private activeMissingCandidate: MissingLinkCandidate | null = null;
  private controlsObserver: MutationObserver | null = null;
  private snapGuideEl: HTMLElement | null = null;
  private suppressNextClick = false;
  private cleanupDragListeners: (() => void) | null = null;
  private cleanupOutsideClick: (() => void) | null = null;

  constructor(hostEl: HTMLElement, cb: DockPanelCallbacks) {
    this.hostEl = hostEl;
    this.cb = cb;
    this.dockMode = cb.getSettings().dockMode === "collapsed" ? "mini" : cb.getSettings().dockMode || "mini";

    // Frameless floating column: zero outer box, zero backdrop-filter artifact
    this.dockEl = this.hostEl.createDiv({ cls: "t1p-dock t1p-dock-frameless" });

    // 1. Frosted liquid-glass control orb; panel opens sideways, never downward
    this.orbStageEl = this.dockEl.createDiv({ cls: "t1p-orb-stage" });

    this.orbCoreEl = this.orbStageEl.createEl("div", {
      cls: "t1p-orb-core",
      attr: { role: "button", tabindex: "0", "aria-expanded": "false" },
    });
    this.orbCoreEl.createSpan({ cls: "t1p-orb-glyph" });
    this.orbCountEl = this.orbCoreEl.createSpan({ cls: "t1p-orb-count", text: "0" });
    this.orbStatusDotEl = this.orbCoreEl.createSpan({ cls: "t1p-orb-status-dot" });

    this.orbCoreEl.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
    });
    this.orbCoreEl.addEventListener("mousedown", (e) => {
      e.stopPropagation();
    });
    this.orbCoreEl.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.setPanelOpen(!this.panelOpen);
    });
    this.orbCoreEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        this.setPanelOpen(!this.panelOpen);
      }
    });
    this.orbCoreEl.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggleHealthPopover();
    });

    this.orbPanelEl = this.orbStageEl.createDiv({
      cls: "t1p-orb-panel",
      attr: { role: "toolbar" },
    });
    this.orbPanelEl.addEventListener("click", (e) => {
      e.stopPropagation();
    });
    const orbRowEl = this.orbPanelEl.createDiv({ cls: "t1p-orb-toolbar-row" });
    // 4 primary controls: Demo / View Mode / Health Center (Audit + Repair) / Language
    this.addOrbControl(orbRowEl, "test", "play", "t1p-orb-pill");
    orbRowEl.createSpan({ cls: "t1p-orb-sep" });
    this.addOrbControl(orbRowEl, "mode", "layout-grid", "t1p-orb-pill");
    orbRowEl.createSpan({ cls: "t1p-orb-sep" });
    this.addOrbControl(orbRowEl, "healthCenter", "heart-pulse", "t1p-orb-chip");
    this.addOrbControl(orbRowEl, "lang", "globe", "t1p-orb-chip");
    orbRowEl.createSpan({ cls: "t1p-orb-sep" });
    // 1 collapsible More Views capsule (Trail / Replay / Battle Report / Heat / Zen)
    this.addOrbControl(orbRowEl, "more", "sliders-horizontal", "t1p-orb-chip");

    const onOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        this.panelOpen &&
        target &&
        !this.orbStageEl.contains(target) &&
        !this.orbPanelEl.contains(target)
      ) {
        this.setPanelOpen(false);
      }
    };
    this.hostEl.addEventListener("click", onOutsideClick);
    this.cleanupOutsideClick = () => this.hostEl.removeEventListener("click", onOutsideClick);

    // 2. Frameless Floating Bot Avatars Column
    this.cardsContainerEl = this.dockEl.createDiv({ cls: "t1p-cards t1p-cards-frameless" });
    const wakeHover = () => {
      this.dockHovered = true;
      this.lastActivityOrHoverAt = Date.now();
      this.dockEl.removeClass("is-idle-dim");
    };
    const leaveHover = () => {
      this.dockHovered = false;
      this.lastActivityOrHoverAt = Date.now();
    };
    this.orbStageEl.addEventListener("mouseenter", wakeHover);
    this.orbStageEl.addEventListener("mouseleave", leaveHover);
    this.cardsContainerEl.addEventListener("mouseenter", wakeHover);
    this.cardsContainerEl.addEventListener("mouseleave", () => {
      leaveHover();
      this.cb.onHoverBot(null);
    });

    // Solo Spotlight dismissible pill
    this.soloPillEl = this.hostEl.createDiv({
      cls: "t1p-solo-pill is-hidden",
      attr: { role: "button", tabindex: "0" },
    });
    this.soloPillEl.addEventListener("click", (e) => {
      e.stopPropagation();
      const focused = this.cb.getFocusedBotId();
      if (focused) this.cb.onToggleSoloBot(focused);
    });

    // 3. Unified Inline Trail Drawer (grows downward inside .t1p-orb-panel)
    this.trailPopoverEl = this.orbPanelEl.createDiv({
      cls: "t1p-orb-drawer t1p-trail-popover is-hidden",
    });
    const trailHead = this.trailPopoverEl.createDiv({ cls: "t1p-trail-pop-head" });
    trailHead.createSpan({ cls: "t1p-pop-title", text: this.str().trailPopTitle });
    const reportBtn = trailHead.createDiv({
      cls: "t1p-trail-report-btn",
      text: getExtStrings(this.cb.getSettings().language).ctxReport,
      attr: { role: "button", tabindex: "0" },
    });
    reportBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cb.onCopyDailyReport?.();
    });
    reportBtn.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.cb.onSaveDailyReport?.();
    });
    const trailCloseBtn = trailHead.createEl("div", {
      cls: "t1p-icon-btn",
      attr: { role: "button", tabindex: "0" },
    });
    setIcon(trailCloseBtn, "x");
    trailCloseBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.setTrailOpen(false);
    });
    this.trailContainerEl = this.trailPopoverEl.createDiv({ cls: "t1p-trail" });

    // 4. Unified Inline Health Drawer (grows downward inside .t1p-orb-panel)
    this.healthPopoverEl = this.orbPanelEl.createDiv({
      cls: "t1p-orb-drawer t1p-health-popover is-hidden",
    });

    // 5. Missing-Link Confirmation Popover
    this.missingLinkPopoverEl = this.hostEl.createDiv({
      cls: "t1p-popover t1p-missing-popover is-hidden",
    });

    // 5b. Alt+Click Node Reverse Trace Popover
    this.nodeTracePopoverEl = this.hostEl.createDiv({
      cls: "t1p-popover t1p-node-trace-popover is-hidden",
    });

    // 5c. Body-level portal for the Language and More menus so no parent can clip them
    const doc = this.hostEl.ownerDocument;
    this.portalRootEl = doc.body.createDiv({ cls: "t1p-portal-root" });
    this.morePopoverEl = this.portalRootEl.createDiv({
      cls: "t1p-more-popover is-hidden",
      attr: { role: "menu" },
    });
    this.morePopoverEl.addEventListener("click", (e) => e.stopPropagation());

    // 6. Bottom Flow Strip (100% hidden when idle)
    this.bottomEl = this.hostEl.createDiv({ cls: "t1p-bottom is-idle" });
    this.bottomTabsEl = this.bottomEl.createDiv({ cls: "t1p-bottom-tabs" });
    const head = this.bottomEl.createDiv({ cls: "t1p-bottom-head" });
    this.stageBadgeEl = head.createSpan({ cls: "t1p-stage-badge" });

    this.bottomDetailEl = this.bottomEl.createDiv({ cls: "t1p-bottom-grid" });
    this.stageInputWrapEl = this.bottomDetailEl.createDiv({ cls: "t1p-col" });
    this.stageInputLblEl = this.stageInputWrapEl.createSpan({ cls: "t1p-col-lbl" });
    this.stageInputEl = this.stageInputWrapEl.createEl("div", {
      cls: "t1p-col-val is-link",
      attr: { role: "button", tabindex: "0" },
    });
    this.stageInputEl.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.currentInputPath) this.cb.onOpenNote(this.currentInputPath);
    });

    const procWrap = this.bottomDetailEl.createDiv({ cls: "t1p-col" });
    this.stageProcessLblEl = procWrap.createSpan({ cls: "t1p-col-lbl" });
    this.stageProcessEl = procWrap.createSpan({ cls: "t1p-col-val" });

    this.stageOutputWrapEl = this.bottomDetailEl.createDiv({ cls: "t1p-col" });
    this.stageOutputLblEl = this.stageOutputWrapEl.createSpan({ cls: "t1p-col-lbl" });
    this.stageOutputEl = this.stageOutputWrapEl.createEl("div", {
      cls: "t1p-col-val is-link",
      attr: { role: "button", tabindex: "0" },
    });
    this.stageOutputEl.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.currentOutputPath) this.cb.onOpenNote(this.currentOutputPath);
    });

    // 7. Dismissible bottom-left 4-color micro-legend
    const ext = getExtStrings(this.cb.getSettings().language);
    if (!this.cb.getSettings().hideColorLegend) {
      this.legendEl = this.hostEl.createDiv({
        cls: "t1p-legend",
        attr: { role: "button", tabindex: "0", title: ext.legendText },
      });
      const items: Array<[string, string]> = [
        ["is-read", ext.legendText.split("·")[0]?.trim() || "Read"],
        ["is-write", ext.legendText.split("·")[1]?.trim() || "Write"],
        ["is-think", ext.legendText.split("·")[2]?.trim() || "Check"],
        ["is-alert", ext.legendText.split("·")[3]?.trim() || "Alert"],
      ];
      for (const [dotCls, text] of items) {
        const it = this.legendEl.createSpan({ cls: "t1p-legend-item" });
        it.createSpan({ cls: `t1p-legend-dot ${dotCls}` });
        it.createSpan({ text });
      }
      this.legendEl.createSpan({ cls: "t1p-legend-close", text: "×" });
      this.legendEl.addEventListener("click", (e) => {
        e.stopPropagation();
        this.legendEl?.remove();
        this.legendEl = null;
        this.cb.onDismissLegend?.();
      });
    }

    // 8. Full-Capsule 5x Replay Waveform Bar (matches video aesthetic t_22.0.png)
    const initRt = getRuntimeStrings(this.cb.getSettings().language);
    this.replayBarEl = this.hostEl.createDiv({ cls: "t1p-replay-bar is-hidden" });
    this.replayPauseBtn = this.replayBarEl.createDiv({
      cls: "t1p-replay-btn t1p-replay-play",
      text: ext.replayPause,
      attr: { role: "button", tabindex: "0" },
    });
    this.replayPauseBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cb.onReplayTogglePause?.();
    });
    this.replayBarEl.createSpan({ cls: "t1p-replay-rate", text: "5x" });

    const waveWrap = this.replayBarEl.createDiv({ cls: "t1p-replay-wave-wrap" });
    const waveEl = waveWrap.createDiv({ cls: "t1p-replay-waveform" });
    this.replayWaveBars = [];
    for (let bi = 0; bi < 40; bi++) {
      const bar = waveEl.createSpan({ cls: "t1p-replay-wave-bar" });
      this.replayWaveBars.push(bar);
    }
    this.replaySliderEl = waveWrap.createEl("input", {
      cls: "t1p-replay-slider",
      attr: { type: "range", min: "0", max: "100", value: "0" },
    });
    this.replaySliderEl.addEventListener("input", (e) => {
      e.stopPropagation();
      const val = Number((e.target as HTMLInputElement).value) / 100;
      this.cb.onReplaySeek?.(val);
    });

    this.replayTimeEl = this.replayBarEl.createSpan({ cls: "t1p-replay-time", text: "0%" });
    this.replayBarEl.createSpan({ cls: "t1p-replay-divider" });

    const tabsEl = this.replayBarEl.createDiv({ cls: "t1p-replay-tabs" });
    this.replayTabDemoBtn = tabsEl.createDiv({
      cls: "t1p-replay-tab",
      text: initRt.replayTabDemo,
      attr: { role: "button", tabindex: "0" },
    });
    this.replayTabDemoBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cb.onToggleTest();
    });
    this.replayTabSetupBtn = tabsEl.createDiv({
      cls: "t1p-replay-tab",
      text: initRt.replayTabSetup,
      attr: { role: "button", tabindex: "0" },
    });
    this.replayTabSetupBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleHealthPopover();
    });
    this.replayTabLangBtn = tabsEl.createDiv({
      cls: "t1p-replay-tab",
      text: initRt.replayTabLang,
      attr: { role: "button", tabindex: "0" },
    });
    this.replayTabLangBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleLangPopover(this.replayTabLangBtn || undefined);
    });

    const replayStopBtn = this.replayBarEl.createDiv({
      cls: "t1p-replay-btn t1p-replay-close",
      text: "×",
      attr: { role: "button", tabindex: "0", title: ext.replayClose },
    });
    replayStopBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cb.onReplayStop?.();
    });

    this.snapGuideEl = this.hostEl.createDiv({ cls: "t1p-dock-snap-guide is-hidden" });
    this.attachDockDragSnap();
    this.attachControlsObserver();
    this.applyDockClasses();
    this.syncDomState();
  }

  private attachDockDragSnap(): void {
    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let dragging = false;
    let pendingSide: "left" | "right" = "right";

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.closest("input, textarea, select") || target.closest(".t1p-orb-panel"))) return;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      dragging = false;
      pendingSide = (this.cb.getSettings().dockSide || "right") === "left" ? "left" : "right";
    };

    const onPointerMove = (e: PointerEvent) => {
      if (pointerId === null || e.pointerId !== pointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!dragging) {
        if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.15) return;
        dragging = true;
        this.dockEl.addClass("is-dragging");
        if (this.panelOpen) this.setPanelOpen(false);
        try {
          this.dockEl.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
      e.preventDefault();
      this.dockEl.style.transform = `translate3d(${Math.round(dx)}px, 0, 0)`;
      const hostRect = this.hostEl.getBoundingClientRect();
      const relX = e.clientX - hostRect.left;
      pendingSide = relX < hostRect.width * 0.5 ? "left" : "right";
      if (this.snapGuideEl) {
        this.snapGuideEl.removeClass("is-hidden");
        this.snapGuideEl.toggleClass("is-left", pendingSide === "left");
        this.snapGuideEl.toggleClass("is-right", pendingSide === "right");
      }
    };

    const finishDrag = (e: PointerEvent) => {
      if (pointerId === null || e.pointerId !== pointerId) return;
      const wasDragging = dragging;
      const chosenSide = pendingSide;
      pointerId = null;
      dragging = false;
      this.dockEl.removeClass("is-dragging");
      this.dockEl.style.removeProperty("transform");
      if (this.snapGuideEl) this.snapGuideEl.addClass("is-hidden");
      try {
        if (this.dockEl.hasPointerCapture(e.pointerId)) {
          this.dockEl.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      if (wasDragging) {
        this.suppressNextClick = true;
        window.setTimeout(() => { this.suppressNextClick = false; }, 140);
        const curSide = (this.cb.getSettings().dockSide || "right") === "left" ? "left" : "right";
        if (chosenSide !== curSide) {
          this.cb.onSetDockSide?.(chosenSide);
        }
      }
    };

    const onClickCapture = (e: MouseEvent) => {
      if (this.suppressNextClick) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    this.dockEl.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", finishDrag);
    window.addEventListener("pointercancel", finishDrag);
    this.dockEl.addEventListener("click", onClickCapture, true);

    this.cleanupDragListeners = () => {
      this.dockEl.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", finishDrag);
      window.removeEventListener("pointercancel", finishDrag);
      this.dockEl.removeEventListener("click", onClickCapture, true);
    };
  }

  private openAuditSubMenu(e: MouseEvent): void {
    const settings = this.cb.getSettings();
    const ext = getExtStrings(settings.language);
    const menu = new Menu();
    const entries: Array<[
      "auditShowOrphans" | "auditShowMissingLinks" | "auditShowBrokenStale" | "auditShowConflicts" | "auditShowBloated",
      string,
      boolean
    ]> = [
      ["auditShowOrphans", ext.auditSubOrphans, settings.auditShowOrphans !== false],
      ["auditShowMissingLinks", ext.auditSubMissing, settings.auditShowMissingLinks !== false],
      ["auditShowBrokenStale", ext.auditSubBrokenStale, settings.auditShowBrokenStale !== false],
      ["auditShowConflicts", ext.auditSubConflicts, settings.auditShowConflicts !== false],
      ["auditShowBloated", ext.auditSubBloated, settings.auditShowBloated !== false],
    ];
    for (const [key, title, checked] of entries) {
      menu.addItem((item) => {
        item.setTitle(title).setChecked(checked).onClick(() => {
          this.cb.onToggleAuditSubFlag?.(key);
        });
      });
    }
    menu.showAtMouseEvent(e);
  }

  private addOrbControl(row: HTMLElement, key: OrbAction, icon: string, kind: string): void {
    const el = row.createDiv({
      cls: `${kind} t1p-orb-${key}`,
      attr: { role: "button", tabindex: "0" },
    });
    const iconEl = el.createSpan({ cls: "t1p-orb-ctl-icon" });
    setIcon(iconEl, icon);
    const labelEl = el.createSpan({ cls: "t1p-orb-ctl-label" });
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      this.handleOrbAction(key);
    });
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        this.handleOrbAction(key);
      }
    });
    this.controls.set(key, { el, iconEl, labelEl });
  }

  private handleOrbAction(key: OrbAction): void {
    switch (key) {
      case "test":
        this.cb.onToggleTest();
        break;
      case "mode":
        this.setDockMode(this.dockMode === "full" ? "mini" : "full", true);
        break;
      case "trail":
        this.setTrailOpen(!this.trailOpen);
        break;
      case "heat":
        this.cb.onToggleOverlayFlag("showHeatmap");
        break;
      case "patrol":
        this.cb.onToggleIdlePatrol?.();
        break;
      case "healthMarkers":
        this.cb.onToggleNodeHealthMarkers?.();
        break;
      case "healthCenter": {
        const repairOpen = this.cb.isRepairModeOpen?.() ?? false;
        const auditOn = Boolean(this.cb.getSettings().showHealthAudit);
        if (!repairOpen) {
          if (!auditOn) this.cb.onToggleOverlayFlag("showHealthAudit");
          this.cb.onToggleRepair?.();
        } else {
          this.cb.onToggleRepair?.();
          if (auditOn) this.cb.onToggleOverlayFlag("showHealthAudit");
        }
        break;
      }
      case "audit":
        this.cb.onToggleOverlayFlag("showHealthAudit");
        break;
      case "repair":
        this.cb.onToggleRepair?.();
        break;
      case "lang":
        this.toggleLangPopover();
        return;
      case "more":
        this.toggleMorePopover();
        return;
      case "replay":
        this.cb.onReplay();
        break;
      case "report":
        this.cb.onSaveDailyReport?.();
        break;
      case "zen":
        this.setPanelOpen(false);
        this.cb.onTogglePresentationMode();
        break;
    }
  }

  private setPanelOpen(open: boolean): void {
    this.panelOpen = open;
    this.orbStageEl.toggleClass("is-open", open);
    this.orbPanelEl.toggleClass("is-open", open);
    this.orbCoreEl.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) {
      this.positionOrbPanelPortal();
    }
    if (!open) {
      this.closeOtherPopovers();
    }
  }

  private syncOrbDrawerClass(): void {
    const hasDrawer = Boolean(this.healthOpen || this.trailOpen);
    this.orbPanelEl.toggleClass("has-lang-drawer", hasDrawer);
  }

  private setTrailOpen(open: boolean): void {
    this.trailOpen = open;
    if (open && !this.panelOpen) this.setPanelOpen(true);
    this.trailPopoverEl.toggleClass("is-hidden", !open);
    if (open) {
      this.closeOtherPopovers("trail");
      this.rebuildTrailIfNeeded(this.str());
    }
    this.syncOrbDrawerClass();
    this.syncPopoverListeners();
    this.syncDomState();
  }

  private str(): I18nStrings {
    return getStrings(this.cb.getSettings().language);
  }

  public getDockMode(): DockMode {
    return this.dockMode;
  }

  public setDockMode(mode: DockMode, persist: boolean): void {
    const safeMode: DockMode = mode === "collapsed" ? "mini" : mode;
    this.dockMode = safeMode;
    if (persist) this.cb.onPersistDockMode(safeMode);
    this.applyDockClasses();
    this.syncDomState();
    this.cb.onDockModeChanged();
  }

  private applyDockClasses(): void {
    const side = this.cb.getSettings().dockSide || "right";
    const isExpanded = this.dockMode === "full";
    this.dockEl.toggleClass("is-left", side === "left");
    this.dockEl.toggleClass("is-right", side !== "left");
    this.dockEl.toggleClass("mode-expanded", isExpanded);
    this.dockEl.toggleClass("mode-mini", !isExpanded);
    this.trailPopoverEl.toggleClass("is-left-dock", side === "left");
    this.healthPopoverEl.toggleClass("is-left-dock", side === "left");
    this.trailPopoverEl.toggleClass("is-expanded-dock", isExpanded);
    this.healthPopoverEl.toggleClass("is-expanded-dock", isExpanded);
    this.morePopoverEl.toggleClass("is-left-dock", side === "left");
    this.morePopoverEl.toggleClass("is-expanded-dock", isExpanded);
    this.mountOrbIntoControls();
  }

  private mountOrbIntoControls(): void {
    const side = this.cb.getSettings().dockSide || "right";
    const controls = this.hostEl.querySelector<HTMLElement>(".graph-controls");
    if (controls && side !== "left") {
      // Sweep any stale orphan orbs / portals left by prior hot-reloads or older builds
      controls.querySelectorAll<HTMLElement>(".t1p-orb-stage, .t1p-orb-in-controls").forEach((el) => {
        if (el !== this.orbStageEl) el.remove();
      });
      this.hostEl.querySelectorAll<HTMLElement>(":scope > .t1p-orb-panel-portal").forEach((el) => {
        if (el !== this.orbPanelEl) el.remove();
      });
      if (this.orbStageEl.parentElement !== controls) {
        controls.appendChild(this.orbStageEl);
      }
      // Portal orbPanelEl directly onto hostEl so native .graph-controls overflow:hidden never clips it
      if (this.orbPanelEl.parentElement !== this.hostEl) {
        this.hostEl.appendChild(this.orbPanelEl);
      }
      this.orbStageEl.addClass("t1p-orb-in-controls");
      this.orbPanelEl.addClass("t1p-orb-panel-portal");
      this.dockEl.addClass("has-embedded-orb");
      if (this.panelOpen) {
        this.positionOrbPanelPortal();
      }
    } else {
      if (this.orbStageEl.parentElement !== this.dockEl) {
        this.dockEl.insertBefore(this.orbStageEl, this.dockEl.firstChild);
      }
      if (this.orbPanelEl.parentElement !== this.orbStageEl) {
        this.orbStageEl.appendChild(this.orbPanelEl);
      }
      this.orbStageEl.removeClass("t1p-orb-in-controls");
      this.orbPanelEl.removeClass("t1p-orb-panel-portal");
      this.orbPanelEl.style.removeProperty("top");
      this.orbPanelEl.style.removeProperty("right");
      this.dockEl.removeClass("has-embedded-orb");
    }
  }

  private positionOrbPanelPortal(): void {
    if (!this.orbPanelEl.hasClass("t1p-orb-panel-portal")) return;
    const hostRect = this.hostEl.getBoundingClientRect();
    const orbRect = this.orbCoreEl.getBoundingClientRect();
    const controls = this.hostEl.querySelector<HTMLElement>(".graph-controls");
    const ctrlRect = controls ? controls.getBoundingClientRect() : orbRect;
    if (hostRect.width <= 0 || orbRect.height <= 0) return;
    const centerY = Math.round(orbRect.top - hostRect.top + orbRect.height * 0.5);
    const rightOffset = Math.max(48, Math.round(hostRect.right - ctrlRect.left + 10));
    this.orbPanelEl.style.top = `${centerY}px`;
    this.orbPanelEl.style.right = `${rightOffset}px`;
  }

  private openPresetMenu(e: MouseEvent): void {
    const s = this.str();
    const menu = new Menu();
    menu.addItem((it) =>
      it.setTitle(s.presetTribal).onClick(() => this.cb.onApplyPreset("tribal"))
    );
    menu.addItem((it) =>
      it.setTitle(s.presetCompact).onClick(() => this.cb.onApplyPreset("compact"))
    );
    menu.addSeparator();
    menu.addItem((it) =>
      it.setTitle(s.presetRestore).onClick(() => this.cb.onApplyPreset("restore"))
    );
    menu.showAtMouseEvent(e);
  }

  private toggleHealthPopover(): void {
    this.healthOpen = !this.healthOpen;
    if (this.healthOpen && !this.panelOpen) this.setPanelOpen(true);
    this.healthPopoverEl.toggleClass("is-hidden", !this.healthOpen);
    if (this.healthOpen) {
      this.closeOtherPopovers("health");
      this.renderHealthPopover();
    }
    this.syncOrbDrawerClass();
    this.syncPopoverListeners();
  }

  private closeOtherPopovers(except?: "trail" | "health" | "more" | "lang"): void {
    if (except !== "health") {
      this.healthOpen = false;
      this.healthPopoverEl.addClass("is-hidden");
    }
    if (except !== "trail") {
      this.trailOpen = false;
      this.trailPopoverEl.addClass("is-hidden");
    }
    if (except !== "more") {
      this.morePopoverOpen = false;
      this.morePopoverEl.addClass("is-hidden");
    }
    if (except !== "lang") {
      this.closeLangPopover();
    }
    this.syncOrbDrawerClass();
    this.syncPopoverListeners();
    this.missingLinkPopoverEl.addClass("is-hidden");
    this.nodeTracePopoverEl.addClass("is-hidden");
    this.activeMissingCandidate = null;
  }

  public closePopovers(): void {
    this.setPanelOpen(false);
    this.closeOtherPopovers();
  }

  private hasOpenPopover(): boolean {
    return Boolean(this.langPopoverEl || this.morePopoverOpen || this.healthOpen || this.trailOpen);
  }

  public dismissOpenPopover(): boolean {
    if (!this.hasOpenPopover()) return false;
    this.closeOtherPopovers();
    this.syncDomState();
    return true;
  }

  /** Registers outside-click and Escape listeners only while a popover is open, and always cleans them up. */
  private syncPopoverListeners(): void {
    const open = this.hasOpenPopover();
    if (!open) {
      this.popoverCleanup?.();
      this.popoverCleanup = null;
      this.popoverAnchor = null;
      return;
    }
    if (this.popoverCleanup) return;
    const doc = this.hostEl.ownerDocument;
    const win = doc.defaultView || window;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !this.hasOpenPopover()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.dismissOpenPopover();
    };
    const onOutside = (e: Event) => {
      const target = e.target as Element | null;
      if (!target || typeof target.closest !== "function") return;
      if (target.closest(".t1p-orb-stage, .t1p-orb-panel, .t1p-popover, .ap-lang-popover, .t1p-more-popover, .t1p-replay-bar")) return;
      this.dismissOpenPopover();
    };
    const onResize = () => this.repositionPortalPopover();
    win.addEventListener("keydown", onKey, true);
    doc.addEventListener("pointerdown", onOutside, true);
    win.addEventListener("resize", onResize);
    this.popoverCleanup = () => {
      win.removeEventListener("keydown", onKey, true);
      doc.removeEventListener("pointerdown", onOutside, true);
      win.removeEventListener("resize", onResize);
    };
  }

  private openPortalPopover(pop: HTMLElement, anchor: HTMLElement | undefined): void {
    if (!this.panelOpen) this.setPanelOpen(true);
    this.popoverAnchor = anchor || this.orbCoreEl;
    this.syncPopoverListeners();
    this.syncDomState();
    this.placePortalPopover(pop);
    const win = this.hostEl.ownerDocument.defaultView || window;
    // Re-anchor once the toolbar's open transition has settled.
    win.setTimeout(() => {
      if (pop.isConnected && !pop.hasClass("is-hidden")) this.placePortalPopover(pop);
    }, 240);
  }

  private repositionPortalPopover(): void {
    if (this.langPopoverEl) this.placePortalPopover(this.langPopoverEl);
    if (this.morePopoverOpen) this.placePortalPopover(this.morePopoverEl);
  }

  private placePortalPopover(pop: HTMLElement): void {
    const anchor = this.popoverAnchor;
    if (!anchor) return;
    const win = this.hostEl.ownerDocument.defaultView || window;
    const vw = win.innerWidth;
    const vh = win.innerHeight;
    const a = anchor.getBoundingClientRect();
    // Reset to the origin via a CSS class so the measured size is not squeezed by a previous position.
    pop.style.removeProperty("left");
    pop.style.removeProperty("top");
    pop.addClass("t1p-popover-measure");
    const w = pop.offsetWidth;
    const h = pop.offsetHeight;
    pop.removeClass("t1p-popover-measure");
    const gap = 8;
    let top = a.bottom + gap;
    if (top + h > vh - 8 && a.top - gap - h >= 8) top = a.top - gap - h;
    const left = a.left + a.width / 2 - w / 2;
    pop.style.left = `${Math.round(Math.max(8, Math.min(left, vw - w - 8)))}px`;
    pop.style.top = `${Math.round(Math.max(8, Math.min(top, vh - h - 8)))}px`;
  }

  private toggleMorePopover(): void {
    if (this.morePopoverOpen) {
      this.closeMorePopover();
      this.syncDomState();
      return;
    }
    if (!this.panelOpen) this.setPanelOpen(true);
    this.closeOtherPopovers("more");
    this.morePopoverOpen = true;
    this.renderMorePopover();
    this.morePopoverEl.removeClass("is-hidden");
    this.syncOrbDrawerClass();
    this.openPortalPopover(this.morePopoverEl, this.controls.get("more")?.el);
  }

  private closeMorePopover(): void {
    this.morePopoverOpen = false;
    this.morePopoverEl.addClass("is-hidden");
    this.syncOrbDrawerClass();
    this.syncPopoverListeners();
  }

  private renderMorePopover(): void {
    const settings = this.cb.getSettings();
    const s = this.str();
    const ext = getExtStrings(settings.language);
    const rt = getRuntimeStrings(settings.language);
    this.morePopoverEl.empty();

    const items: Array<{
      action: OrbAction;
      icon: string;
      label: string;
      active: boolean;
    }> = [
      { action: "trail", icon: "activity", label: s.tabTrail, active: this.trailOpen },
      { action: "replay", icon: "rotate-ccw", label: s.replay, active: this.cb.isReplaying() },
      { action: "report", icon: "file-text", label: ext.ctxReport, active: false },
      { action: "heat", icon: "flame", label: s.toggleHeatmap, active: Boolean(settings.showHeatmap) },
      { action: "zen", icon: "eye-off", label: s.zenMode, active: this.cb.isPresentationMode() },
      {
        action: "patrol",
        icon: "radar",
        label: ext.idlePatrolName,
        active: settings.enableIdlePatrol !== false,
      },
      {
        action: "healthMarkers",
        icon: "heart-pulse",
        label: ext.nodeHealthMarkersName,
        active: settings.enableNodeHealthMarkers !== false,
      },
    ];

    const grid = this.morePopoverEl.createDiv({ cls: "t1p-more-grid" });
    for (const it of items) {
      const btn = grid.createDiv({
        cls: `t1p-more-item ${it.active ? "is-active" : ""}`,
        attr: { role: "button", tabindex: "0" },
      });
      const ic = btn.createSpan({ cls: "t1p-more-ic" });
      setIcon(ic, it.icon);
      btn.createSpan({ cls: "t1p-more-lbl", text: it.label });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.closeMorePopover();
        this.handleOrbAction(it.action);
        this.syncDomState();
      });
    }
  }

  public setNodeRelatedBots(botIds: Set<string>): void {
    const cards = this.cardsContainerEl.querySelectorAll<HTMLElement>(".t1p-card[data-bot-id]");
    cards.forEach((card) => {
      const id = card.getAttribute("data-bot-id") || "";
      card.toggleClass("is-node-related", botIds.has(id));
    });
  }

  public closeAllChrome(): void {
    this.setPanelOpen(false);
    this.setTrailOpen(false);
    this.closePopovers();
  }

  public showNodeTracePopover(
    nodePath: string,
    totalCount: number,
    entries: NodeTouchEntry[],
    x: number,
    y: number
  ): void {
    const s = this.str();
    const now = Date.now();
    this.closePopovers();
    this.nodeTracePopoverEl.empty();

    const head = this.nodeTracePopoverEl.createDiv({ cls: "t1p-trace-head" });
    const titleWrap = head.createDiv({ cls: "t1p-trace-title-wrap" });
    titleWrap.createDiv({ cls: "t1p-pop-title", text: basenameOf(nodePath) });
    titleWrap.createDiv({ cls: "t1p-trace-path", text: nodePath });
    const closeBtn = head.createEl("div", {
      cls: "t1p-icon-btn",
      attr: { role: "button", tabindex: "0", title: s.nodeTraceClose },
    });
    setIcon(closeBtn, "x");
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.nodeTracePopoverEl.addClass("is-hidden");
    });

    this.nodeTracePopoverEl.createDiv({
      cls: "t1p-trace-meta",
      text: s.nodeTraceTotal(totalCount),
    });

    const list = this.nodeTracePopoverEl.createDiv({ cls: "t1p-trace-list" });
    if (entries.length === 0) {
      list.createDiv({ cls: "t1p-empty", text: s.nodeTraceEmpty });
    } else {
      for (const entry of entries.slice(0, 12)) {
        const row = list.createDiv({ cls: "t1p-trace-row" });
        const dot = row.createSpan({ cls: "t1p-trace-dot" });
        dot.style.background = entry.botColor;
        row.createSpan({ cls: "t1p-trace-bot", text: entry.botName });
        const actionLabel =
          entry.action === "write"
            ? s.writing
            : entry.action === "think"
              ? s.stateThinking
              : entry.action === "error"
                ? s.stateError
                : s.reading;
        row.createSpan({
          cls: `t1p-trace-act is-${entry.action}`,
          text: actionLabel,
        });
        const agoSec = Math.max(0, Math.floor((now - entry.ts) / 1000));
        const agoText =
          agoSec < 5
            ? "now"
            : agoSec < 60
              ? `${agoSec}s`
              : agoSec < 3600
                ? `${Math.floor(agoSec / 60)}m`
                : `${Math.floor(agoSec / 3600)}h`;
        row.createSpan({ cls: "t1p-trace-ago", text: agoText });
      }
    }

    const actions = this.nodeTracePopoverEl.createDiv({ cls: "t1p-pop-actions" });
    const openBtn = actions.createEl("div", {
      cls: "t1p-pop-btn is-primary",
      text: s.nodeTraceOpenNote,
      attr: { role: "button", tabindex: "0" },
    });
    openBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.nodeTracePopoverEl.addClass("is-hidden");
      this.cb.onOpenNote(nodePath);
    });

    const maxLeft = Math.max(12, this.hostEl.clientWidth - 280);
    const maxTop = Math.max(12, this.hostEl.clientHeight - 240);
    this.nodeTracePopoverEl.style.left = `${Math.max(12, Math.min(maxLeft, x + 14))}px`;
    this.nodeTracePopoverEl.style.top = `${Math.max(12, Math.min(maxTop, y - 10))}px`;
    this.nodeTracePopoverEl.removeClass("is-hidden");
  }

  private refreshIdleDim(): void {
    const sessions = this.cb.getActiveSessions();
    const busy =
      sessions.size > 0 ||
      this.panelOpen ||
      this.trailOpen ||
      this.healthOpen ||
      this.dockHovered ||
      this.cb.isReplaying() ||
      Boolean(this.cb.getFocusedBotId());
    if (busy) {
      this.lastActivityOrHoverAt = Date.now();
      this.dockEl.removeClass("is-idle-dim");
      return;
    }
    const idleFor = Date.now() - this.lastActivityOrHoverAt;
    this.dockEl.toggleClass("is-idle-dim", idleFor >= 30000);
  }

  public showMissingLinkPopover(
    cand: MissingLinkCandidate,
    x: number,
    y: number,
    onAccept: () => void,
    onDismiss: () => void
  ): void {
    this.activeMissingCandidate = cand;
    const s = this.str();
    this.missingLinkPopoverEl.empty();
    this.missingLinkPopoverEl.createDiv({ cls: "t1p-pop-title", text: s.missingLinkTitle });
    this.missingLinkPopoverEl.createDiv({
      cls: "t1p-pop-desc",
      text: s.missingLinkDesc(basenameOf(cand.fromPath), basenameOf(cand.toPath), cand.count),
    });
    const btns = this.missingLinkPopoverEl.createDiv({ cls: "t1p-pop-actions" });
    const addBtn = btns.createEl("div", {
      cls: "t1p-pop-btn is-primary",
      text: s.missingLinkAdd,
      attr: { role: "button", tabindex: "0" },
    });
    addBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.closePopovers();
      onAccept();
    });
    const disBtn = btns.createEl("div", {
      cls: "t1p-pop-btn",
      text: s.missingLinkDismiss,
      attr: { role: "button", tabindex: "0" },
    });
    disBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.closePopovers();
      onDismiss();
    });

    const maxLeft = Math.max(12, this.hostEl.clientWidth - 260);
    const maxTop = Math.max(12, this.hostEl.clientHeight - 130);
    this.missingLinkPopoverEl.style.left = `${Math.max(12, Math.min(maxLeft, x - 110))}px`;
    this.missingLinkPopoverEl.style.top = `${Math.max(12, Math.min(maxTop, y + 12))}px`;
    this.missingLinkPopoverEl.removeClass("is-hidden");
  }

  private renderHealthPopover(): void {
    const s = this.str();
    const info = this.cb.getHealthInfo();
    this.healthPopoverEl.empty();
    const rt = getRuntimeStrings(this.cb.getSettings().language);
    this.healthPopoverEl.createDiv({ cls: "t1p-pop-title", text: `${s.dockTitle} v${this.cb.getVersion()} · ${s.healthTitle}` });

    // Data Isolation Toggle Pill (Real Data | Demo Data + Isolated emerald badge)
    const isDemo = this.cb.isTestLoopRunning();
    const isoWrap = this.healthPopoverEl.createDiv({ cls: "t1p-isolation-wrap" });
    const isoPill = isoWrap.createDiv({ cls: "t1p-isolation-pill" });
    const realSeg = isoPill.createDiv({
      cls: `t1p-isolation-seg is-real ${!isDemo ? "is-active" : ""}`,
      attr: { role: "button", tabindex: "0" },
    });
    const realIcon = realSeg.createSpan({ cls: "t1p-isolation-icon" });
    setIcon(realIcon, "lock");
    realSeg.createSpan({ text: rt.isolationReal });
    realSeg.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.cb.isTestLoopRunning()) {
        this.cb.onToggleTest();
        this.renderHealthPopover();
      }
    });

    isoPill.createSpan({ cls: "t1p-isolation-divider" });

    const demoSeg = isoPill.createDiv({
      cls: `t1p-isolation-seg is-demo ${isDemo ? "is-active" : ""}`,
      attr: { role: "button", tabindex: "0" },
    });
    const demoIcon = demoSeg.createSpan({ cls: "t1p-isolation-icon" });
    setIcon(demoIcon, "play");
    demoSeg.createSpan({ text: rt.isolationDemo });
    demoSeg.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!this.cb.isTestLoopRunning()) {
        this.cb.onToggleTest();
        this.renderHealthPopover();
      }
    });
    isoWrap.createDiv({ cls: "t1p-isolation-badge", text: rt.isolationBadge });

    const addRow = (k: string, v: string, tone?: "ok" | "warn" | "err") => {
      const row = this.healthPopoverEl.createDiv({ cls: "t1p-pop-row" });
      row.createSpan({ cls: "t1p-pop-k", text: k });
      const val = row.createSpan({ cls: "t1p-pop-v", text: v });
      if (tone) val.addClass(`is-${tone}`);
    };

    addRow(
      s.healthPort,
      info.listening ? `127.0.0.1:${info.port}` : info.error || "OFF",
      info.listening ? "ok" : "err"
    );
    addRow(
      s.healthLastPacket,
      info.lastPacketAt > 0 ? formatClock(info.lastPacketAt) : s.healthNever
    );
    addRow(s.healthJsonl, info.jsonlEnabled ? s.healthOn : s.healthOff, info.jsonlEnabled ? "ok" : undefined);
    addRow(s.healthSessions, `${info.realActive} / ${info.testActive} demo`);
    addRow(
      s.healthStalled,
      String(info.stalledCount),
      info.stalledCount > 0 ? "warn" : "ok"
    );

    const actions = this.healthPopoverEl.createDiv({ cls: "t1p-pop-actions" });
    const btn = actions.createEl("div", {
      cls: "t1p-pop-btn is-primary",
      text: s.healthReconnect,
      attr: { role: "button", tabindex: "0" },
    });
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cb.onReconnect();
      this.renderHealthPopover();
    });
  }

  public getBotAnchorPoint(botId: string): { x: number; y: number } | null {
    const hostRect = this.hostEl.getBoundingClientRect();
    const anchor = this.anchorEls.get(botId);
    if (anchor) {
      const rect = anchor.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return {
          x: rect.left + rect.width * 0.5 - hostRect.left,
          y: rect.top + rect.height * 0.5 - hostRect.top,
        };
      }
    }
    const card = this.cardEls.get(botId);
    const avatar = card?.querySelector<HTMLElement>(".t1p-avatar");
    if (avatar) {
      const aRect = avatar.getBoundingClientRect();
      if (aRect.width > 0 && aRect.height > 0) {
        const isLeft = (this.cb.getSettings().dockSide || "right") === "left";
        return {
          x: isLeft ? aRect.right - hostRect.left + 8 : aRect.left - hostRect.left - 8,
          y: aRect.top + aRect.height * 0.5 - hostRect.top,
        };
      }
    }
    return null;
  }

  public getBotHandoffAnchorPoint(botId: string): { x: number; y: number } | null {
    const hostRect = this.hostEl.getBoundingClientRect();
    const rightAnchor = this.handoffAnchorEls.get(botId);
    if (rightAnchor) {
      const aRect = rightAnchor.getBoundingClientRect();
      if (aRect.width > 0 || aRect.height > 0) {
        return {
          x: aRect.left + aRect.width * 0.5 - hostRect.left,
          y: aRect.top + aRect.height * 0.5 - hostRect.top,
        };
      }
    }
    const card = this.cardEls.get(botId);
    if (!card) return null;
    const rect = card.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return null;
    const isLeft = (this.cb.getSettings().dockSide || "right") === "left";
    return {
      x: isLeft ? rect.left - hostRect.left - 8 : rect.right - hostRect.left + 8,
      y: rect.top + rect.height * 0.5 - hostRect.top,
    };
  }

  private stateLabel(state: AgentActivityState, s: I18nStrings): string {
    switch (state) {
      case "thinking":
        return s.stateThinking;
      case "coding":
        return s.stateCoding;
      case "searching":
        return s.stateSearching;
      case "reading":
        return s.reading;
      case "writing":
        return s.writing;
      case "testing":
        return s.stateTesting;
      case "reviewing":
        return s.stateReviewing;
      case "waiting":
        return s.stateWaiting;
      case "error":
        return s.stateError;
      default:
        return s.idle;
    }
  }

  public updateLiveTimersInPlace(): void {
    const now = Date.now();
    const sessions = this.cb.getActiveSessions();
    const s = this.str();
    for (const [id, sess] of sessions.entries()) {
      const el = this.elapsedEls.get(id);
      if (el) el.setText(formatElapsed(sess.startedAt, now));
      const card = this.cardEls.get(id);
      if (card) {
        card.toggleClass("is-stalled", sess.isStalled);
        if (sess.isStalled) {
          const badge = this.badgeEls.get(id);
          if (badge) badge.setText(s.stalledLabel);
        }
      }
    }
    this.refreshIdleDim();
    if (this.healthOpen) this.renderHealthPopover();
  }

  public syncDomState(): void {
    const s = this.str();
    const settings = this.cb.getSettings();
    const agents = this.cb.getAgents();
    const sessions = this.cb.getActiveSessions();
    const testing = this.cb.isTestLoopRunning();
    const health = this.cb.getHealthInfo();

    this.applyDockClasses();

    // Update frosted control orb
    const activeCount = sessions.size;
    this.orbCoreEl.toggleClass("is-busy", activeCount > 0);
    this.orbCoreEl.toggleClass("is-testing", testing);
    this.orbCountEl.setText(String(activeCount));
    const rt = getRuntimeStrings(settings.language);
    this.orbCoreEl.setAttribute(
      "title",
      `${s.dockTitle} v${this.cb.getVersion()} (${activeCount > 0 ? rt.orbActiveSuffix(activeCount) : s.idle})`
    );

    this.orbStatusDotEl.toggleClass("is-ok", health.listening && health.stalledCount === 0);
    this.orbStatusDotEl.toggleClass("is-warn", health.listening && health.stalledCount > 0);
    this.orbStatusDotEl.toggleClass("is-err", !health.listening);

    const isExpanded = this.dockMode === "full";

    const ctlTest = this.controls.get("test");
    if (ctlTest) {
      ctlTest.labelEl.setText(testing ? s.stopTest : s.testPulse);
      ctlTest.el.toggleClass("is-active", testing);
      ctlTest.el.toggleClass("is-running", testing);
      ctlTest.el.setAttribute("title", testing ? s.stopTestTitle : s.testPulseTitle);
      if (this.lastTestIconState !== testing) {
        setIcon(ctlTest.iconEl, testing ? "square" : "play");
        this.lastTestIconState = testing;
      }
    }
    const ctlMode = this.controls.get("mode");
    if (ctlMode) {
      ctlMode.labelEl.setText(isExpanded ? s.mini : s.expand);
      ctlMode.el.toggleClass("is-active", isExpanded);
      ctlMode.el.setAttribute("title", s.miniTitle);
    }
    const ctlTrail = this.controls.get("trail");
    if (ctlTrail) {
      ctlTrail.labelEl.setText(s.tabTrail);
      ctlTrail.el.toggleClass("is-active", this.trailOpen);
    }
    const ctlHeat = this.controls.get("heat");
    if (ctlHeat) {
      ctlHeat.labelEl.setText(s.toggleHeatmap);
      ctlHeat.el.toggleClass("is-active", Boolean(settings.showHeatmap));
    }
    const ext = getExtStrings(settings.language);
    const ctlAudit = this.controls.get("audit");
    if (ctlAudit) {
      ctlAudit.labelEl.setText(ext.auditShort);
      ctlAudit.el.toggleClass("is-active", Boolean(settings.showHealthAudit));
      ctlAudit.el.setAttribute("title", ext.auditTitle);
    }
    const reportBtn = this.trailPopoverEl.querySelector<HTMLElement>(".t1p-trail-report-btn");
    if (reportBtn) reportBtn.setText(ext.ctxReport);
    if (this.replayBarEl) {
      const replaying = this.cb.isReplaying();
      this.replayBarEl.toggleClass("is-hidden", !replaying);
      if (replaying) {
        const prog = Math.round(this.cb.getReplayProgress() * 100);
        if (this.replaySliderEl) this.replaySliderEl.value = String(prog);
        if (this.replayTimeEl) this.replayTimeEl.setText(`${prog}%`);
        if (this.replayPauseBtn) {
          this.replayPauseBtn.setText(this.cb.isReplayPaused?.() ? ext.replayPlay : ext.replayPause);
        }
        // Map real activity trail event-density into 40 vertical waveform pulse bars
        const count = this.replayWaveBars.length;
        if (count > 0) {
          const trail = this.cb.getActivityTrail();
          const buckets = new Array<number>(count).fill(0);
          if (trail.length >= 2) {
            let minT = trail[0].ts;
            let maxT = trail[0].ts;
            for (const rec of trail) {
              if (rec.ts < minT) minT = rec.ts;
              if (rec.ts > maxT) maxT = rec.ts;
            }
            const span = Math.max(1, maxT - minT);
            for (const rec of trail) {
              const idx = Math.min(count - 1, Math.floor(((rec.ts - minT) / span) * count));
              buckets[idx] += 1;
            }
          }
          const maxB = Math.max(1, ...buckets);
          const playedIdx = Math.round((prog / 100) * count);
          for (let bi = 0; bi < count; bi++) {
            const bar = this.replayWaveBars[bi];
            const ratio = trail.length >= 2
              ? buckets[bi] / maxB
              : 0.22 + 0.58 * Math.abs(Math.sin(bi * 0.65 + 0.4));
            const hPx = Math.max(4, Math.round(4 + ratio * 14));
            bar.style.height = `${hPx}px`;
            bar.toggleClass("is-played", bi < playedIdx);
          }
        }
        if (this.replayTabDemoBtn) {
          this.replayTabDemoBtn.setText(rt.replayTabDemo);
          this.replayTabDemoBtn.toggleClass("is-active", this.cb.isTestLoopRunning());
        }
        if (this.replayTabSetupBtn) {
          this.replayTabSetupBtn.setText(rt.replayTabSetup);
          this.replayTabSetupBtn.toggleClass("is-active", this.healthOpen);
        }
        if (this.replayTabLangBtn) {
          this.replayTabLangBtn.setText(rt.replayTabLang);
          this.replayTabLangBtn.toggleClass("is-active", Boolean(this.langPopoverEl));
        }
      }
    }
    const ctlHealth = this.controls.get("healthCenter");
    if (ctlHealth) {
      const active = Boolean(this.cb.isRepairModeOpen?.()) || Boolean(settings.showHealthAudit);
      ctlHealth.labelEl.setText(rt.healthCenter);
      ctlHealth.el.toggleClass("is-active", active);
      ctlHealth.el.setAttribute("title", rt.healthCenterTitle);
    }
    const ctlMore = this.controls.get("more");
    if (ctlMore) {
      const anyMoreActive =
        this.morePopoverOpen ||
        this.trailOpen ||
        Boolean(settings.showHeatmap) ||
        this.cb.isReplaying() ||
        this.cb.isPresentationMode();
      ctlMore.labelEl.setText(rt.moreViews);
      ctlMore.el.toggleClass("is-active", anyMoreActive);
      ctlMore.el.setAttribute("title", rt.moreViewsTitle);
      ctlMore.el.setAttribute("aria-expanded", this.morePopoverOpen ? "true" : "false");
    }
        const ctlRepair = this.controls.get("repair");
    if (ctlRepair) {
      const repairOpen = this.cb.isRepairModeOpen?.() ?? false;
      ctlRepair.labelEl.setText(getFeatureStrings(resolveLang(settings.language)).orbRepair);
      ctlRepair.el.toggleClass("is-active", repairOpen);
      ctlRepair.el.setAttribute("title", getFeatureStrings(resolveLang(settings.language)).orbRepairTitle);
    }
    const ctlLang = this.controls.get("lang");
    if (ctlLang) {
      const curCode = resolveLang(settings.language);
      const curMeta = SUPPORTED_LANGS.find((l) => l.code === curCode) || SUPPORTED_LANGS[0];
      ctlLang.labelEl.setText(curMeta.shortLabel);
      ctlLang.el.setAttribute("title", getFeatureStrings(curCode).orbLangTitle);
      ctlLang.el.toggleClass("is-active", this.langPopoverOpen);
      ctlLang.el.setAttribute("aria-expanded", this.langPopoverOpen ? "true" : "false");
    }
    const ctlReplay = this.controls.get("replay");
    if (ctlReplay) {
      const replaying = this.cb.isReplaying();
      const prog = Math.round(this.cb.getReplayProgress() * 100);
      ctlReplay.labelEl.setText(replaying && prog > 0 ? `${s.replay} ${prog}%` : s.replay);
      ctlReplay.el.toggleClass("is-active", replaying);
      ctlReplay.el.setAttribute("title", s.replayTitle);
    }
    const ctlZen = this.controls.get("zen");
    if (ctlZen) {
      const zen = this.cb.isPresentationMode();
      ctlZen.labelEl.setText(s.zenMode);
      ctlZen.el.toggleClass("is-active", zen);
      ctlZen.el.setAttribute("title", s.zenModeTitle);
    }

    const focusedId = this.cb.getFocusedBotId();
    const focusedAgent = focusedId ? agents.find((a) => a.id === focusedId) : null;
    if (focusedAgent) {
      this.soloPillEl.setText(`${s.soloPillLabel(focusedAgent.name)} ×`);
      this.soloPillEl.removeClass("is-hidden");
    } else {
      this.soloPillEl.addClass("is-hidden");
    }
    this.refreshIdleDim();

    const trailTitle = this.trailPopoverEl.querySelector<HTMLElement>(".t1p-pop-title");
    if (trailTitle) trailTitle.setText(s.tabTrail);

    this.rebuildCardsIfNeeded(agents, s, health.port);
    this.updateCardsState(agents, sessions, s);
    if (this.trailOpen) this.rebuildTrailIfNeeded(s);
    this.updateBottomStrip(sessions, s);
    if (this.healthOpen) this.renderHealthPopover();
  }

  private rebuildCardsIfNeeded(agents: AgentProfile[], s: I18nStrings, port: number): void {
    const sig = agents.map((a) => `${a.id}|${a.name}|${a.avatarUrl}|${a.color}`).join(";");
    if (sig === this.lastRosterSignature) return;
    this.lastRosterSignature = sig;

    this.cardsContainerEl.empty();
    this.cardEls.clear();
    this.anchorEls.clear();
    this.handoffAnchorEls.clear();
    this.badgeEls.clear();
    this.elapsedEls.clear();

    if (agents.length === 0) {
      this.cardsContainerEl.createDiv({ cls: "t1p-empty", text: s.emptyAgents(port) });
      return;
    }

    const sanitizeBotColor = (agent: AgentProfile): { color: string; rgb: string } => {
      const raw = (agent.color || "").trim().toLowerCase();
      const isE05 = /\be05\b/i.test(agent.name) || /\be05\b/i.test(agent.id);
      const isMagentaOrCrimson =
        raw === "#e11d48" ||
        raw === "#db2777" ||
        raw === "#ec4899" ||
        raw === "#be185d" ||
        raw === "#f43f5e" ||
        raw === "#c026d3" ||
        raw === "#d946ef";
      if (isE05 || isMagentaOrCrimson) {
        return { color: "#e07a8f", rgb: "224, 122, 143" };
      }
      return { color: agent.color, rgb: agent.accentRgb };
    };
    const extractShortCode = (name: string, id: string): string => {
      const fromName = name.match(/\b([A-Za-z]\d{2}|HX|GM|QA)\b/);
      if (fromName) return fromName[1].toUpperCase();
      const fromId = id.match(/\b([A-Za-z]\d{2}|HX|GM|QA)\b/);
      if (fromId) return fromId[1].toUpperCase();
      return extractFallbackGlyph(name, id).slice(0, 4).toUpperCase();
    };

    for (const agent of agents) {
      const card = this.cardsContainerEl.createDiv({ cls: "t1p-card is-idle", attr: { "data-bot-id": agent.id } });
      const safeCol = sanitizeBotColor(agent);
      card.style.setProperty("--bot-color", safeCol.color);
      card.style.setProperty("--bot-rgb", safeCol.rgb);

      const anchor = card.createSpan({ cls: "t1p-anchor" });
      const rightAnchor = card.createSpan({ cls: "t1p-anchor-right" });
      const avatarWrap = card.createDiv({ cls: "t1p-avatar" });
      if (agent.avatarUrl) {
        const img = avatarWrap.createEl("img", {
          cls: "t1p-avatar-img",
          attr: { src: agent.avatarUrl, alt: agent.name },
        });
        img.addEventListener("error", () => {
          avatarWrap.empty();
          avatarWrap.createSpan({
            cls: "t1p-avatar-glyph",
            text: extractFallbackGlyph(agent.name, agent.id),
          });
        });
      } else {
        avatarWrap.createSpan({
          cls: "t1p-avatar-glyph",
          text: extractFallbackGlyph(agent.name, agent.id),
        });
      }

      card.createSpan({
        cls: "t1p-avatar-code",
        text: extractShortCode(agent.name, agent.id),
      });

      // Sleek hover flyout pill (appears to the left of the floating avatar only on :hover)
      const flyout = card.createDiv({ cls: "t1p-avatar-flyout" });
      const topLine = flyout.createDiv({ cls: "t1p-card-top" });
      topLine.createSpan({ cls: "t1p-card-name", text: agent.name });
      const meta = topLine.createDiv({ cls: "t1p-card-meta" });
      const badge = meta.createSpan({ cls: "t1p-state-pill", text: s.idle });
      const elapsed = meta.createSpan({ cls: "t1p-elapsed" });
      const subLine = flyout.createDiv({ cls: "t1p-card-sub" });
      subLine.setText(agent.duty || "");

      card.addEventListener("mouseenter", () => {
        this.cb.onHoverBot(agent.id);
      });
      card.addEventListener("mouseleave", () => {
        this.cb.onHoverBot(null);
      });
      card.addEventListener("click", (e) => {
        e.stopPropagation();
        const sess = this.cb.getActiveSessions().get(agent.id);
        const targetNote = sess?.outputPath || sess?.inputPath || sess?.targetQueries[0] || "";
        if ((e.ctrlKey || e.metaKey) && targetNote) {
          this.cb.onOpenNote(targetNote);
          return;
        }
        if (sess && (sess.isError || sess.state === "waiting" || sess.isStalled) && targetNote) {
          this.cb.onFlyToNote(targetNote);
          return;
        }
        this.cb.onToggleSoloBot(agent.id);
      });
      card.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        const sess = this.cb.getActiveSessions().get(agent.id);
        const targetNote = sess?.outputPath || sess?.inputPath || sess?.targetQueries[0] || "";
        if (targetNote) {
          this.cb.onFlyToNote(targetNote);
          this.cb.onOpenNote(targetNote);
        }
      });
      card.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const settings = this.cb.getSettings();
        const ext = getExtStrings(settings.language);
        const menu = new Menu();
        const sess = this.cb.getActiveSessions().get(agent.id);
        const targetNote = sess?.outputPath || sess?.inputPath || sess?.targetQueries[0] || "";
        menu.addItem((item) => {
          item
            .setTitle(ext.ctxSolo)
            .setChecked(this.cb.getFocusedBotId() === agent.id)
            .onClick(() => this.cb.onToggleSoloBot(agent.id));
        });
        if (targetNote) {
          menu.addItem((item) => {
            item.setTitle(ext.ctxFocus).onClick(() => {
              this.cb.onFlyToNote(targetNote);
              this.cb.onOpenNote(targetNote);
            });
          });
        }
        menu.addItem((item) => {
          item
            .setTitle(ext.ctxFollow)
            .setChecked(settings.followBotId === agent.id)
            .onClick(() => this.cb.onToggleFollowBot?.(agent.id));
        });
        menu.addItem((item) => {
          item
            .setTitle(ext.ctxMute)
            .setChecked(Boolean(this.cb.isBotMuted?.(agent.id)))
            .onClick(() => this.cb.onToggleMuteBot?.(agent.id));
        });
        menu.addSeparator();
        menu.addItem((item) => {
          item.setTitle(s.tabTrail).onClick(() => this.setTrailOpen(true));
        });
        menu.addItem((item) => {
          item.setTitle(ext.ctxReport).onClick(() => this.cb.onCopyDailyReport?.());
        });
        menu.showAtMouseEvent(e);
      });

      this.cardEls.set(agent.id, card);
      this.anchorEls.set(agent.id, anchor);
      this.handoffAnchorEls.set(agent.id, rightAnchor);
      this.badgeEls.set(agent.id, badge);
      this.elapsedEls.set(agent.id, elapsed);
    }
  }

  private updateCardsState(
    agents: AgentProfile[],
    sessions: Map<string, BotSession>,
    s: I18nStrings
  ): void {
    for (const prevId of Array.from(this.prevActiveBotIds)) {
      if (!sessions.has(prevId)) {
        const cardEl = this.cardEls.get(prevId);
        const avWrap = cardEl?.querySelector<HTMLElement>(".t1p-avatar");
        if (avWrap) {
          avWrap.querySelector(".t1p-done-check")?.remove();
          const chk = avWrap.createSpan({ cls: "t1p-done-check", text: "✓" });
          window.setTimeout(() => chk.remove(), 1050);
        }
      }
    }
    this.prevActiveBotIds = new Set(sessions.keys());
    const focused = this.cb.getFocusedBotId();
    const now = Date.now();

    for (const agent of agents) {
      const card = this.cardEls.get(agent.id);
      const badge = this.badgeEls.get(agent.id);
      const elapsed = this.elapsedEls.get(agent.id);
      if (!card || !badge || !elapsed) continue;

      const sess = sessions.get(agent.id);
      const isActive = Boolean(sess);
      const patrolIdx = !sess ? this.patrolByBot.get(agent.id) : undefined;
      const isPatrolling = patrolIdx !== undefined;
      card.toggleClass("is-active", isActive);
      card.toggleClass("is-idle", !isActive);
      card.toggleClass("is-patrolling", isPatrolling);
      card.toggleClass("is-solo", focused === agent.id);
      card.toggleClass("is-dimmed", Boolean(focused && focused !== agent.id));
      card.toggleClass("is-error", Boolean(sess?.isError));
      card.toggleClass("is-waiting", sess?.state === "waiting");
      card.toggleClass("is-stalled", Boolean(sess?.isStalled));
      card.toggleClass("is-beam-dashed", false);
      card.toggleClass("is-beam-solid", Boolean(sess));

      const sub = card.querySelector<HTMLElement>(".t1p-card-sub");
      if (sess) {
        badge.setText(sess.isStalled ? s.stalledLabel : this.stateLabel(sess.state, s));
        elapsed.setText(formatElapsed(sess.startedAt, now));
        const lang = this.cb.getSettings().language;
        if (sub) sub.setText(resolveCapsuleWorkLine(sess, lang));
      } else if (isPatrolling) {
        const lang = this.cb.getSettings().language;
        badge.setText(getExtStrings(lang).patrolBadge);
        elapsed.setText("");
        if (sub) sub.setText(patrolPhrase(patrolIdx ?? 0, lang));
      } else {
        badge.setText(s.idle);
        elapsed.setText("");
        if (sub) sub.setText("");
      }
    }

    // Dynamic FLIP ranking (urgent error/waiting/stalled first -> active -> idle)
    const ranked = [...agents].sort((a, b) => {
      const sa = sessions.get(a.id);
      const sb = sessions.get(b.id);
      const pa = !sa ? 0 : sa.isError ? 4 : sa.state === "waiting" || sa.isStalled ? 3 : 2;
      const pb = !sb ? 0 : sb.isError ? 4 : sb.state === "waiting" || sb.isStalled ? 3 : 2;
      if (pa !== pb) return pb - pa;
      if (sa && sb) return sb.updatedAt - sa.updatedAt;
      return 0;
    });

    const orderKey = ranked.map((a) => a.id).join(",");
    const hasUrgent = ranked.some((a) => {
      const st = sessions.get(a.id);
      return Boolean(st && (st.isError || st.state === "waiting" || st.isStalled));
    });
    if (orderKey !== this.lastCardOrderKey) {
      const orderedIds = ranked.map((a) => a.id);
      const elapsed = now - this.lastRankAt;
      if (elapsed > 180 || hasUrgent || !this.lastCardOrderKey) {
        if (this.rankFlushTimer !== null) {
          window.clearTimeout(this.rankFlushTimer);
          this.rankFlushTimer = null;
        }
        this.pendingRankIds = null;
        this.pendingRankOrderKey = "";
        this.lastCardOrderKey = orderKey;
        this.lastRankAt = now;
        this.applyFlipOrder(orderedIds);
      } else {
        this.pendingRankIds = orderedIds;
        this.pendingRankOrderKey = orderKey;
        if (this.rankFlushTimer === null) {
          this.rankFlushTimer = window.setTimeout(() => {
            this.rankFlushTimer = null;
            if (this.pendingRankIds && this.pendingRankOrderKey !== this.lastCardOrderKey) {
              this.lastCardOrderKey = this.pendingRankOrderKey;
              this.lastRankAt = Date.now();
              const ids = this.pendingRankIds;
              this.pendingRankIds = null;
              this.pendingRankOrderKey = "";
              this.applyFlipOrder(ids);
            }
          }, Math.max(30, 185 - elapsed));
        }
      }
    }
  }

  private applyFlipOrder(orderedIds: string[]): void {
    const before = new Map<string, number>();
    for (const id of orderedIds) {
      const el = this.cardEls.get(id);
      if (!el) continue;
      const prevTimer = this.flipTimers.get(id);
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer);
        this.flipTimers.delete(id);
      }
      el.removeClass("t1p-flip-animate");
      el.addClass("t1p-flip-no-transition");
      el.style.removeProperty("transform");
      before.set(id, el.getBoundingClientRect().top);
    }
    for (const id of orderedIds) {
      const el = this.cardEls.get(id);
      if (el) this.cardsContainerEl.appendChild(el);
    }
    for (const id of orderedIds) {
      const el = this.cardEls.get(id);
      const oldTop = before.get(id);
      if (!el || oldTop === undefined) continue;
      const dy = oldTop - el.getBoundingClientRect().top;
      if (Math.abs(dy) < 1) continue;

      const prevTimer = this.flipTimers.get(id);
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer);
        this.flipTimers.delete(id);
      }

      el.removeClass("t1p-flip-animate");
      el.addClass("t1p-flip-no-transition");
      el.style.transform = `translateY(${dy}px)`;
      void el.offsetHeight;
      el.removeClass("t1p-flip-no-transition");
      el.addClass("t1p-flip-animate");
      el.style.removeProperty("transform");

      const t = window.setTimeout(() => {
        el.removeClass("t1p-flip-animate");
        el.removeClass("t1p-flip-no-transition");
        el.style.removeProperty("transform");
        this.flipTimers.delete(id);
      }, 240);
      this.flipTimers.set(id, t);
    }
  }

  private rebuildTrailIfNeeded(s: I18nStrings): void {
    const trail = this.cb.getActivityTrail();
    const sig = `${resolveLang(this.cb.getSettings().language)}|${trail.map((r) => r.id).join(",")}`;
    if (sig === this.lastTrailSignature) return;
    this.lastTrailSignature = sig;

    this.trailContainerEl.empty();

    const replayBar = this.trailContainerEl.createDiv({ cls: "t1p-trail-replay-bar" });
    const todayBtn = replayBar.createEl("div", {
      cls: "t1p-replay-chip is-primary",
      text: s.replayToday,
      attr: { role: "button", tabindex: "0" },
    });
    todayBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cb.onReplay();
    });

    const taskIds = Array.from(
      new Set(trail.filter((r) => !r.isTest && r.taskId).map((r) => r.taskId as string))
    ).slice(0, 3);
    for (const tid of taskIds) {
      const tBtn = replayBar.createEl("div", {
        cls: "t1p-replay-chip",
        text: s.replayTask(tid),
        attr: { role: "button", tabindex: "0" },
      });
      tBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.cb.onReplay(tid);
      });
    }

    if (trail.length === 0) {
      this.trailContainerEl.createDiv({ cls: "t1p-empty t1p-trail-empty", text: s.emptyTrail, attr: { role: "status" } });
      return;
    }

    for (const rec of trail.slice(0, 40)) {
      const row = this.trailContainerEl.createDiv({ cls: "t1p-trail-item" });
      if (rec.isTest) row.addClass("is-test");
      const dot = row.createSpan({ cls: "t1p-trail-dot" });
      dot.style.backgroundColor = rec.isError ? "#dc2626" : rec.botColor;

      const info = row.createDiv({ cls: "t1p-trail-info" });
      const line1 = info.createDiv({ cls: "t1p-trail-l1" });
      line1.createSpan({ cls: "t1p-trail-bot", text: rec.botName });
      if (rec.isTest) line1.createSpan({ cls: "t1p-trail-demo", text: s.demoBadge });
      line1.createSpan({ cls: "t1p-trail-time", text: formatClock(rec.ts) });

      const line2 = info.createDiv({ cls: "t1p-trail-l2" });
      line2.setText(`${this.stateLabel(rec.state, s)} · ${rec.noteLabel}`);

      if (rec.notePath) {
        row.addClass("is-clickable");
        row.addEventListener("click", (e) => {
          e.stopPropagation();
          if (e.ctrlKey || e.metaKey) this.cb.onOpenNote(rec.notePath);
          else this.cb.onFlyToNote(rec.notePath);
        });
      }
    }
  }

  private updateBottomStrip(sessions: Map<string, BotSession>, s: I18nStrings): void {
    const list = Array.from(sessions.values());
    if (list.length === 0) {
      this.bottomEl.addClass("is-idle");
      this.currentInputPath = "";
      this.currentOutputPath = "";
      return;
    }
    this.bottomEl.removeClass("is-idle");

    const focused = this.cb.getFocusedBotId();
    const active =
      (focused ? sessions.get(focused) : undefined) ||
      list.sort((a, b) => b.updatedAt - a.updatedAt)[0];

    this.bottomTabsEl.empty();
    if (list.length > 1) {
      for (const sess of list) {
        const pill = this.bottomTabsEl.createEl("div", {
          cls: `t1p-btab${sess.bot.id === active.bot.id ? " is-active" : ""}`,
          text: sess.bot.name,
          attr: { role: "button", tabindex: "0" },
        });
        pill.style.setProperty("--bot-color", sess.bot.color);
        pill.addEventListener("click", (e) => {
          e.stopPropagation();
          this.cb.onToggleSoloBot(sess.bot.id);
        });
      }
    }

    const dirLabel = active.direction === "write" ? s.writeDir : s.readDir;
    this.stageBadgeEl.setText(
      list.length > 1
        ? s.concurrentLabel(list.length, active.bot.name, dirLabel)
        : `${active.bot.name} · ${this.stateLabel(active.state, s)}`
    );
    this.stageBadgeEl.style.setProperty("--bot-color", active.isError ? "#dc2626" : active.bot.color);

    const hasInput = Boolean(active.inputPath);
    const hasOutput = Boolean(active.outputPath && active.outputPath !== active.inputPath);

    this.stageInputWrapEl.toggleClass("is-hidden", !hasInput);
    this.stageOutputWrapEl.toggleClass("is-hidden", !hasOutput);

    this.stageInputLblEl.setText(s.input);
    this.stageInputEl.setText(active.inputLabel || "");
    this.currentInputPath = active.inputPath;

    this.stageProcessLblEl.setText(s.process);
    this.stageProcessEl.setText(active.processLabel || this.stateLabel(active.state, s));

    this.stageOutputLblEl.setText(s.output);
    this.stageOutputEl.setText(active.outputLabel || "");
    this.currentOutputPath = active.outputPath;
  }

  private attachControlsObserver(): void {
    const controls = this.hostEl.querySelector(".graph-controls");
    if (!controls) return;
    this.controlsObserver = new MutationObserver(() => {
      const open = !controls.classList.contains("is-close");
      if (open && this.panelOpen) {
        this.setPanelOpen(false);
      }
    });
    this.controlsObserver.observe(controls, { attributes: true, attributeFilter: ["class"] });
  }

  public setRepairPhase(phase: "idle" | "scan" | "heal" | "blocked", botIds: string[] = []): void {
    this.repairPhase = phase;
    this.repairHighlightBots = new Set(botIds);
    this.cardsContainerEl.querySelectorAll<HTMLElement>(".t1p-card").forEach((card) => {
      const bid = card.dataset.botId || "";
      const hit = phase !== "idle" && (this.repairHighlightBots.size === 0 || this.repairHighlightBots.has(bid));
      card.toggleClass("ap-card-repair-scan", hit && phase === "scan");
      card.toggleClass("ap-card-repair-heal", hit && phase === "heal");
      card.toggleClass("ap-card-repair-shield", hit && phase === "blocked");
    });
  }

  private toggleLangPopover(anchor?: HTMLElement): void {
    if (this.langPopoverOpen) {
      this.closeLangPopover();
      this.syncPopoverListeners();
      return;
    }
    if (!this.panelOpen) this.setPanelOpen(true);
    this.closeOtherPopovers("lang");
    this.langPopoverOpen = true;
    const pop = this.portalRootEl.createDiv({ cls: "ap-lang-popover", attr: { role: "menu" } });
    pop.addEventListener("click", (e) => e.stopPropagation());
    const curLang = resolveLang(this.cb.getSettings().language);
    for (const item of SUPPORTED_LANGS) {
      const btn = pop.createDiv({
        cls: `ap-lang-opt${item.code === curLang ? " is-active" : ""}`,
        text: item.nativeName,
        attr: { role: "button", tabindex: "0", "data-lang": item.code, "aria-pressed": item.code === curLang ? "true" : "false" },
      });
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        this.closeLangPopover();
        this.syncPopoverListeners();
        this.cb.onSelectLanguage?.(item.code);
      });
      btn.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          ev.stopPropagation();
          btn.click();
        }
      });
    }
    this.langPopoverEl = pop;
    this.openPortalPopover(pop, anchor || this.controls.get("lang")?.el);
  }

  private closeLangPopover(): void {
    this.langPopoverOpen = false;
    if (this.langPopoverEl) {
      this.langPopoverEl.remove();
      this.langPopoverEl = null;
    }
    this.syncDomState();
  }

  public destroy(): void {
    this.popoverCleanup?.();
    this.popoverCleanup = null;
    if (this.cleanupDragListeners) {
      this.cleanupDragListeners();
      this.cleanupDragListeners = null;
    }
    if (this.cleanupOutsideClick) {
      this.cleanupOutsideClick();
      this.cleanupOutsideClick = null;
    }
    if (this.orbStageEl && this.orbStageEl.parentElement && this.orbStageEl.parentElement !== this.dockEl) {
      this.orbStageEl.remove();
    }
    if (this.orbPanelEl && this.orbPanelEl.parentElement && this.orbPanelEl.parentElement !== this.orbStageEl) {
      this.orbPanelEl.remove();
    }
    this.snapGuideEl?.remove();
    this.snapGuideEl = null;
    if (this.rankFlushTimer !== null) {
      window.clearTimeout(this.rankFlushTimer);
      this.rankFlushTimer = null;
    }
    for (const t of this.flipTimers.values()) window.clearTimeout(t);
    this.flipTimers.clear();
    this.controlsObserver?.disconnect();
    this.controlsObserver = null;
    this.closeLangPopover();
    this.dockEl.remove();
    this.legendEl?.remove();
    this.replayBarEl?.remove();
    this.bottomEl.remove();
    this.trailPopoverEl.remove();
    this.healthPopoverEl.remove();
    this.missingLinkPopoverEl.remove();
    this.nodeTracePopoverEl.remove();
    this.morePopoverEl.remove();
    this.portalRootEl.remove();
    this.soloPillEl.remove();
  }
}
