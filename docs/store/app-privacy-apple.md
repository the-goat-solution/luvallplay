# App Store Connect "App Privacy": draft answers

For App Store Connect → the app → **App Privacy**. Answers describe the **1.0 store build** (`com.luvallplay.app`): Social on for the pilot club, Juniors, Marketplace, Vision passes, Find a club and Connected apps hidden, Sentry crash reports added in the same release (store plan W4).

Written 1 Dec 2026 from [`data-map.json`](./data-map.json), which traces every field to its code. The privacy manifest (`apps/native/ios/App/App/PrivacyInfo.xcprivacy`) declares the same types, and `apps/native/tests/privacy-manifest.test.ts` keeps them in step. **Change the code, then the data map, then this sheet and the manifest.** The owner submits; whoever submits attests the answers.

## Before you start

| Question | Answer |
|---|---|
| Privacy policy URL | `https://luvallplay.com/en/privacy` (the apps' policy, approved by the owner and published 2 Dec 2026) |
| Do you or your third-party partners collect data from this app? | **Yes** |
| Is any data used to track people? | **No.** No advertising, no data brokers, no advertising id, no App Tracking Transparency prompt. `NSPrivacyTracking` is false. |

"Third-party partners" are our service providers ([`data-map.json`](./data-map.json) `processors`) and the third-party code that runs in the app (Stripe's payment form). They process data to provide their service to us, and none uses it for advertising or tracking. Some also use it for their own purposes under their own terms: **Stripe** is responsible in its own right for fraud prevention and financial compliance; **Google reCAPTCHA** and **Cloudflare Turnstile** use the signals for their own bot detection; **Apple** handles Sign in with Apple under its own terms. Apple's form counts what third-party code collects, so their collection is declared below.

## Data types

Every type: **Purpose: App Functionality** only (Apple's App Functionality includes preventing fraud and keeping the service secure). **Used for tracking: No.** Linked to the person's identity unless the row says not.

| Apple category → type | Collected | Linked | What it is in Luvallplay | Data-map rows |
|---|---|---|---|---|
| Contact Info → **Name** | Yes | Yes | First and last name; a display name; the Social display name | `account.name`, `social.profile`, `club.bookings` |
| Contact Info → **Email Address** | Yes | Yes | Sign-in by code, receipts, club messages; keyed fingerprints for suspensions. With Sign in with Apple it can be Apple's relay address | `account.email`, `club.bookings` |
| Contact Info → **Phone Number** | Yes | Yes | Optional: sign-in by text message, club contact, a booking's contact number | `account.phone`, `club.bookings` |
| Financial Info → **Payment Info** | Yes | Yes | Card details typed into Stripe's payment form, which runs inside the app (Stripe.js and Elements in the WebView), with the device signals Stripe uses against fraud. They go to Stripe, never to our server; Stripe links them to the customer record we create | `club.card-details` |
| Purchases → **Purchase History** | Yes | Yes | Memberships, session fees and shop orders (real-world services and goods, paid through Stripe) | `club.membership`, `club.bookings`, `club.shop`, `club.payment-customer` |
| User Content → **Photos or Videos** | Yes | Yes | Profile picture, club gallery photos, photos attached to Social posts. **No video:** Vision works on the phone | `profile.photo`, `photos.gallery`, `social.post-photo` |
| User Content → **Gameplay Content** | Yes | Yes | Arena challenges and scores, match statistics saved from Vision, attendance and round-robin results | `club.arena`, `vision.match-stats`, `club.attendance` |
| User Content → **Customer Support** | Yes | Yes | The inbox: messages between the person and their club | `club.inbox` |
| User Content → **Other User Content** | Yes | Yes | Social posts, comments, kudos, follows, bio, reports and blocks; the optional "help train the AI" numbers and labelling set | `social.profile`, `social.content`, `moderation.blocks-and-bans`, `moderation.reports`, `vision.training` |
| Identifiers → **User ID** | Yes | Yes | The account id, the Social public id, Apple's id for a Sign in with Apple account | `account.ids`, `account.apple-signin` |
| Identifiers → **Device ID** | Yes | Yes | The push address, only if notifications are turned on | `account.push-device` |
| Usage Data → **Product Interaction** | Yes | Yes | A few app events kept with the account: welcome card dismissed, sign-in handed over from the website, Sign in with Apple used; and once a day whether a member used the website's members' pages or the app (kept 90 days, the club's own count, no analytics company) | `account.app-events`, `account.where-used` |
| Diagnostics → **Crash Data** | Yes | **No** | Sentry crash reports. Crash reports are not linked to the person: the app sends no user details, and identifiers added by the crash library are removed before storage. Scrubbed of email, phone, tokens, cookies and ids in page paths | `diagnostics.crash` |
| Diagnostics → **Other Diagnostic Data** | Yes | **No** | The device model, system and app version Sentry sends with each report. Matches Play's "Diagnostics" | `diagnostics.crash` |
| Diagnostics → **Performance Data** | Yes | **No** | Declared because Sentry's own iOS manifest (sentry-cocoa 9.28.0) declares it. We send none: tracing, profiling, replay, app-hang tracking and session pings are all off | `diagnostics.crash` |
| Other Data → **Other Data Types** | Yes | Yes | The Social "I'm 18 or older" confirmation and the rules version accepted, with times. Not a birth date. Matches Play's "Other info" | `social.profile` |

## Not collected (answer "No")

| Apple category | Why not |
|---|---|
| Health and Fitness | Not in the store apps. Only Juniors stores health data (a child's medical note, encrypted, on club websites that turn it on), and Juniors is hidden in 1.0. Declare **Health** in the release that shows Juniors |
| Financial Info → Credit Info, Other Financial Info | Not collected |
| Location (precise, coarse) | Read on the device only, after "Use my location" in the club search, to sort clubs by distance. It never leaves the phone, so Apple does not count it as collected (`apps/app/src/screens/club/where.ts`). If a later release sends or stores a position, declare it, and change the privacy manifest and policy first |
| Sensitive Info | Not collected |
| Contacts, Emails or Text Messages | No address book; no player-to-player private messages (the club inbox is declared as Customer Support) |
| Audio Data, Videos | Vision analyses the camera on the phone and uploads no frame, video or sound |
| Browsing History, Search History | Not collected |
| Advertising Data | Not collected |

## When the Marketplace is switched on (not in 1.0)

The Marketplace is hidden in 1.0 and switched on for Three Wolves with 1.1 ([`../plans/store/marketplace-review-notes.md`](../plans/store/marketplace-review-notes.md), Ruling). It adds **no new data type**: each one below is already declared for 1.0. Before submitting the version that switches it on, widen these rows' "What it is", set the `market.*` rows of [`data-map.json`](./data-map.json) to `inStoreBuild: true`, and change nothing in the manifest (the privacy-manifest test then checks the types still match).

| Type (already declared) | Add to "What it is" | Data-map rows |
|---|---|---|
| Contact Info → **Name** | the Marketplace display name | `market.membership` |
| Contact Info → **Email Address** | given to the one person the user agreed a sale with, when that person presses Contact (the buyer agrees first; the seller accepts); a club's listing gives the club's address | `market.contact` |
| Identifiers → **User ID** | the Marketplace public id | `market.membership` |
| User Content → **Photos or Videos** | photos of items listed for sale | `market.listing-photo` |
| User Content → **Other User Content** | listings, public questions and answers, requests to buy | `market.listings`, `market.commitments` |
| Other Data Types | the Marketplace's "I'm 18 or older" confirmation and rules version | `market.membership` |

Not added: **Purchase History** stays as it is (memberships, session fees, shop orders): a request to buy from another member isn't a purchase made in or through the app, and no payment is recorded. **Location**: the town on a listing is typed by the seller as part of the listing, never read from the device. Payments: none (guideline 3.1 doesn't apply; the review notes say why).

## Notes for the reviewer and the owner

- **Stripe's guidance:** [stripe-ios PRIVACY.md](https://github.com/stripe/stripe-ios/blob/master/PRIVACY.md) lists Payment Info (App Functionality; linked if tied to a Customer), and device and interaction data collected to prevent fraud. [Stripe Mobile SDK Privacy Details](https://support.stripe.com/questions/stripe-mobile-sdk-privacy-details) is Stripe's support page for this form (found by search; it could not be opened from the session that wrote this sheet: **OWNER CHECK** it before submitting). The app uses Stripe.js and Elements in the WebView, not Stripe's native SDK, so the table is guidance. Stripe's SDK table also lists Product Interaction (not linked) for analytics; we declare Product Interaction already, App Functionality only. **OWNER CHECK** whether Stripe.js's telemetry needs the Analytics purpose added.
- **Sentry (store plan Task 4.1, checked).** Sentry's iOS SDK manifest (sentry-cocoa 9.28.0, inside @sentry/capacitor 4.6.0) declares Crash Data, Performance Data and Other Diagnostic Data, each not linked, not tracking, App Functionality, and the required-reason APIs UserDefaults CA92.1, SystemBootTime 35F9.1 and FileTimestamp C617.1. Our manifest matches (Performance Data and SystemBootTime were added; the manifest test pins both). What the code does: the app never sets a user, `sendDefaultPii` is off, no tracing, profiling, replay, session pings or app-hang tracking; JavaScript reports are scrubbed (`packages/core/src/crash-config.ts`); the repository patches @sentry/capacitor (`patches/`) so native sessions are off and the native crash reporters' own `user` and `device_app_hash` are deleted before sending. Crash reports are not linked to the person: the app sends no user details, and identifiers added by the crash library are removed before storage. That rests on the code **and on the Sentry project settings**: Required Sentry project settings (owner, in Sentry: Project Settings > Security & Privacy): turn on "Prevent Storing of IP Addresses" and add advanced data scrubbing rules that delete `user.id`, `user.ip_address`, `contexts.device.id`, `contexts.app.device_app_hash` and `contexts.device.name` on every event (who strips what: JavaScript errors, on every phone and the web, are cleaned by the app's own scrubber, which drops `user`, `contexts.device.id`, `contexts.app.device_app_hash` and the device's name before sending; native crashes, ANRs and watchdog reports are cleaned by the repository's patch of the Sentry plugin (iOS: `user` and `device_app_hash`; Android: `user`, `device_app_hash` and `contexts.device.id`); anything that still gets through is for these Sentry project rules, which are the backstop). **OWNER CHECK:** trigger a test crash on a real iPhone and an Android phone and look at the event in Sentry: no user, no IP (how: `docs/store/OWNER-CHECKLIST.md` B3 step 4, the one-off `test_crash` build). If either shows, make Crash Data and Other Diagnostic Data linked here and in the manifest.
- **Purchase History, not In-App Purchases.** Memberships, session fees and shop goods are real-world services (guideline 3.1.3(e)); no digital goods are sold in the store apps.
- **Deletion.** Apple's form doesn't ask, but the policy must be true (and guideline 5.1.1(v) asks that deleting the account deletes its data). Deletion removes the account's data in every club on Luvallplay, gallery photos and their files, sign-in records, app events and notification choices included, and unlinks Vision training numbers. It keeps, each for a stated reason: payment records with name, email and phone (tax), the Stripe customer id and the customer at Stripe (refunds, Stripe's own duties), future absences until their day has passed (the kept membership's roster), club records (attendance with the email, the day's casual-play board by first names, results, inbox), hashed texting records, moderation records and child-safety evidence (with the person's profile picture file when a child-safety report is about something they posted: the identifier the authorities would want). The full list with reasons is `accountDeletion` in the data map, mirrored in the privacy policy.
- The website-only data (club website forms, donations, jersey registrations, Vision passes, connected apps, staff and finance records, Juniors) is in the data map with `inStoreBuild: false`. It isn't collected by the store app, so it isn't declared here.
