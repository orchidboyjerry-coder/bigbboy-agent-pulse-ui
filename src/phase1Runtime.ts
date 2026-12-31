/**
 * Phase 1 runtime: deep vault health inspection, unified local coding-agent watcher,
 * and eyeball x avatar dual-core synergy. All scans are read-only and chunked.
 */
import { App, Notice, TFile } from "obsidian";
import type { ConstellationSettings } from "./types";
import {
  HealthCheckId,
  HealthFinding,
  HealthNoteInput,
  HealthScanOptions,
  buildVaultIndex,
  effectiveHealthChecks,
  inspectNote,
  isUnderProtectedPrefix,
  worstSeverity,
} from "./vaultHealth";
import { observeNote, invalidateObservation, scanState } from "./scanReads";
import { DebouncedNoteQueue, WriteConflict, WriteConflictTracker, WriteTouch, buildIssueDispatchHint } from "./dualCoreSynergy";
import { LOCAL_AGENT_IDS, LOCAL_AGENT_NAMES, LocalAgentId, LocalCodingAgentWatcher, effectiveAgentEnabled } from "./localCodingAgentWatcher";
import type { CodexJellyfishSignal } from "./codexJellyfish";
import { getPhase1Strings } from "./featureI18n";
import { dispatchNodesToBot } from "./interactiveBridge";
import type { AgentProfile } from "./types";

export interface Phase1Host {
  getSettings: () => ConstellationSettings;
  resolveVaultPath: (raw: string) => string;
  wake: () => void;
  isSnoozed?: (path: string) => boolean;
}

const CHUNK = 20;

export function findingLabel(f: HealthFinding, lang: string): string {
  const P = getPhase1Strings(lang);
  const base =
    f.check === "brokenLinks" ? P.r_broken
    : f.check === "brokenAttachments" ? P.r_attach
    : f.check === "orphans" ? P.r_orphan
    : f.check === "emptyNotes" ? P.r_empty
    : f.check === "yaml" ? P.r_yaml
    : f.check === "duplicates" ? P.r_dup
    : f.check === "staleOverdue" ? (f.rule === "overdue-todo" ? P.r_overdue : P.r_stale)
    : f.check === "secrets" ? P.r_secret
    : f.check === "protectedGuard" ? P.r_protected
    : P.r_sync;
  const extra = f.check === "secrets" ? f.rule : f.detail;
  return extra ? `${base} (${extra})` : base;
}

export class Phase1Runtime {
  public findings = new Map<string, HealthFinding[]>();
  public scannedAt = 0;
  public conflicts = new WriteConflictTracker();
  public agents: LocalCodingAgentWatcher;
  private baseline: Map<string, string> | null = null;
  private baselineFiles = new Map<string, string>();
  private postEdit: DebouncedNoteQueue;
  private fullScanTimer: number | null = null;
  private scanning = false;
  private destroyed = false;
  private vaultRefs: Array<() => void> = [];
  private lastPostEditNotice = 0;

  constructor(private app: App, private host: Phase1Host) {
    this.agents = new LocalCodingAgentWatcher(app, (sig, agent) => this.onAgentSignal(sig, agent), () => this.host.getSettings().language);
    this.postEdit = new DebouncedNoteQueue(1500, (paths) => void this.inspectPaths(paths, true), (fn, ms) => window.setTimeout(fn, ms), (id) => window.clearTimeout(id));
  }

  public onAgentWrite?: (agent: LocalAgentId, path: string) => void;
  private agentSignalSink: ((sig: CodexJellyfishSignal) => void) | null = null;
  public setAgentSignalSink(fn: (sig: CodexJellyfishSignal) => void): void {
    this.agentSignalSink = fn;
  }

  private onAgentSignal(sig: CodexJellyfishSignal, agent: LocalAgentId): void {
    this.agentSignalSink?.({ ...sig, observerName: LOCAL_AGENT_NAMES[agent] });
    if (sig.state === "writing") {
      for (const t of sig.targets) {
        const p = this.host.resolveVaultPath(t.query);
        if (p) this.noteWrite(p, { actorId: "agent:" + agent, actorName: LOCAL_AGENT_NAMES[agent], kind: "agent", ts: Date.now() });
      }
    }
    this.host.wake();
  }

  public start(): void {
    this.captureBaseline();
    this.configureWatchers();
    const onChange = (file: unknown) => {
      if (file instanceof TFile) {
        invalidateObservation(this.app,file);
        this.scheduleFullScan(6000);
      } else {
        invalidateObservation(this.app);
        this.scheduleFullScan(6000);
      }
    };
    const refs = [this.app.vault.on("modify", onChange), this.app.vault.on("create", onChange), this.app.vault.on("delete", onChange), this.app.vault.on("rename", onChange)];
    this.vaultRefs.push(() => { for (const r of refs) this.app.vault.offref(r); });
    this.scheduleFullScan(4000);
  }

  public configureWatchers(): void {
    const s = this.host.getSettings();
    const enabled: Partial<Record<LocalAgentId, boolean>> = {};
    for (const a of LOCAL_AGENT_IDS) enabled[a] = effectiveAgentEnabled(s, a);
    this.agents.configure({ enabled, dirs: (s.localAgentDirs || {}) as Partial<Record<LocalAgentId, string>>, codexSessionsDir: s.codexSessionsDir });
  }

  public noteCodexSignal(sig: CodexJellyfishSignal): void {
    this.agents.noteCodexSignal(sig);
    if (!sig.isTest && sig.state === "writing") {
      for (const t of sig.targets || []) {
        if (t.mode !== "write") continue;
        const p = this.host.resolveVaultPath(t.query);
        if (p) this.noteWrite(p, { actorId: "agent:codex", actorName: "Codex", kind: "agent", ts: Date.now() });
      }
    }
  }

  private protectedPrefixes(): string[] {
    const s = this.host.getSettings();
    const extra = s.healthProtectedPrefixes || [];
    return extra.length ? extra : s.protectedPaths || [];
  }

  private captureBaseline(): void {
    const prefixes = this.protectedPrefixes();
    const m = new Map<string, string>();
    if (prefixes.length) {
      for (const f of this.app.vault.getFiles()) {
        if (isUnderProtectedPrefix(f.path, prefixes)) m.set(f.path, `${f.stat?.mtime || 0}:${f.stat?.size || 0}`);
      }
    }
    this.baseline = m;
    this.baselineFiles = m;
  }

  private scheduleFullScan(delay: number): void {
    if (this.fullScanTimer !== null) return; // throttle: one pending scan at a time
    this.fullScanTimer = window.setTimeout(() => {
      this.fullScanTimer = null;
      void this.scanAll();
    }, delay);
  }

  private options(): HealthScanOptions {
    const s = this.host.getSettings();
    return {
      enabled: effectiveHealthChecks(s),
      now: Date.now(),
      staleDays: s.staleDays ?? 30,
      requiredFrontmatterKeys: s.healthRequiredFrontmatterKeys || [],
      protectedPaths: this.protectedPrefixes(),
      protectedBaseline: this.baseline || undefined,
      allFilePaths: this.app.vault.getFiles().map((f) => f.path),
      exemptFolders: s.exemptFolders || [],
    };
  }

  private async noteInput(f: TFile): Promise<HealthNoteInput> {
    let content = "";
    try { content = await observeNote(this.app,f); } catch { content = ""; }
    const mc = this.app.metadataCache;
    const resolvedOut = Object.keys(mc.resolvedLinks?.[f.path] || {});
    const unresolved = Object.keys(mc.unresolvedLinks?.[f.path] || {});
    return {
      path: f.path,
      basename: f.basename,
      mtime: f.stat?.mtime || 0,
      size: f.stat?.size ?? content.length,
      content,
      resolvedOut,
      unresolved,
      frontmatter: mc.getFileCache(f)?.frontmatter || null,
    };
  }

  private yield(): Promise<void> {
    return new Promise((r) => window.setTimeout(r, 0));
  }

  /** Full vault scan, chunked so the graph render loop is never blocked for long. */
  public async scanAll(): Promise<void> {
    if (this.destroyed) return;
    if (this.scanning) { this.scheduleFullScan(6000); return; }
    const state = scanState(this.app), revision = state.revision;
    this.scanning = true;
    try {
      const files = this.app.vault.getMarkdownFiles();
      const notes: HealthNoteInput[] = [];
      for (let i = 0; i < files.length; i++) {
        notes.push(await this.noteInput(files[i]));
        if (revision !== state.revision) return;
        if (i % CHUNK === CHUNK - 1) await this.yield();
        if (this.destroyed) return;
      }
      const opt = this.options();
      const idx = buildVaultIndex(notes, opt.allFilePaths);
      const next = new Map<string, HealthFinding[]>();
      for (let i = 0; i < notes.length; i++) {
        const fs = inspectNote(notes[i], idx, opt);
        if (fs.length) next.set(notes[i].path, fs);
        if (i % 200 === 199) await this.yield();
        if (this.destroyed) return;
      }
      // Protected non-markdown files: detect modification / creation too.
      if (opt.enabled.protectedGuard && this.baseline) {
        for (const f of this.app.vault.getFiles()) {
          if (f.extension === "md" || !isUnderProtectedPrefix(f.path, opt.protectedPaths)) continue;
          const b = this.baseline.get(f.path);
          const stamp = `${f.stat?.mtime || 0}:${f.stat?.size || 0}`;
          if (b === undefined || b !== stamp) {
            next.set(f.path, [{ path: f.path, check: "protectedGuard", rule: b === undefined ? "protected-path-created" : "protected-path-modified", severity: "alert" }]);
          }
        }
        for (const p of this.baselineFiles.keys()) {
          if (!this.app.vault.getAbstractFileByPath(p)) {
            next.set(p, [...(next.get(p) || []), { path: p, check: "protectedGuard", rule: "protected-path-deleted", severity: "alert" }]);
          }
        }
      }
      if (this.destroyed || revision !== state.revision) return;
      this.findings = next;
      this.scannedAt = Date.now();
      this.host.wake();
    } finally {
      this.scanning = false;
    }
  }

  /** Inspect specific notes against a fresh vault index (post-edit auto-inspect). */
  public async inspectPaths(paths: string[], postEdit = false): Promise<void> {
    if (this.destroyed) return;
    const files = this.app.vault.getMarkdownFiles();
    const state = scanState(this.app), revision = state.revision;
    const wanted = new Set(paths);
    const notes = new Map<string, HealthNoteInput>();
    // Incoming edges and duplicate names use native metadata for the whole
    // vault. Only the selected paths require a body read after an edit.
    for (const file of files) {
      if (!wanted.has(file.path)) continue;
      const path = file.path, mtime = file.stat?.mtime;
      const note = await this.noteInput(file);
      if (this.destroyed || revision !== state.revision) return;
      if (path !== file.path || mtime !== file.stat?.mtime || this.app.vault.getAbstractFileByPath(path) !== file) continue;
      notes.set(path, note);
    }
    const opt = this.options();
    const links = this.app.metadataCache.resolvedLinks;
    const idx = buildVaultIndex(files.map(f => ({
      path: f.path, basename: f.basename, resolvedOut: Object.keys(links?.[f.path] || {})
    })), opt.allFilePaths);
    const lang = this.host.getSettings().language;
    for (const [p, n] of notes) {
      const fs = inspectNote(n, idx, opt);
      if (fs.length) this.findings.set(p, fs); else this.findings.delete(p);
      if (postEdit && fs.length && !this.host.isSnoozed?.(p) && Date.now() - this.lastPostEditNotice > 4000) {
        this.lastPostEditNotice = Date.now();
        new Notice(getPhase1Strings(lang).postEditFound(p.split("/").pop() || p, fs.length), 4000);
      }
    }
    this.host.wake();
  }

  public severityOf(path: string): "warn" | "alert" | null {
    return worstSeverity(this.findings.get(path) || []);
  }

  /** Avatar / agent write observed. Handles conflict detection and post-edit inspection. */
  public noteWrite(path: string, touch: WriteTouch): void {
    const s = this.host.getSettings();
    if (!path) return;
    if (s.synergyConflictAlert !== false) {
      const windowMs = Math.max(1, s.synergyConflictWindowSec ?? 15) * 1000;
      // An avatar write shortly after a local coding agent wrote the same note also counts.
      if (touch.kind === "avatar") {
        const aw = this.agents.recentAgentWrite(path, windowMs);
        if (aw) this.conflicts.record(path, { actorId: "agent:" + aw.agent, actorName: LOCAL_AGENT_NAMES[aw.agent], kind: "agent", ts: aw.at }, windowMs);
      }
      const c = this.conflicts.record(path, touch, windowMs);
      if (c && !this.host.isSnoozed?.(path)) {
        const P = getPhase1Strings(s.language);
        new Notice(P.conflictToast(path.split("/").pop() || path, c.actors.map((a) => a.name).join(" + ")), 5000);
      }
    }
    if (touch.kind === "avatar" && s.synergyPostEditInspect !== false && path.toLowerCase().endsWith(".md")) {
      this.postEdit.schedule(path);
    }
    this.host.wake();
  }

  public activeConflictPaths(): string[] {
    if (this.host.getSettings().synergyConflictAlert === false) return [];
    return this.conflicts.activeConflictPaths(Date.now(), 20000);
  }

  public getConflicts(): WriteConflict[] {
    return this.conflicts.getConflicts();
  }

  public activeAgentName(): string | null {
    const a = this.agents.getActiveAgent();
    return a ? LOCAL_AGENT_NAMES[a.agent] : null;
  }

  public async dispatchIssue(bot: AgentProfile, path: string): Promise<void> {
    const lang = this.host.getSettings().language;
    const labels = (this.findings.get(path) || []).map((f) => findingLabel(f, lang));
    for (const c of this.getConflicts().filter((x) => x.path === path).slice(-1)) {
      labels.push(getPhase1Strings(lang).conflictToast(path.split("/").pop() || path, c.actors.map((a) => a.name).join(" + ")));
    }
    await dispatchNodesToBot(this.app, bot, [path], buildIssueDispatchHint(path, labels), lang);
  }

  public destroy(): void {
    this.destroyed = true;
    invalidateObservation(this.app);
    this.agents.stop();
    this.postEdit.cancelAll();
    if (this.fullScanTimer !== null) window.clearTimeout(this.fullScanTimer);
    for (const off of this.vaultRefs) off();
    this.vaultRefs = [];
  }
}

export type { HealthCheckId };
