-- Club cover image (3-week build sheet item C3). A club's cover is set only by
-- a club owner or admin, through the admin portal, and the players' app only
-- shows it. The picture itself is public by design, like the club's logo (a
-- club's look is presentation, nothing in it is private): it is served from
-- the public Blob store under an unguessable name, and its address and alt
-- text ride in the club's theme (tenants.theme: coverUrl, coverAlt), which the
-- club config, the club list and the directory already send to the app. So
-- another club's members and a person browsing the directory read it with no
-- new cross-club access path: no SECURITY DEFINER function is needed.
--
-- One new, club-owned table, club_covers: the record of every cover an admin
-- tried to set, with the automatic check's verdict. A picture is checked
-- BEFORE it is stored: only an approved one is written to the public store, so
-- a rejected or unchecked one has no file at all (file_url is NULL) and no
-- address anyone could be given.
--   status  approved      passed the SafeSearch check; the club's cover while it
--                         is the one row in this state (the partial unique index
--                         below), and the only state that has a file;
--           needs_review  the check was unsure or could not run: nothing is
--                         shown (fail closed), the admin picks another picture;
--           rejected      the check rated it inappropriate: nothing is shown;
--           removed       was the cover once; replaced or removed by an admin,
--                         and its file deleted.
-- The row is row-level secured from the first day (tenant_isolation, as 0040
-- and 0046) and takes the club's default tenant_id (COALESCE(app_tenant_id(),
-- 1), as 0010 gave every club table). uploaded_by is the admin's account: a
-- foreign key ON DELETE RESTRICT (accounts are only ever soft-deleted:
-- tests/account-fks.test.ts). A cover is club data, not personal data: it stays
-- when the admin's account is deleted, as the club's roles and join decisions do.
--
-- Additive: one new, empty table. No existing table, row, column, function or
-- grant changes (tenants.theme is read and written as the JSON it already is),
-- and the app before this change never names it. Locks: only the new table's,
-- plus the brief SHARE ROW EXCLUSIVE lock a new foreign key takes on tenants
-- and players (no rows are read: the new table is empty); the runner's
-- lock_timeout of 3 s makes it give up, changing nothing, if a long query
-- holds either.
--
-- Numbered 0049: 0047 and 0048 belong to changes in flight.
--
-- To undo (before any cover is set): DROP TABLE club_covers; and remove 0049
-- from drizzle.__drizzle_migrations.
CREATE TABLE club_covers (
  id serial PRIMARY KEY,
  tenant_id integer DEFAULT COALESCE(app_tenant_id(), 1) NOT NULL,
  uploaded_by integer NOT NULL,
  status text NOT NULL,
  -- The stored picture's address: only an approved cover has one.
  file_url text,
  -- What the picture shows, in the admin's words (3 to 140 characters).
  alt text NOT NULL,
  width integer NOT NULL,
  height integer NOT NULL,
  bytes integer NOT NULL,
  -- SafeSearch's ratings and why the verdict is what it is (checked, not_configured or error).
  safesearch jsonb,
  reason text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  -- When it stopped being the cover (replaced or removed); NULL while it is.
  removed_at timestamp with time zone,
  CONSTRAINT club_covers_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
  CONSTRAINT club_covers_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT club_covers_status_check CHECK (status IN ('approved', 'needs_review', 'rejected', 'removed')),
  CONSTRAINT club_covers_reason_check CHECK (reason IN ('checked', 'not_configured', 'error')),
  CONSTRAINT club_covers_alt_check CHECK (char_length(alt) BETWEEN 3 AND 140),
  CONSTRAINT club_covers_size_check CHECK (((width >= 1) AND (width <= 20000)) AND ((height >= 1) AND (height <= 20000)) AND ((bytes >= 1) AND (bytes <= 10485760))),
  -- Only an approved cover has a file; nothing else ever has an address.
  CONSTRAINT club_covers_file_check CHECK ((status = 'approved') = (file_url IS NOT NULL) AND (file_url IS NULL OR file_url ~ '^https://')),
  CONSTRAINT club_covers_removed_check CHECK ((status = 'removed') = (removed_at IS NOT NULL))
);
--> statement-breakpoint
-- At most one current cover per club: setting a new one first marks the old one removed, in one transaction.
CREATE UNIQUE INDEX club_covers_one_current ON club_covers (tenant_id) WHERE status = 'approved';
--> statement-breakpoint
CREATE INDEX club_covers_uploaded_by_idx ON club_covers (uploaded_by);
--> statement-breakpoint
CREATE INDEX club_covers_tenant_created_idx ON club_covers (tenant_id, created_at DESC);
--> statement-breakpoint
DO $$
BEGIN
  ALTER TABLE club_covers ENABLE ROW LEVEL SECURITY;
  ALTER TABLE club_covers FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON club_covers FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
  -- New tables get every right by default (0007). A cover is marked removed, never deleted.
  REVOKE DELETE ON club_covers FROM luvallplay_app;
END $$;
