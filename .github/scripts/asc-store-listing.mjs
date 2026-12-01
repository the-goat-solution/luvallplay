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
// store:screenshots output folder), BUNDLE_ID, VERSION (default 1.0.0),
// ASC_IPHONE_DISPLAY_TYPE, ASC_IPAD_DISPLAY_TYPE. The key is never printed.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ascClient } from "./asc.mjs";
import { findScreenshots, syncStore } from "./asc-store.mjs";
import { loadListings } from "./store-listing.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const { APPLY, SCREENSHOTS = "true", SCREENSHOT_DIR, BUNDLE_ID = "com.luvallplay.app", VERSION = "1.0.0", ASC_IPHONE_DISPLAY_TYPE, ASC_IPAD_DISPLAY_TYPE } = process.env;
const apply = APPLY === "true";
const withShots = SCREENSHOTS !== "false";
const haveKey = Boolean(process.env.ASC_KEY_P8 && process.env.ASC_KEY_ID && process.env.ASC_ISSUER_ID);

const fail = (title, lines) => {
  for (const l of lines) console.error(`::error title=${title}::${l}`);
  process.exit(1);
};

const loaded = loadListings(path.join(here, "..", "..", "docs", "store"));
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

if (!haveKey) {
  if (apply) fail("App Store Connect", ["ASC_KEY_P8, ASC_KEY_ID and ASC_ISSUER_ID must all be set to apply."]);
  console.log("No App Store Connect key in the environment: nothing compared. Done (local check).");
  process.exit(0);
}

console.log(apply ? `\nApplying to App Store Connect (${BUNDLE_ID}, version ${VERSION}).` : `\nDry run against App Store Connect (${BUNDLE_ID}, version ${VERSION}): nothing is written.`);
const asc = ascClient();
const listings = Object.entries(loaded).map(([lang, v]) => ({ lang, locale: v.locale, listing: v.listing }));
try {
  const did = await syncStore({ asc, bundleId: BUNDLE_ID, version: VERSION, listings, shots, apply, log: (l) => console.log(l) });
  console.log(`\n${apply ? "Done" : "Dry run"}: ${did.length} ${apply ? "changes made" : "changes would be made"}.`);
} catch (e) {
  fail("App Store Connect", [e.message]);
}
