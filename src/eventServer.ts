import * as http from "http";
import * as fs from "fs";
import * as path from "path";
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

function isAllowedOrigin(origin: string | undefined): string | null {
  if (!origin) return null;
  const lower = origin.toLowerCase();
  if (
    lower === "app://obsidian.md" ||
    lower === "capacitor://localhost" ||
    lower.startsWith("http://127.0.0.1") ||
    lower.startsWith("http://localhost")
  ) {
    return origin;
  }
  return null;
}

const JSONL_CHUNK_BYTES = 256 * 1024;
const JSONL_MAX_SKIP_BYTES = 4 * 1024 * 1024;

export class ConstellationEventServer {
  private server: http.Server | null = null;
  private sseClients = new Set<http.ServerResponse>();
  private jsonlTimer: ReturnType<typeof setInterval> | null = null;
  private jsonlOffset = 0;
  private boundPort = 0;
  private lastError = "";
  private lastPacketAt = 0;
  private callbacks: EventServerCallbacks;

  // Optional read-only JSONL file tailing
  private jsonlPath = "";

  constructor(callbacks: EventServerCallbacks) {
    this.callbacks = callbacks;
  }

  public start(port: number): void {
    this.stopServerOnly();
    this.lastError = "";

    const server = http.createServer((req, res) => {
      const allowed = isAllowedOrigin(req.headers.origin);
      if (allowed) {
        res.setHeader("Access-Control-Allow-Origin", allowed);
        res.setHeader("Vary", "Origin");
      }
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Pulse-Token");

      if (req.method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }

      const urlPath = (req.url || "/").split("?")[0];

      if (req.method === "GET" && urlPath === "/health") {
        const diag = this.callbacks.getDiagnostics();
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(
          JSON.stringify({
            ok: true,
            plugin: "bigbboy-agent-pulse-ui",
            version: this.callbacks.getVersion(),
            port: this.boundPort,
            authEnabled: Boolean(this.callbacks.getAuthToken().trim()),
            lastPacketAt: this.lastPacketAt,
            agentsCount: this.callbacks.getAgents().length,
            ...diag,
          })
        );
        return;
      }

      if (req.method === "GET" && urlPath === "/agents") {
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

      const configuredToken = this.callbacks.getAuthToken().trim();
      const needsAuth =
        req.method === "POST" ||
        urlPath === "/telemetry" ||
        urlPath === "/graph/context" ||
        urlPath === "/stream";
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

      if (req.method === "GET" && urlPath === "/telemetry") {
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

      if (req.method === "GET" && urlPath === "/graph/context") {
        const rawUrl = req.url || "/graph/context";
        const qIdx = rawUrl.indexOf("?");
        const nodeParam = qIdx >= 0 ? (new URLSearchParams(rawUrl.slice(qIdx + 1)).get("node") || "").trim() : "";
        const ctx = nodeParam && this.callbacks.getGraphContext ? this.callbacks.getGraphContext(nodeParam) : null;
        res.statusCode = ctx ? 200 : 404;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify(ctx ? { ok: true, context: ctx } : { ok: false, error: "node_not_found" }));
        return;
      }

      if (req.method === "GET" && urlPath === "/stream") {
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

      if (req.method === "POST" && urlPath === "/agents/sync") {
        this.readJsonBody(req, res, 2 * 1024 * 1024, async (parsed) => {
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

      if (req.method === "POST" && urlPath === "/event") {
        this.readJsonBody(req, res, 512 * 1024, (parsed) => {
          const ev = parsed as ConstellationEvent;
          if (!ev || typeof ev.bot_id !== "string" || !ev.bot_id.trim()) {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ ok: false, error: "bot_id is required" }));
            return;
          }
          if (ev.avatar_url) ev.avatar_url = sanitizeAvatarUrl(ev.avatar_url);
          if (ev.avatar) ev.avatar = sanitizeAvatarUrl(ev.avatar);
          this.callbacks.onEvent(ev);
          this.lastPacketAt = Date.now();
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ ok: true }));
        });
        return;
      }

      if (req.method === "POST" && urlPath === "/events/batch") {
        this.readJsonBody(req, res, 1024 * 1024, (parsed) => {
          const obj = parsed as { events?: ConstellationEvent[] } | ConstellationEvent[];
          const list = Array.isArray(obj) ? obj : Array.isArray(obj.events) ? obj.events : [];
          let accepted = 0;
          for (const ev of list) {
            if (!ev || typeof ev.bot_id !== "string" || !ev.bot_id.trim()) continue;
            if (ev.avatar_url) ev.avatar_url = sanitizeAvatarUrl(ev.avatar_url);
            if (ev.avatar) ev.avatar = sanitizeAvatarUrl(ev.avatar);
            this.callbacks.onEvent(ev);
            accepted++;
          }
          this.lastPacketAt = Date.now();
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ ok: true, accepted }));
        });
        return;
      }

      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ ok: false, error: "not_found" }));
    });

    server.on("error", (err: NodeJS.ErrnoException) => {
      this.lastError = err.message || String(err);
      this.boundPort = 0;
      this.callbacks.onStatusChange?.();
    });

    server.listen(port, "127.0.0.1", () => {
      this.boundPort = port;
      this.lastError = "";
      this.callbacks.onStatusChange?.();
    });

    this.server = server;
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
      }
      if (stat.size <= this.jsonlOffset) return;

      const bytesToRead = Math.min(stat.size - this.jsonlOffset, JSONL_CHUNK_BYTES);
      const fd = fs.openSync(this.jsonlPath, "r");
      try {
        const buf = Buffer.alloc(bytesToRead);
        const readLen = fs.readSync(fd, buf, 0, bytesToRead, this.jsonlOffset);
        const slice = buf.subarray(0, readLen);
        const lastNl = slice.lastIndexOf(0x0a);

        if (lastNl < 0) {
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
                this.jsonlOffset = scanPos + nl + 1;
                return;
              }
              scanPos += n;
            }
            this.jsonlOffset = scanPos;
          }
          return;
        }

        const consumeLen = lastNl + 1;
        this.jsonlOffset += consumeLen;
        const text = slice.subarray(0, consumeLen).toString("utf-8");
        const lines = text.split(/\r?\n/);
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const ev = JSON.parse(trimmed) as ConstellationEvent;
            if (ev && typeof ev.bot_id === "string" && ev.bot_id.trim()) {
              if (ev.avatar_url) ev.avatar_url = sanitizeAvatarUrl(ev.avatar_url);
              if (ev.avatar) ev.avatar = sanitizeAvatarUrl(ev.avatar);
              this.callbacks.onEvent(ev);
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
    if (this.server) {
      try {
        this.server.close();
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
    return this.boundPort > 0;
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
    const chunk = `data: ${JSON.stringify(evt)}\n\n`;
    for (const client of this.sseClients) {
      try {
        client.write(chunk);
      } catch {
        this.sseClients.delete(client);
      }
    }
  }

  public startJsonlTailer(): void {
    this.stopJsonlTailer();
    const filePath = this.callbacks.getJsonlPath?.();
    if (!filePath) return;
    this.pollJsonlFile(filePath, true);
    this.jsonlTimer = setInterval(() => this.pollJsonlFile(filePath, false), 1200);
  }

  public stopJsonlTailer(): void {
    if (this.jsonlTimer) {
      clearInterval(this.jsonlTimer);
      this.jsonlTimer = null;
    }
    for (const client of this.sseClients) {
      try { client.end(); } catch { /* ignore */ }
    }
    this.sseClients.clear();
  }

  private pollJsonlFile(filePath: string, initialCatchup: boolean): void {
    try {
      if (!fs.existsSync(filePath)) return;
      const st = fs.statSync(filePath);
      if (st.size < this.jsonlOffset) this.jsonlOffset = 0;
      if (st.size === this.jsonlOffset) return;
      const startPos = initialCatchup ? Math.max(0, st.size - 16384) : this.jsonlOffset;
      const fd = fs.openSync(filePath, "r");
      const buf = Buffer.alloc(st.size - startPos);
      fs.readSync(fd, buf, 0, buf.length, startPos);
      fs.closeSync(fd);
      this.jsonlOffset = st.size;
      const lines = buf.toString("utf8").split(/\r?\n/).filter((l) => l.trim().startsWith("{"));
      const slice = initialCatchup ? lines.slice(-12) : lines;
      for (const line of slice) {
        try {
          const parsed = JSON.parse(line);
          if (parsed && typeof parsed === "object" && (parsed.bot_id || parsed.bot_name || parsed.target_path)) {
            this.callbacks.onEvent(parsed);
          }
        } catch {
          // Ignore malformed JSONL line
        }
      }
    } catch {
      // Ignore transient file read error
    }
  }
}
