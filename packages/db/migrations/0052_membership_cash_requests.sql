-- Paying for a membership in cash (the club detail page's Membership tab):
-- a member asks, in the app, to join or to renew a one-time membership
-- (with the same plan or another one) and to pay the club in cash. Nothing
-- is booked and no access is given until an owner or admin of the club
-- confirms the cash was received; then the membership is made exactly as an
-- admin's own "add a cash member" makes it (lib/membership-cash/store.ts).
--
-- membership_cash_requests: one request. pending, then confirmed or rejected
-- by an owner or admin (decided_by, decided_at). A member withdrawing their
-- own pending request deletes it (as club_join_requests). At most one open
-- (pending) request per person per club (a partial unique index).
--   kind          join (no membership yet) or renew (continues renewal_of,
--                 a one-time membership; a different plan is a plan change)
--   plan, day     what was asked for
--   amount_cents  the price when asked, in the club's minor units: what the
--                 admin collects
--   membership_id the membership made when it was confirmed
--
-- Club-owned: row-level security from the first day (tenant_isolation, as
-- 0044) and the club's default tenant_id. Every foreign key to players is ON
-- DELETE RESTRICT (accounts are only ever soft-deleted:
-- tests/account-fks.test.ts); memberships are never deleted either. Every
-- foreign key has an index that starts with its columns.
--
-- Additive: one new, empty table. No existing row, function or grant
-- changes, and the app before this change never names it. Locks: the SHARE
-- ROW EXCLUSIVE lock a new foreign key takes on tenants, players and
-- memberships; the runner's lock_timeout of 3 s makes it give up, changing
-- nothing, if a long query holds one.
--
-- To undo: DROP TABLE membership_cash_requests; and remove 0051 from
-- drizzle.__drizzle_migrations.
CREATE TABLE membership_cash_requests (
  id serial PRIMARY KEY,
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  player_id integer NOT NULL,
  kind text NOT NULL,
  plan text NOT NULL,
  day text NOT NULL,
  amount_cents integer NOT NULL,
  renewal_of integer,
  status text DEFAULT 'pending' NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  decided_by integer,
  decided_at timestamp with time zone,
  membership_id integer,
  CONSTRAINT membership_cash_requests_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT membership_cash_requests_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT membership_cash_requests_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT membership_cash_requests_renewal_of_fkey FOREIGN KEY (renewal_of) REFERENCES memberships(id) ON DELETE RESTRICT,
  CONSTRAINT membership_cash_requests_membership_id_fkey FOREIGN KEY (membership_id) REFERENCES memberships(id) ON DELETE RESTRICT,
  CONSTRAINT membership_cash_requests_kind_check CHECK (kind IN ('join', 'renew') AND (kind = 'renew') = (renewal_of IS NOT NULL)),
  CONSTRAINT membership_cash_requests_plan_check CHECK (plan IN ('monthly', 'quarterly')),
  CONSTRAINT membership_cash_requests_day_check CHECK (day IN ('friday', 'wednesday')),
  CONSTRAINT membership_cash_requests_amount_check CHECK (amount_cents >= 0),
  CONSTRAINT membership_cash_requests_status_check CHECK (status IN ('pending', 'confirmed', 'rejected')),
  CONSTRAINT membership_cash_requests_decided_check CHECK ((status = 'pending') = (decided_at IS NULL) AND (decided_at IS NULL) = (decided_by IS NULL) AND (membership_id IS NULL OR status = 'confirmed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX membership_cash_requests_one_open ON membership_cash_requests (tenant_id, player_id) WHERE status = 'pending';
--> statement-breakpoint
CREATE INDEX membership_cash_requests_player_id_idx ON membership_cash_requests (player_id);
--> statement-breakpoint
CREATE INDEX membership_cash_requests_decided_by_idx ON membership_cash_requests (decided_by);
--> statement-breakpoint
CREATE INDEX membership_cash_requests_renewal_of_idx ON membership_cash_requests (renewal_of);
--> statement-breakpoint
CREATE INDEX membership_cash_requests_membership_id_idx ON membership_cash_requests (membership_id);
--> statement-breakpoint
CREATE INDEX membership_cash_requests_tenant_status_idx ON membership_cash_requests (tenant_id, status, created_at);
--> statement-breakpoint
DO $$
BEGIN
  ALTER TABLE membership_cash_requests ENABLE ROW LEVEL SECURITY;
  ALTER TABLE membership_cash_requests FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON membership_cash_requests FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
  -- New tables get every right by default (0007). DELETE stays: a member
  -- withdraws their own request, and a person's data can be removed.
END $$;
