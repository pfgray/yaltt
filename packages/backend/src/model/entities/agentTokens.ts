import * as S from "@effect/schema/Schema";
import { DateFromStringOrDate } from "@yaltt/model";
import { query, queryOp1 } from "../../db/db";

const AgentToken = S.struct({
  registration_id: S.number,
  access_token: S.string,
  expires_at: S.nullable(DateFromStringOrDate),
  scope: S.nullable(S.string),
  audience: S.string,
  created: DateFromStringOrDate,
});

export type AgentToken = S.Schema.To<typeof AgentToken>;

export const getAgentTokenForRegistrationId = (registrationId: number) =>
  queryOp1(AgentToken)(
    "select registration_id, access_token, expires_at, scope, audience, created from registration_agent_tokens where registration_id = $1",
    [registrationId]
  );

export const setAgentTokenForRegistrationId = (
  registrationId: number,
  token: {
    accessToken: string;
    expiresAt: Date | undefined;
    scope: string | undefined;
    audience: string;
  }
) =>
  query(S.unknown)(
    `insert into registration_agent_tokens (registration_id, access_token, expires_at, scope, audience)
      values ($1, $2, $3, $4, $5)
      on conflict (registration_id)
      do update set access_token = excluded.access_token, expires_at = excluded.expires_at,
        scope = excluded.scope, audience = excluded.audience, created = now()`,
    [
      registrationId,
      token.accessToken,
      token.expiresAt ?? null,
      token.scope ?? null,
      token.audience,
    ]
  );

export const deleteAgentTokenForRegistrationId = (registrationId: number) =>
  query(S.unknown)(
    "delete from registration_agent_tokens where registration_id = $1",
    [registrationId]
  );
