/**
 * Phase 4 — Knowledge Evolution & Smart Insights. Pure, deterministic, read-only logic:
 * recurring gotcha radar, duplicate/similar note merge suggestions, reading heat & co-occurrence
 * link suggestions. No DOM, no Node imports, no writes.
 */

export interface InsightNote {
  path: string;
  basename: string;
  content: string;
  /** Resolved outgoing link targets (vault paths). */
  links: string[];
  tags?: string[];
}

const UUID_DIR = /(^|\/)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\/|$)/i;

/** Protected Vault UUID directories are never analysed. */
export function isProtectedUuidPath(p: string): boolean {
  return UUID_DIR.test(String(p || "").replace(/\\/g, "/"));
}

export function isExemptPath(p: string, exempt: string[] | undefined): boolean {
  const norm = String(p || "").replace(/\\/g, "/").toLowerCase();
  if (isProtectedUuidPath(norm)) return true;
  for (const e of exempt || []) {
    const x = String(e || "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase();
    if (x && (norm === x || norm.startsWith(x + "/") || norm.split("/").includes(x))) return true;
  }
  return false;
}

// ---------------- Recurring gotcha radar ----------------

export interface GotchaCluster {
  signature: string;
  label: string;
  notes: string[];
  occurrences: number;
}

const GOTCHA_WORD = /(gotcha|\u9519\u9898|\u8e29\u5751|\u5751|pitfall|postmortem)/i;

function normalizePhrase(s: string): string {
  return s
    .toLowerCase()
    .replace(/\[\[([^\]|]+)(\|[^\]]+)?\]\]/g, "$1")
    .replace(/[\u0060*_>#]/g, "")
    .replace(/\b\d{4}-\d{2}-\d{2}([ t]\d{2}:\d{2}(:\d{2})?)?\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Extract gotcha signatures from one note: error codes, exception names, gotcha headings/tags, repeated error phrases. */
export function extractGotchaSignatures(note: InsightNote): Map<string, string> {
  const out = new Map<string, string>();
  const text = note.content || "";
  for (const m of text.matchAll(/\b(TS\d{4}|E[A-Z]{3,}|ERR_[A-Z_]+|0x[0-9a-fA-F]{4,})\b/g)) {
    out.set("code:" + m[1].toUpperCase(), m[1]);
  }
  for (const m of text.matchAll(/\b([A-Z][A-Za-z]*(?:Error|Exception))\b/g)) {
    out.set("exc:" + m[1], m[1]);
  }
  const tags = [...(note.tags || []), ...[...text.matchAll(/(^|\s)#([\w\u4e00-\u9fff/-]+)/g)].map((m) => m[2])];
  for (const t of tags) if (GOTCHA_WORD.test(t)) out.set("tag:" + t.toLowerCase(), "#" + t);
  const lines = text.split(/\r?\n/);
  let inGotchaSection = false;
  for (const line of lines) {
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      inGotchaSection = GOTCHA_WORD.test(h[2]);
      if (inGotchaSection) {
        const title = normalizePhrase(h[2].replace(GOTCHA_WORD, ""));
        if (title.length >= 4) out.set("head:" + title, h[2].trim());
      }
      continue;
    }
    const item = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (inGotchaSection && item) {
      const p = normalizePhrase(item[1]);
      if (p.length >= 6) out.set("phrase:" + p.slice(0, 120), item[1].trim().slice(0, 120));
    }
    const err = line.match(/\b(?:error|failed|failure|exception)\b[:\s]+(.{6,140})/i);
    if (err) {
      const p = normalizePhrase(err[1]);
      if (p.length >= 6) out.set("phrase:" + p.slice(0, 120), err[1].trim().slice(0, 120));
    }
  }
  return out;
}

export function findRecurringGotchas(notes: InsightNote[], minNotes = 2, exempt?: string[]): GotchaCluster[] {
  const min = Math.max(2, Math.floor(minNotes || 2));
  const map = new Map<string, { label: string; notes: Set<string>; occurrences: number }>();
  for (const n of notes) {
    if (isExemptPath(n.path, exempt)) continue;
    for (const [sig, label] of extractGotchaSignatures(n)) {
      const cur = map.get(sig) || { label, notes: new Set<string>(), occurrences: 0 };
      cur.notes.add(n.path);
      cur.occurrences++;
      map.set(sig, cur);
    }
  }
  const out: GotchaCluster[] = [];
  for (const [signature, v] of map) {
    if (v.notes.size >= min) out.push({ signature, label: v.label, notes: [...v.notes].sort(), occurrences: v.occurrences });
  }
  return out.sort((a, b) => b.notes.length - a.notes.length || (a.signature < b.signature ? -1 : 1));
}

// ---------------- Duplicate / similar notes ----------------

export interface MergeSuggestion {
  a: string;
  b: string;
  score: number;
  titleScore: number;
  bodyScore: number;
  shared: string[];
}

export function normalizeTitle(t: string): string {
  return String(t || "")
    .toLowerCase()
    .replace(/\.md$/i, "")
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}]/gu, "")
    .replace(/[\s_\-—–·:：,，.。()（）\[\]【】]+/g, "")
    .trim();
}

function stripBody(content: string): string {
  return String(content || "")
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "")
    .replace(/\u0060\u0060\u0060[\s\S]*?\u0060\u0060\u0060/g, " ")
    .toLowerCase();
}

/** Tokens: latin/digit words plus CJK character bigrams. */
export function tokenize(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/[a-z0-9_]{2,}/g)) out.add(m[0]);
  for (const m of text.matchAll(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g)) {
    const s = m[0];
    if (s.length === 1) out.add(s);
    for (let i = 0; i + 1 < s.length; i++) out.add(s.slice(i, i + 2));
  }
  return out;
}

export function jaccard<T>(a: Set<T>, b: Set<T>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

function trigrams(s: string): Set<string> {
  const out = new Set<string>();
  const t = "^" + s + "$";
  if (s.length < 2) { if (s) out.add(s); return out; }
  for (let i = 0; i + 3 <= t.length; i++) out.add(t.slice(i, i + 3));
  return out;
}

export function titleSimilarity(a: string, b: string): number {
  const x = normalizeTitle(a), y = normalizeTitle(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  return jaccard(trigrams(x), trigrams(y));
}

export interface SimilarityOptions {
  threshold?: number;
  minChars?: number;
  maxNotes?: number;
  maxResults?: number;
  exempt?: string[];
}

export function findSimilarNotes(notes: InsightNote[], opts: SimilarityOptions = {}): MergeSuggestion[] {
  const threshold = opts.threshold ?? 0.72;
  const minChars = opts.minChars ?? 30;
  const usable = notes
    .filter((n) => !isExemptPath(n.path, opts.exempt))
    .map((n) => ({ n, body: stripBody(n.content) }))
    .filter((x) => x.body.replace(/\s+/g, "").length >= minChars)
    .slice(0, opts.maxNotes ?? 1500)
    .map((x) => ({ ...x, tokens: tokenize(x.body), title: normalizeTitle(x.n.basename) }));
  const out: MergeSuggestion[] = [];
  for (let i = 0; i < usable.length; i++) {
    for (let j = i + 1; j < usable.length; j++) {
      const A = usable[i], B = usable[j];
      const titleScore = A.title && B.title ? (A.title === B.title ? 1 : jaccard(trigrams(A.title), trigrams(B.title))) : 0;
      const bodyScore = jaccard(A.tokens, B.tokens);
      const score = Math.round(Math.max(bodyScore, 0.3 * titleScore + 0.7 * bodyScore) * 1000) / 1000;
      if (score < threshold) continue;
      const shared = [...A.tokens].filter((t) => B.tokens.has(t)).sort((p, q) => q.length - p.length || (p < q ? -1 : 1)).slice(0, 6);
      const [a, b] = A.n.path < B.n.path ? [A.n.path, B.n.path] : [B.n.path, A.n.path];
      out.push({ a, b, score, titleScore: Math.round(titleScore * 1000) / 1000, bodyScore: Math.round(bodyScore * 1000) / 1000, shared });
    }
  }
  return out.sort((x, y) => y.score - x.score || (x.a < y.a ? -1 : 1)).slice(0, opts.maxResults ?? 50);
}

// ---------------- Reading heat & co-occurrence ----------------

export interface CoReadSuggestion {
  a: string;
  b: string;
  count: number;
}

export class ReadingTracker {
  private heat = new Map<string, number>();
  private pairs = new Map<string, number>();
  private session: string[] = [];
  private lastTs = 0;
  public readonly sessionGapMs: number;

  constructor(sessionGapMs = 10 * 60000) {
    this.sessionGapMs = sessionGapMs;
  }

  /** Record a note open. Notes opened within sessionGapMs of each other belong to one reading session. */
  public recordOpen(path: string, ts = Date.now()): void {
    if (!path || isProtectedUuidPath(path)) return;
    if (ts - this.lastTs > this.sessionGapMs) this.session = [];
    this.lastTs = ts;
    this.heat.set(path, (this.heat.get(path) || 0) + 1);
    if (this.session[this.session.length - 1] === path) return;
    for (const other of new Set(this.session)) {
      if (other === path) continue;
      const key = other < path ? other + "\u0000" + path : path + "\u0000" + other;
      this.pairs.set(key, (this.pairs.get(key) || 0) + 1);
    }
    this.session.push(path);
    if (this.session.length > 50) this.session.shift();
  }

  public heatOf(path: string): number {
    return this.heat.get(path) || 0;
  }

  public topHeat(n = 10): Array<{ path: string; count: number }> {
    return [...this.heat.entries()]
      .map(([path, count]) => ({ path, count }))
      .sort((a, b) => b.count - a.count || (a.path < b.path ? -1 : 1))
      .slice(0, n);
  }

  public maxHeat(): number {
    let m = 0;
    for (const v of this.heat.values()) m = Math.max(m, v);
    return m;
  }

  /** 0..1 relative heat. */
  public heatRatio(path: string): number {
    const m = this.maxHeat();
    return m > 0 ? this.heatOf(path) / m : 0;
  }

  public coReadSuggestions(linked: (a: string, b: string) => boolean, minCount = 3, limit = 20): CoReadSuggestion[] {
    const out: CoReadSuggestion[] = [];
    for (const [key, count] of this.pairs) {
      if (count < Math.max(1, minCount)) continue;
      const [a, b] = key.split("\u0000");
      if (linked(a, b) || linked(b, a)) continue;
      out.push({ a, b, count });
    }
    return out.sort((x, y) => y.count - x.count || (x.a < y.a ? -1 : 1)).slice(0, limit);
  }

  public snapshot(): { heat: Record<string, number> } {
    return { heat: Object.fromEntries(this.heat) };
  }

  public restore(s: { heat?: Record<string, number> } | undefined): void {
    if (!s || !s.heat) return;
    for (const [k, v] of Object.entries(s.heat)) if (typeof v === "number" && v > 0 && !isProtectedUuidPath(k)) this.heat.set(k, v);
  }
}

export function heatColor(ratio: number): string {
  if (ratio >= 0.75) return "#f59e0b";
  if (ratio >= 0.4) return "#10b981";
  return "#0891b2";
}
