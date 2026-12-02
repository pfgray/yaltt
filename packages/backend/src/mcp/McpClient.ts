import { Effect } from "effect";
import { FetchError, FetchService } from "../fetch/FetchService";
import { fetchRaw } from "../fetch/fetchRaw";

/**
 * A small client for an MCP server that speaks JSON-RPC 2.0 over HTTP POST
 * (the streamable HTTP transport).
 */

export const MCP_PROTOCOL_VERSION = "2025-06-18";
export const MCP_SESSION_HEADER = "mcp-session-id";

export type JsonRpcMessage = {
  jsonrpc: "2.0";
  id?: number;
  method: string;
  params?: unknown;
};

export type McpResult = {
  status: number;
  contentType: string;
  sessionId: string | undefined;
  /** The parsed JSON-RPC response, when the body had one. */
  body: unknown;
  /** The body as received, kept for display when it didn't parse. */
  raw: string;
};

/**
 * Reads a JSON-RPC response out of a response body. The server may answer
 * with plain JSON or with an event stream; for a stream, the JSON in the first
 * event that has data is the response. Returns undefined for an empty body or
 * when nothing in it parses.
 */
export const parseMcpBody = (
  contentType: string,
  text: string
): unknown | undefined => {
  if (text.trim() === "") return undefined;
  if (contentType.toLowerCase().includes("text/event-stream")) {
    for (const event of text.split(/\r?\n\r?\n/)) {
      const data = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, ""))
        .join("\n");
      if (data.trim() === "") continue;
      try {
        return JSON.parse(data);
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/**
 * Reads the payload of a JWT without checking its signature. For display
 * only: nothing should trust what this returns.
 */
export const decodeJwtPayload = (
  token: string
): Record<string, unknown> | undefined => {
  const parts = token.split(".");
  if (parts.length !== 3) return undefined;
  try {
    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8")
    );
    return typeof payload === "object" && payload !== null
      ? (payload as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
};

export const mcpRequest = (options: {
  url: string;
  accessToken: string;
  sessionId?: string;
  message: JsonRpcMessage;
}): Effect.Effect<McpResult, FetchError, FetchService> =>
  Effect.map(
    fetchRaw(options.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${options.accessToken}`,
        "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
        ...(options.sessionId ? { [MCP_SESSION_HEADER]: options.sessionId } : {}),
      },
      body: JSON.stringify(options.message),
    }),
    (resp): McpResult => {
      const contentType = resp.headers.get("content-type") ?? "";
      return {
        status: resp.status,
        contentType,
        sessionId: resp.headers.get(MCP_SESSION_HEADER) ?? undefined,
        body: parseMcpBody(contentType, resp.text),
        raw: resp.text,
      };
    }
  );

export const initializeMessage = (): JsonRpcMessage => ({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: MCP_PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: "yaltt", version: "0.0.0" },
  },
});

export const initializedNotification = (): JsonRpcMessage => ({
  jsonrpc: "2.0",
  method: "notifications/initialized",
});
