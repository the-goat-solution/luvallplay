// A club's own listings in Admin (Marketplace plan, Task 6): what the page
// at /admin/marketplace reads, and the club's side of the contact button.
//
// A club's listing is the club's (Task 2 after review). Whoever is the
// club's owner or admin NOW, not suspended from the Marketplace, while the
// club has the Marketplace (clubSeller, listings.ts), sees and acts on all
// of the club's listings, whoever listed them; anyone else gets `forbidden`.
// The writes are in listings.ts (create, edit, renew, sell, remove) and
// commitments.ts (confirm, decline, release); every one re-checks the
// person. The page (app/admin/(console)/marketplace) adds the step-up and
// the audit row (marketAuditRecord: ids, never words).
//
// The contact button, the club's side (Task 3 after review): once a buyer is
// confirmed, the admin acting is given the buyer's login email (the buyer
// agreed to it when committing), and the reveal row names that admin as the
// viewer and the buyer as the other person. The buyer, for their part, gets
// the club's contact address (contact.ts). Nothing else is revealed: the
// page's data names buyers by their marketplace name and public id only.
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share it.
import { shortName, type CommitState, type TradeRole } from "@luvallplay/core/marketplace";
import { err, ok, type Result } from "../moderation/result.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import type { Env } from "../juniors/switch-rule.ts";
import { clubOwnListings, isListingId, type ListingDetail } from "./browse.ts";
import { contactSubject, type Contact } from "./contact.ts";
import { clubSeller } from "./listings.ts";
import type { Db } from "./members.ts";

export type ClubBuyer = {
  id: number;
  state: Extract<CommitState, "requested" | "confirmed">;
  /** On the listing's current terms (a buyer on older ones can't be confirmed). */
  currentTerms: boolean;
  createdAt: string;
  buyer: { publicId: string; displayName: string };
};

/** One of a club listing's photos for the edit form, by its id: its file while there is one to show (null when gone). */
export type ClubListingPhoto = { id: number; url: string | null };

/** A club's listing as its admins see it, with the buyers still open on it and its photos in order, by id (for the edit form). */
export type ClubListing = ListingDetail & { commitments: ClubBuyer[]; photoIds: number[]; editPhotos: ClubListingPhoto[] };

/** A listing photo of the admin's own, filed under the club and on no listing yet: one the create and edit forms offer. */
export type SparePhoto = { id: number; url: string; waiting: boolean };

type Options = { env?: Env };

const iso = (v: unknown) => new Date(v as string | Date).toISOString();

/**
 * The club's own listings for one of its owners or admins now, newest first
 * (not those removed), each with its open buyers (requested or confirmed;
 * a buyer whose account is gone isn't listed). `forbidden` for anyone else.
 */
export async function clubListings(db: Db, actorId: number, clubId: number, { env = process.env }: Options = {}): Promise<Result<ClubListing[], "forbidden">> {
  if (!(await clubSeller(db, actorId, clubId, env))) return err("forbidden");
  const listings = await clubOwnListings(db, clubId, actorId);
  const open = listings.filter((l) => (l.own?.status === "active" || l.own?.status === "committed") && !l.own.hidden).map((l) => l.id);
  const byListing = new Map<number, ClubBuyer[]>();
  if (open.length) {
    const { rows } = await db.query(
      `SELECT c.id, c.listing_id, c.state, c.terms_version, c.created_at, l.terms_version AS current_terms, mm.public_id, mm.display_name
       FROM market_commitments c
       JOIN market_listings l ON l.id = c.listing_id
       JOIN players b ON b.id = c.buyer_id AND b.deleted_at IS NULL
       JOIN market_members mm ON mm.player_id = c.buyer_id
       WHERE c.listing_id = ANY($1::bigint[]) AND c.state IN ('requested', 'confirmed')
       ORDER BY c.created_at, c.id`,
      [open],
    );
    for (const r of rows) {
      const id = Number(r.listing_id);
      const list = byListing.get(id) ?? [];
      list.push({
        id: Number(r.id),
        state: r.state as ClubBuyer["state"],
        currentTerms: Number(r.terms_version) === Number(r.current_terms),
        createdAt: iso(r.created_at),
        buyer: { publicId: String(r.public_id), displayName: String(r.display_name) },
      });
      byListing.set(id, list);
    }
  }
  // Each photo id with its own file, joined in the database (never paired with ListingDetail.photos by array index).
  const photos = new Map<number, ClubListingPhoto[]>();
  if (listings.length) {
    const { rows } = await db.query(
      `SELECT lp.listing_id, lp.photo_id, ps.url, ps.state
       FROM market_listing_photos lp
       LEFT JOIN market_photo_states($1::bigint[], $2::int) ps ON ps.listing_id = lp.listing_id AND ps.position = lp.position
       WHERE lp.listing_id = ANY($1::bigint[]) ORDER BY lp.listing_id, lp.position`,
      [listings.map((l) => l.id), actorId],
    );
    for (const r of rows) {
      const url = r.state === "approved" || r.state === "waiting" ? ((r.url as string | null) ?? null) : null;
      photos.set(Number(r.listing_id), [...(photos.get(Number(r.listing_id)) ?? []), { id: Number(r.photo_id), url }]);
    }
  }
  return ok(
    listings.map((l) => {
      const editPhotos = photos.get(l.id) ?? [];
      return { ...l, commitments: byListing.get(l.id) ?? [], photoIds: editPhotos.map((p) => p.id), editPhotos };
    }),
  );
}

/** How many spare photos the forms offer, newest first. */
export const SPARE_PHOTOS_SHOWN = 24;

/**
 * The admin's own listing photos filed under the club, not deleted, approved
 * or waiting for the check, and on no listing: what they can put on a new
 * listing or add to one. Empty for anyone who can't act for the club.
 */
export async function sparePhotos(db: Db, actorId: number, clubId: number, { env = process.env }: Options = {}): Promise<SparePhoto[]> {
  if (!(await clubSeller(db, actorId, clubId, env))) return [];
  const { rows } = await db.query(
    `SELECT ph.id, ph.display_url, ph.status FROM player_photos ph
     WHERE ph.player_id = $1 AND ph.tenant_id = $2 AND ph.purpose = 'market' AND ph.deleted_at IS NULL AND ph.status IN ('approved', 'needs_review')
       AND NOT EXISTS (SELECT 1 FROM market_listing_photos lp WHERE lp.photo_id = ph.id)
     ORDER BY ph.id DESC LIMIT ${SPARE_PHOTOS_SHOWN}`,
    [actorId, clubId],
  );
  return rows.map((r) => ({ id: Number(r.id), url: String(r.display_url), waiting: r.status !== "approved" }));
}

/**
 * The club's side of the contact button: the confirmed buyer's email,
 * subject and marketplace name, for one of the club's owners or admins now
 * (`forbidden` for anyone else). `not_found` unless the listing is the
 * club's, `committed` or `sold`, not hidden or removed by a moderator, and
 * its confirmed buyer a live account, not suspended, still in the listing's
 * club. One reveal row per answer given (the admin acting as the viewer),
 * none per refusal, in the same statement that reads the email.
 */
export async function clubContact(db: Db, actorId: number, clubId: number, listingId: unknown, { env = process.env }: Options = {}): Promise<Result<Contact, "forbidden" | "not_found">> {
  if (!(await clubSeller(db, actorId, clubId, env))) return err("forbidden");
  if (!isListingId(listingId)) return err("not_found");
  const { rows } = await db.query(
    `WITH other AS (
       SELECT l.id AS listing_id, l.title, o.id AS other_id, o.email, mm.display_name
       FROM market_listings l
       JOIN market_commitments c ON c.listing_id = l.id AND c.state = 'confirmed'
       JOIN players o ON o.id = c.buyer_id AND o.deleted_at IS NULL
       LEFT JOIN market_members mm ON mm.player_id = o.id
       WHERE l.id = $2 AND l.seller_club_id = $3 AND l.hidden_at IS NULL AND NOT l.removed_by_moderation AND l.status IN ('committed', 'sold')
         AND coalesce(o.email, '') <> '' AND ${notSuspendedSql("o.id", "market")}
         AND EXISTS (SELECT 1 FROM market_clubs_of(o.id) mc(club_id) WHERE mc.club_id = l.club_id)
     ), logged AS (
       INSERT INTO market_contact_reveals (listing_id, viewer_id, other_id) SELECT listing_id, $1, other_id FROM other RETURNING listing_id
     )
     SELECT o.title, o.email, o.display_name FROM other o JOIN logged ON logged.listing_id = o.listing_id`,
    [actorId, listingId, clubId],
  );
  const r = rows[0];
  if (!r) return err("not_found");
  return ok({ email: String(r.email), subject: contactSubject(String(r.title), true), name: r.display_name === null || r.display_name === undefined ? "" : String(r.display_name) });
}

/** What a club's listing action is called in the admin audit log. */
export type MarketAuditAction =
  | "market.create"
  | "market.update"
  | "market.renew"
  | "market.sold"
  | "market.remove"
  | "market.photo"
  | "market.confirm"
  | "market.decline"
  | "market.release"
  | "market.contact";

/**
 * The admin audit row (lib/admin-audit.ts, recordAdminAction) for one of
 * the page's actions: the listing by id (`listing:new` for a listing being
 * made; `listing:invalid` when any other action named no listing, or a
 * malformed one),
 * the outcome, the code it was refused with, and ids only in `meta`. Never
 * the listing's words, a price, a buyer's name or an email.
 */
export function marketAuditRecord(
  action: MarketAuditAction,
  listingId: number | null,
  result: Result<unknown, string>,
  ids: { commitmentId?: number; photoId?: number } = {},
): { action: MarketAuditAction; target: string; outcome: "ok" | "refused"; reason?: string; meta: Record<string, number> } {
  const meta: Record<string, number> = {};
  if (listingId !== null) meta.id = listingId;
  for (const [k, v] of Object.entries(ids)) if (typeof v === "number" && Number.isSafeInteger(v)) meta[k] = v;
  return {
    action,
    target: `listing:${listingId ?? (action === "market.create" ? "new" : "invalid")}`,
    outcome: result.ok ? "ok" : "refused",
    ...(result.ok ? {} : { reason: result.code }),
    meta,
  };
}

/** A trade rating as the club's admins read it: what any member reads on a profile, plus whether a moderator hid it. */
export type ClubTradeRating = {
  id: number;
  stars: number;
  comment: string | null;
  /** The role of the person rated. */
  as: TradeRole;
  /** The person rated, by their marketplace name. */
  about: string;
  /** The writer's first name and initial; null once their account is gone. */
  by: string | null;
  state: "visible" | "hidden";
  at: string;
};

/**
 * The published ratings of sales between members whose listing was filed
 * under this club, newest first (50 at most), for one of the club's owners
 * or admins now. Read-only: exactly what a member's profile shows (stars,
 * comment, the writer's first name and initial), and those a moderator hid
 * (their comment is not repeated). Never an unpublished rating, a buyer who
 * hasn't been rated, or an email. A rating is hidden through its report
 * (Moderation), not here. `forbidden` for anyone else.
 */
export async function clubTradeRatings(db: Db, actorId: number, clubId: number, { env = process.env }: Options = {}): Promise<Result<ClubTradeRating[], "forbidden">> {
  if (!(await clubSeller(db, actorId, clubId, env))) return err("forbidden");
  const { rows } = await db.query(
    `SELECT r.id, r.stars, r.comment, r.rater_role, r.state, COALESCE(r.published_at, t.rating_closes_at) AS at, em.display_name AS about, wm.display_name AS by_name
     FROM market_trade_ratings r
     JOIN market_trades t ON t.id = r.trade_id AND t.club_id = $1 AND t.status = 'completed'
     JOIN players ep ON ep.id = r.ratee_id AND ep.deleted_at IS NULL
     JOIN market_members em ON em.player_id = r.ratee_id
     LEFT JOIN players wp ON wp.id = r.rater_id AND wp.deleted_at IS NULL
     LEFT JOIN market_members wm ON wm.player_id = wp.id
     WHERE r.state IN ('visible', 'hidden') AND (r.published_at IS NOT NULL OR t.rating_closes_at <= now())
     ORDER BY COALESCE(r.published_at, t.rating_closes_at) DESC, r.id DESC
     LIMIT 50`,
    [clubId],
  );
  return ok(
    rows.map((r) => ({
      id: Number(r.id),
      stars: Number(r.stars),
      comment: r.state === "visible" && r.comment !== null ? String(r.comment) : null,
      as: r.rater_role === "buyer" ? ("seller" as const) : ("buyer" as const),
      about: String(r.about),
      by: r.by_name === null || r.by_name === undefined ? null : shortName(String(r.by_name)),
      state: r.state as "visible" | "hidden",
      at: iso(r.at),
    })),
  );
}
