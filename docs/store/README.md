# Store listing pack (lane N)

The text, answers and pictures for both stores. The **Store listing** workflow (below) sends what the stores' APIs take; the forms they don't take are the owner's to paste.

| File | For | Play Console page |
|---|---|---|
| [`listing-en-AU.md`](./listing-en-AU.md) | Default listing, English (Australia) | Grow → Store presence → Main store listing |
| [`listing-vi.md`](./listing-vi.md) | Vietnamese translation | Same page, add the language |
| [`data-safety.md`](./data-safety.md) | Data safety form answers | Policy and programs → App content → Data safety |
| [`data-safety-play.csv`](./data-safety-play.csv) | The same answers in Play's own CSV format, to import instead of ticking each box. Play offers the Families policy and security review questions only to some apps: they stay blank | App content → Data safety → Import from CSV |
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

**Store listing workflow (both stores).** The Actions workflow **Store listing** (`.github/workflows/store-listing.yml`, started by hand from the Actions tab) first prints what each store holds today (read only, also in the run's Summary), then compares or writes:

- **App Store Connect** (`ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`): the listing text of `app-store-en.md` (to the app's primary language, English (Australia)) and `app-store-vi.md`, the iPhone 6.9" and iPad 13" screenshots, the categories, the age rating answers (`age-rating-apple.json`), the content rights answer, the copyright, "release by hand", the App Review notes, and the build. A new app's own "1.0" version is renamed to ours, never doubled.
- **Google Play** (`PLAY_SERVICE_ACCOUNT_JSON`): the listing text of `listing-en-AU.md` and `listing-vi.md`, the contact email and website, the icon, feature graphic and phone, 7" and 10" screenshots.

**Inputs:** `apply` (default off: a dry run that only reads and prints, field by field, what would change); `screenshots` (default on); `version` (default 2.0.0); `submit_ios` (sends the version to App Review; needs `apply`; refuses while a page has no screenshots or description, no build is ready, or the review sign-in is empty); `ios_build`; `play` (default on; off leaves Google Play exactly as it is, for an App Store release while Play is still reviewing the last one); `play_release` (`none`, `staged` 20% or `full`: puts the newest internal build on production; an app Play has never published only takes a draft, which the run says); `play_version_code`.

**Not possible through any API, so the owner's, in the consoles:** Apple's App Privacy answers ([`app-privacy-apple.md`](./app-privacy-apple.md)) and the App Review contact and sign-in; Play's Data safety ([`data-safety.md`](./data-safety.md)), Content rating, Target audience, Ads, Child safety standards and App access ([`content-rating.md`](./content-rating.md)). Each store refuses a submission until its forms are done.

**Locally, without any key:** `node .github/scripts/asc-store-listing.mjs` parses and validates every file (and, with `SCREENSHOT_DIR=<folder>`, checks the pictures). The requests are tested with mocked stores in `apps/native/tests/store-upload.test.ts` and `store-submit.test.ts`.
