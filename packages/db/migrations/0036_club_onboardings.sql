-- migrate: no-transaction
-- Lane O: a new club set up from the platform console, saved as you go; and
-- the indexes that keep importing its players cheap.
--
-- club_onboardings  one row per club being set up: the wizard's answers
--                   (name, country, look, modules, play days, the owner's
--                   email), the step reached, the spreadsheet import's
--                   column mapping (never its rows) and the counts of the
--                   last import. Platform-wide (no tenant_id): it exists
--                   before the club does. Once the club is created, club_id
--                   names it.
--
-- Nothing of a club is written while it is a draft: the club's own rows
-- (tenants, tenant_modules, sessions, club_members, ...) are written only by
-- Create, which production refuses until Phase 3 step 11 is live
-- (apps/web/lib/onboarding/gate.ts).
--
-- <table>_email_lower_idx, on the ten tables whose rows find their account by
-- email (packages/db/tenancy.ts EMAIL_LINKED_TABLES): an expression index on
-- lower(trim(email)), the exact expression of the players_link_rows trigger
-- (migration 0005). Every new account runs ten UPDATE … WHERE user_id IS NULL
-- AND lower(trim(email)) = <its email>; without an index each one reads the
-- whole table. Measured on Postgres 18 with 50,000 bookings and attendance
-- rows: importing 2,000 new accounts took 185 s without these indexes and
-- 0.17 s with them. Sign-up (one account) gets the same saving.
--
-- No transaction: the indexes are built CONCURRENTLY, so the tables keep
-- taking reads and writes (a concurrent build waits for older transactions,
-- hence lock_timeout 60 s, not the usual 3 s). Each statement is idempotent
-- (IF NOT EXISTS), so a run that stopped part way is run again. If an index
-- build itself failed, Postgres leaves an INVALID index of that name; the last
-- statement then fails the run (nothing is recorded), and the index is
-- dropped (DROP INDEX CONCURRENTLY <name>) before running again.
--
-- Additive: one new, empty table and ten indexes. No row of any table changes.
SET lock_timeout = '60s';
--> statement-breakpoint
SET statement_timeout = '15min';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS club_onboardings (
  id serial NOT NULL,
  answers jsonb DEFAULT '{}'::jsonb NOT NULL,
  step smallint DEFAULT 1 NOT NULL,
  status text DEFAULT 'draft' NOT NULL,
  import_mapping jsonb,
  last_import jsonb,
  club_id integer,
  created_by integer,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT club_onboardings_pkey PRIMARY KEY (id),
  CONSTRAINT club_onboardings_club_id_key UNIQUE (club_id),
  CONSTRAINT club_onboardings_club_id_fkey FOREIGN KEY (club_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT club_onboardings_created_by_fkey FOREIGN KEY (created_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT club_onboardings_step_check CHECK (step >= 1 AND step <= 4),
  CONSTRAINT club_onboardings_status_check CHECK (status = ANY (ARRAY['draft'::text, 'created'::text, 'abandoned'::text])),
  CONSTRAINT club_onboardings_created_check CHECK ((status = 'created'::text) = (club_id IS NOT NULL))
);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON club_onboardings TO luvallplay_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE club_onboardings_id_seq TO luvallplay_app;
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS attendance_email_lower_idx ON attendance (lower(trim(email)));
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS bookings_email_lower_idx ON bookings (lower(trim(email)));
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS casual_play_profiles_email_lower_idx ON casual_play_profiles (lower(trim(email)));
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS day_requests_email_lower_idx ON day_requests (lower(trim(email)));
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS donations_email_lower_idx ON donations (lower(trim(email)));
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS jersey_registrations_email_lower_idx ON jersey_registrations (lower(trim(email)));
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS memberships_email_lower_idx ON memberships (lower(trim(email)));
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS player_absences_email_lower_idx ON player_absences (lower(trim(email)));
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS session_fill_ins_email_lower_idx ON session_fill_ins (lower(trim(email)));
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS waitlist_email_lower_idx ON waitlist (lower(trim(email)));
--> statement-breakpoint
-- Last: a failed CONCURRENTLY build leaves an INVALID index that IF NOT EXISTS
-- would skip on a re-run, so the migration is only recorded once all ten exist
-- and are valid.
DO $$
DECLARE
  bad text;
BEGIN
  SELECT string_agg(n, ', ' ORDER BY n) INTO bad
  FROM unnest(ARRAY['attendance_email_lower_idx', 'bookings_email_lower_idx', 'casual_play_profiles_email_lower_idx', 'day_requests_email_lower_idx', 'donations_email_lower_idx', 'jersey_registrations_email_lower_idx', 'memberships_email_lower_idx', 'player_absences_email_lower_idx', 'session_fill_ins_email_lower_idx', 'waitlist_email_lower_idx']) AS n
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
    WHERE c.relname = n AND c.relnamespace = 'public'::regnamespace AND i.indisvalid);
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION '0036: missing or INVALID: %. Drop an INVALID one (DROP INDEX CONCURRENTLY <name>), then run again.', bad;
  END IF;
END $$;
--> statement-breakpoint
RESET statement_timeout;
--> statement-breakpoint
RESET lock_timeout;
