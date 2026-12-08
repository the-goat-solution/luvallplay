-- The preview deployments' copy of arena_match_stats, which no migration ever made.
--
-- lib/arena-db.ts names every Arena table with the preview prefix (T, PREFIX "pv_" on a Vercel preview), and
-- loadWorld reads T.matchStats for the live score of a game in progress. The baseline (0000) has preview copies
-- of every other Arena table, but none of arena_match_stats, so on a
-- preview every load of the Arena failed with: relation "pv_arena_match_stats" does not exist (42P01). The
-- app's Me page (rank card) and the Arena tab then never got their data.
--
-- pv_arena_match_stats mirrors arena_match_stats column for column, as the other pv_ tables mirror theirs:
-- the same primary key (challenge_id), no tenant_id, no foreign key and no row-level security (the preview
-- copies predate clubs; packages/db/tenancy.ts lists them as platform tables).
--
-- On production: one new, empty table that nothing there reads or writes (production has no prefix). No
-- existing table is touched, so no lock on anything in use. IF NOT EXISTS, so a database where someone made
-- the table by hand is left as it is.
--
-- To undo: DROP TABLE pv_arena_match_stats, and remove 0054 from drizzle.__drizzle_migrations.
CREATE TABLE IF NOT EXISTS pv_arena_match_stats (
  challenge_id integer NOT NULL,
  recorded_by integer NOT NULL,
  stats jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  status text DEFAULT 'final'::text NOT NULL,
  live jsonb,
  live_at timestamp with time zone,
  CONSTRAINT pv_arena_match_stats_pkey PRIMARY KEY (challenge_id)
);
