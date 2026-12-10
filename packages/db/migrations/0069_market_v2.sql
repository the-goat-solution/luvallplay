-- The Marketplace, second round: how an item gets to its buyer, ten photos,
-- photo sizes for the full-screen viewer, and trade ratings (seller and buyer
-- rate each other after a completed sale). Design:
-- docs/design/marketplace-v2-backend/ratings-design.md. "Ratings" elsewhere in
-- this database are badminton SKILL ratings (ratings, rating_*); these are
-- TRADE ratings and are always named market_trade*.
--
-- 1. market_listings.delivery_options   how the seller hands the item over:
--    any of 'delivery', 'pickup', 'meetup', at least one, each once. NOT NULL
--    with a constant default, so the column is added without rewriting the
--    table (Postgres 11+ keeps the default in the catalogue), every listing
--    made before this reads as pick-up or a public meet-up (what a listing
--    meant until now: "Meet in a public place"), and the app deployed before
--    this change, which never names the column, keeps writing listings.
-- 2. market_listing_photos: positions 1 to 10 (were 1 to 6). The check is
--    replaced: added NOT VALID, then validated, each in its own statement, as
--    0033 does, so the rows are checked without holding the table's lock for
--    the scan. Every existing row (1 to 6) passes.
-- 3. market_photo_files(listing_ids, viewer)   market_photo_states (0033)
--    with each photo's width and height, for the app's full-screen viewer.
--    The same floor, word for word: only listings that viewer may see, and a
--    file waiting for its check to the seller (or the club's admins) only.
--    A NEW function: market_photo_states stays as it is, so the app deployed
--    before this change keeps running. SECURITY DEFINER, fixed search path,
--    callable by the app's role only.
-- 4. market_trades   one row = the seller marked a listing sold to the buyer
--    they had confirmed. Platform-wide, like market_listings: no tenant_id,
--    no row-level security. One per listing, ever.
--      status        awaiting_buyer (the buyer is asked to confirm),
--                    completed (the buyer confirmed, or confirm_by passed
--                    with no dispute), disputed (the buyer says it didn't
--                    happen), cancelled (released or withdrawn before
--                    completion, or an account in it was deleted)
--      confirm_by    when it completes by itself (7 days after the sale)
--      completed_by  'buyer' or 'auto'
--      rating_closes_at  when the rating window shuts (30 days after completion)
--      seller_id, buyer_id   NULL once that account is deleted
--      listing_id    NULL once the listing row is gone (its seller's account
--                    was deleted); ON DELETE SET NULL, so a rating the buyer
--                    wrote outlives it
--      confirm_asked_at, rate_asked_at, dispute_told_at   each notice is
--                    claimed once by one UPDATE ... WHERE ... IS NULL
-- 5. market_trade_ratings   one row = one side's rating of the other.
--      rater_role    'seller' or 'buyer': who wrote it. One per role per trade.
--      rater_id      NULL once the writer's account is deleted (the stars
--                    stay, anonymised; the comment is deleted with them)
--      ratee_id      who it is about. Deleted with that account.
--      stars 1 to 5; comment at most 300 characters
--      state         visible, hidden (a moderator), removed (a moderator, for good)
--      published_at  blind ratings: set when both sides have rated, or when
--                    the window closes; NULL until then (only its writer
--                    sees it)
--      told_at       the "you were rated" notice, claimed once
-- 6. Reports: a trade rating can be reported ('trade_rating', the rating's
--    id; its author is the rater). The two target_type checks gain it, added
--    NOT VALID and then validated, as 0033 and 0055 do. Every existing row
--    passes (nothing is called 'trade_rating' yet).
--
-- Additive in effect: one column with a default, two new empty tables, one
-- new function, three checks widened. No existing row changes, and the app
-- before this change runs unchanged. Locks: ADD COLUMN and the constraint
-- swaps take ACCESS EXCLUSIVE for the moment of each statement (no scan under
-- it); CREATE TABLE with foreign keys takes SHARE ROW EXCLUSIVE on players,
-- tenants and market_listings for a moment. The runner's lock_timeout of 3 s
-- makes each give up, changing nothing, if a long query holds the table.
--
-- To undo (before any trade exists): DROP TABLE market_trade_ratings,
-- market_trades; DROP FUNCTION market_photo_files(bigint[], integer); ALTER
-- TABLE market_listings DROP COLUMN delivery_options; put the three checks
-- back as 0031 and 0055 wrote them (only while no photo sits past position 6
-- and no report names a trade_rating); remove 0069 from
-- drizzle.__drizzle_migrations.
DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION '0069 must run as a role with BYPASSRLS (or a superuser): % has neither, and its SECURITY DEFINER function would see one club only', current_user
      USING HINT = 'Run the migration as the database owner that holds BYPASSRLS, as production''s does (0007).';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE market_listings ADD COLUMN delivery_options text[] NOT NULL DEFAULT ARRAY['pickup', 'meetup']::text[];
--> statement-breakpoint
ALTER TABLE market_listings ADD CONSTRAINT market_listings_delivery_options_check
  CHECK (cardinality(delivery_options) BETWEEN 1 AND 3
     AND delivery_options <@ ARRAY['delivery', 'pickup', 'meetup']::text[]
     AND delivery_options IN (ARRAY['delivery'], ARRAY['pickup'], ARRAY['meetup'], ARRAY['delivery', 'pickup'], ARRAY['delivery', 'meetup'], ARRAY['pickup', 'meetup'], ARRAY['delivery', 'pickup', 'meetup'])) NOT VALID;
--> statement-breakpoint
ALTER TABLE market_listings VALIDATE CONSTRAINT market_listings_delivery_options_check;
--> statement-breakpoint
ALTER TABLE market_listing_photos DROP CONSTRAINT market_listing_photos_position_check;
--> statement-breakpoint
ALTER TABLE market_listing_photos ADD CONSTRAINT market_listing_photos_position_check CHECK (position BETWEEN 1 AND 10) NOT VALID;
--> statement-breakpoint
ALTER TABLE market_listing_photos VALIDATE CONSTRAINT market_listing_photos_position_check;
--> statement-breakpoint
CREATE FUNCTION market_photo_files(p_listing_ids bigint[], p_viewer_id integer)
RETURNS TABLE (listing_id bigint, "position" smallint, url text, width integer, height integer, state text)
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
         CASE WHEN ph.status = 'approved' OR (s.seller AND ph.status IN ('needs_review', 'pending')) THEN ph.width END,
         CASE WHEN ph.status = 'approved' OR (s.seller AND ph.status IN ('needs_review', 'pending')) THEN ph.height END,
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
CREATE TABLE market_trades (
  id bigserial PRIMARY KEY,
  listing_id bigint,
  seller_id integer,
  buyer_id integer,
  club_id integer NOT NULL,
  status text NOT NULL DEFAULT 'awaiting_buyer',
  sold_at timestamp with time zone NOT NULL DEFAULT now(),
  confirm_by timestamp with time zone NOT NULL,
  completed_at timestamp with time zone,
  completed_by text,
  rating_closes_at timestamp with time zone,
  disputed_at timestamp with time zone,
  confirm_asked_at timestamp with time zone,
  rate_asked_at timestamp with time zone,
  dispute_told_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT market_trades_listing_id_key UNIQUE (listing_id),
  CONSTRAINT market_trades_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES market_listings(id) ON DELETE SET NULL,
  CONSTRAINT market_trades_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT market_trades_buyer_id_fkey FOREIGN KEY (buyer_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT market_trades_club_id_fkey FOREIGN KEY (club_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT market_trades_status_check CHECK (status IN ('awaiting_buyer', 'completed', 'disputed', 'cancelled')),
  CONSTRAINT market_trades_completed_by_check CHECK (completed_by IN ('buyer', 'auto')),
  -- Completed means all three are set; anything else means none is.
  CONSTRAINT market_trades_completed_check CHECK ((status = 'completed') = (completed_at IS NOT NULL) AND (completed_at IS NULL) = (completed_by IS NULL) AND (completed_at IS NULL) = (rating_closes_at IS NULL)),
  CONSTRAINT market_trades_parties_check CHECK (seller_id IS NULL OR buyer_id IS NULL OR seller_id <> buyer_id),
  CONSTRAINT market_trades_confirm_by_check CHECK (confirm_by > sold_at)
);
--> statement-breakpoint
CREATE INDEX market_trades_seller_idx ON market_trades (seller_id, sold_at DESC, id DESC);
--> statement-breakpoint
CREATE INDEX market_trades_buyer_idx ON market_trades (buyer_id, sold_at DESC, id DESC);
--> statement-breakpoint
-- The daily job's two reads: trades to complete, and windows to close.
CREATE INDEX market_trades_confirm_by_idx ON market_trades (confirm_by) WHERE status = 'awaiting_buyer';
--> statement-breakpoint
CREATE INDEX market_trades_club_idx ON market_trades (club_id);
--> statement-breakpoint
CREATE TABLE market_trade_ratings (
  id bigserial PRIMARY KEY,
  trade_id bigint NOT NULL,
  rater_role text NOT NULL,
  rater_id integer,
  ratee_id integer NOT NULL,
  stars smallint NOT NULL,
  comment text,
  state text NOT NULL DEFAULT 'visible',
  published_at timestamp with time zone,
  told_at timestamp with time zone,
  edited_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT market_trade_ratings_trade_role_key UNIQUE (trade_id, rater_role),
  CONSTRAINT market_trade_ratings_trade_id_fkey FOREIGN KEY (trade_id) REFERENCES market_trades(id) ON DELETE CASCADE,
  CONSTRAINT market_trade_ratings_rater_id_fkey FOREIGN KEY (rater_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT market_trade_ratings_ratee_id_fkey FOREIGN KEY (ratee_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT market_trade_ratings_rater_role_check CHECK (rater_role IN ('seller', 'buyer')),
  CONSTRAINT market_trade_ratings_stars_check CHECK (stars BETWEEN 1 AND 5),
  CONSTRAINT market_trade_ratings_comment_check CHECK (char_length(comment) BETWEEN 1 AND 300),
  CONSTRAINT market_trade_ratings_state_check CHECK (state IN ('visible', 'hidden', 'removed')),
  CONSTRAINT market_trade_ratings_self_check CHECK (rater_id IS NULL OR rater_id <> ratee_id)
);
--> statement-breakpoint
-- A member's public ratings, newest first, by the role they were rated in (the rater's role is the other one).
CREATE INDEX market_trade_ratings_ratee_idx ON market_trade_ratings (ratee_id, rater_role, published_at DESC, id DESC) WHERE state = 'visible' AND published_at IS NOT NULL;
--> statement-breakpoint
CREATE INDEX market_trade_ratings_rater_idx ON market_trade_ratings (rater_id);
--> statement-breakpoint
-- Every rating about one person, whatever its state: deleting an account deletes them, and the foreign key's own check reads them.
CREATE INDEX market_trade_ratings_about_idx ON market_trade_ratings (ratee_id);
--> statement-breakpoint
-- The daily job publishes one-sided ratings whose window has closed.
CREATE INDEX market_trade_ratings_unpublished_idx ON market_trade_ratings (trade_id) WHERE published_at IS NULL;
--> statement-breakpoint
ALTER TABLE content_reports DROP CONSTRAINT content_reports_target_type_check;
--> statement-breakpoint
ALTER TABLE content_reports ADD CONSTRAINT content_reports_target_type_check
  CHECK (target_type IN ('profile', 'post', 'comment', 'listing', 'question', 'answer', 'arena_note', 'pair_name', 'avatar', 'gallery_photo', 'tag', 'club_cover', 'trade_rating')) NOT VALID;
--> statement-breakpoint
ALTER TABLE content_reports VALIDATE CONSTRAINT content_reports_target_type_check;
--> statement-breakpoint
ALTER TABLE moderation_actions DROP CONSTRAINT moderation_actions_target_type_check;
--> statement-breakpoint
ALTER TABLE moderation_actions ADD CONSTRAINT moderation_actions_target_type_check
  CHECK (target_type IN ('profile', 'post', 'comment', 'listing', 'question', 'answer', 'arena_note', 'pair_name', 'avatar', 'gallery_photo', 'tag', 'club_cover', 'trade_rating')) NOT VALID;
--> statement-breakpoint
ALTER TABLE moderation_actions VALIDATE CONSTRAINT moderation_actions_target_type_check;
--> statement-breakpoint
DO $$
BEGIN
  -- Tables the migrating role creates give the app's role SELECT, INSERT, UPDATE and DELETE (0007's default
  -- privileges); said again here so the grant doesn't depend on who runs this. DELETE is used: deleting an
  -- account deletes the ratings about it, and a trade nothing is left of (lib/marketplace/data-rights.ts).
  GRANT SELECT, INSERT, UPDATE, DELETE ON market_trades, market_trade_ratings TO luvallplay_app;
  GRANT USAGE, SELECT ON SEQUENCE market_trades_id_seq, market_trade_ratings_id_seq TO luvallplay_app;
  -- Cross-club read: the app's role only.
  REVOKE ALL ON FUNCTION market_photo_files(bigint[], integer) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION market_photo_files(bigint[], integer) TO luvallplay_app;
END $$;
