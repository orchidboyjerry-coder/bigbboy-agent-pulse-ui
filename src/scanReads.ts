import type { App, TFile } from "obsidian";

// Observation only. Sending, editing and undo always re-read the source themselves.
// A Vault owns its entries. Even a same-size, same-mtime edit drops its request.
interface Entry {
  path: string;
  mtime: number;
  size: number;
  request: Promise<string>;
  length: number;
}
interface ScanState {
  entries: Map<TFile, Entry>;
  chars: number;
  revision: number;
}
const scans = new WeakMap<App["vault"],ScanState>();
export function scanState(app: App): ScanState {
  let s = scans.get(app.vault);
  if (!s) {
    s = {entries:new Map(), chars:0, revision:0};
    scans.set(app.vault,s);
  }
  return s;
}
function drop(s: ScanState, f: TFile) {
  const old = s.entries.get(f);
  if (old) {
    s.chars -= old.length;
    s.entries.delete(f);
  }
}
export function invalidateObservation(app: App, f?: TFile) {
  const s = scanState(app);
  s.revision++;
  if (f) drop(s,f);
  else {
    // Keep the revision monotonic across folder changes. Clearing entries also
    // makes pending reads fail instead of repopulating the previous generation.
    s.entries.clear();
    s.chars = 0;
  }
}
export function observeNote(app: App, f: TFile): Promise<string> {
  const s = scanState(app), old = s.entries.get(f);
  const {path} = f, mtime = f.stat?.mtime, size = f.stat?.size;
  if (old && old.path === path && old.mtime === mtime && old.size === size) {
    s.entries.delete(f);
    s.entries.set(f,old);
    return old.request;
  }
  drop(s,f);
  const row: Entry = {path,mtime,size,length:0,request:app.vault.cachedRead(f).then(body => {
    if (s.entries.get(f) !== row || f.path !== path || f.stat?.mtime !== mtime || f.stat?.size !== size)
      throw Error("Observation expired");
    s.chars += row.length = body.length;
    // Bound retained text even when a vault contains large notes.
    while (s.chars > 4*1024*1024 || s.entries.size > 8192) drop(s,s.entries.keys().next().value!);
    return body;
  }).catch(err => {
    if (s.entries.get(f) === row) drop(s,f);
    throw err;
  })};
  s.entries.set(f,row);
  return row.request;
}
