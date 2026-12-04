-- Rating persistence (3-week build sheet item 2.1; design:
-- docs/plans/build-sheet/2.1-rating-persistence-design.md). The Glicko-2
-- maths and the replay are packages/core/src/rating; apps/web/lib/ratings
-- stores what they compute and nothing else writes these tables.
--
-- Three platform tables (PLATFORM_TABLES in packages/db/tenancy.ts: no
-- tenant_id, no row-level security, like social_posts and
-- player_sport_profiles): a rating is a person's skill across the clubs of the
-- region, per sport and discipline, so no one club owns it. Where a club
-- matters it is a column (club_id) and the queries name it.
--
-- 1. rating_matches: the ledger of verified inputs, one row per game that
--    counts. match_id is the core's VerifiedMatch id ("result:1:42",
--    "arena:1:7"): the primary key, so a game is ledgered once however often
--    it is validated, retried or confirmed twice. The account ids of both
--    sides are frozen here once (side_a, side_b: bare ids, no foreign key, so
--    an opponent's ledger keeps a deleted person's id as "a former player").
--    rated_period is the week it counts in, fixed when it is ledgered (a late
--    confirmation lands in the open week). A game that stops counting (voided,
--    disputed) gets excluded_at and a reason: never deleted (DELETE is taken
--    back from the app's role), and it counts again if it is validated again.
-- 2. ratings: the current rating, one row per person, sport and discipline
--    (singles or doubles; mixed counts as doubles in v1). Doubles, never
--    rounded. seed_* is where the rating started (the onboarding level, item
--    1.1, or the default), frozen when the person's first game counts, so a
--    later change of level never reseeds. pending is this week's games, not
--    yet frozen. algo_version says which version of the maths made it.
-- 3. rating_history: one row per person, sport, discipline and frozen week in
--    which they played: the rating before and after, the idle weeks before it
--    and one line per game (games: the opponents, the expected result, the
--    points), for "why did my rating move?". Derived from the ledger: the job
--    rewrites a week when a game in it stops counting (a recompute, never a
--    reverse delta), so a stored rating always equals the replay.
--
-- Private: a person sees their own rating and history; a club's board lists
-- only its active members who show on leaderboards, while the club has the
-- `ratings` module on; history (it names other clubs) is shown to the person
-- only. In "Download my data"; ratings and rating_history go when the account
-- is deleted; a merge moves the duplicate's games to the kept account.
--
-- Foreign keys to players and tenants are ON DELETE RESTRICT (accounts are
-- only ever soft-deleted: tests/account-fks.test.ts); each has an index that
-- starts with its columns (the primary keys start with player_id).
--
-- Additive: three new, empty tables. No existing table, row, function or
-- grant changes, and the app before this change never names them (a rollback
-- of the app leaves them unused). Locks: only the brief SHARE ROW EXCLUSIVE
-- lock a new foreign key takes on players and tenants (no rows are read: the
-- new tables are empty); the runner's lock_timeout of 3 s makes it give up,
-- changing nothing, if a long query holds either.
--
-- To undo (before any rating is stored): DROP TABLE rating_history, ratings,
-- rating_matches; and remove 0051 from drizzle.__drizzle_migrations.
CREATE TABLE rating_matches (
  match_id text NOT NULL,
  source text NOT NULL,
  club_id integer NOT NULL,
  sport text NOT NULL,
  discipline text NOT NULL,
  -- The club's local date of the game.
  played_on date NOT NULL,
  side_a integer[] NOT NULL,
  side_b integer[] NOT NULL,
  winner text NOT NULL,
  -- The rating period (Monday-to-Sunday week, packages/core periodOf) it counts in.
  rated_period integer NOT NULL,
  verified_at timestamp with time zone DEFAULT now() NOT NULL,
  -- Set when it stops counting (voided, disputed, can't be rated); cleared if it counts again.
  excluded_at timestamp with time zone,
  excluded_reason text,
  CONSTRAINT rating_matches_pkey PRIMARY KEY (match_id),
  CONSTRAINT rating_matches_club_id_fkey FOREIGN KEY (club_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT rating_matches_match_id_check CHECK ((char_length(match_id) >= 3) AND (char_length(match_id) <= 100)),
  CONSTRAINT rating_matches_source_check CHECK (source = ANY (ARRAY['arena'::text, 'round-robin'::text, 'match-result'::text])),
  CONSTRAINT rating_matches_sport_check CHECK (sport ~ '^[a-z][a-z-]{1,39}$'::text),
  CONSTRAINT rating_matches_discipline_check CHECK (discipline = ANY (ARRAY['singles'::text, 'doubles'::text])),
  CONSTRAINT rating_matches_winner_check CHECK (winner = ANY (ARRAY['a'::text, 'b'::text, 'draw'::text])),
  CONSTRAINT rating_matches_sides_check CHECK ((cardinality(side_a) >= 1) AND (cardinality(side_a) <= 2) AND (cardinality(side_b) = cardinality(side_a))),
  CONSTRAINT rating_matches_excluded_check CHECK (((excluded_at IS NULL) = (excluded_reason IS NULL)) AND ((excluded_reason IS NULL) OR (char_length(excluded_reason) <= 40)))
);
--> statement-breakpoint
CREATE INDEX rating_matches_club_id_idx ON rating_matches (club_id);
--> statement-breakpoint
CREATE INDEX rating_matches_sport_period_idx ON rating_matches (sport, discipline, rated_period);
--> statement-breakpoint
CREATE TABLE ratings (
  player_id integer NOT NULL,
  sport text NOT NULL,
  discipline text NOT NULL,
  rating double precision NOT NULL,
  rd double precision NOT NULL,
  volatility double precision NOT NULL,
  games integer DEFAULT 0 NOT NULL,
  wins integer DEFAULT 0 NOT NULL,
  losses integer DEFAULT 0 NOT NULL,
  draws integer DEFAULT 0 NOT NULL,
  last_played date,
  last_period integer,
  -- Where the rating started, frozen at the first counted game.
  seed_rating double precision NOT NULL,
  seed_rd double precision NOT NULL,
  seed_volatility double precision NOT NULL,
  seed_level text,
  seed_source text NOT NULL,
  -- This week's games (not frozen yet): an array of rated weeks.
  pending jsonb,
  algo_version smallint NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT ratings_pkey PRIMARY KEY (player_id, sport, discipline),
  CONSTRAINT ratings_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT ratings_sport_check CHECK (sport ~ '^[a-z][a-z-]{1,39}$'::text),
  CONSTRAINT ratings_discipline_check CHECK (discipline = ANY (ARRAY['singles'::text, 'doubles'::text])),
  CONSTRAINT ratings_counts_check CHECK ((games >= 0) AND (wins >= 0) AND (losses >= 0) AND (draws >= 0) AND (((wins + losses) + draws) = games)),
  CONSTRAINT ratings_seed_source_check CHECK (((seed_source = 'level'::text) AND (seed_level = ANY (ARRAY['beginner'::text, 'improver'::text, 'intermediate'::text, 'advanced'::text, 'competitive'::text]))) OR ((seed_source = 'default'::text) AND (seed_level IS NULL))),
  CONSTRAINT ratings_pending_check CHECK ((pending IS NULL) OR (jsonb_typeof(pending) = 'array'::text))
);
--> statement-breakpoint
CREATE INDEX ratings_sport_discipline_idx ON ratings (sport, discipline);
--> statement-breakpoint
CREATE TABLE rating_history (
  player_id integer NOT NULL,
  sport text NOT NULL,
  discipline text NOT NULL,
  algo_version smallint NOT NULL,
  period integer NOT NULL,
  period_start date NOT NULL,
  -- Whole weeks sat out before this one (each widened RD).
  idle_weeks integer NOT NULL,
  before_rating double precision NOT NULL,
  before_rd double precision NOT NULL,
  before_volatility double precision NOT NULL,
  after_rating double precision NOT NULL,
  after_rd double precision NOT NULL,
  after_volatility double precision NOT NULL,
  -- One line per game: match id, club, date, partners, opponents, the virtual opponent, expected, score, points.
  games jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT rating_history_pkey PRIMARY KEY (player_id, sport, discipline, algo_version, period),
  CONSTRAINT rating_history_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT rating_history_sport_check CHECK (sport ~ '^[a-z][a-z-]{1,39}$'::text),
  CONSTRAINT rating_history_discipline_check CHECK (discipline = ANY (ARRAY['singles'::text, 'doubles'::text])),
  CONSTRAINT rating_history_idle_weeks_check CHECK (idle_weeks >= 0),
  CONSTRAINT rating_history_games_check CHECK ((jsonb_typeof(games) = 'array'::text) AND (jsonb_array_length(games) >= 1))
);
--> statement-breakpoint
CREATE INDEX rating_history_sport_period_idx ON rating_history (sport, discipline, algo_version, period);
--> statement-breakpoint
DO $$
BEGIN
  -- New tables get every right by default (0007). A ledgered game is excluded, never deleted.
  REVOKE DELETE ON rating_matches FROM luvallplay_app;
END $$;
