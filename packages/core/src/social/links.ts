// Links in a post's words (build sheet item C8, part c: link previews). Pure: no I/O. The server and the players'
// app both read this, so the link the composer previews is the link the server previews.
//
// - firstLink: the first https link in the words, as the person typed it (trailing punctuation left off). Only
//   https: an http link, or anything else, never gets a preview (it is still plain text in the words).
// - normaliseLink: the one form a link is fetched, cached and opened by, or null for a link that is never
//   previewed: not https, a name and password in it, a port other than 443, an IP address or an internal name
//   (localhost, .local, .internal and the like) instead of a public host name, or longer than LINK_MAX. The
//   fragment (#…) and well-known tracking parameters (utm_*, fbclid, gclid, …) are taken off, so the same page
//   is one cache entry and the card's link doesn't carry them.
//
// Whether the host is really public is decided again on the server, on every connection, by the addresses its
// name resolves to (apps/web/lib/social/link-fetch.ts): a name check alone is never enough.

/** The longest link that gets a preview, in characters. */
export const LINK_MAX = 2048;

// Characters a link runs over: anything but spaces, quotes, angle brackets, braces (a tag token starts "@{") and a
// few others that never appear unescaped in a real link.
const LINK = /https:\/\/[^\s<>"'`{}|\\^]+/i;
// What a sentence puts after a link: never part of it.
const TRAILING = /[.,;:!?'"*_~@…»”’)\]]$/;

/** The first https link in these words, as typed (without the punctuation that ends a sentence), or null. */
export function firstLink(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const m = LINK.exec(text);
  if (!m) return null;
  let link = m[0];
  // A closing bracket is the link's own only when the link opened one ("…/Foo_(bar)").
  while (TRAILING.test(link)) {
    const last = link[link.length - 1]!;
    if (last === ")" && count(link, "(") >= count(link, ")")) break;
    if (last === "]" && count(link, "[") >= count(link, "]")) break;
    link = link.slice(0, -1);
  }
  return link.length > "https://".length && link.length <= LINK_MAX ? link : null;
}

const count = (s: string, ch: string) => s.split(ch).length - 1;

// Query parameters that only say where a click came from. Taken off before a link is fetched, cached or shown.
const TRACKING = /^(utm_[a-z0-9_]+|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|twclid|ttclid|li_fat_id|mc_cid|mc_eid|igshid|igsh|yclid|_hsenc|_hsmi|mkt_tok|oly_anon_id|oly_enc_id|vero_id|vero_conv|ref_src|ref_url|_ga|_gl)$/i;

// Top-level names that never reach the public internet, or are reserved for tests and examples.
const INTERNAL_TLDS = new Set(["localhost", "local", "localdomain", "internal", "intranet", "lan", "home", "corp", "private", "test", "invalid", "example", "arpa", "onion", "alt"]);

/**
 * Whether a host (already lower case and in its ASCII form, as the URL parser gives it) is a public-looking NAME:
 * not an IP address in any spelling, at least two labels, each a valid DNS label, and a top-level name that is not a
 * number and not internal. The shape only: the server checks every address the name resolves to.
 */
export function isPublicHostName(host: string): boolean {
  if (!host || host.length > 253 || host.endsWith(".")) return false;
  // An IPv6 literal keeps its brackets; an IPv4 one (the parser has already turned 0x7f.1 and 2130706433 into
  // dotted form) is all digits and dots.
  if (host.startsWith("[") || /^[0-9.]+$/.test(host)) return false;
  const labels = host.split(".");
  if (labels.length < 2) return false;
  if (labels.some((l) => l.length > 63 || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(l))) return false;
  const tld = labels[labels.length - 1]!;
  return !/^\d+$/.test(tld) && !INTERNAL_TLDS.has(tld);
}

export type NormalLink = {
  /** The link as it is fetched, cached (the key) and opened: https, no fragment, no tracking parameters. */
  url: string;
  /** Its host, lower case, ASCII (an international name stays in its xn-- form here). */
  host: string;
};

// This package compiles without the DOM or Node typings, so the one part of the standard URL parser it uses is named
// here. At run time it is the platform's own `URL` (browser, Node and the edge all have it).
interface ParsedUrl {
  protocol: string;
  username: string;
  password: string;
  port: string;
  hostname: string;
  hash: string;
  search: string;
  searchParams: { keys(): Iterable<string>; delete(name: string): void };
  toString(): string;
}
declare const URL: new (input: string) => ParsedUrl;
const ParsedUrl = URL;


/** The link in its one form, or null when it never gets a preview (see the top of the file). */
export function normaliseLink(raw: unknown): NormalLink | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text || text.length > LINK_MAX) return null;
  let u: ParsedUrl;
  try {
    u = new ParsedUrl(text);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  if (u.port !== "" && u.port !== "443") return null;
  const host = u.hostname.toLowerCase();
  if (!isPublicHostName(host)) return null;
  u.hash = "";
  const keys = [...u.searchParams.keys()];
  if (keys.some((k) => TRACKING.test(k))) {
    for (const k of keys) if (TRACKING.test(k)) u.searchParams.delete(k);
    if ([...u.searchParams.keys()].length === 0) u.search = "";
  }
  const url = u.toString();
  return url.length <= LINK_MAX ? { url, host } : null;
}
