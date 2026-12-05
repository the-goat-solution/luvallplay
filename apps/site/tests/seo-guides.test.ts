// The three how-to guides (build sheet 3.5): in the sitemap, complete in both
// languages (Vietnamese is a first draft but must be there and different), with
// schema markup that parses, and a "Run this in Luvallplay" call to action that
// names only features the code has, with no invented numbers, prices or pictures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { availability } from "../content/availability.ts";
import { GUIDES, GUIDES_PATH, GUIDE_CTA, GUIDE_SLUGS, guidePath, guideSchema, type GuideSlug, type GuideText } from "../lib/seo-guides.ts";
import { messages } from "../lib/messages.ts";
import { FIXED_PATHS, STATIC_PATHS } from "../lib/site.ts";

const LANGS = ["en", "vi"] as const;
const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const everyString = (node: unknown, out: string[] = []): string[] => {
  if (typeof node === "string") out.push(node);
  else if (Array.isArray(node)) node.forEach((n) => everyString(n, out));
  else if (node && typeof node === "object") Object.values(node).forEach((n) => everyString(n, out));
  return out;
};

test("the index and all three guides are in the sitemap, with the right paths", () => {
  assert.deepEqual([...GUIDE_SLUGS], ["rotating-partner-night", "club-league", "social-tournament"]);
  for (const p of [GUIDES_PATH, ...GUIDE_SLUGS.map(guidePath)]) assert.ok((FIXED_PATHS as readonly string[]).includes(p), `${p} is not in FIXED_PATHS`);
});

test("metadata: a title and a description within length, different in each guide and language", () => {
  const titles = new Set<string>();
  for (const lang of LANGS) {
    for (const slug of GUIDE_SLUGS) {
      const g = GUIDES[lang][slug];
      const full = `${g.seoTitle} · Luvallplay`;
      assert.ok(full.length <= 70, `${lang} ${slug}: title ${full.length}`);
      assert.ok(g.seoDescription.length >= 40 && g.seoDescription.length <= 200, `${lang} ${slug}: description ${g.seoDescription.length}`);
      assert.ok(!titles.has(full), `${lang} ${slug}: title is not unique`);
      titles.add(full);
    }
    const m = messages[lang].guides;
    assert.ok(m.seoTitle.length <= 70 && m.seoDescription.length >= 40 && m.seoDescription.length <= 200);
  }
});

test("every guide is complete in both languages, and Vietnamese is not a copy of English", () => {
  for (const slug of GUIDE_SLUGS) {
    const en = GUIDES.en[slug];
    const vi = GUIDES.vi[slug];
    for (const g of [en, vi]) {
      assert.ok(g.title && g.lead && g.card && g.stepsTitle && g.stepsLead, slug);
      assert.ok(g.sections.length >= 2 && g.steps.length >= 5 && g.after.length >= 1, `${slug}: sections and steps`);
      for (const s of [...g.sections, ...g.after]) assert.ok(s.heading && s.body.length >= 1 && s.body.every((b) => b.length > 20), `${slug} ${s.id}`);
      for (const s of g.steps) assert.ok(s.name && s.text.length > 40, `${slug} step ${s.name}`);
    }
    // The same shape, line for line, and different words.
    assert.deepEqual(vi.sections.map((s) => [s.id, s.body.length, s.bullets?.length ?? 0]), en.sections.map((s) => [s.id, s.body.length, s.bullets?.length ?? 0]));
    assert.deepEqual(vi.after.map((s) => s.id), en.after.map((s) => s.id));
    assert.equal(vi.steps.length, en.steps.length);
    assert.deepEqual(Object.keys(vi.cta.items), Object.keys(en.cta.items));
    const pairs: [string, string][] = [[en.title, vi.title], [en.lead, vi.lead], [en.seoDescription, vi.seoDescription], [en.card, vi.card], [en.cta.lead, vi.cta.lead], [en.cta.honest, vi.cta.honest], ...en.steps.map((s, i): [string, string] => [s.text, vi.steps[i].text])];
    for (const [a, b] of pairs) assert.notEqual(a, b, `${slug}: Vietnamese equals English: ${a.slice(0, 40)}`);
    assert.notEqual(vi.seoTitle, en.seoTitle);
  }
});

const collect = (g: GuideText) => everyString(g);
const allText = (lang: "en" | "vi") => [...GUIDE_SLUGS.flatMap((s) => collect(GUIDES[lang][s])), ...everyString(messages[lang].guides)];

test("no invented numbers, no emoji, no prices, no placeholder text", () => {
  for (const lang of LANGS) {
    for (const s of allText(lang)) {
      assert.doesNotMatch(s, /\p{Extended_Pictographic}/u, `emoji in "${s}"`);
      assert.doesNotMatch(s, /(NZ)?\$\s?\d|\d+\s?(₫|VND|NZD)/, `a price in "${s}"`);
      assert.doesNotMatch(s, /\[(#|Name|Club name)[^\]]*\]|lorem ipsum|TODO/i, `placeholder in "${s}"`);
      assert.doesNotMatch(s, /\d+%|\b\d{3,}\b/, `a statistic in "${s}"`);
      assert.doesNotMatch(s, /testimonial|"[^"]{20,}"\s*[-–—]/i, `a quote in "${s}"`);
    }
  }
});

test("the call to action names only features that exist: no polls, lineups, open matches, ratings or Community", () => {
  const forbidden = {
    en: /\bpolls?\b|lineups?|open match|skill rating|ratings? (move|change|update)|community|leaderboard of ratings/i,
    vi: /bình chọn|đội hình|trận mở|điểm trình độ|cộng đồng/i,
  };
  for (const lang of LANGS) {
    for (const slug of GUIDE_SLUGS) {
      const text = everyString(GUIDES[lang][slug].cta).join(" ");
      assert.doesNotMatch(text, forbidden[lang], `${lang} ${slug}: the call to action promises a pilot feature`);
    }
  }
});

test("each call to action line has words, a real availability line and a link that resolves", () => {
  const known = new Set(availability.items.map((i) => i.key));
  const help = new Set(["bookings-waitlists-and-cant-make-it", "run-a-great-social-session", "challenges-and-the-ladder"]);
  for (const slug of GUIDE_SLUGS) {
    const lines = GUIDE_CTA[slug];
    assert.ok(lines.length >= 2);
    for (const lang of LANGS) assert.deepEqual(Object.keys(GUIDES[lang][slug].cta.items).sort(), lines.map(([id]) => id).sort(), `${lang} ${slug}`);
    for (const [id, keys, to] of lines) {
      for (const k of keys) assert.ok(known.has(k), `${slug}.${id}: unknown availability key ${k}`);
      const help_ = /^\/help\/(.+)$/.exec(to);
      if (help_) {
        assert.ok(help.has(help_[1]), `${slug}.${id}: ${to}`);
        for (const l of LANGS) assert.ok(existsSync(new URL(`../content/help/${help_[1]}.${l}.md`, import.meta.url)), `${to} (${l}) exists`);
      } else assert.ok([...STATIC_PATHS, ...FIXED_PATHS].includes(to as never), `${slug}.${id}: ${to} is not a page`);
    }
  }
});

test("the features the guides send people to are not hidden in the module registry", () => {
  const registry = read("../../../packages/modules/src/registry.ts");
  // Rotating partners: the admin menu entry exists, and its module (round robin) is not hidden.
  assert.match(registry, /label: "Rotating partners"/);
  const rr = registry.slice(registry.indexOf('id: "round-robin"'), registry.indexOf('id: "day-requests"'));
  assert.doesNotMatch(rr, /availability:/, "round robin is not hidden");
  // Arena (challenges and the ladder) is not hidden either.
  const arena = registry.slice(registry.indexOf('id: "arena"'), registry.indexOf('id: "vision"'));
  assert.doesNotMatch(arena, /availability:/, "arena is not hidden");
  // The pilot-only modules stay hidden, so the guides must not promise them.
  for (const id of ["polls", "ratings", "social"]) assert.match(registry, new RegExp(`id: "${id}",[\\s\\S]*?availability: "hidden"`), `${id} is hidden`);
  // The words the guides use for the admin match the admin's own.
  const rotation = read("../../../packages/i18n/src/rotation.ts");
  assert.match(rotation, /a_format_americano: "Americano"/);
  assert.match(rotation, /a_format_mexicano: "Mexicano"/);
  assert.match(rotation, /Pick at least 4 members/);
  const en = GUIDES.en["rotating-partner-night"].cta.items.rotation;
  assert.equal(en.name, "Rotating partners");
  assert.match(en.body, /at least four players/);
});

test("the league and tournament guides say plainly that Luvallplay has no fixtures or brackets", () => {
  assert.match(GUIDES.en["club-league"].cta.lead, /does not currently build league fixtures or league tables/);
  assert.match(GUIDES.en["social-tournament"].cta.lead, /does not currently build knockout brackets/);
});

test("schema: Article, HowTo and BreadcrumbList parse, point at the right page and match the words", () => {
  for (const lang of LANGS) {
    for (const slug of GUIDE_SLUGS as readonly GuideSlug[]) {
      const ld = JSON.parse(JSON.stringify(guideSchema(lang, slug)));
      assert.equal(ld["@context"], "https://schema.org");
      const byType = Object.fromEntries(ld["@graph"].map((n: { "@type": string }) => [n["@type"], n]));
      assert.deepEqual(Object.keys(byType).sort(), ["Article", "BreadcrumbList", "HowTo"]);
      const g = GUIDES[lang][slug];
      const url = new RegExp(`/${lang}${guidePath(slug)}$`);
      assert.match(byType.Article.url, url);
      assert.equal(byType.Article.headline, g.title);
      assert.equal(byType.Article.inLanguage, lang);
      assert.match(byType.Article.dateModified, /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(byType.HowTo.step.length, g.steps.length);
      byType.HowTo.step.forEach((s: { position: number; name: string; text: string }, i: number) => {
        assert.equal(s.position, i + 1);
        assert.equal(s.name, g.steps[i].name);
        assert.equal(s.text, g.steps[i].text);
      });
      const crumbs = byType.BreadcrumbList.itemListElement;
      assert.deepEqual(crumbs.map((c: { position: number }) => c.position), [1, 2, 3]);
      assert.match(crumbs[1].item, new RegExp(`/${lang}${GUIDES_PATH}$`));
      assert.match(crumbs[2].item, url);
    }
  }
});

test("the Chinese guides: the same shape as English line for line, no 狼, no emoji or prices, metadata within length", () => {
  assert.ok(GUIDES.zh, "GUIDES.zh exists");
  for (const slug of GUIDE_SLUGS) {
    const en = GUIDES.en[slug];
    const zh: GuideText = GUIDES.zh![slug];
    assert.deepEqual(zh.sections.map((s) => [s.id, s.body.length, s.bullets?.length ?? 0]), en.sections.map((s) => [s.id, s.body.length, s.bullets?.length ?? 0]), slug);
    assert.deepEqual(zh.after.map((s) => [s.id, s.body.length, s.bullets?.length ?? 0]), en.after.map((s) => [s.id, s.body.length, s.bullets?.length ?? 0]), slug);
    assert.equal(zh.steps.length, en.steps.length);
    assert.deepEqual(Object.keys(zh.cta.items), Object.keys(en.cta.items));
    assert.ok(`${zh.seoTitle} · Luvallplay`.length <= 70 && zh.seoDescription.length >= 40 && zh.seoDescription.length <= 200, slug);
    assert.notEqual(zh.title, en.title);
    for (const s of everyString(zh)) {
      assert.doesNotMatch(s, /狼/, s);
      assert.doesNotMatch(s, /\p{Extended_Pictographic}/u, s);
      assert.doesNotMatch(s, /(NZ)?\$\s?\d|\d+%/, s);
      assert.doesNotMatch(s, /[\u4e00-\u9fff][,;:?!]|[,;:?!]\s*[\u4e00-\u9fff]/, `half-width punctuation next to Chinese: ${s}`);
    }
    const cta = everyString(zh.cta).join(" ");
    assert.doesNotMatch(cta, /投票|调查|上场名单|公开比赛|等级分|社区/, `${slug}: the call to action promises a pilot feature`);
  }
});
