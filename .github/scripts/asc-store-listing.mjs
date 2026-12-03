// The Store listing workflow's command (.github/workflows/store-listing.yml):
// reads docs/store/app-store-{en,vi}.md, checks every limit, and (with the
// App Store Connect key in the environment) compares with, or pushes to, App
// Store Connect. Without the key it still parses and validates, so it runs on
// your own machine:
//
//   node .github/scripts/asc-store-listing.mjs                      parse + validate only
//   SCREENSHOT_DIR=/tmp/shots node .github/scripts/asc-store-listing.mjs   also checks the pictures
//   ASC_KEY_P8=… ASC_KEY_ID=… ASC_ISSUER_ID=… node …                dry run against App Store Connect (reads only)
//   APPLY=true ASC_KEY_P8=… … node …                                writes
//
// Environment: APPLY (true to write; anything else is a dry run), SCREENSHOTS
// (false to leave the pictures alone; default true), SCREENSHOT_DIR (the
// store:screenshots output folder), BUNDLE_ID, VERSION (default 2.0.0),
// ASC_IPHONE_DISPLAY_TYPE, ASC_IPAD_DISPLAY_TYPE. The key is never printed.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { ascClient } from "./asc.mjs";
import { findScreenshots, syncStore } from "./asc-store.mjs";
import { prepareSubmission } from "./asc-submit.mjs";
import { blocks, loadListings } from "./store-listing.mjs";
import { readServiceAccount } from "../../apps/native/scripts/play-upload.mjs";
import { PLAY_LISTINGS, findPlayImages, parsePlayListing, playClient, syncPlay, validatePlayListing } from "../../apps/native/scripts/play-store.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const { APPLY, SCREENSHOTS = "true", SCREENSHOT_DIR, BUNDLE_ID = "com.luvallplay.app", VERSION = "2.0.0", ASC_IPHONE_DISPLAY_TYPE, ASC_IPAD_DISPLAY_TYPE, SUBMIT_IOS, IOS_BUILD, IOS_RELEASE_TYPE, PLAY = "true", PLAY_RELEASE = "none", PLAY_VERSION_CODE } = process.env;
const apply = APPLY === "true";
const withShots = SCREENSHOTS !== "false";
const haveKey = Boolean(process.env.ASC_KEY_P8 && process.env.ASC_KEY_ID && process.env.ASC_ISSUER_ID);

const fail = (title, lines) => {
  for (const l of lines) console.error(`::error title=${title}::${l}`);
  process.exit(1);
};

const DOCS = path.join(here, "..", "..", "docs", "store");
const loaded = loadListings(DOCS);
const bad = Object.entries(loaded).flatMap(([lang, { problems }]) => problems.map((p) => `${lang}: ${p}`));
if (bad.length) fail("Store listing", bad);
console.log(`Listing text: ${Object.keys(loaded).join(", ")} parsed, every length limit met.`);

const opts = { iphoneType: ASC_IPHONE_DISPLAY_TYPE || undefined, ipadType: ASC_IPAD_DISPLAY_TYPE || undefined };
let shots = null;
if (withShots) {
  if (!SCREENSHOT_DIR) {
    if (haveKey) fail("Screenshots", ["SCREENSHOT_DIR is not set (or turn screenshots off)."]);
    console.log("Screenshots: SCREENSHOT_DIR not set, picture check skipped.");
  } else {
    shots = {};
    const problems = [];
    for (const lang of Object.keys(loaded)) {
      const found = findScreenshots(SCREENSHOT_DIR, lang, opts);
      shots[lang] = found.sets;
      problems.push(...found.problems);
    }
    if (problems.length) fail("Screenshots", problems);
    console.log(`Screenshots: ${Object.entries(shots).map(([l, s]) => `${l} ${s.map((x) => `${x.id} ×${x.files.length}`).join(", ")}`).join("; ")}; every size correct.`);
  }
}

// Google Play's text, checked here too so a dry run without any key still validates it.
const play = Object.entries(PLAY_LISTINGS).map(([lang, def]) => ({ lang, language: def.language, listing: parsePlayListing(readFileSync(path.join(DOCS, def.file), "utf8"), def.heads) }));
const playBad = play.flatMap(({ lang, listing }) => validatePlayListing(listing).map((p) => `${lang}: ${p}`));
if (playBad.length) fail("Play listing", playBad);
let playImages = null;
if (withShots && SCREENSHOT_DIR) {
  playImages = {};
  const problems = [];
  for (const { lang } of play) {
    const found = findPlayImages(SCREENSHOT_DIR, lang, path.join(here, "..", "..", "apps", "app", "icons", "android", "play-store-512.png"));
    problems.push(...found.problems);
    playImages[lang] = found;
  }
  if (problems.length) fail("Play pictures", problems);
}
console.log("Play listing text: en, vi parsed, every length limit met.");

const submitIos = SUBMIT_IOS === "true";
const playRelease = PLAY_RELEASE === "staged" ? { fraction: 0.2 } : PLAY_RELEASE === "full" ? { fraction: 1 } : null;
if ((submitIos || playRelease) && !apply) fail("Submit", ["Sending for review needs apply."]);
// Off leaves Play exactly as it is: writing there while a release is in review sends it for review again.
const playOn = PLAY !== "false";
if (!playOn && playRelease) fail("Submit", ["Play is off, so there can be no Play release."]);
const failures = [];

if (!haveKey) {
  if (apply) failures.push("App Store Connect: ASC_KEY_P8, ASC_KEY_ID and ASC_ISSUER_ID must all be set to apply.");
  console.log("No App Store Connect key in the environment: nothing compared there.");
} else {
  console.log(apply ? `\nApplying to App Store Connect (${BUNDLE_ID}, version ${VERSION}).` : `\nDry run against App Store Connect (${BUNDLE_ID}, version ${VERSION}): nothing is written.`);
  const asc = ascClient();
  const listings = Object.entries(loaded).map(([lang, v]) => ({ lang, locale: v.locale, listing: v.listing }));
  try {
    const did = await syncStore({ asc, bundleId: BUNDLE_ID, version: VERSION, listings, shots, apply, log: (l) => console.log(l) });
    console.log(`\n${apply ? "Done" : "Dry run"}: ${did.length} listing ${apply ? "changes made" : "changes would be made"}.`);
    // The rest of the submission. On a dry run before the version exists there is nothing to compare it with yet.
    const enBlocks = blocks(readFileSync(path.join(DOCS, "app-store-en.md"), "utf8"));
    const block = (re) => [...enBlocks].find(([h]) => re.test(h))?.[1] ?? fail("Store listing", [`app-store-en.md has no block under ${re}`]);
    console.log("\nThe submission (categories, age rating, review notes, build):");
    const more = await prepareSubmission({
      asc,
      bundleId: BUNDLE_ID,
      version: VERSION,
      texts: { notes: block(/^App Review notes/), copyright: block(/^Copyright/) },
      ageFile: JSON.parse(readFileSync(path.join(DOCS, "age-rating-apple.json"), "utf8")),
      build: IOS_BUILD || undefined,
      apply,
      submit: submitIos,
      releaseType: IOS_RELEASE_TYPE || undefined,
      log: (l) => console.log(l),
    });
    console.log(`${apply ? "Done" : "Dry run"}: ${more.length} submission ${apply ? "changes made" : "changes would be made"}.`);
  } catch (e) {
    failures.push(`App Store Connect: ${e.message}`);
  }
}

const account = playOn ? readServiceAccount(process.env.PLAY_SERVICE_ACCOUNT_JSON) : null;
if (!playOn) console.log("\nGoogle Play: left alone (play is off).");
else if (!account.ok) {
  if (apply) failures.push(`Google Play: ${account.problem}`);
  console.log(`\nGoogle Play: nothing compared (${account.problem})`);
} else {
  console.log(apply ? "\nApplying to Google Play." : "\nDry run against Google Play: nothing is written.");
  // Each part in an edit of its own: Play refuses a whole edit for one change the account may not make.
  const client = await playClient(account.account).catch((e) => (failures.push(`Google Play: ${e.message}`), null));
  for (const only of client ? ["details", "listing", "release"] : []) {
    try {
      const did = await syncPlay({ client, listings: play, images: playImages, release: playRelease && { ...playRelease, versionCode: PLAY_VERSION_CODE || undefined, name: VERSION }, apply, only, log: (l) => console.log(l) });
      console.log(`${apply ? "Done" : "Dry run"} (${only}): ${did.length} Play ${apply ? "changes made" : "changes would be made"}.`);
    } catch (e) {
      failures.push(`Google Play (${only}): ${e.message}`);
    }
  }
}
if (failures.length) fail("Store listing", failures);
