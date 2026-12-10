# Club onboarding: a new club in four screens, with its players imported from a spreadsheet (lane O)

> Phase 1 (research and design) and phase 2 (the MVP) of one run, 1–2 Dec 2026, branch `club-onboarding` from `main` @ `8b4312d4`.
> No person was available while this was written: every decision is a **Ruling** line with what it costs if it is wrong.

**The owner's request (verbatim):** "Create an onboarding flow for new club to join, this should be done on web with the questions and setup and uploads that they'd like to do. I think we can do a simple data migration from spreadsheet to import players and their data to Luvallplay using a simple AI model. Make it as easy and as intuitive as possible with the fewest steps so that I can get new clubs started."

**Goal:** the owner (a platform admin) starts a new club on the web in at most four screens: the questions, the look and play days (with uploads), the players from the club's own spreadsheet, and a launch page that says exactly what is left. Everything is saved as you go.

---

## 1. How a club exists today (what was read)

| Piece | Where | What it means for a new club |
|---|---|---|
| The club row | `tenants` (platform table): slug, name, `status` (`setup` · `active` · `suspended` · `closed`), country, region, timezone, currency, languages, sports, `payment_mode` (`free` · `offline` · `online`), `theme` (scheme or imported brand, `logoUrl`, `fonts`), `terms` (short name, contact email, place, club words) | One row. `status = 'setup'` already exists for a club being set up |
| Modules | `tenant_modules` (club-owned): one row per module with its `settings` (play-days, memberships, round-robin, donations) | `packages/modules` registry; `canTurnOn`, `withRequirements` |
| Settings | `club_settings` (club-owned key/value), `pricing_plans` (club-owned, Three Wolves-shaped plan ids), `club_plans` (Luvallplay plan, `nz-badminton-free`) | `parseClubConfig` (`packages/core/src/club-config.ts`) reports every missing value as a "problem" |
| People | `players` (global account, email unique, phone sealed beside the plain column: `lib/pii/contact.ts`), `club_members` (club-owned membership of the account), `club_roles` (owner/admin/coach, still the source of admin access), `admin_invites` (club-owned, applied at the person's first sign-in, `lib/admin-roles.ts`; **no email is sent by an invite**) | An import makes accounts by email and adds them to the club |
| Memberships | `memberships` (club-owned; `plan`, `day`, `period_start/end`, `status`; `user_id` linked by trigger from the email, migration 0005) | Monthly/quarterly cycles from the club's `memberships` settings |
| Play days | `sessions` (club-owned, one row per date) | A weekly template becomes dated rows |
| Seeds that already make a club | `apps/web/scripts/db/seed-five-foxes.mjs`, `seed-review-demo.mjs` | Same columns reused (`writeClub`, `moduleRow`); same production refusal (`productionReasons`, `stepElevenLive`) |
| Welcome emails | `players.created_via = 'member_import'` + Admin → Players "Send welcome emails" (`lib/welcome-emails.ts`), on the club's own deployment | The import marks new accounts this way and sends nothing |

**How one deployment serves one club (read in `lib/tenant-settings.ts`, `lib/tenant-routing.ts`, `lib/app-api.ts`, `lib/database.ts`):**

- `TENANT_SLUG` names the deployment's club; production must also set `TENANT_SCOPE` and `CLUB_SETTINGS_SOURCE` (any club but Three Wolves must use `database`). The scoped database role (`luvallplay_app`, row-level security from migration 0007) sees only `app.tenant_id`'s rows; `runAsClub(slug, fn)` (`lib/tenant-context.ts`) switches the club for one piece of work, and the scoped pool looks the club up per call.
- The app API answers `/api/v1/app/clubs/{club}/…` only for the deployment's own club (`club_not_found` otherwise). `apiBaseForRegion` points every club of a region at one host (`API_BASE_<REGION>`), and the players' app trusts only `VITE_API_BASE`, `VITE_API_HOSTS` and `api.luvallplay.com`. **So the players' app cannot reach a second club yet** (store review notes reached the same conclusion with `review-demo`).
- Host routing (`TENANT_ROUTING`) refuses a host of another club in the same region: one club per deployment until Phase 3 step 11.
- Scheduled jobs run on each deployment for **every active club of the region** (`regionClubs`, status `active` only), each inside `runAsClub`. Emails they send build links from `NEXT_PUBLIC_SITE_URL` (`lib/email-layout.ts getSiteUrl`), i.e. the deployment's own address, not the club's.
- **The rule from the audit and the build plan (§9.2, lane T): no second club's rows in the shared production database until step 11 is live and quiet (`TENANT_SCOPE=enforce` with `APP_DATABASE_URL`).** Production runs `shadow` today.

## 2. The simplest path that really works (decisions)

- **Ruling R1 — where:** the wizard is in the platform console of the existing admin, `/admin/platform/clubs` (apps/web), not a public self-serve page on luvallplay.com. Only platform admins can open it (`adminPathAllowed` already gives `/admin/platform/*` to platform admins only). *Cost if wrong: low.* All logic lives in `packages/core/src/onboarding` and `apps/web/lib/onboarding`; a public "Start your club" (build plan §7.2) can call the same functions once sign-up, abuse limits and the §11.3 gates exist.
- **Ruling R2 — save as you go without touching club data:** answers are saved in one new **platform** table, `club_onboardings` (migration `0036_club_onboardings`), one row per club being set up: the answers (JSON), the step reached, the import's column mapping (never the rows), and, once created, the club's id (`club_id`, not `tenant_id`: it is a platform table). Nothing club-owned is written before **Create**. *Cost if wrong: one small additive table and its rehearsal.*
- **Ruling R3 — the production gate:** creating the club and importing are refused on production (`VERCEL_ENV=production`) unless `TENANT_SCOPE=enforce` **and** `APP_DATABASE_URL` is set: the exact rule the seeds use (`stepElevenLive`). Drafts, uploads, mapping and the import preview work everywhere. Off production (preview, local) creation is allowed. *Cost if wrong: none for safety; the owner can prepare clubs today and press Create the day step 11 is live.*
- **Ruling R4 — a new club is created in `status = 'setup'`:** the scheduled jobs skip it, so no reminder or roster email goes out under another deployment's address. Going live (`active`) is a launch-checklist item, **not a button** (open item O-1). *Cost if wrong: the club gets no automatic reminders until it is switched; the admin, play days, bookings, imports and sign-in all work in `setup`.*
- **Ruling R5 — one deployment per club, made by hand, with the wizard writing the checklist:** until the API and the web serve several clubs per deployment, each club needs its own Vercel project from this repository (root `apps/web`) on the shared database. The launch screen prints the exact settings (below) and a copyable `vercel` CLI script; the owner runs it. *Cost if wrong: about 15 minutes of manual work per club; replaced by nothing once multi-club reads land (then only `tenants.custom_domain` / the subdomain matters).*
- **Ruling R6 — the players' app is not promised for a new club yet.** Players of the new club use its website at `https://<slug>.luvallplay.com` (sign-in, profile, play days). The launch screen says so. *Cost if wrong: a club expecting the app is told on the launch screen, before go-live.*
- **Ruling R7 — four screens:** ① Club (questions) → ② Look & play (logo, colours or one of the 12 schemes, font, modules preset, how they charge, play days, memberships) → ③ Players (spreadsheet → AI mapping → preview → import) → ④ Launch (summary, Create, owner sign-in link, the manual checklist). ③ may be skipped; Create is on ③ (with the import) and on ④. *Cost if wrong: low.* The build plan's 8-step wizard (§7.2) is folded: sign-in is the platform admin's own, "Go global" is off by default (all hidden modules stay off), "Invite" is the owner's email on ①.
- **Ruling R8 — money:** the wizard offers **free** and **cash and bank transfer** (`offline`) only. Card payments need lane W's Stripe Connect (not built for outside clubs). Membership **prices** are not asked: `pricing_plans` and the Settings page are still shaped around Three Wolves' plan ids, so prices are set later. Memberships (on/off, which weekdays, the monthly/quarterly cycle length) are asked because the import needs them. *Cost if wrong: one extra setting screen after launch.*
- **Ruling R9 — the owner:** Create writes an `admin_invites` row (role `owner`) for the owner's email, through the existing `setRoleByEmail` inside `runAsClub` (an existing account gets the role at once). Nothing is emailed at Create. A separate, explicit **Email the owner their sign-in link** button on ④ sends one email (`https://<club host>/login?next=/admin`); it is the only email the wizard sends and it says nothing else. The owner's first sign-in: open the link, enter their email, get the 6-digit code, and the invite makes them owner of that club. *Cost if wrong: low.*
- **Ruling R10 — uploads:** logo (PNG, JPEG or WebP by its first bytes, no SVG, ≤ 4 MB) and font (WOFF2/WOFF/TTF/OTF by its first bytes, ≤ 2 MB) go to the public Blob store under `clubs/new-<id>/` (`lib/onboarding/uploads.ts`). Colours: one of the 12 tested schemes, or the club's own two colours through `importBrand` (automatic contrast). *Cost if wrong: low.*

### Settings the launch screen prints for the club's own Vercel project

| Setting | Value | Why |
|---|---|---|
| Root directory | `apps/web` | same code |
| `TENANT_SLUG` | the club's slug | the club this deployment serves |
| `CLUB_SETTINGS_SOURCE` | `database` | built-in settings are Three Wolves' |
| `TENANT_SCOPE` | `enforce` | row-level security |
| `APP_DATABASE_URL`, `POSTGRES_URL` | production's (the same shared database) | one database per region |
| `NEXT_PUBLIC_SITE_URL` | `https://<slug>.luvallplay.com` | links in emails |
| `REGION` | the club's region (`syd`) | |
| `DEPLOYMENT_HOSTS` | `<slug>.luvallplay.com` | host routing |
| Everything else production has (email, keys, Blob, Turnstile, Sentry) | copied | same platform |
| `CRON_SECRET` | **leave unset** | the jobs run once, from the main deployment, for every active club (unset = refused on production, `lib/cron.ts`) |
| Domain | `<slug>.luvallplay.com` → the project (Vercel → Domains). luvallplay.com's DNS is at Crazy Domains: add `CNAME <slug> → cname.vercel-dns.com.` (or the value Vercel shows) | |

## 3. The spreadsheet import (backend design, six steps)

1. **Context.** A platform-admin action in a server action (no public endpoint): parse an uploaded file, suggest a mapping, preview, then a one-shot import. Synchronous: ≤ 2,000 rows, set-based SQL, well inside a function's time.
2. **Data.** Fields we accept: `email` (required, the identity), `first_name`, `last_name`, `full_name` (split when first/last are absent), `phone`, `membership_plan` (monthly/quarterly), `membership_day`, `membership_start`, `membership_end`, or *not imported*. Invariants: one account per email (`players_email_key`); one `club_members` row per (club, account); a membership is identified by (club, email, plan, start). The rows are never stored; only the mapping is (by the header row's signature).
3. **Failures.** Unreadable file, old `.xls`, too big / too many rows or columns → plain message, nothing done. No email column → mapping screen says so. Per row: missing/invalid email, the same email twice in the file, a deleted account's email, an unreadable date or phone, end before start, a plan we don't know → the row is listed with its error and **skipped**; the rest import. AI: no key, timeout (8 s), refusal, malformed answer, rate limit → the deterministic matcher answers and the screen says "Matched by column names". Database failure mid-import → one transaction, nothing written, "try again".
4. **Authorization.** Platform admins only (proxy + `adminPathAllowed`); every action re-checks with `requireFreshAdminActor` (a code within the last five minutes for Create and Import). Writes to club-owned tables run inside `runAsClub(<new slug>)`, so under `enforce` row-level security limits them to the new club; every statement also names the club explicitly. Uploads: `rateLimit` per admin (30 analyses / 10 min).
5. **Idempotence.** Accounts `INSERT … ON CONFLICT (email) DO NOTHING`; existing accounts only get *empty* names filled (never overwritten, never a phone changed); `club_members … ON CONFLICT DO NOTHING`; memberships `NOT EXISTS` on (club, email, plan, start). Importing the same file twice changes nothing and reports "0 new". Concurrent double-press: the transaction takes `pg_advisory_xact_lock` on the club id.
6. **Observability.** One audit row per action (`recordAdminAction`: `platform.club_created`, `platform.club_import` with counts only, never names or emails; `platform.club_owner_link_sent`), a server log line with counts and the mapping source (`ai` / `names`), and the result counts on screen.

**The AI mapping (Claude API).** `claude-haiku-5-5` (the owner asked for a simple model) through `@anthropic-ai/sdk` `messages.parse` with a zod structured output: for each source column, our field (or none), a confidence, and a normalisation hint (date order `dmy`/`mdy`/`ymd`, the phone's country). Sent: the header row and at most 5 rows, with every email, phone and name masked (`j***@***`, digits → `9`, names → initial + `*`), cells cut to 40 characters. Nothing else leaves the server. Key: `ANTHROPIC_API_KEY` (server env only; unset = the deterministic matcher). Tests mock the client; no test calls the API.

- **Ruling R11:** dates in the samples are kept (their shape is the point of the hint); with names, emails and phones masked a sample row doesn't identify anyone. *Cost if wrong: drop dates from the sample; the matcher's own date sniffing still works.*
- **Ruling R12:** roles are never imported from a spreadsheet (owner/admin/coach only through invites). *Cost if wrong: none.*
- **Ruling R13:** CSV (comma, semicolon or tab, UTF-8 with or without BOM) and XLSX (first sheet, through `exceljs`, already a dependency of apps/web: no new parsing library). Old `.xls` is refused with "save it as .xlsx or .csv". *Cost if wrong: low.*

## 4. Build (phase 2) — files

- `packages/core/src/onboarding/` (pure): `countries.ts` (NZ, AU, VN defaults: region, time zone, currency, languages), `draft.ts` (the answers' shape, validation, slug, and the rows a club is made of), `fields.ts` (our fields, the header-synonym matcher), `normalise.ts` (dates, phones, names, plans), `csv.ts`, `mask.ts`, `preview.ts`.
- `packages/db`: migration `0036_club_onboardings`, `schema.ts`, `tenancy.ts` (platform list), `docs/schema/production.sql`, data guard expectations.
- `packages/i18n/src/onboarding.ts`: every word, English and Vietnamese.
- `apps/web/lib/onboarding/`: `store.ts`, `gate.ts`, `create-club.ts`, `spreadsheet.ts` (exceljs), `ai-mapping.ts`, `import-players.ts`.
- `apps/web/app/admin/(console)/platform/clubs/`: list page, `[id]/page.tsx` (the four steps by `?step=`), `actions.ts`, client pieces for the look preview and the import.
- Menu: "New club" in `PLATFORM_CONSOLE_PAGES`.

### As built (2 Dec)

- **Screens:** `/admin/platform/clubs` (list, Start a new club, Remove draft) and `/admin/platform/clubs/<id>?step=1..4`. The steps are the kit's `Tabs` (each has its own address); each form saves on Save, Save and continue, and Back. Step 2's colour picker and step 3's import are the only client code (`LookPicker.tsx`, `PlayerImport.tsx`). Menu: Platform → New clubs.
- **Ruling R14:** after Create, steps 1–2 are read-only (the club's own admin is where it changes); Create can be pressed again ("Finish setting up") and only adds what is missing. *Cost if wrong: low.*
- **Ruling R15:** Import on step 3 creates the club first when it doesn't exist yet ("Create the club and import N players"), so the shortest path is ① → ② → ③ and the launch checklist. *Cost if wrong: low; Create stays on ④ for clubs without a spreadsheet.*
- **Ruling R16:** the `anthropic` service is in the regional services matrix: approved for Sydney, switched off for Hanoi while `ANTHROPIC_API_KEY` is unset (the matcher answers there). *Cost if wrong: none until a Hanoi deployment exists.*
- **Owner settings:** `ANTHROPIC_API_KEY` (server only; optional). Migration `0036_club_onboardings` (after the Marketplace's `0031`–`0035`) through the owner's migration workflow, as `docs/plans/phase-3-runbook.md` §13.4c says (expectations `apps/web/scripts/data-guard/expectations/2026-12-club-onboardings*.json`). Nothing else for drafts; Create waits for step 11.
- **Audit rows of platform actions** (club created, import, owner link, draft removed) are written to the deployment's own club's audit log (Three Wolves, tenant 1), as the other platform actions (platform staff) are. Left as is on purpose; they hold counts and the new club's slug, never names or addresses. A platform audit log of its own is for later.
- **Security review fixes (2 Dec):** the AI sample masks the header row too (a heading that isn't made of usual heading words), every digit and word in other cells, and dates except in the columns the matcher took for membership dates (so a date of birth never leaves); an .xlsx is checked as a zip before exceljs unpacks it (each entry inflated with a 10 MB ceiling, 20 MB in all, `lib/onboarding/zip-guard.ts`); logo and font are recognised by their first bytes (PNG/JPEG/WebP up to 4 MB; WOFF2/WOFF/OTF/TTF up to 2 MB), stored under `clubs/new-<id>/` and only accepted back from that folder of our own store's exact host; a removed draft's files are deleted; the slug is checked on save and every value in the launch script is shell-quoted; separate rate limits for reading a file (30 per 10 min), importing (10 per 10 min) and the owner's link (3 an hour per club).
- **Import scale (measured, Postgres 18):** every new account fires the `players_link_rows` trigger (migration 0005), ten `UPDATE … WHERE lower(trim(email)) = …` over the email-linked tables. With 50,000 bookings and attendance rows a 2,000-row import took 185 s without an index and 0.17 s with expression indexes on `lower(trim(email))`. The same migration adds them (CONCURRENTLY) to attendance, bookings, casual_play_profiles, day_requests, donations, jersey_registrations, memberships, player_absences, session_fill_ins and waitlist; sign-ups get the same saving. Outside the new club an import does exactly what a sign-up does: those addresses' earlier rows in other clubs are linked to the new accounts, and nothing else changes (`tests/onboarding-db.test.ts`).
- **Known limit:** a club's uploaded font is stored and saved in its theme, but the web app's Content-Security-Policy (`font-src 'self'`) only loads fonts from its own host, so the font is not shown on the club's website until that policy names the public Blob host (one line in `apps/web/next.config.ts`, left for the lane that owns the policy).

## 5. Open items (not built here)

- **O-1 (lane T/A):** scheduled emails for a second club are built with the deployment's own `NEXT_PUBLIC_SITE_URL`. Until they use the club's own address, keep new clubs in `setup`. Then switching to `active` is one statement (or a button added then).
- **O-2 (lane T):** the players' app and the API serve one club per deployment; a new club's players use its website until then.
- **O-3 (lane W):** card payments and membership prices for outside clubs.
- **O-4:** a public self-serve "Start your club" on luvallplay.com, reusing these functions, after the §11.3 gates.
  - *Part 1 built (server and console):* migration `0070_self_serve_clubs` (club_onboardings `source`, `applicant_player_id`, `submitted_at`, `terms_version`, `review_note`, statuses `submitted` and `declined`; `platform_readiness_gates`). An application is a draft the signed-in applicant submits (no tenants row); a platform admin approves it (the same Create, then the owner's sign-in link) or declines it with a reason (emailed) under Platform → New clubs. The §11.3 gates are ticked there with an evidence link; `outsideClubGate` refuses every console or approval Create on production until they are (test plan §3.18), and `selfServeGate` keeps the public application closed until `SELF_SERVE_CLUBS=on` and the gates are ticked. Applicants' drafts untouched for 30 days expire in the daily housekeeping. The public `/start` pages are part 2.
