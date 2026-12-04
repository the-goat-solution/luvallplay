-- Weekly recap auto-post (3-week build sheet item 2.5; modules `social` and
-- `ratings`). Each Sunday evening, club time, a club that opted in gets one
-- recap in its Community space: the week's validated games, the top three
-- movers, the biggest climb on the club's board and the link to its open
-- availability poll. The recap is worked out by packages/core/src/recap (pure)
-- and written by the hourly job /api/cron/weekly-recap.
--
-- One new platform table (PLATFORM_TABLES in packages/db/tenancy.ts: club_id,
-- no tenant_id and no row-level security, like social_posts, 0023): Social's
-- reads span a person's clubs, so they cannot depend on the deployment's own
-- club. It is the club's own post (a system post by the club, never by a
-- person, so social_posts, which needs an author account, is not used and none
-- of its visibility SQL changes). It is read only through lib/social/recaps.ts,
-- which answers a person who has Community in that club and is not banned there,
-- exactly as the club's posts are.
--
-- social_club_recaps: one row per club and ISO week (week_key, "2026-W50").
-- UNIQUE (club_id, week_key) is what makes the post once-only: the job inserts
-- with ON CONFLICT DO NOTHING, so a second run, a retry or two runs at once
-- post it once, with no time check. `payload` is the structured recap (counts,
-- the movers' and the climber's account ids, the poll's id and title); people
-- are named when it is read, through the profile gate for the person reading,
-- so a block, a suspension, a deleted account or an opt-out made after the post
-- takes the name out of what that person sees. The ids are never sent to the app.
-- A recap sends no notice (docs/NOTIFICATIONS.md, "Weekly recap").
--
-- The app's role may read, add and delete rows (a club's recaps can be cleared
-- by housekeeping later), never change one: a recap is a record of its week.
--
-- Additive: one new, empty table. No existing table, row, function or grant
-- changes, and the app before this change never names it (a rollback of the app
-- leaves it unused). Locks: only the brief SHARE ROW EXCLUSIVE lock the new
-- foreign key takes on tenants (no rows are read: the new table is empty); the
-- runner's lock_timeout of 3 s makes it give up, changing nothing, if a long
-- query holds it.
--
-- To undo (before any recap is posted): DROP TABLE social_club_recaps; and
-- remove 0058 from drizzle.__drizzle_migrations.
CREATE TABLE social_club_recaps (
  id bigserial PRIMARY KEY,
  club_id integer NOT NULL,
  -- ISO 8601 week of the Monday the recap is about: "2026-W50".
  week_key text NOT NULL,
  -- That Monday.
  week_start date NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT social_club_recaps_club_id_fkey FOREIGN KEY (club_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT social_club_recaps_club_week_key UNIQUE (club_id, week_key),
  CONSTRAINT social_club_recaps_week_key_check CHECK (week_key ~ '^[0-9]{4}-W[0-9]{2}$'::text),
  CONSTRAINT social_club_recaps_payload_check CHECK ((jsonb_typeof(payload) = 'object'::text) AND (octet_length((payload)::text) <= 8000))
);
--> statement-breakpoint
CREATE INDEX social_club_recaps_club_week_idx ON social_club_recaps (club_id, week_start DESC);
--> statement-breakpoint
DO $$
BEGIN
  -- New tables get every right by default (0007). A recap is never changed.
  REVOKE UPDATE ON social_club_recaps FROM luvallplay_app;
END $$;
