-- Open matches (3-week build sheet item 1.6; module `polls`, hidden and
-- piloted: lib/juniors/switch-rule.ts). A member posts a game that needs more
-- players (a time, how many it takes in all, optionally a place, a level and
-- a note); the club's members see it while it has a free slot and join in one
-- tap; when the last slot goes it is full. The rules are
-- packages/core/src/open-matches.ts.
--
-- Two new club-owned tables, each with row-level security from the first day
-- (tenant_isolation, as 0040 and 0042) and the club's default tenant_id
-- (COALESCE(app_tenant_id(), 1), as 0010 gave every club table):
--
-- 1. open_matches: one posted game. `slots` is how many players it takes in
--    all (2 to 8, the poster included); `filled` is how many are in it now
--    (1 to slots; the poster is in from the start). `filled` is kept equal to
--    the number of rows in open_match_players by the app's writes, each ONE
--    statement: a join is `UPDATE ... SET filled = filled + 1 WHERE filled <
--    slots AND not cancelled AND not begun` together with the new player's
--    row. Postgres re-checks that WHERE on the newest version of the row after
--    waiting for a concurrent change, so two people tapping the last slot at
--    once can't both get it; the CHECK (filled <= slots) is the backstop. A
--    game is cancelled by its poster (cancelled_at); it is never deleted, and
--    it stops taking joins and leaves when its time (starts_at) comes.
-- 2. open_match_players: who is in a game (the poster included). One row per
--    person (the primary key), so nobody joins twice. Someone who leaves has
--    their row deleted.
--
-- Every foreign key to players is ON DELETE RESTRICT (accounts are only ever
-- soft-deleted: tests/account-fks.test.ts). Within a club, foreign keys name
-- tenant_id too, so a row can't point at another club's game. Every foreign
-- key has an index that starts with its columns.
--
-- Additive: two new, empty tables. No existing table, row, function or grant
-- changes, and the app before this change never names them. Locks: only the
-- new tables', plus the brief SHARE ROW EXCLUSIVE lock a new foreign key takes
-- on tenants and players (no rows are read: the new tables are empty); the
-- runner's lock_timeout of 3 s makes it give up, changing nothing, if a long
-- query holds either.
--
-- To undo (before any game is posted): DROP TABLE open_match_players,
-- open_matches; and remove 0046 from drizzle.__drizzle_migrations.
CREATE TABLE open_matches (
  id serial PRIMARY KEY,
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  created_by integer NOT NULL,
  starts_at timestamp with time zone NOT NULL,
  -- How many players the game takes in all, and how many are in it now.
  slots smallint NOT NULL,
  filled smallint DEFAULT 1 NOT NULL,
  -- Optional words: where, how strong, singles or doubles, and a note.
  place text,
  level text,
  discipline text,
  note text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  -- NULL until the poster cancels it.
  cancelled_at timestamp with time zone,
  CONSTRAINT open_matches_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT open_matches_created_by_fkey FOREIGN KEY (created_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT open_matches_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT open_matches_slots_check CHECK (slots BETWEEN 2 AND 8),
  CONSTRAINT open_matches_filled_check CHECK (filled >= 1 AND filled <= slots),
  CONSTRAINT open_matches_place_check CHECK (place IS NULL OR char_length(place) BETWEEN 1 AND 80),
  CONSTRAINT open_matches_note_check CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 200),
  CONSTRAINT open_matches_level_check CHECK (level IS NULL OR level IN ('beginner', 'improver', 'intermediate', 'advanced', 'competitive')),
  CONSTRAINT open_matches_discipline_check CHECK (discipline IS NULL OR discipline IN ('singles', 'doubles', 'mixed'))
);
--> statement-breakpoint
CREATE INDEX open_matches_created_by_idx ON open_matches (created_by);
--> statement-breakpoint
CREATE INDEX open_matches_tenant_starts_idx ON open_matches (tenant_id, starts_at);
--> statement-breakpoint
CREATE TABLE open_match_players (
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  match_id integer NOT NULL,
  player_id integer NOT NULL,
  joined_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT open_match_players_pkey PRIMARY KEY (tenant_id, match_id, player_id),
  CONSTRAINT open_match_players_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT open_match_players_match_in_club_fkey FOREIGN KEY (tenant_id, match_id) REFERENCES open_matches(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT open_match_players_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX open_match_players_player_id_idx ON open_match_players (player_id);
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['open_matches', 'open_match_players'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
  -- New tables get every right by default (0007). A game is cancelled, never
  -- deleted. Its players keep DELETE: someone leaving removes their own row.
  REVOKE DELETE ON open_matches FROM luvallplay_app;
END $$;
