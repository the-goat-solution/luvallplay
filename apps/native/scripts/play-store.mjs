// The Google Play store listing, and (only when asked) the production release,
// through the Play Developer API with the owner's service account. The text
// comes from docs/store/listing-en-AU.md and listing-vi.md, the pictures from
// store:screenshots' android folders and the app's 512 px icon.
//
// Dry run unless `apply`: the edit is opened to read what Play holds, each
// field is compared, and the edit is deleted. With apply the edit is committed.
//
// Never done here, because the API has no way: the Content rating
// questionnaire, Target audience, Ads, App access (the review sign-in), the
// Child safety standards and Data safety forms. Those are the owner's, in
// Play Console → App content. Play refuses a production release until they
// are done, and the run says so in Play's own words.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PACKAGE, signAssertion } from "./play-upload.mjs";

export const PLAY_LIMITS = { title: 30, short: 80, full: 4000, notes: 500 };
export const PLAY_LISTINGS = {
  en: { file: "listing-en-AU.md", language: "en-AU", heads: { title: /^App name/, short: /^Short description/, full: /^Full description/, notes: /^Release notes/ } },
  vi: { file: "listing-vi.md", language: "vi", heads: { title: /^Tên ứng dụng/, short: /^Mô tả ngắn/, full: /^Mô tả đầy đủ/, notes: /^Ghi chú phát hành/ } },
};
/** Play's image types, the folder store:screenshots writes for each, and Play's most per type. */
export const PLAY_IMAGES = [
  { type: "phoneScreenshots", folder: "phone", max: 8 },
  { type: "sevenInchScreenshots", folder: "tablet-7", max: 8 },
  { type: "tenInchScreenshots", folder: "tablet-10", max: 8 },
];
export const CONTACT = { contactEmail: "hello@luvallplay.com", contactWebsite: "https://luvallplay.com" };
const len = (s) => [...s.normalize("NFC")].length;

/** One language's Play listing from its markdown. Throws when a block is missing. */
export function parsePlayListing(markdown, heads) {
  const all = new Map();
  for (const m of markdown.matchAll(/^## (.+)\n```[a-z]*\n([\s\S]*?)\n```/gm)) all.set(m[1], m[2]);
  const pick = (key) => {
    for (const [heading, text] of all) if (heads[key].test(heading)) return text;
    throw new Error(`no block under a heading matching ${heads[key]}`);
  };
  return { title: pick("title"), shortDescription: pick("short"), fullDescription: pick("full"), releaseNotes: pick("notes") };
}

export function validatePlayListing(l) {
  const problems = [];
  for (const [field, text, max] of [["title", l.title, PLAY_LIMITS.title], ["shortDescription", l.shortDescription, PLAY_LIMITS.short], ["fullDescription", l.fullDescription, PLAY_LIMITS.full], ["releaseNotes", l.releaseNotes, PLAY_LIMITS.notes]]) {
    if (!text || !len(text)) problems.push(`${field} is empty`);
    else if (len(text) > max) problems.push(`${field} is ${len(text)} characters (max ${max})`);
  }
  return problems;
}

/** The pictures of one language: { featureGraphic, icon, phoneScreenshots: [...], ... } as { name, data }. */
export function findPlayImages(dir, lang, iconPath) {
  const out = { problems: [] };
  const file = (p) => ({ name: path.basename(p), data: readFileSync(p) });
  try {
    out.icon = [file(iconPath)];
  } catch {
    out.problems.push(`no icon at ${iconPath}`);
  }
  try {
    out.featureGraphic = [file(path.join(dir, "android", lang, "feature-graphic.png"))];
  } catch {
    out.problems.push(`${lang}: no feature-graphic.png`);
  }
  for (const set of PLAY_IMAGES) {
    const folder = path.join(dir, "android", lang, set.folder);
    let names = [];
    try {
      names = readdirSync(folder).filter((n) => n.endsWith(".png")).sort();
    } catch {
      out.problems.push(`${lang}: no screenshots folder android/${lang}/${set.folder}`);
      continue;
    }
    if (set.type === "phoneScreenshots" && names.length < 2) out.problems.push(`${lang}: Play wants at least 2 phone screenshots (found ${names.length})`);
    out[set.type] = names.slice(0, set.max).map((n) => file(path.join(folder, n)));
  }
  return out;
}

/** A caller for the Publishing API: `call(what, path, init)`, and `upload(what, path, bytes)` for images. */
export async function playClient(account, fetchFn = fetch) {
  const tokenRes = await fetchFn(account.tokenUri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signAssertion(account) }),
  });
  if (!tokenRes.ok) throw new Error(`Getting a Google token failed (HTTP ${tokenRes.status})`);
  const { access_token } = await tokenRes.json();
  const answer = async (what, res) => {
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
  const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}`;
  const up = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PACKAGE}`;
  return {
    call: async (what, p, init = {}) => answer(what, await fetchFn(`${base}${p}`, { ...init, headers: { authorization: `Bearer ${access_token}`, ...(init.body ? { "content-type": "application/json" } : {}) } })),
    upload: async (what, p, bytes) => answer(what, await fetchFn(`${up}${p}?uploadType=media`, { method: "POST", headers: { authorization: `Bearer ${access_token}`, "content-type": "image/png" }, body: bytes })),
  };
}

/**
 * `listings`: [{ lang, language, listing }]; `images`: { [lang]: findPlayImages() } or null to leave pictures alone.
 * `release`: null, or { fraction } to put the newest internal build on production (fraction 1 = everyone).
 * Returns the lines of what changed (or would change).
 */
export async function syncPlay({ client, listings, images, release, apply, only, log = () => {} }) {
  // `only`: one part ("details", "listing" or "release") in an edit of its own, so one refused part can't hold back the others.
  const part = (name) => !only || only === name;
  const { call, upload } = client;
  const did = [];
  const act = (s) => {
    did.push(s);
    log(`  ${apply ? "DONE" : "WOULD"}: ${s}`);
  };
  const edit = await call("Opening an edit", "/edits", { method: "POST", body: "{}" });
  const e = `/edits/${edit.id}`;
  let changed = false;
  let draftBody = null;
  try {
    const details = await call("Reading the app details", `${e}/details`).catch(() => ({}));
    const wantDetails = Object.fromEntries(Object.entries(CONTACT).filter(([k, v]) => details[k] !== v));
    if (part("details") && Object.keys(wantDetails).length) {
      act(`set the contact details: ${Object.entries(wantDetails).map(([k, v]) => `${k} ${v}`).join(", ")}`);
      if (apply) await call("Setting the contact details", `${e}/details`, { method: "PATCH", body: JSON.stringify(wantDetails) });
      changed = true;
    }
    const have = (await call("Reading the listings", `${e}/listings`).catch(() => ({}))).listings ?? [];
    for (const { lang, language, listing: l } of part("listing") ? listings : []) {
      log(`\n${lang} → ${language}`);
      const now = have.find((x) => x.language === language);
      const want = { title: l.title, shortDescription: l.shortDescription, fullDescription: l.fullDescription };
      const differs = Object.entries(want).filter(([k, v]) => (now?.[k] ?? "") !== v).map(([k]) => k);
      for (const k of Object.keys(want)) log(`    ${k}: ${differs.includes(k) ? "change" : "unchanged"}`);
      if (differs.length) {
        act(`${now ? "update" : "create"} the ${language} listing: ${differs.join(", ")}`);
        if (apply) await call(`Writing the ${language} listing`, `${e}/listings/${language}`, { method: "PUT", body: JSON.stringify({ language, ...want }) });
        changed = true;
      }
      const mine = images?.[lang];
      if (!mine) continue;
      for (const type of ["icon", "featureGraphic", ...PLAY_IMAGES.map((s) => s.type)]) {
        const files = mine[type];
        if (!files?.length) continue;
        act(`replace the ${language} ${type}: ${files.length} file${files.length === 1 ? "" : "s"}`);
        changed = true;
        if (!apply) continue;
        await call(`Clearing the ${language} ${type}`, `${e}/listings/${language}/${type}`, { method: "DELETE" });
        for (const f of files) await upload(`Uploading ${f.name} (${language} ${type})`, `${e}/listings/${language}/${type}`, f.data);
      }
    }
    if (part("release") && release) {
      const tracks = (await call("Reading the tracks", `${e}/tracks`)).tracks ?? [];
      const codes = (tracks.find((t) => t.track === "internal")?.releases ?? []).flatMap((r) => (r.versionCodes ?? []).map(Number));
      const code = release.versionCode ? Number(release.versionCode) : Math.max(...codes);
      if (!Number.isFinite(code) || !codes.includes(code)) throw new Error(`Version code ${release.versionCode ?? "(newest)"} isn't on the internal track.`);
      const staged = release.fraction > 0 && release.fraction < 1;
      const releaseNotes = listings.map(({ language, listing }) => ({ language, text: listing.releaseNotes }));
      const body = (status) => ({ track: "production", releases: [{ name: release.name ?? "1.0.0", versionCodes: [String(code)], status, ...(status === "inProgress" ? { userFraction: release.fraction } : {}), releaseNotes }] });
      draftBody = body("draft");
      act(`put version code ${code} on production${staged ? ` for ${Math.round(release.fraction * 100)}% of people` : ""}`);
      changed = true;
      if (apply) {
        try {
          await call("Putting the build on production", `${e}/tracks/production`, { method: "PUT", body: JSON.stringify(body(staged ? "inProgress" : "completed")) });
        } catch (err) {
          // An app that has never been published only takes a draft release; the owner sends it for review in Play Console.
          if (!/draft/i.test(err.message)) throw err;
          await call("Putting the build on production as a draft", `${e}/tracks/production`, { method: "PUT", body: JSON.stringify(body("draft")) });
          act("Play only takes a draft release for an app that isn't published yet: it is on production as a draft, to send for review in Play Console (Publishing overview)");
        }
      }
    }
    if (apply && changed) {
      try {
        await call("Committing the edit", `${e}:commit`, { method: "POST", body: "{}" });
      } catch (err) {
        // Play says this only at the commit: an app it has never published takes a draft release, nothing else.
        if (!draftBody || !/draft app/i.test(err.message)) throw err;
        const again = await call("Opening an edit", "/edits", { method: "POST", body: "{}" });
        await call("Putting the build on production as a draft", `/edits/${again.id}/tracks/production`, { method: "PUT", body: JSON.stringify(draftBody) });
        await call("Committing the edit", `/edits/${again.id}:commit`, { method: "POST", body: "{}" });
        act("Play only takes a draft release for an app that isn't published yet: it is on production as a draft, to send for review in Play Console (Publishing overview)");
      }
    }
  } finally {
    if (!apply || !changed) await call("Closing the edit", e, { method: "DELETE" }).catch(() => {});
  }
  return did;
}
