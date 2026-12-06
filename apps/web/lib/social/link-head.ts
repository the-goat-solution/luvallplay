// Reading a link preview's words from the top of a page (build sheet item C8c). Pure: bytes in, words out.
//
// - Only <head> is read: the page is cut at </head> or <body, comments, scripts and styles are dropped, and only
//   <title> and <meta> tags are looked at. Nothing is run and no HTML is kept: what comes out is plain text, which
//   the app draws as text (React escapes it), never as markup.
// - The title: og:title, else twitter:title, else <title>. The site's name: og:site_name, else application-name.
//   No description and no image (see c8c-security-notes.md: an image would be a second fetch of a third party's
//   choosing, shown without the photo checks every other picture passes).
// - The bytes' charset: the Content-Type header's, else a <meta charset> in the first 1024 bytes, else UTF-8; a
//   charset this runtime doesn't know is read as UTF-8, and bytes that aren't valid become U+FFFD.
// - Text is tidied: entities decoded, control characters, direction overrides and invisible characters taken out,
//   spaces collapsed, and cut to a length (a title to 200 characters, a site name to 60).
// - The host a card shows (displayHost): an international name is shown in its own letters only when they can't be
//   mistaken for another name's (one script per label, from a short list); otherwise in its xn-- form.
import { domainToUnicode } from "node:url";

export const TITLE_MAX = 200;
export const SITE_MAX = 60;

export type HeadWords = { title: string | null; siteName: string | null };

/** The charset named by a Content-Type header, or null. */
function headerCharset(contentType: string): string | null {
  const m = /;\s*charset\s*=\s*"?([A-Za-z0-9._:-]{1,40})"?/i.exec(contentType);
  return m ? m[1]!.toLowerCase() : null;
}

/** The charset a <meta> in the first 1024 bytes names, or null. Read as Latin-1: every HTML charset keeps ASCII as ASCII. */
function metaCharset(bytes: Buffer): string | null {
  const start = bytes.subarray(0, 1024).toString("latin1");
  const m = /<meta[^>]+charset\s*=\s*["']?\s*([A-Za-z0-9._:-]{1,40})/i.exec(start);
  if (!m) return null;
  const label = m[1]!.toLowerCase();
  // A page can't truly say it is UTF-16 in ASCII bytes: the HTML standard reads that as UTF-8.
  return label.startsWith("utf-16") ? "utf-8" : label;
}

/** The page's bytes as text, in its charset (UTF-8 when unknown or unsupported). Never throws. */
export function decodePage(bytes: Buffer, contentType: string): string {
  const label = headerCharset(contentType) ?? metaCharset(bytes) ?? "utf-8";
  try {
    return new TextDecoder(label, { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  }
}

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’",
  ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", middot: "·", bull: "•", copy: "©", reg: "®", trade: "™", euro: "€", pound: "£",
};

/** HTML character references in text, decoded. One not in the short list stays as written. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[A-Za-z]{2,8});/g, (whole, ref: string) => {
    if (ref[0] === "#") {
      const code = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      // Not a character, a surrogate, or NUL: the replacement character, as a browser shows it.
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "�";
      return String.fromCodePoint(code);
    }
    return NAMED[ref.toLowerCase()] ?? whole;
  });
}

// Control characters, bidirectional overrides and isolates, and invisible characters that only hide or reorder
// text. Joiners (U+200C, U+200D) stay: some scripts and emoji need them.
const HIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F؜​‎‏‪-‮⁠-⁤⁦-⁩﻿￹-￻]/g;

/** Plain, one-line text of at most `max` characters (code points), or null when nothing is left. */
export function tidyText(raw: string | null | undefined, max: number): string | null {
  if (raw === null || raw === undefined) return null;
  const text = decodeEntities(raw).replace(HIDDEN, "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const points = [...text];
  return points.length > max ? `${points.slice(0, max - 1).join("").trimEnd()}…` : text;
}

const ATTR = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function attributes(tag: string): Map<string, string> {
  const out = new Map<string, string>();
  const inner = tag.replace(/^<meta\b/i, "").replace(/\/?>$/, "");
  for (const m of inner.matchAll(ATTR)) {
    const name = m[1]!.toLowerCase();
    if (!out.has(name)) out.set(name, m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

/** The title and site name in a page's <head>. */
export function readHead(html: string): HeadWords {
  // Only the head: nothing after </head> or the start of <body> is looked at.
  const end = html.search(/<\/head\s*>|<body[\s>]/i);
  let head = end >= 0 ? html.slice(0, end) : html;
  // Comments, scripts and styles may hold anything, tags included: out before any tag is read.
  head = head
    .replace(/<!--[\s\S]*?(-->|$)/g, " ")
    .replace(/<script\b[\s\S]*?(<\/script\s*>|$)/gi, " ")
    .replace(/<style\b[\s\S]*?(<\/style\s*>|$)/gi, " ")
    .replace(/<noscript\b[\s\S]*?(<\/noscript\s*>|$)/gi, " ");
  const meta = new Map<string, string>();
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attributes(m[0]);
    const key = (a.get("property") ?? a.get("name") ?? "").toLowerCase();
    const content = a.get("content");
    if (key && content !== undefined && !meta.has(key)) meta.set(key, content);
  }
  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(head)?.[1] ?? null;
  const title = tidyText(meta.get("og:title"), TITLE_MAX) ?? tidyText(meta.get("twitter:title"), TITLE_MAX) ?? tidyText(titleTag, TITLE_MAX);
  const siteName = tidyText(meta.get("og:site_name"), SITE_MAX) ?? tidyText(meta.get("application-name"), SITE_MAX);
  return { title, siteName };
}

// Letters a label may show in its own form, by group. A label whose letters are all in ONE group is shown as it is
// (Vietnamese, French, German … names; Chinese, Japanese, Korean names); anything else (Cyrillic, Greek, a mix, IPA
// letters that look like Latin ones) is shown as xn--…, as browsers do for names that could pass for another.
const LATIN = /^[a-z0-9\-À-ÖØ-öø-ſƠơƯưẠ-ỹ]+$/u;
const CJK = /^[0-9\-\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}ー]+$/u;

/** The host as a card shows it: without "www.", each international label in its own letters only when safe. */
export function displayHost(host: string): string {
  const labels = host.toLowerCase().replace(/^www\./, "").split(".");
  return labels
    .map((label) => {
      if (!label.startsWith("xn--")) return label;
      const own = domainToUnicode(label);
      if (!own || own === label) return label;
      return LATIN.test(own) || CJK.test(own) ? own : label;
    })
    .join(".");
}
