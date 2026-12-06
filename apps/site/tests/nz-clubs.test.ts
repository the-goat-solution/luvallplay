// The NZ badminton club directory page (build sheet 3.7): it lists only clubs of the site's own club list, in
// New Zealand and badminton; it is in the sitemap in all three languages (it is complete in Chinese); its schema
// markup parses and holds nothing the club list does not; and its "run your club free" offer uses the wording the
// pricing page and the waitlist already use, with no new terms.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clubs as seedClubs } from "../content/site-content.ts";
import { messages } from "../lib/messages.ts";
import { sitemapEntries } from "../lib/sitemap.ts";
import { NZ_PATH, nzBadmintonClubs, nzSchema } from "../lib/nz-clubs.ts";
import { FIXED_PATHS } from "../lib/site.ts";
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
