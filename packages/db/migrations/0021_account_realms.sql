-- Same schema in both DBs. Guarded setup changes this row only in DEMO_DB.
CREATE TABLE database_metadata (
  singleton INTEGER PRIMARY KEY NOT NULL CHECK (singleton=1),
  realm TEXT NOT NULL CHECK (realm IN ('real','demo'))
);
INSERT INTO database_metadata(singleton,realm) VALUES(1,'real');

-- Restricted maintenance history. External historical actors are archived,
-- never materialized as demo Telegram identities or privileged users.
CREATE TABLE maintenance_archive (
  operation_id TEXT NOT NULL,
  table_name TEXT NOT NULL,
  record_key TEXT NOT NULL,
  record_json TEXT NOT NULL CHECK(json_valid(record_json)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()*1000),
  PRIMARY KEY(operation_id,table_name,record_key)
);

-- Temporary internal Bot-to-business credentials are revoked locally during
-- persona transitions; unrelated browser sessions are not touched.
ALTER TABLE web_sessions ADD COLUMN telegram_actor_id TEXT;
ALTER TABLE web_sessions ADD COLUMN telegram_session_key TEXT;

-- Real DB control plane only: a tombstone pins Telegram to demo even when its
-- target DB/session is unavailable or expired. No cross-database user FK.
CREATE TABLE telegram_realm_routes (
  telegram_user_id TEXT PRIMARY KEY NOT NULL,
  session_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
