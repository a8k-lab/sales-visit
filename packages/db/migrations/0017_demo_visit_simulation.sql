-- Session generations isolate simulation drafts across account switches/logins.
-- Existing credentials keep their read-only access; re-login enables simulation.
ALTER TABLE telegram_demo_sessions ADD COLUMN session_key text NOT NULL DEFAULT '';
--> statement-breakpoint
-- Ephemeral workflow state only. No operational Visit/Stock/fixture foreign keys.
CREATE TABLE telegram_demo_visit_drafts (
  user_id text PRIMARY KEY NOT NULL REFERENCES telegram_demo_sessions(telegram_user_id) ON DELETE CASCADE,
  session_key text NOT NULL,
  submission_key text NOT NULL,
  sales_force_id text NOT NULL,
  step text NOT NULL CHECK (step IN ('outlet','time','notes','followUp','review','submitting','submitted','cancelled','expired')),
  payload text NOT NULL DEFAULT '{}' CHECK (json_valid(payload)),
  revision integer NOT NULL DEFAULT 0 CHECK (typeof(revision) = 'integer' AND revision >= 0),
  last_message integer NOT NULL CHECK (typeof(last_message) = 'integer' AND last_message > 0),
  expires_at integer NOT NULL,
  CHECK (length(session_key) > 0 AND length(submission_key) > 0)
);
