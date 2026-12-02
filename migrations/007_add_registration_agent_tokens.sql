-- Migration: Store the access token from the AI Agent authorization code flow,
-- and the audience and MCP server URL the agent key was registered for.
-- One token per registration. A new sign-in replaces it.

CREATE TABLE IF NOT EXISTS registration_agent_tokens (
  registration_id integer PRIMARY KEY REFERENCES registrations(id) ON DELETE CASCADE,
  access_token    text NOT NULL,
  expires_at      timestamp,
  scope           text,
  audience        text NOT NULL,
  created         timestamp NOT NULL DEFAULT now()
);

ALTER TABLE registration_agent_credentials ADD COLUMN IF NOT EXISTS audience text;
ALTER TABLE registration_agent_credentials ADD COLUMN IF NOT EXISTS mcp_url text;
