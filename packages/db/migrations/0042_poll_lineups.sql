-- Lineups with a waiting list (3-week build sheet, item 1.4; module `polls`,
-- hidden and piloted: lib/juniors/switch-rule.ts). A club admin builds the
-- courts for one time of a closed availability poll (0040) from its answers:
-- yes before maybe, first come first served; whoever doesn't fit waits, in
-- order. When someone leaves, the first person waiting takes their place;
-- someone who joins late goes to the end of the list. The rules are
-- packages/core/src/polls/lineup.ts.
--
-- Two new club-owned tables, each with row-level security from the first
-- day (tenant_isolation, as 0040) and the club's default tenant_id
-- (COALESCE(app_tenant_id(), 1), as 0010 gave every club table):
--
-- 1. poll_lineups: at most one per poll (UNIQUE (tenant_id, poll_id)), for
--    one of that poll's times (the foreign key on (tenant_id, poll_id,
--    option_id) makes sure the time is that poll's). Courts 1 to 20 and
--    players per court 1 to 8, as LINEUP_LIMITS. A draft until an admin
--    publishes it (published_at, published_by); only club admins see a draft.
--    `version` goes up by one with every change, so two admins changing it
--    at once can't overwrite each other (the app's write names the version it
--    read). Never deleted.
-- 2. poll_lineup_entries: one row per person on the lineup: playing (on a
--    court), waiting (a place in the list, 1 next in) or withdrawn (left; kept
--    on the record). The checks tie a court to playing and a place to
--    waiting. `source` is how they got on: their poll answer (yes, maybe) or
--    joining late. `joined_at` is the first-come time (their answer's, or when
--    they asked to join); `promoted_at` when they moved from the waiting list
--    onto a court (for the notification of item 1.7, which reads it).
--
-- Every foreign key to players is ON DELETE RESTRICT (accounts are only ever
-- soft-deleted: tests/account-fks.test.ts). Within a club, foreign keys name
-- tenant_id too, so a row can't point at another club's poll, time or
-- lineup. Every foreign key has an index that starts with its columns.
--
-- Additive: two new, empty tables. No existing table, row, function or grant
-- changes, and the app before this change never names them. Locks: only the
-- new tables', plus the brief SHARE ROW EXCLUSIVE lock a new foreign key takes
-- on tenants, players, polls and poll_options (no rows are read: the new
-- tables are empty); the runner's lock_timeout of 3 s makes it give up,
-- changing nothing, if a long query holds any of them.
--
-- To undo (before any lineup is built): DROP TABLE poll_lineup_entries,
-- poll_lineups; and remove 0042 from drizzle.__drizzle_migrations.
CREATE TABLE poll_lineups (
  id serial PRIMARY KEY,
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  poll_id integer NOT NULL,
  -- The time this lineup is for.
  option_id integer NOT NULL,
  courts smallint NOT NULL,
  per_court smallint NOT NULL,
  -- One more with every change (optimistic concurrency).
  version integer DEFAULT 1 NOT NULL,
  created_by integer NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  -- NULL: a draft, seen by club admins only.
  published_at timestamp with time zone,
  published_by integer,
  CONSTRAINT poll_lineups_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT poll_lineups_poll_in_club_fkey FOREIGN KEY (tenant_id, poll_id) REFERENCES polls(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT poll_lineups_option_in_poll_fkey FOREIGN KEY (tenant_id, poll_id, option_id) REFERENCES poll_options(tenant_id, poll_id, id) ON DELETE RESTRICT,
  CONSTRAINT poll_lineups_created_by_fkey FOREIGN KEY (created_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT poll_lineups_published_by_fkey FOREIGN KEY (published_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT poll_lineups_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT poll_lineups_one_per_poll UNIQUE (tenant_id, poll_id),
  CONSTRAINT poll_lineups_courts_check CHECK (courts BETWEEN 1 AND 20),
  CONSTRAINT poll_lineups_per_court_check CHECK (per_court BETWEEN 1 AND 8),
  CONSTRAINT poll_lineups_version_check CHECK (version >= 1),
  CONSTRAINT poll_lineups_published_check CHECK ((published_at IS NULL) = (published_by IS NULL))
);
--> statement-breakpoint
CREATE INDEX poll_lineups_option_idx ON poll_lineups (tenant_id, poll_id, option_id);
--> statement-breakpoint
CREATE INDEX poll_lineups_created_by_idx ON poll_lineups (created_by);
--> statement-breakpoint
CREATE INDEX poll_lineups_published_by_idx ON poll_lineups (published_by);
--> statement-breakpoint
CREATE TABLE poll_lineup_entries (
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  lineup_id integer NOT NULL,
  player_id integer NOT NULL,
  status text NOT NULL,
  -- While playing: their court (1 is the first).
  court smallint,
  -- While waiting: their place in the list (1 is next in).
  wait_position integer,
  source text NOT NULL,
  -- First come, first served: their answer's time, or when they asked to join.
  joined_at timestamp with time zone NOT NULL,
  -- When they moved from the waiting list onto a court; NULL if they never did.
  promoted_at timestamp with time zone,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT poll_lineup_entries_pkey PRIMARY KEY (tenant_id, lineup_id, player_id),
  CONSTRAINT poll_lineup_entries_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT poll_lineup_entries_lineup_in_club_fkey FOREIGN KEY (tenant_id, lineup_id) REFERENCES poll_lineups(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT poll_lineup_entries_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT poll_lineup_entries_status_check CHECK (status IN ('playing', 'waiting', 'withdrawn')),
  CONSTRAINT poll_lineup_entries_source_check CHECK (source IN ('yes', 'maybe', 'late')),
  CONSTRAINT poll_lineup_entries_court_check CHECK (court IS NULL OR court BETWEEN 1 AND 20),
  CONSTRAINT poll_lineup_entries_wait_position_check CHECK (wait_position IS NULL OR wait_position >= 1),
  CONSTRAINT poll_lineup_entries_playing_check CHECK ((status = 'playing') = (court IS NOT NULL)),
  CONSTRAINT poll_lineup_entries_waiting_check CHECK ((status = 'waiting') = (wait_position IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX poll_lineup_entries_player_id_idx ON poll_lineup_entries (player_id);
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['poll_lineups', 'poll_lineup_entries'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
  -- New tables get every right by default (0007). A lineup is never deleted.
  -- Its entries keep DELETE: a draft built again replaces them, and a
  -- person's data can be removed.
  REVOKE DELETE ON poll_lineups FROM luvallplay_app;
END $$;
