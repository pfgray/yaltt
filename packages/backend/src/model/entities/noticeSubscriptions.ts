import * as S from "@effect/schema/Schema";
import { Effect } from "effect";
import { query } from "../../db/db";
import { DateFromStringOrDate } from "@yaltt/model";

export const NoticeSubscriptionRow = S.struct({
  id: S.number,
  created: DateFromStringOrDate,
  registration_id: S.number,
  deployment_id: S.string,
  notice_type: S.string,
  handler: S.string,
});

export const getNoticeSubscriptionsForRegistration = (registrationId: number) =>
  query(NoticeSubscriptionRow)(
    `select
      id,
      created,
      registration_id,
      deployment_id,
      notice_type,
      handler
    from notice_subscriptions where registration_id = $1
    order by id`,
    [registrationId]
  );

export const upsertNoticeSubscription = (
  registrationId: number,
  deploymentId: string,
  noticeType: string,
  handler: string
) =>
  query(NoticeSubscriptionRow)(
    `insert into notice_subscriptions
      (
        registration_id,
        deployment_id,
        notice_type,
        handler
      )
      values ($1, $2, $3, $4)
      on conflict (registration_id, deployment_id, notice_type)
      do update set handler = excluded.handler, created = now()
      returning *`,
    [registrationId, deploymentId, noticeType, handler]
  ).pipe(Effect.asUnit);

export const deleteNoticeSubscription = (
  registrationId: number,
  deploymentId: string,
  noticeType: string
) =>
  query(NoticeSubscriptionRow)(
    `delete from notice_subscriptions
      where registration_id = $1 and deployment_id = $2 and notice_type = $3
      returning *`,
    [registrationId, deploymentId, noticeType]
  ).pipe(Effect.asUnit);
