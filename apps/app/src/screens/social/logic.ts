// Social's pure parts: what social.me means for a screen, a post in words,
// and the feed's pages after an action. No React, no API: tested on their
// own (tests/social.test.ts).
import type { ResponseOf } from "@luvallplay/api/contract";
import type { SocialKey } from "@luvallplay/i18n/social";
import type { SocialTagsKey } from "@luvallplay/i18n/social-tags";
import { cleanText, plainWords } from "@luvallplay/core/social";

export type SocialMe = ResponseOf<"social.me">;
export type FeedPage = ResponseOf<"social.feed">;
export type Post = FeedPage["posts"][number];
export type Comment = ResponseOf<"social.comments">["comments"][number];
export type Person = ResponseOf<"social.profile">["profile"];
/** A person tagged in a post's or comment's words. */
export type Tag = NonNullable<Post["tags"]>[number];
/** The feed as an infinite query holds it. */
export type FeedPages = { pages: FeedPage[]; pageParams: unknown[] };
/** Community's filter: every post the person may see ("all"), or only their own clubs' ("club"). */
export type FeedScope = "all" | "club";
/** Who a post is for: its club's members ("club", the default) or everyone on Luvallplay with Community. */
export type PostVisibility = "club" | "everyone";

/** The filter as this device kept it: anything but "club" is "all" (the default). */
export function parseScope(value: string | null | undefined): FeedScope {
  return value === "club" ? "club" : "all";
}

/** What the feed asks for: "all" is the default and isn't sent; with clubs named (the Home card), the clubs decide. */
export function feedQuery(scope: FeedScope, club: string | undefined): { club?: string; scope?: "club" } {
  if (club) return { club };
  return scope === "club" ? { scope } : {};
}

/** The post's visibility as sent to the server: "club" is the default, so it is left out (older servers know no other). */
export function postVisibilityField(visibility: PostVisibility): { visibility?: "everyone" } {
  return visibility === "everyone" ? { visibility } : {};
}

/** A post the author shared with everyone (older servers say nothing: their posts are the club's). */
export function isForEveryone(post: Pick<Post, "visibility">): boolean {
  return post.visibility === "everyone";
}
export type SocialT = (key: SocialKey, vars?: Record<string, string | number>) => string;

/**
 * What a screen shows: "off" (no access: nothing of Social anywhere; a deep
 * link goes Home), "loading", "error", "suspended", "join" (no profile),
 * "rules" (joined under older rules: agree again), "on".
 */
export type SocialState = "loading" | "off" | "error" | "suspended" | "join" | "rules" | "on";

export function socialState(me: SocialMe | undefined, error: unknown): SocialState {
  if (me) {
    if (me.access === "suspended") return "suspended";
    if (!me.profile) return "join";
    return me.rulesCurrent ? "on" : "rules";
  }
  if (!error) return "loading";
  return (error as { status?: number }).status === 404 ? "off" : "error";
}

/** Up to two letters for a person's picture (pictures are initials only for now). */
export function personInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w));
  return words.slice(0, 2).map((w) => [...w][0].toLocaleUpperCase()).join("") || "?";
}

/** The name the join screen starts with: first name and last initial ("Mia M."), within the 40-character limit. */
export function defaultDisplayName(first: string, last: string): string {
  const f = first.trim();
  const l = [...last.trim()][0];
  const name = f && l ? `${f} ${l.toLocaleUpperCase()}.` : f;
  return [...name].slice(0, 40).join("");
}

/** What is wrong with a display name as the server checks its length (characters, not UTF-16 units), or null. */
export function nameProblem(name: string, limit: number): "err_name_required" | "err_name_too_long" | null {
  const n = name.trim();
  return !n ? "err_name_required" : textLength(n) > limit ? "err_name_too_long" : null;
}

/** A score as the club writes it: en dashes between the points ("21–17, 19–21"). */
export function scoreText(score: string): string {
  return score.replace(/(\d)\s*-\s*(\d)/g, "$1–$2");
}

/** Who played and how it went: "Sam and Tui beat Alex and Kim", "Sam won a match". Only names the person can see. */
export function matchLine(post: Post, t: SocialT): string {
  const m = post.match;
  const who = m?.partner ? t("pair", { a: post.author.displayName, b: m.partner }) : post.author.displayName;
  const named = (m?.opponents ?? []).filter((n): n is string => !!n);
  const them =
    named.length >= 2 ? t("pair", { a: named[0], b: named[1] }) : named.length === 1 && (m?.opponents.length ?? 0) > 1 ? t("with_partner", { name: named[0] }) : named[0];
  if (them) return t(m?.won ? "match_beat" : "match_lost_to", { who, them });
  return t(m?.won ? "match_won" : "match_played", { who });
}

/** One line for the Home card: "Sam beat Alex 21–17, 21–19", "Tui reached Gold", "Sam: Good games". */
export function postLine(post: Post, t: SocialT, rank: (index: number) => string): string {
  if (post.kind === "match") return [matchLine(post, t), post.match?.score ? scoreText(post.match.score) : ""].filter(Boolean).join(" ");
  if (post.kind === "rank_up") return t("rank_up", { who: post.author.displayName, rank: rank(post.rankIndex ?? 0) });
  return post.body ? `${post.author.displayName}: ${bodyLine(post)}` : post.author.displayName;
}

/** How long ago, short: "just now", "5 min", "2 h", "yesterday", then the date in the person's way of writing it. */
export function ago(iso: string, now: number, t: SocialT, locale: string): string {
  const at = Date.parse(iso);
  const s = Math.max(0, (now - at) / 1000);
  if (s < 60) return t("time_now");
  if (s < 3600) return t("time_min", { n: Math.floor(s / 60) });
  if (s < 24 * 3600) return t("time_h", { n: Math.floor(s / 3600) });
  if (s < 48 * 3600) return t("time_yesterday");
  const d = new Date(at);
  return d.toLocaleDateString(locale, new Date(now).getFullYear() === d.getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}

/**
 * The feed's `club` filter for some clubs: undefined for every club; null for
 * none at all (nothing to ask for; an empty filter must never mean everything).
 */
export function feedClubParam(clubs: readonly string[] | undefined): string | undefined | null {
  if (!clubs) return undefined;
  if (clubs.length === 0) return null;
  return [...new Set(clubs)].sort().join(",");
}

function mapPosts(data: FeedPages | undefined, f: (posts: Post[]) => Post[]): FeedPages | undefined {
  return data && { ...data, pages: data.pages.map((p) => ({ ...p, posts: f(p.posts) })) };
}

/** After blocking someone: none of their posts in any page. */
export function withoutAuthor(data: FeedPages | undefined, publicId: string): FeedPages | undefined {
  return mapPosts(data, (posts) => posts.filter((p) => p.author.publicId !== publicId));
}

/** After deleting a post. */
export function withoutPost(data: FeedPages | undefined, id: number): FeedPages | undefined {
  return mapPosts(data, (posts) => posts.filter((p) => p.id !== id));
}

/** Kudos as the server now counts them. */
export function withKudos(data: FeedPages | undefined, id: number, k: { kudos: number; kudosByMe: boolean }): FeedPages | undefined {
  return mapPosts(data, (posts) => posts.map((p) => (p.id === id ? { ...p, ...k } : p)));
}

/**
 * The line under a post that says who gave kudos, as Facebook does: "You, Anna and 3 others". Up to two names (the
 * person's own first, as "You", then the newest others the server named), then how many more. No names to give (an older
 * server, or only people this reader can't see) falls back to the plain count. Null when there are no kudos.
 */
export function kudosLine(post: Pick<Post, "kudos" | "kudosByMe" | "kudosBy">, t: SocialT): string | null {
  if (post.kudos <= 0) return null;
  const names = [...(post.kudosByMe ? [t("kudos_you")] : []), ...(post.kudosBy ?? [])].slice(0, 2);
  const rest = post.kudos - names.length;
  if (names.length === 0 || rest < 0) return t(post.kudos === 1 ? "kudos_count_one" : "kudos_count", { n: post.kudos });
  const [a, b] = names;
  if (names.length === 1) return rest === 0 ? t("kudos_by_1", { a }) : rest === 1 ? t("kudos_by_1_one", { a }) : t("kudos_by_1_n", { a, n: rest });
  return rest === 0 ? t("kudos_by_2", { a, b }) : rest === 1 ? t("kudos_by_2_one", { a, b }) : t("kudos_by_2_n", { a, b, n: rest });
}

/** A post's comment count after one is added or deleted. */
export function withComments(data: FeedPages | undefined, id: number, delta: number): FeedPages | undefined {
  return mapPosts(data, (posts) => posts.map((p) => (p.id === id ? { ...p, comments: Math.max(0, p.comments + delta) } : p)));
}

/**
 * How long a piece of text is, as the server counts it (core's cleanText):
 * code points, after spaces are tidied, so the "n left" a person sees and
 * the server's too_long agree (an emoji is one, not two UTF-16 units).
 */
export function textLength(text: string): number {
  const r = cleanText(text, Number.MAX_SAFE_INTEGER);
  return r.ok ? [...r.text].length : 0;
}

/** A post's photo address, only when it is https (the server's store is); anything else shows no picture. */
export function safePhotoUrl(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** What a post, a comment or a person can be reported for (the Marketplace adds prohibited_item). */
export const SOCIAL_REPORT_REASONS = ["harassment", "hate", "sexual", "violence", "self_harm", "child_safety", "spam", "scam", "other"] as const;
export type ReportReason = (typeof SOCIAL_REPORT_REASONS)[number] | "prohibited_item";

/** The reasons that go to Luvallplay's own moderators within 12 hours (core's severityOf; tested equal). */
const SERIOUS: readonly string[] = ["child_safety", "sexual", "self_harm", "violence", "hate"];
export function isSerious(reason: string): boolean {
  return SERIOUS.includes(reason);
}

const ERROR_KEYS = new Set<string>([
  "adult_required", "name_required", "name_too_long", "bio_too_long", "required", "too_long", "not_allowed", "rules_outdated",
  "not_member", "not_joined", "not_found", "rate_limited", "suspended", "self",
]);
/** The words for a refusal's code, or the general ones. */
export function errorKey(code: string | undefined): SocialKey {
  return code && ERROR_KEYS.has(code) ? (`err_${code}` as SocialKey) : "err_generic";
}

/** The words with each tag token as "@Name" (or "@…" for one this person can't see): a tag is never shown as its token. */
export function bodyLine(item: { body?: string | null; tags?: readonly Tag[] }): string {
  return plainWords(item.body ?? "", new Map((item.tags ?? []).map((g) => [g.publicId, g.displayName])), "…");
}

/** The words for a tag refusal (they live in the tags' own namespace), or null for any other code. */
export function tagErrorKey(code: string | undefined): SocialTagsKey | null {
  return code === "tag_invalid" ? "err_tag_invalid" : code === "too_many_tags" ? "err_too_many_tags" : null;
}

/** A name being typed after an "@": where the "@" is, and the letters after it. */
export type Mention = { start: number; query: string };
const MENTION_MAX = 30;

/**
 * The "@name" the caret is in, or null. The "@" must begin the words or follow a space or a new line (so an email
 * address isn't one), and the letters after it stay on one line and within a name's length.
 */
export function activeMention(text: string, caret: number): Mention | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf("@");
  if (at < 0 || (at > 0 && !/\s/.test(before[at - 1] ?? ""))) return null;
  const query = before.slice(at + 1);
  if (!query || query.length > MENTION_MAX || /[\n@{}]/.test(query) || query.startsWith(" ")) return null;
  return { start: at, query };
}

/** The words with the typed "@letters" replaced by "@Name " (the box shows names; tokens are made on sending), and where the caret goes. */
export function applyPick(text: string, caret: number, mention: Mention, name: string): { text: string; caret: number } {
  const insert = `@${name} `;
  return { text: text.slice(0, mention.start) + insert + text.slice(caret), caret: mention.start + insert.length };
}
