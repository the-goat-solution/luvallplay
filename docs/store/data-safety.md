# Data safety form: draft answers

For Play Console → App content → Data safety. Answers describe the **1.0 store build** (`com.luvallplay.app`; permissions `INTERNET`, `CAMERA` for Vision's live camera, the pair code scan and photos (camera hardware optional), `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS` for Vision's hit sounds (heard on the phone, never recorded or sent), and the push-notification permission the plugin adds), with Social on for the pilot club and Sentry crash reports added in the same release.

**Source of truth:** [`data-map.json`](./data-map.json), which traces every field to the code that stores it (checked 1 Dec 2026 against the code at `feb89f7`). This sheet, Apple's [`app-privacy-apple.md`](./app-privacy-apple.md), the iOS privacy manifest and the privacy policy all follow it. Re-check before submitting, and again whenever a feature ships. Social's own detail is in [`../plans/store/data-safety.md`](../plans/store/data-safety.md); its rows are folded in below, so the two are submitted as one form.

## Overview questions

| Question | Answer |
|---|---|
| Does the app collect or share any of the required user data types? | **Yes** |
| Is all of the user data collected by the app encrypted in transit? | **Yes** (HTTPS only) |
| Do you provide a way for users to request that their data be deleted? | **Yes**: in the app (**Settings (the gear at the top) → Your data → Delete my account**) **and** on a public web page. **OWNER CHECK:** the web page (store plan Task 2.2) must be live; paste its URL in "Delete account URL". |
| Does the app follow the Families policy? | **No** (18+ only; Mature 17+ rating, `docs/plans/store/age-rating.md`). Revisit when Juniors is switched on. |
| Independent security review | No |

## Data types

"Shared" follows Google's definition: a service provider processing on our behalf (hosting, database, Stripe, Firebase, the email sender, Google Cloud Vision, Sentry) is **not** sharing. Nothing is sold, and nothing is used for advertising or for analytics across apps. Third-party code inside the app counts as the app collecting: that is why card details are declared (Stripe's form runs in the app).

| Category → type | Collected | Shared | Required or optional | Purposes | What it is (data-map rows) |
|---|---|---|---|---|---|
| **Personal info → Name** | Yes | No | Required | App functionality, Account management | First and last name; display name; the Social display name (`account.name`, `social.profile`) |
| **Personal info → Email address** | Yes | No | Required | App functionality, Account management, **Fraud prevention, security, and compliance** | Sign-in codes, receipts, club messages; keyed fingerprints of it for suspensions; sign-in rate limits (`account.email`) |
| **Personal info → User IDs** | Yes | No | Required | App functionality, Account management, **Fraud prevention, security, and compliance** | Account id; the Social profile's random public id; ids on reports and moderation records (`account.ids`) |
| **Personal info → Phone number** | Yes | No | Optional | App functionality, Account management, **Fraud prevention, security, and compliance** | Sign-in by text, club contact, a booking's contact number; keyed fingerprints for suspensions; texting limits. Stored plain and, while the plain column is phased out, sealed too (`account.phone`, `club.bookings`) |
| **Personal info → Other info** | Yes | No | Optional (only to join Social) | App functionality | The "I'm 18 or older" confirmation and the community-rules version, each with a time. Not a birth date. Declared the same way on Apple, as Other Data Types (`social.profile`) |
| **Financial info → User payment info** | Yes | No | Optional | App functionality, **Fraud prevention, security, and compliance** | Card details typed into Stripe's payment form inside the app, and the device signals Stripe uses against fraud. They go to Stripe, never to our server (`club.card-details`) |
| **Financial info → Purchase history** | Yes | No | Optional | App functionality | Memberships, session fees, shop orders (`club.membership`, `club.bookings`, `club.shop`) |
| **Photos and videos → Photos** | Yes | No | Optional | App functionality | Profile picture, club gallery, photos attached to posts. Gallery and feed photos get an automated image check only when `GOOGLE_VISION_ENABLED=1`; profile pictures are never checked (`profile.photo`, `photos.gallery`, `social.post-photo`) |
| **Photos and videos → Videos** | **No** | | | | Vision analyses the live camera or a chosen video **on the phone**; no frame or video is uploaded |
| **Audio** | **No** | | | | |
| **Messages → Other in-app messages** | Yes | No | Optional | App functionality | The club inbox (`club.inbox`). Social has no private messages |
| **App activity → App interactions** | Yes | No | Required | App functionality | Bookings, attendance, Arena challenges and results, follows, kudos, blocks, a few app events kept with the account, and once a day whether a member used the website's members' pages or the app, kept 90 days (`club.attendance`, `club.arena`, `social.content`, `moderation.blocks-and-bans`, `account.app-events`, `account.where-used`) |
| **App activity → Other user-generated content** | Yes | No | Optional | App functionality | Social posts, comments, bio and reports; match statistics saved from Vision; the optional "help train the AI" numbers and labelling set (`social.content`, `moderation.reports`, `vision.match-stats`, `vision.training`) |
| **Device or other IDs** | Yes | No | Optional | App functionality | The push address, only if the person turns notifications on (`account.push-device`) |
| **App info and performance → Crash logs** | Yes | No | Required | App functionality | Sentry crash reports, scrubbed of email, phone, tokens and cookies (`diagnostics.crash`). Sentry is in the build (store plan Task 4.1) once the DSN settings are added: `SENTRY_DSN_APP`, a repository variable, **OWNER CHECK:** set before the release build |
| **App info and performance → Diagnostics** | Yes | No | Required | App functionality | The same Sentry reports: device model, system and app version. Crash reports are not linked to the person: the app sends no user details, and identifiers added by the crash library are removed before storage. No tracing or replay. Apple: Crash Data, Other Diagnostic Data and Performance Data (Sentry's own manifest declares it), not linked |
| **Location** (approximate or precise) | **No** | | | | The app asks for approximate location after "Use my location" in the club search and uses it on the phone only. Data that never leaves the device is not "collected" in Play's sense (`apps/app/src/screens/club/where.ts`) |
| **Health and fitness** | **No** | | | | Not in the store apps. Juniors keeps a child's medical note (encrypted) on club websites that turn it on; it is hidden in 1.0 |
| **Contacts, calendar, web history, files and docs** | **No** | | | | |

## When the Marketplace is switched on (not in 1.0)

Hidden in 1.0; switched on for Three Wolves with 1.1 ([`../plans/store/marketplace-review-notes.md`](../plans/store/marketplace-review-notes.md), Ruling). It adds **no new data type** to this form: each row below is already "Yes". Before submitting that version, widen the rows' "What it is" as below and set the `market.*` rows of [`data-map.json`](./data-map.json) to `inStoreBuild: true`. Detail: [`../plans/store/data-safety.md`](../plans/store/data-safety.md), "The Marketplace".

| Row (already declared) | Add to "What it is" | Required or optional |
|---|---|---|
| **Personal info → Name** | a name chosen for the Marketplace (`market.membership`) | unchanged |
| **Personal info → Email address** | given to the one person the user agreed a sale with, at the user's action (`market.contact`) | unchanged |
| **Personal info → User IDs** | a random public id for the Marketplace (`market.membership`) | unchanged |
| **Personal info → Other info** | the Marketplace's 18+ confirmation and rules version (`market.membership`) | "Optional (only to join Social or the Marketplace)" |
| **Photos and videos → Photos** | photos of items listed for sale, checked before others see them (`market.listing-photo`) | unchanged |
| **App activity → App interactions** | requests to buy and their in-app notices (`market.commitments`) | unchanged |
| **App activity → Other user-generated content** | listings, public questions and answers (`market.listings`) | unchanged |

**Shared: still No** for the email address. Google's definition leaves out a transfer the user starts and reasonably expects: the buyer sends the request after reading "If the seller accepts, they'll get your email address, and you'll get theirs", and the seller accepts it. Say so in the form's notes. If counsel reads it otherwise, mark Email address Shared, purpose App functionality. **Not added:** Purchase history for requests to buy (no payment is made or recorded in the app), Location (the town is typed into the listing), Financial info (no payments). **Deletion** also removes the person's Marketplace data (listings and their questions, their questions, requests, notices, membership, listing photos and files); it keeps the record of each Contact press (ids and a time) and a club's own listing (the club's).

## Notes for the form

- **Clubs and "Shared: No".** A club's admins see members' details to run the club (name, contact, membership, bookings, payments, attendance). We answer "not shared" because the person chooses to join that club and gives the details to it (a user-initiated transfer), and because the club is the customer for whom Luvallplay provides the service. This rests on the **[[OWNER]]** decision on how responsibility is split between Luvallplay and each club (the privacy policy's "Luvallplay and your club"). If counsel says the club is an independent third party, change these rows to Shared: Yes, purpose App functionality.
- **Fraud prevention.** Email, phone and user ids are used for keyed suspension fingerprints (`player_suspensions`), sign-in and texting limits (`auth_codes`, `sms_sends`, `rate_limits`) and report handling. Card details are used by Stripe against fraud.
- **Stripe's guidance** on what its code collects: [stripe-ios PRIVACY.md](https://github.com/stripe/stripe-ios/blob/master/PRIVACY.md) (payment info for app functionality; device characteristics and interactions to prevent fraud), and [Stripe Mobile SDK Privacy Details](https://support.stripe.com/questions/stripe-mobile-sdk-privacy-details) and the [Stripe Android SDK's Play SDK Index page](https://play.google.com/sdks/details/com-stripe-stripe-android) (both found by search; they could not be opened from the session that wrote this sheet: **OWNER CHECK** them before submitting). The app uses Stripe.js and Elements in the WebView, not Stripe's native SDK, so Stripe's SDK tables are guidance, not an exact match.
- **"Help train the AI"** in Vision sends the tracker's learned numbers, never video, and they are stored with the account id (`wv_updates.player_id`). So they are declared above as user-generated content, optional.
- **Deletion, exactly as the code does it today** (the full list with reasons is `accountDeletion` in the data map and "Downloading or deleting your data" in the privacy policy). Deleted or emptied: the account row's email (replaced), names, display name, mini-game name, phone (both copies); the profile picture; gallery photos with their files; sessions; sign-in code records; app events; notification choices; push addresses; the Sign in with Apple link; all Social data; in every club on Luvallplay, past absences, casual-play records, player blocks both ways, connected-app keys and webhooks; active Arena pairs and open challenges; the reporter and details on reports filed. Vision training data is kept with the account link and video names removed. A gallery photo file the store can't remove at once is hidden at once and retried daily; a profile picture file is retried once the owner switches the daily clean-up on. **Kept, each with a reason:** the account row with its id, language and Stripe customer id (refunds); payment records with name, email and phone; the customer at Stripe; future absences with the email until their day has passed (the kept membership's roster); attendance with the email, round-robin results, the day's casual-play board (by first names), Arena history, match statistics and inbox messages (club history, other players' results); hashed texting records; cancellation reasons and staff records; moderation records and suspension fingerprints; child-safety evidence, a reported photo's or profile picture's file included, and the person's profile picture file when a child-safety report is about something they posted (the identifier the authorities would want); 6 hours of database history. Update this note whenever deletion changes.
- The session token lives in the Android Keystore; backups are off (`allowBackup="false"`), so nothing is restored on another phone.
- The privacy policy (`apps/site/content/legal/privacy.{en,vi}.md`, approved by the owner and published 2 Dec 2026 at `luvallplay.com/en/privacy`) says the same as this table.
