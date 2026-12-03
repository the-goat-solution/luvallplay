-- Push notifications for Community (Social): comments, kudos and new followers.
--
-- push_prefs.category gains one kind, 'social'. Only the CHECK changes: no row
-- of any table is touched. A person who already has a phone registered gets
-- the new kind ON until they switch it off (the application reads "no row" as
-- on for this kind only; apps/web/lib/push/devices.ts), so no backfill.
ALTER TABLE push_prefs DROP CONSTRAINT push_prefs_category_check;
--> statement-breakpoint
ALTER TABLE push_prefs ADD CONSTRAINT push_prefs_category_check CHECK (category IN ('challenge', 'result', 'message', 'reminder', 'roster', 'payment', 'social'));
