# Google Play submission pack: Luvallplay (`com.luvallplay.app`)

Prepared 6 Dec 2026 from the code at `main` (2.1.2, `versionName` in `apps/native/android/app/build.gradle`). The app is a Capacitor shell (a native Android wrapper around the bundled players' app), not a Trusted Web Activity. It is **not** a remote website: `server.url` is unset.

This pack does not replace the repo's existing store docs; it checks them against the code and Play's current rules. Where a longer answer already exists, it points there:

- `docs/store/data-safety.md` + `data-map.json` + `data-safety-play.csv` (Data safety source of truth)
- `docs/store/content-rating.md`, `docs/plans/store/age-rating.md`
- `docs/plans/store/review-signin.md` (the fixed review code)
- `docs/plans/store/social-review-notes.md`, `docs/store/OWNER-CHECKLIST.md`

---

## 1. Permissions

Declared in `apps/native/android/app/src/main/AndroidManifest.xml`:

| Permission | Sensitive? | Why it is there | Needed? |
|---|---|---|---|
| `INTERNET` | No | API calls | Yes |
| `CAMERA` | **Yes (runtime, sensitive)** | Vision live-camera tracking, the pair-code scan, photos. `uses-feature camera` is `required=false` | Yes. Declare in Data safety only if frames leave the phone; they do not (on-device only) |
| `RECORD_AUDIO` | **Yes (runtime, sensitive)** | Vision listens for the sound of each hit (same `getUserMedia` route). Heard on the phone, never recorded or sent. Vision carries on with video only if denied | Yes, but it is the permission a reviewer is most likely to question. The listing and review notes must say what it is for |
| `MODIFY_AUDIO_SETTINGS` | No (normal) | Goes with the above | Yes |
| `ACCESS_COARSE_LOCATION` | **Yes (runtime, sensitive)** | "Use my location" in the club search; distance sorting on the phone only | Yes |
| `ACCESS_FINE_LOCATION` (`maxSdkVersion=30`) | **Yes** | Only below Android 12, where approximate location can't be asked on its own | Acceptable; it is capped and not requested on current phones |

Declared by libraries and merged in at build time. **Not in this manifest, so I could not list them from the source.** Check the merged manifest of the release AAB (CI's debug APK artifact: `aapt2 dump permissions app-debug.apk`) before answering Play's questions:

- Push (`@capacitor/push-notifications` → Firebase Messaging): expect `POST_NOTIFICATIONS`, `WAKE_LOCK`, `ACCESS_NETWORK_STATE`, and Google's `c2dm.permission.RECEIVE`. `POST_NOTIFICATIONS` is runtime on Android 13+ and is asked only when a person turns notifications on.
- `@sentry/capacitor` (Android SDK): `ACCESS_NETWORK_STATE`. Sessions are off (`io.sentry.auto-session-tracking.enable=false`).
- `@capgo/capacitor-updater`, `@capacitor/filesystem`, `@capacitor/share`, `@capacitor/browser`, `@capacitor/app`, `capacitor-secure-storage-plugin`: should add nothing sensitive. `@capacitor/filesystem` v8 writes to the app's cache and needs no storage permission; confirm no `READ/WRITE_EXTERNAL_STORAGE` shows up.

**Flags**

- No permission looks unnecessary. None of the Play-restricted ones (SMS, call log, background location, `MANAGE_EXTERNAL_STORAGE`, `QUERY_ALL_PACKAGES`, full-screen intent, exact alarm) is declared.
- `FileProvider` exports `external-path` with `path="."` (`res/xml/file_paths.xml`). It is `exported=false`, so not a policy issue, but it is the Capacitor default and broader than needed. Optional tidy-up.
- `allowBackup="false"` and full `data_extraction_rules`: good.
- `minifyEnabled false` on release: not a policy problem.
- The Over-the-air updater downloads a new **web bundle** (JavaScript) at runtime. Play's Device and Network Abuse policy allows code that runs in a WebView's JavaScript interpreter, but not downloading native/dex code. 2.1.2 is the first build with OTA on. Be ready to say so if a reviewer asks (`docs/OTA-UPDATES.md`).

---

## 2. Data safety (draft answers)

Full table and reasons: `docs/store/data-safety.md`; every field traced to code in `docs/store/data-map.json`; importable file `docs/store/data-safety-play.csv`. Summary, checked against the permissions and dependencies above:

| Question | Answer |
|---|---|
| Collects or shares required user data types | **Yes** |
| All collected data encrypted in transit | **Yes** (HTTPS only; `allowMixedContent=false`, `androidScheme=https`) |
| Users can request deletion | **Yes**: in the app and on the web (section 3) |
| Families policy | **No** (18+ only) |
| Independent security review | No |

| Data type | Collected | Shared | Optional? | Purpose |
|---|---|---|---|---|
| Name, email, user IDs | Yes | No | Required | App functionality, account management, fraud prevention/security |
| Phone number | Yes | No | Optional | App functionality, account management, fraud prevention/security |
| Other personal info (18+ confirmation and rules version, with a time) | Yes | No | Optional | App functionality |
| User payment info (Stripe's form in the WebView; goes to Stripe) | Yes | No | Optional | App functionality, fraud prevention |
| Purchase history | Yes | No | Optional | App functionality |
| Photos (profile picture, gallery, post photos) | Yes | No | Optional | App functionality |
| Videos, Audio | **No** | | | Vision's video and hit sounds are processed on the phone and never uploaded |
| Other in-app messages (club inbox) | Yes | No | Optional | App functionality |
| App interactions; other user-generated content (posts, comments, reports, match stats, optional "help train the AI" numbers) | Yes | No | Mixed | App functionality |
| Device or other IDs (push address, only if notifications turned on) | Yes | No | Optional | App functionality |
| Crash logs and diagnostics (Sentry, scrubbed, not linked to the person) | Yes | No | Required | App functionality |
| Location | **No** | | | Approximate location is used on the phone only and never sent (`apps/app/src/screens/club/where.ts`). Data that never leaves the device isn't "collected" in Play's sense |
| Health and fitness, contacts, calendar, files | No | | | |

"Shared: No" rests on Google's service-provider exemption (hosting, Stripe, Firebase, Sentry, email sender, Google Cloud Vision) and on the user-initiated transfer to the club the person joins. The repo flags this as an owner/counsel decision (`data-safety.md`, "Notes for the form").

**Dependency cross-check**

- Stripe: runs as Stripe.js in the WebView, not the native SDK, so card details are declared as collected.
- Sentry (`@sentry/capacitor` 4.6.0, patched): declared as Crash logs + Diagnostics.
- Firebase Messaging via the push plugin: declared as Device or other IDs, push address only.
- Capgo updater: `updateUrl`, `statsUrl`, `channelUrl` are all empty, so it never calls Capgo; bundles come from our own storage. Nothing to declare.
- Open item: Play also reads your SDKs' own declarations. Confirm Stripe's Play SDK Index page and Firebase's match (the repo flags this as an OWNER CHECK).

---

## 3. Account deletion

Users can create an account, so Play requires both an in-app path and a web URL.

| Requirement | Status |
|---|---|
| In-app deletion | **Present.** Settings → Your data → **Delete my account** (`acc_delete` in `packages/i18n/src/app-en.ts`; `POST /account/delete`). It warns that an automatically renewing membership must be cancelled first, and blocks a club's only owner |
| Web page to request deletion | **Built:** `https://luvallplay.com/en/delete-account` (`apps/site/app/[lang]/delete-account/page.tsx`). The app links to it (**About → Delete account on the web**) |
| Page works without the app | Only if the Turnstile site key is set. Without `NEXT_PUBLIC_APP_TURNSTILE_SITE_KEY` the page falls back to "delete in the app, or email hello@luvallplay.com". The repo says the stores accept this, but the form is better |

**Nothing here blocks review on the code side. Still to confirm by hand, because I can't reach the live site from this session:**

1. `https://luvallplay.com/en/delete-account` loads in a browser with no login, and shows the app name, the steps, and what is deleted and kept.
2. Paste that URL into Play Console → App content → Data safety → **Delete account URL** (and the data-deletion URL question).
3. Check that what the page says is kept (payment records, moderation records, child-safety evidence, 6 hours of database history) matches what is declared in Data safety.

---

## 4. App access instructions (for reviewers)

Paste into Play Console → App content → **App access** → "All or some functionality is restricted" → add instructions.

> **How to sign in.** Luvallplay signs in with a one-time code sent by email. Reviewers cannot read our email, so one review account uses a fixed code.
>
> 1. Open the app and tap **Sign in**.
> 2. Enter the email: `REVIEW_EMAIL_PLACEHOLDER@example.com`
> 3. Tap to send the code (no email is sent for this account).
> 4. Enter the code: `000000` (PLACEHOLDER, 6 digits)
>
> The account is a member of our launch club, so every feature is available: booking a session, the Arena, the Community feed (join with one button, "Agree and join", after confirming 18+), Find a club, and Settings → Your data (download or delete your data).
>
> **Camera and microphone (Vision).** Open the Vision tab. Vision analyses the phone's camera, or a match video, entirely on the phone. The microphone is used only to hear the sound of each hit; no audio or video is recorded or sent. If you deny the microphone, Vision still works with video only.
>
> **Location.** Used only when you press "Use my location" in Find a club; it sorts clubs by distance on the phone and is never sent.
>
> **Payments.** Club memberships and session fees are real-world services paid by card through Stripe. The app does not sell digital goods in this version (Vision passes are hidden until Play Billing exists). Test card: `4242 4242 4242 4242`, any future date, any CVC. *(Only if the review club is in Stripe test mode. If it is live, do not offer a test card; tell reviewers not to pay.)*
>
> **Account deletion.** Settings → Your data → Delete my account, or https://luvallplay.com/en/delete-account. Please do not delete the review account.
>
> **Support:** hello@luvallplay.com. **Safety concerns:** safety@luvallplay.com.

Real values: the review address and fixed code are in the team password manager and set up per `docs/plans/store/review-signin.md` (`REVIEW_SIGNIN_EMAIL`, `REVIEW_SIGNIN_CODE_SHA256` on Vercel Production). Never put the real code in this file or in chat. **Check the account still works on the current production build before submitting**: a wrong code refused, the code with another address refused.

---

## 5. Closed testing rule and target API level

Checked by web search on 6 Dec 2026 (Play's help pages themselves could not be opened from this session: `support.google.com` is outside the session's allowed network hosts; the search results quote them).

**Closed testing rule.** Per Play Console Help ([answer 14151465](https://support.google.com/googleplay/android-developer/answer/14151465)), *personal* developer accounts created **after 13 November 2023** must run a closed test with **at least 12 testers opted in continuously for 14 days** before applying for production access. Open tests don't count. **Whether it applies to you depends on the account type and creation date, which I cannot see.** The store-launch plan assumed an organisation account "should not need" it and said to verify on the Dashboard (`OWNER-CHECKLIST.md`, B2). Play Console → Dashboard says either way: look for "Run a closed test with at least 12 testers for 14 days".

**Target API level.** Per Play Console Help ([answer 11926878](https://support.google.com/googleplay/android-developer/answer/11926878)): from **31 August 2026**, new apps and app updates must target **Android 16 (API 36)** or higher (extension to 1 November 2026 was available; that date has passed). Existing apps must target API 35+ to stay visible to new users on newer Android versions. **Luvallplay targets API 36** (`apps/native/android/variables.gradle`, `targetSdkVersion = 36`, `compileSdkVersion = 36`, `minSdkVersion = 24`), so it meets the requirement. Re-check the page before each release because Google moves this date every year.

---

## 6. What I could not verify, and what you do by hand

- Merged-manifest permissions (build the AAB or debug APK and dump permissions).
- Whether `https://luvallplay.com/en/delete-account`, `/en/privacy` and `/en/safety/child-safety` are live.
- Whether the closed testing rule applies to your account.
- Play Console state: publishing overview, review status, policy status, anything marked "needs attention".
- The real review email and code, and that they still work.
