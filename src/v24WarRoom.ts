import { kernel } from "./pulseKernel";
import { HEALTH_CHECK_IDS, type HealthCheckId } from "./vaultHealth";
import { warRoomSummary } from "./v25Model";
/**
 * v2.4 unified health war-room: right-side light drawer (v2.3 Figure 2 docked state).
 * Graphical-first: KPI arc ring, segmented pending bar, heal bars, 1h trail histogram,
 * undo ledger bars. Pure DOM/SVG, in-memory only.
 */
import { getV24Strings, type V24Strings } from "./v24I18n";
import { redactExportText } from "./v24Guard";
import { isPathProtected } from "./types";

export interface WarRoomItem {
  path: string;
  label: string;
  tier: "l1" | "l2" | "l3";
  badge: string;
  score: number;
}

export interface WarRoomTrailBin {
  read: number;
  write: number;
  error: number;
}

export interface WarRoomUndoEntry {
  ts: number;
  path: string;
  before: number | null;
  after: number | null;
}

export interface WarRoomModel {
  lang: string;
  totalNotes: number;
  items: WarRoomItem[];
  trail: WarRoomTrailBin[];
  undo: WarRoomUndoEntry[];
  canUndo: boolean;
  customProtected: string[];
  daily: { read: number; write: number; fix: number };
}

export interface WarRoomCallbacks {
  getModel: () => WarRoomModel;
  onOpenNote: (path: string) => void;
  onUndo: () => void;
  onCopyDaily: () => void;
  onSaveDaily: () => void;
  onExportDiag: () => void;
}

const NS = "http://www.w3.org/2000/svg";

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

function baseName(p: string): string {
  return (p.split("/").pop() || p).replace(/\.md$/i, "");
}

export function scoreForSeverity(alert: boolean): number {
  return alert ? 42 : 68;
}

export class V24WarRoom {
  private root: HTMLElement;
  private cb: WarRoomCallbacks;
  private tab: "queue" | "trail" | "undo" | "daily" = "queue";
  private open = false;
  private lastSig = "";

  constructor(host: HTMLElement, cb: WarRoomCallbacks) {
    this.cb = cb;
    this.root = host.createDiv({ cls: "t1p-v24-warroom is-hidden", attr: { role: "complementary" } });
    this.root.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.root.addEventListener("click", (e) => e.stopPropagation());
    this.root.addEventListener("wheel", (e) => e.stopPropagation());
  }

  public isOpen(): boolean {
    return this.open;
  }

  public drawerWidth(): number {
    return this.open ? this.root.getBoundingClientRect().width || 0 : 0;
  }

  public setOpen(v: boolean, tab?: "queue" | "trail" | "undo" | "daily"): void {
    this.open = v;
    if (tab) this.tab = tab;
    this.root.toggleClass("is-hidden", !v);
    this.lastSig = "";
    if (v) this.render(true);
  }

  public toggle(): void {
    this.setOpen(!this.open);
  }

  /** Re-render when open (cheap signature check keeps language hot-switch live). */
  public sync(): void {
    if (this.open) this.render(false);
  }

  public destroy(): void {
    this.root.remove();
  }

  private render(force: boolean): void {
    const m = this.cb.getModel();
    const sig = JSON.stringify([this.tab, m.lang, m.totalNotes, m.items, m.trail, m.undo, m.canUndo, m.daily, m.customProtected]);
    if (!force && sig === this.lastSig) return;
    this.lastSig = sig;
    const S = getV24Strings(m.lang);
    const el = this.root;
    el.empty();

    const head = el.createDiv({ cls: "t1p-v24-wr-head" });
    head.createSpan({ cls: "t1p-v24-wr-title", text: "📌 " + S.warTitle });
    head.createSpan({ cls: "t1p-v24-wr-sync", text: S.redacted });
    const close = head.createSpan({ cls: "t1p-v24-wr-close", text: "×", attr: { role: "button", tabindex: "0", title: S.warClose, "aria-label": S.warClose } });
    close.addEventListener("click", () => this.setOpen(false));

    const tabs = el.createDiv({ cls: "t1p-v24-wr-tabs" });
    const tabDefs: Array<["queue" | "trail" | "undo" | "daily", string]> = [
      ["queue", "🛡 " + S.tabQueue], ["trail", "📈 " + S.tabTrail], ["undo", "↩ " + S.tabUndo], ["daily", "📄 " + S.tabDaily],
    ];
    for (const [id, label] of tabDefs) {
      const t = tabs.createDiv({ cls: "t1p-v24-wr-tab" + (this.tab === id ? " is-active" : ""), text: label, attr: { role: "button", tabindex: "0" } });
      t.addEventListener("click", () => { this.tab = id; this.render(true); });
    }

    this.renderKpis(el, m, S);
    if (this.tab === "queue") this.renderQueue(el, m, S);
    else if (this.tab === "trail") this.renderTrail(el, m, S);
    else if (this.tab === "undo") this.renderUndo(el, m, S);
    else this.renderDaily(el, m, S);
  }

  private renderKpis(el: HTMLElement, m: WarRoomModel, S: V24Strings): void {
    const kpis = el.createDiv({ cls: "t1p-v24-kpis" });
    const { l1, l2, l3, health } = warRoomSummary(m.items, m.totalNotes);
    const pending = l1 + l2;

    // KPI 1: health arc ring
    const k1 = kpis.createDiv({ cls: "t1p-v24-kpi" });
    k1.createDiv({ cls: "t1p-v24-kpi-label", text: S.kpiHealth });
    const ring = svg("svg", { viewBox: "0 0 64 64", class: "t1p-v24-ring", role: "img", "aria-label": S.kpiHealth + " " + health });
    const R = 26, C = 2 * Math.PI * R;
    ring.appendChild(svg("circle", { cx: 32, cy: 32, r: R, fill: "none", stroke: "rgba(148,163,184,0.22)", "stroke-width": 6 }));
    ring.appendChild(svg("circle", {
      cx: 32, cy: 32, r: R, fill: "none", stroke: health >= 85 ? "#34d399" : health >= 60 ? "#fbbf24" : "#f87171",
      "stroke-width": 6, "stroke-linecap": "round", "stroke-dasharray": `${(C * health) / 100} ${C}`, transform: "rotate(-90 32 32)",
    }));
    const tx = svg("text", { x: 32, y: 37, "text-anchor": "middle", class: "t1p-v24-ring-num" });
    tx.textContent = String(health);
    ring.appendChild(tx);
    k1.appendChild(ring);

    // KPI 2: segmented pending bar
    const k2 = kpis.createDiv({ cls: "t1p-v24-kpi" });
    const k2h = k2.createDiv({ cls: "t1p-v24-kpi-label" });
    k2h.createSpan({ text: S.kpiPending });
    k2h.createSpan({ cls: "t1p-v24-kpi-num", text: String(pending + l3) });
    const total = Math.max(1, pending + l3);
    const seg = k2.createDiv({ cls: "t1p-v24-segbar", attr: { role: "img", "aria-label": `${S.l1Short} ${l1}, ${S.l2Short} ${l2}, ${S.l3Short} ${l3}` } });
    for (const [n, cls] of [[l1, "is-l1"], [l2, "is-l2"], [l3, "is-l3"]] as Array<[number, string]>) {
      if (n > 0) seg.createDiv({ cls: "t1p-v24-seg " + cls }).style.width = (n / total) * 100 + "%";
    }
    const leg = k2.createDiv({ cls: "t1p-v24-seglegend" });
    const cell = (cls: string, num: string, label: string) => {
      const c = leg.createSpan({ cls: "t1p-v24-segcell " + cls });
      c.createSpan({ cls: "t1p-v24-segnum", text: num });
      c.createSpan({ cls: "t1p-v24-seglabel", text: label });
    };
    cell("is-l1", String(l1), S.l1Short);
    cell("is-l2", String(l2), S.l2Short);
    cell("is-l3", "🔒 " + l3, S.l3Short);

    // KPI 3: heal effect mini bars (before -> after)
    const k3 = kpis.createDiv({ cls: "t1p-v24-kpi" });
    k3.createDiv({ cls: "t1p-v24-kpi-label", text: S.kpiHeal });
    const bars = k3.createDiv({ cls: "t1p-v24-healbars" });
    const sample = m.undo.slice(0, 6);
    if (sample.length === 0) {
      for (let i = 0; i < 5; i++) bars.createDiv({ cls: "t1p-v24-healbar is-empty" });
    } else {
      for (const u of sample) {
        const b = bars.createDiv({ cls: "t1p-v24-healbar" + (u.after === null ? " is-logged" : "") });
        b.style.height = (u.after === null ? 70 : Math.max(8, Math.min(100, u.after))) + "%";
        b.setAttribute("title", `${baseName(u.path)} ${u.before}↗${u.after}`);
      }
    }
    k3.createDiv({ cls: "t1p-v24-kpi-foot", text: `🟢 ${m.undo.length}` });
  }

  private row(list: HTMLElement, it: WarRoomItem, S: V24Strings): void {
    const row = list.createDiv({ cls: "t1p-v24-qrow is-" + it.tier });
    const gauge = svg("svg", { viewBox: "0 0 28 28", class: "t1p-v24-gauge" });
    const C = 2 * Math.PI * 11;
    gauge.appendChild(svg("circle", { cx: 14, cy: 14, r: 11, fill: "none", stroke: "rgba(148,163,184,0.25)", "stroke-width": 3 }));
    const col = it.tier === "l1" ? "#34d399" : it.tier === "l2" ? "#fbbf24" : "#94a3b8";
    gauge.appendChild(svg("circle", { cx: 14, cy: 14, r: 11, fill: "none", stroke: col, "stroke-width": 3, "stroke-dasharray": `${(C * it.score) / 100} ${C}`, transform: "rotate(-90 14 14)" }));
    const t = svg("text", { x: 14, y: 17.5, "text-anchor": "middle", class: "t1p-v24-gauge-num" });
    t.textContent = it.tier === "l3" ? "🔒" : String(it.score);
    gauge.appendChild(t);
    row.appendChild(gauge);
    const name = row.createSpan({ cls: "t1p-v24-qname", text: it.label, attr: { title: redactExportText(it.path) } });
    if (it.tier !== "l3") {
      name.setAttribute("role", "button");
      name.addEventListener("click", () => this.cb.onOpenNote(it.path));
    }
    row.createSpan({ cls: "t1p-v24-qbadge is-" + it.tier, text: it.tier === "l3" ? "🔒 " + S.readOnly : it.badge });
  }

  private renderQueue(el: HTMLElement, m: WarRoomModel, S: V24Strings): void {
    const groups: Array<["l1" | "l2" | "l3", string]> = [["l1", S.l1], ["l2", "⚡ " + S.l2], ["l3", "🔒 " + S.l3]];
    for (const [tier, title] of groups) {
      const items = m.items.filter((i) => i.tier === tier);
      const sec = el.createDiv({ cls: "t1p-v24-qgroup is-" + tier });
      const h = sec.createDiv({ cls: "t1p-v24-qhead" });
      h.createSpan({ text: title });
      h.createSpan({ cls: "t1p-v24-qcount", text: String(items.length) });
      if (items.length === 0) sec.createDiv({ cls: "t1p-v24-empty", text: S.empty });
      for (const it of items.slice(0, 12)) this.row(sec, it, S);
    }
  }

  private renderTrail(el: HTMLElement, m: WarRoomModel, S: V24Strings): void {
    const sec = el.createDiv({ cls: "t1p-v24-trail" });
    sec.createDiv({ cls: "t1p-v24-qhead", text: S.trailTitle });
    const W = 300, H = 96;
    const chart = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "t1p-v24-trailchart", role: "img", "aria-label": S.trailTitle });
    const bins = m.trail.length ? m.trail : Array.from({ length: 12 }, () => ({ read: 0, write: 0, error: 0 }));
    const max = Math.max(1, ...bins.map((b) => b.read + b.write + b.error));
    const bw = W / bins.length;
    bins.forEach((b, i) => {
      let y = H - 14;
      for (const [v, color] of [[b.read, "#38bdf8"], [b.write, "#34d399"], [b.error, "#f87171"]] as Array<[number, string]>) {
        if (!v) continue;
        const h = (v / max) * (H - 20);
        y -= h;
        chart.appendChild(svg("rect", { x: i * bw + 3, y, width: Math.max(2, bw - 6), height: h, rx: 1.5, fill: color, opacity: 0.85 }));
      }
    });
    chart.appendChild(svg("line", { x1: 0, y1: H - 13, x2: W, y2: H - 13, stroke: "rgba(148,163,184,0.35)" }));
    const labels = ["-60m", "-36m", "-12m", "0"];
    labels.forEach((lb, i) => {
      const t = svg("text", { x: (i / (labels.length - 1)) * (W - 24) + 2, y: H - 2, class: "t1p-v24-axis" });
      t.textContent = lb;
      chart.appendChild(t);
    });
    sec.appendChild(chart);
    const leg = sec.createDiv({ cls: "t1p-v24-seglegend" });
    leg.createSpan({ cls: "is-read", text: "● " + S.trailRead });
    leg.createSpan({ cls: "is-l1", text: "● " + S.trailWrite });
    leg.createSpan({ cls: "is-err", text: "● " + S.trailError });
  }

  private renderUndo(el: HTMLElement, m: WarRoomModel, S: V24Strings): void {
    const sec = el.createDiv({ cls: "t1p-v24-undo" });
    sec.createDiv({ cls: "t1p-v24-qhead", text: "↩ " + S.undoTitle });
    if (m.undo.length === 0) sec.createDiv({ cls: "t1p-v24-empty", text: S.empty });
    for (const u of m.undo.slice(0, 8)) {
      const row = sec.createDiv({ cls: "t1p-v24-undorow" });
      const d = new Date(u.ts);
      row.createSpan({ cls: "t1p-v24-time", text: `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` });
      row.createSpan({ cls: "t1p-v24-qname", text: baseName(u.path) });
      const bar = row.createDiv({ cls: "t1p-v24-undobar" });
      if (u.before !== null && u.after !== null) {
        bar.createDiv({ cls: "t1p-v24-undobefore" }).style.width = Math.max(0, Math.min(100, u.before)) + "%";
      bar.createDiv({ cls: "t1p-v24-undoafter" }).style.width = Math.max(0, Math.min(100, u.after - u.before)) + "%";
      row.createSpan({ cls: "t1p-v24-qbadge is-l1", text: `${u.before}↗${u.after}` });
      } else {
        bar.createDiv({ cls: "t1p-v24-undoafter is-full" });
        row.createSpan({ cls: "t1p-v24-qbadge is-l1", text: "↩" });
      }
    }
    if (m.canUndo) {
      const b = sec.createDiv({ cls: "t1p-v24-btn", text: "↩ " + S.undoBtn, attr: { role: "button", tabindex: "0" } });
      b.addEventListener("click", () => this.cb.onUndo());
    }
  }

  private renderDaily(el: HTMLElement, m: WarRoomModel, S: V24Strings): void {
    const sec = el.createDiv({ cls: "t1p-v24-daily" });
    const h = sec.createDiv({ cls: "t1p-v24-qhead" });
    h.createSpan({ text: "📄 " + S.dailyTitle });
    h.createSpan({ cls: "t1p-v24-chip", text: "✕ " + S.noIndex });
    const max = Math.max(1, m.daily.read, m.daily.write, m.daily.fix);
    for (const [label, v, cls] of [[S.trailRead, m.daily.read, "is-read"], [S.trailWrite, m.daily.write, "is-write"], [S.undoBtn, m.daily.fix, "is-fix"]] as Array<[string, number, string]>) {
      const row = sec.createDiv({ cls: "t1p-v24-dailyrow" });
      row.createSpan({ cls: "t1p-v24-time", text: label });
      const bar = row.createDiv({ cls: "t1p-v24-dailybar" });
      bar.createDiv({ cls: "t1p-v24-dailyfill " + cls }).style.width = (v / max) * 100 + "%";
      row.createSpan({ cls: "t1p-v24-kpi-num", text: String(v) });
    }
    const acts = sec.createDiv({ cls: "t1p-v24-acts" });
    const c = acts.createDiv({ cls: "t1p-v24-btn", text: S.dailyCopy, attr: { role: "button", tabindex: "0" } });
    c.addEventListener("click", () => this.cb.onCopyDaily());
    const s = acts.createDiv({ cls: "t1p-v24-btn is-primary", text: S.dailySave, attr: { role: "button", tabindex: "0" } });
    s.addEventListener("click", () => this.cb.onSaveDaily());
    const x = acts.createDiv({ cls: "t1p-v24-btn", text: "🔒 " + S.exportDiag, attr: { role: "button", tabindex: "0" } });
    x.addEventListener("click", () => this.cb.onExportDiag());
  }
}

/** Classify a finding path into L1 / L2 / L3 for the unified queue. */
export function tierForFinding(path: string, checks: string[], customProtected: string[]): "l1" | "l2" | "l3" {
  let mask = 0;
  for (const key of checks) {
    const i = HEALTH_CHECK_IDS.indexOf(key as HealthCheckId);
    if (i >= 0) mask |= 1 << i;
  }
  const tier = kernel().finding_tier(+isPathProtected(path, customProtected), mask);
  return tier === 3 ? "l3" : tier === 2 ? "l2" : "l1";
}
