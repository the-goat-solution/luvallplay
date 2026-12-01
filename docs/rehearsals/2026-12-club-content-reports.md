# Rehearsal: report and block outside Social (`0029_club_content_reports`)

Store launch U7 (Apple guideline 1.2): report and block wherever another player's words or pictures appear outside Social. One migration.

> **Order: `0028_notify_channels` (#295) must be applied before `0029` on every persistent database: production, and every Neon branch that is kept. `0029` is never applied on its own ahead of `0028`.** The migrator orders by the journal's dates, so at merge `0028`'s date must stay earlier than `0029`'s (`1796089236741`). The phase runbook (`docs/plans/phase-3-runbook.md`, rows 17–18) and the migration's header say the same.

- **Change:**
  - **First, a guard:** the migration refuses to run as a role that is neither a superuser nor `BYPASSRLS` ("0029 must run as a role with BYPASSRLS"). Its two functions run as their owner and must see every club; an owner bound by row-level security would make them see one club, quietly.
  - `content_reports_target_type_check` and `moderation_actions_target_type_check` also accept `arena_note`, `pair_name`, `avatar` and `gallery_photo`.
  - `player_blocks` (new, empty): one player hides another's Arena notes, pair name and photo from themselves, in one club. **Club-owned**, with row-level security enabled and forced and the usual `tenant_isolation` policy (as `0007`). The app's role may `SELECT`, `INSERT` and `DELETE`, never `UPDATE`.
  - `moderation_club_target(type, id)` and `moderation_take_down(report_id, type, id)`: `SECURITY DEFINER` with a fixed search path, as `moderation_post_photo_url` is (`0026`), callable by `luvallplay_app` only. They read and take down a reported target in `arena_challenges`, `arena_pairs`, `players` and `player_photos` (clubs' tables) for the review queues, which show every club's reports. The reader answers only for a target someone has reported. The take-down acts only through the report being handled, which must be **open** and about exactly that type and id.
- **Locks:** dropping and adding a check takes an `ACCESS EXCLUSIVE` lock on `content_reports` and on `moderation_actions`, and the runner holds every lock until the migration's transaction commits: both tables are closed to reads and writes for the whole migration (14–18 ms here; both are small). The runner's `lock_timeout` of 3 s makes it give up, changing nothing, if a long query holds them. `NOT VALID` then `VALIDATE` does not shorten this (same transaction); it only puts the row check in a statement of its own.
- **Why not Social's `user_blocks`:** it is platform-wide (no `tenant_id`, no row-level security), a block there works both ways and ends follows, and it names people by their Social profile, which most players outside the Social pilot don't have. The brief's rule ("reuse it if it is club-scoped") says no. A Social block (either way round) hides the two from each other in the Arena and on the Leaderboard too (read only; it is lifted in Social).
- **Command:** `node scripts/db/migrate.mjs` (production: `--to 0029` after `0028`)
- **Expectations:** `apps/web/scripts/data-guard/expectations/2026-12-club-content-reports.json` (and `.production.json` for the live run)
- **Number:** `0029` (`0028` is the notify-channels pull request, #295).
- **Hidden?** No. The app's new `safety.*` endpoints use the table once deployed, for every club with the Arena. Applying the migration alone changes nothing anyone sees.

## Result: the local rehearsal passed on synthetic data. The run on a copy of production (with `0028` first), the schema drift suite on Postgres 18, and the production run are still to do.

**What this run was, said plainly:** 1 Dec 2026, a scratch database on this machine's **Postgres 16.15**, as a superuser, built from scratch on the branch rebased onto `main` with `0028` (#295). It was **not** a Neon branch, **not** Postgres 18 and **not** a copy of production: the data was the golden fixture's 25 made-up accounts. Nothing touched Neon, Vercel or any production system. Run in the order production will use: `0027`, then `0028`, then `0029`.

| Step | Result |
|---|---|
| Migrations `0000` to `0027` (`migrate.mjs --to 0027`), then the golden fixture, then `--to 0028` | 107 tables after `0028` |
| Data guard snapshot, before `0029` | Taken (passed). It first failed on `0028`'s boolean `notify_channels.email`, which the guard took for an address: fixed in the guard (only a text column called email is one), with a test |
| Migration `0029_club_content_reports` (`--to 0029`) | Applied in 16 ms (17 ms the second time round) |
| Tables before and after | **107 before, 108 after.** New: `player_blocks`. Gone: none |
| Data guard, before against after, with the expectations | Passed: 24 accounts checked, 0 problems. It reports the new table and nothing else |
| Migrating a second time | **A no-op** ("Nothing to migrate"), 30 rows in the history |
| The guard | As a role with neither superuser nor `BYPASSRLS` it raises and nothing is applied; as the owner it passes (`tests/report-targets.test.ts`) |
| The app's role on `player_blocks` | `UPDATE` no; `SELECT`, `INSERT`, `DELETE` yes (the test reads the rights and the policy back) |
| The two functions | `SECURITY DEFINER`, `search_path=public, pg_temp`; `PUBLIC` may not call them, the app's role may. With nothing reported, neither answers or changes anything; the take-down refuses another target's report, the right id under another kind, the right kind with another id, and a closed report |
| Rollback of `0029` only (below), then a schema dump | Equal to a fresh database migrated to `0028`, with 29 history rows and `notify_channels` still there; the migrator applies `0029` again afterwards, and the dump then equals the one after the first run |
| `docs/schema/production.sql` | Extended from this run's dump. On Postgres 16 the dump after `0029` equals it once the `NOT NULL` constraint lines that only Postgres 18 lists are set aside. The `NOT NULL` lines for `player_blocks` were written to the pattern of the existing tables and **have not been checked against a real Postgres 18** |
| `packages/db/schema.ts` against `production.sql` (a database built from `schema.ts` alone, tables and indexes) | No difference, on Postgres 16, `NOT NULL` lines set aside |
| `tests/report-targets.test.ts` | 33 of 33, each library test once as the owner and once under `TENANT_SCOPE=enforce` with two clubs; the `safety.*` routes through the real wrapper under `enforce` |
| `tests/moderation*.test.ts`, `social-*.test.ts`, `tenant-*.test.ts`, `account-fks.test.ts`, `migration-journal.test.ts` | Pass on Postgres 16 |
| Schema drift suite (`tests/schema-drift.test.ts`) | **Not run here**: it needs Postgres 18 (CI runs it) |

## Still to do

1. The schema drift suite on Postgres 18 (CI).
2. A run on a copy of production on Postgres 18, **with `0028` applied first**, and the data guard before and after (a Neon branch). The table is new and empty and the checks only widen, so the guard should report the new table and no change for any account.
3. On the real owner role: it holds `BYPASSRLS` (the guard refuses otherwise; check before the window, `SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user`), and it owns the tables the functions read. **Preview builds migrate their own Neon branch** (`scripts/db/preview-migrate.mjs`): their role needs `BYPASSRLS` too, or the preview's build stops at `0029`.
4. The production run itself, **with the owner's OK**, after `0028` (`npm run db:migrate -- --to 0029 --production`, then the guard with `.production.json`).

## Rollback

**Rolling back discards every block players have made** (`player_blocks` is dropped; blocks are kept nowhere else), so players who blocked someone see that person's notes, pair name and photo again. The checks can only be narrowed back while no report or action of the new kinds exists (the block refuses otherwise: keep `0029` then). `0028` is not touched: the history row removed is `0029`'s own, found by its journal date.

```sql
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM content_reports WHERE target_type IN ('arena_note', 'pair_name', 'avatar', 'gallery_photo'))
     OR EXISTS (SELECT 1 FROM moderation_actions WHERE target_type IN ('arena_note', 'pair_name', 'avatar', 'gallery_photo')) THEN
    RAISE EXCEPTION 'reports or actions of the new kinds exist: keep 0029';
  END IF;
END $$;
DROP FUNCTION moderation_take_down(bigint, text, bigint);
DROP FUNCTION moderation_club_target(text, bigint);
-- Discards every block players made.
DROP TABLE player_blocks;
ALTER TABLE moderation_actions DROP CONSTRAINT moderation_actions_target_type_check;
ALTER TABLE moderation_actions ADD CONSTRAINT moderation_actions_target_type_check CHECK (target_type IN ('profile', 'post', 'comment', 'listing', 'question'));
ALTER TABLE content_reports DROP CONSTRAINT content_reports_target_type_check;
ALTER TABLE content_reports ADD CONSTRAINT content_reports_target_type_check CHECK (target_type IN ('profile', 'post', 'comment', 'listing', 'question'));
-- 0029's own history row, by its journal date (packages/db/migrations/meta/_journal.json).
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1796089236741;
COMMIT;
```

Roll the app back first: the `safety.*` routes and the Arena's and Leaderboard's hiding read `player_blocks`.
