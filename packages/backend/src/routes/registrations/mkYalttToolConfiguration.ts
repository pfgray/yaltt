import { App, Registration, YalttClaim } from "@yaltt/model";
import { LtiMessage, ToolConfiguration } from "lti-model";
import { pipe, Effect, Option, Either } from "effect";
import { getConfig, YalttConfig } from "../../config/ConfigService";
import { ExpressRequest } from "../../express/RequestService";
import { CanvasPrivacyLevel } from "canvas-lti-model";

// export const pathForMessageType = () =>

/**
 *
 * @param param0
 * @param contextRequest The contextual request to use for the hostname
 * @returns
 */
export const mkYalttUrl =
  ({ ssl, primaryHostname }: YalttConfig, contextRequest?: ExpressRequest) =>
  (rest: string) => {
    const host =
      typeof contextRequest !== "undefined"
        ? contextRequest.get("host")
        : primaryHostname;
    return `http${ssl ? "s" : ""}://${host}${rest}`;
  };

// Placeholder translations: the entered label plus a language marker, so it's
// visible whether the platform picked the localized value.
const labelTranslations = [
  { locale: "fr", marker: "fra" },
  { locale: "es", marker: "esp" },
] as const;

const withLocalizedLabels = (message: LtiMessage): LtiMessage => {
  const label = message.label;
  return label === undefined
    ? message
    : {
        ...message,
        ...Object.fromEntries(
          labelTranslations.map(({ locale, marker }) => [
            `label#${locale}`,
            `${label} (${marker})`,
          ])
        ),
      };
};

const canvasExtension = (name: string) =>
  `https://canvas.instructure.com/lti/${name}`;

// Canvas extensions that only apply to one placement, keyed by the
// placement's bare name.
const placementSpecificExtensions: Record<string, Record<string, unknown>> = {
  file_menu: { [canvasExtension("accept_media_types")]: "image/*,video/*" },
  editor_button: { [canvasExtension("use_tray")]: true },
  global_navigation: {
    [canvasExtension("icon_svg_path_64")]: "M32 4 L60 32 L32 60 L4 32 Z",
  },
};

const bareCanvasPlacement = (placement: string) =>
  placement === "RichTextEditor"
    ? "editor_button"
    : placement.replace(canvasExtension(""), "");

const withCanvasPlacementExtensions = (message: LtiMessage): LtiMessage => {
  const placements = message.placements ?? [];
  if (placements.length === 0) return message;
  return {
    ...message,
    [canvasExtension("canvas_icon_class")]: "icon-lti",
    ...Object.assign(
      {},
      ...placements.map(
        (p) => placementSpecificExtensions[bareCanvasPlacement(p)]
      )
    ),
  };
};

export const mkYalttToolConfiguration =
  (config: YalttConfig, contextualRequest?: ExpressRequest) =>
  (options: {
    app: App;
    registration: { id: number };
    claims: ReadonlyArray<string>;
    customParameters: Record<string, string>;
    messages: ReadonlyArray<LtiMessage>;
    scopes: ReadonlyArray<string>;
    privacyLevel: CanvasPrivacyLevel;
    toolId?: string;
    disableReinstall?: boolean;
    updateComment?: string;
    includeApiConfiguration?: boolean;
    agentAudience?: string;
  }): ToolConfiguration => {
    const mkUrl = mkYalttUrl(config, contextualRequest);
    const mkRegUrl = (rest: string) =>
      mkUrl(`/api/registrations/${options.registration.id}${rest}`);
    const mkAppUrl = (rest: string) =>
      mkUrl(`/api/apps/${options.app.id}${rest}`);
    return {
      application_type: "web",
      client_name: options.app.name,
      client_uri: mkUrl(""),
      grant_types: ["client_credentials", "implicit"],
      jwks_uri: mkRegUrl(`/jwks`),
      initiate_login_uri: mkRegUrl(`/login`),
      redirect_uris: [mkRegUrl("/launch")], //, mkRegUrl("/login/callback")],
      response_types: ["id_token"],
      scope: options.scopes.join(" "),
      token_endpoint_auth_method: "private_key_jwt",
      logo_uri: mkAppUrl("/icon.svg"),
      "https://purl.imsglobal.org/spec/lti-tool-configuration": {
        claims: options.claims,
        custom_parameters: options.customParameters,
        domain: config.primaryHostname,
        messages: options.messages
          .map(withLocalizedLabels)
          .map(withCanvasPlacementExtensions),
        target_link_uri: mkRegUrl("/launch"),
        "https://canvas.instructure.com/lti/privacy_level":
          options.privacyLevel,
        ...(options.toolId
          ? { "https://canvas.instructure.com/lti/tool_id": options.toolId }
          : {}),
        "https://canvas.instructure.com/lti/disable_reinstall":
          options.disableReinstall ?? true,
        // Canvas reads this from inside the lti-tool-configuration object and
        // turns it into a separate API developer key. It uses the
        // authorization_code flow, so its redirect URI is not the LTI launch URL.
        ...(options.includeApiConfiguration
          ? {
              "https://canvas.instructure.com/lti/api_configuration": {
                client_name: options.app.name,
                redirect_uris: [mkRegUrl("/oauth/callback")],
                scope: "url:GET|/api/v1/courses",
                token_endpoint_auth_method: "client_secret_basic" as const,
              },
            }
          : {}),
        // The agent key is a public client. Canvas rejects jwks and any
        // auth method other than none, so neither is sent.
        ...(options.agentAudience
          ? {
              "https://canvas.instructure.com/lti/agent_configuration": {
                client_name: `${options.app.name} Agent`,
                redirect_uris: [mkRegUrl("/agent/callback")],
                scope: "url:GET|/api/v1/courses url:GET|/api/v1/users/self/todo",
                "https://canvas.instructure.com/api/oauth2-configuration": {
                  allowed_audiences: [options.agentAudience],
                  trusted_client_ids: ["*"],
                },
              },
            }
          : {}),
      },
      "https://canvas.instructure.com/lti/update_comment":
        options.updateComment,
    };
  };
