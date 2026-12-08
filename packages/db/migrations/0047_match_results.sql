-- Score capture and validation (3-week build sheet item 1.5; module `polls`,
-- hidden and piloted: lib/juniors/switch-rule.ts). A player of an open match
-- (0046) types the games' scores; the server checks them against the sport's
-- scoring rules (packages/core/src/match-results.ts) and saves only a score
-- that is possible. A result is `validated` when the scores pass the rules and,
-- where the club asks for it, the other side confirmed; the other side can
-- also dispute it, which leaves it unvalidated for an admin. Only validated
-- results will move ratings (item 2.1, not built here).
--
-- Two new club-owned tables, each with row-level security from the first day
-- (tenant_isolation, as 0040, 0042 and 0046) and the club's default tenant_id
-- (COALESCE(app_tenant_id(), 1), as 0010 gave every club table):
--
-- 1. match_results: one recorded game result. `games` is the typed scores, a
--    JSON array of [a, b] pairs (side a is the side of the person who entered
--    it); `rules` is what it was played to (sport, target, winBy, cap, bestOf),
--    kept on the row so a club changing its rules later never changes an old
--    result. `status` is entered (waiting for the other side), validated,
--    disputed or void; `validated_by` says how it got there (the rules alone,
--    the other side, an admin). A game has at most one result that isn't void
--    (a partial unique index), so two people entering the same game at once
--    can't both get in. Every change is ONE statement that names the status it
--    expects, so a confirm and a dispute at the same moment can't both win.
--    Results are voided, never deleted.
-- 2. match_result_players: who played on each side. One row per person (the
--    primary key), so nobody is on a result twice.
--
-- Every foreign key to players is ON DELETE RESTRICT (accounts are only ever
-- soft-deleted: tests/account-fks.test.ts). Within a club, foreign keys name
-- tenant_id too, so a row can't point at another club's game. Every foreign
-- key has an index that starts with its columns.
--
-- Additive: two new, empty tables. No existing table, row, function or grant
-- changes, and the app before this change never names them (so a rollback of
-- the app leaves them unused). Locks: only the new tables', plus the brief
-- SHARE ROW EXCLUSIVE lock a new foreign key takes on tenants, players and
-- open_matches (no rows are read: the new tables are empty); the runner's
-- lock_timeout of 3 s makes it give up, changing nothing, if a long query holds
-- any of them.
--
-- To undo (before any result is saved): DROP TABLE match_result_players,
-- match_results; and remove 0047 from drizzle.__drizzle_migrations.
CREATE TABLE match_results (
  id serial PRIMARY KEY,
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  -- The game it was played in (an open match whose players are on the result).
  open_match_id integer NOT NULL,
  sport text NOT NULL,
  discipline text NOT NULL,
  -- What it was played to: {"sport", "target", "winBy", "cap", "bestOf"}.
  rules jsonb NOT NULL,
  -- The typed scores: [[a, b], ...], one pair per game, side a first (1 to 5 games).
  games jsonb NOT NULL,
  games_a smallint NOT NULL,
  games_b smallint NOT NULL,
  winner text NOT NULL,
  -- The club's local date of the game.
  played_on date NOT NULL,
  status text DEFAULT 'entered' NOT NULL,
  -- Whether the club asked for the other side's word when it was entered.
  confirmation_required boolean NOT NULL,
  -- How it became validated; NULL until it is.
  validated_by text,
  validated_at timestamp with time zone,
  entered_by integer NOT NULL,
  entered_at timestamp with time zone DEFAULT now() NOT NULL,
  confirmed_by integer,
  confirmed_at timestamp with time zone,
  disputed_by integer,
  disputed_at timestamp with time zone,
  dispute_note text,
  -- An admin settling a dispute (or voiding a result).
  resolved_by integer,
  resolved_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT match_results_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT match_results_match_in_club_fkey FOREIGN KEY (tenant_id, open_match_id) REFERENCES open_matches(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT match_results_entered_by_fkey FOREIGN KEY (entered_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT match_results_confirmed_by_fkey FOREIGN KEY (confirmed_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT match_results_disputed_by_fkey FOREIGN KEY (disputed_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT match_results_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT match_results_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT match_results_discipline_check CHECK (discipline IN ('singles', 'doubles')),
  CONSTRAINT match_results_status_check CHECK (status IN ('entered', 'validated', 'disputed', 'void')),
  CONSTRAINT match_results_winner_check CHECK (winner IN ('a', 'b')),
  CONSTRAINT match_results_validated_by_check CHECK (validated_by IS NULL OR validated_by IN ('rules', 'confirmed', 'admin')),
  CONSTRAINT match_results_games_check CHECK (jsonb_typeof(games) = 'array' AND jsonb_array_length(games) BETWEEN 1 AND 5),
  CONSTRAINT match_results_rules_check CHECK (jsonb_typeof(rules) = 'object'),
  CONSTRAINT match_results_games_won_check CHECK (games_a BETWEEN 0 AND 3 AND games_b BETWEEN 0 AND 3),
  CONSTRAINT match_results_note_check CHECK (dispute_note IS NULL OR char_length(dispute_note) BETWEEN 1 AND 300),
  -- A validated result says how; one that isn't doesn't.
  CONSTRAINT match_results_validated_check CHECK ((status = 'validated') = (validated_by IS NOT NULL) OR status = 'void')
);
--> statement-breakpoint
CREATE UNIQUE INDEX match_results_one_live_idx ON match_results (tenant_id, open_match_id) WHERE status <> 'void';
--> statement-breakpoint
CREATE INDEX match_results_entered_by_idx ON match_results (entered_by);
--> statement-breakpoint
CREATE INDEX match_results_confirmed_by_idx ON match_results (confirmed_by);
--> statement-breakpoint
CREATE INDEX match_results_disputed_by_idx ON match_results (disputed_by);
--> statement-breakpoint
CREATE INDEX match_results_resolved_by_idx ON match_results (resolved_by);
--> statement-breakpoint
CREATE INDEX match_results_tenant_status_idx ON match_results (tenant_id, status, entered_at);
--> statement-breakpoint
CREATE TABLE match_result_players (
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  result_id integer NOT NULL,
  player_id integer NOT NULL,
  -- Which side: a is the side of the person who entered the result.
  side text NOT NULL,
  CONSTRAINT match_result_players_pkey PRIMARY KEY (tenant_id, result_id, player_id),
  CONSTRAINT match_result_players_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT match_result_players_result_in_club_fkey FOREIGN KEY (tenant_id, result_id) REFERENCES match_results(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT match_result_players_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT match_result_players_side_check CHECK (side IN ('a', 'b'))
);
--> statement-breakpoint
CREATE INDEX match_result_players_player_id_idx ON match_result_players (player_id);
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['match_results', 'match_result_players'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
  -- New tables get every right by default (0007). A result is voided, never
  -- deleted, and its players are fixed once it is saved.
  REVOKE DELETE ON match_results FROM luvallplay_app;
  REVOKE DELETE, UPDATE ON match_result_players FROM luvallplay_app;
END $$;
