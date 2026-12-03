# Google Play submission pack: Luvallplay (`com.luvallplay.app`)

Prepared 3 Dec 2026 from the code on `main` (shell `apps/native`, app `apps/app`, web `apps/web`, site `apps/site`).
It sits beside the existing drafts in `docs/store/` (`data-safety.md`, `data-safety-play.csv`, `content-rating.md`) and
points out where they are out of date. **Nothing here was checked against the live Play Console or the live website**: the
session that wrote it could reach neither (see "Still by hand").

## 1. Permissions

Declared in `apps/native/android/app/src/main/AndroidManifest.xml`:

| Permission | Why the app has it | Sensitive? | Needed? |
|---|---|---|---|
| `INTERNET` | Talks to the API | No | Yes |
| `CAMERA` | Vision live camera, pair-code scan, profile and post photos (`getUserMedia` in the WebView). Hardware optional | **Yes** (runtime, dangerous) | Yes |
| `RECORD_AUDIO` | Vision listens for the sound of each hit; nothing recorded or sent | **Yes** (runtime, dangerous) | Yes (video-only fallback exists) |
| `MODIFY_AUDIO_SETTINGS` | Declared with the microphone | No (normal) | **Probably not.** Nothing in the code changes audio settings; `getUserMedia` does not need it. Candidate to remove: confirm Vision still starts on a phone without it |
| `ACCESS_COARSE_LOCATION` | "Use my location" in club search, to sort by distance on the phone | **Yes** (runtime, dangerous) | Yes, optional feature |
| `ACCESS_FINE_LOCATION` (`maxSdkVersion=30`) | Only for Android 11 and older, where coarse alone can't be requested | **Yes** | Yes, capped correctly |

None of the permissions needs a Play **Permissions Declaration Form** (no SMS, call log, background location, all-files,
or accessibility). No foreground-service, exact-alarm, or `QUERY_ALL_PACKAGES` permission is declared.

**Added by libraries when the app is built (not in our manifest, not checked here).** The merged manifest could not be
read: the release bundle download is blocked in the sandbox. Expected from the dependencies: `POST_NOTIFICATIONS`
(`@capacitor/push-notifications`, Firebase Messaging), plus normal permissions such as `ACCESS_NETWORK_STATE`,
`WAKE_LOCK` and Google's C2DM receive permission. **Check the real list**: Play Console → the release → App bundle
explorer → Permissions, or `bundletool dump manifest`. In particular confirm **`com.google.android.gms.permission.AD_ID`
is absent** (nothing in the repo declares it; the app has no ads). If it is present, either remove it or answer the
Advertising ID declaration to match.

Other manifest points checked: `allowBackup="false"` plus extraction rules that exclude every domain (nothing leaves the
phone in a backup); `targetSdkVersion 36`; the `app.luvallplay.com` app link needs
`https://app.luvallplay.com/.well-known/assetlinks.json` to match Play's **app signing** key (the file today holds one
SHA-256: confirm it is the key shown in Play Console → App integrity → App signing, not the upload key, or links won't
verify).

## 2. Data safety answers

Source of truth already in the repo: `docs/store/data-safety.md`, `data-map.json` and the import file
`data-safety-play.csv`. I re-read them against the code and the dependencies.

**Dependencies that collect or transmit data** (`apps/native` and `apps/app` `package.json`):

| Dependency | What it does with data | Effect on the form |
|---|---|---|
| `@sentry/capacitor` 4.6.0, `@sentry/react` | Crash reports and diagnostics (device model, OS and app version), no user, no IP, sessions off | Crash logs + Diagnostics: collected, not shared (service provider), required |
| `@capacitor/push-notifications` (Firebase Messaging) | Push address / Firebase installation id, only after the person allows notifications | Device or other IDs: collected, optional |
| `capacitor-secure-storage-plugin` | Session token in the Android Keystore, on the phone | None |
| `@capacitor/filesystem`, `share`, `browser`, `app` | On-device files, share sheet, in-app browser | None |
| `maplibre-gl` (club map) | Loads map tiles and styles from **`tiles.openfreemap.org`** (`apps/app/src/screens/club/ClubMap.tsx`). The host sees the phone's IP address and the tile area viewed; the map is centred on clubs, not on the person | No data type of its own, but name it in the privacy policy and note it in the form's free text. **OWNER CHECK** the policy mentions it |
| `jsqr`, `qrcode` | On-device code scanning and drawing | None |
| `@luvallplay/vision` (MediaPipe, copied into the app) | Runs on the phone; no frame or video uploaded | Photos and videos > Videos: **No** |
| Stripe (Stripe.js and Elements inside the WebView, not the native SDK) | Card details typed into Stripe's form | Financial info > User payment info: collected, not shared, optional |
| `@vercel/blob` | Photo uploads to our own Blob store | Photos: collected |

**Overview questions**

| Question | Answer |
|---|---|
| Collects or shares required user data types | Yes |
| All data encrypted in transit | **Yes** (HTTPS only; `allowMixedContent=false`, `androidScheme=https`) |
| Way to request deletion | **Yes**: in the app (Settings → Your data → Delete my account) and on a web page (see §3) |
| Families policy | No (18+; Mature) |
| Independent security review | No |

**Data types** (Collected = Yes, **Shared = No** for all of them: hosting, database, Stripe, Firebase, email sender, Google
Cloud Vision and Sentry are service providers acting for us, not "sharing"; nothing is sold or used for ads):

| Type | Required / optional | Purposes |
|---|---|---|
| Personal info: Name | Required | App functionality, Account management |
| Personal info: Email address | Required | App functionality, Account management, Fraud prevention/security |
| Personal info: User IDs | Required | App functionality, Account management, Fraud prevention/security |
| Personal info: Phone number | Optional | App functionality, Account management, Fraud prevention/security |
| Personal info: Other info (18+ confirmation, rules version) | Optional (to join Community) | App functionality |
| Financial info: User payment info | Optional | App functionality, Fraud prevention/security |
| Financial info: Purchase history | Optional | App functionality |
| Photos and videos: Photos | Optional | App functionality |
| Messages: Other in-app messages | Optional | App functionality |
| App activity: App interactions | Required | App functionality |
| App activity: Other user-generated content | Optional | App functionality |
| Device or other IDs (push address) | Optional | App functionality |
| App info and performance: Crash logs, Diagnostics | Required | App functionality |
| **Not collected:** Location, Audio, Videos, Health and fitness, Contacts, Calendar, Web history, Files | | |

### Problems found in the existing draft (fix before pasting)

1. **The draft describes 1.0 and omits location.** Its header lists the permissions `INTERNET`, `CAMERA`, `RECORD_AUDIO`,
   `MODIFY_AUDIO_SETTINGS` and push, but the manifest now also declares `ACCESS_COARSE_LOCATION` and
   `ACCESS_FINE_LOCATION`. The answer "Location: Not collected" is still defensible (Play's definition counts only data
   sent off the device; `where.ts` keeps the position in memory and never sends or stores it), **but only if that stays
   true**. A reviewer who sees a location permission and "No" will look for the reason: add this to the form's notes and the
   listing's privacy text: *"Approximate location is read only after the user taps 'Use my location' in Find a club; it is
   used on the phone to sort clubs by distance and never sent or stored."*
2. **Which build the form describes.** Production holds 1.0.0 (code 972); the repo is at 2.0.0 (code 1211, new
   navigation, location, club map, open games). The form must match the build that is live to users. If 972 ships first,
   the form is right without location rows, but update it when 2.0.0 goes out.
3. **Map tiles from a third party** (row above): not in the draft. Add to the privacy policy and the form's notes.
4. **Two OWNER CHECK items in the draft still open:** the delete-account URL must be pasted in "Delete account URL", and
   `SENTRY_DSN_APP` must be set before the release build (otherwise crash reporting is silent but the form still says it is
   collected; harmless but inconsistent).
5. **Clubs and "Shared: No".** Rests on the owner's decision that each club is the customer Luvallplay serves
   (`data-safety.md`, "Notes for the form"). If counsel disagrees, Name, Email, Phone, Purchase history become
   **Shared: Yes**. Keep as drafted unless told otherwise.

## 3. Account deletion

Users can create accounts (email code, optional phone, Sign in with Apple on iOS), so Play requires both routes.

| Requirement | Status | Evidence |
|---|---|---|
| In-app deletion | **Present** | Settings → Your data → Delete my account, with a typed confirmation (`apps/app/src/screens/settings/Account.tsx`, `data.ts`: `api.account.delete({ confirm: "DELETE" })` → `POST /account/delete`). Settings also links to the web page (`Settings.tsx`) |
| Web page to request deletion | **Present in the code, not confirmed live** | `apps/site/app/[lang]/delete-account/page.tsx` (email → 6-digit code → typed confirmation), tests in `apps/site/tests/delete-account.test.ts`. URL: `https://luvallplay.com/en/delete-account`. The code says that without the Turnstile site key (`NEXT_PUBLIC_APP_TURNSTILE_SITE_KEY`) the page falls back to "delete in the app, or email hello@luvallplay.com": Play accepts a working form or a clear email route, but the page must name the app and say what is deleted and kept |
| Page names the app and developer | **OWNER CHECK** | Open the live page and read it as a reviewer would |
| What is kept after deletion is disclosed | **Present** | Listed in `data-safety.md` and the privacy policy (payment records, moderation records, child-safety evidence, with reasons) |

Nothing here blocks review. The only unknown is whether the live URL works (the sandbox cannot reach it).

## 4. App access (Play Console → App content → App access)

Choose **"All or some functionality is restricted"** and add one set of instructions. Use placeholders below; the real
address and code live in the password manager and Vercel (`docs/plans/store/review-signin.md`). Never put them in the
repo or in chat.

```
Name: Reviewer account
Username / email: <REVIEW_EMAIL>
Password / code: <REVIEW_6_DIGIT_CODE>
Any other info:
Luvallplay signs in with emailed one-time codes, and reviewers cannot read our email. For this review account only:
1. Open the app and enter <REVIEW_EMAIL> on the sign-in screen, then tap the button to get a code. No email is sent.
2. Type the fixed 6-digit code <REVIEW_6_DIGIT_CODE>. It works only for this address.
3. The account is an ordinary member of Three Wolves Badminton Club (Christchurch, NZ), with no admin rights.

What to see: tabs Home, Community, Clubs, Challenges, Me. Clubs > Three Wolves has play days, membership, shop and Vision.
Community needs "Join" (display name, 18+ confirmation, agree to the rules). Report and Block are in each post's three-dot menu.
Camera, microphone and location are asked for only when you start Vision or tap "Use my location"; the app works without them.
Payments are by card through Stripe for real-world club services; no digital goods are sold. Please do not delete this account.
Account deletion: Settings > Your data > Delete my account, or https://luvallplay.com/en/delete-account.
Contact: hello@luvallplay.com
```

Before submitting, sign in once on the production build with the review address and code, and confirm a wrong code and
the right code with another address are both refused (checklist A3 in `docs/store/OWNER-CHECKLIST.md`).

## 5. Closed testing rule and target API level

**Closed testing rule.** Per Play Console Help,
[App testing requirements for new personal developer accounts](https://support.google.com/googleplay/android-developer/answer/14151465):
a **personal** developer account **created after 13 November 2023** must run a closed test with **at least 12 testers,
opted in continuously for the preceding 14 days**, before it can apply for production access. Open testing does not count.
Organisation accounts are exempt. **Whether it applies to you depends on your account**, which I cannot see: check Play
Console → Settings → Developer account (account type and creation date) and the Dashboard checklist ("Run a closed test…").
It very likely applies: you are in closed testing with an empty release (the two rollout errors you saw), and the
`alpha` track holds a draft with no bundle. The 14-day clock starts only once the release is rolled out **and** 12 testers
have opted in.

**Target API level.** Play's [target API requirement page](https://support.google.com/googleplay/android-developer/answer/11926878):
new apps and updates must target **Android 16 (API 36)** from **31 August 2026**; existing apps must target at least
Android 15 (API 35) to stay available to new users on newer devices. **Luvallplay targets 36** (`variables.gradle`:
`targetSdkVersion = 36`, `compileSdkVersion = 36`, `minSdkVersion = 24`), so it meets the requirement today. I read this
from search results quoting the help page, not the page itself, so confirm the date on the page. Expect the next step
(API 37) around August 2027.

## 6. What the Play Console showed on 3 Dec (screenshots from the owner)

- **App content shows every form unfinished:** Content Rating (submit new questionnaire), Target audience and content
  (update; target age 18+), Privacy policy (set `https://luvallplay.com/en/privacy`), Ads declaration, Data safety,
  **Health apps**, **Trader status**. Google will not publish an app with these open: this is the most likely reason
  the release is "In review" and not live.
- **Dashboard:** Update status "In review"; Production "Active, 0 active devices, 177 countries"; the production release
  has "Send the release to Google for review" ticked and only "Publish your app on Google Play" left. The app name is
  still "com.luvallplay.app (unreviewed)", which is normal until the first review ends.
- **Closed testing:** production access is already offered and the release is sent, so the 12-tester rule does not
  appear to apply to this account (an organisation account, or one created before 13 Nov 2023). The empty closed-testing
  "1.0" draft is not needed: delete it or fill it, it does not block production. Confirm in Settings → Developer account.

Two declarations the earlier drafts did not cover:

| Form | Suggested answer | Why / what to check |
|---|---|---|
| **Health apps** | Select that the app has **no health features** (no Health Connect, no medical, no fitness or activity tracking of the body) | Vision analyses shuttle and match statistics, not the person's health, and the child's medical note belongs to Juniors, hidden in 1.0. If Play's list shows a category you think Vision falls under, read it first |
| **Trader status** (EU Digital Services Act) | Almost certainly **trader**: the app takes club memberships, session fees and shop orders. Provide the business name, address, phone and email | These details appear **publicly** on the app's EU store listing. **Owner decision**: it is a legal declaration, and a non-trader answer needs a reason that no commercial activity happens through the app |

## Still by hand (cannot be done from the repo)

1. **Closed testing release:** add a bundle (Add from library, 972 or 1211), save, roll out. The rollout errors are the empty release.
2. **Testers:** add 12 or more (email list or Google Group), have each opt in and install, keep them in for 14 days.
3. **Forms** in App content (all seven were open on 3 Dec, including Health apps and Trader status): Data safety (paste from §2, or import `data-safety-play.csv`), Content rating, Target audience (18+), Ads (none), Child safety standards, App access (§4), Privacy policy URL, Delete account URL.
4. **Read the merged manifest** (§1): confirm `POST_NOTIFICATIONS` and the absence of `AD_ID`; decide on removing `MODIFY_AUDIO_SETTINGS`.
5. **Open the live URLs** as a reviewer: privacy, delete-account, child-safety standards, app-link `assetlinks.json` (signing-key fingerprint).
6. **Choose the build to publish** (1.0.0 code 972 or 2.0.0 code 1211) and make the Data safety answers match it.
7. **Find out why it isn't approved:** Play Console → Policy status and Publishing overview. Paste what they say.
8. **Confirm account type and creation date** (Settings → Developer account) to know whether the 12-tester rule applies.
9. **Counsel decision** on whether each club is a service provider (Shared: No) or a separate controller (Shared: Yes).
