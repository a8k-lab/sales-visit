CREATE TABLE `telegram_interactions` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_telegram_id` text NOT NULL,
	`context_key` text NOT NULL,
	`kind` text NOT NULL,
	`state` text NOT NULL,
	`expires_at` integer NOT NULL,
	`consumed_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	CONSTRAINT "telegram_interactions_json" CHECK(json_valid("telegram_interactions"."state"))
);
--> statement-breakpoint
CREATE INDEX `telegram_interactions_actor_idx` ON `telegram_interactions` (`actor_telegram_id`,`context_key`);--> statement-breakpoint
CREATE INDEX `telegram_interactions_expiry_idx` ON `telegram_interactions` (`expires_at`);
-- Permission transitions invalidate old navigation and keyboard revisions without
-- deleting financial answers. This remains atomic even for same-second changes.
CREATE TRIGGER telegram_interactions_account_changed AFTER UPDATE OF status,role,sales_force_id ON users
WHEN OLD.status IS NOT NEW.status OR OLD.role IS NOT NEW.role OR OLD.sales_force_id IS NOT NEW.sales_force_id
BEGIN
 DELETE FROM telegram_interactions WHERE actor_telegram_id IN(SELECT telegram_user_id FROM telegram_identities WHERE user_id=NEW.id UNION SELECT telegram_user_id FROM telegram_demo_sessions WHERE user_id=NEW.id);
 UPDATE telegram_visit_drafts SET revision=revision+1 WHERE user_id=NEW.id;
 UPDATE telegram_demo_visit_drafts SET revision=revision+1 WHERE user_id IN(SELECT telegram_user_id FROM telegram_demo_sessions WHERE user_id=NEW.id);
END;
-- Same signed-window invalidation contract as 0023/0024; no normal-traffic counter writes.
CREATE TRIGGER recovery_epoch_telegram_interactions_insert AFTER INSERT ON telegram_interactions
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real') AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_interactions_update AFTER UPDATE ON telegram_interactions
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real') AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_interactions_delete AFTER DELETE ON telegram_interactions
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real') AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;