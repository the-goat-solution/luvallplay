-- Lane S: Community (the club feed, renamed) becomes global, post by post.
-- The author picks who can see each post: "My club" ('club', the default,
-- exactly as every post so far) or "Everyone on Luvallplay" ('everyone').
-- Every existing post stays 'club'. (0037 was another branch's number; that
-- migration comes after this one, as 0039.)
--
-- 1. social_posts.visibility, text NOT NULL DEFAULT 'club'. A constant
--    default: since Postgres 11 the column is added in the catalog only, no
--    table rewrite, and every existing row reads 'club'.
-- 2. Two checks, in the same ALTER TABLE as the column:
--    - social_posts_visibility_check: 'club' or 'everyone';
--    - social_posts_everyone_kind_check: only a person's own words or photo
--      ('text', 'photo') may be 'everyone'. Automatic posts (a match, a
--      rank-up) stay in their club: they are read from the club's own Arena
--      rows, which row-level security keeps to that club.
--    Every existing row is 'club', so both pass. Postgres checks them in one
--    read of the table, under the lock the ALTER already holds. NOT VALID and
--    then VALIDATE (0029, 0033) would buy nothing here: in one transaction
--    the ALTER's lock is held until the commit either way, and the table is a
--    pilot's (a few hundred rows at most).
-- 3. social_everyone_post_photo(post_id, viewer_id, report): the photo of a
--    post shared with everyone, for a person in another club. player_photos
--    is a club's table (row-level security, 0007), so under
--    TENANT_SCOPE=enforce the feed's join can't see another club's photo.
--    SECURITY DEFINER with a fixed search path, like moderation_post_photo_url
--    (0026) and market_photo_states (0033); callable by the app's role only.
--    It answers only when all of these hold, and otherwise gives no row:
--    - the post is 'everyone' and 'visible';
--    - its photo is approved, not deleted, the author's own post photo, filed
--      under the post's club;
--    - its author's account is live, not suspended from Social (by account
--      id, as the feed's own check), and still in the post's club with
--      Social on there (social_clubs_of, 0023);
--    - the viewer has Social somewhere;
--    - the post's club has banned neither of the two;
--    - neither has blocked the other. With `report` (filing a report, and
--      nothing else), a block made AFTER the post doesn't hide it: the same
--      rule as the app's report read (lib/social/posts.ts, blockOkWith), so a
--      post seen before a block can be reported with its photo kept.
--    The app keeps its own full filters on top (suspensions by email and
--    phone too, the pilot list); this is the floor under them.
--
-- The lock: ALTER TABLE takes social_posts' ACCESS EXCLUSIVE lock until the
-- migration's transaction commits (milliseconds: no rewrite, and one read of
-- a small table for the checks); the runner's lock_timeout of 3 s makes it
-- give up, changing nothing, if a long query holds the table. social_posts
-- is platform-wide (no tenant_id, no row-level security, 0023): nothing about
-- tenancy changes.
--
-- Additive: one column whose value for every existing row is 'club' (what
-- the app already does), two checks every row passes, one function. No row
-- of any table changes, and the app before this change runs unchanged (it
-- never names the column, and its inserts get the default).
--
-- Its SECURITY DEFINER function reads past row-level security, so its owner
-- must bypass it: the first statement refuses to run as a role that doesn't
-- (superuser or BYPASSRLS), as 0029's and 0033's do.
DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION '0038 must run as a role with BYPASSRLS (or a superuser): % has neither, and its SECURITY DEFINER function would see one club only', current_user
      USING HINT = 'Run the migration as the database owner that holds BYPASSRLS, as production''s does (0007).';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE social_posts
  ADD COLUMN visibility text DEFAULT 'club' NOT NULL,
  ADD CONSTRAINT social_posts_visibility_check CHECK (visibility IN ('club', 'everyone')),
  ADD CONSTRAINT social_posts_everyone_kind_check CHECK (visibility = 'club' OR kind IN ('text', 'photo'));
--> statement-breakpoint
CREATE FUNCTION social_everyone_post_photo(p_post_id bigint, p_viewer_id integer, p_report boolean DEFAULT false) RETURNS TABLE (display_url text, width integer, height integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
  SELECT ph.display_url, ph.width, ph.height
  FROM social_posts p
  JOIN players a ON a.id = p.author_id AND a.deleted_at IS NULL
  JOIN player_photos ph ON ph.id = p.photo_id AND ph.player_id = p.author_id AND ph.tenant_id = p.club_id
   AND ph.purpose = 'social' AND ph.status = 'approved' AND ph.deleted_at IS NULL
  WHERE p.id = p_post_id AND p.visibility = 'everyone' AND p.state = 'visible'
    AND EXISTS (SELECT 1 FROM social_clubs_of(p.author_id) AS pc(c) WHERE pc.c = p.club_id)
    AND NOT EXISTS (SELECT 1 FROM player_suspensions s
                    WHERE s.player_id = p.author_id AND s.action = 'suspend' AND s.scope IN ('social', 'all') AND (s.until IS NULL OR s.until > now())
                      AND NOT EXISTS (SELECT 1 FROM player_suspensions u WHERE u.action = 'unsuspend' AND u.player_id = s.player_id AND u.id > s.id AND (u.scope = 'all' OR u.scope = s.scope)))
    AND EXISTS (SELECT 1 FROM social_clubs_of(p_viewer_id))
    AND NOT EXISTS (SELECT 1 FROM social_club_bans cb WHERE cb.club_id = p.club_id AND cb.player_id IN (p_viewer_id, p.author_id))
    AND NOT EXISTS (SELECT 1 FROM user_blocks b
                    WHERE ((b.blocker_id = p_viewer_id AND b.blocked_id = p.author_id) OR (b.blocker_id = p.author_id AND b.blocked_id = p_viewer_id))
                      AND (NOT p_report OR b.created_at <= p.created_at))
$fn$;
--> statement-breakpoint
DO $$
BEGIN
  -- A function can be run by anyone unless that is taken back. This one reads
  -- across clubs, so only the app's role may call it.
  REVOKE ALL ON FUNCTION social_everyone_post_photo(bigint, integer, boolean) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION social_everyone_post_photo(bigint, integer, boolean) TO luvallplay_app;
END $$;
