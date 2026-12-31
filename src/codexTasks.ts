import { textPrefix, kernel, words, plan, putText, eraseText } from "./pulseKernel";
import { randomUUID } from "crypto";
import type { TFile } from "obsidian";
import { containsCredential, redactExportText } from "./v24Guard";
import { SensitiveInput, sourceStamp, selectionReady, type SourceStamp, type TextSelection } from "./codexEvidence";
import {
  Account,
  type CodexMetrics, type CodexSnapshot, observe, quotaWindows, verifiedVaultPaths,
  account,
  Channel,
  CodexError,
  discover,
  Frame,
  hashId,
  Item,
  rpcError,
  ResponseTimeout,
  Runtime,
  Stdio,
  Turn,
} from "./codexRuntime";
import { cx, type CXKey } from "./codexI18n";

export type Stage =
  | "connecting"
  | "reading"
  | "submitted"
  | "accepted"
  | "running"
  | "tool"
  | "generating"
  | "waiting"
  | "cancelling"
  | "cancelled"
  | "completed"
  | "ended"
  | "unmatched"
  | "failed"
  | "unknown";
export type Origin = "graph" | "menu" | "continue" | "selection" | "reanalyze";
interface Milestone {
  state: Stage;
  at: number;
  event: string;
  itemId?: string;
}
export interface Task {
  id: string;
  owner: string;
  vault: string;
  origin: Origin;
  paths: string[];
  created: number;
  state: Stage;
  error?: CXKey;
  threadId?: string;
  turnId?: string;
  itemId?: string;
  parent?: string;
  previous?: string;
  sources?: SourceStamp[];
  unread?: boolean;
  artifact?: { path: string; key: string };
  instruction?: string;
  problemField?: { field: "title" | "text" | "request"; note: number };
  submission?: "preparing" | "sending" | "acknowledged";
  answer?: string;
  metrics?: CodexMetrics;
  timeline: Milestone[];
}
export interface Draft {
  id: string;
  owner: string;
  origin: Origin;
  paths: string[];
  files?: TFile[];
  fileKeys?: string[];
  // Ephemeral comparison evidence. Never saved to history or sent to Codex.
  reviewed?: ReadonlyMap<TFile, string>;
  selection?: TextSelection;
  preview?: string;
  previous?: Task;
  instruction?: string;
  request: string;
  parent?: Task;
}
export interface PreparedInput {
  request: string;
  notes: { id: string; title: string; scope: "note" | "selection"; text: string }[];
  sources: SourceStamp[];
  payload: string;
  tag: string;
  bytes: number;
  wireBytes: number;
  signature: string;
  valid: () => boolean;
}
export interface Approval {
  reason: string;
  command: string;
  canAllow: boolean;
  resolve: (allow: boolean) => void;
}
interface Live {
  task: Task;
  identityVersion: number;
  channel?: Channel;
  started: boolean;
  sending: boolean;
  messages: Map<string, Item>;
  approval?: Approval & { id: number | string };
  timer?: ReturnType<typeof setTimeout>;
  lastActivity?: number;
  lastVisual?: number;
  cancelBy?: number;
  checkedSilence?: boolean;
  cancel?: boolean;
  interruptSent?: boolean;
  pendingFrames?: Frame[];
  terminalProbes?: Set<string>;
  recoveryTimer?: ReturnType<typeof setTimeout>;
  recoveryStep?: number;
}
interface TaskHost {
  cwd: string;
  readLocal(): Task[];
  writeLocal(tasks: Task[]): void;
  saveAnswer?(task: Task): void;
  readAnswer?(task: Task): string | undefined;
  resolveNote?(p: string): TFile | null;
  fileKey?(file: TFile): string;
  snapshot?(file: TFile): {key: string; version: string};
  readNote(p: string, selected?: TFile): Promise<string>;
  expired?(): void;
  changed(task?: Task): void;
  activity?(task: Task): void;
  metrics?(task: Task): void;
  io?(task: Task, paths: string[], write: boolean): void;
  identityError?(reason: CXKey): void;
  approve(task: Task, approval: Approval): void;
  openExternal(url: string): void | Promise<void>;
  language(): string;
  preferred(): string | undefined;
}
type ThreadInfo = {
  thread: { id: string; status?: { type?: string }; turns?: Turn[] };
  modelProvider: string;
  sandbox: { type: string; networkAccess?: boolean };
  approvalPolicy: string;
};
type StageInfo = {
  terminal: boolean; live: boolean; active: boolean; attention: boolean; targets: boolean;
  signal: "cancelled" | "complete" | "error" | "waiting" | "reading" | "command" | "thinking"; ttl: number;
};
const profiles = new Map<Stage, StageInfo>();
export function stageInfo(stage: Stage): StageInfo {
  let result = profiles.get(stage);
  if (!result) {
    result = plan<StageInfo>("stage-info", stage || "unknown");
    profiles.set(stage, result);
  }
  return result;
}
export function isFinal(s: Stage) { return stageInfo(s).terminal; }
export function errorKey(e: unknown): CXKey {
  return e instanceof CodexError ? e.key : "failed";
}

// Unknown-phase compatibility is limited to an unambiguous last complete message.
export function finalAnswer(items: Item[]): Item | undefined {
  const codes = words(items.length);
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    codes[i] = item.type !== "agentMessage" ? (item.type === "reasoning" || item.type === "contextCompaction" ? 1 : 2) :
      !item.text?.trim() ? (item.phase === "final_answer" ? 6 : 3) :
        item.phase === "final_answer" ? 5 : item.phase ? 3 : 4;
  }
  const index = kernel().final_item(items.length);
  return index < 0 ? undefined : items[index];
}
const terminalStatus = (s: string) => kernel().terminal_status(+(s === "completed"), +(s === "interrupted"), +(s === "failed"));

export function matchTurn(turns: Turn[], task: Task): Turn | undefined {
  const mask = words(turns.length);
  const tag = task.turnId ? "" : plan<string>("request-tag", task.id);
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    mask[i] = task.turnId ? +(t.id === task.turnId) : +!!t.items?.some(m => m.type === "userMessage" &&
      m.content?.some(c => c.type === "text" && c.text?.startsWith(tag)));
  }
  const index = kernel().turn_index(turns.length, +!!task.turnId);
  return index < 0 ? undefined : turns[index];
}
export async function readTurn(c: Channel, t: Task): Promise<Turn | undefined> {
  if (!t.threadId) return;
  const threadId = t.threadId;
  try {
    let cursor: string | undefined, found: Turn | undefined;
    const cursors = new Set<string>();
    do {
      const page: { data: Turn[]; nextCursor?: string } = await c.request("thread/turns/list", {
        threadId,
        sortDirection: "desc",
        limit: 10,
        itemsView: "full",
        cursor,
      });
      for (const entry of page.data) {
        const turn = matchTurn([entry], t);
        if (!turn) continue;
        if (t.turnId) return turn;
        if (found && found.id !== turn.id) throw new CodexError("unknown");
        found = turn;
      }
      if (!page.nextCursor) break;
      if (cursors.has(page.nextCursor)) throw new CodexError("unknown");
      cursors.add(page.nextCursor);
      cursor = page.nextCursor;
    } while (cursor);
    return found;
  } catch (e) {
    if (!(e instanceof CodexError) || e.key !== "incompatible") throw e;
    const r = await c.request<ThreadInfo>("thread/read", { threadId, includeTurns: true });
    if (r.thread.id === threadId) return matchTurn(r.thread.turns || [], t);
  }
}

export interface Connector {
  (
    event: (frame: Frame) => void,
    lost: () => void,
    preferred?: string
  ): Promise<{ wire: Channel; runtime: Runtime }>;
}
async function connect(event: (frame: Frame) => void, lost: () => void, preferred?: string) {
  const runtimes = await discover(preferred);
  for (const runtime of runtimes) {
    let ready = false;
    const wire = new Stdio(runtime, event, () => {
      if (ready) lost();
    });
    try {
      await wire.initialize();
      ready = true;
      return { wire, runtime };
    } catch {
      wire.close();
    }
  }
  throw new CodexError("incompatible");
}

// A single channel per vault. Only active jobs have an in-memory stream or approval callback.
export class CodexTasks {
  private rows: Task[];
  private live = new Map<string, Live>();
  // A timed-out interrupt can still race with the final notification on the same wire.
  private late = new Map<string, Live>();
  private pendingConnection?: Promise<Channel>;
  private wire?: Channel;
  private retiring: Promise<void> = Promise.resolve();
  private closed = false;
  private idle?: ReturnType<typeof setTimeout>;
  private login?: { id: string; timer: ReturnType<typeof setTimeout> };
  private vault: string;
  private inUse = 0;
  private epoch = 0;
  private readers = new Map<string, Promise<void>>();
  private attached = new Map<string, string>();
  private resuming = new Map<string, Promise<void>>();
  private handingOff = new Set<string>();
  private lastHandoff?: Task;
  private identityVersion = 0;
  private identified = false;
  private initialUpdates = 0;
  private remembered?: Account;
  runtime?: Runtime;
  constructor(
    private host: TaskHost,
    private dial: Connector = connect
  ) {
    this.vault = hashId(host.cwd);
    const data = host.readLocal();
    this.rows = Array.isArray(data)
      ? data.filter(
          (r) =>
            r &&
            r.vault === this.vault &&
            typeof r.owner === "string" &&
            Array.isArray(r.paths) &&
            Array.isArray(r.timeline) &&
            typeof r.id === "string"
        )
      : [];
    // Never restart a turn on load. A later read of the original thread can settle it.
    for (const t of this.rows) {
      if (isFinal(t.state)) continue;
      t.state = plan<Stage>("resume-state", [t.state || "unknown", !!t.turnId, t.error === "noAnswer", !!t.threadId, t.submission === "preparing"]);
      if (t.state === "cancelled") t.timeline.push({ at: Date.now(), state: t.state, event: "recovery/before-send" });
    }
  }

  ownsThread(id: string, turnId?: string) {
    // A thread may later be resumed by the desktop. Only our own turns stay deduplicated.
    if (turnId && this.rows.some((t) => t.threadId === id && t.turnId === turnId)) return true;
    for (const op of this.live.values()) {
      if (op.task.threadId === id && op.sending && (!turnId || !op.task.turnId)) return true;
    }
    return false;
  }
  list(): Task[] {
    return this.rows.filter((t) => t.owner === this.remembered?.key);
  }
  monitorSnapshot(): CodexSnapshot[] {
    if (!this.verified) return [];
    return this.list().map(t => ({
      id: t.id, threadId: t.threadId, turnId: t.turnId, startedAt: t.created,
      updatedAt: Math.max(this.live.get(t.id)?.lastActivity ?? 0, t.timeline.at(-1)?.at ?? t.created),
      state: t.state, label: cx(this.host.language(), t.state), terminal: isFinal(t.state),
      metrics: t.metrics && { ...t.metrics },
    }));
  }
  handoffNodes(thread: string): string[] {
    const t = this.lastHandoff;
    return t && t.owner === this.remembered?.key && t.threadId === thread ? t.paths : [];
  }
  get current() {
    return this.remembered;
  }
  get verified() {
    return !!this.wire && this.identified;
  }
  async access(t: Task) {
    if (!this.rows.includes(t) || t.vault !== this.vault) throw new CodexError("account");
    await this.using((c) => this.identity(c, t.owner, false, true));
    if (!this.verified || this.remembered?.key !== t.owner) throw new CodexError("account");
    this.hydrate(t);
  }
  get activeCount() {
    return this.live.size;
  }
  markViewed(t: Task) {
    if (this.verified && t.state === "completed" && t.answer && t.unread && this.list().includes(t)) {
      t.unread = false;
      if (!this.save()) t.error = "storage";
    }
  }
  rememberArtifact(t: Task, file: TFile) {
    if (!this.rows.includes(t) || !this.host.fileKey) return false;
    let key="";
    try { key=this.host.fileKey(file); } catch { /* Created, but not safely reopenable. */ }
    t.artifact = {path:file.path,key};
    const saved = this.save();
    if (!saved || !key) t.error="storage";
    return saved && !!key;
  }
  hydrate(t: Task) {
    if (this.verified && !t.answer && t.state === "completed" && this.list().includes(t)) t.answer = this.host.readAnswer?.(t);
  }
  matchesAnswer(t: Task, query: string): boolean {
    if (!query || !this.verified || t.owner !== this.remembered?.key || t.vault !== this.vault || t.state !== "completed") return false;
    // Do not populate the live UI cache or contact a server just for a search.
    return !!(t.answer ?? this.host.readAnswer?.(t))?.toLowerCase().includes(query);
  }
  private save(): boolean {
    try {
      this.host.writeLocal(this.host.saveAnswer ? this.rows.map((t) => ({ ...t, answer: undefined })) : this.rows);
      return true;
    } catch {
      // Leave the result index intact if local storage cannot hold every full answer.
      const lean = this.rows.map((t) => ({ ...t, answer: undefined }));
      try {
        this.host.writeLocal(lean);
      } catch {
        /* report an explicit local persistence error */
      }
      return false;
    }
  }
  rename(oldPath: string, next: string) {
    let changed = false;
    const follow = (path: string, key?: string) => {
      if (path !== oldPath && !path.startsWith(oldPath + "/")) return path;
      const target = next + path.slice(oldPath.length);
      if (this.host.resolveNote) {
        const f = this.host.resolveNote(target);
        try { if (!f || !key || this.host.fileKey?.(f) !== key) return path }
        catch { return path }
      }
      changed = true;
      return target;
    };
    for (const t of this.rows) {
      if (t.artifact) t.artifact.path = follow(t.artifact.path, t.artifact.key);
      t.paths = t.paths.map((p, i) => follow(p, t.sources?.[i]?.key));
    }
    if (changed) this.save();
  }
  private touch(t: Task, state: Stage, event: string, itemId?: string, reason?: CXKey) {
    if (this.closed) return;
    const transition = kernel().transition(+(state === t.state && t.timeline.length > 0 && reason === t.error),
      +isFinal(state), +(state === "unknown"), +(state === "completed"), +!!t.answer, t.timeline.length);
    if (!transition) return;
    t.state = state;
    if (transition & 8) t.unread = true;
    t.error = reason;
    t.timeline.push({ at: Date.now(), state, event, itemId });
    if (transition & 16) t.timeline.splice(1, 1);
    if (transition & 2) {
      const op = this.live.get(t.id);
      if (op?.timer) clearTimeout(op.timer);
      this.live.delete(t.id);
      if (transition & 4) this.dropLate(t.id);
    }
    let ok = this.save();
    if ((transition & 8) && this.host.saveAnswer) {
      try {
        this.host.saveAnswer(t);
      } catch {
        ok = false;
      }
    }
    if (!ok) t.error = "storage";
    if (this.remembered?.key === t.owner) this.host.changed(t);
    this.releaseLater();
    return ok;
  }
  private releaseLater() {
    if (this.idle) clearTimeout(this.idle);
    if (this.live.size || this.inUse || this.login || this.closed || !this.wire) return;
    this.idle = setTimeout(() => this.release(), 45000);
  }
  private release() {
    if (this.idle) clearTimeout(this.idle);
    const wasIdentified = this.identified;
    if (this.wire) {
      this.epoch++;
      this.retiring = Promise.resolve(this.wire.close());
    }
    this.wire = undefined;
    this.identified = false;
    this.attached.clear();
    for (const id of this.late.keys()) this.dropLate(id);
    if (wasIdentified && !this.closed) {
      if (this.host.readAnswer) for (const t of this.rows) t.answer = undefined;
      this.host.expired?.();
    }
  }
  async openThread(t: Task): Promise<void> {
    const id = t.threadId;
    if (!id || !this.list().includes(t)) throw new CodexError("account");
    const url = plan<string | null>("thread-url", id);
    if (!url) throw new CodexError("account");
    if (this.handingOff.has(id) || [...this.live.values()].some((op) => op.task.threadId === id))
      throw new CodexError("finishFirst");
    this.handingOff.add(id);
    try {
      // A locally cancelled resume can still acquire a writer on the server.
      await this.resuming.get(id);
      await this.using((c) => this.identity(c, t.owner, false, true));
      if (this.attached.has(id)) {
        if (this.live.size || this.inUse || this.login) throw new CodexError("finishFirst");
        // Unsubscribe alone retains the writer for a grace period.
        this.release();
      } else if (!this.live.size && !this.inUse && !this.login) this.release();
      await this.retiring;
      if (this.closed || this.remembered?.key !== t.owner) throw new CodexError("account");
      if (this.attached.has(id)) throw new CodexError("finishFirst");
      await this.host.openExternal(url);
      if (!this.closed && this.remembered?.key === t.owner) this.lastHandoff = t;
    } finally {
      this.handingOff.delete(id);
    }
  }
  private async using<T>(fn: (c: Channel) => Promise<T>): Promise<T> {
    if (this.closed) throw new CodexError("disconnected");
    if (this.idle) clearTimeout(this.idle);
    this.inUse++;
    try {
      if (!this.wire && !this.pendingConnection) {
        const epoch = ++this.epoch;
        this.pendingConnection = this.dial(
          (f) => {
            if (epoch === this.epoch) this.receive(f);
          },
          () => {
            if (epoch === this.epoch) this.lost();
          },
          this.host.preferred()
        )
          .then(({ wire, runtime }) => {
            if (this.closed || epoch !== this.epoch) {
              wire.close();
              throw new CodexError("disconnected");
            }
            this.runtime = runtime;
            return (this.wire = wire);
          })
          .finally(() => {
            this.pendingConnection = undefined;
          });
      }
      const c = this.wire || (await this.pendingConnection!);
      if (this.closed || c !== this.wire) throw new CodexError("disconnected");
      return await fn(c);
    } finally {
      this.inUse--;
      this.releaseLater();
    }
  }
  private forgetIdentity(invalidateDrafts = true) {
    if (invalidateDrafts) for (const id of this.late.keys()) this.dropLate(id);
    this.lastHandoff = undefined;
    if (invalidateDrafts) this.identityVersion++;
    const owner = this.remembered?.key;
    this.remembered = undefined;
    this.identified = false;
    if (owner && this.host.readAnswer) {
      for (const t of this.rows) if (t.owner === owner) t.answer = undefined;
    }
    this.host.changed();
  }
  private async identity(c: Channel, expected?: string, forTurn = false, confirm = false) {
    const version = this.identityVersion;
    const initial = this.initialUpdates;
    let a: Account;
    try {
      a = await account(c, confirm);
      // A fresh server can announce its initial login just before replying to
      // account/read. Only two matching snapshots may settle that race. Never
      // retry a dispatch or tolerate a change after the channel was identified.
      if (initial !== this.initialUpdates && version === this.identityVersion && c === this.wire) {
        const stamp = this.initialUpdates;
        const verified = await account(c, true);
        if (a.key !== verified.key || stamp !== this.initialUpdates) throw new CodexError("account");
        a = verified;
      }
    } catch (e) {
      if (!this.closed && c === this.wire && version === this.identityVersion) this.forgetIdentity();
      throw e;
    }
    const gate = kernel().authenticated(+(!this.closed && c === this.wire), +(version === this.identityVersion),
      +(!expected || a.key === expected), +forTurn, a.allowed === null ? -1 : +a.allowed);
    if (gate === 1) throw new CodexError("disconnected");
    if (version !== this.identityVersion) throw new CodexError("account");
    const switched = this.remembered && this.remembered.key !== a.key;
    if (switched) this.forgetIdentity();
    this.remembered = a;
    this.identified = true;
    if (switched || initial !== this.initialUpdates) this.host.changed();
    if (gate) throw new CodexError(gate === 2 ? "account" : gate === 3 ? "quota" : "unavailable");
    return a;
  }
  async check(refresh = false, confirm = false) {
    if (refresh && !this.live.size && !this.inUse && !this.login) this.release();
    return this.using((c) => this.identity(c, undefined, false, confirm));
  }
  async signIn() {
    return this.using(async (c) => {
      if (this.login || this.live.size) throw new CodexError("busy");
      const r = await c.request<{ loginId: string; authUrl: string }>("account/login/start", { type: "chatgpt" });
      const url = new URL(r.authUrl);
      if (url.protocol !== "https:" || !["auth.openai.com", "chatgpt.com"].includes(url.hostname))
        throw new CodexError("incompatible");
      this.login = {
        id: r.loginId,
        timer: setTimeout(() => {
          void c.request("account/login/cancel", { loginId: r.loginId }).catch(() => {});
          this.login = undefined;
          this.host.changed();
          this.releaseLater();
        }, 300000),
      };
      await this.host.openExternal(r.authUrl);
    });
  }

  // Reserve before the first await. Repeated pointer/click callbacks reuse the action ID.
  start(d: Draft): Task {
    const previous = this.rows.find((t) => t.id === d.id);
    const files = d.parent ? undefined : d.files?.slice();
    const parent = d.parent;
    const current = !!d.owner && this.remembered?.key === d.owner;
    // Preserve idempotent sends without re-reading TFile references after a
    // successful submission. All callback checks run before creating a row.
    const fileOK = !!previous || !!parent || !this.host.resolveNote || !!files && files.length === d.paths.length &&
      files.every(file => this.host.resolveNote!(file.path) === file);
    const parentOK = !parent || this.list().includes(parent) && !!parent.threadId &&
      (parent.state === "completed" || parent.state === "ended");
    const thread = parent?.threadId;
    const busy = !!thread && (this.handingOff.has(thread) || this.resuming.has(thread) ||
      this.rows.some(r => r.threadId === thread && !isFinal(r.state)));
    const gate = kernel().dispatch_gate(+!!previous, +(previous?.owner === d.owner), +this.closed, +current,
      +(!d.previous || !parent && this.list().includes(d.previous)), +(!!d.request.trim() && d.paths.length > 0), +fileOK, +parentOK, +busy);
    if (gate === 1 && previous) return previous;
    if (gate) throw new CodexError(gate === 3 ? "invalid" : gate === 4 ? "sourceChanged" : gate === 5 ? "busy" : "account");
    const t: Task = {
      id: d.id,
      created: Date.now(),
      state: "connecting",
      submission: "preparing",
      origin: d.origin,
      owner: d.owner,
      vault: this.vault,
      paths: [...new Set(d.parent?.paths || files?.map((f) => f.path) || d.paths)].map(redactExportText),
      timeline: [],
      parent: d.parent?.id,
      sources: d.parent?.sources?.map(s => ({ ...s, range: s.range && { ...s.range } })),
      previous: d.previous?.id,
      threadId: d.parent?.threadId,
    };
    this.rows.unshift(t);
    const op: Live = { task: t, identityVersion: this.identityVersion, started: false, sending: false, messages: new Map() };
    this.live.set(t.id, op);
    if (!this.touch(t, "connecting", "dispatch")) {
      this.touch(t, "failed", "local/storage", undefined, "storage");
      return t;
    }
    const submission = this.submit(op, { ...d, files, fileKeys:d.fileKeys?.slice(), paths: [...d.paths] }).catch((e) => {
      if (!this.alive(op)) return;
      if (e instanceof SensitiveInput) t.problemField = {field:e.field,note:e.note};
      if (op.sending && (errorKey(e) === "disconnected" || !(e instanceof CodexError))) {
        this.uncertain(op, e instanceof ResponseTimeout ? "turn/start-timeout" : "connection/uncertain");
        return;
      }
      this.touch(t, "failed", "rpc/error", undefined, errorKey(e));
      if (!op.sending && t.owner !== this.remembered?.key) this.host.identityError?.(errorKey(e));
    });
    if (t.parent && t.threadId) {
      const id = t.threadId;
      this.resuming.set(id, submission);
      void submission.finally(() => this.resuming.delete(id));
    }
    return t;
  }
  private alive(op: Live) {
    return !this.closed && this.live.get(op.task.id) === op;
  }
  // One serializer is shared by the local preview and turn/start. No network or
  // task reservation is required to inspect the actual user-supplied payload.
  async prepare(d: Draft, alive: () => boolean = () => true): Promise<PreparedInput> {
    const request = d.request.trim();
    if (containsCredential(request)) throw new SensitiveInput("request");
    const sources: SourceStamp[] = [], versions: string[] = [];
    const notes: PreparedInput["notes"] = [];
    const files = d.files && [...new Set(d.files)], selection = d.selection;
    const paths = files ? files.map(f=>f.path) : [...new Set(d.paths)];
    if (selection && (d.parent || files?.length !== 1 || selection.file !== files[0] || !selectionReady(selection)))
      throw new CodexError("rangeLost");
    if (!d.parent && (!d.paths.length || (this.host.resolveNote && d.files?.length !== d.paths.length)))
      throw new CodexError("sourceChanged");
    if (!d.parent && kernel().source_limit(paths.length, 0)) throw new CodexError("tooMany");
    const snapshot = (file: TFile) => this.host.snapshot?.(file) ??
      { key: this.host.fileKey?.(file) || "", version: "" };
    let bytes = 0;
    if (!d.parent) for (let i = 0; i < paths.length; i++) {
      if (!alive()) throw new CodexError("cancelled");
      const file = files?.[i], path = file?.path ?? paths[i];
      if (file && this.host.resolveNote?.(path) !== file) throw new CodexError("sourceChanged");
      const title = path.split(/[\\/]/).pop()!;
      if (containsCredential(title)) throw new SensitiveInput("title",i+1);
      const {key, version} = file ? snapshot(file) : {key: "", version: ""};
      if(d.fileKeys && (d.fileKeys.length!==files?.length || d.fileKeys[i]!==key))throw new CodexError("sourceChanged");
      let text: string;
      if (selection?.editor) text = selection.text;
      else {
        const body = await this.host.readNote(path, file);
        text = selection ? body.slice(selection.from,selection.from+selection.text.length) : body;
        if (selection && selection.text !== text) throw new CodexError("rangeLost");
      }
      if (!alive()) throw new CodexError("cancelled");
      if (file && (file.path !== path || this.host.resolveNote?.(path) !== file)) throw new CodexError("sourceChanged");
      if (containsCredential(text)) throw new SensitiveInput("text",i+1);
      bytes += Buffer.byteLength(text,"utf8");
      if (kernel().source_limit(paths.length, bytes)) throw new CodexError("large");
      notes.push({id:"S"+(i+1),title,scope:selection?"selection":"note",text});
      const stamp = sourceStamp(path,key,text,selection);
      const seen = file && d.reviewed?.get(file);
      if (seen !== undefined && stamp.digest !== seen) throw new CodexError("sourceChanged");
      sources.push(stamp);
      versions.push(version);
    }
    const serialized = JSON.stringify(notes);
    const [tag, open, close, wireBytes] = plan<[string, string, string, number]>("envelope",
      [d.id, !!d.parent, Buffer.byteLength(request), Buffer.byteLength(serialized)]);
    if (!wireBytes) throw new CodexError("large");
    const payload = d.parent ? request : request + open + serialized + close;
    // The editable request is sampled at click time. A request edit must never
    // invalidate an existing comparison of the previewed note bodies.
    const anchors = JSON.stringify(sources.map(s => [s.path, s.key, s.range?.offset]));
    const signature = hashId("[" + serialized + "," + anchors + "]");
    const valid = () => (!selection || selectionReady(selection)) && (!!d.parent || !files || files.every((f,i) => {
      if (f.path !== sources[i].path || this.host.resolveNote?.(f.path) !== f) return false;
      const current = snapshot(f);
      return current.key === sources[i].key && current.version === versions[i];
    }));
    if (!valid()) throw new CodexError("sourceChanged");
    return { request, notes, sources, payload, tag, bytes, wireBytes, signature, valid };
  }

  private async submit(op: Live, d: Draft) {
    const t = op.task;
    const input = await this.prepare(d, () => this.alive(op));
    if (d.preview && d.preview !== input.signature) throw new CodexError("previewChanged");
    if (!t.parent) t.paths = input.sources.map(s => s.path);
    const validSelection = input.valid;
    const text = input.tag + input.payload;
    if (!this.alive(op)) return;
    if (!t.parent) {
      // Confirmation follows the successful source snapshot, never an intention.
      this.touch(t, "reading", "vault/read");
      this.touch(t, "connecting", "account/read");
    }
    await this.using(async (c) => {
      op.channel = c;
      await this.identity(c, t.owner, true);
      if (!this.alive(op)) return;
      if (this.identityVersion !== op.identityVersion) throw new CodexError("account");
      const options = { ...plan<Record<string, unknown>>("thread-options", this.host.language()), cwd: this.host.cwd };
      if (!t.threadId || this.attached.get(t.threadId) !== t.owner) {
        // A timeout can leave a writer attached. Only reuse a validated response.
        if (t.threadId) this.attached.set(t.threadId, "");
        const thread = t.threadId
          ? await c.request<ThreadInfo>("thread/resume", { ...options, threadId: t.threadId, excludeTurns: true })
          : await c.request<ThreadInfo>("thread/start", { ...options, ephemeral: false });
        if (this.closed || c !== this.wire) throw new CodexError("disconnected");
        const gate = kernel().attach_gate(+(thread.modelProvider === "openai"), +(thread.sandbox?.type === "readOnly"),
          +!!thread.sandbox?.networkAccess, +!!thread.thread?.id, +(!t.threadId || t.threadId === thread.thread?.id),
          +(thread.thread?.status?.type === "active"), +(thread.thread?.status?.type === "systemError"));
        if (gate) throw new CodexError(gate === 1 ? "provider" : gate === 2 ? "busy" : "unavailable");
        t.threadId = thread.thread.id;
        this.attached.set(t.threadId, t.owner);
      }
      if (!this.alive(op)) return;
      if (op.identityVersion !== this.identityVersion) throw new CodexError("account");
      await this.identity(c, t.owner, true, true);
      if (!this.alive(op)) return;
      if (op.identityVersion !== this.identityVersion || this.remembered?.key !== t.owner)
        throw new CodexError("account");
      if (!validSelection()) throw new CodexError("sourceChanged");
      // Durable boundary before the only request that contains user text. No await
      // between final identity validation and writing the request to this channel.
      t.submission = "sending";
      if (!t.parent) t.sources = input.sources;
      if (d.instruction && !containsCredential(d.instruction)) t.instruction = textPrefix(d.instruction,16000);
      if (!this.save()) throw new CodexError("storage");
      if (!this.alive(op) || op.identityVersion !== this.identityVersion || c !== this.wire)
        throw new CodexError("account");
      if (!validSelection()) throw new CodexError("sourceChanged");
      op.sending = true;
      op.pendingFrames = [];
      const start = await c.request<{ turn: Turn }>("turn/start", {
        threadId: t.threadId,
        clientUserMessageId: t.id,
        input: [{ type: "text", text, text_elements: [] }],
      });
      if (!this.alive(op)) return;
      if (!start.turn?.id || (t.turnId && t.turnId !== start.turn.id)) {
        this.uncertain(op);
        return;
      }
      t.turnId = start.turn.id;
      t.submission = "acknowledged";
      op.lastActivity = Date.now();
      const buffered = op.pendingFrames;
      op.pendingFrames = undefined;
      if (!op.cancel) this.touch(t, "submitted", "turn/start");
      this.drainFrames(op, buffered);
      if (!this.alive(op)) return;
      if (op.cancel) this.interrupt(op);
      this.watchdog(op);
    });
  }
  private drainFrames(op: Live, frames: Frame[]) {
    // A terminal may have arrived before its complete item while the RPC was pending.
    const terminal: Frame[] = [];
    for (const frame of frames) {
      if (frame.method === "turn/completed") terminal.push(frame);
      else if (this.alive(op)) this.receive(frame);
    }
    for (const frame of terminal) if (this.alive(op)) this.receive(frame);
  }
  private activity(op: Live) {
    if (op.cancel || op.approval) return;
    const now = Date.now();
    op.lastActivity = now;
    op.checkedSilence = false;
    if (now - (op.lastVisual ?? op.task.timeline.at(-1)?.at ?? now) < 4000) return;
    op.lastVisual = now;
    if (op.task.owner === this.remembered?.key) this.host.activity?.(op.task);
  }
  private watchdog(op: Live) {
    if (op.timer) clearTimeout(op.timer);
    const remaining = () => { const now = Date.now(); return kernel().task_clock(op.cancelBy ?? NaN, op.lastActivity ?? now, now); };
    const expire = () => {
      if (!this.alive(op)) return;
      const ms = remaining();
      if (ms > 0) {
        // A stream only moves its deadline. Do not allocate a timer per token.
        op.timer = setTimeout(expire, ms);
        return;
      }
      if (op.approval) op.approval.resolve(false);
      this.uncertain(op);
    };
    op.timer = setTimeout(expire, Math.max(0, remaining()));
  }
  private lost() {
    this.release();
    for (const op of [...this.live.values()]) {
      if (op.channel && op.sending) this.uncertain(op);
    }
  }
  private dropLate(id: string) {
    const pending = this.late.get(id);
    if (pending?.recoveryTimer) clearTimeout(pending.recoveryTimer);
    this.late.delete(id);
  }
  private canRecover(op: Live) {
    return this.late.get(op.task.id) === op && !!this.wire && op.channel === this.wire &&
      !this.closed && op.identityVersion === this.identityVersion && op.task.owner === this.remembered?.key &&
      !op.task.turnId && op.task.state === "unknown";
  }
  // A temporarily idle history can be behind the writer. Read only the original
  // thread. Retry windows are finite and never authorize another turn/start.
  private scheduleRead(op: Live) {
    if (!this.canRecover(op) || op.recoveryTimer) return;
    const tick = op.recoveryStep || 0;
    const delay = kernel().recovery_delay(tick);
    if (!delay) return;
    op.recoveryStep = tick + 1;
    op.recoveryTimer = setTimeout(() => {
      op.recoveryTimer = undefined;
      if (this.canRecover(op)) void this.refresh(op.task).catch(() => { }).finally(() => this.scheduleRead(op));
    }, delay);
  }
  private uncertain(op: Live, event = "connection/uncertain") {
    if (!this.alive(op)) return;
    if (this.wire && op.channel === this.wire && (op.task.turnId || op.pendingFrames)) this.late.set(op.task.id, op);
    this.touch(op.task, "unknown", event, undefined, "disconnected");
    if (op.pendingFrames && !op.task.turnId) this.scheduleRead(op);
    if (!op.checkedSilence || op.channel !== this.wire) void this.refresh(op.task).catch(() => {
      /* Leave unconfirmed. Never resubmit. */
    });
  }
  refresh(t: Task): Promise<void> {
    const existing = this.readers.get(t.id);
    if (existing) return existing;
    const job = this.using(async (c) => {
      if (!this.rows.includes(t) || !t.threadId || this.live.has(t.id)) return;
      const initial = t.state;
      await this.identity(c, t.owner, false, true);
      const version = this.identityVersion;
      if (t.state !== initial || !t.threadId) return;
      let turn = await readTurn(c, t);
      const valid = () => !this.closed && c === this.wire && version === this.identityVersion &&
        t.state === initial && this.remembered?.key === t.owner && !this.live.has(t.id);
      if (!valid()) return;
      if (!turn && t.state === "unknown" && t.parent && !t.turnId) {
        // An older installation could crash either side of turn/start. A missing
        // entry alone is insufficient. Require the original parent in idle history.
        const parent = this.rows.find((p) => p.id === t.parent && p.owner === t.owner && p.threadId === t.threadId);
        const info = await c.request<ThreadInfo>("thread/read", { threadId: t.threadId, includeTurns: true });
        if (!valid() || info.thread.id !== t.threadId) return;
        const history = info.thread.turns || [];
        turn = matchTurn(history, t);
        // notLoaded describes this fresh server only. In this case a subsequent
        // explicit follow-up must still obtain a real writer through thread/resume.
        const status = info.thread.status?.type;
        if (kernel().restore_miss(+!!turn, +this.late.has(t.id), +!!parent?.turnId,
          +(status === "idle"), +(status === "notLoaded"), +this.attached.has(t.threadId),
          +history.some(p => p.id === parent?.turnId && p.status === "completed"),
          +history.some(p => p.status === "inProgress"))) {
          this.touch(t, "unmatched", "thread/no-match");
        }
      }
      if (!turn?.id) return;
      if (turn.status === "inProgress") {
        const op = this.late.get(t.id);
        const resume = kernel().active_recovery(+!!t.turnId, +!!op?.pendingFrames,
          +(op?.channel === c && op.identityVersion === version), +!!op?.cancel, +!!op?.checkedSilence, +(t.turnId === turn.id));
        if (resume === 1 || resume === 2) {
          // Only an exact, unique user-message marker on this thread can supply a
          // missing turn ID. A different connection is not a live subscription.
          t.turnId = turn.id;
          t.submission = "acknowledged";
          if (resume === 1 || !op?.pendingFrames) {
            if (!this.save()) t.error = "storage";
            this.host.changed(t);
            return;
          }
          const buffered = op.pendingFrames;
          op.pendingFrames = undefined;
          this.dropLate(t.id);
          this.live.set(t.id, op);
          op.started = true;
          op.lastActivity = Date.now();
          this.touch(t, op.cancel ? "cancelling" : "accepted", "thread/history");
          this.drainFrames(op, buffered);
          if (this.alive(op)) {
            if (op.cancel) this.interrupt(op);
            this.watchdog(op);
          }
          return;
        }
        if (resume === 3 && op) {
          // Keep listening on the original subscription for one bounded grace period.
          // A second quiet period never becomes an indefinite history poll.
          this.dropLate(t.id);
          this.live.set(t.id, op);
          op.checkedSilence = true;
          op.lastActivity = Date.now();
          this.touch(t, "running", "thread/history");
          this.watchdog(op);
        }
        return;
      }
      t.turnId = turn.id;
      t.submission = "acknowledged";
      const terminal = terminalStatus(turn.status);
      if (terminal === 1) {
        const buffered = this.late.get(t.id)?.pendingFrames || [];
        const answer = finalAnswer(turn.items || []) || finalAnswer(buffered
          .filter(f => f.method === "item/completed" && f.params.turnId === turn!.id &&
            f.params.item?.phase === "final_answer")
          .map(f => f.params.item!));
        if (!answer) {
          if (!t.answer && t.state !== "completed") this.touch(t, "ended", "thread/history", undefined, "noAnswer");
          return;
        }
        t.itemId = answer.id;
        t.answer = answer.text;
        if (t.state === "completed") {
          t.error = undefined;
          try {
            this.host.saveAnswer?.(t);
          } catch {
            t.error = "storage";
          }
          if (!this.save()) t.error = "storage";
          this.host.changed(t);
        } else this.touch(t, "completed", "thread/history", answer.id);
      } else if (terminal === 2) this.touch(t, "cancelled", "thread/history");
      else if (terminal === 3)
        this.touch(t, "failed", "thread/history", undefined, rpcError(turn.error?.message || "").key);
    }).finally(() => this.readers.delete(t.id));
    this.readers.set(t.id, job);
    return job;
  }
  cancel(t: Task) {
    const op = this.live.get(t.id);
    if (!op || op.cancel || op.task !== t) return;
    op.cancel = true;
    op.cancelBy = Date.now() + 30000;
    if (!op.sending) {
      this.touch(t, "cancelled", "local/cancel");
      return;
    }
    if (op.approval) op.approval.resolve(false);
    this.touch(t, "cancelling", "turn/interrupt");
    this.interrupt(op);
    this.watchdog(op);
  }
  private interrupt(op: Live) {
    const { threadId, turnId } = op.task;
    if (!this.alive(op) || !turnId || !op.channel || op.interruptSent) return;
    op.interruptSent = true;
    void op.channel.request("turn/interrupt", { threadId, turnId }).catch(() => this.uncertain(op));
  }
  private receive(f: Frame) {
    if (this.closed) return;
    const { method, params: p } = f;
    if (method === "account/login/completed" && this.login?.id === p.loginId && this.login) {
      clearTimeout(this.login.timer);
      this.login = undefined;
      void this.check()
        .catch(() => {})
        .finally(() => this.host.changed());
      return;
    }
    if (method === "account/updated") {
      if (!this.identified) {
        this.initialUpdates++;
        if (this.remembered) this.forgetIdentity(false);
        return;
      }
      this.forgetIdentity();
      void this.check()
        .then(() => this.host.changed())
        .catch(() => {});
      return;
    }
    if (method === "account/rateLimits/updated" && f.id == null && this.verified && this.remembered) {
      const windows = quotaWindows(p.rateLimits);
      if (windows) this.remembered.limits = windows;
      return;
    }
    const turnId = p.turn?.id || p.turnId;
    let op = [...this.live.values()].find((o) => o.sending && !!p.threadId && o.task.threadId === p.threadId);
    if (!p.threadId && turnId && f.id == null && method === "turn/plan/updated") {
      const matches = [...this.live.values()].filter(o => o.sending && o.task.turnId === turnId);
      if (matches.length === 1) op = matches[0];
    }
    if (method === "serverRequest/resolved" && f.id == null) {
      // The official client may already have closed an approval. Clear the
      // matching prompt without responding a second time or inferring consent.
      if (p.requestId == null || !op || !this.alive(op) || op.channel !== this.wire ||
          op.task.owner !== this.remembered?.key || (turnId && op.task.turnId && op.task.turnId !== turnId)) return;
      if (op.pendingFrames) {
        const index = op.pendingFrames.findIndex(frame => frame.id === p.requestId);
        if (index >= 0) op.pendingFrames.splice(index, 1);
      } else if (op.approval?.id === p.requestId) {
        op.approval = undefined;
        if (!op.cancel) this.touch(op.task, "running", method);
        this.activity(op);
      }
      return;
    }
    if (!op && turnId && p.threadId && f.id == null) {
      op = [...this.late.values()].find(o => o.channel === this.wire &&
        o.task.threadId === p.threadId && !o.task.turnId && !!o.pendingFrames);
    }
    if (!op && turnId && f.id == null && (method === "item/completed" || method === "turn/completed")) {
      op = [...this.late.values()].find((o) => o.channel === this.wire &&
        o.task.threadId === p.threadId && o.task.turnId === turnId);
    }
    // A notification can beat its RPC reply. Bind only to the returned turn, never a stale predecessor.
    if (op?.pendingFrames && turnId) {
      const queue = op.pendingFrames;
      const prev = queue.at(-1);
      // A delta is activity only. Preserve space for complete items and the terminal frame.
      if (method === "item/agentMessage/delta" && f.id == null &&
          (!p.delta || (prev?.method === method && prev.params.turnId === turnId && prev.params.itemId === p.itemId))) return;
      if (queue.length >= 256 && (method === "item/completed" || method === "turn/completed")) {
        const discard = queue.findIndex((x) => x.id == null && x.method !== "turn/completed" &&
          x.method !== "turn/started" && x.params.item?.phase !== "final_answer");
        if (discard >= 0) queue.splice(discard, 1);
      }
      if (queue.length < 256) queue.push(f);
      else if (f.id != null) this.permission(f, undefined);
      if (method === "turn/completed" && this.canRecover(op)) {
        const seen = op.terminalProbes ??= new Set();
        const old = this.rows.some(t => t.threadId === p.threadId && t.turnId === turnId);
        if (kernel().terminal_probe(+!!op.task.turnId, +old, +seen.has(turnId), seen.size)) {
          seen.add(turnId);
          const job = op;
          void Promise.resolve(this.readers.get(job.task.id)).then(() => {
            if (this.canRecover(job)) return this.refresh(job.task);
          }).catch(() => { });
        }
      }
      return;
    }
    if (f.id != null) {
      this.permission(f, op);
      return;
    }
    if (!op || !turnId) return;
    const t = op.task;
    const item = p.item, id = method === "item/agentMessage/delta" ? p.itemId : item?.id;
    const pending = id ? op.messages.get("pending:" + id) : undefined;
    const tool = !!item && ["commandExecution", "mcpToolCall", "dynamicToolCall", "webSearch", "fileChange", "collabAgentToolCall"].includes(item.type);
    putText(method);
    const action = kernel().frame_action(method.length, +!!t.turnId, +(t.turnId === turnId), +op.started,
      +!!(op.cancel || op.approval), +!!p.turn, +!!(p.delta && p.itemId), +!!item,
      +!!(id && op.messages.has(id)), +!!pending,
      +(pending?.phase === "commentary" || pending?.phase === "partial_answer"),
      +(item?.type === "userMessage"),
      +tool, +(t.state === "tool"));
    eraseText(method.length);
    if (t.turnId === turnId && this.alive(op) && t.owner === this.remembered?.key && !op.cancel) {
      let measured = true;
      if (method === "thread/tokenUsage/updated") observe(t, "usage", p.tokenUsage);
      else if (method === "turn/plan/updated") observe(t, "plan", p.plan);
      else if (method === "turn/diff/updated") observe(t, "diff", p.diff);
      else if (method === "error") observe(t, "error", p.willRetry);
      else if (action >= 8 && tool && item?.id) {
        observe(t, "tool", {
          durationMs: item.durationMs,
          failed: item.status === "failed" || item.success === false || (typeof item.exitCode === "number" && item.exitCode !== 0),
          children: item.type === "collabAgentToolCall" && item.tool === "spawnAgent" && item.status === "completed" &&
            Array.isArray(item.receiverThreadIds) ? new Set(item.receiverThreadIds).size : undefined,
        });
      } else measured = false;
      if (measured) {
        if (!action) this.activity(op);
        this.host.metrics?.(t);
      }
    }
    if (!action) return;
    if (action === 1) {
      op.started = true;
      t.turnId = turnId;
      if (op.cancel) this.interrupt(op);
      else this.touch(t, "accepted", method);
      this.activity(op);
      return;
    }
    if (action === 2) { this.finish(op, p.turn!); return; }
    if (action <= 4) {
      this.activity(op);
      if (action === 4) this.touch(t, "generating", method, p.itemId);
      return;
    }
    if (!item) return;
    if (this.alive(op)) this.activity(op);
    if (action <= 7) {
      op.messages.set("pending:" + item.id, { id: item.id, type: item.type, phase: item.phase });
      if (action !== 5) this.touch(t, action === 6 ? "running" : "tool", method, item.id);
    } else {
      op.messages.delete("pending:" + item.id);
      op.messages.set(item.id, {        id: item.id, type: item.type, phase: item.phase,
        text: item.type === "agentMessage" ? item.text : undefined      });
      if (action === 9) this.touch(t, "running", method, item.id);
      if (item.status === "completed" && this.host.io && this.alive(op) && !op.approval && !op.cancel &&
          t.owner === this.remembered?.key) {
        const write = item.type === "fileChange";
        const inputs = write && Array.isArray(item.changes) ? item.changes.map(c => c?.path) :
          item.type === "commandExecution" && item.exitCode === 0 && Array.isArray(item.commandActions) ?
          item.commandActions.filter(c => c?.type === "read").map(c => c.path) : [];
        const paths = verifiedVaultPaths(inputs, this.host.cwd, typeof item.cwd === "string" ? item.cwd : this.host.cwd,
          path => this.host.resolveNote?.(path)?.path === path);
        if (paths.length) this.host.io(t, paths, write);
      }
    }
  }
  private finish(op: Live, turn: Turn) {
    const t = op.task;
    const terminal = terminalStatus(turn.status);
    if (terminal === 2) {
      this.touch(t, "cancelled", "turn/completed");
      return;
    }
    if (terminal === 3) {
      this.touch(t, "failed", "turn/completed", undefined, rpcError(turn.error?.message || "").key);
      return;
    }
    if (terminal !== 1) {
      this.uncertain(op);
      return;
    }
    const answer = finalAnswer(
      turn.items?.length ? turn.items : [...op.messages.entries()]
        .filter(([key]) => !key.startsWith("pending:")).map(([, value]) => value)
    );
    if (!answer) {
      this.touch(t, "ended", "turn/completed", undefined, "noAnswer");
      void this.refresh(t).catch(() => {});
      return;
    }
    t.itemId = answer.id;
    t.answer = answer.text;
    this.touch(t, "completed", "turn/completed", answer.id);
  }

  private permission(f: Frame, op?: Live) {
    const c = this.wire;
    if (!c || f.id == null) return;
    const id = f.id,
      p = f.params;
    const command = f.method === "item/commandExecution/requestApproval";
    const file = f.method === "item/fileChange/requestApproval";
    const grant = f.method === "item/permissions/requestApproval";
    if (!command && !file && !grant) {
      c.reply(id, undefined);
      return;
    }
    const deny = () => c.reply(id, grant ? { permissions: {}, scope: "turn" } : { decision: "decline" });
    const verdict = kernel().permit(+!!op, +!!op?.approval, +!!op?.cancel, +(!!p.turnId && op?.task.turnId === p.turnId),
      +(op?.task.owner === this.remembered?.key), +command, +!!p.command, +!!p.networkApprovalContext,
      +(!p.availableDecisions || p.availableDecisions.includes("accept")));
    if (!op || verdict < 0) { deny(); return; }
    const canAllow = verdict === 1;
    const approval: Approval & { id: number | string } = {
      id,
      reason: p.reason || "",
      command: p.command || "",
      canAllow,
      resolve: (allow) => {
        if (!this.alive(op) || op.approval !== approval) return;
        op.approval = undefined;
        try {
          if (allow && canAllow && this.remembered?.key === op.task.owner) c.reply(id, { decision: "accept" });
          else deny();
          if (!op.cancel) this.touch(op.task, "running", "approval/answered", p.itemId);
        } catch {
          this.uncertain(op);
        }
      },
    };
    observe(op.task, "approval");
    op.approval = approval;
    this.touch(op.task, "waiting", f.method, p.itemId);
    this.host.approve(op.task, approval);
  }
  shutdown() {
    if (this.closed) return;
    for (const op of this.live.values()) {
      if (op.timer) clearTimeout(op.timer);
      const t = op.task;
      if (op.approval) op.approval.resolve(false);
      if (op.sending && t.turnId) this.interrupt(op);
      t.state = op.sending ? "unknown" : "cancelled";
      t.timeline.push({ at: Date.now(), event: "plugin/unload", state: t.state });
    }
    if (this.live.size) this.save();
    this.closed = true;
    if (this.login) clearTimeout(this.login.timer);
    this.live.clear();
    this.release();
    this.remembered = undefined;
  }
}

export function actionId() {
  return randomUUID();
}
