-- Availability polls (3-week build sheet, item 1.3; module `polls`, hidden
-- and piloted: lib/juniors/switch-rule.ts). A club admin offers 2 to 4 times
-- for a play day; members answer yes, maybe or no for each time and can
-- change their answers until the poll closes; the admin sees which time
-- suits most people. (0039 is the legal branch's number, which comes later:
-- see 0038's note.)
--
-- Three new club-owned tables, each with row-level security from the first
-- day (tenant_isolation, as 0007, 0017 and 0029) and the club's default
-- tenant_id (COALESCE(app_tenant_id(), 1), as 0010 gave every club table):
--
-- 1. polls: the question. Never deleted: an admin closes it (closed_at,
--    closed_by), or its closing time (closes_at) passes. Its title is 1 to
--    120 characters, as packages/core/src/polls (POLL_LIMITS.title) cleans it.
-- 2. poll_options: the 2 to 4 times, position 1 the earliest. Positions 1 to
--    4 and one row per position per poll cap a poll at 4 times here too; the
--    "at least 2" is the app's (packages/core/src/polls, checkNewPoll), since
--    a check can't see the other rows. An end after the start, when there is
--    one; places from 1 to 500, when there are any. Never deleted.
-- 3. poll_votes: one answer ('yes', 'maybe', 'no') per member per time: the
--    primary key (tenant_id, option_id, player_id) is the "one vote" rule, and
--    changing an answer updates that row (the API's PUT is an upsert). A
--    vote names its poll too, and the foreign key on (tenant_id, poll_id,
--    option_id) makes sure the time is that poll's.
--
-- Every foreign key to players is ON DELETE RESTRICT (accounts are only ever
-- soft-deleted: tests/account-fks.test.ts). Within a club, foreign keys name
-- tenant_id too, so a row can't point at another club's poll or time. Every
-- foreign key has an index that starts with its columns.
--
-- Additive: three new, empty tables. No existing table, row, function or
-- grant changes, and the app before this change never names them. Locks:
-- only the new tables', plus the brief SHARE ROW EXCLUSIVE lock a new foreign
-- key takes on tenants and players (no rows are read: the new tables are
-- empty); the runner's lock_timeout of 3 s makes it give up, changing
-- nothing, if a long query holds either.
--
-- To undo (before any poll is made): DROP TABLE poll_votes, poll_options,
-- polls; and remove 0040 from drizzle.__drizzle_migrations.
CREATE TABLE polls (
  id serial PRIMARY KEY,
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  title text NOT NULL,
  created_by integer NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  -- Answers are taken until then; NULL: until an admin closes it.
  closes_at timestamp with time zone,
  -- An admin closed it early.
  closed_at timestamp with time zone,
  closed_by integer,
  CONSTRAINT polls_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT polls_created_by_fkey FOREIGN KEY (created_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT polls_closed_by_fkey FOREIGN KEY (closed_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT polls_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT polls_title_check CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  CONSTRAINT polls_closed_check CHECK ((closed_at IS NULL) = (closed_by IS NULL))
);
--> statement-breakpoint
CREATE INDEX polls_tenant_created_idx ON polls (tenant_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX polls_created_by_idx ON polls (created_by);
--> statement-breakpoint
CREATE INDEX polls_closed_by_idx ON polls (closed_by);
--> statement-breakpoint
CREATE TABLE poll_options (
  id serial PRIMARY KEY,
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  poll_id integer NOT NULL,
  -- 1 is the earliest time.
  position smallint NOT NULL,
  starts_at timestamp with time zone NOT NULL,
  ends_at timestamp with time zone,
  -- How many can play at that time; NULL: no limit given.
  capacity integer,
  CONSTRAINT poll_options_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT poll_options_poll_in_club_fkey FOREIGN KEY (tenant_id, poll_id) REFERENCES polls(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT poll_options_tenant_poll_id_key UNIQUE (tenant_id, poll_id, id),
  CONSTRAINT poll_options_one_per_position UNIQUE (poll_id, position),
  CONSTRAINT poll_options_position_check CHECK (position BETWEEN 1 AND 4),
  CONSTRAINT poll_options_ends_check CHECK (ends_at IS NULL OR ends_at > starts_at),
  CONSTRAINT poll_options_capacity_check CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 500)
);
--> statement-breakpoint
CREATE TABLE poll_votes (
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  poll_id integer NOT NULL,
  option_id integer NOT NULL,
  player_id integer NOT NULL,
  answer text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT poll_votes_pkey PRIMARY KEY (tenant_id, option_id, player_id),
  CONSTRAINT poll_votes_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT poll_votes_option_in_poll_fkey FOREIGN KEY (tenant_id, poll_id, option_id) REFERENCES poll_options(tenant_id, poll_id, id) ON DELETE RESTRICT,
  CONSTRAINT poll_votes_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT poll_votes_answer_check CHECK (answer IN ('yes', 'maybe', 'no'))
);
--> statement-breakpoint
CREATE INDEX poll_votes_poll_idx ON poll_votes (tenant_id, poll_id, option_id);
--> statement-breakpoint
CREATE INDEX poll_votes_player_id_idx ON poll_votes (player_id);
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['polls', 'poll_options', 'poll_votes'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
  -- New tables get every right by default (0007). A poll and its times are
  -- closed, never deleted. Answers keep DELETE: a person's data can be removed.
  REVOKE DELETE ON polls, poll_options FROM luvallplay_app;
END $$;
