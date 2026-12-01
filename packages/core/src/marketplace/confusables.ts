// Look-alike letters (Security review, whole branch, M1). Pure: no I/O.
//
// "zаlo" with a Cyrillic а, "Ζalo" with a Greek Ζ, or "teIegram" with a
// capital I for the l look like the words the contact and banned-item checks
// refuse, but aren't the same characters. Before those checks, the text is
// read with Unicode TR39's confusables for the Latin alphabet folded back:
// - In a word that mixes Latin letters with Cyrillic or Greek ones, each
//   Cyrillic or Greek look-alike is read as the Latin letter it imitates.
// - A word written only in Cyrillic or Greek look-alikes ("сосаіпе") is read
//   the same way. Most words of those languages have a letter with no Latin
//   twin ("Ρακέτα", "новая") and are left as they are; one that hasn't is read
//   as Latin, which only matters if it then spells a word the checks refuse.
// - A capital I right after a lower-case letter ("teIegram", "zaIo") is read
//   as an l.
// Vietnamese is Latin (with its own letters and diacritics), and Korean,
// Chinese and Japanese have no look-alikes here, so they read as typed.
// This is for matching only: what was typed is stored and shown as typed.

/** Cyrillic and Greek letters that look like a Latin one, from TR39's confusables (diacritics are taken off first). */
const LOOK_ALIKES: Readonly<Record<string, string>> = {
  // Cyrillic, lower case.
  а: "a", с: "c", в: "b", г: "r", ԁ: "d", е: "e", һ: "h", і: "i", ј: "j", к: "k", ӏ: "l", м: "m", н: "h", о: "o", п: "n",
  р: "p", ԛ: "q", ѕ: "s", т: "t", у: "y", ү: "y", ԝ: "w", х: "x", ь: "b", ѵ: "v",
  // Cyrillic, upper case.
  А: "A", В: "B", С: "C", Ԁ: "D", Е: "E", Н: "H", І: "I", Ј: "J", К: "K", Ӏ: "l", М: "M", О: "O", Р: "P", Ԛ: "Q",
  Ѕ: "S", Т: "T", У: "Y", Ү: "Y", Ԝ: "W", Х: "X", Ѵ: "V",
  // Greek, lower case.
  α: "a", γ: "y", ε: "e", ι: "i", κ: "k", ν: "v", ο: "o", ρ: "p", τ: "t", υ: "u", χ: "x", ω: "w", ϳ: "j",
  // The lunate sigma "ϲ", as NFKC gives it (the final sigma).
  ς: "c",
  // Greek, upper case.
  Α: "A", Β: "B", Ε: "E", Ζ: "Z", Η: "H", Ι: "I", Κ: "K", Μ: "M", Ν: "N", Ο: "O", Ρ: "P", Τ: "T", Υ: "Y", Χ: "X", Ϳ: "J",
};

const OTHER_SCRIPT = /[\p{Script=Cyrillic}\p{Script=Greek}]/u;
const LATIN = /\p{Script=Latin}/u;
const LETTER = /\p{L}/u;

/** A Cyrillic or Greek letter without its diacritics ("ό" is "ο"), as the look-alike table is keyed. */
const bare = (ch: string) => (OTHER_SCRIPT.test(ch) ? ch.normalize("NFD").replace(/\p{M}/gu, "") || ch : ch);

function foldWord(word: string): string {
  let out = word;
  if (OTHER_SCRIPT.test(out)) {
    const chars = [...out].map(bare);
    const letters = chars.filter((ch) => LETTER.test(ch));
    const mixed = letters.some((ch) => LATIN.test(ch));
    const allLookAlike = letters.every((ch) => !OTHER_SCRIPT.test(ch) || ch in LOOK_ALIKES);
    if (mixed || allLookAlike) out = chars.map((ch) => LOOK_ALIKES[ch] ?? ch).join("");
  }
  // "teIegram": a capital I after a lower-case letter is an l.
  return out.replace(/(?<=\p{Ll})I/gu, "l");
}

/**
 * The text with look-alike letters read as Latin (see the top of the file).
 * Format characters (zero-width) are dropped and compatibility forms
 * (full-width letters) composed first, so they can't hide a word.
 */
export function foldLookAlikes(text: string): string {
  return text
    .replace(/\p{Cf}/gu, "")
    .normalize("NFKC")
    .replace(/[\p{L}\p{M}\p{N}]+/gu, foldWord);
}
