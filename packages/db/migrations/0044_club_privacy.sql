-- Groups with three privacy levels (3-week build sheet item 1.2). A group IS
-- a club (decided 3 Dec 2026): no new "group" concept, the club gets a
-- privacy level and a way to ask to join. The rules are
-- packages/core/src/club-join.ts.
--
-- 1. tenants.privacy: public, request or private. DEFAULT 'public', which is
--    exactly what every club does today: anyone with the club's invite link
--    is in, and a club the platform lists in the directory (theme.directory)
--    stays listed. A request club is listed too (when it opted in) and takes
--    join requests; a private club is never listed and never shown to a
--    non-member. Adding a column with a constant default writes no row.
-- 2. tenants.invite_code: the code in the club's invite link
--    (/c/<club>?invite=<code>), 22 base64url characters, unique; NULL until
--    an owner or admin first makes the club request or private (or asks for
--    a new link, which replaces it and so retires the old one).
-- 3. club_join_requests: one person asking to join one club. pending, then
--    approved or declined by an owner or admin (decided_by, decided_at). An
--    optional message for the admins, at most 300 characters. At most one
--    open (pending) request per person per club (a partial unique index).
--    A person withdrawing their own request deletes it. Juniors have no
--    accounts, so they never ask.
--
-- club_join_requests is club-owned: row-level security from the first day
-- (tenant_isolation, as 0040 and 0042) and the club's default tenant_id
-- (COALESCE(app_tenant_id(), 1), as 0010 gave every club table). Every
-- foreign key to players is ON DELETE RESTRICT (accounts are only ever
-- soft-deleted: tests/account-fks.test.ts), and every foreign key has an
-- index that starts with its columns.
--
-- Additive: two new nullable-or-defaulted columns and their checks on
-- tenants (a few rows; the checks are validated against them at once), and
-- one new, empty table. No existing row, function or grant changes, and the
-- app before this change never names any of it. Locks: tenants is briefly
-- ACCESS EXCLUSIVE for the ALTERs (a handful of rows), plus the SHARE ROW
-- EXCLUSIVE lock a new foreign key takes on tenants and players; the
-- runner's lock_timeout of 3 s makes it give up, changing nothing, if a long
-- query holds either.
--
-- Numbered 0044: 0043 is kept free for another change in flight.
--
-- To undo (before any club changes its level): DROP TABLE club_join_requests;
-- ALTER TABLE tenants DROP COLUMN invite_code, DROP COLUMN privacy; and
-- remove 0044 from drizzle.__drizzle_migrations.
ALTER TABLE tenants ADD COLUMN privacy text DEFAULT 'public' NOT NULL;
--> statement-breakpoint
ALTER TABLE tenants ADD COLUMN invite_code text;
--> statement-breakpoint
ALTER TABLE tenants ADD CONSTRAINT tenants_privacy_check CHECK (privacy IN ('public', 'request', 'private'));
--> statement-breakpoint
ALTER TABLE tenants ADD CONSTRAINT tenants_invite_code_check CHECK (invite_code IS NULL OR invite_code ~ '^[A-Za-z0-9_-]{22}$');
--> statement-breakpoint
ALTER TABLE tenants ADD CONSTRAINT tenants_invite_code_key UNIQUE (invite_code);
--> statement-breakpoint
CREATE TABLE club_join_requests (
  id serial PRIMARY KEY,
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  player_id integer NOT NULL,
  status text DEFAULT 'pending' NOT NULL,
  -- The note to the club's admins; NULL when none was written.
  message text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  -- The owner or admin who approved or declined it, and when. NULL while pending.
  decided_by integer,
  decided_at timestamp with time zone,
  CONSTRAINT club_join_requests_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT club_join_requests_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT club_join_requests_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT club_join_requests_status_check CHECK (status IN ('pending', 'approved', 'declined')),
  CONSTRAINT club_join_requests_message_check CHECK (message IS NULL OR char_length(message) BETWEEN 1 AND 300),
  CONSTRAINT club_join_requests_decided_check CHECK ((status = 'pending') = (decided_at IS NULL) AND (decided_at IS NULL) = (decided_by IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX club_join_requests_one_open ON club_join_requests (tenant_id, player_id) WHERE status = 'pending';
--> statement-breakpoint
CREATE INDEX club_join_requests_player_id_idx ON club_join_requests (player_id);
--> statement-breakpoint
CREATE INDEX club_join_requests_decided_by_idx ON club_join_requests (decided_by);
--> statement-breakpoint
CREATE INDEX club_join_requests_tenant_status_idx ON club_join_requests (tenant_id, status, created_at);
--> statement-breakpoint
DO $$
BEGIN
  ALTER TABLE club_join_requests ENABLE ROW LEVEL SECURITY;
  ALTER TABLE club_join_requests FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON club_join_requests FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
  -- New tables get every right by default (0007). DELETE stays: a person
  -- withdraws their own request, and a person's data can be removed.
END $$;
