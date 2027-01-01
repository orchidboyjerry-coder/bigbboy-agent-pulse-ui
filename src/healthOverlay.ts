import { kernel, floats } from "./pulseKernel";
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
  const v = floats(files.length + botHeat.size);
  let n = 0;
  for (const f of files) v[n++] = f.mtime;
  for (const weight of botHeat.values()) v[n++] = weight;
  kernel().heat(files.length, botHeat.size, now, HEAT_WINDOW_MS);
  let editCount = 0;
  for (let i = 0; i < files.length; i++) {
    if (!v[i]) continue;
    editCount++;
    heat.set(files[i].path, v[i]);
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
  unresolved: Record<string, Record<string, number>> | undefined,
  excludes?: (path: string) => boolean
): MissingOverlay {
  const brokenNodes = new Map<string, number>();
  const items: HealthListItem[] = [];
  for (const c of candidates) {
    items.push({ path: c.fromPath, label: basenameOf(c.fromPath), detail: `→ [[${basenameOf(c.toPath)}]]` });
    brokenNodes.set(c.fromPath, (brokenNodes.get(c.fromPath) || 0) + 1);
  }
  if (report) {
    for (const it of report.issues) {
      if (!isBrokenLinkIssue(it) || excludes?.(it.path)) continue;
      brokenNodes.set(it.path, (brokenNodes.get(it.path) || 0) + 1);
      items.push({ path: it.path, label: basenameOf(it.path), detail: it.summary, line: it.line });
    }
  } else {
    for (const [src, targets] of Object.entries(unresolved || {})) {
      if (excludes?.(src)) continue;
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
  // Let the host resolve DST, then classify all timestamps in one pass.
  const data = floats(Math.max(105, 36 + files.length)), days: number[] = [];
  for (let i = 0; i <= 35; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    data[i] = d.getTime(); days.push(data[i]);
  }
  for (let i = 0; i < files.length; i++)data[36 + i] = files[i].mtime;
  kernel().calendar(files.length);
  return Array.from({ length: 35 }, (_, i) => {
    const j = i * 3, k = data[j + 1];
    const cell: MatrixCell = { day: days[i], level: data[j + 2], count: data[j] };
    if (k >= 0) cell.path = files[k].path;
    return cell;
  });
}

export function buildOrphanItems(orphans: Set<string>): HealthListItem[] {
  return [...orphans].sort((a, b) => a.localeCompare(b)).map((p) => ({ path: p, label: basenameOf(p), detail: p }));
}

export function formatHms(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
