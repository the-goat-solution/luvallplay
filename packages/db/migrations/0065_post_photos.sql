-- Community: several photos in one post, shown as a carousel (build sheet item C8).
--
-- social_post_photos   the photos of a post after its first, at positions 2
--                      to 6, in the author's order. The first photo stays
--                      where every post's photo has always been,
--                      social_posts.photo_id, so every post written before
--                      this change, every app that reads one photo, and every
--                      path that reads it (the feed's join, reports, the
--                      moderation queue, deleting a post or an account) is
--                      unchanged. Each row names a player_photos row of
--                      purpose 'social': the same store, the same image check
--                      (SafeSearch), the same admin review (Admin -> Photos),
--                      and the same reads (approved, not deleted, the
--                      author's own, filed under the post's club). No second
--                      photo store.
--                      One photo is in at most one post: its own unique key
--                      here, as social_posts_photo_id_key there (the app
--                      checks both tables behind the author's lock, so a
--                      photo can't be a first photo in one post and a later
--                      one in another). A row goes with its post (ON DELETE
--                      CASCADE: deleting an account deletes its posts) and
--                      the author deleting the post deletes the rows first
--                      (lib/social/posts.ts deletePost). A photo row can't
--                      go while a post points at it (ON DELETE RESTRICT, as
--                      for photo_id). No UPDATE: a post's photos are written
--                      once, with the post.
--
-- social_everyone_post_more_photos(post_ids, viewer_id, report)
--                      the later photos of posts shared with everyone, for a
--                      person in another club. player_photos is a club's
--                      table (row-level security, 0007): under
--                      TENANT_SCOPE=enforce the feed can't read another
--                      club's photo. The same floor, word for word, as
--                      social_everyone_post_photo (0038) for the first photo:
--                      the post is 'everyone' and 'visible'; each photo is
--                      approved, not deleted, the author's own post photo,
--                      filed under the post's club; the author's account is
--                      live, not suspended from Social, still in the post's
--                      club with Social on there; the viewer has Social
--                      somewhere; the club banned neither; no block either
--                      way (with `report`, a block made after the post
--                      doesn't hide it). SECURITY DEFINER, fixed search path,
--                      callable by the app's role only.
--
-- moderation_post_more_photo_urls(post_id)
--                      the display URLs of a reported post's later photos,
--                      in order, for the moderation queue (the first is
--                      moderation_post_photo_url, 0026): a post nobody
--                      reported, or one with no later photo, gives NULL.
--                      SECURITY DEFINER for the same reason as 0026.
--
-- Platform-wide, like social_posts and social_tags: no tenant_id and no
-- row-level security (tests/tenant-id.test.ts, tenant-isolation.test.ts).
-- The post carries the club (social_posts.club_id) and each photo its own
-- tenant_id; every read joins both and checks they agree.
--
-- Additive: one new, empty table and two new functions. No row of any
-- existing table changes, and the app before this change runs unchanged
-- (it never names the table; a post it writes has one photo, as before).
--
-- The functions read past row-level security, so their owner must bypass
-- it: the first statement refuses to run as a role that doesn't (superuser
-- or BYPASSRLS), as 0038's does. Locks: CREATE TABLE with foreign keys takes
-- a SHARE ROW EXCLUSIVE lock on social_posts and player_photos for the
-- moment of the statement (no rows are read); the runner's lock_timeout of
-- 3 s makes it give up, changing nothing, if a long query holds either.
--
-- To undo (before any post has a second photo): DROP FUNCTION
-- moderation_post_more_photo_urls(bigint),
-- social_everyone_post_more_photos(bigint[], integer, boolean); DROP TABLE
-- social_post_photos.
DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION '0065 must run as a role with BYPASSRLS (or a superuser): % has neither, and its SECURITY DEFINER functions would see one club only', current_user
      USING HINT = 'Run the migration as the database owner that holds BYPASSRLS, as production''s does (0007).';
  END IF;
END $$;
--> statement-breakpoint
CREATE TABLE social_post_photos (
  post_id bigint NOT NULL,
  position smallint NOT NULL,
  photo_id integer NOT NULL,
  CONSTRAINT social_post_photos_pkey PRIMARY KEY (post_id, position),
  CONSTRAINT social_post_photos_post_id_fkey FOREIGN KEY (post_id) REFERENCES social_posts(id) ON DELETE CASCADE,
  CONSTRAINT social_post_photos_photo_id_fkey FOREIGN KEY (photo_id) REFERENCES player_photos(id) ON DELETE RESTRICT,
  -- One photo, one post: deleting one post's photo can never take another's.
  CONSTRAINT social_post_photos_photo_id_key UNIQUE (photo_id),
  -- Position 1 is social_posts.photo_id; six in all (POST_PHOTOS_MAX, @luvallplay/core/social).
  CONSTRAINT social_post_photos_position_check CHECK (position BETWEEN 2 AND 6)
);
--> statement-breakpoint
CREATE FUNCTION social_everyone_post_more_photos(p_post_ids bigint[], p_viewer_id integer, p_report boolean DEFAULT false)
RETURNS TABLE (post_id bigint, "position" smallint, photo_id integer, display_url text, width integer, height integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
  SELECT p.id, spp.position, ph.id, ph.display_url, ph.width, ph.height
  FROM social_posts p
  JOIN players a ON a.id = p.author_id AND a.deleted_at IS NULL
  JOIN social_post_photos spp ON spp.post_id = p.id
  JOIN player_photos ph ON ph.id = spp.photo_id AND ph.player_id = p.author_id AND ph.tenant_id = p.club_id
   AND ph.purpose = 'social' AND ph.status = 'approved' AND ph.deleted_at IS NULL
  WHERE p.id = ANY(p_post_ids) AND p.visibility = 'everyone' AND p.state = 'visible'
    AND EXISTS (SELECT 1 FROM social_clubs_of(p.author_id) AS pc(c) WHERE pc.c = p.club_id)
    AND NOT EXISTS (SELECT 1 FROM player_suspensions s
                    WHERE s.player_id = p.author_id AND s.action = 'suspend' AND s.scope IN ('social', 'all') AND (s.until IS NULL OR s.until > now())
                      AND NOT EXISTS (SELECT 1 FROM player_suspensions u WHERE u.action = 'unsuspend' AND u.player_id = s.player_id AND u.id > s.id AND (u.scope = 'all' OR u.scope = s.scope)))
    AND EXISTS (SELECT 1 FROM social_clubs_of(p_viewer_id))
    AND NOT EXISTS (SELECT 1 FROM social_club_bans cb WHERE cb.club_id = p.club_id AND cb.player_id IN (p_viewer_id, p.author_id))
    AND NOT EXISTS (SELECT 1 FROM user_blocks b
                    WHERE ((b.blocker_id = p_viewer_id AND b.blocked_id = p.author_id) OR (b.blocker_id = p.author_id AND b.blocked_id = p_viewer_id))
                      AND (NOT p_report OR b.created_at <= p.created_at))
  ORDER BY p.id, spp.position
$fn$;
--> statement-breakpoint
CREATE FUNCTION moderation_post_more_photo_urls(p_post_id bigint) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
  SELECT array_agg(ph.display_url ORDER BY spp.position)
  FROM social_posts p
  JOIN social_post_photos spp ON spp.post_id = p.id
  JOIN player_photos ph ON ph.id = spp.photo_id AND ph.deleted_at IS NULL
  WHERE p.id = p_post_id
    AND EXISTS (SELECT 1 FROM content_reports r WHERE r.target_type = 'post' AND r.target_id = p.id)
$fn$;
--> statement-breakpoint
DO $$
BEGIN
  -- New tables get every right by default (0007). A post's photos are written
  -- once, with the post, and deleted with it: never changed.
  REVOKE UPDATE ON social_post_photos FROM luvallplay_app;
  -- A function can be run by anyone unless that is taken back. These read
  -- across clubs, so only the app's role may call them.
  REVOKE ALL ON FUNCTION social_everyone_post_more_photos(bigint[], integer, boolean), moderation_post_more_photo_urls(bigint) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION social_everyone_post_more_photos(bigint[], integer, boolean), moderation_post_more_photo_urls(bigint) TO luvallplay_app;
END $$;
