// A person's rights over their Marketplace data: deleting it with the account,
// and reading it in "Download my data" (Marketplace plan, Task 5).
//
// forgetMarket() is called by BOTH account-delete paths (lib/app-account.ts
// for the app, app/api/profile/delete for the website) BEFORE forgetSocial
// and deletePlayerAccount, and it throws when it can't finish. The caller
// must fail too: `500 delete_failed`, the account stays, the person stays
// signed in and can try again. It must come before forgetSocial: a listing's
// photo can't be deleted while the listing uses it (market_listing_photos is
// RESTRICT), and forgetSocial deletes every listing photo of the account.
//
// What goes, for good (rows deleted, not marked):
//   their own (player) listings, in every state, with what hangs off them:
//   the listing photos (rows and files), the questions anyone asked on them
//   (and their own answers), every commitment to them, every notice about
//   them. Their questions on other people's listings. Their commitments to
//   other people's listings. Their own notices. Their membership row (the
//   marketplace name and public id).
// What the other person sees:
//   - a buyer of one of their listings (waiting or confirmed): the listing is
//     gone, `not_found`, as a listing removed; the contact button with it.
//     Their commitment goes with it, so it no longer counts towards their 10.
//   - a seller they had committed to: the commitment is gone. A confirmed one
//     puts the listing back from `committed` to `active` (as the buyer
//     withdrawing would, listingAfterCommitEvent), so someone else can buy it;
//     a `sold` listing stays sold. No notice: no notice kind says "your buyer
//     left", and a notice can't point at nobody.
//   - someone who asked on their listing: the question and the answer are
//     gone with the listing. Someone whose listing they asked on: their
//     question is gone, with the seller's answer to it.
// What stays, on purpose:
//   market_contact_reveals, the log of every email the contact button gave.
//   It is append only (the app's role can't update or delete a row, 0028) and
//   holds ids and a time only: the listing id, who was given the email, and
//   whose it was (or the club's id). No email, no name, no words. It is how
//   a misuse of someone's email is traced afterwards, so it outlives the
//   listing and the account, as moderation_actions and player_suspensions do
//   (plan: "reveal rows keep ids only").
//   player_suspensions (Social's: forgetSocial carries them first).
//   Reports about their listings, questions and answers: the target is gone,
//   the queue shows "content removed" (content_reports.target_id stays, as
//   for Social). A child_safety report's evidence about a listing is its
//   title and description, sealed, not its photos, so no listing photo is
//   kept for it.
// A CLUB's listing they created (as an owner or admin, in Admin) is the
// club's, not theirs: it stays, and moves to the club's first owner
// (earliest granted, then lowest id; an admin when no other owner is left),
// with its photos (player_photos.player_id; the files keep their path,
// which carries the creator's account id). With no other owner or admin
// left to run it, it goes like their own.
//
// Order, and why nothing is left half done: ONE transaction on one
// connection, the account's row locked first (FOR UPDATE, as forgetSocial),
// so a listing, question or commitment they send at that moment waits for
// the COMMIT. The listing photo files are removed inside it, last, before
// COMMIT: if the store can't, it throws and every row is back. A deadlock
// with another request on the same rows is tried again, up to three times.
// Both delete paths call it once more after the account is deleted, for
// anything sent while it was going.
//
// TENANT_SCOPE=enforce. The market tables are platform-wide, so everything
// above is done for every club. player_photos and club_roles are a club's:
// this connection sees one club's. A listing of theirs in ANOTHER club is
// deleted, but its photos' rows and files can't be seen: their ids are
// returned and logged (without the person), as forgetSocial does. A club
// listing of ANOTHER club can't be handed over (that club's owners and its
// photos are out of reach): it is left as it is, naming the account, and
// its id is returned and logged. Lane T's cross-club read or a platform-side
// job would close both; not built (Social's Task 6 release check (1)).
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share it.
import { listingAfterCommitEvent, type ListingStatus } from "@luvallplay/core/marketplace";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import { deleteSocialPhotos, type DeleteOptions } from "../social/photos.ts";
import type { Db, RightsDb } from "../social/data-rights.ts";

export type { RightsDb };

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;
const iso = (v: unknown): string => new Date(v as string | Date).toISOString();
const isoOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : iso(v));

export type ForgetMarketOptions = {
  /** Removes the photo files, and throws when it can't. Default: this deployment's photo store. */
  deleteFiles?: DeleteOptions["deleteFiles"];
};

export type MarketForgotten = {
  /** Listings deleted: their own, and club listings nobody was left to run. */
  listings: number;
  /** Questions they asked on other people's listings. */
  questions: number;
  /** Commitments they made to other people's listings. */
  commitments: number;
  /** Their own notices. */
  notices: number;
  /** Listing photos removed, rows and files. */
  photos: number;
  /** Club listings they created, handed to the club's first owner. */
  clubListingsMoved: number;
  /** Club listings of another club that this connection can't hand over (TENANT_SCOPE=enforce): left as they are. */
  clubListingsLeft: number[];
  /** Photos of deleted listings that this connection can't see (another club's, under TENANT_SCOPE=enforce): still in the store. */
  unreachablePhotoIds: number[];
};

const LOCK_TIMEOUT = "10s";
const DEADLOCK = "40P01";
const TRIES = 3;

/**
 * Deletes everything the Marketplace holds that this person wrote or that
 * names them, except the reveal log (see the top of the file). Throws when it
 * can't finish, and then nothing has changed. Safe to call again, and for an
 * account with no Marketplace data.
 */
export async function forgetMarket(db: RightsDb, playerId: number, options: ForgetMarketOptions = {}): Promise<MarketForgotten> {
  if (!isId(playerId)) throw new Error("forgetMarket: the account id must be a positive whole number.");
  if (typeof (db as Partial<RightsDb>)?.connect !== "function") throw new Error("forgetMarket: the database must be able to give a connection (connect()), for the transaction.");
  for (let attempt = 1; ; attempt++) {
    try {
      return await forgetOnce(db, playerId, options);
    } catch (e) {
      if ((e as { code?: unknown } | null)?.code !== DEADLOCK || attempt >= TRIES) throw e;
    }
  }
}

const ids = (rows: Record<string, unknown>[], column = "id") => rows.map((r) => Number(r[column]));

async function forgetOnce(db: RightsDb, playerId: number, { deleteFiles }: ForgetMarketOptions): Promise<MarketForgotten> {
  const client = await db.connect();
  let broken: Error | undefined;
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`);
    await client.query(`SELECT id FROM players WHERE id = $1 FOR UPDATE`, [playerId]);

    // Their own listings, then the club listings they created: locked, in id order, before any commitment.
    const own = ids((await client.query(`SELECT id FROM market_listings WHERE seller_player_id = $1 AND seller_club_id IS NULL ORDER BY id FOR UPDATE`, [playerId])).rows);
    const clubs = (await client.query(`SELECT id, seller_club_id FROM market_listings WHERE seller_player_id = $1 AND seller_club_id IS NOT NULL ORDER BY id FOR UPDATE`, [playerId])).rows;

    // A club's listing stays the club's: to its first owner (an admin if no other owner is left), with its photos.
    let clubListingsMoved = 0;
    const clubListingsLeft: number[] = [];
    for (const l of clubs) {
      const listingId = Number(l.id);
      const photoIds = ids((await client.query(`SELECT photo_id FROM market_listing_photos WHERE listing_id = $1 ORDER BY position`, [listingId])).rows, "photo_id");
      const seen = photoIds.length === 0 ? [] : ids((await client.query(`SELECT id FROM player_photos WHERE id = ANY($1::int[])`, [photoIds])).rows);
      if (seen.length < photoIds.length) {
        // Another club's (TENANT_SCOPE=enforce): its owners and its photos are out of reach.
        clubListingsLeft.push(listingId);
        continue;
      }
      const heir = (
        await client.query(
          `SELECT r.player_id FROM club_roles r JOIN players p ON p.id = r.player_id AND p.deleted_at IS NULL
           WHERE r.tenant_id = $2 AND r.role IN ('owner', 'admin') AND r.player_id <> $1
           ORDER BY (r.role = 'owner') DESC, r.granted_at, r.player_id LIMIT 1`,
          [playerId, Number(l.seller_club_id)],
        )
      ).rows[0];
      if (!heir) {
        // Nobody is left to run it: it goes like their own.
        own.push(listingId);
        continue;
      }
      await client.query(`UPDATE player_photos SET player_id = $3 WHERE id = ANY($2::int[]) AND player_id = $1`, [playerId, photoIds, Number(heir.player_id)]);
      await client.query(`UPDATE market_listings SET seller_player_id = $3, updated_at = now() WHERE id = $2 AND seller_player_id = $1`, [playerId, listingId, Number(heir.player_id)]);
      clubListingsMoved++;
    }
    own.sort((a, b) => a - b);

    // A confirmed commitment of theirs on someone else's listing: that listing goes back on sale, as a withdrawal would.
    const reserved = (
      await client.query(
        `SELECT l.id, l.status FROM market_listings l
         WHERE l.id IN (SELECT c.listing_id FROM market_commitments c WHERE c.buyer_id = $1 AND c.state = 'confirmed') AND NOT (l.id = ANY($2::bigint[]))
         ORDER BY l.id FOR UPDATE OF l`,
        [playerId, own],
      )
    ).rows;
    for (const l of reserved) {
      const next = listingAfterCommitEvent(l.status as ListingStatus, "confirmed", "withdraw");
      if (next !== null && next !== l.status) await client.query(`UPDATE market_listings SET status = $2, updated_at = now() WHERE id = $1`, [Number(l.id), next]);
    }

    const photoIds = own.length === 0 ? [] : ids((await client.query(`SELECT photo_id FROM market_listing_photos WHERE listing_id = ANY($1::bigint[]) ORDER BY photo_id`, [own])).rows, "photo_id");
    // Theirs: nobody can ask on or commit to their own listing, so these are all on other people's.
    const commitments = (await client.query(`DELETE FROM market_commitments WHERE buyer_id = $1 RETURNING id`, [playerId])).rows.length;
    const questions = (await client.query(`DELETE FROM market_questions WHERE asker_id = $1 RETURNING id`, [playerId])).rows.length;
    const notices = (await client.query(`DELETE FROM market_notices WHERE player_id = $1 RETURNING id`, [playerId])).rows.length;
    // The listings, and with them (ON DELETE CASCADE) their photo list and everyone's questions, commitments and notices about them.
    const listings = own.length === 0 ? 0 : (await client.query(`DELETE FROM market_listings WHERE id = ANY($1::bigint[]) RETURNING id`, [own])).rows.length;
    await client.query(`DELETE FROM market_members WHERE player_id = $1`, [playerId]);

    // The photos of the deleted listings that this connection can see; the rest are another club's.
    const seen = photoIds.length === 0 ? [] : ids((await client.query(`SELECT id FROM player_photos WHERE id = ANY($1::int[])`, [photoIds])).rows);
    const unreachablePhotoIds = photoIds.filter((id) => !seen.includes(id));
    // Last, so only the COMMIT can fail after it. Throws when the store can't: ROLLBACK.
    const { photos } = seen.length === 0 ? { photos: 0 } : await deleteSocialPhotos(client, playerId, { among: seen, deleteFiles });
    const committed = await client.query("COMMIT");
    if (committed?.command !== "COMMIT") throw new Error("forgetMarket: nothing was deleted. The transaction didn't commit.");
    // No person in either line: the ids are enough for whoever has to act.
    if (unreachablePhotoIds.length > 0) {
      console.error(`[market] account deletion: ${unreachablePhotoIds.length} listing photo(s) filed under another club can't be reached from this deployment and are still in the store: player_photos ids ${unreachablePhotoIds.join(", ")}.`);
    }
    if (clubListingsLeft.length > 0) {
      console.error(`[market] account deletion: ${clubListingsLeft.length} club listing(s) of another club can't be handed to that club's owner from this deployment and still name the account: market_listings ids ${clubListingsLeft.join(", ")}.`);
    }
    return { listings, questions, commitments, notices, photos, clubListingsMoved, clubListingsLeft, unreachablePhotoIds };
  } catch (e) {
    await client.query("ROLLBACK").catch((rollbackError: unknown) => {
      broken = rollbackError instanceof Error ? rollbackError : new Error(String(rollbackError));
    });
    throw e;
  } finally {
    if (broken) client.release(broken);
    else client.release();
  }
}

/** Another person, as the export names them: their marketplace public id and name, never a real name, an email or an account id. */
export type MarketPerson = { publicId: string | null; displayName: string | null } | { club: string };

export type MarketExport = {
  member: { publicId: string; displayName: string; adultConfirmedAt: string; rulesVersion: string; joinedAt: string } | null;
  /** Their own listings in every state (a club's listing they made is the club's, not here), with their own photos' URLs. */
  listings: {
    id: number;
    status: string;
    title: string;
    description: string;
    priceMinor: number;
    currency: string;
    category: string;
    condition: string;
    sport: string;
    city: string | null;
    renewals: number;
    termsVersion: number;
    hiddenByModerator: boolean;
    removedByModerator: boolean;
    photoUrls: string[];
    expiresAt: string;
    createdAt: string;
    updatedAt: string;
  }[];
  /** Their answers to questions on their listings, by the question's id (not the question: someone else wrote it). */
  answers: { listingId: number; questionId: number; answer: string; answeredAt: string }[];
  /** Questions they asked, by listing id (not the listing's words, nor the seller's answer). */
  questions: { id: number; listingId: number; state: string; body: string; answered: boolean; createdAt: string }[];
  /** "I want to buy": theirs, by listing id. */
  commitments: { id: number; listingId: number; state: string; termsVersion: number; emailShareConsentedAt: string; createdAt: string; updatedAt: string }[];
  /**
   * The contact button's log as it concerns them: `you_were_given` another
   * person's (or a club's) email, or `yours_was_given` to another person.
   * Never the email itself.
   */
  contacts: { listingId: number; direction: "you_were_given" | "yours_was_given"; other: MarketPerson; createdAt: string }[];
  notices: { kind: string; listingId: number; createdAt: string; readAt: string | null }[];
};

/**
 * What the Marketplace holds that this person wrote or chose, for "Download
 * my data". Nothing written by anyone else: no questions on their listings,
 * no listing text of the listings they asked on or committed to, no
 * commitments of others to their listings. Other people appear by
 * marketplace public id, and by name only while they are in sight (a live
 * account, not suspended from the Marketplace): a name someone took after a
 * suspension isn't handed out. Every list has a full sort order, so the
 * export is the same every time. Under TENANT_SCOPE=enforce a photo filed
 * under another club isn't visible here, so it isn't in `photoUrls`.
 */
export async function exportMarket(db: Db, playerId: number): Promise<MarketExport> {
  const q = async (text: string) => (await db.query(text, [playerId])).rows;
  const [member] = await q(`SELECT public_id, display_name, adult_confirmed_at, rules_version, created_at FROM market_members WHERE player_id = $1`);
  const listings = await q(
    `SELECT l.*, ARRAY(
       SELECT ph.display_url FROM market_listing_photos lp
       JOIN player_photos ph ON ph.id = lp.photo_id AND ph.player_id = l.seller_player_id AND ph.purpose = 'market' AND ph.deleted_at IS NULL
       WHERE lp.listing_id = l.id ORDER BY lp.position) AS photo_urls
     FROM market_listings l WHERE l.seller_player_id = $1 AND l.seller_club_id IS NULL ORDER BY l.created_at, l.id`,
  );
  const answers = await q(
    `SELECT q.id, q.listing_id, q.answer, q.answered_at FROM market_questions q JOIN market_listings l ON l.id = q.listing_id
     WHERE l.seller_player_id = $1 AND l.seller_club_id IS NULL AND q.answer IS NOT NULL ORDER BY q.answered_at, q.id`,
  );
  const questions = await q(`SELECT id, listing_id, state, body, answer IS NOT NULL AS answered, created_at FROM market_questions WHERE asker_id = $1 ORDER BY created_at, id`);
  const commitments = await q(`SELECT id, listing_id, state, terms_version, email_share_consented_at, created_at, updated_at FROM market_commitments WHERE buyer_id = $1 ORDER BY created_at, id`);
  const contacts = await q(
    `SELECT r.listing_id, CASE WHEN r.viewer_id = $1 THEN 'you_were_given' ELSE 'yours_was_given' END AS direction, r.created_at,
            t.name AS club_name, mm.public_id,
            CASE WHEN o.deleted_at IS NULL AND ${notSuspendedSql("o.id", "market")} THEN mm.display_name END AS display_name
     FROM market_contact_reveals r
     LEFT JOIN players o ON o.id = CASE WHEN r.viewer_id = $1 THEN r.other_id ELSE r.viewer_id END
     LEFT JOIN market_members mm ON mm.player_id = o.id
     LEFT JOIN tenants t ON r.viewer_id = $1 AND t.id = r.other_club_id
     WHERE r.viewer_id = $1 OR r.other_id = $1
     ORDER BY r.created_at, r.id`,
  );
  const notices = await q(`SELECT kind, listing_id, created_at, read_at FROM market_notices WHERE player_id = $1 ORDER BY created_at, id`);

  return {
    member: member
      ? { publicId: String(member.public_id), displayName: String(member.display_name), adultConfirmedAt: iso(member.adult_confirmed_at), rulesVersion: String(member.rules_version), joinedAt: iso(member.created_at) }
      : null,
    listings: listings.map((r) => ({
      id: Number(r.id),
      status: String(r.status),
      title: String(r.title),
      description: String(r.description),
      priceMinor: Number(r.price_minor),
      currency: String(r.currency),
      category: String(r.category),
      condition: String(r.condition),
      sport: String(r.sport),
      city: typeof r.city === "string" ? r.city : null,
      renewals: Number(r.renewals),
      termsVersion: Number(r.terms_version),
      hiddenByModerator: r.hidden_at !== null,
      removedByModerator: r.removed_by_moderation === true,
      photoUrls: (Array.isArray(r.photo_urls) ? r.photo_urls : []).map(String),
      expiresAt: iso(r.expires_at),
      createdAt: iso(r.created_at),
      updatedAt: iso(r.updated_at),
    })),
    answers: answers.map((r) => ({ listingId: Number(r.listing_id), questionId: Number(r.id), answer: String(r.answer), answeredAt: iso(r.answered_at) })),
    questions: questions.map((r) => ({ id: Number(r.id), listingId: Number(r.listing_id), state: String(r.state), body: String(r.body), answered: r.answered === true, createdAt: iso(r.created_at) })),
    commitments: commitments.map((r) => ({
      id: Number(r.id),
      listingId: Number(r.listing_id),
      state: String(r.state),
      termsVersion: Number(r.terms_version),
      emailShareConsentedAt: iso(r.email_share_consented_at),
      createdAt: iso(r.created_at),
      updatedAt: iso(r.updated_at),
    })),
    contacts: contacts.map((r) => ({
      listingId: Number(r.listing_id),
      direction: r.direction === "you_were_given" ? ("you_were_given" as const) : ("yours_was_given" as const),
      other:
        typeof r.club_name === "string"
          ? { club: r.club_name }
          : { publicId: typeof r.public_id === "string" ? r.public_id : null, displayName: typeof r.display_name === "string" ? r.display_name : null },
      createdAt: iso(r.created_at),
    })),
    notices: notices.map((r) => ({ kind: String(r.kind), listingId: Number(r.listing_id), createdAt: iso(r.created_at), readAt: isoOrNull(r.read_at) })),
  };
}
