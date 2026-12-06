-- Community: several reaction types on a post (build sheet item C8a).
--
-- social_kudos
--   reaction   which reaction the person gave: 'kudos' (the default, and every row before this change), 'well_played',
--              'fire', 'brilliant' or 'funny' (REACTIONS in packages/core/src/social/reactions.ts; add at the end of
--              both lists, never rename). Still one row per person per post (the primary key is unchanged): changing
--              the type updates the row, taking it back deletes it, as before.
--
-- No new table and no new right: the app's role already has SELECT, INSERT, UPDATE and DELETE on social_kudos (0023).
-- social_kudos is platform-wide, like the rest of Social (packages/db/tenancy.ts): no tenant column and no row-level
-- policy; who may read a row is decided by kudosCountedSql (apps/web/lib/social/comments.ts), unchanged.
--
-- Additive: one NOT NULL column with a constant default and a CHECK. No existing row changes (each reads 'kudos'). Locks:
-- ADD COLUMN with a constant default needs no table rewrite (PG 11+); the CHECK is checked against every row while
-- ACCESS EXCLUSIVE is held on social_kudos (a narrow table of two keys and a time); the runner's lock_timeout of 3 s makes
-- it give up, changing nothing, if a long query holds the table. The app before this change never names the column and
-- inserts without it, so it runs unchanged against the new schema (its rows get 'kudos').
--
-- To undo (before anyone picks another type): ALTER TABLE social_kudos DROP COLUMN reaction; and remove 0065 from
-- drizzle.__drizzle_migrations.
ALTER TABLE social_kudos
  ADD COLUMN reaction text DEFAULT 'kudos' NOT NULL,
  ADD CONSTRAINT social_kudos_reaction_check CHECK (reaction IN ('kudos', 'well_played', 'fire', 'brilliant', 'funny'));
