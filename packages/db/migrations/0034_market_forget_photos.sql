-- Lane S (Marketplace plan, Task 5 after review): one function. Nothing
-- existing changes.
--
-- market_forget_listing_photos(player_id, listing_ids): deleting an account
-- deletes its listings (lib/marketplace/data-rights.ts, forgetMarket). A
-- listing's photos are rows of player_photos, a club's table (row-level
-- security, 0007): under TENANT_SCOPE=enforce the app's connection sees one
-- club's rows, so the photos of the person's listing in ANOTHER club were
-- left behind, rows and files, and social_photo_files_known (0027) kept
-- counting those rows, so the sweep of unregistered files never removed
-- the files either: a deleted person's listing photos stayed public.
--
-- This function, in the same transaction as the listings' deletion:
--   - takes the photo list of those listings that the person sells
--     (market_listings.seller_player_id; a club's listing they created and
--     that nobody is left to run counts, one handed to a club owner doesn't,
--     as its seller is then the owner), and deletes it (the app's role may
--     already delete market_listing_photos and market_listings, in any club:
--     they are platform-wide tables);
--   - deletes those photos' player_photos rows, in whatever club, but only
--     the person's own `market` photos that no listing uses any more;
--   - gives back each deleted photo's id and its file URL(s), so the app can
--     remove the files once the transaction has committed.
-- It deletes nothing the app couldn't already delete from that club's own
-- connection, and only for listings the app is deleting anyway.
--
-- SECURITY DEFINER with a fixed search path, like social_photo_files_known
-- (0027) and market_club_admins (0033): its owner bypasses row-level
-- security. Callable by the app's role only.
--
-- No table, column or row changes.
--
-- Its SECURITY DEFINER functions read past row-level security, so their
-- owner must bypass it: the first statement below refuses to run as a role
-- that doesn't (superuser or BYPASSRLS), as 0029's does.
DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION '0034 must run as a role with BYPASSRLS (or a superuser): % has neither, and its SECURITY DEFINER functions would see one club only', current_user
      USING HINT = 'Run the migration as the database owner that holds BYPASSRLS, as production''s does (0007).';
  END IF;
END $$;
--> statement-breakpoint
CREATE FUNCTION market_forget_listing_photos(p_player_id integer, p_listing_ids bigint[]) RETURNS TABLE (photo_id integer, url text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
#variable_conflict use_column
DECLARE
  v_photo_ids integer[];
BEGIN
  WITH links AS (
    DELETE FROM market_listing_photos lp
    USING market_listings l
    WHERE lp.listing_id = l.id AND l.id = ANY(p_listing_ids) AND l.seller_player_id = p_player_id
    RETURNING lp.photo_id
  )
  SELECT coalesce(array_agg(links.photo_id), '{}') INTO v_photo_ids FROM links;

  RETURN QUERY
  WITH gone AS (
    DELETE FROM player_photos ph
    WHERE ph.id = ANY(v_photo_ids) AND ph.player_id = p_player_id AND ph.purpose = 'market'
      AND NOT EXISTS (SELECT 1 FROM market_listing_photos x WHERE x.photo_id = ph.id)
    RETURNING ph.id, ph.original_url, ph.display_url, ph.thumb_url
  )
  SELECT DISTINCT gone.id, f.u
  FROM gone CROSS JOIN LATERAL (VALUES (gone.original_url), (gone.display_url), (gone.thumb_url)) AS f(u)
  WHERE f.u IS NOT NULL
  ORDER BY 1, 2;
END
$fn$;
--> statement-breakpoint
DO $$
BEGIN
  -- A function can be run by anyone unless that is taken back. This one
  -- deletes across clubs, so only the app's role may call it.
  REVOKE ALL ON FUNCTION market_forget_listing_photos(integer, bigint[]) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION market_forget_listing_photos(integer, bigint[]) TO luvallplay_app;
END $$;
