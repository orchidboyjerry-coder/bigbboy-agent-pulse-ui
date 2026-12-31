import type { App, TFile } from "obsidian";
import { kernel, words, wordResult, floats, putText, eraseText } from "./pulseKernel";

const fileKeys = new WeakMap<TFile, string>();

// Keep an active graph visible when following a result, citation or path.
// Reuse a visible editor group without replacing its open note.
export function reviewLeaf(app: App) {
  const w=app.workspace,active=w.activeLeaf;
  if(active && ["graph","localgraph"].includes(active.view.getViewType())){
    const peer=w.getLeavesOfType("markdown").find(l=>l.parent!==active.parent &&
      l.view.containerEl.ownerDocument===active.view.containerEl.ownerDocument && l.view.containerEl.offsetWidth>0);
    if(!peer)return w.getLeaf("split","vertical");
    w.setActiveLeaf(peer,{focus:false});
  }
  return w.getLeaf("tab");
}

// Metadata only. A durable volume/file identity is needed across restarts.
// If unavailable, permit undo only on the very same in-memory TFile.
export function fileKey(app: App, file: TFile): string {
  return fileIdentity(app, file).key;
}

// A rename can preserve a file ID. A same-size rewrite can preserve mtime.
// Keep the physical identity independent of the version used for one read.
export function fileIdentity(app: App, file: TFile) {
  const adapter = app.vault.adapter as { getFullPath?: (path: string) => string };
  const desktop = typeof window !== "undefined" && (window as Window & { require?: NodeRequire }).require;
  if (adapter.getFullPath && desktop) {
    const fs = desktop("node:fs") as typeof import("node:fs");
    const st = fs.statSync(adapter.getFullPath(file.path), { bigint: true });
    if (!st.isFile()) throw new Error("Not a file");
    if (st.ino) return {
      key: [st.dev, st.ino, st.birthtimeNs].join(":"),
      version: [st.size, st.mtimeNs, st.ctimeNs].join(":")
    };
  }
  if (!fileKeys.has(file)) fileKeys.set(file, "session-" + crypto.randomUUID());
  return { key: fileKeys.get(file)!, version: indexVersion(file) };
}


// The path search snapshots only Obsidian's existing in-memory index. Disk
// identities are queried for the returned path, never for all visited edges.
export function indexVersion(file: TFile) {
  return [file.stat?.ctime, file.stat?.mtime, file.stat?.size].join(":");
}

export interface LinkStep {
  from: string;
  to: string;
  forward: boolean;
  reverse: boolean;
}

// Resolve from the in-memory index in one turn so the caller can bind the
// actual path identities before yielding. Copy out of Wasm before returning.
export function linkPath(
  links: Record<string, Record<string, number>>,
  files: ReadonlySet<string>, start: string, end: string,
  cancelled: () => boolean = () => false
): LinkStep[] | null {
  if (cancelled() || start === end || !files.has(start) || !files.has(end)) return null;
  const step = (from: string, to: string): LinkStep => ({
    from, to, forward: links[from]?.[to] > 0, reverse: links[to]?.[from] > 0,
  });
  if (links[start]?.[end] > 0 || links[end]?.[start] > 0) return [step(start, end)];
  const names: string[] = [], ids = new Map<string, number>();
  for (const name of files) { ids.set(name, names.length); names.push(name) }
  let count = 0;
  let edges = new Uint32Array(Math.max(64, names.length * 2));
  for (let i = 0; i < names.length; i++) {
    if (cancelled()) return null;
    const linksFrom = links[names[i]];
    for (const other in linksFrom) {
      const j = ids.get(other);
      if (j === undefined || i === j || !(linksFrom[other] > 0)) continue;
      if (count === edges.length) { const next = new Uint32Array(count * 2); next.set(edges); edges = next }
      edges[count++] = i; edges[count++] = j;
    }
  }
  if (cancelled() || !count) return null;
  const n = Math.max(names.length, count);
  words(n).set(edges.subarray(0, count));
  const length = kernel().link_path(names.length, count, ids.get(start)!, ids.get(end)!);
  if (!length || cancelled()) return null;
  const chain = words(n), path: LinkStep[] = [];
  for (let i = 1; i < length; i++) {
    const edge = step(names[chain[i - 1]], names[chain[i]]);
    if (!edge.forward && !edge.reverse) return null;
    path.push(edge);
  }
  return path;
}

export function compareLines(left: string, right: string) {
  const n = left.length + right.length;
  putText(left, right);
  try {
    const count = kernel().compare(left.length, n);
    const v = wordResult(1 + count);
    const project = (str: string, from: number, to: number) => {
      const result: { text: string; shared: boolean; todo: boolean }[] = [];
      for (let i = from; i < to; i += 3)result.push({
        text: str.slice(v[i], v[i] + v[i + 1]), shared: (v[i + 2] & 1) !== 0, todo: (v[i + 2] & 2) !== 0,
      });
      return result;
    };
    return [project(left, 1, 1 + v[0]), project(right, 1 + v[0], 1 + count)];
  } finally { eraseText(n) }
}

// Stream Map values in CSS pixels. Wasm compacts matching
// indexes in place. No per-node JS arrays or intermediate point objects.
export function boxHits(points: ReadonlyMap<string, { x: number; y: number }>,
  a: { x: number; y: number }, b: { x: number; y: number }, width: number, height: number) {
  const n = points.size, data = floats(n * 2);
  let k = 0;
  for (const p of points.values()) { data[k++] = p.x; data[k++] = p.y; }
  const count = kernel().box_hits(n, a.x, a.y, b.x, b.y, width, height);
  if (!count) return [];
  const keys = Array.from(points.keys());
  for (let i = 0; i < count; i++)keys[i] = keys[data[i]];
  keys.length = count;
  return keys;
}
