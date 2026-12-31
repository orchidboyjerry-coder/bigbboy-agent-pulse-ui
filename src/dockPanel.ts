import { kernel } from "./pulseKernel";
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
import { monitorString, monitorTitle } from "./monitorI18n";
import { getPhase2Strings } from "./featureI18n";
import {
  AVATAR_GROUPS,
  classifyActorSource,
  computeLoadRatio,
  effectiveFlags,
  effectiveSources,
  groupOfSource,
  isBlockedOrAwaiting,
  layoutGroups,
  actorStatus,
  type ActorStatus,
  type AvatarGroup,
  type GroupLayoutItem,
} from "./phase2Ecosystem";
import type { Phase3Avatar } from "./phase3Radar";
import { activityBars } from "./v25Model";
import { getV24Strings, resolveV24Lang } from "./v24I18n";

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
  getOfflineBotIds?: () => Set<string>;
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
  onMonitor?: (id?: string) => void;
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
  /** Phase 2: top-level vault folders, used for non-AI domain avatars when the roster is empty. */
  getDomainFolders?: () => string[];
  /** Phase 3: platform / device / channel avatars from the local engineering radar. */
  getPhase3Avatars?: () => Phase3Avatar[];
}

type OrbAction = "monitor" | "fit" | "test" | "mode" | "healthCenter" | "lang" | "more" | "trail" | "heat" | "audit" | "repair" | "replay" | "zen" | "report" | "patrol" | "healthMarkers";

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

// A heartbeat often changes no visible text at all. Preserve the host's text
// nodes, focus and MutationObservers when that is the case.
function syncText(el: HTMLElement, value: string): void {
  if (el.textContent !== value) el.setText(value);
}

function syncAttr(el: HTMLElement, name: string, value: string): void {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

export class DockPanel {
  private disposed = false;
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
  private repairHighlightBots = new Set<string>();
  private controls = new Map<OrbAction, OrbControlDom>();
  private lastTestIconState: boolean | null = null;

  private cardsContainerEl: HTMLElement;
  private bottomTabsEl: HTMLElement;
  private readonly tabs = new Map<string, HTMLElement>();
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
  private readonly checkTimers = new Map<string, number>();
  private popoverTimer?: number;
  private dragClickTimer?: number;

  private dockMode: DockMode = "mini";
  private trailOpen = false;
  private lastRosterSignature = "";
  private p2GroupHeaders = new Map<AvatarGroup, HTMLElement>();
  private p2Expanded: Partial<Record<AvatarGroup, boolean>> = {};
  private p2DomainAgents: AgentProfile[] = [];
  private p3AvatarById = new Map<string, Phase3Avatar>();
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
  private currentInputPath = "";
  private currentOutputPath = "";
  private healthOpen = false;
  private lastHealthKey = "";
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
    // Keep demo status explicit. The other actions have localized names and tooltips.
    this.addOrbControl(orbRowEl, "test", "play", "t1p-orb-pill");
    orbRowEl.createSpan({ cls: "t1p-orb-sep" });
    if (this.cb.onMonitor) this.addOrbControl(orbRowEl, "monitor", "activity", "t1p-orb-chip");
    this.addOrbControl(orbRowEl, "fit", "scan", "t1p-orb-chip");
    this.addOrbControl(orbRowEl, "mode", "layout-grid", "t1p-orb-chip");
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
        window.clearTimeout(this.dragClickTimer);
        this.dragClickTimer = window.setTimeout(() => { this.suppressNextClick = false; }, 140);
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

  private addOrbControl(row: HTMLElement, key: OrbAction, icon: string, kind: string): void {
    const el = row.createDiv({
      cls: `${kind} t1p-orb-${key}`,
      attr: { role: "button", tabindex: "0" },
    });
    const iconEl = el.createSpan({ cls: "t1p-orb-ctl-icon", attr: { "aria-hidden": "true" } });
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
        if (!e.repeat) this.handleOrbAction(key);
      }
    });
    this.controls.set(key, { el, iconEl, labelEl });
  }

  private handleOrbAction(key: OrbAction): void {
    switch (key) {
      case "monitor":
        this.setPanelOpen(false);
        this.cb.onMonitor?.(this.cb.getFocusedBotId() ?? undefined);
        break;
      case "fit":
        this.cb.onFitTribes();
        break;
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
          // The host close handler also clears the audit flag. Read its committed state.
          if (this.cb.getSettings().showHealthAudit) this.cb.onToggleOverlayFlag("showHealthAudit");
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
      this.orbStageEl.toggleClass("t1p-orb-in-controls", true);
      this.orbPanelEl.toggleClass("t1p-orb-panel-portal", true);
      this.dockEl.toggleClass("has-embedded-orb", true);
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
      this.orbStageEl.toggleClass("t1p-orb-in-controls", false);
      this.orbPanelEl.toggleClass("t1p-orb-panel-portal", false);
      this.orbPanelEl.style.removeProperty("top");
      this.orbPanelEl.style.removeProperty("right");
      this.dockEl.toggleClass("has-embedded-orb", false);
      if (this.panelOpen) this.positionOrbPanelPortal();
    }
  }

  private positionOrbPanelPortal(): void {
    const hostRect = this.hostEl.getBoundingClientRect();
    if (!this.orbPanelEl.hasClass("t1p-orb-panel-portal")) {
      const stage = this.orbStageEl.getBoundingClientRect();
      const room = this.dockEl.hasClass("is-left") ? hostRect.right - stage.left : stage.right - hostRect.left;
      this.orbPanelEl.style.setProperty("--t1p-orb-room", `${Math.max(0, room - 8)}px`);
      return;
    }
    const orbRect = this.orbCoreEl.getBoundingClientRect();
    const controls = this.hostEl.querySelector<HTMLElement>(".graph-controls");
    const ctrlRect = controls ? controls.getBoundingClientRect() : orbRect;
    if (hostRect.width <= 0 || orbRect.height <= 0) return;
    const centerY = Math.round(orbRect.top - hostRect.top + orbRect.height * 0.5);
    const rightOffset = Math.max(48, Math.round(hostRect.right - ctrlRect.left + 10));
    this.orbPanelEl.style.setProperty("--t1p-orb-room", `${Math.max(0, hostRect.width - rightOffset - 8)}px`);
    this.orbPanelEl.style.top = `${centerY}px`;
    this.orbPanelEl.style.right = `${rightOffset}px`;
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
    win.clearTimeout(this.popoverTimer);
    this.popoverTimer = win.setTimeout(() => {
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
      btn.setAttribute("title", it.label);
      btn.setAttribute("aria-label", it.label);
      if (it.action !== "report") btn.setAttribute("aria-pressed", String(it.active));
      const ic = btn.createSpan({ cls: "t1p-more-ic", attr: { "aria-hidden": "true" } });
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
      this.dockEl.toggleClass("is-idle-dim", false);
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
    const key = JSON.stringify([resolveLang(this.cb.getSettings().language), this.cb.getVersion(), this.cb.isTestLoopRunning(),
      info.listening, info.port, info.error, Math.floor(info.lastPacketAt / 1000), info.jsonlEnabled,
      info.realActive, info.testActive, info.stalledCount]);
    if (this.lastHealthKey === key && this.healthPopoverEl.firstElementChild) return;
    this.lastHealthKey = key;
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

  private handoffBots = new Set<string>();

  /** Expand idle avatars that are endpoints of a live handoff trace. */
  public setHandoffBots(next: Set<string>): void {
    if (next.size === this.handoffBots.size && Array.from(next).every(id => this.handoffBots.has(id))) return;
    this.handoffBots = new Set(next);
    // Handoff membership changes the size and rank of idle cards together.
    this.syncDomState();
  }

  private layoutHold = false;
  private layoutDeferred = false;

  /** Keep avatar order still while a circuit trace is live; deferred reordering runs on release. */
  public setLayoutHold(hold: boolean): void {
    if (hold === this.layoutHold) return;
    this.layoutHold = hold;
    if (hold) {
      for (const [id, el] of this.cardEls) this.cancelFlip(id, el);
    } else if (this.layoutDeferred) {
      this.layoutDeferred = false;
      this.syncDomState();
    }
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
      case "unknown": return "—";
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
    const trail = this.cb.getActivityTrail();
    const s = this.str();
    for (const [id, sess] of sessions.entries()) {
      const el = this.elapsedEls.get(id);
      if (el) syncText(el, formatElapsed(sess.startedAt, now));
      const card = this.cardEls.get(id);
      if (card) {
        card.toggleClass("is-stalled", sess.isStalled);
        this.syncActivityBars(card, id, sess, trail, now);
        if (sess.isStalled) {
          const badge = this.badgeEls.get(id);
          if (badge) syncText(badge, s.stalledLabel);
        }
      }
    }
    this.refreshIdleDim();
    if (this.healthOpen) this.renderHealthPopover();
  }

  public syncDomState(): void {
    // Closing popovers during teardown must not mount the controls again.
    if (this.disposed) return;
    const s = this.str();
    const settings = this.cb.getSettings();
    const agents = this.phase2DisplayAgents(this.cb.getAgents());
    const sessions = this.cb.getActiveSessions();
    const testing = this.cb.isTestLoopRunning();
    const health = this.cb.getHealthInfo();

    this.applyDockClasses();

    // Update frosted control orb
    const activeCount = sessions.size;
    this.orbCoreEl.toggleClass("is-busy", activeCount > 0);
    this.orbCoreEl.toggleClass("is-testing", testing);
    syncText(this.orbCountEl, String(activeCount));
    const rt = getRuntimeStrings(settings.language);
    syncAttr(this.orbCoreEl, "title",
      `${s.dockTitle} v${this.cb.getVersion()} (${activeCount > 0 ? rt.orbActiveSuffix(activeCount) : s.idle})`
    );

    this.orbStatusDotEl.toggleClass("is-ok", health.listening && health.stalledCount === 0);
    this.orbStatusDotEl.toggleClass("is-warn", health.listening && health.stalledCount > 0);
    this.orbStatusDotEl.toggleClass("is-err", !health.listening);

    const isExpanded = this.dockMode === "full";

    syncAttr(this.orbCoreEl, "aria-label", this.orbCoreEl.title);
    syncAttr(this.orbPanelEl, "aria-label", s.dockTitle);
    const ctlMonitor = this.controls.get("monitor");
    if (ctlMonitor) syncAttr(ctlMonitor.el, "title", monitorTitle(settings.language));
    const ctlFit = this.controls.get("fit");
    if (ctlFit) syncAttr(ctlFit.el, "title", monitorString(settings.language, "fit"));
    const ctlTest = this.controls.get("test");
    if (ctlTest) {
      syncText(ctlTest.labelEl, testing ? s.stopTest : s.testPulse);
      ctlTest.el.toggleClass("is-active", testing);
      syncAttr(ctlTest.el, "aria-pressed", String(testing));
      ctlTest.el.toggleClass("is-running", testing);
      syncAttr(ctlTest.el, "title", testing ? s.stopTestTitle : s.testPulseTitle);
      if (this.lastTestIconState !== testing) {
        setIcon(ctlTest.iconEl, testing ? "square" : "play");
        this.lastTestIconState = testing;
      }
    }
    const ctlMode = this.controls.get("mode");
    if (ctlMode) {
      syncText(ctlMode.labelEl, isExpanded ? s.mini : s.expand);
      ctlMode.el.toggleClass("is-active", isExpanded);
      syncAttr(ctlMode.el, "title", ctlMode.labelEl.textContent + " · " + s.miniTitle);
      syncAttr(ctlMode.el, "aria-pressed", String(isExpanded));
    }
    const ctlTrail = this.controls.get("trail");
    if (ctlTrail) {
      syncText(ctlTrail.labelEl, s.tabTrail);
      ctlTrail.el.toggleClass("is-active", this.trailOpen);
    }
    const ctlHeat = this.controls.get("heat");
    if (ctlHeat) {
      syncText(ctlHeat.labelEl, s.toggleHeatmap);
      ctlHeat.el.toggleClass("is-active", Boolean(settings.showHeatmap));
    }
    const ext = getExtStrings(settings.language);
    const ctlAudit = this.controls.get("audit");
    if (ctlAudit) {
      syncText(ctlAudit.labelEl, ext.auditShort);
      ctlAudit.el.toggleClass("is-active", Boolean(settings.showHealthAudit));
      syncAttr(ctlAudit.el, "title", ext.auditTitle);
    }
    const reportBtn = this.trailPopoverEl.querySelector<HTMLElement>(".t1p-trail-report-btn");
    if (reportBtn) syncText(reportBtn, ext.ctxReport);
    if (this.replayBarEl) {
      const replaying = this.cb.isReplaying();
      this.replayBarEl.toggleClass("is-hidden", !replaying);
      if (replaying) {
        const prog = Math.round(this.cb.getReplayProgress() * 100);
        if (this.replaySliderEl) this.replaySliderEl.value = String(prog);
        if (this.replayTimeEl) syncText(this.replayTimeEl, `${prog}%`);
        if (this.replayPauseBtn) {
          syncText(this.replayPauseBtn, this.cb.isReplayPaused?.() ? ext.replayPlay : ext.replayPause);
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
              : 0;
            const hPx = Math.max(4, Math.round(4 + ratio * 14));
            bar.style.height = `${hPx}px`;
            bar.toggleClass("is-played", bi < playedIdx);
          }
        }
        if (this.replayTabDemoBtn) {
          syncText(this.replayTabDemoBtn, rt.replayTabDemo);
          this.replayTabDemoBtn.toggleClass("is-active", this.cb.isTestLoopRunning());
        }
        if (this.replayTabSetupBtn) {
          syncText(this.replayTabSetupBtn, rt.replayTabSetup);
          this.replayTabSetupBtn.toggleClass("is-active", this.healthOpen);
        }
        if (this.replayTabLangBtn) {
          syncText(this.replayTabLangBtn, rt.replayTabLang);
          this.replayTabLangBtn.toggleClass("is-active", Boolean(this.langPopoverEl));
        }
      }
    }
    const ctlHealth = this.controls.get("healthCenter");
    if (ctlHealth) {
      const active = Boolean(this.cb.isRepairModeOpen?.()) || Boolean(settings.showHealthAudit);
      syncText(ctlHealth.labelEl, rt.healthCenter);
      ctlHealth.el.toggleClass("is-active", active);
      syncAttr(ctlHealth.el, "title", rt.healthCenterTitle);
      syncAttr(ctlHealth.el, "aria-pressed", String(active));
    }
    const ctlMore = this.controls.get("more");
    if (ctlMore) {
      const anyMoreActive =
        this.morePopoverOpen ||
        this.trailOpen ||
        Boolean(settings.showHeatmap) ||
        this.cb.isReplaying() ||
        this.cb.isPresentationMode();
      syncText(ctlMore.labelEl, rt.moreViews);
      ctlMore.el.toggleClass("is-active", anyMoreActive);
      syncAttr(ctlMore.el, "title", rt.moreViewsTitle);
      syncAttr(ctlMore.el, "aria-expanded", this.morePopoverOpen ? "true" : "false");
    }
        const ctlRepair = this.controls.get("repair");
    if (ctlRepair) {
      const repairOpen = this.cb.isRepairModeOpen?.() ?? false;
      syncText(ctlRepair.labelEl, getFeatureStrings(resolveLang(settings.language)).orbRepair);
      ctlRepair.el.toggleClass("is-active", repairOpen);
      syncAttr(ctlRepair.el, "title", getFeatureStrings(resolveLang(settings.language)).orbRepairTitle);
    }
    const ctlLang = this.controls.get("lang");
    if (ctlLang) {
      const curCode = resolveLang(settings.language);
      const curMeta = SUPPORTED_LANGS.find((l) => l.code === curCode) || SUPPORTED_LANGS[0];
      syncText(ctlLang.labelEl, curMeta.shortLabel);
      syncAttr(ctlLang.el, "title", getFeatureStrings(curCode).orbLangTitle + " · " + curMeta.shortLabel);
      ctlLang.el.toggleClass("is-active", this.langPopoverOpen);
      syncAttr(ctlLang.el, "aria-expanded", this.langPopoverOpen ? "true" : "false");
    }
    const ctlReplay = this.controls.get("replay");
    if (ctlReplay) {
      const replaying = this.cb.isReplaying();
      const prog = Math.round(this.cb.getReplayProgress() * 100);
      syncText(ctlReplay.labelEl, replaying && prog > 0 ? `${s.replay} ${prog}%` : s.replay);
      ctlReplay.el.toggleClass("is-active", replaying);
      syncAttr(ctlReplay.el, "title", s.replayTitle);
    }
    const ctlZen = this.controls.get("zen");
    if (ctlZen) {
      const zen = this.cb.isPresentationMode();
      syncText(ctlZen.labelEl, s.zenMode);
      ctlZen.el.toggleClass("is-active", zen);
      syncAttr(ctlZen.el, "title", s.zenModeTitle);
    }

    for (const { el, labelEl } of this.controls.values()) {
      syncAttr(el, "aria-label", el.title || labelEl.textContent || "");
    }
    const focusedId = this.cb.getFocusedBotId();
    const focusedAgent = focusedId ? agents.find((a) => a.id === focusedId) : null;
    if (focusedAgent) syncText(this.soloPillEl, `${s.soloPillLabel(focusedAgent.name)} ×`);
    this.soloPillEl.toggleClass("is-hidden", !focusedAgent);
    this.refreshIdleDim();

    const trailTitle = this.trailPopoverEl.querySelector<HTMLElement>(".t1p-pop-title");
    if (trailTitle) syncText(trailTitle, s.tabTrail);

    this.rebuildCardsIfNeeded(agents, s, health.port);
    this.updateCardsState(agents, sessions, s);
    if (this.trailOpen) this.rebuildTrailIfNeeded(s);
    this.updateBottomStrip(sessions, s);
    if (this.healthOpen) this.renderHealthPopover();
  }

  /** Phase 2: hide disabled avatar sources; with zero AI agents, fall back to non-AI domain/folder avatars. */
  private phase2DisplayAgents(agents: AgentProfile[]): AgentProfile[] {
    const st = this.cb.getSettings();
    const srcs = effectiveSources(st);
    let base = agents;
    if (agents.length === 0 && srcs.domain !== false && this.cb.getDomainFolders) {
      const folders = this.cb.getDomainFolders().slice(0, 12);
      const key = folders.join("|");
      if (key !== this.p2DomainAgents.map((a) => a.name).join("|")) {
        this.p2DomainAgents = folders.map((f) => ({
          id: "domain:" + f,
          name: f,
          duty: "",
          avatarUrl: "",
          color: "#0891b2",
          accentRgb: "8, 145, 178",
        }));
      }
      base = this.p2DomainAgents;
    }
    const list = base.filter(a => srcs[classifyActorSource(a)]);
    const p3 = this.cb.getPhase3Avatars ? this.cb.getPhase3Avatars() : [];
    this.p3AvatarById = new Map(p3.map((a) => [a.id, a]));
    for (const a of p3) {
      if (!srcs[classifyActorSource(a)]) continue;
      if (list.some((x) => x.id === a.id)) continue;
      const color = a.kind === "github" ? "#334155" : a.kind === "host" ? "#0891b2" : a.kind === "process" ? "#059669" : "#d97706";
      const rgb = a.kind === "github" ? "51, 65, 85" : a.kind === "host" ? "8, 145, 178" : a.kind === "process" ? "5, 150, 105" : "217, 119, 6";
      list.push({ id: a.id, name: a.name, duty: a.detail, avatarUrl: "", color, accentRgb: rgb });
    }
    return list;
  }

  private phase2StatusOf(agent: AgentProfile, sess: BotSession | undefined): ActorStatus {
    if (!sess && this.handoffBots.has(agent.id)) return "active";
    const p3 = this.p3AvatarById.get(agent.id);
    if (p3 && !sess) return p3.status;
    return actorStatus(!!sess, !!sess?.isError, !!sess && isBlockedOrAwaiting({
      state: sess.state, status_text: sess.statusText, process_label: sess.processLabel
    }), !!sess?.isStalled, this.patrolByBot.has(agent.id));
  }

  /** Phase 2 grouped collapsible avatar bar + blocked badge + load ring. Uses CSS order so FLIP reordering stays intact. */
  private applyPhase2Layout(agents: AgentProfile[], sessions: Map<string, BotSession>): void {
    const st = this.cb.getSettings();
    const flags = effectiveFlags(st);
    const Q = getPhase2Strings(st.language);
    const items: GroupLayoutItem[] = [];
    const full = (id: string) => sessions.has(id) || this.handoffBots.has(id) || this.patrolByBot.has(id);
    for (const a of agents) {
      items.push({ id: a.id, source: classifyActorSource(a), status: this.phase2StatusOf(a, sessions.get(a.id)) });
    }
    // v25: dormant avatars stay visible as a compact row unless the group is folded.
    const shown: Partial<Record<AvatarGroup, boolean>> = {};
    for (const g of AVATAR_GROUPS) shown[g] = this.p2Expanded[g] !== false;
    const groups = layoutGroups(items, shown, flags.groupedBar);
    const V = getV24Strings(resolveV24Lang(st.language, document.documentElement.lang || ""));
    const offline = this.cb.getOfflineBotIds?.() || new Set<string>();
    const trail = this.cb.getActivityTrail();
    const now = Date.now();
    const visible = new Set<string>();
    for (const g of groups) for (const it of g.visible) visible.add(it.id);

    // Group headers (siblings of cards, positioned with CSS order)
    for (const g of AVATAR_GROUPS) {
      const layout = groups.find((x) => x.group === g);
      let h = this.p2GroupHeaders.get(g);
      if (!flags.groupedBar || !layout) {
        if (h) { h.remove(); this.p2GroupHeaders.delete(g); }
        continue;
      }
      if (!h) {
        h = this.cardsContainerEl.createDiv({ cls: "t1p-p2-group", attr: { "data-group": g, role: "button", tabindex: "0" } });
        const ico = h.createSpan({ cls: "t1p-v25-group-ico" });
        setIcon(ico, g === "aiTeam" ? "users" : g === "localTools" ? "wrench" : g === "external" ? "plug" : "monitor");
        h.createSpan({ cls: "t1p-p2-group-name" });
        h.createSpan({ cls: "t1p-p2-group-count" });
        const toggle = () => {
          this.p2Expanded[g] = this.p2Expanded[g] === false;
          this.syncDomState();
        };
        h.addEventListener("click", (e) => { e.stopPropagation(); toggle(); });
        h.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); if (!e.repeat) toggle(); } });
        this.p2GroupHeaders.set(g, h);
      }
      const gi = AVATAR_GROUPS.indexOf(g);
      h.style.order = String(kernel().dock_order(gi, +layout.visible.some(it => full(it.id)), 1, 0, 0));
      h.toggleClass("has-alert", layout.hasAlert);
      const expanded = this.p2Expanded[g] !== false;
      h.toggleClass("is-expanded", expanded);
      const nameEl = h.querySelector<HTMLElement>(".t1p-p2-group-name");
      const countEl = h.querySelector<HTMLElement>(".t1p-p2-group-count");
      const gkey = ("g_" + g) as "g_aiTeam" | "g_localTools" | "g_external" | "g_devices";
      if (nameEl) syncText(nameEl, Q[gkey]);
      if (countEl) {
        syncText(countEl, layout.collapsedCount > 0 ? Q.dormant(layout.collapsedCount) : String(layout.items.length));
      }
      syncAttr(h, "title", expanded ? Q.collapse : Q.expand);
      syncAttr(h, "aria-expanded", expanded ? "true" : "false");
    }

    for (const it of items) {
      const card = this.cardEls.get(it.id);
      if (!card) continue;
      const gi = AVATAR_GROUPS.indexOf(groupOfSource(it.source));
      const cs = sessions.get(it.id);
      const awaitingDecision = Boolean(cs && !cs.isError && isBlockedOrAwaiting({ state: cs.state, status_text: cs.statusText, process_label: cs.processLabel }));
      const urgent = it.status === "alert" || it.status === "blocked" || awaitingDecision;
      const nextOrder = String(kernel().dock_order(flags.groupedBar ? gi : 0, +full(it.id), 0, +urgent, +!!cs));
      if (card.style.order !== nextOrder) {
        // Never carry a transform from the previous row into a different band.
        this.cancelFlip(it.id, card);
        card.style.order = nextOrder;
      }
      card.toggleClass("is-awaiting", awaitingDecision);
      const hostOff = Boolean(this.p3AvatarById.get(it.id)?.detail.startsWith("offline"));
      const isOff = !cs && (offline.has(it.id) || hostOff);
      card.toggleClass("is-offline", isOff);
      if (isOff) syncAttr(card, "title", V.offline);
      else if (card.dataset.v25off) card.removeAttribute("title");
      if (isOff) syncAttr(card, "data-v25off", "1"); else if (card.dataset.v25off) delete card.dataset.v25off;
      this.syncActivityBars(card, it.id, cs, trail, now);
      syncAttr(card, "data-source", it.source);
      syncAttr(card, "data-group", groupOfSource(it.source));
      card.toggleClass("t1p-p2-hidden", !visible.has(it.id));
      card.toggleClass("t1p-p2-dormant", it.status === "dormant");

      // Phase 3: version / status badge and health ring on platform avatars
      const p3 = this.p3AvatarById.get(it.id);
      let p3Badge = card.querySelector<HTMLElement>(":scope > .t1p-p3-badge");
      if (p3 && !p3Badge) p3Badge = card.createSpan({ cls: "t1p-p3-badge" });
      if (p3Badge) {
        p3Badge.toggleClass("is-hidden", !p3);
        if (p3) {
          syncText(p3Badge, p3.badge);
          syncAttr(p3Badge, "title", p3.name + " \u00b7 " + p3.detail);
          p3Badge.toggleClass("is-alert", p3.status === "alert");
          p3Badge.toggleClass("is-dormant", p3.status === "dormant");
        }
      }
      if (p3) {
        const wrap = card.querySelector<HTMLElement>(":scope > .t1p-p2-avatar-wrap");
        let hr = wrap?.querySelector<HTMLElement>(":scope > .t1p-p3-health") || null;
        if (wrap && p3.health !== null && !hr) hr = wrap.createSpan({ cls: "t1p-p3-health" });
        if (hr) {
          hr.toggleClass("is-hidden", p3.health === null);
          hr.toggleClass("is-bad", p3.health === 0);
        }
      }

      const sess = sessions.get(it.id);
      // Blocked / awaiting-decision pulsing badge
      let badge = card.querySelector<HTMLElement>(".t1p-p2-blocked");
      const showBlocked = flags.blockedBadge && awaitingDecision;
      if (showBlocked && !badge) {
        const host = card.querySelector<HTMLElement>(":scope > .t1p-p2-avatar-wrap") || card;
        badge = host.createSpan({ cls: "t1p-p2-blocked" });
      }
      if (badge) {
        badge.toggleClass("is-hidden", !showBlocked);
        if (showBlocked) {
          const awaiting = sess?.state === "waiting";
          syncText(badge, "?");
          syncAttr(badge, "title", awaiting ? Q.awaiting : Q.blocked);
          syncAttr(badge, "aria-label", awaiting ? Q.awaiting : Q.blocked);
        }
      }

      // Outer load / quota ring
      const avatar = card.querySelector<HTMLElement>(":scope > .t1p-p2-avatar-wrap");
      if (avatar) {
        let ring = avatar.querySelector<HTMLElement>(":scope > .t1p-p2-load");
        const targets = sess ? new Set([...(sess.readTargets || []), ...(sess.writeTargets || []), ...(sess.targetQueries || [])]).size : 0;
        const showRing = flags.loadRing && Boolean(sess) && targets > 0;
        if (showRing && !ring) ring = avatar.createSpan({ cls: "t1p-p2-load" });
        if (ring) {
          ring.toggleClass("is-hidden", !showRing);
          if (showRing) {
            const ratio = computeLoadRatio({ activeTargets: Math.max(1, targets) });
            ring.style.setProperty("--p2-load", String(Math.round(ratio * 360)));
            ring.style.setProperty("--p2-load-color", sess?.isError ? "var(--v25-err)" : sess?.direction === "write" ? "var(--v25-write)" : "var(--v25-read)");
            syncAttr(ring, "title", "◎ × " + targets + " · " + sess!.state);
          }
        }
      }
    }
  }

  private syncActivityBars(card: HTMLElement, id: string, sess: BotSession | undefined, trail: ActivityRecord[], now: number): void {
    let bars = card.querySelector<HTMLElement>(":scope > .t1p-v25-bars");
    if (!sess) {
      bars?.remove();
      return;
    }
    if (!bars) {
      bars = card.createDiv({ cls: "t1p-v25-bars", attr: { "aria-hidden": "true" } });
      for (let i = 0; i < 8; i++) bars.createSpan({ cls: "t1p-v25-bar" });
    }
    bars.toggleClass("is-write", sess.direction === "write");
    const vals = activityBars(trail, id, now);
    Array.from(bars.children).forEach((c, i) => {
      (c as HTMLElement).style.height = (sess.isStalled ? 2 : 2 + Math.round(vals[i] * 14)) + "px";
    });
  }

  private rebuildCardsIfNeeded(agents: AgentProfile[], s: I18nStrings, port: number): void {
    const sig = agents.map((a) => `${a.id}|${a.name}|${a.avatarUrl}|${a.color}`).join(";");
    if (sig === this.lastRosterSignature) return;
    this.lastRosterSignature = sig;
    this.lastCardOrderKey = "";
    for (const t of this.flipTimers.values()) window.clearTimeout(t);
    this.flipTimers.clear();
    for (const t of this.checkTimers.values()) window.clearTimeout(t);
    this.checkTimers.clear();

    this.cardsContainerEl.empty();
    this.p2GroupHeaders.clear();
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
      const p2AvatarWrap = card.createDiv({ cls: "t1p-p2-avatar-wrap" });
      const avatarWrap = p2AvatarWrap.createDiv({ cls: "t1p-avatar" });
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

      if (this.cb.onToggleFollowBot) {
        const follow = card.createDiv({ cls: "t1p-follow", attr: { role: "button", tabindex: "0" } });
        setIcon(follow, "crosshair");
        follow.addEventListener("dblclick", (e) => e.stopPropagation());
        follow.addEventListener("click", (e) => {
          e.stopPropagation();
          if (e.detail < 2) this.cb.onToggleFollowBot?.(agent.id);
        });
        follow.addEventListener("keydown", (e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) follow.click();
        });
      }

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
            .setIcon("user").setTitle(ext.ctxSolo)
            .setChecked(this.cb.getFocusedBotId() === agent.id)
            .onClick(() => this.cb.onToggleSoloBot(agent.id));
        });
        if (targetNote) {
          menu.addItem((item) => {
            item.setIcon("locate").setTitle(ext.ctxFocus).onClick(() => {
              this.cb.onFlyToNote(targetNote);
              this.cb.onOpenNote(targetNote);
            });
          });
        }
        menu.addItem((item) => {
          item
            .setIcon("crosshair").setTitle(settings.followBotId === agent.id ? ext.ctxUnfollow : ext.ctxFollow)
            .setChecked(settings.followBotId === agent.id)
            .onClick(() => this.cb.onToggleFollowBot?.(agent.id));
        });
        menu.addItem((item) => {
          item
            .setIcon("volume-x").setTitle(ext.ctxMute)
            .setChecked(Boolean(this.cb.isBotMuted?.(agent.id)))
            .onClick(() => this.cb.onToggleMuteBot?.(agent.id));
        });
        menu.addSeparator();
        menu.addItem((item) => {
          item.setIcon("activity").setTitle(this.str().tabTrail).onClick(() => this.setTrailOpen(true));
        });
        menu.addItem((item) => {
          item.setIcon("copy").setTitle(ext.ctxReport).onClick(() => this.cb.onCopyDailyReport?.());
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
          window.clearTimeout(this.checkTimers.get(prevId));
          this.checkTimers.set(prevId, window.setTimeout(() => {
            this.checkTimers.delete(prevId);
            chk.remove();
          }, 1050));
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
      const on = this.handoffBots.has(agent.id);
      card.toggleClass("is-handoff", on);
      card.toggleClass("is-solo", focused === agent.id);
      card.toggleClass("is-dimmed", Boolean(focused && focused !== agent.id));
      card.toggleClass("is-error", Boolean(sess?.isError));
      card.toggleClass("is-waiting", sess?.state === "waiting");
      card.toggleClass("is-stalled", Boolean(sess?.isStalled));
      card.toggleClass("is-beam-dashed", false);
      card.toggleClass("is-beam-solid", Boolean(sess));

      const follow = card.querySelector<HTMLElement>(".t1p-follow");
      if (follow) {
        const settings = this.cb.getSettings();
        const ext = getExtStrings(settings.language);
        const on = settings.followBotId === agent.id;
        syncAttr(follow, "title", (on ? ext.ctxUnfollow : ext.ctxFollow) + " · " + agent.name);
        syncAttr(follow, "aria-label", follow.title);
        syncAttr(follow, "aria-pressed", String(on));
      }
      const sub = card.querySelector<HTMLElement>(".t1p-card-sub");
      if (sess) {
        syncText(badge, sess.isStalled ? s.stalledLabel : this.stateLabel(sess.state, s));
        syncText(elapsed, formatElapsed(sess.startedAt, now));
        const lang = this.cb.getSettings().language;
        if (sub) syncText(sub, resolveCapsuleWorkLine(sess, lang));
      } else if (isPatrolling) {
        const lang = this.cb.getSettings().language;
        syncText(badge, getExtStrings(lang).patrolBadge);
        syncText(elapsed, "");
        if (sub) syncText(sub, patrolPhrase(patrolIdx ?? 0, lang));
      } else {
        syncText(badge, s.idle);
        syncText(elapsed, "");
        if (sub) syncText(sub, "");
      }
    }

    // The Rust layout owns full/compact bands, even during a handoff hold.
    // Within a priority keep roster order: a heartbeat is not a promotion.
    this.applyPhase2Layout(agents, sessions);
    // Dynamic FLIP ranking (urgent error/waiting/stalled first -> active -> idle)
    const priority = (s?: BotSession) => kernel().actor_status(+!!s, +!!s?.isError,
      +(s?.state === "waiting"), +!!s?.isStalled, 0);
    const ranked = [...agents].sort((a, b) => priority(sessions.get(a.id)) - priority(sessions.get(b.id)));

    const orderKey = ranked.map((a) => a.id).join(",");
    const hasUrgent = ranked.some((a) => {
      const st = sessions.get(a.id);
      return Boolean(st && (st.isError || st.state === "waiting" || st.isStalled));
    });
    if (orderKey === this.lastCardOrderKey) return;
    if (this.layoutHold && this.lastCardOrderKey) {
      this.layoutDeferred = true;
      return;
    }
    const elapsed = now - this.lastRankAt;
    if (elapsed < 180 && !hasUrgent && this.lastCardOrderKey) {
      if (this.rankFlushTimer === null) {
        this.rankFlushTimer = window.setTimeout(() => {
          this.rankFlushTimer = null;
          if (!this.disposed) this.syncDomState(); // read current roster, never a stale permutation
        }, Math.max(30, 185 - elapsed));
      }
      return;
    }
    this.lastCardOrderKey = orderKey;
    this.lastRankAt = now;
    this.applyFlipOrder(ranked.map(a => a.id));
  }

  private cancelFlip(id: string, el: HTMLElement): void {
    const timer = this.flipTimers.get(id);
    if (timer === undefined) return;
    window.clearTimeout(timer);
    this.flipTimers.delete(id);
    el.removeClass("t1p-flip-animate");
    el.addClass("t1p-flip-no-transition");
    el.style.removeProperty("transform");
    void el.offsetHeight;
    el.removeClass("t1p-flip-no-transition");
  }

  private applyFlipOrder(orderedIds: string[]): void {
    const before = new Map<string, number>();
    for (const id of orderedIds) {
      const el = this.cardEls.get(id);
      if (!el) continue;
      this.cancelFlip(id, el);
      if (el.hasClass("is-idle")) continue;
      before.set(id, el.getBoundingClientRect().top);
    }
    for (const id of orderedIds) {
      const el = this.cardEls.get(id);
      if (el) this.cardsContainerEl.appendChild(el);
    }
    // Read all final positions before setting any transforms. Commit this group
    // in one layout pass so simultaneous moves keep the same visual timing.
    const moves: Array<{ id: string; el: HTMLElement; dy: number }> = [];
    for (const [id, oldTop] of before) {
      const el = this.cardEls.get(id)!;
      const dy = oldTop - el.getBoundingClientRect().top;
      if (Math.abs(dy) >= 1) moves.push({ id, el, dy });
    }
    if (!moves.length) return;
    for (const { el, dy } of moves) {
      el.removeClass("t1p-flip-animate");
      el.addClass("t1p-flip-no-transition");
      el.style.transform = `translateY(${dy}px)`;
    }
    void this.cardsContainerEl.offsetHeight;
    for (const { id, el } of moves) {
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
    // An inactive tab must release its listener too. Never retain an old session.
    for (const [id, pill] of this.tabs) {
      if (list.length > 1 && sessions.has(id)) continue;
      pill.remove();
      this.tabs.delete(id);
    }
    this.bottomEl.toggleClass("is-idle", !list.length);
    if (list.length === 0) {
      this.currentInputPath = "";
      this.currentOutputPath = "";
      return;
    }

    const focused = this.cb.getFocusedBotId();
    const active =
      (focused ? sessions.get(focused) : undefined) ||
      list.sort((a, b) => b.updatedAt - a.updatedAt)[0];

    if (list.length > 1) {
      let cursor = this.bottomTabsEl.firstElementChild;
      for (const { bot } of list) {
        const id = bot.id;
        let pill = this.tabs.get(id);
        if (!pill) {
          pill = this.bottomTabsEl.createEl("div", {
            cls: "t1p-btab", attr: { role: "button", tabindex: "0" },
          });
          pill.addEventListener("click", (e) => {
            e.stopPropagation();
            this.cb.onToggleSoloBot(id);
          });
          this.tabs.set(id, pill);
        }
        pill.toggleClass("is-active", id === active.bot.id);
        syncText(pill, bot.name);
        if (pill.style.getPropertyValue("--bot-color") !== bot.color) pill.style.setProperty("--bot-color", bot.color);
        if (cursor !== pill && (cursor || pill.nextElementSibling)) this.bottomTabsEl.insertBefore(pill, cursor);
        cursor = pill.nextElementSibling;
      }
    }

    const dirLabel = active.direction === "write" ? s.writeDir : s.readDir;
    syncText(this.stageBadgeEl,
      list.length > 1
        ? s.concurrentLabel(list.length, active.bot.name, dirLabel)
        : `${active.bot.name} · ${this.stateLabel(active.state, s)}`
    );
    this.stageBadgeEl.style.setProperty("--bot-color", active.isError ? "#dc2626" : active.bot.color);

    const hasInput = Boolean(active.inputPath);
    const hasOutput = Boolean(active.outputPath && active.outputPath !== active.inputPath);

    this.stageInputWrapEl.toggleClass("is-hidden", !hasInput);
    this.stageOutputWrapEl.toggleClass("is-hidden", !hasOutput);

    syncText(this.stageInputLblEl, s.input);
    syncText(this.stageInputEl, active.inputLabel || "");
    this.currentInputPath = active.inputPath;

    syncText(this.stageProcessLblEl, s.process);
    syncText(this.stageProcessEl, active.processLabel || this.stateLabel(active.state, s));

    syncText(this.stageOutputLblEl, s.output);
    syncText(this.stageOutputEl, active.outputLabel || "");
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
    this.disposed = true;
    (this.hostEl.ownerDocument.defaultView || window).clearTimeout(this.popoverTimer);
    window.clearTimeout(this.dragClickTimer);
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
    for (const t of this.checkTimers.values()) window.clearTimeout(t);
    this.checkTimers.clear();
    this.controlsObserver?.disconnect();
    this.controlsObserver = null;
    this.closeLangPopover();
    this.tabs.clear();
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
