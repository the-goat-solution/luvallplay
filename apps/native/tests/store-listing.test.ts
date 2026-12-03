// Every length limit of the store listings, and the rules the listing text
// and the store pictures follow (docs/store/README.md). A field is a
// "## Heading (max N)" with its text in a code block; the limit written in
// the heading must be the store's own, and the text must fit it. Characters
// are counted as people see them (Vietnamese letters with accents count one).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error plain JS module
import { ASC_LIMITS as WORKFLOW_LIMITS } from "../../../.github/scripts/store-listing.mjs";
// @ts-expect-error plain JS module
import { CAPTION_MAX, FEATURE_GRAPHIC, SCREENS, SIZES, frameGeometry } from "../scripts/store-assets.mjs";

const doc = (file: string) => readFileSync(new URL(`../../../docs/store/${file}`, import.meta.url), "utf8");
const len = (s: string) => [...s.normalize("NFC")].length;
/** Apple counts the keywords field in bytes (UTF-8), not characters: Vietnamese letters with marks take 2 or 3. */
const bytes = (s: string) => Buffer.byteLength(s.normalize("NFC"), "utf8");

/** The code blocks of a listing file by heading: { "Name (max 30)": "Luvallplay", … }. */
function blocks(file: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of doc(file).matchAll(/^## (.+)\n```[a-z]*\n([\s\S]*?)\n```/gm)) out.set(m[1], m[2]);
  return out;
}
/** The field whose heading starts with `start` (either language): its heading's limit, its text. */
function field(file: string, start: RegExp): { limit: number; text: string; heading: string } {
  for (const [heading, text] of blocks(file)) {
    if (!start.test(heading)) continue;
    const limit = Number(heading.match(/(?:max|tối đa) (\d+)/)?.[1]);
    assert.ok(limit > 0, `${file}: "${heading}" must say its limit`);
    return { limit, text, heading };
  }
  throw new Error(`${file}: no block under a heading matching ${start}`);
}

const ASC = [
  ["app-store-en.md", { name: /^Name/, subtitle: /^Subtitle/, promo: /^Promotional/, desc: /^Description/, keywords: /^Keywords/, whatsNew: /^What's new/ }],
  ["app-store-vi.md", { name: /^Tên/, subtitle: /^Phụ đề/, promo: /^Văn bản quảng bá/, desc: /^Mô tả/, keywords: /^Từ khóa/, whatsNew: /^Có gì mới/ }],
] as const;
// App Store Connect's limits.
// The Store listing workflow (.github/scripts/store-listing.mjs) checks against the same numbers; the literals stay here so a slip in either shows.
const ASC_LIMITS = { name: 30, subtitle: 30, promo: 170, desc: 4000, keywords: 100, whatsNew: 4000 };
test("the Store listing workflow uses the same App Store Connect limits as these tests", () => {
  assert.deepEqual(WORKFLOW_LIMITS, ASC_LIMITS);
});

for (const [file, heads] of ASC) {
  test(`${file}: every App Store Connect field is within its limit, and its heading states that limit`, () => {
    for (const key of Object.keys(ASC_LIMITS) as (keyof typeof ASC_LIMITS)[]) {
      const f = field(file, heads[key]);
      assert.equal(f.limit, ASC_LIMITS[key], `${file} ${key}: the heading's limit is not Apple's`);
      assert.ok(len(f.text) > 0, `${file} ${key} is empty`);
      if (key === "keywords") assert.ok(bytes(f.text) <= ASC_LIMITS.keywords, `${file} keywords are ${bytes(f.text)} bytes in UTF-8 (max ${ASC_LIMITS.keywords})`);
      else assert.ok(len(f.text) <= ASC_LIMITS[key], `${file} ${key} is ${len(f.text)} characters (max ${ASC_LIMITS[key]})`);
    }
  });

  test(`${file}: keywords are comma-separated with no spaces after commas, and don't repeat`, () => {
    const { text } = field(file, heads.keywords);
    assert.doesNotMatch(text, /,\s|\s,|\n/, "no spaces around commas, one line");
    const words = text.split(",").map((w) => w.toLowerCase());
    assert.equal(new Set(words).size, words.length, "a keyword is written twice");
    assert.ok(!words.includes("luvallplay"), "the app's name is already searchable; keep the room");
  });

  test(`${file}: the URLs are the published ones`, () => {
    const urls = doc(file).match(/Support URL:\s+(\S+)\nMarketing URL:\s+(\S+)\nPrivacy URL:\s+(\S+)/);
    assert.ok(urls, "URL block missing");
    const lang = file.includes("-vi") ? "vi" : "en";
    assert.deepEqual(urls.slice(1), [`https://luvallplay.com/${lang}/support`, "https://luvallplay.com", `https://luvallplay.com/${lang}/privacy`]);
  });

  test(`${file}: the description promises only what 2.0.0 does`, () => {
    const { text } = field(file, heads.desc);
    for (const banned of [/marketplace/i, /juniors?\b/i, /connected apps/i, /coming (later|soon)/i, /sắp có|sẽ có sau/i, /\bfree\s+(trial|pass)/i])
      assert.doesNotMatch(text, banned, `the description mentions something that isn't in 2.0: ${banned}`);
    assert.match(text, /31 March 2027|31 tháng 3 năm 2027/, "Vision's free period must be stated with its end date");
    assert.match(text, /18/, "18+ only");
    assert.match(text, /hello@luvallplay\.com/);
    assert.match(text, /safety@luvallplay\.com/);
  });
}

test("App Review notes: at most 4000 characters, with every point Apple needs, and no sign-in code", () => {
  const f = field("app-store-en.md", /^App Review notes/);
  assert.equal(f.limit, 4000);
  assert.ok(len(f.text) <= 4000, `the review notes are ${len(f.text)} characters (max 4000)`);
  for (const [what, re] of [
    ["3.1.3(e) real-world services", /3\.1\.3\(e\)/],
    ["memberships, session fees and shop goods on Stripe", /memberships[\s\S]*session fees[\s\S]*shop goods[\s\S]*Stripe/i],
    ["no digital goods", /No digital goods/],
    ["Vision free until 31 March 2027", /free in the app until 31 March 2027/],
    ["Sign in with Apple", /Sign in with Apple/],
    ["how to reach the Arena", /Challenges \(fourth tab: the Arena/],
    ["how to reach Vision", /Clubs → Three Wolves → Vision/],
    ["how to reach Community", /Community → Join/],
    ["where Settings is", /Settings \(the gear\)/],
    ["optional location, kept on the phone", /Location \(optional[\s\S]*never sent or stored\)/],
    ["report and block on an open game", /open game has "Report this game" and "Block"/],
    ["Join asks for 18+ and the rules", /18 or older[\s\S]*community rules/],
    ["report and block (1.2)", /Report[\s\S]*Block/],
    ["account deletion (5.1.1(v))", /Delete my account/],
    ["safety contact", /safety@luvallplay\.com/],
  ] as const)
    assert.match(f.text, re, `the review notes are missing: ${what}`);
  // The sign-in code lives in the Password field only (docs/plans/store/review-signin.md).
  assert.doesNotMatch(f.text, /\b\d{6}\b/, "a 6-digit number looks like a sign-in code");
  assert.doesNotMatch(f.text, /\[\[|@review\.example/, "an unfilled blank or a demo address");
});

// Play's limits (docs/store/README.md).
const PLAY = [
  ["listing-en-AU.md", { title: /^App name/, short: /^Short description/, full: /^Full description/, notes: /^Release notes/ }],
  ["listing-vi.md", { title: /^Tên ứng dụng/, short: /^Mô tả ngắn/, full: /^Mô tả đầy đủ/, notes: /^Ghi chú phát hành/ }],
] as const;
const PLAY_LIMITS = { title: 30, short: 80, full: 4000, notes: 500 };

for (const [file, heads] of PLAY) {
  test(`${file}: every Google Play field is within its limit, and its heading states that limit`, () => {
    for (const key of Object.keys(PLAY_LIMITS) as (keyof typeof PLAY_LIMITS)[]) {
      const f = field(file, heads[key]);
      assert.equal(f.limit, PLAY_LIMITS[key], `${file} ${key}: the heading's limit is not Play's`);
      assert.ok(len(f.text) > 0, `${file} ${key} is empty`);
      assert.ok(len(f.text) <= PLAY_LIMITS[key], `${file} ${key} is ${len(f.text)} characters (max ${PLAY_LIMITS[key]})`);
    }
  });

  test(`${file}: the listing matches the 1.0 build (Social in, Vision free to 31 March 2027, nothing "coming later")`, () => {
    const text = field(file, heads.full).text;
    assert.match(text, /31 March 2027|31 tháng 3 năm 2027/);
    assert.match(text, /18/);
    assert.match(text, /safety@luvallplay\.com/);
    assert.match(text, /Community|Cộng đồng/, "Social (Community) is in 1.0");
    for (const banned of [/marketplace/i, /juniors?\b/i, /coming (later|soon)/i, /sắp có|sẽ có sau/i, /\$\d|\bNZD\b/]) assert.doesNotMatch(text, banned, String(banned));
    assert.doesNotMatch(doc(file), /\(\d+ (characters|ký tự)\)/, "a hand-written count goes stale; the test counts");
  });
}

// The pictures.
const captions = (lang: string) => JSON.parse(doc(`screenshot-captions.${lang}.json`));

for (const lang of ["en", "vi"]) {
  test(`screenshot-captions.${lang}.json: one caption per screen, each at most ${CAPTION_MAX} characters, with no price, no "free" and no digital-goods wording`, () => {
    const c = captions(lang);
    assert.deepEqual(Object.keys(c).sort(), [...SCREENS.map((s: { id: string }) => s.id), "featureGraphic"].sort());
    for (const { id } of SCREENS as { id: string }[]) {
      assert.equal(typeof c[id], "string");
      assert.ok(len(c[id]) > 0 && len(c[id]) <= CAPTION_MAX, `${lang} ${id}: ${len(c[id])} characters (max ${CAPTION_MAX})`);
      assert.doesNotMatch(c[id], /free|miễn phí|\d|[$₫€£]|\bpass\b|coin|credit|subscri|premium|buy|purchase|mua\b/i, `${lang} ${id}: "${c[id]}" makes a promise the listing rules forbid`);
      assert.doesNotMatch(c[id], /three wolves/i, "captions are Luvallplay's, not a club's");
    }
    // The feature graphic's own two lines.
    assert.ok(len(c.featureGraphic.headline) <= 20, "the feature graphic's headline must stay large and short");
    assert.ok(len(c.featureGraphic.sub) <= 60);
    assert.doesNotMatch(`${c.featureGraphic.headline} ${c.featureGraphic.sub}`, /free|miễn phí|\d|three wolves/i);
  });
}

test("the captions say the same things in both languages (same keys, none left in English in vi)", () => {
  const en = captions("en");
  const vi = captions("vi");
  for (const { id } of SCREENS as { id: string }[]) assert.notEqual(vi[id], en[id], `${id}: the Vietnamese caption is the English one`);
});

test("picture sizes: iPhone 6.9\" 1320×2868, iPad 13\" 2064×2752, Play phone 1080×1920, Play feature graphic 1024×500", () => {
  const by = (store: "ios" | "android", id: string) => SIZES[store].find((s: { id: string }) => s.id === id);
  assert.deepEqual([by("ios", "iphone-6.9").w, by("ios", "iphone-6.9").h], [1320, 2868]);
  assert.deepEqual([by("ios", "ipad-13").w, by("ios", "ipad-13").h], [2064, 2752]);
  assert.deepEqual([by("android", "phone").w, by("android", "phone").h], [1080, 1920]);
  assert.deepEqual([FEATURE_GRAPHIC.w, FEATURE_GRAPHIC.h], [1024, 500]);
  assert.deepEqual(SIZES.android.map((s: { id: string }) => s.id).sort(), ["phone", "tablet-10", "tablet-7"]);
});

test("Play's picture rules: each side 320 to 3840 pixels, the long side at most twice the short; tablets 7\" and 10\" at least 1080 px", () => {
  for (const s of SIZES.android as { id: string; w: number; h: number }[]) {
    assert.ok(Math.min(s.w, s.h) >= 1080 && Math.max(s.w, s.h) <= 3840, `${s.id}: ${s.w}×${s.h} is outside 1080–3840`);
    assert.ok(Math.max(s.w, s.h) <= 2 * Math.min(s.w, s.h), `${s.id}: more than 2:1`);
  }
});

test("each frame fits its picture, and the app is laid out at the size's width", () => {
  for (const s of [...SIZES.ios, ...SIZES.android] as { id: string; w: number; h: number; css: number }[]) {
    const g = frameGeometry(s);
    assert.ok(g.left > 0 && g.left + g.outerW < s.w, `${s.id}: the frame leaves the picture sideways`);
    assert.ok(g.top > 0 && g.top < s.h * 0.4, `${s.id}: the caption area is ${g.top}px`);
    assert.ok(g.innerH > s.h * 0.5, `${s.id}: the app's window is too short`);
    assert.equal(g.cssW, s.css);
    assert.ok(Math.abs(g.dpr * g.cssW - g.innerW) < 1e-6);
  }
});

test("the Play listings don't mention Apple sign-in (Sign in with Apple is iOS only)", () => {
  for (const file of ["listing-en-AU.md", "listing-vi.md"]) assert.doesNotMatch(doc(file), /\bApple\b/, `${file} mentions Apple`);
});

test("wherever the docs/store files state response hours, they say \"aim to\" and that weekends and public holidays can take longer", () => {
  for (const file of ["app-store-en.md", "app-store-vi.md", "listing-en-AU.md", "listing-vi.md", "content-rating.md", "data-safety.md", "app-privacy-apple.md", "README.md"]) {
    const text = doc(file);
    if (!/\b(12|24) (hours|giờ)\b/i.test(text)) continue;
    assert.match(text, /aim to/, `${file} states hours without "aim to"`);
    assert.match(text, /at weekends and on public holidays it can take longer/, `${file} states hours without the weekend clause`);
  }
  assert.match(doc("app-store-en.md"), /12 hours[\s\S]*24 hours; at weekends and on public holidays it can take longer/);
});

test("the release being prepared: its notes and the Store listing workflow name the version the app is built as", () => {
  const version: string = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
  const v = version.replaceAll(".", "\\.");
  assert.match(doc("listing-en-AU.md"), new RegExp(`^## Release notes \\(version ${v}; max 500\\)$`, "m"));
  assert.match(doc("listing-vi.md"), new RegExp(`^## Ghi chú phát hành \\(bản ${v}; tối đa 500\\)$`, "m"));
  assert.match(doc("app-store-en.md"), new RegExp(`New in ${v}:`), "the App Review notes say what is new in this version");
  const workflow = readFileSync(new URL("../../../.github/workflows/store-listing.yml", import.meta.url), "utf8");
  assert.match(workflow, new RegExp(`version:\\n\\s+description: .*\\n\\s+type: string\\n\\s+default: "${v}"`));
});
