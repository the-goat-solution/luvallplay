# Launch checklist: what the owner does (updated 2 Dec 2026)

**Where things stand (2 Dec, after the pre-release sweep).** Parts A and B below are done except where a line says otherwise: the launch work is on `main`, production's database is at `0038`, Social is on for Three Wolves, the review sign-in and Sign in with Apple are set, and signed builds are on TestFlight and on Play's internal track. The apps' privacy policy and terms are published (owner's approval, 2 Dec). What is left for you is **only what no API can do**:

| # | Where | What | From |
|---|---|---|---|
| 1 | App Store Connect → the app → **App Privacy** | Answer the privacy questions and press Publish | `docs/store/app-privacy-apple.md` |
| 2 | Play Console → App content → **Data safety** | Fill in and save | `docs/store/data-safety.md` |
| 3 | Play Console → App content → **Content rating**, **Target audience**, **Ads**, **Child safety standards** | Fill in and save | `docs/store/content-rating.md` |
| 4 | Play Console → App content → **App access** | The review address and its fixed code (as you typed them in App Store Connect) | the password manager |
| 5 | Play Console → Store settings → **Privacy policy** | `https://luvallplay.com/en/privacy` | |
| 6 | Vercel → the web project → Production | `GOOGLE_VISION_ENABLED` = `1` if it isn't set (without it every Community photo waits for a moderator), and `PLATFORM_MODERATOR_EMAILS` holds every person who should get reports. Then **Admin → Setup check**: "Moderators' emails" must be green | |

Everything else Claude does with the **Store listing** workflow (`docs/store/README.md`): both stores' listing text and pictures, Apple's categories, age rating answers, review notes and build, and, when you say go, **sending to App Review** (`submit_ios`) and the **Play production release** (`play_release`). Each store refuses a submission until its forms above are done, and the run says which.

**Updates over the air (December 2026).** Small fixes to the players' app can reach phones without App Review once the shell with the updater is in the store: setup, the order for a fix, and how to undo one are in [`docs/OTA-UPDATES.md`](../OTA-UPDATES.md). Two items for you: the GitHub secret `OTA_BLOB_TOKEN` and the variable `OTA_BASE_URL`.

Still to do later, not blocking: nightly backups (B1 below), `HOUSEKEEPING_APPLY`, counsel's review of the legal texts in January.

Rules for every step:
- **Secrets never go in chat, a ticket or the repository.** Paste them only into the Vercel, GitHub, Apple, Google or Neon field named, and keep a copy in the password manager.
- **Vercel settings only reach a new deployment.** After changing any variable, redeploy that project: Deployments → the newest Production deployment → ⋯ → **Redeploy**.
- "The web project" below means the Vercel project that serves `www.threewolvesbadminton.org` (site, admin and API). `luvallplay-app` is the players' app, `luvallplay-site` is luvallplay.com.

---

> The parts below are the record of the launch steps as they were written on 1 Dec. Where they disagree with the table above, the table wins: A6 is done (production is at `0038`), A8 is done, B6 is done, the App Store app's primary language is English (Australia), and C2's App Store rows and screenshots are the workflow's.

## Part A: before merging (this week)

### A1. Quick checks in Vercel (10 minutes)

Open Vercel → the web project → **Settings → Environment Variables**, filter to **Production**, and check:

| Variable | Must be | If not |
|---|---|---|
| `SOCIAL_PILOT_TENANTS` | empty or missing (for now) | If it lists anything, tell Claude before merging |
| `RESEND_API_KEY`, `EMAIL_FROM` | both set | Without them, moderation alerts and sign-in codes silently don't send. Resend → API Keys → create one with "Sending access"; `EMAIL_FROM` is the verified sender, e.g. `Three Wolves <hello@luvallplay.com>` |
| `PLATFORM_MODERATOR_EMAILS` | Kim's address, your address **and** `safety@luvallplay.com`, comma-separated | Serious reports only alert this list. `safety@` gets nothing unless it is in it. Edit → add it → Save |
| `SAFETY_CONTACT_EMAIL`, `MODERATION_KEKS`, `CRON_SECRET` | set | Tell Claude |
| `NEXT_PUBLIC_SENTRY_DSN` | set (the Sentry integration adds it) | See A4 |

Then redeploy the web project if you changed anything. Finally open **Admin → Setup check** on www.threewolvesbadminton.org: "Email (Resend)", `MODERATION_KEKS` and the cron secret must be green.

### A2. Sign in with Apple keys (15 minutes; full guide: `docs/SETUP-apple-signin.md`)

You already have the key and the `.p8` file. In the web project, **Production**, mark each **Sensitive**:

| Variable | Value |
|---|---|
| `APPLE_SIGNIN_CLIENT_IDS` | `com.luvallplay.app` (already set) |
| `APPLE_TEAM_ID` | `75XLUPLLJ9` (already set) |
| `APPLE_SIGNIN_KEY_ID` | the 10 characters in the key's file name `AuthKey_XXXXXXXXXX.p8` |
| `APPLE_SIGNIN_PRIVATE_KEY` | the whole text of the `.p8` file, including the `-----BEGIN…` and `-----END…` lines |
| `APPLE_TOKEN_KEKS` | `apple1:` then the output of `openssl rand -base64 32` (run it in Terminal on your Mac) |

Then in the Apple Developer site: **Certificates, Identifiers & Profiles → Services → Sign in with Apple for Email Communication → Configure** → add the domain of your `EMAIL_FROM` address (e.g. `luvallplay.com`) and that exact sender address. Without this, people who choose "Hide My Email" never receive their sign-in codes.

Redeploy the web project.

### A3. The App Review account (20 minutes; full guide: `docs/plans/store/review-signin.md`)

You already set `REVIEW_SIGNIN_EMAIL` and `REVIEW_SIGNIN_CODE_SHA256`. Remaining:
1. On your phone or the web app, sign in with the review address and the fixed code. Fill in a first and last name.
2. Make it a member of Three Wolves the way any member joins (decision D2; the committee agreed). Don't give it any admin role (the app refuses anyway).
3. Check: a wrong code is refused, and the fixed code with any other address is refused.

### A4. Sentry privacy settings (15 minutes)

1. Sentry → your organisation → the project the Vercel integration made → **Settings → Security & Privacy**:
   - turn on **Prevent Storing of IP Addresses**;
   - **Advanced Data Scrubbing → Add Rule**, five times, each "Remove" / "Anything" on the field: `user.id`, `user.ip_address`, `contexts.device.id`, `contexts.app.device_app_hash`, `contexts.device.name`.
2. **Settings → General → Data retention** (if your plan offers it): 90 days or less.
3. Copy the DSN: **Settings → Client Keys (DSN)** → the `https://…@….ingest…sentry.io/…` line. It is not secret.
4. Put that DSN in two places:
   - Vercel → `luvallplay-app` → Settings → Environment Variables → `VITE_SENTRY_DSN`, **Production** → Save → redeploy `luvallplay-app`;
   - GitHub → the repository → **Settings → Secrets and variables → Actions → Variables** tab → **New repository variable** → name `SENTRY_DSN_APP`, value the DSN. (The iOS and Android builds read it.)

### A5. The delete-account page on luvallplay.com (10 minutes)

1. Cloudflare → **Turnstile** → the widget whose **secret** is the web project's `TURNSTILE_SECRET_KEY` (the API's widget, not the one luvallplay.com's contact forms use) → **Settings → Hostnames** → add `luvallplay.com` and `www.luvallplay.com` → Save. Copy its **Site Key**.
2. Vercel → `luvallplay-site` → Environment Variables → `NEXT_PUBLIC_APP_TURNSTILE_SITE_KEY` = that site key, **Production** → Save → redeploy `luvallplay-site`.

Without it, luvallplay.com/delete-account shows "delete in the app, or email hello@luvallplay.com" instead of the form. That's acceptable to the stores, but the form is better.

### A6. Apply database migrations 0028–0030 (5 minutes for you; full steps: `docs/plans/phase-3-runbook.md` §13.4a)

Production has `0000`–`0027`; `0028`, `0029` and `0030` are pending (`0030` only records the Sign in with Apple table production already has, and changes nothing there).

1. ✅ **Done by Claude (1 Dec):** the check run to `0030` with apply off passed: each migration's data check `RESULT: ✔ passed.`, no schema drift, copy deleted. Production unchanged. (For the record, the steps: GitHub → **Actions** → **Production database migration** → **Run workflow**, from `claude/pensive-dirac-j0r4ll`, **apply** off, **to** `0030`.)
2. Make the restore point **in the Neon console** (if the Neon console says the branch limit is reached, delete an old branch that isn't `main` or `tw-test` first): project `three-wolves-sydney` → **Branches** → **Create branch** → name `restore-0028-0030`, parent `main`, "Current point in time" → Create. (The **Neon restore point** workflow, which Claude would run for you, cannot be started yet: GitHub only offers "Run workflow" for workflow files that are on `main`. It works after the merge, or after a small pull request that adds just the two new workflow files and their scripts to `main`, which you may approve; see runbook §13.6. Use it for later restore points. A restore point counts toward the 10-branch limit.)
3. Tell Claude "go" once the restore point exists. Claude runs the workflow again with **apply** on and **to** `0030`: it tests on a fresh copy again, then applies to production, and Claude sends you the summary (`0028`, `0029` and `0030` must say `applied`).

### A7. The UI thread's work ✅

The UI session's work reached `main` as pull requests #299–#304, and this branch has merged `main` since, so nothing unfinished rides along any more.

### A8. Merge (10 minutes, once A6 and A7 are done)

Tell Claude "open the pull request". GitHub then runs every check, including some that can't run in Claude's sandbox: the workflow linter, the secret scan and the iOS simulator build. When all are green, press **Merge**. Vercel then deploys the three sites, an Android build runs (build only), and the three scheduled jobs start:
- the weekly Neon clean-up;
- daily housekeeping (counts only);
- the nightly backup, which fails each night until B1 is done.

---

## Part B: after merging, before the beta

### B1. Nightly backups (20 minutes; details: runbook §13.5)

This part happens after the merge, so the new workflows are on `main` by then. Claude creates the backup login for you with the workflow **Production database operations** (operation `backup-password-reset` for the role that exists today, or `backup-role` if a clean one has to be created; runbook §13.6), so nothing is pasted into Neon. If the reset refuses because `backup_ro` has more privileges than a backup login should, Claude tells you the one fix: `DROP ROLE backup_ro;` in the Neon SQL editor, then `backup-role`.

1. **Your encryption key pair, on your Mac** (`brew install age`, once): `age-keygen -o luvallplay-backup-key.txt`. The line `# public key: age1…` is the public key. Store the **whole file** in the password manager and keep it off the server: only it can open a backup. Tell Claude the public key (it is not secret).
2. **The backup login (Claude runs the workflow; you do two commands).** `backup_ro` already exists in production (1 Dec check) but nobody has its password, so Claude runs **`backup-password-reset`** (not `backup-role`): dry run, then apply with `confirm` = `backup-password-reset` and `age_recipient` = your public key from step 1. The job sets a new random password on `backup_ro` (any old one stops working at once; nothing else uses it) and encrypts the connection string to your public key; the encrypted file is kept 1 day as a run artifact. On your Mac, with your key file from step 1, run the two commands in the run's **Summary** (they download the artifact, decrypt it and pipe it straight into `gh secret set BACKUP_DATABASE_URL`). That replaces "paste into GitHub" in step 4 for `BACKUP_DATABASE_URL`. (By hand instead: the SQL and the Neon **Connect** steps are in runbook §13.5.)
3. **A private Blob store.** Vercel → **Storage → Create → Blob**, name `luvallplay-backups` → connect it to no project → in the store, **Tokens** (or `.env.local` tab) → copy `BLOB_READ_WRITE_TOKEN`.
4. GitHub → repository → **Settings → Secrets and variables → Actions → Secrets** → **New repository secret**, twice: `BACKUP_AGE_RECIPIENT` (the `age1…` public key only) and `BLOB_READ_WRITE_TOKEN` (step 3). `BACKUP_DATABASE_URL` is already set by step 2.
5. Check: Actions → **Database backup** → Run workflow → **apply: ticked** → it must end green.

### B2. Create the store apps (30 minutes)

- **App Store Connect** → Apps → **+ → New App**:
  - Platform iOS, name **Luvallplay**, primary language **English (U.S.)** (the listing in `docs/store/app-store-en.md` is written for it; Play uses English (Australia));
  - bundle ID `com.luvallplay.app`, SKU `luvallplay-ios`, user access Full.
  - Then copy the **Apple ID** number shown under App Information.
- **Play Console** → **Create app**: name **Luvallplay**, default language English (Australia), App, Free, accept the declarations.
- **Play Console → Dashboard**: read whether "Run a closed test with at least 12 testers for 14 days" is listed. If it is, start B4's Play closed test **today**: it decides the earliest date you can publish on Play.
- **Status, 9 Dec 2026: the Android app is live on Google Play** (`https://play.google.com/store/apps/details?id=com.luvallplay.app`) and luvallplay.com links it. The settings below for `NEXT_PUBLIC_PLAY_STORE_URL` (web project) and `VITE_PLAY_STORE_URL` (app project) are still to be set in Vercel.
- **Not before the app is approved and released** (a store link before then opens a "not available" page, and the same setting adds it to members' emails). On release day, set in the web project (Production), together with `PLAYER_APP_URL` (the Three Wolves move, `docs/superpowers/plans/2026-12-02-three-wolves-sunset.md` §5 Phase 1): `NEXT_PUBLIC_APP_STORE_URL` = `https://apps.apple.com/app/id<Apple ID>`, `NEXT_PUBLIC_APPLE_APP_ID` = the Apple ID, and `NEXT_PUBLIC_PLAY_STORE_URL` = `https://play.google.com/store/apps/details?id=com.luvallplay.app`. Also set `PLAYER_APP_CUTOVER_START` = the approval day (`YYYY-MM-DD`) and `CUTOVER_EMAILS` = `send`: from the next morning without play, the cutover job moves members to the app by itself and emails them (sunset plan §5, §7; `PLAYER_APP_CUTOVER=hold` stops it). Redeploy. The "Get the app" buttons on the Three Wolves site appear.

### B3. First store builds (20 minutes plus waiting)

1. GitHub → Actions → **iOS release** → Run workflow from `main` → **upload: ticked**, server **production**. In the log, check the line that says it found `GoogleService-Info.plist`, and the SDK line (`iOS SDK: iphoneos27.x`).
2. Actions → **Android release** → Run workflow → **upload: ticked**, track internal.
3. On your own iPhone (TestFlight) and an Android phone (Play internal testing):
   - sign in with email;
   - Sign in with Apple (iPhone);
   - book a session;
   - open Arena and Wolf Vision;
   - allow notifications when asked, and choose push for club messages in the app's settings. Then from Admin → Messages send an announcement to a group that holds only you, and check it arrives on both phones.
4. **Test crash for Sentry** (a one-off build that can never go to a store):
   1. Actions → **iOS release** → Run workflow → **upload: ticked**, **test_crash: ticked**. The run is named "… TEST CRASH BUILD", its build number ends in `.1`, and TestFlight's "What to Test" says "TEST CRASH BUILD — do not submit". Then Actions → **Android release** → Run workflow → **upload: ticked**, **test_crash: ticked**: version name `…-crashtest`, a draft release on the internal track named "TEST CRASH BUILD - do not promote". Roll that draft out to internal testers in Play Console (internal track only).
   2. Install them: TestFlight on the iPhone, the internal-testing link on the Android phone.
   3. In the app: Settings → About → **Send a test crash**. It throws a JavaScript error at once; about 4 seconds later the app closes with a native crash. **Open the app again** (the native report is sent on the next start), wait a minute, and repeat on the other phone.
   4. Sentry → project `luvallplay-app` → Issues. Open the event "luvallplay-test-crash: JavaScript test error" and the native crash from the same phone. In each, check: **no user** (no id, email, username), **no IP address**, and **no device id and no device name** (Context → Device: no `id`, no `name`; App: no `device_app_hash`). If any shows, tell Claude before pasting the privacy forms.
   5. Clean up: TestFlight → the build ending `.1` → **Expire build** (or delete it), and Play Console → the draft or internal release named "TEST CRASH BUILD" → delete or leave it unrolled. Never add either to a store submission or promote it. Resolve the two test issues in Sentry.
   - Why it can't reach a store: the app only has the button when built with the `test_crash` option; a normal build's check (`release:check`) fails if that option's variable is set, and a second check fails if the built app contains the test-crash code (`release:check --built-web`). The iOS build is only uploaded to TestFlight, the Android one only to the internal track.

### B4. Beta with Three Wolves members (1 hour, then a few days)

- App Store Connect → the app → **TestFlight** → External Testing → **+** group "Three Wolves beta" → add the build → add testers by email → submit for Beta App Review (about a day).
- Play Console → Testing → **Closed testing** → Create track "Three Wolves beta" → add the same emails as a list → upload or promote the build → Start rollout.
- Invite only members who agreed. Admin → Members → export lists only opted-in emails.

### B5. Stripe and pricing checks (15 minutes)

1. **Claude reads the plans** (after the merge) with the workflow **Production database operations**, operation `check` (read only; its Summary lists the `three-wolves` plans with price and `stripe_price_id`). You need 5 rows, each with a `stripe_price_id` starting `price_`. You compare each with Stripe → Product catalogue: same price, **live** mode. (By hand instead: Neon SQL editor, `SELECT plan_id, price_nzd, stripe_price_id FROM pricing_plans WHERE tenant_id = (SELECT id FROM tenants WHERE slug = 'three-wolves') ORDER BY sort;`.)
2. Stripe **test mode**:
   - make a test member's subscription past due (Stripe → the customer → the subscription → "Update payment" with card `4000 0000 0000 0341`, then advance the test clock or wait for the retry);
   - in the app, that member sees **Pay the overdue bill** and pays with `4242 4242 4242 4242`;
   - then check in Stripe that the customer's **default payment method** is now the 4242 card. If it isn't, tell Claude: renewals would fail again.

### B6. Legal texts (1 hour)

1. Read `apps/site/content/legal/drafts/` (privacy policy and terms, en and vi). Fill in every `[[OWNER …]]` blank: company legal name, address, contact. Or send Claude the answers in chat (no secrets are involved).
2. Tell Claude "publish the legal texts". It moves them live, and a test makes sure no blank is left.
3. Sanity Studio (luvallplay.com's studio) → **Site settings**: the contact email is `hello@luvallplay.com`. → the **child-safety** legal page: replace it with the text in `docs/plans/store/child-safety-process.md` (Claude can paste it for you if asked).

---

## Part C: submission (plan: 8–11 Dec)

### C1. Switch Social on for Three Wolves (on submission day; full steps: `docs/rehearsals/2026-12-social-switch-on.md`)

1. First, the committee posts a welcome and a few real photos (with permission) so the feed isn't empty.
2. **Claude finds N and switches the modules** (after the merge) with the workflow **Production database operations** (runbook §13.6): `check` lists the tenants (the `id` of `three-wolves` is N; don't assume 1), then `social-on` (dry run, then apply with `confirm` = `social-on`) runs the page's SQL for `three-wolves` only and shows the rows before and after. You only tick **apply** and type the confirm if Claude asks you to start it. (By hand instead: the SQL in `docs/rehearsals/2026-12-social-switch-on.md`, step 2.)
3. (No owner step: it is part of step 2.)
4. Vercel → the web project → `SOCIAL_PILOT_TENANTS` = `N` (just the number), Production → redeploy.
5. Check: as a member, Home shows **Community**, Join works, a post has Report and Block. Have someone report one of your posts with a serious reason: Kim, you and safety@ each get the email. Then Dismiss it in Admin → Moderation.
6. Undo at any time: empty `SOCIAL_PILOT_TENANTS` and redeploy. To switch the rows off as well: the same workflow, operation `social-off`.

### C2. Paste the store forms (2 hours; you attest these, so read them)

| Where | From |
|---|---|
| App Store Connect → App Privacy | `docs/store/app-privacy-apple.md` |
| App Store Connect → Age Rating | `docs/plans/store/age-rating.md` (17+ because of Social) |
| App Store Connect → the version page (name, subtitle, description, keywords, URLs, What's New) | **Claude can run the Store listing workflow** (Actions → Store listing: a dry run first, then `apply`) from `docs/store/app-store-en.md`, `app-store-vi.md`; or paste by hand |
| App Store Connect → App Review Information | Sign-in: the review address and the **fixed code** (from the password manager); notes: the "Review notes" section of `app-store-en.md` |
| Play Console → Main store listing (en-AU and vi) | `docs/store/listing-en-AU.md`, `listing-vi.md` |
| Play → App content → Data safety | `docs/store/data-safety.md` |
| Play → App content → Content rating | `docs/store/content-rating.md` |
| Play → App content → Target audience | 18 and over (Social), per `age-rating.md` |
| Play → App content → Child safety standards | the standards page URL and `safety@luvallplay.com`, per `age-rating.md` |
| Play → App content → App access | the review address and the fixed code |
| Screenshots | iOS (`iphone-6.9`, `ipad-13`): **Claude can run the Store listing workflow**, which makes and uploads them. Play (`android/<lang>/phone`, `tablet-7`, `tablet-10`, `feature-graphic.png`): the zip Claude sent, by hand |

The Store listing workflow covers only the App Store version page, app information and iOS screenshots. **App Privacy, Age Rating, App Review Information and all the Play Console forms stay manual** (you attest them).

### C3. Submit and release

- iOS: choose the build → **Add for Review** → release option **Manually release this version** → after approval, release with **Phased Release for Automatic Updates** on.
- Play: Production → Create release → the same build → **Staged rollout 20%** → after a quiet day 50%, then 100%. Halt if Sentry or Android vitals show a crash spike.

---

## Later (not blocking 1.0)

- **Daily housekeeping:** set `HOUSEKEEPING_APPLY=1` only after a week of its counts look right. Ask Claude to read the logs first. Until it is set nothing is deleted, including the members' daily "where used" records, which the privacy notes say are kept 90 days (the Three Wolves move, sunset plan §3.1).
- **Monthly restore drill:** runbook §13.5.
- **Before 31 Jan 2027:** the zod security upgrade (ask Claude).
- **January:** counsel reviews the legal texts and community rules.
- **Vietnamese text:** a native speaker reviews `docs/i18n/vi-review-*.md`.
- **Vision passes:**
  - by early March 2027, approve RevenueCat for Vision passes, live before 31 Mar;
  - after 31 Mar, retake the Vision screenshot and change the "free until" text.
