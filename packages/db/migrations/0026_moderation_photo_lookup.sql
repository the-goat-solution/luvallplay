-- Lane S (Social plan, Task 7, after review): three small additions for the
-- review queues. Nothing existing changes.
--
-- 1. moderation_actions.club_id: whose decision an action was. The club's id
--    when one of that club's admins acted from the club's queue; NULL when a
--    platform moderator acted (or the system). A club's admin may restore
--    only what that club's own admins hid: never what the platform hid or
--    removed (lib/moderation/queue.ts, act). The table is insert only (0024),
--    so the app's role gains INSERT on this column and nothing else. No
--    foreign key, as for actor_id: the record stands on its own.
--
-- 2. content_reports.escalation_alerted_at: the moderators were emailed that
--    this report went past its deadline. The deadlines job sets it when its
--    email goes, and takes it back when the email fails, so an email that
--    failed is sent again by the next run (lib/moderation/deadlines.ts). The
--    app's role may update this column, as it may alerted_at.
--
-- 3. moderation_post_photo_url(post_id): the display URL of the photo of a
--    post that has been reported, and nothing else. player_photos is a club's
--    table (row-level security, 0007), so under TENANT_SCOPE=enforce the
--    platform's queue couldn't show another club's photo. SECURITY DEFINER
--    with a fixed search path, like social_clubs_of (0023) and
--    link_account_to_rows (0007); callable by the app's role only. A post
--    nobody reported, a deleted photo, or an id nobody has: NULL.
--
-- Both columns are new and empty: existing rows get NULL. content_reports
-- and moderation_actions are platform-wide (no tenant_id, no row-level
-- security); no new table.
ALTER TABLE moderation_actions ADD COLUMN club_id integer;
--> statement-breakpoint
ALTER TABLE content_reports ADD COLUMN escalation_alerted_at timestamp with time zone;
--> statement-breakpoint
CREATE FUNCTION moderation_post_photo_url(p_post_id bigint) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
  SELECT ph.display_url
  FROM social_posts p
  JOIN player_photos ph ON ph.id = p.photo_id AND ph.deleted_at IS NULL
  WHERE p.id = p_post_id
    AND EXISTS (SELECT 1 FROM content_reports r WHERE r.target_type = 'post' AND r.target_id = p.id)
$fn$;
--> statement-breakpoint
DO $$
BEGIN
  -- moderation_actions stays insert only: one more column the app may write.
  GRANT INSERT (club_id) ON moderation_actions TO luvallplay_app;
  GRANT UPDATE (escalation_alerted_at) ON content_reports TO luvallplay_app;
  -- A function can be run by anyone unless that is taken back. This one reads
  -- across clubs, so only the app's role may call it.
  REVOKE ALL ON FUNCTION moderation_post_photo_url(bigint) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION moderation_post_photo_url(bigint) TO luvallplay_app;
END $$;
