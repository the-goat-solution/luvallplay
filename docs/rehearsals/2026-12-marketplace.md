# Rehearsal: the Marketplace's tables (`0028_marketplace`)

> **Renumbered on merge (1 Dec 2026).** This page records the runs as they were made, under the branch's numbers `0028`–`0032`. Merged after main's `0028_notify_channels`, `0029_club_content_reports` and `0030_player_identities`, the five migrations are now **`0031_marketplace`, `0032_market_notices`, `0033_market_after_review`, `0034_market_forget_photos` and `0035_market_security_review`**, with journal dates after `0030`'s. One change of substance: `0033` keeps the four club kinds `0029` added to the two `target_type` checks (`arena_note`, `pair_name`, `avatar`, `gallery_photo`) besides adding `answer`; as written on the branch it would have dropped them. None of them is on production. The `five-foxes-test` copy ran the old numbers: rebuild it from production rather than migrating it again. The local rehearsal was repeated after the merge (fresh database, `0000`–`0035`, the whole web suite against it); the run on a copy of production with Postgres 18 is still to do.

Marketplace plan, Task 2 (lane S). One migration.

- **Change:** six new, empty tables, two functions and one extension. Nothing existing is altered.
  - `market_members` (who joined: 18+, the rules version, a display name and a random public id), `market_listings`, `market_listing_photos` (rows of `player_photos` with purpose `market`, in order; one photo in at most one listing), `market_questions`, `market_commitments` (one per buyer per listing, ever; at most one `confirmed` per listing, a partial unique index), `market_contact_reveals`.
  - `market_contact_reveals` is append only: the app's role can read it and insert `listing_id`, `viewer_id`, `other_id`, and nothing else (no `UPDATE`, no `DELETE`, not the `id`, which is `GENERATED ALWAYS`, nor `created_at`). It has no foreign keys, so its rows keep their ids after a listing or an account is gone.
  - `market_clubs_of(player_id)`: the clubs where the person is an active member of an active club whose `tenant_modules` row has `marketplace` on. `market_photo_states(listing_ids)`: the photos of those listings, each `approved` (with its file), `waiting` or `gone`, judged against the listing (the seller's own `market` photo, filed under the listing's club, not deleted). Both `SECURITY DEFINER`, `search_path = public, pg_temp`, as `social_clubs_of` (`0023`) and `moderation_post_photo_url` (`0026`); `EXECUTE` for `luvallplay_app` only. Under `TENANT_SCOPE=enforce` the app's role sees one club's `club_members`, `tenant_modules` and `player_photos`; a person's Marketplace is all their clubs.
  - `CREATE EXTENSION IF NOT EXISTS pg_trgm`, for the trigram index on `market_listings.search_text` (browse's `ILIKE '%word%'`). Neon offers `pg_trgm`.
  - All six tables are platform-wide, like the Social tables: no `tenant_id`, no row-level security, listed in `PLATFORM_TABLES`. A listing's club is `club_id` (the club it was listed from); a club's own listing also sets `seller_club_id`.
- **Command:** `node scripts/db/migrate.mjs`
- **Expectations:** `apps/web/scripts/data-guard/expectations/2026-12-marketplace.json` (and `.production.json` for the live run)
- **Number:** `0028`, the next free number in the queue (build plan §9.4), dated when written.
- **Hidden:** nothing reads or writes these tables until a club is on the Marketplace pilot list (`MARKET_PILOT_TENANTS`, empty) and has its `marketplace` module row; no endpoint exists yet (Task 4). Applying the migration switches nothing on.
- **Order:** the migration before the code that reads the tables (Task 2's library has no caller until Task 4's endpoints).

## Result: the local rehearsal passed on synthetic data. The run on a copy of production, the schema drift suite, and the production run are still to do.

**What this run was, said plainly:** 30 Nov 2026, a scratch database on this machine's **Postgres 16.15**. Not a Neon branch, not Postgres 18, not a copy of production: the test fixture's made-up accounts. Nothing touched Neon, Vercel or any production system. The command was the plain one, from a database at `0027`.

| Step | Result |
|---|---|
| A scratch database migrated to `0027` (`node scripts/db/migrate.mjs --to 0027`), then the fixture | 106 tables, 466 rows |
| Data guard snapshot, before | Taken (passed) |
| `node scripts/db/migrate.mjs` | `applied 0028_marketplace (51 ms)` |
| Tables before and after | **106 before, 112 after.** New: the six `market_*` tables, each with 0 rows. Gone: none |
| The 106 existing tables, a hash of every row, before against after | Identical |
| Data guard, before against after, with the expectations | Passed: 24 accounts checked, 0 problems; it reports the six new tables and nothing else. Without the expectations file the result is the same |
| Migrating a second time | **A no-op:** "Nothing to migrate: the database is up to date."; the history has 29 rows |
| The functions, as `luvallplay_app` scoped to club 1, with a second club, a member in both, and a listing in the second club with an approved photo (in a transaction, rolled back) | The role sees **0** of the second club's `player_photos` rows; `market_clubs_of(7)` gives `{1,2}`; `market_photo_states` gives the second club's photo as `approved` with its file. `PUBLIC` may call neither |
| The app's role on `market_contact_reveals` | `INSERT` of the three columns: yes. `UPDATE`, `DELETE`, choosing `id` (`OVERRIDING SYSTEM VALUE`) or `created_at`: "permission denied" |
| Rollback (below), then `pg_dump -s` | The schema, grants included, equals the one before `0028` (the dumps differ only in `pg_dump`'s random `\restrict` token); every table's rows hash as before; the migrator applies `0028` again afterwards (45 ms) |
| `tests/market-listings.test.ts` | 37 of 37 pass on Postgres 16, each database test once as the owner and once under `TENANT_SCOPE=enforce` with two clubs |
| `packages/db/schema.ts` against the migrations (tables and indexes, on Postgres 16: Drizzle Kit's SQL for the schema, on a database with `pg_trgm`, dumped beside a migrated one) | No difference |
| `docs/schema/production.sql` | Extended from this run's dump (205 lines added, none changed). On Postgres 16 the dump after `0028` equals it once the `NOT NULL` constraint lines that only Postgres 18 lists are set aside; those lines for the six new tables were written to the existing pattern (by constraint name, after the foreign keys, `"position"` quoted as Postgres 18 quotes `junior_emergency_contacts`'), and have not been checked against a real Postgres 18 |
| Schema drift suite, and `db:drift` | **Not run here**: they need Postgres 18 (CI runs them). `tests/schema-drift.test.ts` now creates `pg_trgm` on the database it builds from `schema.ts`, as it already creates `app_tenant_id()`: a Drizzle schema can't declare an extension |

### Still to do

1. The schema drift suite on Postgres 18 (CI).
2. A run on a copy of production on Postgres 18 with the data guard before and after; the guard should report no change for any account. Check there that `CREATE EXTENSION pg_trgm` is allowed to the migrating role, and that if `pg_trgm` is already installed it is in `public` (the index names `gin_trgm_ops` unqualified; installed elsewhere, the migration fails whole and changes nothing).
3. As for `0023` and `0026`: the two functions rely on their owner bypassing row-level security on `club_members`, `tenant_modules` and `player_photos`. On the copy of production, call them as `luvallplay_app` scoped to one club for a member, and a listing photo, of another club. (The Social rehearsal found the owner, `neondb_owner`, has `BYPASSRLS`.)
4. The production run itself, with the owner's OK, before the code that reads the tables is deployed.

### Settings

None. The Marketplace stays off until `MARKET_PILOT_TENANTS` names a club and that club's `marketplace` module row is on (Task 4 adds the module entry).

### Rollback

```sql
DROP FUNCTION market_photo_states(bigint[]);
DROP FUNCTION market_clubs_of(integer);
DROP TABLE market_contact_reveals, market_commitments, market_questions, market_listing_photos, market_listings, market_members;
DROP EXTENSION IF EXISTS pg_trgm; -- only if nothing else uses it (nothing did before 0028)
DELETE FROM drizzle.__drizzle_migrations WHERE hash = (SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id DESC LIMIT 1); -- only if 0028 is the last one applied
```

Run it in one transaction (`psql -1`), after rolling the code back.

## On a copy of production, Postgres 18 (30 Nov 2026)

On `five-foxes-test`, a Neon branch of production that already had `0021`–`0027` and the 5 Foxes seed (see `docs/rehearsals/2026-12-social-moderation.md`, last section), with the repo's migrator through `DB_DRIVER=neon-ws`:

| Step | Result |
|---|---|
| `migrate.mjs` | `applied 0028_marketplace (6962 ms)`, `CREATE EXTENSION pg_trgm` included: Neon's owner role may create it |
| `migrate.mjs --drift` | No difference from `docs/schema/production.sql` apart from production's own `player_identities` (#273, not yet in `main`) |

Not run here: the data guard before and after.

# Rehearsal: the Marketplace's notices (`0029_market_notices`)

Marketplace plan, Task 3 (lane S). One migration, after `0028` (which was already applied to a Neon copy, so it is not edited).

- **Change:** one new, empty table, `market_notices` (a person's in-app Marketplace notices: `wants_to_buy`, `confirmed`, `answered`, `terms_changed`; a kind and a listing id, no words, names or email), its two indexes, and `SELECT, INSERT, UPDATE, DELETE` plus the sequence for `luvallplay_app`. Platform-wide like the other `market_*` tables (no `tenant_id`, no row-level security, in `PLATFORM_TABLES`). Nothing existing is altered.
- **Command:** `node scripts/db/migrate.mjs`
- **Expectations:** `apps/web/scripts/data-guard/expectations/2026-12-market-notices.json` (and `.production.json` for the live run)
- **Hidden:** nothing writes the table until a club is on the Marketplace pilot list; no endpoint exists yet (Task 4).
- **Order:** the migration before the code that writes it (Task 3's library has no caller until Task 4).

## Result: the local rehearsal passed on synthetic data. The run on a copy of production, the schema drift suite, and the production run are still to do.

30 Nov 2026, a scratch database on this machine's **Postgres 16**, the test fixture's made-up accounts. Nothing touched Neon, Vercel or production.

| Step | Result |
|---|---|
| A scratch database migrated to `0028` (`--to 0028`), then the fixture | 112 tables |
| Data guard snapshot, before | Taken (passed) |
| `node scripts/db/migrate.mjs` | `applied 0029_market_notices (11 ms)` |
| Data guard, before against after, with the expectations | Passed: 24 accounts checked, 0 problems; it reports `market_notices` as new and nothing else |
| Migrating a second time | A no-op: "Nothing to migrate: the database is up to date." |
| Rollback (below), then `pg_dump -s` | Equal to the schema before `0029`; the migrator then applies `0029` again (12 ms) |
| `tests/market-deals.test.ts` | 32 of 32 pass, each database test once as the owner and once under `TENANT_SCOPE=enforce` with two clubs |
| `docs/schema/production.sql` | The table, its indexes and its sequence added from this run's `scripts/schema-dump.mjs` output; the `NOT NULL` constraint lines that only Postgres 18 lists were written to the existing pattern and have not been checked against a real Postgres 18 |
| Schema drift suite, and `db:drift` | Not run here (Postgres 18, CI) |

### Still to do

1. The schema drift suite on Postgres 18 (CI).
2. `0029` on the copy of production (`five-foxes-test`), with `migrate.mjs --drift` after, and the data guard before and after.
3. The production run, with the owner's OK, together with or after `0028`, before the code that writes the table is deployed.

### Rollback

```sql
DROP TABLE market_notices;
DELETE FROM drizzle.__drizzle_migrations WHERE hash = (SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id DESC LIMIT 1); -- only if 0029 is the last one applied
```

Run it in one transaction (`psql -1`), after rolling the code back.

# Rehearsal: the Marketplace after review (`0030_market_after_review`)

Marketplace plan, Tasks 2 and 3 after review (lane S). One migration, after `0029`. `0028` and `0029` were already applied to a Neon copy, so they are not edited.

- **Change:** no new table, nothing existing rewritten.
  - `market_photo_states(bigint[])` is dropped and `market_photo_states(listing_ids, viewer_id)` created: it returns `listing_id, position, url, state` (no photo id) and only for listings that viewer may see (their own player listing in any state but a moderator's removal; a club listing of a club they are an owner or admin of; else, not hidden and from one of their Marketplace clubs, `active` or `committed`, or `sold` to them as the confirmed buyer). A waiting photo's file goes to the seller only.
  - New `market_club_admins(club_id)`: the club's current owners and admins with live accounts (a club listing's buyers' notices go to them).
  - Both `SECURITY DEFINER`, `search_path = public, pg_temp`, `EXECUTE` for `luvallplay_app` only.
  - `market_contact_reveals`: `other_id` may be `NULL`; new `other_club_id` (the club whose contact address was given), with a check that exactly one of the two is set; the app's role may insert `other_club_id`.
  - `content_reports_target_type_check` and `moderation_actions_target_type_check` also accept `answer`.
  - `market_notices`: table-wide `UPDATE` revoked from `luvallplay_app`; `UPDATE (read_at)` granted.
  - Not purely additive (a function replaced with another signature, a `NOT NULL` dropped, two checks widened), but no row of any table changes, and nothing calls the old function while the Marketplace is hidden.
- **Command:** `node scripts/db/migrate.mjs`
- **Expectations:** `apps/web/scripts/data-guard/expectations/2026-12-market-after-review.json` (and `.production.json` for the live run)
- **Order:** with `0028` and `0029`, before any code that reads the Marketplace tables is deployed. The library in this commit calls the new function only.

## Result: the local rehearsal passed on synthetic data. The run on a copy of production, the schema drift suite, and the production run are still to do.

30 Nov 2026, a scratch database on this machine's **Postgres 16**, the test fixture's made-up accounts. Nothing touched Neon, Vercel or production.

| Step | Result |
|---|---|
| A scratch database migrated to `0029` (`--to 0029`), then the fixture | 113 tables |
| Data guard snapshot, before | Taken (passed) |
| `node scripts/db/migrate.mjs` | `applied 0030_market_after_review (10 ms)` |
| Data guard, before against after, with the expectations | Passed: 24 accounts checked, 0 problems. Without the expectations file: the same |
| Tables before and after | 113 and 113 |
| Migrating a second time | A no-op: "Nothing to migrate: the database is up to date." |
| `scripts/schema-dump.mjs` before against after | Only the changes listed above |
| Rollback (below), then `pg_dump -s` | Equal to the schema before `0030`, grants included (apart from `pg_dump`'s random `\restrict` token); the migrator then applies `0030` again (9 ms) |
| The functions as `luvallplay_app` scoped to club 1, with a second club | `tests/market-listings.test.ts` ("market_photo_states answers only…") and `tests/market-deals.test.ts` (club listing notices and contact), each under `TENANT_SCOPE=enforce` with two clubs |
| `packages/db/schema.ts` against the migrations (Drizzle Kit's SQL for the schema, and `drizzle-kit generate` over the migrations, on Postgres 16) | No difference; no new migration generated |
| `docs/schema/production.sql` | Changed from this run's dump. The `NOT NULL` line for `market_contact_reveals.other_id` that only Postgres 18 lists was removed by hand; not checked against a real Postgres 18 |
| Schema drift suite, and `db:drift` | Not run here (Postgres 18, CI) |

### Still to do

1. The schema drift suite on Postgres 18 (CI).
2. `0030` on the copy of production (`five-foxes-test`) with `migrate.mjs --drift` after, and the data guard before and after; call both functions there as `luvallplay_app` scoped to one club for a listing of another.
3. The production run, with the owner's OK, together with `0028` and `0029`.

### Rollback

```sql
-- Only while no 'answer' report or action and no club reveal exists: otherwise a check below fails and, in one transaction, nothing changes.
REVOKE UPDATE (read_at) ON market_notices FROM luvallplay_app;
GRANT UPDATE ON market_notices TO luvallplay_app;
REVOKE INSERT (other_club_id) ON market_contact_reveals FROM luvallplay_app;
ALTER TABLE moderation_actions DROP CONSTRAINT moderation_actions_target_type_check;
ALTER TABLE moderation_actions ADD CONSTRAINT moderation_actions_target_type_check CHECK (target_type IN ('profile', 'post', 'comment', 'listing', 'question'));
ALTER TABLE content_reports DROP CONSTRAINT content_reports_target_type_check;
ALTER TABLE content_reports ADD CONSTRAINT content_reports_target_type_check CHECK (target_type IN ('profile', 'post', 'comment', 'listing', 'question'));
ALTER TABLE market_contact_reveals DROP CONSTRAINT market_contact_reveals_other_check;
ALTER TABLE market_contact_reveals DROP COLUMN other_club_id;
ALTER TABLE market_contact_reveals ALTER COLUMN other_id SET NOT NULL;
DROP FUNCTION market_photo_states(bigint[], integer);
DROP FUNCTION market_club_admins(integer);
-- Then 0028's market_photo_states(bigint[]) exactly as 0028 creates it, with its REVOKE ALL ... FROM PUBLIC and GRANT EXECUTE ... TO luvallplay_app.
DELETE FROM drizzle.__drizzle_migrations WHERE hash = (SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id DESC LIMIT 1); -- only if 0030 is the last one applied
```

Run it in one transaction (`psql -1`), after rolling the code back.

Later the same day, on the same copy: `applied 0029_market_notices (2394 ms)`, `applied 0030_market_after_review (3744 ms)`; `--drift` again shows nothing beyond production's `player_identities`.

# Rehearsal: deleting an account's listing photos in every club (`0031_market_forget_photos`)

Marketplace plan, Task 5 after review (lane S). One migration, after `0030`.

- **Change:** one function, nothing existing altered, no row changed.
  - `market_forget_listing_photos(player_id, listing_ids)`: for those listings that the person sells, deletes their photo list (`market_listing_photos`) and then those photos' `player_photos` rows (the person's own `market` photos that no listing uses any more), **in any club**, and gives back each deleted photo's id and file URL(s). `forgetMarket` calls it inside its transaction and removes the files after the `COMMIT`.
  - Why: under `TENANT_SCOPE=enforce` the app's connection sees one club's `player_photos`, so the photos of a deleted person's listing in another club stayed, rows and files, and `social_photo_files_known` (`0027`) kept counting those rows, so the sweep never removed the files.
  - `SECURITY DEFINER`, `search_path = public, pg_temp`, `EXECUTE` for `luvallplay_app` only (like `0026`, `0027`, `0028`, `0030`). It deletes only what the app could already delete from that club's own connection, and only for listings the app is deleting anyway (the market tables are platform-wide).
- **Command:** `node scripts/db/migrate.mjs`
- **Expectations:** `apps/web/scripts/data-guard/expectations/2026-12-market-forget-photos.json` (and `.production.json` for the live run)
- **Number:** `0031`, the next free number in the queue, dated when written.
- **Order:** with `0028`–`0030`, before the code that calls it (`lib/marketplace/data-rights.ts` in the same commit) is deployed. Nothing calls it while the Marketplace is hidden and nobody has a listing.

## Result: the local rehearsal passed on synthetic data. The run on a copy of production, the schema drift suite, and the production run are still to do.

30 Nov 2026, a scratch database on this machine's **Postgres 16.15**, the test fixture's made-up accounts. Nothing touched Neon, Vercel or production.

| Step | Result |
|---|---|
| A scratch database migrated to `0030` (`--to 0030`), then the fixture | 113 tables |
| Data guard snapshot, before | Taken (passed) |
| `node scripts/db/migrate.mjs` | `applied 0031_market_forget_photos (8 ms)` |
| Data guard, before against after, with the expectations | Passed: 24 accounts checked, 0 problems. Without the expectations file: the same |
| Migrating a second time | A no-op: "Nothing to migrate: the database is up to date." |
| `scripts/schema-dump.mjs` before against after | Only the new function |
| The function as `luvallplay_app` scoped to club 1, with a second club holding a listing of account 7 with a photo filed there (in a transaction, rolled back) | The role sees 0 of the second club's photo rows; called for another seller (3) it deletes and returns nothing; for 7 it returns the photo's id and URL and, as the owner afterwards, the row is gone. `PUBLIC` may not call it |
| Rollback (below), then `pg_dump -s` | Equal to the schema before `0031` (apart from `pg_dump`'s random `\restrict` token); the migrator then applies `0031` again (4 ms); the data guard check against the first snapshot passes |
| `tests/market-rights.test.ts` | Under `TENANT_SCOPE=enforce` with two clubs: a person's listing in the other club goes with its photo, row and file; the grants checked |
| `packages/db/schema.ts` | Unchanged: no table or column (Drizzle doesn't model functions) |
| `docs/schema/production.sql` | The function added from this run's dump; nothing else changed |
| Schema drift suite, and `db:drift` | Not run here (Postgres 18, CI) |

### Still to do

1. The schema drift suite on Postgres 18 (CI).
2. `0031` on the copy of production (`five-foxes-test`) with `migrate.mjs --drift` after, and the data guard before and after; call the function there as `luvallplay_app` scoped to one club for a listing of another (in a transaction, rolled back).
3. The production run, with the owner's OK, together with `0028`–`0030`.

### Rollback

```sql
DROP FUNCTION market_forget_listing_photos(integer, bigint[]);
DELETE FROM drizzle.__drizzle_migrations WHERE hash = (SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id DESC LIMIT 1); -- only if 0031 is the last one applied
```

Run it in one transaction (`psql -1`), after rolling the code back (the code before this commit doesn't call it).

# Rehearsal: the security review of the whole branch (`0032_market_security_review`)

Marketplace plan, the whole-branch security review (lane S). One migration, after `0031`. `0028`–`0031` were already applied to a Neon copy, so they are not edited.

- **Change:** two columns, one check, one backfill.
  - `user_blocks.blocked_via text NOT NULL DEFAULT 'social'`, `CHECK (blocked_via IN ('social', 'market'))`: which public id a block was made with. `listBlocked` shows the person by that identity only, so someone blocked by their Marketplace id is never listed by their Social name and id (finding M2). Existing rows are `social`, apart from blocks of someone with a `market_members` row and no `social_profiles` row, which can only have been made by the Marketplace id: those become `market`. Production has no `market_members` row yet, so the backfill changes nothing there.
  - `market_listings.terms_changed_at timestamptz` (nullable): when `terms_version` last went up. After a restore, the earlier reporters count towards the three-report hide again once the terms change (finding L5).
  - Additive: no table rewrite (constant default), no grant change (the app's role has table-wide `UPDATE` on both, `0023` and `0028`).
- **Command:** `node scripts/db/migrate.mjs`
- **Expectations:** `apps/web/scripts/data-guard/expectations/2026-12-market-security-review.json` (and `.production.json` for the live run)
- **Number:** `0032`, the next free number in the queue, dated when written.
- **Order:** with `0028`–`0031`, before the code in the same commit is deployed (it writes and reads both columns).

## Result: the local rehearsal passed on synthetic data. The run on a copy of production, the schema drift suite, and the production run are still to do.

30 Nov 2026, a scratch database on this machine's **Postgres 16.15**, the test fixture's made-up accounts. Nothing touched Neon, Vercel or production.

| Step | Result |
|---|---|
| A scratch database migrated to `0031` (`--to 0031`), then the fixture | 113 tables |
| Data guard snapshot, before | Taken (passed) |
| `node scripts/db/migrate.mjs` | `applied 0032_market_security_review (11 ms)` |
| Data guard, before against after, with the expectations | Passed: 24 live accounts. Without the expectations file: the same |
| Migrating a second time | A no-op: "Nothing to migrate: the database is up to date." |
| `scripts/schema-dump.mjs` before against after | Only the two columns and the check |
| Rollback (below), then `scripts/schema-dump.mjs` | Equal to the schema before `0032`; the migrator then applies `0032` again (7 ms); the data guard check against the first snapshot passes |
| The backfill, rolled back with four blocks added first (of a market-only person, a person with both, a Social-only person, a person with neither) | `market`, `social`, `social`, `social` |
| `packages/db/schema.ts` (`drizzle-kit export`) | Both columns and the check, as the migration makes them |
| `docs/schema/production.sql` | The two columns and the check from this run's dump; the `NOT NULL` line for `user_blocks.blocked_via` that only Postgres 18 lists was written to the existing pattern, not checked against a real Postgres 18 |
| Tests | `market-blocks.test.ts`, `market-admin.test.ts`, `market-rights.test.ts`, under `TENANT_SCOPE=off` and `enforce` with two clubs |
| Schema drift suite, and `db:drift` | Not run here (Postgres 18, CI) |

### Still to do

1. The schema drift suite on Postgres 18 (CI).
2. `0032` on the copy of production (`five-foxes-test`) with `migrate.mjs --drift` after, and the data guard before and after.
3. The production run, with the owner's OK, together with `0028`–`0031`.

### Rollback

```sql
ALTER TABLE market_listings DROP COLUMN terms_changed_at;
ALTER TABLE user_blocks DROP COLUMN blocked_via;
DELETE FROM drizzle.__drizzle_migrations WHERE hash = (SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id DESC LIMIT 1); -- only if 0032 is the last one applied
```

Run it in one transaction (`psql -1`), after rolling the code back (the code before this commit doesn't read either column). A rollback forgets which blocks were made by a Marketplace id.

`0032_market_security_review` on the same copy (30 Nov): applied in 2148 ms; `--drift` shows nothing beyond production's `player_identities`, so the `production.sql` line that only Postgres 18 lists matches.
