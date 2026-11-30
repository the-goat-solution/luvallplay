// The contact-detail check (Marketplace plan, Global Constraints: "No contact
// details in listing text"). Pure: no I/O.
//
// Listings, questions and answers are public, and the only way two people
// reach each other is the contact button after a sale is agreed. So text that
// carries an email address, a phone number, a link, an @handle or a messaging
// app's name is refused. This is a first filter: reports and moderators catch
// what it misses (digits spelled out as words, letters spaced apart).
import { screenText, type WordLists } from "../social/screen.ts";

export type ContactKind = "email" | "phone" | "url" | "handle" | "app";

/**
 * Messaging apps and the words that hand out contact details, English and
 * Vietnamese, matched by Social's screen (whole words; case, diacritics and
 * look-alike digits folded: "Zal0" is "zalo", "sdt" is "sđt").
 */
const CONTACT_WORDS: WordLists = {
  reject: [
    "whatsapp", "whats app", "zalo", "messenger", "telegram", "viber", "signal",
    "facebook", "fb", "instagram", "insta", "wechat", "kakaotalk", "gmail", "hotmail",
    "phone number", "mobile number", "sđt", "số đt", "số điện thoại",
  ],
  hold: [],
};

/** Phrases where an app's name is the name of an item: "a messenger bag". */
const ITEM_NAMES = /\bmessenger\s+bags?\b|\btúi\s+messenger\b/giu;

const EMAIL =
  /[\p{L}\p{N}._%+-]+\s*(?:@|[([{]\s*at\s*[)\]}])\s*[\p{L}\p{N}-]+(?:(?:\.|\s*[([{]\s*dot\s*[)\]}]\s*)[\p{L}\p{N}-]+)*(?:\.|\s*[([{]\s*dot\s*[)\]}]\s*)\p{L}{2,}/iu;

/** Top-level domains people paste: the common ones, the region's countries, and link shorteners'. */
const TLDS = "com|net|org|info|biz|vn|nz|au|sg|us|uk|io|co|me|ly|gl|gg|to|app|dev|shop|store|site|online|link|page|xyz|tv|asia|club";
const URL_SCHEME = /\b(?:https?|ftp):\/\/|\bwww\s*\./i;
const DOMAIN = new RegExp(`(?:^|[^\\p{L}\\p{N}@._-])(?:[a-z0-9-]+(?:\\.|\\s*[([{]\\s*dot\\s*[)\\]}]\\s*))+(?:${TLDS})(?![\\p{L}\\p{N}])`, "iu");

/** "@name", not the "@" inside an email address or a word ("b@g"). */
const HANDLE = /(?:^|[^\p{L}\p{N}_.@])@[\p{L}_][\p{L}\p{N}_.]*[\p{L}\p{N}_]/u;

/**
 * A run of digits a phone number could be: digits joined by spaces, dashes,
 * dots or brackets (up to three of them between two digits), with an
 * optional "+" before.
 */
const DIGIT_RUN = /\+?\(?\d(?:[\s().\-–—]{0,3}\d)*/gu;

/** The plan's rule: seven or more digits in a run. */
const PHONE_DIGITS = 7;
/** The longest amount a listing can mention: 10.000.000 is the price limit, eight digits. */
const AMOUNT_DIGITS = 8;

/** Digits from any script and any width ("０９", "٠٩") as ASCII; zero-width characters gone. */
function asciiDigits(text: string): string {
  return text
    .replace(/\p{Cf}/gu, "")
    .normalize("NFKC")
    .replace(/\p{Nd}/gu, (d) => {
      if (d >= "0" && d <= "9") return d;
      // Decimal digits come in runs of ten, 0 to 9: count back to the run's 0.
      let cp = d.codePointAt(0)!;
      let value = 0;
      while (value < 9 && /\p{Nd}/u.test(String.fromCodePoint(cp - 1))) {
        cp--;
        value++;
      }
      return String(value);
    });
}

/** In a word that is digits and look-alike letters only ("O912", "l2"), the letters are digits. */
function lookAlikeDigits(text: string): string {
  return text.replace(/[\p{L}\p{N}]+/gu, (word) =>
    /\d/.test(word) && /^[0-9oOlI]+$/.test(word) ? word.replace(/[oO]/g, "0").replace(/[lI]/g, "1") : word,
  );
}

/** Numbers a listing has that look like a run of seven digits but aren't a phone. */
const AMOUNT = /^[1-9]\d{0,2}([. ])\d{3}(?:\1\d{3})*$/;
const isAmount = (text: string) => AMOUNT.test(text) && (text.match(/\d/g) ?? []).length <= AMOUNT_DIGITS;

function innocentRun(run: string, groups: string[]): boolean {
  const text = run.replace(/\s+/g, " ");
  // An amount grouped in thousands, no more than the price limit: "1.500.000", "1 500 000".
  if (isAmount(text)) return true;
  // A range of amounts: "2.500.000 - 3.000.000".
  const parts = text.split(/ ?[-–—] ?/);
  if (parts.length > 1 && parts.every(isAmount)) return true;
  // Two short numbers: a model and a year ("9900 - 2023"), a year and a count. A phone has more groups, or one long one.
  if (groups.length === 2 && groups.every((g) => g.length <= 4)) return true;
  // Years: "2024-2025", "2024 2025".
  if (groups.every((g) => /^(?:19|20)\d\d$/.test(g))) return true;
  // A date: "12/05/2024" isn't joined (no "/"), but "12.05.2024" and "12-05-2024" are.
  if (/^\d{1,2}([.-])\d{1,2}\1(?:19|20)\d\d$/.test(text)) return true;
  // Small numbers in a row: sizes "40 41 42 43". Not when it starts with 0: "09 12 34 56 78".
  if (groups.every((g) => g.length <= 2) && !groups[0]!.startsWith("0")) return true;
  return false;
}

function hasPhone(text: string): boolean {
  const spaced = lookAlikeDigits(text);
  for (const match of spaced.matchAll(DIGIT_RUN)) {
    let run = match[0].replace(/^\+?\(?/, "");
    // One or two digits glued to a letter are part of a model name ("G5 1.000.000", "4U 800"), not of a number.
    if (/\p{L}/u.test(spaced[match.index - 1] ?? "")) run = run.replace(/^\d{1,2}(?!\d)[\s().\-–—]*/, "");
    if (!run) continue;
    const groups = run.match(/\d+/g) ?? [];
    if (groups.join("").length < PHONE_DIGITS) continue;
    if (match[0].startsWith("+") || run.startsWith("0")) return true;
    if (!innocentRun(run, groups)) return true;
  }
  return false;
}

/**
 * The first kind of contact detail in the text, or null. Checks email
 * addresses (also "name (at) site (dot) com"), phone numbers (seven or more
 * digits in a run, allowing spaces, dashes, dots and brackets; full-width and
 * other scripts' digits too; "O" and "l" inside a number), links (a scheme,
 * "www." or a known domain ending), @handles and the messaging apps' names.
 */
export function contactDetail(text: string): ContactKind | null {
  const plain = asciiDigits(text);
  if (EMAIL.test(plain)) return "email";
  if (URL_SCHEME.test(plain) || DOMAIN.test(plain)) return "url";
  if (HANDLE.test(plain)) return "handle";
  if (hasPhone(plain)) return "phone";
  if (screenText(plain.replace(ITEM_NAMES, " "), CONTACT_WORDS) !== "ok") return "app";
  return null;
}
