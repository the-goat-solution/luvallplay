-- Lane S: Community (the club feed, renamed) becomes global, post by post.
-- The author picks who can see each post: "My club" ('club', the default,
-- exactly as every post so far) or "Everyone on Luvallplay" ('everyone').
-- Every existing post stays 'club'. (0037 is another branch's; this is 0038.)
--
-- 1. social_posts.visibility, text NOT NULL DEFAULT 'club'. A constant
--    default: since Postgres 11 the column is added in the catalog only, no
--    table rewrite, and every existing row reads 'club'.
-- 2. Two checks, each added NOT VALID and then validated in a statement of
--    its own, as 0029 and 0033 do:
--    - social_posts_visibility_check: 'club' or 'everyone';
--    - social_posts_everyone_kind_check: only a person's own words or photo
--      ('text', 'photo') may be 'everyone'. Automatic posts (a match, a
--      rank-up) stay in their club: they are read from the club's own Arena
--      rows, which row-level security keeps to that club.
--    Every existing row is 'club', so both pass; the validation reads the
--    table once (Social is a pilot: a few hundred rows at most).
-- 3. social_everyone_post_photo(post_id, viewer_id): the photo of a post
--    shared with everyone, for a person in another club. player_photos is a
--    club's table (row-level security, 0007), so under TENANT_SCOPE=enforce
--    the feed's join can't see another club's photo. SECURITY DEFINER with a
--    fixed search path, like moderation_post_photo_url (0026) and
--    market_photo_states (0033); callable by the app's role only. It answers
--    only for a post that is 'everyone' and 'visible', with its photo
--    approved, of the post's author and filed under the post's club, and
--    only when the viewer has Social somewhere, neither of the two has
--    blocked the other, and the post's club has banned neither. Anything
--    else (a 'club' post, a held or hidden one, another person's photo, an
--    id nobody has): no row. The app keeps its own full filters on top
--    (suspensions, the pilot list); this is the floor under them.
--
-- The lock: ALTER TABLE takes social_posts' ACCESS EXCLUSIVE lock until the
-- migration's transaction commits (milliseconds: no rewrite, and the
-- validations read a small table); the runner's lock_timeout of 3 s makes it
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
ALTER TABLE social_posts ADD COLUMN visibility text DEFAULT 'club' NOT NULL;
--> statement-breakpoint
ALTER TABLE social_posts ADD CONSTRAINT social_posts_visibility_check CHECK (visibility IN ('club', 'everyone')) NOT VALID;
--> statement-breakpoint
ALTER TABLE social_posts VALIDATE CONSTRAINT social_posts_visibility_check;
--> statement-breakpoint
ALTER TABLE social_posts ADD CONSTRAINT social_posts_everyone_kind_check CHECK (visibility = 'club' OR kind IN ('text', 'photo')) NOT VALID;
--> statement-breakpoint
ALTER TABLE social_posts VALIDATE CONSTRAINT social_posts_everyone_kind_check;
--> statement-breakpoint
CREATE FUNCTION social_everyone_post_photo(p_post_id bigint, p_viewer_id integer) RETURNS TABLE (display_url text, width integer, height integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
  SELECT ph.display_url, ph.width, ph.height
  FROM social_posts p
  JOIN player_photos ph ON ph.id = p.photo_id AND ph.player_id = p.author_id AND ph.tenant_id = p.club_id
   AND ph.purpose = 'social' AND ph.status = 'approved' AND ph.deleted_at IS NULL
  WHERE p.id = p_post_id AND p.visibility = 'everyone' AND p.state = 'visible'
    AND EXISTS (SELECT 1 FROM social_clubs_of(p_viewer_id))
    AND NOT EXISTS (SELECT 1 FROM user_blocks b
                    WHERE (b.blocker_id = p_viewer_id AND b.blocked_id = p.author_id) OR (b.blocker_id = p.author_id AND b.blocked_id = p_viewer_id))
    AND NOT EXISTS (SELECT 1 FROM social_club_bans cb WHERE cb.club_id = p.club_id AND cb.player_id IN (p_viewer_id, p.author_id))
$fn$;
--> statement-breakpoint
DO $$
BEGIN
  -- A function can be run by anyone unless that is taken back. This one reads
  -- across clubs, so only the app's role may call it.
  REVOKE ALL ON FUNCTION social_everyone_post_photo(bigint, integer) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION social_everyone_post_photo(bigint, integer) TO luvallplay_app;
END $$;
