-- Lane S (store launch, U7; Apple guideline 1.2): report and block wherever
-- another player's words or pictures appear outside Social. Reports reuse
-- Social's tables and queues (0024); blocks outside Social get a table of
-- their own.
--
-- 1. Four more kinds of report target, in content_reports and in
--    moderation_actions (both checks widened the same way):
--      arena_note     an Arena challenge's note (arena_challenges.note), by
--                     the challenge's id
--      pair_name      an Arena pair's name (arena_pairs.name), by the pair's id
--      avatar         a player's photo (players.avatar_url), by the account's id
--      gallery_photo  a club Gallery photo (player_photos, purpose 'gallery'),
--                     by the photo's id
--    Nothing else about a report changes. A serious reason (child_safety
--    among them) still goes only to the platform's queue: the existing
--    content_reports_serious_is_platform_check holds for every kind.
--
-- 2. player_blocks: one player hides another's notes, pair name and photo
--    from themselves, in one club. Club-owned, with row-level security from
--    the first day (tenant_isolation, as 0007). Not Social's user_blocks:
--    that table is platform-wide (no tenant_id, no row-level security), a
--    block there works both ways and ends follows, and it names people by
--    their Social profile, which most players outside the Social pilot
--    don't have. The app's role may read, add and remove rows; never change
--    one (a block is put on or taken off).
--
-- 3. Two functions for the review queues, SECURITY DEFINER with a fixed
--    search path, like moderation_post_photo_url (0026). arena_challenges,
--    arena_pairs and player_photos are clubs' tables (row-level security),
--    and the platform's queue shows every club's reports:
--      moderation_club_target(type, id)    what a reported target is now:
--                                          its author's account, its words,
--                                          its picture's URL, and whether it
--                                          is visible, hidden or gone.
--      moderation_take_down(type, id)      a moderator takes it down: the
--                                          note or the pair's name or the
--                                          player's photo is cleared; a
--                                          Gallery photo is hidden.
--    Each answers only for a kind above and only for a target someone has
--    reported (take-down: one with an open report). Callable by the app's
--    role only.
--
-- Additive: one new, empty table and two functions; two checks accept more.
-- No row of any existing table changes. Both checks are re-added NOT VALID
-- and then validated, so the tables are only briefly locked (content_reports
-- and moderation_actions are small).
ALTER TABLE content_reports DROP CONSTRAINT content_reports_target_type_check;
--> statement-breakpoint
ALTER TABLE content_reports ADD CONSTRAINT content_reports_target_type_check
  CHECK (target_type IN ('profile', 'post', 'comment', 'listing', 'question', 'arena_note', 'pair_name', 'avatar', 'gallery_photo')) NOT VALID;
--> statement-breakpoint
ALTER TABLE content_reports VALIDATE CONSTRAINT content_reports_target_type_check;
--> statement-breakpoint
ALTER TABLE moderation_actions DROP CONSTRAINT moderation_actions_target_type_check;
--> statement-breakpoint
ALTER TABLE moderation_actions ADD CONSTRAINT moderation_actions_target_type_check
  CHECK (target_type IN ('profile', 'post', 'comment', 'listing', 'question', 'arena_note', 'pair_name', 'avatar', 'gallery_photo')) NOT VALID;
--> statement-breakpoint
ALTER TABLE moderation_actions VALIDATE CONSTRAINT moderation_actions_target_type_check;
--> statement-breakpoint
CREATE TABLE player_blocks (
  tenant_id integer NOT NULL,
  -- Who doesn't want to see the other's notes, pair name and photo.
  blocker_id integer NOT NULL,
  blocked_id integer NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT player_blocks_pkey PRIMARY KEY (tenant_id, blocker_id, blocked_id),
  CONSTRAINT player_blocks_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT player_blocks_blocker_id_fkey FOREIGN KEY (blocker_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT player_blocks_blocked_id_fkey FOREIGN KEY (blocked_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT player_blocks_not_self_check CHECK (blocker_id <> blocked_id)
);
--> statement-breakpoint
CREATE INDEX player_blocks_blocker_id_idx ON player_blocks (blocker_id);
--> statement-breakpoint
CREATE INDEX player_blocks_blocked_id_idx ON player_blocks (blocked_id);
--> statement-breakpoint
CREATE FUNCTION moderation_club_target(p_type text, p_id bigint)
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
  ) x
  WHERE EXISTS (SELECT 1 FROM content_reports r WHERE r.target_type = p_type AND r.target_id = p_id)
$fn$;
--> statement-breakpoint
CREATE FUNCTION moderation_take_down(p_type text, p_id bigint) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
DECLARE
  changed integer := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM content_reports r WHERE r.target_type = p_type AND r.target_id = p_id AND r.status = 'open') THEN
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
  ELSE
    RETURN false;
  END IF;
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed > 0;
END $fn$;
--> statement-breakpoint
DO $$
BEGIN
  ALTER TABLE player_blocks ENABLE ROW LEVEL SECURITY;
  ALTER TABLE player_blocks FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON player_blocks FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
  -- New tables get every right by default (0007). A block is put on or taken off, never changed.
  REVOKE ALL ON player_blocks FROM luvallplay_app;
  GRANT SELECT, INSERT, DELETE ON player_blocks TO luvallplay_app;
  -- A function can be run by anyone unless that is taken back. These two
  -- read and write across clubs, so only the app's role may call them.
  REVOKE ALL ON FUNCTION moderation_club_target(text, bigint), moderation_take_down(text, bigint) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION moderation_club_target(text, bigint), moderation_take_down(text, bigint) TO luvallplay_app;
END $$;
