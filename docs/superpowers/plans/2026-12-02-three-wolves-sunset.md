# Sunsetting the Three Wolves members' web pages: everyone into Luvallplay

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development (or superpowers:executing-plans). Each task in §9 is one subagent, one branch, one pull request, test first (superpowers:test-driven-development). Tasks that change what a member sees also run `ui-consistency:finding-patterns` first. Stages 1 to 4a move by themselves (the daily cutover job, the owner's D4, §5); an agent never sets `PLAYER_APP_STAGE` or `PLAYER_APP_CUTOVER` without the owner's word.

Lane P, 2 Dec 2026. Read from `main` at `8b4312d4`. Builds on `docs/plans/phase-4-cutover.md` (the 25 Nov parity check and cutover steps, "phase-4" below) and `docs/superpowers/plans/2026-12-01-store-launch.md` ("store plan"). Where this plan and phase-4 §4.2 differ, this plan wins; phase-4 stays the reference for the session facts (§5 there) and the full list of links (§6 there).

**2 Dec 2026:** the owner answered D1–D5 (§10, verbatim). This plan now records them: dates brought closer (§5), the stages move by themselves once their conditions are met (§5, §3.1), the two member emails are sent by the same job (§7), and members change their phone number in the app (§4 G1).

---

## For the owner, in plain English

**What changes.** Today a Three Wolves member does everything on threewolvesbadminton.org under "My profile". From launch, the same things are done in **Luvallplay**: the iPhone and Android app (once the stores approve it, expected mid-December), or app.luvallplay.com in any browser. The club's public website (news, schedule, sponsors, gallery, joining, booking a casual spot) stays exactly where it is, and so does **Admin** (threewolvesbadminton.org/admin). Only the members' pages move.

**Nothing is copied or lost.** The app and the website already read and write the same database, with the same accounts, memberships, payments and Stripe account. A member signs in to the app with the same email address and finds everything there. Moving is a matter of where people click, not of moving data.

**Nobody has to sign in twice if we can help it.** A member who is signed in on the website and taps "Open in the app" (or, later, any old link) arrives in the app already signed in. That machinery is built and tested; it is switched off until you turn it on.

**It happens in four small steps, and they now happen by themselves** (your answer to D4). A small job on the website looks every morning (8:45 in summer) and moves at most one step when that step's day has come. It never moves on a play day (Wednesday or Friday, or any other day with a session in the calendar), never between 24 December and 4 January, and it emails you and the other platform admins each time it moves.

1. **Invite**: the first morning without play after both stores approve the app (D1: we wait for approval). The website offers the app, and every member gets the invitation email. The old pages still work.
2. **Redirect**: from **Tue 5 Jan 2027**, at least a week after the invitation, and only once 60 out of every 100 members who used their account in the last 30 days are using the app (D4). "My profile" and every old members' link then open the app. Members get a short reminder email 2 to 3 days before, naming the day.
3. **Links**: from **Thu 7 Jan** (2 days after step 2): the club's emails link straight to the app.
4. **Close**: from **Mon 11 Jan** (4 days after step 3): the old pages' machinery stops taking changes. **Remove** from **Mon 18 Jan**: a pull request deletes the old pages from the code (a normal code change, approved as usual). Old links keep working forever by forwarding to the app.

If the 60% isn't there on 5 January, step 2 simply waits (the old pages keep working), and the steps after it keep their spacing.

**The two emails go out by themselves** (D5), in English or Vietnamese by each member's language, once per member, never to a member who turned club emails off or who already uses the app. They come from the website's usual sending address under the name **"Three Wolves Badminton"**, and when a member presses Reply their answer goes to **threewolvesbadminton@gmail.com**. Why not send *from* the Gmail address itself: Gmail tells every mail server in the world to reject mail that says it is from an @gmail.com address but wasn't sent by Gmail (its "DMARC" rule), so our email service (Resend) can't send as it; a Reply-To address is the standard way round, and members don't see the difference.

**Members change their own phone number in the app** (D3): Settings → Your details → Change number, saved the same way as on the website.

**You can stop or steer it at any time**, in Vercel (web project, Production settings, then redeploy): `PLAYER_APP_CUTOVER=hold` freezes it where it is; `PLAYER_APP_STAGE` set to a step number (0 to 4) puts it on that step by hand, and the job then does nothing until you remove it. **Admin → Setup check → "App move"** shows the step, the share of members already in the app, and the next date.

**What you do:** nothing day to day. On approval day Claude sets the store links and the start date, and switches the emails from "practice" to "send" (§9.3). Read the emails the job sends you, and say "hold" if anything looks wrong.

**Built:** step 2's forward of "My profile" (T2.1) and step 4's closing (T4.1) are in (2 Dec), so every step can happen on its date.

**What could go wrong:** the stores are slow before Christmas (then step 1 waits, nothing else breaks; step 2 still comes at least a week after step 1); members are slow to move (step 2 waits for the 60%); a member picks "Hide My Email" with Sign in with Apple and lands in an empty new account (the invitation tells them not to, and a task adds a hint in the app); a member with an old phone can't install the app (app.luvallplay.com works in the same browsers the website needs today).

---

## 1. Goals and non-goals

**Goals**
- Every Three Wolves member uses Luvallplay (store app or app.luvallplay.com) for everything they did under `/profile`, by late January 2027 (the owner's dates, D2).
- No member signs in again because of the move when they were already signed in on the website (the handover), and no member loses a link: every old members' address and every email already sent keeps working by forwarding to the same screen in the app.
- Each step can be undone by the owner alone, in minutes, without a code change.
- Two player UIs become one (decision AO): the website's `/profile` code is deleted.

**Non-goals**
- The public club website (`apps/web` home, news, schedule, sponsors, reviews, gallery, Sanity content) does not move or change, apart from "Get the app" pointers.
- Admin does not move in 1.0 (`www.threewolvesbadminton.org/admin`; `admin.luvallplay.com` is 1.1, store plan W7).
- The API does not move: the app keeps calling `https://www.threewolvesbadminton.org/api/v1/app/**` (`VITE_API_BASE`). Moving it needs a store build and is 1.1 work.
- No data migration. No new database table or column (the stage is one `club_settings` row, `player_app_cutover`; the daily "where used" record and the "email sent" record are `player_events` rows).
- The public join form and casual booking modal stay on the website (Ruling R7).
- Text-message sign-in and Vision passes inside the store apps are not part of this plan (owner's 25 Nov decision; store plan W9).

## 2. What exists today (facts this plan stands on)

| Piece | Where | State on `8b4312d4` |
|---|---|---|
| Members' pages | `apps/web/app/profile/{page,settings,player,arena,leaderboard,wolf-vision,wolf-vision/label}`, `components/profile/**`, `components/arena/**`, `components/leaderboard/**`, `components/match-analyzer/**`, `/api/profile/*`, `/api/arena*`, `/api/wolf-vision/*` | Live; cookie `tw_player` (host-only, 90 days from sign-in) |
| Players' app | `apps/app` (Vercel `luvallplay-app`, `app.luvallplay.com`), native shell `apps/native` (`com.luvallplay.app`) | Live on the web; store builds in review prep (store plan W1–W6) |
| Session handover website → app | `apps/web/app/app-handover/route.ts`, `lib/app-handover.ts`, `app/api/v1/app/auth/handover/route.ts`, app `screens/Handover.tsx`, `lib/handover.ts` | Built 28 Nov (B2), **off** until `PLAYER_APP_URL` is set |
| Sign-in keeps its target (`/signin?next=`) | app `router.tsx`, `lib/next-path.ts` | Built (B3) |
| Turnstile on app sign-in | app `components/Turnstile.tsx` | Built (B1); production key not set (OWNER-CHECKLIST A5 note) |
| Email links to the app | `lib/player-links.ts` (`playerLink`, `linksToApp`) used by `message-notify`, `membership-renewal`, `email.ts:415`, app sign-in email | Built (B4); **this branch gates it on stage 3** (§3) |
| Store buttons, Smart App Banner, email footer store links | `lib/store-links.ts`, `components/GetTheApp.tsx`, `app/page.tsx`, `app/login/page.tsx`, `app/profile/layout.tsx` | Built, hidden until `NEXT_PUBLIC_APP_STORE_URL` / `NEXT_PUBLIC_PLAY_STORE_URL` / `NEXT_PUBLIC_APPLE_APP_ID` are set |
| Universal / app links | `apps/native/ios/App/App/App.entitlements`, `AndroidManifest.xml`, `apps/app/public/.well-known/*` | Built; placeholders filled at release (`release:check`) |
| Push | `lib/push/*` (FCM), store apps only | Paths in pushes are already app paths (`/inbox/12`); nothing to switch |
| Stripe returns | app: `publicAppUrl()` (`apps/app/src/lib/native/public-url.ts`), API fallbacks `lib/app-membership.ts:125`, `lib/app-vision.ts:85`; website: `app/api/profile/membership/portal/route.ts`, `app/api/wolf-vision/pass/route.ts`, card `return_url`s in `components/profile/**` | App returns to the app; website returns to `/profile…` (handled by the stage-2 mapping) |
| Sanity | `apps/studio/schema.ts` | Holds only social links (Facebook, Google review); **no members' links**, nothing to change (R11) |
| Measurement | `player_events` (`app_handover_made`, `app_handover_used`, `apple_signin`, …), `push_devices` (store app with notifications on, by platform), `player_identities` (Apple), `player_sessions` (`user_agent` at creation, `last_seen_at` hourly) | No web analytics on either site; Vercel keeps request logs about an hour (`lib/shadow-log.ts` header) |

## 3. What this branch adds (step 1's enabling code)

One commit, `[lane P]`, nothing visible until the owner sets a value:

- `apps/web/lib/app-cutover.ts` (new, no imports, safe in client components):
  - `cutoverStage()`: reads `PLAYER_APP_URL` and the new `PLAYER_APP_STAGE` (§5). No address: 0. (Changed 2 Dec, §3.1: with the address, `PLAYER_APP_STAGE` 0–4 by hand, else the stage the job stored.)
  - `appScreenFor(pathname, search)`: the phase-4 §6 path mapping as one tested function (website `/profile…` with its query → app screen; only values of the right shape carried over).
  - `handoverHref(screen)`: `/app-handover?to=<screen>`.
  - `playerAppUrl()` moved here from `lib/app-handover.ts` (re-exported there, so callers are unchanged).
- `apps/web/lib/player-links.ts`: emails switch to the app at **stage 3**, not as soon as `PLAYER_APP_URL` is set (R2, R3). Production has no `PLAYER_APP_URL` today (store plan W9 lists it as a pending owner switch), so nothing changes there.
- Tests: `apps/web/tests/app-cutover.test.ts` (new, 31 tests including bad shapes and the handover's own safe-path rule), `tests/player-links.test.ts` (stage rule added; the existing cases run at stage 3).

### 3.1 What the 2 Dec branch adds (the owner's answers)

- **The automatic stages (D4):** `apps/web/lib/cutover-engine.ts` (the rules, pure; `tests/cutover-engine.test.ts`, including the whole run morning by morning), `lib/cutover-run.ts` (the daily run: a lease so one run acts at a time, an `admin_audit_log` row `cutover.stage` / `cutover.pages_move_announced` per move, the platform admins emailed, member emails claimed once each), `lib/cutover-state.ts` (the stored stage in `club_settings` "player_app_cutover"; `currentCutoverStage()` for the rest of the website, remembered a minute per server), the cron `app/api/cron/app-cutover` (19:45 UTC daily, `CRON_SECRET`; only the deployment's own club), and the Setup check line "App move". `cutoverStage()` now means: no `PLAYER_APP_URL` → 0; `PLAYER_APP_STAGE` 0–4 → that; else the stored stage. `playerLink()` and `linksToApp()` became async (they read the stored stage).
- **Where members use their account (T0.2):** `lib/surface-seen.ts`, one `player_events` row (`surface_seen`, detail `web_profile` / `app_web` / `app_ios` / `app_android`) per person, place and club day, written after the response from `app/profile/layout.tsx` and the app API (`lib/app-api.ts`, by the call's `Origin`, only for a call past the access and rate-limit checks). Kept 90 days by the housekeeping rule `surface_seen`, **which deletes only once `HOUSEKEEPING_APPLY=1` is set** (until then it only counts; OWNER-CHECKLIST "Daily housekeeping"); data-map row `account.where-used`. Included in the member's own data export ("appMove").
- **The two member emails (D5):** `lib/cutover-emails.ts` (English and Vietnamese, §7), sent by the run; `player_events` `cutover_email` (detail `<club>:invite` / `<club>:pages_move`) records each one so nobody gets one twice. Review fixes (2 Dec): the run stores its decision before acting (a run that dies never re-moves or names another day); a second run the same day sends only what is left of the day's batch; each email has a Resend idempotency key; a member is given up on after 3 failed tries (`cutover_email_failed`) so one bad address can't hold stage 2; 250 ms between emails, and Resend's 429 or quota stops the day's sends without failing the run; no invitations 24 Dec–4 Jan. Re-review (2 Dec): only a refusal of the member's own address (Resend's 422 about `to`, or an address our check refuses) counts as a try; anything else (a missing `RESEND_API_KEY` or `EMAIL_FROM`, a refused login, an outage, an email that can't be built) stops the day's sends, charges nobody, tells the platform admins once per reason and shows on Setup check ("Member emails stopped: …"); stage 2 also waits while more than 1 in 10 of the members to tell were given up on.
- **Phone number in the app (D3):** `account.phone` (`POST /account/phone`), the app's Settings → Your details → Add/Change number (§4 G1).
- **No migration.**

## 4. Parity: what members do on `/profile`, and where each thing goes

The 25 Nov check (phase-4 §2) found 48 features: 32 same, 5 app-only, 3 partial, 8 missing. Since then the Arena tab count, the shop size guide and photo viewer, the link back to the club site, the leaderboard in the address, `?next=`, the handover and Turnstile were built (28 Nov, lane N), pull-to-refresh exists (`apps/app/src/lib/pull*.ts`), and the app gained Social, Shop as its own page and Sign in with Apple. What is left:

| # | Gap or thing that stays | Today | Owner of the gap | When |
|---|---|---|---|---|
| G1 | Add or change your phone number; confirm it by text | Website: `AccountSections.tsx` DetailsCard saves it unconfirmed (`/api/profile/details`), PhoneCard confirms it by text (reCAPTCHA + Firebase). **App, built 2 Dec (T5.1, D3):** Settings → Your details → Add/Change number (`account.phone`, the same rules: any number that can be a mobile, sealed, a new one unconfirmed) | **Built in app.** Confirming by text stays website-only: text messages need reCAPTCHA, and text sign-in is out of 1.0 (R13), so nothing in the app depends on a confirmed number | Done |
| G2 | First sign-in asks for a phone | Website `login/details` (optional field); **app `/welcome`, built 2 Dec:** the same optional "Mobile number" field, saved through `account.phone` | **Built in app** | Done |
| G3 | Sign in by text message | Website only | **Drop for 1.0** (owner, 25 Nov; nobody needs it: every live account has an email, phase-4 B5) | 1.1 |
| G4 | One-tap "Sign in" button in the code email | Signs in **on the website** even for an app sign-in | **Drop** for app codes: already dropped at stage 3 (`linksToApp`); before that the button still works (it ends on `/profile`, which forwards from stage 2) | Stage 3 |
| G5 | Install guide and "App on home screen" count in Admin → Players | Website only (`InstallGuide.tsx`, `/api/profile/event`) | **Drop** the guide; **replace** the Admin column with "Store app" from `push_devices` (S, T1.6) | Phase 1 |
| G6 | Apple "Hide My Email" makes a new, empty account | App only | **Build in app** (S, T1.5): a hint on the new account's Welcome screen; and the emails warn (§7) | Before phase 1 |
| G7 | Connected apps (access keys, calendar, MCP) | Both; hidden in the **store** builds (store plan "1.0 scope") | **Keep on web app** (`app.luvallplay.com` shows it); tell the few users | — |
| G8 | Vision passes | Website and web app sell them; store apps don't (free until 31 Mar 2027) | **No gap** | — |
| K1 | Public club site, news, sponsors, reviews, gallery, Sanity | Website | **Keep on web** | — |
| K2 | Join a membership / book a casual spot without an account (`MembershipModal`, `BookingModal`, `/api/create-subscription`, `/api/create-payment-intent`, prefill via `/api/profile/me`, `/api/profile/details`) | Website | **Keep on web** (R7) | — |
| K3 | `/login`, `/api/auth/*` (admin sign-in, step-up, public forms) | Website | **Keep on web** (R8) | — |
| K4 | Admin, `/admin/handoff`, the app's "Club admin" button | Website | **Keep on web** | — |
| K5 | `/renew-membership?token=` (one-time membership reminders), `/api/profile/leaderboard-optout` (welcome email), `/casual-play`, `/mini-game` (venue screens) | Website | **Keep on web** | — |
| K6 | `/api/v1/app/**` (the app's API), Stripe webhook, `/api/mcp`, crons | Website deployment | **Keep on web** (R16) | — |

Nothing a member pays for or books is missing in the app.

## 5. Phases and dates

`A` = the day both store apps are approved and released (store plan: submit Fri 11 Dec, approval expected 15–18 Dec). **The stages move by themselves** (D4): the daily job (`/api/cron/app-cutover`, 19:45 UTC = 8:45 NZDT) moves at most one stage a morning, by these rules (`lib/cutover-engine.ts`):

| Stage | Earliest | And | Members told |
|---|---|---|---|
| 1 Invite | the start date (`PLAYER_APP_CUTOVER_START`, set on approval day) | both store links set (D1) | the invitation, from that morning |
| 2 Redirect | **Tue 5 Jan 2027**, and 7 days after stage 1 | ≥ 60% of recently active members use the app (D4), and the "pages move" email has gone to everyone 2–3 days before | "My profile opens the app from <day>", once the 60% is there; that day is then fixed |
| 3 Links | **Thu 7 Jan**, and 2 days after stage 2 | — | — |
| 4a Closed | **Mon 11 Jan**, and 4 days after stage 3 | — | — |
| 4b Remove | **from Mon 18 Jan** | a pull request, never the job | — |

Every stage also needs a morning with **no play session** (the club plays Wednesday and Friday evenings: `MEMBERSHIP_ACCESS_DAYS` in `lib/constants.ts`, and any day with a session in the calendar), **not 24 Dec–4 Jan** (R5), and not a second stage the same day. The owner's dates are all such mornings: Tue 5, Thu 7, Mon 11, Mon 18 January.

"Recently active" = seen on the website's members' pages or in the app, or signed in anywhere, in the last 30 days; "uses the app" = seen in the app (browser, iPhone or Android) in the last 30 days (§8); at least 10 recently active members before the share counts.

**Built stages.** The job never moves into a stage whose code isn't in the build, and never announces it (`STAGE_BUILT` in `lib/cutover-engine.ts`). T2.1 (the `/profile` forward) and T4.1 (the closed routes) are built (2 Dec): every stage is on.

Settings on the **web project** in Vercel (Production; a change needs a redeploy):

| Setting | Value | Who, when |
|---|---|---|
| `PLAYER_APP_URL` | `https://app.luvallplay.com` | Claude or the owner, before A (nothing visible happens until stage 1) |
| `NEXT_PUBLIC_APP_STORE_URL`, `NEXT_PUBLIC_PLAY_STORE_URL`, `NEXT_PUBLIC_APPLE_APP_ID` | the store addresses (OWNER-CHECKLIST B2) | approval day, not before |
| `PLAYER_APP_CUTOVER_START` | the approval day, `YYYY-MM-DD` | approval day |
| `CUTOVER_EMAILS` | `send` (anything else: a dry run that only logs, and stage 2 then never comes) | approval day, once the Vietnamese texts are checked |
| `CUTOVER_REPLY_TO` | optional; default `threewolvesbadminton@gmail.com` for Three Wolves | only to change the reply address |
| `CUTOVER_EMAIL_BATCH` | optional; member emails per morning, default 40 (Resend's free plan: 100 a day in all) | only if the list is long |
| `PLAYER_APP_CUTOVER` | `hold` freezes the job | anyone, any time |
| `PLAYER_APP_STAGE` | `0`–`4`: the stage by hand; the job does nothing while it is set | the owner (undo) |

Undo of any stage: set `PLAYER_APP_STAGE` to the previous stage and redeploy (the job stops while it is set; remove it to let the job continue from the stored stage). Vercel → Deployments → Instant Rollback also restores the settings, but not the stored stage. Code-removal (4b) is undone by reverting its one pull request.

### Phase 0: build and rehearse (now → A−1; 2–17 Dec)

Nothing a member sees. Tasks T0.x and T1.x (§9) merged; rehearsal R-list below passes on a preview of the website pointed at a preview of the app; the TestFlight / Play closed test with Three Wolves members (store plan W6.4) doubles as the pilot.

Rehearsal (journeys in `apps/web/tests/e2e/journeys.mjs` plus a manual phone pass):
1. Signed in on the website, open every address in §6's mapping table → arrive signed in on that screen in the app.
2. Signed out on the website → the app's sign-in, then that screen.
3. Token used twice, token older than 60 s, already signed in to the app as someone else (the app session is kept), an admin (no fresh sign-in gained for step-up).
4. Card update from the website's old portal return (`/profile?card=updated`) → `/membership?card=updated`.
5. Vision pass bought on the website, returning to `/profile/wolf-vision?wv_paid=…&session_id=…` → the app's tracker confirms it.
6. On an iPhone and an Android phone **with the store app installed**: tap "Open in the app" on the website. Record whether the store app opens (universal link after a redirect) or the browser app does. Either is acceptable (R17); write down which.
7. Sign in with Apple with "Hide My Email" → the hint from T1.5 shows.
8. Old home-screen icon of the website (`/profile?source=homescreen`) → opens the app in a browser tab at stage 2.

### Phase 1: Invite (stage 1) — the first morning without play from the start date (A)

Gate: both store listings live (R6); store URLs set **the same day, not before** (a store link before approval is a dead page; see the note added to OWNER-CHECKLIST B2); rehearsal 1–8 passed; T0.2 measurement deployed; Sentry live (store plan W4).

What members see:
- On every `/profile` page, a banner: "Three Wolves is moving to the Luvallplay app" with **Open in the app** (the handover to the same screen) and store buttons (T1.1).
- Header: a second link **Get the app** next to "My profile" (T1.2).
- Home page "Get the app" strip, Smart App Banner on `/profile` and `/login` (already built; appear with the store settings).
- Email 1 (§7) to every member not already in the app, sent by the job (40 a morning by default).
- New short address for posters and QR codes: `www.threewolvesbadminton.org/app` (T1.3, R10).

Undo: `PLAYER_APP_STAGE=0` (or unset `PLAYER_APP_URL`: banners and header link go; `/app-handover` answers with `/profile` again).

### Phase 2: Redirect (stage 2) — **Tue 5 Jan 2027** at the earliest, A+7 at the earliest, and at 60%

Gate (R15, D4, checked by the job): at least 60% of members active in the last 30 days have used the app when Email 2 starts going out, 2–3 days before; Email 2 sent to everyone. Claude reads Sentry and the weekly numbers meanwhile and sets `PLAYER_APP_CUTOVER=hold` on an open crash or sign-in issue; the owner can also start it by hand (`PLAYER_APP_STAGE=2`).

What changes: every `/profile…` address on the website forwards to `/app-handover?to=<screen>` (T2.1), so members signed in on the website arrive signed in; signed-out members get the app's code sign-in and then the same screen. Everything that already links to `/profile` (header, footer "Cancel membership", admin "My profile", `/challenges`, `/match-analyzer`, signed-in `/leaderboard`, `/cancel-membership/confirm`, the default after a website sign-in, Stripe returns, old emails, the installed website icon) follows automatically. The forward is a temporary redirect (R4). The freeze test (decision AO) starts failing pull requests that add files under the old pages (T2.2).

Undo: `PLAYER_APP_STAGE=1`. The old pages are still in the code and work on the same data.

### Phase 3: Links (stage 3) — **Thu 7 Jan 2027**, Phase 2 + 2 days at the earliest

Gate: by the date (the job). Claude checks the first two days of stage 2 (handover failures only from expired links, T0.3: `app_handover_made` vs `app_handover_used`; no member message about a missing feature that isn't in §4) and holds the job if not.

What changes: player emails open the app directly (`lib/player-links.ts`, already built; T3.1 brings the emails phase-4 left on `/profile`); the app's sign-in email drops the website's one-tap button; the API's Stripe fallbacks return to the app (T3.2); the website's own buttons that pointed into `/profile` point at the app (T3.3).

Undo: `PLAYER_APP_STAGE=2`. Emails already sent with app links keep working (the app is up regardless).

### Phase 4a: Close (stage 4) — **Mon 11 Jan 2027**, Phase 3 + 4 days at the earliest

What changes: the website's old members' API routes that only the old pages use answer `410 {"error":"moved_to_app"}` to any change (T4.1). This is the "read-only" step (R9): a forgotten open tab or an old installed copy can't change data through a frozen screen. Routes the public forms and emails use stay (K2, K5).

Undo: `PLAYER_APP_STAGE=3`.

### Phase 4b: Remove — **from Mon 18 Jan 2027**, after a quiet week at stage 4

"Quiet" (phase-4 §4.2 step 5): each day, no rise in sign-in codes sent or failed, handover failures only from expired links, no member message pointing to a missing feature, Sentry flat; report to the owner. Not the job's: one pull request deletes the old pages and the routes only they used (T4.2–T4.4) and makes the forward unconditional (T4.5). Redirects stay forever (R18).

Undo: revert that pull request.

### If the stores are late

The job handles it: stage 1 comes the first morning without play on or after `PLAYER_APP_CUTOVER_START` (outside 24 Dec–4 Jan), and stage 2 at least 7 days after stage 1, so the later steps slide with it, keeping 2 and 4 days between them.

- Approved by Wed 23 Dec: stage 1 the next morning without play; stage 2 on Tue 5 Jan (if 60%).
- Approved from 24 Dec to 4 Jan: stage 1 on Tue 5 Jan; stage 2 a week later at the earliest.
- One store approved, the other not: the job waits for both store links (the owner's D1). To start with one store, the owner sets `PLAYER_APP_STAGE=1` by hand; the invitation email is then not sent by the job (it only sends while it is in charge), so wait for both if possible.

## 6. Sessions: how members stay signed in

Facts (phase-4 §5): the website's session is the `tw_player` cookie on `www.threewolvesbadminton.org` (host-only, httpOnly, 90 days from sign-in); the app's is a bearer token in `localStorage` (web) or secure storage (store app). Neither domain can read the other's.

- **Website → app, signed in:** `/app-handover?to=<screen>` makes a 60-second single-use token (stored hashed in `admin_handoffs` under its own label), and sends the browser to `https://app.luvallplay.com/handover#t=<token>&to=<screen>`. The app swaps it once (`auth.handover`) for its own session, which keeps the website session's sign-in time (so it never counts as a fresh sign-in for admin step-up). The website session stays: admin and the public forms still use it.
- **Already signed in to the app:** the token is ignored, the screen opens.
- **Signed out on the website, or cookie older than 90 days:** the app's code sign-in, then the same screen (`/signin?next=`).
- **Store app installed:** a link to `app.luvallplay.com` opens the store app when tapped in Mail or Messages (universal links / app links). After a server redirect from the website, iOS may keep it in Safari: then the member is signed in to the **browser** app, and signs in to the store app once with their email code (R17). Rehearsal step 6 records what happens.
- **Signing in on the website after stage 2:** `/login` stays (R8). A member who signs in there gets a website session, lands on `/profile`, and is forwarded into the app signed in. One code, both sessions.
- **Sign out:** "Sign out everywhere" in either place ends both, as today.

| Mapping (`appScreenFor`, `lib/app-cutover.ts`) | App screen |
|---|---|
| `/profile`, `?source=homescreen` | `/home` |
| `/profile?thread=<id>` / `?inbox=1` / `?card=updated` | `/inbox/<id>` / `/inbox` / `/membership?card=updated` |
| `/profile/membership` · `/profile/settings` · `/profile/player` | `/membership` · `/settings` · `/player` |
| `/profile/arena` (`?join=` / `?vs=` / `?tab=leaderboard` / `?tab=ranks`) | `/arena` (`?join=` / `?vs=`) / `/leaderboard` / `/player` |
| `/profile/leaderboard?source=&period=&key=` | `/leaderboard?source=&period=&key=` |
| `/profile/wolf-vision?challenge=&wv_paid=&session_id=&demo=1` | `/vision/track?…` (same values) |
| `/profile/wolf-vision/label` | `/vision/label` |
| anything else under `/profile` | `/home` |

`/profile#shop` (shop emails) can't be seen by the server and opens Home; T3.1 points those emails at `/shop` from stage 3.

## 7. Telling members

**Who sends (D5):** the cutover job, automatically (`lib/cutover-emails.ts`, sent through Resend like every club email): Email 1 from the morning stage 1 starts, Email 2 when the 60% is there, 2–3 days before stage 2. Each member gets each email once (recorded in `player_events`), in their language (English or Vietnamese), up to 40 a morning (`CUTOVER_EMAIL_BATCH`). Not to members who turned club emails off (Settings → Notifications), whose account is deleted, or who already use the app (seen there in the last 30 days). A post in the club's Facebook group and chat stays the committee's.

**From and reply:** From = this deployment's verified sending address (`EMAIL_FROM`, on the club's own domain) with the name **"Three Wolves Badminton"**; **Reply-To = threewolvesbadminton@gmail.com** (`CUTOVER_REPLY_TO` changes it). Resend sends only from a domain whose DNS we control, and Gmail publishes a DMARC "reject" rule, so mail claiming to be *from* an @gmail.com address that Gmail didn't send is refused by receiving servers. Replies still reach the club's Gmail.

**Practice first:** until `CUTOVER_EMAILS=send`, the job only writes in its log who would get which email, records nothing, and stage 2 doesn't come. Vietnamese texts go to a native speaker first (`docs/i18n/vi-review-launch.md`, store plan W9).

### Email 1 — the invitation (stage 1)

**EN.** Subject: *Three Wolves is moving into the Luvallplay app*

> Hi {first name},
>
> Your Three Wolves membership, bookings, Arena, Wolf Vision and messages are now in **Luvallplay**, the club's new app. Same account, same email, nothing to pay or set up again.
>
> - iPhone or iPad: App Store (link)
> - Android: Google Play (link)
> - Any phone or computer: app.luvallplay.com
>
> Sign in with **this email address** and the 6-digit code we send you. If you choose "Sign in with Apple", pick **Share My Email**: "Hide My Email" makes a new, empty account that can't see your membership.
>
> Signed in on our website already? Tap **Open in the app** on My profile and you'll arrive signed in.
>
> For now, My profile on threewolvesbadminton.org works as before. In a few weeks it will open the app instead, and we'll email you a few days before. The club website, sign-ups and the schedule stay where they are.
>
> Questions? Just reply to this email, or ask any of us at the next session.
>
> The Three Wolves committee
>
> [Open Luvallplay]

**VI.** Tiêu đề: *Three Wolves chuyển sang ứng dụng Luvallplay*

> Chào {tên},
>
> Thẻ thành viên, lịch đặt chỗ, Arena, Wolf Vision và tin nhắn của bạn ở Three Wolves giờ đã có trong **Luvallplay**, ứng dụng mới của câu lạc bộ. Vẫn tài khoản cũ, vẫn email cũ, không phải trả tiền hay thiết lập lại gì.
>
> - iPhone hoặc iPad: App Store (link)
> - Android: Google Play (link)
> - Điện thoại hoặc máy tính bất kỳ: app.luvallplay.com
>
> Hãy đăng nhập bằng **chính địa chỉ email này** và mã 6 số chúng tôi gửi cho bạn. Nếu chọn "Đăng nhập bằng Apple", hãy chọn **Chia sẻ email của tôi** (Share My Email); "Ẩn email của tôi" (Hide My Email) sẽ tạo một tài khoản mới, trống, không thấy được thẻ thành viên của bạn.
>
> Bạn đang đăng nhập trên trang web của câu lạc bộ? Bấm **Mở trong ứng dụng** ở mục Hồ sơ của tôi, bạn sẽ vào thẳng ứng dụng mà không cần đăng nhập lại.
>
> Hiện tại, mục Hồ sơ của tôi trên threewolvesbadminton.org vẫn dùng được như cũ. Vài tuần nữa, mục này sẽ mở ứng dụng, và chúng tôi sẽ email cho bạn vài ngày trước đó. Trang web câu lạc bộ, đăng ký và lịch chơi vẫn ở chỗ cũ.
>
> Có thắc mắc? Chỉ cần trả lời email này, hoặc hỏi chúng tôi ở buổi chơi tới.
>
> Ban điều hành Three Wolves
>
> [Mở Luvallplay]

("Wolf Vision" is the club's own word, filled from its settings. The "Open in the app" line points at the banner on My profile, T1.1.)

### Email 2 — "pages move", 2–3 days before stage 2

**EN.** Subject: *From {weekday day month}, My profile opens in the Luvallplay app*

> Hi {first name},
>
> A short reminder: from **{Tuesday 5 January}**, "My profile" on threewolvesbadminton.org opens the Luvallplay app. Your membership and bookings are already there.
>
> Get it from the App Store or Google Play, or use app.luvallplay.com. If you added our website to your home screen, you can delete that icon and add the app instead.
>
> (the three links, as in Email 1)
>
> Questions? Just reply to this email.
>
> The Three Wolves committee

**VI.** Tiêu đề: *Từ {thứ Ba, ngày 5 tháng 1}, mục Hồ sơ của tôi sẽ mở ứng dụng Luvallplay*

> Chào {tên},
>
> Xin nhắc lại: từ **{thứ Ba, ngày 5 tháng 1}**, mục "Hồ sơ của tôi" trên threewolvesbadminton.org sẽ mở ứng dụng Luvallplay. Thẻ thành viên và lịch đặt chỗ của bạn đã có sẵn trong đó.
>
> Tải ứng dụng trên App Store hoặc Google Play, hoặc dùng app.luvallplay.com. Nếu bạn đã thêm trang web của chúng tôi vào màn hình chính, bạn có thể xoá biểu tượng đó và thêm ứng dụng thay thế.
>
> (ba đường dẫn, như Email 1)
>
> Có thắc mắc? Chỉ cần trả lời email này.
>
> Ban điều hành Three Wolves

### In-site notices (T1.1, T1.2, T2.3; keys in `packages/i18n`, both languages)

| Where | EN | VI |
|---|---|---|
| `/profile` banner, title | Three Wolves is moving to the Luvallplay app | Three Wolves đang chuyển sang ứng dụng Luvallplay |
| banner, line | Everything here is in the app too. You stay signed in. | Mọi thứ ở đây đều có trong ứng dụng. Bạn vẫn được đăng nhập. |
| banner, button | Open in the app | Mở trong ứng dụng |
| header link (stage 1) | Get the app | Tải ứng dụng |
| header link (stage 2+, signed in) | Open the app | Mở ứng dụng |
| `/login`, line under the form (stage 2+) | Members: this opens the Luvallplay app after you sign in. | Thành viên: sau khi đăng nhập, trang này sẽ mở ứng dụng Luvallplay. |
| Admin "My profile" link (stage 2+) | Open the app | Mở ứng dụng |

### Committee brief (owner, one message before Phase 1)

Admin stays at threewolvesbadminton.org/admin, same sign-in. "My profile" will open the app from {Phase 2 date}; from the app, Settings → Club admin opens the admin signed in. At the next two sessions, help anyone who can't sign in (most common cause: a different email address, or Hide My Email). Posters and QR codes: use `threewolvesbadminton.org/app`.

## 8. Measuring who still uses the old pages

**Available today, no code** (read-only SQL, Neon console or a `check`-style workflow run):

```sql
-- Store app with notifications allowed, by platform
SELECT platform, count(DISTINCT player_id) FROM push_devices GROUP BY platform;
-- Sign in with Apple (iPhone store app)
SELECT count(DISTINCT player_id) FROM player_identities;
-- Handovers, from stage 1: made on the website vs used in the app
SELECT event, count(*) AS times, count(DISTINCT player_id) AS people
FROM player_events WHERE event LIKE 'app_handover_%' AND created_at > now() - interval '7 days' GROUP BY event;
-- Sessions seen in 7 days, by kind of browser (a rough guess from the user agent at sign-in)
SELECT CASE WHEN user_agent ~ '; wv\)' THEN 'android store app'
            WHEN user_agent ~ '(iPhone|iPad)' AND user_agent !~ 'Safari/' THEN 'ios store app'
            ELSE 'a browser (website or app.luvallplay.com)' END AS kind,
       count(DISTINCT player_id)
FROM player_sessions WHERE last_seen_at > now() - interval '7 days' GROUP BY 1;
```

Limits: the website and the browser app can't be told apart from sessions alone, and server logs last about an hour. Hence T0.2 (**built 2 Dec**, `lib/surface-seen.ts`): one `player_events` row per member per club day per place (`surface_seen` with detail `web_profile`, `app_web`, `app_ios`, `app_android`), kept 90 days; the job's 60% figure is read from it (Setup check → "App move" shows it), and T0.3: a read-only `cutover-report` operation in **Production database operations** that prints, for the last 7 and 30 days, members active anywhere, members seen in the app, members seen only on the old pages, handovers made/used, store-app devices, and new Apple accounts with a relay email and no membership (G6). Claude runs it and sends the owner the weekly numbers. No third-party analytics (R14).

## 9. Task checklist

Sizes: **S** under half a day for one subagent, **M** a day, **L** two or more. Every task: test first, `apps/web` unit suite (`cd apps/web && env -u DATA_GUARD_TEST_URL node --import ./tests/register.mjs --test tests/*.test.ts`), typecheck, lint; app tasks also `pnpm --filter app test` and the e2e journey named. Website pages and sign-in are "ask the owner before merging" (phase-4 §5).

### 9.1 Phase 0 and 1 (before stage 1)

| ID | Size | Task | Files |
|---|---|---|---|
| T0.1 | S | **Done on this branch:** stage setting, path mapping, emails gated on stage 3 | `apps/web/lib/app-cutover.ts`, `lib/player-links.ts`, `lib/app-handover.ts`, `tests/app-cutover.test.ts`, `tests/player-links.test.ts` |
| T0.2 | M | **Done 2 Dec:** record `surface_seen` once per member per day per place: website `/profile` (in `app/profile/layout.tsx`, after the player is known) and app API calls (where the session is resolved in `lib/app-api.ts`; place from the `Origin`: `capacitor://localhost` → ios, `https://localhost` → android, the app's origin → web). One `INSERT … WHERE NOT EXISTS (same player, event, detail, today)` plus a per-instance memo; never throws; never blocks the request | `apps/web/lib/surface-seen.ts` (new), `app/profile/layout.tsx`, `lib/app-api.ts`, `tests/surface-seen.test.ts` (Postgres, like `app-handover.test.ts`) |
| T0.5 | M | **Done 2 Dec (D4, D5):** the automatic stages and the two member emails (§3.1) | `apps/web/lib/cutover-{engine,run,state,emails}.ts`, `app/api/cron/app-cutover/route.ts`, `lib/setup-check.ts`, tests `cutover-engine.test.ts`, `cutover-run.test.ts` |
| T0.3 | S | Read-only `cutover-report` operation | `.github/workflows/db-production-ops.yml` (new choice), `apps/web/scripts/db/cutover-report.mjs` (new), test of the SQL against the test database |
| T0.4 | M | Rehearsal journeys 1–5, 7, 8 (§5 Phase 0) in CI against previews; step 6 by hand | `apps/web/tests/e2e/journeys.mjs`, `apps/app/tests/e2e/app.mjs` |
| T1.1 | M | **Done 2 Dec** (`components/profile/AppBanner.tsx`, shown when `app/profile/layout.tsx` says so: stage ≥ 1 and no `lvp_app_banner` cookie, which "Not today" sets until the device's midnight; rendered on the server, so nothing jumps). Stage-1 banner on every `/profile` page: server passes `appBanner` (stage ≥ 1) from `app/profile/layout.tsx`; `ProfileShell` builds the link client-side with `handoverHref(appScreenFor(location.pathname, location.search))` (`#shop` → `/shop`), store buttons from `storeLinks()`. Dismissable for the day, never hidden for good | `components/profile/ProfileShell.tsx`, `app/profile/layout.tsx`, `packages/i18n` (profile namespace), test of the rendered link |
| T1.2 | S | **Done 2 Dec** (`lib/app-offer.ts` `headerAppLink`, `components/Navigation.tsx`). Header and mobile menu: "Get the app" at stage 1, "Open the app" (signed in, `/app-handover?to=/home`) at stage ≥ 2. Stage and app address reach the client through `publicClub()` in `app/layout.tsx` (server-read, no new `NEXT_PUBLIC_` variable) | `components/Navigation.tsx`, `lib/club-public.ts`, `app/layout.tsx`, `lib/i18n` |
| T1.3 | S | `/app` short address for posters and QR codes: iPhone/iPad → App Store, Android → Play, otherwise (or no store link yet) → `app.luvallplay.com` (stage ≥ 1) or `/` (stage 0). 302, `no-store` | `apps/web/app/app/route.ts` (new), `tests/app-short-link.test.ts` |
| T1.4 | S | Owner checklist B2: set store URLs on release day only (done in this branch as a note); `release:check` reminder | `docs/store/OWNER-CHECKLIST.md` |
| T1.5 | S | Apple "Hide My Email" hint: when Apple sign-in **created** a new account whose email ends `@privaterelay.appleid.com`, the Welcome screen says "Already a member? Sign out and sign in with your club email" | `apps/web/lib/app-apple.ts` / `app/api/v1/app/auth/apple/route.ts` (return `created`), `packages/api` contract + snapshot, `apps/app/src/screens/Welcome.tsx`, `packages/i18n/app` |
| T1.6 | S | Admin → Players: replace "App on home screen" with "Store app" (has a `push_devices` row) and "Last seen in app" (T0.2) | `apps/web/app/admin/(console)/players/*`, `lib/admin-*` reader |

### 9.2 Phases 2–4

| ID | Size | Task | Files |
|---|---|---|---|
| T2.1 | S | **Done 2 Dec** (`lib/cutover-routes.ts` `profileForward`, wired first in `proxy.ts`; signed out → the app's `/signin?next=` directly; note `next.config` redirects such as `/profile/membership` → `/profile` run before the proxy, so those land on the app's Home). Stage ≥ 2 (`await currentCutoverStage()`, lib/cutover-state.ts): `guardProfile` forwards every `/profile…` request to `handoverHref(appScreenFor(pathname, search))`, 307 for GET/HEAD, 303 otherwise, before the cookie check and the module check; sets `STAGE_BUILT[2] = true` (lib/cutover-engine.ts) | `apps/web/proxy.ts`, `tests/profile-forward.test.ts` (new; stage 0/1 unchanged, 2 forwards, query mapped) |
| T2.2 | S | Freeze (decision AO): a test that fails when a file is added under `app/profile/**` or `components/profile/**` (list of today's files is the allow-list) | `apps/web/tests/profile-freeze.test.ts` (new) |
| T2.3 | S | Words at stage ≥ 2: `/login` line for members; Admin "My profile" → "Open the app" with `/app-handover?to=/home` | `app/login/page.tsx`, `components/admin/shell/AdminShell.tsx:139`, `app/admin/(console)/forbidden/page.tsx:21` |
| T3.1 | M | The emails phase-4 left on `/profile`: shop (`appPath: "/shop"`), auto-renew off (`appPath: "/membership"`), welcome ("Open my profile" → `playerLink("/signin", …)`), Vision share ("join" → `playerLink("/signin", …)`). Golden emails unchanged below stage 3 | `lib/shop-notify.ts:56,91,104`, `lib/membership-self-service.ts:335`, `lib/welcome-email-template.ts:23,82,261`, `lib/wolf-vision-email.ts:63,178`, `tests/player-links.test.ts` |
| T3.2 | S | Stripe fallbacks for an unknown origin: app address from stage 3 | `lib/app-membership.ts:125`, `lib/app-vision.ts:85`, tests |
| T3.3 | S | Website buttons into `/profile` (they work through T2.1; this saves the hop): leaderboard teaser, home "app features", footer "Cancel membership", booking "Create my account", join modal's `next` | `components/leaderboard/LeaderboardTeaser.tsx:51`, `components/AppFeatures.tsx:179`, `components/Footer.tsx:90`, `components/modals/BookingModal.tsx:304`, `components/modals/MembershipModal.tsx:307` |
| T4.1 | S | **Done 2 Dec** (`lib/cutover-routes.ts` `closedToChanges`, in `proxy.ts`; the closed list is spelled out in `tests/profile-closed.test.ts`: every route under `/api/profile` except `me`, `details`, `leaderboard-optout`, and every route under `/api/arena` and `/api/wolf-vision`; POST/PUT/PATCH/DELETE get 410 `{error: "moved_to_app", message, message_vi, app}`, GET/HEAD/OPTIONS still answer). Stage 4 (`await currentCutoverStage()`): `/api/profile/*` except `me`, `details`, `leaderboard-optout`, and `/api/arena*`, `/api/wolf-vision/*` answer 410 `moved_to_app` to anything but GET (check callers first: today only the old pages and the public modals use them); sets `STAGE_BUILT[4] = true` | `apps/web/proxy.ts`, test |
| T4.2 | L | Delete the old pages: `app/profile/**`, `components/profile/**` except what `/login` imports (`LoginForm`, `LangToggle`, `AuthBrand`, `profile.module.css`, and their own imports), `components/arena/**`, `components/leaderboard/LeaderboardView.tsx`, `components/match-analyzer/**` if nothing public imports them, the API routes T4.1 closed, `lib/profile-badges.ts`, `lib/me-data.ts` (grep each) | many; one pull request |
| T4.3 | M | After T4.2: module map (`packages/modules/src/routes.ts:25-28`, `registry.ts`), `app/manifest.ts` (members' install shortcuts go), `next.config.ts` tracker headers, `revalidatePath("/profile…")` calls, `lib/redirects.ts` (`/match-analyzer` → app) | as listed |
| T4.4 | S | Make the forward unconditional (stage no longer read for it) and keep it forever | `apps/web/proxy.ts` |
| T5.1 | M | **Done 2 Dec (D3):** add/change the phone number in the app, as the website saves it (`account.phone`). Confirming by text stays website-only (reCAPTCHA; text sign-in out of 1.0); Welcome asks for it too, optionally (G2, 2 Dec) | `apps/app/src/screens/settings/{Account,PhoneForm}.tsx`, `phone.ts`, `apps/web/app/api/v1/app/account/phone/route.ts`, `lib/player-db.ts` (`updatePlayerPhone`), contract, `tests/app-phone.test.ts`, `apps/app/tests/phone.test.ts` |

### 9.3 Owner tasks

| When | Task |
|---|---|
| Done 2 Dec | D1–D5 answered (§10) |
| Before A | Brief the committee (§7). Find printed posters, QR codes, the Facebook page's button, Google Business profile, chat pinned posts that point to `/profile` or `/login`; list them for Claude; new ones use `threewolvesbadminton.org/app`. Have a Vietnamese speaker read §7's texts |
| Before A | Stripe → Settings → Customer portal: check the default "return" link isn't `/profile` (if it is, it still works through the forward; change it to `https://app.luvallplay.com/membership` after stage 3) |
| Before A (Claude) | `PLAYER_APP_URL=https://app.luvallplay.com` on the web project (nothing visible until stage 1); check Setup check → "App move" says automatic |
| Day A (Claude, with the owner's OK) | Store URLs and Apple app id (OWNER-CHECKLIST B2), `PLAYER_APP_CUTOVER_START=<A>`, `CUTOVER_EMAILS=send`; redeploy. The job does the rest the next morning without play. Post in the club's channels |
| Each move | Read the job's email ("App move: stage N today"); reply "hold" if anything looks wrong (Claude sets `PLAYER_APP_CUTOVER=hold`) |
| From 18 Jan | Say go for the removal pull request after a quiet week at stage 4 |

## 10. Decisions for the owner

Answered by the owner on 2 Dec 2026 (verbatim), and what was built for each answer:

| # | Question | The owner's answer | Done |
|---|---|---|---|
| D1 | Wait for store approval before starting? | "Yes." | Stage 1 needs both store links and `PLAYER_APP_CUTOVER_START` (the approval day) |
| D2 | Are those dates OK? | "5/1 is fine but all other make them closer." | Stage 2 from Tue 5 Jan; stage 3 Thu 7 Jan, stage 4a Mon 11 Jan, 4b from Mon 18 Jan; all mornings without play (§5) |
| D3 | Phone number changes | "… Allow phone change in app." | Settings → Your details → Add/Change number (§4 G1, T5.1) |
| D4 | Move to step 2 once 60% of active members use the app, or on your word? | "Yes that's fine, do it automatically." | The daily job moves every stage by itself (§5, T0.5); `PLAYER_APP_CUTOVER=hold` and `PLAYER_APP_STAGE` keep the owner's hand on it |
| D5 | Who sends the two emails to members, and from which address? | "Make it auto sent from threewolvesbadminton@gmail.com" | Sent by the job; From = the site's verified address named "Three Wolves Badminton", Reply-To = threewolvesbadminton@gmail.com, because no service but Gmail may send as an @gmail.com address (Gmail's DMARC rule; §7) |

## 11. Risks

| Risk | Effect | What we do |
|---|---|---|
| Store review slow before the holidays (Play's first review can take ~7 days; Apple slows at Christmas) | Phase 1 slips | Nothing else depends on it; dates slide (§5 "If the stores are late"); app.luvallplay.com is always there |
| iPhone users without the store app (old iOS, no Apple ID, won't install) | Can't use the store app | app.luvallplay.com in Safari, same features; Email 1 says so; banner shows it |
| Older browsers | Can't run the app | The app targets ES2022, about the same baseline as the website's Next 16 (Safari 16.4+, Chrome 111+), so nobody who can use `/profile` today is shut out. Sentry shows any startup failures |
| Apple "Hide My Email" | New empty account, "where's my membership?" | Email 1 warning, T1.5 hint, T0.3 counts them; an admin can see the relay address in Players |
| Universal link doesn't fire after the website's redirect (iOS) | Member signed in to the browser app, not the store app | Acceptable (R17); they sign in to the store app once by code; the banner also has store buttons |
| Club admins' habits (bookmarks to `/profile`, going to admin through My profile) | Confusion | Admin URL unchanged; committee brief; admin "My profile" relabelled (T2.3); the app's "Club admin" button |
| Old home-screen icon of the website | Opens a browser tab of the app | Email 2 tells members to replace it; the forward still works |
| Website cookie older than 90 days | No handover | Code sign-in once; same email as always |
| Sign-in codes not delivered (Resend) | Nobody can sign in to the app | OWNER-CHECKLIST A1 checks it; Setup check page; any failure → undo the stage |
| Turnstile switched on without the app's hostnames | App sign-in refused | OWNER-CHECKLIST A5; rehearsal on phones before any `TURNSTILE_SECRET_KEY` change |
| A payment's 3-D Secure redirect in flight at the stage-2 switch | Returns to the app's Home instead of the page | Payment still completes (webhook); switch on a non-play morning |
| Two sessions | Signing out in the app doesn't sign out the website | As today; "Sign out everywhere" ends both |

## 12. Rulings (made without the owner; each with its cost if wrong)

- **Ruling R1:** only the members' area moves; the public site, admin, `/login` and the API stay on `www.threewolvesbadminton.org`. — Cost if wrong: low; moving more later is additive.
- **Ruling R2 (amended 2 Dec):** emails switch at stage 3 rather than whenever `PLAYER_APP_URL` is set. The stage is the job's stored stage; `PLAYER_APP_STAGE` is the owner's hand over it. — Cost if wrong: one more setting to explain.
- **Ruling R3:** emails keep linking to `/profile` through stage 2, because the forward signs website-signed-in members into the app and a direct app link can't. — Cost if wrong: one extra hop per email click for a week.
- **Ruling R4:** the forward is always a temporary redirect (307/303), never 301/308, so browsers don't remember it and an undo works at once. — Cost if wrong: none measurable (the pages are `noindex`).
- **Ruling R5 (amended by D2):** switches on mornings without a play session, at the owner's dates (5, 7, 11 Jan; removal from 18 Jan) and at least 7, 2 and 4 days apart, never 24 Dec–4 Jan, at most one a day. — Cost if wrong: a problem has less time to show between steps; the hold is one setting.
- **Ruling R6:** Phase 1 waits for store approval (one announcement, with store buttons). — Cost if wrong: members start a few days or weeks later; owner can override (D1).
- **Ruling R7:** the public join form and casual booking stay on the website and still end in the app (through the forward). — Cost if wrong: a second sign-up path to retire later.
- **Ruling R8:** `/login` stays as the website's sign-in; after stage 2 it ends in the app signed in, so no separate "sign in to the app" link is needed on the website. — Cost if wrong: one extra redirect.
- **Ruling R9:** no read-only copies of the old pages; "read-only" means the old API routes refuse changes for two weeks before the code is deleted. — Cost if wrong: a member with a stale tab sees an error instead of a frozen page, once.
- **Ruling R10:** printed QR codes and posters point to `www.threewolvesbadminton.org/app`, never to `app.luvallplay.com` or `/profile`. — Cost if wrong: one small route to maintain.
- **Ruling R11:** no Sanity change (no members' links live there). — Cost if wrong: none.
- **Ruling R12 (superseded by D3):** members change their number in the app; confirming it by text stays on the website. — Cost if wrong: none (nothing in 1.0 needs a confirmed number).
- **Ruling R13:** text-message sign-in stays out of 1.0 (the owner's 25 Nov decision). — Cost if wrong: none today (no member depends on it).
- **Ruling R14:** measure with our own once-a-day rows, no analytics vendor. — Cost if wrong: coarser numbers.
- **Ruling R15 (amended by D4):** Phase 2 goes by itself at 60% of recently active members (at least 10) already using the app, checked when Email 2 starts; or on the owner's word (`PLAYER_APP_STAGE=2`). — Cost if wrong: either a wait or a few more "how do I sign in" questions.
- **Ruling R16:** the API host stays the club's website for 1.0. — Cost if wrong: none for members; 1.1 moves it with a store update.
- **Ruling R17:** the handover into the store app is best effort; landing in the browser app is acceptable. — Cost if wrong: one code sign-in per member in the store app.
- **Ruling R18:** the `/profile…` forward stays forever (emails already sent, bookmarks, installed icons). — Cost if wrong: a few lines of code kept.
- **Ruling R19 (2 Dec):** the date in Email 2 is fixed when it first goes out, and stage 2 keeps it even if the share dips below 60% meanwhile (members were told). — Cost if wrong: a stage 2 at 58% instead of a broken promise.
- **Ruling R20 (2 Dec):** the two emails skip members already using the app (seen there in 30 days), and go at most 40 a morning (Resend's free plan). — Cost if wrong: an app user who never opened the website misses a note they don't need.
- **Ruling R21 (2 Dec):** without `CUTOVER_EMAILS=send` the job sends nothing, and stage 2 never comes (members must be told first). — Cost if wrong: one setting forgotten shows on Setup check.
- **Ruling R22 (2 Dec):** the job never moves into a stage whose code isn't built (`STAGE_BUILT`). — Cost if wrong: the dates wait for T2.1 and T4.1.
- **Ruling R24 (2 Dec, re-review):** a failed email is retried the next morning with the same idempotency key, which Resend keeps 24 hours. The window this leaves: Resend accepted an email but its answer was lost, the run recorded a failure, and the retry came after the key expired; that member gets the email twice. Rare (a lost answer) and harmless (an information email), so it is documented rather than closed. — Cost if wrong: an occasional second copy of an email.
- **Ruling R23 (2 Dec, review):** no index on `player_events (player_id, event, created_at)` for now (no migration): the where-used and email queries scan `player_events`, which at the club's size (about 150 members, at most a few hundred rows a day, 90 days kept) is milliseconds. — Cost if wrong: a slower daily job and Setup check; add the index as the next free migration if the table grows past ~100k rows.
