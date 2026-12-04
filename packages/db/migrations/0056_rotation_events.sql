-- Rotating-partner social nights (3-week build sheet item 2.3; module
-- `round-robin`, the club's existing round robin switch). An admin picks the
-- players, the courts and the points per match, the app plans every round
-- (packages/core/src/rotation), the admin starts each round (the players are
-- told who they play with), enters the scores, and the standings are computed
-- from those scores.
--
-- The model is built to be shared with Mexicano (item 2.6):
--   event -> rounds -> matches -> side scores -> standings
-- `rotation_events.format` says which generator planned it (Americano plans
-- every round at once; Mexicano will add round N + 1 from the standings after
-- round N, into the same tables). Standings are never stored: they are worked
-- out from the scores, so a corrected score corrects the table.
--
-- Social results never move ratings. These tables are not read by the rating
-- job, which reads only validated competitive games (match_results, Arena
-- challenges); see docs/plans/build-sheet/2.1-rating-persistence-design.md.
--
-- Six new club-owned tables, each with row-level security from the first day
-- (tenant_isolation, as 0040, 0042, 0046 and 0047) and the club's default
-- tenant_id (COALESCE(app_tenant_id(), 1), as 0010 gave every club table):
--
-- 1. rotation_events: one night. `status` is draft (being set up; rounds may
--    be planned, nobody is told), live (a round has started), finished or
--    cancelled. `seed` makes the plan repeatable. Never deleted.
-- 2. rotation_event_players: who is playing, in the order they were picked
--    (`seat`). Accounts only: everyone on the night has a notice to receive.
-- 3. rotation_rounds: one row per round. `status` is pending (planned), live
--    (started: the players were told) or done (every match has a score).
-- 4. rotation_matches: one match of a round, on a court, with the two side
--    scores (`score_a`, `score_b`; both set or both empty). The two sides'
--    scores add up to the event's points per match (checked by the app, which
--    knows the event; the database checks each is 0 to 99).
-- 5. rotation_match_players: who is on each side of a match. One row per
--    person per round (unique), so nobody is in two matches of a round.
-- 6. rotation_byes: who sits a round out.
--
-- Every foreign key to players is ON DELETE RESTRICT (accounts are only ever
-- soft-deleted: tests/account-fks.test.ts); a deleted account keeps its seat
-- and its scores (they are the night's record, other people's too) and is
-- shown as "a player". Within a club, foreign keys name tenant_id too, so a
-- row can't point at another club's night. Every foreign key has an index
-- that starts with its columns.
--
-- Additive: six new, empty tables. No existing table, row, function or grant
-- changes, and the app before this change never names them (so a rollback of
-- the app leaves them unused). Locks: only the new tables', plus the brief
-- SHARE ROW EXCLUSIVE lock a new foreign key takes on tenants and players (no
-- rows are read: the new tables are empty); the runner's lock_timeout of 3 s
-- makes it give up, changing nothing, if a long query holds either.
--
-- To undo (before any night is saved): DROP TABLE rotation_byes,
-- rotation_match_players, rotation_matches, rotation_rounds,
-- rotation_event_players, rotation_events; and remove 0056 from
-- drizzle.__drizzle_migrations.
CREATE TABLE rotation_events (
  id serial PRIMARY KEY,
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  -- Which generator plans it: americano now, mexicano in item 2.6.
  format text DEFAULT 'americano' NOT NULL,
  title text NOT NULL,
  -- The club's local date of the night.
  played_on date NOT NULL,
  courts smallint NOT NULL,
  -- Each match is played to this many points between the two sides.
  points_per_match smallint NOT NULL,
  rounds_planned smallint NOT NULL,
  seed integer NOT NULL,
  status text DEFAULT 'draft' NOT NULL,
  created_by integer NOT NULL,
  -- When the first round started (the night went live).
  started_at timestamp with time zone,
  finished_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT rotation_events_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT rotation_events_created_by_fkey FOREIGN KEY (created_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT rotation_events_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT rotation_events_format_check CHECK (format IN ('americano', 'mexicano')),
  CONSTRAINT rotation_events_status_check CHECK (status IN ('draft', 'live', 'finished', 'cancelled')),
  CONSTRAINT rotation_events_title_check CHECK (char_length(title) BETWEEN 1 AND 80),
  CONSTRAINT rotation_events_courts_check CHECK (courts BETWEEN 1 AND 12),
  CONSTRAINT rotation_events_points_check CHECK (points_per_match BETWEEN 4 AND 99),
  CONSTRAINT rotation_events_rounds_check CHECK (rounds_planned BETWEEN 1 AND 40),
  -- A finished night says when; one that isn't doesn't.
  CONSTRAINT rotation_events_finished_check CHECK ((status = 'finished') = (finished_at IS NOT NULL)),
  -- A live or finished night has started.
  CONSTRAINT rotation_events_started_check CHECK ((status IN ('live', 'finished')) = (started_at IS NOT NULL) OR status = 'cancelled')
);
--> statement-breakpoint
CREATE INDEX rotation_events_created_by_idx ON rotation_events (created_by);
--> statement-breakpoint
CREATE INDEX rotation_events_tenant_status_idx ON rotation_events (tenant_id, status, played_on);
--> statement-breakpoint
CREATE TABLE rotation_event_players (
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  event_id integer NOT NULL,
  player_id integer NOT NULL,
  -- 0, 1, 2 ... in the order the admin picked them (the standings' last tie-break).
  seat smallint NOT NULL,
  CONSTRAINT rotation_event_players_pkey PRIMARY KEY (tenant_id, event_id, player_id),
  CONSTRAINT rotation_event_players_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT rotation_event_players_event_in_club_fkey FOREIGN KEY (tenant_id, event_id) REFERENCES rotation_events(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT rotation_event_players_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT rotation_event_players_seat_key UNIQUE (tenant_id, event_id, seat),
  CONSTRAINT rotation_event_players_seat_check CHECK (seat BETWEEN 0 AND 47)
);
--> statement-breakpoint
CREATE INDEX rotation_event_players_player_id_idx ON rotation_event_players (player_id);
--> statement-breakpoint
CREATE TABLE rotation_rounds (
  id serial PRIMARY KEY,
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  event_id integer NOT NULL,
  -- 1-based.
  round_no smallint NOT NULL,
  status text DEFAULT 'pending' NOT NULL,
  -- When the round started (the players were told); NULL while pending.
  started_at timestamp with time zone,
  completed_at timestamp with time zone,
  CONSTRAINT rotation_rounds_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT rotation_rounds_event_in_club_fkey FOREIGN KEY (tenant_id, event_id) REFERENCES rotation_events(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT rotation_rounds_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT rotation_rounds_round_no_key UNIQUE (tenant_id, event_id, round_no),
  CONSTRAINT rotation_rounds_round_no_check CHECK (round_no BETWEEN 1 AND 40),
  CONSTRAINT rotation_rounds_status_check CHECK (status IN ('pending', 'live', 'done')),
  CONSTRAINT rotation_rounds_started_check CHECK ((status = 'pending') = (started_at IS NULL)),
  CONSTRAINT rotation_rounds_completed_check CHECK ((status = 'done') = (completed_at IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE rotation_matches (
  id serial PRIMARY KEY,
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  round_id integer NOT NULL,
  -- 1-based court number.
  court_no smallint NOT NULL,
  -- The side scores: both set or both empty. Side a is the first pair listed.
  score_a smallint,
  score_b smallint,
  scored_by integer,
  scored_at timestamp with time zone,
  CONSTRAINT rotation_matches_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT rotation_matches_round_in_club_fkey FOREIGN KEY (tenant_id, round_id) REFERENCES rotation_rounds(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT rotation_matches_scored_by_fkey FOREIGN KEY (scored_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT rotation_matches_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT rotation_matches_tenant_id_id_round_key UNIQUE (tenant_id, id, round_id),
  CONSTRAINT rotation_matches_court_key UNIQUE (tenant_id, round_id, court_no),
  CONSTRAINT rotation_matches_court_check CHECK (court_no BETWEEN 1 AND 12),
  CONSTRAINT rotation_matches_scores_check CHECK ((score_a IS NULL) = (score_b IS NULL) AND (score_a IS NULL) = (scored_by IS NULL) AND (score_a IS NULL) = (scored_at IS NULL)),
  CONSTRAINT rotation_matches_score_range_check CHECK ((score_a IS NULL OR score_a BETWEEN 0 AND 99) AND (score_b IS NULL OR score_b BETWEEN 0 AND 99))
);
--> statement-breakpoint
CREATE INDEX rotation_matches_scored_by_idx ON rotation_matches (scored_by);
--> statement-breakpoint
CREATE TABLE rotation_match_players (
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  match_id integer NOT NULL,
  -- The match's round, repeated so one person can only be in one match of a round.
  round_id integer NOT NULL,
  player_id integer NOT NULL,
  side text NOT NULL,
  CONSTRAINT rotation_match_players_pkey PRIMARY KEY (tenant_id, match_id, player_id),
  CONSTRAINT rotation_match_players_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT rotation_match_players_match_in_round_fkey FOREIGN KEY (tenant_id, match_id, round_id) REFERENCES rotation_matches(tenant_id, id, round_id) ON DELETE RESTRICT,
  CONSTRAINT rotation_match_players_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT rotation_match_players_one_per_round_key UNIQUE (tenant_id, round_id, player_id),
  CONSTRAINT rotation_match_players_side_check CHECK (side IN ('a', 'b'))
);
--> statement-breakpoint
CREATE INDEX rotation_match_players_player_id_idx ON rotation_match_players (player_id);
--> statement-breakpoint
CREATE TABLE rotation_byes (
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  round_id integer NOT NULL,
  player_id integer NOT NULL,
  CONSTRAINT rotation_byes_pkey PRIMARY KEY (tenant_id, round_id, player_id),
  CONSTRAINT rotation_byes_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT rotation_byes_round_in_club_fkey FOREIGN KEY (tenant_id, round_id) REFERENCES rotation_rounds(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT rotation_byes_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX rotation_byes_player_id_idx ON rotation_byes (player_id);
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['rotation_events', 'rotation_event_players', 'rotation_rounds', 'rotation_matches', 'rotation_match_players', 'rotation_byes'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
  -- New tables get every right by default (0007). A night is cancelled or
  -- finished, never deleted; a match's players are fixed once it is planned.
  -- (Planning again while the night is a draft deletes the draft's own rounds,
  -- matches, players and byes: those keep DELETE.)
  REVOKE DELETE ON rotation_events FROM luvallplay_app;
  REVOKE UPDATE ON rotation_match_players, rotation_byes FROM luvallplay_app;
END $$;
