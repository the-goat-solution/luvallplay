// The players' app's Social (/api/v1/app/social/…, Social plan, Task 5):
// lib/social/** in the contract's shape (packages/api, "social.*"), and the
// access checks every `social.*` and `moderation.*` route passes to appRoute.
//
// Access is asked by the wrapper right after the session and BEFORE the
// limiter, the path, the query and the body (lib/app-api.ts, `access`):
// - `socialGate`: 404 module_off without Social (no club of the person's has
//   it on, on this deployment's switch); 403 suspended when suspended.
// - `socialMeGate`: the same, but a suspended person is let through to
//   social.me, which tells them so.
// - `moderationGate` (reporting, blocking): Social OR the Marketplace. A
//   suspended person may still report and block.
//
// The libraries ask socialAccess again themselves; that second look is what
// they decide by. Anything the person can't see is 404 not_found, the same
// answer, body included, as an id nobody has (the wrapper gives the same for
// a path id that can't be valid).
import { SOCIAL_LIMITS, COMMUNITY_RULES_VERSION, POST_PHOTOS_MAX, dueBy, isReportReason, severityOf, type Reaction } from "@luvallplay/core/social";
import { type AccessAsk, AppApiError, type AppSession, fail } from "../app-api";
import { sql } from "../database";
import { publicBlobUploadMode } from "../public-blob";
import type { Player } from "../player-db";
import { block, listBlocked, unblock } from "../moderation/blocks.ts";
import { sendModerationAlert } from "../moderation/alerts.ts";
import { fileReport, reportTargetId } from "../moderation/reports.ts";
import { moderationSeal } from "../moderation/seal.ts";
import { socialAccess, type SocialAccess } from "./access.ts";
import { addComment, deleteComment, editComment, listComments, listKudos, setKudos } from "./comments.ts";
import { feed, onePost, profilePosts, type FeedCursor, type FeedScope } from "./feed.ts";
import { follow, unfollow } from "./follows.ts";
import { tellAboutSocial, type SocialEvent } from "./notify.ts";
import { after } from "next/server";
import { registerSocialPhoto, socialPhotoUploadAnswer } from "./photos.ts";
import { createPost, deletePost, editPost, type LinkJob } from "./posts.ts";
import { fetchForPost, previewFor } from "./link-previews.ts";
import { latestRecap } from "./recaps.ts";
import { removeOwnTag, searchTaggable, type TagContext } from "./tags.ts";
import { marketAccess } from "../marketplace/members.ts";
import { getProfile, joinSocial, updateProfile } from "./profiles.ts";
// Registers listings and questions as report targets (Marketplace plan, Task 3).
import "../marketplace/visible.ts";
import "../marketplace/questions.ts";
// Registers trade ratings as a report target (Marketplace v2).
import "../marketplace/trades.ts";
import { marketPublicIdOfSocial } from "../marketplace/profile.ts";
// Registers tags and club covers as report targets (build sheet item C7).
import "./tag-reports.ts";
import "../moderation/cover-reports.ts";
import { enabledModules } from "../club-modules";
import { tenantSlugSetting } from "../tenant-settings";
import { afterTakedown } from "../moderation/after-takedown.ts";
import { moderatorScope, removeAsModerator, type ModeratorContext } from "../moderation/moderator-remove.ts";

export type SocialOn = Extract<SocialAccess, { ok: true }>;

/** The access check of every `social.*` endpoint but social.me. */
export async function socialGate({ player }: AccessAsk): Promise<SocialOn | AppApiError> {
  const access = await socialAccess(sql, player.id);
  if (access.ok) return access;
  return access.code === "suspended" ? fail(403, "suspended") : fail(404, "module_off");
}

/** social.me's: someone suspended is answered (access "suspended"), anyone without Social isn't. */
export async function socialMeGate({ player }: AccessAsk): Promise<SocialAccess | AppApiError> {
  const access = await socialAccess(sql, player.id);
  return access.ok || access.code === "suspended" ? access : fail(404, "module_off");
}

/**
 * The access check of every `moderation.*` endpoint: Social or the
 * Marketplace (through the moderation module, which is on for a club when
 * either is). A suspension doesn't close it.
 */
export async function moderationGate({ player }: AccessAsk): Promise<true | AppApiError> {
  const social = await socialAccess(sql, player.id);
  if (social.ok || social.code === "suspended") return true;
  const market = await marketAccess(sql, player.id);
  if (market.ok || market.code === "suspended") return true;
  return fail(404, "module_off");
}

/**
 * The limiter's key for a pair of writes that undo each other (follow and
 * unfollow, a post and deleting it, a comment and deleting it, kudos and
 * taking them back): both routes count under the first one's id, the key
 * appRoute would give that endpoint on its own, so the pair has one limit
 * (the contract gives both the same) and not two.
 */
export const pairKey = (id: "social.follow" | "social.post" | "social.comment" | "social.kudos") => (ip: string, session: AppSession | null) =>
  `app:${id}:${session ? `p${session.player.id}` : ip}`;

/** A library refusal as the contract's error. */
function refuse(code: string, statuses: Record<string, number>): AppApiError {
  return fail(statuses[code] ?? 400, code);
}
const PROFILE_STATUS: Record<string, number> = { module_off: 404, suspended: 403, rules_outdated: 409, not_joined: 409 };

// ── Profiles ────────────────────────────────────────────────────────────────

export async function socialMe(access: SocialAccess, player?: Player) {
  const on = access.ok ? access : null;
  const clubs = on
    ? (await sql.query(`SELECT id, slug, name FROM tenants WHERE id = ANY($1::int[]) ORDER BY id`, [on.clubIds])).rows.map((r) => ({ id: Number(r.id), slug: String(r.slug), name: String(r.name) }))
    : [];
  const moderates = on && player ? await moderatesOf(player.id) : null;
  return {
    ...(moderates ? { moderates } : {}),
    access: on ? ("on" as const) : ("suspended" as const),
    profile: on?.profile ?? null,
    rulesVersion: COMMUNITY_RULES_VERSION,
    rulesCurrent: on?.rulesCurrent ?? false,
    clubs,
    limits: { displayName: SOCIAL_LIMITS.displayName, bio: SOCIAL_LIMITS.bio, post: SOCIAL_LIMITS.post, comment: SOCIAL_LIMITS.comment, reportDetails: SOCIAL_LIMITS.reportDetails, photos: POST_PHOTOS_MAX },
    photoUpload: publicBlobUploadMode(),
    ...safetyContactOf(process.env),
  };
}

/**
 * The published safety contact (SAFETY_CONTACT_EMAIL), when it is exactly one
 * address: the same rule as the website's child-safety page
 * (apps/site/lib/site.ts, safetyContact). Nothing otherwise: older apps and
 * the answer's shape without it stay as they were.
 */
export function safetyContactOf(env: Record<string, string | undefined>): { safetyContact?: string } {
  const own = (env.SAFETY_CONTACT_EMAIL ?? "").trim();
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(own) ? { safetyContact: own } : {};
}

export async function socialJoin(player: Player, body: { displayName: string; bio?: string | null; visibility: string; adultConfirmed: boolean; rulesVersion: string }) {
  const r = await joinSocial(sql, player.id, body);
  return r.ok ? { profile: r.value } : refuse(r.code, PROFILE_STATUS);
}

export async function socialUpdate(player: Player, body: { displayName?: string; bio?: string | null; visibility?: string }) {
  const r = await updateProfile(sql, player.id, body);
  return r.ok ? { profile: r.value } : refuse(r.code, PROFILE_STATUS);
}

export async function socialPerson(player: Player, publicId: string) {
  const r = await getProfile(sql, player.id, publicId);
  if (!r.ok) return fail(404, "not_found");
  // Their Marketplace public id, when the viewer has the Marketplace and may see them there (lib/marketplace/profile.ts):
  // so the profile can link to their listings. Null otherwise; it never says why.
  return { profile: { ...r.value, marketPublicId: await marketPublicIdOfSocial(sql, player.id, publicId) } };
}

/** Tells the person an action concerns, after the answer is sent (nobody waits for it). Not for a preview's test tables. */
export function tellLater(event: SocialEvent): void {
  if (!process.env.POSTGRES_URL) return;
  const work = () => tellAboutSocial(sql, event).then(() => undefined);
  try {
    after(work);
  } catch {
    // outside a request
    void work();
  }
}

/** Fetches a post's link preview after the answer is sent (C8c): a post never waits for a web page. Not for a preview's test tables. */
export function fetchLinkLater(job: LinkJob): void {
  if (!process.env.POSTGRES_URL) return;
  const work = () => fetchForPost(sql, job);
  try {
    after(work);
  } catch {
    // outside a request
    void work();
  }
}

export async function socialFollow(player: Player, publicId: string) {
  const r = await follow(sql, player.id, publicId, { onEvent: tellLater });
  return r.ok ? { ok: true as const } : refuse(r.code, { not_found: 404, self: 400, not_joined: 409 });
}

export async function socialUnfollow(player: Player, publicId: string) {
  await unfollow(sql, player.id, publicId);
  return { ok: true as const };
}

// ── The feed ────────────────────────────────────────────────────────────────

/** A page's cursor from the query: both halves or neither. */
function cursorOf(query: { before?: string; beforeId?: number } | undefined): FeedCursor | null | AppApiError {
  const before = query?.before;
  const beforeId = query?.beforeId;
  if (before === undefined && beforeId === undefined) return null;
  if (before === undefined || beforeId === undefined) return fail(400, "bad_request");
  return { before, beforeId };
}

/** The club ids named by `club` (slugs, comma-separated). A slug nobody has names nothing. */
async function clubIdsOf(slugs: string): Promise<number[]> {
  const list = [...new Set(slugs.split(","))];
  const { rows } = await sql.query(`SELECT id FROM tenants WHERE slug = ANY($1::text[])`, [list]);
  return rows.map((r) => Number(r.id));
}

export async function socialFeed(player: Player, query: { before?: string; beforeId?: number; club?: string; scope?: FeedScope } | undefined) {
  const cursor = cursorOf(query);
  if (cursor instanceof AppApiError) return cursor;
  // Narrowed to some clubs' spaces: the library keeps only those where the person has Social.
  const clubs = query?.club === undefined ? undefined : await clubIdsOf(query.club);
  // "all" (left out) or "club": the contract has already refused anything else.
  const scope: FeedScope = query?.scope === "club" ? "club" : "all";
  return feed(sql, player.id, cursor, undefined, clubs === undefined ? { scope } : { clubs, scope });
}

export async function socialPersonPosts(player: Player, publicId: string, query: { before?: string; beforeId?: number } | undefined) {
  const cursor = cursorOf(query);
  if (cursor instanceof AppApiError) return cursor;
  const r = await profilePosts(sql, player.id, publicId, cursor);
  return r.ok ? r.value : fail(404, "not_found");
}

// ── Posts, comments, kudos ──────────────────────────────────────────────────

export async function socialCreatePost(player: Player, body: { clubId: number; body?: string | null; photoId?: number | null; photoIds?: number[] | null; visibility?: "club" | "everyone"; linkPreview?: boolean }) {
  const r = await createPost(sql, player.id, body, { onEvent: tellLater, onLink: fetchLinkLater });
  return r.ok ? { post: r.value } : refuse(r.code, { not_member: 403, not_joined: 409, rules_outdated: 409, photo_not_found: 404, rate_limited: 429 });
}

export async function socialGetPost(player: Player, postId: number) {
  const r = await onePost(sql, player.id, postId);
  return r.ok ? { post: r.value } : fail(404, "not_found");
}

export async function socialDeletePost(player: Player, postId: number) {
  const r = await deletePost(sql, player.id, postId);
  return r.ok ? { ok: true as const } : fail(404, "not_found");
}

/** The author changes the words of their own post; the answer is the post as the feed shows it. */
export async function socialEditPost(player: Player, postId: number, body: string, linkPreview?: boolean) {
  const r = await editPost(sql, player.id, postId, body, { onEvent: tellLater, onLink: fetchLinkLater, linkPreview });
  if (!r.ok) return refuse(r.code, { not_found: 404, not_joined: 409, rules_outdated: 409, under_review: 409 });
  const post = await onePost(sql, player.id, r.value.id);
  return post.ok ? { post: post.value } : fail(404, "not_found");
}

export async function socialComments(player: Player, postId: number) {
  const r = await listComments(sql, player.id, postId);
  return r.ok ? { comments: r.value } : fail(404, "not_found");
}

export async function socialAddComment(player: Player, postId: number, body: string, parentId?: number) {
  const r = await addComment(sql, player.id, postId, body, { onEvent: tellLater, ...(parentId === undefined ? {} : { parentId }) });
  return r.ok ? { comment: r.value } : refuse(r.code, { not_found: 404, not_joined: 409, rules_outdated: 409, rate_limited: 429 });
}

/** The author changes the words of their own comment or reply. */
export async function socialEditComment(player: Player, commentId: number, body: string) {
  const r = await editComment(sql, player.id, commentId, body, { onEvent: tellLater });
  return r.ok ? { comment: r.value } : refuse(r.code, { not_found: 404, not_joined: 409, rules_outdated: 409, under_review: 409 });
}

export async function socialDeleteComment(player: Player, commentId: number) {
  const r = await deleteComment(sql, player.id, commentId);
  return r.ok ? { ok: true as const } : fail(404, "not_found");
}

export async function socialKudosList(player: Player, postId: number) {
  const r = await listKudos(sql, player.id, postId);
  return r.ok ? r.value : fail(404, "not_found");
}

/** Gives (`on`) or takes back the person's reaction; `reaction` left out: kudos for a new one, an existing one kept (C8a). */
export async function socialKudos(player: Player, postId: number, on: boolean, reaction?: Reaction) {
  const r = await setKudos(sql, player.id, postId, on, { onEvent: tellLater, ...(reaction ? { reaction } : {}) });
  return r.ok ? r.value : refuse(r.code, { not_found: 404, not_joined: 409, bad_reaction: 400 });
}

// ── Tags ────────────────────────────────────────────────────────────────────

/** The "@" box. The place the words are going is named by exactly one of postId (a comment) and clubId (a new post). */
export async function socialTagSearch(player: Player, query: { q: string; clubId?: number; postId?: number; visibility?: "club" | "everyone" }) {
  if ((query.postId === undefined) === (query.clubId === undefined)) return fail(400, "bad_request");
  const ctx: TagContext = query.postId !== undefined ? { kind: "comment", postId: query.postId } : { kind: "post", clubId: query.clubId!, visibility: query.visibility ?? "club" };
  return { people: await searchTaggable(sql, player.id, query.q, ctx) };
}

/** The tagged person takes their own tag off. */
export async function socialRemoveTag(player: Player, target: { postId: number } | { commentId: number }) {
  const r = await removeOwnTag(sql, player.id, target);
  return r.ok ? { ok: true as const } : fail(404, "not_found");
}

// ── Link previews (C8c) ─────────────────────────────────────────────────────

/** The composer's preview of the person's own link: from the cache, or fetched now (counted against them and their address). */
export async function socialLinkPreview(player: Player, ip: string, url: string) {
  return { preview: await previewFor(sql, { playerId: player.id, ip }, url) };
}

// ── A post's photo ──────────────────────────────────────────────────────────

/** The club must be one where the person has Social (the library checks membership only). */
const socialClub = (access: SocialOn, clubId: number) => access.clubIds.includes(clubId);

export async function socialPhotoUpload(request: Request, player: Player, access: SocialOn, clubId: number, body: unknown) {
  if (!socialClub(access, clubId)) return fail(403, "not_member");
  const r = await socialPhotoUploadAnswer(sql, request, player.id, { clubId, purpose: "social" }, body);
  // The library answers in the contract's codes (lib/social/photos.ts); a store's message never reaches here.
  if (r.status !== 200) return fail(r.status, String(r.json.error ?? "invalid"));
  return r.json;
}

/** A club's latest weekly recap (item 2.5), as this person may see it; `recap: null` for a club they have no Community in. */
export async function socialClubRecap(player: Player, clubId: number) {
  return { recap: await latestRecap(sql, player.id, clubId) };
}

export async function socialPhotoAdd(player: Player, access: SocialOn, clubId: number, body: { url: string; width: number | null; height: number | null; bytes: number }) {
  if (!socialClub(access, clubId)) return fail(403, "not_member");
  const r = await registerSocialPhoto(sql, player.id, { clubId, purpose: "social", ...body });
  return r.ok ? r.value : refuse(r.code, { invalid: 400, not_member: 403, rate_limited: 429, duplicate: 409 });
}

// ── Reports and blocks (moderation.*) ───────────────────────────────────────
// Importing ./posts.ts and ./comments.ts (above) is what registers posts and
// comments as report targets, and ../marketplace/visible.ts and
// questions.ts listings and questions; profiles are registered by
// reports.ts itself.

export async function moderationReport(player: Player, body: { targetType: string; targetId: string | number; reason: string; details?: string | null }) {
  // A post's or a comment's number may come as text; a profile's public id, a tag's reference and a club's slug stay text.
  const targetId = reportTargetId(body.targetType, body.targetId);
  const r = await fileReport(sql, moderationSeal(), {
    reporterId: player.id,
    targetType: body.targetType as Parameters<typeof fileReport>[2]["targetType"],
    targetId,
    reason: body.reason as Parameters<typeof fileReport>[2]["reason"],
    details: body.details ?? null,
  });
  // A new serious report: the platform's moderators are told at once (its reason and number, never words).
  // A failed email doesn't fail the report: the deadlines job alerts again at three quarters of its 12 hours.
  if (r.ok && isReportReason(body.reason) && severityOf(body.reason) === "serious") {
    await sendModerationAlert({ serious: [{ id: r.value.id, reason: body.reason, dueAt: dueBy(new Date(), "serious").toISOString() }], nearing: [], escalated: [] }).catch((e) =>
      console.error(`[moderation] the serious-report email failed: ${(e as Error)?.name ?? "Error"}`),
    );
  } else if (r.ok && isReportReason(body.reason) && body.targetType === "club_cover") {
    // A club's cover is always the platform's (its club's admins set it), and no club queue holds it: told at once,
    // as a report from a club with no queue of its own is (lib/app-club-moderation.ts).
    await sendModerationAlert({ serious: [], nearing: [], escalated: [], filed: [{ id: r.value.id, reason: body.reason, dueAt: dueBy(new Date(), "normal").toISOString() }] }).catch((e) =>
      console.error(`[moderation] the report email failed: ${(e as Error)?.name ?? "Error"}`),
    );
  }
  // A repeat of the person's own open report is the report they already made.
  if (r.ok || r.code === "duplicate") return { ok: true as const };
  return refuse(r.code, { not_found: 404 });
}

/** This deployment's club, and whether its review queue is open (its Moderation module on). */
async function moderatorContext(): Promise<ModeratorContext> {
  const row = (await sql.query(`SELECT id FROM tenants WHERE slug = $1`, [tenantSlugSetting()])).rows[0];
  return { deploymentClubId: row ? Number(row.id) : null, clubQueueOpen: (await enabledModules(sql)).has("moderation") };
}

/**
 * What the app may offer this person as a moderator (social.me's `moderates`): the clubs, by slug, whose posts and
 * comments they may take down from the app, or everywhere. Only when they are one at all; the server decides again on
 * every take-down (lib/moderation/moderator-remove.ts).
 */
async function moderatesOf(playerId: number): Promise<{ everywhere: boolean; clubs: string[] } | null> {
  try {
    const scope = await moderatorScope(sql, playerId, await moderatorContext());
    if (!scope.everywhere && scope.clubIds.length === 0) return null;
    const clubs = scope.clubIds.length ? (await sql.query(`SELECT slug FROM tenants WHERE id = ANY($1::int[]) ORDER BY id`, [scope.clubIds])).rows.map((r) => String(r.slug)) : [];
    return { everywhere: scope.everywhere, clubs };
  } catch {
    // The menu item is a convenience: without it, a moderator uses the review queue.
    return null;
  }
}

/**
 * A club's admin or a Luvallplay moderator takes down someone else's post or comment from the app (C7): a report of
 * theirs, hidden through the review queue's own action. Refusals: 400 invalid_reason, details_too_long; 403
 * forbidden; 404 not_found; 409 invalid (already out of sight).
 */
export async function moderationRemove(player: Player, body: { targetType: "post" | "comment"; targetId: number; reason: string; details?: string | null }) {
  const r = await removeAsModerator(sql, moderationSeal(), player.id, body, await moderatorContext(), { onTakenDown: (what) => afterTakedown(what, player.id) });
  if (!r.ok) return refuse(r.code, { not_found: 404, forbidden: 403, invalid_reason: 400, details_too_long: 400, invalid: 409 });
  // A serious reason: the platform's moderators are told at once, as for any serious report.
  if (r.value.serious && isReportReason(body.reason)) {
    await sendModerationAlert({ serious: [{ id: r.value.reportId, reason: body.reason, dueAt: dueBy(new Date(), "serious").toISOString() }], nearing: [], escalated: [] }).catch((e) =>
      console.error(`[moderation] the serious-report email failed: ${(e as Error)?.name ?? "Error"}`),
    );
  }
  return { ok: true as const };
}

export async function moderationBlocks(player: Player) {
  return { blocked: await listBlocked(sql, player.id) };
}

export async function moderationBlock(player: Player, publicId: string) {
  const r = await block(sql, player.id, publicId);
  return r.ok ? { ok: true as const } : fail(404, "not_found");
}

export async function moderationUnblock(player: Player, publicId: string) {
  await unblock(sql, player.id, publicId);
  return { ok: true as const };
}
