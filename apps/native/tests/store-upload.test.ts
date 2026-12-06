// The Store listing workflow's code (.github/scripts/store-listing.mjs,
// asc-store.mjs): the markdown parser on fixtures and on the real docs, the
// limits, the screenshot finder, and the App Store Connect requests against a
// mocked fetch (no network, no real key).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
// @ts-expect-error plain JS module
import { ascClient } from "../../../.github/scripts/asc.mjs";
// @ts-expect-error plain JS module
import { ASC_LIMITS, LISTINGS, loadListings, parseListing, validateListing } from "../../../.github/scripts/store-listing.mjs";
// @ts-expect-error plain JS module
import { IPAD_DISPLAY_TYPE, IPHONE_DISPLAY_TYPE, findScreenshots, pngSize, syncStore, uploadScreenshot } from "../../../.github/scripts/asc-store.mjs";

const DOCS = new URL("../../../docs/store", import.meta.url).pathname;

const FIXTURE = `# Title

## Name (max 30)
\`\`\`
Fixture App
\`\`\`

## Subtitle (max 30)
\`\`\`
A subtitle
\`\`\`

## Promotional text (max 170)
\`\`\`
Promo line.
\`\`\`

## Description (max 4000)
\`\`\`
First paragraph.

• a bullet
Second paragraph.
\`\`\`

## Keywords (max 100 bytes, comma-separated, no spaces after commas)
\`\`\`
one,two,three
\`\`\`

## What's new in this version (max 4000)
\`\`\`
Welcome.
\`\`\`

## URLs
\`\`\`
Support URL:   https://example.com/en/support
Marketing URL: https://example.com
Privacy URL:   https://example.com/en/privacy
\`\`\`

## Copyright
\`\`\`
2026 Someone
\`\`\`
`;

test("the parser reads each field from its fenced block, keeps line breaks, and reads the URL block", () => {
  const l = parseListing(FIXTURE, LISTINGS.en.heads);
  assert.equal(l.name, "Fixture App");
  assert.equal(l.subtitle, "A subtitle");
  assert.equal(l.promotionalText, "Promo line.");
  assert.equal(l.description, "First paragraph.\n\n• a bullet\nSecond paragraph.");
  assert.equal(l.keywords, "one,two,three");
  assert.equal(l.whatsNew, "Welcome.");
  assert.deepEqual([l.supportUrl, l.marketingUrl, l.privacyUrl], ["https://example.com/en/support", "https://example.com", "https://example.com/en/privacy"]);
  assert.deepEqual(validateListing(l), []);
});

test("the parser names a missing field or URL block instead of guessing", () => {
  assert.throws(() => parseListing(FIXTURE.replace("## Subtitle", "## Something else"), LISTINGS.en.heads), /Subtitle/);
  assert.throws(() => parseListing(FIXTURE.replace("Marketing URL:", "Site:"), LISTINGS.en.heads), /URL block/);
});

test("validation reports every limit: characters, UTF-8 bytes for keywords, spaces, empty fields, non-https URLs", () => {
  const good = parseListing(FIXTURE, LISTINGS.en.heads);
  const problems = validateListing({
    ...good,
    name: "x".repeat(ASC_LIMITS.name + 1),
    subtitle: "",
    promotionalText: "p".repeat(ASC_LIMITS.promo + 1),
    keywords: "ế".repeat(40), // 40 characters, 120 bytes
    supportUrl: "http://example.com",
  });
  assert.deepEqual(problems.map((p: string) => p.split(" ")[0]), ["name", "subtitle", "promotionalText", "keywords", "supportUrl"]);
  assert.match(problems[0], /31 characters \(max 30\)/);
  assert.match(problems[3], /120 bytes \(max 100\)/);
  assert.match(validateListing({ ...good, keywords: "a, b" })[0], /no spaces/);
  // Vietnamese letters with marks count one character.
  assert.deepEqual(validateListing({ ...good, name: "Ếếếếếếếếếếếếếếếếếếếếếếếếếếếếếế".normalize("NFD") }), []);
});

test("the real docs/store files parse, meet every limit, and go to en-US and vi", () => {
  const all = loadListings(DOCS);
  assert.deepEqual(Object.keys(all), ["en", "vi"]);
  for (const [lang, v] of Object.entries(all) as [string, { locale: string; problems: string[]; listing: { name: string; supportUrl: string } }][]) {
    assert.deepEqual(v.problems, [], lang);
    assert.equal(v.listing.name, lang === "en" ? "Luvallplay: Club Sport" : "Luvallplay");
    assert.ok(v.listing.supportUrl.includes(`/${lang}/support`));
  }
  assert.equal(all.en.locale, "en-US", "app-store-en.md says English (U.S.) is the primary language");
  assert.equal(all.vi.locale, "vi");
});

// ---- screenshots ------------------------------------------------------------------------

function png(w: number, h: number, extra = 0) {
  const b = Buffer.alloc(33 + extra);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
}
function shotsDir(sizes: Record<string, [number, number]> = { "iphone-6.9": [1320, 2868], "ipad-13": [2064, 2752] }, langs = ["en", "vi"]) {
  const dir = mkdtempSync(path.join(tmpdir(), "shots-"));
  for (const lang of langs)
    for (const [id, [w, h]] of Object.entries(sizes)) {
      mkdirSync(path.join(dir, "ios", lang, id), { recursive: true });
      for (const n of ["02-arena", "01-home"]) writeFileSync(path.join(dir, "ios", lang, id, `${n}.png`), png(w, h, n.length));
    }
  return dir;
}

test("pngSize reads the header and refuses other files", () => {
  assert.deepEqual(pngSize(png(1320, 2868)), { w: 1320, h: 2868 });
  assert.equal(pngSize(Buffer.from("not a png at all, not a png at all")), null);
});

test("the screenshot finder orders by file name, maps folders to display types and checks sizes", () => {
  const dir = shotsDir();
  const { sets, problems } = findScreenshots(dir, "en");
  assert.deepEqual(problems, []);
  assert.deepEqual(sets.map((s: { id: string; displayType: string }) => [s.id, s.displayType]), [["iphone-6.9", IPHONE_DISPLAY_TYPE], ["ipad-13", IPAD_DISPLAY_TYPE]]);
  assert.deepEqual(sets[0].files.map((f: { name: string }) => f.name), ["01-home.png", "02-arena.png"]);
  assert.equal(findScreenshots(dir, "en", { iphoneType: "APP_IPHONE_69" }).sets[0].displayType, "APP_IPHONE_69");
  assert.equal(IPHONE_DISPLAY_TYPE, "APP_IPHONE_67");
  assert.equal(IPAD_DISPLAY_TYPE, "APP_IPAD_PRO_3GEN_129");
  const wrong = findScreenshots(shotsDir({ "iphone-6.9": [1290, 2796] }), "en");
  assert.match(wrong.problems.join("\n"), /1290×2796 \(expected 1320×2868\)/);
  assert.match(wrong.problems.join("\n"), /no screenshots folder ios\/en\/ipad-13/);
});

// ---- a mocked App Store Connect ---------------------------------------------------------

type Call = { method: string; url: string; body?: any; headers: Record<string, string> };
const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const P8 = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const ENV = { ASC_KEY_P8: P8, ASC_KEY_ID: "KEY123", ASC_ISSUER_ID: "issuer-1" };

/** A stateless fake of the endpoints the sync uses. `world` says what App Store Connect already holds. */
function fake(world: { version?: any; infoLocs?: any[]; verLocs?: any[]; sets?: any[]; shotsInSet?: any[]; refuseWhatsNew?: boolean } = {}) {
  const calls: Call[] = [];
  let n = 0;
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
  const fetchImpl = async (url: string, init: any = {}) => {
    const method = init.method ?? "GET";
    const headers = init.headers ?? {};
    const isBinary = Buffer.isBuffer(init.body) || init.body instanceof Uint8Array;
    const body = init.body && !isBinary ? JSON.parse(init.body) : init.body;
    calls.push({ method, url, body, headers });
    if (!url.startsWith("https://api.appstoreconnect.apple.com")) return new Response(null, { status: 200 }); // an upload operation's own URL
    const p = url.replace("https://api.appstoreconnect.apple.com", "");
    const is = (m: string, re: RegExp) => method === m && re.test(p);
    if (is("GET", /^\/v1\/apps\?/)) return json({ data: [{ id: "APP1", attributes: { bundleId: "com.luvallplay.app" } }] });
    if (is("GET", /^\/v1\/apps\/APP1\/appStoreVersions\?/)) return json({ data: world.version ? [world.version] : [] });
    if (is("POST", /^\/v1\/appStoreVersions$/)) return json({ data: { id: "VER1", attributes: body.data.attributes } }, 201);
    if (is("GET", /^\/v1\/apps\/APP1\/appInfos/)) return json({ data: [{ id: "INFO1", attributes: { appStoreState: "PREPARE_FOR_SUBMISSION" } }] });
    if (is("GET", /^\/v1\/appInfos\/INFO1\/appInfoLocalizations/)) return json({ data: world.infoLocs ?? [] });
    if (is("GET", /appStoreVersions\/VER1\/appStoreVersionLocalizations/)) return json({ data: world.verLocs ?? [] });
    if (is("POST", /^\/v1\/appInfoLocalizations$/)) return json({ data: { id: `IL${++n}` } }, 201);
    if (is("PATCH", /^\/v1\/appInfoLocalizations\//)) return json({ data: {} });
    if ((is("POST", /^\/v1\/appStoreVersionLocalizations$/) || is("PATCH", /^\/v1\/appStoreVersionLocalizations\//)) && world.refuseWhatsNew && "whatsNew" in body.data.attributes)
      return new Response(JSON.stringify({ errors: [{ detail: "The attribute 'whatsNew' cannot be edited at this time." }] }), { status: 409 });
    if (is("POST", /^\/v1\/appStoreVersionLocalizations$/)) return json({ data: { id: `VL${++n}`, attributes: body.data.attributes } }, 201);
    if (is("PATCH", /^\/v1\/appStoreVersionLocalizations\//)) return json({ data: {} });
    if (is("GET", /\/appScreenshotSets\?/)) return json({ data: world.sets ?? [] });
    if (is("GET", /\/appScreenshotSets\/SET1\/appScreenshots/)) return json({ data: world.shotsInSet ?? [] });
    if (is("POST", /^\/v1\/appScreenshotSets$/)) return json({ data: { id: `SET${++n}` } }, 201);
    if (is("DELETE", /^\/v1\/appScreenshots\//)) return new Response(null, { status: 204 });
    if (is("POST", /^\/v1\/appScreenshots$/)) {
      const size = body.data.attributes.fileSize;
      const half = Math.floor(size / 2);
      const op = (offset: number, length: number) => ({ method: "PUT", url: `https://upload.example/${n}/${offset}`, offset, length, requestHeaders: [{ name: "Content-Type", value: "image/png" }, { name: "X-Part", value: String(offset) }] });
      return json({ data: { id: `SH${++n}`, attributes: { uploadOperations: [op(0, half), op(half, size - half)] } } }, 201);
    }
    if (is("PATCH", /^\/v1\/appScreenshots\//)) return json({ data: {} });
    throw new Error(`unexpected ${method} ${p}`);
  };
  return { fetchImpl, calls };
}

const listing = (lang: string) => {
  const d = LISTINGS[lang];
  return { lang, locale: d.locale, listing: { name: "Luvallplay", subtitle: "Sub", promotionalText: "Promo", description: "Desc\nline two", keywords: "a,b", whatsNew: "New", supportUrl: "https://x/support", marketingUrl: "https://x", privacyUrl: "https://x/privacy" } };
};
const writes = (calls: Call[]) => calls.filter((c) => c.method !== "GET" && c.url.startsWith("https://api.appstoreconnect.apple.com"));

test("dry run: only GET requests, and it says field by field what would change", async () => {
  const { fetchImpl, calls } = fake({ version: { id: "VER1", attributes: { appStoreState: "PREPARE_FOR_SUBMISSION" } }, verLocs: [{ id: "VL0", attributes: { locale: "en-US", description: "Desc\nline two", keywords: "old", promotionalText: "Promo", supportUrl: "https://x/support", marketingUrl: "https://x", whatsNew: "New" } }] });
  const asc = ascClient(ENV, fetchImpl);
  const log: string[] = [];
  const did = await syncStore({ asc, fetchImpl, bundleId: "com.luvallplay.app", version: "1.0.0", listings: [listing("en")], shots: null, apply: false, log: (l: string) => log.push(l) });
  assert.deepEqual(writes(calls), []);
  const text = log.join("\n");
  assert.match(text, /keywords: change → a,b/);
  assert.match(text, /description: unchanged/);
  assert.match(text, /name: set → Luvallplay/);
  assert.deepEqual(did, ["create the en-US app information", "update the en-US version page: keywords"]);
  assert.ok(!text.includes(P8) && !text.includes("Bearer"));
});

test("dry run with no version yet: it would create it, and still writes nothing", async () => {
  const { fetchImpl, calls } = fake();
  const asc = ascClient(ENV, fetchImpl);
  const did = await syncStore({ asc, fetchImpl, bundleId: "com.luvallplay.app", version: "1.0.0", listings: [listing("en"), listing("vi")], shots: { en: findScreenshots(shotsDir(), "en").sets, vi: findScreenshots(shotsDir(), "vi").sets }, apply: false });
  assert.deepEqual(writes(calls), []);
  assert.equal(did[0], "create App Store version 1.0.0 (IOS)");
  assert.ok(did.some((d: string) => /create the vi version page/.test(d)));
  assert.ok(did.some((d: string) => /replace the en-US APP_IPHONE_67 set: delete 0, upload 2/.test(d)));
});

test("apply: creates the version, sets both locales' info and version pages with the right attributes", async () => {
  const { fetchImpl, calls } = fake();
  const asc = ascClient(ENV, fetchImpl);
  await syncStore({ asc, fetchImpl, bundleId: "com.luvallplay.app", version: "1.0.0", listings: [listing("en"), listing("vi")], shots: null, apply: true });
  const w = writes(calls).map((c) => [c.method, c.url.replace("https://api.appstoreconnect.apple.com", ""), c.body?.data]);
  const [, , v] = w[0];
  assert.deepEqual([w[0][0], w[0][1], v.attributes, v.relationships.app.data], ["POST", "/v1/appStoreVersions", { platform: "IOS", versionString: "1.0.0" }, { type: "apps", id: "APP1" }]);
  const info = w.filter((x) => x[1] === "/v1/appInfoLocalizations");
  assert.deepEqual(info.map((x) => x[2].attributes), [
    { locale: "en-US", name: "Luvallplay", subtitle: "Sub", privacyPolicyUrl: "https://x/privacy" },
    { locale: "vi", name: "Luvallplay", subtitle: "Sub", privacyPolicyUrl: "https://x/privacy" },
  ]);
  assert.equal(info[0][2].relationships.appInfo.data.id, "INFO1");
  const pages = w.filter((x) => x[1] === "/v1/appStoreVersionLocalizations");
  assert.deepEqual(pages[0][2].attributes, { locale: "en-US", description: "Desc\nline two", keywords: "a,b", promotionalText: "Promo", supportUrl: "https://x/support", marketingUrl: "https://x", whatsNew: "New" });
  assert.deepEqual(pages[0][2].relationships.appStoreVersion.data, { type: "appStoreVersions", id: "VER1" });
  assert.equal(pages.length, 2);
});

test("apply: an existing page is patched with only the fields that differ; a version in review is refused", async () => {
  const { fetchImpl, calls } = fake({ version: { id: "VER1", attributes: { appStoreState: "PREPARE_FOR_SUBMISSION" } }, infoLocs: [{ id: "IL0", attributes: { locale: "vi", name: "Luvallplay", subtitle: "Old", privacyPolicyUrl: "https://x/privacy" } }], verLocs: [{ id: "VL0", attributes: { locale: "vi", description: "Desc\nline two", keywords: "a,b", promotionalText: "Old promo", supportUrl: "https://x/support", marketingUrl: "https://x", whatsNew: "New" } }] });
  await syncStore({ asc: ascClient(ENV, fetchImpl), fetchImpl, bundleId: "com.luvallplay.app", version: "1.0.0", listings: [listing("vi")], shots: null, apply: true });
  const w = writes(calls);
  assert.deepEqual(w.map((c) => [c.method, c.url.split(".com")[1]]), [["PATCH", "/v1/appInfoLocalizations/IL0"], ["PATCH", "/v1/appStoreVersionLocalizations/VL0"]]);
  assert.deepEqual(w[0].body.data.attributes, { subtitle: "Sub" });
  assert.deepEqual(w[1].body.data.attributes, { promotionalText: "Promo" });

  const waiting = fake({ version: { id: "VER1", attributes: { appStoreState: "IN_REVIEW" } } });
  await assert.rejects(syncStore({ asc: ascClient(ENV, waiting.fetchImpl), fetchImpl: waiting.fetchImpl, bundleId: "com.luvallplay.app", version: "1.0.0", listings: [listing("en")], shots: null, apply: true }), /IN_REVIEW/);
  assert.deepEqual(writes(waiting.calls), []);
});

test("apply: if App Store Connect refuses whatsNew (a first version has none) the rest is sent and a warning is logged", async () => {
  const { fetchImpl, calls } = fake({ refuseWhatsNew: true });
  const log: string[] = [];
  await syncStore({ asc: ascClient(ENV, fetchImpl), fetchImpl, bundleId: "com.luvallplay.app", version: "1.0.0", listings: [listing("en")], shots: null, apply: true, log: (l: string) => log.push(l) });
  const posts = calls.filter((c) => c.method === "POST" && c.url.endsWith("/v1/appStoreVersionLocalizations"));
  assert.equal(posts.length, 2);
  assert.ok("whatsNew" in posts[0].body.data.attributes);
  assert.ok(!("whatsNew" in posts[1].body.data.attributes));
  assert.match(log.join("\n"), /::warning title=What's New/);
});

test("apply with screenshots: creates the set, deletes the old pictures, uploads each in order with Apple's headers and MD5", async () => {
  const dir = shotsDir({ "iphone-6.9": [1320, 2868] }, ["en"]);
  const sets = findScreenshots(dir, "en").sets.filter((s: { id: string }) => s.id === "iphone-6.9");
  const { fetchImpl, calls } = fake({
    version: { id: "VER1", attributes: { appStoreState: "PREPARE_FOR_SUBMISSION" } },
    verLocs: [{ id: "VL0", attributes: { locale: "en-US", description: "Desc\nline two", keywords: "a,b", promotionalText: "Promo", supportUrl: "https://x/support", marketingUrl: "https://x", whatsNew: "New" } }],
    sets: [{ id: "SET1", attributes: { screenshotDisplayType: "APP_IPHONE_67" } }],
    shotsInSet: [{ id: "OLD1" }, { id: "OLD2" }, { id: "OLD3" }],
  });
  await syncStore({ asc: ascClient(ENV, fetchImpl), fetchImpl, bundleId: "com.luvallplay.app", version: "1.0.0", listings: [listing("en")], shots: { en: sets }, apply: true });
  const api = writes(calls).filter((c) => /appScreenshot/.test(c.url));
  assert.deepEqual(api.slice(0, 3).map((c) => [c.method, c.url.split(".com")[1]]), [["DELETE", "/v1/appScreenshots/OLD1"], ["DELETE", "/v1/appScreenshots/OLD2"], ["DELETE", "/v1/appScreenshots/OLD3"]]);
  const reserve = api.filter((c) => c.method === "POST");
  assert.deepEqual(reserve.map((c) => c.body.data.attributes.fileName), ["01-home.png", "02-arena.png"]);
  assert.equal(reserve[0].body.data.relationships.appScreenshotSet.data.id, "SET1");
  const puts = calls.filter((c) => c.method === "PUT");
  assert.equal(puts.length, 4, "two upload operations for each of the two pictures");
  assert.equal(puts[0].headers["Content-Type"], "image/png");
  assert.equal(puts[0].body.length + puts[1].body.length, sets[0].files[0].data.length);
  assert.deepEqual(Buffer.concat([puts[0].body, puts[1].body]), sets[0].files[0].data);
  const commits = api.filter((c) => c.method === "PATCH");
  assert.equal(commits[0].body.data.attributes.uploaded, true);
  assert.equal(commits[0].body.data.attributes.sourceFileChecksum, createHash("md5").update(sets[0].files[0].data).digest("hex"));
  // The commit comes after that picture's chunks, and the next picture only after the commit.
  const order = calls.map((c) => (c.method === "PUT" ? "PUT" : c.method === "PATCH" && /appScreenshots/.test(c.url) ? "COMMIT" : c.method === "POST" && /appScreenshots$/.test(c.url) ? "RESERVE" : "")).filter(Boolean);
  assert.deepEqual(order, ["RESERVE", "PUT", "PUT", "COMMIT", "RESERVE", "PUT", "PUT", "COMMIT"]);
});

test("apply with screenshots and no set yet: the set is created with the display type; a failed chunk upload stops with its status", async () => {
  const sets = findScreenshots(shotsDir(), "en", { iphoneType: "APP_IPHONE_69" }).sets;
  const { fetchImpl, calls } = fake({ version: { id: "VER1", attributes: { appStoreState: "PREPARE_FOR_SUBMISSION" } }, verLocs: [{ id: "VL0", attributes: { locale: "en-US", description: "Desc\nline two", keywords: "a,b", promotionalText: "Promo", supportUrl: "https://x/support", marketingUrl: "https://x", whatsNew: "New" } }] });
  await syncStore({ asc: ascClient(ENV, fetchImpl), fetchImpl, bundleId: "com.luvallplay.app", version: "1.0.0", listings: [listing("en")], shots: { en: sets }, apply: true });
  const created = calls.filter((c) => c.method === "POST" && c.url.endsWith("/v1/appScreenshotSets")).map((c) => c.body.data.attributes.screenshotDisplayType);
  assert.deepEqual(created, ["APP_IPHONE_69", "APP_IPAD_PRO_3GEN_129"]);

  const bad = fake();
  const failing = async (url: string, init: any) => (url.startsWith("https://upload.example") ? new Response(null, { status: 500 }) : bad.fetchImpl(url, init));
  await assert.rejects(uploadScreenshot(ascClient(ENV, failing), failing, "SET1", { name: "a.png", data: png(1, 1) }), /HTTP 500/);
});

test("the key is only used to sign: no request body or header written to the log carries it", async () => {
  const { fetchImpl, calls } = fake();
  const log: string[] = [];
  await syncStore({ asc: ascClient(ENV, fetchImpl), fetchImpl, bundleId: "com.luvallplay.app", version: "1.0.0", listings: [listing("en")], shots: null, apply: true, log: (l: string) => log.push(l) });
  assert.ok(!log.join("\n").includes("PRIVATE KEY"));
  for (const c of calls) assert.ok(!JSON.stringify(c.body ?? "").includes("PRIVATE KEY"));
  const auth = calls[0].headers.Authorization;
  const [head, body] = auth.replace("Bearer ", "").split(".").slice(0, 2).map((p: string) => JSON.parse(Buffer.from(p, "base64url").toString()));
  assert.deepEqual([head.alg, head.kid, body.iss, body.aud], ["ES256", "KEY123", "issuer-1", "appstoreconnect-v1"]);
});
