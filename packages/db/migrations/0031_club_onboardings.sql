-- Lane O: a new club set up from the platform console, saved as you go.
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
-- Additive: one new, empty table. No row of any existing table changes.
CREATE TABLE club_onboardings (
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
