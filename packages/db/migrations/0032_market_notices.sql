-- Lane S (Social and Marketplace), Marketplace plan Task 3: the Marketplace's
-- in-app notices. Built hidden (decision AQ): nothing writes or reads this
-- table until a club is on the Marketplace pilot list (MARKET_PILOT_TENANTS,
-- empty).
--
-- market_notices  one line in a person's Marketplace notices: someone wants
--                 to buy their listing, the seller confirmed them, their
--                 question was answered, or the seller changed the terms
--                 after they committed (so they were withdrawn). Ids and a
--                 kind only: no words, no names, no email. The app shows the
--                 listing's title from the listing itself. In-app only:
--                 nothing here is emailed (it is NOT lib/message-notify.ts).
--
-- Additive: one new, empty table. No row of any existing table changes, and
-- the app runs unchanged without it.
--
-- Platform-wide, like the other market_* tables (0031): no tenant_id and no
-- row-level security (tests/tenant-id.test.ts, tenant-isolation.test.ts).
CREATE TABLE market_notices (
  id bigserial PRIMARY KEY,
  -- Whose notice it is.
  player_id integer NOT NULL,
  kind text NOT NULL,
  listing_id bigint NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  read_at timestamp with time zone,
  CONSTRAINT market_notices_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT market_notices_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES market_listings(id) ON DELETE CASCADE,
  CONSTRAINT market_notices_kind_check CHECK (kind IN ('wants_to_buy', 'confirmed', 'answered', 'terms_changed'))
);
--> statement-breakpoint
-- A person's notices, newest first.
CREATE INDEX market_notices_player_idx ON market_notices (player_id, created_at DESC, id DESC);
--> statement-breakpoint
CREATE INDEX market_notices_listing_idx ON market_notices (listing_id);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON market_notices TO luvallplay_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE market_notices_id_seq TO luvallplay_app;
