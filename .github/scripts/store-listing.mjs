// Reads docs/store/app-store-en.md and app-store-vi.md (the source of truth for
// the App Store listing) into the fields App Store Connect takes, and checks
// every length limit. No network and no credentials: the dry run of the Store
// listing workflow works locally with `node .github/scripts/asc-store-listing.mjs`.
//
// A field is a "## Heading (max N)" followed by a fenced block; the URLs are
// one block of "Support URL:", "Marketing URL:" and "Privacy URL:" lines.
import { readFileSync } from "node:fs";

/** App Store Connect's limits (apps/native/tests/store-listing.test.ts checks the docs against these too). */
export const ASC_LIMITS = { name: 30, subtitle: 30, promo: 170, desc: 4000, keywords: 100, whatsNew: 4000 };

/** Each language's headings, and the App Store Connect locale it goes to. en → the primary language (English (U.S.) in app-store-en.md). */
export const LISTINGS = {
  en: {
    file: "app-store-en.md",
    locale: "en-US",
    heads: { name: /^Name/, subtitle: /^Subtitle/, promo: /^Promotional/, desc: /^Description/, keywords: /^Keywords/, whatsNew: /^What's new/ },
  },
  vi: {
    file: "app-store-vi.md",
    locale: "vi",
    heads: { name: /^Tên/, subtitle: /^Phụ đề/, promo: /^Văn bản quảng bá/, desc: /^Mô tả/, keywords: /^Từ khóa/, whatsNew: /^Có gì mới/ },
  },
};

/** Characters as people see them (Vietnamese letters with marks count one). */
export const len = (s) => [...s.normalize("NFC")].length;
/** Apple counts the keywords field in UTF-8 bytes. */
export const bytes = (s) => Buffer.byteLength(s.normalize("NFC"), "utf8");

/** The code blocks of a listing by heading: Map("Name (max 30)" → text). */
export function blocks(markdown) {
  const out = new Map();
  for (const m of markdown.matchAll(/^## (.+)\n```[a-z]*\n([\s\S]*?)\n```/gm)) out.set(m[1], m[2]);
  return out;
}

/** One language's listing as the App Store Connect fields. Throws when a field or the URL block is missing. */
export function parseListing(markdown, heads) {
  const all = blocks(markdown);
  const pick = (key) => {
    for (const [heading, text] of all) if (heads[key].test(heading)) return text;
    throw new Error(`no block under a heading matching ${heads[key]}`);
  };
  const urls = markdown.match(/Support URL:\s+(\S+)\s*\nMarketing URL:\s+(\S+)\s*\nPrivacy URL:\s+(\S+)/);
  if (!urls) throw new Error("the Support URL / Marketing URL / Privacy URL block is missing");
  return {
    name: pick("name"),
    subtitle: pick("subtitle"),
    promotionalText: pick("promo"),
    description: pick("desc"),
    keywords: pick("keywords"),
    whatsNew: pick("whatsNew"),
    supportUrl: urls[1],
    marketingUrl: urls[2],
    privacyUrl: urls[3],
  };
}

/** The problems of one listing (an empty list means it is good to send). */
export function validateListing(l) {
  const problems = [];
  const chars = [
    ["name", l.name, ASC_LIMITS.name],
    ["subtitle", l.subtitle, ASC_LIMITS.subtitle],
    ["promotionalText", l.promotionalText, ASC_LIMITS.promo],
    ["description", l.description, ASC_LIMITS.desc],
    ["whatsNew", l.whatsNew, ASC_LIMITS.whatsNew],
  ];
  for (const [field, text, max] of chars) {
    if (!text || !len(text)) problems.push(`${field} is empty`);
    else if (len(text) > max) problems.push(`${field} is ${len(text)} characters (max ${max})`);
  }
  if (!l.keywords) problems.push("keywords is empty");
  else if (bytes(l.keywords) > ASC_LIMITS.keywords) problems.push(`keywords is ${bytes(l.keywords)} bytes (max ${ASC_LIMITS.keywords})`);
  else if (/,\s|\s,|\n/.test(l.keywords)) problems.push("keywords must be comma-separated with no spaces around the commas, on one line");
  for (const f of ["supportUrl", "marketingUrl", "privacyUrl"]) if (!/^https:\/\/\S+$/.test(l[f] ?? "")) problems.push(`${f} is not an https URL`);
  return problems;
}

/** Reads and validates every language from a docs/store folder: { en: { locale, listing, problems }, vi: … }. */
export function loadListings(dir, read = (p) => readFileSync(p, "utf8")) {
  const out = {};
  for (const [lang, def] of Object.entries(LISTINGS)) {
    const listing = parseListing(read(`${dir}/${def.file}`), def.heads);
    out[lang] = { locale: def.locale, listing, problems: validateListing(listing) };
  }
  return out;
}
