// Revokes the Apple Development certificates a CI build made. A signed build
// on a fresh Mac (ios-release.yml, automatic signing with the API key) makes a
// new development certificate, and its private key is lost with the Mac; the
// account allows only a few, so without this every run used one up until
// builds failed ("maximum number of certificates", 30 Nov 2026).
//
//   SINCE=<ISO time the job started> node .github/scripts/asc-revoke-dev-certs.mjs
//     revokes only development certificates "Created via API" since then.
//     Apple dates a certificate a few minutes before it is made (its expiry is
//     a year after that date: run 12 on 30 Nov started 18:58:16 and its
//     certificate expires 18:50:35 a year on), so the window opens 30 minutes
//     before the job started.
//   ALL=1 node .github/scripts/asc-revoke-dev-certs.mjs
//     revokes every development certificate "Created via API" (a one-off clean-up)
//
// Distribution signing (App Store and TestFlight) is Apple's cloud signing and
// uses none of these. Prints ids, never keys.
import { ascClient } from "./asc.mjs";

const { SINCE, ALL } = process.env;
if (!SINCE && ALL !== "1") {
  console.error("Set SINCE (an ISO time) or ALL=1.");
  process.exit(1);
}
const YEAR = 365 * 24 * 60 * 60 * 1000;
export const BACKDATE_MS = 30 * 60_000;
const sinceMs = SINCE ? Date.parse(SINCE) : 0;
if (SINCE && Number.isNaN(sinceMs)) {
  console.error(`SINCE is not a time: ${SINCE}`);
  process.exit(1);
}
const asc = ascClient();
const certs = await asc.get("/v1/certificates?limit=200&filter[certificateType]=DEVELOPMENT&fields[certificates]=certificateType,displayName,name,expirationDate");
const mine = certs.data.filter((c) => {
  const name = c.attributes.displayName ?? c.attributes.name ?? "";
  if (c.attributes.certificateType !== "DEVELOPMENT" || name !== "Created via API") return false;
  if (ALL === "1") return true;
  // Dated at most 30 minutes before the job started (see above).
  return Date.parse(c.attributes.expirationDate) - YEAR >= sinceMs - BACKDATE_MS;
});
let failed = 0;
for (const c of mine) {
  try {
    await asc.del(`/v1/certificates/${c.id}`);
    console.log(`Revoked development certificate ${c.id} (expires ${c.attributes.expirationDate}).`);
  } catch (e) {
    failed++;
    console.log(`::warning title=Certificate::Couldn't revoke ${c.id}: ${e.message}`);
  }
}
console.log(`${mine.length - failed} revoked, ${failed} failed, ${certs.data.length - mine.length} development certificate(s) left alone.`);
