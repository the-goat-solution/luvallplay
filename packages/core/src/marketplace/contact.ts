// The contact-detail check (Marketplace plan, Global Constraints: "No contact
// details in listing text"). Pure: no I/O.
//
// Listings, questions and answers are public, and the only way two people
// reach each other is the contact button after a sale is agreed. So text that
// carries an email address, a phone number, a link, an @handle or a messaging
// app's name is refused. This is a first filter: reports and moderators catch
// what it misses (digits spelled out as words, a phone number with no 0 or +
// written as an amount).
import { screenText, type WordLists } from "../social/screen.ts";
import { foldLookAlikes } from "./confusables.ts";

export type ContactKind = "email" | "phone" | "url" | "handle" | "app";

/**
 * Messaging apps and the words that hand out contact details, English and
 * Vietnamese, matched by Social's screen (whole words; case, diacritics and
 * look-alike digits folded: "Zal0" is "zalo", "sdt" is "sđt").
 */
const CONTACT_WORDS: WordLists = {
  reject: [
    "whatsapp", "whats app", "zalo", "za lo", "2alo", "messenger", "telegram", "viber", "vi ber", "signal",
    "facebook", "fb", "phây búc", "instagram", "insta", "tiktok", "tik tok", "wechat", "kakaotalk", "gmail", "hotmail",
    "what's app", "snapchat", "snap chat", "discord", "kakao", "kakao talk", "line id",
    "phone number", "mobile number", "sđt", "số đt", "số điện thoại",
  ],
  hold: [],
};

/** Phrases where an app's name is the name of an item: "a messenger bag". */
const ITEM_NAMES = /\bmessenger\s+bags?\b|\btúi\s+messenger\b/giu;

/** "@", "(at)", "[at]". */
const AT = String.raw`\s*@\s*|\s*[([{]\s*at\s*[)\]}]\s*`;
/** ".", "(dot)", and "." with spaces before it ("bit .ly"); "。" is NFKC's own full stop. */
const DOT = String.raw`\s*[.。]|\s*[([{]\s*dot\s*[)\]}]\s*`;
const EMAIL = new RegExp(String.raw`[\p{L}\p{N}._%+-]+(?:${AT})[\p{L}\p{N}-]+(?:(?:${DOT})[\p{L}\p{N}-]+)*(?:${DOT})\p{L}{2,}`, "iu");

/** Endings plain enough that "dot com", ",com" or "。com" can only mean a link. */
const PLAIN_TLDS = "com|net|org|edu|gov|vn|nz|io";
/** "an at yahoo dot com": "at" and "dot" as bare words, ending in a plain ending. */
const SPOKEN_EMAIL = new RegExp(
  String.raw`[\p{L}\p{N}._%+-]+(?:${AT}|\s+at\s+)[\p{L}\p{N}-]+(?:(?:${DOT}|\s+dot\s+)[\p{L}\p{N}-]+)*(?:${DOT}|\s+dot\s+)(?:${PLAIN_TLDS})(?![\p{L}\p{N}])`,
  "iu",
);
/** "anh@yahoo", "anh at gmail": an address at a mail provider, ending left off. */
const PROVIDER_EMAIL =
  /[\p{L}\p{N}._%+-]+(?:(?:\s*@\s*|\s*[([{]\s*at\s*[)\]}]\s*)(?:gmail|yahoo|ymail|hotmail|outlook|icloud|live|msn|aol|proton|protonmail)|\s+at\s+(?:gmail|yahoo|ymail|hotmail|outlook|icloud|protonmail))(?![\p{L}\p{N}])/iu;

/** Top-level domains people paste: the common ones, the region's countries, and link shorteners' and link-in-bio pages'. */
const TLDS = "com|net|org|info|biz|vn|nz|au|sg|us|uk|io|co|me|ly|gl|gg|gy|gd|to|ee|bio|ai|cc|ws|at|app|dev|shop|store|site|online|link|page|xyz|tv|asia|club";
const URL_SCHEME = /\b(?:https?|ftp):\/\/|\bwww\s*\./i;
const DOMAIN = new RegExp(String.raw`(?:^|[^\p{L}\p{N}@._-])(?:[a-z0-9-]+(?:${DOT}))+(?:${TLDS})(?![\p{L}\p{N}])`, "iu");
/** "example,com", "example，com". */
const COMMA_DOMAIN = new RegExp(String.raw`(?<![\p{L}\p{N}])[a-z0-9-]{2,}[,，](?:${PLAIN_TLDS})(?![\p{L}\p{N}])`, "iu");
/** A link shortener or link-in-bio host spaced out around its dot, with a path: "bit . ly / x". */
const SHORT_LINK =
  /(?<![\p{L}\p{N}])(?:bit|tinyurl|tiny|cutt|ow|rb|goo|is|t|m|wa|fb|zalo|linktr|lnk|beacons|linkin|msng|taplink|s)\s*[.。,]\s*(?:ly|com|ee|me|gl|gy|gd|bio|ai|link|id|at|cc)\s*\/\s*[\p{L}\p{N}]/iu;

/**
 * "ig: samlee", "fb: sam.lee", "line: samlee", "wa: samlee": a handle given
 * after an app's short name and a colon. ("line" and "wa" are ordinary words
 * without the colon: "line judge shoes".)
 */
const APP_HANDLE = /(?<![\p{L}\p{N}])(?:ig|insta|fb|tt|tiktok|zl|zalo|tele|tg|line|wa|snap|sc|kakao|kt)\s*[:：]\s*@?[\p{L}\p{N}_.]{2,}/iu;

/** "@name", not the "@" inside an email address or a word ("b@g"). */
const HANDLE = /(?:^|[^\p{L}\p{N}_.@])@[\p{L}_][\p{L}\p{N}_.]*[\p{L}\p{N}_]/u;

/** What may stand between two digits of a phone number: up to six of anything but a letter or a digit ("0912 | 345 | 678"). */
const JOINER = String.raw`[^\p{L}\p{N}]`;

/**
 * A run of digits a phone number could be: digits joined by up to six
 * spaces, dashes, dots, slashes, commas or other symbols between two digits,
 * with an optional "+" before.
 */
const DIGIT_RUN = new RegExp(String.raw`\+?\(?\d(?:${JOINER}{0,6}\d)*`, "gu");

/** The plan's rule: seven or more digits in a run. */
const PHONE_DIGITS = 7;
/** The longest amount a listing can mention: 10.000.000 is the price limit, eight digits. */
const AMOUNT_DIGITS = 8;

/** Invisible characters that aren't format characters: the braille blank and the Hangul fillers. */
const FILLERS = /[⠀ㅤᅟᅠﾠ]/gu;

/**
 * Digits from any script and any width ("０９", "٠٩") as ASCII. Zero-width
 * and other format characters, combining marks left over after NFKC (a
 * grapheme joiner, an underline) and invisible fillers are gone, so they
 * can't split a number or a word.
 */
function asciiDigits(text: string): string {
  return text
    .replace(/\p{Cf}/gu, "")
    .normalize("NFKC")
    .replace(/\p{M}/gu, "")
    .replace(FILLERS, "")
    .replace(/\p{Cf}/gu, "")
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

const digitCount = (text: string) => (text.match(/\d/g) ?? []).length;

/** An amount grouped in thousands with ".", "," or spaces, no more than the price limit: "1.500.000", "1 500 000". */
const AMOUNT = /^[1-9]\d{0,2}([., ])\d{3}(?:\1\d{3})*$/;
const isAmount = (text: string) => AMOUNT.test(text) && digitCount(text) <= AMOUNT_DIGITS;
/** The same, grouped with "." or "," only: one amount in a list of them. */
const GROUPED = /^[1-9]\d{0,2}([.,])\d{3}(?:\1\d{3})*$/;
const isGroupedAmount = (text: string) => GROUPED.test(text) && digitCount(text) <= AMOUNT_DIGITS;

/**
 * A price with its currency, which a phone number never has: a number not
 * starting with 0, of at most eight digits (grouped or not), with a mark
 * after it ("2500000đ", "1500000 dong", "1.500.000 VND") or "$" before it.
 * It must be the whole number: not the end of a longer run ("0912 345 678đ").
 */
const PRICE_NUMBER = String.raw`[1-9]\d{0,2}(?:([., ])\d{3}(?:\2\d{3})*)?|[1-9]\d{3,7}`;
const PRICE_AFTER = new RegExp(
  String.raw`(?<!\p{N}${JOINER}{0,6})(?<!\p{L})(${PRICE_NUMBER})\s?(?:vnđ|vnd|đồng|dong|đ|₫|d|k|nzd|usd|aud|sgd|\$)(?![\p{L}\p{N}])`,
  "giu",
);
const PRICE_BEFORE = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:nz|us|au|sg|a|s)?\$\s?(${PRICE_NUMBER})(?!${JOINER}{0,6}\d)`, "giu");

/** Prices with their currency, each made a word, so their digits aren't read as a phone. */
const withoutPrices = (text: string) => {
  const word = (price: string, number: string) => (digitCount(number) <= AMOUNT_DIGITS ? " price " : price);
  return text.replace(PRICE_AFTER, word).replace(PRICE_BEFORE, word);
};

function innocentRun(run: string, groups: string[]): boolean {
  const text = run.replace(/\s+/g, " ");
  // An amount grouped in thousands, no more than the price limit: "1.500.000", "1 500 000", "1,500,000".
  if (isAmount(text)) return true;
  // A round amount typed without grouping: "1500000". A phone number seldom ends in 000.
  if (/^[1-9]\d{6,7}$/.test(text) && text.endsWith("000")) return true;
  // A range of amounts: "2.500.000 - 3.000.000".
  const parts = text.split(/ ?[-–—] ?/);
  if (parts.length > 1 && parts.every(isAmount)) return true;
  // A list of amounts, or an amount and a count or a year: "100.000 200.000 300.000", "1.200.000 / 2", "2024\n1.500.000".
  const pieces = text.split(/[^\d.,]+/).map((p) => p.replace(/^[.,]+|[.,]+$/g, "")).filter(Boolean);
  if (pieces.some(isGroupedAmount) && pieces.every((p) => isGroupedAmount(p) || /^(?:19|20)\d\d$/.test(p) || /^[1-9]\d?$/.test(p))) return true;
  // Two short numbers, one a year: a model and a year ("9900 - 2023"), a year and a count. Two groups that aren't
  // ("9123 4567", "123 4567") are a phone written in two parts.
  if (groups.length === 2 && groups.every((g) => g.length <= 4) && groups.some((g) => /^(?:19|20)\d\d$/.test(g))) return true;
  // Years: "2024-2025", "2024 2025".
  if (groups.every((g) => /^(?:19|20)\d\d$/.test(g))) return true;
  // Small numbers in a row: sizes "40 41 42 43". Not when it starts with 0: "09 12 34 56 78".
  if (groups.every((g) => g.length <= 2) && !groups[0]!.startsWith("0")) return true;
  return false;
}

/** A date, "12.05.2024", "05/12/2024" or "5-12-2024", even one starting with 0; or a range of two ("15/11/2024 - 20/11/2024"). */
const DATE = /^\d{1,2}([./-])\d{1,2}\1(?:19|20)\d\d(?:\s*[-–—~]\s*\d{1,2}\1\d{1,2}\1(?:19|20)\d\d)?$/;

function hasPhone(text: string): boolean {
  const spaced = withoutPrices(lookAlikeDigits(text));
  for (const match of spaced.matchAll(DIGIT_RUN)) {
    let run = match[0].replace(/^\+?\(?/, "");
    // One or two digits glued to a letter are part of a model name ("G5 1.000.000", "4U 800"), not of a number.
    if (/\p{L}/u.test(spaced[match.index - 1] ?? "")) run = run.replace(new RegExp(String.raw`^\d{1,2}(?!\d)${JOINER}*`, "u"), "");
    if (!run) continue;
    const groups = run.match(/\d+/g) ?? [];
    if (groups.join("").length < PHONE_DIGITS) continue;
    if (DATE.test(run)) continue;
    if (match[0].startsWith("+") || run.startsWith("0")) return true;
    if (!innocentRun(run, groups)) return true;
  }
  return false;
}

/** Letters typed one at a time with spaces or dots between ("z a l o", "z.a.l.o"), as the word they spell. */
const SPACED_LETTERS = /(?<![\p{L}\p{N}])(?:[\p{L}\p{N}][\s.\-_*·]{1,3}){3,}[\p{L}\p{N}](?![\p{L}\p{N}])/gu;
export const joinSpacedLetters = (text: string) => text.replace(SPACED_LETTERS, (letters) => ` ${letters.replace(/[^\p{L}\p{N}]/gu, "")} `);

/** Digits glued to a word, apart from it ("zalo123" is "zalo 123"); a single look-alike digit ("zal0") stays. */
const unglueDigits = (text: string) => text.replace(/(\p{L})(\p{N}{2,})/gu, "$1 $2").replace(/(\p{N}{2,})(\p{L})/gu, "$1 $2");

function hasAppName(text: string): boolean {
  const plain = text.replace(ITEM_NAMES, " ");
  return [plain, unglueDigits(plain), joinSpacedLetters(plain)].some((t) => screenText(t, CONTACT_WORDS) !== "ok");
}

/**
 * The first kind of contact detail in the text, or null. Checks email
 * addresses (also "name (at) site (dot) com", "name at site dot com",
 * "name@gmail"), links (a scheme, "www.", a known domain ending, "site,com",
 * "bit . ly / x"), @handles and "ig: name", phone numbers (seven or more
 * digits in a run, up to six symbols or spaces between two digits; full-width
 * and other scripts' digits too; "O" and "l" inside a number; combining marks
 * and invisible fillers ignored; prices with their currency left out), and
 * the messaging apps' names (also spelled "z a l o", "zalo123"). Cyrillic and
 * Greek look-alike letters, and a capital I for an l, are read as the Latin
 * letters they imitate ("zаlo", "Ζalo", "teIegram": confusables.ts).
 */
export function contactDetail(text: string): ContactKind | null {
  const plain = foldLookAlikes(asciiDigits(text));
  if (EMAIL.test(plain) || SPOKEN_EMAIL.test(plain) || PROVIDER_EMAIL.test(plain)) return "email";
  if (URL_SCHEME.test(plain) || DOMAIN.test(plain) || COMMA_DOMAIN.test(plain) || SHORT_LINK.test(plain)) return "url";
  if (HANDLE.test(plain) || APP_HANDLE.test(plain)) return "handle";
  if (hasPhone(plain)) return "phone";
  if (hasAppName(plain)) return "app";
  return null;
}
