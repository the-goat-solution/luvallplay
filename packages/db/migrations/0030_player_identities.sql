-- Lane N (native app), Phase 5 step 12: Sign in with Apple, brought into the
-- journal (lane T).
--
-- player_identities  which Apple ID belongs to which account: Apple's id for
--                    the person (`sub`, stable for our team) and, sealed,
--                    the refresh token Apple gave for the sign-in, kept only
--                    so the link can be revoked with Apple when the account
--                    is deleted (App Review guideline 5.1.1(v)). No email,
--                    no name: the account holds those.
--
-- PRODUCTION ALREADY HAS THIS TABLE. It was applied there on 30 Nov 2026 from
-- the unmerged branch claude/apple-identities-migration (its migration
-- 0021_player_identities.sql; rehearsal note
-- docs/rehearsals/2026-11-phase5-apple-identities.md on that branch), whose
-- number was taken on main by 0021_club_plan_ids. This migration is the same
-- table, word for word, made idempotent:
--   - on production (and every copy of it) the table, its sequence and its
--     constraints exist, so CREATE TABLE IF NOT EXISTS does nothing, and the
--     grants are already held (0007's default privileges and that branch's
--     own GRANTs), so they change nothing either;
--   - on an empty database it creates exactly what production has.
-- Either way the schema afterwards is the same, and docs/schema/production.sql
-- holds it. Nothing existing is altered or dropped. If production's table
-- were ever different, the rehearsal's schema check against
-- docs/schema/production.sql would stop the run before production.
--
-- The app runs unchanged without the table (Sign in with Apple reports itself
-- unavailable until this table exists and the Apple settings are set; see
-- apps/web/lib/apple-signin/identities.ts).
--
-- Platform-wide, like player_sessions: an Apple ID belongs to a person's
-- account (one Luvallplay account across clubs), not to a club, so no
-- tenant_id and no row-level security. Every query goes through the
-- person's id or Apple's id for them.
CREATE TABLE IF NOT EXISTS player_identities (
  id serial PRIMARY KEY,
  player_id integer NOT NULL,
  -- Only Apple today; a new provider is a new value here.
  provider text NOT NULL,
  -- The provider's own id for the person.
  subject text NOT NULL,
  -- Which of our client ids (the app's bundle id) the sign-in was for: a revoke names it.
  client_id text NOT NULL,
  -- The refresh token, encrypted by the application. Never plain text.
  refresh_token_sealed text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  last_used_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT player_identities_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT player_identities_provider_subject_key UNIQUE (provider, subject),
  -- One Apple ID per account.
  CONSTRAINT player_identities_player_provider_key UNIQUE (player_id, provider),
  CONSTRAINT player_identities_provider_check CHECK (provider IN ('apple')),
  CONSTRAINT player_identities_subject_check CHECK (subject ~ '^[A-Za-z0-9._-]{1,255}$'),
  -- The sealed format (version.key-id.wrapped-key.data): a plain token can't be stored by mistake.
  CONSTRAINT player_identities_sealed_check CHECK (refresh_token_sealed ~ '^v1\.[a-z0-9-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$')
);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON player_identities TO luvallplay_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE player_identities_id_seq TO luvallplay_app;
