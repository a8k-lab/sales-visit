-- Additive: preserve operational data and fixture provenance receipts.
-- Operational demo ownership is inherited from explicitly marked Sales Force
-- and Outlet parents. This ledger distinguishes interactive writes from managed
-- baseline fixtures, and survives session revocation/expiry.
CREATE TABLE demo_write_audit (
  id text PRIMARY KEY NOT NULL,
  actor_id text NOT NULL,
  effective_user_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  effective_role text NOT NULL CHECK (effective_role IN ('admin','supervisor','sales_force')),
  operation text NOT NULL,
  target_id text NOT NULL,
  session_id text NOT NULL,
  environment text NOT NULL CHECK (environment IN ('local','staging')),
  created_at integer NOT NULL DEFAULT (unixepoch() * 1000) CHECK (typeof(created_at)='integer')
);
CREATE INDEX demo_write_audit_target ON demo_write_audit(target_id);
ALTER TABLE telegram_demo_visit_drafts ADD COLUMN visit_id text REFERENCES visits(id) ON DELETE RESTRICT;
ALTER TABLE web_sessions ADD COLUMN demo_mode integer NOT NULL DEFAULT 0 CHECK (demo_mode IN (0,1));
UPDATE web_sessions SET demo_mode=1 WHERE NOT EXISTS (
  SELECT 1 FROM telegram_identities t WHERE t.user_id=web_sessions.user_id
);
