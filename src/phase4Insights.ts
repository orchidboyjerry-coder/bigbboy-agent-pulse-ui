import { textPrefix, floats, plan, eraseText, kernel, putText, words, ranked } from "./pulseKernel";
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
      if (p.length >= 6) out.set("phrase:" + textPrefix(p, 120), textPrefix(item[1].trim(), 120));
    }
    const err = line.match(/\b(?:error|failed|failure|exception)\b[:\s]+(.{6,140})/i);
    if (err) {
      const p = normalizePhrase(err[1]);
      if (p.length >= 6) out.set("phrase:" + textPrefix(p, 120), textPrefix(err[1].trim(), 120));
    }
  }
  return out;
}

function ordinals(keys: string[]) {
  const indexed = [...new Set(keys)].sort();
  return { indexed, ids:new Map(indexed.map((name,i)=>[name,i])) };
}

export function findRecurringGotchas(notes: InsightNote[], minNotes = 2, exempt?: string[]): GotchaCluster[] {
  const hits: [string,string,string][] = [];
  for (const n of notes) {
    if (isExemptPath(n.path, exempt)) continue;
    for (const [sig,label] of extractGotchaSignatures(n)) hits.push([sig,n.path,label]);
  }
  if (!hits.length) return [];
  const keys=ordinals(hits.map(v=>v[0])), paths=ordinals(hits.map(v=>v[1]));
  const size=hits.length*4, input=words(size);
  for (let i=0;i<hits.length;i++) {
    input[2*i]=keys.ids.get(hits[i][0])!;
    input[2*i+1]=paths.ids.get(hits[i][1])!;
  }
  const end=kernel().recurring(hits.length,minNotes), v=words(size);
  const out:GotchaCluster[]=[];
  for (let i=0;i<end;) {
    const [signature,,label]=hits[v[i++]], occurrences=v[i++], n=v[i++];
    const files=Array.from(v.subarray(i,i+n),id=>paths.indexed[id]);
    out.push({signature,label,notes:files,occurrences});
    i+=n;
  }
  return out;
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
function spans(text: string, title: boolean): Set<string> {
  const out = new Set<string>();
  if (!text) return out;
  const max = text.length * 2;
  words(max); putText(text);
  try {
    const n = kernel().tokens(text.length, +title);
    const raw = words(max);
    for (let i = 0; i < n; i += 2)out.add(text.slice(raw[i], raw[i + 1]));
  } finally { eraseText(text.length); }
  return out;
}

export function tokenize(text: string) { return spans(text, false); }

export function jaccard<T>(a: Set<T>, b: Set<T>): number {
  let matches = 0;
  for (const item of a) if (b.has(item)) matches++;
  return kernel().overlap(a.size, b.size, matches);
}

function trigrams(s: string) { return spans("^" + s + "$", true); }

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

interface PairNote { path: string; tokens: Set<string>; title: Set<string> }

/** Prepare once during the normal asynchronous file walk; no second Vault read. */
export class SimilarityScan {
  private notes: PairNote[] = [];
  constructor(private options: SimilarityOptions = {}) { }
  public add(n: InsightNote) {
    if (this.notes.length >= (this.options.maxNotes ?? 1500)) return;
    const body = stripBody(n.content);
    if (body.replace(/\s+/g, "").length < (this.options.minChars ?? 30)) return;
    this.notes.push({ path: n.path, tokens: tokenize(body), title: trigrams(normalizeTitle(n.basename)) });
  }
  public results(): MergeSuggestion[] {
    const notes = this.notes, n = notes.length;
    if (n < 2) return [];
    const size = n * (n - 1) / 2;
    const requested = this.options.maxResults ?? 50;
    const limit = Math.min(size, requested < 0 ? size : Math.trunc(requested));
    if (!limit) return [];
    const order = new Map(notes.map(v => v.path).sort().map((p, i) => [p, i]));
    const body = new Map<string, number>(), titles = new Map<string, number>();
    let length = 3 * n;
    for (const note of notes) length += note.tokens.size + note.title.size;
    length = Math.max(length, 5 * limit);
    const packed = words(length);
    let cursor = n;
    const add = (values: Set<string>, map: Map<string, number>) => {
      for (const key of values) {
        let id = map.get(key);
        if (id === undefined) { id = map.size; map.set(key, id); }
        packed[cursor++] = id;
      }
    };
    for (let i = 0; i < n; i++) {
      const note = notes[i];
      packed[i] = order.get(note.path)!;
      packed[cursor++] = note.tokens.size;
      packed[cursor++] = note.title.size;
      add(note.tokens, body); add(note.title, titles);
    }
    const pairs = kernel().similar(n, body.size, titles.size, this.options.threshold ?? 0.72, limit);
    const v = words(length);
    const results: MergeSuggestion[] = [];
    for (let i = 0; i < pairs * 5; i += 5) {
      const x = notes[v[i]], y = notes[v[i + 1]];
      const [a, b] = x.path < y.path ? [x.path, y.path] : [y.path, x.path];
      const shared = [...x.tokens].filter(t => y.tokens.has(t))
        .sort((p, q) => q.length - p.length || (p < q ? -1 : 1)).slice(0, 6);
      results.push({ a, b, score: v[i + 2] / 1000, titleScore: v[i + 3] / 1000, bodyScore: v[i + 4] / 1000, shared });
    }
    return requested < 0 ? results.slice(0, requested) : results;
  }
}

export function findSimilarNotes(notes: InsightNote[], opts: SimilarityOptions = {}): MergeSuggestion[] {
  const scan = new SimilarityScan(opts);
  for (const n of notes) if (!isExemptPath(n.path, opts.exempt)) scan.add(n);
  return scan.results();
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
  private pairRevision = 0;
  private heatOrder?: Array<{ path: string; count: number }>;

  /** Consecutive opens may change heat without introducing a co-read. */
  public get coReadRevision(): number { return this.pairRevision; }
  private session: string[] = [];
  private lastTs = 0;
  public readonly sessionGapMs: number;

  constructor(sessionGapMs = 10 * 60000) {
    this.sessionGapMs = sessionGapMs;
  }

  /** Record a note open. Notes opened within sessionGapMs of each other belong to one reading session. */
  public recordOpen(path: string, ts = Date.now()): void {
    if (!path || isProtectedUuidPath(path)) return;
    const counts=this.session.map(other =>
      this.pairs.get(other+"\u0000"+path) ?? this.pairs.get(path+"\u0000"+other) ?? 0);
    const [total,session,updates] = plan<[number,string[],[string,string,number][]]>("read-open",
      [path,ts-this.lastTs,this.sessionGapMs,this.heatOf(path),this.session,counts]);
    this.lastTs=ts;
    this.session=session;
    this.heat.set(path,total);
    this.heatOrder = undefined;
    if (updates.length) this.pairRevision++;
    for (const [a,b,count] of updates) this.pairs.set(a+"\u0000"+b,count);
  }

  public heatOf(path: string): number {
    return this.heat.get(path) || 0;
  }

  private rankedHeat() {
    return this.heatOrder ??= ranked(Array.from(this.heat, ([path, count]) => ({ path, count })), v => v.path, v => v.count);
  }

  public topHeat(n = 10): Array<{ path: string; count: number }> {
    // Only copy the small requested prefix. Consumers may sort or edit it.
    const rows = this.rankedHeat();
    return rows.slice(0, n < 0 ? Math.max(0, rows.length + n) : n).map(row => ({ ...row }));
  }

  public maxHeat(): number {
    return this.rankedHeat()[0]?.count ?? 0;
  }

  /** 0..1 relative heat. */
  public heatRatio(path: string): number {
    const m = this.maxHeat();
    return m > 0 ? this.heatOf(path) / m : 0;
  }

  public coReadSuggestions(linked: (a: string, b: string) => boolean, minCount = 3, limit = 20): CoReadSuggestion[] {
    if (!this.pairs.size) return [];
    const pairs = Array.from(this.pairs, ([key,count]) => {
      const [a,b]=key.split("\u0000");
      return {a,b,count};
    });
    // Resolve host callbacks first: a callback can re-enter the Wasm module.
    const links = pairs.map(p=>[+linked(p.a,p.b),+linked(p.b,p.a)]);
    const order=ordinals(pairs.map(p=>p.a)).ids;
    const size=pairs.length*4, input=floats(size);
    for (let i=0;i<pairs.length;i++){
      input[4*i]=pairs[i].count;
      input[4*i+1]=order.get(pairs[i].a)!;
      input[4*i+2]=links[i][0];
      input[4*i+3]=links[i][1];
    }
    const n=kernel().co_read(pairs.length,minCount, Math.min(limit,pairs.length));
    return Array.from(floats(size).subarray(0,n),i=>pairs[i]);
  }

  public snapshot(): { heat: Record<string, number> } {
    return { heat: Object.fromEntries(this.heat) };
  }

  public restore(s: { heat?: Record<string, number> } | undefined): void {
    if (!s || !s.heat) return;
    this.heatOrder = undefined;
    for (const [k, v] of Object.entries(s.heat)) if (typeof v === "number" && v > 0 && !isProtectedUuidPath(k)) this.heat.set(k, v);
  }
}

export function heatColor(ratio: number): string {
  if (ratio >= 0.75) return "#f59e0b";
  if (ratio >= 0.4) return "#10b981";
  return "#0891b2";
}
