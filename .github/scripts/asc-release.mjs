// Releases an approved iOS version that App Store Connect holds as
// "Pending Developer Release" (the MANUAL release type). Reads first; writes
// only when RELEASE=true and the version's state is exactly PENDING_DEVELOPER_RELEASE.
import { ascClient, appId } from "./asc.mjs";

const { BUNDLE_ID = "com.luvallplay.app", VERSION = "3.0.0", RELEASE } = process.env;
const asc = ascClient();
const app = await appId(asc, BUNDLE_ID);
const versions = await asc.get(`/v1/apps/${app}/appStoreVersions?filter[platform]=IOS&filter[versionString]=${encodeURIComponent(VERSION)}&limit=5`);
const v = versions.data.find((x) => x.attributes.versionString === VERSION);
if (!v) throw new Error(`No iOS version ${VERSION} found.`);
const state = v.attributes.appVersionState ?? v.attributes.appStoreState;
console.log(`iOS ${VERSION}: state ${state} (release type ${v.attributes.releaseType})`);
if (state !== "PENDING_DEVELOPER_RELEASE") {
  console.log("Not pending developer release: nothing to do.");
  process.exit(0);
}
if (RELEASE !== "true") {
  console.log("Check only: set release=true to publish it.");
  process.exit(0);
}
await asc.post("/v1/appStoreVersionReleaseRequests", {
  data: { type: "appStoreVersionReleaseRequests", relationships: { appStoreVersion: { data: { type: "appStoreVersions", id: v.id } } } },
});
const after = await asc.get(`/v1/appStoreVersions/${v.id}`);
console.log(`Release requested. State now: ${after.data.attributes.appVersionState ?? after.data.attributes.appStoreState}`);
