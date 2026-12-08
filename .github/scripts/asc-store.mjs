// Pushes the App Store listing text and screenshots to App Store Connect
// (store plan Task 6.2, optional automation). Built on asc.mjs (same key, same
// JWT). Every function takes the client and the fetch it should use, so the
// tests run with a mocked fetch and no network.
//
// Dry run (apply false): only GET requests are made; every field is compared
// with what App Store Connect has and printed as "unchanged" or "would change".
// Apply: the same walk, then the POST/PATCH/DELETE and the screenshot uploads.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { appRecord } from "./asc.mjs";
import { len } from "./store-listing.mjs";

// Display types of the screenshot sets. 1320×2868 (iPhone 6.9") goes into the
// 6.7" slot, APP_IPHONE_67, which App Store Connect also accepts 6.9" pictures
// in; newer API versions may name a 6.9" type (APP_IPHONE_69): the workflow
// input and ASC_IPHONE_DISPLAY_TYPE override it. The iPad 13" (2064×2752) goes
// into the 12.9" 3rd-generation slot.
export const IPHONE_DISPLAY_TYPE = "APP_IPHONE_67";
export const IPAD_DISPLAY_TYPE = "APP_IPAD_PRO_3GEN_129";
/** The folders store:screenshots writes (ios/<lang>/<id>), their size, and their display type. */
export const SHOT_SETS = [
  { id: "iphone-6.9", w: 1320, h: 2868, type: (o) => o.iphoneType ?? IPHONE_DISPLAY_TYPE },
  { id: "ipad-13", w: 2064, h: 2752, type: (o) => o.ipadType ?? IPAD_DISPLAY_TYPE },
  // iPhone Duo ("Made for iPhone Duo" badge). App Store Connect's display-type names for these two are not
  // known here, so they are uploaded only when the workflow is given them (ASC_DUO_OUTER_DISPLAY_TYPE,
  // ASC_DUO_INNER_DISPLAY_TYPE, the names the API's screenshot-set error or docs list); without them they are skipped.
  { id: "iphone-duo-outer", w: 1398, h: 2034, optional: true, type: (o) => o.duoOuterType },
  { id: "iphone-duo-inner", w: 2007, h: 2853, optional: true, type: (o) => o.duoInnerType },
];
/** App Store Connect won't let a version be edited in these states; the others (and no state) are editable. */
const EDITABLE = new Set(["PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED", "INVALID_BINARY"]);
const stateOf = (r) => r.attributes?.appVersionState ?? r.attributes?.appStoreState ?? r.attributes?.state;

/** A PNG's pixel size from its header, or null if it isn't a PNG. */
export function pngSize(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47 || buf.toString("ascii", 12, 16) !== "IHDR") return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/** The screenshots of one language in <dir>/ios/<lang>/<size>/NN-*.png, in order, with their size checked. Returns { sets, problems }. */
export function findScreenshots(dir, lang, opts = {}) {
  const sets = [];
  const problems = [];
  for (const set of SHOT_SETS) {
    if (set.optional && !set.type(opts)) continue;
    const folder = path.join(dir, "ios", lang, set.id);
    let names = [];
    try {
      names = readdirSync(folder).filter((n) => n.endsWith(".png")).sort();
    } catch {
      problems.push(`${lang}: no screenshots folder ${path.join("ios", lang, set.id)}`);
      continue;
    }
    if (!names.length) problems.push(`${lang}: ${set.id} has no PNG files`);
    if (names.length > 10) problems.push(`${lang}: ${set.id} has ${names.length} screenshots (App Store Connect takes 10 at most)`);
    const files = names.map((name) => {
      const data = readFileSync(path.join(folder, name));
      const size = pngSize(data);
      if (!size) problems.push(`${lang}/${set.id}/${name} is not a PNG`);
      else if (size.w !== set.w || size.h !== set.h) problems.push(`${lang}/${set.id}/${name} is ${size.w}×${size.h} (expected ${set.w}×${set.h})`);
      return { name, data };
    });
    sets.push({ id: set.id, displayType: set.type(opts), files });
  }
  return { sets, problems };
}

const q = (s) => encodeURIComponent(s);
const short = (s) => (s.length > 70 ? `${s.slice(0, 67).replace(/\n/g, " ")}…` : s.replace(/\n/g, " "));

/** Compares wanted fields with what is there; logs each; returns the attributes that differ. */
function diff(log, label, have, want) {
  const changed = {};
  for (const [k, v] of Object.entries(want)) {
    const same = (have?.[k] ?? "") === v;
    log(`    ${k}: ${same ? "unchanged" : `${have ? "change" : "set"} → ${v.length > 70 || v.includes("\n") ? `${len(v)} characters, "${short(v)}"` : v}`}`);
    if (!same) changed[k] = v;
  }
  if (!Object.keys(changed).length) log(`    (${label}: nothing to change)`);
  return changed;
}

/** One screenshot: reserve, upload the chunks Apple asks for, commit with the file's MD5. */
export async function uploadScreenshot(asc, fetchImpl, setId, file) {
  const res = await asc.post("/v1/appScreenshots", {
    data: {
      type: "appScreenshots",
      attributes: { fileName: file.name, fileSize: file.data.length },
      relationships: { appScreenshotSet: { data: { type: "appScreenshotSets", id: setId } } },
    },
  });
  const id = res.data.id;
  for (const op of res.data.attributes.uploadOperations ?? []) {
    const headers = Object.fromEntries((op.requestHeaders ?? []).map((h) => [h.name, h.value]));
    const r = await fetchImpl(op.url, { method: op.method, headers, body: file.data.subarray(op.offset, op.offset + op.length) });
    if (!r.ok) throw new Error(`upload of ${file.name} (bytes ${op.offset}+${op.length}): HTTP ${r.status}`);
  }
  await asc.patch(`/v1/appScreenshots/${id}`, {
    data: { type: "appScreenshots", id, attributes: { uploaded: true, sourceFileChecksum: createHash("md5").update(file.data).digest("hex") } },
  });
  return id;
}

/**
 * The whole sync. `listings`: [{ lang, locale, listing }] from store-listing.mjs.
 * `shots`: { [lang]: sets from findScreenshots } or null for no screenshots.
 * Returns the lines of what changed (or would change).
 */
export async function syncStore({ asc, fetchImpl = fetch, bundleId, version, listings, shots, apply, log = () => {} }) {
  const did = [];
  const act = (s) => {
    did.push(s);
    log(`  ${apply ? "DONE" : "WOULD"}: ${s}`);
  };
  const record = await appRecord(asc, bundleId);
  const app = record.id;
  log(`App ${bundleId} found.`);

  // A listing in the app's primary language goes to the primary locale itself
  // (the app was made with English (Australia), en-AU, not en-US): creating a
  // second English locale would leave the primary one empty and block review.
  const primary = record.attributes?.primaryLocale;
  const lang2 = (l) => String(l).split("-")[0];
  listings = listings.map((l) => (primary && l.locale !== primary && lang2(l.locale) === lang2(primary) ? { ...l, locale: primary } : l));
  if (primary) log(`Primary language: ${primary}.`);

  // The editable version. A new app comes with a version of its own ("1.0"):
  // App Store Connect allows one version before review, so that one is renamed
  // to ours instead of a second being created (which it refuses).
  const versions = await asc.get(`/v1/apps/${app}/appStoreVersions?filter[versionString]=${q(version)}&filter[platform]=IOS&limit=5`);
  let ver = versions.data[0];
  if (ver && stateOf(ver) && !EDITABLE.has(stateOf(ver))) throw new Error(`Version ${version} is ${stateOf(ver)}; App Store Connect only lets a version be edited before review or after a rejection.`);
  if (ver) log(`Version ${version} exists (${stateOf(ver) ?? "state not shown"}).`);
  else {
    const others = await asc.get(`/v1/apps/${app}/appStoreVersions?filter[platform]=IOS&limit=10`);
    const open = others.data.find((v) => EDITABLE.has(stateOf(v)));
    if (open) {
      act(`rename App Store version ${open.attributes?.versionString} to ${version}`);
      if (apply) await asc.patch(`/v1/appStoreVersions/${open.id}`, { data: { type: "appStoreVersions", id: open.id, attributes: { versionString: version } } });
      ver = open;
    } else {
      act(`create App Store version ${version} (IOS)`);
      if (apply) {
        ver = (await asc.post("/v1/appStoreVersions", { data: { type: "appStoreVersions", attributes: { platform: "IOS", versionString: version }, relationships: { app: { data: { type: "apps", id: app } } } } })).data;
      }
    }
  }

  // App info (name, subtitle, privacy URL are per app, not per version).
  const infos = await asc.get(`/v1/apps/${app}/appInfos?limit=10`);
  const info = infos.data.find((i) => EDITABLE.has(stateOf(i))) ?? infos.data[0];
  if (!info) throw new Error("The app has no appInfo in App Store Connect.");
  const infoLocs = (await asc.get(`/v1/appInfos/${info.id}/appInfoLocalizations?limit=50`)).data;
  const verLocs = ver ? (await asc.get(`/v1/appStoreVersions/${ver.id}/appStoreVersionLocalizations?limit=50`)).data : [];

  for (const { lang, locale, listing: l } of listings) {
    log(`\n${lang} → ${locale}`);
    log("  App information (name, subtitle, privacy URL):");
    const infoLoc = infoLocs.find((x) => x.attributes.locale === locale);
    const infoChange = diff(log, "app information", infoLoc?.attributes, { name: l.name, subtitle: l.subtitle, privacyPolicyUrl: l.privacyUrl });
    if (!infoLoc) {
      act(`create the ${locale} app information`);
      if (apply) await asc.post("/v1/appInfoLocalizations", { data: { type: "appInfoLocalizations", attributes: { locale, ...infoChange }, relationships: { appInfo: { data: { type: "appInfos", id: info.id } } } } });
    } else if (Object.keys(infoChange).length) {
      act(`update the ${locale} app information: ${Object.keys(infoChange).join(", ")}`);
      if (apply) await asc.patch(`/v1/appInfoLocalizations/${infoLoc.id}`, { data: { type: "appInfoLocalizations", id: infoLoc.id, attributes: infoChange } });
    }

    log("  Version page:");
    let verLoc = verLocs.find((x) => x.attributes.locale === locale);
    const want = { description: l.description, keywords: l.keywords, promotionalText: l.promotionalText, supportUrl: l.supportUrl, marketingUrl: l.marketingUrl, whatsNew: l.whatsNew };
    const change = diff(log, "version page", verLoc?.attributes, want);
    // The first version has no "What's New": App Store Connect may refuse the field. Retry once without it.
    const write = async (fn, attributes) => {
      try {
        return await fn(attributes);
      } catch (e) {
        if (!("whatsNew" in attributes) || !/whatsNew/i.test(e.message)) throw e;
        log(`  ::warning title=What's New::App Store Connect refused whatsNew for ${locale} (a first version has none); sent the rest.`);
        const { whatsNew: _skip, ...rest } = attributes;
        return fn(rest);
      }
    };
    // Adding a language to the app information makes App Store Connect add its version page too: look again before creating one.
    if (!verLoc && apply && ver) verLoc = (await asc.get(`/v1/appStoreVersions/${ver.id}/appStoreVersionLocalizations?limit=50`)).data.find((x) => x.attributes.locale === locale);
    if (!verLoc) {
      act(`create the ${locale} version page`);
      if (apply) {
        verLoc = (
          await write((attributes) => asc.post("/v1/appStoreVersionLocalizations", { data: { type: "appStoreVersionLocalizations", attributes: { locale, ...attributes }, relationships: { appStoreVersion: { data: { type: "appStoreVersions", id: ver.id } } } } }), change)
        ).data;
      }
    } else if (apply && !verLocs.includes(verLoc)) {
      act(`fill in the ${locale} version page`);
      await write((attributes) => asc.patch(`/v1/appStoreVersionLocalizations/${verLoc.id}`, { data: { type: "appStoreVersionLocalizations", id: verLoc.id, attributes } }), want);
    } else if (Object.keys(change).length) {
      act(`update the ${locale} version page: ${Object.keys(change).join(", ")}`);
      if (apply) await write((attributes) => asc.patch(`/v1/appStoreVersionLocalizations/${verLoc.id}`, { data: { type: "appStoreVersionLocalizations", id: verLoc.id, attributes } }), change);
    }

    // Screenshots: each set is replaced (the old pictures deleted, the new ones uploaded in file order).
    const mine = shots?.[lang];
    if (!mine) continue;
    for (const set of mine) {
      log(`  Screenshots ${set.id} (${set.displayType}): ${set.files.length} files`);
      const sets = verLoc ? (await asc.get(`/v1/appStoreVersionLocalizations/${verLoc.id}/appScreenshotSets?limit=50`)).data : [];
      let ss = sets.find((s) => s.attributes.screenshotDisplayType === set.displayType);
      const old = ss ? (await asc.get(`/v1/appScreenshotSets/${ss.id}/appScreenshots?limit=50`)).data : [];
      act(`replace the ${locale} ${set.displayType} set: delete ${old.length}, upload ${set.files.length} (${set.files.map((f) => f.name).join(", ")})`);
      if (!apply) continue;
      if (!ss) ss = (await asc.post("/v1/appScreenshotSets", { data: { type: "appScreenshotSets", attributes: { screenshotDisplayType: set.displayType }, relationships: { appStoreVersionLocalization: { data: { type: "appStoreVersionLocalizations", id: verLoc.id } } } } })).data;
      for (const o of old) await asc.del(`/v1/appScreenshots/${o.id}`);
      for (const file of set.files) await uploadScreenshot(asc, fetchImpl, ss.id, file);
    }
  }
  return did;
}
