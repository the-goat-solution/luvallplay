# Updates over the air (small fixes without App Review)

The store app is a native shell around the players' app (`apps/app`). The shell carries an updater plugin
(`@capgo/capacitor-updater`, in **manual mode**). The players' app itself looks for a newer copy of itself at our own
storage, downloads it, and runs it the next time the app is opened. So a fix to a screen, some wording, a style or the
app's logic can reach phones in minutes, with no App Review.

**What may go this way:** anything inside `apps/app` (and the packages it uses: `api`, `core`, `i18n`, `ui`): screens,
words, styles, bug fixes, new behaviour of the same app. Apple's rules allow it as long as the app's purpose doesn't change.

**What must still go through the store** (and bump the shell's version series, see below):
- a new or updated Capacitor plugin, anything in `apps/native/ios` or `android` (Swift, Kotlin, entitlements, Info.plist,
  permissions, the privacy manifest), `capacitor.config.ts`;
- anything the app needs from the shell that older shells don't have (the app would call a plugin method that isn't there);
- a change of what the app is for (new kind of product, a different business).

**Server fixes** (`apps/web`: the API and the admin) never needed any of this: they go live when merged, for every installed app.

## How it works

1. `OTA publish` (GitHub Actions → Run workflow) builds the app exactly as the iOS release does, zips it, uploads the zip
   to a public Vercel Blob store, and then points one small file, `latest.json`, at it. The zip goes first and the pointer
   last, so no phone is ever pointed at a file that isn't there yet.
2. The app, when it opens (and when it comes back to the front after 30 minutes), reads `latest.json`. If it names a bundle
   this phone isn't running, **made for the same shell series** (see below), the app downloads it. The plugin checks the
   zip's SHA-256 against `latest.json` before keeping it.
3. The new bundle starts the **next time the app is opened** (never while someone is using it).
4. **Automatic undo:** a bundle that doesn't say it is ready within 10 seconds of starting (`notifyAppReady`, a moment after
   the first screen) is dropped, and the app goes back to the bundle before it (or the one inside the store build), and
   never tries that bundle again. This covers a bundle that doesn't start. A bundle that starts but is wrong is undone
   by publishing again (below).
5. A new store build starts again from its own bundle (`resetWhenUpdate`), then takes newer bundles of its own series.

Nothing about the phone is sent to fetch an update: the app asks for one public file and downloads one public zip. The
plugin's own servers, statistics and channels are switched off in `capacitor.config.ts` (empty `updateUrl`, `statsUrl`,
`channelUrl`), so **the App Privacy answers and the privacy policy don't change**.

## The shell's version series: the rule that keeps this safe

A bundle only runs on a shell whose version has the same `major.minor` as the bundle (`2.1.0` and `2.1.7` are series
`2.1`). **When a change needs a newer shell, bump the minor** (`apps/native/package.json` → `2.2.0`, with the Xcode and
Gradle versions as for every release). Then:
- store apps of the old series (2.1.x) keep taking 2.1 bundles only;
- the moment you publish a 2.2 bundle, the 2.1 apps stop taking updates (they can't run it) until the 2.2 store app is out.

So the order for a change that needs a new shell: store build first, wait until people have it, then bundles.
Changes that only touch `apps/app` never need the bump.

## Doing a small fix (the usual order)

1. Fix it in `apps/app`, merge to `main` (CI runs as usual).
2. **OTA publish → variant `preview`** (any branch; main is fine). Open **Luvallplay Preview** on a phone: it picks the
   bundle up within a minute of opening, starts it the next time you open it. Check the fix.
3. **OTA publish → variant `production`** (main only). Store-app users get it as they open the app.
4. Check **Sentry** for new errors in the next hour.

**Put the old bundle back** (a bundle that starts but is wrong): run **OTA publish** on the last good commit. For production
the workflow only runs on `main`, so revert the bad change on `main` first (a revert PR), then publish. The app takes any
bundle `latest.json` names that it isn't already running, older or newer.

## The first bundles after 3.0 (checklist)

3.0.0 is a new shell series (`3.0`): bundles of the 2.1 series never run on it, and a 3.0 bundle never runs on a 2.1 app.
Publishing a production 3.0 bundle therefore stops 2.1 apps taking bundles until they update through the store. So:

1. **Wait until the 3.0.0 store apps are live** (iOS approved and released by hand, Android's staged rollout started) and
   people have them. Check App Store Connect / Play Console; `OTA publish` itself doesn't know.
2. **Preview first:** the Luvallplay Preview app is also built from `apps/native` (now 3.0.0). Run **iOS release** with
   variant `preview` and upload on if there is no 3.0 preview build in TestFlight yet, install it, then **OTA publish → preview**
   from `main`, and look at the change on the phone.
3. **OTA publish → production** from `main`. The first one carries what merged after the store build was cut (these changes:
   Home's highlight empty state, My profile → Marketplace in the old navigation, the shop and polls Back label).
4. Raise `latest` for iOS and Android in `apps/web/lib/app-version-policy.ts` to `3.0.0` (a small PR) once the stores have it,
   so 2.1 apps get the "A new version is out" notice. Leave `minimum` null unless 2.1 must stop working.
5. Check Sentry for the next hour. To put the old bundle back, see "Doing a small fix".

What may go over the air stays as above: anything in `apps/app` and the packages it uses. A change that needs the shell
(a plugin, a permission, Swift or Kotlin, `capacitor.config.ts`) bumps the version again and goes through the stores.

## One-time setup (owner)

You need the **public** Blob store the club photos already use (it's public; receipts' store is private and must not be
used). Nothing is created new.

1. **Vercel → Storage →** the public photo store **→ Settings / Tokens** (or `.env.local` tab): copy its **read-write token**
   (`vercel_blob_rw_…`).
2. **GitHub → the repository → Settings → Secrets and variables → Actions**:
   - **Secrets → New repository secret** `OTA_BLOB_TOKEN` = that token;
   - **Variables → New repository variable** `OTA_BASE_URL` = the store's address, `https://<id>.public.blob.vercel-storage.com`
     (no slash at the end; it's the start of any club photo's address). The token's `<id>` and this must match: the
     publisher refuses to run when they differ, and the store build refuses a value that isn't a public Blob address.
3. The updater plugin has to be in a **store build** before anything works (the shell reads the address that was baked into it):
   - **Preview app first:** run **iOS release** with variant `preview` and upload on. Install it from TestFlight.
   - Then **OTA publish** (preview) and check that Luvallplay Preview takes the bundle (see "Trying it").
   - Then a store build of the production app (a version bump, e.g. `2.1.1`, and an App Review submission, as for any build).
   Older store builds (2.1.0, without the plugin) never take bundles: they update through the store as before.

## Trying it (preview app)

1. Make a visible but harmless change (for example a word in Settings), merge, run **OTA publish → preview**.
2. On the phone: open **Luvallplay Preview** (this makes it download), close it from the app switcher, open it again: the change is there.
3. Make a bundle that can't start (for example throw at the top of `main.tsx` on a branch) and publish it to **preview**: the app
   opens one more time on the bundle before it, never on the broken one.

## Where things are

- `apps/app/src/lib/native/ota.ts`: what the app accepts from `latest.json`, and what it does with it (`tests/ota.test.ts`).
- `apps/native/scripts/ota.mjs`, `ota-publish.mjs`: naming, folders, upload (`tests/ota.test.ts` in `apps/native`).
- `.github/workflows/ota-publish.yml`: the workflow. `ios-release.yml` and `android-release.yml` hand the build `OTA_BASE_URL`.
- Files in the store: `ota/<production|preview>/<ios|android>/latest.json` and `<version>.zip` (`<shell version>-ota.<run number>`).
  Old zips stay (a few MB each); delete the old ones from the store whenever you like, but never the one `latest.json` names.
- Android: the plugin is in the Android shell too. `OTA publish` has a platform choice (ios or android); each platform has its own bundle and manifest.

## Making people update (the nudge and the gate)

Updates over the air only reach store apps that can take them. To get everyone onto a newer store build, the store app (2.1.2 and later) asks the server which versions may run: `GET /auth/app-versions`, from `apps/web/lib/app-version-policy.ts`.

- **latest** (per store): an older store app shows "Version X of Luvallplay is out" with Update and Not now. Not now keeps it away for three days.
- **minimum** (per store): an older store app shows "Update needed" and nothing else, until the store app is updated. It can't be dismissed. Use it rarely: a security fix, or an API change older apps can't live with.
- Both null: no rule. Production starts with no minimum (nobody is blocked) and `latest` 2.1.2 for iPhone.
- A change is a code change to `POLICY` (reviewed, then merged: the server picks it up on deploy). To try it first on the test copy, set `APP_VERSION_POLICY` (JSON, same shape: `{"ios":{"minimum":"2.1.3","latest":"2.1.3"},"android":{"minimum":null,"latest":null}}`) on the test branch's Vercel preview environment and open Luvallplay Preview.
- The check is one small request, and it never blocks on a guess: no answer, no version from the shell, or a malformed value means the app is left alone. The store link comes from `NEXT_PUBLIC_APP_STORE_URL` / `NEXT_PUBLIC_PLAY_STORE_URL`; without it the gate says to open the store and update.
- It reaches only apps that contain it: 2.1.1 and older never ask. It also lives in the signed-in screens, so someone sitting on sign-in isn't stopped until they sign in.
