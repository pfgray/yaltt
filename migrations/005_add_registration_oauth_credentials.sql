-- Migration: Add OAuth2 credentials for the Canvas API key created by the
-- api_configuration extension. Canvas doesn't return these during dynamic
-- registration, so they're entered after an admin reviews the API key.

CREATE TABLE IF NOT EXISTS registration_oauth_credentials (
  registration_id integer PRIMARY KEY REFERENCES registrations(id) ON DELETE CASCADE,
  client_id       varchar(255) NOT NULL,
  client_secret   varchar(255) NOT NULL
);
