import { Notice, Plugin, TAbstractFile, TFile } from "obsidian";
import { CodexSessionWatcher } from "./codexWatcher";
import { GrokBridge } from "./grokBridge";
import { WorkMonitor, confirmGrok, monitorTitle } from "./workMonitor";
import { CodexUI } from "./codexView";
import { loadKernel, releaseKernel, kernel, plan } from "./pulseKernel";
import { cx } from "./codexI18n";
import { ConstellationEventServer } from "./eventServer";
import { computeAutoScaledTribalPhysics } from "./graphLayout";
import { getExtStrings, getRuntimeStrings, getStrings, resolveLang } from "./i18n";
import { getFeatureStrings, getPhase1Strings, getPhase2Strings, getPhase4Strings } from "./featureI18n";
import { getV24Strings } from "./v24I18n";
import { NativeGraphOverlayManager } from "./nativeGraphOverlay";
import { ConstellationSettingTab } from "./settings";
import {
  ConstellationSettings,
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
  public settings: ConstellationSettings = { ...DEFAULT_SETTINGS };
  public eventServer!: ConstellationEventServer;
  public codexWatcher!: CodexSessionWatcher;
  public codexUI!: CodexUI;
  public grok!: GrokBridge;
  private monitor?: WorkMonitor;
  public openMonitor(id?:string) {
    this.monitor?.close();
    this.monitor=new WorkMonitor(this,id);
    this.monitor.open();
  }
  public overlayManager!: NativeGraphOverlayManager;
  private statusBarEl: HTMLElement | null = null;
  private testLoopActive = false;
  private demoTaskSeq = 0;
  private botTestTimer: number | null = null;
  private codexTestTimer: number | null = null;
  private testBurstTimers = new Set<number>();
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
    // Configuration I/O and Wasm compilation are independent. No callback,
    // viewport or public service is installed until both have completed.
    const ready = loadKernel().catch(error => {
      if (generation !== this.lifecycle) return false;
      new Notice(cx("auto", "kernelError"));
      throw error;
    });
    try {
      const [loaded, data] = await Promise.all([ready, this.loadData()]);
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

    this.overlayManager = new NativeGraphOverlayManager(this.app, {
      onMonitor: id=>this.openMonitor(id),
      onGrokDrop: (bot,paths)=>{
        if(!this.grok?.profile(bot.id))return false;
        void confirmGrok(this,bot,paths);
        return true;
      },
      onCodexDrop: (paths, graph, files) => this.codexUI.compose(files || paths, graph),
      onPair: (mode, files) => this.codexUI.pair(mode, files),
      onCodexTasks: (path, file) => this.codexUI.history(file || path),
      getVersion: () => this.manifest.version,
      getSettings: () => this.settings,
      saveSettings: () => this.saveSettings(),
      getServerStatus: () => {
        const jsonl = this.eventServer
          ? this.eventServer.getJsonlStatus()
          : { enabled: false, path: "", offset: 0 };
        return {
          listening: this.eventServer ? this.eventServer.isListening() : false,
          port: this.eventServer ? this.eventServer.getBoundPort() : 0,
          error: this.eventServer ? this.eventServer.getLastError() : "",
          lastPacketAt: this.eventServer ? this.eventServer.getLastPacketAt() : 0,
          jsonlEnabled: jsonl.enabled,
          jsonlPath: jsonl.path,
        };
      },
      onActivityChange: () => this.updateStatusBar(),
      onTriggerTest: () => this.toggleContinuousTestLoop(),
      isTestLoopRunning: () => this.testLoopActive,
      onReconnectServer: () => this.restartEventServer(),
      onApplyPreset: (preset) => {
        if (preset === "restore") void this.restoreGraphBackup();
        else void this.applyGraphPreset(preset);
      },
    });

    this.grok=new GrokBridge({
      app:this.app, settings:()=>this.settings,
      port:()=>this.eventServer?.isListening()?this.eventServer.getBoundPort():0,
      emit:ev=>this.overlayManager.handleEvent(ev), changed:()=>this.updateStatusBar()
    });
    this.addCommand({id:"open-work-monitor",name:monitorTitle(activeLang),callback:()=>this.openMonitor()});
    this.eventServer = new ConstellationEventServer({
      onReceipt:(token,payload)=>this.grok.receive(token,payload),
      acceptExternal:ev=>!this.grok.owns(ev.bot_id||""),
      getVersion: () => this.manifest.version,
      getAuthToken: () => this.settings.authToken || "",
      getAgents: () => this.settings.agents,
      onSyncAgents: async (agents, replace) => {
        await this.overlayManager.syncAgents(agents, replace);
      },
      onEvent: (event) => {
        this.overlayManager.handleEvent(event);
      },
      onStatusChange: () => {
        this.overlayManager.broadcastDomSync();
        this.updateStatusBar();
      },
      getTelemetry: (nodePath) => this.overlayManager.getTelemetry(nodePath),
      getGraphContext: (nodePath) => this.overlayManager.getGraphContext(nodePath),
      getDiagnostics: () => this.overlayManager.getDiagnostics(),
    });
    this.overlayManager.setStreamListener((payload) => {
      this.eventServer?.broadcastStreamEvent(payload);
    });

    this.eventServer.start(this.settings.port);
    this.eventServer.configureJsonlTail(this.settings.jsonlPath);

    this.codexUI = new CodexUI(this, () => this.settings.language || "auto", signal => {
      this.overlayManager.handleCodexSignal(signal);
      if (!signal.activityOnly) this.updateStatusBar();
    }, {
      accepted: () => this.overlayManager.flashGraphLinks(),
      protectedPaths: () => this.settings.protectedPaths || [],
      highlight: (paths, persist) => this.overlayManager.highlightSources(paths,persist),
      created: (file, sources) => this.overlayManager.resultCreated(file,sources),
    });
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      if (file instanceof TFile) this.overlayManager.extendFileMenu(menu, file.path);
    }));
    this.codexWatcher = new CodexSessionWatcher(
      this.app,
      (signal) => this.overlayManager.handleCodexSignal(signal),
      () => this.settings.protectedPaths || [],
      () => this.settings.language || "auto",
      (threadId, turnId) => this.codexUI.tasks.ownsThread(threadId, turnId),
      threadId => this.codexUI.tasks.handoffNodes(threadId)
    );
    this.codexWatcher.configure(
      this.settings.enableCodexWatcher !== false && this.settings.localAgentEnabled?.codex !== false,
      this.settings.localAgentDirs?.codex?.trim() || this.settings.codexSessionsDir
    );

    this.statusBarEl = this.addStatusBarItem();
    this.statusBarEl.addClass("t1p-statusbar-item");
    this.registerDomEvent(this.statusBarEl, "click", () => {
      void this.openNativeGraphWithOverlay();
    });
    this.updateStatusBar();

    const str = getStrings(this.settings.language);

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
      id: "toggle-continuous-demo",
      name: str.cmdToggleDemo,
      callback: () => this.overlayManager.triggerTestPulse(),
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
        syncActiveEditorNote();
      })
    );

    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        this.overlayManager.setActiveEditorNote(
          file instanceof TFile && file.extension === "md" ? file.path : null
        );
      })
    );

    const handleVaultChange = (file: TAbstractFile, action: "create" | "modify") => {
      if (!(file instanceof TFile) || file.extension !== "md") return;
      this.overlayManager.changedNote(file);
      this.overlayManager.markAmbientHealthDirty();
      if (!this.settings.watchVaultWrites) return;
      if (this.overlayManager.wasRecentlyReportedViaEvent(file.path, 3000)) return;

      const s = getStrings(this.settings.language);
      this.overlayManager.handleEvent({
        bot_id: "local-edit",
        is_local_edit: true,
        bot_name: s.localEditName,
        duty: s.localEditDuty,
        color: "#64748b",
        state: "writing",
        stage: "write",
        direction: "write",
        output_path: file.path,
        output_label: file.basename,
        process_label: s.localEditDuty,
        status_text: `${action === "create" ? "+" : "~"} ${file.basename}`,
        ttl_ms: 8000,
      });
    };

    this.registerEvent(this.app.metadataCache.on("resolved", () => this.overlayManager.linksResolved()));
    this.registerEvent(this.app.vault.on("modify", (file) => handleVaultChange(file, "modify")));
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (file instanceof TFile && file.extension === "md") {
          this.overlayManager.markAmbientHealthDirty();
          this.overlayManager.changedNote(null,file.path);
          this.overlayManager.handleVaultDelete(file.path);
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (file instanceof TFile && file.extension === "md") {
          this.overlayManager.markAmbientHealthDirty();
          this.overlayManager.changedNote(file instanceof TFile ? file : null,oldPath);
          this.overlayManager.handleVaultRename(oldPath, file.path);
        }
      })
    );

    this.app.workspace.onLayoutReady(() => {
      if (generation !== this.lifecycle) return;
      // Obsidian also emits "create" for all existing notes while opening the vault.
      this.registerEvent(this.app.vault.on("create", (file) => handleVaultChange(file, "create")));
      this.overlayManager.syncLeaves();
      this.updateStatusBar();
    });
  }

  onunload(): void {
    this.monitor?.close();
    this.grok?.close();
    this.lifecycle++;
    this.codexUI?.close();
    this.stopContinuousTestLoop(false);
    for (const id of this.pendingTimers) window.clearTimeout(id);
    this.pendingTimers.clear();
    if (this.codexWatcher) this.codexWatcher.stop();
    if (this.eventServer) this.eventServer.stop();
    if (this.overlayManager) this.overlayManager.destroy();
    releaseKernel();
  }

  public updateStatusBar(): void {
    if (!this.statusBarEl) return;
    const str = getStrings(this.settings.language);
    const listening = this.eventServer?.isListening();
    const events = this.overlayManager?.getLiveAgentCount() ?? 0;
    const jobs = this.codexUI?.tasks.activeCount ?? 0;
    const activity = [events ? str.statusBarActive(events) : "", jobs ? "Codex × " + jobs : ""].filter(Boolean);
    const server = listening ? str.statusBarIdle(this.settings.agents.length) : str.statusBarError;
    this.statusBarEl.empty();
    const dot = this.statusBarEl.createSpan({
      cls: "t1p-sb-dot " + (!listening ? "is-err" : activity.length ? "is-active" : "is-ok"),
    });
    dot.setAttribute("aria-hidden", "true");
    // The loopback ingress and the App Server stdio connection are independent.
    this.statusBarEl.createSpan({
      text: [...(!activity.length || !listening ? [server] : []), ...activity].join(" · "),
    });
    this.statusBarEl.setAttribute("title", [server, ...activity].join(" · "));
  }

  public reconfigurePhase1Watchers(): void {
    this.overlayManager?.phase1?.configureWatchers();
    this.codexWatcher?.configure(
      this.settings.enableCodexWatcher !== false && (this.settings.localAgentEnabled?.codex ?? true) !== false,
      this.settings.localAgentDirs?.codex?.trim() || this.settings.codexSessionsDir
    );
  }

  public syncOverlaySettings(): void {
    this.eventServer.configureJsonlTail(this.settings.jsonlPath);
    this.overlayManager.syncLeaves();
    this.overlayManager.broadcastDomSync();
    this.overlayManager.triggerNativeRedraw();
    this.updateStatusBar();
  }

  public restartEventServer(settled?: (ok: boolean) => void): void {
    this.eventServer.start(this.settings.port, settled);
    this.eventServer.configureJsonlTail(this.settings.jsonlPath);
    this.scheduleTimeout(() => {
      this.overlayManager.broadcastDomSync();
      this.updateStatusBar();
    }, 250);
  }

  private randInt(min: number, max: number): number {
    return min + Math.floor(Math.random() * (max - min + 1));
  }

  private pickRandomFrom<T>(arr: readonly T[]): T {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  private shuffleCopy<T>(arr: readonly T[]): T[] {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  private scheduleTestBurstTimeout(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.testBurstTimers.delete(id);
      fn();
    }, ms);
    this.testBurstTimers.add(id);
  }

  public toggleContinuousTestLoop(): void {
    if (this.testLoopActive) {
      this.stopContinuousTestLoop(true);
      return;
    }
    this.testLoopActive = true;

    // Decoupled async schedulers: bot avatars and the Codex eyeball roam & fire independently
    this.emitRandomCodexTestPulse(true);
    this.emitRandomBotTestPulse(true);
    this.scheduleNextBotTestPulse();
    this.scheduleNextCodexTestPulse();
    this.overlayManager.broadcastDomSync();
  }

  private scheduleNextBotTestPulse(): void {
    if (!this.testLoopActive) return;
    const delayMs = this.randInt(2950, 4100);
    this.botTestTimer = window.setTimeout(() => {
      this.botTestTimer = null;
      if (!this.testLoopActive) return;
      if (!this.overlayManager.isFrozen() && !this.overlayManager.isReplaying()) {
        this.emitRandomBotTestPulse(false);
      }
      this.scheduleNextBotTestPulse();
    }, delayMs);
  }

  private scheduleNextCodexTestPulse(): void {
    if (!this.testLoopActive) return;
    const delayMs = kernel().focus_window(5, 1, Math.random());
    this.codexTestTimer = window.setTimeout(() => {
      this.codexTestTimer = null;
      if (!this.testLoopActive) return;
      if (!this.overlayManager.isFrozen() && !this.overlayManager.isReplaying()) {
        this.emitRandomCodexTestPulse();
      }
      this.scheduleNextCodexTestPulse();
    }, delayMs);
  }

  public stopContinuousTestLoop(clearSessions = true): void {
    this.testLoopActive = false;
    if (this.botTestTimer !== null) {
      window.clearTimeout(this.botTestTimer);
      this.botTestTimer = null;
    }
    if (this.codexTestTimer !== null) {
      window.clearTimeout(this.codexTestTimer);
      this.codexTestTimer = null;
    }
    for (const id of this.testBurstTimers) window.clearTimeout(id);
    this.testBurstTimers.clear();
    if (clearSessions && this.overlayManager) {
      this.overlayManager.clearTestBucketAndVisuals();
    }
    this.overlayManager?.broadcastDomSync();
  }

  private emitRandomBotTestPulse(initialBurst: boolean): void {
    const str = getStrings(this.settings.language);
    const ext = getExtStrings(this.settings.language);

    const botIds =
      this.settings.agents.length > 0
        ? this.settings.agents.map((a) => a.id)
        : ["A01", "A02", "A03", "A04", "E01", "E02", "E03", "E04"];
    // A new assignment may only take an idle slot, never retarget live work.
    const sessions = this.overlayManager.getActiveSessions();
    const shuffledBots = this.shuffleCopy(Array.from(new Set(botIds)).filter(id => {
      const s = sessions.get(id);
      return !s || s.expiresAt <= Date.now();
    }));
    if (!shuffledBots.length) return;
    const batchCount = initialBurst
      ? Math.min(shuffledBots.length, this.randInt(2, 4))
      : 1;

    const visibleNodeIds = this.overlayManager.pickRandomVisibleDemoNodes(batchCount * 2 + 2);
    if (!visibleNodeIds.length) return;
    const pickPath = (idx: number): string => visibleNodeIds[idx % visibleNodeIds.length];
    const basenameOf = (p: string): string => p.split("/").pop()?.replace(/\.md$/i, "") || p;

    const stateSpecs = [
      { state: "reading" as const, direction: "read" as const, tools: ["read-note", "context-load", "verify-hash"], label: str.procReading },
      { state: "writing" as const, direction: "write" as const, tools: ["vault-sync", "note-draft", "link-weld", "merge-note"], label: str.procWriting },
      { state: "coding" as const, direction: "write" as const, tools: ["esbuild", "patch-apply", "refactor", "build-bundle"], label: str.procCoding },
      { state: "thinking" as const, direction: "read" as const, tools: ["planner", "architect", "plan-route"], label: str.procThinking },
      { state: "reviewing" as const, direction: "read" as const, tools: ["rubric-audit", "diff-review", "qa-gate"], label: str.procReviewing },
      { state: "searching" as const, direction: "read" as const, tools: ["graph-query", "index-scan", "tag-scan"], label: str.stateSearching },
      { state: "testing" as const, direction: "read" as const, tools: ["e2e-verify", "smoke-test", "unit-test"], label: str.stateTesting },
      { state: "waiting" as const, direction: "read" as const, tools: ["decision-card"], label: str.procWaiting },
    ];


    for (let i = 0; i < batchCount; i++) {
      const bid = shuffledBots[i];
      const taskTag = `DEMO-${++this.demoTaskSeq}`;
      const staggerMs = i === 0 ? 0 : this.randInt(180, initialBurst ? 950 : 620) * i;
      const inPath = pickPath(i * 2);
      const outPath = pickPath(i * 2 + 1);
      const isError = Math.random() < 0.07;
      const spec = this.pickRandomFrom(stateSpecs);
      const ttlMs = this.randInt(12200, 17400);

      // Optional organic inter-bot collaboration link (~30% chance, random peer)
      let parentBotId: string | undefined;
      let handoffTo: string | undefined;
      if (shuffledBots.length > 1 && Math.random() < 0.30) {
        const peer = shuffledBots[(i + this.randInt(1, shuffledBots.length - 1)) % shuffledBots.length];
        if (Math.random() < 0.5) parentBotId = peer;
        else handoffTo = peer;
      }

      const emitOne = () => {
        if (!this.testLoopActive || this.overlayManager.isFrozen() || this.overlayManager.isReplaying()) return;
        const busy = this.overlayManager.getActiveSessions().get(bid);
        if (busy && busy.expiresAt > Date.now()) return;
        if (isError) {
          this.overlayManager.handleEvent({
            bot_id: bid,
            state: "error",
            stage: "error",
            direction: "write",
            tool_name: "guard-check",
            task_id: taskTag,
            output_path: outPath,
            process_label: Math.random() < 0.5 ? str.procProtected : `${ext.hcConflict} · ${ext.hcBroken}`,
            status_text: basenameOf(outPath),
            ttl_ms: ttlMs,
            is_test: true,
          });
          return;
        }
        const primaryPath = spec.direction === "write" ? outPath : inPath;
        this.overlayManager.handleEvent({
          bot_id: bid,
          state: spec.state,
          direction: spec.direction,
          tool_name: this.pickRandomFrom(spec.tools),
          task_id: taskTag,
          parent_bot_id: parentBotId,
          handoff_to: handoffTo,
          input_path: spec.direction === "read" || Math.random() < 0.45 ? inPath : undefined,
          output_path: spec.direction === "write" ? outPath : undefined,
          process_label: spec.label,
          status_text: basenameOf(primaryPath),
          ttl_ms: ttlMs,
          is_test: true,
        });
      };

      if (staggerMs === 0) emitOne();
      else this.scheduleTestBurstTimeout(emitOne, staggerMs);
    }
  }

  private emitRandomCodexTestPulse(first = false): void {
    this.overlayManager.demoHarvest(first ? 5 : this.randInt(3, 5));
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
    }, 120);
  }

  private async loadSettings(data: Partial<ConstellationSettings> | null): Promise<void> {
    this.settings = { ...DEFAULT_SETTINGS, ...(data || {}) };
    const s = this.settings;
    s.grokProfiles=Array.isArray(s.grokProfiles)?s.grokProfiles.filter(p=>p && typeof p.bot==="string" && /^bigbboy-grok-[0-9a-f-]{36}$/.test(p.key)).map(p=>({bot:p.bot,key:p.key})):[];
    // Do not send authToken, raw settings, avatars or historical events into Wasm.
    const agents = Array.isArray(s.agents) ? s.agents : [];
    const update = plan<{ keep: number[]; save: boolean; paths: boolean; heat: boolean }>("migrate", [
      agents.map(a => a ? String(a.id ?? "") : null), Array.isArray(s.protectedPaths),
      !!s.nodeHeat7d && typeof s.nodeHeat7d === "object"
    ]);
    s.agents = update.keep.map(i => agents[i]);
    if (update.paths) s.protectedPaths = [];
    if (update.heat) s.nodeHeat7d = {};
    if (update.save) await this.saveData(s);
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
