// The NZ badminton club directory page (build sheet 3.7): it lists only clubs of the site's own club list, in
// New Zealand and badminton; it is in the sitemap in all three languages (it is complete in Chinese); its schema
// markup parses and holds nothing the club list does not; and its "run your club free" offer uses the wording the
// pricing page and the waitlist already use, with no new terms.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clubs as seedClubs } from "../content/site-content.ts";
import { messages } from "../lib/messages.ts";
import { sitemapEntries } from "../lib/sitemap.ts";
import { NZ_PATH, PLATFORM_FEED_PATH, PLATFORM_REVALIDATE, fetchPlatformClubs, nzBadmintonClubs, nzEntries, nzSchema, parsePlatformClubs, type PlatformClub } from "../lib/nz-clubs.ts";
import { FIXED_PATHS, appUrl } from "../lib/site.ts";
import type { Club, Content } from "../lib/types.ts";
import { zhComplete } from "../lib/zh.ts";
import { seedContent } from "../lib/content.ts";

const seed = seedContent();

const club = (over: Partial<Club>): Club => ({ ...seedClubs[0], ...over });

test("only badminton clubs in New Zealand are listed, by name; nothing is added to the club list", () => {
  const list = [
    club({ _id: "c.b", name: "B Club" }),
    club({ _id: "c.a", name: "A Club", city: "Auckland" }),
    club({ _id: "c.sq", name: "Squash", sportKey: "squash" }),
    club({ _id: "c.au", name: "Sydney Shuttlers", country: "Australia" }),
  ];
  assert.deepEqual(nzBadmintonClubs(list).map((c) => c.name), ["A Club", "B Club"]);
  assert.deepEqual(nzBadmintonClubs([]), []);
  // The seed club list is the same list Find a club shows: the first club is the NZ badminton one.
  assert.ok(nzBadmintonClubs(seedClubs).every((c) => seedClubs.includes(c)));
  assert.ok(nzBadmintonClubs(seedClubs).length >= 1);
});

test("the page is in the sitemap in English, Vietnamese and Chinese, with alternates", () => {
  assert.ok((FIXED_PATHS as readonly string[]).includes(NZ_PATH));
  assert.equal(zhComplete(seed, NZ_PATH), true, "every string on the page has Chinese");
  const entries = sitemapEntries(seed).filter((e) => e.url.endsWith(NZ_PATH));
  assert.equal(entries.length, 3);
  for (const e of entries) assert.deepEqual(Object.keys(e.alternates?.languages ?? {}).sort(), ["en", "vi", "zh-Hans"]);
});

test("schema markup: CollectionPage, an ItemList of SportsClub with only public fields, and a breadcrumb", () => {
  for (const lang of ["en", "vi", "zh"] as const) {
    const json = JSON.parse(JSON.stringify(nzSchema(lang, seed)));
    const graph = json["@graph"] as Record<string, unknown>[];
    const types = graph.map((g) => g["@type"]);
    assert.deepEqual(types, ["CollectionPage", "ItemList", "BreadcrumbList"]);
    const list = graph[1] as { numberOfItems: number; itemListElement: { position: number; item: Record<string, unknown> }[] };
    assert.equal(list.numberOfItems, nzBadmintonClubs(seed.clubs).length);
    for (const [i, el] of list.itemListElement.entries()) {
      assert.equal(el.position, i + 1);
      assert.equal(el.item["@type"], "SportsClub");
      assert.deepEqual(Object.keys(el.item).sort(), ["@type", "address", "name", "sport", "url"], "no member, junior, email or phone field");
      assert.deepEqual(el.item.address, { "@type": "PostalAddress", addressLocality: seed.clubs[i].city, addressCountry: "NZ" });
    }
  }
});

test("with no club the schema has no empty list", () => {
  const none: Content = { ...seed, clubs: [] };
  const types = (nzSchema("en", none)["@graph"] as { "@type": string }[]).map((g) => g["@type"]);
  assert.deepEqual(types, ["CollectionPage", "BreadcrumbList"]);
});

test("the free offer is the existing wording: founding clubs, free, starting in New Zealand, notice before change", () => {
  assert.ok(seed.pages["pricing"], "the pricing page exists");
  const en = messages.en.nzclubs;
  assert.match(en.ctaLead, /Founding clubs use Luvallplay free/);
  assert.match(en.ctaLead, /starting in New Zealand/);
  assert.match(en.ctaLead, /notice before anything changes/);
  // No new numbers, prices or promises on the page.
  for (const lang of ["en", "vi", "zh"] as const) {
    const w = messages[lang].nzclubs;
    for (const [key, v] of Object.entries(w)) {
      const text = Array.isArray(v) ? v.join(" ") : v;
      assert.ok(!/[$]|NZD|\d+\s?%/.test(text), `${lang}.${key} names a price`);
      assert.ok(text.trim() !== "", `${lang}.${key} is empty`);
    }
  }
  assert.notEqual(messages.vi.nzclubs.title, messages.en.nzclubs.title);
  assert.notEqual(messages.zh.nzclubs.title, messages.en.nzclubs.title);
});

test("metadata fits a search result", () => {
  for (const lang of ["en", "vi", "zh"] as const) {
    const w = messages[lang].nzclubs;
    assert.ok(w.seoTitle.length <= 70, `${lang} title ${w.seoTitle.length}`);
    assert.ok(w.seoDescription.length >= 40 && w.seoDescription.length <= 200, `${lang} description ${w.seoDescription.length}`);
  }
});

// ---------------------------------------------------------------------------
// Clubs from the platform (the public endpoint of apps/web): parse, merge, fall back
// ---------------------------------------------------------------------------

const feedClub = (over: Record<string, unknown>) => ({ name: "Kiwi Shuttles", city: "Napier", logoUrl: "https://cdn.example.test/l.png", slug: "kiwi-shuttles", sport: "badminton", country: "NZ", ...over });
const answer = (body: unknown) => async () => ({ ok: true, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });

test("the feed is checked field by field: only well-formed NZ badminton clubs, no logo kept, nothing thrown", () => {
  const parsed = parsePlatformClubs({
    clubs: [feedClub({}), feedClub({}), feedClub({ slug: "au", country: "AU" }), feedClub({ slug: "sq", sport: "squash" }), feedClub({ slug: "Bad/Slug" }), feedClub({ slug: "noname", name: "" }), feedClub({ slug: "nocity", name: "No City", city: null }), null, "x", 5],
  });
  assert.deepEqual(parsed, [{ name: "Kiwi Shuttles", city: "Napier", slug: "kiwi-shuttles" }, { name: "No City", city: null, slug: "nocity" }]);
  for (const bad of [null, undefined, "x", 5, [], {}, { clubs: "x" }, { clubs: {} }]) assert.deepEqual(parsePlatformClubs(bad), []);
  assert.equal(parsePlatformClubs({ clubs: Array.from({ length: 300 }, (_, i) => feedClub({ slug: `c${i}`, name: `C${i}` })) }).length, 100, "bounded");
});

test("merging: the site's entry wins a duplicate (same name; same city, or one has none), accents and case ignored; by name", () => {
  const curated = [club({ _id: "c.k", name: "Kiwi Shuttles", city: "Napier" }), club({ _id: "c.z", name: "Zeta", city: "Auckland" })];
  const platform: PlatformClub[] = [
    { name: "KIWI shuttles", city: "napier", slug: "kiwi-dupe" },
    { name: "Zeta", city: null, slug: "zeta-dupe" },
    { name: "Zeta", city: "Wellington", slug: "zeta-wgtn" },
    { name: "Ōtaki Birds", city: null, slug: "otaki" },
    { name: "Otaki Birds", city: "Otaki", slug: "otaki-2" },
  ];
  const entries = nzEntries(curated, platform, { NEXT_PUBLIC_APP_URL: "https://app.example.test" });
  assert.deepEqual(entries.map((e) => `${e.source}:${e.name}`), ["curated:Kiwi Shuttles", "platform:Ōtaki Birds", "curated:Zeta", "platform:Zeta"]);
  const p = entries.filter((e) => e.source === "platform").map((e) => (e as { url: string }).url);
  assert.deepEqual(p, ["https://app.example.test/c/otaki", "https://app.example.test/c/zeta-wgtn"], "a platform club links to its page in the app");
  assert.deepEqual(nzEntries(curated, []).map((e) => e.name), ["Kiwi Shuttles", "Zeta"], "no platform clubs: the site's list as it was");
  assert.deepEqual(nzEntries([], platform).map((e) => e.name).length, 3, "no site list: the platform's alone");
});

test("the fetch asks the public endpoint, with a timeout and a revalidate time, and returns its clubs", async () => {
  let seen: { url: string; init: { signal: AbortSignal; next?: { revalidate: number } } } | undefined;
  const clubs = await fetchPlatformClubs({
    env: { NEXT_PUBLIC_APP_API_BASE: "https://api.example.test/" },
    fetchImpl: async (url, init) => ((seen = { url, init }), answer({ clubs: [feedClub({})] })()),
  });
  assert.deepEqual(clubs, [{ name: "Kiwi Shuttles", city: "Napier", slug: "kiwi-shuttles" }]);
  assert.equal(seen?.url, `https://api.example.test${PLATFORM_FEED_PATH}`);
  assert.equal(seen?.init.next?.revalidate, 600);
  assert.ok(seen?.init.signal instanceof AbortSignal);
});

test("fallback: an error, a bad status, bad JSON, a huge body or a slow endpoint is no platform clubs, silently and soon", async () => {
  type FetchImpl = NonNullable<NonNullable<Parameters<typeof fetchPlatformClubs>[0]>["fetchImpl"]>;
  const silent = async (fetchImpl: FetchImpl, timeoutMs?: number) => fetchPlatformClubs({ fetchImpl, timeoutMs });
  assert.deepEqual(await silent(async () => { throw new Error("offline"); }), []);
  assert.deepEqual(await silent(async () => ({ ok: false, text: async () => '{"clubs":[]}' })), []);
  assert.deepEqual(await silent(answer("<html>not json")), []);
  assert.deepEqual(await silent(answer({ clubs: "x".repeat(70_000) })), []);
  const started = Date.now();
  // AbortSignal.timeout's own timer doesn't hold a process open (a real fetch does), so the test holds it.
  const hold = setTimeout(() => undefined, 5000);
  const slow = await silent((_url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason))), 50);
  clearTimeout(hold);
  assert.deepEqual(slow, []);
  assert.ok(Date.now() - started < 1500, "gave up at the timeout");
});

test("the schema lists platform clubs too: SportsClub with name, sport, the club's page and what is held; none held is not invented", () => {
  const platform: PlatformClub[] = [{ name: "Zzz Platform", city: null, slug: "zzz" }, { name: "Yyy Platform", city: "Napier", slug: "yyy" }];
  const json = JSON.parse(JSON.stringify(nzSchema("en", seed, platform)));
  const list = json["@graph"][1] as { numberOfItems: number; itemListElement: { item: Record<string, unknown> }[] };
  assert.equal(list.numberOfItems, nzBadmintonClubs(seed.clubs).length + 2);
  const last = list.itemListElement.slice(-2).map((e) => e.item);
  assert.deepEqual(last[0], { "@type": "SportsClub", name: "Yyy Platform", sport: "Badminton", url: `${appUrl()}/c/yyy`, address: { "@type": "PostalAddress", addressLocality: "Napier", addressCountry: "NZ" } });
  assert.deepEqual(last[1].address, { "@type": "PostalAddress", addressCountry: "NZ" });
  for (const e of list.itemListElement) assert.deepEqual(Object.keys(e.item).sort(), ["@type", "address", "name", "sport", "url"]);
});

test("the page's literal revalidate time matches the fetch's", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../app/[lang]/nz-badminton-clubs/page.tsx", import.meta.url), "utf8");
  assert.match(page, new RegExp(`export const revalidate = ${PLATFORM_REVALIDATE};`));
});

test("the platform wording exists in all three languages", () => {
  for (const lang of ["en", "vi", "zh"] as const) {
    const w = messages[lang].nzclubs;
    for (const k of ["platformChip", "platformNote", "opensPlatform"] as const) assert.ok(w[k].trim(), `${lang}.${k}`);
  }
  assert.notEqual(messages.zh.nzclubs.platformNote, messages.en.nzclubs.platformNote);
  assert.notEqual(messages.vi.nzclubs.platformNote, messages.en.nzclubs.platformNote);
});
