-- Lane S (Social and Marketplace), Marketplace plan Tasks 2 and 3, after
-- review. 0031 and 0032 were already applied to a copy of production, so
-- they are not edited; this changes what they made. Built hidden (decision
-- AQ): nothing calls any of it until a club is on the Marketplace pilot list
-- (MARKET_PILOT_TENANTS, empty).
--
-- 1. market_photo_states (0031) is replaced. It answered for ANY listing id
--    it was given: the photo files of hidden, removed and other clubs'
--    listings, and each photo's id, to whoever held the app's role. It now
--    takes the viewer too, returns only what lib/marketplace/browse.ts reads
--    (listing, position, file, state), and only for listings that viewer may
--    see: their own player listing (any state but a moderator's removal), a
--    club listing of a club they are an owner or admin of, or, not hidden
--    and from one of their Marketplace clubs, an `active` or `committed`
--    listing, or a `sold` one they were the confirmed buyer of. A file
--    waiting for its check goes to the seller (or the club's admins) only.
--    The callers keep their own filters (blocks, suspensions, the pilot
--    switch); this is the floor under them.
-- 2. market_club_admins(club_id), new: the club's current owners and admins
--    (live accounts). A club's listing is the club's: buyers' notices go to
--    these people, never to whoever created the listing (who may since have
--    been demoted or left). club_roles is one club's under
--    TENANT_SCOPE=enforce, hence a SECURITY DEFINER function, as 0023/0026/0031.
-- 3. market_contact_reveals: the buyer of a club's listing is given the
--    CLUB's contact address (tenants.terms.contact_email), never an admin's
--    personal login email. Such a reveal names the club (other_club_id)
--    instead of a person (other_id): exactly one of the two is set.
-- 4. Reports: an answer can be reported on its own ('answer', the question's
--    id; its author is the seller), so an abusive answer is no longer filed
--    against the person who asked. The two target_type checks of 0024 gain
--    'answer' and keep the four club kinds 0029 added (arena_note,
--    pair_name, avatar, gallery_photo). Existing rows all pass (nothing is
--    called 'answer' yet).
-- 5. market_notices (0032): the app's role may change read_at only.
--
-- Grants, said plainly (0031's comment "New tables get every right by
-- default" overstated it): 0007 set default privileges so that a table the
-- MIGRATING ROLE creates gives luvallplay_app SELECT, INSERT, UPDATE and
-- DELETE (not TRUNCATE, REFERENCES or TRIGGER), and a sequence USAGE and
-- SELECT; 0031 and 0032 also granted those four explicitly. DELETE stays on
-- market_members, market_listings, market_questions and market_commitments
-- (and market_notices): the plan's Task 5 forgetMarket deletes, in the
-- app's role, a person's membership row, their listings, the questions they
-- asked on others' listings, their commitments, and their notices
-- (market_notices.player_id is ON DELETE RESTRICT, so it must). DELETE on
-- market_listing_photos is used today (a listing's photo list is rewritten
-- on an edit). Nothing else is granted, so nothing else is revoked.
--
-- Not purely additive: one function is dropped and recreated with another
-- signature, one column loses NOT NULL, and two check constraints are
-- widened. Nothing calls the old function while the Marketplace is hidden,
-- and 0031-0033 go to production together, before any code that reads them.
-- No row of any existing table changes. The two checks are added NOT VALID
-- and then validated, each in a statement of its own, as 0029 does: the
-- same final constraint, with the row check kept apart.
--
-- Its SECURITY DEFINER functions read past row-level security, so their
-- owner must bypass it: the first statement below refuses to run as a role
-- that doesn't (superuser or BYPASSRLS), as 0029's does.
DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION '0033 must run as a role with BYPASSRLS (or a superuser): % has neither, and its SECURITY DEFINER functions would see one club only', current_user
      USING HINT = 'Run the migration as the database owner that holds BYPASSRLS, as production''s does (0007).';
  END IF;
END $$;
--> statement-breakpoint
CREATE FUNCTION market_club_admins(p_club_id integer) RETURNS SETOF integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
  SELECT r.player_id
  FROM club_roles r
  JOIN players p ON p.id = r.player_id AND p.deleted_at IS NULL
  WHERE r.tenant_id = p_club_id AND r.role IN ('owner', 'admin')
  ORDER BY 1
$fn$;
--> statement-breakpoint
DROP FUNCTION market_photo_states(bigint[]);
--> statement-breakpoint
CREATE FUNCTION market_photo_states(p_listing_ids bigint[], p_viewer_id integer) RETURNS TABLE (listing_id bigint, "position" smallint, url text, state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
  WITH shown AS (
    SELECT l.id, l.seller_player_id, l.club_id,
           ((l.seller_club_id IS NULL AND l.seller_player_id = p_viewer_id)
             OR (l.seller_club_id IS NOT NULL AND p_viewer_id IN (SELECT market_club_admins(l.seller_club_id)))) AS seller
    FROM market_listings l
    WHERE l.id = ANY(p_listing_ids) AND NOT l.removed_by_moderation
  )
  SELECT lp.listing_id, lp.position,
         CASE WHEN ph.status = 'approved' OR (s.seller AND ph.status IN ('needs_review', 'pending')) THEN ph.display_url END,
         CASE WHEN ph.status = 'approved' THEN 'approved' WHEN ph.status IN ('needs_review', 'pending') THEN 'waiting' ELSE 'gone' END
  FROM shown s
  JOIN market_listings l ON l.id = s.id
  JOIN market_listing_photos lp ON lp.listing_id = s.id
  LEFT JOIN player_photos ph ON ph.id = lp.photo_id AND ph.player_id = s.seller_player_id AND ph.tenant_id = s.club_id
    AND ph.purpose = 'market' AND ph.deleted_at IS NULL
  WHERE s.seller
     OR (l.hidden_at IS NULL
         AND l.club_id IN (SELECT market_clubs_of(p_viewer_id))
         AND (l.status IN ('active', 'committed')
              OR (l.status = 'sold' AND EXISTS (SELECT 1 FROM market_commitments c WHERE c.listing_id = l.id AND c.buyer_id = p_viewer_id AND c.state = 'confirmed'))))
  ORDER BY lp.listing_id, lp.position
$fn$;
--> statement-breakpoint
ALTER TABLE market_contact_reveals ALTER COLUMN other_id DROP NOT NULL;
--> statement-breakpoint
-- The club whose contact address was given (the buyer of a club's listing). Then other_id is NULL.
ALTER TABLE market_contact_reveals ADD COLUMN other_club_id integer;
--> statement-breakpoint
ALTER TABLE market_contact_reveals ADD CONSTRAINT market_contact_reveals_other_check CHECK ((other_id IS NULL) <> (other_club_id IS NULL));
--> statement-breakpoint
ALTER TABLE content_reports DROP CONSTRAINT content_reports_target_type_check;
--> statement-breakpoint
ALTER TABLE content_reports ADD CONSTRAINT content_reports_target_type_check
  CHECK (target_type IN ('profile', 'post', 'comment', 'listing', 'question', 'answer', 'arena_note', 'pair_name', 'avatar', 'gallery_photo')) NOT VALID;
--> statement-breakpoint
ALTER TABLE content_reports VALIDATE CONSTRAINT content_reports_target_type_check;
--> statement-breakpoint
ALTER TABLE moderation_actions DROP CONSTRAINT moderation_actions_target_type_check;
--> statement-breakpoint
ALTER TABLE moderation_actions ADD CONSTRAINT moderation_actions_target_type_check
  CHECK (target_type IN ('profile', 'post', 'comment', 'listing', 'question', 'answer', 'arena_note', 'pair_name', 'avatar', 'gallery_photo')) NOT VALID;
--> statement-breakpoint
ALTER TABLE moderation_actions VALIDATE CONSTRAINT moderation_actions_target_type_check;
--> statement-breakpoint
DO $$
BEGIN
  -- A notice is read, never rewritten: only read_at may change.
  REVOKE UPDATE ON market_notices FROM luvallplay_app;
  GRANT UPDATE (read_at) ON market_notices TO luvallplay_app;
  -- The reveal log stays append only; the app names the club it gave.
  GRANT INSERT (other_club_id) ON market_contact_reveals TO luvallplay_app;
  -- Cross-club reads: the app's role only.
  REVOKE ALL ON FUNCTION market_club_admins(integer), market_photo_states(bigint[], integer) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION market_club_admins(integer), market_photo_states(bigint[], integer) TO luvallplay_app;
END $$;
