-- Pairs ladder: a holiday PAUSE and a SEASON RESET
-- (docs/plans/pairs-ladder-rules.md, docs/NOTIFICATIONS.md "Pairs ladder").
--
-- PAUSE. A pair may pause for up to 21 days, twice in a rolling 12 months. While
-- paused nobody can challenge it and it cannot challenge; its open challenges
-- were cancelled when the pause started; its place is kept; the nightly sweep
-- ignores it. After a pause ends nobody may challenge the pair for 3 days.
--   ladder_pairs.paused_until     the pause ends at this instant (NULL = not
--                                 paused). The pair counts as paused while it is
--                                 still in the future, so a pair is back on time
--                                 even before the nightly job clears the column.
--   ladder_pairs.protected_until  nobody may challenge the pair before this
--                                 instant (the 3 grace days after a pause);
--                                 NULL = no grace.
--   ladder_pauses                 one row per pause started: the history that the
--                                 "twice a year" rule counts, and the open one
--                                 (ended_at IS NULL, at most one per pair).
-- SEASON RESET. Once a year the club's ladder points go to zero; the final
-- standings are saved; the pairs keep their places. The club admin does it by
-- hand (nothing runs by itself).
--   ladder_seasons         one row per season ended: when, and who ended it. A
--                          pair's ladder points are the bonuses of the challenges
--                          settled AFTER the club's latest season ended (no
--                          challenge is changed or deleted by a reset).
--   ladder_season_results  the final table of a season: each active pair's
--                          position and points at that moment. Never changed.
--
-- Additive: two nullable columns, three new empty tables; nothing existing is
-- changed and no row is rewritten, so the app before this change runs unchanged
-- (it never names them). ADD COLUMN without a default is a catalog-only change;
-- it takes ACCESS EXCLUSIVE on ladder_pairs for the moment of the statement and
-- the runner's lock_timeout of 3 s makes it give up, changing nothing, if a long
-- query holds the table. The new tables are club-owned with row-level security,
-- like ladder_pairs and ladder_challenges (0061).
--
-- To undo (the app that names them must be rolled back first):
--   DROP TABLE ladder_season_results, ladder_seasons, ladder_pauses;
--   ALTER TABLE ladder_pairs DROP COLUMN paused_until, DROP COLUMN protected_until.
ALTER TABLE ladder_pairs ADD COLUMN paused_until timestamp with time zone;
--> statement-breakpoint
ALTER TABLE ladder_pairs ADD COLUMN protected_until timestamp with time zone;
--> statement-breakpoint
CREATE TABLE ladder_pauses (
  id serial PRIMARY KEY,
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  pair_id integer NOT NULL,
  -- The player who started it (one of the pair), and when.
  started_by integer NOT NULL,
  started_at timestamp with time zone DEFAULT now() NOT NULL,
  -- When it was due to end (at most 21 days after it started).
  until_at timestamp with time zone NOT NULL,
  -- When it really ended; NULL while it goes on. ended_by is the player who ended it early, NULL when it ran out (or the pair left the ladder).
  ended_at timestamp with time zone,
  ended_by integer,
  -- How many open (pending) challenges were cancelled when it started.
  cancelled_challenges smallint DEFAULT 0 NOT NULL,
  CONSTRAINT ladder_pauses_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT ladder_pauses_pair_in_club_fkey FOREIGN KEY (tenant_id, pair_id) REFERENCES ladder_pairs(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ladder_pauses_started_by_fkey FOREIGN KEY (started_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT ladder_pauses_ended_by_fkey FOREIGN KEY (ended_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT ladder_pauses_length_check CHECK (until_at > started_at AND until_at <= started_at + interval '21 days'),
  CONSTRAINT ladder_pauses_ended_check CHECK (ended_at IS NULL OR ended_at >= started_at),
  CONSTRAINT ladder_pauses_cancelled_check CHECK (cancelled_challenges BETWEEN 0 AND 2)
);
--> statement-breakpoint
-- A pair has at most one pause going.
CREATE UNIQUE INDEX ladder_pauses_open_key ON ladder_pauses (tenant_id, pair_id) WHERE ended_at IS NULL;
--> statement-breakpoint
CREATE INDEX ladder_pauses_pair_idx ON ladder_pauses (tenant_id, pair_id, started_at);
--> statement-breakpoint
CREATE INDEX ladder_pauses_started_by_idx ON ladder_pauses (started_by);
--> statement-breakpoint
CREATE INDEX ladder_pauses_ended_by_idx ON ladder_pauses (ended_by);
--> statement-breakpoint
CREATE TABLE ladder_seasons (
  id serial PRIMARY KEY,
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  -- When the season ended; the next season's points count from this instant.
  ended_at timestamp with time zone DEFAULT now() NOT NULL,
  -- The club admin who ended it.
  ended_by integer NOT NULL,
  CONSTRAINT ladder_seasons_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT ladder_seasons_ended_by_fkey FOREIGN KEY (ended_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT ladder_seasons_tenant_id_id_key UNIQUE (tenant_id, id)
);
--> statement-breakpoint
CREATE INDEX ladder_seasons_club_idx ON ladder_seasons (tenant_id, ended_at DESC);
--> statement-breakpoint
CREATE INDEX ladder_seasons_ended_by_idx ON ladder_seasons (ended_by);
--> statement-breakpoint
CREATE TABLE ladder_season_results (
  id serial PRIMARY KEY,
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  season_id integer NOT NULL,
  pair_id integer NOT NULL,
  -- Where the pair finished (its ladder place at the moment the season ended) and the ladder points it had won.
  position smallint NOT NULL,
  points integer NOT NULL,
  CONSTRAINT ladder_season_results_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT ladder_season_results_season_in_club_fkey FOREIGN KEY (tenant_id, season_id) REFERENCES ladder_seasons(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ladder_season_results_pair_in_club_fkey FOREIGN KEY (tenant_id, pair_id) REFERENCES ladder_pairs(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT ladder_season_results_pair_key UNIQUE (tenant_id, season_id, pair_id),
  CONSTRAINT ladder_season_results_position_key UNIQUE (tenant_id, season_id, position),
  CONSTRAINT ladder_season_results_position_check CHECK (position BETWEEN 1 AND 200),
  CONSTRAINT ladder_season_results_points_check CHECK (points >= 0)
);
--> statement-breakpoint
CREATE INDEX ladder_season_results_pair_idx ON ladder_season_results (tenant_id, pair_id);
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ladder_pauses', 'ladder_seasons', 'ladder_season_results'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
  -- New tables get every right by default (0007). A pause ends (UPDATE) but is never deleted;
  -- a season and its final table are a record: written once, never changed or deleted.
  REVOKE DELETE ON ladder_pauses FROM luvallplay_app;
  REVOKE UPDATE, DELETE ON ladder_seasons, ladder_season_results FROM luvallplay_app;
END $$;
