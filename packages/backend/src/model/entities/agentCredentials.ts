import * as S from "@effect/schema/Schema";
import { query, queryOp1 } from "../../db/db";

export const AgentCredentials = S.struct({
  registration_id: S.number,
  client_id: S.string,
  scope: S.nullable(S.string),
  audience: S.nullable(S.string),
  mcp_url: S.nullable(S.string),
});

export const getAgentCredentialsForRegistrationId = (registrationId: number) =>
  queryOp1(AgentCredentials)(
    "select registration_id, client_id, scope, audience, mcp_url from registration_agent_credentials where registration_id = $1",
    [registrationId]
  );

export const setAgentCredentialsForRegistrationId = (
  registrationId: number,
  clientId: string,
  scope: string | undefined,
  audience: string | undefined,
  mcpUrl: string | undefined
) =>
  query(S.unknown)(
    `insert into registration_agent_credentials (registration_id, client_id, scope, audience, mcp_url)
      values ($1, $2, $3, $4, $5)
      on conflict (registration_id)
      do update set client_id = excluded.client_id, scope = excluded.scope,
        audience = excluded.audience, mcp_url = excluded.mcp_url`,
    [registrationId, clientId, scope ?? null, audience ?? null, mcpUrl ?? null]
  );

export type AgentCredentials = S.Schema.To<typeof AgentCredentials>;
