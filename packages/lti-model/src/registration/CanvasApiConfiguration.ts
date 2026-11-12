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
