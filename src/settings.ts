import { kernel, plan } from "./pulseKernel";
import { App, Notice, PluginSettingTab, Setting, requestUrl } from "obsidian";
import { getExtStrings, getRuntimeStrings, getStrings } from "./i18n";
import type BigBBoyAgentPulsePlugin from "./main";
import { monitorTitle } from "./monitorI18n";
import { cx } from "./codexI18n";
import { DockSide, hexToRgbString, pickPaletteColor } from "./types";
import { getPhase1Strings, getPhase2Strings, getPhase3Strings, getPhase4Strings } from "./featureI18n";
import { HEALTH_CHECK_IDS, effectiveHealthChecks, presetChecks, type HealthPreset } from "./vaultHealth";
import { LOCAL_AGENT_IDS, LOCAL_AGENT_NAMES, effectiveAgentEnabled } from "./localCodingAgentWatcher";
import { getV24Strings, resolveV24Lang } from "./v24I18n";
import { ACTOR_SOURCES, effectiveFlags, effectiveSources, presetSources, type Phase2Flags, type Phase2Preset } from "./phase2Ecosystem";

export class ConstellationSettingTab extends PluginSettingTab {
  private plugin: BigBBoyAgentPulsePlugin;

  constructor(app: App, plugin: BigBBoyAgentPulsePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  private cowPy(label: string, text: string): void {
    void navigator.clipboard.writeText(text).then(() => {
      new Notice(getStrings(this.plugin.settings.language).noticeCopied(label));
    });
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const str = getStrings(this.plugin.settings.language);

    new Setting(containerEl)
      .setName(str.settingsHeading(this.plugin.manifest.version))
      .setHeading();
    const lang = this.plugin.settings.language;
    new Setting(containerEl).setName("Codex × Grok Bot").addButton(b=>b.setButtonText(monitorTitle(lang)).onClick(()=>this.plugin.openMonitor()));
    new Setting(containerEl).setName("Codex").setDesc(cx(lang,"guide"))
      .addButton(b => b.setButtonText(cx(lang,"history")).onClick(() => this.plugin.codexUI.history()));

    // v2.4 graphical settings board (v2.3 Figure 3, A–E)
    const diagInit = this.plugin.overlayManager.getDiagnostics();
    this.renderV24Board(containerEl, diagInit.nativeNodesCount);
    const v24Legacy = containerEl.createEl("details", { cls: "t1p-settings-details t1p-v24-legacy" });
    v24Legacy.createEl("summary", { text: str.setAdvVisualHeading });

    // ⚡ 30-Second Quick Onboarding Wizard (top of Settings for Marketplace users)
    const wizardCard = v24Legacy.createDiv({ cls: "t1p-wizard-card" });
    const wPort = this.plugin.settings.port || 18923;
    const wTok = this.plugin.settings.authToken?.trim();
    const wAuthCurl = wTok ? ` -H "Authorization: Bearer ${wTok}"` : "";
    const wAuthPy = wTok ? `, "Authorization": "Bearer ${wTok}"` : "";
    const wCurl = `curl -s -X POST http://127.0.0.1:${wPort}/event -H "Content-Type: application/json"${wAuthCurl} -d '{"bot_id":"Agent-1","state":"writing","phase":"progress","output_path":"README.md","process_label":"Updating note"}'`;
    const wHook = JSON.stringify(
      {
        hooks: {
          PostToolUse: [
            {
              matcher: "Write|Edit",
              hooks: [
                {
                  type: "command",
                  command: `curl -s -X POST http://127.0.0.1:${wPort}/event -H "Content-Type: application/json"${wAuthCurl} -d '{"bot_id":"Claude-Code","state":"writing","output_path":"$CLAUDE_FILE_PATH","tool_name":"Write"}'`,
                },
              ],
            },
          ],
        },
      },
      null,
      2
    );
    const wPy = `import urllib.request, json\nreq = urllib.request.Request("http://127.0.0.1:${wPort}/event", data=json.dumps({"bot_id":"Agent-1","state":"writing","output_path":"README.md","process_label":"Updating note"}).encode(), headers={"Content-Type":"application/json"${wAuthPy}})\nurllib.request.urlopen(req, timeout=2)`;

    new Setting(wizardCard).setName(str.wizardHeading).setHeading();
    const statusBox = wizardCard.createDiv({ cls: "t1p-wizard-status" });
    const initOk = this.plugin.eventServer.isListening() && this.plugin.eventServer.getBoundPort() === wPort;
    statusBox.addClass(initOk ? "is-ok" : "is-err");
    statusBox.setText(
      initOk
        ? str.wizardStatusListening(
            this.plugin.eventServer.getBoundPort(),
            this.plugin.overlayManager.getLiveAgentCount(),
            diagInit.nativeNodesCount,
            diagInit.vaultNotesCount
          )
        : str.wizardStatusOffline(this.plugin.eventServer.getLastError() || str.healthOff)
    );

    let checking = false;
    const runHealthCheck = async (pulse = false) => {
      if (checking) return;
      checking = true;
      statusBox.removeClass("is-ok", "is-err");
      statusBox.setText(str.wizardStatusChecking(wPort));
      try {
        await this.plugin.eventServer.checkLoopback(wPort, pulse, () => requestUrl({
          url: `http://127.0.0.1:${wPort}/health`, method: "GET", headers: { "X-Pulse-Check": "1" }, throw: false,
        }));
        if (!statusBox.isConnected) return;
        const d = this.plugin.overlayManager.getDiagnostics();
        statusBox.addClass("is-ok");
        statusBox.setText(str.wizardHealthOk(wPort, this.plugin.overlayManager.getLiveAgentCount(), d.nativeNodesCount, d.vaultNotesCount));
        if (pulse) new Notice(str.noticeSelfTestSent);
      } catch (err) {
        if (!statusBox.isConnected) return;
        statusBox.addClass("is-err");
        statusBox.setText(str.wizardHealthUnreachable(wPort, err instanceof Error ? err.message : String(err)));
      } finally {
        checking = false;
      }
    };

    new Setting(wizardCard)
      .setName(str.wizardLiveDiagHeading)
      .addButton((b) => b.setButtonText(str.wizardHealthBtn).onClick(() => void runHealthCheck()))
      .addButton((b) =>
        b.setCta().setButtonText(str.wizardPulseBtn).onClick(() => void runHealthCheck(true))
      );

    new Setting(wizardCard)
      .setName(str.wizardQuickCopyHeading)
      .addButton((b) => b.setButtonText(str.wizardCopyCurl).onClick(() => this.cowPy("curl", wCurl)))
      .addButton((b) =>
        b.setButtonText(str.wizardCopyHook).onClick(() => this.cowPy("Codex / Claude Hook", wHook))
      )
      .addButton((b) => b.setButtonText(str.wizardCopyPy).onClick(() => this.cowPy("Python", wPy)));

    new Setting(v24Legacy)
      .setName(str.setLang)
      .setDesc(str.setLangDesc)
      .addDropdown((dd) =>
        dd
          .addOption("auto", "Auto (Obsidian)")
          .addOption("zh", "简体中文")
          .addOption("en", "English")
          .addOption("ja", "日本語")
          .addOption("ko", "한국어")
          .addOption("de", "Deutsch")
          .addOption("fr", "Français")
          .addOption("es", "Español")
          .addOption("pt", "Português (BR)")
          .setValue(this.plugin.settings.language || "auto")
          .onChange(async (value) => {
            this.plugin.settings.language = value;
            await this.plugin.saveSettings();
            this.plugin.syncOverlaySettings();
            this.display();
          })
      );

    new Setting(v24Legacy)
      .setName(str.setOverlay)
      .setDesc(str.setOverlayDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.overlayEnabled).onChange(async (value) => {
          this.plugin.settings.overlayEnabled = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

    new Setting(v24Legacy)
      .setName(str.setLocalGraph)
      .setDesc(str.setLocalGraphDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableLocalGraph).onChange(async (value) => {
          this.plugin.settings.enableLocalGraph = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

    new Setting(v24Legacy)
      .setName(str.setDockSide)
      .setDesc(str.setDockSideDesc)
      .addDropdown((dd) =>
        dd
          .addOption("right", str.sideRight)
          .addOption("left", str.sideLeft)
          .setValue(this.plugin.settings.dockSide || "right")
          .onChange(async (value) => {
            this.plugin.settings.dockSide = value as DockSide;
            await this.plugin.saveSettings();
            this.plugin.syncOverlaySettings();
          })
      );

    new Setting(v24Legacy)
      .setName(str.setSoftLinks)
      .setDesc(str.setSoftLinksDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.softGraphLinks).onChange(async (value) => {
          this.plugin.settings.softGraphLinks = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

    new Setting(v24Legacy)
      .setName(str.setAutoFit)
      .setDesc(str.setAutoFitDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.autoFitGraphViewport).onChange(async (value) => {
          this.plugin.settings.autoFitGraphViewport = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(v24Legacy)
      .setName(str.setAfterglow)
      .setDesc(str.setAfterglowDesc)
      .addText((text) =>
        text
          .setPlaceholder("4")
          .setValue(String(this.plugin.settings.afterglowMinutes ?? 4))
          .onChange(async (value) => {
            const parsed = Number.parseFloat(value.trim());
            if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 120) {
              this.plugin.settings.afterglowMinutes = parsed;
              await this.plugin.saveSettings();
            }
          })
      );

    const ext = getExtStrings(this.plugin.settings.language);
    new Setting(v24Legacy)
      .setName(`${ext.tpMassDel} (%)`)
      .setDesc(`${ext.tpMassDel} (default: 35%)`)
      .addText((text) =>
        text
          .setValue(String(this.plugin.settings.massDeletionPct ?? 35))
          .onChange(async (val) => {
            const n = Number(val);
            if (kernel().setting_value(1, n, 0, 0)) {
              this.plugin.settings.massDeletionPct = n;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(v24Legacy)
      .setName(`${ext.hcBloated} (${ext.hcWords})`)
      .setDesc(`${ext.auditSubBloated} (default: 3000)`)
      .addText((text) =>
        text
          .setValue(String(this.plugin.settings.bloatedWords ?? 3000))
          .onChange(async (val) => {
            const n = Number(val);
            if (kernel().setting_value(2, n, 0, 0)) {
              this.plugin.settings.bloatedWords = n;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(v24Legacy)
      .setName(`${ext.hcStale} (days)`)
      .setDesc(`${ext.auditSubBrokenStale} (default: 30)`)
      .addText((text) =>
        text
          .setValue(String(this.plugin.settings.staleDays ?? 30))
          .onChange(async (val) => {
            const n = Number(val);
            if (kernel().setting_value(3, n, 0, 0)) {
              this.plugin.settings.staleDays = n;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(v24Legacy)
      .setName(`${ext.hcSecret} — Exempt Folders`)
      .setDesc(`${ext.hcSecret} (comma-separated)`)
      .addText((text) =>
        text
          .setValue((this.plugin.settings.exemptFolders || []).join(", "))
          .onChange(async (val) => {
            this.plugin.settings.exemptFolders = val
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean);
            await this.plugin.saveSettings();
          })
      );

    new Setting(v24Legacy)
      .setName(str.setStalledSec)
      .setDesc(str.setStalledSecDesc)
      .addText((text) =>
        text
          .setPlaceholder("90")
          .setValue(String(this.plugin.settings.stalledAfterSec ?? 90))
          .onChange(async (value) => {
            const parsed = Number.parseInt(value.trim(), 10);
            if (kernel().setting_value(4, parsed, 0, 0)) {
              this.plugin.settings.stalledAfterSec = parsed;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(v24Legacy)
      .setName(str.setWatchVault)
      .setDesc(str.setWatchVaultDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.watchVaultWrites).onChange(async (value) => {
          this.plugin.settings.watchVaultWrites = value;
          await this.plugin.saveSettings();
        })
      );

    // Collapsible advanced visual toggles
    const advDetails = v24Legacy.createEl("details", { cls: "t1p-settings-details" });
    advDetails.createEl("summary", { text: str.setAdvVisualHeading });

    new Setting(advDetails)
      .setName(str.setLabels)
      .setDesc(str.setLabelsDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.showNodeLabelsOnActive).onChange(async (value) => {
          this.plugin.settings.showNodeLabelsOnActive = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );


    new Setting(advDetails)
      .setName(str.setHandoff)
      .setDesc(str.setHandoffDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableHandoffArcs).onChange(async (value) => {
          this.plugin.settings.enableHandoffArcs = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(advDetails)
      .setName(getExtStrings(this.plugin.settings.language).idlePatrolName)
      .setDesc(getExtStrings(this.plugin.settings.language).idlePatrolDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableIdlePatrol !== false).onChange(async (value) => {
          this.plugin.settings.enableIdlePatrol = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

    new Setting(advDetails)
      .setName(getExtStrings(this.plugin.settings.language).nodeHealthMarkersName)
      .setDesc(getExtStrings(this.plugin.settings.language).nodeHealthMarkersDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableNodeHealthMarkers !== false).onChange(async (value) => {
          this.plugin.settings.enableNodeHealthMarkers = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

    new Setting(advDetails)
      .setName(str.setRadar)
      .setDesc(str.setRadarDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableOffscreenRadar).onChange(async (value) => {
          this.plugin.settings.enableOffscreenRadar = value;
          await this.plugin.saveSettings();
        })
      );

    // ===== Phase 1: deep health inspection, multi-agent watchers, dual-core synergy =====
    {
      const P = getPhase1Strings(this.plugin.settings.language);
      const st = this.plugin.settings;
      const save = async () => {
        await this.plugin.saveSettings();
        this.plugin.syncOverlaySettings();
        this.plugin.reconfigurePhase1Watchers();
      };
      const box = v24Legacy.createDiv({ cls: "t1p-phase1-settings" });
      new Setting(box).setName(P.secTitle).setDesc(P.secDesc).setHeading();
      new Setting(box)
        .setName(P.preset)
        .setDesc(P.presetDesc)
        .addDropdown((dd) => {
          dd.addOption("minimal", P.minimal).addOption("standard", P.standard).addOption("full", P.full).addOption("custom", P.custom);
          dd.setValue(st.phase1Preset || "standard").onChange(async (v) => {
            st.phase1Preset = v as "minimal" | "standard" | "full" | "custom";
            if (v !== "custom") {
              const preset = v as HealthPreset;
              st.healthChecks = { ...presetChecks(preset) };
              Object.assign(st, plan("health-agents", [preset, LOCAL_AGENT_IDS]));
            }
            await save();
            this.display();
          });
        });
      const checks = effectiveHealthChecks(st);
      new Setting(box).setName(P.healthTitle).setHeading();
      for (const id of HEALTH_CHECK_IDS) {
        const nameKey = ("c_" + id) as keyof typeof P;
        new Setting(box).setName(String(P[nameKey])).addToggle((tg) =>
          tg.setValue(checks[id]).onChange(async (v) => {
            st.healthChecks = { ...effectiveHealthChecks(st), [id]: v };
            st.phase1Preset = "custom";
            await save();
          })
        );
      }
      let staleStr = String(st.staleDays ?? 30);
      new Setting(box)
        .setName(P.staleDays)
        .setDesc(P.staleDaysDesc)
        .addText((t) => t.setValue(staleStr).onChange(async (v) => {
          const n = Number.parseInt(v, 10);
          if (kernel().setting_value(5, n, 0, 0)) { st.staleDays = n; await save(); }
        }));
      new Setting(box)
        .setName(P.reqKeys)
        .setDesc(P.reqKeysDesc)
        .addText((t) => t.setValue((st.healthRequiredFrontmatterKeys || []).join(", ")).onChange(async (v) => {
          st.healthRequiredFrontmatterKeys = v.split(",").map((x) => x.trim()).filter(Boolean);
          await save();
        }));
      new Setting(box)
        .setName(P.protPaths)
        .setDesc(P.protPathsDesc)
        .addText((t) => t.setValue((st.healthProtectedPrefixes && st.healthProtectedPrefixes.length ? st.healthProtectedPrefixes : st.protectedPaths || []).join(", ")).onChange(async (v) => {
          st.healthProtectedPrefixes = v.split(",").map((x) => x.trim()).filter(Boolean);
          await save();
        }));
      new Setting(box).setName(P.agentsTitle).setDesc(P.agentsDesc).setHeading();
      const watcher = this.plugin.codexWatcher.getStatus();
      for (const a of LOCAL_AGENT_IDS) {
        new Setting(box)
          .setName(LOCAL_AGENT_NAMES[a])
          .setDesc(a === "codex" ? P.agentDir + " · " + str.watchedLogs(watcher.watchedCount) : P.agentDir)
          .addToggle((tg) => tg.setValue(effectiveAgentEnabled(st, a) && (a !== "codex" || st.enableCodexWatcher !== false)).onChange(async (v) => {
            if (a === "codex") st.enableCodexWatcher = v;
            st.localAgentEnabled = { ...(st.localAgentEnabled || {}), [a]: v };
            st.phase1Preset = "custom";
            await save();
          }))
          .addText((t) => t.setValue(st.localAgentDirs?.[a] || (a === "codex" ? st.codexSessionsDir : "") || "").onChange(async (v) => {
            if (a === "codex") st.codexSessionsDir = v.trim();
            st.localAgentDirs = { ...(st.localAgentDirs || {}), [a]: v.trim() };
            await save();
          }));
      }
      new Setting(box).setName(P.synTitle).setHeading();
      new Setting(box).setName(P.synPostEdit).setDesc(P.synPostEditDesc).addToggle((tg) =>
        tg.setValue(st.synergyPostEditInspect !== false).onChange(async (v) => { st.synergyPostEditInspect = v; st.phase1Preset = "custom"; await save(); }));
      new Setting(box).setName(P.synConflict).setDesc(P.synConflictDesc).addToggle((tg) =>
        tg.setValue(st.synergyConflictAlert !== false).onChange(async (v) => { st.synergyConflictAlert = v; st.phase1Preset = "custom"; await save(); }));
      new Setting(box).setName(P.conflictWindow).addText((t) =>
        t.setValue(String(st.synergyConflictWindowSec ?? 15)).onChange(async (v) => {
          const n = Number.parseInt(v, 10);
          if (kernel().setting_value(6, n, 0, 0)) { st.synergyConflictWindowSec = n; await save(); }
        }));
      new Setting(box).setName(P.synDispatch).setDesc(P.synDispatchDesc).addToggle((tg) =>
        tg.setValue(st.synergyDispatch !== false).onChange(async (v) => { st.synergyDispatch = v; st.phase1Preset = "custom"; await save(); }));
    }

    // ===== Phase 2: full-source avatar ecosystem & status visuals =====
    {
      const Q = getPhase2Strings(this.plugin.settings.language);
      const P1 = getPhase1Strings(this.plugin.settings.language);
      const st = this.plugin.settings;
      const save = async () => {
        await this.plugin.saveSettings();
        this.plugin.syncOverlaySettings();
      };
      const box = v24Legacy.createDiv({ cls: "t1p-phase2-settings" });
      new Setting(box).setName(Q.secTitle).setDesc(Q.secDesc).setHeading();
      new Setting(box)
        .setName(Q.preset)
        .setDesc(Q.presetDesc)
        .addDropdown((dd) => {
          dd.addOption("minimal", P1.minimal).addOption("standard", P1.standard).addOption("full", P1.full).addOption("custom", P1.custom);
          dd.setValue(st.phase2Preset || "standard").onChange(async (v) => {
            st.phase2Preset = v as Phase2Preset | "custom";
            if (v !== "custom") {
              const preset = v as Phase2Preset;
              st.phase2Sources = { ...presetSources(preset) };
              const options = effectiveFlags({ phase2Preset: preset });
              st.phase2GroupedBar = options.groupedBar;
              st.phase2WorkflowBeams = options.workflowBeams;
              st.phase2BeamAggregation = options.beamAggregation;
              st.phase2DispatchArcs = options.dispatchArcs;
              st.phase2BlockedBadge = options.blockedBadge;
              st.phase2LoadRing = options.loadRing;
            }
            await save();
            this.display();
          });
        });
      new Setting(box).setName(Q.sourcesTitle).setHeading();
      const srcs = effectiveSources(st);
      for (const src of ACTOR_SOURCES) {
        const key = ("s_" + src) as keyof typeof Q;
        new Setting(box).setName(String(Q[key])).addToggle((tg) =>
          tg.setValue(srcs[src] !== false).onChange(async (v) => {
            st.phase2Sources = { ...effectiveSources(st), [src]: v };
            st.phase2Preset = "custom";
            await save();
          })
        );
      }
      const flags = effectiveFlags(st);
      const flagRows: Array<[keyof Phase2Flags, "phase2GroupedBar" | "phase2WorkflowBeams" | "phase2BeamAggregation" | "phase2DispatchArcs" | "phase2BlockedBadge" | "phase2LoadRing"]> = [
        ["groupedBar", "phase2GroupedBar"],
        ["workflowBeams", "phase2WorkflowBeams"],
        ["beamAggregation", "phase2BeamAggregation"],
        ["dispatchArcs", "phase2DispatchArcs"],
        ["blockedBadge", "phase2BlockedBadge"],
        ["loadRing", "phase2LoadRing"],
      ];
      for (const [fk, sk] of flagRows) {
        new Setting(box)
          .setName(String(Q[fk]))
          .setDesc(String(Q[(fk + "Desc") as keyof typeof Q]))
          .addToggle((tg) =>
            tg.setValue(flags[fk]).onChange(async (v) => {
              st[sk] = v;
              st.phase2Preset = "custom";
              await save();
            })
          );
      }
    }

    // Historical preferences remain readable, without implying an active radar.
    {
      const st = this.plugin.settings;
      const R = getPhase3Strings(st.language);
      const F = getPhase4Strings(st.language);
      const archived = v24Legacy.createEl("details");
      archived.createEl("summary", { text: getV24Strings(st.language).phase3Removed + " · " + str.archivedSettings });
      const rows: [string, boolean | number | undefined][] = [
        [R.enabled, st.phase3Enabled], [R.portMonitor, st.phase3PortMonitor],
        [R.gitTracker, st.phase3GitTracker], [R.resourceRadar, st.phase3ResourceRadar],
        [R.cpuWarn, st.phase3CpuWarnPct], [R.memWarn, st.phase3MemWarnPct],
        [R.diskWarn, st.phase3DiskWarnFreePct], [R.hotWatcher, st.phase3HotDirWatcher],
        [R.github, st.phase3GithubAvatar], [R.hosts, st.phase3HostAvatars],
        [R.processes, st.phase3ProcessAvatars], [R.channels, st.phase3ChannelAvatars],
        [F.incRadar, st.phase4IncludeRadar], [F.incPlatform, st.phase4IncludePlatform],
      ];
      for (const [label, value] of rows) {
        archived.createDiv({ text: label + " · " + (value === undefined ? "—" :
          typeof value === "boolean" ? (value ? "✓" : "✕") : String(value)) });
      }
    }

    // ===== Phase 4: unified operations center =====
    {
      const F = getPhase4Strings(this.plugin.settings.language);
      const st = this.plugin.settings;
      const save = async () => {
        await this.plugin.saveSettings();
        this.plugin.syncOverlaySettings();
      };
      const box = v24Legacy.createDiv({ cls: "t1p-phase4-settings" });
      new Setting(box).setName(F.secTitle).setDesc(F.secDesc).setHeading();
      new Setting(box).setName(F.enabled).setDesc(F.enabledDesc).addToggle((tg) =>
        tg.setValue(st.phase4Enabled !== false).onChange(async (v) => { st.phase4Enabled = v; await save(); }));
      new Setting(box).setName(F.alertCenter).setDesc(F.alertCenterDesc).addToggle((tg) =>
        tg.setValue(st.phase4AlertCenter !== false).onChange(async (v) => { st.phase4AlertCenter = v; await save(); }));
      const inc: Array<["phase4IncludeHealth" | "phase4IncludeConflicts" | "phase4IncludeBlocked", string]> = [
        ["phase4IncludeHealth", F.incHealth],
        ["phase4IncludeConflicts", F.incConflicts],
        ["phase4IncludeBlocked", F.incBlocked],
      ];
      for (const [key, name] of inc) {
        new Setting(box).setName(name).addToggle((tg) =>
          tg.setValue(st[key] !== false).onChange(async (v) => { st[key] = v; await save(); }));
      }
      new Setting(box).setName(F.snoozeMin).addText((t) => t.setValue(String(st.phase4SnoozeMin ?? 30)).onChange(async (v) => {
        const n = Number.parseInt(v, 10);
        if (kernel().setting_value(7, n, 0, 0)) { st.phase4SnoozeMin = n; await save(); }
      }));
      new Setting(box).setName(F.overview).setDesc(F.overviewDesc).addToggle((tg) =>
        tg.setValue(st.phase4Overview !== false).onChange(async (v) => { st.phase4Overview = v; await save(); }));
      const inc2: Array<["phase4IncludeGotcha" | "phase4IncludeSimilar", string]> = [
        ["phase4IncludeGotcha", F.incGotcha],
        ["phase4IncludeSimilar", F.incSimilar],
      ];
      for (const [key, name] of inc2) {
        new Setting(box).setName(name).addToggle((tg) =>
          tg.setValue(st[key] !== false).onChange(async (v) => { st[key] = v; await save(); }));
      }
      new Setting(box).setName(F.gotchaRadar).setDesc(F.gotchaRadarDesc).addToggle((tg) =>
        tg.setValue(st.phase4GotchaRadar !== false).onChange(async (v) => { st.phase4GotchaRadar = v; await save(); void this.plugin.overlayManager?.phase4i?.scan(); }));
      new Setting(box).setName(F.gotchaMin).addText((t) => t.setValue(String(st.phase4GotchaMinNotes ?? 2)).onChange(async (v) => {
        const n = Number.parseInt(v, 10);
        if (kernel().setting_value(8, n, 0, 0)) { st.phase4GotchaMinNotes = n; await save(); void this.plugin.overlayManager?.phase4i?.scan(); }
      }));
      new Setting(box).setName(F.similarToggle).setDesc(F.similarToggleDesc).addToggle((tg) =>
        tg.setValue(st.phase4SimilarNotes !== false).onChange(async (v) => { st.phase4SimilarNotes = v; await save(); void this.plugin.overlayManager?.phase4i?.scan(); }));
      new Setting(box).setName(F.similarThreshold).addText((t) => t.setValue(String(st.phase4SimilarThreshold ?? 0.72)).onChange(async (v) => {
        const n = Number.parseFloat(v);
        if (Number.isFinite(n) && n >= 0.5 && n <= 1) { st.phase4SimilarThreshold = n; await save(); void this.plugin.overlayManager?.phase4i?.scan(); }
      }));
      new Setting(box).setName(F.readingHeat).setDesc(F.readingHeatDesc).addToggle((tg) =>
        tg.setValue(st.phase4ReadingHeat !== false).onChange(async (v) => { st.phase4ReadingHeat = v; await save(); }));
      new Setting(box).setName(F.coReadMin).addText((t) => t.setValue(String(st.phase4CoReadMin ?? 3)).onChange(async (v) => {
        const n = Number.parseInt(v, 10);
        if (kernel().setting_value(9, n, 0, 0)) { st.phase4CoReadMin = n; await save(); }
      }));
    }

    // Local Event Server Port & Security
    const statusText = this.plugin.eventServer.isListening()
      ? `http://127.0.0.1:${this.plugin.eventServer.getBoundPort()} (/health, /agents/sync, /event, /events/batch)`
      : this.plugin.eventServer.getLastError() || "Not listening";

    let pendingPort = String(this.plugin.settings.port);
    new Setting(v24Legacy)
      .setName(str.setPort)
      .setDesc(str.setPortDesc(statusText))
      .addText((text) =>
        text
          .setPlaceholder("18923")
          .setValue(pendingPort)
          .onChange((value) => {
            pendingPort = value.trim();
          })
      )
      .addButton((btn) =>
        btn.setButtonText(str.applyPort).onClick(async () => {
          const parsed = Number(pendingPort);
          if (Number.isInteger(parsed) && kernel().setting_value(10, parsed, 0, 0)) {
            this.plugin.settings.port = parsed;
            await this.plugin.saveSettings();
            this.plugin.restartEventServer(ok => {
              new Notice(ok ? str.noticePortApplied(parsed) : str.wizardStatusOffline(this.plugin.eventServer.getLastError()));
              if (statusBox.isConnected) this.display();
            });
          }
        })
      );

    new Setting(v24Legacy)
      .setName(str.setToken)
      .setDesc(str.setTokenDesc)
      .addText((text) =>
        text
          .setPlaceholder("(optional)")
          .setValue(this.plugin.settings.authToken || "")
          .onChange(async (value) => {
            this.plugin.settings.authToken = value.trim();
            await this.plugin.saveSettings();
          })
      )
      .addButton((btn) =>
        btn.setButtonText(str.genToken).onClick(async () => {
          const rand = Array.from(crypto.getRandomValues(new Uint8Array(16)))
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("");
          this.plugin.settings.authToken = rand;
          await this.plugin.saveSettings();
          this.display();
        })
      );

    new Setting(v24Legacy)
      .setName(str.setJsonl)
      .setDesc(str.setJsonlDesc)
      .addText((text) =>
        text
          .setPlaceholder("/path/to/events.jsonl")
          .setValue(this.plugin.settings.jsonlPath || "")
          .onChange(async (value) => {
            this.plugin.settings.jsonlPath = value.trim();
            await this.plugin.saveSettings();
            this.plugin.syncOverlaySettings();
          })
      );

    new Setting(v24Legacy)
      .setName(str.setProtected)
      .setDesc(str.setProtectedDesc)
      .addTextArea((ta) =>
        ta
          .setPlaceholder("locked-folder/\nbrain/core-rules")
          .setValue((this.plugin.settings.protectedPaths || []).join("\n"))
          .onChange(async (value) => {
            this.plugin.settings.protectedPaths = value
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean);
            await this.plugin.saveSettings();
          })
      );


    const rt = getRuntimeStrings(this.plugin.settings.language);
    new Setting(v24Legacy)
      .setName(rt.setReportFolder)
      .setDesc(rt.setReportFolderDesc)
      .addText((text) =>
        text
          .setPlaceholder("Agent-Pulse-Reports")
          .setValue(this.plugin.settings.reportFolder ?? "Agent-Pulse-Reports")
          .onChange(async (value) => {
            this.plugin.settings.reportFolder = value.trim();
            await this.plugin.saveSettings();
          })
      );

    // 30-Second One-Click AI Integration Snippets & Live Diagnostics
    new Setting(v24Legacy).setName(str.secQuickConnect).setHeading();
    const port = wPort;
    const tok = wTok;
    const authHdrPs = tok ? ` -Headers @{Authorization="Bearer ${tok}"}` : "";
    const psSnippet = `Invoke-RestMethod -Uri "http://127.0.0.1:${port}/event" -Method Post -ContentType "application/json"${authHdrPs} -Body (@{bot_id="Agent-1";state="writing";phase="progress";output_path="README.md";process_label="Updating note"} | ConvertTo-Json)`;
    const codexHookSnippet = JSON.stringify(
      {
        bot_id: "Codex",
        state: "writing",
        phase: "progress",
        output_path: "<changed-note.md>",
        tool_name: "codex-apply",
        task_id: "TASK-01",
      },
      null,
      2
    );
    const grokBotSnippet = JSON.stringify(
      {
        bot_id: "A01",
        bot_name: "Grok Bot",
        state: "writing",
        phase: "progress",
        input_path: "brain/index.md",
        output_path: "brain/snapshot.md",
        handoff_to: "E01",
        task_id: "R-PULSE",
      },
      null,
      2
    );

    new Setting(v24Legacy)
      .setName(str.quickConnectDesc)
      .addButton((b) =>
        b.setButtonText("Grok Bot").onClick(() => this.cowPy("Grok Bot", grokBotSnippet))
      )
      .addButton((b) =>
        b
          .setButtonText("Claude Code")
          .onClick(() => this.cowPy("Claude Code Hook", wHook))
      )
      .addButton((b) =>
        b.setButtonText("Codex").onClick(() => this.cowPy("Codex Hook", codexHookSnippet))
      );

    new Setting(v24Legacy)
      .setName("CLI / SDK")
      .addButton((b) => b.setButtonText("Python").onClick(() => this.cowPy("Python", wPy)))
      .addButton((b) =>
        b.setButtonText("PowerShell").onClick(() => this.cowPy("PowerShell", psSnippet))
      )
      .addButton((b) => b.setButtonText("cURL").onClick(() => this.cowPy("cURL", wCurl)))
      .addButton((b) =>
        b.setButtonText(str.btnCopyDiag).onClick(() => {
          const diag = {
            plugin: "bigbboy-agent-pulse-ui",
            version: this.plugin.manifest.version,
            listening: this.plugin.eventServer.isListening(),
            port: this.plugin.eventServer.getBoundPort(),
            lastPacketAt: this.plugin.eventServer.getLastPacketAt(),
            ...this.plugin.overlayManager.getDiagnostics(),
          };
          this.cowPy(str.btnCopyDiag, JSON.stringify(diag, null, 2));
        })
      )
      .addButton((b) =>
        b
          .setButtonText(this.plugin.overlayManager.isTestLoopRunning() ? str.stopTest : str.testPulse)
          .setCta()
          .onClick(() => {
            const manager = this.plugin.overlayManager;
            manager.triggerTestPulse();
            b.setButtonText(manager.isTestLoopRunning() ? str.stopTest : str.testPulse);
          })
      );

    // Tribal Galaxy Layout Presets
    new Setting(v24Legacy).setName(str.secPresets).setHeading();
    new Setting(v24Legacy)
      .setName("graph.json")
      .addButton((b) =>
        b
          .setButtonText(str.presetCompact).onClick(() => void this.plugin.applyGraphPreset("compact"))
      )
      .addButton((b) =>
        b.setButtonText(str.presetRestore).onClick(() => void this.plugin.restoreGraphBackup())
      );

    // Connected Agents List
    new Setting(v24Legacy).setName(str.secAgents(this.plugin.settings.agents.length)).setHeading();

    new Setting(v24Legacy)
      .setName(str.addAgent)
      .setDesc(str.addAgentDesc)
      .addButton((btn) =>
        btn
          .setButtonText(str.btnAddAgent)
          .setCta()
          .onClick(async () => {
            const idx = this.plugin.settings.agents.length;
            const pal = pickPaletteColor(idx);
            this.plugin.settings.agents.push({
              id: `Agent-${idx + 1}`,
              name: `Agent ${idx + 1}`,
              duty: "Workspace Assistant",
              avatarUrl: "",
              color: pal.color,
              accentRgb: pal.rgb,
            });
            await this.plugin.saveSettings();
            this.plugin.syncOverlaySettings();
            this.display();
          })
      );

    this.plugin.settings.agents.forEach((agent, index) => {
      const row = new Setting(v24Legacy).setName(agent.name || agent.id).setDesc(`ID: ${agent.id}`);

      row.addText((text) =>
        text
          .setPlaceholder("Name")
          .setValue(agent.name)
          .onChange(async (val) => {
            agent.name = val.trim() || agent.id;
            await this.plugin.saveSettings();
            this.plugin.syncOverlaySettings();
          })
      );

      row.addText((text) =>
        text
          .setPlaceholder("https:// or data:image/...")
          .setValue(agent.avatarUrl || "")
          .onChange(async (val) => {
            agent.avatarUrl = val.trim();
            await this.plugin.saveSettings();
            this.plugin.syncOverlaySettings();
          })
      );

      row.addColorPicker((picker) =>
        picker.setValue(agent.color || "#0284c7").onChange(async (val) => {
          agent.color = val;
          agent.accentRgb = hexToRgbString(val);
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

      row.addButton((btn) =>
        btn
          .setButtonText(str.btnDelete)
          .setWarning()
          .onClick(async () => {
            this.plugin.settings.agents.splice(index, 1);
            await this.plugin.saveSettings();
            this.plugin.syncOverlaySettings();
            this.display();
          })
      );
    });
    // Move legacy controls (everything after the legacy <details>) into it.
    let sib: Element | null = v24Legacy.nextElementSibling;
    while (sib) {
      const next: Element | null = sib.nextElementSibling;
      v24Legacy.appendChild(sib);
      sib = next;
    }
  }

  private renderV24Board(containerEl: HTMLElement, nativeNodesCount: number): void {
    const st = this.plugin.settings;
    let obs = "";
    try { obs = window.localStorage?.getItem("language") || ""; } catch { obs = ""; }
    const S = getV24Strings(resolveV24Lang(st.language, obs));
    const save = async () => {
      await this.plugin.saveSettings();
      this.plugin.syncOverlaySettings();
    };
    const board = containerEl.createDiv({ cls: "t1p-v24-settings" });

    // Header: title + role chips + presets with thumbnail previews
    const top = board.createDiv({ cls: "t1p-v24-set-top" });
    top.createDiv({ cls: "t1p-v24-set-title", text: S.setTitle });
    const roles = top.createDiv({ cls: "t1p-v24-roles" });
    for (const [ico, label] of [["👤", S.roleAvatar], ["⚪", S.roleNode], ["👁", S.roleEye], ["🕳", S.roleCore]]) {
      const c = roles.createSpan({ cls: "t1p-v24-role" });
      c.createSpan({ cls: "t1p-v24-role-ico", text: ico });
      c.createSpan({ text: label });
    }
    top.createSpan({ cls: "t1p-v24-chip", text: "✕ " + S.phase3Removed });

    const presets = board.createDiv({ cls: "t1p-v24-presets" });
    const quiet = st.enableIdlePatrol !== false;
    const mkPreset = (label: string, active: boolean, holo: boolean, apply: () => void) => {
      const card = presets.createDiv({ cls: "t1p-v24-preset" + (active ? " is-active" : ""), attr: { role: "button", tabindex: "0", "aria-pressed": active ? "true" : "false" } });
      card.createDiv({ cls: "t1p-v24-preset-name", text: (holo ? "✦ " : "🌙 ") + label });
      const thumb = card.createDiv({ cls: "t1p-v24-thumb" + (holo ? " is-holo" : "") });
      thumb.createSpan({ cls: "t1p-v24-thumb-eye" });
      thumb.createSpan({ cls: "t1p-v24-thumb-core" });
      thumb.createSpan({ cls: "t1p-v24-thumb-node n1" });
      thumb.createSpan({ cls: "t1p-v24-thumb-node n2" });
      if (active) card.createSpan({ cls: "t1p-v24-check", text: "✓" });
      card.addEventListener("click", () => { apply(); void save().then(() => this.display()); });
    };
    mkPreset(S.presetQuiet, quiet, false, () => { st.enableIdlePatrol = true; });
    mkPreset(S.presetHolo, !quiet, true, () => { st.enableIdlePatrol = false; });
    const carriers = presets.createDiv({ cls: "t1p-v24-carriers" });
    for (const c of [S.carrierMain, S.carrierDrawer, S.carrierPopout]) carriers.createSpan({ cls: "t1p-v24-chip is-ok", text: c + " ✓" });

    const grid = board.createDiv({ cls: "t1p-v24-set-grid" });
    const section = (letter: string, title: string, badge?: string) => {
      const sec = grid.createDiv({ cls: "t1p-v24-set-sec" });
      const h = sec.createDiv({ cls: "t1p-v24-set-sechead" });
      h.createSpan({ cls: "t1p-v24-letter", text: letter });
      h.createSpan({ cls: "t1p-v24-set-sectitle", text: title });
      if (badge) h.createSpan({ cls: "t1p-v24-chip", text: badge });
      return sec;
    };
    const row = (sec: HTMLElement, label: string) => {
      const r = sec.createDiv({ cls: "t1p-v24-set-row" });
      r.createSpan({ cls: "t1p-v24-set-label", text: label });
      return r;
    };
    const toggle = (sec: HTMLElement, label: string, value: boolean, on: (v: boolean) => void) => {
      const r = row(sec, label);
      const t = r.createDiv({ cls: "t1p-v24-toggle" + (value ? " is-on" : ""), attr: { role: "switch", tabindex: "0", "aria-checked": value ? "true" : "false", "aria-label": label } });
      t.createSpan({ cls: "t1p-v24-toggle-knob" });
      const flip = () => { on(!value); void save().then(() => this.display()); };
      t.addEventListener("click", flip);
      t.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(); } });
    };
    const slider = (sec: HTMLElement, label: string, value: number, min: number, max: number, step: number, unit: string, on: (v: number) => void) => {
      const r = row(sec, label);
      const inp = r.createEl("input", { cls: "t1p-v24-slider", attr: { type: "range", min: String(min), max: String(max), step: String(step), value: String(value), "aria-label": label } });
      const out = r.createSpan({ cls: "t1p-v24-slider-val", text: `${value} ${unit}` });
      inp.addEventListener("input", () => out.setText(`${inp.value} ${unit}`));
      inp.addEventListener("change", () => { on(Number(inp.value)); void save(); });
    };

    // A — main graph stage
    const str = getStrings(st.language);
    const A = section("A", S.secA, "Obsidian");
    row(A, S.lodNodes).createSpan({ cls: "t1p-v24-chip", text: String(nativeNodesCount) });
    toggle(A, S.healthyPlain, st.enableNodeHealthMarkers === false, (v) => { st.enableNodeHealthMarkers = !v; });
    // Sample the settings window once. Do not claim to measure graph FPS.
    const fpsRow = row(A, "Obsidian · " + S.fps);
    const wave = fpsRow.createDiv({ cls: "t1p-v24-wave", attr: { role: "img", "aria-label": S.fps } });
    const sample = fpsRow.createSpan({ cls: "t1p-v24-slider-val", text: "…" });
    const view = fpsRow.ownerDocument.defaultView;
    let start = 0, last = 0, frames = 0;
    const frame = (now: number) => {
      if (!view || !wave.isConnected) return;
      if (!start) start = now;
      if (last && now > last) {
        frames++;
        if (wave.childElementCount >= 18) wave.firstElementChild?.remove();
        wave.createSpan({ cls: "t1p-v24-wave-bar" }).style.height = Math.min(100, 1200 / (now - last)) + "%";
        sample.setText(Math.round(1000 * frames / (now - start)) + " fps");
      }
      last = now;
      if (now - start < 1000) view.requestAnimationFrame(frame);
    };
    view?.requestAnimationFrame(frame);

    const B = section("B", S.secB, S.sources);
    const srcs = B.createDiv({ cls: "t1p-v24-srcchips" });
    const chips: [string, boolean][] = [
      ["🤖 " + S.srcAi + " · Codex × " + this.plugin.codexUI.tasks.activeCount, this.plugin.codexUI.tasks.activeCount > 0],
      ["🛠 " + S.srcLocal + " · " + str.setWatchVault, st.watchVaultWrites],
      ["🔌 " + S.srcExternal + " · HTTP", this.plugin.eventServer.isListening()],
    ];
    for (const [label, on] of chips) srcs.createSpan({ cls: "t1p-v24-chip" + (on ? " is-ok" : ""), text: label + (on ? " ✓" : " —") });
    slider(B, "⏳ " + S.stall, st.stalledAfterSec ?? 90, 30, 300, 10, "s", (v) => { st.stalledAfterSec = v; });
    const dots = row(B, S.conflictRadar + " · " + str.visualPreview);
    const dl = dots.createDiv({ cls: "t1p-v24-statedots" });
    for (const [cls, label] of [["is-think", "●"], ["is-stall", "◌"], ["is-off", "✕"], ["is-conflict", "⚡"]]) {
      const d = dl.createSpan({ cls: "t1p-v24-statedot " + cls, text: label });
      d.setAttribute("title", label);
    }

    // C — eyeball health & healing
    const C = section("C", S.secC);
    toggle(C, "👁 " + S.idlePatrolCtl, st.enableIdlePatrol !== false, (v) => { st.enableIdlePatrol = v; });
    toggle(C, "✚ " + S.l1Auto, st.enableL1AutoRepair === true, (v) => { st.enableL1AutoRepair = v; });
    const tiers = C.createDiv({ cls: "t1p-v24-tiers" });
    for (const [cls, t, sub] of [["is-l1", S.l1Short, "×1"], ["is-l2", S.l2Short, "✓"], ["is-l3", "🔒 " + S.l3Short, "∞"]]) {
      const card = tiers.createDiv({ cls: "t1p-v24-tier " + cls });
      card.createDiv({ cls: "t1p-v24-tier-name", text: t });
      card.createDiv({ cls: "t1p-v24-tier-sub", text: sub });
    }
    C.createDiv({ cls: "t1p-v24-fuse" }).createSpan({ text: "🛡 " + S.fuse });

    // D — timeline, daily, black-hole cleanup
    const D = section("D", S.secD, str.visualPreview);
    const ring = row(D, S.memRing);
    const rg = ring.createDiv({ cls: "t1p-v24-miniring", text: "1h" });
    rg.setAttribute("role", "img");
    const idx = row(D, S.noIndexSetting);
    idx.createSpan({ cls: "t1p-v24-chip is-ok", text: "✕ " + S.noIndex });
    const wz = row(D, S.zeroWrite);
    wz.createSpan({ cls: "t1p-v24-chip", text: "🕳 · " + str.visualPreview });

    // E — safety boundary + probes
    const E = section("E", S.secE, str.visualPreview);
    const locks = E.createDiv({ cls: "t1p-v24-locks" });
    locks.createSpan({ cls: "t1p-v24-chip is-lock", text: "🔒 " + S.l3Uuid });
    locks.createSpan({ cls: "t1p-v24-chip is-lock", text: "🔒 " + S.l3Mc04 });
    for (const p of st.protectedPaths || []) locks.createSpan({ cls: "t1p-v24-chip is-lock", text: "🔒 " + p });
    const probes = E.createDiv({ cls: "t1p-v24-probes", attr: { title: str.visualPreview } });
    for (const [ico, label] of [["⚡", S.probeConflict], ["↻", S.probeRecur], ["⏳", S.probeStall], ["⚪", S.probeOffline], ["🟢", S.probeHeal], ["🛡", S.probeCollide], ["🔒", S.probeRedact], ["↺", S.probeReset]]) {
      const p = probes.createDiv({ cls: "t1p-v24-probe", attr: { role: "button", tabindex: "0", title: label, "aria-label": label } });
      p.createSpan({ cls: "t1p-v24-probe-ico", text: ico });
      p.createSpan({ cls: "t1p-v24-probe-label", text: label });
      const preview = () => {
        p.toggleClass("is-fired", true);
        window.setTimeout(() => p.toggleClass("is-fired", false), 900);
        new Notice(str.visualPreview + " · " + label, 1300);
      };
      p.addEventListener("click", preview);
      p.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); preview(); } });
    }
  }
}
