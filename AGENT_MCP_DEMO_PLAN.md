# Plan: Yaltt as an AI Agent against Canvas's MCP server

Status: plan. Nothing in this file is built yet.

Behavior reference: `canvas-lms/mcp-mock-plans/agent-key-dynamic-registration.md`.

## Goal

A demo where Yaltt registers with Canvas, gets an AI Agent developer key, signs a Canvas user in with the authorization code flow and PKCE, and calls the Canvas MCP server with the resulting token. The demo page shows each step: the redirect, the token claims, and the MCP responses.

## Already in place

- Registration sends `agent_configuration` when `agentAudience` is set (`mkYalttToolConfiguration.ts`).
- Canvas's `agent_registration` response is parsed and the key's `client_id` and `scope` are saved in `registration_agent_credentials` (migration 006, `model/entities/agentCredentials.ts`).
- `oauthRouter.ts` already runs an authorization code flow for the API key, with session `state` handling. The agent flow copies its shape.

## Not in place

1. Authorization redirect with PKCE.
2. `/agent/callback` handler, which is the redirect URI registration already sends.
3. Token storage.
4. An MCP client.
5. A UI to run the flow and show results.
6. The MCP endpoint URL (see open questions).

## Design

### Data

Migration `007_add_registration_agent_tokens.sql`:

```sql
CREATE TABLE IF NOT EXISTS registration_agent_tokens (
  registration_id integer PRIMARY KEY REFERENCES registrations(id) ON DELETE CASCADE,
  access_token    text NOT NULL,
  expires_at      timestamp,
  scope           text,
  audience        text NOT NULL,
  created         timestamp NOT NULL DEFAULT now()
);
```

One token per registration. A new sign-in replaces it. There is no refresh token handling in the first pass, because Canvas returns an expiry and the demo can sign in again.

Add `audience` and `mcp_url` to `registration_agent_credentials` (a new column in migration 007) so the callback and the MCP client know which `resource` to send. Fill both at registration time from the form (`agentAudience`, plus the MCP URL field below).

Entity file `model/entities/agentTokens.ts` with `getAgentTokenForRegistrationId` and `setAgentTokenForRegistrationId`, mirroring `agentCredentials.ts`.

### Backend: new `agentRouter.ts`

Mounted next to `oauthRouter` in `index.ts` under `/api`. Reuses `registrationForOauth`-style param handling, `htmlResponse`/`redirectResponse`, and `canvasOauthUrl` (move those helpers out of `oauthRouter.ts` into a shared file rather than copying them).

| Route | Auth | What it does |
|---|---|---|
| `GET /apps/:appId/registrations/:registrationId/agent` | user | Demo page. Shows saved `client_id`, audience, scopes, token status, and the buttons below. |
| `GET .../agent/authorize` | user | Generates `state` and a PKCE `code_verifier`, stores both in the session keyed by registration id, and redirects to `/login/oauth2/auth`. |
| `GET /registrations/:registrationId/agent/callback` | public, session `state` | Checks `state` and removes it (single use). Posts to `/login/oauth2/token`. Saves the token. Redirects to the demo page. |
| `POST .../agent/mcp` | user | Calls the MCP server with the saved token. Body names the method (`initialize`, `tools/list`, `tools/call`) and params. Returns the raw JSON-RPC response. |
| `POST .../agent/token/clear` | user | Deletes the saved token. |

Authorize request parameters: `client_id`, `response_type=code`, `redirect_uri` (the same `/agent/callback` URL registration sent, built with `mkRegUrl`), `code_challenge` (SHA-256 of the verifier, base64url), `code_challenge_method=S256`, `state`, `scope`, `resource=<audience>`.

Token request parameters: `grant_type=authorization_code`, `code`, `redirect_uri`, `code_verifier`, `client_id`, `resource`. No `client_secret`. The token endpoint comes from `platform_configuration.token_endpoint`, as in `oauthRouter.ts`.

The token endpoint call posts form-encoded or JSON depending on what `Fetch.post` sends. Check this against Canvas on the first run, because `oauthRouter.ts` doesn't confirm it.

Session shape: extend `SessionWithOauthState` with `agentAuth?: Record<string, { state: string; verifier: string }>`.

### Backend: MCP client

`mcp/McpClient.ts`, a small module using `FetchService`. It sends JSON-RPC 2.0 over HTTP POST to `mcp_url` with `Authorization: Bearer <token>`.

- `initialize` first, with the client's name and protocol version. Keep any session id the server returns in a response header and send it on later calls.
- `tools/list` and `tools/call` use that session.
- Responses may be plain JSON or an event stream. Handle both: read `content-type`, and for `text/event-stream` take the JSON in the first `data:` event.
- Decode the access token's payload (base64url, no signature check, display only) so the demo page can show `aud`, `sub`, `scope` and `exp`. Label this clearly as unverified.

Do not log the access token. `registrationsRouter.ts` already logs the registration payload; keep tokens out of any similar logging.

### Frontend

- Registration form (`DynamicRegistration.tsx`): add an "MCP server URL" field next to the audience field, passed through the install body as `agentMcpUrl`. Update `model/src/api/registrations.ts`, the router, and `saveAgentRegistration` to store it.
- App details (`AppDetails.tsx`): show an "AI Agent" link for registrations that have a row in `registration_agent_credentials`.
- Demo page: server-rendered HTML like `oauthRouter.ts`, for the first pass. It is the fastest route and fits the existing pattern. Sections: key info, Sign in, token claims, MCP calls (buttons for initialize and list tools, a form for calling a tool), and a response log of each request and response.

Move to a React page only if the demo needs polish after the flow works.

## Steps

1. Migration 007, `agentTokens.ts`, extend `agentCredentials.ts` and the registration flow to store `audience` and `mcp_url`. Typecheck.
2. Extract shared OAuth helpers from `oauthRouter.ts`. Confirm the existing API-key flow still works.
3. `agentRouter.ts`: demo page, authorize, callback, clear. Run against local Canvas up to a saved token.
4. `McpClient.ts` and the `/agent/mcp` route. Test `initialize` and `tools/list`.
5. Demo page polish: claims table, response log, error display.
6. Link from `AppDetails.tsx`.

Each step leaves the app working, so they can ship as separate commits.

## Testing

- Unit tests for the PKCE helper (known verifier gives known challenge, RFC 7636 appendix B has a vector) and the SSE/JSON response parsing.
- Manual run against a local Canvas, using synthetic users, with these set up first:
  - `canvas_apps_ai_agent_key` flag on for the root account
  - the MCP audience registered in Canvas's `oauth` dynamic setting
  - the MCP server's own developer key with `token_exchange` in `authorized_flows`
  - Canvas's `agent_configuration` support merged and running
- Failure cases to try: wrong `state`, expired token, audience Canvas doesn't know (registration should fail with a 422), MCP server rejecting the token.

## Open questions

- What is the MCP endpoint path on the Canvas MCP server, and does it need a session header? The plan assumes the audience is the server origin and the path is configured separately.
- Does the token endpoint expect form-encoded or JSON bodies?
- Does the MCP server accept the Canvas JWT directly, or does it need anything else on the request?
- Should the demo keep the token past the session? This plan stores it in the database for simplicity. For anything beyond a local demo, move it to the session or encrypt it.

## Data handling

The tokens identify real Canvas users, so FERPA and PII rules apply if the demo runs against a real account. Use synthetic users on a local Canvas. Don't record or share a demo that shows live tokens or real user data. Ask for a Security review before Yaltt stores agent tokens anywhere other than a local development database.
