# Store Launch (Luvallplay v1.0 + Admin + Three Wolves) — Master Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. This is a **master plan**: each workstream (W1–W8) gets its own bite-sized TDD plan (`docs/superpowers/plans/2026-12-0x-<workstream>.md`) written with superpowers:writing-plans when it starts. The tasks below fix the files, the decisions and the proof for each.

**Goal:** Luvallplay 1.0 live on the App Store and Google Play, with Three Wolves Badminton Club as the launch club, its members moved from the website's `/profile` into the app, and the club admin at `www.threewolvesbadminton.org/admin` polished and safe, as soon as possible (target: **approved on both stores by Fri 18 Dec 2026**, before the holiday review slowdown).

**Architecture:** Ship what is already built (the players' app `apps/app` in the Capacitor shell `apps/native`, the API and admin in `apps/web`, the marketing/legal site `apps/site`). **Social is in 1.0 for Three Wolves** (owner decision D1, 1 Dec). Everything else not ready (Marketplace, Juniors, Vision passes, a second club, `admin.luvallplay.com`) stays **hidden** in 1.0 and ships in later updates. The work is store blockers first, then polish, then the release pipeline, then the cutover of Three Wolves members.

**Tech Stack:** Vite + React + TanStack Router/Query (app), Capacitor 8 (iOS/Android shell), Next.js 16 on Vercel (web, admin, API, site), Neon Postgres + Drizzle, Stripe, Firebase Cloud Messaging, Sanity, GitHub Actions (CI, `ios-release.yml`, `android-release.yml`).

**Spec:** this plan's own inputs:
- the 25 Nov audit, `docs/plans/luvallplay-audit-2026-11-25.md`;
- the build plan §4.3 and §4.5 (store rules) and §11.3 (gates), `docs/plans/luvallplay-build-plan.md`;
- the store packs in `docs/store/*` and `docs/plans/store/*`;
- the cutover plan, `docs/plans/phase-4-cutover.md`;
- the code survey of 1 Dec 2026, summarised in "Where we are" below.

---

## Where we are (1 Dec 2026, `main` @ `b024411`)

**Already done:**
- **Builds:** signed iOS builds reach TestFlight from CI. Android AABs are signed, and the app is on Play **internal testing**.
- **Store requirements:** Sign in with Apple is built (switched off). Two-tap in-app account deletion and data export work. The privacy manifest exists. The review sign-in code is built (switched off). Target SDK is 36. App Links and Universal Links have real fingerprints.
- **Audit fixes:** C0–C7, H1–H4, H7–H10 and webhook SSRF are fixed. Three Wolves is tenant #1, and the admin has a white-label theme (A1–A3).

**What blocks a public store release:**

| # | Blocker | Evidence |
|---|---|---|
| B1 | **iOS crash risk.** No `NSMicrophoneUsageDescription`, yet Vision asks for the microphone, and every `accept="video/*"` picker offers "Take Video". Android also lacks `RECORD_AUDIO`. | `packages/vision/src/ui/pipeline.ts:151`, `apps/native/ios/App/App/Info.plist`, `AndroidManifest.xml` |
| B2 | **No app privacy policy is published or linked in the app.** Apple 5.1.1(i) and Play User Data both require one. The current notice covers the website only. | `apps/site/content/legal/privacy.en.md:7`; grep shows no privacy or terms link in `apps/app` |
| B3 | **No public "delete my account" web page.** Play Data safety requires it. | `docs/store/data-safety.md:11` |
| B4 | **The privacy manifest and the store labels miss data the app collects:** health (child's medical note), phone, purchase history, messages, gameplay. | `PrivacyInfo.xcprivacy`, `apps/app/src/screens/family/Care.tsx` |
| B5 | **iOS push is broken on `main`.** Open PR #295 fixes it (Firebase on iOS), but it needs owner secrets. | PR #295 |
| B6 | **Vision passes bought on the web unlock in the app with no in-app purchase (Apple 3.1.3(b)).** After the trial ends on 28 Feb 2027 the feature is locked with no way to buy it. | `MatchAnalyzer.tsx:1272`, `lib/native/platform.ts:29-38` |
| B7 | **User content in the app with no report or block:** Arena challenge notes, pair names, avatars outside Social, gallery photos (Apple 1.2). | `apps/app/src/screens/arena/Board.tsx:157,179` |
| B8 | **The review account must see a working club.** Otherwise the reviewer gets the `NoClub` screen, a 4.2 / 2.1 rejection. | `apps/app/src/screens/Home.tsx:66-85` |
| B9 | **No crash reporting** (H6). The cutover's "two quiet weeks" depends on it. | `apps/web/instrumentation.ts`, `apps/app/src/components/Crash.tsx` |
| B10 | **Commercial hosting.** Vercel Hobby forbids commercial use, and Neon's free plan keeps only 6 hours of restore history (gate 2). | `docs/plans/phase-4-handoff.md:93` |

---

## Global Constraints

- **Bundle id / package:** `com.luvallplay.app`. It can never change. Apple team `75XLUPLLJ9`. Play organisation account "The GOAT Solution".
- **Builds:** Xcode 26 / iOS 26 SDK or later (Apple, enforced since 28 Apr 2026). Android target SDK 36 (Play, since 31 Aug 2026).
- **Apple age rating:** the new age-rating questions must be answered in App Store Connect by **12 Jan 2027**.
- **1.0 scope:** Social is on for Three Wolves only (`SOCIAL_PILOT_TENANTS` = Three Wolves' tenant id). Marketplace, Juniors, Vision passes, Find a club and Connected apps stay hidden in store builds. The listing promises only what the build does (`docs/store/README.md` rules).
- **Audience and rating:** 18+ only. With Social in the build the rating is **17+ on the App Store and Mature 17+ on Google Play** (`docs/plans/store/age-rating.md`, which supersedes `docs/store/content-rating.md` where they differ). There is no Families policy. Play's Child Safety Standards declaration is required (social app).
- **Payments:**
  - Memberships, session fees and shop goods stay on Stripe. These are real-world services, so Apple 3.1.3(e) applies; say so in the review notes.
  - No digital goods are sold in the store apps.
- **Data and money changes:** no production data change, migration or environment switch without the owner's explicit OK. This follows the existing protocol: rehearsal on a Neon branch → dry run → owner OK → run → recorded in a runbook.
- **Copy:**
  - Every new string goes in `packages/i18n` in **en and vi**. The `Messages<AppKey>` type enforces this.
  - Vietnamese drafts are flagged for native review. The Social strings (`packages/i18n/src/social.ts`, an unreviewed first draft) must be reviewed before submission, because Social is in 1.0.
  - No new "Three Wolves" literal outside club data (`tests/club-literals.test.ts`).
- **Secrets:** never in the repo or chat. They go in GitHub Actions secrets or Vercel env only.
- **Branches:** work lands by PR to `main`, one PR per task or task group. CI (`ci.yml`) must be green.

## Review Focus

1. **The reviewer's first 60 seconds.** Fresh install → sign in with the review code → Home shows a club with play days, Arena and a leaderboard. Pin it with an e2e journey that signs in as the review address against a seeded club and asserts Home is not `NoClub` (W1 Task 1.6).
2. **Denied permissions.** Camera, microphone, photos or notifications denied must not crash or blank the screen. Each must show a plain "turn it on in Settings" state. Pin it with a Vision e2e that stubs `getUserMedia` to reject and asserts the fallback copy (W1 Task 1.1).
3. **Vietnamese phone language.** Every new screen (legal links, report sheet, delete page) renders in vi with no English left. The i18n type check plus an e2e run under `vi` cover this (W1, W2).
4. **Offline or captive Wi-Fi at launch.** The app must reach Home from cache or show the existing `StartupError` with Try again, never a blank web view. Pin it with the existing offline e2e on the native build (W6 Task 6.3).
5. **The Stripe return inside the native shell.** The `return_url` is built from `window.location.origin` (`CardPayment.tsx:71`), which is `capacitor://localhost` on iOS. A redirect-type payment method must come back into the app. Pin it with a unit test that the native build uses the public app URL (W1 Task 1.7).

---

## Owner decisions (answered 1 Dec 2026)

| # | Decision | Answer |
|---|---|---|
| D1 | 1.0 scope | **Three Wolves, with Social on.** Marketplace, Juniors and passes are hidden. Gate Z becomes a launch blocker (W10) |
| D2 | App Review demo account | **The review address is a member of Three Wolves on production**, with the committee's OK. Reviewers see real members' display names, avatars and Social posts. It goes through Join Social (18+ and the rules) like anyone else |
| D3 | Vision in store apps | **Free in store builds until 31 Mar 2027**; no pass check in native. StoreKit/Play Billing via RevenueCat in 1.1, shipped before 31 Mar 2027 |
| D4 | Privacy policy and terms for the apps | **Claude drafts, the owner approves, then they are published.** Counsel review follows in January |

Other owner-only items are in **W9**.

---

## Timeline

| Days | Dates | Work |
|---|---|---|
| 0–1 | 1–2 Dec | Decisions D1–D4 (done). Owner starts the W9 setup items and names the child-safety moderators (W10), in parallel |
| 1–5 | 2–6 Dec | W1 store blockers, W2 legal pages, W3 security, W4 crash reporting. Run by agents in parallel |
| 3–9 | 4–10 Dec | W5 UI polish, W7 admin polish, W8 Three Wolves assets. Step 11 (owner OK, earliest after the 3 Dec heartbeat) |
| 6–10 | 7–11 Dec | W6: release pipeline, screenshots, TestFlight external beta and Play closed testing **with Three Wolves members** |
| 10 | Fri 11 Dec | **Submit both stores.** Apple usually reviews in 24–48 h; a new Play app takes up to ~7 days |
| 14–17 | 15–18 Dec | Approved. Phased release (iOS 7-day phased, Play staged 20% → 100%). Three Wolves cutover begins (W8 Task 8.5) |
| — | Jan–Mar 2027 | 1.1 (by early March): RevenueCat passes before 31 Mar, `admin.luvallplay.com`, counsel-reviewed legal and community rules |

---

## W1 — Store blockers in the app and shell (fully automated)

### Task 1.1: Microphone permission, and graceful denials

**Files:**
- Modify: `apps/native/ios/App/App/Info.plist`: add `NSMicrophoneUsageDescription`; replace `UIRequiredDeviceCapabilities` `armv7` with `arm64`.
- Modify: `apps/native/android/app/src/main/AndroidManifest.xml`: add `android.permission.RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS`, plus `<uses-feature android:name="android.hardware.microphone" android:required="false"/>`.
- Modify: `packages/vision/src/ui/pipeline.ts:151`: a denied or missing microphone falls back to video-only analysis (no impact sounds) with a notice, never a throw.
- Test: `apps/native/tests/shell.test.ts` (plist and manifest assertions); `packages/vision` test via `apps/web/tests/packages-pure.test.ts`, or a new `apps/app/tests/vision-permissions.test.ts`.

- [ ] Write the failing tests:
  - plist has `NSMicrophoneUsageDescription` (non-empty) and no `armv7`;
  - manifest has `RECORD_AUDIO`;
  - `startAudio()` with a `getUserMedia` that rejects `NotAllowedError` resolves to `{ audio: false, reason: "denied" }`.
- [ ] Run `pnpm --filter native test`. Expected: FAIL.
- [ ] Implement. Copy for the usage text: "Luvallplay listens for the sound of each hit while Vision tracks your match. Nothing is recorded or sent." Add the vi string to `InfoPlist.strings` (Task 1.5).
- [ ] Run `pnpm --filter native test && pnpm --filter app test`. Expected: PASS.
- [ ] Commit: `[lane N] Microphone permission text for Vision; arm64; denied mic falls back to video only`.

### Task 1.2: Legal links inside the app

**Files:**
- Modify: `apps/app/src/screens/Settings.tsx` (new "About" group): Privacy policy, Terms, Community rules, Support, Delete account on the web, and the app version.
- Modify: `apps/app/src/screens/SignIn.tsx`: footer line "By continuing you agree to the Terms and Privacy policy".
- Modify: `packages/i18n/src/app.ts`, `app-vi.ts`.
- Test: `apps/app/tests/legal-links.test.ts`; e2e in `apps/app/tests/e2e/app.mjs`.

- [ ] Failing test: Settings renders links whose `href` starts with `https://luvallplay.com/{lang}/privacy` and `/terms`, and they open through `openExternal()` (`@capacitor/browser` in native).
- [ ] Implement. URLs come from one constant `LEGAL_URLS` in `apps/app/src/lib/legal.ts`, keyed by language.
- [ ] Tests and e2e PASS → commit.

### Task 1.3: Privacy manifest and store labels match the real data

**Files:**
- Modify: `apps/native/ios/App/App/PrivacyInfo.xcprivacy`. Add `NSPrivacyCollectedDataTypeHealth` (only if Juniors ships; with D1 it stays hidden, so **don't add it**, and record why in the test). Keep the Social lines already present, and check them against `docs/plans/store/data-safety.md`, `PhoneNumber`, `PurchaseHistory`, `OtherUserContent`/`CustomerSupport` (inbox), and `GameplayContent` (match stats). Each is linked, not used for tracking, purpose App Functionality.
- Modify: `docs/store/data-safety.md`; new file `docs/store/app-privacy-apple.md` with the App Store Connect "App Privacy" answers.
- Test: `apps/native/tests/privacy-manifest.test.ts`. It parses the plist and asserts the set of collected types equals `EXPECTED_TYPES` in that test. It also checks each type is justified by a data-map entry in `docs/store/data-map.json` (new: one row per collected field with its source file).

- [ ] Failing test → implement → PASS → commit.

### Task 1.4: Vision in store builds (D3)

**Files:**
- Modify: `apps/app/src/lib/native/platform.ts`: new `visionFreeInNative(): boolean`. It returns `isNative() && Date.now() < VISION_TRIAL_END` (`2027-04-01T00:00:00+13:00`).
- Modify: `packages/vision/src/ui/MatchAnalyzer.tsx:1272,1307-1315`. In native, no pass state and no paywall: every feature is open until the trial end. After the trial end, native shows "Vision is being updated, check for an app update". A 1.1 build with IAP is required before that date, and this is tracked in W9. Update the "free during the trial" line in `docs/store/listing-*.md` to 31 March 2027.
- Test: `apps/app/tests/platform.test.ts`.

- [ ] Failing tests:
  - native, before the end date: no `passReady` gate is consulted;
  - native, after it: the update notice shows;
  - web: unchanged.
- [ ] Implement → PASS → commit.

### Task 1.5: Native localisation (en, vi)

**Files:**
- Modify: `Info.plist`: `CFBundleLocalizations` = `en`, `vi`.
- Create: `apps/native/ios/App/App/vi.lproj/InfoPlist.strings` and `en.lproj/InfoPlist.strings`, with the camera, photo and microphone texts. Add them to `project.pbxproj` as a variant group.
- Create: `apps/native/android/app/src/main/res/values-vi/strings.xml` and `res/xml/locales_config.xml`, referenced from the manifest's `android:localeConfig`.
- Test: `apps/native/tests/shell.test.ts`: both languages exist and have the same keys.

### Task 1.6: Report and block wherever another player's words or pictures appear outside Social (B7)

Social already has report and block on every post, comment and profile (journeys APP65, APP70). This task covers the rest of the app.

**Files:**
- Reuse: `apps/app/src/components/ReportSheet.tsx` and the moderation API (`apps/web/lib/moderation`). A new report target kind `arena_note | pair_name | avatar | gallery_photo` needs a migration that widens the `content_reports.target_kind` CHECK. It follows the data-change protocol, and the owner OKs the production run.
- Modify: `apps/app/src/screens/arena/Board.tsx` (⋯ on challenge cards), `Leaderboard.tsx` and `Player.tsx` (⋯ on another player's card), and the gallery photo view.
- Block in 1.0 means "hide this player's notes, pair name and avatar from me". It reuses `social_blocks` if that table is club-scoped. Otherwise use a new `player_blocks` table; the sub-plan decides after reading `packages/db/schema.ts`.
- Test: `apps/web/tests/report-targets.test.ts` (API accepts the new kinds, scoped to the club) and app e2e (APP-R1: report an Arena note, and it appears in Admin → Moderation).

### Task 1.7: Links back into the app, and the build version

**Files:**
- Modify: `apps/app/src/components/CardPayment.tsx:71`: `return_url` comes from `publicAppUrl(path)` (`apps/app/src/lib/native/public-url.ts`), not `window.location.origin`.
- Modify: `.github/workflows/ios-release.yml` and `android-release.yml`, plus `apps/native/android/app/build.gradle:12-13` and `project.pbxproj` `MARKETING_VERSION`:
  - the marketing version is read from `apps/native/package.json` `version`, set to `1.0.0`;
  - the build number is `github.run_number * 10 + github.run_attempt`, so a re-run never duplicates one.
- Modify: both release workflows run the full `pnpm --filter native release:check` (no `--allow-placeholder-links` / `--android-only` on `main`).
- Test: `apps/native/tests/test-build.test.ts` (version wiring), `apps/app/tests/public-url.test.ts`.

### Task 1.8: Merge PR #295 (iOS push, Back navigation, notification channels)

- [ ] Get CI green on `claude/eloquent-dirac-0em7t0`. Fix failures by checking out the branch and pushing fixes there.
- [ ] Migration `0028 notify_channels` follows the data-change protocol (rehearse → owner OK → production run) before merge, the same pattern as #273.
- [ ] Merge after the owner adds `GOOGLE_SERVICE_INFO_PLIST` and the APNs key in Firebase (W9). Without them the iOS build still launches with push off (`firebaseReady=false`), so the merge does not wait on secrets.

### Task 1.9: Dynamic Type and status bar

**Files:**
- `apps/app/src/app.css:14-15`: base font `-apple-system-body` under `@supports (font: -apple-system-body)` in native iOS only; keep `rem` everywhere else.
- `apps/app/src/lib/native/shell.ts`: set the status-bar style from the resolved theme (light or dark) whenever it changes. Add `@capacitor/status-bar` to `apps/native/package.json`.
- Test: Playwright run at iOS "Larger Text" via a CSS override snapshot. No clipped buttons on Home, Settings or SignIn (axe + bounding-box overlap check).

---

## W2 — Legal and support pages (drafts automated; owner approves before publish)

### Task 2.1: The app privacy policy and terms

**Files:**
- Modify: `apps/site/content/legal/privacy.en.md`, `privacy.vi.md`, `terms.en.md`, `terms.vi.md`. Widen them from "website" to "Luvallplay apps and website".
- Source of truth: `docs/store/data-map.json` (Task 1.3). Every collected field, processor and retention period in the policy comes from it.
- Processors: Vercel, Neon, Stripe, Firebase/Google, Resend, Sanity, Cloudflare Turnstile, Google Cloud Vision (photo check), Apple (Sign in with Apple).
- Include:
  - NZ Privacy Act 2020 (IPPs, the Privacy Commissioner);
  - the Australian listing locale;
  - the Vietnamese PDPL notice where vi users exist;
  - deletion and export rights with the in-app path and the web path;
  - the support contact.
- Test: `apps/site/tests/legal.test.ts`. Every processor in `data-map.json` is named in both languages, and the "last updated" date is set.
- Skills: `legal:compliance-check` for the first pass, then `humanizer:humanizer` / `zizi-skills:plain-language` for reading level.
- **Owner gate:** read and approve the drafts before merge (D4).

### Task 2.2: Public account-deletion page

**Files:**
- Create: `apps/site/app/[lang]/delete-account/page.tsx`. It explains the in-app path and offers a web form: email → 6-digit code → confirm. The form posts to the existing `apps/web` sign-in and `account/delete` endpoints through CORS (add `https://luvallplay.com` to the allow-list in `apps/web/lib/app-api.ts:32-39`).
- Test: `apps/site/tests/e2e/site.e2e.mjs`. The page loads in en and vi, and the form round-trips against the CI backend.

### Task 2.3: Support page

**Files:**
- Create: `apps/site/app/[lang]/support/page.tsx`. It links help articles, `/contact`, the delete page, and the support email (owner provides; W9).

---

## W3 — Security pass before launch (automated; production switches need the owner's OK)

Run `security-review` and `backend-design:security-reviewer` over `apps/web/app/api`, `apps/web/lib` and `apps/app/src/lib`. Fix everything rated High, and these known items:

| Task | Fix | Files |
|---|---|---|
| 3.1 | Step-up on free-month, retry-payment, stripe-sync and pricing settings | `app/api/admin/{free-month,retry-payment,stripe-sync}`, `app/admin/(console)/settings/page.tsx:58,93`. Tests in `tests/admin-step-up.test.ts` |
| 3.2 | Move the 38 in-memory `checkRateLimit` callers to the shared `rateLimit()` (the `rate_limits` table is live; `RATE_LIMIT_STORE=database` was set 30 Nov) | `lib/security.ts` callers. A ratchet test counts `checkRateLimit(` and allows 0 |
| 3.3 | Pin gallery uploads to our own Blob store | `lib/photos-service.ts:150` |
| 3.4 | CSP: nonce-based `script-src`, removing `'unsafe-eval'` (and `'unsafe-inline'` where Next allows) | `apps/web/next.config.ts:24-35`, `proxy.ts`. Journeys must stay green |
| 3.5 | Dependency and secret scan in CI: `pnpm audit --prod --audit-level high` and gitleaks | `.github/workflows/ci.yml` |
| 3.6 | Session cookie `secure` always on outside local dev | `lib/player-auth.ts` |
| 3.7 | PII-2: switch reads to the sealed phone (`PII_READS`), rehearsed. Dropping the plain columns waits until after launch | `docs/rehearsals/2026-11-pii-phone-sealed.md` (owner OK) |

Then run `zizi-skills:adversarial-review` on the merged diff.

---

## W4 — Crash reporting and monitoring (automated after the owner creates the Sentry org)

### Task 4.0: Create Sentry (owner, about 5 minutes, through Vercel)

Vercel's Sentry integration creates the Sentry organisation and puts its settings into the Vercel projects, so no keys are copied by hand:

1. Vercel dashboard → team → **Integrations → Browse Marketplace → Sentry → Install**.
2. Choose **Create a new Sentry account** (or link an existing one). Pick the free Developer plan. Data region **US** unless you prefer EU; the region can't be changed later.
3. Connect projects **luvallplay** (web, admin, API) and **luvallplay-app** (players' app). Vercel adds `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_PROJECT` and `SENTRY_AUTH_TOKEN` to them.
4. In Sentry → Settings → **Auth Tokens → Create organisation token**, and add it as GitHub secret `SENTRY_AUTH_TOKEN`. The native release workflows need it to upload source maps. Tell Claude when it's done; Claude reads the variable *names* through Vercel to confirm.

### Task 4.1: Sentry on web, app and native

- `apps/web`: `@sentry/nextjs`, `instrumentation.ts` `onRequestError`, and `app/global-error.tsx`. Scrub PII with `beforeSend` (drop email, phone, token, `Authorization` header and cookies).
- `apps/app`: `@sentry/react` in `main.tsx` (top-level try) and `components/Crash.tsx`, with release = `BUILD_ID`. Native: `@sentry/capacitor`.
- Update `docs/store/data-safety.md` and the App Privacy answers: Crash logs and Diagnostics are collected, not shared, purpose App functionality, in the **same** release.
- Test: a unit test that `beforeSend` strips every field in `PII_KEYS`.

### Task 4.2: Uptime and alerts

- Vercel cron health check (`/api/health`, which already exists if the System check page does; otherwise create it), with Sentry alert rules emailing the owner.
- Use `engineering:deploy-checklist` and `operations:runbook` to write `docs/plans/launch-runbook.md`: on-call, rollback (`vercel promote`, store phased-release pause), incident steps.

---

## W5 — UI polish of the players' app (automated, skill-driven)

Process per screen, following the ui-consistency rule:
1. `ui-consistency:finding-patterns` once, which writes the checklist;
2. then, per screen, `ui-design-review:ui-review` + `ui-ux-behaves:review` + `mobile-app-design:ios-review`, which list fixes ranked by importance;
3. `ui-design-review:ui-polish` / `ui-consistency:implementing`;
4. `ui-consistency:verifying` with Playwright screenshots at 393×852 (iPhone), 1024×1366 (iPad) and 412×915 (Android), in light/dark and en/vi.

| Task | Screens | Also run |
|---|---|---|
| 5.1 | SignIn, Welcome, Invite, Handover (first impression) | `mobile-app-design:onboarding`, `ui-ux-behaves:walkthrough` ("new member signs in and books a play day") |
| 5.2 | Home, Player, Leaderboard | `vectorlab-ux-skills:empty-states`, `loaders` |
| 5.3 | Arena flows (pair, challenge, score) | `ui-ux-behaves:walkthrough` ("challenge a pair and confirm a result") |
| 5.4 | Membership, Shop, payments | `ui-ux-behaves:ui-ux-form`, `vectorlab-ux-skills:errors` |
| 5.5 | Vision landing and tracker | `ui-ux-behaves:ui-ux-passive` (permission and processing states) |
| 5.6 | Settings, Inbox, Profile | `ui-ux-behaves:ui-ux-dialog` (delete flow), `copy-check` |
| 5.7 | Whole app | `design-skills:accessibility-audit` (WCAG 2.2 AA), `ui-ux-behaves:audit` ratchet, `ui-ux-behaves:copy-check`, remove dead `screens/Placeholder.tsx` |

Done means:
- a before/after screenshot set is committed to `docs/design/launch-polish/`;
- axe has 0 serious issues;
- e2e is green;
- the bundle stays ≤ 150 KB gz.

The Vietnamese strings changed here are collected in `docs/i18n/vi-review-launch.md` for a native speaker (W9).

---

## W6 — Release pipeline, store assets and beta (mostly automated)

### Task 6.1: Store screenshots, generated

- Create `apps/native/scripts/store-screenshots.mjs`. It uses Playwright against the app built with the review demo data at the required sizes:
  - iPhone 6.9" 1320×2868;
  - iPad 13" 2064×2752;
  - Play phone 1080×1920+, 7" and 10" tablets;
  - Play feature graphic 1024×500.
- Captions come from `docs/store/screenshot-captions.{en,vi}.json`.
- Output goes to `docs/store/screenshots/{ios,android}/{en,vi}/`.
- Use `zizi-skills:app-store` and `zizi-skills:design-assets` for the caption and frame design. Use the Three Wolves club look on screenshots only with the committee's photo and name OK (W8, W9). Otherwise use the seeded demo names on `@review.example`.

### Task 6.2: App Store Connect metadata as code

- Create `docs/store/app-store-en.md` and `app-store-vi.md`: name, subtitle (30), promotional text, description, keywords (100), support and marketing URLs, review notes.
- The review notes, from `docs/plans/store/social-review-notes.md` minus Social:
  - memberships are physical services (3.1.3(e));
  - no digital goods;
  - the demo sign-in;
  - how to reach Arena and Vision.
- Optional automation: extend `.github/scripts/asc.mjs` to push metadata and screenshots through the App Store Connect API (`appInfoLocalizations`, `appScreenshotSets`). It is dry-run by default.

### Task 6.3: Native e2e on real engines

- **Android:**
  - extend `apps/native/scripts/smoke-launch.sh` with a scripted run against `tw-test.luvallplay.com`: sign in with the test review code, book, Arena, photos, offline relaunch;
  - add a Firebase Test Lab matrix: Pixel 8 API 34/35/36, a Samsung mid-range, and a 10" tablet.
- **iOS:**
  - add a simulator XCUITest-free smoke run (`xcrun simctl launch` + screenshot + a log check for crashes) to `ios-release.yml` before upload.

### Task 6.4: Beta with Three Wolves members

- **TestFlight External** group "Three Wolves beta". Members are invited by email from the admin Members list (export of opted-in emails only). Beta App Review takes about a day.
- **Play closed testing** track "Three Wolves beta", with the same list.
  - The organisation account should not need the 12-testers/14-days rule. **Verify** on the Play Console dashboard; if it does apply, start closed testing **on day 1** to keep the date.
- Add a feedback form link in the "What to Test" note (`.github/scripts/asc-what-to-test.mjs`).
- Triage feedback daily with Sentry.

### Task 6.5: Submit and release

- **iOS:** manual release after approval, with a 7-day phased release.
- **Play:** a production staged rollout at 20% → 50% → 100% over 3 days, halted on any crash-rate regression in Sentry or Play vitals.
- Use the `engineering:deploy-checklist` go/no-go list, signed by the owner.

---

## W7 — Admin site launch polish (`www.threewolvesbadminton.org/admin`, automated)

1.0 keeps the admin where it is today (decision AL's `admin.luvallplay.com` comes in 1.1). It must look finished and safe for the Three Wolves committee.

| Task | Fix | Files |
|---|---|---|
| 7.1 | 403/404 pages go inside the admin shell and theme, with no "My Three Wolves" literal and translated words | `apps/web/proxy.ts:93`, new `app/admin/(console)/forbidden/page.tsx` |
| 7.2 | Menu: a "Platform" group for Platform staff, System check and Moderation (all clubs), shown to platform admins only; one Moderation entry per role | `packages/modules/src/registry.ts:456-460` |
| 7.3 | An audit log page with a filter (actor, action, outcome, date) and paging, for owners | new `app/admin/(console)/audit/page.tsx`, `lib/admin-roles.ts listAudit` |
| 7.4 | Admin i18n: the 23 untranslated screens to en/vi. The `UNTRANSLATED_MAX` ratchet goes to 0 | `tests/admin-i18n.test.ts:51`, `packages/i18n/src/admin.ts`, registry attention sentences |
| 7.5 | A4: finish the open form-fields PR; then a UI review per admin area with `ui-ux-behaves:ui-ux-table` and `ui-ux-form`, plus `design-skills:accessibility-audit` | `app/admin/(console)/*` |
| 7.6 | Admin sign-in uses the club's theme from `resolveClubTheme`, not hard-coded Three Wolves copy | `app/login/page.tsx:11,51,64` |
| 7.7 | Journeys A1–A7 are green, plus a visual snapshot of Three Wolves' admin before and after (test plan §Track A gate) | `apps/web/tests/e2e/journeys.mjs` |

---

## W8 — Bringing in the Three Wolves assets

Three Wolves is already tenant #1 (theme, terms "Wolf Points"/"Wolf Vision", 42 pinned emails, Stripe account, members, Sanity site). Here is how each asset feeds the launch:

| Task | Asset | Plan |
|---|---|---|
| 8.1 | **Members (~20 accounts)** | They are the beta testers (W6.4) and the first real users. Cutover steps 1–6 (`phase-4-cutover.md`) start once the app is approved: set `PLAYER_APP_URL` (owner), pilot with the committee, then everyone; freeze `/profile`; retire it after two quiet weeks, with Sentry from W4 |
| 8.2 | **Brand** (navy `#184467`, bronze `#C4892A`, Copperplate + Montserrat, wolf mark, rank art) | It stays club data in `tenants.theme` and `packages/ui/src/three-wolves.ts`, never in platform chrome. Use it in the store screenshots only with the committee's OK (W9) |
| 8.3 | **Website** threewolvesbadminton.org (`apps/web` home + Sanity `apps/studio`) | Add a "Get the app" section with the App Store and Google Play badges once live. Add Smart App Banner meta (`apple-itunes-app`) and a Play link on `/profile` and `/login`. Add store links to the 42 emails' footers via one shared partial; the email golden master is updated deliberately |
| 8.4 | **Files in `apps/web/public/uploads`** | Rename `Three wolves logo transparent.svg` (spaces) and update its references. Move the Facebook-export JPGs and the `Screenshot 2026-06-03…png` files to Sanity or delete them if unused (grep first). Add a test that `public/` has no file names with spaces |
| 8.5 | **Google Drive sheet "Three Wolves Badminton Team"** | Read-only check against the members list, to make sure every current member has an account before the cutover. The report goes to the owner. No data is imported without an OK |
| 8.6 | **Stripe** | Keep the club's own account. Memberships bought in the app go through the existing `lib/payments/membership.ts`. A live-mode check of the app's Payment Element return path on iOS and Android (W1.7) |
| 8.7 | **Gate 3 IP items for Three Wolves** | The UTM Copperplate licence, the wolf and rank art ownership, the photo permissions for screenshots and gallery, and the Vision footage consent. The owner gets answers from the committee (W9). Until they are cleared, store screenshots use the neutral Luvallplay look |
| 8.8 | **Sanity pricing fallback "contract" step** | Remove the fallback now that settings come from the database (pending since Phase 2) |

---

## W9 — Owner checklist (only you can do these)

Start today, in parallel. Each is short; the ones marked ★ block submission.

**Accounts and money** (status 1 Dec)
- ✅ Vercel **Pro** is purchased. Check that the team "Timba Le's projects" shows Pro; renaming it to the company can wait.
- **Neon stays on the Free plan** (owner, 1 Dec). The 6-hour restore window and the 10-branch limit are covered by W11 (regular clean-up, nightly encrypted backups, a monthly restore drill).
- Sentry: the owner installs it through Vercel (steps in W4 Task 4.0); Claude does the rest.
- Confirm the Apple Developer account is an **organisation** account (the seller name shows on the store) and that the D-U-N-S number is on it.
- Paid GitHub plan, so CI can be **required** on `main` (C3). Not blocking.

**Secrets and settings** (exact steps in `apps/native/README.md`, `docs/SETUP-push.md`, `docs/SETUP-apple-signin.md`, `docs/plans/store/review-signin.md`)
- Push and Firebase:
  - Firebase: the owner believes the iOS app, `GOOGLE_SERVICE_INFO_PLIST` and the APNs key are done. `PUSH_KEKS` and `FCM_SERVICE_ACCOUNT` are set in Vercel (seen 1 Dec). **Proof:** the first `ios-release` run after #295 merges must log that it found `GoogleService-Info.plist`, and a TestFlight build must receive a test push.
- Sign in with Apple:
  - The owner has the key and the `.p8` (1 Dec). `APPLE_SIGNIN_CLIENT_IDS` and `APPLE_TEAM_ID` are set in Vercel. ★ Check that `APPLE_SIGNIN_KEY_ID`, `APPLE_SIGNIN_PRIVATE_KEY` and `APPLE_TOKEN_KEKS` are set too (`docs/SETUP-apple-signin.md`), and that the email relay domain is registered for `luvallplay.com`;
  - OK to merge #273 (`player_identities` already ran on production).
- ★ Review sign-in. **No mailbox is needed:** the server sends no email to the review address (`docs/plans/store/review-signin.md`), so `appreview@luvallplay.com` works before any mailbox exists, because only we control the domain. The owner generates the 6-digit code on their own machine and sets `REVIEW_SIGNIN_EMAIL` and `REVIEW_SIGNIN_CODE_SHA256` in Vercel Production. The code goes only into the store consoles and the password manager. Add the account to Three Wolves as an ordinary member (the committee has agreed).
- ✅ Support email: **hello@luvallplay.com** (used in W2 pages, store listings and the app's About group).
- Turnstile: add the app hostnames to the site key.

**Decisions and approvals**
- ★ D1–D4 (above).
- ★ Read and approve the privacy policy and terms (W2.1).
- OK for each production step:
  - step 11 (`enforce`, earliest after 3 Dec), then `APP_DATABASE_URL`;
  - migration 0028;
  - the report-targets migration (W1.6);
  - PII reads switch (W3.7);
  - `PLAYER_APP_URL` (cutover).
- ✅ Three Wolves committee: has agreed (1 Dec) to the review account in the club, Social being switched on, beta invites, and the club's look and photos in screenshots. Still to record for gate 3: the font licence, art ownership and footage consent answers.
- ★ Paste the store forms (Data safety, App Privacy, age rating, content rating, target audience) from the prepared docs. **You attest them**, so read them. The owner does this later, in the submission week (8–11 Dec).
- ★ Final go/no-go for each store.
- ★ W10 items 10.1–10.3, 10.6, 10.9 (Social).
- By early March 2027: approve RevenueCat (Vision passes) for 1.1, live before 31 Mar.

**Later (not blocking 1.0):**
- gate 1 legal pack (company, Three Wolves licence and minutes, counsel on community rules);
- trademarks;
- Stripe Connect sign-up;
- DNS for .org/.vn;
- the Vietnamese native review of `docs/i18n/vi-review-*.md`.

---

## W10 — Social on for Three Wolves (gate Z; code built, switch-on needs the owner)

Social is merged and runs hidden (#284; migrations 0022–0027 are on production). 1.0 turns it on for Three Wolves only.

| Task | What | Who |
|---|---|---|
| 10.1 | ★ Name the **child-safety lead** and a **backup** (the people who read safety@luvallplay.com). `PLATFORM_MODERATOR_EMAILS` is already set in Vercel; check that it holds both. Fill in `docs/plans/store/child-safety-process.md:11-12,100-108` | Owner names them; Claude writes them in |
| 10.2 | ✅ `SAFETY_CONTACT_EMAIL` = **safety@luvallplay.com** (owner, 1 Dec); it is set in Vercel. `MODERATION_KEKS` is set. Claude checks both are green on the System check page | Claude verifies |
| 10.3 | ★ Publish the response times (24 h, and 12 h for serious reports) on `/safety/child-safety` and in the review notes, only once 10.1 is filled in | Owner OK; Claude edits `apps/site` |
| 10.4 | ★ Community rules: Claude finalises `docs/plans/store/counsel-brief-community-rules.md` into the in-app rules (en, vi). The owner approves under D4; counsel reviews in January. Update the stale "Social isn't merged" line (`:3`) | Claude drafts, owner approves |
| 10.5 | Switch-on rehearsal on `tw-test.luvallplay.com`: put Three Wolves' tenant id in `SOCIAL_PILOT_TENANTS`, enable the club's social module row, run journeys APP65/APP70, and check the moderation queues in Admin → Moderation and `/admin/platform/moderation` | Claude |
| 10.6 | ★ Production switch-on (same two settings), on the day the review build is submitted, so the reviewer can Join | Owner OK |
| 10.7 | Store forms with Social: age rating 17+ / Mature 17+, "Users interact", UGC moderated, report and block yes, Play Child Safety Standards (standards page URL + contact), App Privacy Social rows. All taken from `docs/plans/store/age-rating.md`, `data-safety.md` and `social-review-notes.md` (Social part kept) | Claude prepares, owner pastes and attests |
| 10.8 | Seed some first posts so the feed isn't empty for reviewers and members. The committee posts a welcome and a few photos from real play days (with permission). No made-up members in a real club | Owner / committee |
| 10.9 | ✅ Density threshold (gate Z "enough players"): owner override for the Three Wolves pilot, recorded in the build plan's decision log (**AR**, owner, 1 Dec: Social and the Marketplace with one club). The Marketplace's own switch-on (`market-on`, `MARKET_PILOT_TENANTS`) waits for 1.1 (`docs/plans/store/marketplace-review-notes.md`, Ruling) | Owner |
| 10.10 | Moderation drill before submission: file one report of each reason on `tw-test`; check the alerts arrive by email, the deadlines job fires at 75% (9 h for serious), and the hide/restore/suspend actions are audited | Claude runs it, owner receives the alerts |

---

## W11 — Staying on Neon Free: regular clean-up and backups (automated)

The Free plan gives a 6-hour restore window, 10 branches and a small storage quota. The work below makes those limits safe.

| Task | What | Files |
|---|---|---|
| 11.1 | **Branch clean-up.** A weekly GitHub Action lists Neon branches through the Neon API and deletes branches matching `rehearsal-*`, `restore-*`, `copy-*` and `ci-*` that are older than 7 days. It never touches `main`, `tw-test` or any branch with `keep` in its name. Dry run on pull requests; the report goes to the job summary | `.github/workflows/neon-housekeeping.yml`, `scripts/neon/branches.mjs` (dry run by default, `--apply`), tests `scripts/neon/branches.test.mjs`. Secret `NEON_API_KEY` (owner, once) |
| 11.2 | **Storage watch.** The same job reports the project's size and fails (an email from GitHub) at 80% of the Free quota, and lists the 10 biggest tables | Same script, `--usage` |
| 11.3 | **Data clean-up in the database.** A daily cron deletes expired sessions, used or expired sign-in codes, `rate_limits` rows older than 2 days, processed Stripe event ids older than 90 days and old shadow-log rows. Each rule is one SQL statement, reviewed, with a dry-run count shown on the System check page | `apps/web/app/api/cron/housekeeping/route.ts`, `apps/web/lib/housekeeping.ts`, `vercel.json` cron, tests `apps/web/tests/housekeeping.test.ts`. Retention periods follow the privacy policy (W2.1) |
| 11.4 | **Nightly encrypted backup.** `pg_dump` is encrypted with `age` to the owner's public key (the private key stays offline with the owner) and stored in a private Vercel Blob store, keeping 30 days. This makes up for the 6-hour restore window | `.github/workflows/db-backup.yml`, `scripts/db/backup.mjs`. Secrets: `BACKUP_DATABASE_URL` (a read-only role), `BACKUP_AGE_RECIPIENT`, `BLOB_READ_WRITE_TOKEN` |
| 11.5 | **Monthly restore drill.** Restore the newest backup into a temporary Neon branch, run `verify.mjs` and the data guard, then delete the branch. The result goes into `docs/rehearsals/` | `scripts/db/restore-drill.mjs` |
| 11.6 | **Before every migration:** a `restore-<migration>` branch, deleted by 11.1 after 7 quiet days | Added to the data-change protocol in `docs/plans/phase-3-runbook.md` |

The owner gives one OK for the clean-up rules (what is deleted and when), then they run unattended.

---

## Execution model (what runs without you)

- **Parallel agents:** W1, W2-drafts, W3, W4, W5, W7, W8, W11 and the W10 rehearsal run as separate worktree branches (`superpowers:dispatching-parallel-agents`). Each task goes through `superpowers:test-driven-development`, gets one PR, and is reviewed by a fresh reviewer (`superpowers:requesting-code-review` / `code-review`) before merge.
- **Waits on you:** a PR touching a migration, a production setting, legal copy or a store form waits for your OK. Everything else merges on green CI plus review.
- **Daily summary:** a status message once a day (`zizi-skills:status-update`) with the merged PRs, what is waiting on you (only ★ items first), and the TestFlight/Play build numbers.
- **Monitoring:** once submitted, subscribe to the PRs and watch the review status. On a rejection, `zizi-skills:app-store` maps the guideline cited to a fix, a new build, and a reply in Resolution Center (drafted for you to send).
