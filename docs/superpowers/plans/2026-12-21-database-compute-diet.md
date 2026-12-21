# Database compute diet (2026-12-21)

The goal: run the whole platform (players' app, club sites, Three Wolves website, admin) on Neon's free
compute, comfortably under 60 CU-hours a month, without anything a player or an admin would notice.

## What happened

On 2026-12-21 at 04:45 UTC the Neon project ran out of its monthly compute (the free plan, 0.25 CU, which
gives roughly 400 awake hours a month). From then on every query failed with `53000 exceeded the quota`,
and the app, the club sites and the website all broke until the quota resets on 2027-01-01.

Neon bills compute for the time the endpoint is **awake**, whether or not it is busy. A free endpoint goes
to sleep after 5 idle minutes (not configurable). So the cost is driven by **how often something wakes
the database, and whether anything lets it fall asleep again**, not by how heavy the queries are.

## Findings (measured)

Sources: the Neon API (project consumption and the operations log, read only), the Vercel runtime logs
(about one day kept, so all after the quota ran out), the build's route table and the code.

| Measurement | Value |
|---|---|
| Project active time this period (Dec 1 → Dec 21 04:45) | 1,586,134 s ≈ 441 h (main branch 1,540,470 s ≈ 428 h; test branch `five-foxes-test` 24,320 s ≈ 7 h) |
| Compute time (at 0.25 CU) | 397,488 s ≈ 110 CU-h |
| Last time the main endpoint fell asleep | Dec 6 19:57 UTC. It then stayed awake for ~345 h in a row, until the quota ran out |
| Before Dec 6 | starts at about hh:30 (the half-hourly moderation job) and about hh:57 (an hourly caller outside this code, probably an uptime monitor), each followed by a suspend 5–10 min later |
| Requests to the website home page `/` (www.threewolvesbadminton.org) | ~752 a day, about one every 2 minutes, nearly all crawlers |
| Other DB-touching requests a day (during the outage) | calendar.ics 34, app config 38, auth/session 37, clubs 35, moderation-deadlines 25 (48 scheduled), weekly-recap 12 (24 scheduled) |
| Crashes | each failing request crashed the Node process (exit 129): the Neon pool's `error` event had no listener |

Why the database never slept again after Dec 6:

1. **The home page regenerated every minute.** `/` was ISR with `revalidate = 60`. With a crawler request
   every ~2 minutes, nearly every request started a regeneration that read settings, sessions, the Arena
   board — and **synced Arena points** (writes) inside the render.
2. **The proxy looked up the host on every request.** Next 16's proxy runs even when the page itself comes
   from the cache. Its tenant routing looked the host up in the database, cached for only 60 s.
3. Two requests every 2 minutes with a 5-minute sleep timer means the timer never ran out.

Smaller sources that each woke the database on their own when the site was quiet:

- `moderation-deadlines` every 30 minutes (48 wake-ups a day), almost always with nothing to do.
- `weekly-recap` every hour, every day (24 a day), though a recap can only be due on Sunday/Monday.
- Daily jobs scattered over ~6 separate times of day (02:00, 03:00, 14:41 backup, 17:xx, 18:xx, 19:xx…).
- The public calendar feed (`/api/sessions/calendar.ics`) was not cached at the CDN; calendar apps poll it.
- When the database refused, the app kept retrying, and club config fell back to defaults that looked real.

The players' app has no polling (`refetchInterval` unused, `refetchOnWindowFocus` off), so app traffic is
real people using it — legitimate wake-ups.

## Changes

Commits on `claude/practical-galileo-wn4q75`:

1. **Database circuit breaker** — `apps/web/lib/db-breaker.ts` (new), `apps/web/lib/database.ts`,
   `apps/web/lib/app-api.ts`, `apps/web/tests/db-breaker.test.ts`.
   - A quota/disabled-endpoint error (53000, HTTP 402) opens the breaker at once; three connection
     failures in a row open it. While open (60 s, `DB_BREAKER_MS`), queries fail in microseconds with
     `DatabaseUnavailableError` instead of waiting on a connection.
   - The pool now has an `error` listener: no more process crashes.
   - App API routes answer **503 with Retry-After** when the database failed during the request, even if a
     handler swallowed the error and would have answered with made-up defaults. Ordinary bugs still 500.
2. **App: "temporarily unavailable"** — `apps/app/src/lib/startup.ts`, `main.tsx`, `hooks.tsx`,
   `screens/Shell.tsx`, `components/StartupError.tsx`, i18n keys `startup_unavailable` (en, vi, zh).
   - A 503 on the clubs request at start-up shows "Luvallplay is temporarily unavailable, but your club and
     account are safe. Please try again later." with Try again (no Sign out: signing out would not help).
     Checked at 390 px (Playwright, API mocked to 503): fits, no sideways scroll; vi too; a 500 still shows
     the old "couldn't reach your club" message with Sign out.
   - 503 joins 401/403/404 as "don't retry instantly" in react-query's default.
   - First-screen JavaScript stays inside its budget (164.1 KB): 19 words nothing used any more were
     dropped from the app's word lists, so the first screen went from 164.06 KB (main) to 163.9 KB.
3. **Website: crawlers and calendar apps no longer wake the database** — `apps/web/app/page.tsx`,
   `lib/page-guard.ts` (new), `lib/arena-db.ts`, `lib/leaderboard-data.ts`, `lib/tenant-routing.ts`,
   `app/api/sessions/calendar.ics/route.ts`, `app/api/cron/app-cutover/route.ts`.
   - Home page `revalidate` 60 s → **6 h**. Every admin change that shows on it already purges `/`
     (settings, schedule, photos, modules, `/api/revalidate`, photo service; checked by a test), and the
     app-cutover job now purges it too when the app advances.
   - If the database fails during a regeneration, the render throws, so Next keeps the **last good page**
     instead of caching a broken one (production only, not at build time).
   - The cached leaderboard no longer syncs Arena points during render (`skipSync`); syncing stays on the
     paths where a player acts.
   - Tenant routing: the deployment's own site host (`NEXT_PUBLIC_SITE_URL`) needs no lookup; other hosts
     are cached 30 min (was 60 s), and a failed lookup reuses the last answer up to 24 h old.
   - Public calendar feed: `s-maxage=21600, stale-while-revalidate=86400` (CDN serves it). The personal
     feed `/api/v1/me/calendar.ics` stays `no-store` so a revoked token stops working at once.
4. **Scheduled jobs** — `apps/web/vercel.json`, `lib/cron.ts`, `packages/modules/src/registry.ts`,
   `app/api/cron/moderation-deadlines/route.ts`, `lib/moderation/next-due.ts` (new),
   `lib/moderation/reports.ts`, `app/api/cron/housekeeping/route.ts`, `app/api/cron/weekly-recap/route.ts`,
   `packages/core/src/recap/week.ts`, `.github/workflows/db-backup.yml`, README, docs/NOTIFICATIONS.md.
   - Daily jobs packed into **two windows**: 02:55–03:00 UTC (calendar sync, roster email) and
     18:50–19:12 UTC (backup, headcount alerts, attendance, shop, webhooks, membership, ratings, finance,
     housekeeping, market, app cutover, ladder). One wake-up each.
   - `moderation-deadlines` still runs every 30 min, but first reads "when is the next deadline" from the
     Vercel Data Cache (`unstable_cache`, tag `moderation-due`). Nothing due → answer without touching the
     database. The cache is dropped when a report is filed, after every real run, and once a day inside the
     evening window (safety net). If the cache can't be read, the job runs as before.
   - The unregistered-photo sweep moved to the daily housekeeping job (it also still runs after a real
     moderation run).
   - `weekly-recap` runs every 2 h on Sunday/Monday UTC only, and answers without the database when no
     time zone on earth can be in the recap window (Sun 04:00 – Mon 18:00 UTC is the only span that can).

No database migration. No native code. No Vercel setting changes.

## Estimate

Method: wake-ups per day × minutes awake per wake-up (5 min sleep timer + the work, ~1 min), with
overlapping wake-ups merged. "Before" is what was measured; "after" is worked out from the new schedules
and cache lifetimes, so it is an estimate. The biggest uncertainty is real app use and the hourly outside
caller.

| Source | Before: wakes/day | Before: awake min/day | After: wakes/day | After: awake min/day |
|---|---|---|---|---|
| Website home `/` (crawlers, ~750 req/day) | continuous | **1,440** (never slept) | ~4 regenerations (6 h) | ~25 |
| Proxy host lookup (site host) | every request after 60 s | (inside the above) | 0 for the site host; other hosts ≤ 2/h per instance, only when visited | ~0–15 |
| Public calendar feed | ~34 | (inside the above) | ~4–8 CDN refills, mostly overlapping other wakes | ~10–20 |
| moderation-deadlines | 48 | ~290 when the site was quiet | ~0–1 extra (inside the evening window), plus 1–2 per report filed | ~0–10 |
| weekly-recap | 24 | ~145 | 19 a week (Sun/Mon only) ≈ 2.7/day | ~16 (avg) |
| Daily jobs + backup | ~6 separate | ~40 | 2 windows | ~35 |
| Weekly Neon housekeeping | 1/week | ~1 | unchanged | ~1 |
| Players' app and admin (real use) | — | (inside the above) | ~10–30 clusters | ~60–180 |
| Unknown hourly outside caller (~hh:57) | 24 | (inside the above) | 0–24, depends what it calls | 0–130 |
| **Total** | | **1,440 (24 h/day)** | | **≈ 150–410 min ≈ 2.5–7 h/day** |

| | Before | After (range) | After (middle) |
|---|---|---|---|
| Awake hours / 30-day month | ~720 (stopped by the quota at ~428 h for main) | 75–205 | ~120 |
| CU-hours / month at 0.25 CU | ~180 (quota ~100) | **19–51** | ~30 |

So the target (under 60 CU-h, under ~240 awake hours) is met even at the top of the range, but only if the
hourly outside caller does not call something that needs the database: if it pings an API route that
queries, it alone costs up to ~2 h a day (~16 CU-h a month). See "What only the owner can do".

What would push it over: a crawler that starts hitting dynamic pages (`/gallery`, `/login`, `/start`, club
pages) every few minutes, or someone adding a short `revalidate` back to a busy page.

## Rollout

1. Merge and deploy as normal. No migration, no env changes. The cron schedule changes take effect from
   the deploy (`vercel.json`); the backup workflow from the merge to main.
2. While the quota is spent (until 2027-01-01), the app shows "temporarily unavailable" instead of empty
   or wrong data, the website keeps serving its last good home page, and nothing crashes.
3. After the reset, watch the Neon graph for a day (below).

## Rollback

Each commit stands alone and can be reverted on its own:

- Breaker misbehaving → set `DB_BREAKER_MS=0` (the breaker never stays open; needs a redeploy, as any env
  change does) or revert commit 1.
- Home page content stale too long → lower `revalidate` in `apps/web/app/page.tsx` (each step down costs
  wake-ups), or call `/api/revalidate`.
- A moderation deadline missed → revert the moderation part of commit 4; the job goes back to querying
  every 30 minutes (and back to ~48 wakes a day).
- Cron times → `vercel.json` (and `lib/cron.ts` / the module registry, which a test keeps in step).

## What the owner can monitor

- **Neon console → project → Monitoring / Usage**: the compute-hours graph should show short blocks
  (two daily windows, a few short ones for app use) instead of a flat "always on" line.
- **Neon console → Branches → main → compute**: the endpoint should be *Idle* most of the time.
- The project's `active_time_seconds` (Neon API, project details): it should grow by roughly 2.5–7 hours
  (9,000–25,000 s) a day. More than ~8 h a day means something new is keeping it awake.
- Vercel logs for `/api/cron/moderation-deadlines`: most calls answer `ran: false` with `nextDue`.

## Deliberately not done

- **No CDN caching for the app API.** The responses depend on the signed-in user and are sent with
  `Vary: Origin` for CORS; caching them risks serving one person's data to another. App requests are real
  use.
- **`/api/sessions` not CDN-cached.** It shows booked spots, which must be fresh when people book.
- **`/gallery`, `/login`, `/start` stay dynamic.** Little traffic; making them static needs more care.
- **No Edge Config / extra service.** It would add a moving part and possibly cost.
- **No database migration.**
- **No change to Neon settings** (not allowed from here; the free plan's 5-minute sleep is fixed anyway).
