-- Migration: Track the notice handler subscriptions Yaltt has successfully
-- set on a platform, one per registration, deployment and notice type.

CREATE TABLE IF NOT EXISTS notice_subscriptions (
  id              serial PRIMARY KEY,
  created         timestamp NOT NULL DEFAULT now(),
  registration_id integer NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
  deployment_id   varchar(255) NOT NULL,
  notice_type     varchar(255) NOT NULL,
  handler         text NOT NULL,
  UNIQUE (registration_id, deployment_id, notice_type)
);
