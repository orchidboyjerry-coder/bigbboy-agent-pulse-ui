import {protectSurface} from "./surface";
import {channelStatus,hostStatus,restricted} from "./panelViews";
import {operationSettings} from "./operationSettings";
import { kernel } from "./pulseKernel";
import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import { syncHostIcon } from "./dockPanel";
import { hostText, type HostKey } from "./hostI18n";
import type { HostPreference, HostSnapshot } from "./hostModel";
import { coreText, type CoreKey } from "./coreI18n";
import { getExtStrings, getRuntimeStrings, getStrings } from "./i18n";
import type BigBBoyAgentPulsePlugin from "./main";
import type { DockSide } from "./types";
import { getPhase1Strings, getPhase2Strings, getPhase4Strings } from "./featureI18n";
import { HEALTH_CHECK_IDS, effectiveHealthChecks, presetChecks, type HealthPreset } from "./vaultHealth";
import { effectiveFlags, type Phase2Flags } from "./phase2Ecosystem";
import { cx } from "./codexI18n";

function createEventToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), byte => byte.toString(16).padStart(2, "0")).join("");
}

export class ConstellationSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: BigBBoyAgentPulsePlugin) {
    super(app, plugin);
  }

  private releaseSurface?:()=>void;
  hide(): void {
    this.releaseSurface?.();this.releaseSurface=undefined;
    this.plugin.overlayManager?.setPanelActive(false);
    this.containerEl.removeClass("bbp-preferences");
    this.plugin.watchDemoSetting();
    this.plugin.watchHostSettings();
  }

  private displayHosts(): void {
    const plugin = this.plugin;
    const tr = (key: HostKey) => hostText(plugin.settings.language, key);
    const rows = this.containerEl.createDiv({cls: "t1p-host-settings"});
    new Setting(rows).setName(tr("hosts")).setDesc(tr("help")).setHeading();
    const updates = new Map<string, (snapshot: HostSnapshot) => void>();
    const add = (host: HostSnapshot) => {
      const { id, name } = host;
      const row = new Setting(rows).setClass("t1p-host-row").setName("");
      const product = row.nameEl.createSpan({text:name});
      row.settingEl.dataset.hostId = id;
      row.settingEl.dataset.hostRole = host.role;
      const icon = row.settingEl.createSpan({cls: "t1p-host-icon", attr: {"aria-hidden":"true"}});
      row.settingEl.prepend(icon);
      const status = row.nameEl.createSpan({cls: "t1p-host-status", attr: {role:"status"}});
      let roster: HTMLElement | undefined;
      let shown: HostSnapshot["bots"];
      let input: HTMLInputElement;
      let updateToggle: (value: boolean) => void;
      const save = async (patch: HostPreference) => {
        try {
          await plugin.configureHost(id, patch);
        } catch {
          updateToggle(plugin.settings.hosts?.[id]?.enabled !== false);
          new Notice(tr("saveError"));
        }
      };
      const apply = () => save({directory: input.value.trim()});
      row.addText(t => {
        input = t.inputEl;
        input.setAttribute("aria-label", name + " · " + tr("directory"));
        input.spellcheck = false;
        t.setValue(plugin.settings.hosts?.[id]?.directory || "");
        input.addEventListener("keydown", e => {
          if (e.key !== "Enter" || e.isComposing || e.repeat) return;
          e.preventDefault();
          void apply();
        });
      }).addButton(btn => btn.setButtonText(coreText(plugin.settings.language, "apply")).onClick(apply))
        .addToggle(t => {
          t.toggleEl.setAttribute("aria-label", name);
          updateToggle = value => { t.setValue(value); };
          t.setValue(host.enabled).onChange(value => save({enabled: value}));
        });
      return (next: HostSnapshot) => {
        if (product.textContent !== next.name) product.setText(next.name);
        row.settingEl.dataset.hostStatus = next.status;
        const monitor=plugin.monitor;
        const text=[tr(next.role),next.evidence.includes("installation")||next.evidence.includes("package")?monitor?.label("installed"):"",
          next.evidence.includes("process")?monitor?.label("online"):"",next.evidence.includes("session")?monitor?.label("logging"):""].filter(Boolean).join(" · ");
        status.empty();
        status.createSpan({text});
        if(monitor){
          hostStatus(status,monitor,next);
          if(next.detected&&monitor.audit&&["codex","claude-code","cursor","gemini-cli","grok","claude","chatgpt"].includes(id)){
            channelStatus(status,monitor,id);
          }
        }
        input.placeholder = tr("automatic");
        input.title = next.directory || tr("automatic");
        updateToggle(next.enabled);
        syncHostIcon(icon, next);
        const bots = next.enabled && next.detected ? next.bots : undefined;
        if (shown === bots) return;
        roster?.remove();
        roster = undefined;
        shown = bots;
        if (bots === undefined) return;
        roster = rows.createDiv({cls:"t1p-host-roster",attr:{"data-owner":id}});
        row.settingEl.after(roster);
        if(bots===null&&monitor)restricted(roster,monitor,"whyRoster",next.name);
        else if(bots)roster.createDiv({cls:"t1p-host-roster-label",text:tr("roster")+" · "+bots.length});
        if (bots?.length) {
          const list = roster.createDiv({cls:"t1p-host-members",attr:{role:"list"}});
          for (const bot of bots) list.createSpan({text:bot,attr:{role:"listitem",title:bot}});
        }
      };
    };
    const refresh = () => {
      for (const host of plugin.getHosts()) {
        if (!updates.has(host.id)) updates.set(host.id, add(host));
        updates.get(host.id)?.(host);
      }
    };
    plugin.watchHostSettings(refresh);
    refresh();
  }

  display(): void {
    const { containerEl, plugin } = this;
    containerEl.empty();
    containerEl.addClass("bbp-preferences");
    this.releaseSurface?.();
    this.releaseSurface=protectSurface(containerEl,"preferences");
    if(containerEl.closest(".modal-container"))this.plugin.overlayManager?.setPanelActive(true);
    const prefs = plugin.settings;
    const tr = (key: CoreKey) => coreText(prefs.language, key);
    const str = getStrings(prefs.language);
    const advanced = (key: CoreKey) => {
      const el = containerEl.createEl("details", { cls: "t1p-settings-details" });
      el.createEl("summary", {text: tr(key)});
      return el;
    };
    new Setting(containerEl).setName(tr("core")).setDesc(tr("readOnly")).setHeading();
    new Setting(containerEl)
      .setName(str.setLang)
      .setDesc(str.setLangDesc)
      .addDropdown((dd) =>
        dd
          .addOption("auto", "Obsidian")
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

    new Setting(containerEl)
      .setName(str.setOverlay)
      .setDesc(str.setOverlayDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.overlayEnabled).onChange(async (value) => {
          this.plugin.settings.overlayEnabled = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

    new Setting(containerEl)
      .setName(str.setLocalGraph)
      .setDesc(str.setLocalGraphDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableLocalGraph).onChange(async (value) => {
          this.plugin.settings.enableLocalGraph = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );


    new Setting(containerEl).setName(tr("demo")).setDesc(tr("demoHelp"))
      .setClass("t1p-demo-setting")
      .addToggle(tg => {
        tg.setValue(plugin.overlayManager.isTestLoopRunning());
        plugin.watchDemoSetting(on => tg.setValue(on));
        tg.onChange(next => {
          if (next !== plugin.overlayManager.isTestLoopRunning()) plugin.toggleContinuousTestLoop("settings");
          tg.setValue(plugin.overlayManager.isTestLoopRunning());
        });
      });
    new Setting(containerEl)
      .setName(tr("protect"))
      .setDesc(tr("protectHelp"))
      .addTextArea((ta) =>
        ta
          .setPlaceholder(str.protectedExample)
          .setValue((this.plugin.settings.protectedPaths || []).join("\n"))
          .onChange(async (value) => {
            this.plugin.settings.protectedPaths = value
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean);
            await this.plugin.saveSettings();
            this.plugin.overlayManager.markAmbientHealthDirty();
          })
      );
    const rt = getRuntimeStrings(this.plugin.settings.language);
    new Setting(containerEl)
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

    operationSettings(containerEl,plugin,()=>this.display());
    if (plugin.hostsSupported) this.displayHosts();

    const visual = advanced("display");
    new Setting(visual)
      .setName(str.setDockSide)
      .setDesc(str.setDockSideDesc)
      .addDropdown((dd) =>
        dd
          .addOption("right", str.sideRight)
          .addOption("left", str.sideLeft)
          .setValue(this.plugin.settings.dockSide || "left")
          .onChange(async (value) => {
            this.plugin.settings.dockSide = value as DockSide;
            await this.plugin.saveSettings();
            this.plugin.syncOverlaySettings();
          })
      );

    new Setting(visual)
      .setName(str.setSoftLinks)
      .setDesc(tr("links"))
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.softGraphLinks).onChange(async (value) => {
          this.plugin.settings.softGraphLinks = value;
          await this.plugin.saveSettings();
          this.plugin.syncOverlaySettings();
        })
      );

    new Setting(visual)
      .setName(str.setAutoFit)
      .setDesc(str.setAutoFitDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.autoFitGraphViewport).onChange(async (value) => {
          this.plugin.settings.autoFitGraphViewport = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(visual)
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
    new Setting(visual)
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

    new Setting(visual)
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

    new Setting(visual)
      .setName(tr("exempt"))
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

    // Collapsible advanced visual toggles
    const advDetails = visual.createEl("details", { cls: "t1p-settings-details" });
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


    const health = advanced("results");
    {
      const P = getPhase1Strings(this.plugin.settings.language);
      const st = this.plugin.settings;
      const save = async () => {
        await this.plugin.saveSettings();
        this.plugin.syncOverlaySettings();
      };
      const box = health.createDiv({ cls: "t1p-phase1-settings" });
      new Setting(box)
        .setName(P.preset)
        
        .addDropdown((dd) => {
          dd.addOption("minimal", P.minimal).addOption("standard", P.standard).addOption("full", P.full).addOption("custom", P.custom);
          dd.setValue(st.phase1Preset || "standard").onChange(async (v) => {
            st.phase1Preset = v as "minimal" | "standard" | "full" | "custom";
            if (v !== "custom") {
              const preset = v as HealthPreset;
              st.healthChecks = { ...presetChecks(preset) };
            }
            await save();
            this.display();
          });
        });
      const checks = effectiveHealthChecks(st);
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
      new Setting(box).setName(P.synPostEdit).setDesc(P.synPostEditDesc).addToggle((tg) =>
        tg.setValue(st.synergyPostEditInspect !== false).onChange(async (v) => { st.synergyPostEditInspect = v; st.phase1Preset = "custom"; await save(); }));
      new Setting(box).setName(P.synConflict).setDesc(P.synConflictDesc).addToggle((tg) =>
        tg.setValue(st.synergyConflictAlert !== false).onChange(async (v) => { st.synergyConflictAlert = v; st.phase1Preset = "custom"; await save(); }));
      new Setting(box).setName(P.conflictWindow).addText((t) =>
        t.setValue(String(st.synergyConflictWindowSec ?? 15)).onChange(async (v) => {
          const n = Number.parseInt(v, 10);
          if (kernel().setting_value(6, n, 0, 0)) { st.synergyConflictWindowSec = n; await save(); }
        }));
    }

    const reports = advanced("reports");
    {
      const F = getPhase4Strings(this.plugin.settings.language);
      const st = this.plugin.settings;
      const save = async () => {
        await this.plugin.saveSettings();
        this.plugin.syncOverlaySettings();
      };
      const box = reports.createDiv({ cls: "t1p-phase4-settings" });
      new Setting(box).setName(F.secTitle).setDesc(F.secDesc).setHeading();
      new Setting(box).setName(F.enabled).setDesc(F.enabledDesc).addToggle((tg) =>
        tg.setValue(st.phase4Enabled !== false).onChange(async (v) => { st.phase4Enabled = v; await save(); }));
      new Setting(box).setName(F.alertCenter).setDesc(F.alertCenterDesc).addToggle((tg) =>
        tg.setValue(st.phase4AlertCenter !== false).onChange(async (v) => { st.phase4AlertCenter = v; await save(); }));
      const inc: Array<["phase4IncludeConflicts" | "phase4IncludeBlocked", string]> = [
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

    if (!plugin.hostsSupported) return;
    new Setting(containerEl).setHeading().setName(tr("events"));
    const enable = new Setting(containerEl).setName(tr("receive")).setDesc(tr("receiveHelp"))
      .addToggle(t => t.setValue(!!prefs.eventsEnabled).onChange(async on => {
        if (on && !prefs.authToken) prefs.authToken = createEventToken();
        prefs.eventsEnabled = on;
        await plugin.saveSettings();
        plugin.configureEvents();
        this.display();
      }));
    enable.setClass("t1p-events-setting");
    if (!prefs.eventsEnabled) return;
    let pending = String(prefs.port);
    const status = () => {
      const state = plugin.events.status();
      return state.listening ? "POST http://127.0.0.1:" + state.port + "/event · JSON / JSONL · /check-in" :
        tr("unavailable") + (state.error ? " · " + state.error : "");
    };
    const server = new Setting(containerEl).setName(str.setPort).setDesc(status())
      .addText(t => t.setValue(pending).onChange(v => { pending = v.trim(); }))
      .addButton(btn => btn.setButtonText(str.applyPort).onClick(async () => {
        const port = Number(pending);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          new Notice(str.setPort + " · 1–65535");
          return;
        }
        prefs.port = port;
        await plugin.saveSettings();
        plugin.configureEvents();
        this.display();
      }));
    window.setTimeout(() => { if (server.settingEl.isConnected) server.setDesc(status()); }, 250);
    new Setting(containerEl).setName(tr("token")).setDesc(tr("tokenHelp"))
      .addButton(btn => btn.setButtonText(tr("copyToken")).onClick(async () => {
        try {
          await navigator.clipboard.writeText(prefs.authToken);
          new Notice(cx(prefs.language, "copied"));
        } catch { new Notice(cx(prefs.language, "copyFail")); }
      }))
      .addButton(btn => btn.setButtonText(str.genToken).onClick(async () => {
        prefs.authToken = createEventToken();
        await plugin.saveSettings();
      }));
    const roles = advanced("roles");
    new Setting(roles)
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

    {
      const Q = getPhase2Strings(this.plugin.settings.language);
      const st = this.plugin.settings;
      const save = async () => {
        await this.plugin.saveSettings();
        this.plugin.syncOverlaySettings();
      };
      const box = roles.createDiv({ cls: "t1p-phase2-settings" });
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
  }
}
