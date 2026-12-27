import type { MissingLinkCandidate } from "./types";
import type { RepairIssue, RepairScanReport } from "./vaultRepairEngine";
import { basenameOf } from "./types";

export const DAY_MS = 86_400_000;
export const HEAT_WINDOW_MS = 35 * DAY_MS;

export interface VaultFileStamp {
  path: string;
  mtime: number;
}

export interface HeatOverlay {
  heat: Map<string, number>;
  botCount: number;
  editCount: number;
}

/** Merge Bot telemetry with 35-day vault mtime activity so the heatmap is never empty while notes changed. */
export function buildHeatOverlay(botHeat: Map<string, number>, files: VaultFileStamp[], now: number): HeatOverlay {
  const heat = new Map<string, number>();
  let maxBot = 1;
  for (const v of botHeat.values()) if (v > maxBot) maxBot = v;
  let editCount = 0;
  for (const f of files) {
    const age = now - f.mtime;
    if (age < 0 || age > HEAT_WINDOW_MS) continue;
    editCount++;
    const recency = 1 - age / HEAT_WINDOW_MS;
    heat.set(f.path, Math.max(0.5, recency * Math.max(2, maxBot)));
  }
  for (const [p, v] of botHeat) {
    heat.set(p, (heat.get(p) || 0) + v);
  }
  return { heat, botCount: botHeat.size, editCount };
}

export function isBrokenLinkIssue(it: RepairIssue): boolean {
  return it.code.startsWith("broken-link") || it.code === "missing-attachment";
}

export function isOrphanIssue(it: RepairIssue): boolean {
  return it.code === "orphan-node";
}

export interface HealthListItem {
  path: string;
  label: string;
  detail: string;
  line?: number;
}

export interface MissingOverlay {
  candidates: MissingLinkCandidate[];
  brokenNodes: Map<string, number>;
  items: HealthListItem[];
  total: number;
}

export function buildMissingOverlay(
  candidates: MissingLinkCandidate[],
  report: RepairScanReport | null,
  unresolved: Record<string, Record<string, number>> | undefined
): MissingOverlay {
  const brokenNodes = new Map<string, number>();
  const items: HealthListItem[] = [];
  for (const c of candidates) {
    items.push({ path: c.fromPath, label: basenameOf(c.fromPath), detail: `→ [[${basenameOf(c.toPath)}]]` });
    brokenNodes.set(c.fromPath, (brokenNodes.get(c.fromPath) || 0) + 1);
  }
  if (report) {
    for (const it of report.issues) {
      if (!isBrokenLinkIssue(it)) continue;
      brokenNodes.set(it.path, (brokenNodes.get(it.path) || 0) + 1);
      items.push({ path: it.path, label: basenameOf(it.path), detail: it.summary, line: it.line });
    }
  } else {
    for (const [src, targets] of Object.entries(unresolved || {})) {
      for (const t of Object.keys(targets || {})) {
        brokenNodes.set(src, (brokenNodes.get(src) || 0) + 1);
        items.push({ path: src, label: basenameOf(src), detail: `[[${t}]]` });
      }
    }
  }
  return { candidates, brokenNodes, items, total: items.length };
}

export function buildOrphanOverlay(live: Set<string>, report: RepairScanReport | null): Set<string> {
  const out = new Set(live);
  if (report) for (const it of report.issues) if (isOrphanIssue(it)) out.add(it.path);
  return out;
}

export type HealthView = "heat" | "missing" | "orphan";

export interface MatrixCell {
  level: number;
  count: number;
  path?: string;
  day?: number;
}

function levelOf(v: number, max: number): number {
  if (v <= 0) return 0;
  const r = v / Math.max(1e-9, max);
  return r > 0.72 ? 4 : r > 0.42 ? 3 : r > 0.18 ? 2 : 1;
}

function startOfLocalDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** 5x7 calendar aligned to Monday..Sunday columns; the last row is the current week. */
export function buildCalendarMatrix(files: VaultFileStamp[], now: number): MatrixCell[] {
  const today = startOfLocalDay(now);
  const dow = (new Date(today).getDay() + 6) % 7;
  const start = new Date(today);
  start.setDate(start.getDate() - (28 + dow));
  const cells: MatrixCell[] = [];
  const index = new Map<number, number>();
  for (let i = 0; i < 35; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    index.set(d.getTime(), i);
    cells.push({ level: 0, count: 0, day: d.getTime() });
  }
  const latest = new Map<number, number>();
  for (const f of files) {
    const i = index.get(startOfLocalDay(f.mtime));
    if (i === undefined) continue;
    cells[i].count++;
    if (f.mtime >= (latest.get(i) ?? -1)) {
      latest.set(i, f.mtime);
      cells[i].path = f.path;
    }
  }
  const max = Math.max(1, ...cells.map((c) => c.count));
  for (const c of cells) c.level = levelOf(c.count, max);
  return cells;
}

export function buildOrphanItems(orphans: Set<string>): HealthListItem[] {
  return [...orphans].sort((a, b) => a.localeCompare(b)).map((p) => ({ path: p, label: basenameOf(p), detail: p }));
}

export function formatHms(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
