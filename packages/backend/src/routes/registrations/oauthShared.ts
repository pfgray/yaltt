import { Effect, pipe } from "effect";
import * as express from "express";
import * as S from "@effect/schema/Schema";
import { AppId, RegistrationId } from "@yaltt/model";
import { getConfig } from "../../config/ConfigService";
import { successResponse } from "../../express/effRequestHandler";
import { ExpressRequestService } from "../../express/RequestService";
import { parseParams } from "../../express/parseParams";
import { mkYalttUrl } from "./mkYalttToolConfiguration";

/**
 * Helpers shared by the routers that run an authorization code flow against
 * Canvas: the API key flow (oauthRouter) and the AI Agent flow (agentRouter).
 */

export const appRegistrationParams = parseParams(
  S.struct({
    appId: S.compose(S.NumberFromString, AppId),
    registrationId: S.compose(S.NumberFromString, RegistrationId),
  })
);

export const callbackParams = parseParams(
  S.struct({
    registrationId: S.compose(S.NumberFromString, RegistrationId),
  })
);

export const escapeHtml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export const htmlResponse = (
  title: string,
  body: string,
  extraHead: string = ""
) =>
  successResponse(
    `<html>
  <head><title>YALTT - ${escapeHtml(title)}</title>${extraHead}</head>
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

export const canvasOauthUrl = (
  tokenEndpoint: string,
  endpoint: "auth" | "token"
) => new URL(`/login/oauth2/${endpoint}`, tokenEndpoint).toString();

/** The absolute URL of a path under a registration, as Canvas should see it. */
export const registrationUrl = (registrationId: number, rest: string) =>
  pipe(
    getConfig,
    Effect.bindTo("config"),
    Effect.bind("req", () => ExpressRequestService),
    Effect.map(({ config, req }) =>
      mkYalttUrl(
        config,
        req.request
      )(`/api/registrations/${registrationId}${rest}`)
    )
  );

export const sessionFor = <S>(request: express.Request) =>
  (request as unknown as { session: S }).session;
