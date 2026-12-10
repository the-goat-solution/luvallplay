// The review queues (Social plan, Task 7), shared by Social and the
// Marketplace: what a club's admins and the platform's moderators see, and
// what they can do about it.
//
// Rules of this file:
// - A club's queue is its own open reports (`queue = 'club'`, its club_id).
//   Never a serious report (the database's check), never another club's.
// - A report about the person looking, or about an owner or admin of the
//   club NOW (someone promoted after the report was filed), is never the
//   club's. Reading the queue, or acting on such a report, moves it to the
//   platform's queue (`UPDATE … SET queue = 'platform'`) and the club admin
//   is answered `not_found`, exactly as for another club's report or an id
//   nobody has.
// - Under TENANT_SCOPE=enforce a connection reads one club's roles. A club
//   whose roles can't be read from here shows nothing and acts on nothing.
// - The platform's queue is every open report in the platform's queue and
//   every club report from three quarters of its time (PLATFORM_SEES_AT: 18
//   of 24 hours, when the deadlines job alerts the platform's moderators),
//   overdue ones included, except reports about the moderator looking.
//   Listing a club report there doesn't move it: it stays in the club's
//   queue, and whichever side acts first closes it (act locks the row; the
//   other side is then answered as for a closed report).
// - The content is shown in place, as it is now: a post's or a comment's
//   words, a profile's name and bio. Content that is gone (deleted, removed,
//   or its author's account deleted) is `preview: null`, "content removed".
//   People are named by their social display name and public id, never by
//   their real name.
// - The reporter's own words are opened here, for the moderator looking,
//   and nowhere else: not in logs, exports or the audit row. Words that
//   can't be opened (no key, a rotated-away key) are null; this never throws
//   for them. A child-safety report's sealed copy is opened only in the
//   platform's queue.
// - `act` writes one moderation_actions row (lib/moderation/actions.ts) and
//   closes the report, and every other open report about the same thing that
//   the moderator could have acted on. A club's admins can hide, restore,
//   dismiss and switch a person off in their club; removing for good,
//   suspending (every club) and lifting a suspension are the platform's.
//   Restoring and lifting also work on a report already closed: they put a
//   decision right. A club's admins may restore only what their own club's
//   admins hid: when the latest hide or removal of the thing was a platform
//   moderator's (moderation_actions.club_id is null), it is `forbidden`, so a
//   club can't undo the platform through an older report of its own.
// - A photo post's picture is read through moderation_post_photo_url (0026,
//   SECURITY DEFINER): player_photos is a club's table, and the platform's
//   queue shows every club's reports. Its later photos (the carousel, C8)
//   through moderation_post_more_photo_urls (0063), the same way.
// - `remove` changes the state only: a removed post keeps its photo's file
//   (a reported post's file may be evidence; Task 6's note).
// - A club's own content (an Arena note, a pair's name, a player's photo, a
//   Gallery photo; lib/moderation/club-content.ts) is read and taken down
//   through moderation_club_target and moderation_take_down (0029, SECURITY
//   DEFINER): those are clubs' tables, and the platform's queue shows every
//   club's. Hiding (or, for the platform, removing) takes it down: the note,
//   the name or the photo is cleared, a Gallery photo is hidden. There is
//   nothing to restore (the club's Admin -> Photos can show a Gallery photo
//   again). Switching a person off in a club is Social's, not for these.
// - The Marketplace's targets (its plan, Task 6). A listing is shown in
//   place (title, price, words, its cover photo) with a link to it in the
//   players' app (PLAYER_APP_URL), its seller by marketplace name; hiding
//   it sets market_listings.hidden_at (out of everyone's sight but its
//   seller's, who can't change it), restoring clears it, and the platform's
//   remove sets removed_by_moderation (for good: the listing is `removed`,
//   waiting buyers declined). A hide also confirms an automatic hide (three
//   reports, lib/marketplace/visible.ts), which a club may restore as its
//   own; a club can't hide again what the platform hid (that would make the
//   hide its own to restore). A question has a state like a comment's. An
//   answer has none: hiding or removing it takes the answer's words off the
//   question (the seller may answer again); there is nothing to restore. A
//   club's own listing is never the club's to judge (as a report about its
//   admins), and has no author (AUTHOR_SQL): no personal suspension.
// - Community's tags and club covers (build sheet item C7, migration 0055).
//   A tag is shown as the words it is in, and is on or taken off (`removed`);
//   hiding or removing it takes it off (social_tags.removed_at), and there is
//   nothing to restore (the tagged person may have taken it off as well). A
//   club's cover is read and taken down like a club's own content
//   (isTakenDownInPlace: moderation_club_target, moderation_take_down), always
//   from the platform's queue (the club's admins set it); taking it down
//   clears it from the club's theme, and its file is deleted after the commit
//   (`onTakenDown`). Every take-down of a post, a comment, a tag or a cover
//   tells the person whose it was (`onTakenDown`, lib/moderation/takedown-notice.ts).
// - Order: a child-safety report first, then a prohibited-item or scam
//   report on a listing (isUrgentReport: due in 12 hours), then by deadline.
//
// Takes a small `Db`, like lib/juniors/family.ts. `act` needs `connect()`
// (one transaction): the app's `sql`, or { query, connect } in tests.
import { CLUB_TARGET_TYPES, URGENT_LISTING_REASONS, isTakenDownInPlace, type ReportReason, type ReportSeverity, type TargetType } from "@luvallplay/core/social";
import { isCurrency, minorToDecimal } from "@luvallplay/core/money";
import { ACTION_REASON_MAX, recordAction, type ModerationAction } from "./actions.ts";
import { err, ok, type Result } from "./result.ts";
import { moderationSeal, type ModerationSeal } from "./seal.ts";
import { suspend, unsuspend } from "./suspensions.ts";
import { shownPreview } from "../social/link-previews.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
type TxClient = Db & { release(destroy?: Error | boolean): void };
export type TxDb = Db & { connect(): Promise<TxClient> };
type Env = Record<string, string | undefined>;

export type TargetState = "visible" | "held" | "hidden" | "removed";

export type QueueItem = {
  reportId: number;
  reason: ReportReason;
  severity: ReportSeverity;
  queue: "club" | "platform";
  status: "open" | "actioned" | "dismissed";
  clubId: number | null;
  clubName: string | null;
  createdAt: string;
  dueAt: string;
  /** Past its deadline (due_at). */
  overdue: boolean;
  /** Whole minutes until the deadline, by the database's clock (negative: overdue). */
  minutesLeft: number;
  target: {
    type: TargetType;
    /** A post's or comment's id; for a profile, the account's (as stored on the report). */
    id: number;
    /** A post's or comment's state; null for a profile, or when it is gone. */
    state: TargetState | null;
    /** Its words as they are now. Null: content removed. */
    preview: string | null;
    photoUrl: string | null;
    /** A post's later photos (the carousel, C8), in order, as they are now. Left out for anything else, and for a post with one photo. */
    morePhotoUrls?: string[];
    /** Who wrote it, by social name and public id (the Marketplace's name for a listing, question or answer). Null when they have no profile any more, or for a club's own listing. */
    author: { publicId: string; displayName: string } | null;
    /** Where it is seen: a listing (or the listing a question or answer is on) in the players' app. Null without PLAYER_APP_URL, or when it is gone. */
    link: string | null;
  };
  /** A prohibited-item or scam report on a listing: first in the queue, due in 12 hours. */
  urgent: boolean;
  /** Whether the account the report is about is known (a profile, an author, or the author a child-safety copy kept): who a suspension would reach. */
  authorKnown: boolean;
  /** How many open reports there are about the same thing. */
  reports: number;
  /** The reporter's words, opened for the moderator looking. Null: none, or they can't be opened. */
  details: string | null;
  /** A child-safety report's sealed copy, opened (platform queue only). */
  evidence: string | null;
};

export type QueueOptions = {
  /** Defaults to this deployment's MODERATION_KEKS. */
  seal?: ModerationSeal;
  /** Reports handled in the last 14 days instead of open ones (for undoing a mistake). Their words aren't opened. */
  handled?: boolean;
};

export type Actor = { playerId: number; tenantId: number | null; platform: boolean };
export type ActOptions = {
  reason?: string | null;
  days?: 7 | 30 | null;
  env?: Env;
  /**
   * Called after the commit when a post or a comment was restored (hidden, now shown again): the people tagged in it
   * may not have been told while it was out of sight (lib/social/mentions.ts). Never fails the action.
   */
  onRestored?: (what: { postId: number; commentId?: number }) => void;
  /**
   * Called after the commit when something was taken down (hidden or removed) by this action: its author is told
   * (lib/moderation/takedown-notice.ts), and a club's cover's file is deleted from the public store. Never fails the
   * action.
   */
  onTakenDown?: (what: TakenDown) => void;
};

/**
 * What a moderator's action took down, for what follows it: telling the person whose it was, and (a club's cover)
 * deleting the picture's file. `authorId` as the report reads it (null when unknown); `postId` the post a post, a
 * comment or a tag is in; `coverUrl` the cover's address as it was.
 */
export type TakenDown = {
  targetType: TargetType;
  targetId: number;
  authorId: number | null;
  action: "hide" | "remove";
  postId?: number;
  commentId?: number;
  clubId?: number | null;
  coverUrl?: string;
};
export type ActError = "not_found" | "forbidden" | "invalid";
/** `tryAct`'s answer when `act` threw: nothing was written (the transaction was rolled back). */
export type TryActError = ActError | "error";

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const iso = (v: unknown): string => new Date(v as string | Date).toISOString();
/**
 * How long a handled report stays in the handled list, where a decision can
 * be put right (restore, lift). Well past APPEAL_DAYS, so an appeal sent on
 * its last day can still be acted on when it is read.
 */
export const HANDLED_DAYS = 30;
/** The days the community rules give a person to ask for a decision to be looked at again (by email to the safety contact). */
export const APPEAL_DAYS = 14;
/** From this share of its time an open club report is listed in the platform's queue too: when the deadlines job alerts the platform's moderators (deadlines.ts). */
export const PLATFORM_SEES_AT = 0.75;
const SHOWN = 200;
/** The suspension lengths a platform moderator can choose, besides "for good". The community rules name them. */
export const SUSPENSION_DAYS = [7, 30] as const;
const isSuspensionDays = (v: unknown): v is (typeof SUSPENSION_DAYS)[number] => (SUSPENSION_DAYS as readonly unknown[]).includes(v);

/** What a club's admins may do; the platform's moderators may do these and remove and suspend. */
const CLUB_ACTIONS: readonly ModerationAction[] = ["hide", "restore", "dismiss", "club_ban"];
const PLATFORM_ACTIONS: readonly ModerationAction[] = ["hide", "restore", "remove", "dismiss", "suspend", "unsuspend"];
/** What can still be done once a report is closed: putting a decision right. */
export const AFTERWARDS: readonly ModerationAction[] = ["restore", "unsuspend"];

// The account a report is about: a profile's own; a post's or comment's author while the row is
// there; else the author a child-safety report's evidence kept. None for a club's own listing, or
// an answer on one: it is the club's, and the admin who listed it is not its author (a suspension
// would reach their own account), so the queue offers no personal suspension; hide and remove work.
export const AUTHOR_SQL = `CASE WHEN r.target_type = 'listing' AND EXISTS (SELECT 1 FROM market_listings x WHERE x.id = r.target_id AND x.seller_club_id IS NOT NULL) THEN NULL
  WHEN r.target_type = 'answer' AND EXISTS (SELECT 1 FROM market_questions x JOIN market_listings xl ON xl.id = x.listing_id WHERE x.id = r.target_id AND xl.seller_club_id IS NOT NULL) THEN NULL
  ELSE COALESCE(
    CASE r.target_type
      WHEN 'profile' THEN r.target_id::int
      WHEN 'post' THEN (SELECT x.author_id FROM social_posts x WHERE x.id = r.target_id)
      WHEN 'comment' THEN (SELECT x.author_id FROM social_comments x WHERE x.id = r.target_id)
      WHEN 'avatar' THEN r.target_id::int
      WHEN 'arena_note' THEN (SELECT x.author_id FROM moderation_club_target(r.target_type, r.target_id) x)
      WHEN 'gallery_photo' THEN (SELECT x.author_id FROM moderation_club_target(r.target_type, r.target_id) x)
      WHEN 'club_cover' THEN (SELECT x.author_id FROM moderation_club_target(r.target_type, r.target_id) x)
      WHEN 'tag' THEN (SELECT COALESCE(xp.author_id, xc.author_id) FROM social_tags x LEFT JOIN social_posts xp ON xp.id = x.post_id
                       LEFT JOIN social_comments xc ON xc.id = x.comment_id WHERE x.id = r.target_id)
      WHEN 'listing' THEN (SELECT x.seller_player_id FROM market_listings x WHERE x.id = r.target_id)
      WHEN 'question' THEN (SELECT x.asker_id FROM market_questions x WHERE x.id = r.target_id)
      WHEN 'answer' THEN (SELECT xl.seller_player_id FROM market_questions x JOIN market_listings xl ON xl.id = x.listing_id WHERE x.id = r.target_id)
      WHEN 'trade_rating' THEN (SELECT x.rater_id FROM market_trade_ratings x WHERE x.id = r.target_id)
    END,
    (SELECT e.author_player_id FROM moderation_evidence e WHERE e.report_id = r.id)) END`;

// Whether the report is about someone the club's admins must not judge: the person looking, or an
// owner or admin of the report's club now (either table saying so is enough).
// A club's own listing, and an answer its admins wrote on one, are the club's: never the club's to judge either.
export const ABOUT_STAFF_SQL = (viewer: string) => `((a.author_id IS NOT NULL AND (a.author_id = ${viewer}
    OR EXISTS (SELECT 1 FROM club_roles cr WHERE cr.tenant_id = r.club_id AND cr.player_id = a.author_id AND cr.role IN ('owner', 'admin'))
    OR EXISTS (SELECT 1 FROM club_members cm WHERE cm.tenant_id = r.club_id AND cm.user_id = a.author_id AND cm.role IN ('owner', 'admin'))))
  OR (r.target_type = 'listing' AND EXISTS (SELECT 1 FROM market_listings sl WHERE sl.id = r.target_id AND sl.seller_club_id IS NOT NULL))
  OR (r.target_type = 'answer' AND EXISTS (SELECT 1 FROM market_questions sq JOIN market_listings sl ON sl.id = sq.listing_id WHERE sq.id = r.target_id AND sl.seller_club_id IS NOT NULL)))`;

// Whether a report goes first (isUrgentReport in @luvallplay/core/social), and the queues' order.
const URGENT_SQL = `(r.target_type = 'listing' AND r.reason IN (${URGENT_LISTING_REASONS.map((x) => `'${x}'`).join(", ")}))`;
const ORDER_SQL = `CASE WHEN r.reason = 'child_safety' THEN 0 WHEN ${URGENT_SQL} THEN 1 ELSE 2 END, r.due_at, r.id`;

// Whether this connection can read the club's roles at all (TENANT_SCOPE=enforce shows one club's).
const ROLES_READABLE_SQL = (club: string) => `(NOT row_security_active('club_roles') OR app_tenant_id() = ${club})`;

const SELECT = `
  SELECT r.id, r.reason, r.severity, r.queue, r.status, r.club_id, t.name AS club_name, r.created_at, r.due_at, r.due_at <= now() AS overdue, floor(extract(epoch FROM r.due_at - now()) / 60)::int AS minutes_left,
         r.target_type, r.target_id, r.details_sealed, ev.sealed AS evidence_sealed, a.author_id,
         p.state AS post_state, p.kind AS post_kind, p.body AS post_body, p.link_preview AS post_link, CASE WHEN p.photo_id IS NOT NULL THEN moderation_post_photo_url(p.id) END AS photo_url, CASE WHEN p.photo_id IS NOT NULL THEN moderation_post_more_photo_urls(p.id) END AS more_photo_urls,
         c.state AS comment_state, c.body AS comment_body,
         tp.display_name AS profile_name, tp.bio AS profile_bio,
         ct.state AS club_state, ct.words AS club_words, ct.picture_url AS club_picture,
         CASE WHEN r.target_type IN ('listing', 'question', 'answer', 'trade_rating') THEN am.public_id ELSE au.public_id END AS author_public_id,
         CASE WHEN r.target_type IN ('listing', 'question', 'answer', 'trade_rating') THEN am.display_name ELSE au.display_name END AS author_name,
         ap.deleted_at IS NOT NULL AS author_deleted,
         ${URGENT_SQL} AS urgent,
         ml.id AS listing_id, ml.title AS listing_title, ml.description AS listing_description, ml.price_minor AS listing_price, ml.currency AS listing_currency,
         ml.status AS listing_status, ml.hidden_at IS NOT NULL AS listing_hidden, ml.removed_by_moderation AS listing_removed, ml.seller_club_id AS listing_club,
         (SELECT ph.display_url FROM market_listing_photos lp JOIN player_photos ph ON ph.id = lp.photo_id AND ph.deleted_at IS NULL AND ph.status IN ('approved', 'needs_review')
           WHERE lp.listing_id = ml.id ORDER BY lp.position LIMIT 1) AS listing_photo,
         mq.state AS question_state, mq.body AS question_body, mq.answer AS question_answer, mq.listing_id AS question_listing,
         mr.state AS rating_state, mr.stars AS rating_stars, mr.comment AS rating_comment,
         tg.id AS tag_id, tg.removed_at IS NULL AS tag_on, COALESCE(tgp.body, tgc.body) AS tag_words, COALESCE(tgc.state, tgp.state) AS tag_words_state,
         (SELECT count(*)::int FROM content_reports o WHERE o.target_type = r.target_type AND o.target_id = r.target_id AND o.status = 'open') AS reports
  FROM content_reports r
  CROSS JOIN LATERAL (SELECT ${AUTHOR_SQL} AS author_id) a
  LEFT JOIN tenants t ON t.id = r.club_id
  LEFT JOIN moderation_evidence ev ON ev.report_id = r.id
  LEFT JOIN social_posts p ON r.target_type = 'post' AND p.id = r.target_id
  LEFT JOIN social_comments c ON r.target_type = 'comment' AND c.id = r.target_id
  LEFT JOIN social_profiles tp ON r.target_type = 'profile' AND tp.player_id = r.target_id
  LEFT JOIN LATERAL (SELECT x.state, x.words, x.picture_url FROM moderation_club_target(r.target_type, r.target_id) x
                     WHERE r.target_type IN (${[...CLUB_TARGET_TYPES, "club_cover"].map((t) => `'${t}'`).join(", ")})) ct ON true
  LEFT JOIN social_tags tg ON r.target_type = 'tag' AND tg.id = r.target_id
  LEFT JOIN social_posts tgp ON tgp.id = tg.post_id
  LEFT JOIN social_comments tgc ON tgc.id = tg.comment_id
  LEFT JOIN market_questions mq ON r.target_type IN ('question', 'answer') AND mq.id = r.target_id
  LEFT JOIN market_trade_ratings mr ON r.target_type = 'trade_rating' AND mr.id = r.target_id
  LEFT JOIN market_listings ml ON (r.target_type = 'listing' AND ml.id = r.target_id) OR (r.target_type IN ('question', 'answer') AND ml.id = mq.listing_id)
  LEFT JOIN players ap ON ap.id = a.author_id
  LEFT JOIN social_profiles au ON au.player_id = a.author_id AND ap.deleted_at IS NULL
  LEFT JOIN market_members am ON am.player_id = a.author_id AND ap.deleted_at IS NULL AND (r.target_type <> 'listing' OR ml.seller_club_id IS NULL)`;

const AUTO_POST: Record<string, string> = { match: "A match result", rank_up: "A rank-up", photo: "A photo" };

/** The players' app's origin (PLAYER_APP_URL, as lib/app-handover.ts reads it: https, or http on this machine), or null. */
function playerAppOrigin(value = process.env.PLAYER_APP_URL): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** A listing's price for the moderator: the amount and the currency's code (no locale needed); unknown currency, the minor units. */
function listingPrice(minor: number, currency: string): string {
  return isCurrency(currency) ? `${minorToDecimal(minor, currency)} ${currency}` : `${minor} ${currency}`;
}

function open(seal: ModerationSeal, fn: () => string): string | null {
  try {
    return fn();
  } catch {
    // No key, a key no longer listed, or text that isn't this report's: nothing to show.
    return null;
  }
}

function toItem(row: Record<string, unknown>, seal: ModerationSeal, { words, evidence }: { words: boolean; evidence: boolean }): QueueItem {
  const id = Number(row.id);
  const type = row.target_type as TargetType;
  const gone = row.author_deleted === true;
  let state: TargetState | null = null;
  let preview: string | null = null;
  let photoUrl: string | null = null;
  let morePhotoUrls: string[] = [];
  if (type === "post" && row.post_state) {
    state = row.post_state as TargetState;
    if (state !== "removed" && !gone) {
      preview = (row.post_body as string | null) ?? AUTO_POST[String(row.post_kind)] ?? null;
      photoUrl = (row.photo_url as string | null) ?? null;
      // The link preview the post shows (C8c) is part of what was reported: its words and where it leads.
      const link = shownPreview(row.post_link);
      if (link) preview = `${preview ?? ""}\n[Link preview] ${link.title}${link.siteName ? ` · ${link.siteName}` : ""} (${link.url})`.trim();
      morePhotoUrls = Array.isArray(row.more_photo_urls) ? row.more_photo_urls.map(String) : [];
    }
  } else if (type === "comment" && row.comment_state) {
    state = row.comment_state as TargetState;
    if (state !== "removed" && !gone) preview = String(row.comment_body);
  } else if (type === "profile" && row.profile_name && !gone) {
    preview = row.profile_bio ? `${row.profile_name} · ${row.profile_bio}` : String(row.profile_name);
  } else if (type === "tag" && row.tag_id !== null && row.tag_id !== undefined) {
    // A tag: on or taken off; the words it is in, as they are now (gone with them).
    state = row.tag_on === true ? "visible" : "removed";
    if (!gone && row.tag_words !== null && row.tag_words !== undefined && row.tag_words_state !== "removed") preview = String(row.tag_words);
  } else if (isTakenDownInPlace(type) && row.club_state) {
    // A note or a name is its words; a photo is its picture (and a Gallery photo's caption, if any).
    state = row.club_state as TargetState;
    if (!gone || type === "club_cover") {
      preview = (row.club_words as string | null) ?? "";
      photoUrl = (row.club_picture as string | null) ?? null;
    }
  } else if (type === "listing" && row.listing_id !== null && row.listing_id !== undefined) {
    // A club's listing stays when its lister's account goes; a player's goes with them (Task 5).
    const clubs = row.listing_club !== null && row.listing_club !== undefined;
    state = row.listing_removed === true ? "removed" : row.listing_hidden === true ? "hidden" : "visible";
    if (state !== "removed" && row.listing_status !== "removed" && (clubs || !gone)) {
      preview = `${String(row.listing_title)} · ${listingPrice(Number(row.listing_price), String(row.listing_currency))}\n${String(row.listing_description ?? "")}`.trim();
      photoUrl = (row.listing_photo as string | null) ?? null;
    } else if (row.listing_status === "removed" && state !== "removed") state = null;
  } else if (type === "question" && row.question_state) {
    state = row.question_state as TargetState;
    if (state !== "removed" && !gone) preview = String(row.question_body);
  } else if (type === "answer" && row.question_state) {
    // An answer has no state of its own: there while its words are, and its question isn't removed.
    const there = row.question_answer !== null && row.question_answer !== undefined && row.question_state !== "removed";
    state = there ? "visible" : null;
    if (there && !gone) preview = String(row.question_answer);
  } else if (type === "trade_rating" && row.rating_state) {
    // A rating one member gave another after a sale (Marketplace v2): its stars and its words.
    state = row.rating_state as TargetState;
    if (state !== "removed" && !gone) preview = `${Number(row.rating_stars)}/5${row.rating_comment ? ` · ${String(row.rating_comment)}` : ""}`;
  }
  // A club's listing and a club's cover stay the club's when the account that made them goes.
  if (gone && type !== "listing" && type !== "club_cover") state = null;
  const listingId = row.listing_id === null || row.listing_id === undefined ? null : Number(row.listing_id);
  const app = playerAppOrigin();
  const link = (type === "listing" || type === "question" || type === "answer") && listingId !== null && preview !== null && app ? `${app}/market/${listingId}` : null;
  const sealedDetails = typeof row.details_sealed === "string" ? row.details_sealed : null;
  const sealedEvidence = typeof row.evidence_sealed === "string" ? row.evidence_sealed : null;
  return {
    reportId: id,
    reason: row.reason as ReportReason,
    severity: row.severity as ReportSeverity,
    queue: row.queue as "club" | "platform",
    status: row.status as QueueItem["status"],
    clubId: row.club_id === null ? null : Number(row.club_id),
    clubName: (row.club_name as string | null) ?? null,
    createdAt: iso(row.created_at),
    dueAt: iso(row.due_at),
    overdue: row.overdue === true,
    minutesLeft: Number(row.minutes_left),
    target: {
      type,
      id: Number(row.target_id),
      state,
      preview,
      photoUrl,
      ...(morePhotoUrls.length > 0 ? { morePhotoUrls } : {}),
      author: row.author_public_id ? { publicId: String(row.author_public_id), displayName: String(row.author_name) } : null,
      link,
    },
    urgent: row.urgent === true,
    authorKnown: row.author_id !== null && row.author_id !== undefined,
    reports: Number(row.reports ?? 0),
    details: words && sealedDetails ? open(seal, () => seal.open(id, sealedDetails)) : null,
    evidence: evidence && sealedEvidence ? open(seal, () => seal.openEvidence(id, sealedEvidence)) : null,
  };
}

/**
 * A club's queue, for one of its admins (`viewerId`): its open reports,
 * soonest deadline first. Reports about the viewer, or about the club's
 * owners and admins, are moved to the platform's queue as they are found.
 */
export async function clubQueue(db: Db, who: { tenantId: number; viewerId: number }, options: QueueOptions = {}): Promise<QueueItem[]> {
  if (!isId(who.tenantId) || !isId(who.viewerId)) return [];
  const seal = options.seal ?? moderationSeal();
  if (options.handled) {
    const { rows } = await db.query(
      `${SELECT}
       WHERE r.queue = 'club' AND r.club_id = $1 AND r.status <> 'open' AND r.handled_at > now() - make_interval(days => ${HANDLED_DAYS})
         AND ${ROLES_READABLE_SQL("$1")} AND NOT ${ABOUT_STAFF_SQL("$2")}
       ORDER BY r.handled_at DESC, r.id DESC LIMIT ${SHOWN}`,
      [who.tenantId, who.viewerId],
    );
    return rows.map((row) => toItem(row, seal, { words: false, evidence: false }));
  }
  const { rows } = await db.query(
    `${SELECT.replace("SELECT r.id,", `SELECT ${ABOUT_STAFF_SQL("$2")} AS about_staff, r.id,`)}
     WHERE r.queue = 'club' AND r.club_id = $1 AND r.status = 'open' AND ${ROLES_READABLE_SQL("$1")}
     ORDER BY ${ORDER_SQL} LIMIT ${SHOWN}`,
    [who.tenantId, who.viewerId],
  );
  const notTheirs = rows.filter((row) => row.about_staff === true).map((row) => Number(row.id));
  if (notTheirs.length) {
    await db.query(`UPDATE content_reports SET queue = 'platform' WHERE id = ANY($1::bigint[]) AND status = 'open' AND queue = 'club'`, [notTheirs]);
  }
  return rows.filter((row) => row.about_staff !== true).map((row) => toItem(row, seal, { words: true, evidence: false }));
}

/**
 * The platform's queue, for one of its moderators: every open report in the
 * platform's queue, and every club report from three quarters of its time
 * (PLATFORM_SEES_AT) or overdue, soonest deadline first, except reports
 * about the moderator. Empty for anyone who isn't one.
 */
export async function platformQueue(db: Db, who: { viewerId: number; platform: boolean }, options: QueueOptions = {}): Promise<QueueItem[]> {
  if (!who.platform || !isId(who.viewerId)) return [];
  const seal = options.seal ?? moderationSeal();
  const handled = options.handled === true;
  const { rows } = await db.query(
    `${SELECT}
     WHERE ${handled ? `r.status <> 'open' AND r.handled_at > now() - make_interval(days => ${HANDLED_DAYS})` : `r.status = 'open' AND (r.queue = 'platform' OR r.due_at <= now() OR now() >= r.created_at + (r.due_at - r.created_at) * ${PLATFORM_SEES_AT})`}
       AND a.author_id IS DISTINCT FROM $1::int
     ORDER BY ${handled ? "r.handled_at DESC, r.id DESC" : ORDER_SQL} LIMIT ${SHOWN}`,
    [who.viewerId],
  );
  return rows.map((row) => toItem(row, seal, { words: !handled, evidence: !handled }));
}

async function inTransaction<T>(db: TxDb, fn: (tx: Db) => Promise<T>): Promise<T> {
  if (typeof db.connect !== "function") throw new Error("act: the database must give a connection (connect()).");
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    const done = (await client.query("COMMIT")) as { command?: string };
    if (done.command === "ROLLBACK") throw new Error("act: the transaction didn't commit.");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/**
 * A moderator acts on a report. `not_found` for a report this moderator
 * can't see (another club's; about themselves or the club's staff, which it
 * then moves to the platform; closed, except to restore), exactly as for an
 * id nobody has. `forbidden` for an action that isn't theirs (removing or
 * suspending, from a club; anything, from someone who is neither).
 * `invalid` for an action that doesn't fit what the report is about (hiding
 * a profile or something gone, restoring what isn't hidden, suspending
 * nobody), a duration other than 7, 30 or for good, or a reason longer than
 * ACTION_REASON_MAX. Nothing is written unless the answer is ok, except the
 * move to the platform's queue.
 */
export async function act(
  db: TxDb,
  actor: Actor,
  reportId: number,
  action: ModerationAction,
  { reason = null, days, env = process.env, onRestored, onTakenDown }: ActOptions = {},
): Promise<Result<{ status: "actioned" | "dismissed" }, ActError>> {
  const asPlatform = actor.platform === true;
  const asClub = !asPlatform && isId(actor.tenantId);
  if (!isId(actor.playerId) || (!asPlatform && !asClub)) return err("forbidden");
  if (!isId(reportId)) return err("not_found");
  const cleanReason = typeof reason === "string" && reason.trim() !== "" ? reason.trim() : null;

  let restored = null as { postId: number; commentId?: number } | null;
  let takenDown = null as TakenDown | null;
  const result = await inTransaction(db, async (tx) => {
    const row = (
      await tx.query(
        `SELECT r.id, r.target_type, r.target_id, r.club_id, r.queue, r.status, r.reason, a.author_id,
                ${ABOUT_STAFF_SQL("$2")} AS about_staff, ${ROLES_READABLE_SQL("r.club_id")} AS roles_readable
         FROM content_reports r CROSS JOIN LATERAL (SELECT ${AUTHOR_SQL} AS author_id) a
         WHERE r.id = $1 FOR UPDATE OF r`,
        [reportId, actor.playerId],
      )
    ).rows[0];
    if (!row) return err("not_found");
    const isOpen = row.status === "open";
    const authorId = row.author_id === null ? null : Number(row.author_id);

    if (asClub) {
      if (row.queue !== "club" || Number(row.club_id) !== actor.tenantId || row.roles_readable !== true) return err("not_found");
      if (row.about_staff === true) {
        if (isOpen) await tx.query(`UPDATE content_reports SET queue = 'platform' WHERE id = $1 AND status = 'open'`, [reportId]);
        return err("not_found");
      }
    } else if (authorId === actor.playerId) return err("not_found");
    if (!isOpen && !AFTERWARDS.includes(action)) return err("not_found");
    if (!(asClub ? CLUB_ACTIONS : PLATFORM_ACTIONS).includes(action)) return err("forbidden");
    if (cleanReason !== null && cleanReason.length > ACTION_REASON_MAX) return err("invalid");

    const targetType = row.target_type as TargetType;
    const targetId = Number(row.target_id);
    // A listing's row next, before anything is decided: the three-report hide (lib/marketplace/visible.ts)
    // takes it first too, so the two never act on what the other is changing.
    if (targetType === "listing") await tx.query(`SELECT id FROM market_listings WHERE id = $1 FOR UPDATE`, [targetId]);
    // A trade rating has a state like a comment's (visible, hidden, removed): hidden or removed, it counts in nobody's summary.
    const table =
      targetType === "post" ? "social_posts" : targetType === "comment" ? "social_comments" : targetType === "question" ? "market_questions" : targetType === "trade_rating" ? "market_trade_ratings" : null;
    let recordAs: { type: TargetType; id: number } = { type: targetType, id: targetId };

    if (isTakenDownInPlace(targetType) && (action === "hide" || action === "remove" || action === "restore" || action === "club_ban")) {
      // Taken down in place (its own club's row, whichever queue): nothing to restore, and Social's switch-off isn't for these.
      if (action === "restore" || action === "club_ban" || !isOpen) return err("invalid");
      // A cover's address as it is, read before it is cleared: its file is deleted after the commit.
      const before =
        targetType === "club_cover" ? (await tx.query(`SELECT picture_url FROM moderation_club_target($1, $2) WHERE state = 'visible'`, [targetType, targetId])).rows[0] : undefined;
      const done = (await tx.query(`SELECT moderation_take_down($1, $2, $3) AS done`, [reportId, targetType, targetId])).rows[0];
      if (done?.done !== true) return err("invalid");
      takenDown = {
        targetType,
        targetId,
        authorId,
        action,
        clubId: row.club_id === null ? null : Number(row.club_id),
        ...(typeof before?.picture_url === "string" ? { coverUrl: before.picture_url } : {}),
      };
    } else if (targetType === "tag" && (action === "hide" || action === "remove" || action === "restore")) {
      // A tag is taken off, as the person tagged can take it off themselves. Nothing to restore: putting a tag back
      // would override the tagged person, who may have taken it off too. The words stay (report the post or the comment).
      if (action === "restore" || !isOpen) return err("invalid");
      const off = (
        await tx.query(
          `UPDATE social_tags t SET removed_at = now() WHERE t.id = $1 AND t.removed_at IS NULL
           RETURNING t.post_id, t.comment_id, (SELECT c.post_id FROM social_comments c WHERE c.id = t.comment_id) AS comment_post`,
          [targetId],
        )
      ).rows[0];
      if (!off) return err("invalid");
      const postId = off.post_id !== null ? Number(off.post_id) : Number(off.comment_post);
      takenDown = {
        targetType,
        targetId,
        authorId,
        action,
        postId,
        ...(off.comment_id !== null ? { commentId: Number(off.comment_id) } : {}),
        clubId: row.club_id === null ? null : Number(row.club_id),
      };
    } else if (action === "hide" || action === "remove" || action === "restore") {
      if (!table && targetType !== "listing" && targetType !== "answer") return err("invalid");
      if (targetType === "answer" && action === "restore") return err("invalid");
      if (action === "restore" && asClub) {
        // Not what the platform decided: the latest hide or removal must be this club's own (or the system's, three reports).
        const state =
          targetType === "listing"
            ? (
                await tx.query(
                  `SELECT CASE WHEN removed_by_moderation THEN 'removed' WHEN hidden_at IS NOT NULL THEN 'hidden' ELSE 'visible' END AS state FROM market_listings WHERE id = $1 FOR UPDATE`,
                  [targetId],
                )
              ).rows[0]?.state
            : (await tx.query(`SELECT state FROM ${table} WHERE id = $1 FOR UPDATE`, [targetId])).rows[0]?.state;
        if (state !== "hidden") return err("invalid");
        const latest = (
          await tx.query(
            `SELECT club_id, actor_id FROM moderation_actions WHERE target_type = $1 AND target_id = $2 AND action IN ('hide', 'remove') ORDER BY id DESC LIMIT 1`,
            [targetType, targetId],
          )
        ).rows[0];
        const systems = latest && latest.actor_id === null && latest.club_id === null && targetType === "listing";
        if (!latest || (!systems && (latest.club_id === null || Number(latest.club_id) !== actor.tenantId))) return err("forbidden");
      }
      if (action === "hide" && asClub && targetType === "listing") {
        // Hiding again what is already hidden writes a hide of this club's, which it could later restore: only over the system's own hide (three reports).
        const hidden = (await tx.query(`SELECT hidden_at IS NOT NULL AS hidden FROM market_listings WHERE id = $1`, [targetId])).rows[0]?.hidden === true;
        if (hidden) {
          const latest = (
            await tx.query(`SELECT club_id, actor_id FROM moderation_actions WHERE target_type = 'listing' AND target_id = $1 AND action IN ('hide', 'remove') ORDER BY id DESC LIMIT 1`, [targetId])
          ).rows[0];
          if (!latest || latest.actor_id !== null || latest.club_id !== null) return err("forbidden");
        }
      }
      let changed: { rows: Record<string, unknown>[] };
      if (targetType === "listing") {
        // Hide: out of sight (and confirms a hide the three reports made); remove: for good; restore: back.
        changed =
          action === "hide"
            ? await tx.query(`UPDATE market_listings SET hidden_at = coalesce(hidden_at, now()), updated_at = now() WHERE id = $1 AND NOT removed_by_moderation AND status <> 'removed' RETURNING id`, [targetId])
            : action === "restore"
              ? await tx.query(`UPDATE market_listings SET hidden_at = NULL, updated_at = now() WHERE id = $1 AND hidden_at IS NOT NULL AND NOT removed_by_moderation RETURNING id`, [targetId])
              : await tx.query(
                  `WITH gone AS (
                     UPDATE market_listings SET removed_by_moderation = true, status = 'removed', updated_at = now() WHERE id = $1 AND NOT removed_by_moderation RETURNING id
                   ), declined AS (
                     UPDATE market_commitments SET state = 'declined', updated_at = now() WHERE listing_id IN (SELECT id FROM gone) AND state = 'requested'
                   )
                   SELECT id FROM gone`,
                  [targetId],
                );
      } else if (targetType === "answer") {
        // An answer has no state: its words come off the question, which stays (the seller may answer again).
        changed = await tx.query(`UPDATE market_questions SET answer = NULL, answered_at = NULL WHERE id = $1 AND answer IS NOT NULL AND state <> 'removed' RETURNING id`, [targetId]);
      } else {
        const from = action === "restore" ? `'hidden'` : action === "hide" ? `'visible', 'held'` : `'visible', 'held', 'hidden'`;
        const to = action === "restore" ? "visible" : action === "hide" ? "hidden" : "removed";
        changed = await tx.query(`UPDATE ${table} SET state = $2 WHERE id = $1 AND state IN (${from}) RETURNING id`, [targetId, to]);
        if ((action === "hide" || action === "remove") && changed.rows.length > 0 && (targetType === "post" || targetType === "comment")) {
          const on = targetType === "comment" ? (await tx.query(`SELECT post_id FROM social_comments WHERE id = $1`, [targetId])).rows[0] : null;
          takenDown = {
            targetType,
            targetId,
            authorId,
            action,
            postId: targetType === "post" ? targetId : Number(on?.post_id),
            ...(targetType === "comment" ? { commentId: targetId } : {}),
            clubId: row.club_id === null ? null : Number(row.club_id),
          };
        }
        if (action === "restore" && changed.rows.length > 0) {
          if (targetType === "post") restored = { postId: targetId };
          else if (targetType === "comment") {
            const on = (await tx.query(`SELECT post_id FROM social_comments WHERE id = $1`, [targetId])).rows[0];
            if (on) restored = { postId: Number(on.post_id), commentId: targetId };
          }
        }
      }
      if (changed.rows.length === 0) return err("invalid");
    } else if (action === "suspend") {
      if (days !== null && !isSuspensionDays(days)) return err("invalid");
      if (authorId === null) return err("invalid");
      const until = days === null ? null : new Date(Date.now() + days * 24 * 60 * 60 * 1000);
      const s = await suspend(tx, { playerId: authorId, scope: "all", until, reasonCode: String(row.reason), actorId: actor.playerId }, env);
      if (!s.ok) return err("invalid");
      recordAs = { type: "profile", id: authorId };
    } else if (action === "unsuspend") {
      if (authorId === null) return err("invalid");
      const s = await unsuspend(tx, { playerId: authorId, scope: "all", reasonCode: "lifted", actorId: actor.playerId }, env);
      if (!s.ok) return err("invalid");
      recordAs = { type: "profile", id: authorId };
    } else if (action === "club_ban") {
      if (authorId === null || row.club_id === null) return err("invalid");
      const person = (await tx.query(`SELECT 1 FROM players WHERE id = $1 AND deleted_at IS NULL`, [authorId])).rows[0];
      if (!person) return err("invalid");
      await tx.query(`INSERT INTO social_club_bans (club_id, player_id, created_by) VALUES ($1, $2, $3) ON CONFLICT (club_id, player_id) DO NOTHING`, [row.club_id, authorId, actor.playerId]);
      recordAs = { type: "profile", id: authorId };
    }

    const status = action === "dismiss" || (AFTERWARDS.includes(action) && isOpen) ? "dismissed" : "actioned";
    if (isOpen) {
      // This report, and every other open one about the same thing that this moderator could act on.
      await tx.query(
        `UPDATE content_reports SET status = $4, handled_by = $5, handled_at = now()
         WHERE status = 'open' AND (id = $1 OR (target_type = $2 AND target_id = $3 AND ${asClub ? `queue = 'club' AND club_id = $6` : `$6::int IS NULL`}))`,
        [reportId, targetType, targetId, status, actor.playerId, asClub ? actor.tenantId : null],
      );
    }
    await recordAction(tx, { actorId: actor.playerId, targetType: recordAs.type, targetId: recordAs.id, action, reason: cleanReason, reportId, clubId: asClub ? actor.tenantId : null });
    return ok({ status: isOpen ? status : (row.status as "actioned" | "dismissed") });
  });
  if (result.ok && restored && onRestored) {
    try {
      onRestored(restored);
    } catch {
      // Telling is best effort.
    }
  }
  if (result.ok && takenDown && onTakenDown) {
    try {
      onTakenDown(takenDown);
    } catch {
      // Telling, and deleting a file, are best effort.
    }
  }
  return result;
}

/**
 * `act`, for a page's form: never throws. A database or code error is
 * logged with the report and the action only (never its message, which may
 * quote what was written) and answered `error`; the transaction was rolled
 * back, so nothing was written.
 */
export async function tryAct(
  db: TxDb,
  actor: Actor,
  reportId: number,
  action: ModerationAction,
  options: ActOptions = {},
): Promise<Result<{ status: "actioned" | "dismissed" }, TryActError>> {
  try {
    return await act(db, actor, reportId, action, options);
  } catch (e) {
    const code = e && typeof e === "object" && "code" in e && typeof e.code === "string" ? e.code : e instanceof Error ? e.name : "unknown";
    console.error(`[moderation] an action failed: report:${Number.isSafeInteger(reportId) ? reportId : "?"} ${String(action).slice(0, 20)} (${code.slice(0, 40)})`);
    return err("error");
  }
}

/**
 * The admin audit row for one of `act`'s answers (lib/admin-audit.ts,
 * recordAdminAction): the report and the action, and why it wasn't done.
 * Never the content, the reporter's words, or the moderator's reason.
 */
export function moderationAuditRecord(
  reportId: number,
  action: ModerationAction,
  result: Result<unknown, string>,
): { action: string; target: string; outcome: "ok" | "refused"; reason?: string; meta: { id: number; op: ModerationAction } } {
  return {
    action: `moderation.${action}`,
    target: `report:${reportId}`,
    outcome: result.ok ? "ok" : "refused",
    ...(result.ok ? {} : { reason: result.code }),
    meta: { id: reportId, op: action },
  };
}

