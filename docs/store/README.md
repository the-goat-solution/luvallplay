# Play Store listing pack (lane N)

Drafts for Play Console, for the **internal testing** step and the store-and-policy step (build plan §4.5.1, step 5). Nothing here is submitted by CI: the owner pastes it into Play Console.

| File | For | Play Console page |
|---|---|---|
| [`listing-en-AU.md`](./listing-en-AU.md) | Default listing, English (Australia) | Grow → Store presence → Main store listing |
| [`listing-vi.md`](./listing-vi.md) | Vietnamese translation | Same page, add the language |
| [`data-safety.md`](./data-safety.md) | Data safety form answers | Policy and programs → App content → Data safety |
| [`app-privacy-apple.md`](./app-privacy-apple.md) | App Store "App Privacy" answers (Apple) | App Store Connect → the app → App Privacy |
| [`data-map.json`](./data-map.json) | Every personal data field, traced to its code: the source for both forms, the iOS privacy manifest and the privacy policy | Not submitted |
| [`app-store-en.md`](./app-store-en.md), [`app-store-vi.md`](./app-store-vi.md) | App Store Connect: name, subtitle, promotional text, description, keywords, URLs, App Review notes | App Store Connect → the version → each language |
| [`screenshot-captions.en.json`](./screenshot-captions.en.json), [`.vi.json`](./screenshot-captions.vi.json) | Captions on the store screenshots and the feature graphic (30 characters at most each) | Not submitted: read by `pnpm --filter native store:screenshots` |
| [`content-rating.md`](./content-rating.md) | IARC questionnaire answers and target audience | App content → Content rating / Target audience |

**Rules these drafts follow**

- They describe only what the 1.0 store build does. Social (Community, once the club feed) is in 1.0, for the pilot club only. A feature that isn't in the build (Marketplace, Juniors, Vision passes, Find a club, Connected apps) isn't promised. Update the drafts when that changes.
- Items marked **OWNER CHECK** are facts that can't be known from the repository (a live URL, a Play account setting). Don't submit until each is confirmed.
- Play's limits: title 30 characters, short description 80, full description 4000.
- Vision passes are **not sold in the Android app** until Play Billing exists (§4.5.1 step 5), so the listing never mentions prices or passes. The Vision tracker is described as free during the trial, which in the store apps ends 31 March 2027 (`VISION_TRIAL_END` in `apps/app/src/lib/native/platform.ts`; a 1.1 build with in-app purchase is needed before then, tracked in W9): **OWNER CHECK** before then, because a "free" claim must be true on the day the listing is read.

**Store pictures.** `pnpm --filter native store:screenshots` makes the iPhone 6.9", iPad 13", Play phone, 7" and 10" tablet screenshots and the Play feature graphic, in English and Vietnamese, into `docs/store/screenshots/` (git-ignored). The app's screens are still changing, so run it once, right before submission, from the release build's code. `apps/native/tests/store-listing.test.ts` checks every length limit in this folder.

**Store listing workflow (App Store only).** The Actions workflow **Store listing** (`.github/workflows/store-listing.yml`, started by hand from the Actions tab) pushes `app-store-en.md` and `app-store-vi.md` and the iPhone 6.9" and iPad 13" screenshots to App Store Connect, with the same `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_KEY_P8` secrets as the iOS release. English goes to the primary locale (en-US, as `app-store-en.md` says), Vietnamese to vi.

- **Inputs:** `apply` (default off: a dry run that only reads App Store Connect and prints, field by field, what would change, after checking every length limit); `screenshots` (default on: makes them with `store:screenshots` in the job and replaces the screenshot sets); `version` (default 1.0.0, created if missing; a version already in review is refused); `iphone_display_type` (`APP_IPHONE_67` by default, `APP_IPHONE_69` if App Store Connect asks for it).
- **What it writes:** app information (name, subtitle, privacy URL) and the version page (description, keywords, promotional text, support and marketing URLs, What's New) for both languages, and the two screenshot sets per language. Everything else in App Store Connect is left alone.
- **Not done by it:** App Privacy, Age Rating, App Review information and sign-in, the build, the release choice, and everything in Play Console. Those stay manual.
- **Locally, without the key:** `node .github/scripts/asc-store-listing.mjs` parses and validates the two files (and, with `SCREENSHOT_DIR=<folder>`, checks the pictures' sizes). The parser and the request building are tested in `apps/native/tests/store-upload.test.ts` with a mocked fetch.
