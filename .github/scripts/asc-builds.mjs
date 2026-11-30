// Lists the app's latest builds in App Store Connect with their processing,
// TestFlight and export-compliance state. Reads the API key from the
// environment (ASC_KEY_P8, ASC_KEY_ID, ASC_ISSUER_ID); never prints it.
import { createSign } from "node:crypto";
const { ASC_KEY_P8, ASC_KEY_ID, ASC_ISSUER_ID, BUNDLE_ID = "com.luvallplay.app" } = process.env;
if (!ASC_KEY_P8 || !ASC_KEY_ID || !ASC_ISSUER_ID) { console.error("ASC secrets missing"); process.exit(1); }
const b64 = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const head = b64({ alg: "ES256", kid: ASC_KEY_ID, typ: "JWT" });
const body = b64({ iss: ASC_ISSUER_ID, iat: now, exp: now + 600, aud: "appstoreconnect-v1" });
const sig = createSign("SHA256").update(`${head}.${body}`).sign({ key: ASC_KEY_P8, dsaEncoding: "ieee-p1363" }).toString("base64url");
const token = `${head}.${body}.${sig}`;
const get = async (path) => {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`${path.split("?")[0]}: HTTP ${r.status} ${(await r.text()).slice(0, 300)}`);
  return r.json();
};
const apps = await get(`/v1/apps?filter[bundleId]=${BUNDLE_ID}&fields[apps]=name,bundleId`);
const app = apps.data[0];
console.log(`App: ${app.attributes.name} (${app.id})`);
const builds = await get(`/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=8&include=buildBetaDetail,preReleaseVersion&fields[builds]=version,uploadedDate,processingState,expired,usesNonExemptEncryption,buildBetaDetail,preReleaseVersion`);
const inc = new Map((builds.included ?? []).map((x) => [`${x.type}:${x.id}`, x]));
for (const b of builds.data) {
  const d = inc.get(`buildBetaDetails:${b.relationships.buildBetaDetail.data?.id}`)?.attributes ?? {};
  const v = inc.get(`preReleaseVersions:${b.relationships.preReleaseVersion.data?.id}`)?.attributes ?? {};
  console.log([`version ${v.version} (${b.attributes.version})`, `uploaded ${b.attributes.uploadedDate}`, `processing ${b.attributes.processingState}`, `expired ${b.attributes.expired}`, `encryption ${b.attributes.usesNonExemptEncryption}`, `internal ${d.internalBuildState}`, `external ${d.externalBuildState}`].join(" | "));
}

const groups = await get(`/v1/apps/${app.id}/betaGroups?fields[betaGroups]=name,isInternalGroup,hasAccessToAllBuilds,createdDate&limit=20`);
for (const g of groups.data) {
  const gb = await get(`/v1/betaGroups/${g.id}/builds?fields[builds]=version,uploadedDate&limit=50`);
  const testers = await get(`/v1/betaGroups/${g.id}/betaTesters?fields[betaTesters]=state&limit=200`);
  const versions = gb.data.map((b) => Number(b.attributes.version)).sort((a, b) => b - a);
  console.log(`Group "${g.attributes.name}" | internal ${g.attributes.isInternalGroup} | all builds ${g.attributes.hasAccessToAllBuilds} | testers ${testers.data.length} (${[...new Set(testers.data.map((t) => t.attributes.state))].join(",")}) | builds ${versions.join(",") || "none"}`);
}

const certs = await get(`/v1/certificates?limit=200&fields[certificates]=name,certificateType,displayName,expirationDate,platform`);
console.log(`Certificates: ${certs.data.length}`);
for (const c of certs.data) console.log(`Cert ${c.id} | ${c.attributes.certificateType} | ${c.attributes.displayName ?? c.attributes.name} | expires ${c.attributes.expirationDate}`);
