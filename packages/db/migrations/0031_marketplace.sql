-- Numbering: written as 0028-0032 on the Marketplace branch, renumbered
-- 0031-0035 when it was merged after main's 0028-0030 (notify_channels,
-- club_content_reports, player_identities), with journal dates after
-- 0030's. A Neon copy that ran the old numbers is rebuilt, not migrated.
--
-- Lane S (Social and Marketplace), Marketplace plan Task 2: the Marketplace's
-- tables. Built hidden (decision AQ): nothing reads or writes these until a
-- club is on the Marketplace pilot list (MARKET_PILOT_TENANTS, empty).
--
-- market_members          a person who joined the Marketplace: the 18+
--                         confirmation, the rules version they accepted, and
--                         how other people see them (a display name and a
--                         random public id; never the real name, the account
--                         id or the email, until the contact step).
-- market_listings         an item for sale. club_id is the club it was
--                         listed from (its currency, its sports, the club its
--                         photos are filed under). seller_club_id is set only
--                         for a CLUB listing (made in Admin by an owner or
--                         admin): the "Club" badge. A player's listing never
--                         sets it. terms_version goes up whenever the price,
--                         title, description, condition or photos change, so
--                         a buyer is only ever confirmed on what they saw.
--                         hidden_at and removed_by_moderation are a
--                         moderator's, and the seller can't undo them.
-- market_listing_photos   a listing's photos (rows of player_photos with
--                         purpose 'market'), in order: the first is the cover.
--                         One photo is in at most one listing.
-- market_questions        public questions on a listing, and the seller's answer.
-- market_commitments      "I want to buy": one per buyer per listing, ever; at
--                         most one confirmed per listing.
-- market_contact_reveals  each time the contact button gave someone an email.
--                         Append only: the app's role can add and read rows,
--                         never change or remove one, nor choose its id or
--                         time. No foreign keys: the rows keep their ids
--                         after a listing or an account is gone.
--
-- Additive: six new, empty tables, two functions, and the pg_trgm extension
-- (for the search index). No row of any existing table changes. The code
-- that ships with this migration REQUIRES 0031-0035 applied before it is
-- deployed, even with the Marketplace switched off: account deletion, the
-- data download, blocks and the moderation queue read these tables (only the
-- Marketplace's own endpoints, its access check and its daily job stay off
-- the tables while its pilot list is empty). Apply 0031-0035 first
-- (docs/plans/phase-3-runbook.md 13.4b).
--
-- Its SECURITY DEFINER functions read past row-level security, so their
-- owner must bypass it: the first statement below refuses to run as a role
-- that doesn't (superuser or BYPASSRLS), as 0029's does.
--
-- Platform-wide, like the Social tables (0023): a listing is a person's, seen
-- across clubs, so no tenant_id and no row-level security
-- (tests/tenant-id.test.ts, tenant-isolation.test.ts). Where a row belongs to
-- a club the column is club_id or seller_club_id, and the queries name the
-- club themselves.
DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION '0031 must run as a role with BYPASSRLS (or a superuser): % has neither, and its SECURITY DEFINER functions would see one club only', current_user
      USING HINT = 'Run the migration as the database owner that holds BYPASSRLS, as production''s does (0007).';
  END IF;
END $$;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE TABLE market_members (
  player_id integer NOT NULL,
  -- What other people see and send back: 12 letters and digits, random.
  public_id text NOT NULL,
  display_name text NOT NULL,
  -- "I am 18 or older", and when it was first said.
  adult_confirmed_at timestamp with time zone NOT NULL,
  rules_version text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT market_members_pkey PRIMARY KEY (player_id),
  CONSTRAINT market_members_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT market_members_public_id_key UNIQUE (public_id),
  CONSTRAINT market_members_public_id_check CHECK (public_id ~ '^[0-9A-Za-z]{12}$'),
  CONSTRAINT market_members_display_name_check CHECK (char_length(display_name) BETWEEN 1 AND 40),
  CONSTRAINT market_members_rules_version_check CHECK (char_length(rules_version) BETWEEN 1 AND 20)
);
--> statement-breakpoint
CREATE TABLE market_listings (
  id bigserial PRIMARY KEY,
  seller_player_id integer NOT NULL,
  -- The club the listing was made from: its currency and sports, and the club its photos are filed under.
  club_id integer NOT NULL,
  -- Set only for a club's own listing (the "Club" badge), and then the same club.
  seller_club_id integer,
  sport text NOT NULL,
  category text NOT NULL,
  condition text NOT NULL,
  title text NOT NULL,
  description text DEFAULT '' NOT NULL,
  -- Title and description folded for search (no accents, lower case).
  search_text text NOT NULL,
  price_minor integer NOT NULL,
  currency text NOT NULL,
  -- A town or city, never an address: letters, spaces, hyphens and apostrophes.
  city text,
  status text DEFAULT 'active' NOT NULL,
  renewals smallint DEFAULT 0 NOT NULL,
  terms_version integer DEFAULT 1 NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  -- A moderator's: hidden from everyone but the seller, until a moderator restores it.
  hidden_at timestamp with time zone,
  -- A moderator removed it. Final.
  removed_by_moderation boolean DEFAULT false NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT market_listings_seller_player_id_fkey FOREIGN KEY (seller_player_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT market_listings_club_id_fkey FOREIGN KEY (club_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT market_listings_seller_club_id_fkey FOREIGN KEY (seller_club_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT market_listings_seller_club_check CHECK (seller_club_id IS NULL OR seller_club_id = club_id),
  -- The limits are MARKET_LIMITS in @luvallplay/core/marketplace, counted in characters.
  CONSTRAINT market_listings_sport_check CHECK (char_length(sport) BETWEEN 1 AND 40),
  CONSTRAINT market_listings_category_check CHECK (category IN ('racquets', 'shoes', 'clothing', 'bags', 'balls_shuttles', 'strings_grips', 'training', 'other')),
  CONSTRAINT market_listings_condition_check CHECK (condition IN ('new', 'like_new', 'good', 'fair')),
  CONSTRAINT market_listings_title_check CHECK (char_length(title) BETWEEN 3 AND 80),
  CONSTRAINT market_listings_description_check CHECK (char_length(description) <= 2000),
  CONSTRAINT market_listings_search_text_check CHECK (char_length(search_text) <= 4200),
  CONSTRAINT market_listings_price_minor_check CHECK (price_minor BETWEEN 0 AND 10000000),
  CONSTRAINT market_listings_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT market_listings_city_check CHECK (char_length(city) BETWEEN 2 AND 40 AND city !~ '[0-9]'),
  CONSTRAINT market_listings_status_check CHECK (status IN ('active', 'committed', 'sold', 'expired', 'removed')),
  CONSTRAINT market_listings_renewals_check CHECK (renewals BETWEEN 0 AND 3),
  CONSTRAINT market_listings_terms_version_check CHECK (terms_version >= 1),
  CONSTRAINT market_listings_removed_by_moderation_check CHECK (NOT removed_by_moderation OR status = 'removed')
);
--> statement-breakpoint
-- Browse pages on (created_at, id), newest first.
CREATE INDEX market_listings_status_created_idx ON market_listings (status, created_at DESC, id DESC);
--> statement-breakpoint
-- A seller's own listings, and the cap of 20 active.
CREATE INDEX market_listings_seller_status_idx ON market_listings (seller_player_id, status);
--> statement-breakpoint
CREATE INDEX market_listings_sport_category_status_idx ON market_listings (sport, category, status);
--> statement-breakpoint
-- A club's own listings (Admin), and its cap.
CREATE INDEX market_listings_seller_club_idx ON market_listings (seller_club_id, status) WHERE seller_club_id IS NOT NULL;
--> statement-breakpoint
-- The daily expiry job.
CREATE INDEX market_listings_expiry_idx ON market_listings (expires_at) WHERE status = 'active';
--> statement-breakpoint
-- Search: search_text ILIKE '%word%'.
CREATE INDEX market_listings_search_text_trgm_idx ON market_listings USING gin (search_text gin_trgm_ops);
--> statement-breakpoint
CREATE TABLE market_listing_photos (
  listing_id bigint NOT NULL,
  position smallint NOT NULL,
  photo_id integer NOT NULL,
  CONSTRAINT market_listing_photos_pkey PRIMARY KEY (listing_id, position),
  CONSTRAINT market_listing_photos_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES market_listings(id) ON DELETE CASCADE,
  CONSTRAINT market_listing_photos_photo_id_fkey FOREIGN KEY (photo_id) REFERENCES player_photos(id) ON DELETE RESTRICT,
  -- One photo, one listing: deleting one listing's photo can never take another's.
  CONSTRAINT market_listing_photos_photo_id_key UNIQUE (photo_id),
  CONSTRAINT market_listing_photos_position_check CHECK (position BETWEEN 1 AND 6)
);
--> statement-breakpoint
CREATE TABLE market_questions (
  id bigserial PRIMARY KEY,
  listing_id bigint NOT NULL,
  asker_id integer NOT NULL,
  body text NOT NULL,
  answer text,
  answered_at timestamp with time zone,
  state text DEFAULT 'visible' NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT market_questions_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES market_listings(id) ON DELETE CASCADE,
  CONSTRAINT market_questions_asker_id_fkey FOREIGN KEY (asker_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT market_questions_body_check CHECK (char_length(body) BETWEEN 1 AND 300),
  CONSTRAINT market_questions_answer_check CHECK (char_length(answer) BETWEEN 1 AND 600),
  CONSTRAINT market_questions_answered_check CHECK ((answer IS NULL) = (answered_at IS NULL)),
  CONSTRAINT market_questions_state_check CHECK (state IN ('visible', 'held', 'hidden', 'removed'))
);
--> statement-breakpoint
CREATE INDEX market_questions_listing_idx ON market_questions (listing_id, created_at, id);
--> statement-breakpoint
-- An asker's questions of the last day (20 a day).
CREATE INDEX market_questions_asker_idx ON market_questions (asker_id, created_at);
--> statement-breakpoint
CREATE TABLE market_commitments (
  id bigserial PRIMARY KEY,
  listing_id bigint NOT NULL,
  buyer_id integer NOT NULL,
  state text DEFAULT 'requested' NOT NULL,
  -- The listing's terms the buyer committed to.
  terms_version integer NOT NULL,
  -- "If the seller accepts, they'll get your email address, and you'll get theirs", agreed when.
  email_share_consented_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT market_commitments_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES market_listings(id) ON DELETE CASCADE,
  CONSTRAINT market_commitments_buyer_id_fkey FOREIGN KEY (buyer_id) REFERENCES players(id) ON DELETE RESTRICT,
  -- One commitment per buyer per listing, ever.
  CONSTRAINT market_commitments_listing_buyer_key UNIQUE (listing_id, buyer_id),
  CONSTRAINT market_commitments_state_check CHECK (state IN ('requested', 'confirmed', 'declined', 'withdrawn', 'released')),
  CONSTRAINT market_commitments_terms_version_check CHECK (terms_version >= 1)
);
--> statement-breakpoint
-- At most one confirmed buyer per listing: the backstop under confirmBuyer's lock.
CREATE UNIQUE INDEX market_commitments_one_confirmed_key ON market_commitments (listing_id) WHERE state = 'confirmed';
--> statement-breakpoint
-- A buyer's open commitments (at most 10).
CREATE INDEX market_commitments_buyer_state_idx ON market_commitments (buyer_id, state);
--> statement-breakpoint
CREATE TABLE market_contact_reveals (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  listing_id bigint NOT NULL,
  -- Who pressed the button, and whose email they were given.
  viewer_id integer NOT NULL,
  other_id integer NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX market_contact_reveals_listing_idx ON market_contact_reveals (listing_id);
--> statement-breakpoint
-- Cross-club reads, as social_clubs_of (0023) and moderation_post_photo_url
-- (0026): under TENANT_SCOPE=enforce the app's role sees only its own club's
-- club_members, tenant_modules and player_photos, but a person's Marketplace
-- is all of their clubs. These run as their owner (which row-level security
-- does not bind), with a fixed search path, and answer one narrow question
-- each.
--
-- The clubs where this person is an active member of an active club whose
-- tenant_modules row has the Marketplace on. The platform's own switch (the
-- pilot list) is applied by the app on top (lib/marketplace/members.ts).
CREATE FUNCTION market_clubs_of(p_player_id integer) RETURNS SETOF bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
  SELECT cm.tenant_id::bigint
  FROM club_members cm
  JOIN tenants t ON t.id = cm.tenant_id
  JOIN tenant_modules m ON m.tenant_id = cm.tenant_id
  WHERE cm.user_id = p_player_id AND cm.status = 'active' AND t.status = 'active'
    AND m.module_id = 'marketplace' AND m.enabled
  ORDER BY 1
$fn$;
--> statement-breakpoint
-- The photos of these listings, each with what may be shown of it: 'approved'
-- (with its file), 'waiting' (the image check or an admin hasn't decided;
-- with its file, for the seller only), or 'gone' (refused, hidden, deleted,
-- or no longer the seller's own listing photo filed under the listing's club;
-- no file). Only photos a listing points at, nothing else.
CREATE FUNCTION market_photo_states(p_listing_ids bigint[]) RETURNS TABLE (listing_id bigint, "position" smallint, photo_id integer, url text, state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
  SELECT lp.listing_id, lp.position, lp.photo_id,
         CASE WHEN ph.status IN ('approved', 'needs_review', 'pending') THEN ph.display_url END,
         CASE WHEN ph.status = 'approved' THEN 'approved' WHEN ph.status IN ('needs_review', 'pending') THEN 'waiting' ELSE 'gone' END
  FROM market_listing_photos lp
  JOIN market_listings l ON l.id = lp.listing_id
  LEFT JOIN player_photos ph ON ph.id = lp.photo_id AND ph.player_id = l.seller_player_id AND ph.tenant_id = l.club_id
    AND ph.purpose = 'market' AND ph.deleted_at IS NULL
  WHERE lp.listing_id = ANY(p_listing_ids)
  ORDER BY lp.listing_id, lp.position
$fn$;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON market_members, market_listings, market_listing_photos, market_questions, market_commitments TO luvallplay_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE market_listings_id_seq, market_questions_id_seq, market_commitments_id_seq TO luvallplay_app;
--> statement-breakpoint
DO $$
BEGIN
  -- New tables get every right by default (0007). Take back what must not
  -- happen: a contact reveal is written once and never changed or removed by
  -- the app, which also may not choose its id or time.
  REVOKE ALL ON market_contact_reveals FROM luvallplay_app;
  REVOKE ALL ON SEQUENCE market_contact_reveals_id_seq FROM luvallplay_app;
  GRANT SELECT ON market_contact_reveals TO luvallplay_app;
  GRANT INSERT (listing_id, viewer_id, other_id) ON market_contact_reveals TO luvallplay_app;
  REVOKE UPDATE, DELETE ON market_contact_reveals FROM luvallplay_app;
  -- A function can be run by anyone unless that is taken back. These two
  -- read across clubs, so only the app's role may call them.
  REVOKE ALL ON FUNCTION market_clubs_of(integer), market_photo_states(bigint[]) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION market_clubs_of(integer), market_photo_states(bigint[]) TO luvallplay_app;
END $$;
