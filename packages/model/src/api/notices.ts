import * as S from "@effect/schema/Schema";
import { pipe } from "effect";
import { Body, Endpoint, Response, path } from "endpoint-ts";
import { DateFromStringOrDate } from "../lib/DateFromStringOrDate";
import { appRegistrationsRegistrationRoute } from "./registrations";

export const ReceivedNotice = S.struct({
  id: S.number,
  created: DateFromStringOrDate,
  notice_type: S.optionFromNullable(S.string),
  payload: S.unknown,
});

export type ReceivedNotice = S.Schema.To<typeof ReceivedNotice>;

export const NoticeTypes = {
  ContextCopy: "LtiContextCopyNotice",
  HelloWorld: "LtiHelloWorldNotice",
  AssetProcessorSubmission: "LtiAssetProcessorSubmissionNotice",
  AssetProcessorContribution: "LtiAssetProcessorContributionNotice",
} as const;

export const SetNoticeHandlerRequest = S.struct({
  deploymentId: S.string,
  noticeType: S.string,
  subscribe: S.boolean,
});

export type SetNoticeHandlerRequest = S.Schema.To<
  typeof SetNoticeHandlerRequest
>;

export const setNoticeHandler = Endpoint.post(
  pipe(appRegistrationsRegistrationRoute, path("noticeHandler")),
  {},
  Response.json(S.unknown),
  Body.json(SetNoticeHandlerRequest)
);

export const getReceivedNotices = Endpoint.get(
  pipe(appRegistrationsRegistrationRoute, path("notices")),
  {},
  Response.json(S.array(ReceivedNotice))
);

export const NoticeSubscription = S.struct({
  id: S.number,
  created: DateFromStringOrDate,
  deployment_id: S.string,
  notice_type: S.string,
  handler: S.string,
});

export type NoticeSubscription = S.Schema.To<typeof NoticeSubscription>;

export const getNoticeSubscriptions = Endpoint.get(
  pipe(appRegistrationsRegistrationRoute, path("subscriptions")),
  {},
  Response.json(S.array(NoticeSubscription))
);
