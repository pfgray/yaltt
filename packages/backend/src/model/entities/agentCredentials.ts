import * as S from "@effect/schema/Schema";
import { query, queryOp1 } from "../../db/db";

const AgentCredentials = S.struct({
  registration_id: S.number,
  client_id: S.string,
  scope: S.nullable(S.string),
});

export const getAgentCredentialsForRegistrationId = (registrationId: number) =>
  queryOp1(AgentCredentials)(
    "select registration_id, client_id, scope from registration_agent_credentials where registration_id = $1",
    [registrationId]
  );

export const setAgentCredentialsForRegistrationId = (
  registrationId: number,
  clientId: string,
  scope: string | undefined
) =>
  query(S.unknown)(
    `insert into registration_agent_credentials (registration_id, client_id, scope)
      values ($1, $2, $3)
      on conflict (registration_id)
      do update set client_id = excluded.client_id, scope = excluded.scope`,
    [registrationId, clientId, scope ?? null]
  );
