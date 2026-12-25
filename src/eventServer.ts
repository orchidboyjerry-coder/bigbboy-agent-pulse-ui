import * as rawHttp from "http";

interface NodeHttpError extends Error {
  code?: string;
}

interface NodeHttpRequest {
  method?: string;
  url?: string;
  on(event: "data", listener: (chunk: Uint8Array | string) => void): void;
  on(event: "end" | "error", listener: () => void): void;
  destroy(): void;
}

interface NodeHttpResponse {
  writableEnded?: boolean;
  setHeader(name: string, value: string): void;
  writeHead(statusCode: number): void;
  end(data?: string): void;
}

interface NodeHttpServer {
  on(event: "error", listener: (err: NodeHttpError) => void): void;
  on(event: "listening", listener: () => void): void;
  listen(port: number, host: string): void;
  close(): void;
}

interface NodeHttpModule {
  createServer(
    handler: (req: NodeHttpRequest, res: NodeHttpResponse) => void
  ): NodeHttpServer;
}

const httpModule = rawHttp as unknown as NodeHttpModule;
const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder("utf-8");
import type { ConstellationEvent } from "./types";

export interface SyncAgentPayload {
  id: string;
  name?: string;
  duty?: string;
  avatar_url?: string;
  avatar?: string;
  color?: string;
  aliases?: string[];
}

export interface EventServerHealthInfo {
  version: string;
  notesCount: number;
  agentsCount: number;
  activeBotId: string;
  activeBotIds: string[];
  attachedGraphs: number;
  nativeNodesCount: number;
  coordTier: string;
}

export interface EventServerHooks {
  getPort: () => number;
  getHealthInfo: () => EventServerHealthInfo;
  onEvent: (event: ConstellationEvent) => void;
  onSyncAgents: (agents: SyncAgentPayload[], replace: boolean) => void;
  onStatusChange?: (listening: boolean, message: string) => void;
}

// Allow up to 2 MiB on /agents/sync so multiple base64 data:image avatars fit comfortably
const MAX_BODY_BYTES = 2 * 1024 * 1024;

export class ConstellationEventServer {
  private server: NodeHttpServer | null = null;
  private listening = false;
  private boundPort = 18923;
  private lastError = "";
  private hooks: EventServerHooks;

  constructor(hooks: EventServerHooks) {
    this.hooks = hooks;
  }

  public isListening(): boolean {
    return this.listening;
  }

  public getBoundPort(): number {
    return this.boundPort;
  }

  public getLastError(): string {
    return this.lastError;
  }

  public start(): void {
    this.stop();
    const port = this.hooks.getPort();
    this.boundPort = port;
    this.lastError = "";

    const server = httpModule.createServer((req, res) => {
      this.handleRequest(req, res);
    });

    server.on("error", (err: NodeHttpError) => {
      this.listening = false;
      if (err.code === "EADDRINUSE") {
        this.lastError = `端口 127.0.0.1:${port} 已被占用，请在插件设置中更换端口。`;
      } else {
        this.lastError = `事件监听启动失败: ${err.message}`;
      }
      console.warn("[bigbboy-agent-pulse-ui]", this.lastError);
      this.hooks.onStatusChange?.(false, this.lastError);
      try {
        server.close();
      } catch {
        // ignore close errors
      }
      if (this.server === server) {
        this.server = null;
      }
    });

    server.on("listening", () => {
      this.listening = true;
      this.lastError = "";
      this.hooks.onStatusChange?.(true, `127.0.0.1:${port} 监听中`);
    });

    this.server = server;
    try {
      server.listen(port, "127.0.0.1");
    } catch (err) {
      this.listening = false;
      this.lastError = err instanceof Error ? err.message : String(err);
      console.warn("[bigbboy-agent-pulse-ui] listen exception:", this.lastError);
      this.hooks.onStatusChange?.(false, this.lastError);
      this.server = null;
    }
  }

  public stop(): void {
    if (this.server) {
      const s = this.server;
      this.server = null;
      this.listening = false;
      try {
        s.close();
      } catch {
        // ignore close errors
      }
      this.hooks.onStatusChange?.(false, "已停止监听");
    }
  }

  private setCorsHeaders(res: NodeHttpResponse): void {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
  }

  private readJsonBody(
    req: NodeHttpRequest,
    res: NodeHttpResponse,
    onParsed: (parsed: Record<string, unknown>) => void
  ): void {
    let body = "";
    let totalBytes = 0;
    let aborted = false;

    req.on("data", (chunk: Uint8Array | string) => {
      if (aborted) return;
      const size = typeof chunk === "string" ? utf8Encoder.encode(chunk).length : chunk.byteLength;
      totalBytes += size;
      if (totalBytes > MAX_BODY_BYTES) {
        aborted = true;
        res.writeHead(413);
        res.end(JSON.stringify({ ok: false, error: "Payload too large" }));
        req.destroy();
        return;
      }
      body += typeof chunk === "string" ? chunk : utf8Decoder.decode(chunk, { stream: true });
    });

    req.on("end", () => {
      if (aborted) return;
      try {
        const parsed = JSON.parse(body || "{}") as Record<string, unknown>;
        onParsed(parsed);
      } catch (err) {
        res.writeHead(400);
        res.end(
          JSON.stringify({
            ok: false,
            error: err instanceof Error ? err.message : "Invalid JSON",
          })
        );
      }
    });

    req.on("error", () => {
      if (!aborted && !res.writableEnded) {
        res.writeHead(400);
        res.end(JSON.stringify({ ok: false, error: "Request stream error" }));
      }
    });
  }

  private handleRequest(req: NodeHttpRequest, res: NodeHttpResponse): void {
    this.setCorsHeaders(res);

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const urlPath = (req.url || "/").split("?")[0];

    if (req.method === "GET" && urlPath === "/health") {
      const info = this.hooks.getHealthInfo();
      res.writeHead(200);
      res.end(
        JSON.stringify({
          ok: true,
          plugin: "bigbboy-agent-pulse-ui",
          version: info.version,
          mode: "native-graph-overlay",
          port: this.boundPort,
          notesCount: info.notesCount,
          agentsCount: info.agentsCount,
          activeBotId: info.activeBotId,
          activeBotIds: info.activeBotIds,
          attachedGraphs: info.attachedGraphs,
          nativeNodesCount: info.nativeNodesCount,
          coordTier: info.coordTier,
        })
      );
      return;
    }

    if (req.method === "POST" && urlPath === "/agents/sync") {
      this.readJsonBody(req, res, (parsed) => {
        const rawList = Array.isArray(parsed.agents) ? parsed.agents : [];
        const agents: SyncAgentPayload[] = [];
        for (const item of rawList) {
          if (!item || typeof item !== "object") continue;
          const rec = item as Record<string, unknown>;
          if (typeof rec.id !== "string" || !rec.id.trim()) continue;
          agents.push({
            id: rec.id.trim(),
            name: typeof rec.name === "string" ? rec.name : undefined,
            duty: typeof rec.duty === "string" ? rec.duty : undefined,
            avatar_url: typeof rec.avatar_url === "string" ? rec.avatar_url : undefined,
            avatar: typeof rec.avatar === "string" ? rec.avatar : undefined,
            color: typeof rec.color === "string" ? rec.color : undefined,
            aliases: Array.isArray(rec.aliases)
              ? rec.aliases.filter((x): x is string => typeof x === "string")
              : undefined,
          });
        }
        const replace = parsed.replace === true;
        this.hooks.onSyncAgents(agents, replace);
        res.writeHead(200);
        res.end(JSON.stringify({ ok: true, synced: agents.length, replace }));
      });
      return;
    }

    if (req.method === "POST" && urlPath === "/event") {
      this.readJsonBody(req, res, (parsed) => {
        const evt: ConstellationEvent = {
          bot_id: typeof parsed.bot_id === "string" ? parsed.bot_id : "Agent",
          bot_name: typeof parsed.bot_name === "string" ? parsed.bot_name : undefined,
          duty: typeof parsed.duty === "string" ? parsed.duty : undefined,
          avatar_url: typeof parsed.avatar_url === "string" ? parsed.avatar_url : undefined,
          avatar: typeof parsed.avatar === "string" ? parsed.avatar : undefined,
          color: typeof parsed.color === "string" ? parsed.color : undefined,
          stage: typeof parsed.stage === "string" ? parsed.stage : "processing",
          phase: typeof parsed.phase === "string" ? parsed.phase : undefined,
          direction: typeof parsed.direction === "string" ? parsed.direction : undefined,
          input_path: typeof parsed.input_path === "string" ? parsed.input_path : undefined,
          input_label: typeof parsed.input_label === "string" ? parsed.input_label : undefined,
          source_note: typeof parsed.source_note === "string" ? parsed.source_note : undefined,
          process_label:
            typeof parsed.process_label === "string" ? parsed.process_label : undefined,
          action_text: typeof parsed.action_text === "string" ? parsed.action_text : undefined,
          output_path: typeof parsed.output_path === "string" ? parsed.output_path : undefined,
          output_label: typeof parsed.output_label === "string" ? parsed.output_label : undefined,
          output_note: typeof parsed.output_note === "string" ? parsed.output_note : undefined,
          target_notes: Array.isArray(parsed.target_notes)
            ? parsed.target_notes.filter((x): x is string => typeof x === "string")
            : undefined,
          target_paths: Array.isArray(parsed.target_paths)
            ? parsed.target_paths.filter((x): x is string => typeof x === "string")
            : undefined,
          status: typeof parsed.status === "string" ? parsed.status : undefined,
          status_text: typeof parsed.status_text === "string" ? parsed.status_text : undefined,
          progress: typeof parsed.progress === "number" ? parsed.progress : undefined,
          ttl_ms: typeof parsed.ttl_ms === "number" ? parsed.ttl_ms : undefined,
          duration_ms: typeof parsed.duration_ms === "number" ? parsed.duration_ms : undefined,
          ts: typeof parsed.ts === "number" ? parsed.ts : Date.now(),
        };
        this.hooks.onEvent(evt);
        res.writeHead(200);
        res.end(JSON.stringify({ ok: true, accepted: true, bot_id: evt.bot_id }));
      });
      return;
    }

    res.writeHead(404);
    res.end(JSON.stringify({ ok: false, error: "Not found" }));
  }
}
