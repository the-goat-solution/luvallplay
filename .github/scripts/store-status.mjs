// Where both stores stand, read only: nothing is written to App Store Connect
// or to Google Play. The Store listing workflow runs it first, so every run
// starts from what the stores hold today, not from what a checklist says.
//
//   ASC_KEY_P8=… ASC_KEY_ID=… ASC_ISSUER_ID=… PLAY_SERVICE_ACCOUNT_JSON=… node .github/scripts/store-status.mjs
//
// A store whose key isn't set is skipped with a line saying so. Each section
// reads on its own: one refused request is reported and the rest still print.
// Sign-in details for App Review are shown as "set" or "missing", never as
// values. Play: an edit is opened to read and then deleted, never committed.
import { appendFileSync } from "node:fs";
import { ascClient, appId } from "./asc.mjs";
import { PACKAGE, readServiceAccount, signAssertion } from "../../apps/native/scripts/play-upload.mjs";

const { BUNDLE_ID = "com.luvallplay.app", GITHUB_STEP_SUMMARY } = process.env;
const lines = [];
const out = (s = "") => {
  lines.push(s);
  console.log(s);
};
const has = (v) => (v === null || v === undefined || v === "" ? "missing" : "set");
const tryRead = async (what, fn) => {
  try {
    return await fn();
  } catch (e) {
    out(`- ${what}: could not be read (${e instanceof Error ? e.message.slice(0, 200) : e})`);
    return null;
  }
};

/** App Store Connect. `asc` is asc.mjs's client. */
export async function appStoreStatus(asc, bundleId, say = out) {
  const out = say;
  const read = async (what, fn) => {
    try {
      return await fn();
    } catch (e) {
      out(`- ${what}: could not be read (${e instanceof Error ? e.message.slice(0, 200) : e})`);
      return null;
    }
  };
  const app = await appId(asc, bundleId);
  const a = await read("App", () => asc.get(`/v1/apps/${app}?fields[apps]=name,sku,primaryLocale,contentRightsDeclaration`));
  if (a) out(`- App: ${a.data.attributes.name} · primary language ${a.data.attributes.primaryLocale} · content rights ${a.data.attributes.contentRightsDeclaration ?? "not answered"}`);

  const infos = await read("App information", () => asc.get(`/v1/apps/${app}/appInfos?include=primaryCategory,secondaryCategory&limit=10`));
  for (const info of infos?.data ?? []) {
    const at = info.attributes;
    out(`- App information (${at.state ?? at.appStoreState ?? "no state"}): age rating ${at.appStoreAgeRating ?? "not set"} · category ${info.relationships?.primaryCategory?.data?.id ?? "not set"} / ${info.relationships?.secondaryCategory?.data?.id ?? "none"}`);
    const locs = await read("App information languages", () => asc.get(`/v1/appInfos/${info.id}/appInfoLocalizations?limit=50`));
    for (const l of locs?.data ?? []) out(`  - ${l.attributes.locale}: name "${l.attributes.name ?? ""}" · subtitle ${has(l.attributes.subtitle)} · privacy URL ${l.attributes.privacyPolicyUrl ?? "missing"}`);
    const age = await read("Age rating answers", () => asc.get(`/v1/appInfos/${info.id}/ageRatingDeclaration`));
    if (age) {
      const answers = Object.entries(age.data.attributes ?? {});
      const unanswered = answers.filter(([, v]) => v === null).map(([k]) => k);
      out(`  - Age rating questions: ${answers.length - unanswered.length} answered, ${unanswered.length} not${unanswered.length ? ` (${unanswered.join(", ")})` : ""}`);
    }
  }

  const versions = await read("Versions", () => asc.get(`/v1/apps/${app}/appStoreVersions?filter[platform]=IOS&limit=10`));
  for (const v of versions?.data ?? []) {
    const at = v.attributes;
    out(`- Version ${at.versionString}: ${at.appVersionState ?? at.appStoreState} · release ${at.releaseType ?? "not chosen"} · copyright ${has(at.copyright)}`);
    const build = await read("  The version's build", () => asc.get(`/v1/appStoreVersions/${v.id}/build?fields[builds]=version,processingState`));
    out(`  - Build attached: ${build?.data ? `${build.data.attributes.version} (${build.data.attributes.processingState})` : "none"}`);
    const locs = await read("  The version's languages", () => asc.get(`/v1/appStoreVersions/${v.id}/appStoreVersionLocalizations?limit=50`));
    for (const l of locs?.data ?? []) {
      const sets = await read(`  ${l.attributes.locale} screenshots`, () => asc.get(`/v1/appStoreVersionLocalizations/${l.id}/appScreenshotSets?include=appScreenshots&limit=50`));
      const counts = (sets?.data ?? []).map((s) => `${s.attributes.screenshotDisplayType} ${s.relationships?.appScreenshots?.data?.length ?? 0}`);
      out(`  - ${l.attributes.locale}: description ${has(l.attributes.description)} · keywords ${has(l.attributes.keywords)} · support URL ${l.attributes.supportUrl ?? "missing"} · screenshots ${counts.join(", ") || "none"}`);
    }
    const review = await read("  App Review information", () => asc.get(`/v1/appStoreVersions/${v.id}/appStoreReviewDetail`));
    const r = review?.data?.attributes;
    out(
      r
        ? `  - App Review information: contact name ${has(r.contactFirstName && r.contactLastName)} · phone ${has(r.contactPhone)} · email ${has(r.contactEmail)} · sign-in required ${r.demoAccountRequired} · user name ${has(r.demoAccountName)} · password ${has(r.demoAccountPassword)} · notes ${has(r.notes)}`
        : "  - App Review information: none yet",
    );
  }

  const builds = await read("Builds", () => asc.get(`/v1/builds?filter[app]=${app}&sort=-uploadedDate&limit=8&include=preReleaseVersion&fields[builds]=version,processingState,expired,uploadedDate,usesNonExemptEncryption,preReleaseVersion&fields[preReleaseVersions]=version`));
  const pre = new Map((builds?.included ?? []).map((p) => [p.id, p.attributes.version]));
  for (const b of builds?.data ?? []) {
    const at = b.attributes;
    out(`- Build ${pre.get(b.relationships?.preReleaseVersion?.data?.id) ?? "?"} (${at.version}): ${at.processingState}${at.expired ? ", expired" : ""} · uploaded ${at.uploadedDate} · encryption answer ${at.usesNonExemptEncryption === null ? "missing" : at.usesNonExemptEncryption}`);
  }
  if (builds && !builds.data.length) out("- Builds: none");

  const subs = await read("Review submissions", () => asc.get(`/v1/reviewSubmissions?filter[app]=${app}&limit=5`));
  for (const s of subs?.data ?? []) out(`- Review submission: ${s.attributes.state} (${s.attributes.submittedDate ?? "not submitted"})`);
  if (subs && !subs.data.length) out("- Review submissions: none");

  const groups = await read("TestFlight groups", () => asc.get(`/v1/betaGroups?filter[app]=${app}&limit=20&fields[betaGroups]=name,isInternalGroup,publicLinkEnabled`));
  for (const g of groups?.data ?? []) out(`- TestFlight group "${g.attributes.name}": ${g.attributes.isInternalGroup ? "internal" : "external"}`);
}

/** Google Play. `call(what, path, init)` talks to the Publishing API with the token already on it. */
export async function playStatus(call, say = out) {
  const out = say;
  const edit = await call("Opening an edit", "/edits", { method: "POST", body: "{}" });
  try {
    const details = await call("Details", `/edits/${edit.id}/details`).catch((e) => ({ problem: e.message }));
    out(details.problem ? `- App details: ${details.problem}` : `- App details: default language ${details.defaultLanguage} · contact email ${has(details.contactEmail)} · website ${details.contactWebsite ?? "missing"}`);
    const listings = await call("Listings", `/edits/${edit.id}/listings`).catch((e) => ({ problem: e.message }));
    if (listings.problem) out(`- Store listing: ${listings.problem}`);
    for (const l of listings.listings ?? []) {
      const counts = [];
      for (const type of ["icon", "featureGraphic", "phoneScreenshots", "sevenInchScreenshots", "tenInchScreenshots"]) {
        const images = await call("Images", `/edits/${edit.id}/listings/${l.language}/${type}`).catch(() => ({}));
        counts.push(`${type} ${images.images?.length ?? 0}`);
      }
      out(`- Store listing ${l.language}: title "${l.title ?? ""}" · short ${[...(l.shortDescription ?? "")].length} characters · full ${[...(l.fullDescription ?? "")].length} characters · ${counts.join(", ")}`);
    }
    if (!listings.problem && !(listings.listings ?? []).length) out("- Store listing: no language has one yet");
    const tracks = await call("Tracks", `/edits/${edit.id}/tracks`).catch((e) => ({ problem: e.message }));
    if (tracks.problem) out(`- Tracks: ${tracks.problem}`);
    for (const t of tracks.tracks ?? []) {
      const releases = (t.releases ?? []).map((r) => `${r.name ?? "unnamed"} [${(r.versionCodes ?? []).join(",")}] ${r.status}${r.userFraction ? ` ${Math.round(r.userFraction * 100)}%` : ""}`);
      out(`- Track ${t.track}: ${releases.join("; ") || "no release"}`);
      // A release with no bundle is refused at rollout ("does not add or remove any app bundles"): say so here.
      for (const r of t.releases ?? []) if (!(r.versionCodes ?? []).length) out(`  - ⚠ Release "${r.name ?? "unnamed"}" on ${t.track} has no app bundle, so Play will refuse to roll it out: add one (Add from library) or upload with the Android release workflow.`);
      // The testers API only lists Google Groups (individual email lists aren't readable), and not the opt-in count.
      if (t.track !== "production") {
        const testers = await call("Testers", `/edits/${edit.id}/testers/${t.track}`).catch((e) => ({ problem: e.message }));
        if (testers.problem) out(`  - Testers: ${testers.problem}`);
        else out(`  - Testers: ${(testers.googleGroups ?? []).length ? `Google Groups ${testers.googleGroups.join(", ")}` : "no Google Group (an email list can't be read through the API: check Play Console → Testers)"}`);
      }
    }
    const bundles = await call("Bundles", `/edits/${edit.id}/bundles`).catch((e) => ({ problem: e.message }));
    if (bundles.problem) out(`- Bundles: ${bundles.problem}`);
    else out(`- Bundles uploaded (version codes): ${(bundles.bundles ?? []).map((b) => b.versionCode).sort((a, b) => b - a).join(", ") || "none"}`);
  } finally {
    await call("Closing the edit", `/edits/${edit.id}`, { method: "DELETE" }).catch(() => {});
  }
}

async function playCaller(account, fetchFn = fetch) {
  const tokenRes = await fetchFn(account.tokenUri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signAssertion(account) }),
  });
  if (!tokenRes.ok) throw new Error(`Getting a Google token failed (HTTP ${tokenRes.status})`);
  const { access_token } = await tokenRes.json();
  return async (what, path, init = {}) => {
    const res = await fetchFn(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${access_token}`, ...(init.body ? { "content-type": "application/json" } : {}) },
    });
    const text = await res.text();
    if (!res.ok) {
      let detail = "";
      try {
        detail = JSON.parse(text)?.error?.message ?? "";
      } catch {}
      throw new Error(`${what} failed (HTTP ${res.status})${detail ? `: ${detail}` : ""}`);
    }
    return text ? JSON.parse(text) : {};
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  out("## App Store Connect (read only)");
  if (process.env.ASC_KEY_P8 && process.env.ASC_KEY_ID && process.env.ASC_ISSUER_ID) await tryRead("App Store Connect", () => appStoreStatus(ascClient(), BUNDLE_ID));
  else out("- Skipped: the App Store Connect key isn't set.");
  out("");
  out("## Google Play (read only)");
  const account = readServiceAccount(process.env.PLAY_SERVICE_ACCOUNT_JSON);
  if (account.ok) await tryRead("Google Play", async () => playStatus(await playCaller(account.account)));
  else out(`- Skipped: ${account.problem}`);
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
}
