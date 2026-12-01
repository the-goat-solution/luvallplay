# Data safety form: draft answers

For Play Console → App content → Data safety. Answers describe the **1.0 store build** (`com.luvallplay.app`; permissions `INTERNET`, `CAMERA` for Vision's live camera and the profile photo (camera hardware optional), and the push-notification permission the plugin adds), with Social on for the pilot club and Sentry crash reports added in the same release.

**Source of truth:** [`data-map.json`](./data-map.json), which traces every field to the code that stores it (checked 1 Dec 2026 against the code at `feb89f7`). This sheet, Apple's [`app-privacy-apple.md`](./app-privacy-apple.md), the iOS privacy manifest and the privacy policy all follow it. Re-check before submitting, and again whenever a feature ships. Social's own detail is in [`../plans/store/data-safety.md`](../plans/store/data-safety.md); its rows are folded in below, so the two are submitted as one form.

## Overview questions

| Question | Answer |
|---|---|
| Does the app collect or share any of the required user data types? | **Yes** |
| Is all of the user data collected by the app encrypted in transit? | **Yes** (HTTPS only) |
| Do you provide a way for users to request that their data be deleted? | **Yes**: in the app (Settings → Account → Delete account) **and** on a public web page. **OWNER CHECK:** the web page (store plan Task 2.2) must be live; paste its URL in "Delete account URL". |
| Does the app follow the Families policy? | **No** (18+ only; Mature 17+ rating, `docs/plans/store/age-rating.md`). Revisit when Juniors is switched on. |
| Independent security review | No |

## Data types

"Shared" follows Google's definition: a service provider processing on our behalf (hosting, database, Stripe, Firebase, the email sender, Google Cloud Vision, Sentry) is **not** sharing. Nothing is sold, and nothing is used for advertising or for analytics across apps.

| Category → type | Collected | Shared | Required or optional | Purposes | What it is (data-map rows) |
|---|---|---|---|---|---|
| **Personal info → Name** | Yes | No | Required | App functionality, Account management | First and last name; display name; the Social display name (`account.name`, `social.profile`) |
| **Personal info → Email address** | Yes | No | Required | App functionality, Account management | Sign-in codes, receipts, club messages (`account.email`) |
| **Personal info → User IDs** | Yes | No | Required | App functionality, Account management | Account id; the Social profile's random public id (`account.ids`) |
| **Personal info → Phone number** | Yes | No | Optional | App functionality, Account management | Sign-in by text, club contact; a booking's contact number. Stored plain and, while the plain column is phased out, sealed too (`account.phone`, `club.bookings`) |
| **Personal info → Other info** | Yes | No | Optional (only to join Social) | App functionality | The "I'm 18 or older" confirmation and the community-rules version, each with a time. Not a birth date (`social.profile`) |
| **Financial info → Purchase history** | Yes | No | Optional | App functionality | Memberships, session fees, shop orders (`club.membership`, `club.bookings`, `club.shop`) |
| **Financial info → Payment info** | **No** | | | | Card details go to Stripe's own form and never reach our servers |
| **Photos and videos → Photos** | Yes | No | Optional | App functionality | Profile picture, club gallery, photos attached to posts. Each upload goes through an automated image check (`profile.photo`, `photos.gallery`, `social.post-photo`) |
| **Photos and videos → Videos** | **No** | | | | Vision analyses the live camera or a chosen video **on the phone**; no frame or video is uploaded |
| **Audio** | **No** | | | | |
| **Messages → Other in-app messages** | Yes | No | Optional | App functionality | The club inbox (`club.inbox`). Social has no private messages |
| **App activity → App interactions** | Yes | No | Required | App functionality | Bookings, attendance, Arena challenges and results, follows, kudos, blocks, and a few app events kept with the account (`club.attendance`, `club.arena`, `social.content`, `moderation.blocks-and-bans`, `account.app-events`) |
| **App activity → Other user-generated content** | Yes | No | Optional | App functionality | Social posts, comments, bio and reports; match statistics saved from Vision; the optional "help train the AI" numbers and labelling set (`social.content`, `moderation.reports`, `vision.match-stats`, `vision.training`) |
| **Device or other IDs** | Yes | No | Optional | App functionality | The push address, only if the person turns notifications on (`account.push-device`) |
| **App info and performance → Crash logs** | Yes | No | Required | App functionality | Sentry crash reports, scrubbed of email, phone, tokens and cookies (`diagnostics.crash`). **OWNER CHECK:** Sentry is in the build (store plan W4) before submitting |
| **App info and performance → Diagnostics** | Yes | No | Required | App functionality | The same Sentry reports: device model, system and app version |
| **Location** (approximate or precise) | **No** | | | | No location permission |
| **Health and fitness** | **No** | | | | Only Juniors stores health data, and Juniors is hidden in 1.0 |
| **Contacts, calendar, web history, files and docs** | **No** | | | | |

## Notes for the form

- **"Help train the AI"** in Vision sends the tracker's learned numbers, never video, and they are stored with the account id (`wv_updates.player_id`). So they are declared above as user-generated content, optional.
- **Deletion.** Account deletion erases the profile (name, email, phone, display name), sessions, Social data, push addresses, the Apple link and the profile picture. **Kept on purpose**, and said in the privacy policy: payment records (memberships, bookings, shop orders, with the name, email and phone given at the time), moderation records and suspensions, and child-safety evidence. Play allows this when the policy explains it.
- The session token lives in the Android Keystore; backups are off (`allowBackup="false"`), so nothing is restored on another phone.
- The privacy policy (`luvallplay.com/privacy`, drafted under store plan Task 2.1, awaiting the owner's approval) says the same as this table. **OWNER CHECK:** it is published before submitting.
