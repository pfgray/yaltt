import { Effect, pipe } from "effect";
import * as express from "express";
import * as S from "@effect/schema/Schema";

import {
  getNoticeSubscriptions,
  getReceivedNotices,
  setNoticeHandler,
  stringToInteger,
} from "@yaltt/model";
import { LtiScope } from "lti-model";
import { getConfig } from "../../config/ConfigService";
import { effRequestHandler } from "../../express/effRequestHandler";
import { bindEndpoint } from "../../express/endpointRequestHandler";
import { parseParams } from "../../express/parseParams";
import { ExpressRequestService } from "../../express/RequestService";
import { Fetch } from "../../fetch/FetchService";
import {
  deleteNoticeSubscription,
  getNoticeSubscriptionsForRegistration,
  upsertNoticeSubscription,
} from "../../model/entities/noticeSubscriptions";
import {
  createReceivedNotice,
  getReceivedNoticesForRegistration,
} from "../../model/entities/receivedNotices";
import {
  getRegistrationForId,
  requireLti13Registration,
} from "../../model/entities/registrations";
import { fetchToken } from "../../tokens/tokens";
import { mkYalttUrl } from "../registrations/mkYalttToolConfiguration";
import { registrationAndApp } from "../registrations/registrationsRouter";

export const noticeRouter = express.Router();
const bindNoticeEndpoint = bindEndpoint(noticeRouter);

const NOTICE_CLAIM = "https://purl.imsglobal.org/spec/lti/claim/notice";

// Canvas deployment ids are "<context_external_tool_id>:<hash>"
const toolIdFromDeploymentId = (deploymentId: string) =>
  deploymentId.split(":")[0];

bindNoticeEndpoint(setNoticeHandler)(
  ({ appId, registrationId }, _query, { deploymentId, noticeType, subscribe }) =>
    pipe(
      registrationAndApp(appId, registrationId),
      Effect.flatMap(({ registration }) =>
        requireLti13Registration(
          registration,
          "Notice handlers not supported for LTI 1.1 registrations"
        )
      ),
      Effect.bindTo("registration"),
      Effect.bind("config", () => getConfig),
      Effect.bind("token", ({ registration }) =>
        fetchToken(registration, [LtiScope.Pns])
      ),
      Effect.flatMap(({ registration, config, token }) => {
        const platformOrigin = new URL(
          registration.platform_configuration.token_endpoint
        ).origin;
        const handlerUrl = mkYalttUrl(config)(
          `/api/registrations/${registrationId}/notices`
        );
        return pipe(
          Fetch.put(
            `${platformOrigin}/api/lti/notice-handlers/${toolIdFromDeploymentId(
              deploymentId
            )}`,
            { notice_type: noticeType, handler: subscribe ? handlerUrl : "" },
            { headers: { Authorization: `Bearer ${token.access_token}` } }
          ),
          Effect.tap(() =>
            subscribe
              ? upsertNoticeSubscription(
                  registration.id,
                  deploymentId,
                  noticeType,
                  handlerUrl
                )
              : deleteNoticeSubscription(
                  registration.id,
                  deploymentId,
                  noticeType
                )
          )
        );
      })
    )
);

bindNoticeEndpoint(getNoticeSubscriptions)(({ appId, registrationId }) =>
  pipe(
    registrationAndApp(appId, registrationId),
    Effect.flatMap(({ registration }) =>
      getNoticeSubscriptionsForRegistration(registration.id)
    )
  )
);

bindNoticeEndpoint(getReceivedNotices)(({ appId, registrationId }) =>
  pipe(
    registrationAndApp(appId, registrationId),
    Effect.flatMap(({ registration }) =>
      getReceivedNoticesForRegistration(registration.id)
    )
  )
);

const decodeJwtPayload = (jwt: string): Record<string, any> | undefined => {
  try {
    return JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());
  } catch {
    return undefined;
  }
};

const receiveNoticesParams = parseParams(
  S.struct({
    registrationId: stringToInteger,
  })
);

// Called by the platform, so there is no Yaltt session to authenticate with
const handleReceiveNotices = effRequestHandler(
  pipe(
    receiveNoticesParams,
    Effect.bindTo("params"),
    Effect.bind("registration", ({ params }) =>
      getRegistrationForId(params.registrationId)
    ),
    Effect.bind("requestService", () => ExpressRequestService),
    Effect.flatMap(({ registration, requestService }) => {
      const body = requestService.request.body as {
        notices?: ReadonlyArray<{ jwt?: string }>;
      };
      const notices = body?.notices ?? [];
      return Effect.forEach(
        notices,
        ({ jwt }) => {
          const payload = jwt ? decodeJwtPayload(jwt) : undefined;
          return createReceivedNotice(
            registration.id,
            payload?.[NOTICE_CLAIM]?.type,
            payload ?? { jwt }
          );
        },
        { discard: true }
      );
    }),
    Effect.map(() => ({ status: 200, body: {}, raw: false }))
  )
);

noticeRouter.post("/api/registrations/:registrationId/notices", handleReceiveNotices);
