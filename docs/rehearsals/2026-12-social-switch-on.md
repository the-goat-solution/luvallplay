# Rehearsal: switching Social on for Three Wolves, and the moderation drill (W10 rows 10.5 and 10.10)

**Date:** 1 Dec 2026. **Where:** a scratch database and a local copy of the built app on this machine (Postgres 16.15, Node 22, a headless browser). **Not** `tw-test.luvallplay.com`: that site is unreachable from the sandbox this ran in, so everything below is a local stand-in. Nothing contacted Vercel, Neon, Stripe, an email provider or a push service; email was captured in memory and the browser was allowed to reach this machine only.

## In plain English

**What was tested.** Two things the owner does on submission day, and one thing that has to work afterwards.

1. **The switch.** Social is off for every club unless two things are both true: the club's id is in the setting `SOCIAL_PILOT_TENANTS`, and the club's own "social" and "moderation" switches are on in the database. We ran the app both ways with the real Three Wolves club.
2. **The reports.** We filed one report of every kind the app allows (all 10 reasons on posts, plus a comment, a profile, an Arena note, a pair name, a profile photo and a Gallery photo) and checked who is emailed and which queue each one lands in.
3. **The clock and the moderators' actions.** We checked the reminder at three quarters of the deadline (18 hours; 9 hours for serious reports), the move to Luvallplay's queue when the deadline passes, and hide, restore, suspend and lift from both queues, each leaving a record.

**Result: everything that can be tested on one computer passed (66 of 66 drill checks, the two store-review journeys APP65 and APP70, and all 61 web journeys).** One small gap was found and fixed: a check script that would have reported a correct switch-on as a problem (see "Defects and observations"). One thing the owner must know: **the automatic alert goes only to the addresses in `PLATFORM_MODERATOR_EMAILS`, not to `SAFETY_CONTACT_EMAIL`** (details below).

**What this cannot show, and must be checked on the real test site or production:**

| Still to check | Why it could not be checked here |
|---|---|
| A real email arrives at every address in `PLATFORM_MODERATOR_EMAILS` (and at the safety mailbox, if it is in that list or the lead reads it) | Here email is captured in memory, never sent. Real delivery, spam folders and the sender domain only show on the real site |
| The deadlines job really runs every 30 minutes on Vercel | Here the job was called by hand. Vercel Cron's timing is Vercel's: an alert can come up to about 30 minutes after 75% of the time |
| `SOCIAL_PILOT_TENANTS`, `PLATFORM_MODERATOR_EMAILS`, `SAFETY_CONTACT_EMAIL`, `MODERATION_KEKS`, `CRON_SECRET`, `RESEND_API_KEY` and `EMAIL_FROM` are set in Vercel for Production, and the deployment was redeployed after the last change | Vercel is unreachable from here. Check Admin, Setup check |
| The app's database login can write the moderation tables on the real database, and the owner role of the `SECURITY DEFINER` functions sees every club (`rolbypassrls`; open item 3 in the social-moderation migration note) | The local database's owner is a superuser; the real one is not |
| The app screens (Club feed card, Join, report sheet) against the real API host | The two store-review journeys ran against this machine's copy |
| The production id of Three Wolves | It is `1` on a fresh local database. **Do not assume it is 1 in production**; look it up (steps below) |

## What is and is not production-faithful

Social's gate reads `VERCEL_ENV` (`lib/juniors/switch-rule.ts`). The two things that open Social in production are the pilot list and the club's own rows; the word `SOCIAL_AVAILABILITY` is only listened to when the deployment is provably not production.

- **Not run:** a server with `VERCEL_ENV=production`. On production, email really sends (`lib/side-effects.ts`) and the test inbox route is off, so running it here would try to contact an email provider. Not done.
- **Run, on two servers:** the built app with `SOCIAL_AVAILABILITY` blank (so the only thing that can open Social is the pilot list), `NODE_ENV=production`, and captured email. One server had `SOCIAL_PILOT_TENANTS` empty, the other had the club's id. (The harness's `E2E_OUTBOX=1` is what makes it a non-production deployment to the code; that is why the blank word matters.)
- **Run in the same process as production decides it:** `socialAccess` and `pilotModuleOn` called with `VERCEL_ENV=production` against the real club rows, including the cases a typing mistake would produce (checks A15 to A17). This is the decision the production deployment makes, evaluated without a server.

## The checks

Every row below is one or more lines of the drill's output (full output at the end).

### A. The switch (row 10.5)

| # | Check | Result |
|---|---|---|
| A1 to A4 | Pilot list **empty**, club rows on: `GET /social/me`, `GET /social/feed`, `POST /moderation/reports`, `PUT /moderation/blocks/{id}` | All four refused: `404 module_off` |
| A5 | Same: the club's config the app reads | Lists no `social` and no `moderation`: the app shows no Club feed card |
| A6 | Same: reporting club content outside Social (an avatar; store rule 1.2) | Still taken (201): the safety report does not depend on Social |
| A7 | Pilot list has the club, club rows **off** | Refused: `404 module_off` |
| info | Pilot list has the club, `social` row on, `moderation` row off | Social answered (200). Switch **both** rows on anyway: the club's Admin, Moderation desk belongs to the moderation module |
| A8 to A10 | Pilot list has the club, both rows on | `/social/me` 200, the club listed, `safetyContact` shown, config lists `social` and `moderation` |
| A11, A12 | A member joins (18+, rules) and posts; another member opens the feed | Joined; sees the post in the Club feed |
| A13, A14 | Report a post; block its author | Report 201; block 200 and the author's post leaves the feed |
| A15 | `socialAccess` as production decides it: pilot empty; `SOCIAL_AVAILABILITY=available` (ignored in production, also with a mis-cased `Production`); a slug (`three-wolves`); `01`; `*`; another club's id | **Off** in every one of these |
| A15 | Production, `SOCIAL_PILOT_TENANTS` = the club's id, also with spaces and a second id (` 1 , 999 `) | **On** |
| A16 | Production, club in the list but the club's rows off | Off |
| A17 | `pilotModuleOn("social", id)` empty and listed | false, true |
| journeys | The web journeys, `tests/e2e/journeys.mjs` | **61 of 61 passed** (includes API28 "Social off: every Social and moderation endpoint answers 404 module_off" and API32 moderation) |
| APP65, APP70 | App journeys, `tests/e2e/app.mjs` in `apps/app` | **2 of 2 passed.** APP65: report in two taps, block takes the author's posts out of the feed, Settings lists blocks with the safety contact. APP70: the store-review demo account signs in by email code, finds the Club feed, joins, sees the seeded posts, reports and blocks |
| E1, E2 | `scripts/tenants/verify.mjs` after switch-on | Passes when the club is in the list; still flags rows that are on **without** the list (the half-done switch-on). See "Defects" |

Honest limit: the harness that runs APP65 and APP70 turns Social on with `SOCIAL_AVAILABILITY=available` (APP70's second server adds the pilot list on top of that). So those two journeys prove the screens and flows, and checks A1 to A17 prove the gate. Together they cover 10.5; neither alone does.

### B. One report of every reason and kind (row 10.10)

| Check | Result |
|---|---|
| B1 | All 10 reasons filed on posts (spam, harassment, hate, sexual, violence, self_harm, child_safety, scam, prohibited_item, other): 10 of 10 accepted |
| B2 | Every kind filed: post, comment, profile, Arena note, pair name, avatar, Gallery photo: 7 of 7 accepted |
| B3 | The five serious reasons (hate, sexual, violence, self_harm, child_safety) are marked serious, due in **12 h**, and go to the **platform's** queue. The other five are normal, due in **24 h** |
| B4, B5 | Normal Social reports, Arena notes and Gallery photos go to the **club's** queue (Admin, Moderation). A pair name about a club admin goes to the platform, and a profile photo (avatar) is the platform's only |
| B6 | The `child_safety` report kept a sealed evidence copy (1 row in `moderation_evidence`) |
| B7 | **One email per serious report** (7: five posts, the pair name, the avatar) and **none for the nine normal ones** |
| B8 | Every one went to `PLATFORM_MODERATOR_EMAILS` (here `moderators@e2e.test`) and to nobody else |
| B9 | The emails give report number, reason and deadline and a link to the platform queue; they hold no post words and no person's name, and no club name in the subject or text |
| B10 | Queues: 9 reports in the club's queue, 7 in the platform's |

**Where the alert is recorded.** There is no outbox table in the database. On a real deployment the alert is one email sent by the app's email sender (Resend) to `PLATFORM_MODERATOR_EMAILS`; it is not stored anywhere afterwards. What the database does record is `content_reports.alerted_at` (reminder sent) and `content_reports.escalation_alerted_at` (past-deadline notice sent). Here the email was read back from the captured in-memory outbox (`/api/dev/outbox`). If a send fails, a serious report is still taken (the failure is logged as `[moderation] the serious-report email failed`) and the deadlines job tells the moderators again at 9 hours.

**Who is NOT emailed automatically.** `SAFETY_CONTACT_EMAIL` (safety@luvallplay.com) is only the address the app and website *show* to people ("Report a safety concern"). The app sends no alert to it. The people who see alerts are the ones in `PLATFORM_MODERATOR_EMAILS` (task 10.1: check it holds both the lead and the backup). For safety@ to hear about a report, that address must also be in `PLATFORM_MODERATOR_EMAILS`, or the lead and backup must forward. A club's `ALERT_ADMIN_EMAILS` is never used for these.

**Not alerted at filing.** A normal report sends no email when filed: it waits in the queue and is emailed at 75% (and again if it goes past its deadline). That is the design (`lib/moderation/alerts.ts`).

### C. The deadlines job (row 10.10)

Two ways, because the job takes a clock: (1) the real URL `/api/cron/moderation-deadlines` with the scheduler's secret, on reports whose times were moved back in the database; (2) the job function called with a faked clock, to the millisecond. Nothing was faked in the code under test.

| Check | Result |
|---|---|
| C1 | The cron URL answers 401 without the scheduler's secret |
| C2, C3 | Normal report at 17 h 59 m of 24 h: **not** alerted. At 18 h 01 m: alerted (`alerted_at` set), still in the club's queue |
| C4 | Normal report at 24 h 01 m: moved to the platform's queue, and `escalation_alerted_at` set |
| C5, C6 | Serious report at 8 h 59 m of 12 h: not alerted. At 9 h 01 m: alerted |
| C7 | One email, to the moderators only, listing exactly the reports that crossed a line ("Close to their deadline": three; "Past their deadline": one) and none of the two that had not |
| C8 | A second run straight after: 0 escalated, 0 alerted, no email (each report is told once) |
| C9 to C12 | Faked clock, serious: created + 8 h 59 m 59.999 s not alerted; **+ 9 h exactly alerted**. Normal: + 17 h 59 m 59.999 s not alerted; **+ 18 h exactly alerted** |
| C13, C14 | Normal at + 23 h 59 m 59.999 s: still in the club's queue. **At + 24 h exactly: moved to the platform's queue**, moderators told |
| C15 | The job decides nothing: no `moderation_actions` row and the post stays visible (a moderator decides) |
| C16 | With `PLATFORM_MODERATOR_EMAILS` unset: reports still move, nothing is marked, nothing is sent (the log gets a warning with counts only) |

### D. Hide, restore, suspend, lift (row 10.10), driven in a real browser as the club's owner

| Check | Result |
|---|---|
| D1, D2 | **Club desk** (Admin, Moderation), Hide: the post is hidden and leaves the feed. One `moderation_actions` row (the owner as actor, `club_id` = Three Wolves) and one `admin_audit_log` row `moderation.hide` naming `report:<number>` only |
| D3, D4 | Club desk, Restore from the handled list: visible again; second action row `restore`; audit row `moderation.restore` |
| D5 | The club desk has **no suspend**: the button is absent and the action is refused (`forbidden`). A club's own tool for a person is "Switch off in this club" (a club ban); suspending is the platform's alone |
| D6 | **Platform queue** (`/admin/platform/moderation`) opens for the platform owner and lists the serious reports |
| D7, D8 | Platform, Hide then Restore: states change; action rows have an empty `club_id` (a platform decision); audit rows written |
| D9 | Platform, **Suspend 7 days**: a `player_suspensions` row ending in 7 days, a `suspend` action row, an audit row |
| D10, D11 | The suspended author's feed answers `403 suspended`; after **Lift** the feed answers 200 again; `unsuspend` action and audit rows |
| D12 | Club desk, Hide on an Arena note: the note is taken off the board, action and audit rows written |
| D13 | The admin audit log holds none of the post words, names or the drill's text |
| info | A suspended person can still file a report (by design) |

## Defects and observations

| # | What | Status |
|---|---|---|
| 1 | **`scripts/tenants/verify.mjs` would call a correct switch-on a problem.** It reported "hidden modules switched on: moderation, social" for any club whose social and moderation rows are on, because it did not know the pilot list. That is exactly the state after the owner's steps below (the harness notes the same in `scripts/e2e/env.mjs`). The check exits non-zero, so a "run verify.mjs afterwards" step would have failed on submission day for the wrong reason | **Fixed** (small, safe): the rows count as expected when the club is in `SOCIAL_PILOT_TENANTS` (or `MARKET_PILOT_TENANTS` for the Marketplace; Moderation when either lists it). Rows that are on without the list are still flagged. Covered by drill checks E1 and E2 |
| 2 | **Admin cannot switch Social on.** Hidden modules are not offered on Admin, Settings, Modules, and the module rules refuse them, so the club's rows have to be set by SQL (below). Intended (decision AQ), but not obvious | Documented below |
| 3 | **No Admin screen shows a club's id**, so "find it in Admin" is not possible. Use the read-only script or a SQL query below | Documented below |
| 4 | **`SAFETY_CONTACT_EMAIL` receives no alert** (see above) | Observation. Decide who is in `PLATFORM_MODERATOR_EMAILS` (10.1) |
| 5 | **A missing `RESEND_API_KEY` or `EMAIL_FROM` is silent.** `sendModerationAlert` returns false and neither the filing path nor the job logs it (the job only warns when `PLATFORM_MODERATOR_EMAILS` is empty). The job then un-marks the reports and tries again every 30 minutes, with no sign anywhere that nothing is going out | Observation, not fixed (a logging change in the alert path; a short follow-up). On submission day check that Setup check shows "Email (Resend)" green |
| 6 | The alert emails' HTML layout carries the deployment's own club logo, name and city in its header and footer (every email the app sends does). It is branding, not report content: the subject and plain text name no club | Observation |
| 7 | With the `moderation` row off and `social` on, Social still answers. The club's report desk is then not offered in Admin | Observation: switch both rows on |
| 8 | The earlier full app run on this branch (by another agent) had one failure, `APP41c` (the Vision camera-denied screen), unrelated to Social; it was not re-run here | Not investigated |

## What to do on submission day (the owner's steps)

Everything below is reversible and deletes nothing. Do 1 to 3 once; 4 checks it.

**1. Find Three Wolves' tenant id. Do not guess it.** No Admin screen shows it. Either:

- from `apps/web` in the repo, with Production's database URL (read-only; it changes nothing without `--reconcile`):
  `POSTGRES_URL='<production database url>' node --import ./tests/register.mjs scripts/tenants/verify.mjs`
  and read the line `Clubs: three-wolves (id N, ...)`; or
- in the Neon SQL editor, production branch: `SELECT id, slug, name FROM tenants ORDER BY id;` and read the row whose `slug` is `three-wolves`.

Write the number down. The rest of this page calls it `N`. (Locally it is 1; production may differ.)

**2. Turn on the club's two switches (SQL, Neon SQL editor, production branch).** This looks the club up by its slug, so no number is typed:

```sql
INSERT INTO tenant_modules (tenant_id, module_id, enabled, enabled_at, updated_at)
SELECT t.id, m, TRUE, now(), now()
FROM tenants t, unnest(ARRAY['moderation', 'social']) AS m
WHERE t.slug = 'three-wolves'
ON CONFLICT (tenant_id, module_id)
DO UPDATE SET enabled = TRUE, enabled_at = now(), updated_at = now();
```

Check: `SELECT module_id, enabled FROM tenant_modules WHERE tenant_id = N AND module_id IN ('social','moderation');` shows both `true`. Nothing is visible to members yet: the pilot list is still empty.

**3. Switch Social on.** Vercel, the production project, Settings, Environment Variables: set `SOCIAL_PILOT_TENANTS` to `N` for **Production** (just the number; a slug, `01` or `*` is ignored on purpose), then **redeploy** Production. Environment changes only reach a new deployment. Module switches are cached for up to a minute.

**4. Check it.**
- Admin, Setup check: `MODERATION_KEKS`, "Email (Resend)" and the cron secret are green.
- Run the `verify.mjs` command from step 1 again with `SOCIAL_PILOT_TENANTS=N` in the same shell: it no longer lists "hidden modules switched on".
- In the app as an ordinary Three Wolves member: Home shows the **Club feed** card; Join works (18+ and the rules); the report sheet and Block are on a post.
- Admin, Moderation (`/admin/moderation`) and `/admin/platform/moderation` open.
- Have a second person report a post of yours (any reason; then Dismiss it in the queue). With a serious reason, check that every address in `PLATFORM_MODERATOR_EMAILS` gets the email.

**The review account.** Owner decision D2 (store plan, 1 Dec 2026): the App Review account is an ordinary **member of Three Wolves on production**, and joins Social like anyone else. (The older option in `docs/plans/store/social-review-notes.md`, a separate `review-demo` deployment, is not used for 1.0.) This rehearsal proved the join-and-report journey (APP70) on a local copy.

**To undo (any time).**
- Fastest, no data touched: empty `SOCIAL_PILOT_TENANTS` in Vercel Production and redeploy. Social disappears for every member.
- Also switch the rows off, if wanted: the *Production database operations* workflow's `social-off` (it leaves `moderation` on while the club's `marketplace` row is on, so the club keeps its report desk for the Marketplace; [`2026-12-market-switch-on.md`](./2026-12-market-switch-on.md)). With no Marketplace, it is the same as `UPDATE tenant_modules SET enabled = FALSE, updated_at = now() WHERE tenant_id = N AND module_id IN ('social', 'moderation');`
- Posts, profiles, reports and records are kept; they are out of sight until Social is switched on again.
- To end one person's access instead, suspend them from `/admin/platform/moderation`.

## How to run it again

```
# once: apps/web built for the harness, a local Postgres on port 5432 (user postgres, password postgres)
E2E_BUILD=1 pnpm --filter web build
cd apps/web
NODE_PATH=$(npm root -g) E2E_PG_URL=postgres://postgres:postgres@localhost:5432 \
  node --import ./tests/register.mjs scripts/rehearsal/social-drill.mjs
```

It starts its own database (`tw_e2e`) and servers on ports 3100 to 3102, prints PASS or FAIL per check and exits 0 only if all pass (about two minutes). Other runs in this rehearsal:

| Command | Result |
|---|---|
| `node --test --test-concurrency=1 --test-timeout=240000 tests/e2e/journeys.mjs` (`apps/web`, after the build above) | 61 of 61 passed (87 s) |
| `node --test --test-concurrency=1 --test-timeout=600000 --test-name-pattern="APP65\|APP70" tests/e2e/app.mjs` (`apps/app`, after `pnpm --filter app build`) | 2 of 2 passed (16 s) |
| `node --import ./tests/register.mjs --test tests/social-switch.test.ts tests/moderation-queue.test.ts tests/moderation-reports.test.ts` (`apps/web`) | 92 of 92 passed |
| `scripts/rehearsal/social-drill.mjs` | 66 of 66 checks passed |

## The drill's output

```

== A. The switch-on (row 10.5) ==
Three Wolves is tenants.id 1. Server "pilot empty" :3101, server "pilot = 1" :3102. Both run with SOCIAL_AVAILABILITY blank.
PASS  A1 pilot list empty, club row ON: GET /social/me is refused
        404 {"error":"module_off"}
PASS  A2 same: the feed is refused
        404 {"error":"module_off"}
PASS  A3 same: filing a Social report is refused
        404 {"error":"module_off"}
PASS  A4 same: blocking a Social profile is refused
        404 {"error":"module_off"}
PASS  A5 same: the club's config the app reads lists neither social nor moderation (no Club feed card, no tab)
        modules: arena, bank-matching, calendar-sync, card-payments, casual-play, court-board, day-requests, donations, finance, gallery, home, integrations, memberships, messages, payments-to-check, people, play-days, round-robin, settings, shop, vision, website
PASS  A6 same: a report about club content outside Social (an avatar; store rule 1.2) is still taken (201)
        201 {"ok":true}
PASS  A7 pilot list has the club, club row OFF: refused
        404 {"error":"module_off"}
        (info) pilot on, social row ON but moderation row OFF: {"status":200}
PASS  A8 pilot list has the club, both rows ON: Social answers
        200 clubs=[1]
PASS  A9 same: /social/me carries the published safety contact (SAFETY_CONTACT_EMAIL)
        safetyContact=safety@e2e.test
PASS  A10 same: the club's config lists social and moderation (Club feed card shows)
        modules: arena, bank-matching, calendar-sync, card-payments, casual-play, court-board, day-requests, donations, finance, gallery, home, integrations, memberships, messages, moderation, payments-to-check, people, play-days, round-robin, settings, shop, social, vision, website
PASS  A11 same: a member can Join (18+, rules) and has a profile
        publicId=4Hjrb3fERhRO
        (info) a member who has not joined yet reads the feed: 200
PASS  A12 same: another member sees the first post in the Club feed
        200, 1 posts
PASS  A13 same: report works (201)
        201
PASS  A14 same: block works, and the blocked author's post leaves the feed
        block 200
PASS  A15 socialAccess(VERCEL_ENV=production, pilot empty), club row on → off
        off (module_off)
PASS  A15 socialAccess(production, pilot empty, SOCIAL_AVAILABILITY=available (the word is ignored in production)), club row on → off
        off (module_off)
PASS  A15 socialAccess(VERCEL_ENV=Production (wrong case, counts as production), word=available), club row on → off
        off (module_off)
PASS  A15 socialAccess(production, SOCIAL_PILOT_TENANTS=1), club row on → ON
        ON
PASS  A15 socialAccess(production, SOCIAL_PILOT_TENANTS=" 1 , 999 " (spaces, two ids)), club row on → ON
        ON
PASS  A15 socialAccess(production, SOCIAL_PILOT_TENANTS=three-wolves (a slug)), club row on → off
        off (module_off)
PASS  A15 socialAccess(production, SOCIAL_PILOT_TENANTS=01 (leading zero)), club row on → off
        off (module_off)
PASS  A15 socialAccess(production, SOCIAL_PILOT_TENANTS=* (wildcard)), club row on → off
        off (module_off)
PASS  A15 socialAccess(production, SOCIAL_PILOT_TENANTS=2 (another club)), club row on → off
        off (module_off)
PASS  A16 production, pilot has the club but the club row is OFF → off
        off (module_off)
PASS  A17 pilotModuleOn('social', twId) in production: empty → false, listed → true

== B. One report of every reason and every kind (row 10.10) ==

  kind           reason           http  report  severity  queue     due in
  post           spam             201   #3      normal    club      24 h
  post           harassment       201   #4      normal    club      24 h
  post           hate             201   #5      serious   platform  12 h
  post           sexual           201   #6      serious   platform  12 h
  post           violence         201   #7      serious   platform  12 h
  post           self_harm        201   #8      serious   platform  12 h
  post           child_safety     201   #9      serious   platform  12 h
  post           scam             201   #10     normal    club      24 h
  post           prohibited_item  201   #11     normal    club      24 h
  post           other            201   #12     normal    club      24 h
  comment        harassment       201   #13     normal    club      24 h
  profile        spam             201   #14     normal    club      24 h
  arena_note     harassment       201   #15     normal    club      24 h
  pair_name      hate             201   #16     serious   platform  12 h
  avatar         sexual           201   #17     serious   platform  12 h
  gallery_photo  other            201   #18     normal    club      24 h
PASS  B1 every reason filed (10 reasons on posts), HTTP 201
        10 post reports
PASS  B2 every kind filed: post, comment, profile, arena_note, pair_name, avatar, gallery_photo, HTTP 201
PASS  B3 serious reasons (hate, sexual, violence, self_harm, child_safety) are serious, due in 12 h, in the platform queue; the rest normal, 24 h
PASS  B4 a normal Social report goes to the club's queue
PASS  B5 Arena note (normal) → club queue; pair name about a club admin (Adam) → platform; avatar → platform only; Gallery photo → club queue
        arena_note=club pair_name=platform avatar=platform gallery_photo=club
PASS  B6 the child_safety report kept sealed evidence (1 row)
        moderation_evidence rows: 1
        (info) reports with reporter words sealed: 0 (none were given)

  Emails captured on the server that took the reports (7):
   to=moderators@e2e.test  subject="Serious report to review: #5 hate"
   to=moderators@e2e.test  subject="Serious report to review: #6 sexual"
   to=moderators@e2e.test  subject="Serious report to review: #7 violence"
   to=moderators@e2e.test  subject="Serious report to review: #8 self_harm"
   to=moderators@e2e.test  subject="Serious report to review: #9 child_safety"
   to=moderators@e2e.test  subject="Serious report to review: #16 hate"
   to=moderators@e2e.test  subject="Serious report to review: #17 sexual"
PASS  B7 one email per serious report (7: 5 posts, the pair name, the avatar) and none for the 9 normal ones
        7 emails, 7 serious reports
PASS  B8 every one goes to PLATFORM_MODERATOR_EMAILS (moderators@e2e.test) and to nobody else (not the club's ALERT_ADMIN_EMAILS, not the reporter, not safety@e2e.test)
PASS  B9 emails name the report number, reason and deadline, never the content, a person or a club
        checked the subject, plain text and HTML for the drill's words and the people's names, and subject and plain text for the club's name (the HTML layout's footer wears the deployment's own club name, as every email it sends does)
   sample email text:
     | Serious reports filed (due within 12 hours)
     | Report #9: child_safety, due 2026-12-01 18:43 UTC
     | 
     | http://localhost:3102/admin/platform/moderation
PASS  B10 queues: 9 reports in the club's (Admin → Moderation), 7 serious in the platform's
        club=9 platform=7

== C. The deadlines job (row 10.10) ==
PASS  C1 the cron URL refuses a caller without the scheduler's secret (401)
        401
        cron answer: {"ok":true,"reports":4,"escalated":1,"alerted":3,"sent":true,"photoSweep":{"ran":true,"checked":0,"deleted":0}}
PASS  C2 a normal report at 17 h 59 m (under 75% of 24 h) is not alerted
PASS  C3 a normal report at 18 h 01 m is alerted (alerted_at set), still in the club's queue
        alerted_at=2026-12-01T06:43:19.305Z
PASS  C4 a normal report past 24 h moves to the platform's queue and is told about (escalation_alerted_at set)
        queue=platform
PASS  C5 a serious report at 8 h 59 m (under 75% of 12 h) is not alerted by the job
PASS  C6 a serious report at 9 h 01 m is alerted
        alerted_at=2026-12-01T06:43:19.305Z
   job email(s): to=moderators@e2e.test subject="4 reports close to or past the deadline"
PASS  C7 exactly one email, to the platform moderators only, listing the three reports (#4, #10, #7)
   job email text:
     | Close to their deadline
     | Report #4: harassment, due 2026-12-01 12:42 UTC
     | Report #7: violence, due 2026-12-01 09:42 UTC
     | Report #10: scam, due 2026-12-01 06:42 UTC
     | 
     | Past their deadline: moved from a club's queue to the platform's
     | Report #10: scam, due 2026-12-01 06:42 UTC
     | 
     | http://localhost:3102/admin/platform/moderation
PASS  C8 a second run straight after changes nothing and sends nothing
        {"ok":true,"reports":0,"escalated":0,"alerted":0,"sent":false,"photoSweep":{"ran":false}}
PASS  C9 clock = created + 8 h 59 m 59.999 s: the serious report is not alerted
PASS  C10 clock = created + 9 h exactly (75% of 12 h): alerted
PASS  C11 clock = created + 17 h 59 m 59.999 s: the normal report is not alerted
PASS  C12 clock = created + 18 h exactly (75% of 24 h): alerted
PASS  C13 clock = created + 23 h 59 m 59.999 s: the normal report is still in the club's queue
PASS  C14 clock = created + 24 h exactly: it moves to the platform's queue and the moderators are told (nothing about the content is decided)
        {"escalated":1,"alerted":1,"sent":true}
PASS  C15 the job decided nothing: no moderation_actions row and the post is still visible
PASS  C16 with PLATFORM_MODERATOR_EMAILS unset the job still moves reports and says it sent nothing (and warns in the log)
        {"escalated":0,"alerted":0,"sent":false}

== D. Hide, restore and suspend from both queues, in the browser (row 10.10) ==
PASS  D1 club desk, Hide: the post is hidden and has left the feed
PASS  D2 club desk, Hide: one moderation_actions row (actor = the owner, club_id = Three Wolves) and one audit row naming the report only
        [{"actor_id":1,"target_type":"post","target_id":2,"action":"hide","club_id":1}] audit={"action":"moderation.hide","target":"report:3","meta":{"id":3,"op":"hide","outcome":"ok"}}
PASS  D3 club desk, Restore (from the handled list): the post is visible in the feed again
PASS  D4 club desk, Restore: a second moderation_actions row (restore) and an audit row
        hide,restore audit={"id":3,"op":"restore","outcome":"ok"}
PASS  D5 the club desk cannot suspend anyone (button absent; the action itself is refused as 'forbidden')
        {"ok":false,"code":"forbidden"}
PASS  D6 platform queue opens for the platform owner and lists the serious reports
PASS  D7 platform, Hide: the post is hidden; moderation_actions row has club_id NULL (a platform decision); audit row written
        [{"actor_id":1,"target_type":"post","target_id":4,"action":"hide","club_id":null}]
PASS  D8 platform, Restore: visible again, restore row and audit row written
        hide,restore
PASS  D9 platform, Suspend 7 days: a suspension row (about 7 days), a moderation_actions row, an audit row
        until in 7 days; actions=suspend
PASS  D10 the suspended author is shut out of Social (the feed answers 403 suspended)
        403 "suspended"
        (info) a suspended person filing a report: 201 (reporting stays open to them by design)
PASS  D11 platform, lift the suspension: the feed answers again (200), an unsuspend row and an audit row
        /social/feed 200; actions=suspend,unsuspend
PASS  D12 club desk, Hide on an Arena note: the note is taken off the board, action and audit rows written
PASS  D13 the admin audit log holds no post words, names or drill text

== E. The tenants check the owner runs after switching on (scripts/tenants/verify.mjs) ==
PASS  E1 rows ON and the club in SOCIAL_PILOT_TENANTS: verify.mjs does not call it a problem
        Row-level security: 70 club-owned tables, 0 problem(s).
PASS  E2 rows ON but the club NOT in the list: verify.mjs still flags it (the half-done switch-on is caught)
        - three-wolves: hidden modules switched on: moderation, social

== Summary ==
66 of 66 checks passed.
exit 0
```
