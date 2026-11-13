-- Migration: Add the client id of the AI Agent key Canvas creates from the
-- agent_configuration extension. It's a public client, so there's no secret.

CREATE TABLE IF NOT EXISTS registration_agent_credentials (
  registration_id integer PRIMARY KEY REFERENCES registrations(id) ON DELETE CASCADE,
  client_id       varchar(255) NOT NULL,
  scope           text
);
