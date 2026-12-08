// Tags: naming a person inside a post or a comment (build sheet item C4).
// Pure: no I/O. The server and the players' app both read this, so the words
// a person types, the words the server stores and the words the app draws are
// one grammar.
//
// A tag is a TOKEN in the stored words: "@{" + the person's PUBLIC id + "}".
// The token never holds a name (a name can change, and a client could make
// one up) and never holds an account id. The server finds the tokens in what
// was written, checks every person (lib/social/tags.ts), keeps a social_tags
// row for each, and sends the words back with the tokens as they are plus the
// people they name, whose display names it reads at that moment. A token with
// no tag behind it (the person took the tag off, or isn't visible to this
// reader) is drawn as a plain "@" and a word for "someone", never a link.
//
// Who may be tagged is the server's call (profileVisibleSql, a Social club in
// common, no block, suspension or club ban). Nothing here decides that.

/** The most people one post, or one comment, may tag. */
export const MAX_TAGS = 10;

/** One tag token: "@{" + 12 letters or digits + "}". Global: only use it through String.matchAll / replace. */
const TOKEN = /@\{([0-9A-Za-z]{12})\}/g;

/** What a token counts for against a post's or comment's character limit. */
export const TAG_TOKEN_LENGTH = 15;

/** The token for a public id. */
export function tagToken(publicId: string): string {
  if (!/^[0-9A-Za-z]{12}$/.test(publicId)) throw new Error("tagToken: not a public id");
  return `@{${publicId}}`;
}

/** The public ids tagged in these words, in the order they first appear, each once. */
export function tagsIn(body: string): string[] {
  const seen = new Set<string>();
  for (const m of body.matchAll(TOKEN)) seen.add(m[1]!);
  return [...seen];
}

/** The words with a space in place of each token, for the word screen: a random id must never read as a word. */
export function withoutTags(body: string): string {
  return body.replace(TOKEN, " ");
}

export type TagPart = { type: "text"; text: string } | { type: "tag"; publicId: string };

/** The words split into text and tags, in order. Joining the parts (a tag as its token) gives the words back. */
export function tagParts(body: string): TagPart[] {
  const parts: TagPart[] = [];
  let last = 0;
  for (const m of body.matchAll(TOKEN)) {
    const at = m.index ?? 0;
    if (at > last) parts.push({ type: "text", text: body.slice(last, at) });
    parts.push({ type: "tag", publicId: m[1]! });
    last = at + m[0].length;
  }
  if (last < body.length) parts.push({ type: "text", text: body.slice(last) });
  return parts;
}

/**
 * The words as one plain line, for a notice or a preview: each tag as
 * "@Name" when `names` knows the person, "@" and `someone` when it doesn't.
 */
export function plainWords(body: string, names: ReadonlyMap<string, string>, someone: string): string {
  return body.replace(TOKEN, (_all, id: string) => `@${names.get(id) ?? someone}`);
}

/** A person picked in the box: the public id the search gave and the name it showed (the box shows "@Name"). */
export type Picked = { publicId: string; displayName: string };

const isWordChar = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);

/** Where a picked person's "@Name" stands in the words the box holds. */
export type PickSpan = { start: number; end: number; publicId: string };

/**
 * The places in the box's words where a picked person's "@Name" stands: each person picked takes the next "@Name"
 * that is still plain text and ends at the end of a word (so "@Lin" never takes the start of "@Linh"). A pick whose
 * "@Name" was deleted or edited away has no span. In order of position. The box draws these highlighted, and
 * toTokens turns them into tokens: one rule, so what a person sees tagged is exactly what is sent.
 */
export function pickSpans(text: string, picks: readonly Picked[]): PickSpan[] {
  // Longest names first, so "@Linh Tran" is found before "@Linh".
  const order = picks.map((p, i) => ({ p, i })).sort((a, b) => b.p.displayName.length - a.p.displayName.length || a.i - b.i);
  const spans: PickSpan[] = [];
  for (const { p } of order) {
    const needle = `@${p.displayName}`;
    let from = 0;
    for (;;) {
      const at = text.indexOf(needle, from);
      if (at < 0) break;
      const end = at + needle.length;
      const taken = spans.some((s) => at < s.end && end > s.start);
      if (!taken && !isWordChar(text[end]) && !isWordChar(text[at - 1])) {
        spans.push({ start: at, end, publicId: p.publicId });
        break;
      }
      from = at + 1;
    }
  }
  return spans.sort((a, b) => a.start - b.start);
}

/**
 * What the box holds ("hi @Linh") as the words to send ("hi @{Ab3…}"): each span from pickSpans becomes its token.
 * The server checks every token again; this only saves a person from typing ids.
 */
export function toTokens(text: string, picks: readonly Picked[]): { body: string; tagged: string[] } {
  let body = text;
  for (const s of [...pickSpans(text, picks)].reverse()) body = `${body.slice(0, s.start)}${tagToken(s.publicId)}${body.slice(s.end)}`;
  return { body, tagged: tagsIn(body) };
}

/**
 * Backspace (or Delete) beside a tag takes the whole tag, as on Facebook: the span the caret touches at its end
 * (Backspace) or at its start (Delete), or null. `selection` is true when text is selected: then the browser's own
 * delete is right.
 */
export function tagToDelete(spans: readonly PickSpan[], caret: number, key: "Backspace" | "Delete", selection: boolean): PickSpan | null {
  if (selection) return null;
  return spans.find((s) => (key === "Backspace" ? caret === s.end : caret === s.start)) ?? null;
}
