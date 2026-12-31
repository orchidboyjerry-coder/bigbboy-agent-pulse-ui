import { floats, kernel, plan } from "./pulseKernel";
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
    const prev = this.touches.get(path) || [];
    const v = floats(prev.length * 2 + 3);
    for (let i = 0; i < prev.length; i++) {
      v[i * 2 + 3] = prev[i].ts;
      v[i * 2 + 4] = +(prev[i].actorId === touch.actorId);
    }
    const n = kernel().touch_window(prev.length, touch.ts, windowMs);
    const list = Array.from({ length: n }, (_, i) => prev[v[3 + i]]);
    list.push(touch);
    this.touches.set(path, list);
    if (!n) return null;
    const conflict: WriteConflict = {      path,
      actors: list.map(t => ({ id: t.actorId, name: t.actorName || t.actorId, kind: t.kind })),
      firstTs: v[0], lastTs: v[1], windowMs: v[2]    };
    this.lastConflictAt.set(path, touch.ts);
    this.conflicts.push(conflict);
    if (this.conflicts.length > 100) this.conflicts.shift();
    return conflict;
  }

  public getConflicts(): WriteConflict[] {
    return [...this.conflicts];
  }

  public activeConflictPaths(now: number, holdMs = 20000): string[] {
    const entries = [...this.lastConflictAt];
    const v = floats(entries.length);
    for (let i = 0; i < entries.length; i++)v[i] = entries[i][1];
    const n = kernel().admitted(entries.length, now, holdMs, 1);
    return Array.from({ length: n }, (_, i) => entries[v[i]][0]);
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
  return plan<string>("hint", [path, anomalies]);
}
