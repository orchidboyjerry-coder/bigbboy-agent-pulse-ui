import { kernel, plan, putText, eraseText } from "./pulseKernel";
import { execFile, spawn, ChildProcessWithoutNullStreams } from "child_process";
import { createHash } from "crypto";
import { promises as fs } from "fs";
import { homedir, tmpdir } from "os";
import * as path from "path";
import { createInterface } from "readline";
import { promisify } from "util";
import type { CXKey } from "./codexI18n";

export interface Runtime {
  path: string;
  source: "desktop" | "cli";
  version: string;
}
export class CodexError extends Error {
  constructor(
    public key: CXKey,
    public code?: number
  ) {
    super(key);
  }
}
// A deadline on one RPC does not mean the child or its notification pipe died.
export class ResponseTimeout extends CodexError {
  constructor() { super("disconnected"); }
}
export function hashId(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

const exec = promisify(execFile);
const win = process.platform === "win32";
const arch = process.arch === "arm64" ? "aarch64" : "x86_64";
const triple =
  arch + (win ? "-pc-windows-msvc" : process.platform === "darwin" ? "-apple-darwin" : "-unknown-linux-musl");
const exe = win ? "codex.exe" : "codex";

// The plugin never passes renderer secrets, API keys, provider endpoints or Node injection flags.
function runtimeEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  const keep =
    /^(?:PATH|PATHEXT|SystemRoot|windir|ProgramData|ProgramFiles(?:\(x86\))?|ProgramW6432|UserProfile|HomeDrive|HomePath|LocalAppData|AppData|UserName|UserDomain|ComputerName|ComSpec|Temp|Tmp|OS|PROCESSOR_ARCHITECTURE|SystemDrive|NUMBER_OF_PROCESSORS|PUBLIC|ALLUSERSPROFILE|CommonProgramFiles(?:\(x86\))?|CommonProgramW6432|HOME|TMPDIR|USER|LANG|LC_ALL|DISPLAY|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS|CODEX_HOME|SSL_CERT_FILE|SSL_CERT_DIR|CODEX_CA_CERTIFICATE)$/i;
  for (const [key, val] of Object.entries(process.env)) if (keep.test(key)) env[key] = val;
  return env;
}

const options = () => ({
  cwd: tmpdir(),
  env: runtimeEnv(),
  timeout: 30000,
  windowsHide: true,
  maxBuffer: 128 * 1024,
});
const ps = () => path.join(process.env.SystemRoot!, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
// Do both package registration and signature checks in one cold PowerShell start.
// Paths are passed as JSON data and never interpolated into a command line.
async function signedWindowsCandidates(files: string[]): Promise<{ desktop: string[]; trusted: string[] }> {
  const opts = options();
  opts.env.BBP_CANDIDATES = JSON.stringify(files);
  opts.timeout = 60000;
  const script = [
    "[Console]::OutputEncoding=[Text.Encoding]::UTF8",
    "$ErrorActionPreference='Stop'; $desktop=@(); $valid=@(); $problem=$false; $found=$false",
    "try {",
    "$a=Get-AppxPackage -Name OpenAI.Codex | Where-Object { $_.SignatureKind -eq 'Store' -and $_.Status -eq 'Ok' }",
    "foreach($p in $a){ $found=$true; $m=Get-AppxPackageManifest -Package $p.PackageFullName",
    "$main=($m.Package.Applications.Application | Where-Object Id -eq 'App').Executable",
    "if($main){$base=Split-Path -Parent (Join-Path $p.InstallLocation $main)",
    "$desktop+=Join-Path $base 'resources\\codex.exe'; $desktop+=Join-Path $base 'codex.exe' } }",
    "} catch { $problem=$true }",
    "$targets=$desktop+@(ConvertFrom-Json $env:BBP_CANDIDATES)",
    "foreach($f in ($targets|Select-Object -Unique)){",
    "if(!$f -or !(Test-Path -LiteralPath $f -PathType Leaf)) { continue }",
    "$sig=Get-AuthenticodeSignature -LiteralPath $f -ErrorAction SilentlyContinue",
    "if($sig.Status -eq 'Valid' -and $sig.SignerCertificate.GetNameInfo('SimpleName',$false) -match '^OpenAI( OpCo)?,? (LLC|Inc\\.?)$'){ $valid+=$f }",
    "}",
    "@{desktop=$desktop;trusted=$valid;found=$found;problem=$problem} | ConvertTo-Json -Compress",
  ].join("\n");
  try {
    const r = await exec(ps(), ["-NoProfile", "-NonInteractive", "-NoLogo", "-Command", script], opts);
    const data = JSON.parse(r.stdout.trim());
    const decision = kernel().discovery(data.trusted.length, +!!data.problem, +!!data.found, +!!files.length);
    if (decision < 0) throw new CodexError(decision === -1 ? "discoveryFailed" : "incompatible");
    return data;
  } catch (err) {
    if (err instanceof CodexError) throw err;
    throw new CodexError("discoveryFailed");
  }
}

function npmPaths(root: string): string[] {
  const npm = path.join(root, "@openai");
  const native = "codex-" + process.platform + "-" + process.arch;
  return [
    path.join(npm, "codex"),
    path.join(npm, native),
    path.join(npm, "codex", "node_modules", "@openai", native),
  ].map((dir) => path.join(dir, "vendor", triple, "codex", exe));
}

export async function discover(preferred?: string): Promise<Runtime[]> {
  const home = homedir();
  let desktop =
    process.platform === "darwin"
      ? ["/Applications", path.join(home, "Applications")].flatMap((root) =>
          ["ChatGPT.app", "Codex.app"].map((app) => path.join(root, app, "Contents", "Resources", "codex"))
        )
      : [];
  const dirs = (process.env.PATH || "")
    .split(path.delimiter)
    .map((d) => d.trim().replace(/^"|"$/g, ""))
    .filter((d) => path.isAbsolute(d) && (!win || /^[A-Za-z]:[\\/]/.test(d)));
  const candidates = [
    ...(preferred && path.isAbsolute(preferred) ? [preferred] : []),
    ...desktop,
    ...dirs.map((dir) => path.join(dir, exe)),
    path.join(home, ".local", "bin", exe),
    path.join(home, ".codex", "bin", exe),
    ...(win
      ? [
          path.join(process.env.LOCALAPPDATA || home, "Microsoft", "WinGet", "Links", exe),
          ...npmPaths(path.join(process.env.APPDATA || home, "npm", "node_modules")),
        ]
      : ["/opt/homebrew/bin/codex", "/usr/local/bin/codex", "/usr/bin/codex"]),
  ];
  // Never run a PATH .cmd/.ps1 wrapper. Resolve the native binary from official npm layouts.
  const wrappers = await Promise.all(dirs.map(dir => fs.stat(path.join(dir, win ? "codex.cmd" : "codex"))
    .then(() => npmPaths(win ? path.join(dir, "node_modules") : path.join(dir, "..", "lib", "node_modules"))).catch(() => [])));
  for (const aliases of wrappers) candidates.push(...aliases);
  const unique = new Map<string, string>();
  await Promise.all(
    [...new Set(candidates)].map(async (p) => {
      if (!path.isAbsolute(p) || (win && !/^[A-Za-z]:[\\/]/.test(p))) return;
      try {
        const real = await fs.realpath(p);
        if ((await fs.stat(real)).isFile()) unique.set(p, real);
      } catch {
        /* Optional locations and stale links. */
      }
    })
  );
  let existing = [...new Set(candidates.map((c) => unique.get(c)).filter((x): x is string => !!x))];
  if (win) {
    const signed = await signedWindowsCandidates(existing);
    desktop = signed.desktop;
    existing = signed.trusted;
  }
  const order = plan<Array<[number, Runtime["source"]]>>("candidates", [
    win, preferred ? unique.get(preferred) ?? null : null, desktop.map(p => unique.get(p) ?? p), existing
  ]);
  if (!order.length) throw new CodexError("missing");
  const results: Runtime[] = [];
  for (const [i, source] of order) {
    const p = existing[i];
    try {
      const darwin = process.platform === "darwin";
      let signed = win; // Windows inputs have already passed Authenticode.
      let root = false, mode = 0;
      if (darwin) {
        const info = await exec("/usr/bin/codesign", ["--display", "--verbose=2", p], options());
        signed = /Authority=Developer ID Application: OpenAI\b/.test(info.stderr);
        if (signed) await exec("/usr/bin/codesign", ["--verify", "--strict", p], options());
      } else if (!win) {
        const file = await fs.stat(p);
        root = file.uid === 0; mode = file.mode;
      }
      if (!kernel().trust(win ? 0 : darwin ? 1 : 2, +signed, +(p === preferred), +root, mode)) continue;
      const version = (await exec(p, ["--version"], options())).stdout.trim();
      if (!plan<boolean>("cli-version", version)) continue;
      const help = (await exec(p, ["app-server", "--help"], options())).stdout;
      putText(help);
      try { if (!kernel().capabilities(help.length)) continue; }
      finally { eraseText(help.length); }
      results.push({ path: p, version, source });
    } catch {
      /* Another installed distribution may still be compatible. */
    }
  }
  if (!results.length) throw new CodexError("incompatible");
  return results;
}

// Only the small, public subset of App Server v2 used by this plugin.
// Only resolve explicit, successful structured I/O against an exact Vault
// path. Shell arguments, basename matches and diff previews are not evidence.
export function verifiedVaultPaths(inputs: unknown[], base: string, cwd: string, exists: (query:string)=>boolean) {
  if (!base || !path.isAbsolute(base)) return [];
  const found = new Set<string>();
  for (const candidate of inputs) {
    if (!candidate || typeof candidate !== "string" || !/\.md$/i.test(candidate)) continue;
    if (!path.isAbsolute(candidate) && !path.isAbsolute(cwd)) continue;
    const relative = path.relative(base, path.resolve(cwd, candidate)).replace(/\\/g,"/");
    if (path.isAbsolute(relative) || relative.startsWith("../") || !exists(relative)) continue;
    found.add(relative);
  }
  return [...found];
}

export interface CodexMetrics {
  tokens?: number;
  contextTokens?: number;
  contextWindow?: number;
  contextLoad?: number;
  planDone?: number;
  planTotal?: number;
  tools?: number;
  toolMs?: number;
  retries?: number;
  children?: number;
  changed?: number;
  added?: number;
  removed?: number;
  errors?: number;
  approvals?: number;
}
export interface CodexSnapshot {
  id: string;
  threadId?: string;
  turnId?: string;
  state: string;
  label: string;
  startedAt: number;
  updatedAt: number;
  terminal: boolean;
  metrics?: CodexMetrics;
}
export interface QuotaWindow {
  usedPercent: number;
  windowDurationMins?: number;
  resetsAt?: number;
}
type Limits = { primary?: QuotaWindow; secondary?: QuotaWindow; spendControlReached?: boolean; rateLimitReachedType?: string; limitId?:string };
export function quotaWindows(rate?: Limits) {
  if (!rate || (rate.limitId && rate.limitId !== "codex")) return;
  const windows = plan<QuotaWindow[]>("cx-limits", { primary: rate.primary, secondary: rate.secondary });
  return windows.length ? windows : undefined;
}

// Both stdio and the optional desktop observer use the same reducer. Only
// numeric summaries survive. Missing usage never falls back to activity counts.
export function observe(target: { metrics?: CodexMetrics }, event: "usage" | "tool" | "diff" | "plan" | "error" | "approval", data?: unknown) {
  if (event === "plan") {
    if (!Array.isArray(data) || data.length > 1000) return;
    data = data.map(step => step?.status);
  }
  if (event === "diff" && (typeof data !== "string" || data.length > 512 * 1024)) data = undefined;
  try {
    const next = plan<CodexMetrics>("cx-monitor", [target.metrics, event, data]);
    target.metrics = Object.keys(next).length ? next : undefined;
  } catch {
    // A malformed optional update cannot prevent a terminal event or approval.
  }
}

export interface Item {
  status?: string;
  durationMs?: number;
  exitCode?: number;
  success?: boolean;
  tool?: string;
  receiverThreadIds?: string[];
  cwd?: string;
  commandActions?: Array<{type: string; path?: string}>;
  changes?: Array<{path: string}>;
  id: string;
  type: string;
  text?: string;
  phase?: string | null;
  content?: { type: string; text?: string }[];
}
export interface Turn {
  id: string;
  status: "inProgress" | "completed" | "failed" | "interrupted";
  items?: Item[];
  error?: { message?: string };
}
export interface Frame {
  method: string;
  id?: string | number;
  params: {
    threadId?: string;
    turnId?: string;
    itemId?: string;
    turn?: Turn;
    item?: Item;
    delta?: string;
    command?: string;
    reason?: string;
    cwd?: string;
    availableDecisions?: unknown[];
    networkApprovalContext?: unknown;
    loginId?: string;
    success?: boolean;
    requestId?: string | number;
    error?: { message?: string };
    willRetry?: boolean;
    rateLimits?: Limits;
    tokenUsage?: unknown;
    plan?: Array<{status:string}>;
    diff?: string;
  };
}

export interface Channel {
  request<T>(method: string, params?: unknown): Promise<T>;
  reply(id: number | string, result: unknown): void;
  close(): void | Promise<void>;
}
export function rpcError(message: string, code?: number): CodexError {
  return new CodexError(plan<CXKey>("rpc-error", [message, code]), code);
}

export class Stdio implements Channel {
  private proc: ChildProcessWithoutNullStreams;
  private exited: Promise<void>;
  private seq = 0;
  private closed = false;
  private pending = new Map<number, { finish: (result: unknown, err?: CodexError) => void }>();
  constructor(
    readonly runtime: Runtime,
    onFrame: (msg: Frame) => void,
    private onDisconnect: () => void
  ) {
    const child = (this.proc = spawn(
      runtime.path,
      ["app-server", "--listen", "stdio://", "--forced-login-method", "chatgpt"],
      { cwd: tmpdir(), env: runtimeEnv(), windowsHide: true, shell: false, stdio: "pipe" }
    ));
    // Drain stderr without recording tool text, credentials or protocol transcripts.
    child.stderr.resume();
    const lost = () => this.shutdown(true);
    this.exited = new Promise((resolve) => child.once("close", () => resolve()));
    child.once("error", lost);
    child.once("close", lost);
    child.stdin.on("error", lost);
    child.stdout.on("error", lost);
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    lines.on("line", (line) => {
      if (this.closed) return;
      let packet;
      try {
        packet = JSON.parse(line);
      } catch {
        return;
      }
      if (!packet || typeof packet !== "object") return;
      const method = typeof packet.method === "string" ? packet.method : "";
      const response = !method && typeof packet.id === "number" ? this.pending.get(packet.id) : undefined;
      if (method) putText(method);
      const action = kernel().wire(method.length, +(packet.params?.item?.type === "reasoning"),
        typeof packet.id === "number" ? packet.id : 0, this.seq, +!!response);
      if (method) eraseText(method.length);
      if (action === 1) {
        const msg: Frame = { method: packet.method, id: packet.id, params: packet.params || {} };
        try {
          onFrame(msg);
        } catch {
          lost();
        }
      } else if (action === 2 && response) {
        const error = packet.error;
        response.finish(packet.result, error ? rpcError(String(error.message), error.code) : undefined);
      }
    });
    lines.once("close", lost);
  }
  private send(data: object) {
    if (this.closed || this.proc.stdin.destroyed) throw new CodexError("disconnected");
    this.proc.stdin.write(JSON.stringify(data) + "\n", "utf8");
  }
  async initialize() {
    await this.request("initialize", {
      clientInfo: { name: "bigbboy_agent_pulse_ui", title: "BigBBoy Agent Pulse UI", version: "0.16.0" },
      capabilities: {
        experimentalApi: false,
        optOutNotificationMethods: [
          "item/reasoning/textDelta",
          "item/reasoning/summaryPartAdded",
          "item/reasoning/summaryTextDelta",
          "rawResponseItem/completed",
        ],
      },
    });
    this.send({ method: "initialized" });
  }
  request<T>(method: string, params: unknown = {}): Promise<T> {
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(
        () => finish(null, new ResponseTimeout()),
        method.startsWith("thread/") ? 60000 : 30000
      );
      const finish = (result: unknown, error?: CodexError) => {
        clearTimeout(timer);
        this.pending.delete(id);
        if (error) reject(error);
        else resolve(result as T);
      };
      this.pending.set(id, { finish });
      try {
        this.send({ method, params, id });
      } catch {
        finish(null, new CodexError("disconnected"));
      }
    });
  }
  reply(id: string | number, result: unknown) {
    this.send(
      result === undefined
        ? { id, error: { code: -32601, message: "Unsupported client request" } }
        : { id, result }
    );
  }
  private shutdown(unexpected: boolean) {
    if (this.closed) return;
    this.closed = true;
    for (const p of this.pending.values()) p.finish(null, new CodexError("disconnected"));
    if (!this.proc.stdin.destroyed) this.proc.stdin.end();
    // EOF is the normal shutdown path. Only reap our own unresponsive child.
    if (this.proc.pid && this.proc.exitCode === null && this.proc.signalCode === null) {
      const child = this.proc;
      const reap = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill();
      }, 5000);
      child.once("exit", () => clearTimeout(reap));
    }
    if (unexpected) this.onDisconnect();
  }
  close() {
    this.shutdown(false);
    return this.exited;
  }
}

export interface Account {
  key: string;
  plan: string;
  allowed: boolean | null;
  limits?: QuotaWindow[];
}
export async function account(channel: Channel, confirm = false): Promise<Account> {
  const read = () => channel.request<{
    account?: { type: string; planType?: string; email?: string; workspaceName?: string };
    userId?: string;
  }>("account/read", { refreshToken: false });
  const a = await read();
  const verify = (r: typeof a, confirmation = false, same = true) => {
    const verdict = kernel().account_gate(+!!r.account, +(r.account?.type === "chatgpt"), +!!(r.userId || r.account?.email), +confirmation, +same);
    if (verdict) throw new CodexError(verdict === 1 ? "signIn" : verdict === 2 ? "provider" : "account");
  };
  verify(a);
  const user = a.userId || a.account!.email;
  let sameWorkspace = true;
  type Rate = {
    accountId?: string;
    ordinaryUsageAllowed?: boolean | null;
    rateLimits?: Limits;
    rateLimitsByLimitId?: Record<string, Limits>;
  };
  const limits = () => channel.request<Rate>("account/rateLimits/read", null);
  let r = await limits();
  // The public API supplies the user and workspace in separate replies. Reject a
  // mixed snapshot if the login changed while the limits request was outstanding.
  if (confirm) {
    const end = await read();
    verify(end, true, (end.userId || end.account?.email) === user && end.account?.workspaceName === a.account?.workspaceName);
    // account/read has no stable workspace ID. Close this bounded check with the
    // workspace-bearing endpoint, including for accounts with no workspace name.
    const last = await limits();
    sameWorkspace = !!last.accountId?.trim() && last.accountId === r.accountId;
    r = last;
  }
  const workspace = r.accountId || a.account!.workspaceName;
  const limit = r.rateLimits;
  const usage = kernel().quota(+!!workspace?.trim(), +sameWorkspace,
    +!!(limit?.spendControlReached || limit?.rateLimitReachedType),
    r.ordinaryUsageAllowed === true ? 1 : r.ordinaryUsageAllowed === false ? 0 : -1);
  if (usage === -2) throw new CodexError("account");
  const allowed = usage < 0 ? null : usage === 1;
  const windows = quotaWindows(r.rateLimitsByLimitId?.codex ?? limit);
  // Never store raw account identifiers or credentials.
  return {
    key: hashId(JSON.stringify([user, workspace])),
    plan: a.account!.planType || "ChatGPT",
    allowed,
    ...(windows ? { limits: windows } : {}),
  };
}
