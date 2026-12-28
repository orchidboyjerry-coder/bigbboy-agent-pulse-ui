/**
 * Phase 4 runtime — read-only knowledge evolution scan over the vault (Obsidian APIs only)
 * plus in-memory reading-heat tracking. Never writes vault notes; never touches protected UUID dirs.
 */
import type { App, TFile } from "obsidian";
import {
  ReadingTracker,
  findRecurringGotchas,
  findSimilarNotes,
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
}

export class Phase4InsightsRuntime {
  public gotchas: GotchaCluster[] = [];
  public similar: MergeSuggestion[] = [];
  public scannedAt = 0;
  public scanning = false;
  public noteCount = 0;
  public readonly reading = new ReadingTracker();
  private links = new Map<string, Set<string>>();
  private timer: number | null = null;
  private destroyed = false;

  constructor(private app: App, private getSettings: () => Phase4InsightsSettingsLike, private onChange: () => void) {}

  public start(): void {
    this.schedule(4000);
  }

  public stop(): void {
    this.destroyed = true;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(ms: number): void {
    if (this.destroyed) return;
    this.timer = window.setTimeout(() => {
      void this.scan().finally(() => this.schedule(5 * 60000));
    }, ms);
  }

  public recordOpen(path: string | null): void {
    const s = this.getSettings();
    if (!path || s.phase4Enabled === false || s.phase4ReadingHeat === false) return;
    this.reading.recordOpen(path);
  }

  public async scan(): Promise<void> {
    if (this.scanning || this.destroyed) return;
    const s = this.getSettings();
    if (s.phase4Enabled === false || (s.phase4GotchaRadar === false && s.phase4SimilarNotes === false)) {
      this.gotchas = [];
      this.similar = [];
      return;
    }
    this.scanning = true;
    try {
      const files = this.app.vault.getMarkdownFiles();
      const mc = this.app.metadataCache;
      const notes: InsightNote[] = [];
      const links = new Map<string, Set<string>>();
      let i = 0;
      for (const f of files as TFile[]) {
        if (isExemptPath(f.path, s.exemptFolders)) continue;
        let content = "";
        try { content = await this.app.vault.cachedRead(f); } catch { content = ""; }
        const out = Object.keys(mc.resolvedLinks?.[f.path] || {});
        links.set(f.path, new Set(out));
        const tags = (mc.getFileCache?.(f)?.tags || []).map((t) => t.tag.replace(/^#/, ""));
        notes.push({ path: f.path, basename: f.basename, content, links: out, tags });
        if (++i % 25 === 0) await new Promise((r) => window.setTimeout(r, 0));
      }
      this.links = links;
      this.noteCount = notes.length;
      this.gotchas = s.phase4GotchaRadar === false ? [] : findRecurringGotchas(notes, s.phase4GotchaMinNotes ?? 2, s.exemptFolders);
      this.similar = s.phase4SimilarNotes === false ? [] : findSimilarNotes(notes, { threshold: s.phase4SimilarThreshold ?? 0.72, minChars: 30, exempt: s.exemptFolders });
      this.scannedAt = Date.now();
    } finally {
      this.scanning = false;
      this.onChange();
    }
  }

  public isLinked(a: string, b: string): boolean {
    return Boolean(this.links.get(a)?.has(b) || this.links.get(b)?.has(a));
  }

  public coRead(): CoReadSuggestion[] {
    const s = this.getSettings();
    if (s.phase4Enabled === false || s.phase4ReadingHeat === false) return [];
    return this.reading.coReadSuggestions((a, b) => this.isLinked(a, b), s.phase4CoReadMin ?? 3);
  }

  public gotchaPaths(): Set<string> {
    const out = new Set<string>();
    for (const g of this.gotchas) for (const p of g.notes) out.add(p);
    return out;
  }
}
