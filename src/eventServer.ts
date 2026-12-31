import { kernel, plan, words, lineWindow } from "./pulseKernel";
import { redactExportText } from "./v24Guard";
import * as http from "http";
import { randomUUID } from "crypto";
import * as fs from "fs";
import {
  AgentProfile,
  ConstellationEvent,
  hexToRgbString,
  pickPaletteColor,
  sanitizeAvatarUrl,
} from "./types";

export interface EventServerCallbacks {
  getVersion: () => string;
  getAuthToken: () => string;
  getAgents: () => AgentProfile[];
  onSyncAgents: (agents: AgentProfile[], replace: boolean) => Promise<void> | void;
  onEvent: (event: ConstellationEvent) => void;
  onReceipt?: (token: string, payload: unknown) => number;
  acceptExternal?: (event: ConstellationEvent) => boolean;
  onStatusChange?: () => void;
  getTelemetry?: (nodePath?: string) => unknown;
  getGraphContext?: (nodePath: string) => unknown;
  getJsonlPath?: () => string | null;
  getDiagnostics: () => {
    vaultNotesCount: number;
    attachedGraphViews: number;
    nativeNodesCount: number;
    activeAgents: string[];
    coordTier: string;
    jsonlPath: string;
  };
}

interface RawAgentPayload {
  id?: string;
  bot_id?: string;
  name?: string;
  bot_name?: string;
  duty?: string;
  role?: string;
  avatar?: string;
  avatarUrl?: string;
  avatar_url?: string;
  color?: string;
  aliases?: string[];
}

// Node owns HTTP, URL parsing, authentication material and backpressure.
// The policy sees only the path, request verb and Origin.
function accepted(list: ConstellationEvent[]) {
  const ids = words(list.length);
  for (let i = 0; i < list.length; i++) {
    const id = list[i]?.bot_id;
    ids[i] = typeof id === "string" ? id.trim().length : 0;
  }
  const n = kernel().accepted(list.length);
  const events: ConstellationEvent[] = [];
  for (let i = 0; i < n; i++) {
    const ev = list[ids[i]];
    if (ev.avatar_url) ev.avatar_url = sanitizeAvatarUrl(ev.avatar_url);
    if (ev.avatar) ev.avatar = sanitizeAvatarUrl(ev.avatar);
    events.push(ev);
  }
  return events;
}

const JSONL_CHUNK_BYTES = 256 * 1024;
const JSONL_MAX_SKIP_BYTES = 4 * 1024 * 1024;

export class ConstellationEventServer {
  private server: http.Server | null = null;
  private sseClients = new Set<http.ServerResponse>();
  private jsonlOffset = 0;
  private jsonlSkipping = false;
  private jsonlTimer: ReturnType<typeof setInterval> | null = null;
  private boundPort = 0;
  private instanceId = "";
  private lastError = "";
  private lastPacketAt = 0;
  private callbacks: EventServerCallbacks;

  // Optional read-only JSONL file tailing
  private jsonlPath = "";

  constructor(callbacks: EventServerCallbacks) {
    this.callbacks = callbacks;
  }

  private identity() {
    return {
      plugin: "bigbboy-agent-pulse-ui", version: this.callbacks.getVersion(),
      port: this.boundPort, instanceId: this.instanceId,
      authEnabled: Boolean(this.callbacks.getAuthToken().trim()),
    };
  }

  // Use the actual HTTP routes and auth middleware, never application activity.
  // A fresh binding owns a fresh id. No credentials on standalone health checks.
  public async checkLoopback(port: number, pulse: boolean,
    readHealth?: () => Promise<{ status: number; json: unknown }>): Promise<void> {
    const server = this.server;
    const identity = this.identity();
    const current = () => !!server?.listening && this.server === server &&
      this.instanceId === identity.instanceId && this.boundPort === port && port > 0;
    if (!current()) throw new Error(this.lastError || "HTTP offline");
    const matches = (status: number, data: unknown, probeId: string | null) => {
      if (!current() || !data || typeof data !== "object") return false;
      const { ok, plugin, version, port, instanceId, authEnabled, probeId: echoed, selfCheck } = data as Record<string, unknown>;
      const receipt = { ok, plugin, version, port, instanceId, authEnabled, probeId: echoed, selfCheck };
      return plan<boolean>("host-match", { ...identity, status, probeId, receipt });
    };
    // The plain, credential-free status button uses Obsidian's HTTP client.
    // The authenticated round trip below needs control of socket reuse.
    if (!pulse && readHealth) {
      const response = await readHealth();
      if (!matches(response.status, response.json, null)) throw new Error("/health · HTTP " + response.status);
      return;
    }
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const exchange = (probeId: string | null) => new Promise<void>((resolve, reject) => {
      const path = probeId ? "/event" : "/health";
      const invalid = new Error(path + " · unverifiable");
      const req = http.request({ host: "127.0.0.1", port, agent, path, method: probeId ? "POST" : "GET" }, res => {
        let raw = "";
        res.setEncoding("utf8");
        res.on("data", chunk => {
          raw += chunk;
          if (raw.length > 8192) res.destroy(invalid);
        });
        res.on("error", () => reject(invalid));
        res.on("end", () => {
          if (res.statusCode !== 200) return reject(new Error(path + " · HTTP " + res.statusCode));
          try {
            if (matches(res.statusCode, JSON.parse(raw), probeId)) resolve();
            else reject(invalid);
          } catch { reject(invalid); }
        });
      });
      req.on("error", () => reject(invalid));
      req.setTimeout(3000, () => req.destroy(invalid));
      req.setHeader("X-Pulse-Check", "1");
      if (probeId) {
        // Bind authorization to the previously verified TCP connection.
        req.once("socket", socket => {
          if (!current() || !req.reusedSocket || socket.destroyed) return req.destroy(invalid);
          try {
            const token = this.callbacks.getAuthToken().trim();
            if (token) req.setHeader("Authorization", "Bearer " + token);
            req.setHeader("Content-Type", "application/json");
            req.end(JSON.stringify({ selfCheck: true, instanceId: identity.instanceId, probeId }));
          } catch { req.destroy(invalid); }
        });
      } else req.end();
    });
    try {
      await exchange(null);
      if (pulse && current()) await exchange(randomUUID());
      if (!current()) throw new Error("HTTP offline");
    } finally { agent.destroy(); }
  }

  public start(port: number, settled?: (ok: boolean) => void): void {
    this.stopServerOnly();
    this.lastError = "";

    this.instanceId = randomUUID();
    const server = http.createServer((req, res) => {
      if (server !== this.server) return res.destroy();
      const [route, needsAuth, maxBytes, allow] = plan<[string, boolean, number, boolean]>("route", [
        req.method || "", (req.url || "/").split("?")[0], String(req.headers.origin || "").toLowerCase()
      ]);
      if (allow && req.headers.origin) {
        res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
        res.setHeader("Vary", "Origin");
      }
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Pulse-Token");

      if (route === "options") {
        res.statusCode = 204;
        res.end();
        return;
      }

      if (route === "health") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        const diag = req.headers["x-pulse-check"] === "1" ? {} : {
          ...this.callbacks.getDiagnostics(),
          lastPacketAt: this.lastPacketAt, agentsCount: this.callbacks.getAgents().length,
        };
        res.end(JSON.stringify({ ...diag, ...this.identity(), ok: true }));
        return;
      }

      if (route === "agents") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(
          JSON.stringify({
            ok: true,
            agents: this.callbacks.getAgents(),
          })
        );
        return;
      }

      // A task bearer can only update that task. Never let one fall through to legacy routes.
      const scoped = /^Bearer\s+(bbp12\..*)$/i.exec(req.headers.authorization || "");
      if (scoped) {
        if (route !== "event" || !this.callbacks.onReceipt) { res.statusCode=403; res.end(); return; }
        this.readJsonBody(req,res,maxBytes,parsed=>{
          const status = this.callbacks.onReceipt!(scoped[1],parsed);
          res.statusCode = status;
          if(status===200) this.lastPacketAt=Date.now();
          res.setHeader("Content-Type","application/json; charset=utf-8");
          res.end(JSON.stringify({ok:status===200}));
        });
        return;
      }
      const configuredToken = this.callbacks.getAuthToken().trim();
      if (configuredToken && needsAuth) {
        const authHeader = String(req.headers.authorization || "");
        const xToken = String(req.headers["x-pulse-token"] || "");
        const rawUrl = req.url || "";
        const qIdx = rawUrl.indexOf("?");
        const qToken = qIdx >= 0 ? new URLSearchParams(rawUrl.slice(qIdx + 1)).get("token") || "" : "";
        const bearer = authHeader.toLowerCase().startsWith("bearer ")
          ? authHeader.slice(7).trim()
          : "";
        if (bearer !== configuredToken && xToken.trim() !== configuredToken && qToken.trim() !== configuredToken) {
          res.statusCode = 401;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ ok: false, error: "unauthorized" }));
          return;
        }
      }

      if (route === "telemetry") {
        const rawUrl = req.url || "/telemetry";
        const qIdx = rawUrl.indexOf("?");
        let nodeParam: string | undefined;
        if (qIdx >= 0) {
          const params = new URLSearchParams(rawUrl.slice(qIdx + 1));
          const n = params.get("node");
          if (n && n.trim()) nodeParam = n.trim();
        }
        const payload = this.callbacks.getTelemetry
          ? this.callbacks.getTelemetry(nodeParam)
          : { ok: true, summary: null, nodes: {} };
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify(payload));
        return;
      }

      if (route === "context") {
        const rawUrl = req.url || "/graph/context";
        const qIdx = rawUrl.indexOf("?");
        const nodeParam = qIdx >= 0 ? (new URLSearchParams(rawUrl.slice(qIdx + 1)).get("node") || "").trim() : "";
        const ctx = nodeParam && this.callbacks.getGraphContext ? this.callbacks.getGraphContext(nodeParam) : null;
        res.statusCode = ctx ? 200 : 404;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify(ctx ? { ok: true, context: ctx } : { ok: false, error: "node_not_found" }));
        return;
      }

      if (route === "stream") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        res.write(`data: ${JSON.stringify({ type: "connected", ts: Date.now() })}\n\n`);
        this.sseClients.add(res);
        req.on("close", () => {
          this.sseClients.delete(res);
        });
        return;
      }

      if (route === "sync") {
        this.readJsonBody(req, res, maxBytes, async parsed => {
          const obj = parsed as { agents?: RawAgentPayload[]; replace?: boolean } | RawAgentPayload[];
          const list = Array.isArray(obj) ? obj : Array.isArray(obj.agents) ? obj.agents : [];
          const replace = !Array.isArray(obj) && Boolean(obj.replace);

          const normalized: AgentProfile[] = [];
          list.forEach((item, idx) => {
            const id = String(item.id || item.bot_id || "").trim();
            if (!id) return;
            const pal = pickPaletteColor(idx);
            const color =
              typeof item.color === "string" && item.color.trim().startsWith("#")
                ? item.color.trim()
                : pal.color;
            normalized.push({
              id,
              name: String(item.name || item.bot_name || id).trim(),
              duty: String(item.duty || item.role || "").trim(),
              avatarUrl: sanitizeAvatarUrl(item.avatarUrl || item.avatar_url || item.avatar),
              color,
              accentRgb: hexToRgbString(color),
              aliases: Array.isArray(item.aliases) ? item.aliases.map(String) : undefined,
            });
          });

          await this.callbacks.onSyncAgents(normalized, replace);
          this.lastPacketAt = Date.now();
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(
            JSON.stringify({
              ok: true,
              synced: normalized.length,
              total: this.callbacks.getAgents().length,
            })
          );
        });
        return;
      }

      if (route === "event") {
        this.readJsonBody(req, res, maxBytes, parsed => {
          const probe = parsed as { selfCheck?: boolean; instanceId?: string; probeId?: string };
          if (probe?.selfCheck === true || req.headers["x-pulse-check"] === "1") {
            const ok = server === this.server && probe?.selfCheck === true && probe.instanceId === this.instanceId &&
              typeof probe.probeId === "string" && /^[a-f0-9-]{36}$/.test(probe.probeId);
            res.statusCode = ok ? 200 : 400;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify(ok ? { ...this.identity(), ok, selfCheck: true, probeId: probe.probeId } : { ok }));
            return;
          }
          const [ev] = accepted([parsed as ConstellationEvent]);
          if (!ev) {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ ok: false, error: "bot_id is required" }));
            return;
          }
          if(this.callbacks.acceptExternal?.(ev)===false){res.statusCode=403;res.end();return;}
          this.callbacks.onEvent(ev);
          this.lastPacketAt = Date.now();
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ ok: true }));
        });
        return;
      }

      if (route === "batch") {
        this.readJsonBody(req, res, maxBytes, parsed => {
          const obj = parsed as { events?: ConstellationEvent[] } | ConstellationEvent[];
          const list = Array.isArray(obj) ? obj : Array.isArray(obj.events) ? obj.events : [];
          const events = accepted(list).filter(e=>this.callbacks.acceptExternal?.(e)!==false);
          for (const ev of events) this.callbacks.onEvent(ev);
          this.lastPacketAt = Date.now();
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ ok: true, accepted: events.length }));
        });
        return;
      }

      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ ok: false, error: "not_found" }));
    });

    this.server = server;
    const finish = (err?: Error) => {
      if (server !== this.server) {
        if (server.listening) server.close();
        return;
      }
      const addr = server.address();
      this.boundPort = !err && addr && typeof addr !== "string" ? addr.port : 0;
      this.lastError = err?.message || "";
      this.callbacks.onStatusChange?.();
      settled?.(this.isListening());
      settled = undefined;
    };
    server.on("error", finish);
    try { server.listen(port, "127.0.0.1", () => finish()); }
    catch (err) { finish(err as Error); }
  }

  public configureJsonlTail(filePath: string): void {
    const clean = (filePath || "").trim();
    if (clean === this.jsonlPath) return;
    this.stopJsonlTail();
    this.jsonlPath = clean;
    if (!clean) return;

    try {
      if (fs.existsSync(clean)) {
        const stat = fs.statSync(clean);
        this.jsonlOffset = stat.size;
      } else {
        this.jsonlOffset = 0;
      }
    } catch {
      this.jsonlOffset = 0;
    }

    this.jsonlTimer = setInterval(() => {
      this.pollJsonlTail();
    }, 1000);
  }

  private pollJsonlTail(): void {
    if (!this.jsonlPath) return;
    try {
      if (!fs.existsSync(this.jsonlPath)) return;
      const stat = fs.statSync(this.jsonlPath);
      if (stat.size < this.jsonlOffset) {
        this.jsonlOffset = 0;
        this.jsonlSkipping = false;
      }
      if (stat.size <= this.jsonlOffset) return;

      const bytesToRead = Math.min(stat.size - this.jsonlOffset, JSONL_CHUNK_BYTES);
      const fd = fs.openSync(this.jsonlPath, "r");
      try {
        const buf = Buffer.alloc(bytesToRead);
        const readLen = fs.readSync(fd, buf, 0, bytesToRead, this.jsonlOffset);
        const slice = buf.subarray(0, readLen);
        const part = lineWindow(slice, this.jsonlSkipping, 0, JSONL_CHUNK_BYTES);
        if (!part.end) {
          // If a single line exceeds 256KB, scan forward to the next newline (or cap skip) so jsonlOffset never wedges!
          if (readLen >= JSONL_CHUNK_BYTES) {
            let scanPos = this.jsonlOffset + readLen;
            const scanLimit = Math.min(stat.size, this.jsonlOffset + JSONL_MAX_SKIP_BYTES);
            const scanBuf = Buffer.alloc(64 * 1024);
            while (scanPos < scanLimit) {
              const step = Math.min(scanBuf.length, scanLimit - scanPos);
              const n = fs.readSync(fd, scanBuf, 0, step, scanPos);
              if (n <= 0) break;
              const nl = scanBuf.subarray(0, n).indexOf(0x0a);
              if (nl >= 0) {
                this.jsonlSkipping = false;
                this.jsonlOffset = scanPos + nl + 1;
                return;
              }
              scanPos += n;
            }
            this.jsonlSkipping = true;
            this.jsonlOffset = scanPos;
          }
          return;
        }
        this.jsonlOffset += part.end;
        this.jsonlSkipping = false;
        const text = slice.subarray(part.start, part.end).toString("utf-8");
        const lines = text.split(/\r?\n/);
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const ev = JSON.parse(trimmed) as ConstellationEvent;
            const [clean] = accepted([ev]);
            if (clean && this.callbacks.acceptExternal?.(clean)!==false) {
              this.callbacks.onEvent(clean);
              this.lastPacketAt = Date.now();
            }
          } catch {
            // Skip malformed partial lines safely
          }
        }
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      // Read-only watcher never crashes the plugin
    }
  }

  private stopJsonlTail(): void {
    if (this.jsonlTimer !== null) {
      clearInterval(this.jsonlTimer);
      this.jsonlTimer = null;
    }
    this.jsonlPath = "";
    this.jsonlOffset = 0;
    this.jsonlSkipping = false;
  }

  private readJsonBody(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    maxBytes: number,
    onParsed: (data: unknown) => void | Promise<void>
  ): void {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let tooLarge = false;

    req.on("data", (chunk: Buffer) => {
      if (tooLarge) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        tooLarge = true;
        res.statusCode = 413;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ ok: false, error: "payload_too_large" }));
        return;
      }
      chunks.push(buf);
    });

    req.on("end", () => {
      if (tooLarge) return;
      try {
        const body = chunks.length > 0 ? Buffer.concat(chunks).toString("utf-8") : "";
        const parsed: unknown = body ? JSON.parse(body) : {};
        void Promise.resolve(onParsed(parsed)).catch(() => {
          if (!res.writableEnded) {
            res.statusCode = 500;
            res.end(JSON.stringify({ ok: false, error: "internal_error" }));
          }
        });
      } catch {
        res.statusCode = 400;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ ok: false, error: "invalid_json" }));
      }
    });
  }

  private stopServerOnly(): void {
    for (const client of this.sseClients) {
      try {
        client.end();
      } catch {
        // ignore client close errors
      }
    }
    this.sseClients.clear();
    if (this.server) {
      try {
        this.server.close();
        (this.server as unknown as { closeAllConnections?: () => void }).closeAllConnections?.();
      } catch {
        // ignore close errors
      }
      this.server = null;
    }
    this.boundPort = 0;
  }

  public stop(): void {
    this.stopServerOnly();
    this.stopJsonlTail();
  }

  public isListening(): boolean {
    return this.boundPort > 0 && !!this.server?.listening;
  }

  public getBoundPort(): number {
    return this.boundPort;
  }

  public getLastError(): string {
    return this.lastError;
  }

  public getLastPacketAt(): number {
    return this.lastPacketAt;
  }

  public getJsonlStatus(): { enabled: boolean; path: string; offset: number } {
    return {
      enabled: Boolean(this.jsonlPath),
      path: this.jsonlPath,
      offset: this.jsonlOffset,
    };
  }

  public broadcastStreamEvent(evt: Record<string, unknown>): void {
    if (this.sseClients.size === 0) return;
    const clean = plan<Record<string, unknown>>("stream", {
      type: evt.type, ts: evt.ts, node: evt.node, done: evt.done, total: evt.total, count: evt.count,
      bot_id: evt.bot_id, state: evt.state, target_path: evt.target_path
    });
    for (const key of Object.keys(clean)) if (typeof clean[key] === "string") clean[key] = redactExportText(clean[key] as string);
    const chunk = `data: ${JSON.stringify(clean)}\n\n`;
    for (const client of this.sseClients) {
      try {
        client.write(chunk);
      } catch {
        this.sseClients.delete(client);
      }
    }
  }

}
