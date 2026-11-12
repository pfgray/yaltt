import * as S from "@effect/schema/Schema";
import { query, queryOp1 } from "../../db/db";

const OauthCredentials = S.struct({
  registration_id: S.number,
  client_id: S.string,
  client_secret: S.string,
});

export const getOauthCredentialsForRegistrationId = (registrationId: number) =>
  queryOp1(OauthCredentials)(
    "select registration_id, client_id, client_secret from registration_oauth_credentials where registration_id = $1",
    [registrationId]
  );

export const setOauthCredentialsForRegistrationId = (
  registrationId: number,
  clientId: string,
  clientSecret: string
) =>
  query(S.unknown)(
    `insert into registration_oauth_credentials (registration_id, client_id, client_secret)
      values ($1, $2, $3)
      on conflict (registration_id)
      do update set client_id = excluded.client_id, client_secret = excluded.client_secret`,
    [registrationId, clientId, clientSecret]
  );
