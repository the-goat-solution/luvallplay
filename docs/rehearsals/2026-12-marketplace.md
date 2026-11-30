# Rehearsal: the Marketplace's tables (`0028_marketplace`)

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
