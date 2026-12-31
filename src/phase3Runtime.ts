import { kernel, floats } from "./pulseKernel";
/**
 * Phase 3 runtime — read-only local engineering radar. Node builtins (fs, os, net, child_process)
 * are loaded lazily inside functions, never via top-level static "node:*" imports, so browser
 * test bundles stay clean. When Node is unavailable every probe degrades to "unknown".
 * No network calls beyond loopback TCP connects to configured local ports; no writes anywhere.
 */
import {
  channelAvatars,
  cpuPercentBetween,
  diffHotSnapshot,
  emptyRadarSnapshot,
  judgeResources,
  matchProcesses,
  parseChannelEvents,
  parseGitStatus,
  parseGithubSnapshot,
  parseHostsSnapshot,
  parsePortList,
  parseTestSummary,
  phase3On,
  type HotFileEntry,
  type Phase3Avatar,
  type Phase3SettingsLike,
  type RadarSnapshot,
} from "./phase3Radar";

type Req = (id: string) => unknown;
function nodeRequire(): Req | null {
  const g = globalThis as unknown as { require?: Req; process?: { getBuiltinModule?: (id: string) => unknown } };
  if (typeof g.require === "function") return g.require;
  const gbm = g.process?.getBuiltinModule;
  if (typeof gbm === "function") return (id: string) => gbm.call(g.process, id);
  return typeof require === "function" ? (require as unknown as Req) : null;
}
function mod<T>(id: string): T | null {
  try {
    const r = nodeRequire();
    return r ? (r(id) as T) : null;
  } catch {
    return null;
  }
}

interface FsLike {
  promises: {
    readFile(p: string, enc: string): Promise<string>;
    readdir(p: string, o: { withFileTypes: true }): Promise<Array<{ name: string; isDirectory(): boolean }>>;
    stat(p: string): Promise<{ mtimeMs: number; size: number }>;
    statfs?(p: string): Promise<{ bavail: number; blocks: number; bsize: number }>;
  };
}
interface OsLike {
  cpus(): Array<{ times: { user: number; nice: number; sys: number; idle: number; irq: number } }>;
  freemem(): number;
  totalmem(): number;
  platform(): string;
}
interface NetLike {
  connect(o: { host: string; port: number }): {
    setTimeout(ms: number): void;
    on(ev: string, cb: () => void): unknown;
    destroy(): void;
  };
}
interface CpLike {
  execFile(cmd: string, args: string[], opts: { timeout: number; windowsHide: boolean; maxBuffer: number }, cb: (err: unknown, stdout: string) => void): unknown;
}

export class Phase3Runtime {
  private settings: () => Phase3SettingsLike;
  private onUpdate: () => void;
  private timer: number | null = null;
  private running = false;
  private prevCpu: { idle: number; total: number } | null = null;
  private hotPrev: Map<string, HotFileEntry> | null = null;
  private hotRecent: RadarSnapshot["hotChanges"] = [];
  public snapshot: RadarSnapshot = emptyRadarSnapshot();

  constructor(settings: () => Phase3SettingsLike, onUpdate: () => void) {
    this.settings = settings;
    this.onUpdate = onUpdate;
  }

  public start(): void {
    if (this.timer !== null) return;
    void this.poll();
    const sec = Math.max(5, this.settings().phase3PollSec ?? 15);
    this.timer = window.setInterval(() => void this.poll(), sec * 1000);
  }

  public stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }

  public restart(): void {
    this.stop();
    this.start();
  }

  private readText(p: string): Promise<string | null> {
    const fs = mod<FsLike>("fs");
    if (!fs || !p) return Promise.resolve(null);
    return fs.promises.readFile(p, "utf8").catch(() => null);
  }

  private probePort(port: number): Promise<boolean | null> {
    const net = mod<NetLike>("net");
    if (!net) return Promise.resolve(null);
    return new Promise((resolve) => {
      let done = false;
      const finish = (v: boolean) => { if (!done) { done = true; try { sock.destroy(); } catch { /* ignore */ } resolve(v); } };
      const sock = net.connect({ host: "127.0.0.1", port });
      sock.setTimeout(1500);
      sock.on("connect", () => finish(true));
      sock.on("timeout", () => finish(false));
      sock.on("error", () => finish(false));
    });
  }

  private run(cmd: string, args: string[]): Promise<string | null> {
    const cp = mod<CpLike>("child_process");
    if (!cp) return Promise.resolve(null);
    return new Promise((resolve) => {
      try {
        cp.execFile(cmd, args, { timeout: 8000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => resolve(err && !stdout ? null : String(stdout || "")));
      } catch {
        resolve(null);
      }
    });
  }

  private cpuTotals(): { idle: number; total: number } | null {
    const os = mod<OsLike>("os");
    if (!os) return null;
    const samples = os.cpus(), data = floats(Math.max(2, 5 * samples.length));
    let i = 0;
    for (const { times: t } of samples) {
      data[i++] = t.user; data[i++] = t.nice; data[i++] = t.sys; data[i++] = t.idle; data[i++] = t.irq;
    }
    kernel().cpu_times(samples.length);
    return { idle: data[0], total: data[1] };
  }

  private async scanHot(dirs: string[], now: number): Promise<void> {
    const fs = mod<FsLike>("fs");
    if (!fs) return;
    const next = new Map<string, HotFileEntry>();
    for (const dir of dirs) {
      let entries: Array<{ name: string; isDirectory(): boolean }> = [];
      try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { continue; }
      for (const e of entries.slice(0, 500)) {
        if (e.isDirectory() || e.name.startsWith(".")) continue;
        const p = dir.replace(/[\\/]+$/, "") + "/" + e.name;
        try {
          const st = await fs.promises.stat(p);
          next.set(p, { path: p, mtimeMs: st.mtimeMs, size: Number(st.size) });
        } catch { /* ignore */ }
      }
    }
    const changes = diffHotSnapshot(this.hotPrev, next, now);
    this.hotPrev = next;
    this.hotRecent = [...changes, ...this.hotRecent].filter((c) => now - c.ts < 10 * 60000).slice(0, 30);
  }

  private async listProcesses(): Promise<string[] | null> {
    const os = mod<OsLike>("os");
    if (!os) return null;
    const out = os.platform() === "win32"
      ? await this.run("tasklist", ["/fo", "csv", "/nh"])
      : await this.run("ps", ["-eo", "comm,args"]);
    if (out === null) return null;
    const lines = out.split(/\r?\n/).filter(Boolean);
    const docker = await this.run("docker", ["ps", "--format", "{{.Names}} {{.Image}}"]);
    if (docker) lines.push(...docker.split(/\r?\n/).filter(Boolean).map((l) => "docker " + l));
    return lines;
  }

  public async poll(): Promise<RadarSnapshot> {
    if (this.running) return this.snapshot;
    this.running = true;
    try {
      const s = this.settings();
      const now = Date.now();
      const snap = emptyRadarSnapshot();
      snap.available = nodeRequire() !== null;
      snap.updatedAt = now;
      if (s.phase3Enabled === false || !snap.available) {
        this.snapshot = snap;
        return snap;
      }

      if (phase3On(s, "phase3PortMonitor")) {
        for (const p of parsePortList(s.phase3Ports)) {
          snap.ports.push({ ...p, up: await this.probePort(p.port) });
        }
      }

      if (phase3On(s, "phase3GitTracker")) {
        const repo = (s.phase3RepoPath || "").trim();
        if (repo) {
          const st = await this.run("git", ["-C", repo, "--no-optional-locks", "status", "--porcelain=v1", "-b"]);
          if (st !== null) snap.git = parseGitStatus(st);
        }
        const tf = (s.phase3TestSummaryFile || "").trim();
        if (tf) {
          const txt = await this.readText(tf);
          if (txt !== null) snap.tests = parseTestSummary(txt);
        }
      }

      if (phase3On(s, "phase3ResourceRadar")) {
        const os = mod<OsLike>("os");
        const cur = this.cpuTotals();
        if (cur) {
          snap.resources.cpuPct = cpuPercentBetween(this.prevCpu, cur);
          this.prevCpu = cur;
        }
        if (os && os.totalmem() > 0) snap.resources.memPct = kernel().usage(os.freemem(), os.totalmem());
        const fs = mod<FsLike>("fs");
        const diskPath = (s.phase3DiskPath || "").trim();
        if (fs && fs.promises.statfs && diskPath) {
          try {
            const d = await fs.promises.statfs(diskPath);
            if (d.blocks > 0) {
              snap.resources.diskFreePct = Math.round((d.bavail / d.blocks) * 1000) / 10;
              snap.resources.diskFreeGb = Math.round((d.bavail * d.bsize) / 1e9 * 10) / 10;
            }
          } catch { /* path missing: unknown */ }
        }
      }
      snap.resourceVerdict = judgeResources(snap.resources, s);

      if (phase3On(s, "phase3HotDirWatcher")) {
        await this.scanHot((s.phase3HotDirs || []).map((d) => d.trim()).filter(Boolean), now);
        snap.hotChanges = this.hotRecent.slice();
      } else {
        this.hotPrev = null;
      }

      const avatars: Phase3Avatar[] = [];
      if (phase3On(s, "phase3GithubAvatar") && s.phase3GithubSnapshotFile) {
        const txt = await this.readText(s.phase3GithubSnapshotFile.trim());
        const gh = txt !== null ? parseGithubSnapshot(txt) : null;
        if (gh) avatars.push(gh);
      }
      if (phase3On(s, "phase3HostAvatars") && s.phase3HostsFile) {
        const txt = await this.readText(s.phase3HostsFile.trim());
        if (txt !== null) avatars.push(...parseHostsSnapshot(txt, now, s.phase3HostOfflineSec ?? 120));
      }
      if (phase3On(s, "phase3ProcessAvatars") && (s.phase3Processes || []).length) {
        avatars.push(...matchProcesses(s.phase3Processes, await this.listProcesses()));
      }
      if (phase3On(s, "phase3ChannelAvatars") && s.phase3ChannelEventsFile) {
        const txt = await this.readText(s.phase3ChannelEventsFile.trim());
        if (txt !== null) avatars.push(...channelAvatars(parseChannelEvents(txt), now));
      }
      snap.avatars = avatars;
      this.snapshot = snap;
      this.onUpdate();
      return snap;
    } finally {
      this.running = false;
    }
  }
}
