import { isPathProtected } from "./types";
/**
 * Phase 4 runtime — read-only knowledge evolution scan over the vault (Obsidian APIs only)
 * plus in-memory reading-heat tracking. Never writes vault notes; skips configured protected paths.
 */
import { observeNote, scanState } from "./scanReads";
import { healthFiles, healthScope } from "./healthScope";
import type { App, EventRef, TFile } from "obsidian";
import {
  ReadingTracker,
  findRecurringGotchas,
  SimilarityScan,
  isExemptPath,
  type CoReadSuggestion,
  type GotchaCluster,
  type InsightNote,
  type MergeSuggestion,
} from "./phase4Insights";

export interface Phase4InsightsSettingsLike {
  phase4Enabled?: boolean;
  phase4GotchaRadar?: boolean;
  phase4GotchaMinNotes?: number;
  phase4SimilarNotes?: boolean;
  phase4SimilarThreshold?: number;
  phase4ReadingHeat?: boolean;
  phase4CoReadMin?: number;
  exemptFolders?: string[];
  protectedPaths?: string[];
}

export class Phase4InsightsRuntime {
  public gotchas: GotchaCluster[] = [];
  public similar: MergeSuggestion[] = [];
  public scannedAt = 0;
  public scanning = false;
  public noteCount = 0;
  public readonly reading = new ReadingTracker();
  private linkRef?: EventRef;
  private linkRevision = 0;
  private completedScan?: string;
  private coReadCache?: {
    revision: number;
    links: App["metadataCache"]["resolvedLinks"];
    min: number;
    rows: readonly Readonly<CoReadSuggestion>[];
  };
  private timer: number | null = null;
  private destroyed = false;

  constructor(private app: App, private getSettings: () => Phase4InsightsSettingsLike, private onChange: () => void) {}

  public start(): void {
    if (this.destroyed || this.timer !== null) return;
    // Obsidian also updates resolvedLinks in place. Drop the shared result
    // when a batch finishes, without scanning notes or rebuilding the graph.
    this.linkRef = this.app.metadataCache.on("resolved", () => {
      this.linkRevision++;
      if (!this.coReadCache || this.destroyed) return;
      this.coReadCache = undefined;
      this.onChange();
    });
    this.schedule(4000);
  }

  public stop(): void {
    this.destroyed = true;
    if (this.linkRef) this.app.metadataCache.offref(this.linkRef);
    this.linkRef = undefined;
    this.coReadCache = undefined;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(ms: number): void {
    if (this.destroyed) return;
    this.timer = window.setTimeout(() => {
      void this.scan(true).finally(() => this.schedule(5 * 60000));
    }, ms);
  }

  public recordOpen(path: string | null): void {
    const s = this.getSettings();
    if (!path || isPathProtected(path, s.protectedPaths || []) || healthScope(this.app).excludes(path) || s.phase4Enabled === false || s.phase4ReadingHeat === false) return;
    this.reading.recordOpen(path);
  }

  public async scan(scheduled = false): Promise<void> {
    if (this.scanning || this.destroyed) return;
    // A manually stepped runtime can scan before start() subscribes.
    if (!this.linkRef) this.coReadCache = undefined;
    const s = this.getSettings();
    if (s.phase4Enabled === false || (s.phase4GotchaRadar === false && s.phase4SimilarNotes === false)) {
      this.completedScan = undefined;
      this.gotchas = [];
      this.similar = [];
      return;
    }
    const state = scanState(this.app), revision = state.revision;
    const scope = healthScope(this.app);
    // Every five minutes the scheduler may reuse the last successful result.
    // Manual requests always refresh. A failed read must not suppress a retry.
    const signature = JSON.stringify([revision, this.linkRevision, s.phase4GotchaRadar, s.phase4GotchaMinNotes,
      s.phase4SimilarNotes, s.phase4SimilarThreshold, s.exemptFolders, s.protectedPaths, scope.folder]);
    if (scheduled && signature === this.completedScan) return;
    this.completedScan = undefined;
    this.scanning = true;
    try {
      let allRead = true;
      const files = healthFiles(this.app);
      const mc = this.app.metadataCache;
      const notes: InsightNote[] = [];
      const similar = s.phase4SimilarNotes === false ? null : new SimilarityScan({ threshold: s.phase4SimilarThreshold ?? 0.72 });
      let i = 0;
      for (const f of files as TFile[]) {
        if (isPathProtected(f.path, s.protectedPaths || []) || isExemptPath(f.path, s.exemptFolders)) continue;
        let content = "";
        try { content = await observeNote(this.app,f); } catch { allRead = false; }
        if (this.destroyed || revision !== state.revision) return;
        const out = Object.keys(mc.resolvedLinks?.[f.path] || {}).filter(p => !scope.excludes(p));
        const tags = (mc.getFileCache?.(f)?.tags || []).map((t) => t.tag.replace(/^#/, ""));
        const note = { path: f.path, basename: f.basename, content, links: out, tags };
        similar?.add(note);
        if (s.phase4GotchaRadar !== false) notes.push(note);
        if (++i % 25 === 0) await new Promise((r) => window.setTimeout(r, 0));
      }
      if (this.destroyed) return;
      if (revision !== state.revision || scope !== healthScope(this.app)) return;
      this.noteCount = i;
      this.gotchas = s.phase4GotchaRadar === false ? [] : findRecurringGotchas(notes, s.phase4GotchaMinNotes ?? 2, s.exemptFolders);
      this.similar = similar?.results() ?? [];
      this.scannedAt = Date.now();
      if (allRead) this.completedScan = signature;
    } finally {
      this.scanning = false;
      if (!this.destroyed) this.onChange();
    }
  }

  public coRead(): readonly Readonly<CoReadSuggestion>[] {
    const s = this.getSettings();
    if (this.destroyed || s.phase4Enabled === false || s.phase4ReadingHeat === false) return [];
    const links = this.app.metadataCache.resolvedLinks;
    const revision = this.reading.coReadRevision, min = s.phase4CoReadMin ?? 3;
    const cached = this.coReadCache;
    if (cached && cached.revision === revision && cached.links === links && cached.min === min) return cached.rows;
    const pairs = this.reading.coReadSuggestions((a, b) => (links?.[a]?.[b] ?? 0) > 0, min);
    const rows = Object.freeze(pairs.map(row => Object.freeze(row)));
    this.coReadCache = { revision, links, min, rows };
    return rows;
  }

  public gotchaPaths(): Set<string> {
    const out = new Set<string>();
    for (const g of this.gotchas) for (const p of g.notes) out.add(p);
    return out;
  }
}
