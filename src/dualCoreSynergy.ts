/**
 * Phase 1 — Eyeball x Avatar dual-core synergy (pure logic).
 * Tracks write actors per note and detects concurrent writes by distinct actors.
 */

export interface WriteTouch {
  actorId: string;
  actorName: string;
  kind: "avatar" | "agent" | "local";
  ts: number;
}

export interface WriteConflict {
  path: string;
  actors: Array<{ id: string; name: string; kind: WriteTouch["kind"] }>;
  firstTs: number;
  lastTs: number;
  windowMs: number;
}

export class WriteConflictTracker {
  private touches = new Map<string, WriteTouch[]>();
  private conflicts: WriteConflict[] = [];
  private lastConflictAt = new Map<string, number>();

  /** Record a write. Returns a conflict when >= 2 distinct actors wrote within windowMs. */
  public record(path: string, touch: WriteTouch, windowMs: number): WriteConflict | null {
    if (!path || !touch.actorId) return null;
    const w = Math.max(1000, windowMs || 15000);
    const list = (this.touches.get(path) || []).filter((t) => touch.ts - t.ts <= w && t.ts - touch.ts <= w);
    // Same actor repeated writes just refresh its timestamp.
    const idx = list.findIndex((t) => t.actorId === touch.actorId);
    if (idx >= 0) list.splice(idx, 1);
    list.push(touch);
    this.touches.set(path, list);
    const distinct = new Map<string, WriteTouch>();
    for (const t of list) distinct.set(t.actorId, t);
    if (distinct.size < 2) return null;
    const ts = list.map((t) => t.ts);
    const conflict: WriteConflict = {
      path,
      actors: [...distinct.values()].map((t) => ({ id: t.actorId, name: t.actorName || t.actorId, kind: t.kind })),
      firstTs: Math.min(...ts),
      lastTs: Math.max(...ts),
      windowMs: w,
    };
    this.lastConflictAt.set(path, touch.ts);
    this.conflicts.push(conflict);
    if (this.conflicts.length > 100) this.conflicts.shift();
    return conflict;
  }

  public getConflicts(): WriteConflict[] {
    return [...this.conflicts];
  }

  public activeConflictPaths(now: number, holdMs = 20000): string[] {
    const out: string[] = [];
    for (const [p, at] of this.lastConflictAt) if (now - at <= holdMs) out.push(p);
    return out;
  }

  public conflictAt(path: string): number {
    return this.lastConflictAt.get(path) || 0;
  }

  public clear(): void {
    this.touches.clear();
    this.conflicts = [];
    this.lastConflictAt.clear();
  }
}

/** Debounced per-note scheduler for post-edit eyeball inspection. */
export class DebouncedNoteQueue {
  private pending = new Map<string, number>();
  constructor(
    private delayMs: number,
    private run: (paths: string[]) => void,
    private setT: (fn: () => void, ms: number) => number = (fn, ms) => setTimeout(fn, ms) as unknown as number,
    private clearT: (id: number) => void = (id) => clearTimeout(id)
  ) {}

  public schedule(path: string): void {
    const prev = this.pending.get(path);
    if (prev !== undefined) this.clearT(prev);
    const id = this.setT(() => {
      this.pending.delete(path);
      this.run([path]);
    }, this.delayMs);
    this.pending.set(path, id);
  }

  public size(): number {
    return this.pending.size;
  }

  public cancelAll(): void {
    for (const id of this.pending.values()) this.clearT(id);
    this.pending.clear();
  }
}

/** Build the dispatch text: note link + anomaly summary. Never includes secret values. */
export function buildIssueDispatchHint(path: string, anomalies: string[]): string {
  const list = anomalies.filter(Boolean).slice(0, 8).join("; ");
  return `[[${path.replace(/\.md$/i, "")}]] — ${list}`;
}
