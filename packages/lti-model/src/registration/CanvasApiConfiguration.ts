import * as S from "@effect/schema/Schema";
import { Url } from "./Url";

/**
 * Canvas extension that lets a tool register an API (OAuth2) configuration
 * alongside its LTI configuration. It goes inside the
 * https://purl.imsglobal.org/spec/lti-tool-configuration object.
 * See Schemas::ApiKeyConfiguration in canvas-lms.
 */
export const CanvasApiConfiguration = S.struct({
  client_name: S.optional(S.string),
  redirect_uris: S.optional(S.array(Url)),
  jwks_uri: S.optional(Url),
  scope: S.optional(S.string),
  token_endpoint_auth_method: S.optional(
    S.literal(
      "private_key_jwt",
      "client_secret_basic",
      "client_secret_post",
      "none"
    )
  ),
});

export interface CanvasApiConfiguration
  extends S.Schema.To<typeof CanvasApiConfiguration> {}

/**
 * Canvas extension that asks for an AI Agent developer key. The key is
 * always a public client, so it has no jwks and no client auth method.
 */
export const CanvasAgentConfiguration = S.struct({
  client_name: S.optional(S.string),
  redirect_uris: S.array(Url),
  scope: S.optional(S.string),
  "https://canvas.instructure.com/api/oauth2-configuration": S.struct({
    allowed_audiences: S.array(Url),
    trusted_client_ids: S.optional(S.array(S.string)),
  }),
});

export interface CanvasAgentConfiguration
  extends S.Schema.To<typeof CanvasAgentConfiguration> {}

/**
 * What Canvas returns when it creates an AI Agent key. The client_id belongs
 * to that key, not to the LTI registration.
 */
export const CanvasAgentRegistration = S.struct({
  client_id: S.string,
  scope: S.optional(S.string),
});

export interface CanvasAgentRegistration
  extends S.Schema.To<typeof CanvasAgentRegistration> {}
