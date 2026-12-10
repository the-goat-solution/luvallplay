// What a visitor sees names the club the site serves (context/club-site.ts,
// the {clubName} and {city} placeholders in @luvallplay/i18n): Three Wolves'
// site says exactly what it always said, another club's never says Three
// Wolves or Christchurch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { LANGS, format, messages, setClubWords, translate, type MessageKey, type Namespace } from "@luvallplay/i18n";
import { zhNs } from "../../../packages/i18n/src/zh-namespaces.ts";
import { resolveClubTheme } from "@luvallplay/ui";
import "../lib/club-terms.ts";
import { BUILT_IN_BRAND, type ClubBrand } from "../lib/club-brand.ts";
import { GALLERY_IMAGES } from "../lib/constants.ts";
import { cityOf, clubLogoUrl, clubPageMeta, clubPhotos, clubWordsOf, isThreeWolves } from "../context/club-site.ts";

const WEB = new URL("..", import.meta.url).pathname;
const before: Record<Namespace, Record<"en" | "vi", Record<string, string>>> = JSON.parse(readFileSync(new URL("./fixtures/i18n/strings-before-merge.json", import.meta.url), "utf8"));
// The fixture's values, without the club's own (the club's words fill those).
const VARS = { n: 7, name: "Mia", date: "Fri 27 Nov", days: 3, count: 2, amount: "$33", place: "1st", rank: "Silver", x: "X", total: 9, price: "$10", min: "$2", max: "$5,000", symbol: "$", currency: "NZD" };

const OTHER: ClubBrand = {
  ...BUILT_IN_BRAND,
  slug: "one-day-or-day-one",
  name: "One day or day one",
  shortName: "One day or day one",
  locale: "vi-VN",
  currency: "VND",
  timeZone: "Asia/Ho_Chi_Minh",
  country: "VN",
  place: "Quận 3, Thành phố Hồ Chí Minh, VN",
  contactEmail: "",
  emailLogoPath: "",
  emailLogoDarkPath: "",
};
const THREE_WOLVES = /Three Wolves|3 Wolves|threewolves|three-wolves|\bWolves\b|Christchurch|Papanui/i;
// In code: the words, not identifiers like isThreeWolves().
const THREE_WOLVES_IN_CODE = /Three Wolves|THREE WOLVES|3 Wolves|threewolves|three-wolves|\bWolves\b|Christchurch|Papanui/;

// Keys that are Three Wolves' own words (its town, days, venue and address):
// the components show them on Three Wolves' site only (Hero, Schedule, Gallery, Footer).
const THREE_WOLVES_ONLY = new Set(["hero_eyebrow", "hero_tagline", "hero_venue", "ngc_addr", "footer_tagline"]);
// The rendered namespaces (the jersey page is gone: /jersey redirects home, nothing renders "jersey").
const RENDERED: Namespace[] = ["site", "profile", "arena"];

test("Three Wolves' words are its short name and its town", () => {
  assert.ok(isThreeWolves(BUILT_IN_BRAND));
  assert.deepEqual(clubWordsOf(BUILT_IN_BRAND), { clubName: "Three Wolves", city: "Christchurch", currency: "NZD" });
});

test("Three Wolves: every string renders exactly as before, the club's words filling {clubName} and {city}", () => {
  setClubWords(clubWordsOf(BUILT_IN_BRAND));
  try {
    for (const ns of Object.keys(before) as Namespace[]) {
      for (const lang of LANGS) {
        for (const [key, expected] of Object.entries(before[ns][lang])) {
          assert.equal(translate(ns, lang, key as MessageKey<typeof ns>, VARS), expected, `${ns}.${lang}.${key}`);
        }
      }
    }
  } finally {
    setClubWords({ clubName: "", city: "" });
  }
});

test("Three Wolves keeps its logo, its photos and its page titles", () => {
  assert.equal(clubLogoUrl(BUILT_IN_BRAND), "/uploads/three-wolves-logo-transparent.svg");
  assert.equal(clubLogoUrl(BUILT_IN_BRAND, true), "/uploads/three-wolves-logo-white-mini.png");
  assert.deepEqual(clubPhotos([...GALLERY_IMAGES], BUILT_IN_BRAND), [...GALLERY_IMAGES]);
  assert.equal(GALLERY_IMAGES[0].alt, "Three Wolves — group photo");
  assert.equal(GALLERY_IMAGES[2].alt, "Three Wolves members on court");
  const m = clubPageMeta(BUILT_IN_BRAND, "Wolf Vision");
  assert.deepEqual(m, {
    miniGame: { title: "Mini Game — Round Robin | Three Wolves", description: "Three Wolves doubles round robin: teams, games and live standings." },
    casualPlay: { title: "Casual Play — Court Board | Three Wolves", description: "Three Wolves casual play: live courts, who's up next and the waiting queue." },
    gallery: { title: "Gallery — Three Wolves Badminton Club", description: "Photos from Three Wolves play days, shared by the club and its players." },
    profile: { title: "My Three Wolves" },
    label: { title: "Wolf Vision labelling | Three Wolves" },
  });
  const theme = resolveClubTheme(null, "three-wolves");
  assert.equal(theme.logoUrl, "/uploads/three-wolves-logo-transparent.svg");
});

test("another club: its own name and town, never Three Wolves' (en, vi and zh)", () => {
  assert.ok(!isThreeWolves(OTHER));
  assert.deepEqual(clubWordsOf(OTHER), { clubName: "One day or day one", city: "Quận 3, Thành phố Hồ Chí Minh", currency: "VND" });
  setClubWords(clubWordsOf(OTHER));
  try {
    const leaking: string[] = [];
    for (const ns of RENDERED) {
      const dict = messages[ns] as unknown as Record<string, Record<string, string>>;
      for (const lang of LANGS) {
        for (const key of Object.keys(dict.en)) {
          const s = translate(ns, lang, key as MessageKey<typeof ns>, VARS);
          assert.doesNotMatch(s, /\{(clubName|city)\}/, `${ns}.${lang}.${key} left a placeholder`);
          if (THREE_WOLVES.test(s)) leaking.push(`${ns}.${key}`);
        }
      }
    }
    // Only the keys the site shows on Three Wolves' site alone name it.
    assert.deepEqual([...new Set(leaking)].sort(), [...THREE_WOLVES_ONLY].map((k) => `site.${k}`).sort());
    // The Chinese the players' app reads for the same keys.
    for (const [key, text] of Object.entries({ ...zhNs.arena, ...zhNs.profile })) {
      if (!/\{clubName\}/.test(text as string)) continue;
      assert.doesNotMatch(format(text as string, VARS, "zh"), THREE_WOLVES, `zh ${key}`);
    }
  } finally {
    setClubWords({ clubName: "", city: "" });
  }
  assert.equal(translate("site", "en", "footer_copy"), "© 2026 {clubName} Badminton Club. All rights reserved.", "no club set: the placeholder stays");
});

test("another club: no Three Wolves logo, photos or page titles", () => {
  assert.equal(clubLogoUrl(OTHER), null);
  assert.equal(clubLogoUrl(OTHER, true), null);
  assert.equal(clubLogoUrl({ ...OTHER, emailLogoPath: "/uploads/clubs/x/logo.png", emailLogoDarkPath: "/uploads/clubs/x/logo.png" }), "/uploads/clubs/x/logo.png");
  const mine = { src: "/uploads/clubs/x/court.jpg" };
  assert.deepEqual(clubPhotos([...GALLERY_IMAGES, mine], OTHER), [mine]);
  for (const page of Object.values(clubPageMeta(OTHER, "Vision"))) {
    for (const s of Object.values(page)) assert.doesNotMatch(s, THREE_WOLVES);
  }
  assert.equal(clubPageMeta(OTHER, "Vision").profile.title, "My One day or day one");
  // The theme package draws no Three Wolves logo or art for a club that set none.
  const theme = resolveClubTheme(null, OTHER.slug);
  assert.equal(theme.logoUrl, null);
  assert.notEqual(theme.artSet, "three-wolves");
});

test("the town: the place without its country code, else the country's name", () => {
  assert.equal(cityOf("Christchurch, NZ", "NZ"), "Christchurch");
  assert.equal(cityOf("Quận 3, Thành phố Hồ Chí Minh, VN", "VN"), "Quận 3, Thành phố Hồ Chí Minh");
  assert.equal(cityOf("", "VN"), "Vietnam");
});

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

test("the visitor's pages name Three Wolves only where its own content is gated to its site", () => {
  // Each line is inside an isThreeWolves() branch: its venue's address, its reviews, the tracker's overlay line, its logo files.
  const allowed: Record<string, number> = {
    "components/Footer.tsx": 2,
    "components/Reviews.tsx": 1,
    "components/match-analyzer/host.tsx": 1,
    "context/club-site.ts": 1,
    // Another lane's file (the home-screen name), not this one's.
    "app/manifest.ts": 1,
  };
  const found: Record<string, number> = {};
  for (const dir of ["components", "app", "context"]) {
    for (const file of sourceFiles(join(WEB, dir))) {
      const rel = relative(WEB, file);
      if (/^(app\/api|app\/admin|components\/admin)\//.test(rel)) continue;
      for (const line of readFileSync(file, "utf8").split("\n")) {
        if (/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line)) continue;
        if (THREE_WOLVES_IN_CODE.test(line.replace(/\s\/\/ .*$/, ""))) found[rel] = (found[rel] ?? 0) + 1;
      }
    }
  }
  assert.deepEqual(found, allowed);
});

test("another club's donation text names its own currency, not NZD", () => {
  setClubWords(clubWordsOf(OTHER));
  try {
    for (const lang of LANGS) {
      for (const key of ["donate_amt_lbl", "donate_amt_error", "donate_pay_btn_pre"] as const) {
        const s = translate("site", lang, key, { min: "200", max: "500,000", symbol: "" });
        assert.doesNotMatch(s, /NZD|\{currency\}/, `site.${lang}.${key}`);
        assert.match(s, /VND/, `site.${lang}.${key}`);
      }
    }
  } finally {
    setClubWords({ clubName: "", city: "", currency: "" });
  }
});
