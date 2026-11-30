# Rehearsal: Phase 5 step 12, Sign in with Apple (`0021_player_identities`)

- **Change:** one new table, `player_identities`: which Apple ID belongs to which account (Apple's id for the person, the client id, and the refresh token stored only sealed). Platform-wide like `player_sessions` (an Apple ID belongs to the account, not to a club), so no `tenant_id`; every query goes through the person's id or Apple's id for them (`apps/web/lib/apple-signin/identities.ts`). Nothing existing is altered. Check constraints refuse an unknown provider, a malformed Apple id and a token that isn't in the sealed format.
- **Command:** node scripts/db/migrate.mjs
- **Expectations:** `apps/web/scripts/data-guard/expectations/2026-11-phase5-apple-identities.json` (and `.production.json` for the production run)
- **Number:** written as `0021` (after lane J's `0020_junior_deletion`); lane T's queue gives the final number at merge.

## Result: the tests pass locally. The schema drift suite (Postgres 18), the run on a copy of production and the production run are CI's and lane T's, and wait for the owner's go-ahead.

Local run, 29 Nov 2026, Postgres 16 (this machine has no Postgres 18):

| Check | Result |
|---|---|
| Migration `0021_player_identities` | Applied on a database built from migrations `0000` to `0020` (6 ms) |
| `tests/apple-identities.test.ts` | Passes: the Apple id decides; only a verified email links; a relay address makes its own account; no email and no link is refused with no account made; one Apple ID per account; two sign-ins at once link once; a link to a deleted account is replaced; the first-time name fills an empty name only; the database refuses a plain token and an unknown provider; deleting revokes and removes only that person's link |
| `tests/player-merge-clubs.test.ts` | Passes, with the new case: a merged duplicate's Apple ID moves to the kept account unless it has one |
| App journeys APP-APPLE4 to 6 | Pass against a stand-in Apple server: a new person, a member linked by email, replay and forged tokens refused, deletion revoked with Apple |
| Schema drift suite | **Not run here**: it needs Postgres 18 (CI runs it). `docs/schema/production.sql` was extended by hand in Postgres 18's form from this run's dump (the table and its sequence; nothing else changed) |

**Still to do (lane T's queue):** the same run on a fresh Neon copy of production with the data guard before and after. The table is new and empty, so the guard should report no change for any account.

## Before the feature is used

The table alone switches nothing on: Sign in with Apple also needs the five Apple settings (`docs/SETUP-apple-signin.md`). Those are production settings and the owner's decision.

## Rollback

The table is new, and nothing writes to it until the Apple settings exist:

```sql
DROP TABLE player_identities;
DELETE FROM drizzle.__drizzle_migrations WHERE hash = (SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id DESC LIMIT 1); -- only if 0021 is the last one applied
```

With the table gone the code reports Sign in with Apple unavailable again (within a minute) and account deletion skips it.
