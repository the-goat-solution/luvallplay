# Rehearsal: Track A step A2, the schema part (`0021_club_plan_ids`)

- **Change:** two places where the schema named Three Wolves' own plans and day.
  - `pricing_plans.plan_id`: the check accepted only Three Wolves' five ids. It now accepts any well-formed id (`^[a-z][A-Za-z0-9-]*$`). The five ids all pass it.
  - `memberships.day`: the `'friday'` default is dropped. Every insert in the app already names the day (`lib/db.ts`).
- **Relaxing only.** No row changes, and no column is added or removed. The running version works the same before and after, so this one can run before or after its pull request merges. The queue still holds the pull request until the run is reported.
- **Command:** `pnpm db:migrate --production --to 0021`, the same steps as runbook §13.2.
- **Expectations:** `apps/web/scripts/data-guard/expectations/2026-11-a2-club-plan-ids.json`, and `.production.json` for the production run.
- **Number:** `0021`, which is also claimed by the unmerged #273 and #262. Whichever merges first keeps it, and the others renumber.

## Result: passed locally. The run on a copy of production, and the production run, are lane T's and wait for the owner's go-ahead.

Local run, 30 Nov 2026, Postgres 18.7 (the version production and CI use):

| Check | Result |
|---|---|
| Migration `0021_club_plan_ids` | Applied in 6 ms on a database built from `0000` to `0020` and seeded with `tests/fixtures/golden/seed.sql` |
| Data guard before and after | 24 accounts checked, 0 problems; no row changed (7 memberships and 5 plans before and after) |
| `pnpm db:drift` | No schema drift: the database matches `docs/schema/production.sql` (edited by hand; 2 lines changed) |
| Schema drift suite | Passes (10 of 10) |
| `tests/club-plan-ids.test.ts` | Passes (3 of 3): Three Wolves' five plans are untouched; `tuesdayMonthly`, `adult-term` and `saturday2` are accepted and malformed ids are refused; a membership without a day is refused, and the column has no default |
| Whole web test suite | 970 passed, 0 failed |

**Still to do (lane T's queue):** the same run on a fresh Neon copy of production, with the data guard before and after. No row should change for any account.

## Rollback

Only while every plan id is still one of the five:

```sql
ALTER TABLE pricing_plans DROP CONSTRAINT pricing_plans_plan_id_check;
ALTER TABLE pricing_plans ADD CONSTRAINT pricing_plans_plan_id_check CHECK (plan_id = ANY (ARRAY['casual'::text, 'fridayMonthly'::text, 'fridayQuarterly'::text, 'wednesdayMonthly'::text, 'wednesdayQuarterly'::text]));
ALTER TABLE memberships ALTER COLUMN day SET DEFAULT 'friday';
```

Then remove the migration's row from the migrations table, if `0021` is the last one applied.
