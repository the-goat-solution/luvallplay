-- Lane S (Social plan, the whole-branch security review): two small changes.
-- Nothing existing is altered but one right taken back.
--
-- 1. social_photo_files_known(urls): which of these file URLs belong to a
--    row of player_photos, in any club, deleted or not. A file in a person's
--    Social or Marketplace photo folder that no row names was uploaded and
--    never registered (or its registration was refused): nothing checked it,
--    nothing shows it, and only the store's listing knows it is there.
--    Deleting an account removes those files at once, and a periodic sweep
--    removes any older than a day (lib/social/photos.ts). player_photos is a
--    club's table (row-level security, 0007), so under TENANT_SCOPE=enforce
--    the app's connection sees one club's rows and would take another
--    club's registered file for an unregistered one. This function answers
--    across clubs. SECURITY DEFINER with a fixed search path, like
--    moderation_post_photo_url (0026); callable by the app's role only. It
--    gives back only URLs it was given.
--
-- 2. The app's role may no longer DELETE from content_reports (granted by
--    0024 and never used: a report is closed, not removed; account deletion
--    only empties the reporter and the details). Removing a report is the
--    database owner's job (the seeds' --remove runs as the owner).
--
-- No table is added or removed, and no row changes.
CREATE FUNCTION social_photo_files_known(p_urls text[]) RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
  SELECT DISTINCT f.url
  FROM player_photos ph
  CROSS JOIN LATERAL (VALUES (ph.display_url), (ph.original_url), (ph.thumb_url)) AS f(url)
  WHERE f.url = ANY(p_urls)
$fn$;
--> statement-breakpoint
DO $$
BEGIN
  -- A function can be run by anyone unless that is taken back. This one reads
  -- across clubs, so only the app's role may call it.
  REVOKE ALL ON FUNCTION social_photo_files_known(text[]) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION social_photo_files_known(text[]) TO luvallplay_app;
  -- Reports are closed, never removed, by the app.
  REVOKE DELETE ON content_reports FROM luvallplay_app;
END $$;
