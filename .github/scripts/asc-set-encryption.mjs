// One-off (owner's answer, 30 Nov): TestFlight's export-compliance question for
// one build, answered as for builds 3-10: no non-exempt encryption (HTTPS only).
import { ascClient, appId } from "./asc.mjs";
const { BUILD_NUMBER } = process.env;
const asc = ascClient();
const app = await appId(asc, "com.luvallplay.app");
const found = await asc.get(`/v1/builds?filter[app]=${app}&filter[version]=${BUILD_NUMBER}&fields[builds]=version,usesNonExemptEncryption&limit=1`);
const b = found.data[0];
if (!b) throw new Error(`No build ${BUILD_NUMBER}`);
if (b.attributes.usesNonExemptEncryption === null) await asc.patch(`/v1/builds/${b.id}`, { data: { type: "builds", id: b.id, attributes: { usesNonExemptEncryption: false } } });
const after = await asc.get(`/v1/builds/${b.id}?fields[builds]=version,usesNonExemptEncryption&include=buildBetaDetail`);
console.log(`Build ${BUILD_NUMBER}: encryption ${after.data.attributes.usesNonExemptEncryption}, internal ${after.included?.[0]?.attributes?.internalBuildState}`);
