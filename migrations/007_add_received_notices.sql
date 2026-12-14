-- Migration: Store the Platform Notification Service notices a registration
-- receives so they can be inspected in the UI.

CREATE TABLE IF NOT EXISTS received_notices (
  id              serial PRIMARY KEY,
  created         timestamp NOT NULL DEFAULT now(),
  registration_id integer NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
  notice_type     varchar(255),
  payload         jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS received_notices_registration_id_idx
  ON received_notices (registration_id, id DESC);
