-- One-time initialization receipt, not a continuing privilege grant.
-- Only the real authentication control plane writes this table.
CREATE TABLE first_admin_bootstrap (
  singleton INTEGER PRIMARY KEY NOT NULL CHECK (singleton = 1),
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  telegram_user_id TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CHECK (length(telegram_user_id) > 0 AND telegram_user_id NOT GLOB '*[^0-9]*'
    AND substr(telegram_user_id, 1, 1) BETWEEN '1' AND '9')
);
