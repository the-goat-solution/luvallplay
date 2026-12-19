# Phase 3 step 11: several clubs per deployment (MULTI_CLUB)

Date: 2026-12-18, updated 2026-12-19. Status: shipped as PR #424 (`MULTI_CLUB=on` is live on the main production
project). The 2026-12-19 update carries out the owner's six decisions (section "Decisions", below), all behind the same
flag: with `MULTI_CLUB` off every path is the behaviour before this step, byte for byte. No migration.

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
5. **Host routing** (`lib/tenant-routing.ts`): a host of another club of the same region is served for `/api/v1/app/`
   (`appApiOnly`, `otherClub`) and for its home page `/` (decision 1, below); its other pages, admin, cron and other APIs
   stay `404 another-club`. A club's own API host (decision 6) is served for `/api/v1/app/` only, whichever club it is.
   `DEPLOYMENT_HOSTS` and the deployment's own hosts are unchanged.
6. **API bases for the app.** `clubs.list` lists every active club the person is in (migration 0071, below), plus the
   clubs being set up that they run or belong to (decision 2), each with its `apiBase` (the region's, or the club's own
   verified API host: decision 6); `clubs.directory` gives each club an `apiBase` when this deployment serves it (own
   club, or any club of the region with the flag on), else `null`. `canOpenAdmin` follows the person's role in each club
   (decision 3); the new optional `webAdmin` says whether the website's admin opens for it here.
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

- Flag off (the default), or asked for without enforcement: exactly the behaviour before this step. One club per
  deployment, another club's path is 404, another club's host is 404, `getSiteUrl()` is `NEXT_PUBLIC_SITE_URL`, one
  brand per process, one rate-limit key and one surface memo per person, the global stats markers, the region's
  `apiBase`, no `webAdmin` field. The tests check this explicitly.
- `TENANT_SCOPE` keeps `off | shadow | enforce`; `APP_DATABASE_URL` still forces enforce.
- The deployment's own website pages (its Sanity content) and the admin portal are still the deployment's club only.
- Social and market cross-club reads keep their own `SECURITY DEFINER` functions; nothing here changes them.

## Decisions (owner, 2026-12-19): all six answered yes

### 1. Other clubs' website pages from this deployment: built, the safe subset

The pages under `app/` are the deployment's club's website: they are built from its Sanity content (hero, about, photos,
reviews), its static files and its process-wide integrations (Stripe, Google Calendar, the bank feed, email sender).
Rendering them under another club's host would put the deployment's club's photos, reviews and wording on another club,
and nothing in a React render carries the club from the host into those layers. So another club's host gets **its own
home page from the club website templates** (`@luvallplay/site-templates`, Phase 6 W1), not the deployment's pages:

- The request proxy rewrites a `GET`/`HEAD` of `/` on another club's host (`isOtherClubHome`) to
  `app/club-website/route.ts`. In `shadow` and `enforce` routing; with `TENANT_ROUTING=off` hosts aren't looked at, as
  before.
- The route looks the club up **again from the request's host** (`lib/club-website.ts`: `routeHost`, then `clubForPath`
  for the public: active, this region; never a header or anything the visitor sends). On the deployment's own host, a
  club being set up, a suspended, unknown or other-region club, an API host, or with the flag off: `404`.
- Everything on the page comes from that club's own rows, read as it (`runAsClub`): name, look (`tenants.theme`),
  public inbox and place, payment mode, its Website/Memberships/Casual play modules and its next four play days
  (`sessions`). The buttons open the club in the app (`<app>/c/<slug>`). English and Vietnamese when the club has both.
  `Cache-Control: no-store`; kept a minute per club and language in the process.
- **Not done, and why:** every other page of another club's host (`/login`, `/gallery`, `/casual-play`, `/profile`, …)
  stays `404 another-club`, because each is the deployment club's bespoke page. The club's own content (about, photos,
  reviews, FAQ), its prices and a custom favicon need the per-club content table and the Website editor (Phase 6 W2,
  a migration); `app/icon.png` and other files are still the deployment's on every host.

### 2. Clubs being set up in their owner's club list: built

With the flag on, `clubs.list` also lists the clubs of this region in `setup` that the person **holds a role in or is an
active member of** (`lib/app-club-list.ts setupClubsForPlayer`), each checked as that club (`runAsClub`), at most the 25
newest setup clubs. A pending owner invite of theirs in that club is applied there (as the deployment's club applies its
invites when the list is read), so a new club's owner sees it at once. A platform admin is not listed every setup club
(they open one directly, as before); the public never sees one (`clubs.config` etc. stay `404` for them). No migration:
`player_clubs_of` (0071) still lists active clubs only; the setup clubs come from `tenants` (a platform table).

### 3. "Club admin" for admins of other clubs: built in the app; the web admin stays the deployment's

`canOpenAdmin` is now the person's admin access **in that club**, read as that club (`accessIn`: its `club_roles`,
platform admins as before). It gives them the club's admin tools in the app, which are club-scoped app endpoints and
so already isolated: who can join, the invite link and the requests (`JoinAdmin`), and cash payments to confirm
(`CashAdmin`). The new optional contract field `webAdmin` (absent from an older server = `canOpenAdmin`) is `false` for
another club: the app (`lib/club-apis.ts opensWebAdmin`) then hides the "Club admin" button, which opens the website's
admin portal. **Not done, and why:** the admin portal (59 files under `app/admin`, 11 under `app/api/admin`) is the
deployment club's: Stripe (the deployment's account), Sanity (the deployment's CMS: photos, cover), the bank feed,
Google Calendar and the email sender are process-wide settings, so another club's admin there would see and change the
deployment club's integrations. Serving it per club needs a page-by-page audit and per-club integration settings (W2).
An **older app build** (before `webAdmin`) shows the button for another club's admin; it then answers "no admin access"
(`admin_forbidden`), or opens the deployment club's admin for someone who is also its admin. Nothing leaks.

### 4. Rate limits and surface memos per club: built

With the flag on, a club endpoint's club is found **before** the request is counted (`lib/app-api.ts`), so a request for
another club counts under `<key>:club:<slug>`; the deployment's own club keeps the key it always had (no reset). One
club's use never spends another club's allowance. An unknown club costs one indexed lookup and answers `404`
uncounted, the same cost as a counted request. The "where members use their account" memo (`lib/surface-seen.ts`) is
kept per club, each club's day in its own time zone. `rate_limits` is unchanged (keys are hashes).

### 5. Stats recalculation markers per club: built

`clubMarkerKey` (`lib/tenant-settings.ts`): the stats history backfill (`stats_history_backfilled_at`) and the points
recalculation (`points_recalc_…`) markers in `player_settings` are `<key>@<slug>` for work running as another club;
the deployment's club keeps the existing key, so production doesn't recalculate again.

### 6. A club's own API domain as its `apiBase`: built, conservatively

`lib/club-api-host.ts`: `https://api.<custom domain>/api/v1/app` is used (in `clubs.list`, `clubs.directory` and
`clubs.config`) only when the flag is on, the club has a custom domain and is of this region, **and** the operator lists
that host in `CLUB_API_HOSTS` (comma-separated; their statement that DNS and TLS for it point at this deployment). Nothing
is guessed from DNS. Routing then knows the listed host as its club's (the database lookup maps `api.<domain>` to the
club with `custom_domain = <domain>`; an Edge Config entry works too) and serves it for the app API only. Anything else:
the region's host, as before. The app still follows an `apiBase` only to a host its build trusts (`VITE_API_HOSTS`),
else its home host.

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
   account's rows; setup clubs and each club's admin access are read one club at a time, as that club.
8. Another club's home page takes its club only from the host, looked up again server side, and reads only that club's
   rows as that club; it renders no page of the deployment's club.
9. Caches added here are keyed by club (the page per club and language, the surface memo per club); rate-limit keys
   and stats markers carry the club's slug.

## Turning it on (owner steps; not done here)

PR #424 is live with `MULTI_CLUB=on` on production. This update needs no migration and no new setting to keep working:

1. Deploy. With the flag on, at once: setup clubs in their people's lists, per-club admin tools in the app, per-club rate
   limits, surface memos and stats markers, and another club's home page on its host (when `TENANT_ROUTING` is `shadow`
   or `enforce` and the host's DNS points at this deployment). Check the logs for `[club-website] failed` and
   `[app-api] could not list the clubs being set up`.
2. Expect, once per other club, its stats backfill and points recalculation to run (they never ran for it before).
3. A club's own API host, per club, when wanted: attach `api.<its domain>` to the Vercel project (DNS + TLS), add it to
   `CLUB_API_HOSTS`, add it to the app build's trusted hosts (`VITE_API_HOSTS`) and the app's CSP, and redeploy. Check
   `https://api.<domain>/api/v1/app/clubs/<slug>/config` answers before adding it.
4. Each club's custom domain still needs adding to the Turnstile widget's domains for sign-in codes (not needed for the
   home page, which has no sign-in).

**Rollback:** unset `MULTI_CLUB` (or set it to anything but `on`) and redeploy: every path returns to one club per
deployment at once, including the six decisions. To undo only decision 6, remove the host from `CLUB_API_HOSTS`. Data
left behind is harmless: per-club markers (`…@<slug>` rows in `player_settings`), per-club `rate_limits` rows (expire
within a day), owner invites applied as roles in setup clubs (ordinary `club_roles` rows). Migration 0071 can stay;
to remove it: `DROP FUNCTION player_clubs_of(integer);`.

## Deliberately not done

- The deployment's own website pages and the admin portal for another club (decisions 1 and 3 above say why and what
  it would take).
- No change to social/market cross-club functions; no migration.
- No change to Vercel, Neon, DNS or env vars.

## Known limits

- With the flag **off**, scheduled jobs for other active clubs of the region (if any exist) still use the deployment's
  `NEXT_PUBLIC_SITE_URL` and brand (onboarding plan O-1). The flag fixes this; documented and tested both ways.
- The directory's member counts for other clubs stay `null` under row-level security (safe, less informative).
- A deep link to an invite of another club, opened before the list or directory was read, asks the home host first.
- Another club's home page has no content of its own yet (W2), no prices and the deployment's favicon.
- Setup clubs: only the 25 newest of the region are checked per list.
- **Payments for another club (found while doing this, not changed):** the Stripe account is per deployment
  (`STRIPE_SECRET_KEY`, `STRIPE_CONNECT_ACCOUNT`, `lib/payments/stripe-client.ts`), and `clubs.config` hands every club
  the deployment's publishable key. A club with `payment_mode = online` served here would take card payments on the
  deployment club's Stripe account. Keep other clubs on `free`/`offline` until payments move to per-club settings (W2).

## Tests

- `apps/web/tests/multi-club.test.ts`: the flag matrix, host routing on/off, looped jobs, brand/terms/address on/off;
  over HTTP on Postgres with two clubs on one deployment under `TENANT_SCOPE=enforce`: flag off = old behaviour,
  unknown/suspended/other-region/setup 404, per-club config and modules, join writes only that club, private club,
  per-club roles, join requests, polls, directory, club list, scheduled jobs, row-level security on explicit ids,
  migration 0071's grants and a row-for-row rehearsal.
- The same file (2026-12-19): per-club markers and surface memos, the club API host rules and its routing, the home-page
  rewrite rule; over HTTP: setup clubs in their owner's list (invite applied, flag off unchanged), per-club admin tools
  and `webAdmin`, per-club rate-limit keys and allowances, per-club stats markers, the verified API host in config, list
  and directory, and another club's home page (its own name, play days and app link, nothing of the deployment's club;
  404 on every other host, and flag off).
- `apps/app/tests/club-apis.test.ts`: the app's per-club API choice, the trusted-host fallback, and when the "Club admin"
  button shows (`opensWebAdmin`).
- Playwright walkthrough at phone width (mocked API, `VITE_NAV_V2=1`): directory → not a member → Join → club page, with
  the flag on; the same club with the flag off and a club that 404s → its own website.
- Playwright render of another club's home page at 390 px, English and Vietnamese (2026-12-19).
