# App Store Connect "App Privacy": draft answers

For App Store Connect → the app → **App Privacy**. Answers describe the **1.0 store build** (`com.luvallplay.app`): Social on for the pilot club, Juniors, Marketplace, Vision passes, Find a club and Connected apps hidden, Sentry crash reports added in the same release (store plan W4).

Written 1 Dec 2026 from [`data-map.json`](./data-map.json), which traces every field to its code. The privacy manifest (`apps/native/ios/App/App/PrivacyInfo.xcprivacy`) declares the same types, and `apps/native/tests/privacy-manifest.test.ts` keeps them in step. **Change the code, then the data map, then this sheet and the manifest.** The owner submits; whoever submits attests the answers.

## Before you start

| Question | Answer |
|---|---|
| Privacy policy URL | `https://luvallplay.com/en/privacy` (**OWNER CHECK:** live, and the app policy approved under D4, before submitting) |
| Do you or your third-party partners collect data from this app? | **Yes** |
| Is any data used to track people? | **No.** No advertising, no data brokers, no advertising id, no App Tracking Transparency prompt. `NSPrivacyTracking` is false. |

"Third-party partners" are our service providers ([`data-map.json`](./data-map.json) `processors`). They process data for us only. None uses it for its own purposes or for advertising.

## Data types

Every type: **Purpose: App Functionality** only. **Used for tracking: No.** Linked to the person's identity unless the row says not.

| Apple category → type | Collected | Linked | What it is in Luvallplay | Data-map rows |
|---|---|---|---|---|
| Contact Info → **Name** | Yes | Yes | First and last name; a display name; the Social display name | `account.name`, `social.profile`, `club.bookings` |
| Contact Info → **Email Address** | Yes | Yes | Sign-in by code, receipts, club messages. With Sign in with Apple it can be Apple's relay address | `account.email`, `club.bookings` |
| Contact Info → **Phone Number** | Yes | Yes | Optional: sign-in by text message, club contact, a booking's contact number | `account.phone`, `club.bookings` |
| Purchases → **Purchase History** | Yes | Yes | Memberships, session fees and shop orders (real-world services and goods, paid through Stripe). Card details never reach us | `club.membership`, `club.bookings`, `club.shop`, `club.payment-customer` |
| User Content → **Photos or Videos** | Yes | Yes | Profile picture, club gallery photos, photos attached to Social posts. **No video:** Vision works on the phone | `profile.photo`, `photos.gallery`, `social.post-photo` |
| User Content → **Gameplay Content** | Yes | Yes | Arena challenges and scores, match statistics saved from Vision, attendance and round-robin results | `club.arena`, `vision.match-stats`, `club.attendance` |
| User Content → **Customer Support** | Yes | Yes | The inbox: messages between the person and their club | `club.inbox` |
| User Content → **Other User Content** | Yes | Yes | Social posts, comments, kudos, follows, bio, reports and blocks; the optional "help train the AI" numbers and labelling set | `social.profile`, `social.content`, `moderation.blocks-and-bans`, `moderation.reports`, `vision.training` |
| Identifiers → **User ID** | Yes | Yes | The account id, the Social public id, Apple's id for a Sign in with Apple account | `account.ids`, `account.apple-signin` |
| Identifiers → **Device ID** | Yes | Yes | The push address, only if notifications are turned on | `account.push-device` |
| Usage Data → **Product Interaction** | Yes | Yes | A few app events kept with the account: welcome card dismissed, sign-in handed over from the website, Sign in with Apple used | `account.app-events` |
| Diagnostics → **Crash Data** | Yes | **No** | Sentry crash reports, scrubbed of email, phone, tokens and cookies, with no account id | `diagnostics.crash` |

## Not collected (answer "No")

| Apple category | Why not |
|---|---|
| Health and Fitness | Only Juniors stores health data (a child's medical note), and Juniors is hidden in 1.0. Declare **Health** in the release that shows Juniors |
| Financial Info (payment, credit) | Card details go to Stripe's own form, never to our servers |
| Location (precise, coarse) | No location permission; nothing reads location |
| Sensitive Info | Not collected. The 18+ step records a yes and a time, not a date of birth |
| Contacts, Emails or Text Messages | No address book; no player-to-player private messages (the club inbox is declared as Customer Support) |
| Audio Data, Videos | Vision analyses the camera on the phone and uploads no frame, video or sound |
| Browsing History, Search History | Not collected |
| Performance Data, Other Diagnostic Data | Not collected beyond the crash reports above. **Re-check** when Sentry is set up (W4): if performance tracing is turned on, add Performance Data |
| Advertising Data, Other Data Types | Not collected |

## Notes for the reviewer and the owner

- **Sentry must stay "not linked".** W4 Task 4.1 must not attach the account id, email or phone to Sentry events. If it does, change Crash Data to linked here and in the manifest (the test will fail until they agree).
- **Purchase History, not In-App Purchases.** Memberships, session fees and shop goods are real-world services (guideline 3.1.3(e)); no digital goods are sold in the store apps.
- **Data kept after account deletion** (payment records, moderation records, child-safety evidence) is described in the privacy policy. Apple's form doesn't ask about it, but the policy must be true.
- The website-only data (club website forms, donations, jersey registrations, Vision passes) is in the data map with `inStoreBuild: false`. It isn't collected by the app, so it isn't declared here.
