// The submission half of the Store listing workflow (.github/scripts/
// asc-submit.mjs, apps/native/scripts/play-store.mjs, and the primary-language
// and existing-version rules of asc-store.mjs), against mocked stores: no
// network, no real key.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
// @ts-expect-error plain JS module
import { appId, appRecord, ascClient } from "../../../.github/scripts/asc.mjs";
// @ts-expect-error plain JS module
import { syncStore } from "../../../.github/scripts/asc-store.mjs";
// @ts-expect-error plain JS module
import { NOTES_MAX, ageRatingChange, pickBuild, prepareSubmission } from "../../../.github/scripts/asc-submit.mjs";
// @ts-expect-error plain JS module
import { blocks } from "../../../.github/scripts/store-listing.mjs";
// @ts-expect-error plain JS module
import { PLAY_LISTINGS, parsePlayListing, syncPlay, validatePlayListing } from "../scripts/play-store.mjs";

const DOCS = new URL("../../../docs/store/", import.meta.url).pathname;
const AGE = JSON.parse(readFileSync(`${DOCS}age-rating-apple.json`, "utf8"));
const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const ENV = { ASC_KEY_P8: privateKey.export({ type: "pkcs8", format: "pem" }).toString(), ASC_KEY_ID: "KEY123", ASC_ISSUER_ID: "issuer-1" };
type Call = { method: string; path: string; body?: any };

/** A fake App Store Connect holding what a brand-new app holds: English (Australia), a "1.0" version, nothing answered. */
function fakeAsc(world: any = {}) {
  const calls: Call[] = [];
  const w = {
    primaryLocale: "en-AU",
    versions: [{ id: "VER1", attributes: { versionString: "1.0", appStoreState: "PREPARE_FOR_SUBMISSION", releaseType: "AFTER_APPROVAL", copyright: null } }],
    infoLocs: [{ id: "IL0", attributes: { locale: "en-AU", name: "Luvallplay" } }],
    verLocs: [{ id: "VL0", attributes: { locale: "en-AU" } }],
    age: { advertising: null, gambling: null, userGeneratedContent: null, violenceRealistic: null, ageRatingOverrideV2: null, kidsAgeBand: null },
    review: { contactEmail: "a@b.c", contactPhone: "1", demoAccountRequired: true, demoAccountName: "u", demoAccountPassword: "p", notes: null },
    builds: [
      { id: "B581", attributes: { version: "581", processingState: "VALID", expired: false }, relationships: { preReleaseVersion: { data: { id: "P1" } } } },
      { id: "B5911", attributes: { version: "591.1", processingState: "VALID", expired: false }, relationships: { preReleaseVersion: { data: { id: "P1" } } } },
      { id: "B571", attributes: { version: "571", processingState: "VALID", expired: false }, relationships: { preReleaseVersion: { data: { id: "P1" } } } },
    ],
    shots: 3,
    ...world,
  };
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
  const fetchImpl = async (url: string, init: any = {}) => {
    const method = init.method ?? "GET";
    const path = url.replace("https://api.appstoreconnect.apple.com", "");
    calls.push({ method, path, body: init.body ? JSON.parse(init.body) : undefined });
    const is = (m: string, re: RegExp) => method === m && re.test(path);
    if (is("GET", /^\/v1\/apps\?/)) return json({ data: [{ id: "APP1", attributes: { bundleId: "com.luvallplay.app", primaryLocale: w.primaryLocale, contentRightsDeclaration: null } }] });
    if (is("GET", /^\/v1\/apps\/APP1\/appStoreVersions\?filter\[versionString\]=([^&]+)/)) {
      const want = decodeURIComponent(/versionString\]=([^&]+)/.exec(path)![1]);
      return json({ data: w.versions.filter((v: any) => v.attributes.versionString === want) });
    }
    if (is("GET", /^\/v1\/apps\/APP1\/appStoreVersions\?/)) return json({ data: w.versions });
    if (is("GET", /^\/v1\/appPriceSchedules\/[^/?]+\/manualPrices/)) return json({ data: w.priced ? [{ id: "PR1" }] : [] });
    if (is("GET", /appPricePoints/)) return json({ data: [{ id: "PP99", attributes: { customerPrice: "0.99" } }, { id: "PP0", attributes: { customerPrice: "0.0" } }] });
    if (is("GET", /appAvailabilityV2/)) return w.available ? json({ data: { id: "AV1" } }) : json({ errors: [] }, 404);
    if (is("GET", /^\/v1\/territories/)) return json({ data: [{ id: "USA" }, { id: "NZL" }, { id: "VNM" }] });
    if (is("GET", /^\/v1\/apps\/APP1\/appInfos/)) return json({ data: [{ id: "INFO1", attributes: { state: "PREPARE_FOR_SUBMISSION" }, relationships: { primaryCategory: { data: null }, secondaryCategory: { data: null } } }] });
    if (is("GET", /appInfoLocalizations/)) return json({ data: w.infoLocs });
    if (is("GET", /appStoreVersionLocalizations\/VL\w+\/appScreenshotSets/)) return json({ data: w.shots ? [{ id: "S1", attributes: { screenshotDisplayType: "APP_IPHONE_67" }, relationships: { appScreenshots: { data: Array.from({ length: w.shots }, (_, i) => ({ id: `SH${i}` })) } } }] : [] });
    if (is("GET", /appStoreVersions\/VER1\/appStoreVersionLocalizations/)) return json({ data: w.verLocs });
    if (is("GET", /ageRatingDeclaration$/)) return json({ data: { id: "AGE1", attributes: w.age } });
    if (is("GET", /appStoreReviewDetail$/)) return w.review ? json({ data: { id: "RD1", attributes: w.review } }) : json({ errors: [] }, 404);
    if (is("GET", /^\/v1\/builds\?/)) return json({ data: w.builds, included: [{ id: "P1", attributes: { version: "1.0.0" } }] });
    if (is("GET", /appStoreVersions\/VER1\/build/)) return json({ data: null });
    if (is("GET", /^\/v1\/reviewSubmissions\?/)) return json({ data: [] });
    if (is("GET", /reviewSubmissions\/RS1\/items/)) return json({ data: [] });
    if (method === "POST") return json({ data: { id: /reviewSubmissions$/.test(path) ? "RS1" : "NEW1", attributes: {} } }, 201);
    if (method === "PATCH") return json({ data: {} });
    throw new Error(`unexpected ${method} ${path}`);
  };
  return { asc: ascClient(ENV, fetchImpl), fetchImpl, calls, writes: () => calls.filter((c) => c.method !== "GET") };
}
const L = { name: "Luvallplay", subtitle: "Sub", promotionalText: "Promo", description: "Desc", keywords: "a,b", whatsNew: "New", supportUrl: "https://x/support", marketingUrl: "https://x", privacyUrl: "https://x/privacy" };
const TEXTS = { notes: "Notes for review.", copyright: "2026 The GOAT Solution" };

test("the listing goes to the app's own English (en-AU), and the app's first version is renamed, never doubled", async () => {
  const f = fakeAsc();
  const did = await syncStore({ asc: f.asc, fetchImpl: f.fetchImpl, bundleId: "com.luvallplay.app", version: "1.0.0", listings: [{ lang: "en", locale: "en-US", listing: L }], shots: null, apply: true });
  assert.ok(did.includes("rename App Store version 1.0 to 1.0.0"));
  const w = f.writes();
  assert.ok(!w.some((c) => c.method === "POST" && /appStoreVersions$/.test(c.path)), "no second version");
  assert.ok(!w.some((c) => c.method === "POST"), "the en-AU pages exist, so nothing is created (no en-US locale)");
  assert.deepEqual(w.find((c) => /appStoreVersions\/VER1$/.test(c.path))?.body.data.attributes, { versionString: "1.0.0" });
  assert.ok(w.some((c) => c.method === "PATCH" && /appInfoLocalizations\/IL0/.test(c.path)));
  assert.ok(w.some((c) => c.method === "PATCH" && /appStoreVersionLocalizations\/VL0/.test(c.path)));
});

test("the age rating: every question App Store Connect has is answered; one the file doesn't cover stops the run", () => {
  assert.deepEqual(ageRatingChange({ advertising: null, userGeneratedContent: true, kidsAgeBand: null, ageRatingOverrideV2: "NONE" }, AGE), { advertising: false, ageRatingOverrideV2: "EIGHTEEN_PLUS" });
  assert.throws(() => ageRatingChange({ someNewQuestion: null }, AGE), /someNewQuestion/);
  assert.equal(AGE.answers.userGeneratedContent, true, "Community is user-generated content");
  assert.equal(AGE.answers.ageRatingOverrideV2, "EIGHTEEN_PLUS", "adults only");
  assert.equal(AGE.answers.ageAssurance, false, "the 18+ step is a declaration, never called a check");
});

test("the build for review is the newest processed whole-number build of the version: never a test-crash build", () => {
  const f = fakeAsc();
  const pre = new Map([["P1", "1.0.0"]]);
  const b = (version: string, extra = {}) => ({ id: version, attributes: { version, processingState: "VALID", expired: false, ...extra }, relationships: { preReleaseVersion: { data: { id: "P1" } } } });
  assert.equal(pickBuild([b("571"), b("591.1"), b("581")], pre, "1.0.0").id, "581");
  assert.equal(pickBuild([b("601", { expired: true }), b("611", { processingState: "PROCESSING" }), b("581")], pre, "1.0.0").id, "581");
  assert.equal(pickBuild([b("581")], pre, "1.1.0"), null);
  assert.equal(pickBuild([b("581"), b("571")], pre, "1.0.0", "571").id, "571");
  assert.equal(pickBuild([b("581")], pre, "1.0.0", "999"), null);
  void f;
});

test("prepare, dry run: only reads, and names each change", async () => {
  const f = fakeAsc({ versions: [{ id: "VER1", attributes: { versionString: "1.0.0", appStoreState: "PREPARE_FOR_SUBMISSION", releaseType: "AFTER_APPROVAL" } }] });
  const did = await prepareSubmission({ asc: f.asc, bundleId: "com.luvallplay.app", version: "1.0.0", texts: TEXTS, ageFile: AGE, apply: false, submit: false });
  assert.deepEqual(f.writes(), []);
  assert.match(did.join("\n"), /content rights/);
  assert.match(did.join("\n"), /primaryCategory SPORTS, secondaryCategory SOCIAL_NETWORKING/);
  assert.match(did.join("\n"), /userGeneratedContent true/);
  assert.match(did.join("\n"), /releaseType MANUAL/);
  assert.match(did.join("\n"), /App Review notes/);
  assert.match(did.join("\n"), /attach build 581/);
});

test("prepare, dry run before the first apply: the app's own 1.0 version stands in for ours", async () => {
  const f = fakeAsc();
  const did = await prepareSubmission({ asc: f.asc, bundleId: "com.luvallplay.app", version: "1.0.0", texts: TEXTS, ageFile: AGE, apply: false, submit: false });
  assert.deepEqual(f.writes(), []);
  assert.match(did.join("\n"), /attach build 581/);
});

test("prepare, dry run of a new version while the last one is on sale: says what it can't compare yet, and doesn't fail", async () => {
  const f = fakeAsc({ versions: [{ id: "VER1", attributes: { versionString: "1.0.0", appStoreState: "READY_FOR_DISTRIBUTION" } }] });
  const said: string[] = [];
  const did = await prepareSubmission({ asc: f.asc, bundleId: "com.luvallplay.app", version: "2.0.0", texts: TEXTS, ageFile: AGE, apply: false, submit: false, log: (l: string) => said.push(l) });
  assert.deepEqual(f.writes(), []);
  assert.match(did.join("\n"), /content rights/, "what belongs to the app is still compared");
  assert.match(said.join("\n"), /Version 2\.0\.0 isn't in App Store Connect yet/);
  await assert.rejects(prepareSubmission({ asc: f.asc, bundleId: "com.luvallplay.app", version: "2.0.0", texts: TEXTS, ageFile: AGE, apply: true, submit: false }), /isn't in App Store Connect yet: run the listing with apply first/);
});

test("prepare, apply: writes each, leaves the reviewer's contact and sign-in alone, and does not submit unless asked", async () => {
  const f = fakeAsc({ versions: [{ id: "VER1", attributes: { versionString: "1.0.0", appStoreState: "PREPARE_FOR_SUBMISSION" } }] });
  await prepareSubmission({ asc: f.asc, bundleId: "com.luvallplay.app", version: "1.0.0", texts: TEXTS, ageFile: AGE, apply: true, submit: false });
  const w = f.writes();
  assert.deepEqual(w.find((c) => /appStoreReviewDetails\/RD1/.test(c.path))?.body.data.attributes, { notes: TEXTS.notes });
  assert.deepEqual(w.find((c) => /relationships\/build/.test(c.path))?.body, { data: { type: "builds", id: "B581" } });
  assert.deepEqual(w.find((c) => /appInfos\/INFO1$/.test(c.path))?.body.data.relationships.primaryCategory, { data: { type: "appCategories", id: "SPORTS" } });
  assert.equal(w.find((c) => /ageRatingDeclarations\/AGE1/.test(c.path))?.body.data.attributes.userGeneratedContent, true);
  assert.ok(!w.some((c) => /reviewSubmission/.test(c.path)));
});

test("release after approval, when asked for: the version goes out by itself once Apple approves it; MANUAL otherwise", async () => {
  const f = fakeAsc({ versions: [{ id: "VER1", attributes: { versionString: "1.0.0", appStoreState: "PREPARE_FOR_SUBMISSION", releaseType: "MANUAL" } }] });
  await prepareSubmission({ asc: f.asc, bundleId: "com.luvallplay.app", version: "1.0.0", texts: TEXTS, ageFile: AGE, apply: true, submit: false, releaseType: "AFTER_APPROVAL" });
  assert.equal(f.writes().find((c) => /appStoreVersions\/VER1$/.test(c.path))?.body.data.attributes.releaseType, "AFTER_APPROVAL");
  await assert.rejects(prepareSubmission({ asc: f.asc, bundleId: "com.luvallplay.app", version: "1.0.0", texts: TEXTS, ageFile: AGE, apply: false, submit: false, releaseType: "SOMEDAY" }), /MANUAL or AFTER_APPROVAL/);
});

test("submit: creates the submission, adds the version, and sends it; refused without apply", async () => {
  const f = fakeAsc({ versions: [{ id: "VER1", attributes: { versionString: "1.0.0", appStoreState: "PREPARE_FOR_SUBMISSION" } }], verLocs: [{ id: "VL0", attributes: { locale: "en-AU", description: "Desc" } }] });
  const did = await prepareSubmission({ asc: f.asc, bundleId: "com.luvallplay.app", version: "1.0.0", texts: TEXTS, ageFile: AGE, apply: true, submit: true });
  const w = f.writes().filter((c) => /reviewSubmission/.test(c.path));
  assert.deepEqual(w.map((c) => `${c.method} ${c.path}`), ["POST /v1/reviewSubmissions", "POST /v1/reviewSubmissionItems", "PATCH /v1/reviewSubmissions/RS1"]);
  assert.deepEqual(w[0].body.data.attributes, { platform: "IOS" });
  assert.equal(w[1].body.data.relationships.appStoreVersion.data.id, "VER1");
  assert.deepEqual(w[2].body.data.attributes, { submitted: true });
  assert.match(did.at(-1), /send version 1.0.0 \(build 581\) for App Review/);
  await assert.rejects(prepareSubmission({ asc: f.asc, bundleId: "com.luvallplay.app", version: "1.0.0", texts: TEXTS, ageFile: AGE, apply: false, submit: true }), /needs apply/);
});

test("submit stops, with the reasons, when a page has no screenshots or description, or the sign-in is missing", async () => {
  const f = fakeAsc({ versions: [{ id: "VER1", attributes: { versionString: "1.0.0", appStoreState: "PREPARE_FOR_SUBMISSION" } }], shots: 0, review: { contactEmail: "a@b.c", contactPhone: "1", demoAccountRequired: true, demoAccountName: null } });
  await assert.rejects(prepareSubmission({ asc: f.asc, bundleId: "com.luvallplay.app", version: "1.0.0", texts: TEXTS, ageFile: AGE, apply: true, submit: true }), /sign-in isn't filled in; en-AU has no description; en-AU has no screenshots/);
  assert.ok(!f.writes().some((c) => /reviewSubmission/.test(c.path)));
});

test("the real App Review notes and copyright are there and fit", () => {
  const b = blocks(readFileSync(`${DOCS}app-store-en.md`, "utf8"));
  const notes = [...b].find(([h]: [string]) => /^App Review notes/.test(h))?.[1] ?? "";
  assert.ok([...notes].length > 500 && [...notes].length <= NOTES_MAX, `notes are ${[...notes].length} characters`);
  assert.match(notes, /Three Wolves Badminton Club/, "the notes describe the club the reviewer really sees");
  assert.doesNotMatch(notes, /made up|demo players|17\+/);
  assert.match(notes, /microphone/);
  assert.match([...b].find(([h]: [string]) => /^Copyright/.test(h))?.[1] ?? "", /^\d{4} The GOAT Solution$/);
});

// ---- Google Play ----------------------------------------------------------------------

function fakePlay(world: any = {}) {
  const calls: Call[] = [];
  const w = { details: { defaultLanguage: "en-AU" }, listings: [{ language: "en-AU", title: "Luvallplay" }], internal: [{ versionCodes: ["841"], status: "completed" }, { versionCodes: ["931"], status: "draft" }], draftApp: false, ...world };
  const call = async (_what: string, path: string, init: any = {}) => {
    const method = init.method ?? "GET";
    calls.push({ method, path, body: init.body && init.body !== "{}" ? JSON.parse(init.body) : undefined });
    if (method === "POST" && path === "/edits") return { id: "E1" };
    if (method === "GET" && path.endsWith("/details")) return w.details;
    if (method === "GET" && path.endsWith("/listings")) return { listings: w.listings };
    if (method === "GET" && path.endsWith("/tracks")) return { tracks: [{ track: "internal", releases: w.internal }, { track: "production" }] };
    if (method === "PUT" && path.endsWith("/tracks/production") && w.draftApp && JSON.parse(init.body).releases[0].status !== "draft") throw new Error("Putting the build on production failed (HTTP 400): Only releases with status draft may be created on draft app.");
    return {};
  };
  const upload = async (_what: string, path: string) => {
    calls.push({ method: "UPLOAD", path });
    return {};
  };
  return { client: { call, upload }, calls };
}
const PL = { title: "Luvallplay", shortDescription: "Short", fullDescription: "Full", releaseNotes: "Notes" };
const PLS = [{ lang: "en", language: "en-AU", listing: PL }, { lang: "vi", language: "vi", listing: PL }];

test("the real Play listing files parse and meet Play's limits", () => {
  for (const def of Object.values(PLAY_LISTINGS) as any[]) {
    const l = parsePlayListing(readFileSync(`${DOCS}${def.file}`, "utf8"), def.heads);
    assert.deepEqual(validatePlayListing(l), [], def.file);
    assert.equal(l.title, "Luvallplay");
  }
  assert.match(validatePlayListing({ ...PL, shortDescription: "x".repeat(81) }).join(), /shortDescription is 81 characters \(max 80\)/);
});

test("Play dry run: reads through an edit, deletes it, commits nothing", async () => {
  const f = fakePlay();
  const did = await syncPlay({ client: f.client, listings: PLS, images: null, release: null, apply: false });
  assert.match(did.join("\n"), /set the contact details: contactEmail hello@luvallplay.com/);
  assert.match(did.join("\n"), /update the en-AU listing: shortDescription, fullDescription/);
  assert.match(did.join("\n"), /create the vi listing/);
  assert.deepEqual(f.calls.filter((c) => !["GET"].includes(c.method)).map((c) => `${c.method} ${c.path}`), ["POST /edits", "DELETE /edits/E1"]);
});

test("Play apply: text, pictures replaced in order, then one commit", async () => {
  const f = fakePlay();
  const png = { name: "01.png", data: Buffer.from("x") };
  await syncPlay({ client: f.client, listings: PLS, images: { en: { icon: [png], featureGraphic: [png], phoneScreenshots: [png, { ...png, name: "02.png" }] } }, release: null, apply: true });
  const seq = f.calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path}`);
  assert.ok(seq.includes("PUT /edits/E1/listings/vi"));
  const i = seq.indexOf("DELETE /edits/E1/listings/en-AU/phoneScreenshots");
  assert.deepEqual(seq.slice(i, i + 3), ["DELETE /edits/E1/listings/en-AU/phoneScreenshots", "UPLOAD /edits/E1/listings/en-AU/phoneScreenshots", "UPLOAD /edits/E1/listings/en-AU/phoneScreenshots"]);
  assert.equal(seq.at(-1), "POST /edits/E1:commit");
  assert.equal(seq.filter((s) => /commit/.test(s)).length, 1);
});

test("Play release: the newest internal build goes to production, staged; an unpublished app gets a draft and says so", async () => {
  const f = fakePlay();
  const did = await syncPlay({ client: f.client, listings: PLS, images: null, release: { fraction: 0.2, name: "1.0.0" }, apply: true });
  const put = f.calls.find((c) => c.method === "PUT" && c.path.endsWith("/tracks/production"))!;
  assert.deepEqual(put.body.releases[0].versionCodes, ["931"]);
  assert.equal(put.body.releases[0].status, "inProgress");
  assert.equal(put.body.releases[0].userFraction, 0.2);
  assert.deepEqual(put.body.releases[0].releaseNotes.map((n: any) => n.language), ["en-AU", "vi"]);
  assert.match(did.join("\n"), /version code 931 on production for 20%/);

  const d = fakePlay({ draftApp: true });
  const didDraft = await syncPlay({ client: d.client, listings: PLS, images: null, release: { fraction: 1 }, apply: true });
  assert.equal(d.calls.filter((c) => c.method === "PUT" && c.path.endsWith("/tracks/production")).at(-1)!.body.releases[0].status, "draft");
  assert.match(didDraft.at(-1), /as a draft, to send for review in Play Console/);
  await assert.rejects(syncPlay({ client: fakePlay().client, listings: PLS, images: null, release: { fraction: 1, versionCode: "777" }, apply: true }), /777 isn't on the internal track/);
});

test("a refusal shows Apple's own reasons, the associated ones too", async () => {
  const body = { errors: [{ detail: "This resource cannot be reviewed, please check associated errors to see why.", meta: { associatedErrors: { "/v1/appStoreVersions/VER1": [{ detail: "App Privacy answers are missing." }, { code: "STATE_ERROR.NO_PRICE" }] } } }] };
  const asc = ascClient(ENV, async () => new Response(JSON.stringify(body), { status: 409 }));
  await assert.rejects(asc.post("/v1/reviewSubmissionItems", {}), /cannot be reviewed.* \| App Privacy answers are missing\. \[no code at \/v1\/appStoreVersions\/VER1\] \|  \[STATE_ERROR\.NO_PRICE at/);
});

test("price and availability: a new app is made free and available everywhere; one already set is left alone", async () => {
  const f = fakeAsc({ versions: [{ id: "VER1", attributes: { versionString: "1.0.0", appStoreState: "PREPARE_FOR_SUBMISSION" } }] });
  await prepareSubmission({ asc: f.asc, bundleId: "com.luvallplay.app", version: "1.0.0", texts: TEXTS, ageFile: AGE, apply: true, submit: false });
  const price = f.writes().find((c) => c.path === "/v1/appPriceSchedules")!;
  assert.equal(price.body.included[0].relationships.appPricePoint.data.id, "PP0", "the free price point");
  assert.equal(price.body.data.relationships.baseTerritory.data.id, "USA");
  const avail = f.writes().find((c) => c.path === "/v2/appAvailabilities")!;
  assert.equal(avail.body.data.attributes.availableInNewTerritories, true);
  assert.deepEqual(avail.body.included.map((i: any) => i.relationships.territory.data.id), ["USA", "NZL", "VNM"]);
  assert.ok(avail.body.included.every((i: any) => i.attributes.available === true));

  const set = fakeAsc({ priced: true, available: true, versions: [{ id: "VER1", attributes: { versionString: "1.0.0", appStoreState: "PREPARE_FOR_SUBMISSION" } }] });
  await prepareSubmission({ asc: set.asc, bundleId: "com.luvallplay.app", version: "1.0.0", texts: TEXTS, ageFile: AGE, apply: true, submit: false });
  assert.ok(!set.writes().some((c) => /appPriceSchedules|appAvailabilities/.test(c.path)));
});

test("Play, one part at a time: a details-only edit touches no listing and no track", async () => {
  const f = fakePlay();
  await syncPlay({ client: f.client, listings: PLS, images: null, release: { fraction: 0.2 }, apply: true, only: "details" });
  const seq = f.calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path}`);
  assert.deepEqual(seq, ["POST /edits", "PATCH /edits/E1/details", "POST /edits/E1:commit"]);
});

test("Play release: when Play refuses a staged rollout only at the commit (a draft app), the release is redone as a draft in a new edit", async () => {
  const calls: string[] = [];
  let edits = 0;
  const call = async (_w: string, path: string, init: any = {}) => {
    const method = init.method ?? "GET";
    calls.push(`${method} ${path}${init.body && /tracks\/production/.test(path) ? ` ${JSON.parse(init.body).releases[0].status}` : ""}`);
    if (method === "POST" && path === "/edits") return { id: `E${++edits}` };
    if (path.endsWith("/tracks") && method === "GET") return { tracks: [{ track: "internal", releases: [{ versionCodes: ["972"] }] }] };
    if (path === "/edits/E1:commit") throw new Error("Committing the edit failed (HTTP 400): Staged rollout is not permitted on draft app.");
    return {};
  };
  const did = await syncPlay({ client: { call, upload: async () => ({}) }, listings: PLS, images: null, release: { fraction: 0.2 }, apply: true, only: "release" });
  assert.deepEqual(calls.filter((c) => !c.startsWith("GET")), ["POST /edits", "PUT /edits/E1/tracks/production inProgress", "POST /edits/E1:commit", "POST /edits", "PUT /edits/E2/tracks/production draft", "POST /edits/E2:commit"]);
  assert.match(did.at(-1), /as a draft, to send for review in Play Console/);
});

test("the app is the one with exactly this bundle id: Apple's filter also returns com.luvallplay.app.preview", async () => {
  const preview = { id: "PREVIEW", attributes: { bundleId: "com.luvallplay.app.preview", name: "Luvallplay Preview" } };
  const store = { id: "STORE", attributes: { bundleId: "com.luvallplay.app", name: "Luvallplay" } };
  const asc = { get: async () => ({ data: [preview, store] }) };
  assert.equal((await appRecord(asc, "com.luvallplay.app")).id, "STORE");
  assert.equal(await appId(asc, "com.luvallplay.app.preview"), "PREVIEW");
  await assert.rejects(appRecord({ get: async () => ({ data: [preview] }) }, "com.luvallplay.app"), /No app with bundle id com\.luvallplay\.app\./);
});

// An Apple release while Google is still reviewing the last one: writing Play's text or pictures then would
// restart that review, so the workflow can leave Play alone.
test("Play off: the run leaves Google Play alone, and refuses to release there", () => {
  const script = new URL("../../../.github/scripts/asc-store-listing.mjs", import.meta.url).pathname;
  // No keys and no screenshots: nothing here reaches either store.
  const run = (env: Record<string, string>) => spawnSync(process.execPath, [script], { encoding: "utf8", env: { PATH: process.env.PATH ?? "", SCREENSHOTS: "false", ...env } });
  const on = run({});
  assert.equal(on.status, 0, on.stdout + on.stderr);
  assert.match(on.stdout, /Google Play: nothing compared/);
  const off = run({ PLAY: "false" });
  assert.equal(off.status, 0, off.stdout + off.stderr);
  assert.match(off.stdout, /Google Play: left alone/);
  assert.doesNotMatch(off.stdout, /nothing compared \(|against Google Play|Applying to Google Play/);
  const both = run({ PLAY: "false", PLAY_RELEASE: "full", APPLY: "true" });
  assert.notEqual(both.status, 0);
  assert.match(both.stdout + both.stderr, /Play is off, so there can be no Play release/);
  const workflow = readFileSync(new URL("../../../.github/workflows/store-listing.yml", import.meta.url), "utf8");
  assert.match(workflow, /\n      play:\n(        .*\n)*?        default: true\n/);
  assert.match(workflow, /\n          PLAY: \$\{\{ inputs\.play \}\}\n/);
});
