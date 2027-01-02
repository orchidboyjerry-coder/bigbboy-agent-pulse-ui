import {eyeAction} from "./evidenceLedger";
import {OperationMonitor} from "./operationMonitor";
import {OperationPanel} from "./operationPanel";
import {tr as pulseText} from "./operationI18n";
import { Notice, Platform, Plugin, TAbstractFile, TFile } from "obsidian";
import { HostRuntime } from "./hostRuntime";
import type { HostPreference, HostSnapshot } from "./hostModel";
import { CodexSessionWatcher } from "./codexWatcher";
import { refreshTheme } from "./theme";
import { coreText } from "./coreI18n";
import { loadKernel, releaseKernel, kernel, plan } from "./pulseKernel";
import { loadTemplateFolder } from "./healthScope";
import { cx } from "./codexI18n";
import { LocalEvents } from "./localEvents";
import { computeAutoScaledTribalPhysics } from "./graphLayout";
import { getExtStrings, getRuntimeStrings, getStrings, resolveLang } from "./i18n";
import { getFeatureStrings, getPhase1Strings, getPhase2Strings, getPhase4Strings } from "./featureI18n";
import { getV24Strings } from "./v24I18n";
import { NativeGraphOverlayManager } from "./nativeGraphOverlay";
import { ConstellationSettingTab } from "./settings";
import {
  ConstellationSettings,
  DemoOrigin,
  DEFAULT_SETTINGS,
  GraphBackupSnapshot,
  GraphLayoutPreset,
} from "./types";

interface ObsidianGraphConfig {
  lineSizeMultiplier?: number;
  nodeSizeMultiplier?: number;
  centerStrength?: number;
  repelStrength?: number;
  linkStrength?: number;
  linkDistance?: number;
  [key: string]: unknown;
}

function physicsSnapshot(cfg: GraphBackupSnapshot): GraphBackupSnapshot {
  const copy: GraphBackupSnapshot = {};
  for (const key of plan<Array<keyof GraphBackupSnapshot>>("graph-keys", null)) {
    if (Object.prototype.hasOwnProperty.call(cfg, key)) copy[key] = cfg[key];
  }
  return copy;
}

export default class BigBBoyAgentPulsePlugin extends Plugin {
  public monitor!:OperationMonitor;
  private traceView?:OperationPanel;
  public settings: ConstellationSettings = { ...DEFAULT_SETTINGS };
  public events!: LocalEvents;
  public codexWatcher!: CodexSessionWatcher;
  public readonly hostsSupported = !!Platform?.isDesktopApp && !Platform.isMobile;
  private hosts?: HostRuntime;
  private settingsSubscriber?: () => void;
  public overlayManager!: NativeGraphOverlayManager;
  private statusBarEl: HTMLElement | null = null;
  private demoRun?: {
    origin: DemoOrigin;
    startedAt: number;
    end?: { at: number; reason: "stopped" | "complete" | "unload" };
  };
  private get testLoopActive(): boolean {
    return !!this.demoRun && !this.demoRun.end;
  }
  private codexTestTimer: number | null = null;
  private demoSettingsChanged?: (enabled: boolean) => void;
  private pendingTimers = new Set<number>();

  private scheduleTimeout(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.pendingTimers.delete(id);
      fn();
    }, ms);
    this.pendingTimers.add(id);
  }

  private lifecycle = 0;
  async onload(): Promise<void> {
    const generation = ++this.lifecycle;
    this.demoRun = undefined;
    // Configuration I/O and Wasm compilation are independent. No callback,
    // viewport or public service is installed until both have completed.
    const ready = loadKernel().catch(error => {
      if (generation !== this.lifecycle) return false;
      new Notice(cx("auto", "kernelError"));
      throw error;
    });
    try {
      const [loaded, data] = await Promise.all([ready, this.loadData(), loadTemplateFolder(this.app)]);
      if (!loaded || generation !== this.lifecycle) return;
      await this.loadSettings(data);
    } catch (error) {
      if (generation !== this.lifecycle) return;
      releaseKernel();
      throw error;
    }
    if (generation !== this.lifecycle) return;
    const activeLang = resolveLang(this.settings.language);
    // Prepare the complete selected locale before the first interaction.
    getFeatureStrings(activeLang);
    getRuntimeStrings(activeLang);
    getV24Strings(this.settings.language);
    getPhase1Strings(activeLang);
    getPhase2Strings(activeLang);
    getPhase4Strings(activeLang);

    refreshTheme(document.body);
    this.registerEvent(this.app.workspace.on("css-change", () => {
      refreshTheme(document.body);
      this.overlayManager?.broadcastDomSync();
      this.overlayManager?.triggerNativeRedraw();
    }));
    this.monitor=new OperationMonitor(this.app,()=>this.settings,this.hostsSupported,
      ()=>this.getHosts(),()=>this.settingsSubscriber?.());
    const observe = (signal: import("./codexJellyfish").CodexJellyfishSignal) => {
      if (this.lifecycle !== generation) return;
      // Session watchers also emit usage and lifecycle signals without a vault target.
      // Only the journal below can confirm an actual note action.
      if(!signal.observerName)this.overlayManager.handleCodexSignal(signal);
    };
    this.codexWatcher = new CodexSessionWatcher(this.app, observe,
      () => this.settings.protectedPaths, () => this.settings.language || "auto",undefined,undefined,this.monitor.native);
    if (this.hostsSupported) {
      this.hosts = new HostRuntime(this.app, () => this.settings, this.codexWatcher, observe, () => {
        this.overlayManager?.hostsChanged();
        this.monitor.hostChange();
        this.settingsSubscriber?.();
      },this.monitor.native);
    }

    this.overlayManager = new NativeGraphOverlayManager(this.app, {
      isCodexAvailable: () => this.hosts?.watching() ?? false,
      getHosts: () => this.getHosts(),
      onHostTick: () => {this.hosts?.tick();this.monitor.tick()},
      monitor:this.monitor,
      getVersion: () => this.manifest.version,
      getSettings: () => this.settings,
      saveSettings: () => this.saveSettings(),
      onActivityChange: () => this.updateStatusBar(),
      isTestLoopRunning: () => this.testLoopActive,
      onToggleTest: () => this.toggleContinuousTestLoop("orb"),
      onStopDemo: () => this.stopContinuousTestLoop(true),
      onApplyPreset: (preset) => {
        if (preset === "restore") void this.restoreGraphBackup();
        else void this.applyGraphPreset(preset);
      },
    });

    this.monitor.runningThreads=()=>this.codexWatcher.openSessions();
    this.monitor.onRail=()=>this.overlayManager.broadcastDomSync();
    this.monitor.onPanel=active=>this.overlayManager.setPanelActive(active);
    this.monitor.start(rows=>{
      if(this.testLoopActive && rows.some(r=>r.path && eyeAction(r).interrupt &&
          this.overlayManager.markdownFile(r.path)?.path===r.path))this.stopContinuousTestLoop(true);
      this.overlayManager.monitorChanged(rows);
    },(path,peer,principal)=>{
      this.traceView?.close();
      this.traceView=new OperationPanel(this.app,this.monitor,path,peer,principal);
      this.traceView.open();
    });

    // The extension receives only an activity sink. It has no vault or repair API.
    this.events = new LocalEvents(
      () => this.settings.authToken,
      event => this.overlayManager.handleEvent(event),
      () => this.overlayManager.broadcastDomSync(),
      row=>this.monitor.declared(row),
      rows=>this.monitor.book.checkIn("external",rows),
    );
    this.configureEvents();
    if (this.hosts) {
      void this.hosts.refresh(true);
      this.registerDomEvent(window, "focus", () => { void this.hosts?.refresh(); });
    }
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      if (file instanceof TFile){
        this.overlayManager.extendFileMenu(menu, file.path);
        menu.addItem(i=>i.setTitle(pulseText(this.settings.language,"noteHistory")).setIcon("history").onClick(()=>this.monitor.open(file.path)));
      }
    }));

    this.statusBarEl = this.addStatusBarItem();
    this.statusBarEl.addClass("t1p-statusbar-item");
    this.registerDomEvent(this.statusBarEl, "click", () => {
      void this.openNativeGraphWithOverlay();
    });
    this.updateStatusBar();

    const str = getStrings(this.settings.language);

    this.addCommand({id:"local-operation-history",name:pulseText(this.settings.language,"monitor"),callback:()=>this.monitor.open()});
    if(this.registerObsidianProtocolHandler)this.registerObsidianProtocolHandler("bigbboy-pulse",data=>{
      // Navigation only. Do not accept an actor, result, edit or executable payload through a URI.
      const file=data.file?this.app.vault.getAbstractFileByPath(data.file):null;
      if(file instanceof TFile){
        this.monitor.book.ingest({actor:"unknown",via:"uri",local:true},{op:"open",path:file.path,protocol:"uri",status:"requested"});
      }
      this.monitor.open(file instanceof TFile?file.path:undefined);
    });
    this.addRibbonIcon("orbit", "BigBBoy Agent Pulse UI", () => {
      void this.openNativeGraphWithOverlay();
    });

    this.addCommand({
      id: "open-native-graph-agent-pulse",
      name: str.cmdOpen,
      callback: () => void this.openNativeGraphWithOverlay(),
    });

    this.addCommand({
      id: "toggle-native-graph-agent-pulse",
      name: str.cmdToggle,
      callback: async () => {
        this.settings.overlayEnabled = !this.settings.overlayEnabled;
        await this.saveSettings();
        this.overlayManager.syncLeaves();
        this.updateStatusBar();
      },
    });

    this.addCommand({
      id: "fit-native-graph-viewport",
      name: str.cmdFit,
      callback: () => this.overlayManager.fitAllGraphs(true),
    });

    this.addCommand({
      id: "toggle-soft-graph-links",
      name: str.cmdSoftLinks,
      callback: async () => {
        this.settings.softGraphLinks = !this.settings.softGraphLinks;
        await this.saveSettings();
        this.syncOverlaySettings();
      },
    });

    this.addCommand({
      id: "replay-recent-agent-pulse",
      name: str.cmdReplay,
      callback: () => this.overlayManager.replayRecentActivity(),
    });

    const extStr = getExtStrings(this.settings.language);
    this.addCommand({
      id: "copy-daily-bot-war-report",
      name: extStr.ctxReport,
      callback: () => void this.overlayManager.copyDailyWarReport(),
    });

    this.addCommand({
      id: "save-daily-bot-war-report",
      name: `${extStr.ctxReport} (Vault Markdown)`,
      callback: () => void this.overlayManager.saveDailyWarReport(),
    });

    this.addCommand({
      id: "toggle-zen-mode",
      name: str.cmdToggleZen,
      callback: () => this.overlayManager.togglePresentationMode(),
    });

    this.addCommand({
      id: "reset-eyeball-view",
      name: str.cmdResetEyeballView,
      callback: () => this.overlayManager.resetEyeballView(),
    });

    this.addSettingTab(new ConstellationSettingTab(this.app, this));

    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        this.overlayManager.syncLeaves();
        this.updateStatusBar();
      })
    );

    const syncActiveEditorNote = () => {
      const activeFile = this.app.workspace.getActiveFile();
      this.overlayManager.setActiveEditorNote(
        activeFile && activeFile.extension === "md" ? activeFile.path : null
      );
    };

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        this.overlayManager.syncLeaves();
        this.updateStatusBar();
        syncActiveEditorNote();
      })
    );

    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        this.monitor.witness.view(file);
        this.overlayManager.setActiveEditorNote(
          file instanceof TFile && file.extension === "md" ? file.path : null
        );
      })
    );

    const handleVaultChange = (file: TAbstractFile) => {
      if (!(file instanceof TFile) || file.extension !== "md") return;
      this.overlayManager.changedNote(file);
      this.overlayManager.markAmbientHealthDirty();
    };

    this.registerEvent(this.app.metadataCache.on("resolved", () => this.overlayManager.linksResolved()));
    this.registerDomEvent(document,"beforeinput",e=>this.monitor.witness.trustInput(e),true);
    this.registerEvent(this.app.workspace.on("editor-change",(editor,info)=>{
      this.monitor.witness.editorChange(info.file?.path,()=>editor.getValue());
    }));
    this.registerEvent(this.app.vault.on("modify",file=>{
      this.monitor.witness.change(file,"modify");handleVaultChange(file);
    }));
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        this.monitor.witness.change(file,"delete");
        if (file instanceof TFile && file.extension === "md") {
          this.overlayManager.markAmbientHealthDirty();
          this.overlayManager.changedNote(null,file.path);
          this.overlayManager.handleVaultDelete(file.path);
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        this.monitor.witness.change(file,"move",oldPath);
        if (file instanceof TFile && file.extension === "md") {
          this.overlayManager.markAmbientHealthDirty();
          this.overlayManager.changedNote(file instanceof TFile ? file : null,oldPath);
          this.overlayManager.handleVaultRename(oldPath, file.path);
        }
      })
    );

    this.app.workspace.onLayoutReady(() => {
      if (generation !== this.lifecycle) return;
      refreshTheme(document.body);
      // Obsidian also emits "create" for all existing notes while opening the vault.
      this.registerEvent(this.app.vault.on("create", file=>{
        this.monitor.witness.change(file,"create");handleVaultChange(file);
      }));
      this.overlayManager.syncLeaves();
      this.updateStatusBar();
    });
  }

  onunload(): void {
    this.lifecycle++;
    this.stopContinuousTestLoop(false, "unload");
    for (const id of this.pendingTimers) window.clearTimeout(id);
    this.pendingTimers.clear();
    this.hosts?.stop();
    this.hosts = undefined;
    this.settingsSubscriber = undefined;
    this.events?.stop();
    this.traceView?.close();this.traceView=undefined;
    this.monitor?.stop();
    this.demoSettingsChanged = undefined;
    if (this.overlayManager) this.overlayManager.destroy();
    releaseKernel();
  }

  public updateStatusBar(): void {
    if (!this.statusBarEl) return;
    const status = this.overlayManager.syncGraphStatus();
    const leaf = this.app.workspace.getMostRecentLeaf();
    const inGraph = !!leaf && this.overlayManager.hasGraphStatus(leaf)
      && leaf.view.containerEl.ownerDocument === this.statusBarEl.ownerDocument;
    this.statusBarEl.toggleClass("is-in-graph", inGraph);
    // A graph tab hides the native status item. Keep its text current so
    // switching language, then tabs, cannot expose the previous language.
    const dot = this.statusBarEl.firstElementChild ?? this.statusBarEl.createSpan({attr: {"aria-hidden": "true"}});
    const label = dot.nextElementSibling ?? this.statusBarEl.createSpan();
    const cls = "t1p-sb-dot " + status.state;
    if (dot.className !== cls) dot.className = cls;
    if (label.textContent !== status.label) label.textContent = status.label;
    if (this.statusBarEl.title !== status.title) this.statusBarEl.title = status.title;
  }

  public getHosts(): readonly HostSnapshot[] { return this.hosts?.list() ?? []; }

  public watchHostSettings(fn?:()=>void):void {
    this.settingsSubscriber=fn;
    if (fn) void this.hosts?.refresh();
  }

  public async configureHost(id:string, patch:HostPreference): Promise<void> {
    if(!this.hosts?.has(id))return;
    const before=this.settings.hosts ?? {};
    const next = { ...before[id], ...patch };
    if(!next.directory?.trim())delete next.directory;
    if(next.enabled !== false)delete next.enabled;
    this.settings.hosts={...before, [id]:next};
    if(!Object.keys(next).length)delete this.settings.hosts[id];
    try { await this.saveSettings(); }
    catch(error){this.settings.hosts=before;throw error;}
    await this.hosts?.refresh(true);
  }

  public configureEvents(): void {
    const audit=this.monitor?.audit;
    this.events.configure(this.hostsSupported && !!this.settings.eventsEnabled,this.settings.port,audit?.enabled?audit:undefined);
  }

  public syncOverlaySettings(): void {
    this.overlayManager.syncLeaves();
    this.overlayManager.broadcastDomSync();
    this.overlayManager.triggerNativeRedraw();
    this.updateStatusBar();
  }

  public watchDemoSetting(fn?: (enabled:boolean) => void): void {
    this.demoSettingsChanged = fn;
  }

  public toggleContinuousTestLoop(origin: DemoOrigin): void {
    if (this.testLoopActive) {
      this.stopContinuousTestLoop(true);
      return;
    }
    if (origin !== "settings" && origin !== "orb") return;
    this.overlayManager.stopReplay();
    this.overlayManager.unfreeze();
    this.demoRun = { origin, startedAt: Date.now() };
    const first = this.overlayManager.demoHarvest(5);
    if (!first) {
      this.stopContinuousTestLoop(true, "complete");
      new Notice(coreText(this.settings.language, "noNotes"));
      return;
    }
    this.demoSettingsChanged?.(true);
    this.scheduleNextCodexTestPulse(first);
    this.overlayManager.broadcastDomSync();
  }

  private scheduleNextCodexTestPulse(size: number): void {
    if (!this.testLoopActive) return;
    const delayMs = kernel().focus_window(size, 1, Math.random());
    this.codexTestTimer = window.setTimeout(() => {
      this.codexTestTimer = null;
      if (!this.testLoopActive) return;
      if (this.overlayManager.isFrozen() || this.overlayManager.isReplaying()) {
        this.scheduleNextCodexTestPulse(size);
        return;
      }
      const next = this.overlayManager.demoHarvest(3 + Math.floor(Math.random() * 3));
      if (next) this.scheduleNextCodexTestPulse(next);
      else this.stopContinuousTestLoop(true, "complete");
    }, delayMs);
  }

  public stopContinuousTestLoop(clearSessions = true, reason: "stopped" | "complete" | "unload" = "stopped"): void {
    if (this.demoRun && !this.demoRun.end) this.demoRun.end = { at: Date.now(), reason };
    if (this.codexTestTimer !== null) {
      window.clearTimeout(this.codexTestTimer);
      this.codexTestTimer = null;
    }
    this.demoSettingsChanged?.(false);
    if (clearSessions && this.overlayManager) {
      this.overlayManager.clearTestBucketAndVisuals();
    }
    this.overlayManager?.broadcastDomSync();
    this.overlayManager?.monitorChanged([],true);
  }

  public async applyGraphPreset(preset: GraphLayoutPreset): Promise<void> {
    const adapter = this.app.vault.adapter;
    const graphPath = `${this.app.vault.configDir}/graph.json`;
    try {
      const exists = await adapter.exists(graphPath);
      const raw = exists ? await adapter.read(graphPath) : "{}";
      const cfg = JSON.parse(raw) as ObsidianGraphConfig;

      if (!this.settings.graphBackup) {
        this.settings.graphBackup = physicsSnapshot(cfg);
        await this.saveSettings();
      }

      const nodeCount = this.app.vault.getMarkdownFiles().length;
      const physics = computeAutoScaledTribalPhysics(nodeCount, preset);
      Object.assign(cfg, physics);

      await adapter.write(graphPath, JSON.stringify(cfg, null, 2));
      // Push live physics directly to open Graph views without reopening the tab!
      this.overlayManager.syncLivePhysicsToAllGraphs(physics);
      new Notice(getStrings(this.settings.language).noticeGraphSaved);
    } catch {
      // ignore fs errors gracefully
    }
  }

  public async restoreGraphBackup(): Promise<void> {
    if (!this.settings.graphBackup) return;
    const adapter = this.app.vault.adapter;
    const graphPath = `${this.app.vault.configDir}/graph.json`;
    try {
      const exists = await adapter.exists(graphPath);
      const raw = exists ? await adapter.read(graphPath) : "{}";
      const cfg = JSON.parse(raw) as ObsidianGraphConfig;
      const saved = physicsSnapshot(this.settings.graphBackup);
      Object.assign(cfg, saved);
      await adapter.write(graphPath, JSON.stringify(cfg, null, 2));
      this.overlayManager.syncLivePhysicsToAllGraphs(saved);
      new Notice(getStrings(this.settings.language).noticeGraphRestored);
    } catch {
      // ignore
    }
  }

  public async openNativeGraphWithOverlay(): Promise<void> {
    if (!this.settings.overlayEnabled) {
      this.settings.overlayEnabled = true;
      await this.saveSettings();
    }

    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType("graph")[0];
    if (!leaf) {
      leaf = workspace.getLeaf("tab");
      if (leaf) {
        await leaf.setViewState({ type: "graph", active: true });
      }
    } else {
      await workspace.revealLeaf(leaf);
    }

    this.scheduleTimeout(() => {
      this.overlayManager.syncLeaves();
      this.overlayManager.expandAllDocks();
      this.updateStatusBar();
    }, 120);
  }

  private async loadSettings(data: Partial<ConstellationSettings> | null): Promise<void> {
    const previous = data ?? {};
    // Keep only current preferences. Rosters and live events are not configuration.
    const source = Object.fromEntries(Object.entries(previous).filter(([key]) =>
      Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key) || key === "graphBackup" || key.startsWith("phase2") || key.startsWith("phase4")));
    const s = this.settings = { ...DEFAULT_SETTINGS, ...source };
    const legacy = previous as { localAgentDirs?: {codex?:string}; healthProtectedPrefixes?: string[];
      codexSessionsDir?:string; enableCodexWatcher?:boolean;localAgentEnabled?:Record<string,boolean> };
    s.hosts = {};
    for (const [id, p] of Object.entries(previous.hosts ?? {})) {
      if (!/^[a-z][a-z0-9-]*$/.test(id) || !p || typeof p !== "object") continue;
      const entry:HostPreference = {};
      if (p.enabled === false) entry.enabled = false;
      if (typeof p.directory === "string" && p.directory.trim()) entry.directory = p.directory.trim();
      if (Object.keys(entry).length) s.hosts[id] = entry;
    }
    if (!s.hosts.codex) {
      const folder=String(legacy.codexSessionsDir || legacy.localAgentDirs?.codex || "").trim();
      if (folder || legacy.enableCodexWatcher === false)
        s.hosts.codex={...(folder?{directory:folder}:{}),...(legacy.enableCodexWatcher===false?{enabled:false}:{})};
    }
    const dirs=legacy.localAgentDirs as Record<string,string>|undefined;
    for(const prior of ["claude","gemini","windsurf","aider","cursor","opencode","copilot"]){
      const id=prior==="claude"?"claude-code":prior==="gemini"?"gemini-cli":prior;
      if(s.hosts[id])continue;
      const folder=dirs?.[prior]?.trim();
      if(folder||legacy.localAgentEnabled?.[prior]===false)s.hosts[id]={
        ...(folder?{directory:folder}:{}),...(legacy.localAgentEnabled?.[prior]===false?{enabled:false}:{})};
    }
    s.watchPaths = Array.isArray(s.watchPaths)?s.watchPaths.filter(p=>typeof p==="string"&&!!p.trim()).slice(0,200):[];
    s.protectedPaths = [...new Set([...(Array.isArray(s.protectedPaths) ? s.protectedPaths : []),
      ...(Array.isArray(legacy.healthProtectedPrefixes) ? legacy.healthProtectedPrefixes : [])]
      .filter((p): p is string => typeof p === "string" && !!p.trim()).map(p => p.trim()))];
    s.eventsEnabled = previous.eventsEnabled === true && typeof s.authToken === "string" && !!s.authToken.trim();
    const position = data?.toolbarPosition;
    const normalized = plan<[NonNullable<typeof position>["edge"], number] | null>(
      "toolbar-position", [position?.edge, position?.offset]);
    s.toolbarPosition = normalized ? {edge: normalized[0], offset: normalized[1]} : DEFAULT_SETTINGS.toolbarPosition;
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
