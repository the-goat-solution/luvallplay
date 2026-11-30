// Sets TestFlight's "What to Test" note of one build, once App Store Connect
// has it (it appears a few minutes after the upload). A test build's note
// starts with "(test)". Waits up to WAIT_MINUTES (default 25); if the build
// still isn't there it warns and exits 0, so a slow Apple never fails a
// release that has already uploaded.
//   BUILD_NUMBER=12 NOTE="..." node .github/scripts/asc-what-to-test.mjs
import { ascClient, appId } from "./asc.mjs";

const { BUILD_NUMBER, NOTE, BUNDLE_ID = "com.luvallplay.app", WAIT_MINUTES = "25" } = process.env;
if (!BUILD_NUMBER || !NOTE) {
  console.error("BUILD_NUMBER and NOTE must be set.");
  process.exit(1);
}
const asc = ascClient();
const app = await appId(asc, BUNDLE_ID);
const deadline = Date.now() + Number(WAIT_MINUTES) * 60_000;
let build;
for (;;) {
  const found = await asc.get(`/v1/builds?filter[app]=${app}&filter[version]=${encodeURIComponent(BUILD_NUMBER)}&fields[builds]=version,processingState&limit=1`);
  build = found.data[0];
  if (build) break;
  if (Date.now() > deadline) {
    console.log(`::warning title=What to Test::Build ${BUILD_NUMBER} isn't in App Store Connect yet; set its note there by hand: ${NOTE}`);
    process.exit(0);
  }
  await new Promise((done) => setTimeout(done, 30_000));
}
const locs = await asc.get(`/v1/builds/${build.id}/betaBuildLocalizations?fields[betaBuildLocalizations]=locale,whatsNew`);
const en = locs.data.find((l) => l.attributes.locale === "en-US") ?? locs.data[0];
if (en) await asc.patch(`/v1/betaBuildLocalizations/${en.id}`, { data: { type: "betaBuildLocalizations", id: en.id, attributes: { whatsNew: NOTE } } });
else await asc.post("/v1/betaBuildLocalizations", { data: { type: "betaBuildLocalizations", attributes: { locale: "en-US", whatsNew: NOTE }, relationships: { build: { data: { type: "builds", id: build.id } } } } });
console.log(`Build ${BUILD_NUMBER} (${build.attributes.processingState}): "What to Test" set.`);
