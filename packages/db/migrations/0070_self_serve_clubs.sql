-- A club can apply to join from the public "Start your club" page (build plan
-- §7.2, onboarding plan O-4), and a platform admin approves or declines it;
-- and the §11.3 readiness gates are ticked, with evidence, in the platform
-- console (test plan §3.18).
--
-- 1. club_onboardings gains:
--      source              'console' (a platform admin's wizard, as until now)
--                          or 'self_serve' (the public application). NOT NULL
--                          with a constant default, so the column is added
--                          without rewriting the table and every existing row
--                          reads as 'console'.
--      applicant_player_id the signed-in account that applies (self_serve
--                          only; a console row has none).
--      submitted_at        when the applicant pressed Submit.
--      terms_version       the version of the club terms they accepted.
--      review_note         a platform admin's reason for declining (it is
--                          emailed to the applicant).
--    status also accepts 'submitted' (waiting for a platform admin) and
--    'declined'. Submitting writes NOTHING of a club: tenants and the club's
--    rows are only written when a platform admin approves (the existing
--    Create).
--    One index: an applicant has at most one open application (a draft or
--    one waiting), and it is how the public page finds theirs.
-- 2. platform_readiness_gates   one row = one §11.3 gate a platform admin
--    ticked, with the link to its evidence. Platform-wide (no tenant_id, no
--    row-level security). Untick = delete the row.
--
-- Checks are added NOT VALID and then validated, each in its own statement,
-- as 0033 and 0069 do, so existing rows are checked without holding the
-- table's lock for the scan. Every existing row passes (all are 'console',
-- none has an applicant, none is submitted or declined).
--
-- Additive: four nullable columns and one with a default, a widened check,
-- new checks every row passes, one index on a small table, one new empty
-- table. No existing row changes, and the app before this change runs
-- unchanged (it never names the new columns; it never writes the new
-- statuses). Locks: ADD COLUMN and the constraint swaps take ACCESS EXCLUSIVE
-- on club_onboardings for the moment of each statement; the foreign keys take
-- SHARE ROW EXCLUSIVE on players for a moment. The runner's lock_timeout of
-- 3 s makes each give up, changing nothing, if a long query holds a table.
--
-- To undo (before any application exists): DROP TABLE
-- platform_readiness_gates; DROP INDEX club_onboardings_applicant_open_key;
-- the five new checks and the foreign key dropped, the status check put back
-- as 0036 wrote it; ALTER TABLE club_onboardings DROP COLUMN source, DROP
-- COLUMN applicant_player_id, DROP COLUMN submitted_at, DROP COLUMN
-- terms_version, DROP COLUMN review_note; remove 0070 from
-- drizzle.__drizzle_migrations.
ALTER TABLE club_onboardings
  ADD COLUMN source text DEFAULT 'console' NOT NULL,
  ADD COLUMN applicant_player_id integer,
  ADD COLUMN submitted_at timestamp with time zone,
  ADD COLUMN terms_version text,
  ADD COLUMN review_note text;
--> statement-breakpoint
ALTER TABLE club_onboardings ADD CONSTRAINT club_onboardings_applicant_player_id_fkey FOREIGN KEY (applicant_player_id) REFERENCES players(id) ON DELETE RESTRICT NOT VALID;
--> statement-breakpoint
ALTER TABLE club_onboardings VALIDATE CONSTRAINT club_onboardings_applicant_player_id_fkey;
--> statement-breakpoint
ALTER TABLE club_onboardings DROP CONSTRAINT club_onboardings_status_check;
--> statement-breakpoint
ALTER TABLE club_onboardings ADD CONSTRAINT club_onboardings_status_check CHECK (status IN ('draft', 'submitted', 'created', 'declined', 'abandoned')) NOT VALID;
--> statement-breakpoint
ALTER TABLE club_onboardings VALIDATE CONSTRAINT club_onboardings_status_check;
--> statement-breakpoint
ALTER TABLE club_onboardings ADD CONSTRAINT club_onboardings_source_check CHECK (source IN ('console', 'self_serve')) NOT VALID;
--> statement-breakpoint
ALTER TABLE club_onboardings VALIDATE CONSTRAINT club_onboardings_source_check;
--> statement-breakpoint
-- An application has its applicant; a console row has none.
ALTER TABLE club_onboardings ADD CONSTRAINT club_onboardings_applicant_check CHECK ((source = 'self_serve') = (applicant_player_id IS NOT NULL)) NOT VALID;
--> statement-breakpoint
ALTER TABLE club_onboardings VALIDATE CONSTRAINT club_onboardings_applicant_check;
--> statement-breakpoint
-- Only an application is submitted or declined, and a submitted one says when and under which terms.
ALTER TABLE club_onboardings ADD CONSTRAINT club_onboardings_submitted_check CHECK (status NOT IN ('submitted', 'declined') OR (source = 'self_serve' AND submitted_at IS NOT NULL AND terms_version IS NOT NULL)) NOT VALID;
--> statement-breakpoint
ALTER TABLE club_onboardings VALIDATE CONSTRAINT club_onboardings_submitted_check;
--> statement-breakpoint
ALTER TABLE club_onboardings ADD CONSTRAINT club_onboardings_review_check CHECK ((review_note IS NULL OR char_length(review_note) <= 1000) AND (terms_version IS NULL OR char_length(terms_version) BETWEEN 1 AND 40)) NOT VALID;
--> statement-breakpoint
ALTER TABLE club_onboardings VALIDATE CONSTRAINT club_onboardings_review_check;
--> statement-breakpoint
CREATE UNIQUE INDEX club_onboardings_applicant_open_key ON club_onboardings (applicant_player_id) WHERE source = 'self_serve' AND status IN ('draft', 'submitted');
--> statement-breakpoint
CREATE TABLE platform_readiness_gates (
  gate text NOT NULL,
  evidence_url text NOT NULL,
  ticked_by integer,
  ticked_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT platform_readiness_gates_pkey PRIMARY KEY (gate),
  CONSTRAINT platform_readiness_gates_ticked_by_fkey FOREIGN KEY (ticked_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT platform_readiness_gates_gate_check CHECK (gate ~ '^[a-z0-9_]{1,60}$'),
  CONSTRAINT platform_readiness_gates_evidence_url_check CHECK (evidence_url ~ '^https://' AND char_length(evidence_url) <= 500)
);
--> statement-breakpoint
DO $$
BEGIN
  -- Tables the migrating role creates give the app's role these grants (0007's default privileges); said again
  -- here so the grant doesn't depend on who runs this.
  GRANT SELECT, INSERT, UPDATE, DELETE ON platform_readiness_gates TO luvallplay_app;
END $$;
