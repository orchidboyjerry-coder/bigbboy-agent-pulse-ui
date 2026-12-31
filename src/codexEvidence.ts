import type { App, Editor, TFile } from "obsidian";
import { CodexError, hashId } from "./codexRuntime";
import { containsCredential, redactExportText } from "./v24Guard";
import { checkedNotePath } from "./types";
import { plan, kernel, words, putText, eraseText } from "./pulseKernel";
import { fileKey } from "./localNotes";
import type { CXKey } from "./codexI18n";

export interface TextSelection {
  file: TFile;
  from: number;
  text: string;
  editor?: Editor;
  currentFile?: () => TFile | null;
}
export interface SourceStamp {
  path: string;
  key: string;
  digest: string;
  bytes: number;
  range?: { offset: number; length: number; anchor: number };
}
export type SourceState = "unchanged" | "changed" | "moved" | "missingSource" |
  "replaced" | "rangeLost" | "legacy" | "unverified";
export interface SourceCheck {
  state: SourceState;
  moved?: boolean;
  file?: TFile;
  text?: string;
  offset?: number;
}
export interface EvidenceMark {
  token: string;
  index: number;
  line: number;
  quote: string;
}
export class SensitiveInput extends CodexError {
  constructor(readonly field: "title" | "text" | "request", readonly note = 0) { super("sensitive"); }
}
export function chooseText(editor: Editor, file: TFile, currentFile?: () => TFile | null): TextSelection | undefined {
  const text = editor.getSelection();
  if (!text.trim() || editor.listSelections?.().length > 1) return;
  return { editor, file, currentFile, text, from: editor.posToOffset(editor.getCursor("from")) };
}
export function selectionReady(selection: TextSelection): boolean {
  if (selection.currentFile && selection.currentFile() !== selection.file) return false;
  const e = selection.editor;
  return !!selection.text.trim() && (!e || (e.getSelection() === selection.text &&
    e.posToOffset(e.getCursor("from")) === selection.from && !(e.listSelections?.().length > 1)));
}
function anchorAt(value: string) {
  const part = value.slice(0, 16);
  putText(part);
  try { return kernel().excerpt_anchor(part.length) >>> 0 }
  finally { eraseText(part.length) }
}
export function sourceStamp(path: string, key: string, body: string, selection?: TextSelection): SourceStamp {
  return {path,key,digest:hashId(body),bytes:Buffer.byteLength(body),
    range: selection ? { offset: selection.from, length: body.length, anchor: anchorAt(body) } : undefined  };
}

// A short hash only finds candidate offsets. Require the original SHA-256 and a
// unique occurrence before offering navigation or re-analysis of a moved excerpt.
export function locateSelection(content: string, stamp: SourceStamp): number | undefined {
  const r=stamp.range;
  if (!r || !r.length || r.length > content.length) return;
  const limit = Math.min(65536, Math.floor(4 * 1024 * 1024 / r.length));
  words(limit);
  putText(content);
  let n: number;
  try { n = kernel().excerpt_offsets(content.length, r.length, stamp.range!.anchor, limit) }
  finally { eraseText(content.length) }
  if (n <= 0) return;
  const offsets = words(limit); let found: number | undefined;
  for (let i = 0; i < n; i++) {
    const pos = offsets[i];
    if (hashId(content.slice(pos, pos + r.length)) !== stamp.digest) continue;
    if (found !== undefined) return;
    found = pos;
  }
  return found;
}

export function openEditor(app: App,file: TFile): Editor | undefined {
  for (const leaf of app.workspace.getLeavesOfType?.("markdown") || []) {
    const view = leaf.view as import("obsidian").MarkdownView;
    if (view.file===file && view.getMode?.()==="source") return view.editor;
  }
}
export async function inspectSource(app: App,file: TFile | null,stamp?: SourceStamp): Promise<SourceCheck> {
  if (!stamp?.key) return {state:"legacy"};
  if (!file) return {state:"missingSource"};
  try {
    const current=()=>fileKey(app,file)===stamp.key && app.vault.getAbstractFileByPath(file.path)===file;
    const decision = kernel().source_state(+current(), +stamp.key.startsWith("session-"), file.stat.size);
    if (decision === 3 || decision === 4) return { state: decision === 3 ? "unverified" : "replaced" };
    const moved=file.path!==stamp.path;
    if (decision === 5) return { state: "unverified", file, moved };
    const doc=openEditor(app,file)?.getValue() ?? await app.vault.read(file);
    if (!current()) return {state:"replaced"};
    const offset=stamp.range?locateSelection(doc,stamp):0;
    if (offset===undefined) return {state:"rangeLost",moved,file};
    const text=stamp.range?doc.slice(offset,offset+stamp.range.length):doc;
    if (hashId(text)!==stamp.digest) return {state:"changed",file,moved};
    return {state:moved?"moved":"unchanged",file,text,offset,moved};
  } catch { return {state:"unverified"}; }
}

export function citations(answer: string): EvidenceMark[] {
  const cap = 128 * 6;
  words(cap); putText(answer);
  try {
    const count = kernel().citations(answer.length);
    const v = words(cap);
    return Array.from({ length: count }, (_, index) => {
      const i = index * 6;
      return {        token: answer.slice(v[i], v[i + 1]), index: v[i + 2] - 1, line: v[i + 3],
        quote: answer.slice(v[i + 4], v[i + 5]).trim()      };
    });
  } finally { eraseText(answer.length); }
}
export function verifyMark(mark: EvidenceMark, src?: SourceCheck): {state: CXKey; start?: number; end?: number} {
  if (!src) return {state:"unverified"};
  if (!src.file || src.text===undefined || src.offset===undefined) return {state:src.state};
  const n = src.text.length + mark.quote.length;
  putText(src.text, mark.quote);
  let at: number;
  try { at = kernel().verify_quote(src.text.length, mark.quote.length, mark.line) }
  finally { eraseText(n) }
  if (at < 0) return { state: at === -2 ? "noteOnly" : "unverified" };
  const start=src.offset+at;
  return {state:"located",start,end:start+mark.quote.length};
}

export function artifactPath(folder: string,title: string,protectedPaths:string[]): string {
  return checkedNotePath(folder,title,protectedPaths,code=>new CodexError(code));
}

export function artifactBody(title: string, text: string, when: string, paths: string[], thread?: string, folder = "", unlinkedSource?: string, appendTarget?: string) {
  if (!text.trim() || containsCredential(text) || redactExportText(text) !== text) throw new CodexError("sensitive");
  if (!paths.length || paths.some(p => !p || containsCredential(p) || redactExportText(p) !== p ||
    /(?:^|\/)\.\.(?:\/|$)/.test(p))) throw new CodexError("missingSource");
  const body = plan<string | null>("artifact", [title, text, when, paths, thread, folder, unlinkedSource, appendTarget]);
  if (body === null) throw new CodexError("badLink");
  return body;
}
