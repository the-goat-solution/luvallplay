# Phase 3 step 11: several clubs per deployment (MULTI_CLUB)

Date: 2026-12-18. Status: built, tested locally, **shipped dark** (`MULTI_CLUB` default off). Nothing is on in production.

## Why

The players' app lists every club in the club finder, but a deployment's API served one club (`TENANT_SLUG`). Opening
any other club (for example "One day or day one") got `404 club_not_found`, and the app sent the person back to Home.
A stopgap already on this branch shows "this club is on its own website" for that 404. This step lets one deployment
serve every active club of its region to the app, with the database (row-level security) keeping each request inside
its club. The stopgap stays as the answer for a club that genuinely can't be served (flag off, another region, unknown,
suspended).

## What changes (only with `MULTI_CLUB=on` and the conditions below)

1. **Club-scoped app endpoints** (`/api/v1/app/clubs/{club}/…`, `lib/app-api.ts` `clubForPath`): the club in the path is
   looked up in `tenants`. Served when it is in **this deployment's region** and `active`, or `setup` for its own people
   only (a member, a role holder, or a platform admin: onboarding plan R4). Then the whole handler (module check,
   `clubOpenTo`, the handler, the contract check) runs inside `runAsClub(slug)`, so every statement runs as
   `luvallplay_app` with `app.tenant_id` = that club. Unknown, suspended, other-region and (for the public) set-up clubs
   answer `404 {"error":"club_not_found"}`, the same body as before. The client never supplies a tenant id; the id comes
   from `tenants` by slug.
2. **Per-club caches.** Every module-level singleton that held one club's answer is keyed by slug: tenant id
   (`lib/database.ts`), club settings (`club-config.ts`), modules (`club-modules.ts`), entitlements, arena world, tick and
   points sync (`arena-db.ts`, the world cache was unkeyed), stats roster sync (`stats-db.ts`). Bounded (1000 clubs).
3. **Per-club brand, terms and site address** inside another club's run (`club-brand.ts`, `club-terms.ts`,
   `@luvallplay/i18n` `setClubResolvers`, `club-site-url.ts`, `email-layout.ts` `getSiteUrl`, `club-context.ts`
   `enterOtherClub`). Before they are loaded the values are neutral (the slug, no bank account, no inbox, generic terms),
   never the deployment club's. The address is the club's custom domain, else `https://<slug>.<first PLATFORM_DOMAINS>`.
4. **Scheduled jobs.** `forEachClub` already ran each job per club of the region inside `runAsClub`; it now loads the
   club's brand, terms and address first. The proxy's per-deployment module gate is skipped for the jobs that loop
   (`lib/looped-crons.ts`, each verified to call `forEachClub`), because the module check belongs to each club inside
   the loop. Jobs that don't loop keep the gate.
5. **Host routing** (`lib/tenant-routing.ts`): a host of another club of the same region is served **for
   `/api/v1/app/` only** (`appApiOnly`); its website pages, admin, cron and other APIs stay `404 another-club`.
   `DEPLOYMENT_HOSTS` and the deployment's own hosts are unchanged.
6. **API bases for the app.** `clubs.list` lists every active club the person is in (migration 0071, below) with the
   region's `apiBase`; `clubs.directory` gives each club an `apiBase` when this deployment serves it (own club, or any
   club of the region with the flag on), else `null`. `canOpenAdmin` stays true only for the deployment's own club.
7. **The app** (`apps/app`): remembers each club's `apiBase` from the list and the directory (`lib/club-apis.ts`); the
   invite screen (config, join state, join) asks that API through the existing trusted-host check. After joining, the
   new navigation opens the club's page (`/c/<club>/play`) once the club is in the person's list, instead of Home. A
   real 404 still shows the club's own website.
8. **Migration 0071** `player_clubs_of(integer)`: one `SECURITY DEFINER` `STABLE` function (search_path pinned,
   `EXECUTE` revoked from `PUBLIC`, granted to `luvallplay_app`) returning one account's memberships in active clubs.
   Additive: no table, column or row. Same pattern as the social plan's `social_clubs_of`. Without it (a database before
   0071) the club list falls back to the old one-club list. Data-guard expectations:
   `apps/web/scripts/data-guard/expectations/2026-12-player-clubs-of*.json`.

## What stays the same

- Flag off (the default), or asked for without enforcement: exactly today's behaviour. One club per deployment, another
  club's path is 404, another club's host is 404, `getSiteUrl()` is `NEXT_PUBLIC_SITE_URL`, one brand per process. The
  tests check this explicitly.
- `TENANT_SCOPE` keeps `off | shadow | enforce`; `APP_DATABASE_URL` still forces enforce.
- Website pages and the admin portal are still the deployment's club only.
- Social and market cross-club reads keep their own `SECURITY DEFINER` functions; nothing here changes them.

## Why a request can't cross clubs (isolation argument)

1. The club comes only from the path slug, looked up in `tenants` server-side; no client value names a tenant id.
2. The handler runs inside `runAsClub(slug)`: each statement is wrapped so it runs as role `luvallplay_app` with
   `app.tenant_id` set for that transaction, and the row-level security policy (`tenant_id = app_tenant_id()`) filters
   every read and refuses every write to another club's rows, whatever the SQL names (tested: explicit `tenant_id = 1`
   reads 0 rows, an insert for another club is refused).
3. Every repository statement still carries its explicit `tenant_id` condition, so a mistake in one layer is caught by
   the other.
4. Roles are read per club (`club_roles`/`club_members` under that club's scope): the owner of club A is not an admin of
   B (tested both ways); platform admins are admins everywhere, as before.
5. The flag only takes effect when row-level security is enforced (and, on production, with the app's own login), so
   the scoping in 2 is never a shadow-only check while several clubs are served.
6. Per-process caches are keyed by club, so one club's cached settings, modules or world can't be served to another.
7. The one cross-club read (the person's own club list) goes through a narrow definer function that returns only that
   account's rows.

## Turning it on (owner steps; not done here)

Pre-conditions: production already runs `TENANT_SCOPE=enforce` with `APP_DATABASE_URL` (the build plan's "step 11 live")
and has been quiet.

1. Run migration `0071_player_clubs_of` through the usual migration workflow (`docs/plans/phase-3-runbook.md` §13.4c)
   with the data-guard expectations above. Safe with the flag off (the function is only called with it on).
2. Deploy this branch's code with `MULTI_CLUB` unset; confirm nothing changed (flag-off behaviour).
3. On a **preview** deployment set `MULTI_CLUB=on` (with `TENANT_SCOPE=enforce` and `APP_DATABASE_URL`), open a second
   club from the app's finder, join it, open its page; check an email/job for that club names it and links to its
   address. Check the logs for "[app-api] serving one club per deployment: …" (it means MULTI_CLUB was asked for but a condition is missing, and names it).
4. Make sure each club's website host resolves to its region's deployment and that the app build trusts that host
   (`VITE_API_HOSTS`), or keep using the home host.
5. Set `MULTI_CLUB=on` on the production deployment of one region and redeploy.

**Rollback:** unset `MULTI_CLUB` (or set it to anything but `on`) and redeploy. Every path returns to one club per
deployment at once; the app falls back to the "own website" screen for other clubs. Migration 0071 can stay (unused);
to remove it: `DROP FUNCTION player_clubs_of(integer);`. Memberships created in other clubs while it was on stay (they
are ordinary `club_members` rows of those clubs).

## Deliberately not done

- Website pages (and admin) for another club's host: they render for the deployment's club only; a request-scoped club
  for pages is a larger change (layouts, metadata, static generation).
- Clubs being set up are not in the app's club list (only reachable directly, by their own people).
- No change to social/market cross-club functions; no migration touching data.
- No change to Vercel, Neon, DNS or env vars.

## Known limits

- With the flag **off**, scheduled jobs for other active clubs of the region (if any exist) still use the deployment's
  `NEXT_PUBLIC_SITE_URL` and brand (onboarding plan O-1). The flag fixes this; documented and tested both ways.
- The directory's member counts for other clubs stay `null` under row-level security (safe, less informative).
- Stats backfill/recalc markers in `player_settings` are global keys, not per club.
- A deep link to an invite of another club, opened before the list or directory was read, asks the home host first.

## Open questions for the owner

1. Should another club's **website** be served by the same deployment too (pages, not only the app API)? Today: no.
2. Should clubs in `setup` appear in their owner's app list? Today: no (safer; reachable directly).
3. Should an admin of another club served here get the "Club admin" button (`canOpenAdmin`)? Today: only the
   deployment's own club, because the admin portal is single-club.
4. Should step 11 also cover per-club `rate_limits`/surface memos? Today they are per process and per person.
5. The stats recalc markers: make them per club before several clubs run stats jobs in one process?
6. The regional `apiBase` for the directory: is the region's one deployment always the right host, or should a club's
   own `api.<domain>` be used when it has one?

## Tests

- `apps/web/tests/multi-club.test.ts`: the flag matrix, host routing on/off, looped jobs, brand/terms/address on/off;
  over HTTP on Postgres with two clubs on one deployment under `TENANT_SCOPE=enforce`: flag off = old behaviour,
  unknown/suspended/other-region/setup 404, per-club config and modules, join writes only that club, private club,
  per-club roles, join requests, polls, directory, club list, scheduled jobs, row-level security on explicit ids,
  migration 0071's grants and a row-for-row rehearsal.
- `apps/app/tests/club-apis.test.ts`: the app's per-club API choice and the trusted-host fallback.
- Playwright walkthrough at phone width (mocked API, `VITE_NAV_V2=1`): directory → not a member → Join → club page, with
  the flag on; the same club with the flag off and a club that 404s → its own website.
