-- Pairs ladder and challenge matches (3-week build sheet item 2.8; module
-- `polls`, whose recorded results the challenge games are played through).
-- Two players of a club register as a standing PAIR (the partner says yes), the
-- club's active pairs sit on one ranked LADDER (position 1 is the top), and a
-- pair may CHALLENGE a pair up to three places above it
-- (packages/core/src/ladder). An accepted challenge becomes an ordinary open
-- game of the four players (open_matches, 0046); its result is entered and
-- validated through the existing result flow (match_results, 0047), which is
-- also what moves ratings. When that result is validated the ladder is settled:
-- a challenger who won swaps places with the pair above and earns bonus ladder
-- points. A challenge nobody answers lapses (a forfeit win for the challenger at
-- most once in 30 days), one that is accepted but never played expires.
--
-- Ladder points are the ladder's own tally (the sum of ladder_challenges.bonus
-- a pair has won), worked out when read: nothing here stores a running total
-- that could drift. They are not Wolf Points, and no rating code reads these
-- tables (the result itself is what counts for ratings).
--
-- Two new club-owned tables, each with row-level security from the first day
-- (tenant_isolation, as 0040, 0042, 0046, 0047 and 0057) and the club's default
-- tenant_id (COALESCE(app_tenant_id(), 1), as 0010 gave every club table):
--
-- 1. ladder_pairs: a pair of two club members. `player_a` < `player_b` (the same
--    two people are always the same pair). `status` is pending (the partner has
--    not answered), active (on the ladder, `position` set) or retired (left the
--    ladder; `position` empty, `retired_at` set). The positions of a club's
--    active pairs are unique; the unique index is DEFERRABLE (checked at the end
--    of the statement) so two pairs can swap places in one UPDATE. That a person
--    is in at most one pending or active pair is kept by the app, which holds a
--    per-club advisory lock while it checks and writes. Never deleted.
-- 2. ladder_challenges: one challenge. `challenger_position` and
--    `defender_position` are where the pairs stood when it was issued.
--    `respond_by` is the answer deadline, `play_by` the deadline once accepted,
--    `open_match_id` the game made when it was accepted. `winner_pair_id`,
--    `forfeit`, `swapped` and `bonus` say how it was settled. A pair is in at
--    most one open (pending or accepted) challenge, as challenger or defender
--    (partial unique indexes for each role; the app checks the other).
--    Never deleted.
--
-- Every foreign key to players is ON DELETE RESTRICT (accounts are only ever
-- soft-deleted: tests/account-fks.test.ts); a deleted account keeps its pair's
-- history and the pair is retired by the app. Within a club, foreign keys name
-- tenant_id too, so a row can't point at another club's pair or game. Every
-- foreign key has an index that starts with its columns.
--
-- Additive: two new, empty tables. No existing table, row, function or grant
-- changes, and the app before this change never names them (so a rollback of
-- the app leaves them unused). Locks: only the new tables', plus the brief
-- SHARE ROW EXCLUSIVE lock a new foreign key takes on tenants, players and
-- open_matches (no rows are read: the new tables are empty); the runner's
-- lock_timeout of 3 s makes it give up, changing nothing, if a long query
-- holds any of them.
--
-- To undo (before any pair is saved): DROP TABLE ladder_challenges, ladder_pairs;
-- and remove 0061 from drizzle.__drizzle_migrations.
CREATE TABLE ladder_pairs (
  id serial PRIMARY KEY,
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  -- The two players, lower id first.
  player_a integer NOT NULL,
  player_b integer NOT NULL,
  -- An optional name for the pair ("The Smashing Pumpkins").
  name text,
  status text DEFAULT 'pending' NOT NULL,
  -- 1 is the top. Set exactly while the pair is active.
  position smallint,
  -- Who proposed the pair (one of the two).
  created_by integer NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  -- When the partner said yes (the pair joined the bottom of the ladder).
  activated_at timestamp with time zone,
  retired_at timestamp with time zone,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT ladder_pairs_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT ladder_pairs_player_a_fkey FOREIGN KEY (player_a) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT ladder_pairs_player_b_fkey FOREIGN KEY (player_b) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT ladder_pairs_created_by_fkey FOREIGN KEY (created_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT ladder_pairs_tenant_id_id_key UNIQUE (tenant_id, id),
  -- Positions are unique among a club's active pairs; checked at the end of the statement so a swap is one UPDATE.
  CONSTRAINT ladder_pairs_position_key UNIQUE (tenant_id, position) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT ladder_pairs_players_check CHECK (player_a < player_b),
  CONSTRAINT ladder_pairs_creator_check CHECK (created_by IN (player_a, player_b)),
  CONSTRAINT ladder_pairs_status_check CHECK (status IN ('pending', 'active', 'retired')),
  CONSTRAINT ladder_pairs_name_check CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 40),
  CONSTRAINT ladder_pairs_position_check CHECK (position IS NULL OR position BETWEEN 1 AND 200),
  -- Only an active pair has a place on the ladder.
  CONSTRAINT ladder_pairs_position_status_check CHECK ((status = 'active') = (position IS NOT NULL)),
  -- A pair that was ever on the ladder says when; a retired one says when it left.
  CONSTRAINT ladder_pairs_retired_check CHECK ((status = 'retired') = (retired_at IS NOT NULL)),
  CONSTRAINT ladder_pairs_activated_check CHECK (status <> 'active' OR activated_at IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX ladder_pairs_player_a_idx ON ladder_pairs (player_a);
--> statement-breakpoint
CREATE INDEX ladder_pairs_player_b_idx ON ladder_pairs (player_b);
--> statement-breakpoint
CREATE INDEX ladder_pairs_created_by_idx ON ladder_pairs (created_by);
--> statement-breakpoint
CREATE INDEX ladder_pairs_tenant_status_idx ON ladder_pairs (tenant_id, status);
--> statement-breakpoint
CREATE TABLE ladder_challenges (
  id serial PRIMARY KEY,
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  challenger_pair_id integer NOT NULL,
  defender_pair_id integer NOT NULL,
  -- Where the two pairs stood when the challenge was issued.
  challenger_position smallint NOT NULL,
  defender_position smallint NOT NULL,
  status text DEFAULT 'pending' NOT NULL,
  -- The player who issued it (one of the challenging pair).
  issued_by integer NOT NULL,
  issued_at timestamp with time zone DEFAULT now() NOT NULL,
  -- The challenged pair must answer by now; after that the challenge lapses.
  respond_by timestamp with time zone NOT NULL,
  -- Who answered (accepted or declined) and when.
  responded_by integer,
  responded_at timestamp with time zone,
  -- The game made when it was accepted (an open_matches row of the four players), and the date it must be played by.
  open_match_id integer,
  play_by timestamp with time zone,
  -- How it ended: set once, with the final status.
  settled_at timestamp with time zone,
  winner_pair_id integer,
  -- A lapsed challenge counted as a forfeit win for the challenger.
  forfeit boolean DEFAULT false NOT NULL,
  -- The two pairs swapped places.
  swapped boolean DEFAULT false NOT NULL,
  -- Ladder points the winner earned (0 for a forfeit or a defender's win).
  bonus smallint DEFAULT 0 NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT ladder_challenges_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT ladder_challenges_challenger_in_club_fkey FOREIGN KEY (tenant_id, challenger_pair_id) REFERENCES ladder_pairs(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ladder_challenges_defender_in_club_fkey FOREIGN KEY (tenant_id, defender_pair_id) REFERENCES ladder_pairs(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ladder_challenges_winner_in_club_fkey FOREIGN KEY (tenant_id, winner_pair_id) REFERENCES ladder_pairs(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ladder_challenges_match_in_club_fkey FOREIGN KEY (tenant_id, open_match_id) REFERENCES open_matches(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ladder_challenges_issued_by_fkey FOREIGN KEY (issued_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT ladder_challenges_responded_by_fkey FOREIGN KEY (responded_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT ladder_challenges_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT ladder_challenges_status_check CHECK (status IN ('pending', 'accepted', 'declined', 'lapsed', 'played', 'expired', 'cancelled')),
  CONSTRAINT ladder_challenges_pairs_check CHECK (challenger_pair_id <> defender_pair_id),
  CONSTRAINT ladder_challenges_positions_check CHECK (challenger_position BETWEEN 1 AND 200 AND defender_position BETWEEN 1 AND 200 AND defender_position < challenger_position),
  CONSTRAINT ladder_challenges_bonus_check CHECK (bonus BETWEEN 0 AND 1000),
  -- A challenge that is still going has no end; one that is over says when.
  CONSTRAINT ladder_challenges_settled_check CHECK ((status IN ('pending', 'accepted')) = (settled_at IS NULL)),
  -- An accepted (or later played or expired) challenge has its game and deadline.
  CONSTRAINT ladder_challenges_game_check CHECK ((open_match_id IS NULL) = (play_by IS NULL)),
  CONSTRAINT ladder_challenges_accepted_check CHECK (status <> 'accepted' OR (open_match_id IS NOT NULL AND responded_at IS NOT NULL)),
  CONSTRAINT ladder_challenges_pending_check CHECK (status <> 'pending' OR (open_match_id IS NULL AND responded_at IS NULL)),
  -- A winner is one of the two pairs, and only a played or forfeited challenge has one.
  CONSTRAINT ladder_challenges_winner_check CHECK (winner_pair_id IS NULL OR winner_pair_id IN (challenger_pair_id, defender_pair_id)),
  CONSTRAINT ladder_challenges_played_check CHECK (CASE status WHEN 'played' THEN winner_pair_id IS NOT NULL AND NOT forfeit WHEN 'lapsed' THEN (forfeit AND winner_pair_id = challenger_pair_id) OR (NOT forfeit AND winner_pair_id IS NULL) ELSE winner_pair_id IS NULL AND NOT forfeit END),
  CONSTRAINT ladder_challenges_forfeit_check CHECK (NOT forfeit OR (status = 'lapsed' AND swapped AND bonus = 0))
);
--> statement-breakpoint
-- A pair is in at most one open challenge as challenger, and at most one as defender (the app checks it is not both).
CREATE UNIQUE INDEX ladder_challenges_open_challenger_key ON ladder_challenges (tenant_id, challenger_pair_id) WHERE status IN ('pending', 'accepted');
--> statement-breakpoint
CREATE UNIQUE INDEX ladder_challenges_open_defender_key ON ladder_challenges (tenant_id, defender_pair_id) WHERE status IN ('pending', 'accepted');
--> statement-breakpoint
-- A game belongs to one challenge.
CREATE UNIQUE INDEX ladder_challenges_open_match_key ON ladder_challenges (tenant_id, open_match_id) WHERE open_match_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX ladder_challenges_challenger_idx ON ladder_challenges (tenant_id, challenger_pair_id);
--> statement-breakpoint
CREATE INDEX ladder_challenges_defender_idx ON ladder_challenges (tenant_id, defender_pair_id);
--> statement-breakpoint
CREATE INDEX ladder_challenges_winner_idx ON ladder_challenges (tenant_id, winner_pair_id);
--> statement-breakpoint
CREATE INDEX ladder_challenges_open_match_idx ON ladder_challenges (tenant_id, open_match_id);
--> statement-breakpoint
CREATE INDEX ladder_challenges_issued_by_idx ON ladder_challenges (issued_by);
--> statement-breakpoint
CREATE INDEX ladder_challenges_responded_by_idx ON ladder_challenges (responded_by);
--> statement-breakpoint
CREATE INDEX ladder_challenges_due_idx ON ladder_challenges (tenant_id, status, respond_by);
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ladder_pairs', 'ladder_challenges'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
  -- New tables get every right by default (0007). A pair retires and a challenge
  -- ends; neither is ever deleted.
  REVOKE DELETE ON ladder_pairs, ladder_challenges FROM luvallplay_app;
END $$;
