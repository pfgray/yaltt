import * as S from "@effect/schema/Schema";
import { query, query1 } from "../../db/db";
import { DateFromStringOrDate } from "@yaltt/model";

export const ReceivedNoticeRow = S.struct({
  id: S.number,
  created: DateFromStringOrDate,
  registration_id: S.number,
  notice_type: S.optionFromNullable(S.string),
  payload: S.unknown,
});

export const getReceivedNoticesForRegistration = (registrationId: number) =>
  query(ReceivedNoticeRow)(
    `select
      id,
      created,
      registration_id,
      notice_type,
      payload
    from received_notices where registration_id = $1
    order by id desc
    limit 200`,
    [registrationId]
  );

export const createReceivedNotice = (
  registrationId: number,
  noticeType: string | undefined,
  payload: unknown
) =>
  query1(ReceivedNoticeRow)(
    `insert into received_notices
      (
        registration_id,
        notice_type,
        payload
      )
      values ($1, $2, $3)
      returning *`,
    [registrationId, noticeType, payload]
  );
