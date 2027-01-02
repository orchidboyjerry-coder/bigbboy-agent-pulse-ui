import type {DemoActor} from "./demoActors";
import {groupHosts,type PeerView} from "./brainPeers";
import {PeerRail} from "./peerRail";
import {tr as opText} from "./operationI18n";
import { byteBuffer, kernel, plan } from "./pulseKernel";
import { GraphToolbar, graphViewport } from "./graphToolbar";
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
  NodeTouchEntry,
  type ToolbarPosition,
  basenameOf,
} from "./types";
import { patrolPhrase, resolveCapsuleWorkLine } from "./capsuleWork";
import { coreText } from "./coreI18n";
import { hostText } from "./hostI18n";
import type { HostSnapshot } from "./hostModel";
import { getPhase2Strings } from "./featureI18n";
import {
  classifyActorSource,
  computeLoadRatio,
  effectiveFlags,
  groupOfSource,
  isBlockedOrAwaiting,
  actorStatus,
  type ActorStatus,
  type GroupLayoutItem,
} from "./phase2Ecosystem";
import { activityBars } from "./v25Model";
import { getV24Strings, resolveV24Lang } from "./v24I18n";

export interface DockPanelCallbacks {
  getOfflineBotIds?: () => Set<string>;
  getVersion: () => string;
  getSettings: () => ConstellationSettings;
  getActiveAgents: () => AgentProfile[];
  getHosts?: () => readonly HostSnapshot[];
  getPeers?:()=>PeerView|undefined;
  openPeer?:(id:string)=>void;
  getActiveSessions: () => Map<string, BotSession>;
  getActivityTrail: () => ActivityRecord[];
  getFocusedBotId: () => string | null;
  isTestLoopRunning: () => boolean;
  isReplaying: () => boolean;
  getReplayProgress: () => number;
  isPresentationMode: () => boolean;
  isFrozen: () => boolean;
  onTogglePresentationMode: () => void;
  onFitTribes: () => void;
  onScan: () => void;
  onToggleTest?:()=>void;
  onOperations?:()=>void;
  onApplyPreset: (preset: GraphLayoutPreset | "restore") => void;
  onToggleFreeze: () => void;
  onReplay: (taskId?: string) => void;
  onToggleOverlayFlag: (flag: "showHeatmap" | "showOrphans" | "showMissingLinks" | "showHealthAudit") => void;
  onToggleSoloBot: (botId: string) => void;
  onHoverBot: (botId: string | null) => void;
  onFlyToNote: (nodePath: string) => void;
  onOpenNote: (nodePath: string) => void;
  onPersistDockMode: (mode: DockMode) => void;
  onDockModeChanged: () => void;
  onToggleAuditSubFlag?: (sub: "auditShowOrphans" | "auditShowMissingLinks" | "auditShowBrokenStale" | "auditShowConflicts" | "auditShowBloated") => void;
  onToggleFollowBot?: (botId: string) => void;
  isFollowingBot?: (botId: string) => boolean;
  onToggleMuteBot?: (botId: string) => void;
  isBotMuted?: (botId: string) => boolean;
  onCopyDailyReport?: () => void;
  onSaveDailyReport?: () => void;
  isReplayPaused?: () => boolean;
  onReplayTogglePause?: () => void;
  onReplaySeek?: (fraction: number) => void;
  onReplayStop?: () => void;
  onSetDockSide?: (side: "left" | "right") => void;
  onToolbarPosition?: (position: ToolbarPosition) => void;
  onToggleRepair?: () => void;
  isRepairModeOpen?: () => boolean;
  onToggleIdlePatrol?: () => void;
  onToggleNodeHealthMarkers?: () => void;
  onSelectLanguage?: (lang: LangCode) => void;
}

type OrbAction = "test" | "operations" | "fit" | "mode" | "healthCenter" | "lang" | "more" | "trail" | "heat" | "replay" | "zen" | "report" | "patrol" | "healthMarkers";

interface OrbControlDom {
  icon: string;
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

const iconSources = new WeakMap<HTMLElement, string>();
export function syncHostIcon(el: HTMLElement, host: HostSnapshot): void {
  const icon = /^data:image\/png;base64,/i.test(host.icon) ? host.icon : "";
  if (iconSources.get(el) === icon) return;
  iconSources.set(el, icon);
  el.replaceChildren();
  setIcon(el, "bot");
  if (!icon) return;
  const img = el.ownerDocument.createElement("img");
  img.alt = "";
  img.draggable = false;
  // Keep the theme icon until we have a readable image for this exact row.
  img.addEventListener("load", () => {
    if (iconSources.get(el) !== icon || !img.naturalWidth) return;
    const sample = el.ownerDocument.createElement("canvas");
    sample.width = sample.height = 32;
    const ctx = sample.getContext("2d", {willReadFrequently: true});
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, 32, 32);
    const pixels = ctx.getImageData(0, 0, 32, 32).data;
    byteBuffer(pixels.length).set(pixels);
    const tone = kernel().host_icon_tone(pixels.length);
    if (tone === 2) return;
    img.classList.toggle("is-light-monochrome", tone === 1);
    el.replaceChildren(img);
  }, {once: true});
  img.src = icon;
}

// A local event can add controls to a detected brain. It cannot register a
// product, impersonate a hand, or create a second avatar for the same brain.
function brainActors(hosts: readonly HostSnapshot[], actors: AgentProfile[]) {
  const key = (s: string) => s.trim().toLowerCase().replace(/[\s_.-]+/g, "");
  const hands = new Set(hosts.filter(h => h.role === "hand").flatMap(h => [key(h.id), key(h.name)]));
  const brains = hosts.filter(h => h.role === "brain" && h.enabled && h.detected &&
    h.status !== "missing" && h.status !== "disabled");
  const linked = new Map<string, AgentProfile>();
  for (const actor of actors) {
    const names = [key(actor.id), key(actor.name)];
    if (names.some(n => hands.has(n))) continue;
    const brain = brains.find(h => names.includes(key(h.id)) || names.includes(key(h.name)));
    if (brain && !linked.has(brain.id)) linked.set(brain.id, actor);
  }
  return {brains, linked};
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
  private trailPopoverEl: HTMLElement;
  private trailContainerEl: HTMLElement;
  private nodeTracePopoverEl: HTMLElement;
  private soloPillEl: HTMLElement;
  private lastActivityOrHoverAt = Date.now();
  private dockHovered = false;

  // Frosted liquid-glass control orb + left/right expanding control panel
  private orbStageEl: HTMLElement;
  private orbCoreEl: HTMLElement;
  private eyeStatus: "idle" | "confirm" | "error" = "idle";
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
  private controls = new Map<OrbAction, OrbControlDom>();
  private overflowActions:OrbAction[]=[];

  private cardsContainerEl: HTMLElement;
  private readonly hostAvatars = new Map<string, HTMLElement>();
  private hostRail?: HTMLElement;
  private hostUnits=new Map<string,HTMLElement>();
  readonly peers:PeerRail;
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
  private lastTrailSignature: string | null = null;
  private replayBarEl: HTMLElement | null = null;
  private replayPauseBtn: HTMLElement | null = null;
  private replayStopBtn: HTMLElement;
  private replaySliderEl: HTMLInputElement | null = null;
  private replayTimeEl: HTMLElement | null = null;
  private replayWaveBars: HTMLElement[] = [];
  private replayTabLangBtn: HTMLElement | null = null;
  private prevActiveBotIds = new Set<string>();
  private lastCardOrderKey = "";
  private lastRankAt = 0;
  private rankFlushTimer: number | null = null;
  private currentInputPath = "";
  private currentOutputPath = "";
  private readonly toolbar: GraphToolbar;
  private toolbarLayoutKey = "";
  private snapGuideEl: HTMLElement | null = null;
  private suppressNextClick = false;
  private cleanupDragListeners: (() => void) | null = null;
  private cleanupOutsideClick: (() => void) | null = null;

  constructor(hostEl: HTMLElement, cb: DockPanelCallbacks) {
    this.hostEl = hostEl;
    this.cb = cb;
    this.peers=new PeerRail(hostEl,id=>this.cb.openPeer?.(id));
    this.dockMode = cb.getSettings().dockMode === "collapsed" ? "mini" : cb.getSettings().dockMode || "mini";

    // Frameless floating column: zero outer box, zero backdrop-filter artifact
    this.dockEl = this.hostEl.createDiv({ cls: "t1p-dock t1p-dock-frameless" });

    // The panel stays outside Obsidian's controls so native overflow cannot clip its drawers.
    this.orbStageEl = this.hostEl.createDiv({ cls: "t1p-orb-stage t1p-toolbar-anchor" });

    this.orbCoreEl = this.hostEl.createEl("div", {
      cls: "clickable-icon t1p-orb-core",
      attr: { role: "button", tabindex: "0", "aria-expanded": "false" },
    });
    setIcon(this.orbCoreEl, "eye");
    this.orbStatusDotEl = this.orbCoreEl.createSpan({ cls: "t1p-orb-status-dot", attr: { "aria-hidden": "true" } });
    this.orbStatusDotEl.hidden = true;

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
        if (!e.repeat) this.setPanelOpen(!this.panelOpen);
      }
    });
    this.orbCoreEl.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.cb.onToggleRepair?.();
    });

    this.orbPanelEl = this.orbStageEl.createDiv({
      cls: "t1p-orb-panel",
      attr: { role: "toolbar" },
    });
    this.orbPanelEl.addEventListener("click", (e) => {
      e.stopPropagation();
    });
    const orbRowEl = this.orbPanelEl.createDiv({ cls: "t1p-orb-toolbar-row" });
    if(this.cb.onToggleTest)this.addOrbControl(orbRowEl,"test","flask-conical","t1p-orb-chip");
    this.addOrbControl(orbRowEl, "fit", "scan", "t1p-orb-chip");
    this.addOrbControl(orbRowEl, "mode", "layout-grid", "t1p-orb-chip");
    if(this.cb.onOperations)this.addOrbControl(orbRowEl,"operations","activity","t1p-orb-chip");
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
        !this.orbCoreEl.contains(target) &&
        !this.orbStageEl.contains(target)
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
    this.orbCoreEl.addEventListener("mouseenter", wakeHover);
    this.orbCoreEl.addEventListener("mouseleave", leaveHover);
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

    const ext = getExtStrings(this.cb.getSettings().language);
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
    this.replayTabLangBtn = tabsEl.createDiv({
      cls: "t1p-replay-tab",
      text: initRt.replayTabLang,
      attr: { role: "button", tabindex: "0" },
    });
    this.replayTabLangBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleLangPopover(this.replayTabLangBtn || undefined);
    });

    this.replayStopBtn = this.replayBarEl.createDiv({
      cls: "t1p-replay-btn t1p-replay-close",
      text: "×",
      attr: { role: "button", tabindex: "0", title: ext.replayClose },
    });
    this.replayStopBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cb.onReplayStop?.();
    });

    this.snapGuideEl = this.hostEl.createDiv({ cls: "t1p-dock-snap-guide is-hidden" });
    this.attachDockDragSnap();
    this.toolbar = new GraphToolbar(this.hostEl, this.orbCoreEl, this.cardsContainerEl, {
      position: () => this.cb.getSettings().toolbarPosition,
      onScan: () => { this.setPanelOpen(false); this.cb.onScan(); },
      save: position => this.cb.onToolbarPosition?.(position),
      dismiss: () => { if (this.panelOpen) this.setPanelOpen(false); },
      alignPanel: () => this.alignOrbPanel(),
    });
    this.syncDomState();
  }

  private attachDockDragSnap(): void {
    const win = this.hostEl.ownerDocument.defaultView || window;
    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let dragging = false;
    let pendingSide: "left" | "right" = "right";

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || pointerId !== null) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, .t1p-orb-panel, .t1p-follow")) return;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      dragging = false;
      pendingSide = (this.cb.getSettings().dockSide || "left") === "left" ? "left" : "right";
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

    const finishDrag = (e?: PointerEvent) => {
      if (pointerId === null || (e && e.pointerId !== pointerId)) return;
      const id = pointerId;
      const wasDragging = dragging;
      const chosenSide = pendingSide;
      pointerId = null;
      dragging = false;
      this.dockEl.removeClass("is-dragging");
      this.dockEl.style.removeProperty("transform");
      if (this.snapGuideEl) this.snapGuideEl.addClass("is-hidden");
      try {
        if (this.dockEl.hasPointerCapture(id)) {
          this.dockEl.releasePointerCapture(id);
        }
      } catch {
        // ignore
      }
      if (wasDragging && e?.type === "pointerup") {
        this.suppressNextClick = true;
        win.clearTimeout(this.dragClickTimer);
        this.dragClickTimer = win.setTimeout(() => { this.suppressNextClick = false; }, 140);
        const curSide = (this.cb.getSettings().dockSide || "left") === "left" ? "left" : "right";
        if (chosenSide !== curSide) {
          this.cb.onSetDockSide?.(chosenSide);
        }
      }
    };

    const cancelDrag = () => finishDrag();
    const onClickCapture = (e: MouseEvent) => {
      if (this.suppressNextClick) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    this.dockEl.addEventListener("pointerdown", onPointerDown);
    win.addEventListener("pointermove", onPointerMove, { passive: false });
    win.addEventListener("pointerup", finishDrag);
    win.addEventListener("pointercancel", finishDrag);
    win.addEventListener("blur", cancelDrag);
    this.dockEl.addEventListener("lostpointercapture", finishDrag);
    this.dockEl.addEventListener("click", onClickCapture, true);

    this.cleanupDragListeners = () => {
      this.dockEl.removeEventListener("pointerdown", onPointerDown);
      win.removeEventListener("pointermove", onPointerMove);
      win.removeEventListener("pointerup", finishDrag);
      win.removeEventListener("pointercancel", finishDrag);
      win.removeEventListener("blur", cancelDrag);
      this.dockEl.removeEventListener("lostpointercapture", finishDrag);
      win.clearTimeout(this.dragClickTimer);
      cancelDrag();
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
    el.dataset.action=key;
    this.controls.set(key, { el, iconEl, labelEl, icon });
  }

  private handleOrbAction(key: OrbAction): void {
    switch (key) {
      case "test":
        this.cb.onToggleTest?.();break;
      case "operations":
        this.setPanelOpen(false);this.cb.onOperations?.();break;
      case "fit":
        this.cb.onFitTribes();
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
      case "healthCenter":
        this.setPanelOpen(false);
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
    this.orbCoreEl.toggleClass("is-active", open);
    this.orbCoreEl.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) {
      this.fitToolbar();
    }
    if (!open) {
      this.closeOtherPopovers();
    }
  }

  private syncOrbDrawerClass(): void {
    const hasDrawer = this.trailOpen;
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
    const { dockSide, toolbarPosition } = this.cb.getSettings();
    const side = dockSide || "left";
    const key = `${side}:${this.dockMode}:${toolbarPosition?.edge}:${toolbarPosition?.offset}`;
    if (this.toolbarLayoutKey === key) return;
    this.toolbarLayoutKey = key;
    const isExpanded = this.dockMode === "full";
    this.dockEl.toggleClass("is-left", side === "left");
    this.dockEl.toggleClass("is-right", side !== "left");
    this.dockEl.toggleClass("mode-expanded", isExpanded);
    this.dockEl.toggleClass("mode-mini", !isExpanded);
    this.trailPopoverEl.toggleClass("is-left-dock", side === "left");
    this.trailPopoverEl.toggleClass("is-expanded-dock", isExpanded);
    this.morePopoverEl.toggleClass("is-left-dock", side === "left");
    this.morePopoverEl.toggleClass("is-expanded-dock", isExpanded);
    this.fitToolbar();
  }

  public fitToolbar(): void {
    this.toolbar.fit();
  }

  private alignOrbPanel(): void {
    if (!this.panelOpen) return;
    const host = this.hostEl.getBoundingClientRect();
    const eye = this.orbCoreEl.getBoundingClientRect();
    const frame = this.orbCoreEl.closest(".t1p-native-toolbar")?.getBoundingClientRect() ?? eye;
    const cards = this.cardsContainerEl.getBoundingClientRect();
    const keys=[...this.controls.keys()].filter(k=>k!=="more");
    const layout=plan<{x:number;y:number;left:boolean;up:boolean;room:number;height:number;visible:number;
      padX:number;padY:number;size:number}>("toolbar-shortcuts",{
        viewport:graphViewport(this.hostEl),host,bar:frame,eye,cards,count:keys.length
      });
    const stage=this.orbStageEl,panel=this.orbPanelEl;
    stage.toggleClass("is-left",layout.left);
    stage.toggleClass("is-up",layout.up);
    stage.style.left=layout.x+"px";
    stage.style.top=layout.y+"px";
    panel.style.setProperty("--t1p-orb-room",layout.room+"px");
    panel.style.setProperty("--t1p-orb-height",layout.height+"px");
    panel.style.setProperty("--bbp-shortcut-size",layout.size+"px");
    panel.style.setProperty("--bbp-shortcut-pad-x",layout.padX+"px");
    panel.style.setProperty("--bbp-shortcut-pad-y",layout.padY+"px");
    const next=keys.slice(layout.visible);
    const changed=next.length!==this.overflowActions.length;
    const focus=panel.ownerDocument.activeElement;
    for(const k of keys){
      const el=this.controls.get(k)!.el;
      el.hidden=next.includes(k);
      if(el.hidden&&el===focus)this.controls.get("more")?.el.focus({preventScroll:true});
    }
    const sep=panel.querySelector<HTMLElement>(".t1p-orb-sep");
    if(sep)sep.hidden=layout.visible===0;
    this.overflowActions=next;
    if(changed&&this.morePopoverOpen)this.renderMorePopover();
    if(this.langPopoverEl&&this.popoverAnchor?.hidden)this.popoverAnchor=this.controls.get("more")?.el??null;
    if(this.langPopoverEl||this.morePopoverOpen)this.repositionPortalPopover();
  }

  private closeOtherPopovers(except?: "trail" | "more" | "lang"): void {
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
    this.nodeTracePopoverEl.addClass("is-hidden");
  }

  public closePopovers(): void {
    this.setPanelOpen(false);
    this.closeOtherPopovers();
  }

  private hasOpenPopover(): boolean {
    return Boolean(this.langPopoverEl || this.morePopoverOpen || this.trailOpen);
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
      if (target.closest(".t1p-orb-core, .t1p-orb-stage, .t1p-orb-panel, .t1p-popover, .ap-lang-popover, .t1p-more-popover, .t1p-replay-bar")) return;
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
    const a = anchor.getBoundingClientRect();
    // Reset to the origin via a CSS class so the measured size is not squeezed by a previous position.
    pop.style.removeProperty("left");
    pop.style.removeProperty("top");
    pop.addClass("t1p-popover-measure");
    const w = pop.offsetWidth;
    const h = pop.offsetHeight;
    pop.removeClass("t1p-popover-measure");
    const {x,y}=plan<{x:number;y:number}>("toolbar-popover",{viewport:graphViewport(this.hostEl),anchor:a,width:w,height:h});
    pop.style.left=x+"px";
    pop.style.top=y+"px";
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

    const overflow=this.overflowActions.map(action=>{
      const control=this.controls.get(action)!;
      const label=action==="fit"?coreText(settings.language,"fit"):
        action==="lang"?getRuntimeStrings(settings.language).replayTabLang:
        action==="mode"?control.labelEl.textContent:control.el.title;
      return {action,icon:control.icon,label:label||control.el.title,active:control.el.hasClass("is-active")};
    });
    items.unshift(...overflow);
    const grid = this.morePopoverEl.createDiv({ cls: "t1p-more-grid" });
    for (const it of items) {
      const btn = grid.createDiv({
        cls: `t1p-more-item ${it.active ? "is-active" : ""}`,
        attr: { role: "button", tabindex: "0" },
      });
      btn.dataset.action=it.action;
      btn.setAttribute("title", it.label);
      btn.setAttribute("aria-label", it.label);
      if (it.action !== "report"&&!this.overflowActions.includes(it.action)) btn.setAttribute("aria-pressed", String(it.active));
      const ic = btn.createSpan({ cls: "t1p-more-ic", attr: { "aria-hidden": "true" } });
      setIcon(ic, it.icon);
      btn.createSpan({ cls: "t1p-more-lbl", text: it.label });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.closeMorePopover();
        if(it.action==="lang")this.toggleLangPopover(this.controls.get("more")?.el);
        else this.handleOrbAction(it.action);
        this.syncDomState();
      });
      btn.addEventListener("keydown",e=>{
        if(e.key!=="Enter"&&e.key!==" ")return;
        e.stopPropagation();e.preventDefault();
        if(!e.repeat)btn.click();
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
    const avatar = card?.querySelector<HTMLElement>(".t1p-host-avatar");
    if (avatar) {
      const aRect = avatar.getBoundingClientRect();
      if (aRect.width > 0 && aRect.height > 0) {
        const isLeft = this.dockEl.classList.contains("is-rail-left");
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
    const isLeft = this.dockEl.classList.contains("is-rail-left");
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
  }

  public syncDomState(): void {
    // Closing popovers during teardown must not mount the controls again.
    if (this.disposed) return;
    const s = this.str();
    const settings = this.cb.getSettings();
    const allAgents = this.cb.getActiveAgents();
    const view=this.cb.getPeers?.();
    const hosts=groupHosts(this.cb.getHosts?.()??[],view?.peers??[]);
    const {brains, linked} = brainActors(hosts, allAgents);
    const agents = Array.from(linked.values());
    const visible = brains.length > 0 || !!view?.peers.length;
    if (visible && !this.dockEl.parentElement) this.hostEl.appendChild(this.dockEl);
    if (!visible && this.dockEl.parentElement) this.dockEl.remove();
    const sessions = this.cb.getActiveSessions();
    const testing = this.cb.isTestLoopRunning();

    this.applyDockClasses();

    const rt = getRuntimeStrings(settings.language);
    const error = allAgents.some(a => sessions.get(a.id)?.isError);
    const waiting = allAgents.some(a => sessions.get(a.id)?.state === "waiting");
    this.syncStatusDot(error, waiting, testing);
    const tip = coreText(settings.language, "eye") + " · " + (testing ? coreText(settings.language,"demo") : s.orbActionHint);
    syncAttr(this.orbCoreEl, "title", tip+" · "+coreText(settings.language,"followKeys"));
    this.toolbar.setLanguage(settings.language);
    const isExpanded = this.dockMode === "full";

    syncAttr(this.orbCoreEl, "aria-label", this.orbCoreEl.title);
    syncAttr(this.orbPanelEl, "aria-label", s.dockTitle);
    const test = this.controls.get("test");
    if(test){
      const label=coreText(settings.language,testing?"testStop":"testStart");
      const icon=testing?"square":"flask-conical";
      if(test.icon!==icon){test.icon=icon;setIcon(test.iconEl,icon)}
      syncText(test.labelEl,label);
      syncAttr(test.el,"title",label);
      syncAttr(test.el,"aria-pressed",String(testing));
      test.el.toggleClass("is-running",testing);
      test.el.toggleClass("is-active",testing);
    }
    const ctlFit = this.controls.get("fit");
    if (ctlFit) syncAttr(ctlFit.el, "title", s.fitTitle);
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
    const reportBtn = this.trailPopoverEl.querySelector<HTMLElement>(".t1p-trail-report-btn");
    if (reportBtn) syncText(reportBtn, ext.ctxReport);
    if (this.replayBarEl) {
      const replaying = this.cb.isReplaying();
      if (this.replayPauseBtn) {
        const label = this.cb.isReplayPaused?.() ? ext.replayPlay : ext.replayPause;
        syncText(this.replayPauseBtn, label);
        syncAttr(this.replayPauseBtn, "aria-label", label);
      }
      if (this.replayTabLangBtn) {
        syncText(this.replayTabLangBtn, rt.replayTabLang);
        this.replayTabLangBtn.toggleClass("is-active", Boolean(this.langPopoverEl));
      }
      syncAttr(this.replayStopBtn, "title", ext.replayClose);
      syncAttr(this.replayStopBtn, "aria-label", ext.replayClose);
      this.replayBarEl.toggleClass("is-hidden", !replaying);
      if (replaying) {
        const prog = Math.round(this.cb.getReplayProgress() * 100);
        if (this.replaySliderEl) this.replaySliderEl.value = String(prog);
        if (this.replayTimeEl) syncText(this.replayTimeEl, `${prog}%`);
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
      }
    }
    const monitor=this.controls.get("operations");
    if(monitor){
      syncText(monitor.labelEl,opText(settings.language,"activity"));
      syncAttr(monitor.el,"title",opText(settings.language,"monitor"));
    }
    const ctlHealth = this.controls.get("healthCenter");
    if (ctlHealth) {
      const active = Boolean(this.cb.isRepairModeOpen?.()) || Boolean(settings.showHealthAudit);
      syncText(ctlHealth.labelEl, coreText(settings.language, "results"));
      ctlHealth.el.toggleClass("is-active", active);
      syncAttr(ctlHealth.el, "title", coreText(settings.language, "results"));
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
    const focusedAgent = focusedId ? allAgents.find((a) => a.id === focusedId) : null;
    if (focusedAgent) syncText(this.soloPillEl, `${s.soloPillLabel(focusedAgent.name)} ×`);
    this.soloPillEl.toggleClass("is-hidden", !focusedAgent);
    this.refreshIdleDim();

    const trailTitle = this.trailPopoverEl.querySelector<HTMLElement>(".t1p-pop-title");
    if (trailTitle) syncText(trailTitle, s.tabTrail);

    this.rebuildCardsIfNeeded(agents, s);
    this.syncHostAvatars(brains, linked, settings.language);
    if(view?.peers.some(peer=>peer.parent==="obsidian")){
      this.hostRail??=this.cardsContainerEl.createDiv({cls:"t1p-host-rail"});
    }
    this.peers.sync(view,settings.language,this.hostUnits,this.hostRail);
    if(this.hostRail&&!this.hostRail.childElementCount){this.hostRail.remove();this.hostRail=undefined}
    this.updateCardsState(agents, sessions, s);
    if (this.trailOpen) this.rebuildTrailIfNeeded(s);
    this.updateBottomStrip(sessions, s);
  }

  private syncHostAvatars(hosts: readonly HostSnapshot[], linked: Map<string, AgentProfile>, language: string): void {
    if (!hosts.length && !this.hostAvatars.size) return;
    for (const [id, avatar] of this.hostAvatars) {
      if (hosts.some(h => h.id === id)) continue;
      this.hostUnits.get(id)?.remove();
      this.hostUnits.delete(id);
      this.hostAvatars.delete(id);
    }
    let arriving = 0;
    for (const host of hosts) {
      const actor = linked.get(host.id);
      let slot = actor && this.cardEls.get(actor.id)?.querySelector<HTMLElement>(".t1p-p2-avatar-wrap");
      if (!slot) {
        this.hostRail ??= this.cardsContainerEl.createDiv({cls: "t1p-host-rail"});
        slot = this.hostRail;
      }
      let unit=this.hostUnits.get(host.id);
      if(!unit){
        unit=slot.createSpan({cls:"bbp-host-unit",attr:{"data-parent":host.id}});
        this.hostUnits.set(host.id,unit);
      }else if(unit.parentElement!==slot)slot.appendChild(unit);
      let avatar = this.hostAvatars.get(host.id);
      if (!avatar) {
        avatar = unit.createSpan({cls: "t1p-host-avatar", attr: {role: "img", "data-host-id": host.id}});
        avatar.style.setProperty("--t1p-host-delay", String(arriving++ * 80) + "ms");
        avatar.addClass("is-arriving");
        avatar.addEventListener("animationend", e => {
          if (e.animationName === "t1p-host-enter") (e.currentTarget as HTMLElement).removeClass("is-arriving");
        });
        this.hostAvatars.set(host.id, avatar);
      }
      const roster = host.bots;
      const status = host.name + " · " + (host.evidence.includes("channel")?opText(language,"channelOnly"):hostText(language, host.status)) +
        (roster ? "\n" + hostText(language,"roster") + " · " + roster.length +
          (roster.length ? "\n" + roster.join("\n") : "") : "");
      syncAttr(avatar, "title", status);
      syncAttr(avatar, "aria-label", status);
      syncAttr(avatar, "data-host-status", host.status);
      syncHostIcon(avatar, host);
    }
    if (this.hostRail && !this.hostRail.childElementCount) {
      this.hostRail.remove();
      this.hostRail = undefined;
    }
  }

  public demoCast():DemoActor[]{
    const people:DemoActor[]=[],roles:DemoActor[]=[];
    for(const host of this.cb.getHosts?.()??[]){
      const anchor=this.hostAvatars.get(host.id);
      if(!anchor?.isConnected||!host.enabled||!host.detected)continue;
      people.push({anchor,glyph:"",name:host.name});
      const roster=host.profile?.roles??[];
      if(roster.length){
        const glyphs=plan<string[]>("trace-actor-icons",roster.map(r=>r.name));
        roster.forEach((r,i)=>{if(glyphs[i])roles.push({anchor,glyph:glyphs[i],name:r.name})});
      }
    }
    for(const el of Array.from(this.cardsContainerEl.querySelectorAll<HTMLElement>(".bbp-child-avatar"))){
      if(el.dataset.enabled!=="false")people.push({anchor:el,glyph:"",name:el.title});
    }
    return people.concat(roles);
  }

  public setScanRunning(active: boolean): void {
    this.toolbar.setScanning(active);
  }

  public setEyeStatus(status: "idle" | "confirm" | "error"): void {
    if (this.eyeStatus === status) return;
    this.eyeStatus = status;
    const sessions = [...this.cb.getActiveSessions().values()];
    this.syncStatusDot(sessions.some(s => s.isError), sessions.some(s => s.state === "waiting"), this.cb.isTestLoopRunning());
  }

  private syncStatusDot(failure: boolean, waiting: boolean, demo: boolean): void {
    const error = !demo && (failure || this.eyeStatus === "error");
    const pending = !error && (demo || waiting || this.eyeStatus === "confirm");
    const dot = this.orbStatusDotEl;
    dot.toggleClass("is-err", error);
    dot.toggleClass("is-warn", pending);
    dot.hidden = !error && !pending;
  }

  private phase2StatusOf(agent: AgentProfile, sess: BotSession | undefined): ActorStatus {
    if (!sess && this.handoffBots.has(agent.id)) return "active";
    return actorStatus(!!sess, !!sess?.isError, !!sess && isBlockedOrAwaiting({
      state: sess.state, status_text: sess.statusText, process_label: sess.processLabel
    }), !!sess?.isStalled, this.patrolByBot.has(agent.id));
  }

  /** One avatar per brain with activity badges. Uses CSS order so FLIP reordering stays intact. */
  private applyPhase2Layout(agents: AgentProfile[], sessions: Map<string, BotSession>): void {
    const st = this.cb.getSettings();
    const flags = effectiveFlags(st);
    const Q = getPhase2Strings(st.language);
    const items: GroupLayoutItem[] = [];
    const full = (id: string) => sessions.has(id) || this.handoffBots.has(id) || this.patrolByBot.has(id);
    for (const a of agents) {
      items.push({ id: a.id, source: classifyActorSource(a), status: this.phase2StatusOf(a, sessions.get(a.id)) });
    }
    const V = getV24Strings(resolveV24Lang(st.language, document.documentElement.lang || ""));
    const offline = this.cb.getOfflineBotIds?.() || new Set<string>();
    const trail = this.cb.getActivityTrail();
    const now = Date.now();
    for (const it of items) {
      const card = this.cardEls.get(it.id);
      if (!card) continue;
      const cs = sessions.get(it.id);
      const awaitingDecision = Boolean(cs && !cs.isError && isBlockedOrAwaiting({ state: cs.state, status_text: cs.statusText, process_label: cs.processLabel }));
      const urgent = it.status === "alert" || it.status === "blocked" || awaitingDecision;
      const nextOrder = String(kernel().dock_order(0, +full(it.id), 0, +urgent, +!!cs));
      if (card.style.order !== nextOrder) {
        // Never carry a transform from the previous row into a different band.
        this.cancelFlip(it.id, card);
        card.style.order = nextOrder;
      }
      card.toggleClass("is-awaiting", awaitingDecision);
        const isOff = !cs && offline.has(it.id);
      card.toggleClass("is-offline", isOff);
      if (isOff) syncAttr(card, "title", V.offline);
      else if (card.dataset.v25off) card.removeAttribute("title");
      if (isOff) syncAttr(card, "data-v25off", "1"); else if (card.dataset.v25off) delete card.dataset.v25off;
      this.syncActivityBars(card, it.id, cs, trail, now);
      syncAttr(card, "data-source", it.source);
      syncAttr(card, "data-group", groupOfSource(it.source));
      card.toggleClass("t1p-p2-dormant", it.status === "dormant");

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

  private rebuildCardsIfNeeded(agents: AgentProfile[], s: I18nStrings): void {
    const sig = agents.map((a) => `${a.id}|${a.name}|${a.avatarUrl}|${a.color}`).join(";");
    if (sig === this.lastRosterSignature) return;
    this.lastRosterSignature = sig;
    this.lastCardOrderKey = "";
    for (const t of this.flipTimers.values()) window.clearTimeout(t);
    this.flipTimers.clear();
    for (const t of this.checkTimers.values()) window.clearTimeout(t);
    this.checkTimers.clear();

    for (const child of Array.from(this.cardsContainerEl.children)) {
      if (child !== this.hostRail) child.remove();
    }
    this.cardEls.clear();
    this.anchorEls.clear();
    this.handoffAnchorEls.clear();
    this.badgeEls.clear();
    this.elapsedEls.clear();

    if (!agents.length) return;

    for (const agent of agents) {
      const card = this.cardsContainerEl.createDiv({ cls: "t1p-card is-idle", attr: { "data-bot-id": agent.id } });
      card.style.setProperty("--bot-color", agent.color);
      card.style.setProperty("--bot-rgb", agent.accentRgb);

      const anchor = card.createSpan({ cls: "t1p-anchor" });
      const rightAnchor = card.createSpan({ cls: "t1p-anchor-right" });
      card.createDiv({ cls: "t1p-p2-avatar-wrap" });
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
          const on = this.cb.isFollowingBot?.(agent.id) ?? (settings.followBotId === agent.id);
          item
            .setIcon("crosshair").setTitle(on ? ext.ctxUnfollow : ext.ctxFollow)
            .setChecked(on)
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
        const avWrap = cardEl?.querySelector<HTMLElement>(".t1p-p2-avatar-wrap");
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
        const on = this.cb.isFollowingBot?.(agent.id) ?? (settings.followBotId === agent.id);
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
      dot.style.backgroundColor = rec.isError ? "var(--color-red)" : rec.botColor;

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
    this.stageBadgeEl.style.setProperty("--bot-color", active.isError ? "var(--color-red)" : active.bot.color);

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
    this.peers.clear();this.hostUnits.clear();
    this.hostAvatars.clear();
    this.toolbar.destroy();
    this.orbStageEl.remove();
    this.closeLangPopover();
    this.tabs.clear();
    this.dockEl.remove();
    this.replayBarEl?.remove();
    this.bottomEl.remove();
    this.trailPopoverEl.remove();
    this.nodeTracePopoverEl.remove();
    this.morePopoverEl.remove();
    this.portalRootEl.remove();
    this.soloPillEl.remove();
  }
}
