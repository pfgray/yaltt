import * as crypto from "crypto";
import { Effect, Option, pipe } from "effect";
import * as express from "express";
import {
  UnauthorizedError,
  unauthorizedError,
} from "../../auth/authedRequestHandler";
import {
  effRequestHandler,
  redirectResponse,
  successResponse,
} from "../../express/effRequestHandler";
import { ExpressRequestService } from "../../express/RequestService";
import {
  AgentCredentials,
  getAgentCredentialsForRegistrationId,
} from "../../model/entities/agentCredentials";
import {
  AgentToken,
  deleteAgentTokenForRegistrationId,
  getAgentTokenForRegistrationId,
  setAgentTokenForRegistrationId,
} from "../../model/entities/agentTokens";
import {
  getRegistrationForId,
  requireLti13Registration,
} from "../../model/entities/registrations";
import { codeChallengeForVerifier, generateCodeVerifier } from "../../crypto/pkce";
import { DecodeQueryError, PgError } from "../../db/db";
import { QueryService } from "../../db/QueryService";
import { FetchError, FetchService } from "../../fetch/FetchService";
import { fetchRaw } from "../../fetch/fetchRaw";
import {
  JsonRpcMessage,
  McpResult,
  decodeJwtPayload,
  initializeMessage,
  initializedNotification,
  mcpRequest,
} from "../../mcp/McpClient";
import { registrationAndApp } from "./registrationsRouter";
import {
  appRegistrationParams,
  callbackParams,
  canvasOauthUrl,
  escapeHtml,
  htmlResponse,
  registrationUrl,
  sessionFor as sharedSessionFor,
} from "./oauthShared";

/**
 * The AI Agent demo. Canvas creates a public (no secret) developer key from the
 * agent_configuration extension. Here a user signs in to that key with the
 * authorization code flow and PKCE, and the resulting token is used to call the
 * MCP server the key was registered for.
 */
export const agentRouter = express.Router();

type LogEntry = {
  at: string;
  method: string;
  request: unknown;
  status: number;
  response: unknown;
};

type SessionWithAgentState = {
  // PKCE verifier and state for a sign-in in progress, by registration id.
  agentAuth?: Record<string, { state: string; verifier: string }>;
  // The MCP session id the server returned from initialize, by registration id.
  mcpSessions?: Record<string, string>;
  mcpLog?: Record<string, LogEntry[]>;
};

const sessionFor = (request: express.Request) =>
  sharedSessionFor<SessionWithAgentState>(request);

const MAX_LOG_ENTRIES = 20;
const MAX_RAW_RESPONSE = 4000;

const agentPagePath = (appId: number, registrationId: number) =>
  `/api/apps/${appId}/registrations/${registrationId}/agent`;

const registrationForAgent = pipe(
  appRegistrationParams,
  Effect.bind("rc", ({ appId, registrationId }) =>
    registrationAndApp(appId, registrationId)
  ),
  Effect.bind("registration", ({ rc }) =>
    requireLti13Registration(
      rc.registration,
      "AI Agents are not supported for LTI 1.1 registrations"
    )
  ),
  Effect.bind("credentials", ({ registrationId }) =>
    getAgentCredentialsForRegistrationId(registrationId)
  )
);

type AgentResponse = ReturnType<typeof successResponse>;

// Handlers either fail early with an UnauthorizedError or continue to a
// database/fetch call; naming the combined type keeps the branches inferable.
type AgentEffect = Effect.Effect<
  AgentResponse,
  UnauthorizedError | PgError | DecodeQueryError | FetchError,
  QueryService | FetchService
>;

/** The saved key, which also needs an audience to ask Canvas for a token. */
const requireAgentKey = (
  credentials: Option.Option<AgentCredentials>
): Effect.Effect<
  { creds: AgentCredentials; audience: string },
  UnauthorizedError
> => {
  if (Option.isNone(credentials)) {
    return Effect.fail(
      unauthorizedError("This registration has no AI Agent key")
    );
  }
  const audience = credentials.value.audience;
  return audience === null
    ? Effect.fail(unauthorizedError("No audience saved for this AI Agent key"))
    : Effect.succeed({ creds: credentials.value, audience });
};

const isExpired = (token: AgentToken) =>
  token.expires_at !== null && token.expires_at.getTime() <= Date.now();

const jsonForDisplay = (value: unknown) => escapeHtml(JSON.stringify(value, null, 2));

const claimsSection = (token: AgentToken) => {
  const claims = decodeJwtPayload(token.access_token);
  if (claims === undefined) {
    return `<p>The access token isn't a JWT, so there are no claims to show.</p>`;
  }
  const shown = ["iss", "aud", "sub", "scope", "exp", "iat"];
  const rows = shown
    .filter((k) => k in claims)
    .map((k) => {
      const v = claims[k];
      const text =
        (k === "exp" || k === "iat") && typeof v === "number"
          ? `${v} (${new Date(v * 1000).toISOString()})`
          : typeof v === "string"
          ? v
          : JSON.stringify(v);
      return `<tr><th align="left">${escapeHtml(k)}</th><td><code>${escapeHtml(
        text
      )}</code></td></tr>`;
    })
    .join("");
  return `
      <p><em>Decoded without checking the signature. For display only.</em></p>
      <table>${rows}</table>
      <details><summary>All claims</summary><pre>${jsonForDisplay(claims)}</pre></details>`;
};

const pageScript = (mcpPath: string) => `
<script>
  const mcpPath = ${JSON.stringify(mcpPath)};
  const logEl = document.getElementById("log");
  const addEntry = (entry) => {
    const pre = document.createElement("pre");
    pre.textContent = JSON.stringify(entry, null, 2);
    logEl.prepend(pre);
  };
  const callMcp = async (method, params) => {
    const resp = await fetch(mcpPath, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ method, params }),
    });
    const body = await resp.json();
    if (Array.isArray(body.entries)) {
      body.entries.forEach(addEntry);
    } else {
      addEntry({ error: body.message || body.failure || "Request failed", status: resp.status });
    }
  };
  document.querySelectorAll("[data-mcp-method]").forEach((button) => {
    button.addEventListener("click", () => callMcp(button.dataset.mcpMethod));
  });
  document.getElementById("call-tool")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const form = e.target;
    let args;
    try {
      args = form.elements.arguments.value.trim() === "" ? {} : JSON.parse(form.elements.arguments.value);
    } catch (err) {
      addEntry({ error: "Arguments are not valid JSON" });
      return;
    }
    callMcp("tools/call", { name: form.elements.name.value, arguments: args });
  });
</script>`;

agentRouter.get(
  "/apps/:appId/registrations/:registrationId/agent",
  effRequestHandler(
    pipe(
      registrationForAgent,
      Effect.bind("token", ({ registrationId }) =>
        getAgentTokenForRegistrationId(registrationId)
      ),
      Effect.bind("req", () => ExpressRequestService),
      Effect.map(({ appId, registrationId, credentials, token, req }) => {
        const pagePath = agentPagePath(appId, registrationId);
        if (Option.isNone(credentials)) {
          return htmlResponse(
            "AI Agent",
            `<p>This registration has no AI Agent key. Register again with AI Agent Configuration checked.</p>`
          );
        }
        const creds = credentials.value;
        const log = sessionFor(req.request).mcpLog?.[registrationId] ?? [];
        const tokenSection = Option.match(token, {
          onNone: () => `<p>No token. Sign in to get one.</p>`,
          onSome: (t) =>
            `<p>${
              isExpired(t) ? "Token expired" : "Signed in"
            }. Saved ${escapeHtml(t.created.toISOString())}${
              t.expires_at ? `, expires ${escapeHtml(t.expires_at.toISOString())}` : ""
            }.</p>
      ${claimsSection(t)}
      <form method="post" action="${pagePath}/token/clear"><button type="submit">Clear token</button></form>`,
        });
        const canCallMcp =
          Option.isSome(token) && !isExpired(token.value) && !!creds.mcp_url;
        return htmlResponse(
          "AI Agent",
          `
      <h2>Key</h2>
      <table>
        <tr><th align="left">Client ID</th><td><code>${escapeHtml(creds.client_id)}</code></td></tr>
        <tr><th align="left">Audience</th><td><code>${escapeHtml(creds.audience ?? "")}</code></td></tr>
        <tr><th align="left">Scopes</th><td><code>${escapeHtml(creds.scope ?? "")}</code></td></tr>
        <tr><th align="left">MCP server URL</th><td><code>${escapeHtml(creds.mcp_url ?? "")}</code></td></tr>
      </table>
      <h2>Sign in</h2>
      <p><a href="${pagePath}/authorize">Sign in with Canvas</a></p>
      ${tokenSection}
      <h2>MCP</h2>
      ${
        canCallMcp
          ? `<p>
        <button type="button" data-mcp-method="initialize">Initialize</button>
        <button type="button" data-mcp-method="tools/list">List tools</button>
      </p>
      <form id="call-tool">
        <p><label>Tool name <input name="name" /></label></p>
        <p><label>Arguments (JSON) <br /><textarea name="arguments" rows="4" cols="60">{}</textarea></label></p>
        <p><button type="submit">Call tool</button></p>
      </form>`
          : `<p>Sign in${
              creds.mcp_url ? "" : " and save an MCP server URL"
            } to call the MCP server.</p>`
      }
      <h2>Requests</h2>
      <div id="log">${log
        .slice()
        .reverse()
        .map((e) => `<pre>${jsonForDisplay(e)}</pre>`)
        .join("")}</div>`,
          canCallMcp ? pageScript(`${pagePath}/mcp`) : ""
        );
      })
    )
  )
);

agentRouter.get(
  "/apps/:appId/registrations/:registrationId/agent/authorize",
  effRequestHandler(
    pipe(
      registrationForAgent,
      Effect.bind("redirectUri", ({ registrationId }) =>
        registrationUrl(registrationId, "/agent/callback")
      ),
      Effect.bind("req", () => ExpressRequestService),
      Effect.flatMap(
        ({ registration, registrationId, credentials, redirectUri, req }): AgentEffect =>
          pipe(
            requireAgentKey(credentials),
            Effect.map(({ creds, audience }) => {
              const state = crypto.randomBytes(16).toString("hex");
              const verifier = generateCodeVerifier();
              const session = sessionFor(req.request);
              session.agentAuth = {
                ...session.agentAuth,
                [registrationId]: { state, verifier },
              };

              const url = new URL(
                canvasOauthUrl(
                  registration.platform_configuration.token_endpoint,
                  "auth"
                )
              );
              url.searchParams.set("client_id", creds.client_id);
              url.searchParams.set("response_type", "code");
              url.searchParams.set("redirect_uri", redirectUri);
              url.searchParams.set(
                "code_challenge",
                codeChallengeForVerifier(verifier)
              );
              url.searchParams.set("code_challenge_method", "S256");
              url.searchParams.set("state", state);
              if (creds.scope) {
                url.searchParams.set("scope", creds.scope);
              }
              url.searchParams.set("resource", audience);
              return redirectResponse(url.toString());
            })
          )
      )
    )
  )
);

/**
 * Where Canvas sends the browser after sign-in. Public, because Canvas
 * redirects the browser here. The state parameter, checked against the
 * session, ties it to the user that started the flow.
 */
agentRouter.get(
  "/registrations/:registrationId/agent/callback",
  effRequestHandler(
    pipe(
      callbackParams,
      Effect.bind("registration", ({ registrationId }) =>
        getRegistrationForId(registrationId)
      ),
      Effect.bind("lti13", ({ registration }) =>
        requireLti13Registration(registration)
      ),
      Effect.bind("credentials", ({ registrationId }) =>
        getAgentCredentialsForRegistrationId(registrationId)
      ),
      Effect.bind("redirectUri", ({ registrationId }) =>
        registrationUrl(registrationId, "/agent/callback")
      ),
      Effect.bind("req", () => ExpressRequestService),
      Effect.flatMap(
        ({ lti13, registrationId, credentials, redirectUri, req }): AgentEffect => {
          const query = req.request.query;
          const error = query["error"];
          if (typeof error === "string") {
            return Effect.succeed(
              htmlResponse(
                "Sign in failed",
                `<pre>${jsonForDisplay({
                  error,
                  error_description: query["error_description"],
                })}</pre>`
              )
            );
          }

          const code = query["code"];
          const state = query["state"];
          const session = sessionFor(req.request);
          const pending = session.agentAuth?.[registrationId];
          if (
            typeof code !== "string" ||
            typeof state !== "string" ||
            pending === undefined ||
            state !== pending.state
          ) {
            return Effect.fail(
              unauthorizedError("Missing or mismatched OAuth state")
            );
          }
          // The state is single use.
          delete session.agentAuth?.[registrationId];

          return pipe(
            requireAgentKey(credentials),
            Effect.flatMap(({ creds, audience }) =>
              pipe(
                fetchRaw(
                  canvasOauthUrl(
                    lti13.platform_configuration.token_endpoint,
                    "token"
                  ),
                  {
                    method: "POST",
                    headers: { Accept: "application/json" },
                    body: new URLSearchParams({
                      grant_type: "authorization_code",
                      code,
                      redirect_uri: redirectUri,
                      code_verifier: pending.verifier,
                      client_id: creds.client_id,
                      resource: audience,
                    }),
                  }
                ),
                Effect.flatMap((resp) => {
                  const parsed = parseTokenResponse(resp.text);
                  if (resp.status < 200 || resp.status >= 300 || !parsed) {
                    // An error response carries no token, so it's safe to show.
                    return Effect.succeed(
                      htmlResponse(
                        "Sign in failed",
                        `<pre>${escapeHtml(
                          `${resp.status}\n${resp.text.slice(0, MAX_RAW_RESPONSE)}`
                        )}</pre>`
                      )
                    );
                  }
                  return pipe(
                    setAgentTokenForRegistrationId(registrationId, {
                      accessToken: parsed.accessToken,
                      expiresAt: parsed.expiresAt,
                      scope: parsed.scope,
                      audience,
                    }),
                    Effect.map(() =>
                      redirectResponse(
                        agentPagePath(lti13.app_id, registrationId)
                      )
                    )
                  );
                })
              )
            )
          );
        }
      )
    )
  )
);

const parseTokenResponse = (text: string) => {
  try {
    const json = JSON.parse(text) as Record<string, unknown>;
    if (typeof json.access_token !== "string") return undefined;
    return {
      accessToken: json.access_token,
      expiresAt:
        typeof json.expires_in === "number"
          ? new Date(Date.now() + json.expires_in * 1000)
          : undefined,
      scope: typeof json.scope === "string" ? json.scope : undefined,
    };
  } catch {
    return undefined;
  }
};

agentRouter.post(
  "/apps/:appId/registrations/:registrationId/agent/token/clear",
  effRequestHandler(
    pipe(
      registrationForAgent,
      Effect.tap(({ registrationId }) =>
        deleteAgentTokenForRegistrationId(registrationId)
      ),
      Effect.map(({ appId, registrationId }) =>
        redirectResponse(agentPagePath(appId, registrationId))
      )
    )
  )
);

const mcpMethods = ["initialize", "tools/list", "tools/call"];

const logEntry = (message: JsonRpcMessage, result: McpResult): LogEntry => ({
  at: new Date().toISOString(),
  method: message.method,
  request: message,
  status: result.status,
  response:
    result.body !== undefined
      ? result.body
      : result.raw.slice(0, MAX_RAW_RESPONSE),
});

const isOk = (result: McpResult) => result.status >= 200 && result.status < 300;

agentRouter.post(
  "/apps/:appId/registrations/:registrationId/agent/mcp",
  effRequestHandler(
    pipe(
      registrationForAgent,
      Effect.bind("token", ({ registrationId }) =>
        getAgentTokenForRegistrationId(registrationId)
      ),
      Effect.bind("req", () => ExpressRequestService),
      Effect.flatMap(({ registrationId, credentials, token, req }): AgentEffect => {
        const body = (req.request.body ?? {}) as Record<string, unknown>;
        const method = body.method;
        if (typeof method !== "string" || !mcpMethods.includes(method)) {
          return Effect.fail(
            unauthorizedError(`method must be one of ${mcpMethods.join(", ")}`)
          );
        }
        if (Option.isNone(token)) {
          return Effect.fail(unauthorizedError("Sign in before calling MCP"));
        }
        if (isExpired(token.value)) {
          return Effect.fail(unauthorizedError("The token expired. Sign in again."));
        }
        const mcpUrl = Option.isSome(credentials)
          ? credentials.value.mcp_url
          : null;
        if (mcpUrl === null) {
          return Effect.fail(
            unauthorizedError("No MCP server URL saved for this registration")
          );
        }
        const accessToken = token.value.access_token;
        const session = sessionFor(req.request);
        const sessionId = session.mcpSessions?.[registrationId];

        const record = (entries: LogEntry[]) => {
          session.mcpLog = {
            ...session.mcpLog,
            [registrationId]: [
              ...(session.mcpLog?.[registrationId] ?? []),
              ...entries,
            ].slice(-MAX_LOG_ENTRIES),
          };
          return successResponse({ entries }, { "Content-Type": "application/json" });
        };

        if (method === "initialize") {
          const init = initializeMessage();
          return pipe(
            mcpRequest({ url: mcpUrl, accessToken, message: init }),
            Effect.flatMap((initResult) => {
              const initEntry = logEntry(init, initResult);
              if (!isOk(initResult)) {
                return Effect.succeed(record([initEntry]));
              }
              session.mcpSessions = {
                ...session.mcpSessions,
                ...(initResult.sessionId
                  ? { [registrationId]: initResult.sessionId }
                  : {}),
              };
              // The server expects this before it takes any other request.
              const initialized = initializedNotification();
              return pipe(
                mcpRequest({
                  url: mcpUrl,
                  accessToken,
                  sessionId: initResult.sessionId,
                  message: initialized,
                }),
                Effect.map((result) =>
                  record([initEntry, logEntry(initialized, result)])
                )
              );
            })
          );
        }

        const message: JsonRpcMessage = {
          jsonrpc: "2.0",
          id: Math.floor(Math.random() * 1_000_000),
          method,
          ...(body.params !== undefined ? { params: body.params } : {}),
        };
        return pipe(
          mcpRequest({ url: mcpUrl, accessToken, sessionId, message }),
          Effect.map((result) => record([logEntry(message, result)]))
        );
      })
    )
  )
);
