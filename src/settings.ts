import { App, Notice, PluginSettingTab, Setting, requestUrl } from "obsidian";
import { getExtStrings, getRuntimeStrings, getStrings } from "./i18n";
import type BigBBoyAgentPulsePlugin from "./main";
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

  private copySnippet(label: string, text: string): void {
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

    // v2.4 graphical settings board (v2.3 Figure 3, A–E)
    this.renderV24Board(containerEl);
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
    const diagInit = this.plugin.overlayManager.getDiagnostics();
    const initOk = this.plugin.eventServer.isListening();
    statusBox.addClass(initOk ? "is-ok" : "is-err");
    statusBox.setText(
      initOk
        ? str.wizardStatusListening(
            this.plugin.eventServer.getBoundPort(),
            diagInit.activeAgents.length,
            diagInit.nativeNodesCount,
            diagInit.vaultNotesCount
          )
        : str.wizardStatusOffline(this.plugin.eventServer.getLastError() || str.healthOff)
    );

    const runHealthCheck = async () => {
      statusBox.removeClass("is-ok", "is-err");
      statusBox.setText(str.wizardStatusChecking(wPort));
      try {
        const res = await requestUrl({ url: `http://127.0.0.1:${wPort}/health`, method: "GET", throw: false });
        const data = (res.json || {}) as { ok?: boolean; port?: number };
        const d = this.plugin.overlayManager.getDiagnostics();
        if (res.status >= 200 && res.status < 300 && data?.ok !== false) {
          statusBox.addClass("is-ok");
          statusBox.setText(
            str.wizardHealthOk(wPort, d.activeAgents.length, d.nativeNodesCount, d.vaultNotesCount)
          );
        } else {
          statusBox.addClass("is-err");
          statusBox.setText(str.wizardHealthErr(res.status, wPort));
        }
      } catch (err) {
        statusBox.addClass("is-err");
        statusBox.setText(str.wizardHealthUnreachable(wPort, err instanceof Error ? err.message : String(err)));
      }
    };

    const sendRealTestPulse = async () => {
      const files = this.app.vault.getMarkdownFiles();
      const targetNote = files[0]?.path || "README.md";
      const payload = {
        bot_id: "QuickStart",
        bot_name: "QuickStart Bot",
        state: "writing",
        direction: "write",
        phase: "progress",
        output_path: targetNote,
        process_label: "QuickStart Test Pulse",
        ttl_ms: 8000,
      };
      try {
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (wTok) headers["Authorization"] = `Bearer ${wTok}`;
        const res = await requestUrl({
          url: `http://127.0.0.1:${wPort}/event`,
          method: "POST",
          headers,
          body: JSON.stringify(payload),
          throw: false,
        });
        if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
      } catch {
        this.plugin.overlayManager.handleEvent(payload);
      }
      new Notice(str.noticeSelfTestSent);
      await runHealthCheck();
    };

    new Setting(wizardCard)
      .setName(str.wizardLiveDiagHeading)
      .addButton((b) => b.setButtonText(str.wizardHealthBtn).onClick(() => void runHealthCheck()))
      .addButton((b) =>
        b.setCta().setButtonText(str.wizardPulseBtn).onClick(() => void sendRealTestPulse())
      );

    new Setting(wizardCard)
      .setName(str.wizardQuickCopyHeading)
      .addButton((b) => b.setButtonText(str.wizardCopyCurl).onClick(() => this.copySnippet("curl", wCurl)))
      .addButton((b) =>
        b.setButtonText(str.wizardCopyHook).onClick(() => this.copySnippet("Codex / Claude Hook", wHook))
      )
      .addButton((b) => b.setButtonText(str.wizardCopyPy).onClick(() => this.copySnippet("Python", wPy)));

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
            if (!Number.isNaN(n) && n >= 10 && n <= 95) {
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
            if (!Number.isNaN(n) && n >= 500 && n <= 50000) {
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
            if (!Number.isNaN(n) && n >= 7 && n <= 365) {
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
            if (!Number.isNaN(parsed) && parsed >= 15 && parsed <= 3600) {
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
              const agents: Record<string, boolean> = {};
              for (const a of LOCAL_AGENT_IDS) agents[a] = preset === "full" ? true : preset === "standard" ? a === "codex" || a === "claude" : a === "codex";
              st.localAgentEnabled = agents;
              st.synergyPostEditInspect = true;
              st.synergyConflictAlert = preset !== "minimal";
              st.synergyDispatch = preset !== "minimal";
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
          if (Number.isFinite(n) && n >= 1 && n <= 3650) { st.staleDays = n; await save(); }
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
      for (const a of LOCAL_AGENT_IDS) {
        new Setting(box)
          .setName(LOCAL_AGENT_NAMES[a])
          .setDesc(P.agentDir)
          .addToggle((tg) => tg.setValue(effectiveAgentEnabled(st, a)).onChange(async (v) => {
            st.localAgentEnabled = { ...(st.localAgentEnabled || {}), [a]: v };
            st.phase1Preset = "custom";
            await save();
          }))
          .addText((t) => t.setValue(st.localAgentDirs?.[a] || "").onChange(async (v) => {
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
          if (Number.isFinite(n) && n >= 1 && n <= 600) { st.synergyConflictWindowSec = n; await save(); }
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
              const minimal = preset === "minimal";
              st.phase2GroupedBar = true;
              st.phase2WorkflowBeams = !minimal;
              st.phase2BeamAggregation = true;
              st.phase2DispatchArcs = !minimal;
              st.phase2BlockedBadge = true;
              st.phase2LoadRing = !minimal;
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

    // ===== Phase 3: local engineering radar + platform/device/channel avatars =====
    // v2.4: Phase 3 local hardware radar removed from the settings UI (kept unrendered for compatibility).
    if (false as boolean) {
      const R = getPhase3Strings(this.plugin.settings.language);
      const st = this.plugin.settings;
      const save = async () => {
        await this.plugin.saveSettings();
        this.plugin.syncOverlaySettings();
        this.plugin.reconfigurePhase3Radar();
      };
      const box = v24Legacy.createDiv({ cls: "t1p-phase3-settings" });
      new Setting(box).setName(R.secTitle).setDesc(R.secDesc).setHeading();
      new Setting(box).setName(R.enabled).setDesc(R.enabledDesc).addToggle((tg) =>
        tg.setValue(st.phase3Enabled !== false).onChange(async (v) => { st.phase3Enabled = v; await save(); }));
      const splitList = (v: string) => v.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
      const toggle = (key: "phase3PortMonitor" | "phase3GitTracker" | "phase3ResourceRadar" | "phase3HotDirWatcher" | "phase3GithubAvatar" | "phase3HostAvatars" | "phase3ProcessAvatars" | "phase3ChannelAvatars", name: string, desc: string) => {
        new Setting(box).setName(name).setDesc(desc).addToggle((tg) =>
          tg.setValue(st[key] !== false).onChange(async (v) => { st[key] = v; await save(); }));
      };
      const text = (name: string, desc: string, get: () => string, set: (v: string) => void) => {
        new Setting(box).setName(name).setDesc(desc).addText((t) => t.setValue(get()).onChange(async (v) => { set(v.trim()); await save(); }));
      };
      const num = (name: string, get: () => number, set: (n: number) => void, min: number, max: number) => {
        new Setting(box).setName(name).addText((t) => t.setValue(String(get())).onChange(async (v) => {
          const n = Number(v);
          if (Number.isFinite(n) && n >= min && n <= max) { set(n); await save(); }
        }));
      };
      new Setting(box).setName(R.radarTitle).setHeading();
      toggle("phase3PortMonitor", R.portMonitor, R.portMonitorDesc);
      text(R.ports, R.portsDesc, () => (st.phase3Ports || []).join(", "), (v) => { st.phase3Ports = splitList(v); });
      toggle("phase3GitTracker", R.gitTracker, R.gitTrackerDesc);
      text(R.repoPath, R.repoPathDesc, () => st.phase3RepoPath || "", (v) => { st.phase3RepoPath = v; });
      text(R.testFile, R.testFileDesc, () => st.phase3TestSummaryFile || "", (v) => { st.phase3TestSummaryFile = v; });
      toggle("phase3ResourceRadar", R.resourceRadar, R.resourceRadarDesc);
      num(R.cpuWarn, () => st.phase3CpuWarnPct ?? 85, (n) => { st.phase3CpuWarnPct = n; }, 1, 100);
      num(R.memWarn, () => st.phase3MemWarnPct ?? 90, (n) => { st.phase3MemWarnPct = n; }, 1, 100);
      text(R.diskPath, R.diskPathDesc, () => st.phase3DiskPath || "", (v) => { st.phase3DiskPath = v; });
      num(R.diskWarn, () => st.phase3DiskWarnFreePct ?? 15, (n) => { st.phase3DiskWarnFreePct = n; }, 0, 100);
      num(R.diskAlert, () => st.phase3DiskAlertFreePct ?? 5, (n) => { st.phase3DiskAlertFreePct = n; }, 0, 100);
      toggle("phase3HotDirWatcher", R.hotWatcher, R.hotWatcherDesc);
      text(R.hotDirs, R.hotDirsDesc, () => (st.phase3HotDirs || []).join(", "), (v) => { st.phase3HotDirs = splitList(v); });
      new Setting(box).setName(R.avatarsTitle).setHeading();
      toggle("phase3GithubAvatar", R.github, R.githubDesc);
      text(R.githubFile, "", () => st.phase3GithubSnapshotFile || "", (v) => { st.phase3GithubSnapshotFile = v; });
      toggle("phase3HostAvatars", R.hosts, R.hostsDesc);
      text(R.hostsFile, "", () => st.phase3HostsFile || "", (v) => { st.phase3HostsFile = v; });
      num(R.hostOffline, () => st.phase3HostOfflineSec ?? 120, (n) => { st.phase3HostOfflineSec = n; }, 5, 86400);
      toggle("phase3ProcessAvatars", R.processes, R.processesDesc);
      text(R.processNames, R.processNamesDesc, () => (st.phase3Processes || []).join(", "), (v) => { st.phase3Processes = splitList(v); });
      toggle("phase3ChannelAvatars", R.channels, R.channelsDesc);
      text(R.channelFile, "", () => st.phase3ChannelEventsFile || "", (v) => { st.phase3ChannelEventsFile = v; });
      num(R.pollSec, () => st.phase3PollSec ?? 15, (n) => { st.phase3PollSec = n; }, 5, 3600);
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
      const inc: Array<["phase4IncludeHealth" | "phase4IncludeConflicts" | "phase4IncludeBlocked" | "phase4IncludeRadar" | "phase4IncludePlatform", string]> = [
        ["phase4IncludeHealth", F.incHealth],
        ["phase4IncludeConflicts", F.incConflicts],
        ["phase4IncludeBlocked", F.incBlocked],
        ["phase4IncludeRadar", F.incRadar],
        ["phase4IncludePlatform", F.incPlatform],
      ];
      for (const [key, name] of inc) {
        new Setting(box).setName(name).addToggle((tg) =>
          tg.setValue(st[key] !== false).onChange(async (v) => { st[key] = v; await save(); }));
      }
      new Setting(box).setName(F.snoozeMin).addText((t) => t.setValue(String(st.phase4SnoozeMin ?? 30)).onChange(async (v) => {
        const n = Number.parseInt(v, 10);
        if (Number.isFinite(n) && n >= 1 && n <= 1440) { st.phase4SnoozeMin = n; await save(); }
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
        if (Number.isFinite(n) && n >= 2 && n <= 50) { st.phase4GotchaMinNotes = n; await save(); void this.plugin.overlayManager?.phase4i?.scan(); }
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
        if (Number.isFinite(n) && n >= 1 && n <= 100) { st.phase4CoReadMin = n; await save(); }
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
          const parsed = Number.parseInt(pendingPort, 10);
          if (!Number.isNaN(parsed) && parsed >= 1024 && parsed <= 65535) {
            this.plugin.settings.port = parsed;
            await this.plugin.saveSettings();
            this.plugin.restartEventServer();
            new Notice(str.noticePortApplied(parsed));
            this.display();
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
    const port = this.plugin.settings.port || 18923;
    const tok = this.plugin.settings.authToken?.trim();
    const authHdrCurl = tok ? ` -H "Authorization: Bearer ${tok}"` : "";
    const authHdrPy = tok ? `, "Authorization": "Bearer ${tok}"` : "";
    const authHdrPs = tok ? ` -Headers @{Authorization="Bearer ${tok}"}` : "";

    const curlSnippet = `curl -s -X POST http://127.0.0.1:${port}/event -H "Content-Type: application/json"${authHdrCurl} -d '{"bot_id":"Agent-1","state":"writing","phase":"progress","output_path":"README.md","process_label":"Updating note"}'`;
    const psSnippet = `Invoke-RestMethod -Uri "http://127.0.0.1:${port}/event" -Method Post -ContentType "application/json"${authHdrPs} -Body (@{bot_id="Agent-1";state="writing";phase="progress";output_path="README.md";process_label="Updating note"} | ConvertTo-Json)`;
    const pySnippet = `import urllib.request, json\nreq = urllib.request.Request("http://127.0.0.1:${port}/event", data=json.dumps({"bot_id":"Agent-1","state":"writing","output_path":"README.md","process_label":"Updating note"}).encode(), headers={"Content-Type":"application/json"${authHdrPy}})\nurllib.request.urlopen(req, timeout=2)`;
    const claudeHookSnippet = JSON.stringify(
      {
        hooks: {
          PostToolUse: [
            {
              matcher: "Write|Edit",
              hooks: [
                {
                  type: "command",
                  command: `curl -s -X POST http://127.0.0.1:${port}/event -H "Content-Type: application/json"${authHdrCurl} -d '{"bot_id":"Claude-Code","state":"writing","output_path":"$CLAUDE_FILE_PATH","tool_name":"Write"}'`,
                },
              ],
            },
          ],
        },
      },
      null,
      2
    );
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
        b.setButtonText("Grok Bot").onClick(() => this.copySnippet("Grok Bot", grokBotSnippet))
      )
      .addButton((b) =>
        b
          .setButtonText("Claude Code")
          .onClick(() => this.copySnippet("Claude Code Hook", claudeHookSnippet))
      )
      .addButton((b) =>
        b.setButtonText("Codex").onClick(() => this.copySnippet("Codex Hook", codexHookSnippet))
      );

    new Setting(v24Legacy)
      .setName("CLI / SDK")
      .addButton((b) => b.setButtonText("Python").onClick(() => this.copySnippet("Python", pySnippet)))
      .addButton((b) =>
        b.setButtonText("PowerShell").onClick(() => this.copySnippet("PowerShell", psSnippet))
      )
      .addButton((b) => b.setButtonText("cURL").onClick(() => this.copySnippet("cURL", curlSnippet)))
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
          this.copySnippet(str.btnCopyDiag, JSON.stringify(diag, null, 2));
        })
      )
      .addButton((b) =>
        b
          .setButtonText(str.btnSelfTest)
          .setCta()
          .onClick(() => this.plugin.sendManualSelfTestPulse())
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

  private renderV24Board(containerEl: HTMLElement): void {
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
    const A = section("A", S.secA, "60fps LOD");
    { const lr = row(A, S.lod); lr.createSpan({ cls: "t1p-v24-chip", text: "1500 " + S.lodNodes }); }
    toggle(A, S.healthyPlain, st.enableNodeHealthMarkers === false, (v) => { st.enableNodeHealthMarkers = !v; });
    const fpsRow = row(A, S.fps);
    const wave = fpsRow.createDiv({ cls: "t1p-v24-wave", attr: { role: "img", "aria-label": S.fps + " 60fps" } });
    for (let i = 0; i < 18; i++) wave.createSpan({ cls: "t1p-v24-wave-bar" }).style.height = (40 + Math.round(20 * Math.sin(i * 0.9))) + "%";
    fpsRow.createSpan({ cls: "t1p-v24-slider-val", text: "60fps" });

    // B — agent live status
    const B = section("B", S.secB, S.sources);
    const srcs = B.createDiv({ cls: "t1p-v24-srcchips" });
    for (const [ico, label] of [["🤖", S.srcAi], ["🛠", S.srcLocal], ["🔌", S.srcExternal]]) srcs.createSpan({ cls: "t1p-v24-chip is-ok", text: ico + " " + label });
    slider(B, "⏳ " + S.stall, st.stalledAfterSec ?? 90, 30, 300, 10, "s", (v) => { st.stalledAfterSec = v; });
    const dots = row(B, S.conflictRadar);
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
    const D = section("D", S.secD, S.zeroWrite);
    const ring = row(D, S.memRing);
    const rg = ring.createDiv({ cls: "t1p-v24-miniring", text: "1h" });
    rg.setAttribute("role", "img");
    const idx = row(D, S.noIndexSetting);
    idx.createSpan({ cls: "t1p-v24-chip is-ok", text: "✕ " + S.noIndex });
    const wz = row(D, S.zeroWrite);
    wz.createSpan({ cls: "t1p-v24-chip", text: "🕳 >1h · 0" });

    // E — safety boundary + probes
    const E = section("E", S.secE, "🔒 " + S.redactLocked);
    const locks = E.createDiv({ cls: "t1p-v24-locks" });
    locks.createSpan({ cls: "t1p-v24-chip is-lock", text: "🔒 " + S.l3Uuid });
    locks.createSpan({ cls: "t1p-v24-chip is-lock", text: "🔒 " + S.l3Mc04 });
    for (const p of st.protectedPaths || []) locks.createSpan({ cls: "t1p-v24-chip is-lock", text: "🔒 " + p });
    const probes = E.createDiv({ cls: "t1p-v24-probes", attr: { title: S.probes } });
    for (const [ico, label] of [["⚡", S.probeConflict], ["↻", S.probeRecur], ["⏳", S.probeStall], ["⚪", S.probeOffline], ["🟢", S.probeHeal], ["🛡", S.probeCollide], ["🔒", S.probeRedact], ["↺", S.probeReset]]) {
      const p = probes.createDiv({ cls: "t1p-v24-probe", attr: { role: "button", tabindex: "0", title: label, "aria-label": label } });
      p.createSpan({ cls: "t1p-v24-probe-ico", text: ico });
      p.createSpan({ cls: "t1p-v24-probe-label", text: label });
      p.addEventListener("click", () => { p.toggleClass("is-fired", true); window.setTimeout(() => p.toggleClass("is-fired", false), 900); });
    }
  }
}
