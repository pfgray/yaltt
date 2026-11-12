import * as crypto from "crypto";
import { Effect, Option, pipe } from "effect";
import * as express from "express";
import * as S from "@effect/schema/Schema";
import { AppId, RegistrationId } from "@yaltt/model";
import {
  UnauthorizedError,
  unauthorizedError,
} from "../../auth/authedRequestHandler";
import { getConfig } from "../../config/ConfigService";
import {
  effRequestHandler,
  redirectResponse,
  successResponse,
} from "../../express/effRequestHandler";
import { DecodeQueryError, PgError } from "../../db/db";
import { QueryService } from "../../db/QueryService";
import { ExpressRequestService } from "../../express/RequestService";
import { parseParams } from "../../express/parseParams";
import {
  Fetch,
  FetchError,
  FetchJsonParseError,
  FetchService,
  FetchStatusError,
} from "../../fetch/FetchService";
import {
  getOauthCredentialsForRegistrationId,
  setOauthCredentialsForRegistrationId,
} from "../../model/entities/oauthCredentials";
import {
  getRegistrationForId,
  requireLti13Registration,
} from "../../model/entities/registrations";
import { registrationAndApp } from "./registrationsRouter";
import { mkYalttUrl } from "./mkYalttToolConfiguration";

/**
 * The authorization_code flow for the Canvas API key created from the
 * api_configuration extension. Canvas doesn't return that key's client id or
 * secret during dynamic registration, so they're entered here after an admin
 * has reviewed the key in Canvas.
 */
export const oauthRouter = express.Router();

const appRegistrationParams = parseParams(
  S.struct({
    appId: S.compose(S.NumberFromString, AppId),
    registrationId: S.compose(S.NumberFromString, RegistrationId),
  })
);

const callbackParams = parseParams(
  S.struct({
    registrationId: S.compose(S.NumberFromString, RegistrationId),
  })
);

type SessionWithOauthState = {
  oauthState?: Record<string, string>;
};

const sessionFor = (request: express.Request) =>
  (request as unknown as { session: SessionWithOauthState }).session;

type OauthResponse = ReturnType<typeof successResponse>;

// Handlers below either fail early with an UnauthorizedError or continue to a
// database/fetch call; naming the combined type keeps the branches inferable.
type OauthEffect = Effect.Effect<
  OauthResponse,
  | UnauthorizedError
  | PgError
  | DecodeQueryError
  | FetchError
  | FetchJsonParseError
  | FetchStatusError,
  QueryService | FetchService
>;

const escapeHtml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const htmlResponse = (title: string, body: string) =>
  successResponse(
    `<html>
  <head><title>YALTT - ${escapeHtml(title)}</title></head>
  <body>
    <div class="container">
      <h1>${escapeHtml(title)}</h1>
      ${body}
    </div>
  </body>
</html>`,
    { "Content-Type": "text/html" },
    true
  );

const canvasOauthUrl = (tokenEndpoint: string, endpoint: "auth" | "token") =>
  new URL(`/login/oauth2/${endpoint}`, tokenEndpoint).toString();

const callbackUrl = (registrationId: number) =>
  pipe(
    getConfig,
    Effect.bindTo("config"),
    Effect.bind("req", () => ExpressRequestService),
    Effect.map(({ config, req }) =>
      mkYalttUrl(
        config,
        req.request
      )(`/api/registrations/${registrationId}/oauth/callback`)
    )
  );

const oauthPagePath = (appId: number, registrationId: number) =>
  `/api/apps/${appId}/registrations/${registrationId}/oauth`;

const registrationForOauth = pipe(
  appRegistrationParams,
  Effect.bind("rc", ({ appId, registrationId }) =>
    registrationAndApp(appId, registrationId)
  ),
  Effect.bind("registration", ({ rc }) =>
    requireLti13Registration(
      rc.registration,
      "OAuth is not supported for LTI 1.1 registrations"
    )
  )
);

oauthRouter.get(
  "/apps/:appId/registrations/:registrationId/oauth",
  effRequestHandler(
    pipe(
      registrationForOauth,
      Effect.bind("credentials", ({ registrationId }) =>
        getOauthCredentialsForRegistrationId(registrationId)
      ),
      Effect.bind("redirectUri", ({ registrationId }) =>
        callbackUrl(registrationId)
      ),
      Effect.map(({ appId, registrationId, credentials, redirectUri }) => {
        const clientId = pipe(
          credentials,
          Option.map((c) => c.client_id),
          Option.getOrElse(() => "")
        );
        return htmlResponse(
          "API Authorization (authorization_code)",
          `
      <p>Redirect URI registered with Canvas: <code>${escapeHtml(
        redirectUri
      )}</code></p>
      <p>Canvas creates the API key separately from the LTI key, so an admin has to review it. Enter its client id and secret below.</p>
      <form method="post" action="${oauthPagePath(appId, registrationId)}">
        <p><label>Client ID <input name="client_id" value="${escapeHtml(
          clientId
        )}" /></label></p>
        <p><label>Client Secret <input name="client_secret" type="password" /></label></p>
        <p><button type="submit">Save</button></p>
      </form>
      ${
        Option.isSome(credentials)
          ? `<form method="get" action="${oauthPagePath(
              appId,
              registrationId
            )}/authorize">
        <p><label>Scopes (space separated, optional) <input name="scope" /></label></p>
        <p><button type="submit">Authorize</button></p>
      </form>`
          : ""
      }`
        );
      })
    )
  )
);

oauthRouter.post(
  "/apps/:appId/registrations/:registrationId/oauth",
  effRequestHandler(
    pipe(
      registrationForOauth,
      Effect.bind("req", () => ExpressRequestService),
      Effect.flatMap(
        ({ appId, registrationId, req }): OauthEffect => {
        const body = (req.request.body ?? {}) as Record<string, unknown>;
        const clientId = typeof body.client_id === "string" ? body.client_id : "";
        const clientSecret =
          typeof body.client_secret === "string" ? body.client_secret : "";
        if (clientId.trim() === "" || clientSecret === "") {
          return Effect.fail(
            unauthorizedError("client_id and client_secret are required")
          );
        }
        return pipe(
          setOauthCredentialsForRegistrationId(
            registrationId,
            clientId.trim(),
            clientSecret
          ),
          Effect.map(() => redirectResponse(oauthPagePath(appId, registrationId)))
        );
      })
    )
  )
);

oauthRouter.get(
  "/apps/:appId/registrations/:registrationId/oauth/authorize",
  effRequestHandler(
    pipe(
      registrationForOauth,
      Effect.bind("credentials", ({ registrationId }) =>
        getOauthCredentialsForRegistrationId(registrationId)
      ),
      Effect.bind("redirectUri", ({ registrationId }) =>
        callbackUrl(registrationId)
      ),
      Effect.bind("req", () => ExpressRequestService),
      Effect.flatMap(
        ({
          registration,
          registrationId,
          credentials,
          redirectUri,
          req,
        }): OauthEffect => {
          if (Option.isNone(credentials)) {
            return Effect.fail(
              unauthorizedError("Save OAuth credentials before authorizing")
            );
          }
          const state = crypto.randomBytes(16).toString("hex");
          const session = sessionFor(req.request);
          session.oauthState = { ...session.oauthState, [registrationId]: state };

          const scope = req.request.query["scope"];
          const url = new URL(
            canvasOauthUrl(registration.platform_configuration.token_endpoint, "auth")
          );
          url.searchParams.set("client_id", credentials.value.client_id);
          url.searchParams.set("response_type", "code");
          url.searchParams.set("redirect_uri", redirectUri);
          url.searchParams.set("state", state);
          if (typeof scope === "string" && scope.trim() !== "") {
            url.searchParams.set("scope", scope.trim());
          }
          return Effect.succeed(redirectResponse(url.toString()));
        }
      )
    )
  )
);

/**
 * Where Canvas sends the browser after authorization. This is separate from
 * the LTI launch URL, and is public because Canvas redirects the browser here.
 * The state parameter, checked against the session, ties it to the user that
 * started the flow.
 */
oauthRouter.get(
  "/registrations/:registrationId/oauth/callback",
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
        getOauthCredentialsForRegistrationId(registrationId)
      ),
      Effect.bind("redirectUri", ({ registrationId }) =>
        callbackUrl(registrationId)
      ),
      Effect.bind("req", () => ExpressRequestService),
      Effect.flatMap(
        ({
          lti13,
          registrationId,
          credentials,
          redirectUri,
          req,
        }): OauthEffect => {
          const query = req.request.query;
          const error = query["error"];
          if (typeof error === "string") {
            return Effect.succeed(
              htmlResponse(
                "Authorization failed",
                `<pre>${escapeHtml(
                  JSON.stringify(
                    { error, error_description: query["error_description"] },
                    null,
                    2
                  )
                )}</pre>`
              )
            );
          }

          const code = query["code"];
          const state = query["state"];
          const session = sessionFor(req.request);
          const expectedState = session.oauthState?.[registrationId];
          if (
            typeof code !== "string" ||
            typeof state !== "string" ||
            expectedState === undefined ||
            state !== expectedState
          ) {
            return Effect.fail(
              unauthorizedError("Missing or mismatched OAuth state")
            );
          }
          if (Option.isNone(credentials)) {
            return Effect.fail(unauthorizedError("No OAuth credentials saved"));
          }
          // The state is single use.
          delete session.oauthState?.[registrationId];

          return pipe(
            Fetch.post(
              canvasOauthUrl(lti13.platform_configuration.token_endpoint, "token"),
              {
                grant_type: "authorization_code",
                client_id: credentials.value.client_id,
                client_secret: credentials.value.client_secret,
                redirect_uri: redirectUri,
                code,
              }
            ),
            Effect.map((tokenResponse) =>
              htmlResponse(
                "Authorization succeeded",
                `<pre>${escapeHtml(JSON.stringify(tokenResponse, null, 2))}</pre>`
              )
            )
          );
        }
      )
    )
  )
);
