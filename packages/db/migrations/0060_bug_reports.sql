-- Report a problem from inside the app (a person's own bug or error report; Luvallplay's platform admins are told).
-- One new platform table (PLATFORM_TABLES in packages/db/tenancy.ts: no tenant_id, no row-level security): a report
-- is about the app, not about one club, and a person may be in several clubs or none. It is read and handled only
-- from the platform console (Admin -> Platform -> Bug reports), which only platform staff see.
--
-- bug_reports: who sent it (player_id: a person must be signed in to report; RESTRICT like every key to players,
-- accounts are only soft-deleted), what kind (bug: something doesn't work; error: a message or crash they saw), their
-- words (5 to 2000 characters), and what the app knows without asking: the build, the phone's system (ios, android or
-- web) and the screen's path (never a query string). status is open until a platform admin marks it done
-- (handled_at, handled_by).
--
-- Additive: one new, empty table. No existing table, row, function or grant changes, and the app before this change
-- never names it (a rollback of the app leaves it unused). Locks: only the brief SHARE ROW EXCLUSIVE lock the new
-- foreign keys take on players (no rows are read: the new table is empty); the runner's lock_timeout of 3 s makes it
-- give up, changing nothing, if a long query holds it.
--
-- To undo (before any report is filed): DROP TABLE bug_reports; and remove 0060 from drizzle.__drizzle_migrations.
CREATE TABLE bug_reports (
  id bigserial PRIMARY KEY,
  player_id integer NOT NULL,
  kind text NOT NULL,
  message text NOT NULL,
  screen text,
  app_build text,
  platform text NOT NULL,
  status text DEFAULT 'open' NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  handled_at timestamp with time zone,
  handled_by integer,
  CONSTRAINT bug_reports_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT bug_reports_handled_by_fkey FOREIGN KEY (handled_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT bug_reports_kind_check CHECK (kind = ANY (ARRAY['bug'::text, 'error'::text])),
  CONSTRAINT bug_reports_message_check CHECK ((char_length(message) >= 5) AND (char_length(message) <= 2000)),
  CONSTRAINT bug_reports_screen_check CHECK (screen IS NULL OR char_length(screen) <= 200),
  CONSTRAINT bug_reports_app_build_check CHECK (app_build IS NULL OR char_length(app_build) <= 60),
  CONSTRAINT bug_reports_platform_check CHECK (platform = ANY (ARRAY['ios'::text, 'android'::text, 'web'::text])),
  CONSTRAINT bug_reports_status_check CHECK (status = ANY (ARRAY['open'::text, 'done'::text]))
);
--> statement-breakpoint
CREATE INDEX bug_reports_status_created_idx ON bug_reports (status, created_at DESC);
--> statement-breakpoint
CREATE INDEX bug_reports_player_created_idx ON bug_reports (player_id, created_at DESC);
