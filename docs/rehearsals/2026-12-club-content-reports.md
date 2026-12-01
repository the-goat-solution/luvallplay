# Rehearsal: report and block outside Social (`0029_club_content_reports`)

Store launch U7 (Apple guideline 1.2): report and block wherever another player's words or pictures appear outside Social. One migration.

- **Change:**
  - `content_reports_target_type_check` and `moderation_actions_target_type_check` also accept `arena_note`, `pair_name`, `avatar` and `gallery_photo`. Re-added `NOT VALID`, then validated: both tables are small.
  - `player_blocks` (new, empty): one player hides another's Arena notes, pair name and photo from themselves, in one club. **Club-owned**, with row-level security enabled and forced and the usual `tenant_isolation` policy (as `0007`). The app's role may `SELECT`, `INSERT` and `DELETE`, never `UPDATE`.
  - `moderation_club_target(type, id)` and `moderation_take_down(type, id)`: `SECURITY DEFINER` with a fixed search path, as `moderation_post_photo_url` is (`0026`), callable by `luvallplay_app` only. They read and take down a reported target in `arena_challenges`, `arena_pairs`, `players` and `player_photos` (clubs' tables) for the review queues, which show every club's reports. Each answers only for a target someone has reported; the take-down only for one with an **open** report.
- **Why not Social's `user_blocks`:** it is platform-wide (no `tenant_id`, no row-level security), a block there works both ways and ends follows, and it names people by their Social profile, which most players outside the Social pilot don't have. The brief's rule ("reuse it if it is club-scoped") says no. People someone blocked in Social are hidden in the Arena and on the Leaderboard too (read only).
- **Command:** `node scripts/db/migrate.mjs`
- **Expectations:** `apps/web/scripts/data-guard/expectations/2026-12-club-content-reports.json` (and `.production.json` for the live run)
- **Number:** written as `0029` (`0028` is taken by the open notify-channels pull request). The migration queue gives the final number and date at merge; the journal date must stay after `0028`'s.
- **Hidden?** No. The app's new `safety.*` endpoints use the table once deployed, for every club with the Arena. Applying the migration alone changes nothing anyone sees.

## Result: the local rehearsal passed on synthetic data. The run on a copy of production, the schema drift suite on Postgres 18, and the production run are still to do.

**What this run was, said plainly:** 1 Dec 2026, a scratch database on this machine's **Postgres 16.15**. It was **not** a Neon branch, **not** Postgres 18, and **not** a copy of production: the data was the golden fixture's 25 made-up accounts. Nothing touched Neon, Vercel or any production system.

| Step | Result |
|---|---|
| Migrations `0000` to `0027` (`migrate.mjs --to 0027`), then the golden fixture | 106 tables |
| Data guard snapshot, before | Taken (passed) |
| Migration `0029_club_content_reports` | Applied in 18 ms |
| Tables before and after | **106 before, 107 after.** New: `player_blocks`. Gone: none |
| Data guard, before against after, with the expectations | Passed: 24 accounts checked, 0 problems. It reports the new table and nothing else |
| Migrating a second time | **A no-op** ("Nothing to migrate"), 29 rows in the history |
| The app's role on `player_blocks` | `UPDATE` no; `SELECT`, `INSERT`, `DELETE` yes (`tests/report-targets.test.ts` reads the rights and the policy back) |
| The two functions | `SECURITY DEFINER`, `search_path=public, pg_temp`; `PUBLIC` may not call them, the app's role may. With nothing reported, neither answers or changes anything |
| Rollback (below), then a schema dump | Equal to a fresh database migrated to `0027`; the migrator applies `0029` again afterwards, and the dump then equals the one after the first run |
| `docs/schema/production.sql` | Extended from this run's dump. On Postgres 16 the dump after `0029` equals it once the `NOT NULL` constraint lines that only Postgres 18 lists are set aside. The `NOT NULL` lines for `player_blocks` were written to the pattern of the existing tables and **have not been checked against a real Postgres 18** |
| `packages/db/schema.ts` against `production.sql` (a database built from `schema.ts` alone, tables and indexes) | No difference, on Postgres 16, `NOT NULL` lines set aside |
| `tests/report-targets.test.ts` | 28 of 28, each library test once as the owner and once under `TENANT_SCOPE=enforce` with two clubs; the `safety.*` routes through the real wrapper under `enforce` |
| `tests/moderation*.test.ts`, `social-*.test.ts`, `tenant-*.test.ts`, `account-fks.test.ts`, `migration-journal.test.ts` | Pass on Postgres 16 |
| Schema drift suite (`tests/schema-drift.test.ts`) | **Not run here**: it needs Postgres 18 (CI runs it) |

## Still to do

1. The schema drift suite on Postgres 18 (CI).
2. A run on a copy of production on Postgres 18 with the data guard before and after (a Neon branch). The table is new and empty and the checks only widen, so the guard should report the new table and no change for any account.
3. On the real owner role: the two functions are owned by the role that owns the tables, and it holds `BYPASSRLS` (as `0026`'s note asks). Otherwise the platform's queue sees only its own club's notes and photos under `TENANT_SCOPE=enforce`.
4. The production run itself, **with the owner's OK** (`npm run db:migrate -- --production`, then the guard with `.production.json`).

## Rollback

`player_blocks` is new; the checks can only be narrowed back while no report or action of the new kinds exists (the block refuses otherwise: keep `0029` then).

```sql
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM content_reports WHERE target_type IN ('arena_note', 'pair_name', 'avatar', 'gallery_photo'))
     OR EXISTS (SELECT 1 FROM moderation_actions WHERE target_type IN ('arena_note', 'pair_name', 'avatar', 'gallery_photo')) THEN
    RAISE EXCEPTION 'reports or actions of the new kinds exist: keep 0029';
  END IF;
END $$;
DROP FUNCTION moderation_take_down(text, bigint);
DROP FUNCTION moderation_club_target(text, bigint);
DROP TABLE player_blocks;
ALTER TABLE moderation_actions DROP CONSTRAINT moderation_actions_target_type_check;
ALTER TABLE moderation_actions ADD CONSTRAINT moderation_actions_target_type_check CHECK (target_type IN ('profile', 'post', 'comment', 'listing', 'question'));
ALTER TABLE content_reports DROP CONSTRAINT content_reports_target_type_check;
ALTER TABLE content_reports ADD CONSTRAINT content_reports_target_type_check CHECK (target_type IN ('profile', 'post', 'comment', 'listing', 'question'));
DELETE FROM drizzle.__drizzle_migrations WHERE hash = (SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id DESC LIMIT 1); -- only if 0029 is the last one applied
COMMIT;
```

Roll the app back first: the `safety.*` routes and the Arena's and Leaderboard's hiding read `player_blocks`.
