// What a club's spreadsheet can bring in, and the deterministic column
// matcher: the answer when the AI isn't configured or doesn't answer, and the
// floor the AI's answer is checked against. Pure.
import { foldForSearch } from "../text-fold.ts";

export const IMPORT_FIELDS = [
  "email",
  "first_name",
  "last_name",
  "full_name",
  "phone",
  "membership_plan",
  "membership_day",
  "membership_start",
  "membership_end",
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

/** A source column → our field, or null for "not imported". Keyed by the column's index. */
export type Mapping = (ImportField | null)[];

export type DateOrder = "dmy" | "mdy" | "ymd";
export type MappingHints = { dateOrder: DateOrder };

// Header words, folded (lower case, no accents, single spaces). English and
// Vietnamese, and the usual spreadsheet shorthands.
const SYNONYMS: Record<ImportField, readonly string[]> = {
  email: ["email", "e mail", "email address", "e mail address", "mail", "dia chi email", "thu dien tu"],
  first_name: ["first name", "firstname", "first", "given name", "given names", "forename", "preferred name", "ten"],
  last_name: ["last name", "lastname", "surname", "family name", "last", "ho"],
  full_name: ["name", "full name", "fullname", "member", "member name", "player", "player name", "ho va ten", "ho ten", "ten day du"],
  phone: ["phone", "mobile", "cell", "mobile phone", "phone number", "mobile number", "contact number", "tel", "telephone", "so dien thoai", "dien thoai", "sdt"],
  membership_plan: ["plan", "membership", "membership type", "membership plan", "type", "subscription", "goi", "loai thanh vien", "goi hoi vien"],
  membership_day: ["day", "night", "club night", "play day", "membership day", "ngay choi", "ngay"],
  membership_start: ["start", "start date", "joined", "date joined", "join date", "member since", "from", "valid from", "ngay bat dau", "ngay tham gia"],
  membership_end: ["end", "end date", "expiry", "expires", "expiry date", "expiration", "valid until", "renewal date", "paid until", "until", "to", "ngay het han", "het han"],
};

/**
 * Every word a member list's headings are made of: the matcher's own, and the
 * usual columns it doesn't take (notes, gender, ids...). A heading made only
 * of these is shown to the AI as written; anything else is masked.
 */
export const HEADING_WORDS: ReadonlySet<string> = new Set([
  ...Object.values(SYNONYMS).flatMap((list) => list.flatMap((s) => s.split(" "))),
  ...("name names member members player players first last given family middle preferred nickname surname full e mail email address addresses phone mobile cell tel " +
    "number no num id ids code date dates day days start end from to until expiry expires expiration joined join since valid paid renewal renew " +
    "plan type membership memberships subscription fee fees amount payment payments status level grade team division age gender sex dob birth birthday " +
    "of the and or in on at for by notes note comments comment remarks emergency contact contacts parent guardian next kin relationship " +
    "club night nights session sessions term season year month week weekly monthly quarterly annual casual paid unpaid yes no active " +
    "home work street city town suburb postcode post zip country region school class coach captain role position rating rank handicap " +
    "column total balance due owing receipt invoice ref reference hoc vien goi ngay bat dau het han ten ho va so dien thoai").split(" "),
].filter(Boolean));

const fold = (s: string) => foldForSearch(s).replace(/[^a-z0-9]+/g, " ").trim();

/** How well a header names a field: 3 exact, 2 starts or ends with it, 1 contains it, 0 not at all. */
function score(header: string, field: ImportField): number {
  const h = fold(header);
  if (!h) return 0;
  let best = 0;
  for (const s of SYNONYMS[field]) {
    if (h === s) return 3;
    if (s.length >= 4 && (h.startsWith(`${s} `) || h.endsWith(` ${s}`))) best = Math.max(best, 2);
    else if (s.length >= 5 && h.includes(s)) best = Math.max(best, 1);
  }
  return best;
}

const EMAILISH = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The best mapping by header words, then by what the cells look like (a column
 * of addresses is the email column, whatever it's called). Each field is used
 * at most once; full_name is dropped when first and last names are both there.
 */
export function matchByNames(headers: readonly string[], sample: readonly (readonly string[])[] = []): Mapping {
  const out: Mapping = headers.map(() => null);
  const pairs: { col: number; field: ImportField; s: number }[] = [];
  headers.forEach((h, col) => {
    for (const field of IMPORT_FIELDS) {
      const s = score(h, field);
      if (s > 0) pairs.push({ col, field, s });
    }
  });
  pairs.sort((a, b) => b.s - a.s || a.col - b.col);
  const used = new Set<ImportField>();
  for (const p of pairs) {
    if (out[p.col] || used.has(p.field)) continue;
    out[p.col] = p.field;
    used.add(p.field);
  }
  if (!used.has("email")) {
    const col = headers.findIndex((_, c) => out[c] === null && sample.length > 0 && sample.filter((r) => (r[c] ?? "").trim()).every((r) => EMAILISH.test((r[c] ?? "").trim())) && sample.some((r) => (r[c] ?? "").trim()));
    if (col >= 0) {
      out[col] = "email";
      used.add("email");
    }
  }
  if (used.has("first_name") && used.has("last_name")) {
    const c = out.indexOf("full_name");
    if (c >= 0) out[c] = null;
  }
  return out;
}

/** A mapping from elsewhere (the AI, the form), made safe: known fields only, each at most once, the right length. */
export function cleanMapping(raw: readonly unknown[], columns: number): Mapping {
  const out: Mapping = Array.from({ length: columns }, () => null);
  const used = new Set<string>();
  for (let c = 0; c < columns; c++) {
    const f = raw[c];
    if (typeof f === "string" && (IMPORT_FIELDS as readonly string[]).includes(f) && !used.has(f)) {
      out[c] = f as ImportField;
      used.add(f);
    }
  }
  return out;
}

/** Same header row → same signature: a saved mapping is offered again for the same spreadsheet. */
export function headerSignature(headers: readonly string[]): string {
  return headers.map((h) => fold(h)).join("|").slice(0, 2000);
}

/** The date order the sample's dates must be in: a first part above 12 means day first; a four-digit first part means year first. */
export function sniffDateOrder(values: readonly string[], fallback: DateOrder = "dmy"): DateOrder {
  let dayFirst = false;
  let monthFirst = false;
  for (const v of values) {
    const m = /^\s*(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})\s*$/.exec(v);
    if (!m) continue;
    if (m[1].length === 4) return "ymd";
    if (Number(m[1]) > 12) dayFirst = true;
    if (Number(m[2]) > 12) monthFirst = true;
  }
  if (monthFirst && !dayFirst) return "mdy";
  if (dayFirst) return "dmy";
  return fallback;
}
