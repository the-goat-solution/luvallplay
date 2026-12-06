// Link previews on Community posts (build sheet item C8, part c): a link in a post's words shows a small card with
// the site's name, the page's title and its host. The fetching itself is lib/social/link-fetch.ts (the SSRF rules);
// the reading of the page lib/social/link-head.ts. This file decides WHEN a page is fetched and WHAT a post shows.
//
// - Fetched only on the server, only for a link a person typed themselves: the composer's preview
//   (social.linkPreview, the person's own link before posting) and their own post when it is written or its words
//   are edited. Never when someone looks at a post: the post keeps a copy (social_posts.link_preview).
// - A cache (link_previews, a platform table keyed by the normalised link) answers first: 7 days for a page with a
//   title, 1 hour for one without (negative caching), so the same link is fetched once however many people post it.
//   It names no person, post or club.
// - Every network fetch counts against the person (LINK_FETCHES_PER_USER in 10 minutes) and, from the composer,
//   against the address it came from (LINK_FETCHES_PER_IP): a cache hit costs nothing. Counted in the shared store
//   (RATE_LIMIT_STORE), failing closed: a store that can't answer means no fetch.
// - Settings (platform; read every time):
//     LINK_PREVIEWS=off             no previews anywhere (nothing is fetched; posts keep none).
//     LINK_PREVIEW_DENY_HOSTS       hosts never previewed (a host and every name under it), on top of a built-in list.
//     LINK_PREVIEW_ALLOW_HOSTS      when set, ONLY these hosts (and names under them) are previewed.
//     LINK_PREVIEWS_OFF_TENANTS     club ids (as the pilot lists) whose posts never get a preview.
// - What a post shows: the copy, only while the post is `visible` (never a held or hidden one), drawn by the app as
//   plain text. A report on the post covers it (the evidence copy and the review queue show it), and taking the post
//   down takes the card with it.
// - The author may remove the preview before posting (`linkPreview: false`) or later (the same on an edit); a new
//   link in edited words gets a new preview, the same link keeps the one it has.
import { firstLink, normaliseLink, screenText, type NormalLink } from "@luvallplay/core/social";
import { pilotClubs } from "../juniors/switch-rule.ts";
import { fetchPageHead, type FetchOptions } from "./link-fetch.ts";
import { decodePage, displayHost, readHead } from "./link-head.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
type Env = Record<string, string | undefined>;

/** What a card shows. Plain text only. */
export type LinkPreview = { url: string; host: string; siteName: string | null; title: string };
/** What a post keeps (social_posts.link_preview): a preview, or a link without one (being fetched, none, or removed). */
export type StoredLink = (LinkPreview & { off?: undefined }) | { url: string; off?: true; title?: undefined };

export const OK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const FAILED_TTL_MS = 60 * 60 * 1000;
export const LINK_FETCHES_PER_USER = 30;
export const LINK_FETCHES_PER_IP = 60;
const WINDOW_MS = 10 * 60 * 1000;

// Names whose only use is pointing a public name at a private address (DNS rebinding and "localhost" helpers), or
// collecting requests. Their addresses are checked anyway; this refuses them before any lookup.
const BUILT_IN_DENY = [
  "nip.io", "sslip.io", "xip.io", "nip.direct", "localtest.me", "lvh.me", "vcap.me", "traefik.me", "lacolhost.com", "1u.ms",
  "rbndr.us", "rebind.it", "rebind.network", "burpcollaborator.net", "oastify.com", "interact.sh", "oast.fun", "oast.me",
  "oast.pro", "oast.live", "oast.site", "oast.online", "requestbin.net", "pipedream.net", "webhook.site", "localhost.run",
];

export type LinkSettings = { on: boolean; deny: string[]; allow: string[] | null; offClubs: Set<number> };

const hostList = (raw: string | undefined) =>
  (raw ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase().replace(/^\*\./, "").replace(/\.$/, ""))
    .filter((h) => /^[a-z0-9.-]+$/.test(h) && h.includes("."));

export function linkSettings(env: Env = process.env): LinkSettings {
  const allow = hostList(env.LINK_PREVIEW_ALLOW_HOSTS);
  return {
    on: (env.LINK_PREVIEWS ?? "").trim().toLowerCase() !== "off",
    deny: [...BUILT_IN_DENY, ...hostList(env.LINK_PREVIEW_DENY_HOSTS)],
    allow: allow.length ? allow : null,
    offClubs: pilotClubs(env.LINK_PREVIEWS_OFF_TENANTS),
  };
}

const under = (host: string, name: string) => host === name || host.endsWith(`.${name}`);

/** May this host be previewed under these settings? Asked again for every redirect. */
export function hostPermitted(host: string, settings: LinkSettings): boolean {
  const h = host.toLowerCase();
  if (settings.deny.some((d) => under(h, d))) return false;
  return settings.allow === null || settings.allow.some((a) => under(h, a));
}

/** The link in a post's words that gets a preview, in its one form, or null. */
export function postLink(body: string | null | undefined, settings: LinkSettings): NormalLink | null {
  if (!settings.on || !body) return null;
  const link = normaliseLink(firstLink(body));
  return link && hostPermitted(link.host, settings) ? link : null;
}

type Cached = { status: "ok"; preview: LinkPreview } | { status: "failed" };

/** A fresh cache entry for this (normalised) link, or null for none or an expired one. */
export async function cachedPreview(db: Db, link: NormalLink): Promise<Cached | null> {
  const r = (await db.query(`SELECT status, title, site_name FROM link_previews WHERE url_key = $1 AND expires_at > now()`, [link.url])).rows[0];
  if (!r) return null;
  if (r.status !== "ok" || typeof r.title !== "string") return { status: "failed" };
  return { status: "ok", preview: { url: link.url, host: displayHost(link.host), siteName: typeof r.site_name === "string" ? r.site_name : null, title: r.title } };
}

async function remember(db: Db, link: NormalLink, words: { title: string; siteName: string | null } | null): Promise<void> {
  await db.query(
    `INSERT INTO link_previews (url_key, status, title, site_name, fetched_at, expires_at)
     VALUES ($1, $2, $3, $4, now(), now() + ($5::bigint * interval '1 millisecond'))
     ON CONFLICT (url_key) DO UPDATE SET status = EXCLUDED.status, title = EXCLUDED.title, site_name = EXCLUDED.site_name,
       fetched_at = EXCLUDED.fetched_at, expires_at = EXCLUDED.expires_at`,
    [link.url, words ? "ok" : "failed", words?.title ?? null, words?.siteName ?? null, words ? OK_TTL_MS : FAILED_TTL_MS],
  );
  // Now and then, entries long past their time go (at most a few hundred at once).
  if (Math.random() < 0.02) {
    await db
      .query(`DELETE FROM link_previews WHERE url_key IN (SELECT url_key FROM link_previews WHERE expires_at < now() - interval '1 day' LIMIT 200)`)
      .catch(() => undefined);
  }
}

export type PreviewDeps = {
  env?: Env;
  /** The fetch's network options (tests pass their own resolver and transport). */
  fetch?: Omit<FetchOptions, "hostAllowed">;
  /** One more fetch for this key: true when within the limit (lib/security.ts rateLimit, failing closed). */
  limit?: (key: string, limit: number, windowMs: number) => Promise<boolean>;
};

// The shared counter (lib/security.ts), loaded on first use: this file is also read by scripts and tests with a small Db.
const sharedLimit = async (key: string, limit: number, windowMs: number) => {
  const { rateLimit } = await import("../security");
  return (await rateLimit(key, limit, windowMs, undefined, { failClosed: true })) === true;
};

/**
 * The preview of a link the person typed, from the cache or fetched now; null when it has none (not a link that gets
 * previews, refused, failed, no title, or over the person's or the address's fetch budget). Never throws for a
 * network problem. `ip`: from the composer only (the request's address); a post's own fetch has none.
 */
export async function previewFor(db: Db, who: { playerId: number; ip?: string }, raw: unknown, deps: PreviewDeps = {}): Promise<LinkPreview | null> {
  const settings = linkSettings(deps.env);
  if (!settings.on) return null;
  const link = normaliseLink(raw);
  if (!link || !hostPermitted(link.host, settings)) return null;
  const cached = await cachedPreview(db, link);
  if (cached) return cached.status === "ok" ? cached.preview : null;
  const limit = deps.limit ?? sharedLimit;
  if (!(await limit(`linkpreview:p${who.playerId}`, LINK_FETCHES_PER_USER, WINDOW_MS))) return null;
  if (who.ip !== undefined && !(await limit(`linkpreview:ip:${who.ip}`, LINK_FETCHES_PER_IP, WINDOW_MS))) return null;
  const page = await fetchPageHead(link.url, { ...deps.fetch, hostAllowed: (h) => hostPermitted(h, settings) });
  const head = page.ok ? readHead(decodePage(page.bytes, page.contentType)) : null;
  // The page's words are a third party's, shown under a person's post: they pass the same word screen as the post's
  // own words, and any that would be refused or held mean no preview at all (remembered as a failure).
  const clean = head?.title && screenText(`${head.title} ${head.siteName ?? ""}`) === "ok";
  const words = clean && head?.title ? { title: head.title, siteName: head.siteName } : null;
  await remember(db, link, words);
  return words ? { url: link.url, host: displayHost(link.host), siteName: words.siteName, title: words.title } : null;
}

/**
 * What a post's words keep for their link, from the cache only (a post is never held up by a fetch): `value` for
 * social_posts.link_preview, and `fetch`, the link to fetch after the answer when the cache hasn't got it.
 * `want: false`: the author removed the preview. `clubId`: the post's club (LINK_PREVIEWS_OFF_TENANTS).
 */
export async function linkForPost(db: Db, body: string | null, want: unknown, clubId: number, env: Env = process.env): Promise<{ value: StoredLink | null; fetch: string | null }> {
  const settings = linkSettings(env);
  if (settings.offClubs.has(clubId)) return { value: null, fetch: null };
  const link = postLink(body, settings);
  if (!link) return { value: null, fetch: null };
  if (want === false) return { value: { url: link.url, off: true }, fetch: null };
  const cached = await cachedPreview(db, link);
  if (cached?.status === "ok") return { value: cached.preview, fetch: null };
  return { value: { url: link.url }, fetch: cached ? null : link.url };
}

/** The stored value, read back safely: a preview to show, or null (none, removed, still coming, or not one we wrote). */
export function shownPreview(stored: unknown): LinkPreview | null {
  const v = stored as Record<string, unknown> | null;
  if (!v || typeof v !== "object" || v.off === true) return null;
  const { url, host, title, siteName } = v;
  if (typeof url !== "string" || typeof host !== "string" || typeof title !== "string" || !title) return null;
  if (!normaliseLink(url)) return null;
  return { url, host, title, siteName: typeof siteName === "string" && siteName ? siteName : null };
}

/** The link a stored value is for (removed or not), or null. */
export function storedUrl(stored: unknown): string | null {
  const v = stored as Record<string, unknown> | null;
  return v && typeof v === "object" && typeof v.url === "string" ? v.url : null;
}

/**
 * After a post was written or edited with a link the cache didn't have: fetch it (counted against its author), and
 * put the preview on the post if the post still has that same link waiting for one. Best effort; never throws.
 */
export async function fetchForPost(db: Db, post: { id: number; authorId: number; url: string }, deps: PreviewDeps = {}): Promise<void> {
  try {
    const preview = await previewFor(db, { playerId: post.authorId }, post.url, deps);
    if (!preview) return;
    await db.query(
      `UPDATE social_posts SET link_preview = $3::jsonb
        WHERE id = $1 AND author_id = $2 AND link_preview->>'url' = $4 AND NOT (link_preview ? 'title') AND NOT (link_preview ? 'off')`,
      [post.id, post.authorId, JSON.stringify(preview), post.url],
    );
  } catch (e) {
    console.error("[social] a post's link preview could not be made:", (e as Error)?.name ?? "error");
  }
}
