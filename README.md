# Three Wolves Badminton Club

Production website for Three Wolves Badminton Club (Christchurch, NZ).

## Repository layout (monorepo, Phase 2)

pnpm workspaces + Turborepo:

| Path | What |
|---|---|
| `apps/web` | The Next.js site, app, admin and API (Vercel Root Directory) |
| `apps/studio` | Sanity Studio for the site's content, hosted by Sanity at https://threewolves.sanity.studio (`/studio` redirects there) |
| `packages/db` | Drizzle schema, versioned migrations, default seed (`@luvallplay/db`) |
| `packages/core` | Pure club logic: play periods, ranks and points, phone numbers, safe redirects, names (`@luvallplay/core`) |
| `packages/auth` | Pure access rules: club roles, which admin pages each role opens, step-up (`@luvallplay/auth`) |
| `packages/i18n` | All text, typed namespaces `site`, `profile`, `arena`, `jersey`, in English and Vietnamese (`@luvallplay/i18n`) |
| `packages/ui` | Design tokens: semantic theme tokens, the 12 club colour schemes (default Court Green, `tokens.css`), the Luvallplay brand and the Three Wolves theme (`@luvallplay/ui`) |
| `packages/modules` | The module system skeleton: `defineModule()`, switching rules, and the registry (core + optional modules) of today's features (`@luvallplay/modules`) |
| `docs/` | Plans, runbooks, schema dumps, rehearsal reports |

Run things from the root with `pnpm --filter web <script>` (or `cd apps/web`). Packages are TypeScript source compiled by Next (`transpilePackages`); `pnpm --filter "./packages/*" typecheck` checks them on their own. The build plan (§3.1) lists the packages still to come.

## Stack

- **Next.js 16** (App Router, Turbopack) on Vercel
- **Neon Postgres** through `@neondatabase/serverless` + **Drizzle** (`apps/web/lib/database.ts`)
- **Sanity CMS** — content edited in the Studio at https://threewolves.sanity.studio (`apps/studio`)
- **Stripe** — casual ($10), monthly ($33), quarterly ($85 / 3 months), donations (custom amount, one-time or monthly)
- **Vercel Postgres** — sessions, bookings, waitlist, memberships
- **Google Calendar** — source of truth for bookable session dates (synced daily via cron)
- **Resend** — admin headcount alerts and the automatic play day roster email

## Design changes from prototype

- **UTM Copperplate** fonts for full Vietnamese support
- **Quarterly** plan replaces Annual ($85 every 3 months, ~15% savings)
- **Next upcoming session** selectable in calendar (viewable in left panel, not bookable within 14 days)
- **Monthly/Quarterly memberships** available for both Friday and Wednesday sessions (same price, separate Stripe products/prices per day — see `scripts/stripe-setup.mjs`)
- **14-day** casual booking window (sessions closer than 14 days are locked)

## Setup

```bash
pnpm install
cp apps/web/.env.example apps/web/.env.local
```

### Database

Point `POSTGRES_URL` at a Postgres (a Neon branch, or a local Postgres 18), then:

```bash
pnpm --filter web db:migrate   # tables from packages/db/migrations
pnpm --filter web db:seed      # default settings for a new database
```

See `packages/db/README.md`.

### Stripe (test)

```bash
STRIPE_SECRET_KEY=sk_test_... pnpm --filter web stripe:setup
```

Add printed price/product IDs to `.env.local` (including `STRIPE_PRODUCT_DONATION`). Configure webhook:

- URL: `https://your-domain.vercel.app/api/stripe-webhook`
- Events: `payment_intent.succeeded`, `invoice.payment_succeeded`, `customer.subscription.updated`, `customer.subscription.deleted`

### Membership status emails

Renewal reminders, failed-payment (dunning), and expiring-card emails for monthly/quarterly members are handled natively by Stripe — no code needed. In the Stripe Dashboard, go to **Settings → Billing → Subscriptions and emails** and enable:

- **Send emails about upcoming renewals** (renewal reminders)
- **Send emails when card payments fail**
- **Send emails about expiring cards**

These use the email already attached to each Stripe Customer (set at signup — see `app/api/create-subscription/route.ts`) and your account's [branding settings](https://dashboard.stripe.com/settings/branding). Test emails only send in a sandbox to your verified email domain or team member addresses.

### Casual booking confirmation & play day reminders

On a successful **casual card payment**, Stripe emails the customer its own receipt/invoice, and the webhook (`app/api/stripe-webhook`) additionally sends a Resend confirmation email with the play day's date, time, and location — same visual template as the day-before reminder below.

A day-before cron (`/api/cron/membership-reminders`, schedule in `vercel.json`) sends a "see you tomorrow" reminder — date, time, location — to everyone confirmed for tomorrow's play day: active monthly/quarterly members **and** casual bookers with a confirmed booking for that date. Each booking/membership is only ever reminded once per play day (dedup via `bookings.reminder_sent_at` and the `membership_reminders_sent` table).

### One-time membership renewals

One-time (non-auto-renewing) memberships, including cash members, get a renewal reminder email **5 days before their end date**, sent by the same daily cron (`/api/cron/membership-reminders`). The email carries a private link to `/renew-membership?token=…`, which opens renewal for that member: they pick monthly or quarterly, pay once by card, and the new membership starts on the first play day with room after the current one ends. Each membership gets one reminder (a failed send is retried the next day), and the admin Members page shows when it went out.

### Membership status upkeep

One-time memberships have no Stripe subscription to report that they've ended, so `lib/membership-status.ts` marks them **expired** once their end date has passed. It also re-checks any recurring membership whose access window ran out more than 3 days ago without a renewal or cancellation webhook, and syncs it from Stripe. This runs daily in the reminders cron and every time `/admin/members` loads. The page reports anything it just fixed and lists memberships that ended in the last 60 days.

### Stripe sync

Stripe is the record of what each member paid for. `lib/stripe-sync.ts` lines every membership row up with it:

- **Auto-renewing memberships:** status, cancel-at-period-end and end date come from the subscription.
- **One-time memberships (card or cash):**
  - the plan comes from the payment;
  - access can't start before the day it was paid;
  - the end date is exactly one plan length later, plus any free weeks.
- **Paid but stuck at "pending":** activated. This happens when Stripe's payment notice never reached the site.
- **Older rows with no payment linked:** matched to their payment by email and signup time.
- **Paid in Stripe with no row at all:** restored.

Anything it can't safely fix is reported instead. It runs daily in the reminders cron, and on demand from **Sync with Stripe now** on `/admin/members`, which shows a report of every change.

### Free months

The **Give free month** button on `/admin/members` works for every active membership:

- **One-time** (card or cash, monthly or quarterly): 4 weeks are added to the end date, and the renewal reminder is re-sent 5 days before the new end date.
- **Recurring monthly**: the next renewal invoice is free (100%-off "once" coupon); billing resumes the month after.
- **Recurring quarterly**: the next charge is pushed back 4 weeks (Stripe `trial_end`, no proration), so the member gets a free month after the current quarter and quarterly billing then carries on. Stripe shows the subscription as "trialing" until then; the webhook keeps the membership active.

### Play day roster

Every day at 4:00 PM NZ time, a Vercel Cron job (`vercel.json` → `/api/cron/send-roster`) checks whether there's a session scheduled for that date (from the synced Google Calendar — not limited to Fridays) and, if so, emails the full player list to `CLUB_ROSTER_EMAIL` (default `threewolvesbadminton@gmail.com`). If no session is scheduled that day, it's a no-op. The roster combines:

- **Casual bookers** — anyone with a confirmed paid booking for that date.
- **Members** — anyone with an active monthly/quarterly subscription covering that date. Members are auto-included; there's no separate signup step, since their subscription period *is* their play-day window (renews automatically each billing cycle via the Stripe webhook). A subscription set to auto-renew counts for play days beyond its current billing period as well: `period_end` only advances once Stripe's renewal invoice is paid, so without that projection every member would drop off the roster for the next play day past their current cycle and the court would be oversold. One-time (non-recurring) memberships and subscriptions already set to cancel stop at `period_end`.

Set up:
- `RESEND_API_KEY` / `EMAIL_FROM` — provision via `vercel integration add resend/resend-email` (Vercel Marketplace), or manually in the [Resend dashboard](https://resend.com). `EMAIL_FROM` must be a verified sending address/domain.
- `CRON_SECRET` — set automatically by Vercel when a project has cron jobs; also protects manual calls to the endpoint.

View the roster for any past or upcoming play day at `/admin/play-days` — pick a date from the dropdown. Admin opens from your own account: sign in at `/login` with an account that has a club role (owner, admin or coach) or platform admin. There is no admin password.

> Note: Vercel Cron runs in UTC with no DST awareness. The schedule (`0 3 * * *`) targets 4:00 PM NZDT (daylight saving); during NZST (non-DST months) the check will run around 5:00 PM instead.

### Paused days & day requests

**Mini game day:** on **Admin → Play days**, the *Mini game day* switch turns a play day into a mini game day: registration locks (no public bookings or new memberships start on it) and the day is capped at **16 players**, whatever the courts. Admins still add players with *Add offline payment player*. It can't be switched on once more than 16 are signed up; switching it off restores court-based capacity and reopens registration.

**Mini game round robin (`/mini-game`):** the players come from the mini game day's sign-up list. It uses today's mini game day, or else the nearest one in the next 2 days. A stand-in replaces the player they cover. With no such day, or fewer than 4 sign-ups, it falls back to the 16 regulars' list in `apps/web/lib/mini-game-roster.ts`. On **Admin → Play days**, a mini game day has a *Round robin* panel: the number of rounds (games per player; the club default is set in **Admin → Settings**, built-in 6) and each player's Tier 1 / Tier 2. Each tier is a guess until an admin saves it. In order, the guesses come from: a saved tier (remembered by email, also whenever a round robin starts), the regulars' tier list via their mini game name, the court board's tier, then their round robin record (half or more of games won → tier 1). Anyone left over is placed to even the tiers. Players never see tiers. A player plays under their linked mini game name (Admin → Players → Tools), else their first name (with a last initial when two clash). The organiser starts it with `MINI_GAME_PASSWORD`, which draws round 1. Each later round is drawn the moment the round before it has all its scores. Every round, pairs are one tier 1 player with one tier 2 player, and nobody partners anyone twice while that's possible. When the tiers are uneven, the bigger tier's extra players pair up among themselves, taking turns. When the count isn't a multiple of 4, the extra players sit out, taking turns. Among the possible draws, it picks the one where players meet the fewest opponents they've already played. The draw keeps its own copy of the players, tiers and rounds, so a late sign-up can't change a night under way. Standings are per player: 2 points per win, then point difference, then points scored. Players level on all three share a place. Each player's result is saved to `rr_results` with places out of the night's players. Draws made before partners rotated (fixed teams) keep their team results.

An admin can pause public sign-ups for any weekday at `/admin/day-requests` (Wednesday starts out paused). While a day is paused, new memberships and casual bookings for it are blocked — on the site and in the API — and visitors see a "temporarily paused" note with a **Notify me** button. A **Request another day** button under the schedule lets anyone ask for any other weekday.

Requests are listed per day on `/admin/day-requests`. **Reopen & email** un-pauses a day and emails everyone waiting on it; for a day the club doesn't run yet, **Email N waiting** sends the "it's open" email once sessions are on the calendar. Each person is emailed at most once per request.

### Sanity

1. Create a project at [sanity.io](https://www.sanity.io)
2. Set `NEXT_PUBLIC_SANITY_PROJECT_ID` and `NEXT_PUBLIC_SANITY_DATASET`
3. Open `/studio` to edit content

### Google Calendar (bookable dates)

The site's bookable session dates are read from a Google Calendar — whatever event you add there becomes a bookable date on the site (not limited to Fridays).

1. Create a Google Cloud service account and download its JSON key.
2. Share the target Google Calendar with the service account's email (read access is enough).
3. Set `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` (with literal `\n` line breaks), and `GOOGLE_CALENDAR_ID` in `.env.local` / Vercel.
4. The `sync-calendar` cron job (`vercel.json`) pulls events once daily at 3:55 PM NZDT (schedule: `55 2 * * *`, UTC), five minutes before the roster email, so the two share one wake of the database (the compute diet, `docs/superpowers/plans/2026-12-21-database-compute-diet.md`). To sync manually: `curl -H "Authorization: Bearer $CRON_SECRET" https://your-domain.vercel.app/api/cron/sync-calendar`

> Note: Vercel Cron runs in UTC with no DST awareness. The schedule targets 3:00 PM NZDT (daylight saving); during NZST (non-DST months) the sync will run around 2:00 PM instead.

### Headcount alerts

The club targets 8–12 paid players per session (casual bookings + active monthly/quarterly members). A daily cron job checks each session in the next 5 days and emails the admin via Resend if a date drifts outside that range — once per state change, not on every run.

1. Create a [Resend](https://resend.com) account, verify a sending domain, and get an API key.
2. Set `RESEND_API_KEY`, `ALERT_FROM_EMAIL`, and `ALERT_ADMIN_EMAILS` (comma-separated) in `.env.local` / Vercel.
3. Set `CRON_SECRET` — Vercel Cron sends this automatically as a bearer token to authorize `/api/cron/*` routes.
4. To test manually: `curl -H "Authorization: Bearer $CRON_SECRET" https://your-domain.vercel.app/api/cron/headcount-alerts`

Note: monthly/quarterly members are counted as attending every session for as long as their membership is active/paid — there's no per-session RSVP for members, so the count is an estimate, not a confirmed headcount.

### Financials (`/admin/financials`)

A ledger of every dollar in and out of the club, with filters, totals, receipts and an Excel export.

- **Money in is imported from Stripe automatically.** The import reads Stripe's balance transactions, so each card payment shows its **gross** amount as *Received*, and **Stripe's fee** and any **refund** show up as separate *Spent* lines. That way the net total matches what reaches the bank. Payouts to the club's bank account are not income or expenses, so they're skipped. Offline payments recorded with "Add offline payment member" or "Add offline payment player" (Stripe invoices marked paid out of band) are imported with method *Cash* or *Bank transfer*, whichever the admin picked. They go into the ledger the moment they're added, and a bank transfer is matched to its bank statement line automatically — right away if the line is already in the bank feed, otherwise when it arrives. The Members and Play days rosters show each transfer as *Matched to bank* or *Awaiting bank transaction*. Imported rows are read-only; each one links to the payment in Stripe.
- **Syncing:** the import runs whenever the page is opened and the last sync is more than 10 minutes old, nightly via `/api/cron/sync-finance` (`vercel.json`), and on demand with **Sync now**. The first sync imports your whole Stripe history. **Re-import full history** rescans everything; it's safe to run because rows are matched by their Stripe ID.
- **Expenses and other income** (court hire, shuttlecocks, sponsorship by bank transfer, …) are added with **+ Record expense or income**. These rows can be edited and deleted.
- **Receipts:** a photo or PDF up to 4 MB can be attached to each entry. Phone photos are shrunk in the browser first. Files are stored in **Vercel Blob as private files** and can only be viewed by a logged-in admin. To set it up, create a Blob store (choose *Private*) under Vercel → Storage and connect it to the project, which sets `BLOB_READ_WRITE_TOKEN`.
- **Periods:** defaults to *This month*. The presets are This month, Last month, Last 3/6/12 months (whole calendar months, including the current one), Financial year to date, Last financial year and All time, plus a custom From/To range. The club's **financial year runs 1 April – 31 March** (`FINANCIAL_YEAR_START_MONTH` in `lib/finance.ts`). The **Year to date** card covers 1 April → today and uses the same type, source, method and search filters as the table.
- **Monthly trend chart:** received vs. spent per month with a net line. It covers the selected period, or the financial year so far when only one month is selected. Hover a month for its figures; there's also a table view.
- **Math:** amounts are stored as integer cents, and totals are summed in Postgres over exactly the same filter as the table. Dates use NZ time, so a payment at 9am on the 1st counts toward that month.
- **Export to Excel** downloads exactly the current view: a *Transactions* sheet (live SUMIF totals, frozen header, autofilter, links to receipts and Stripe) and a *Summary* sheet comparing the period with year to date, broken down by source.

#### Bank & reconciliation (`/admin/financials/bank`)

- **Opening balances:** enter the ANZ balance and the cash on hand at the start of a date, ideally 1 April. Everything is counted forward from there.
- **Money held:** bank, Stripe balance (live), cash on hand (opening cash + cash in − cash out − cash banked) and the total. A **balance check** compares the bank's own reported balance with opening balance + imported lines, and flags any gap, which usually means missing statement lines.
- **Reconciling:** every bank line is matched to one or more ledger entries, or classed as a *Stripe payout*, *cash deposit*, *cash withdrawal*, *transfer between club accounts* or *ignored*. Reconciling **links** a bank line to the ledger; it doesn't add an entry by itself. To put a bank payment into the ledger, use **Record as new** or accept a bank-rule suggestion. The new entry is dated on the bank line, and the confirmation says which month it went into. Reconciled entries show **✓ Bank** in the ledger, and "Recently reconciled" links straight to them.
- **Match several (one bank line ↔ many entries):** tick the ledger entries a payment covers, for example two invoices paid in one transfer or three member transfers banked together. The total must equal the bank amount to the cent. Any gap, such as a bank fee, can be recorded as its own entry in the same step. An entry can belong to only one bank line.
- **Smart matching** (`lib/bank-match.ts`), modelled on Xero/QuickBooks bank feeds. Each unreconciled line gets the best of:
  1. **Stripe payout.** A credit for exactly a payout's amount within 5 days of its arrival date. Applied automatically, whatever the bank's description says.
  2. **One bank-paid entry** (transfer, card or other), scored on exact amount, date closeness and description words. Applied automatically only when clear: within 10 days and well ahead of any alternative.
  3. **Cash takings in a deposit.** The run of unbanked cash entries before the deposit that adds up to it exactly.
  4. **Several bank-paid entries** adding up exactly (a bounded search over 2–5 nearby entries).
  5. **A learned bank rule.**
  6. **A "looks like a cash deposit/withdrawal" hint** from the description.

  Only items 1 and 2, and rules switched to automatic, are ever applied without you; the rest are one-click **Accept** suggestions that show their reasons. "Match several…" lists every unlinked entry within 4 months: likeliest first, cash and Stripe included, each labelled with how it was paid.
- **Cash on hand** counts only *unbanked* cash entries. Matching a deposit to the cash entries it contains moves exactly that money from the tin to the bank, so nothing is counted twice.
- **Bank rules (learned):** when you record or classify a bank line, its payee is remembered, for example "pioneer stadium" → *Court hire*. The next line from that payee gets that suggestion. Switch a rule to **Automatic** and it's applied on every sync. A rule never fires when an existing entry, or combination of entries, already matches the line, so nothing is recorded twice.
**Getting ANZ data in.** ANZ NZ shares account data only with MBIE-accredited providers (open banking under the Customer and Product Data Act), so the club can't call an ANZ API directly. There are three ways in, and all three can be used together because duplicates are skipped:

1. **Akahu (recommended, automatic):** Akahu is an accredited NZ open-banking provider. Its *personal apps* are free for your own accounts.
   1. Sign up at [akahu.nz](https://www.akahu.nz) with the ANZ login that holds the club account and connect ANZ.
   2. At [my.akahu.nz/developers](https://my.akahu.nz/developers), create a Personal App.
   3. Set `AKAHU_APP_TOKEN` (App ID Token) and `AKAHU_USER_TOKEN` (User Access Token) in Vercel. Set `AKAHU_ACCOUNT_ID` too if more than one account is connected; the error message lists the ids.
   4. The account syncs nightly with the Stripe import (`/api/cron/sync-finance`), and on **Sync bank now**. Akahu refreshes from ANZ about once a day.
2. **CSV import (no setup):** export from ANZ Internet Banking as CSV and upload it on the page. Re-importing, or overlapping with the Akahu feed, is safe.
3. **Inbound webhook (`POST /api/bank/webhook`):** for bank data pushed to the club. Set `BANK_WEBHOOK_SECRET`.
   - **Akahu webhooks** (full Akahu apps only): subscribe with `state` set to the secret. Each event triggers a pull from Akahu.
   - **Anything else**, such as a future ANZ data-sharing provider, Zapier/Make or a script: `Authorization: Bearer <secret>` with `{ "account", "balance", "transactions": [{ "id", "date", "amount", "description", "reference", "balance" }] }`. Amounts are NZD dollars, + in / − out, and ids must be stable.

#### Annual report (`/admin/financials/report`)

The year's accounts for the AGM, in the NZ Tier 4 not-for-profit cash format (PBE SFR-C):
- a **Statement of Receipts and Payments** by source, with the previous year alongside (the same period, while the year is still in progress);
- **cash and bank** at the start and end of the year, with a check that opening funds + surplus = closing funds (which needs opening balances on or before 1 April);
- a month-by-month table.

Use **Print / save as PDF** for a clean copy.

### Casual play court board (`/casual-play`)

A live court board for ordinary play days (not mini game days), in the spirit of Reclub's open-play match generator. It isn't linked from the main site; admins get a **Court board ↗** link in the admin nav. Put it on the venue TV (**Full screen**) and let players open it on their phones.

- **Players** come from the play day's roster on `/admin/play-days`: casual bookers and members, with a fill-in taking their player's place. Organisers can add walk-ins by name. Only first names are shown (with a last initial when two people share one), and organisers can rename anyone to their club nickname.
- **Tiers:** organisers drag players into **Tier 1**, **Tier 2** or **Not playing** (on a phone: press and hold, or tap a name and then *Move here*). Tiers and nicknames are remembered per person, so next week starts already sorted. Tiers are only shown to organisers.
- **Rotation:** every team is one tier 1 player with one tier 2 player (two same-tier players only team up when a tier is short). When an organiser taps **Game finished** (two taps, so a stray tap can't end a game), the next game goes straight onto that court. Players with the fewest games go first, then whoever has waited longest. Repeat partners, repeat opponents and the same four players are avoided. **Up next** previews the next game so those players can get ready; it accounts for the game that has been on longest, so it rarely changes.
- **Organiser tools:** courts in use (1–4), **Finish · next game on** on each court (shows who goes on next; two taps), **Break / Back in** for a player who needs a rest (anyone on court is swapped for the next player from the same tier), **Call off** a game (it doesn't count) and **Shuffle up next**.
- **Concluding the play day:** **Conclude play day** counts the games still on court, stops new games and shows everyone the night's summary: games played, time on court, and each player's games and number of different partners. Organisers can **Reopen courts** to carry on, or **Start over**, which clears the courts and game counts but keeps the tiers.
- **Local preview without a database:** `CASUAL_PLAY_DEMO=1 npm run dev`, then open http://localhost:3000/casual-play. It uses 18 sample players kept in memory (reset on restart), and the organiser password is `demo` unless `MINI_GAME_PASSWORD` is set. Demo mode is ignored in production builds.
- **Access:** anyone can view. Organisers unlock with `MINI_GAME_PASSWORD` (same password as the mini game draw); a logged-in admin is an organiser automatically. Every change is saved in Postgres (`casual_play_sessions`, `casual_play_profiles`) and shown on every open screen within a few seconds. Two organisers tapping at once can't overwrite each other.

### Club jersey

The public `/jersey` page is retired (it redirects home); registrations and payments stay on **Admin → Jersey**.

- **Opens** 1:30 AM NZ time, Fri 16 Oct 2026; before that the page shows a countdown and the API refuses registrations. The form **closes** 11:59 PM NZ time, Wed 21 Oct 2026; after that the page says registration is closed and the API refuses. Override with `JERSEY_OPENS_AT` / `JERSEY_CLOSES_AT` (ISO times). Prices and rules live in `lib/jersey.ts`: first 10 registrations $15, then $30, name + number +$5, early-bird spots held 48 hours.
- **One per person:** the email (Gmail dots/`+tags` normalised) is unique across live registrations, enforced by a partial unique index. A matching IP (stored hashed), browser, phone or name is allowed but **flagged** on `/admin/jersey`.
- **Reference code:** every registration gets a unique 5-digit code to put in the bank transfer reference. Whenever bank lines are imported (Akahu, CSV, webhook, nightly cron) `matchJerseyPayments()` finds the code, marks the registration paid, books a *Jersey & merchandise* ledger entry and reconciles the bank line. Paying more than the price is kept as club funds (no refunds); paying less is flagged, never auto-paid.
- **Admin:** `/admin/jersey` lists registrations, with Mark paid / Undo / Release / Cancel and **Export to Excel** (registrations, printer order, summary).

## Player accounts

**Setting up after merging: follow `docs/SETUP-player-accounts.md`** (about 15 minutes, plus optional SMS and photo safety check). **Admin → Players → Setup check** (`/admin/setup`) tests every piece live.

Plan and decisions: `docs/plans/player-profiles.md`.

### Sign-in (`/login`)

- **Email code:** a 6-digit code plus a one-tap link, sent by Resend. Codes are hashed, expire in 10 minutes, allow 5 tries, and at most 3 are sent per email per 15 minutes. Locally, without `RESEND_API_KEY`, the code is printed in the server log.
- **SMS code:** Google Identity Platform, called from the server (`lib/sms.ts`). The browser only solves Google's invisible reCAPTCHA; the API key is server-only.
- **Never costs money:** at most `SMS_FREE_LIMIT_24H` (default 10) texts go out in any rolling 24 hours, counted in `sms_sends` under a database lock.
  - Once they're used up, the login page shows email sign-in only. Admins get one email when that happens.
  - **Admin → Players** shows the counter and has an on/off switch.
- **Phone numbers:** a number signs in only after it has been confirmed by text, from the Account tab or during sign-up.
- **Sessions:** last 90 days and extend with use. "Sign out of all devices" is on the Account tab.
- **SMS set-up:**
  1. Create a Firebase project on the same Google Cloud project as the Calendar service account.
  2. Enable Phone sign-in, attach billing, and set the SMS region policy (NZ, AU, VN).
  3. Add a US$1 budget alert.
  4. Set `FIREBASE_API_KEY`.

### Accounts for current members

**Admin → Players** has three steps:

1. **Preview import / Create accounts:** one account per active member's email. Gmail-style near-duplicates are flagged, not merged.
2. **Recalculate everyone's points:** rebuilds play days from every sign-up list, re-reads round robin results from past mini game draws (match the 16 mini game names to players first), and resets stored peak ranks to what the points earn now.
3. **Send welcome emails:** in batches of 40, to stay under Resend's 100 emails a day. Each one has a one-click "hide me from the leaderboard" link.

New members are linked to an account automatically by every membership path: online sign-up (which now requires an account), Add offline payment member, the Stripe webhook and Stripe sync.

### Profile (`/profile`)

The profile is an installable web app: manifest, icons, a service worker that caches only static files, and an offline page. It has four tabs, and a **Club site** button in the top bar back to the home page.

- **Account:** profile picture (cropped to a 512 px square in the browser, stored in the public Blob store under `avatars/`, shown in the top bar and on the leaderboard; removed with the account), details (email locked), phone confirmation, messages with the admins (**Admin → Inbox**), leaderboard opt-out, data download, account deletion, and an "Add to Home Screen" guide. The guide shows once per player, for about 45 seconds, on a touch device that isn't already running the app.
- **Membership:**
  - **Plan and billing:** plan, card and receipts (from Stripe); "Update card" uses Stripe's Customer Portal, limited to the update-card flow.
  - **Changes at the next renewal:** upgrades and day changes use a Stripe subscription schedule. The new phase's metadata (`plan`/`day`) is copied onto the membership by the webhook before the renewal is applied.
  - **Downgrading and turning off auto-renew:** both go through four steps; reasons are shown on **Admin → Players**.
  - **One-time members:** can renew, or switch to auto-renew (save a card; the first charge is on the new period's first play day).
  - **Play calendar:** casual booking, and "Can't make it" (the member drops off that day's headcount, roster and reminders, so the spot frees up).
  - **Shop:** photos shown whole (never cropped) with a full-screen viewer; card payment, or a cash reservation held until the end of the player's next play day (14 days if none is booked).
- **Arena:** the pair challenges (below). `/challenges` redirects here.
- **Player:** rank card, stats, streaks, leaderboard ranks, heatmap, round robin chart and history, photo sharing, and connected apps.

### Attendance and leaderboard

- **How attendance is recorded:**
  - **the sign-up list:** everyone on a past play day's roster counts, the day after (confirmed casual bookings, plus members whose membership covers that weekday, minus "Can't make it", with a fill-in counted instead of the person they replaced). No check-in needed. The roster rows are rebuilt hourly, so a later "Can't make it" or cancellation drops off;
  - concluding the court board also records anyone with at least one finished game;
  - locking a mini game score records round robin results (`rr_results`, keyed by mini game name, linked to an account through `players.minigame_name`);
  - admins can tick or untick players on **Admin → Play days**.
- **`/leaderboard`** is one list of Wolf Points from every source (play days, round robin, challenges) by month, quarter, year to date or all time, filterable to one source. Alpha/Silver Wolf titles show beside the holders, and tier lines (Plastic Shuttle … Diamond Racket) are drawn wherever the list runs in tier order (always for All time). Signed-in players see how far they are from the next rank. Old `?metric=` links still work.
  - It's cached and refreshed when results change.
  - Opted-out players aren't listed.

### The Arena: pair challenges and Wolf Points (Profile → Arena)

Plan and decisions: `docs/plans/challenges.md`.

- **Wolf Points (WP):** 1 per play day, 2 per round robin win, 2 per challenge win, plus challenge bonuses (Giant-killer +2, New rival +1, Hot streak +1, Crown bounty +4). Losses never cost points. Everything is worked out from the records (`attendance`, `rr_results`, confirmed challenges), so history counts the moment it's recorded.
- **Ranks:** 35 steps in four leagues (Feather Shuttle 8 WP, Wooden Racket 30, Silver-plated 355, Diamond 870, top 1,200), from Plastic Shuttle to Diamond Racket with a full kit (shoes, jersey, bag, trophy as add-ons between rackets), plus two live Wolf seats (Alpha Wolf and 3 Silver Wolves: top 90-day WP). Thresholds, tarnish and bonus rules are pure functions in `lib/ranks.ts` (tested in `tests/ranks.test.ts`); the art is `lib/rank-art.ts`.
- **Keep it polished:** Precious Racket and Diamond ranks need 5 WP in 60 days; below that they tarnish and slip one rank every 30 days, never below the start of the league reached. Playing again restores them.
- **Pairs:** team up with a 5-digit code (2 minutes; the code owner confirms). One partner at a time.
- **Challenges:** post (open today, 3 or 7 days), any other pair accepts, the players sort out time and place themselves, check in with a 5-digit code when they meet, enter a BWF score (one game to 21), the other pair confirms (auto-confirms after 24 hours; "That's not right" goes to **Admin → Challenges**). Rematches are welcome: the same four players can meet up to 3 times a day and 10 times in 30 days (`CAPS` in `lib/ranks.ts`); there is no limit on how many challenges one player plays in a day.
- **Admin → Challenges:** disputes (score is right / swap the score / winner / void), recent results with **Swap score** (for a score entered the wrong way round: the other pair becomes the winner and points follow) and Void, and a ladder dry run showing where everyone lands.
- **"Let's go" screen:** can be minimized ("Later") to a pill; the pill follows the player across profile tabs until they open it again.
- **Recalculation:** the first load after a deploy with a new `RECALC_KEY` (`lib/arena-db.ts`) recalculates everyone once; the admin button does it on demand.
- **No cron needed:** expiry, lapsing and auto-confirm run when the Arena is loaded.
- **Preview deployments** share the production database, so on a preview (`VERCEL_ENV=preview`) every Arena table gets a `pv_` prefix (`pv_arena_*`): test pairs and games never mix with the real ones, while real play days and round robin results are read. (The play-day sync from sign-up lists does write `attendance` from previews too: it's the same deterministic rule, so it agrees with production.) Previews also let a score be entered 1 minute after check-in instead of 8. Drop the `pv_arena_*` tables any time to clear test data.

### Wolf Vision (`/profile/wolf-vision`): automatic AI doubles stats

A phone on a tripod tracks a doubles game by itself: it finds the four players, follows them even when partners wear the same shirt, detects every hit from the shuttle's path, the racket swing and the impact sound, and works out who hit it. The overlay shows rally time and shot count, shot speed, each player's hits, distance and speed, rings and tags on the players, a court map and an "AI system" panel with the live capture quality. The video never leaves the phone; only the final numbers are saved. Method, formulas and measured accuracy: [`docs/plans/match-analyzer-auto.md`](docs/plans/match-analyzer-auto.md).

- **Opt-in per challenge, phone only:** a live challenge shows **🐺 Set up Wolf Vision** to signed-in players. It opens the Wolf Vision tab (`/profile/wolf-vision?challenge=ID`) with the four players filled in. Live tracking is only offered on a phone (iPhone 14 or newer: 1× wide or 0.5× ultra-wide lens). While a phone tracks the game it sends a heartbeat every 15 s, and only then does the Arena card show **Wolf Vision · live** with the running rally and hit count; challenges without a phone are untouched. Saved stats show as **📊 Stats** on that result in the feed (up to 36 hours after check-in; saving again replaces them). Table: `arena_match_stats` (`pv_` prefix on previews).
- **Set-up (about a minute):** choose the lens, tell it who starts where (near/far, left/right as the camera sees it), then mark at least 4 court points (6+ with the 0.5× lens, so its barrel distortion is measured) on a court diagram (if the points don't line up, a warning names the one that fits worst: often the court mat's edge tapped instead of the outer line). Nobody has to tap players or hits during the game; **Fix** is there to rename a player or add/remove a hit if needed.
- **Analyse a video:** the same engine on a recording (its sound track is used when there is one). Slower devices play it back slower rather than skip frames, so results don't depend on the device; repeated frames (frame-rate conversion) are skipped. Tested on a broadcast clip (behind the baseline) and a club phone clip (court level by the net), see the method doc.
- **Test scenario (previews and `?demo=1`):** a simulated doubles game with known hits, rendered through the same pipeline, with sliders for light, shake, sensor noise, hall noise and matching shirts/shorts, and live precision/recall against the ground truth. Nothing is saved.
- **Free trial until 28 February 2027 (NZ time):** no pass needed and none can be bought (`lib/wolf-vision-trial.ts`, enforced by `/api/wolf-vision/pass`); a FREE NOW banner with the days left and the prices from 1 March 2027 leads the start screen, the mode buttons say FREE NOW, and the Arena's "Set up Wolf Vision" links carry a FREE badge. From 1 March 2027 00:00 NZDT the paywall below applies automatically.
- **Where:** the **Wolf Vision** tab in the profile app (`/profile/wolf-vision`, standalone or `?challenge=ID` from an Arena match: the Arena links open it there), with the free-trial / pass messages. The old `/match-analyzer` address redirects there (query kept).
- **AI-enhanced tracker (paid after the trial):** NZ$5 to track a live match, NZ$2 to analyse an uploaded video (Stripe Checkout; one pass = one session, resuming within 6 h reuses it; table `wv_passes`). Production charges real money; previews and local runs give free test passes; the test scenario is free. AI layers, all on the phone: person detection in two passes (whole frame, then a closer look at the far half of the court), MediaPipe pose on the four players (racket-arm swings, who was nearest the shuttle), and a tiny neural shuttle checker (`lib/ma/checker.ts`, weights in `lib/ma/models/shuttle-checker.ts`).
- **Auto-training:** every session fine-tunes the shuttle checker on the phone from the tracker's own verdicts (anchored to the shared weights), and at the end sends only the learned weights (never video) to `/api/wolf-vision/model`; every 3 sessions they are averaged into new shared weights (tables `wv_updates`, `wv_models`; outliers are kept out). Players can switch sharing off in set-up.
- **Labelling set:** `/profile/wolf-vision/label`: play a match video slowly and press 1–4 at each hit; saved to `wv_labels` (or downloaded as JSON) to train and measure the engine.
- **Long matches:** the recording is written to the phone's storage in chunks (2.5 Mbps, stops at 40 min or low storage); the totals are autosaved every 30 s and an unfinished match can be resumed; the overlay shows camera / analysed / detector frame rates, and the detector slows down automatically when the phone falls behind.
- **Code:** engine in `lib/ma/` (`engine.ts` ties it together; `lens.ts`, `identity.ts`, `hungarian.ts`, `shuttle.ts`, `audio.ts`, `hits.ts`, `quality.ts`, `flight.ts`; simulator `sim.ts`, `simrun.ts`), browser glue and overlay in `components/match-analyzer/`. Tests: `tests/match-analyzer-auto.test.ts` (including a 40 s end-to-end simulated game) and `tests/match-analyzer.test.ts`.
- **Assets:** the MediaPipe WebAssembly runtime is copied to `public/mediapipe` before `dev`/`build` (`scripts/copy-mediapipe.mjs`, git-ignored); the ~7 MB person-detection model is downloaded once from Google's model storage (allowed in the CSP).

### Home page app showcase (`#app`)

Between the gallery and membership, "The Wolf App" (`components/AppFeatures.tsx`, EN/VI) shows the leaderboard and ranks (live rank icons from `lib/rank-art.ts`, phone screenshots) and Wolf Vision (match screenshot, a "Free until 28 Feb 2027" badge that hides itself once `isTrial()` is false). Screenshots live in `public/features/`: the leaderboard and rank card are the real components rendered with sample players (labelled "Sample players"); the Wolf Vision one is a real match. To refresh them, render `LeaderboardView` / `RankCard` with sample props on a throwaway page and capture at 400 px wide, 2x.

### Store links ("Get the app")

Google Play went live on 9 Dec 2026 (`https://play.google.com/store/apps/details?id=com.luvallplay.app`); the luvallplay.com site already links it (Site settings → Google Play URL, seeded in `apps/site/content/site-content.ts`), and the three env names below carry it for this club website and the players' web app (`VITE_PLAY_STORE_URL`). Hidden until the app is live. Set `NEXT_PUBLIC_APP_STORE_URL`, `NEXT_PUBLIC_PLAY_STORE_URL` (https, on apps.apple.com / play.google.com) and `NEXT_PUBLIC_APPLE_APP_ID` (digits) in Vercel. Each turns on: the home page "Get the app" strip (`components/GetTheApp.tsx`), the Smart App Banner on `/login` and `/profile`, and a "Get the app" line in the footer of the club emails (one partial, `lib/store-links.ts`). Unset, the emails are byte-identical to before. The official badge files are an owner download (Apple "Download on the App Store", Google "Get it on Google Play"): put them in `public/badges/` and name them in `STORE_BADGES`; until then a plain text button shows. Neither store's badge is drawn here.

### Shop (`/admin/shop`)

- **Products:** name and description (EN/VI), price, photos, men's/women's fits, sizes S–3XL. The Port Hills Dawn jersey ($30) is added automatically with zero stock.
- **Stock:** a grid per fit and size. Holds are atomic, so nothing oversells.
- **Size charts:** one upload per fit; players see "coming soon" until then.
- **Orders:** "Paid cash & collected" records the cash as a Stripe invoice paid out of band, so Financials imports it as *Cash* under *Jersey & merchandise*. Card sales carry `metadata.type = "shop"`. Orders also export to Excel.
- **Daily cron:** reminds players about cash reservations ending soon and releases lapsed holds.

### Photos (`/admin/photos`)

- **Upload:** photos go straight from the browser to the public Blob store (connected with the prefix `PHOTO`, or `PHOTO_BLOB_READ_WRITE_TOKEN`). GPS data is removed from originals without re-compressing (`lib/exif-gps.ts`), and the display copy and thumbnail are made in the browser.
- **Safety check:** Google Cloud Vision SafeSearch (`GOOGLE_VISION_ENABLED=1`, free for the first 1,000 images a month).
  - Adult, violence or racy rated LIKELY or above → blocked, and the admins are emailed.
  - POSSIBLE → held for review.
  - Anything else → straight into the Gallery.
  - Without the check, every photo waits for review.
- **Gallery:** the homepage Gallery mixes club and approved player photos, with credits; `/gallery` shows them all. The lightbox has "Download original".
- **Storage:** the free Blob allowance is 1 GB, and the admin page shows how much is used. Past ~700 MB, move photos to Cloudflare R2 (10 GB free).

### API, webhooks, MCP

- **Access keys:** players create them under Player → Connected apps, with scopes `read:stats`, `read:attendance`, `read:calendar` and `write:activity`. Only hashes are stored.
- **REST** (`Authorization: Bearer tw_…`):
  - `GET /api/v1/me`, `/me/attendance?from&to`, `/me/round-robin`, `/me/stats`;
  - `POST /api/v1/me/activity` (`{"date":"YYYY-MM-DD"}`): stored unconfirmed until an admin confirms it on **Admin → Players**;
  - public: `GET /api/v1/leaderboard?metric&period&key` and `/api/v1/sessions/upcoming`.
- **Calendar feed:** `/api/v1/me/calendar.ics?token=…`.
- **MCP server:** `POST /api/mcp` (Streamable HTTP, JSON responses, stateless), with the same data and permissions.
- **Webhooks:** for `attendance.recorded`, `round_robin.result` and `photo.approved`.
  - Signed `X-ThreeWolves-Signature: t=<unix>,v1=<HMAC-SHA256 of "t.body">`.
  - Retried with backoff, and by the daily cron.

### Tests

`npm test` runs unit tests for the pure logic: periods, streaks, ranking, the SafeSearch rule, phone formatting, redirect safety and GPS removal.

## Speed

- **Functions run next to the database, in Sydney.** On 17 Nov the database moved from AWS `us-east-1` to a Neon database in `ap-southeast-2` (Sydney), connected with the prefix `SYD`; `DATABASE_URL_VAR=SYD_POSTGRES_URL` points the app at it and `vercel.json` runs functions in `syd1`. Before: ~217 ms per query from Sydney to the US, and ~16 s for the first visit after a quiet spell. The old database is kept as a backup for a couple of weeks.
- **Moving everything to Sydney** (faster still for NZ): create a Neon database in AWS `ap-southeast-2`, copy the data across (Neon's import tool, or `pg_dump`/`pg_restore`), connect it to the project in Vercel → Storage, and set `"regions": ["syd1"]` in `vercel.json`. Neon's free plan sleeps after 5 idle minutes, so the first visit after a quiet spell waits for it to wake up.
- **Start-up table checks run once per deployment** (`lib/schema-gate.ts`): the first server of a new deployment runs each module's `CREATE TABLE IF NOT EXISTS ...` and records it in `schema_runs`; later cold starts do one query and skip the rest. Local development always runs them.
- **Database:** Neon Postgres in Sydney (AWS ap-southeast-2), with functions in `syd1`. It's connected with the prefix `SYD`; `DATABASE_URL_VAR=SYD_POSTGRES_URL` makes the app use it as `POSTGRES_URL` (`lib/db-switch.ts`, applied in `instrumentation.ts` and `next.config.ts`). Keep that setting unless the database is reconnected without a prefix. The old US database was retired in Nov 2026; deploys from before the move pointed at it and can't be rolled back to.
- **Speed check:** `GET /api/health/db` shows the function and database regions, five round-trip times and the start-up cost (open on previews; admins only in production).

## Development

```bash
npm run dev
```

## Deploy

Push to GitHub and import in Vercel. Add all env vars from `.env.example`.

## Security

- Stripe webhook signature verification
- Server-side pricing (never trust client amounts)
- Rate limiting on API routes
- Player sessions, sign-in codes and API keys stored only as hashes
- CSP + security headers in `next.config.ts`
- Optional Cloudflare Turnstile on booking forms
