import { kernel, words, putText, eraseText } from "./pulseKernel";
import { App, Modal, Notice, TFile, FuzzySuggestModal, Menu, Plugin, requireApiVersion, setIcon, type Editor } from "obsidian";
import { cx, CXKey } from "./codexI18n";
import { CodexTasks, Task, Approval, actionId, errorKey, isFinal, stageInfo, type Draft, type PreparedInput } from "./codexTasks";
import { unsavedEdit, isPathProtected } from "./vaultRepairEngine";
import { artifactBody, chooseText, citations, inspectSource, openEditor, SensitiveInput, verifyMark,
  type SourceCheck, type TextSelection, type EvidenceMark } from "./codexEvidence";
import { compareLines, fileIdentity, fileKey, reviewLeaf } from "./localNotes";
import { button, LocalNotesPanel, SaveResultPanel, type GraphFeedback } from "./notePanels";
import { CodexError, hashId, type CodexMetrics } from "./codexRuntime";
import { resolveLang } from "./i18n";
import { containsCredential } from "./v24Guard";
import type { Delivery, GrokBridge } from "./grokBridge";
import type { CodexJellyfishSignal } from "./codexJellyfish";

const presets = ["summary", "analyze", "todos", "conflicts", "combine", "custom"] as const;
type Preset = (typeof presets)[number];
type PanelState =
  | { type: "compose"; paths: string[]; files?: TFile[]; fileKeys?: string[]; reviewed?: Map<TFile, string>; fromGraph: boolean; parent?: Task; selection?: TextSelection; previous?: Task }
  | { type: "history"; origin?: NoteRef }
  | { type: "task"; task: Task };
type NoteRef = { file: TFile; key: string };
async function external(url: string) {
  // URLs are constructed from a constant, a checked official auth URL or a local thread UUID.
  await require("electron").shell.openExternal(url);
}
export function describeMetrics(m: CodexMetrics | undefined, language: string) {
  if (!m) return "";
  const parts: string[] = [];
  const add = (key: CXKey, n?: number, suffix = "") => {
    if (Number.isFinite(n)) parts.push(cx(language, key) + " " + n + suffix);
  };
  if (m.planTotal) add("metricPlan", m.planDone, "/" + m.planTotal);
  add("metricTools", m.tools, m.toolMs == null ? "" : " · " + m.toolMs + " ms");
  add("metricChildren", m.children);
  add("metricApprovals", m.approvals);
  add("metricRetries", m.retries);
  add("metricErrors", m.errors);
  add("metricDiff", m.changed, m.added == null ? "" : " (+" + m.added + " −" + m.removed + ")");
  add("metricInput", m.contextTokens, (m.contextWindow ? "/" + m.contextWindow : "") + " tokens");
  add("metricTotal", m.tokens, " tokens");
  return parts.join("  ·  ");
}

function formatTime(at: number) {
  return new Date(at).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}
class NotePicker extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private selected: string[],
    private pick: (file: TFile) => void
  ) {
    super(app);
  }
  getItems() {
    return this.app.vault.getMarkdownFiles().filter((f) => !this.selected.includes(f.path));
  }
  getItemText(f: TFile) {
    return f.path;
  }
  onChooseItem(f: TFile) {
    this.pick(f);
  }
}

function inboxCandidates(items: Task[], filter: CXKey): Task[] {
  const states = items.map(t => stageInfo(t.state));
  const v = words(items.length);
  for (let i = 0; i < items.length; i++) {
    const t = items[i], s = states[i];
    v[i] = +s.active | (+s.attention << 1) | (+!!t.error << 2) | (+!!t.unread << 3) | (+!!t.artifact << 4) |
      (+!!t.sources << 5) | (+(filter === t.state) << 6);
  }
  const code = ["all", "unread", "active", "attention", "saved", "changed"].indexOf(filter);
  const count = kernel().inbox(items.length, code < 0 ? 6 : code);
  return Array.from({ length: count }, (_, i) => items[v[i]]);
}

function threadGroups(items: Task[]): Task[][] {
  const ends = words(items.length);
  let units = 0;
  const ids = items.map((item, i) => {
    const id = item.threadId || item.id; units += id.length; ends[i] = units; return id;
  });
  putText(ids.join(""));
  try { kernel().inbox_groups(items.length); }
  finally { eraseText(units); }
  const indices = words(items.length), groups: Task[][] = [];
  for (let i = 0; i < items.length; i++)(groups[indices[i]] ??= []).push(items[i]);
  return groups;
}

class Decision extends Modal {
  private settled = false;
  constructor(
    private ui: CodexUI,
    readonly task: Task,
    private request: Approval
  ) {
    super(ui.plugin.app);
  }
  onOpen() {
    const a = this.request,
      s = this.ui.s;
    this.titleEl.setText("Codex · " + s("review"));
    this.contentEl.createEl("p", { text: a.reason || s("waiting") });
    if (a.command) this.contentEl.createEl("pre", { cls: "t1p-cx-answer", text: a.command });
    if (!a.canAllow) this.contentEl.createEl("p", { text: s("blocked") });
    const bar = this.contentEl.createDiv({ cls: "t1p-cx-actions" });
    const answer = (ok: boolean) => {
      this.settled = true;
      a.resolve(ok);
      this.close();
    };
    button(bar, s("cancel"), () => {
      this.ui.tasks.cancel(this.task);
      this.close();
    });
    button(bar, s("deny"), () => answer(false));
    if (a.canAllow) button(bar, s("once"), () => answer(true), "mod-cta");
  }
  onClose() {
    this.ui.decisions.delete(this);
    if (!this.settled) this.request.resolve(false);
  }
}

export class CodexUI {
  readonly tasks: CodexTasks;
  readonly decisions = new Set<Decision>();
  private panel?: TaskPanel;
  local?: LocalNotesPanel;
  saving?: SaveResultPanel;
  private lastEye?: string;
  private flashed?: WeakSet<Task>;
  private prefix: string;
  private status: HTMLElement;
  private notices = new Map<Task, { notice: Notice; timer: ReturnType<typeof setTimeout> }>();
  private notified = new WeakMap<Task, Task["state"]>();
  readonly s = (k: CXKey) => cx(this.language(), k);
  constructor(
    readonly plugin: Plugin & { grok?: GrokBridge },
    readonly language: () => string,
    private emit: (s: CodexJellyfishSignal) => void,
    readonly graph?: GraphFeedback & { accepted?(): void }
  ) {
    const app = plugin.app;
    const moved = new WeakMap<TFile, number>();
    const cwd = (app.vault.adapter as { getBasePath?: () => string }).getBasePath?.() || "";
    this.prefix = "bigbboy-agent-pulse-ui:codex:" + hashId(cwd || app.vault.getName()) + ":";
    this.tasks = new CodexTasks({
      cwd,
      readLocal: () => this.read("tasks") || [],
      writeLocal: (rows) => this.write("tasks", rows),
      saveAnswer: (t) => {
        if (t.answer && !containsCredential(t.answer))
          this.write("answer:" + t.id, { owner: t.owner, thread: t.threadId, turn: t.turnId, item: t.itemId, text: t.answer });
      },
      readAnswer: (t) => {
        const cached = this.read("answer:" + t.id);
        if (cached && kernel().cached_result(+(cached.owner === t.owner), +(cached.thread === t.threadId),
          +(cached.turn === t.turnId), +(cached.item === undefined || cached.item === t.itemId),
          +(typeof cached.text === "string"))) return cached.text;
      },
      preferred: () => this.read("path") || undefined,
      changed: (t) => this.changed(t),
      expired: () => {
        for (const task of this.notices.keys()) this.hideNotice(task);
        this.saving?.close();
        this.panel?.expired();
      },
      activity: (t) => this.activity(t),
      metrics: (t) => this.panel?.refreshMetrics(t),
      io: (t, paths, write) => {
        const guards = this.graph?.protectedPaths() || [];
        const blocked = paths.some(p => isPathProtected(p, guards));
        this.emit({
          observerName: "Codex", taskId: t.id, threadId: t.threadId,
          state: blocked ? "error" : write ? "writing" : "reading", protectedHit: blocked,
          label: this.s(blocked ? "blocked" : write ? "saved" : "reading"), contextLoad: t.metrics?.contextLoad,
          targets: paths.map(query => ({query, mode:isPathProtected(query,guards) ? "error" : write ? "write" : "read"})),
          ttlMs: 7000, isTest: false,
        });
      },
      identityError: (reason) => {
        if (!this.panel) new Notice(this.s(reason));
      },
      approve: (t, a) => {
        const p = new Decision(this, t, a);
        this.decisions.add(p);
        p.open();
      },
      language: () => resolveLang(this.language()),
      openExternal: external,
      resolveNote: (path) => this.resolve(path),
      fileKey: (file) => fileKey(app,file),
      snapshot: (file) => {
        const editor = openEditor(app,file);
        const { key, version } = fileIdentity(app, file);
        const textVersion = editor ? "editor/" + hashId(editor.getValue()) : "disk/" + version;
        return {key, version: (moved.get(file) || 0) + "/" + textVersion};
      },
      readNote: async (path, f) => {
        if (this.resolve(path) !== f) throw new CodexError("sourceChanged");
        if (!cwd || !(f instanceof TFile) || f.extension.toLowerCase() !== "md" || f.path !== path)
          throw new CodexError("invalid");
        if (f.stat.size > 512 * 1024) throw new CodexError("large");
        const revision = moved.get(f);
        const body = openEditor(app,f)?.getValue() ?? await app.vault.read(f).catch(() => { throw new CodexError("invalid"); });
        if (revision !== moved.get(f) || this.resolve(path) !== f) throw new CodexError("sourceChanged");
        return body;
      },
    });
    this.status = plugin.addStatusBarItem();
    this.status.addClass("t1p-cx-status");
    this.status.hide();
    this.status.setAttribute("role", "button");
    this.status.tabIndex = 0;
    plugin.registerDomEvent(this.status, "click", () => this.history());
    plugin.registerDomEvent(this.status, "keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") this.history();
    });
    plugin.addCommand({ id: "codex-task-history", name: this.s("history"), callback: () => this.history() });
    const choose = (editor: Editor, ctx: {file:TFile|null}) => {
      const f=ctx.file;
      if(!f || this.resolve(f.path)!==f)return;
      return chooseText(editor,f,()=>ctx.file);
    };
    plugin.addCommand({
      id: "codex-send-selection", name: this.s("sendSelection"),
      editorCheckCallback: (checking,editor,ctx)=>{
        const selected=choose(editor,ctx);
        if(!selected)return false;
        if(!checking)this.compose([selected.file],false,selected);
        return true;
      },
    });
    plugin.registerEvent(app.workspace.on("editor-menu",(menu,editor,ctx)=>{
      const range=choose(editor,ctx);
      if(range)menu.addItem(i=>i.setTitle(this.s("sendSelection")).setIcon("text-select")
        .onClick(()=>this.compose([range.file],false,range)));
    }));
    for (const mode of ["route","compare"] as const) plugin.addCommand({
      id:"notes-"+mode, name:this.s(mode),callback:()=>this.pair(mode,[]),
    });
    plugin.addCommand({
      id: "codex-send-active",
      name: this.s("send"),
      checkCallback: (checking) => {
        const f = app.workspace.getActiveFile();
        if (!f || f.extension.toLowerCase() !== "md") return false;
        if (!checking) this.compose([f], false);
        return true;
      },
    });
    const add = (menu: Menu, files: TFile[]) => {
      if (!files.length) return;
      menu.addItem((i) =>
        i
          .setTitle(this.s("send"))
          .setIcon("send")
          .onClick(() => this.compose(files, false))
      );
      if (files.length === 1)
        menu.addItem((i) =>
          i
            .setTitle(this.s("history"))
            .setIcon("messages-square")
            .onClick(() => this.history(files[0]))
        );
      if(files.length<=2)for (const mode of ["route","compare"] as const) {
        menu.addItem(i=>i.setTitle(this.s(mode)).setIcon(mode==="route"?"route":"columns-2")
          .onClick(()=>this.pair(mode,files)));
      }
    };
    plugin.registerEvent(
      app.workspace.on("file-menu", (menu, file) => {
        if (file instanceof TFile && file.extension.toLowerCase() === "md") add(menu, [file]);
      })
    );
    plugin.registerEvent(
      app.workspace.on("files-menu", (menu, files) => {
        add(
          menu,
          files.filter((f): f is TFile => f instanceof TFile && f.extension.toLowerCase() === "md")
        );
      })
    );
    plugin.registerEvent(app.vault.on("modify", file => {
      if (file instanceof TFile) this.local?.changed(file);
    }));
    plugin.registerEvent(app.vault.on("rename", (file, old) => {
      if (file instanceof TFile) this.local?.changed(file);
      if (file instanceof TFile) moved.set(file, (moved.get(file) || 0) + 1);
      this.tasks.rename(old, file.path);
      this.panel?.sourcesChanged();
    }));
    plugin.registerEvent(app.vault.on("delete", file => {
      if (file instanceof TFile) this.local?.changed(file);
      if (file instanceof TFile) moved.set(file, (moved.get(file) || 0) + 1);
      this.panel?.sourcesChanged();
    }));
  }
  private read(k: string) {
    const key = this.prefix + k;
    try {
      if (requireApiVersion("1.8.7") && typeof this.plugin.app.loadLocalStorage === "function") return this.plugin.app.loadLocalStorage(key);
      return JSON.parse(window.localStorage.getItem(key) || "null");
    } catch {
      return null;
    }
  }
  private write(k: string, value: unknown) {
    const key = this.prefix + k;
    if (requireApiVersion("1.8.7") && typeof this.plugin.app.saveLocalStorage === "function") this.plugin.app.saveLocalStorage(key, value);
    else window.localStorage.setItem(key, JSON.stringify(value));
  }
  selectRuntime(path: string) {
    this.write("path", path);
  }
  private present(state: PanelState) {
    if (this.panel) {
      this.panel.navigate(state);
      return;
    }
    this.panel = new TaskPanel(this, state);
    this.panel.open();
  }
  panelClosed(p: TaskPanel) {
    if (this.panel === p) this.panel = undefined;
  }
  resolve(path: string) {
    const f = this.plugin.app.vault.getAbstractFileByPath(path);
    return f instanceof TFile && f.path === path && f.extension.toLowerCase() === "md" ? f : null;
  }
  compose(input: (string | TFile)[], fromGraph: boolean, selection?: TextSelection, previous?: Task, reviewed?: Map<TFile, string>) {
    const files: TFile[] = [];
    for (const item of input) {
      const file = typeof item === "string" ? this.resolve(item) : item;
      if (!file || this.resolve(file.path) !== file) {
        new Notice(this.s("sourceChanged"));
        return;
      }
      if (!files.includes(file)) files.push(file);
      if(files.length>64){new Notice(this.s("tooMany"));return;}
    }
    if (!files.length) {
      new Notice(this.s("invalid"));
      return;
    }
    if(selection && (files.length!==1 || files[0]!==selection.file || !selection.text.trim())){
      new Notice(this.s("rangeLost"));return;
    }
    let fileKeys:string[];
    try {fileKeys=files.map(f=>fileKey(this.plugin.app,f));}
    catch {new Notice(this.s("sourceChanged"));return;}
    if(previous && fileKeys.some((k,i)=>k!==previous.sources?.[i]?.key)){new Notice(this.s("sourceChanged"));return;}
    this.present({ type: "compose", paths: files.map(f => f.path), files, fileKeys, fromGraph, selection, previous, reviewed });
  }
  pair(mode: "route" | "compare", input: TFile[]) {
    const files=[...new Set(input)];
    if(files.length<2) {
      new NotePicker(this.plugin.app,files.map(f=>f.path),f=>this.pair(mode,[...files,f])).open();
      return;
    }
    if(files.length!==2||files.some(f=>this.resolve(f.path)!==f)){new Notice(this.s("invalid"));return;}
    this.local?.close();
    this.local=new LocalNotesPanel(this,files,mode);
    this.local.open();
  }
  written(t:Task, target:string) {
    if (this.tasks.current?.key === t.owner) {
      this.emit({
        observerName: "Codex", taskId: "artifact:" + t.id, threadId: t.threadId, state: "writing",
        label: this.s("saved"), targets: [{query: target, mode: "write"}], ttlMs: 3200, isTest: false,
      });
    }
  }
  saved(t:Task) {
    // SaveResultPanel calls this only after vault.create has succeeded.
    if (t.artifact) this.written(t,t.artifact.path);
    // The save form sits above the result dialog. Expose an already-visible
    // graph for the birth effect without forcing the user into a graph view.
    if (this.panel?.showing(t) && t.artifact &&
        ["graph","localgraph"].some(type=>this.plugin.app.workspace.getLeavesOfType?.(type)
          .some(leaf=>leaf.view.containerEl.offsetWidth && leaf.view.containerEl.offsetHeight))) {
      this.panel.close();
      return;
    }
    this.panel?.update(t);
  }
  seen(t:Task) {
    if (!t.unread) return;
    this.tasks.markViewed(t);
    this.hideNotice(t);
    this.refreshStatus(t);
  }
  source(t:Task,index:number):Promise<SourceCheck>{
    if(!this.tasks.verified||t.owner!==this.tasks.current?.key) return Promise.resolve({state:"unverified"});
    return inspectSource(this.plugin.app,this.resolve(t.paths[index]),t.sources?.[index]);
  }
  history(note?: string | TFile) {
    if (note === undefined) { this.present({ type: "history" }); return; }
    const file = typeof note === "string" ? this.resolve(note) : note;
    if (!file || this.resolve(file.path) !== file) { new Notice(this.s("sourceChanged")); return; }
    let key: string;
    try { key = fileKey(this.plugin.app, file) } catch { new Notice(this.s("sourceChanged")); return; }
    this.present({ type: "history", origin: { file, key } });
  }
  stillSelected(origin: NoteRef) {
    try { return this.resolve(origin.file.path) === origin.file && fileKey(this.plugin.app, origin.file) === origin.key }
    catch { return false }
  }
  private hideNotice(task: Task) {
    const item = this.notices.get(task);
    if (!item) return;
    clearTimeout(item.timer);
    item.notice.hide();
    this.notices.delete(task);
  }
  private notify(task: Task) {
    if (this.notified.get(task) === task.state) return;
    this.notified.set(task, task.state);
    this.hideNotice(task);
    if ((!isFinal(task.state) && task.state !== "unknown" && task.state !== "waiting") ||
        this.panel?.showing(task)) return;
    const notice = new Notice(
      "Codex · " + this.s(task.state) + " · " + task.paths.map((p) => p.split("/").pop()).join(", "),
      6000
    );
    this.notices.set(task, { notice, timer: setTimeout(() => this.notices.delete(task), 6000) });
    notice.noticeEl.addEventListener("click", () => {
      if (this.tasks.list().includes(task)) this.present({ type: "task", task });
    }, { once: true });
  }
  private changed(task?: Task) {
    const owner = this.tasks.current?.key;
    if(!owner)this.saving?.close();
    for (const d of this.decisions) if (d.task.state !== "waiting" || d.task.owner !== owner) d.close();
    for (const t of this.notices.keys()) if (t.owner !== owner) this.hideNotice(t);
    if (task && task.owner !== owner) return;
    // This edge is emitted once by frame_action. History recovery, cache refresh,
    // streaming progress and activity heartbeats must never replay the flash.
    if (task?.state === "accepted" && task.timeline.at(-1)?.event === "turn/started" && !this.flashed?.has(task)) {
      (this.flashed ??= new WeakSet()).add(task);
      this.graph?.accepted?.();
    }
    this.panel?.update(task);
    if (task) this.notify(task);
    this.refreshStatus(task);
  }
  private refreshStatus(task?: Task) {
    const rows = this.tasks.list();
    const active = rows.filter(t => stageInfo(t.state).live);
    const unread = rows.filter(t => t.unread);
    const show = active.find(t => t.state === "waiting") || active[0] || task || unread[0];
    if (!show) {
      this.status.hide();
      this.lastEye = undefined;
      return;
    }
    this.status.setText("Codex · " + this.s(show.state) + (active.length > 1 ? " (" + active.length + ")" : "") +
      (unread.length ? " · " + this.s("unread")+" "+unread.length : ""));
    this.status.setAttribute("aria-label", this.s("history"));
    this.status.show();
    const key = show.id + "-" + show.state;
    if (this.lastEye === key) return;
    this.lastEye = key;
    this.signal(show);
  }
  private activity(task: Task) {
    if (this.lastEye === task.id + "-" + task.state && task.owner === this.tasks.current?.key)
      this.signal(task, true);
  }
  private signal(show: Task, activityOnly = false) {
    const profile = stageInfo(show.state), state = profile.signal;
    const reading = state === "reading" && !show.parent && show.timeline.at(-1)?.event === "vault/read";
    this.emit({
      state,
      observerName: "Codex",
      contextLoad: show.metrics?.contextLoad,
      activityOnly,
      taskId: show.id,
      threadId: show.threadId,
      terminal: profile.terminal,
      label: this.s(show.state),
      targets: (profile.targets ? show.paths : []).map(query => ({
        query,
        mode: state === "error" ? "error" : reading ? "read" : "amber",
        dashed: !reading,
      })),
      alertReason: show.error ? this.s(show.error) : state === "waiting" ? this.s(show.state) : undefined,
      ttlMs: profile.ttl,
      isTest: false,
    });
  }
  close() {
    this.local?.close();
    this.saving?.close();
    this.panel?.close();
    for (const d of this.decisions) d.close();
    for (const task of this.notices.keys()) this.hideNotice(task);
    this.tasks.shutdown();
  }
}

type ReviewPair = [Task | Delivery, Task];
const sentAt = (r: Task | Delivery) => "bot" in r ? r.sent : r.created;
const resultText = (r: Task | Delivery) => "bot" in r ? r.result : r.answer;
const ordered = (pair: ReviewPair) => pair.slice().sort((a,b) => sentAt(a) - sentAt(b));

// Bind a short-lived confirmation to the exact task pair, destination,
// account and reviewed text. The only write is a single vault transaction.
export async function previewOrderedAppend(ui: CodexUI, pair: ReviewPair, target: string, visible: () => boolean) {
  const app = ui.plugin.app, tasks = ui.tasks, file = ui.resolve(target);
  if (!file || !pair[0].id || pair[0].id === pair[1].id || typeof app.vault.process !== "function")
    throw new CodexError("missingSource");
  await tasks.access(pair[1]);
  const guards = () => {
    if (!visible() || !tasks.verified || pair.some(t => "bot" in t
      ? !ui.plugin.grok?.isVerified(t)
      : t.owner !== tasks.current?.key || !tasks.list().includes(t)))
      throw new CodexError("account");
    if (isPathProtected(target, ui.graph?.protectedPaths() || [])) throw new CodexError("blocked");
    if (file.path !== target || ui.resolve(target) !== file) throw new CodexError("sourceChanged");
  };
  guards();
  const key = fileKey(app, file);
  const before = await app.vault.read(file);
  const build = (current: string) => {
    guards();
    if (current !== before || fileKey(app, file) !== key || unsavedEdit(app, file, current))
      throw new CodexError("sourceChanged");
    return ordered(pair).map((t,i) => {
      const text = resultText(t), bot = "bot" in t;
      if (!(bot ? t.status === "done" : t.state === "completed") || !text || !t.sources?.length || !/^[a-f0-9-]{36}$/i.test(t.id))
        throw new CodexError("expired");
      const marker = "<!-- bbp-result:" + t.id + " -->";
      if (current.includes(marker)) throw new CodexError("alreadyAdded");
      if (t.paths.length !== t.sources.length || !t.paths.includes(target)) throw new CodexError("missingSource");
      for (const [n, path] of t.paths.entries()) {
        const source = ui.resolve(path);
        if (!source || fileKey(app, source) !== t.sources[n]?.key) throw new CodexError("sourceChanged");
        if (source === file || path.includes("#")) continue;
        const link = app.metadataCache?.getFirstLinkpathDest?.(path, target);
        if (link && link !== source) throw new CodexError("badLink");
      }
      const folder = target.slice(0, Math.max(0, target.lastIndexOf("/")));
      return marker + "\n" + artifactBody((bot ? "Grok Bot · " : "Codex · ") + (i+1), text, new Date(sentAt(t)).toISOString(),
        t.paths, bot ? undefined : t.threadId, folder, ui.s("unlinkedSource"), target);
    }).join("\n");
  };
  const body = build(before);
  let submitted = false;
  return {body, async confirm() {
    if (submitted) throw new CodexError("alreadyAdded");
    submitted = true;
    await tasks.access(pair[1]);
    guards();
    await app.vault.process(file, current => {
      if (build(current) !== body) throw new CodexError("previewChanged");
      const suffix = "\n\n" + body;
      return current + (current.includes("\r\n") ? suffix.replace(/\r?\n/g,"\r\n") : suffix);
    });
  }};
}

class TaskPanel extends Modal {
  private openNow = false;
  private checking = false;
  private problem?: CXKey;
  private id = actionId();
  private preset: Preset = "summary";
  private question = "";
  private busy = false;
  private renderedOwner?: string;
  private previewHash?: string;
  private historyOrigin?: NoteRef;
  private filter: CXKey = "all";
  private search = "";
  private paint = 0;
  private probe = 0;
  constructor(
    private ui: CodexUI,
    private page: PanelState
  ) {
    super(ui.plugin.app);
    if (page.type === "history") this.historyOrigin = page.origin;
    if (page.type === "compose" && page.previous) {
      this.question = page.previous.instruction || "";
      this.preset = "custom";
      return;
    }
    this.preset = page.type === "compose" && page.paths.length > 1 ? "combine" : "summary";
  }
  onOpen() {
    this.openNow = true;
    this.modalEl.addClass("t1p-cx-modal");
    this.contentEl.addClass("t1p-cx");
    void this.connect();
  }
  onClose() {
    this.openNow = false;
    this.paint++;
    this.probe++;
    this.contentEl.empty();
    this.ui.panelClosed(this);
  }
  showing(t: Task) {
    return this.openNow && this.page.type === "task" && this.page.task === t;
  }
  expired() {
    if (!this.openNow || this.checking) return;
    if(this.page.type==="compose"&&!this.page.previous&&!this.page.parent){
      const status=this.contentEl.querySelector(".t1p-cx-info");
      if(status)status.setText(this.ui.s("recheck"));
      return;
    }
    this.problem = "released";
    this.render();
  }
  sourcesChanged() {
    const p = this.page;
    if (this.openNow && p.type === "history" && p.origin) { this.render(); return; }
    if (!this.openNow || p.type !== "compose" || !p.files) return;
    if (p.files.some((file,i) => file.path !== p.paths[i] || this.ui.resolve(file.path) !== file)) this.render();
  }
  navigate(next: PanelState) {
    this.page = next;
    this.previewHash = undefined;
    if (next.type === "history") this.historyOrigin = next.origin;
    this.id = actionId();
    this.question = "";
    this.busy = false;
    this.preset =
      next.type === "compose" && (next.parent || next.paths.length > 1)
        ? next.parent
          ? "custom"
          : "combine"
        : "summary";
    if (next.type === "compose" && next.previous) {
      this.preset = "custom";
      this.question = next.previous.instruction || "";
    }
    if (!this.ui.tasks.current || next.type === "history" || (next.type === "compose" && (next.parent || next.previous)) ||
        (next.type === "task" && (isFinal(next.task.state) || next.task.state === "unknown"))) void this.connect();
    else this.render();
  }
  private async connect(refresh = false) {
    const n = ++this.probe;
    this.checking = true;
    this.problem = undefined;
    this.render();
    try {
      const user = await this.ui.tasks.check(refresh, this.page.type !== "compose" || !!this.page.parent);
      if (n !== this.probe || !this.openNow) return;
      this.renderedOwner = user.key;
      // Recover Interrupted views by reading history only, without resubmitting.
      for (const t of this.ui.tasks
        .list()
        .filter((t) => t.state === "unknown" && t.threadId)
        .slice(0, 3)) {
        void this.ui.tasks.refresh(t).catch(() => {});
      }
    } catch (e) {
      if (n === this.probe) this.problem = errorKey(e);
    } finally {
      if (n === this.probe) {
        const current = this.contentEl.querySelector("textarea");
        const caret =
          current && current === this.contentEl.ownerDocument.activeElement
            ? [current.selectionStart, current.selectionEnd]
            : undefined;
        this.checking = false;
        this.render();
        if (caret) {
          const field = this.contentEl.querySelector("textarea");
          field?.focus();
          field?.setSelectionRange(caret[0], caret[1]);
        }
      }
    }
  }
  update(t?: Task) {
    if (!this.openNow || this.checking) return;
    if (!t || this.ui.tasks.current?.key !== this.renderedOwner) {
      const owner = this.ui.tasks.current?.key;
      if (this.renderedOwner && this.renderedOwner !== owner) {
        this.problem = "account";
        this.question = "";
      } else {
        this.problem = owner ? undefined : "signIn";
        this.renderedOwner = owner;
      }
      this.render();
      return;
    }
    if (this.page.type === "history" || (this.page.type === "task" && t === this.page.task)) this.render();
  }
  private copy(text: string) {
    navigator.clipboard.writeText(text).then(
      () => new Notice(this.ui.s("copied")),
      () => new Notice(this.ui.s("copyFail"))
    );
  }
  private render() {
    if (!this.openNow) return;
    this.paint++;
    const root = this.contentEl,
      page = this.page,
      s = this.ui.s;
    this.metricsLine = undefined;
    root.empty();
    this.titleEl.setText(page.type === "compose" ? s(page.parent ? "continue" : "send") : s("history"));
    if (this.checking) {
      root.createDiv({ cls: "t1p-cx-info", text: s("connecting"), attr: { role: "status" } });
      if (page.type === "compose" && !page.parent && !page.previous && !this.renderedOwner) this.compose(page, false);
      return;
    }
    const account = this.ui.tasks.current;
    const simpleDraft=page.type==="compose" && !page.parent && !page.previous;
    const err = this.problem || (!account ? "signIn" : account.key !== this.renderedOwner ? "account" :
      !this.ui.tasks.verified && !simpleDraft ? "released" : undefined);
    const top = root.createDiv({ cls: "t1p-cx-info", attr: { role: "status" } });
    top.toggleClass("is-problem", !!err);
    top.createSpan({ cls: "t1p-cx-dot" });
    top.createSpan({
      text: err
        ? s(err)
        : !this.ui.tasks.verified ? s("recheck") : s("ready") + " · ChatGPT " + account!.plan.replace(/^./, (letter) => letter.toUpperCase()),
    });
    if (err) {
      const row = root.createDiv({ cls: "t1p-cx-actions" });
      if (err === "signIn")
        button(
          row,
          s("login"),
          () => {
            void this.ui.tasks.signIn().catch((e) => new Notice(s(errorKey(e))));
          },
          "mod-cta"
        );
      if (err === "incompatible" || err === "missing" || err === "discoveryFailed") {
        button(
          row,
          s("install"),
          () => window.open("https://developers.openai.com/codex/app/windows/", "_blank"),
          "mod-cta"
        );
        button(row, s("manual"), () => {
          const input = root.createEl("input", {
            type: "text",
            cls: "t1p-cx-path",
            attr: { "aria-label": s("manual"), placeholder: "codex.exe" },
          });
          input.focus();
          button(root, s("retry"), () => {
            this.ui.selectRuntime(input.value.trim());
            void this.connect(true);
          });
        });
      }
      button(row, s("retry"), () => void this.connect(true));
      if (page.type === "compose" && !page.parent && !page.previous && err !== "account") this.compose(page, false);
      return;
    }
    if (page.type === "compose") {
      if ((page.parent || page.previous) && (page.parent || page.previous)?.owner !== account?.key) {
        root.createDiv({ text: s("account") });
        return;
      }
      if (account?.allowed !== true)
        root.createDiv({
          cls: "t1p-cx-info is-problem",
          text: s(account?.allowed === false ? "quota" : "unavailable"),
        });
      this.compose(page, account?.allowed === true);
      return;
    }
    if (page.type === "history") {
      this.inbox(page.origin);
      return;
    }
    if (!this.ui.tasks.list().includes(page.task)) {
      root.createDiv({ text: s("account") });
      return;
    }
    this.detail(page.task);
  }
  private compose(p: Extract<PanelState, { type: "compose" }>, canSend: boolean) {
    const root = this.contentEl,
      s = this.ui.s;
    if (p.files) p.paths = p.files.map(f => f.path);
    const changed = p.files?.some(f => this.ui.resolve(f.path) !== f);
    const overLimit = !p.parent && p.paths.length>64;
    if(overLimit)root.createDiv({cls:"t1p-cx-info is-problem",text:s("tooMany")+" · "+p.paths.length});
    if (changed) root.createDiv({ cls: "t1p-cx-info is-problem", text: s("sourceChanged") });
    const selection = root.createDiv({ cls: "t1p-cx-files" });
    for (const [index, path] of p.paths.entries()) {
      const chip = selection.createDiv({ cls: "t1p-cx-file" });
      setIcon(chip.createSpan(), "file-text");
      chip.createSpan({ text: containsCredential(path) ? s("sensitive") : path });
      if(p.selection)chip.createSpan({cls:"t1p-cx-meta",text:s("selection")});
      if (!p.parent && (p.paths.length > 1 || changed)) {
        const remove = button(
          chip,
          "×",
          () => {
            if (p.files) p.reviewed?.delete(p.files[index]);
            p.files?.splice(index, 1);
            p.fileKeys?.splice(index, 1);
            p.paths.splice(index, 1);
            if (p.paths.length === 1 && this.preset === "combine") this.preset = "summary";
            this.render();
          },
          "clickable-icon"
        );
        remove.setAttribute("aria-label", s("remove") + " " + path);
      }
    }
    if (!p.parent && !p.selection) {
      button(
        selection,
        s("add"),
        () => {
          const picker = new NotePicker(this.app, p.paths, (file) => {
            if (this.openNow && this.page === p && this.ui.resolve(file.path) === file && !p.paths.includes(file.path)) {
              try {p.fileKeys?.push(fileKey(this.app,file));}
              catch {new Notice(s("sourceChanged"));return;}
              p.files?.push(file);
              p.paths.push(file.path);
              if (this.preset === "summary") this.preset = "combine";
              this.render();
            }
          });
          picker.open();
        },
        "t1p-cx-add"
      );
    }
    if (!p.parent) {
      const group = root.createDiv({ cls: "t1p-cx-presets", attr: { role: "group", "aria-label": s("custom") } });
      for (const key of presets) {
        if (key === "combine" && p.paths.length === 1) continue;
        const b = button(group, s(key), () => {
          this.preset = key;
          this.render();
          if (key === "custom") root.querySelector("textarea")?.focus();
        });
        b.setAttribute("aria-pressed", String(this.preset === key));
      }
    }
    const question = root.createEl("textarea", {
      cls: "t1p-cx-question",
      attr: { placeholder: s("hint"), "aria-label": s("custom"), rows: "3", maxlength: "16000" },
    });
    question.value = this.question;
    const request = () => {
      const ask =
        (p.parent || this.preset === "custom" ? "" : s(this.preset)) +
        (this.question.trim() ? "\n" + this.question.trim() : "");
      return ask.trim();
    };
    root.createEl("p", { cls: "t1p-cx-scope", text: s(p.parent ? "followScope" : p.selection ? "selectionScope" : "scope") });
    if(p.previous)root.createDiv({cls:"t1p-cx-info",text:s("newAnalysis")});
    const draft = (): Draft => ({
      id: this.id, owner:this.renderedOwner || "", request:request(), instruction:request(),
      paths:[...p.paths], files:p.files?.slice(), fileKeys:p.fileKeys?.slice(), reviewed:p.reviewed, selection:p.selection,
      origin:p.parent?"continue":p.previous?"reanalyze":p.selection?"selection":p.fromGraph?"graph":"menu",
      parent:p.parent,previous:p.previous,preview:this.previewHash,
    });
    const preview=root.createDiv({cls:"t1p-cx-preview"});
    const generation=this.paint;
    const drawPreview=(input:PreparedInput, warning=false)=>{
      this.previewHash=input.signature;
      preview.empty();
      if(warning)preview.createDiv({cls:"t1p-cx-info is-problem",text:s("previewChanged")});
      preview.createDiv({cls:"t1p-cx-meta",text:"Codex · "+(p.selection?s("selection"):p.parent?s("continue"):s("full"))+
        " · "+s("source")+" "+input.notes.length+" · "+input.wireBytes+" "+s("bytes")});
      preview.createEl("pre",{cls:"t1p-input-request",text:input.request});
      for(const n of input.notes){
        preview.createDiv({cls:"t1p-cx-meta",text:n.id+" · "+n.title+" · "+s(n.scope==="note"?"full":"selection")});
        preview.createEl("pre",{cls:"t1p-input-text",text:n.text});
      }
    };
    const errorText=(err:unknown)=>err instanceof SensitiveInput?
      s(err.key)+" · "+(err.note?"S"+err.note+" · ":"")+s(err.field==="text"?"bodyLabel":err.field==="title"?"titleLabel":"requestLabel")
      :s(errorKey(err));
    const actions = root.createDiv({ cls: "t1p-cx-actions" });
    const check=button(actions,s("preview"),async()=>{
      if(preview.querySelector("pre")){preview.empty();return;}
      check.disabled=true;
      const d=draft();
      try{
        const input=await this.ui.tasks.prepare(d);
        if(this.paint===generation && request()===d.request)drawPreview(input);
      }catch(e){new Notice(errorText(e))}
      finally{check.disabled=false;}
    },"t1p-preview-toggle");
    if (!p.parent)
      button(actions, s("copyRequest"), () =>
        this.copy(request() + "\n" + p.paths.map((x) => "- [[" + x + "]]").join("\n"))
      );
    const send = button(
      actions,
      s("submit"),
      async () => {
        if (send.disabled || this.busy || this.page !== p || this.paint!==generation || !this.openNow) return;
        this.busy = true;
        send.disabled = true;
        try {
          const d=draft();
          if(this.previewHash){
            const updated=await this.ui.tasks.prepare(d);
            if(this.paint!==generation||!this.openNow||request()!==d.request){this.busy=false;sync();return;}
            if(updated.signature!==this.previewHash){
              this.busy=false;drawPreview(updated,true);sync();return;
            }
          }
          const t = this.ui.tasks.start(d);
          this.navigate({ type: "task", task: t });
        } catch (e) {
          new Notice(errorText(e));
          this.busy = false;
          sync();
        }
      },
      "mod-cta t1p-cx-send"
    );
    const sync = () => {
      send.disabled = !canSend || overLimit || !!changed || !p.paths.length || this.busy || ((!!p.parent || this.preset === "custom") && !this.question.trim());
    };
    question.addEventListener("input", () => {
      this.question = question.value;
      preview.empty();
      sync();
    });
    question.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing) {
        e.preventDefault();
        send.click();
      }
    });
    sync();
  }
  private inbox(origin?: NoteRef) {
    const root=this.contentEl,s=this.ui.s;
    const choices: CXKey[]=["all","unread","active","attention","unknown","failed","changed","saved","completed","cancelled"];
    const path = origin?.file.path;
    if (origin && !this.ui.stillSelected(origin)) {
      root.createDiv({ cls: "t1p-cx-info is-problem", text: s("sourceChanged") });
      button(root, s("back"), () => this.ui.history()); return;
    }
    const items = this.ui.tasks.list().filter(t => !origin || t.paths.some((v, i) =>
      v === path && t.sources?.[i]?.key === origin.key));
    if(path)root.createDiv({cls:"t1p-cx-files",text:path});
    const tools=root.createDiv({cls:"t1p-inbox-tools"});
    const field=tools.createEl("input",{type:"search",attr:{placeholder:s("find"),"aria-label":s("find")}});
    field.value=this.search;
    const filters=tools.createEl("select",{attr:{"aria-label":s("history")}});
    for(const k of choices)filters.createEl("option",{value:k,text:s(k)});
    filters.value=this.filter;
    tools.createSpan({cls:"t1p-count",text:s("unread")+" "+items.filter(t=>t.unread).length});
    const list=root.createDiv({cls:"t1p-inbox-list"});
    const paint=this.paint;
    let sequence=0;
    const draw=async()=>{
      const ticket=++sequence;
      list.empty();
      const q=this.search.trim().toLowerCase(),filter=this.filter;
      const matches: Task[]=[];
      const active=()=>ticket===sequence&&paint===this.paint&&this.openNow&&this.ui.tasks.verified;
      if(filter==="changed")list.createDiv({cls:"t1p-cx-meta",text:"…"});
      let considered = 0;
      for (const t of inboxCandidates(items, filter)) {
        if (q && ++considered % 32 === 0) await new Promise<void>(done => window.setTimeout(done, 0));
        if(!active())return;
        if (q && ![...t.paths, t.instruction, t.artifact?.path, t.id, t.threadId].some(v => v?.toLowerCase().includes(q)) &&
          !this.ui.tasks.matchesAnswer(t, q)) continue;
        if(filter==="changed"){
          if(!t.sources)continue;
          let changed=false;
          for(let i=0;i<t.sources.length && active();i++){
            const check=await this.ui.source(t,i);
            if(check.moved||["changed","moved","missingSource","replaced","rangeLost"].includes(check.state)){changed=true;break;}
          }
          if(!changed)continue;
        }
        matches.push(t);
      }
      if(!active())return;
      list.empty();
      const groups = threadGroups(matches);
      if (!groups.length) list.createDiv({ cls: "t1p-cx-empty", text: s("empty") });
      for (const group of groups) {
        const wrap=list.createDiv({cls:"t1p-inbox-group"});
        for(const t of group){
          const row=button(wrap,"",()=>this.navigate({type:"task",task:t}),"t1p-cx-row"+(t.unread?" is-unread":""));
          row.createSpan({text:(t.unread?"● ":"")+(t.parent?"↳ ":"")+t.paths.join(" · ")});
          const mode=t.parent?s("continue"):t.previous?s("analyzeAgain"):t.sources?.some(x=>x.range)?s("selection"):s("full");
          row.createSpan({cls:"t1p-cx-meta",text:[s(t.state),mode,t.artifact?s("saved"):"",formatTime(t.created)].filter(Boolean).join(" · ")});
        }
      }
    };
    filters.addEventListener("change",()=>{this.filter=filters.value as CXKey;void draw()});
    field.addEventListener("input",()=>{this.search=field.value;void draw()});
    void draw();
    if (origin) button(root, s("send"), () => {
      if (!this.ui.stillSelected(origin)) { new Notice(s("sourceChanged")); return; }
      this.ui.compose([origin.file], false);
    });
  }

  private async showSource(t:Task,index:number,mark?:EvidenceMark) {
    const page=this.page;
    await this.ui.tasks.access(t);
    const src=await this.ui.source(t,index);
    if(!this.openNow||page!==this.page||this.ui.tasks.current?.key!==t.owner||!this.ui.tasks.verified)return;
    const label=mark?verifyMark(mark,src):null;
    if(!src.file||!["unchanged","moved","changed","rangeLost"].includes(src.state)||label?.state==="unverified")
      throw new CodexError(label?.state||src.state);
    const f=src.file;
    if(this.ui.resolve(f.path)!==f)throw new CodexError("sourceChanged");
    this.close();
    this.ui.graph?.highlight([f.path]);
    const leaf=reviewLeaf(this.app);
    await leaf.openFile(f,{active:true,state:{mode:"source"}});
    const view=leaf.view as import("obsidian").MarkdownView;
    if (view.file!==f)throw new CodexError("sourceChanged");
    const editor=view.editor;
    const start=label?.start??(t.sources?.[index]?.range?src.offset:undefined);
    const end=label?.end??(start!==undefined&&src.text!==undefined?start+src.text.length:undefined);
    if(start!==undefined&&end!==undefined&&editor&&src.text!==undefined&&src.offset!==undefined){
      const doc=editor.getValue();
      if(doc.slice(src.offset,src.offset+src.text.length)!==src.text)throw new CodexError("changed");
      const from=editor.offsetToPos(start),to=editor.offsetToPos(end);
      editor.setSelection(from,to);
      editor.scrollIntoView({from,to},true);
    }
    if(label)new Notice(this.ui.s(label.state));
  }

  private async again(t:Task) {
    const page=this.page;
    await this.ui.tasks.access(t);
    const files:TFile[]=[];
    let selection:TextSelection|undefined;
    if(!t.sources?.length)throw new CodexError("legacy");
    for (let i=0;i<t.sources.length;i++) {
      const src=await this.ui.source(t,i);
      if(!src.file||!["unchanged","moved","changed"].includes(src.state))throw new CodexError(src.state);
      if(t.sources[i].range) {
        if(src.text===undefined||src.offset===undefined||t.sources.length!==1)throw new CodexError("rangeLost");
        selection={file:src.file,from:src.offset,text:src.text};
      }
      files.push(src.file);
    }
    if(this.openNow&&this.page===page&&this.ui.tasks.verified&&this.ui.tasks.current?.key===t.owner)
      this.ui.compose(files,false,selection,t);
  }

  private async saveOrOpen(t:Task){
    const page=this.page;
    await this.ui.tasks.access(t);
    if(!this.openNow || page!==this.page || this.ui.saving)return;
    if(t.artifact){
      const f=this.ui.resolve(t.artifact.path);
      if(!f||fileKey(this.app,f)!==t.artifact.key)throw new CodexError("savedMissing");
      this.close();
      await reviewLeaf(this.app).openFile(f,{active:true});
      return;
    }
    if(!t.answer||!t.sources?.length)throw new CodexError("legacy");
    const files=t.paths.map((p,i)=>{
      const f=this.ui.resolve(p);
      if(!f||fileKey(this.app,f)!==t.sources![i]?.key)throw new CodexError("missingSource");
      return f;
    });
    this.ui.saving=new SaveResultPanel(this.ui,t,files,t.answer);
    this.ui.saving.open();
  }

  private sourcesAndAnswer(t:Task) {
    const root=this.contentEl,s=this.ui.s,version=this.paint;
    const refs=t.answer?citations(t.answer):[];
    const list=root.createDiv({cls:"t1p-cx-files t1p-source-list"});
    const onError=(e:unknown)=>new Notice(s(errorKey(e)));
    const chips=t.paths.map((path,i)=>{
      if(!t.sources?.[i])return list.createSpan({text:path+" · "+s("legacy")});
      const chip=button(list,"S"+(i+1)+" · "+path,()=>void this.showSource(t,i).catch(onError),"t1p-source-chip");
      chip.disabled=true;
      return chip;
    });
    const marks=new Map<number,{el:HTMLButtonElement;ref:EvidenceMark}[]>();
    if(t.answer) {
      const pre=root.createEl("pre",{cls:"t1p-cx-answer"});
      if(!refs.length)pre.setText(t.answer);
      else {
        let pos=0;
        for(const ref of refs) {
          const start=t.answer.indexOf(ref.token,pos);
          if(start<0)continue;
          pre.appendText(t.answer.slice(pos,start));
          const b=button(pre,ref.token,()=>void this.showSource(t,ref.index,ref).catch(onError),"t1p-evidence-link");
          b.disabled=true;b.title=s("unverified");
          if(!marks.has(ref.index))marks.set(ref.index,[]);
          marks.get(ref.index)!.push({el:b,ref});
          pos=start+ref.token.length;
        }
        pre.appendText(t.answer.slice(pos));
      }
      if(!root.ownerDocument.hidden)this.ui.seen(t);
    }
    if (!t.sources?.length) return;
    void (async()=>{
      for(let i=0;i<chips.length;i++){
        if(!this.openNow||this.paint!==version||!this.ui.tasks.verified)break;
        const src=await this.ui.source(t,i);
        if(this.paint!==version||!this.openNow||!this.ui.tasks.verified||this.ui.tasks.current?.key!==t.owner)break;
        const chip=chips[i] as HTMLButtonElement;
        const label=["S"+(i+1),t.paths[i],s(t.sources![i].range?"selection":"full"),s(src.state)];
        if(src.moved&&src.state!=="moved")label.push(s("moved"));
        chip.setText(label.join(" · "));
        chip.disabled=!src.file||src.state==="unverified";
        chip.setAttribute("data-source-state",src.state);
        for(const {el,ref} of marks.get(i)||[]){
          const check=verifyMark(ref,src);
          el.title=s(check.state);
          el.setAttribute("aria-label",s(check.state)+" · "+ref.token);
          el.setAttribute("data-check",check.state);
          el.disabled=check.state!=="located"&&check.state!=="noteOnly";
        }
      }
    })().catch(onError);
  }
  private versions(t: Task, prior: Task | Delivery, shared: string[]) {
    const root = this.contentEl, s = this.ui.s, paint = this.paint;
    const visible = () => this.openNow && this.paint === paint && this.showing(t);
    const box = root.createDiv({cls:"t1p-cx-versions"});
    const title = s("versions") + ("bot" in prior ? " · Codex / Grok Bot · " + prior.name : " · Codex");
    const expand = button(box, title, () => {
      if (!visible() || !this.ui.tasks.verified || t.owner !== this.ui.tasks.current?.key) return;
      if ("bot" in prior) {
        if (!this.ui.plugin.grok?.isVerified(prior)) { new Notice(s("expired")); return; }
      } else this.ui.tasks.hydrate(prior);
      const pair: ReviewPair = [prior,t];
      const sorted = ordered(pair), first = resultText(sorted[0]), second = resultText(sorted[1]);
      if (!first || !second) { new Notice(s("expired")); return; }
      expand.disabled = true;
      const area = box.createDiv({cls:"t1p-note-pair"});
      for (const [i,rows] of compareLines(first, second).entries()) {
        const col = area.createDiv({cls:"t1p-note-side"});
        const which = sorted[i];
        if ("bot" in which) col.createEl("strong",{text:"Grok Bot · " + formatTime(which.sent)});
        else button(col, "Codex · " + s(i ? "latest" : "previous") + " · " + formatTime(which.created),
          () => this.navigate({type:"task",task:which}), "t1p-link-open");
        const diff = rows.filter(r => !r.shared);
        col.createDiv({cls:"t1p-cx-meta",text:s("distinct") + " " + diff.length});
        col.createEl("pre",{cls:"t1p-cx-answer",text:diff.map(r=>r.text).join("\n") || s("unchanged")});
      }
      const bar = box.createDiv({cls:"t1p-cx-actions"});
      const stage = box.createDiv({cls:"t1p-cx-files"});
      let revision = 0;
      for (const target of shared) {
        const ai = prior.paths.indexOf(target), bi = t.paths.indexOf(target);
        const same = prior.sources?.[ai]?.digest === t.sources?.[bi]?.digest;
        const label = target + " · " + s(same ? "unchanged" : "changed") + " · " + s("orderedAppend");
        button(bar,label,() => {
          const serial = ++revision;
          stage.empty();
          const active = () => visible() && revision === serial;
          void previewOrderedAppend(this.ui,pair,target,active).then(draft => {
            if (!active()) return;
            stage.createDiv({cls:"t1p-cx-meta",text:target + " · " + s("appendOnly")});
            const preview = stage.createEl("pre",{cls:"t1p-cx-answer",text:draft.body});
            const actions = stage.createDiv({cls:"t1p-cx-actions"});
            const cancel = button(actions,s("undoOrder"),() => { revision++; stage.empty(); });
            const commit = button(actions,s("confirmAppend"),() => {
              if (!active() || preview.textContent !== draft.body || commit.disabled) return;
              commit.disabled = cancel.disabled = true;
              void draft.confirm().then(() => {
                if (active()) this.render();
                this.ui.written(t, target);
                new Notice(s("saved")+" · "+target);
              }).catch(err => {
                if (active()) {
                  stage.empty();
                  new Notice(s(err instanceof CodexError ? err.key : "writeFailed"));
                }
              });
            },"mod-cta");
          }).catch(err => {if (active()) new Notice(s(errorKey(err)))});
        },"t1p-append-order");
      }
    },"t1p-version-compare");
  }
  private metricsLine?: HTMLElement;
  refreshMetrics(t: Task) {
    if (!this.openNow || !this.metricsLine || this.page.type !== "task" || this.page.task !== t ||
        !this.ui.tasks.verified || this.ui.tasks.current?.key !== t.owner) return;
    const summary = describeMetrics(t.metrics, this.ui.language());
    this.metricsLine.setText(summary);
    this.metricsLine.hidden = !summary;
  }
  private detail(t: Task) {
    this.ui.tasks.hydrate(t);
    const root = this.contentEl,
      s = this.ui.s;
    const line = root.createDiv({ cls: "t1p-cx-stage", attr: { role: "status", "data-state": t.state } });
    line.createEl("strong", { text: s(t.state) });
    line.createSpan({ cls: "t1p-cx-meta", text: formatTime(t.created) });
    this.metricsLine = root.createDiv({cls: "t1p-cx-meta t1p-cx-monitor"});
    this.refreshMetrics(t);
    if (t.error) root.createDiv({ cls: "t1p-cx-info is-problem", text: s(t.error) });
    if (t.problemField) root.createDiv({cls:"t1p-cx-info is-problem",text:
      (t.problemField.note?"S"+t.problemField.note+" · ":"")+s(t.problemField.field==="title"?"titleLabel":t.problemField.field==="text"?"bodyLabel":"requestLabel")});
    if (t.answer || isFinal(t.state)) this.sourcesAndAnswer(t);
    else root.createDiv({ cls:"t1p-cx-files",text:t.paths.join(" · ") });
    const ownerRows=this.ui.tasks.list();
    const earlier=t.previous||t.parent;
    const related=ownerRows.filter(r=>r.id===earlier||r.previous===t.id);
    if(related.length){
      const links=root.createDiv({cls:"t1p-cx-files"});
      for(const r of related)button(links,s(r.id===earlier?"previous":"latest")+" · "+formatTime(r.created),()=>this.navigate({type:"task",task:r}),"t1p-analysis-link");
    }
    if (t.state === "completed" && t.answer && t.sources?.length) {
      const common = (r: Task | Delivery) => t.paths.filter((p,i) => {
        const j = r.paths.indexOf(p);
        return j >= 0 && !!r.sources?.[j]?.key && r.sources[j].key === t.sources?.[i]?.key;
      });
      const earlier = ownerRows.filter(r => r !== t && r.state === "completed" && r.created <= t.created && r.sources?.length);
      const prior = earlier.find(r => r.id === t.previous && common(r).length) || earlier.find(r => common(r).length);
      if (prior) this.versions(t, prior, common(prior));
      const grok = this.ui.plugin.grok;
      const receipt = grok?.rows.find(r => r.status === "done" && r.result && r.sources?.length &&
        common(r).length && grok.isVerified(r));
      if (receipt) this.versions(t, receipt, common(receipt));
    }
    const progress = root.createEl("details", { cls: "t1p-cx-detail" });
    progress.createEl("summary", { text: "Codex · " + t.id.slice(0, 8) });
    for (const step of t.timeline) progress.createDiv({ text: formatTime(step.at) + "  " + s(step.state) });
    for (const id of [t.id, t.threadId, t.turnId, t.itemId]) if (id) progress.createEl("code", { text: id });
    const actions = root.createDiv({ cls: "t1p-cx-actions" });
    button(actions, s("back"), () => this.navigate({ type: "history", origin: this.historyOrigin }));
    if (!isFinal(t.state) && t.state !== "unknown") {
      button(actions, s("cancel"), () => this.ui.tasks.cancel(t)).disabled = t.state === "cancelling";
      button(actions, s("later"), () => this.close(), "mod-cta");
      return;
    }
    if(t.state==="completed" && t.sources?.length) {
      const problem=(e:unknown)=>new Notice(s(errorKey(e)));
      if(t.answer||t.artifact)button(actions,s(t.artifact?"openResult":"saveResult"),
        ()=>void this.saveOrOpen(t).catch(problem),"t1p-artifact-action");
      button(actions,s("analyzeAgain"),()=>void this.again(t).catch(problem),"t1p-reanalyze");
    }
    if (t.answer) button(actions, s("copy"), () => {
      const page = this.page;
      void this.ui.tasks.access(t).then(() => {
        if (this.openNow && this.page === page && this.ui.tasks.verified &&
            this.ui.tasks.current?.key === t.owner && t.answer) this.copy(t.answer);
      }).catch((e) => new Notice(s(errorKey(e))));
    });
    if (t.threadId && /^[a-z0-9-]+$/i.test(t.threadId)) {
      const open = button(actions, s("open"), () => {
        open.disabled = true;
        void this.ui.tasks
          .openThread(t)
          .catch((e) => new Notice(s(e instanceof CodexError ? e.key : "openFail")))
          .finally(() => {
            open.disabled = false;
          });
      });
      if (t.state === "unknown" || !t.answer) {
        const check = button(actions, s("refresh"), () => {
          check.disabled = true;
          void this.ui.tasks
            .refresh(t)
            .then(() => {
              if (!t.answer && !isFinal(t.state)) new Notice(s("unknown"));
              else if (!t.answer) new Notice(s(t.state === "ended" ? "noAnswer" : t.state === "unmatched" ? "unmatched" : "expired"));
            })
            .catch((e) => new Notice(s(errorKey(e))))
            .finally(() => {
              check.disabled = false;
            });
        });
      }
      if (t.state === "completed" || t.state === "ended")
        button(
          actions,
          s("continue"),
          () => this.navigate({ type: "compose", parent: t, fromGraph: false, paths: t.paths }),
          "mod-cta"
        );
    }
  }
}
