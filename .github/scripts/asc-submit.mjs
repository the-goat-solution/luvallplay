// The rest of an App Store submission that App Store Connect's API can do,
// after the listing text and pictures (asc-store.mjs): the content rights
// answer, the categories, the age rating answers, the copyright and release
// choice, the App Review notes, the build, and (only when asked) sending the
// version for review. Dry run unless `apply`; `submit` needs `apply`.
//
// Never done here, because the API has no way: App Privacy (the privacy
// "nutrition label"), which the owner answers in App Store Connect. A version
// sent for review without it is refused by Apple, and the run says so.
// The App Review contact and sign-in are left exactly as the owner typed them:
// only the notes are written.
import { appRecord } from "./asc.mjs";

const EDITABLE = new Set(["PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED", "INVALID_BINARY"]);
const stateOf = (r) => r.attributes?.appVersionState ?? r.attributes?.appStoreState ?? r.attributes?.state;
export const CATEGORIES = { primaryCategory: "SPORTS", secondaryCategory: "SOCIAL_NETWORKING" };
export const NOTES_MAX = 4000;

/** The age rating attributes to send: every question App Store Connect has, answered from the file. Throws on one it has that the file doesn't cover. */
export function ageRatingChange(current, file) {
  const skip = new Set(file.notAnswered ?? []);
  const change = {};
  const missing = [];
  for (const [key, have] of Object.entries(current ?? {})) {
    if (skip.has(key)) continue;
    if (!(key in file.answers)) missing.push(key);
    else if (have !== file.answers[key]) change[key] = file.answers[key];
  }
  if (missing.length) throw new Error(`App Store Connect asks age rating questions that docs/store/age-rating-apple.json doesn't answer: ${missing.join(", ")}`);
  return change;
}

/** The newest build that can go to review: this version's, processed, not expired, and a whole number (a test-crash build's ends in ".1"). */
export function pickBuild(builds, preVersions, version, wanted) {
  const ok = builds.filter((b) => {
    const at = b.attributes;
    if (at.processingState !== "VALID" || at.expired) return false;
    if (!/^\d+$/.test(at.version)) return false;
    return preVersions.get(b.relationships?.preReleaseVersion?.data?.id) === version;
  });
  if (wanted) return ok.find((b) => b.attributes.version === String(wanted)) ?? null;
  return ok.sort((a, b) => Number(b.attributes.version) - Number(a.attributes.version))[0] ?? null;
}

/**
 * `texts`: { notes, copyright } from the listing file; `ageFile`: age-rating-apple.json.
 * Returns the lines of what changed (or would change).
 */
export async function prepareSubmission({ asc, bundleId, version, texts, ageFile, build: wantedBuild, apply, submit, releaseType = "MANUAL", log = () => {} }) {
  const did = [];
  const act = (s) => {
    did.push(s);
    log(`  ${apply ? "DONE" : "WOULD"}: ${s}`);
  };
  if (submit && !apply) throw new Error("submit needs apply.");
  // MANUAL: released by hand once approved. AFTER_APPROVAL: out by itself as soon as Apple approves it.
  if (!["MANUAL", "AFTER_APPROVAL"].includes(releaseType)) throw new Error(`The release type is MANUAL or AFTER_APPROVAL, not ${releaseType}.`);
  if ([...texts.notes].length > NOTES_MAX) throw new Error(`The App Review notes are ${[...texts.notes].length} characters (max ${NOTES_MAX}).`);
  const record = await appRecord(asc, bundleId);
  const app = record.id;

  // Content rights: the app shows no third-party content of its own (what members post is theirs).
  if (!record.attributes?.contentRightsDeclaration) {
    act("answer content rights: does not use third-party content");
    if (apply) await asc.patch(`/v1/apps/${app}`, { data: { type: "apps", id: app, attributes: { contentRightsDeclaration: "DOES_NOT_USE_THIRD_PARTY_CONTENT" } } });
  }

  // Price and availability: free, everywhere. Apple takes no version for review until a price is set.
  const prices = await asc.get(`/v1/appPriceSchedules/${app}/manualPrices?limit=5`).catch(() => null);
  if (!prices?.data?.length) {
    act("set the price: free (base territory USA)");
    if (apply) {
      const points = await asc.get(`/v1/apps/${app}/appPricePoints?filter[territory]=USA&limit=200`);
      const free = points.data.find((p) => Number(p.attributes?.customerPrice) === 0);
      if (!free) throw new Error("App Store Connect lists no free price point for the USA.");
      await asc.post("/v1/appPriceSchedules", {
        data: { type: "appPriceSchedules", relationships: { app: { data: { type: "apps", id: app } }, baseTerritory: { data: { type: "territories", id: "USA" } }, manualPrices: { data: [{ type: "appPrices", id: "${price1}" }] } } },
        included: [{ type: "appPrices", id: "${price1}", attributes: { startDate: null }, relationships: { appPricePoint: { data: { type: "appPricePoints", id: free.id } } } }],
      });
    }
  }
  const availability = await asc.get(`/v1/apps/${app}/appAvailabilityV2`).catch(() => null);
  if (!availability?.data) {
    act("make the app available in every country and region, new ones included");
    if (apply) {
      const territories = (await asc.get("/v1/territories?limit=200")).data;
      await asc.post("/v2/appAvailabilities", {
        data: { type: "appAvailabilities", attributes: { availableInNewTerritories: true }, relationships: { app: { data: { type: "apps", id: app } }, territoryAvailabilities: { data: territories.map((t) => ({ type: "territoryAvailabilities", id: `\${${t.id}}` })) } } },
        included: territories.map((t) => ({ type: "territoryAvailabilities", id: `\${${t.id}}`, attributes: { available: true }, relationships: { territory: { data: { type: "territories", id: t.id } } } })),
      });
    }
  }

  // Categories and the age rating live on the app information.
  const infos = await asc.get(`/v1/apps/${app}/appInfos?include=primaryCategory,secondaryCategory&limit=10`);
  const info = infos.data.find((i) => EDITABLE.has(stateOf(i))) ?? infos.data[0];
  if (!info) throw new Error("The app has no appInfo in App Store Connect.");
  const wantCats = Object.entries(CATEGORIES).filter(([rel, id]) => info.relationships?.[rel]?.data?.id !== id);
  if (wantCats.length) {
    act(`set the categories: ${wantCats.map(([rel, id]) => `${rel} ${id}`).join(", ")}`);
    if (apply) await asc.patch(`/v1/appInfos/${info.id}`, { data: { type: "appInfos", id: info.id, relationships: Object.fromEntries(wantCats.map(([rel, id]) => [rel, { data: { type: "appCategories", id } }])) } });
  }
  const age = await asc.get(`/v1/appInfos/${info.id}/ageRatingDeclaration`);
  const ageChange = ageRatingChange(age.data.attributes, ageFile);
  if (Object.keys(ageChange).length) {
    act(`answer the age rating questions: ${Object.entries(ageChange).map(([k, v]) => `${k} ${v}`).join(", ")}`);
    if (apply) await asc.patch(`/v1/ageRatingDeclarations/${age.data.id}`, { data: { type: "ageRatingDeclarations", id: age.data.id, attributes: ageChange } });
  }

  // The version: copyright, how it is released after approval, the notes, the build.
  const versions = await asc.get(`/v1/apps/${app}/appStoreVersions?filter[versionString]=${encodeURIComponent(version)}&filter[platform]=IOS&limit=5`);
  // On a dry run the app's own first version may not carry our number yet (the listing step renames it on apply).
  const ver = versions.data[0] ?? (await asc.get(`/v1/apps/${app}/appStoreVersions?filter[platform]=IOS&limit=10`)).data.find((v) => EDITABLE.has(stateOf(v)));
  if (!ver) {
    const missing = `Version ${version} isn't in App Store Connect yet`;
    if (apply) throw new Error(`${missing}: run the listing with apply first.`);
    // A new version while the last one is on sale: the listing step creates it, so there is nothing to compare yet.
    log(`  ${missing}: its copyright, notes and build are compared once it exists.`);
    return did;
  }
  if (!EDITABLE.has(stateOf(ver))) throw new Error(`Version ${version} is ${stateOf(ver)}: nothing can be changed or sent now.`);
  const verChange = {};
  if (ver.attributes.copyright !== texts.copyright) verChange.copyright = texts.copyright;
  if (ver.attributes.releaseType !== releaseType) verChange.releaseType = releaseType;
  if (Object.keys(verChange).length) {
    act(`set on the version: ${Object.entries(verChange).map(([k, v]) => `${k} ${v}`).join(", ")}`);
    if (apply) await asc.patch(`/v1/appStoreVersions/${ver.id}`, { data: { type: "appStoreVersions", id: ver.id, attributes: verChange } });
  }

  const review = await asc.get(`/v1/appStoreVersions/${ver.id}/appStoreReviewDetail`).catch(() => null);
  const detail = review?.data;
  const signInReady = Boolean(detail?.attributes?.contactEmail && detail.attributes.contactPhone && (!detail.attributes.demoAccountRequired || (detail.attributes.demoAccountName && detail.attributes.demoAccountPassword)));
  if (!detail) {
    act("create the App Review information with the notes (the contact and sign-in are still the owner's to type)");
    if (apply) await asc.post("/v1/appStoreReviewDetails", { data: { type: "appStoreReviewDetails", attributes: { notes: texts.notes }, relationships: { appStoreVersion: { data: { type: "appStoreVersions", id: ver.id } } } } });
  } else if ((detail.attributes.notes ?? "") !== texts.notes) {
    act(`write the App Review notes (${[...texts.notes].length} characters)`);
    if (apply) await asc.patch(`/v1/appStoreReviewDetails/${detail.id}`, { data: { type: "appStoreReviewDetails", id: detail.id, attributes: { notes: texts.notes } } });
  }

  const builds = await asc.get(`/v1/builds?filter[app]=${app}&sort=-uploadedDate&limit=30&include=preReleaseVersion&fields[builds]=version,processingState,expired,uploadedDate,preReleaseVersion&fields[preReleaseVersions]=version`);
  const pre = new Map((builds.included ?? []).map((p) => [p.id, p.attributes.version]));
  const build = pickBuild(builds.data, pre, version, wantedBuild);
  const attached = await asc.get(`/v1/appStoreVersions/${ver.id}/build?fields[builds]=version`).catch(() => null);
  if (!build) log(`  No build of ${version} is ready${wantedBuild ? ` with number ${wantedBuild}` : ""} (processed, not expired).`);
  else if (attached?.data?.id !== build.id) {
    act(`attach build ${build.attributes.version}`);
    if (apply) await asc.patch(`/v1/appStoreVersions/${ver.id}/relationships/build`, { data: { type: "builds", id: build.id } });
  } else log(`  Build ${build.attributes.version} is already attached.`);

  if (!submit) return did;

  // Sending for review. Each of these is something Apple would refuse the version for anyway.
  const stops = [];
  if (!build) stops.push("no build is ready");
  if (!signInReady) stops.push("the App Review contact or sign-in isn't filled in");
  const locs = (await asc.get(`/v1/appStoreVersions/${ver.id}/appStoreVersionLocalizations?limit=50`)).data;
  for (const l of locs) {
    const sets = (await asc.get(`/v1/appStoreVersionLocalizations/${l.id}/appScreenshotSets?include=appScreenshots&limit=50`)).data;
    if (!l.attributes.description) stops.push(`${l.attributes.locale} has no description`);
    if (!sets.some((s) => (s.relationships?.appScreenshots?.data?.length ?? 0) > 0)) stops.push(`${l.attributes.locale} has no screenshots`);
  }
  if (stops.length) throw new Error(`Not sent for review: ${stops.join("; ")}.`);
  const open = (await asc.get(`/v1/reviewSubmissions?filter[app]=${app}&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW&limit=5`)).data[0];
  const submission = open ?? (await asc.post("/v1/reviewSubmissions", { data: { type: "reviewSubmissions", attributes: { platform: "IOS" }, relationships: { app: { data: { type: "apps", id: app } } } } })).data;
  const items = (await asc.get(`/v1/reviewSubmissions/${submission.id}/items?limit=20`)).data;
  if (!items.length) await asc.post("/v1/reviewSubmissionItems", { data: { type: "reviewSubmissionItems", relationships: { reviewSubmission: { data: { type: "reviewSubmissions", id: submission.id } }, appStoreVersion: { data: { type: "appStoreVersions", id: ver.id } } } } });
  await asc.patch(`/v1/reviewSubmissions/${submission.id}`, { data: { type: "reviewSubmissions", id: submission.id, attributes: { submitted: true } } });
  act(`send version ${version} (build ${build.attributes.version}) for App Review`);
  return did;
}
