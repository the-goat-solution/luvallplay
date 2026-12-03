-- Moderation and privacy review of tags and club covers (3-week build sheet
-- item C7). Tags (C4, C5) and club covers (C3) are new ways for one person
-- to reach another; both now go into the EXISTING review queues (0024,
-- 0029), with no queue of their own.
--
-- 1. Two more kinds of report target, in content_reports and in
--    moderation_actions (both checks widened the same way):
--      tag         a tag of a person in a post or a comment (social_tags),
--                  by the tag's id. Reported by the person tagged; about the
--                  person who wrote the words. A moderator taking it down
--                  takes the tag off (removed_at), as the tagged person can.
--      club_cover  a club's cover picture (club_covers), by the cover's id.
--                  Always Luvallplay's moderators' to decide (the app routes
--                  it: lib/moderation/reports.ts, platformOnly): the cover
--                  was set by the club's own admins, so the club's queue
--                  must never judge it.
--    Nothing else about a report changes. A serious reason still goes only
--    to the platform's queue (content_reports_serious_is_platform_check).
--
-- 2. Covers in the review queue. club_covers is a club's table (row-level
--    security, 0049), and the platform's queue shows every club's reports,
--    so the cover is read and taken down through the two SECURITY DEFINER
--    functions of 0029, extended here (CREATE OR REPLACE: same signatures,
--    so their grants stay as 0029 made them):
--      moderation_club_target('club_cover', id)  its uploader's account, its
--          alt text, its picture's URL, and 'visible' while it is the club's
--          cover (status approved); no state once replaced or removed. As
--          before, only for a target someone has reported.
--      moderation_take_down(report, 'club_cover', id)  the cover is marked
--          removed (its file address cleared, as C3's own removal does), and
--          the club's theme stops naming it (coverUrl, coverAlt), but only
--          while the theme still names that very picture. The club's row is
--          locked first, then the cover's, in the same order as the admin
--          portal's own set and remove (lib/club-cover.ts), so the two can
--          never deadlock. Only through an open report about exactly this
--          cover, as for every other kind.
--    And one new function, for filing a report about a cover:
--      moderation_club_cover(club_id)  the club's cover as everyone already
--          sees it: its id, its uploader, its URL and alt text, only while it
--          is approved AND the club's theme names that same picture, and the
--          club is active. Everything it gives but the id and the uploader is
--          public by design (C3: the address and alt ride in tenants.theme);
--          those two stay on the server (the report row, and its routing).
--    All three read past row-level security, so their owner must bypass it:
--    the first statement refuses to run as a role that doesn't (superuser or
--    BYPASSRLS), as 0029's and 0038's do. Callable by the app's role only.
--
-- Additive: two checks accept more, two functions answer for one more kind,
-- one new function. No row of any table changes. Locks: dropping and adding a
-- check takes an ACCESS EXCLUSIVE lock on content_reports and on
-- moderation_actions until this migration's transaction commits
-- (milliseconds: both are small; the runner's lock_timeout of 3 s makes it
-- give up, changing nothing, if a long query holds them). Replacing a
-- function takes no table lock.
--
-- To undo (before any tag or cover is reported): put back 0033's two checks
-- and 0029's two functions, DROP FUNCTION moderation_club_cover(integer), and
-- remove 0052 from drizzle.__drizzle_migrations.
DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION '0052 must run as a role with BYPASSRLS (or a superuser): % has neither, and its SECURITY DEFINER functions would see one club only', current_user
      USING HINT = 'Run the migration as the database owner that holds BYPASSRLS, as production''s does (0007).';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE content_reports DROP CONSTRAINT content_reports_target_type_check;
--> statement-breakpoint
ALTER TABLE content_reports ADD CONSTRAINT content_reports_target_type_check
  CHECK (target_type = ANY (ARRAY['profile'::text, 'post'::text, 'comment'::text, 'listing'::text, 'question'::text, 'answer'::text, 'arena_note'::text, 'pair_name'::text, 'avatar'::text, 'gallery_photo'::text, 'tag'::text, 'club_cover'::text])) NOT VALID;
--> statement-breakpoint
ALTER TABLE content_reports VALIDATE CONSTRAINT content_reports_target_type_check;
--> statement-breakpoint
ALTER TABLE moderation_actions DROP CONSTRAINT moderation_actions_target_type_check;
--> statement-breakpoint
ALTER TABLE moderation_actions ADD CONSTRAINT moderation_actions_target_type_check
  CHECK (target_type = ANY (ARRAY['profile'::text, 'post'::text, 'comment'::text, 'listing'::text, 'question'::text, 'answer'::text, 'arena_note'::text, 'pair_name'::text, 'avatar'::text, 'gallery_photo'::text, 'tag'::text, 'club_cover'::text])) NOT VALID;
--> statement-breakpoint
ALTER TABLE moderation_actions VALIDATE CONSTRAINT moderation_actions_target_type_check;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION moderation_club_target(p_type text, p_id bigint)
RETURNS TABLE (author_id integer, words text, picture_url text, state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
  SELECT x.author_id, x.words, x.picture_url, x.state
  FROM (
    SELECT c.posted_by AS author_id, c.note AS words, NULL::text AS picture_url,
           CASE WHEN c.note IS NOT NULL AND btrim(c.note) <> '' THEN 'visible' END AS state
    FROM arena_challenges c WHERE p_type = 'arena_note' AND c.id = p_id
    UNION ALL
    SELECT NULL::integer, p.name, NULL::text,
           CASE WHEN p.name IS NOT NULL AND btrim(p.name) <> '' THEN 'visible' END
    FROM arena_pairs p WHERE p_type = 'pair_name' AND p.id = p_id
    UNION ALL
    SELECT pl.id, NULL::text, pl.avatar_url,
           CASE WHEN pl.avatar_url IS NOT NULL AND pl.deleted_at IS NULL THEN 'visible' END
    FROM players pl WHERE p_type = 'avatar' AND pl.id = p_id
    UNION ALL
    SELECT ph.player_id, ph.caption, ph.display_url,
           CASE WHEN ph.status = 'approved' THEN 'visible' ELSE 'hidden' END
    FROM player_photos ph WHERE p_type = 'gallery_photo' AND ph.id = p_id AND ph.purpose = 'gallery' AND ph.deleted_at IS NULL
    UNION ALL
    SELECT cc.uploaded_by, cc.alt, cc.file_url,
           CASE WHEN cc.status = 'approved' THEN 'visible' END
    FROM club_covers cc WHERE p_type = 'club_cover' AND cc.id = p_id
  ) x
  WHERE EXISTS (SELECT 1 FROM content_reports r WHERE r.target_type = p_type AND r.target_id = p_id)
$fn$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION moderation_take_down(p_report_id bigint, p_type text, p_id bigint) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
DECLARE
  changed integer := 0;
  cover_club integer;
  cover_url text;
BEGIN
  -- Only through the report being acted on: open, and about exactly this target. Its row is locked until
  -- the caller's transaction ends, so a report closed at the same moment can't be acted on twice.
  PERFORM 1 FROM content_reports r WHERE r.id = p_report_id AND r.target_type = p_type AND r.target_id = p_id AND r.status = 'open' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF p_type = 'arena_note' THEN
    UPDATE arena_challenges SET note = NULL WHERE id = p_id AND note IS NOT NULL;
  ELSIF p_type = 'pair_name' THEN
    UPDATE arena_pairs SET name = NULL WHERE id = p_id AND name IS NOT NULL;
  ELSIF p_type = 'avatar' THEN
    UPDATE players SET avatar_url = NULL WHERE id = p_id AND avatar_url IS NOT NULL;
  ELSIF p_type = 'gallery_photo' THEN
    UPDATE player_photos SET status = 'hidden', reviewed_at = now()
    WHERE id = p_id AND purpose = 'gallery' AND deleted_at IS NULL AND status <> 'hidden';
  ELSIF p_type = 'club_cover' THEN
    -- The club's row first, then the cover's: the order lib/club-cover.ts takes them in.
    SELECT cc.tenant_id INTO cover_club FROM club_covers cc WHERE cc.id = p_id;
    IF NOT FOUND THEN
      RETURN false;
    END IF;
    PERFORM 1 FROM tenants t WHERE t.id = cover_club FOR UPDATE;
    SELECT cc.file_url INTO cover_url FROM club_covers cc WHERE cc.id = p_id AND cc.status = 'approved' FOR UPDATE;
    IF NOT FOUND THEN
      RETURN false;
    END IF;
    UPDATE club_covers SET status = 'removed', file_url = NULL, removed_at = now() WHERE id = p_id AND status = 'approved';
    GET DIAGNOSTICS changed = ROW_COUNT;
    -- The theme stops naming it only while it names this very picture (a newer cover stays).
    UPDATE tenants SET theme = COALESCE(theme, '{}'::jsonb) - 'coverUrl' - 'coverAlt', updated_at = now()
    WHERE id = cover_club AND theme ->> 'coverUrl' = cover_url;
    RETURN changed > 0;
  ELSE
    RETURN false;
  END IF;
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed > 0;
END $fn$;
--> statement-breakpoint
CREATE FUNCTION moderation_club_cover(p_club_id integer)
RETURNS TABLE (id integer, uploaded_by integer, file_url text, alt text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
  SELECT cc.id, cc.uploaded_by, cc.file_url, cc.alt
  FROM club_covers cc
  JOIN tenants t ON t.id = cc.tenant_id
  WHERE cc.tenant_id = p_club_id AND cc.status = 'approved' AND t.status = 'active'
    AND t.theme ->> 'coverUrl' = cc.file_url
$fn$;
--> statement-breakpoint
DO $$
BEGIN
  -- A function can be run by anyone unless that is taken back. This one reads across clubs, so only the app's role may call it.
  REVOKE ALL ON FUNCTION moderation_club_cover(integer) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION moderation_club_cover(integer) TO luvallplay_app;
END $$;
