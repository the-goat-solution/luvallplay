# Phase 3 runbook: the steps that need you

Phase 3 (multi-tenant core, build plan §6) ships as twelve small steps. The code for each is built and tested in its pull request. This file lists what needs your decision or sign-off, and records every data-guard result. Each step says what "done" looks like.

---

## Status (23 Nov 2026)

| Step | What | State |
|---|---|---|
| 0 | Plan documents to `main` (#100, docs only) | Done: merged 23 Nov |
| 1 | Tenants schema, Three Wolves as club #1 (#101) | **Done.** Production data run passed (23 Nov, 07:36 UTC); merged and live (07:48 UTC) |
| 2 | `tenant_id` on every club-owned table (#102) | **Done.** Production data run passed (23 Nov, 08:25 UTC); live (08:28 UTC) |
| 3 | Email links → `user_id` (#103) | **Production data run done and passed** (23 Nov, 09:09 UTC). Merged 09:11 UTC |
| 4 | Settings replace constants (behind flags) | In progress. Parts 1 to 5 merged (#104, #105); **shadow reads for settings started 23 Nov, 09:50 UTC** (§4) |
| 5 | Module enforcement | Part 1 live (#106): route ownership, the proxy and admin menu checks, the owner's switch page (§5). The end-to-end journey S2 and the permission matrix rows for switching and locks are added |
| 6 | Second database driver, region routing | Built: the standard-Postgres driver, host routing (off until switched on), storage and scheduled-job interfaces (§6) |
| 7 | Money audit (minor units, VND) | Built: currency helpers, every conversion moved onto them, VND tests, two CI scans (§7) |
| 8 | Payments interface | Built: the interface, Stripe as the first provider, a shared contract suite; one-off payments and the webhook signature check use it (§8) |
| 9 | Entitlements and metering | **Done.** Production data run passed (23 Nov, 17:09 UTC); merged (#109) |
| 10 | `NOT NULL`, foreign keys, row-level security | **Done.** Production data run passed (23 Nov, 18:17 UTC); merged (#110). **Shadow reads through row-level security started 23 Nov, 19:06 UTC** |
| 11 | Reads switched to tenant-aware queries | **The shadow evidence was failing (audit C0), so the 7-day clock restarts** once the fixes are live and `0012` and `0013` have run (§13). Then 7 clean days by the tightened report **and** journey T1 on a copy of production with two clubs. Lane T, from 25 Nov |
| 12 | Old email joins dropped | A later release, after a quiet week |

**Timeline.** Step 11 can't happen sooner than 7 days after shadow reads start (they start with step 4, once steps 2 and 3 have run on production). Step 12 follows at least a week after step 11. So Phase 3 finishes about two to three weeks after step 3 reaches production, however fast the code is written.

## 0. Merge the plan documents (#100)

The updated plans (decisions L to AF, §6.2.1 to §6.9, §11, test plan §3.16 to §3.18) are on `claude/magical-carson-1c6poj`, and the Phase 3 branch is cut from it. Merge #100 first, so the Phase 3 pull requests show only code.

**Done when:** #100 is merged, and #101's diff no longer lists `docs/plans/luvallplay-*.md`.

## 1. Step 1: tenants schema (#101), one production data run

**Done (23 Nov 2026, 07:36 UTC), run by the build session at the owner's request, after CI went green on #101:**
- Restore point: `pre-phase-3-tenants` (`br-still-sound-a7oqk653`, 07:32 UTC).
- Before: 17 live accounts, 17 signed in, access checks passed.
- `0003_tenants` applied in 5.5 s.
- Diff against `2026-11-phase3-tenants.production.json`: **passed**. 17 accounts checked, 0 problems; the only changes are the five new tables.
- Drift: none. `verify.mjs`: 1 club, 22 modules on, 19 accounts and 19 club members (2 owners, 17 members), 2 `club_roles` rows and 2 platform admins unchanged, mirror drift 0.
- The live site answers (`/`, `/login`). It runs the previous app version until #101 is merged, which ignores the new tables.
- #101 merged and deployed at 07:48 UTC. After the deploy: `/` and `/login` answer, and `verify.mjs` still reports 19 accounts, 19 club members and mirror drift 0.

What follows is the record of how the run was prepared.

**What runs:** migration `0003_tenants`. Additive: five new tables (`tenants`, `tenant_modules`, `club_members`, `junior_profiles`, `guardianships`), then three inserts: Three Wolves' row, its 22 module rows, and one `club_members` row per account. No existing table, row or role changes. The site doesn't read the new tables yet.

**Already done (23 Nov), on a fresh Neon branch of production (`rehearsal-phase-3-tenants`):**
- Data guard rehearsal: **17 accounts checked, 0 problems**. The migration took 5.5 s.
- 1 club; 22 modules, all on; 19 accounts and 19 club members (2 owners, 17 members); `club_roles` and `platform_admins` unchanged; reconcile writes 0 rows.
- Schema drift: none. Access check: 17 live accounts, 17 signed in.
- Report: `docs/rehearsals/2026-11-phase3-tenants.md`.

**Second sign-off:** Kelcee (or Timba) reads the report and says OK on #101.

**Production run (T0)**, at a quiet time, not a play-day evening. Say **"run step 1 on production"** in the build thread and the session runs it, or run it yourself from an up-to-date checkout of the branch (`pnpm install` at the root, then from `apps/web`):

```bash
# 1. Restore point: Neon console → three-wolves-sydney → Branches → New branch from main, now.
#    Name: pre-phase-3-tenants

cd apps/web
export POSTGRES_URL='<production direct connection string>'      # the SYD_POSTGRES_URL_NON_POOLING value
export PRODUCTION_DATABASE_HOSTS='ep-shiny-rain-a76n3kg6.ap-southeast-2.aws.neon.tech'

# 2. Snapshot, migrate, snapshot, diff, verify
pnpm data-guard snapshot --out .data-guard/prod-before.json      # read-only
pnpm db:migrate --production                                      # 0003_tenants, one transaction (lock_timeout 3s)
pnpm data-guard snapshot --out .data-guard/prod-after.json
pnpm data-guard diff .data-guard/prod-before.json .data-guard/prod-after.json \
  --expect scripts/data-guard/expectations/2026-11-phase3-tenants.production.json
pnpm db:drift                                                     # must say: No schema drift
node --import ./tests/register.mjs scripts/tenants/verify.mjs     # must say: tenants tables are consistent
```

**Done when:** the diff passes with 0 errors, drift is empty and `verify.mjs` reports one club, 22 modules on, as many club members as accounts, and no mirror drift. Then merge #101; Vercel deploys `main`. Smoke test: `/login`, sign in → Me, Arena, `/admin` as an owner, **Admin → People → Admins** (add and remove a coach on a test account, then run `verify.mjs` again: still no drift).

**If anything fails:** stop. The migration is one transaction, so a failure leaves nothing behind. Undoing a completed run is dropping the five new tables (nothing else references them). `pre-phase-3-tenants` holds the exact state from before.

**Rollback of the app:** Vercel Instant Rollback. The previous version ignores the new tables. If it runs for a while, role changes made meanwhile aren't mirrored; `node --import ./tests/register.mjs scripts/tenants/verify.mjs --reconcile` brings `club_members` back in line.

## 2. Step 2: `tenant_id` columns (#102), one production data run

**What runs:** migration `0004_tenant_id_columns`. Additive: a nullable `tenant_id` on the 54 club-owned tables, with a constant default of Three Wolves' id. Postgres keeps the default in the catalog, so no row is rewritten, every existing row reads as Three Wolves' at once, and rows written by either app version get it. The site doesn't read the column yet.

**Done (23 Nov 2026, 08:25 UTC), run by the build session at the owner's request:**
- **The order below turned out to be wrong, and was reversed.** #102 was merged first, and its production build failed: the app's typed queries name every column in the schema, so the new version asks for `tenant_id` and can't build until the column exists. The failed build never went live; the site kept serving the previous version. The migration then ran, and `main` was redeployed.
- Restore point: `pre-phase-3-tenant-id` (`br-muddy-hall-a7w9kpe3`, 08:24 UTC).
- `0004_tenant_id_columns` applied in 1.4 s.
- Diff against `2026-11-phase3-tenant-id.production.json`: **passed**. 17 accounts checked, 0 problems.
- Drift: none. `verify.mjs`: 57 club-owned tables, 1,441 rows, every row with the club's `tenant_id`.
- Redeploy Ready at 08:28 UTC; `/` and `/login` answer.
- **Rule from now on: migrate first, then merge.** A version that adds a column to the schema can't deploy before the column exists. The previous version always works with the new column in place.

What follows is the record of how the run was prepared (its "merge first" order is the part that was wrong).

**Order as first planned: merge and deploy #102 first, then run the migration.** The rehearsal's characterisation check found that "Download my data" would show a new `tenant_id` field for members who have played in a pair. #102 fixes that query. Deployed first, nobody sees the field.

**Already done (23 Nov), on a fresh Neon branch of production (`rehearsal-phase-3-tenant-id`):**
- Data guard rehearsal: **17 accounts checked, 0 problems**. The migration took 1.5 s.
- 57 club-owned tables, 1,441 rows: every row has the club's `tenant_id`.
- Characterisation: **identical** for 17 accounts (12 views each) and 6 club views, after the export fix.
- Schema drift: none.
- Report: `docs/rehearsals/2026-11-phase3-tenant-id.md`.

**Production run (T0)**, at a quiet time. Say **"merge #102 and run step 2 on production"** and the session does both in that order, or:

```bash
# 0. Merge #102. Wait for the production deployment to be Ready.
# 1. Restore point: Neon console → three-wolves-sydney → Branches → New branch from main, now.
#    Name: pre-phase-3-tenant-id

cd apps/web
export POSTGRES_URL='<production direct connection string>'
export PRODUCTION_DATABASE_HOSTS='ep-shiny-rain-a76n3kg6.ap-southeast-2.aws.neon.tech'

pnpm data-guard snapshot --out .data-guard/prod-before.json
pnpm db:migrate --production                                      # 0004, one statement (lock_timeout 3s)
pnpm data-guard snapshot --out .data-guard/prod-after.json
pnpm data-guard diff .data-guard/prod-before.json .data-guard/prod-after.json \
  --expect scripts/data-guard/expectations/2026-11-phase3-tenant-id.production.json
pnpm db:drift                                                     # must say: No schema drift
node --import ./tests/register.mjs scripts/tenants/verify.mjs     # must say: tenants tables are consistent
```

**Done when:** the diff passes with 0 errors, drift is empty, and `verify.mjs` reports every row of every club-owned table with the club's `tenant_id`. Smoke test: sign in → Me, Arena, book or cancel a play day on a test account, `/admin`.

**If the migration fails:** it changes nothing (one transaction). A `lock timeout` means a long query was in the way; run it again.

**Rollback of the app:** Vercel Instant Rollback. The previous version ignores the column, and its writes still get the club from the default. One visible effect: the data export shows the `tenant_id` field again for members with a pair, until the fix is redeployed.

## 3. Step 3: email links → `user_id` (#103), one production data run

**What runs:** migration `0005_user_id_links`. Ten email-keyed tables gain a nullable `user_id` (foreign key to the account, `ON DELETE RESTRICT`, indexed), filled with the live account whose email matches. Two trigger functions keep the link in step for every writer. The email stays as the contact field, and the site doesn't read `user_id` yet.

**Done (23 Nov 2026, 09:09 UTC), run by the build session; approved in advance by the owner, after green CI and a clean rehearsal:**
- Restore point: `pre-phase-3-user-id-links` (`br-mute-pine-a71jdjeh`, 09:09 UTC).
- `0005_user_id_links` applied in 4.4 s.
- Diff against `2026-11-phase3-user-id-links.production.json`: **passed**. 17 accounts checked, 0 problems.
- Drift: none. `verify.mjs`: 453 rows in the ten tables, 287 linked to an account, 166 for people without one, no disagreement with the email; all triggers present.
- #103 merged at 09:11 UTC. The rehearsal branch was deleted.
- CI failed once before the run, on a test that sorted mixed-case emails without fixing the sort rules (CI's database sorts them differently). The test was fixed; nothing in the migration changed.

**Order: migrate first, then merge #103** (the rule from step 2).

**Already done (23 Nov), on a fresh Neon branch of production (`rehearsal-phase-3-user-id-links`):**
- Data guard rehearsal: **17 accounts checked, 0 problems**. The migration took 4.9 s.
- 453 rows in the ten tables: 287 linked to an account, 166 for people without one. No row where `user_id` and the email disagree.
- Characterisation: **identical** for 17 accounts and 6 club views.
- Schema drift: none (functions and triggers included).
- The first rehearsal found one member's data export listing two same-day bookings in a different order. The export now has a full sort order, and the rehearsal was repeated from a fresh copy. Report: `docs/rehearsals/2026-11-phase3-user-id-links.md`.

**Production run (T0):** approved in advance by the owner ("run step 3 on production once it's rehearsed"), on condition of green CI and a clean rehearsal.

```bash
# 1. Restore point: Neon → three-wolves-sydney → Branches → New branch from main, now.
#    Name: pre-phase-3-user-id-links

cd apps/web
export POSTGRES_URL='<production direct connection string>'
export PRODUCTION_DATABASE_HOSTS='ep-shiny-rain-a76n3kg6.ap-southeast-2.aws.neon.tech'

pnpm data-guard snapshot --out .data-guard/prod-before.json
pnpm db:migrate --production                                      # 0005 (lock_timeout 3s)
pnpm data-guard snapshot --out .data-guard/prod-after.json
pnpm data-guard diff .data-guard/prod-before.json .data-guard/prod-after.json \
  --expect scripts/data-guard/expectations/2026-11-phase3-user-id-links.production.json
pnpm db:drift                                                     # must say: No schema drift
node --import ./tests/register.mjs scripts/tenants/verify.mjs     # must say: tenants tables are consistent
# 2. Merge #103. Wait for the production deployment to be Ready.
```

**Done when:** the diff passes with 0 errors, drift is empty, `verify.mjs` reports no disagreement between `user_id` and the email, and the deploy is Ready. Smoke test: sign in → Me (membership and calendar), Stats, book and cancel a play day on a test account, then `verify.mjs` again (the new booking is linked).

**If the migration fails:** it changes nothing (one transaction).

**Rollback of the app:** Vercel Instant Rollback. The previous version ignores the column, and the triggers keep linking its writes.

## 4. Step 4: settings replace constants (no data run)

Step 4 changes no data: the settings were stored by step 1. It ships in parts.

**Part 1 (built):** `lib/club-config.ts` is the one place the app asks for the club's settings. The environment variable `CLUB_SETTINGS_SOURCE` decides which copy answers:

| Value | What answers | Use |
|---|---|---|
| `constants` (default, also when unset) | The values built into the code, as today | Until shadow reads start |
| `shadow` | The built-in values, with the stored ones read beside them and any difference logged as `[shadow] club settings …` | The 7-day shadow period |
| `database` | The stored values. A missing or malformed one falls back to the built-in value for that field, with a warning | After 7 clean days |

**Admin → Setup check → Club settings** shows the comparison at any time, whatever the source.

**Shadow reads are on (23 Nov 2026, 09:50 UTC).** `CLUB_SETTINGS_SOURCE=shadow` is set for Production (by the build session, under the owner's blanket approval), and #104's deploy picked it up. The earliest day to switch to `database` is **30 Nov**, if the logs and Admin → Setup check → Club settings show no difference. Rollback at any time is deleting the variable and redeploying.

**The record of shadow reads.** The hosting plan keeps server logs for one hour, so logs can't show seven clean days. Each result is a row in `admin_audit_log` (`action = shadow.settings`, `target` = `clean`, `differ` or `unavailable`): a difference is written when a request sees it, and the roster cron writes one result a day whether or not there is a play day (`lib/shadow-log.ts`). To read it: `node --import ./tests/register.mjs scripts/shadow-report.mjs --since <the day the clock started>` in `apps/web` with `POSTGRES_URL` set (read-only; exits 0 only when the gate is met).

**The gate for step 11, tightened on 25 Nov (audit C0):** seven days in a row on which **every** check (`settings`, `routing`, `tenant-reads`) has a `clean` row and none has a `differ` or an `unavailable` row. A day with nothing recorded isn't clean. The report before this counted a day as clean when any one check was clean and ignored `unavailable`, so it couldn't see a check that never ran.

**Parts so far:**

| Part | What reads the club's settings | Where |
|---|---|---|
| 1 | The loader and the comparison | #104, live |
| 2 | Donation limits; how far ahead a membership start is searched, and how long an unpaid checkout holds a spot | #104, live |
| 3 | The time zone literal collected into one constant (16 files), with a scan that fails on new copies | #105, merged |
| 4 | Play-day capacity: courts → players, general capacity, the mini-game field, including the booking guard's SQL, which had its own typed copy of the table | #105, merged |
| 5 | The remaining server-side capacity uses: the casual-play courts change, the spots API's fallback, the admin play-days page | #105, merged |
| 6 | The durable record of shadow reads (audit-log rows, a daily result from the roster cron, a report script) | Built |
| 7 | The booking clock (time zone, booking window, cut-off hour): the date helpers take it; the booking rule and the Me page pass the club's | Built |
| 8 | Membership cycle lengths in the renewal SQL, the Stripe sync and the free month | Built |
| 9 | Client components read the club's public settings from a provider (capacity, mini-game cap, the booking clock) | Live (#107) |
| 10 | The club's clock passed at every call of the date helpers. The last 11 plain helpers now get it from their callers; the test's list of exceptions is empty | Merged (#112, #113) |
| 12 | The shop's end-of-day helper works in any time zone (it used to try New Zealand's two UTC offsets) | Merged (#113) |
| 13 | The club's terms typed into app code (emails, admin screens, the analyzer's and the home page's copy tables): 44 lines in 16 files now read the settings. The rank titles "Alpha Wolf" and "Silver Wolf" ("Sói Đầu Đàn", "Sói Bạc") are club terms too. Migration `0009_terms_seats` adds them to Three Wolves' row | **Done.** Production data run passed (23 Nov, 21:14 UTC): 18 accounts, 0 problems, no drift; restore point `rehearsal-phase-3`, reset just before. Merged (#113) |
| 11 | The club's own terms leave the shared dictionaries: "Wolf Points", "Wolf Vision" and the Vietnamese "Điểm Sói" are placeholders, filled per language from the club's settings. Migration `0008_terms_localized` adds the Vietnamese name to Three Wolves' row | **Done.** Production data run passed (23 Nov, 20:23 UTC): 17 accounts, 0 problems, no drift. The restore point was `rehearsal-phase-3`, reset to a fresh copy of production just before, because the Neon branch limit left no room for a new one. Merged (#112) |

**Still to build in step 4:** the time zone, booking window and cut-off read from the settings at run time (server and client); membership days and cycle lengths; the "Wolf" terms in the translated strings; capacity in the admin pages and client components; and the crons, emails, webhooks and API becoming club-scoped.

**A wording change you should know about.** Two Vietnamese sentences said "Wolf Points" where the rest of the Vietnamese text says "Điểm Sói" (the home page's leaderboard teaser and the Arena's line about ranks). They now say "Điểm Sói" like the rest. Every other string renders exactly as before; the snapshot test covers all of them.

**More wording changes in Vietnamese (round two).** The Arena's line about ranks and the home page's feature list said "Alpha Wolf" and "Silver Wolf" in Vietnamese sentences, while the rank badges say "Sói Đầu Đàn" and "Sói Bạc". They now use the Vietnamese titles throughout. In English, one admin sentence changed from "the next three are Silver Wolves" to "each of the next three is a Silver Wolf", so the title is never pluralised by code.

**Still built in, on purpose:** the club's name ("Three Wolves") in emails and page titles, the 🐺 in a few labels, and route names such as `/profile/wolf-vision`. They move with the brand work in Phase 6. A test now fails on any typed "Wolf Points", "Wolf Vision", "Alpha Wolf", "Silver Wolf" or their Vietnamese forms outside `lib/constants.ts`.

## 5. Step 5: module enforcement (no data run)

Step 5 changes no data: step 1 stored a row per module for Three Wolves, all on. With every module on, nothing is stopped, so behaviour is as today.

**Part 1 (#106):**
- `packages/modules/src/routes.ts` says who owns every page and API route: a module, the core, the account or the platform. A test reads the app's real route list and fails on a route without an owner.
- The request proxy answers 404 for a path whose module is off for the club. That covers the module's admin pages, app and site pages, API routes and cron routes in one place. The admin menu hides the same pages.
- **Admin → Settings → Modules** (linked from Pricing & settings): the list, and a switch for owners and platform admins. The registry's rules apply: the core never switches, a needed module comes first, a module others depend on stays, and a platform lock holds for owners. Every change is in the audit log.
- Switching off never deletes: the module's data stays and is back when it's switched on.
- If the club's modules can't be read, every module counts as on, and it is logged. `MODULE_ENFORCEMENT=off` is the escape hatch.

**Tests (journey S2 for every module):** for each of the 16 optional modules, at route level (off stops exactly its own routes) and against a real database (off, on again, data kept).

**Still to build in step 5:** the parts of a module that live inside another module's page (for example the membership card on Me, the Arena tab, site sections, payments-to-check), the emails each module sends, a confirmation when a module has live activity, and the platform console's lock and availability controls.

**Part 2 (after step 10):**

| What follows the switches now | How |
|---|---|
| Home page sections: gallery, leaderboard teaser, membership, donate | Rendered only when the module is on |
| Navigation and footer links to those sections | Hidden with the section |
| Profile tabs (Arena, Vision) and the menu's leaderboard link | Filtered by the route table |
| Me page: membership card or Join panel, shop | Hidden with the module; the data is kept |
| Cached pages | Refreshed when a module is switched |
| **The platform's lock** | Luvallplay staff can lock a module on or off for the club, with a reason the owners see, and unlock it (Admin → Settings → Modules). Locking puts the module in that state by the same rules as any switch; an owner can't undo it |

**Payments to check.** With that module off, the shop no longer offers "reserve now, pay cash at pickup" (the page hides it and the API refuses it). **Decision: what is already waiting can still be finished.** A reservation made before the switch can still be marked as paid, and the Members page keeps showing whether a bank transfer has been matched; otherwise switching the module off would strand money.

**Per-module emails. Decision: nothing more to switch.** A module that is off can't start the flows that send its emails, and its reminder cron answers 404. An email about a payment that was already taken (a webhook arriving after the switch) is still sent, for the same reason as above.

## 6. Step 6: second database driver and region routing (no data run)

Nothing here changes data, and nothing changes behaviour until a setting is switched.

| Piece | What it is | Setting | Default |
|---|---|---|---|
| Second driver | `lib/database-pg.ts`: standard Postgres over TCP, behind the same client as the Neon driver. The golden master runs every repository function on the old client, the Neon driver and this one, and requires identical results and identical rows afterwards | `DATABASE_DRIVER` = `neon` or `postgres` | `neon`. An unknown value stops the app at its first query |
| Host routing | Host → club → region (`@luvallplay/core/host-routing`, `lib/tenant-routing.ts`), checked in the request proxy for every page and API request | `TENANT_ROUTING` = `off`, `shadow` or `enforce`; `REGION` (default `syd`); `PLATFORM_DOMAINS`; `EDGE_CONFIG` | `off`. An unknown value counts as `enforce` |
| Storage | `lib/storage.ts`: one interface for public files; Vercel Blob is the first provider. Admin image uploads, profile pictures and their deletes go through it | `STORAGE_DRIVER` | `vercel-blob`. An unknown value throws |
| Scheduled jobs | `lib/cron.ts` is the list; `vercel.json` must match it (a test); `scripts/cron/k8s.mjs` prints Kubernetes CronJobs for a region not on Vercel. Every job checks the scheduler's secret the same way | `CRON_SECRET` | With no secret, nothing is authorised in production |

**How routing fails closed** (in `enforce`): an unregistered host gets 404; a club that lives in another region gets 421; a club whose row names a region the code doesn't know gets 404; if neither Edge Config nor the database can answer, 503. Until reads are tenant-aware (step 11) a deployment holds one club's data, so a host for a different club in the same region gets 404 too.

**The lookup:** Edge Config when `EDGE_CONFIG` is set (one small read per host, kept for a minute), then the `tenants` table. Edge Config is only a copy: a host missing from it is still found in the database. `scripts/tenants/hosts.mjs` prints the items for the copy, and with `--check` compares the copy with the database.

**Turning routing on, when you want it** (not needed while there is one club):

1. Set `REGION=syd` and `TENANT_ROUTING=shadow` for Production and redeploy. Requests are served as before; a host that would be refused is written to the shadow record (`shadow.routing`), and the daily heartbeat checks the club's own hosts through the same lookup.
2. After a week with no `differ` row for routing (`scripts/shadow-report.mjs`), set `TENANT_ROUTING=enforce`.
3. Rollback at any time: delete `TENANT_ROUTING` and redeploy.

**Finding, handled:** the site is served on `www.threewolvesbadminton.org` while the club's row holds `threewolvesbadminton.org`. Hosts are normalised before lookup (lower case, no port, no leading `www.`), so both resolve.

**Finding:** two scheduled jobs (the roster email and the membership reminders) ran without checking the scheduler's secret when `CRON_SECRET` wasn't set; the other three refused. All five now use one check, which refuses in production when no secret is set. `CRON_SECRET` must be set in Production (the three jobs that already required it are working, so it is).

**Finding in the tests, fixed:** the golden master's stand-in for "work after the response" started that work at once, so a history backfill could rewrite rows while the function under test was still reading them, and which side won depended on the driver's speed. The stand-in now runs the work after the function returns, as production does.

**Still provider-specific** (listed in `lib/storage.ts`, enforced by a test): browser-direct photo uploads and finance receipts use Vercel Blob's own protocol. They move with the S3-compatible provider for the Hanoi region.

## 7. Step 7: money audit (no data run)

**What was audited.** Every multiply or divide by 100 in the app and every typed currency code.

| Found | Count | Now |
|---|---|---|
| Money converted by hand (`cents / 100`, `Math.round(amount * 100)`, `toFixed(2)` with a typed `$`) | 41 lines | `toMinor`, `fromMinor`, `roundToMinor`, `minorToDecimal`, `formatMoney` in `@luvallplay/core/money`, with the currency as a parameter |
| `currency: "nzd"` typed into payment calls | 12 lines (payment calls, a balance filter, two defaults) | The club's currency |
| Percentages, progress bars, rounding of measurements | 25 lines in 16 files | Left alone, and listed in the scan with what each number is |

**How VND is handled.** A currency's decimal places come from one table (NZD 2, AUD 2, VND 0). 50,000 dong is stored as `50000` and shown as `50.000 ₫`; it is never divided by 100, and `50000.5` is refused as an amount. A currency that isn't in the table throws; it is never guessed.

**Two scans run in CI** (`tests/money-scan.test.ts`): a new `/ 100` or `* 100` outside the money helpers fails unless its file is listed with what the number is, and a typed currency code fails outside four listed files.

**Unchanged for Three Wolves.** A test compares the new formatting with the old expression for a range of amounts, and the ledger's parsing and formatting with their old results.

**Decisions.**
- The `*_cents` columns keep their names. They hold minor units; for VND a "cents" column holds whole dong. Renaming them (12 columns) is a contract step for a later release.
- A row's currency is its club's currency (`tenants.currency`); rows don't carry their own. A club has one currency.
- Until reads are tenant-aware (step 11), conversions that don't have the club's settings to hand use the built-in `CLUB_CURRENCY`, which a test keeps equal to the built-in `currency` setting. Property names such as `priceNzd` stay for now.

## 8. Step 8: payments interface (no data run)

| Piece | Where |
|---|---|
| The interface: create a payment, read it, refund, verify a webhook, list what succeeded (reconcile), payout status; and the provider's **capabilities** | `@luvallplay/core/payments` |
| Stripe, the first provider | `lib/payments/stripe-provider.ts` |
| A test provider that keeps real state and signs its webhooks; it also plays "a QR provider with no cards, recurring charges, refunds or webhooks" | `lib/payments/fake-provider.ts` |
| The provider this deployment uses | `PAYMENTS_PROVIDER` (default `stripe`; an unknown value throws) |

**The shared contract suite** (`tests/payments.test.ts`) runs on every provider: create, idempotency, refused amounts and currencies, full and partial refunds, never more than was paid, webhook signatures (real, altered, missing, forged), **events replayed twice and out of order**, reconcile, payout status, capability flags. Stripe runs it against a stand-in for its API with Stripe's own webhook signing.

**Events twice and out of order.** `applyPaymentEvent` folds events into a payment's state so the result is the same in any order and with any repeats: a seen event changes nothing, a status only moves forward, a refunded total only grows and never passes the amount. A test runs every ordering of four events, each delivered twice.

**What uses the interface now:** casual-play payments, one-off donations, shop orders, and the webhook's signature check. A test proves the request sent to Stripe is exactly what those routes sent before.

**Still on Stripe's own API** (16 files, pinned by a test so the list only shrinks): subscriptions and their self-service changes, offline (cash and bank) invoices, the Vision pass checkout page, the ledger sync and the webhook's handlers. They move as their modules are touched; the recurring ones need the interface's subscription operations, which arrive with the first provider that lacks them (Vietnam).

## 9. Step 9: plans, entitlements and usage (one production data run)

**The change (migration `0006_entitlements`, additive only):**

| Table | What it holds | After the migration |
|---|---|---|
| `plans` (platform) | What a plan includes (tiers), for which country and sport, and its price in minor units and a currency | One row: `nz-badminton-free`, New Zealand badminton, free for good |
| `club_plans` | Which plan a club is on and since when; one current row per club | One row: Three Wolves on `nz-badminton-free` |
| `usage_counters` | One number per club, metric and calendar month | Empty; fills as the club uses the app |

**In the app:**
- `can(db, "module")` or `can(db, "module.feature")` answers whether the club's plan includes a module's tier (`lib/entitlements.ts`, rules in `@luvallplay/core/entitlements`).
- **`BILLING_ENABLED` is off** (unset). With billing off, `can()` allows every real module without reading the plan. With it on, the free tier is allowed even with no plan, a late payment doesn't switch anything off, and a plan that can't be read allows the feature and logs an error.
- **Usage is counted per club from now on:** emails sent, sign-in texts sent, bytes uploaded to file storage, online payments started. A count that can't be written is dropped; it never fails the email, text, upload or payment.
- **Fair-use limits report, they never block** (§11.2). The plan's `limits` are empty until the cost model sets them (§11.3 gate 4), so no limit applies today.

**Rehearsal (23 Nov), on `rehearsal-phase-3`, reset to a fresh copy of production:** data guard 17 accounts, 0 problems; migration 3.5 s; characterisation identical before and after; no drift; verify consistent. Report: `docs/rehearsals/2026-11-phase3-entitlements.md`.

**Production run (T0):** approved in advance by the owner, on condition of green CI and a clean rehearsal. Migrate first, then merge.

```bash
# 1. Restore point: a Neon branch from main, now. Name: pre-phase-3-entitlements
cd apps/web
export POSTGRES_URL='<production direct connection string>'
export PRODUCTION_DATABASE_HOSTS='ep-shiny-rain-a76n3kg6.ap-southeast-2.aws.neon.tech'
pnpm data-guard snapshot --out .data-guard/prod-before.json
pnpm db:migrate --production                                      # 0006 (lock_timeout 3s)
pnpm data-guard snapshot --out .data-guard/prod-after.json
pnpm data-guard diff .data-guard/prod-before.json .data-guard/prod-after.json \
  --expect scripts/data-guard/expectations/2026-11-phase3-entitlements.production.json
pnpm db:drift                                                     # must say: No schema drift
node --import ./tests/register.mjs scripts/tenants/verify.mjs     # must say: tenants tables are consistent
# 2. Merge the step 9 pull request. Wait for the production deployment to be Ready.
```

**Production run, done 23 Nov 2026, 17:09 UTC** (by the build session, approved in advance, after green CI and a clean rehearsal): restore point `pre-phase-3-entitlements`; the migration took 3.5 s; the data guard diff passed with 17 accounts and 0 problems; no drift; verify consistent; Three Wolves is on `nz-badminton-free`. #109 merged afterwards.

**Rollback:** `DROP TABLE usage_counters, club_plans, plans;` and remove the migration's row, or restore `pre-phase-3-entitlements`. Nothing else points at these tables.

**Not in this step:** the platform admin's usage dashboard with alerts, and the limits themselves. Both wait for the cost model (§11.3 gate 4).

## 10. Step 10: required club id, foreign keys, row-level security (one production data run)

**The change (migration `0007_tenant_rls`). No row changes; what changes is what the database accepts.**

| Part | What |
|---|---|
| Required | `tenant_id` is `NOT NULL` with a foreign key to `tenants` (`ON DELETE RESTRICT`) on every club-owned table (59). The `DEFAULT 1` stays until step 11, because the running app still writes without naming the club |
| The app's role | `luvallplay_app`: not the owner, no `BYPASSRLS`, no login. A connection switches to it with `SET LOCAL ROLE` |
| Row-level security | Enabled and **forced** on all 59 club-owned tables, one policy each: a row is visible and writable only when its `tenant_id` is the club named in the transaction setting `app.tenant_id` |
| Fails closed | With no club named, the app's role sees no rows and can write none. A value that isn't a number is an error |
| Accounts stay global | The trigger that links a new account to the person's earlier rows runs as its owner, so it links rows in every club |

**The live app is not affected by the migration.** It connects as the database owner, which has `BYPASSRLS` (checked on the copy of production). `TENANT_SCOPE` decides when the app starts using the role:

| `TENANT_SCOPE` | What happens | When |
|---|---|---|
| unset or `off` | As today: the owner's connection | Until shadow reads start |
| `shadow` | As today, **and** one read in ten is run a second time as the app's role for the club, in a read-only transaction; a read that answers differently is written to the shadow record (`shadow.tenant-reads`). The daily heartbeat also checks every club-owned table | The 7-day shadow period |
| `enforce` | Every statement runs as the app's role for the club. **This is step 11** | After 7 clean days |

An unknown value counts as `enforce`.

**Evidence that `enforce` gives the same answers:**
- The golden master runs every repository function a fourth time, as the app's role through row-level security, and requires identical results and identical rows afterwards.
- On the rehearsal copy of production, every account's views (17 accounts, 12 views each, and 6 club views) are identical through row-level security.
- **Finding, fixed:** three list queries had no tie-breaker in their `ORDER BY` (message threads and the ledger's known people), so their order depended on the query plan. They have one now.

**The tenant-isolation suite** (`tests/tenant-isolation.test.ts`) is generated from the table list: for every club-owned table it proves a second, synthetic club can't read, change, delete or take the first club's rows, that nothing is visible with no club named, and that the role can't alter tables or policies. A new table is covered as soon as it is classified.

**Plan change: natural keys keep their shape until step 11.** Many tables have keys that assume one club (a play day's date, a setting's name). Widening them to include `tenant_id` changes every `ON CONFLICT` that names them, so it goes with step 11, where those queries change anyway. Until then the keys are stricter than they need to be, which can't leak anything; it only means a second club couldn't share, say, a play-day date. There is no second club in production.

**Rehearsal (23 Nov), on `rehearsal-phase-3`, reset to a fresh copy of production:** data guard 17 accounts, 0 problems; migration 2.1 s; no drift; verify consistent. Report: `docs/rehearsals/2026-11-phase3-tenant-rls.md`.

**Production run (T0):** approved in advance by the owner, on condition of green CI and a clean rehearsal. Migrate first, then merge.

```bash
# 1. Restore point: a Neon branch from main, now. Name: pre-phase-3-tenant-rls
cd apps/web
export POSTGRES_URL='<production direct connection string>'
export PRODUCTION_DATABASE_HOSTS='ep-shiny-rain-a76n3kg6.ap-southeast-2.aws.neon.tech'
pnpm data-guard snapshot --out .data-guard/prod-before.json
pnpm db:migrate --production                                      # 0007 (lock_timeout 3s)
pnpm data-guard snapshot --out .data-guard/prod-after.json
pnpm data-guard diff .data-guard/prod-before.json .data-guard/prod-after.json \
  --expect scripts/data-guard/expectations/2026-11-phase3-tenant-rls.production.json
pnpm db:drift                                                     # must say: No schema drift
node --import ./tests/register.mjs scripts/tenants/verify.mjs     # must say: tenants tables are consistent
# 2. Merge the step 10 pull request. Wait for the production deployment to be Ready.
# 3. Set TENANT_SCOPE=shadow for Production and redeploy: the 7-day shadow period for step 11 starts.
```

**Production run, done 23 Nov 2026, 18:17 UTC** (by the build session, approved in advance, after green CI and a clean rehearsal): restore point `pre-phase-3-tenant-rls`; the migration took 2.2 s; the data guard diff passed with 17 accounts and 0 problems; no drift; verify consistent, including row-level security on all 59 tables. The live site answered normally before and after. #110 merged afterwards.

**Shadow settings, set for Production on 23 Nov (19:05 UTC) and deployed:** `TENANT_SCOPE=shadow`, `TENANT_ROUTING=shadow`, `REGION=syd`. `CLUB_SETTINGS_SOURCE=shadow` was already set. The first daily heartbeat row is written by the roster cron at 03:00 UTC.

**Rollback:** in the rehearsal report. The quick one is deleting `TENANT_SCOPE` and redeploying: the app is back on the owner's connection and the policies don't apply to it.

## 11. Step 11: the switch (after 7 clean days)

1. `node --import ./tests/register.mjs scripts/shadow-report.mjs --since <clock start>` on production says `The gate needs 7: MET`: seven days in a row with `settings`, `routing` and `tenant-reads` all clean, and no `differ` or `unavailable` row (§4). **And** journey T1 (every route, two clubs, `enforce`) passes against a copy of production: with one club in the database, comparing the owner with the app's role can't show a query that forgot its club condition (audit C0b).
2. Set `CLUB_SETTINGS_SOURCE=database` and `TENANT_SCOPE=enforce` for Production, one at a time, a day apart, redeploying each time. Watch the error log for an hour after each.
3. Rollback for either: set it back to `shadow` and redeploy.

### 11.1 Preparation, built ahead of the switch

| Item | State |
|---|---|
| **Route-level isolation suite** | Built. End-to-end journey T1 starts a second, synthetic club on its own server with `TENANT_SCOPE=enforce` and requests every route (119, generated from the `app` directory, so a new route is covered when it is added) as a platform admin and as nobody. None of the first club's data may come back, no route may fail, and the first club's admin is refused on the second club's admin pages |
| **Finding 1, fixed** | The admin Players page listed every account on the platform, because accounts are global. It now lists the club's members |
| **Finding 2, fixed by migration `0010`** | Under `enforce`, a row written for a second club was refused: `tenant_id` defaulted to 1. The default now follows the club the transaction is scoped to (`COALESCE(app_tenant_id(), 1)`); for the owner's connection, as the app runs today, it is still 1 |
| **Keys per club (expand)** | Migration `0010` adds a second unique index starting with `tenant_id` beside 20 natural keys (a play day's date, a setting's name, one role per person, one pending invite per email, and so on). The app's upserts now name the per-club keys |
| **Keys per club (contract)** | Migration `0011`: the old keys are dropped and the per-club keys take their names (5 unique indexes, 2 unique constraints, 13 primary keys), so the names the app checks are unchanged. The foreign keys from `bookings` and `session_alert_state` to a play day carry the club: a booking can only point at its own club's day. A second club can now have its own play days, settings and roles. **The app version before #114 can't run on this schema**; rolling back past #114 needs `0011` rolled back first |
| **A login for the app's role** | The code is built and tested (`APP_DATABASE_URL`). The login itself is not created: it needs a password, so it is yours; see 11.2 |

**Not changed:** `platform_admins`, `player_settings` and accounts are platform tables and keep their keys. The old preview copies of the Arena tables (`pv_…`) have no club column and keep theirs.

**Rehearsal of `0010` (23 Nov), on `rehearsal-phase-3`, reset to a fresh copy of production:** data guard 18 accounts, 0 problems; 6.0 s; the version live today works on the migrated copy; the new version gives identical views, also through row-level security; no drift; verify consistent. Report: `docs/rehearsals/2026-11-phase3-tenant-keys.md`.

**Production run of `0010`, done 23 Nov 2026, 22:40 UTC** (by the build session, approved in advance, after green CI and a clean rehearsal): the restore point was `rehearsal-phase-3`, reset to a fresh copy of production just before; the migration took 6.0 s; data guard 18 accounts, 0 problems; no drift; verify consistent. #114 merged afterwards.

**How it was run:** the same commands as §10, with `--expect scripts/data-guard/expectations/2026-11-phase3-tenant-keys.production.json`. **Migrate first, then merge:** the new version's upserts name the new keys, and the rehearsal showed the calendar failing when the order is reversed.

**Rehearsal of `0011` (23 Nov UTC), on `rehearsal-phase-3`, reset to a fresh copy of production:** data guard 18 accounts, 0 problems; 7.7 s; views identical, also through row-level security; no drift; verify consistent. Report: `docs/rehearsals/2026-11-phase3-tenant-keys-contract.md`.

**Production run of `0011`, done 23 Nov 2026, 23:24 UTC** (by the build session, at the owner's request, after green CI and a clean rehearsal): restore point `pre-phase-3-tenant-keys-contract`; the migration took 7.7 s; data guard 18 accounts, 0 problems; no drift; verify consistent. #115 merged afterwards.

### 11.2 A login for the app's role (for you, after `enforce` has been quiet for a week)

Today the app connects as the database owner and steps down to `luvallplay_app` in each transaction. That is enough for isolation as long as the code always steps down. A separate login removes the "as long as": a connection that can't be the owner, and that has no rights at all until it steps down.

**The code for it is built.** When `APP_DATABASE_URL` is set, the app connects with it and nothing else:

| | |
|---|---|
| `APP_DATABASE_URL` | The app's own login. Not set today, so nothing changes until you set it |
| `POSTGRES_URL` (through `DATABASE_URL_VAR`) | Stays the owner's connection string. With `APP_DATABASE_URL` set, the running app never uses it; migrations and the operator scripts (data guard, verify, shadow report) still do |
| `TENANT_SCOPE` | Ignored once the login is set: every statement is scoped, whatever it says. The login can't read as the owner, so there is no `off` or `shadow` to fall back to |
| Previews | The preview guard covers the new variable: a preview whose login points at production has its database switched off |

**Creating the login is yours**, because it needs a password, and passwords don't go in the repository or through this session.

1. In the Neon SQL editor, on a branch of production first, run what this prints, with a generated password in place of `<generated>`:
   ```bash
   node --import ./tests/register.mjs scripts/tenants/app-login.mjs --sql
   ```
   Create it with SQL, not in the Neon console: roles made in the console are given owner-like rights. The role is `NOINHERIT` and the app's role is granted `WITH INHERIT FALSE`, so the login can do nothing but step down.
2. Check it, with the login's connection string (the pooled host works):
   ```bash
   APP_DATABASE_URL='<the login's connection string>' node --import ./tests/register.mjs scripts/tenants/app-login.mjs
   ```
   It must say `the login is safe to give to the app`. It refuses a login that is a superuser, can bypass row-level security, owns tables, can create tables, reads anything without stepping down, or sees another club's rows.
3. Repeat 1 and 2 on the main branch. Roles are per branch on Neon, so the one made on the test branch doesn't exist in production.
4. Add `APP_DATABASE_URL` to Vercel for **Production only** (sensitive), and redeploy. Watch the error log for an hour.
5. Rollback: delete `APP_DATABASE_URL` and redeploy. The app is back on the owner's connection with `TENANT_SCOPE` as it was.

**Evidence (24 Nov):**
- All 24 end-to-end journeys pass with the app on such a login (a run with the main server on it), and the two-club sweep of every route now always runs the second club's server on it.
- On the rehearsal copy of production, a login made this way passed the check through Neon's pooled host, and every account's views through it (18 accounts, 12 views each, 6 club views) are identical to the owner's.
- A unit test makes the login as written above and proves it reads nothing by itself, can't become the owner and can't create tables; and that a login made like the owner is refused by the check.

**One thing to know before `enforce`:** a scoped statement is a small transaction of its own (begin, step down, name the club, the statement, commit). Inside the same region that is a few milliseconds; it was slow only from the build session's sandbox. If the switch shows slower pages, the setup can be sent as one message instead of three; not done yet because nothing has shown the need.

**Before step 9's tables are relied on for add-ons** (a note from the planning session, decision AK): the Xero accounting sync will be a paid add-on that any club can hold, including one on the free plan. Today `club_plans` allows one current row per club. Add-ons need either a `kind` on `plans` (`base` or `addon`) with the one-current-row rule applied to base plans only, or a separate table. Nothing is built for this yet, and nothing built so far blocks it.

## 12. Housekeeping that needs you

- **Rehearsal branch.** One reusable branch, `rehearsal-phase-3`, is kept for the rest of the phase and reset to a fresh copy of production before each rehearsal, so its host needs approving only once. It holds real data: delete it when Phase 3 is done.
- **Branch limit: reached.** The Neon free plan allows 10 branches per project, and there are 10: main, the reusable `rehearsal-phase-3`, and eight restore points (`pre-phase-1`, `pre-phase-2-data`, `pre-phase-2-data-run`, `pre-phase-3-tenants`, `pre-phase-3-tenant-id`, `pre-phase-3-user-id-links`, `pre-phase-3-entitlements`, `pre-phase-3-tenant-rls`). Before the next data step (step 11's key changes), delete the oldest restore points you no longer need; the Phase 1 and Phase 2 ones are the candidates. I haven't deleted any: they are your backups.
- **Point-in-time restore covers 6 hours, not 7 days.** The project's history retention is 21,600 seconds (the free plan's limit). Test plan §4.4 asks for a window that covers the next 7 days. Until the plan changes, the named `pre-<step>` branch is the restore point for each step, and it's kept until the step's watch period ends.
- **Each new Neon branch has a new host**, and the build session's network only allows named hosts. Expect one approval card per rehearsal (two hosts: direct and pooled).
- **One branch, one step at a time.** The build session pushes only to `claude/luvallplay-phase-3`, so each step's pull request opens after the previous one is merged.
- **Previews build again.** The nine stale `preview/claude/*` branches in the old US Neon project were deleted on 23 Nov. That project fills up again after about nine more previews; option A in the Phase 2 runbook §1 stops it recurring.

## 13. Lane T: the shadow clock and the data-step calendar (from 25 Nov 2026)

Lane T (build plan §9.2) owns steps 11 and 12 and keeps the migration queue. This section is the dated record; the item-by-item log is in build plan §6.10.

### 13.1 The shadow clock

| Event | When (UTC) | Note |
|---|---|---|
| Shadow reads for settings started | 23 Nov 2026, 09:50 | §4 |
| Shadow reads through row-level security started | 23 Nov 2026, 19:06 | §10 |
| **Evidence found failing** (audit C0) | 25 Nov 2026 | `settings` differs daily (three club words only migration `0013` stores); the row-level-security heartbeat is `unavailable` while `0012`'s tables are missing; the report couldn't see it. **None of the days so far count** |
| `0012` and `0013` run on production | 26 Nov 2026, 00:44 and 00:47 | §13.2. From the next heartbeat (03:00 UTC) the stored settings match the built-in ones and the junior tables exist |
| #159 live, and the old Vercel address known to routing | 26 Nov 2026, 07:49 | Production deployed `main` with `DEPLOYMENT_HOSTS` set. 26 Nov itself doesn't count: it has 10 routing differences (requests to `three-wolves-badminton.vercel.app`, from the moment the repository went public) and 2 settings differences from before `0013` ran. The last difference of any kind was at 05:34 UTC |
| **Clock restarted: day 1 is 27 Nov 2026** | 27 Nov 2026, 03:00 | The 03:00 UTC heartbeat recorded `settings`, `routing` and `tenant-reads` (69 tables) all clean, with no `differ` or `unavailable` row since 26 Nov 05:34. Read at 03:41 UTC with `shadow-report.mjs --since 2026-11-27`: 1 clean day. **A day only counts once it has ended clean**, so the earliest the gate can be met is after the heartbeat of **3 Dec 2026** (seven days, 27 Nov to 3 Dec). Any `differ` or `unavailable` row on any of those days restarts the count |

To read the gate once it has restarted: `node --import ./tests/register.mjs scripts/shadow-report.mjs --since <day 1>` (§4).

### 13.2 Data-step calendar (one production step at a time)

| Step | Migration | Booked by | State |
|---|---|---|---|
| 1 | `0012_junior_activity` (additive: two empty tables) | Lane T (written by Phase 3b; lane J waits on it) | Approved by the owner 25 Nov. **Rehearsed again 25 Nov, alone with `--to 0012`, on a fresh copy of production: 19 accounts, 0 problems, 3.3 s, views identical, no drift, verify consistent** (`docs/rehearsals/2026-11-phase3b-junior-activity.md`). **Done on production 26 Nov 2026, 00:44 UTC** (run by lane T's session, confirmed by the owner in its thread, from #152's branch with `--to 0012`): restore point `pre-phase-3b-junior-activity` (`br-aged-night-a7t3h7hc`, 00:43 UTC); the migration took 3.3 s; data guard 19 accounts, 0 problems, only the two new tables added; no drift; verify consistent (61 club-owned tables, row-level security 0 problems); `/` and `/login` answer. `0013` stayed pending |
| 2 | `0013_terms_players` (one row: three keys added to Three Wolves' terms) | Lane T (written by Phase 4) | Approved 25 Nov. **Rehearsed 25 Nov, alone with `--to 0013`, on the same copy after `0012`: 19 accounts, 0 problems, 1.4 s, views identical, no drift, verify consistent** (`docs/rehearsals/2026-11-phase4-terms-players.md`). **Done on production 26 Nov 2026, 00:47 UTC** (same session, `--to 0013`): restore point `pre-phase-4-terms-players` (`br-morning-dust-a76pmx2p`, 00:46 UTC); the migration took 1.4 s; data guard 19 accounts, 0 problems, only `tenants.terms` and `tenants.updated_at` changed; no drift; verify consistent; the row holds Wolf, Wolves, Pack and Sói, Sói, Bầy; `/` and `/login` answer |
| 3 | `0014_rate_limits_stripe_events` (additive: two empty platform tables) | Lane H (#183) | Rehearsed 26 Nov on a fresh copy of production: 19 accounts, 0 problems, 2.4 s, views identical with the new code and with the live version, no drift. **Done on production 26 Nov 2026, 06:58 UTC** (owner's go-ahead in lane T's thread): restore point `pre-0014-rate-limits-stripe-events`; 2.3 s; data guard 19 accounts, 0 problems; no drift; verify consistent; `/` and `/login` answer |
| 4 | `0015_junior_details` (additive, on tables empty in production; `guardianships` becomes club-owned) | Lane J (#178) | Rehearsed 26 Nov as `0014`, then again as `0015` on a fresh copy that had `0014`: 19 accounts, 0 problems, 4.8 s, views identical, verify consistent. **Done on production 26 Nov 2026, 07:11 UTC**: restore point `pre-0015-junior-details`; 4.8 s; data guard 19 accounts, 0 problems; verify consistent, row-level security on 62 club-owned tables; `/` and `/login` answer. The drift check from #178's branch showed only `0014`'s two tables, which that branch predates |
| 5 | `0016_junior_care` (additive: two empty club-owned tables, `junior_emergency_contacts` and `junior_medical_notes`) | Lane J (#217) | Rehearsed 26 Nov on a fresh copy of production: 19 accounts, 0 problems, 2.9 s, views identical with the new code and with `main`'s, no drift. **Done on production 26 Nov 2026, 17:30 UTC** (owner's go-ahead in lane T's thread): restore point `pre-0016-junior-care`; 2.8 s; data guard 19 accounts, 0 problems; no drift; verify consistent; `/` and `/login` answer. **#217 was merged before the run, against the migrate-first rule**; nothing was deployed in between that read the tables. Migration pull requests are now held until their run is reported |
| 6 | `0017_club_forms` (additive: two empty club-owned tables, `club_forms` and `form_signatures`; the app's role can't delete a form or edit a signature) | Lane J (#222) | Rehearsed 26 Nov on the same copy after `0016`: 19 accounts, 0 problems, 2.7 s, views identical, no drift. **Done on production 26 Nov 2026, 17:33 UTC**: restore point `pre-0017-club-forms`; 2.7 s; data guard 19 accounts, 0 problems; no drift; verify consistent, row-level security on 66 club-owned tables; `/` and `/login` answer |
| 7 | `0018_push_devices` (additive: two empty platform tables, `push_devices` and `push_prefs`) | Lane N (#223) | Rehearsed 26 Nov on a fresh copy of production: 19 accounts, 0 problems, 2.4 s, views identical, no drift. **Done on production 26 Nov 2026, 18:04 UTC** (owner's go-ahead in lane T's thread): restore point `pre-0018-push-devices`; 2.3 s; data guard 19 accounts, 0 problems; no drift; verify consistent; `/` and `/login` answer |
| 8 | `0019_junior_safety_checks` (additive: one empty club-owned table) | Lane J (#224) | Rehearsed 26 Nov on the same copy after `0018`: 19 accounts, 0 problems, 2.5 s, views identical. **Done on production 26 Nov 2026, 18:07 UTC**: restore point `pre-0019-junior-safety-checks`; 2.5 s; data guard 19 accounts, 0 problems; verify consistent, row-level security on 67 club-owned tables; `/` and `/login` answer. The drift check from #224's branch showed only `0018`'s two tables, which that branch predates |
| 9 | `0020_junior_deletion` (additive: two empty club-owned tables, `junior_deletion_requests` and `junior_payment_records`) | Lane J (#239) | Rehearsed 26 Nov on a fresh copy of production: 19 accounts, 0 problems, 2.8 s, views identical, no drift. **Done on production 26 Nov 2026, 22:55 UTC** (owner's go-ahead in lane T's thread): restore point `pre-0020-junior-deletion`; 2.7 s; data guard 19 accounts, 0 problems; no drift; verify consistent, row-level security on 69 club-owned tables; `/` and `/login` answer |
| 10–16 | `0021_club_plan_ids` (#278), then Social's `0022_players_contact_sealed`, `0023_social_moderation`, `0024_moderation_reports`, `0025_player_photos_purpose`, `0026_moderation_photo_lookup`, `0027_social_photo_files` (#262, #284) | Lane S, on the owner's go-ahead in its session (30 Nov; 0021 included on the owner's word, since the migrator runs in order) | Rehearsed 30 Nov on a Neon copy of production, Postgres 18 (`docs/rehearsals/2026-12-social-moderation.md`). **Done on production 30 Nov 2026, 17:19–17:40 UTC**, after #284 was merged and deployed: one restore point for the run, `pre-0021-0027-2026-11-30` (`br-weathered-thunder-a7h4e6hk`, 17:18 UTC); each migration alone with `--to`, the data guard diff with its own expectations after each, then `verify.mjs`. Times: 0021 1.4 s, 0022 2.3 s, 0023 7.3 s, 0024 4.3 s, 0025 2.5 s, 0026 2.0 s, 0027 1.6 s (rehearsal: 1.5, 2.2, 7.5, 4.8, 2.7, 2.1, 1.7). **Every step: 20 accounts checked, 0 problems; tenants tables consistent.** Drift: only production's own `player_identities` (#273, not yet in `main`), as in the rehearsal. `luvallplay_app` can write `rate_limits`. `player_photos` has no rows. **Then, the same day:** production settings `CONTACT_KEKS` (`contact-1`), `CONTACT_INDEX_KEYS` (`index-1`), `MODERATION_KEKS` (`mod-1`), `PLATFORM_MODERATOR_EMAILS`, `SAFETY_CONTACT_EMAIL`, `RATE_LIMIT_STORE=database` and `CRYPTO_CHECK_RATE_LIMIT=1` set and redeployed (`dpl_BMLq34Em2qNks5tyUk5nbsMjHbYN`, Ready 17:32 UTC; the build's key check passed); `PII_READS` stays unset and `SOCIAL_PILOT_TENANTS` empty in production. **Phone backfill** (`scripts/pii/backfill-phone.mjs`, 17:35 UTC): dry run 16 pending; `--apply` 16 sealed, 0 failed; `--apply` again 0 pending, 0 sealed. 16 plain numbers, 16 sealed, one index key id. Data guard after the backfill, against just before it and against after `0021`, with `2026-11-pii-phone-sealed.production.json`: 20 accounts, 0 problems each |
| 17–18 | `0028_notify_channels` (#295), **then** `0029_club_content_reports` (store launch U7: four report kinds outside Social, the club-owned `player_blocks`, two SECURITY DEFINER functions for the queues) | Lane S, on the owner's go-ahead | **Order: `0028` before `0029` on every persistent database (production and every Neon branch kept); `0029` is never applied on its own ahead of `0028`.** The migrator orders by the journal's dates, so `0028`'s must stay earlier than `0029`'s at merge. `0029` refuses to run as a role without BYPASSRLS (its first statement): check the owner role first. Rehearsed for `0029` only on a local Postgres 16 (`docs/rehearsals/2026-12-club-content-reports.md`); a Neon copy on Postgres 18 with `0028` applied first, and the production run, are still to do. Rolling `0029` back discards every block players made in it. |

How each runs (test plan §4.4), with `--to` so nothing else rides along:

```bash
# 0. Rehearse on rehearsal-phase-3, reset to a fresh copy of production: the same commands, without --production.
# 1. Restore point: a Neon branch from main, now. Names: pre-phase-3b-junior-activity, pre-phase-4-terms-players
cd apps/web
export POSTGRES_URL='<production direct connection string>'
export PRODUCTION_DATABASE_HOSTS='ep-shiny-rain-a76n3kg6.ap-southeast-2.aws.neon.tech'
pnpm db:migrate --status                                          # 0012 and 0013 pending, nothing else
pnpm data-guard snapshot --out .data-guard/prod-before.json
pnpm db:migrate --production --to 0012                            # stops after 0012; 0013 stays pending
pnpm data-guard snapshot --out .data-guard/prod-after.json
pnpm data-guard diff .data-guard/prod-before.json .data-guard/prod-after.json \
  --expect scripts/data-guard/expectations/2026-11-phase3b-junior-activity.production.json
node --import ./tests/register.mjs scripts/tenants/verify.mjs     # must say: tenants tables are consistent
# 2. The same again with --to 0013 and --expect scripts/data-guard/expectations/2026-11-phase4-terms-players.production.json; then:
pnpm db:drift                                                     # must say: No schema drift
```

`db:drift` compares with the schema after **every** migration, so between the two steps it reports `0013`'s difference only if `0013` changed the schema; it changes one row and no structure, so drift is checked after each step and must be clean after `0012` already.

### 13.3 Restore-point branches (Neon free plan: 10 per project)

**Checked through the Neon API on 25 Nov, 20:13 UTC: the project had 5 branches, not 10 (7 since the two restore points of 26 Nov)**: `main`, `rehearsal-phase-3`, and three restore points (`pre-phase-3-tenants`, `pre-phase-3-user-id-links`, `pre-phase-3-tenant-keys-contract`). The Phase 1 and Phase 2 restore points and two of Phase 3's are already gone, so the restore points for `0012` and `0013` fit and nothing needs deleting first. Step 12 (destructive) needs a fresh restore point of its own. **No branch is deleted without the owner naming it.** Note from the audit: the restore points for `0008`, `0009` and `0010` were the rehearsal branch, reset since, so they no longer exist as restore points.

**26 Nov, 07:15 UTC: 4 branches.** Every earlier restore point and the rehearsal branch were cleared by the owner. Now: `main`, a new `rehearsal-phase-3` (a new host, allowed in the lane's environment), `pre-0014-rate-limits-stripe-events` and `pre-0015-junior-details`. The restore points for `0012` and `0013` no longer exist.

**26 Nov, 22:56 UTC: 9 branches of 10**: `main`, `rehearsal-phase-3`, and one restore point for each of `0014` to `0020`. One more data step fits; after that the owner names the restore points to delete.

**26 Nov, 23:15 UTC: 4 branches of 10.** The owner deleted the restore points for `0014` and `0015` and the rehearsal branch; `0016`'s and `0017`'s were deleted on the owner's word. Left: `main` and the restore points for `0018`, `0019` and `0020`. There is no rehearsal copy: the next rehearsal makes a new one, and its new host needs allowing in the lane's environment.

**30 Nov, 17:18 UTC: 8 branches of 10**: `main`, the restore points for `0018`, `0019`, `0020`, `pre-0021-player-identities` (another lane) and `pre-0021-0027-2026-11-30`, and two working copies, `rehearsal-0021` and `five-foxes-test` (the 5 Foxes test club; not a restore point). Two free.

### 13.4 Before every migration: a `restore-<migration>` branch (W11 task 11.6)

The data-change protocol is: rehearsal on a Neon branch, dry run, owner OK, run, recorded in a runbook. It gains one step at the front of every production migration:

0. **Restore point.** Make a Neon branch from `main`, now, named `restore-<migration>` (for example `restore-0028-moderation`). It is the way back for the 6-hour restore window the Free plan has, and it is cleaned up for you: the weekly Neon housekeeping job (`.github/workflows/neon-housekeeping.yml`) deletes `rehearsal-*`, `restore-*`, `copy-*` and `ci-*` branches older than 7 days, so delete nothing by hand unless you need the room sooner.
   - Keep a restore point longer by putting `keep` anywhere in its name (`restore-0028-keep`). The job never touches `main`, `tw-test`, the primary branch or any name containing `keep`.
   - The older `pre-<step>` names are not matched by the job: they stay until the owner deletes them.
   - Rehearsal branches follow the same rule: name them `rehearsal-<step>`.

### 13.4a Production migrations 0028, 0029 and 0030 (before merging the launch branch)

Production's migration status (1 Dec): `0000` to `0027` applied; `0028_notify_channels`, `0029_club_content_reports` and `0030_player_identities` pending. The run is **to: 0030**, which applies all three, one at a time.

> **The restore-point step below is by hand in the Neon console until the new workflows are on `main`.** GitHub only offers **Run workflow** for a workflow file that exists on the default branch (`main` has only `android-release`, `ci`, `db-migrate-production` and `ios-release`). The **Neon restore point** workflow (13.6) therefore works only after the launch merge, or after a small pull request that adds just `neon-restore-point.yml`, `db-production-ops.yml` and their scripts and tests to `main` (the owner approves it). Until then make the `restore-0028-0030` branch in the Neon console as step 2 says. (The migration workflow runs from the launch branch because it is dispatched by branch; that is not an exception: its file is already on `main`.)

`0030_player_identities` changes nothing on production. Production already has the table `player_identities` (and its sequence `player_identities_id_seq`): it was applied on 30 Nov from the unmerged branch `claude/apple-identities-migration`, as that branch's `0021_player_identities` (main's `0021` is `0021_club_plan_ids`). Until `0030` existed, no migration on main made the table, so `docs/schema/production.sql` lacked it and the rehearsal's schema check failed on the copy (live: the table and its sequence; the dump: neither). `0030` is the same table, word for word, created only if missing (`CREATE TABLE IF NOT EXISTS`), plus the same grants: on production and its copy it does nothing, on an empty database it makes exactly what production has, and `docs/schema/production.sql` now holds it. Its expectations file (`2026-12-player-identities.json`) allows no change at all. It was applied with the migration script (`docs/rehearsals/2026-11-phase5-apple-identities.md` on that branch), so production's migration history should also hold a row for that branch's `0021_player_identities` (its file's hash, `created_at` 1795723284958). The migration script ignores a row that matches no file (it is older than `0027`, so it neither blocks nor reorders anything), so it stays and is harmless.

The workflow **Production database migration** (`.github/workflows/db-migrate-production.yml`) now rehearses every time: it makes a temporary Neon branch that is a copy of production (`rehearsal-0030-<run id>-<attempt>`, for production's own role and database), applies the pending migrations there one at a time with the data guard before and after each, checks the schema against `docs/schema/production.sql`, and deletes the copy. Production is only touched when **apply** is on and the rehearsal passed. Run it from the launch branch, because `0029` and `0030` exist only there (the branch must have `0030`, or its schema check fails as above).

1. GitHub, **Actions**, **Production database migration**, **Run workflow**. Branch: `claude/pensive-dirac-j0r4ll`. **apply: off**. **to: 0030** (the default). Read the run's summary: it lists the migrations before and after on the copy (before: `0028`, `0029` and `0030` pending; after: all three applied), the data guard result for each of the three (each must read `RESULT: ✔ passed.`), the schema check (`no drift`), the role check, and that the copy was deleted. Nothing in production changes in this run.
2. If the run is green, first make the restore point: in the Neon console, project `three-wolves-sydney`, **Branches**, **Create branch**, name `restore-0028-0030`, parent `main`, current data. Then run the workflow again with the same branch, **to: 0030** and **apply: on**. It rehearses again, and only if that passes does it apply `0028`, `0029` and `0030` to production (with `--production`), one at a time, then lists the migrations. **The production run itself has no data guard**: the rehearsal on the copy is the guard, and the run applies exactly what the rehearsal applied.
3. Then merge the launch branch.

Notes:
- The repository secret `PRODUCTION_DATABASE_URL` (production's direct connection string) must exist; it does if #297 was used for `0028`. The rehearsal reads only its user and database name from it, to make the copy for the same role and database. It also needs the repository secret `NEON_API_KEY` and the repository variable `NEON_PROJECT_ID`. (Without that secret, the variables `NEON_ROLE_NAME` and `NEON_DATABASE_NAME` would be used, defaulting to `neondb_owner` and `neondb`; the summary says which source was used.)
- `0029` starts by checking that its role is a superuser or has `BYPASSRLS`. Before the first snapshot, the rehearsal checks the copy's role (the same role as in `PRODUCTION_DATABASE_URL`) and stops with a clear message if it has neither. If it does, production's role lacks it too: check on production with `SELECT rolbypassrls FROM pg_roles WHERE rolname = '<the role in PRODUCTION_DATABASE_URL>'`.
- A red rehearsal means production was not touched. Read the red step's log, fix it on the branch, and run again. The copy is deleted either way; if the delete fails the run shows a warning and the weekly Neon housekeeping removes `rehearsal-*` branches after 7 days.
- Branch limit reached (the Free plan allows 10 per project): the copy cannot be made. Delete an old branch in the Neon console, or wait for the weekly clean-up.

### 13.4b Migrations 0031–0035 before merging the Marketplace

The branch `social-market-one-club` brings the Marketplace (`0031_marketplace`, `0032_market_notices`, `0033_market_after_review`, `0034_market_forget_photos`, `0035_market_security_review`; written as `0028`–`0032` on its own branch and renumbered on the merge). **Its code needs all five applied on production before it is deployed, even with the Marketplace switched off**: deleting an account (`forgetMarket`), the data download (blocks by `blocked_via`), the blocks list and the moderation queues read the `market_*` tables and functions, and would answer 500 on a database at `0030`. Only the Marketplace's own endpoints, its access check (`marketAccess`, which `moderationGate` also asks) and its daily job stay off the tables while `MARKET_PILOT_TENANTS` is empty. Switching the Marketplace **on** is a separate, later step (the *Production database operations* workflow's `market-on`, which refuses while the tables are missing, then `MARKET_PILOT_TENANTS`; `docs/rehearsals/2026-12-market-switch-on.md`).

Production must be at `0030` first (13.4a).

1. GitHub, **Actions**, **Production database migration**, **Run workflow**, from the branch that has `0031`–`0035` (this branch, or `main` once merged). **apply: off**. **to: 0035** (the default since this branch). The run's summary must list `0031` to `0035` pending before and applied after on the copy, each data guard `RESULT: ✔ passed.` (against `2026-12-marketplace.json`, `2026-12-market-notices.json`, `2026-12-market-after-review.json`, `2026-12-market-forget-photos.json`, `2026-12-market-security-review.json`), the schema check `no drift` and the copy deleted. `0031`, `0033` and `0034` start by checking their role is a superuser or has `BYPASSRLS`, as `0029` does; `0031` needs the `pg_trgm` extension (Neon's owner may create it).
2. If green: the restore point (13.4: a `restore-0031-0035` branch), then the same run with **to: 0035** and **apply: on**.
3. Only then merge and deploy the code. Leave `MARKET_PILOT_TENANTS` empty: the Marketplace stays off for everyone.

The `five-foxes-test` copy ran these migrations under their old numbers (`0028`–`0032`); rebuild it from production rather than migrating it.

### 13.4c Migration 0036 (new clubs, lane O)

`0036_club_onboardings` adds the platform table `club_onboardings` (the new-club wizard's saved answers; empty) and ten indexes on `lower(trim(email))`, one on each email-linked table (attendance, bookings, casual_play_profiles, day_requests, donations, jersey_registrations, memberships, player_absences, session_fill_ins, waitlist), which the account-linking trigger uses at every sign-up and import. No row changes. Production must be at `0035` first (13.4b, done 2 Dec).

**It runs outside a transaction** (its first line is `-- migrate: no-transaction`): `migrate.mjs` sends it statement by statement, because `CREATE INDEX CONCURRENTLY` cannot run in a transaction, so the tables keep taking writes while the indexes build. It sets its own `lock_timeout` (60 s: a concurrent build waits for older transactions, but never blocks reads or writes) and `statement_timeout` (15 min) for its session and resets them at the end, and every statement is `IF NOT EXISTS`. `migrate.mjs` refuses it on a pooled (`-pooler`) connection: the workflow uses production's direct connection string. Because it is not one transaction, a run that fails part way leaves what it already did: the migration is then not recorded, and running the workflow again finishes it. One case needs a hand first: if an index build itself failed, Postgres leaves an `INVALID` index of that name (`SELECT indexrelid::regclass FROM pg_index WHERE NOT indisvalid`); its last statement then fails the run, so the migration is not recorded with an index missing; drop it (`DROP INDEX CONCURRENTLY <name>`) and run again. A failed apply's summary names the migration and says it ran outside a transaction. The data guard compares rows, which this migration never changes, so its expectations file (`2026-12-club-onboardings.json`) allows no row change at all, and the schema check then needs the ten indexes and the table, as `docs/schema/production.sql` has them.

1. GitHub, **Actions**, **Production database migration**, **Run workflow**, from the branch that has `0036`. **apply: off**, **to: 0036** (the default). The summary must list `0036_club_onboardings` pending before and applied after on the copy, its data guard `RESULT: ✔ passed.`, the schema check `no drift`, and the copy deleted.
2. If green: the restore point (13.4: `restore-0036`), then the same run with **to: 0036** and **apply: on**.
3. Then deploy. The wizard (Platform → New clubs) saves drafts; creating a club stays refused on production until Phase 3 step 11 is live.

**Local and preview databases** that ran this migration under its earlier number, `0031_club_onboardings` (the `club-onboarding` branch before the Marketplace merge), must be recreated: their history names a `0031` this repository no longer has, and their `0031_marketplace` would be pending behind it. Drop and migrate them again (a preview's own Neon branch: delete it and let the next build make it again).

### 13.4e Migration 0038 (Community across clubs, lane S)

`0038_social_post_visibility` adds `social_posts.visibility` (`text NOT NULL DEFAULT 'club'`: a constant default, so Postgres adds it in the catalog only, no table rewrite, and every existing post reads `club`), two checks added `NOT VALID` and then validated in statements of their own (`social_posts_visibility_check`: `club` or `everyone`; `social_posts_everyone_kind_check`: only text and photo posts may be `everyone`), and one function, `social_everyone_post_photo(post_id, viewer_id)` (SECURITY DEFINER, the app's role only: the photo of a post shared with everyone, for someone in another club, whose `player_photos` row this deployment's connection can't read under `TENANT_SCOPE=enforce`). No row changes. It runs in one transaction with the usual 3 s lock timeout: `social_posts` is locked for milliseconds (no rewrite; the two validations read a pilot-sized table). Like `0029`, it first checks its role is a superuser or has `BYPASSRLS`.

**Order.** `0037` belongs to another branch and has an earlier journal time than `0038`. `migrate.mjs` refuses a migration older than the newest one applied, so **`0037` must be applied before or with `0038`**, never after: if that branch isn't merged yet, wait for it, or apply both together (`to: 0038`). **The code needs `0038` before it is deployed**: the feed, the posts and the data download read `social_posts.visibility` and would answer 500 on a database without it.

1. GitHub, **Actions**, **Production database migration**, **Run workflow**, from the branch that has `0038` (and `0037`). **apply: off**, **to: 0038**. The summary must list `0038_social_post_visibility` pending before and applied after on the copy, its data guard `RESULT: ✔ passed.` (against `2026-12-social-post-visibility.json`: a new column never trips it), the schema check `no drift`, and the copy deleted.
2. If green: the restore point (13.4: `restore-0038`), then the same run with **to: 0038** and **apply: on**.
3. Then deploy. Nothing is shared with everyone until someone chooses it in the composer; every post made before stays in its club.

### 13.5 The backup role, and restoring into a new project (W11 tasks 11.4 and 11.5)

> **Status 1 Dec 2026: `backup_ro` already exists in production** (a production `check` showed it: login allowed, BYPASSRLS, read-only by default, `pg_read_all_data`, no CREATE rights, connection limit -1), but nobody has its password and `BACKUP_DATABASE_URL` is not set. Do not run `backup-role` (it refuses an existing role): use `backup-password-reset` (13.6).

**Create the backup login once (owner, Neon SQL editor, on `main`).** Row-level security is enabled and forced on the 59 club tables (migration 0007), and `pg_dump` runs with `row_security=off`, so a role that does not bypass it fails on the first club table. A plain "read-only" role is not enough. The backup role needs `BYPASSRLS` and read access, and must be unable to write:

```sql
CREATE ROLE backup_ro LOGIN BYPASSRLS PASSWORD '<a long random password>';
GRANT pg_read_all_data TO backup_ro;
ALTER ROLE backup_ro SET default_transaction_read_only = on;
ALTER ROLE backup_ro CONNECTION LIMIT 3;
```

- Never dump with `--enable-row-security`: it would not fail, it would quietly dump only the rows the role can see. `scripts/db/backup.mjs` never passes it.
- `backup.mjs` checks before it dumps: `SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user` and `current_setting('default_transaction_read_only')`. It stops with a plain message (exit 2) for a role that is not both `BYPASSRLS` and read-only, and uploads nothing.
- **The connection string for the `BACKUP_DATABASE_URL` secret:** Neon console, `three-wolves-sydney`, Connect, choose branch `main`, database, role `backup_ro`, and **turn off "Connection pooling"** (the direct host, without `-pooler` in it). The backup holds one transaction open and hands its snapshot to `pg_dump`, which a pooled connection cannot do. It looks like `postgresql://backup_ro:<password>@ep-xxxx.<region>.aws.neon.tech/<database>?sslmode=require`. Paste it into the GitHub secret; do not put it anywhere else.
- Beside every `db-backups/<date>.dump.age` the job stores `db-backups/<date>.counts.json.age`: the row count of every table, taken in the dump's own snapshot and encrypted the same way. The restore drill compares the restored database with it, table by table. A backup without its counts file fails the drill.

**The restore drill** (`apps/web/scripts/db/restore-drill.mjs --apply --identity <key file>`, by hand, monthly) restores into an empty database named `restore_drill` on a temporary `restore-drill-<date>` branch. It does not restore into the branch's own database: a Neon branch starts as a copy of production, so that would prove nothing. The branch is deleted afterwards and the result is written to `docs/rehearsals/`.

**After a restore into a new project (a real disaster, not the drill):** a dump has no roles and was taken with `--no-owner --no-privileges`, so the restored database has the tables and data but none of the roles or grants. Before the app can use it, re-apply what migration 0007 set up: create the `luvallplay_app` role and its grants and row-level-security policies as 0007 and runbook section 11.2 describe, then set `APP_DATABASE_URL` to it. Create the owner's login and the `backup_ro` role (above) again too. Run `tenants/verify.mjs` before pointing the app at it.

### 13.6 Claude runs the owner's database steps (workflows, no pasted SQL)

**When they work.** `workflow_dispatch` ("Run workflow") only exists for a workflow file that is on the default branch. `neon-restore-point.yml` and `db-production-ops.yml` are on the launch branch only, so they work after the launch merge, or after a small pull request that carries just those two files, `apps/web/scripts/db/ops.mjs`, `scripts/neon/rehearsal-branch.mjs` and their tests to `main`; the owner may approve that pull request on its own. Before then, A6's restore point is made in the Neon console. The steps that use these workflows (B1 backups, B5 pricing check, C1 Social switch) all happen after the merge, so they are fine.

**Where they run.** Both workflows fail in their first step ("Allowed branch", not a silent skip) unless started from `main` or `claude/pensive-dirac-j0r4ll`, the branches this work is merged into. That stops a run started from the wrong branch by mistake; it does not stop someone who can push a branch from editing the SQL and removing the check in the same commit, because GitHub runs the workflow file of the branch it is started from. Only a GitHub Environment enforces the branch rule on GitHub's side. Owner-side, recommended before the first `backup-role` or `social-on` run: in GitHub, Settings, Environments, create an environment `production`, restrict its deployment branches to `main` (and the launch branch until it is merged), move `PRODUCTION_DATABASE_URL` into it as an environment secret, and add `environment: production` to the `ops` job (and optionally required reviewers). That makes GitHub enforce the branch rule itself.

Two workflows let Claude (or you) do the remaining database steps from the Actions tab, **Run workflow**. Neither takes free text SQL, both are a dry run unless **apply** is on, and neither prints a connection string. Claude cannot press the button itself unless it dispatches the workflow through the GitHub API; either way the run's **Summary** is the audit trail.

**Neon restore point** (`.github/workflows/neon-restore-point.yml`). Inputs: `name` (must match `^restore-[a-z0-9-]{1,40}$`, e.g. `restore-0029`) and `apply` (default off). It finds the branch that owns production's endpoint (the same lookup the migration rehearsal uses, from `PRODUCTION_DATABASE_HOSTS`), and creates a branch with that name at the current point in time and **no compute endpoint**, so it costs nothing while it waits (add a compute in the Neon console only to read it). Off: prints which branch it would copy. It refuses a name that already exists. Needs the secret `NEON_API_KEY` and the variable `NEON_PROJECT_ID`. A restore point counts toward the Free plan's 10 branches per project, so check the branch count first. Housekeeping deletes `restore-*` after 7 days unless the name contains `keep` (`restore-0029-keep`). It never retries a failed create (a retry could make a second branch); on a failure it re-lists the branches and says whether the branch exists after all. Same helper by hand: `node scripts/neon/rehearsal-branch.mjs restore-point --name restore-0029 [--apply]`.

**Production database operations** (`.github/workflows/db-production-ops.yml`, script `apps/web/scripts/db/ops.mjs`). Inputs: `operation` (a fixed choice), `apply` (default off), `confirm`, `age_recipient`. Needs the secret `PRODUCTION_DATABASE_URL` (direct, not pooled). It has its own concurrency group (`production-database-ops`). With apply on, its second step asks GitHub (`gh run list`, with the `actions: read` permission) whether a **Production database migration** run is in progress or queued and refuses to start if so. The reverse is not checked: the migration workflow does not look for an ops run, so do not start a migration while an ops run is going (they take a minute).

| operation | what it does | changes production |
| --- | --- | --- |
| `check` | Read only (runs in a `READ ONLY` transaction, ignores apply). Tenants; the `social` and `moderation` rows per tenant; the `pricing_plans` of `three-wolves` (plan, NZD price, Stripe price id and whether it is set); the connected role and its `rolsuper` / `rolbypassrls`; every `SECURITY DEFINER` function in `public` with its owner and whether the owner bypasses row-level security; whether `backup_ro` exists, has login allowed (`rolcanlogin`), bypasses RLS, is read-only by default, can read all data, has its connection limit, and cannot `CREATE` in `public` or in the database; whether `backup_ro` may `EXECUTE` each SECURITY DEFINER function (a column in the list above); then the migration list. | never |
| `social-on` | The SQL of `docs/rehearsals/2026-12-social-switch-on.md` step 2, for `slug = 'three-wolves'` only, in one transaction. First it requires that the connected role is a superuser or `BYPASSRLS` and that the club exists, and refuses if a row is locked `off` (`tenant_modules.locked`). Prints the rows (with `locked`) before and after; rolls back unless both rows end up `enabled`. | with apply and confirm |
| `social-off` | The undo `UPDATE ... SET enabled = FALSE` of the same page, for `three-wolves` only, with the same two checks first (and it refuses a row locked `on`). With no rows it prints `0 rows: nothing was on` and still succeeds. Rolls back unless every row ends up off. | with apply and confirm |
| `backup-password-reset` | For a `backup_ro` that already exists (1 Dec 2026: it does, and nobody has its password). Refuses unless it exists, **and refuses (nothing changed) unless it is exactly a clean read-only backup login**, because its full privileges were never recorded: login allowed; not SUPERUSER, CREATEROLE, CREATEDB or REPLICATION; BYPASSRLS; a member of exactly `pg_read_all_data` (a role made in the Neon console is also a member of `neon_superuser`, which is refused); no table, column or schema privilege other than SELECT or USAGE; owns no table, function, schema or type; no CREATE in `public` or the database. The dry run and `check` show these facts. One transaction: `ALTER ROLE backup_ro PASSWORD '<new password: plain on Neon, a SCRAM-SHA-256 verifier elsewhere>'`, `ALTER ROLE backup_ro CONNECTION LIMIT 3`, `ALTER ROLE backup_ro SET default_transaction_read_only = on` (idempotent). It does not touch BYPASSRLS or the grants. The dry run shows the role's current flags and whether the connected role can alter it (superuser, or CREATEROLE with ADMIN on it). Then the same login proof as `backup-role`; if the proof fails the role is **kept** (it existed before) and no file is written (a login error says to run again; a wrong property is named and points to `check`). **If it refuses because the role is not clean:** in the Neon SQL editor run `DROP ROLE backup_ro;` (first `REASSIGN OWNED BY backup_ro TO <the owner role>; DROP OWNED BY backup_ro;` if it owns objects or has grants), then run `backup-role` to create a clean one. Same age check first, same encrypted 1-day artifact and the same two owner commands. The old password, if anyone had it, stops working immediately; nothing else uses `backup_ro` yet. | with apply and confirm |
| `backup-role` | Creates `backup_ro` exactly as 13.5 says (`CREATE ROLE ... LOGIN BYPASSRLS PASSWORD`, `GRANT pg_read_all_data`, `ALTER ROLE ... SET default_transaction_read_only = on`, `ALTER ROLE backup_ro CONNECTION LIMIT 3`), in one transaction. On Neon the password is sent in plain form over the TLS connection, because Neon's control plane refuses SCRAM verifiers ("Neon only supports being given plaintext passwords", seen on production 1 Dec 2026); on any other Postgres it goes as a SCRAM-SHA-256 verifier. It is letters and digits only and is never printed. Refuses if `backup_ro` exists. The dry run says whether the connected role can create it. Then logs in as `backup_ro` to prove it is `BYPASSRLS`, read-only and unable to `CREATE` in `public` or the database; if not, it drops the role again and writes nothing. | with apply and confirm |

**Gating.** `apply` off gives a dry run that prints the SQL it would run (and, for the social switches, the rows it would change). With `apply` on, `confirm` must equal the operation's name exactly (`social-on`, ...). The workflow checks this first, and the script checks it again, before any statement runs. `check` needs neither. These switches write no `admin_audit_log` row: the run's summary (who started it, the rows before and after) is the trail. If the repository is public, the summaries of these runs are public too (they hold tenant names, plan prices and Stripe price ids, never a connection string or password); make it private or read them before you share the link. The `SOCIAL_PILOT_TENANTS` setting in Vercel is a separate step (the Vercel API or the dashboard), not part of these operations.

**`backup-role` / `backup-password-reset` and the `BACKUP_DATABASE_URL` secret.** (Both work the same way; for production today use `backup-password-reset`, with `confirm` = `backup-password-reset`.) A workflow cannot write a repository secret with its own `GITHUB_TOKEN`, so the new connection string is handed over encrypted. Run with `apply` on, `confirm` = the operation's name (`backup-role` to create the role, `backup-password-reset` for the one that already exists) and `age_recipient` = your age **public** key (the `age1...` line of `age-keygen`; never the private key). Before touching production the job installs `age` and encrypts a test string to your key, so a wrong key fails early. Then it makes a 48-character password with `openssl rand`, masks it, creates the role (or, for `backup-password-reset`, sets its new password), writes the connection string (`backup_ro`, production's direct host without `-pooler`, production's database, `sslmode=require`) to a private file, encrypts it with `age -r <your public key>`, deletes the plain file, and uploads only the `.age` file as the artifact `backup-database-url-<run id>`, **kept 1 day**. The password and the string are never printed or put in the summary. Your two commands, on your Mac, with the private key file from the password manager (they are also in the run's summary, with the run id filled in):

```
gh run download <run id> -R the-goat-solution/luvallplay -n backup-database-url-<run id> -D /tmp/backup-url
age -d -i luvallplay-backup-key.txt /tmp/backup-url/backup-database-url.age | gh secret set BACKUP_DATABASE_URL -R the-goat-solution/luvallplay
```

The second command pipes the plain text straight into the secret, so it never lands in a file. Delete `/tmp/backup-url` afterwards. Then run **Database backup** with apply on. Rotating the password later: run `backup-password-reset` again. (Alternatives considered: a fine-grained personal access token with the secrets permission stored as a secret would let the job set the secret itself, but it is a standing credential that can overwrite every secret in the repository, which is worse than two commands once.)

**Tests.** `apps/web/scripts/db/ops.test.mjs` (mock client: the exact SQL, the gating, read only, rollbacks, no secret in the output), `scripts/neon/rehearsal-branch.test.mjs` (restore point, mock fetch) and `scripts/neon/ops-workflows.test.mjs` (pipefail, which step holds which secret, apply and confirm gating, the 1-day artifact). They run in the Neon housekeeping workflow on every pull request that touches these files.
