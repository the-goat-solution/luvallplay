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
//   It is append only (the app's role can't update or delete a row, 0031) and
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
// Trades and trade ratings (Marketplace v2, 0069; decided in
// docs/design/marketplace-v2-backend/ratings-design.md):
//   - ratings ABOUT them are deleted: they describe a person who asked to be
//     forgotten, and a reputation nobody can look up any more.
//   - ratings they WROTE keep their stars, with no name and no words
//     (rater_id NULL, the comment deleted): the other person earned that
//     reputation in a real sale, and taking it away would let anyone wipe a
//     bad (or good) rating they gave by deleting their account. What is left
//     is a number with nobody behind it ("a former member").
//   - their trades no longer name them (seller_id or buyer_id NULL). One not
//     yet complete is cancelled: nobody is left to confirm it or to rate. A
//     trade nothing is left of (no rating) is deleted.
// A CLUB's listing they created (as an owner or admin, in Admin) is the
// club's, not theirs: it stays, and moves to the club's first owner
// (earliest granted, then lowest id; an admin when no other owner is left;
// a deleted account is never chosen), with its photos (player_photos.
// player_id; the files keep their path, which carries the creator's account
// id). With no other owner or admin left to run it, it goes like their own.
// Decided here: their answers to questions on such a listing stay with it,
// words included. An answer has no author of its own (it is the listing's
// seller's), so it is the club's answer now, as the listing is; the club's
// owners can still have it removed through the review queue.
//
// Order, and why nothing is left half done: ONE transaction on one
// connection, the account's row locked first (FOR UPDATE, as forgetSocial),
// so a listing, question or commitment they send at that moment waits for
// the COMMIT. A deadlock with another request on the same rows is tried
// again, up to three times; a row held past the 10 second lock_timeout
// (55P03) fails it. The listing photos' ROWS go inside it
// (market_forget_listing_photos, 0034, in every club); their FILES only
// after the COMMIT, so a COMMIT that fails, or a statement that keeps losing
// a deadlock, leaves every listing with its pictures. Then:
//   - the store removes the files: done.
//   - the store says no, for now: it throws, and the caller fails the
//     deletion (`500 delete_failed`, the account stays, still signed in).
//     The rows are gone already, so the files are no row's: the retry's
//     Social pass removes them from the person's own folders
//     (deleteUnregisteredPhotoFiles, which stops the deletion while it
//     can't), and the periodic sweep removes any no row names after a day.
//   - the store can NEVER remove them (no store connected, or not its own:
//     the store moved): asking again can't help, so the deletion goes on;
//     the files are reported (`filesLeft`, a log line with the photo ids and
//     the store's host, never a URL or a person, and an email with the count
//     to PLATFORM_MODERATOR_EMAILS).
// Both delete paths call it once more after the account is deleted, for
// anything sent while it was going.
//
// TENANT_SCOPE=enforce. The market tables are platform-wide, so everything
// above is done for every club, and market_forget_listing_photos deletes a
// listing's photos in any club. club_roles is a club's: this connection sees
// one club's (app_tenant_id()). A club listing of ANOTHER club can't be
// handed over (its owners can't be read in order, and its photos can't be
// moved): while that club still has an owner or admin (market_club_admins,
// 0033) it is left as it is, naming the account, and its id is returned and
// logged (without the person); with nobody left there, it goes like their
// own. Lane T's cross-club read or a platform-side job would close the
// handover; not built (Social's Task 6 release check (1)).
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share it.
import { TRADE_LIMITS, listingAfterCommitEvent, type ListingStatus } from "@luvallplay/core/marketplace";
import { sendFilesLeftAlert, type FilesLeftAlert } from "../moderation/alerts.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import { removePhotoFiles, type DeleteOptions } from "../social/photos.ts";
import { tellFilesLeft, type Db, type RightsDb } from "../social/data-rights.ts";

export type { RightsDb };

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;
const iso = (v: unknown): string => new Date(v as string | Date).toISOString();
const isoOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : iso(v));

export type ForgetMarketOptions = {
  /** Removes the photo files, and throws when it can't. Default: this deployment's photo store. */
  deleteFiles?: DeleteOptions["deleteFiles"];
  /** Tells the platform's moderators that files were left behind (counts only). Default: lib/moderation/alerts.ts's email. */
  alert?: (alert: FilesLeftAlert) => Promise<unknown>;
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
  /** Listing photos removed (rows, in every club; their files after the COMMIT). */
  photos: number;
  /** Trade ratings about them: deleted. */
  ratingsRemoved: number;
  /** Trade ratings they wrote: the stars stay, with no name and no words. */
  ratingsAnonymised: number;
  /** Trades that named them: no longer do (deleted when nothing was left of them). */
  trades: number;
  /** Club listings they created, handed to the club's first owner. */
  clubListingsMoved: number;
  /** Club listings of another club that this connection can't hand over (TENANT_SCOPE=enforce), while that club has someone to run them: left as they are. */
  clubListingsLeft: number[];
  /** Files of the removed photos that the store can never remove (no store connected, or not its own): left, logged and alerted. */
  filesLeft: number;
};

const LOCK_TIMEOUT = "10s";
const DEADLOCK = "40P01";
const TRIES = 3;

/**
 * Deletes everything the Marketplace holds that this person wrote or that
 * names them, except the reveal log (see the top of the file). Throws when it
 * can't finish: before the COMMIT nothing has changed; after it (the store
 * refusing the files for now) the rows are gone and the files are left for
 * the retry and the sweep. Safe to call again, and for an account with no
 * Marketplace data.
 */
export async function forgetMarket(db: RightsDb, playerId: number, options: ForgetMarketOptions = {}): Promise<MarketForgotten> {
  if (!isId(playerId)) throw new Error("forgetMarket: the account id must be a positive whole number.");
  if (typeof (db as Partial<RightsDb>)?.connect !== "function") throw new Error("forgetMarket: the database must be able to give a connection (connect()), for the transaction.");
  let done: Awaited<ReturnType<typeof forgetOnce>>;
  for (let attempt = 1; ; attempt++) {
    try {
      done = await forgetOnce(db, playerId);
      break;
    } catch (e) {
      if ((e as { code?: unknown } | null)?.code !== DEADLOCK || attempt >= TRIES) throw e;
    }
  }
  const { forgotten, files } = done;
  // No person in the lines: the ids are enough for whoever has to act.
  if (forgotten.clubListingsLeft.length > 0) {
    console.error(`[market] account deletion: ${forgotten.clubListingsLeft.length} club listing(s) of another club can't be handed to that club's owner from this deployment and still name the account: market_listings ids ${forgotten.clubListingsLeft.join(", ")}.`);
  }
  // The rows are committed: now the files. A store that says no for now throws (the caller fails the deletion).
  const left = await removePhotoFiles(files, options.deleteFiles);
  if (left) await tellFilesLeft("market", left, options.alert ?? ((a) => sendFilesLeftAlert(a)));
  return { ...forgotten, filesLeft: left?.files ?? 0 };
}

const ids = (rows: Record<string, unknown>[], column = "id") => rows.map((r) => Number(r[column]));

async function forgetOnce(db: RightsDb, playerId: number): Promise<{ forgotten: Omit<MarketForgotten, "filesLeft">; files: { photoId: number; url: string }[] }> {
  const client = await db.connect();
  let broken: Error | undefined;
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`);
    await client.query(`SELECT id FROM players WHERE id = $1 FOR UPDATE`, [playerId]);

    // Their own listings, then the club listings they created: locked, in id order, before any commitment.
    const own = ids((await client.query(`SELECT id FROM market_listings WHERE seller_player_id = $1 AND seller_club_id IS NULL ORDER BY id FOR UPDATE`, [playerId])).rows);
    const clubs = (await client.query(`SELECT id, seller_club_id FROM market_listings WHERE seller_player_id = $1 AND seller_club_id IS NOT NULL ORDER BY id FOR UPDATE`, [playerId])).rows;

    // The club this connection is scoped to (TENANT_SCOPE=enforce), or null: every club's roles and photos are in sight.
    const scoped = (await client.query(`SELECT app_tenant_id() AS club`)).rows[0]?.club;
    const here = scoped === null || scoped === undefined ? null : Number(scoped);

    // A club's listing stays the club's: to its first owner (an admin if no other owner is left), with its photos.
    let clubListingsMoved = 0;
    const clubListingsLeft: number[] = [];
    for (const l of clubs) {
      const listingId = Number(l.id);
      const club = Number(l.seller_club_id);
      if (here !== null && club !== here) {
        // Another club's: its roles and photos are out of this connection's reach. Left while that club has someone to run it.
        const others = (await client.query(`SELECT 1 FROM market_club_admins($1) AS a(id) WHERE a.id <> $2 LIMIT 1`, [club, playerId])).rows;
        if (others.length > 0) clubListingsLeft.push(listingId);
        else own.push(listingId);
        continue;
      }
      const heir = (
        await client.query(
          `SELECT r.player_id FROM club_roles r JOIN players p ON p.id = r.player_id AND p.deleted_at IS NULL
           WHERE r.tenant_id = $2 AND r.role IN ('owner', 'admin') AND r.player_id <> $1
           ORDER BY (r.role = 'owner') DESC, r.granted_at, r.player_id LIMIT 1`,
          [playerId, club],
        )
      ).rows[0];
      if (!heir) {
        // Nobody is left to run it: it goes like their own.
        own.push(listingId);
        continue;
      }
      await client.query(
        `UPDATE player_photos SET player_id = $3 WHERE player_id = $1 AND id IN (SELECT photo_id FROM market_listing_photos WHERE listing_id = $2)`,
        [playerId, listingId, Number(heir.player_id)],
      );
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

    // Their trades, locked in id order (a rating or a confirm sent at this moment waits, or loses a deadlock and is tried again).
    const trades = ids((await client.query(`SELECT id FROM market_trades WHERE seller_id = $1 OR buyer_id = $1 ORDER BY id FOR UPDATE`, [playerId])).rows);
    const ratingsRemoved = (await client.query(`DELETE FROM market_trade_ratings WHERE ratee_id = $1 RETURNING id`, [playerId])).rows.length;
    const ratingsAnonymised = (
      await client.query(`UPDATE market_trade_ratings SET rater_id = NULL, comment = NULL, updated_at = now() WHERE rater_id = $1 RETURNING id`, [playerId])
    ).rows.length;
    if (trades.length > 0) {
      // Complete by itself already (its confirm-by date passed): written down as that; anything else unfinished is cancelled.
      await client.query(
        `UPDATE market_trades SET status = 'completed', completed_at = confirm_by, completed_by = 'auto',
                rating_closes_at = confirm_by + make_interval(days => ${TRADE_LIMITS.ratingDays}), updated_at = now()
         WHERE id = ANY($1::bigint[]) AND status = 'awaiting_buyer' AND confirm_by <= now()`,
        [trades],
      );
      await client.query(`UPDATE market_trades SET status = 'cancelled', updated_at = now() WHERE id = ANY($1::bigint[]) AND status IN ('awaiting_buyer', 'disputed')`, [trades]);
      await client.query(
        `UPDATE market_trades SET seller_id = CASE WHEN seller_id = $2 THEN NULL ELSE seller_id END, buyer_id = CASE WHEN buyer_id = $2 THEN NULL ELSE buyer_id END, updated_at = now()
         WHERE id = ANY($1::bigint[])`,
        [trades, playerId],
      );
      await client.query(`DELETE FROM market_trades t WHERE t.id = ANY($1::bigint[]) AND NOT EXISTS (SELECT 1 FROM market_trade_ratings r WHERE r.trade_id = t.id)`, [trades]);
    }

    // The photos of the listings that go, rows in every club (0034); their files after the COMMIT.
    const files =
      own.length === 0
        ? []
        : (await client.query(`SELECT photo_id, url FROM market_forget_listing_photos($1, $2::bigint[])`, [playerId, own])).rows.map((r) => ({ photoId: Number(r.photo_id), url: String(r.url) }));
    const photos = new Set(files.map((f) => f.photoId)).size;
    // Theirs: nobody can ask on or commit to their own listing, so these are all on other people's.
    const commitments = (await client.query(`DELETE FROM market_commitments WHERE buyer_id = $1 RETURNING id`, [playerId])).rows.length;
    const questions = (await client.query(`DELETE FROM market_questions WHERE asker_id = $1 RETURNING id`, [playerId])).rows.length;
    const notices = (await client.query(`DELETE FROM market_notices WHERE player_id = $1 RETURNING id`, [playerId])).rows.length;
    // The listings, and with them (ON DELETE CASCADE) everyone's questions, commitments and notices about them.
    const listings = own.length === 0 ? 0 : (await client.query(`DELETE FROM market_listings WHERE id = ANY($1::bigint[]) RETURNING id`, [own])).rows.length;
    await client.query(`DELETE FROM market_members WHERE player_id = $1`, [playerId]);
    const committed = await client.query("COMMIT");
    if (committed?.command !== "COMMIT") throw new Error("forgetMarket: nothing was deleted. The transaction didn't commit.");
    return { forgotten: { listings, questions, commitments, notices, photos, ratingsRemoved, ratingsAnonymised, trades: trades.length, clubListingsMoved, clubListingsLeft }, files };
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
    /** How the item gets to its buyer: delivery, pickup, meetup. */
    deliveryOptions: string[];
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
  /** Their sales and purchases that became a trade, by listing id; the other person by marketplace id. */
  trades: {
    id: number;
    listingId: number | null;
    role: "seller" | "buyer";
    other: MarketPerson;
    status: string;
    soldAt: string;
    confirmBy: string;
    completedAt: string | null;
    completedBy: string | null;
    disputedAt: string | null;
  }[];
  /** The ratings they gave, words included. */
  ratingsGiven: { id: number; tradeId: number; stars: number; comment: string | null; state: string; publishedAt: string | null; editedAt: string | null; createdAt: string }[];
  /**
   * The ratings they got, once published (before that the other person's rating isn't shown to them either):
   * the stars and the words, never who wrote them beyond the trade's id.
   */
  ratingsReceived: { id: number; tradeId: number; as: "seller" | "buyer"; stars: number; comment: string | null; publishedAt: string }[];
  /**
   * People they blocked by a Marketplace id, by that id (and the name while
   * in sight). Blocks made by a Social id are in Social's part, by the
   * Social id: each block is listed by the identity it was made with.
   */
  blocked: { publicId: string; displayName: string | null; createdAt: string }[];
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
            coalesce(t.name, lc.name) AS club_name, mm.public_id,
            CASE WHEN o.deleted_at IS NULL AND ${notSuspendedSql("o.id", "market")} THEN mm.display_name END AS display_name
     FROM market_contact_reveals r
     LEFT JOIN players o ON o.id = CASE WHEN r.viewer_id = $1 THEN r.other_id ELSE r.viewer_id END
     LEFT JOIN market_members mm ON mm.player_id = o.id
     LEFT JOIN tenants t ON r.viewer_id = $1 AND t.id = r.other_club_id
     -- Their email given to the admins of a club's listing: the club read it, so the club is named, never the admin.
     LEFT JOIN market_listings cl ON r.viewer_id <> $1 AND cl.id = r.listing_id
     LEFT JOIN tenants lc ON lc.id = cl.seller_club_id
     WHERE r.viewer_id = $1 OR r.other_id = $1
     ORDER BY r.created_at, r.id`,
  );
  const notices = await q(`SELECT kind, listing_id, created_at, read_at FROM market_notices WHERE player_id = $1 ORDER BY created_at, id`);
  const trades = await q(
    `SELECT t.id, t.listing_id, t.seller_id, t.status, t.sold_at, t.confirm_by, t.completed_at, t.completed_by, t.disputed_at, mm.public_id,
            CASE WHEN o.deleted_at IS NULL AND ${notSuspendedSql("o.id", "market")} THEN mm.display_name END AS display_name
     FROM market_trades t
     LEFT JOIN players o ON o.id = CASE WHEN t.seller_id = $1 THEN t.buyer_id ELSE t.seller_id END
     LEFT JOIN market_members mm ON mm.player_id = o.id
     WHERE t.seller_id = $1 OR t.buyer_id = $1 ORDER BY t.sold_at, t.id`,
  );
  const ratingsGiven = await q(`SELECT id, trade_id, stars, comment, state, published_at, edited_at, created_at FROM market_trade_ratings WHERE rater_id = $1 ORDER BY created_at, id`);
  // A hidden or removed rating counts nowhere and is shown to nobody but its writer: not theirs to be handed.
  const ratingsReceived = await q(
    `SELECT id, trade_id, rater_role, stars, comment, published_at FROM market_trade_ratings
     WHERE ratee_id = $1 AND state = 'visible' AND published_at IS NOT NULL ORDER BY published_at, id`,
  );
  const blocked = await q(
    `SELECT mm.public_id, b.created_at,
            CASE WHEN o.deleted_at IS NULL AND ${notSuspendedSql("o.id", "market")} THEN mm.display_name END AS display_name
     FROM user_blocks b
     JOIN market_members mm ON mm.player_id = b.blocked_id
     JOIN players o ON o.id = b.blocked_id
     WHERE b.blocker_id = $1 AND b.blocked_via = 'market'
     ORDER BY b.created_at, mm.public_id`,
  );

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
      deliveryOptions: (Array.isArray(r.delivery_options) ? r.delivery_options : []).map(String),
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
    trades: trades.map((r) => ({
      id: Number(r.id),
      listingId: r.listing_id === null || r.listing_id === undefined ? null : Number(r.listing_id),
      role: Number(r.seller_id) === playerId ? ("seller" as const) : ("buyer" as const),
      other: { publicId: typeof r.public_id === "string" ? r.public_id : null, displayName: typeof r.display_name === "string" ? r.display_name : null },
      status: String(r.status),
      soldAt: iso(r.sold_at),
      confirmBy: iso(r.confirm_by),
      completedAt: isoOrNull(r.completed_at),
      completedBy: typeof r.completed_by === "string" ? r.completed_by : null,
      disputedAt: isoOrNull(r.disputed_at),
    })),
    ratingsGiven: ratingsGiven.map((r) => ({
      id: Number(r.id),
      tradeId: Number(r.trade_id),
      stars: Number(r.stars),
      comment: typeof r.comment === "string" ? r.comment : null,
      state: String(r.state),
      publishedAt: isoOrNull(r.published_at),
      editedAt: isoOrNull(r.edited_at),
      createdAt: iso(r.created_at),
    })),
    ratingsReceived: ratingsReceived.map((r) => ({
      id: Number(r.id),
      tradeId: Number(r.trade_id),
      as: r.rater_role === "buyer" ? ("seller" as const) : ("buyer" as const),
      stars: Number(r.stars),
      comment: typeof r.comment === "string" ? r.comment : null,
      publishedAt: iso(r.published_at),
    })),
    blocked: blocked.map((r) => ({ publicId: String(r.public_id), displayName: typeof r.display_name === "string" ? r.display_name : null, createdAt: iso(r.created_at) })),
  };
}
