// Deleting an account, beyond the account row and Social (store launch U15:
// Google Play and Apple require that data tied to a deleted account goes,
// unless there is a stated reason to keep it).
//
// forgetAccountData() is called by BOTH account-delete paths
// (lib/app-account.ts for the app, app/api/profile/delete for the website),
// twice, like forgetSocial: once after forgetSocial and BEFORE the account
// row is scrubbed (it throws when the database can't finish, and then the
// caller fails too: the person stays signed in and can try again), and once
// more at the very end, best effort, for anything written while the account
// was going (forgetAppleSignIn records an event, for one).
//
// What goes, for good (rows deleted):
//   platform tables  auth_codes for the account's email (sign-in codes, any
//                    letter case), push_prefs, notify_channels, player_events
//   every club       casual_play_profiles and player_absences (by the
//                    account, or by its email for rows never linked),
//                    player_blocks both ways, api_tokens, webhook_endpoints
//                    (their deliveries go with them, ON DELETE CASCADE), and
//                    the person's Gallery photos, files first (below)
// What is unlinked (player_id NULL, the rest kept):
//   every club       wv_updates and wv_labels: Wolf Vision's training numbers
//                    (model weights, sample counts, hand-marked hit times).
//                    Not personal once no account is named; the shared model
//                    was averaged from them.
// The account row itself (minigame_name among what is cleared) is
// deletePlayerAccount's (lib/player-db.ts); Social is forgetSocial's.
// What stays, on purpose: payment records with their names, emails and
// phones (memberships, bookings, shop orders, …: tax), the Stripe customer
// id on the account row (refunds are matched by it), moderation records,
// child-safety evidence (rows and files: below), sms_sends (hashes only:
// texting limits).
//
// Every club. Club-owned tables are behind row-level security: under
// TENANT_SCOPE=enforce a connection reaches one club's rows. So the club
// part runs once for EACH club in this database (every row of tenants, not
// only the clubs the person is a member of: an absence or a casual-play row
// is filed by email, with or without membership), each in its own
// transaction, inside that club's context (`asClub`: lib/tenant-context.ts
// runAsClub, as the scheduled jobs run), so the connection is the app's role
// for that club. Every statement also names its club, so under `off` the
// owner's connection touches the same rows. A club's transaction that fails
// rolls back on its own and the call throws; asking again finishes, every
// statement being safe to run twice.
//
// Gallery photos and their files. A photo that a child-safety report's
// evidence is about (content_reports gallery_photo + moderation_evidence) is
// kept, files and row: the row leaves every read (deleted_at) and its
// caption, the person's words, is replaced by the report it is kept for. The
// sealed evidence holds the caption and the URL. Removing it is a person's
// decision (docs/plans/store/child-safety-process.md). Every other Gallery
// photo of theirs is marked in the club's transaction (deleted_at, the
// caption replaced by FILES_PENDING): out of every read at once. After the
// COMMIT the files are removed from the store, and only then the rows. A
// store that can't is logged (what failed, never a URL: it names the
// account) and does NOT fail the deletion: the marked rows wait, and the
// housekeeping job (app/api/cron/housekeeping, sweepDeletedAccountPhotos)
// tries again every day, until the files and then the rows are gone.
//
// The profile picture is the delete paths' own (the account row loses it),
// with two helpers here: avatarKeptForEvidence (a child-safety report's
// evidence is about it: the file stays) and sweepDeletedAccountAvatars (the
// housekeeping job's retry for a file the store couldn't remove, found by
// listing the store's avatars/<id>/ folders of deleted accounts).
//
// Takes a small `Db`, like lib/social/data-rights.ts, so tests and scripts share it.
import { errorLabel } from "./social/data-rights.ts";
import { publicStorage } from "./storage.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }> };
type TxClient = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null; command?: string }>; release(destroy?: Error | boolean): void };
/** A database that can give one connection, for a transaction (lib/database.ts's `sql`, a pg Pool). */
export type TxDb = Db & { connect(): Promise<TxClient> };
/** Runs `fn` as the club `slug`'s (lib/tenant-context.ts runAsClub): the scoped connection then reaches that club's rows. */
export type AsClub = <T>(slug: string, fn: () => Promise<T>) => Promise<T>;

/** A kept Gallery photo's caption: the report it is kept for. (The same mark as a kept Social photo's: lib/social/data-rights.ts.) */
const RETAINED = "retained-evidence:report:";
/** A deleted account's Gallery photo whose files are still to be removed: out of every read, waiting for the store. */
export const FILES_PENDING = "account-deleted:files-pending";
// A wait this long for a row another request holds fails the deletion (the person tries again) instead of hanging.
const LOCK_TIMEOUT = "10s";
/** The most photos one sweep of one club removes. */
const SWEEP_MAX = 500;

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;

/** A child-safety report's evidence is about this Gallery photo (`ph` is its row's alias). */
const GALLERY_EVIDENCE = `EXISTS (SELECT 1 FROM content_reports r JOIN moderation_evidence e ON e.report_id = r.id WHERE r.target_type = 'gallery_photo' AND r.target_id = ph.id)`;

export type AccountDataOptions = {
  /** Runs the club part as each club's (lib/tenant-context.ts runAsClub). Required: without it, under enforce, only this deployment's club would be reached. */
  asClub: AsClub;
  /** Removes files from the photo store, and throws when it can't. Default: this deployment's photo store. */
  deleteFiles?: (urls: string[]) => Promise<void>;
};

export type ForgottenAccount = {
  /** Clubs gone through: every club in this database. */
  clubs: number;
  /** Rows deleted, or unlinked (wv_updates, wv_labels), by table; only tables where something changed. */
  removed: Record<string, number>;
  /** Gallery photos removed, files and rows, by this call. */
  galleryPhotos: number;
  /** Gallery photos whose files the store couldn't remove: their rows wait, marked, for the housekeeping sweep. */
  filesPending: number[];
  /** Gallery photos kept, files and row, as child-safety evidence. Every one this account has, not only this call's. */
  keptForEvidence: number[];
};

/**
 * Removes or unlinks what the account left outside its own row and Social,
 * in every club (see the top of the file). Throws when the database can't
 * finish; a photo store that can't is logged, and the housekeeping job
 * finishes it. Safe to call again, and for an account with nothing.
 * `player.email` is the account's address as it was before the account row
 * was scrubbed (rows filed by email are found by it).
 */
export async function forgetAccountData(db: TxDb, player: { id: number; email: string }, { asClub, deleteFiles = deleteStoredFiles }: AccountDataOptions): Promise<ForgottenAccount> {
  if (!isId(player?.id)) throw new Error("forgetAccountData: the account id must be a positive whole number.");
  const email = typeof player.email === "string" ? player.email.trim().toLowerCase() : "";
  if (!email) throw new Error("forgetAccountData: the account's email is needed, to find the rows filed by it.");
  if (typeof asClub !== "function") throw new Error("forgetAccountData: `asClub` is required, to reach every club.");
  const removed: Record<string, number> = {};
  const add = (table: string, n: number) => {
    if (n > 0) removed[table] = (removed[table] ?? 0) + n;
  };

  // The account's own tables (platform-wide: no club, no row-level security). One transaction.
  await inTransaction(db, async (tx) => {
    add("auth_codes", await changed(tx, `DELETE FROM auth_codes WHERE lower(trim(email)) = $1`, [email]));
    for (const table of ["push_prefs", "notify_channels", "player_events"]) add(table, await changed(tx, `DELETE FROM ${table} WHERE player_id = $1`, [player.id]));
  });

  // Every club in this database, one transaction each, as that club's.
  const clubs = (await db.query(`SELECT id, slug FROM tenants ORDER BY id`)).rows.map((r) => ({ id: Number(r.id), slug: String(r.slug) }));
  let galleryPhotos = 0;
  const filesPending: number[] = [];
  const keptForEvidence: number[] = [];
  const newlyKept: number[] = [];
  for (const club of clubs) {
    const result = await asClub(club.slug, async () => {
      const kept = await inTransaction(db, (tx) => forgetClubRows(tx, club.id, player.id, email, add));
      // After the COMMIT: the files, then their rows. Never throws.
      const files = await removePendingGalleryPhotos(db, { clubId: club.id, playerId: player.id, deleteFiles });
      return { ...kept, files };
    });
    galleryPhotos += result.files.photos;
    filesPending.push(...result.files.pending);
    keptForEvidence.push(...result.kept);
    newlyKept.push(...result.newlyKept);
    if (result.files.failed) {
      console.error(`[account] account deletion: the files of ${result.files.pending.length} Gallery photo(s) couldn't be removed (${result.files.failed}); the housekeeping job tries again.`);
    }
  }
  if (galleryPhotos > 0) add("player_photos", galleryPhotos);
  // No person in the line: the ids are enough for whoever has to act.
  if (newlyKept.length > 0) {
    console.error(`[account] account deletion: ${newlyKept.length} Gallery photo(s) kept, files and row, as evidence for a child-safety report: player_photos ids ${newlyKept.sort((a, b) => a - b).join(", ")}.`);
  }
  return { clubs: clubs.length, removed, galleryPhotos, filesPending: filesPending.sort((a, b) => a - b), keptForEvidence: keptForEvidence.sort((a, b) => a - b) };
}

/** One club's rows, on its transaction. Answers the Gallery photos kept as evidence. */
async function forgetClubRows(tx: TxClient, clubId: number, playerId: number, email: string, add: (table: string, n: number) => void): Promise<{ kept: number[]; newlyKept: number[] }> {
  const p = [playerId, clubId];
  add("player_blocks", await changed(tx, `DELETE FROM player_blocks WHERE tenant_id = $2 AND (blocker_id = $1 OR blocked_id = $1)`, p));
  // By the account, or by its email for a row never linked to it (filed before the account existed, or after it was deleted).
  for (const table of ["casual_play_profiles", "player_absences"]) {
    add(table, await changed(tx, `DELETE FROM ${table} WHERE tenant_id = $2 AND (user_id = $1 OR lower(trim(email)) = $3)`, [...p, email]));
  }
  add("api_tokens", await changed(tx, `DELETE FROM api_tokens WHERE tenant_id = $2 AND player_id = $1`, p));
  // Their deliveries go with them (ON DELETE CASCADE): the payloads named the person.
  add("webhook_endpoints", await changed(tx, `DELETE FROM webhook_endpoints WHERE tenant_id = $2 AND player_id = $1`, p));
  for (const table of ["wv_updates", "wv_labels"]) add(table, await changed(tx, `UPDATE ${table} SET player_id = NULL WHERE tenant_id = $2 AND player_id = $1`, p));

  // Gallery photos. Evidence first: kept, out of every read, marked with the (first) report it is kept for.
  const newlyKept = (
    await tx.query(
      `UPDATE player_photos ph SET deleted_at = COALESCE(ph.deleted_at, now()), featured = false,
              caption = '${RETAINED}' || (SELECT min(r.id) FROM content_reports r JOIN moderation_evidence e ON e.report_id = r.id WHERE r.target_type = 'gallery_photo' AND r.target_id = ph.id)
       WHERE ph.tenant_id = $2 AND ph.player_id = $1 AND ph.purpose = 'gallery' AND ${GALLERY_EVIDENCE} AND (ph.caption IS NULL OR ph.caption NOT LIKE '${RETAINED}%')
       RETURNING ph.id`,
      p,
    )
  ).rows.map((r) => Number(r.id));
  const kept = (await tx.query(`SELECT ph.id FROM player_photos ph WHERE ph.tenant_id = $2 AND ph.player_id = $1 AND ph.purpose = 'gallery' AND ${GALLERY_EVIDENCE} ORDER BY ph.id`, p)).rows.map((r) => Number(r.id));
  // The rest: out of every read now, their words gone; the files and the rows go after the COMMIT.
  await tx.query(
    `UPDATE player_photos ph SET deleted_at = COALESCE(ph.deleted_at, now()), featured = false, caption = $3
     WHERE ph.tenant_id = $2 AND ph.player_id = $1 AND ph.purpose = 'gallery' AND NOT ${GALLERY_EVIDENCE} AND ph.caption IS DISTINCT FROM $3`,
    [...p, FILES_PENDING],
  );
  return { kept, newlyKept };
}

type Removed = { photos: number; pending: number[]; failed: string | null };

/**
 * Removes the files of a club's Gallery photos marked FILES_PENDING, then
 * their rows: one account's (`playerId`, during its deletion) or every
 * deleted account's (the sweep). Never a photo that child-safety evidence is
 * about. Never throws: a store that can't is answered (`failed`: the error's
 * name and code, never its message, which can carry a URL) and the rows stay
 * for the next try. On the caller's connection, outside any transaction.
 */
async function removePendingGalleryPhotos(db: Db, { clubId, clubSlug, playerId, deleteFiles }: { clubId?: number; clubSlug?: string; playerId?: number; deleteFiles: (urls: string[]) => Promise<void> }): Promise<Removed> {
  const which = `ph.purpose = 'gallery' AND ph.deleted_at IS NOT NULL AND ph.caption = $1 AND NOT ${GALLERY_EVIDENCE}
    AND ph.tenant_id = COALESCE($2::int, (SELECT id FROM tenants WHERE slug = $3))
    AND ${playerId === undefined ? `EXISTS (SELECT 1 FROM players a WHERE a.id = ph.player_id AND a.deleted_at IS NOT NULL)` : `ph.player_id = $4`}`;
  const params = [FILES_PENDING, clubId ?? null, clubSlug ?? null, ...(playerId === undefined ? [] : [playerId])];
  const waiting = (await db.query(`SELECT ph.id, ph.original_url, ph.display_url, ph.thumb_url FROM player_photos ph WHERE ${which} ORDER BY ph.id LIMIT ${SWEEP_MAX}`, params)).rows;
  if (waiting.length === 0) return { photos: 0, pending: [], failed: null };
  const ids = waiting.map((r) => Number(r.id));
  try {
    await deleteFiles([...new Set(waiting.flatMap((r) => [r.original_url, r.display_url, r.thumb_url].map(String)))]);
  } catch (e) {
    return { photos: 0, pending: ids, failed: errorLabel(e) };
  }
  // The files are gone. The rows, checked again as they are deleted (evidence filed meanwhile keeps its row).
  const gone = await db.query(`DELETE FROM player_photos ph WHERE ph.id = ANY($${params.length + 1}::int[]) AND ${which}`, [...params, ids]);
  return { photos: gone.rowCount ?? 0, pending: [], failed: null };
}

/**
 * The housekeeping job's retry, for one club (run in that club's context):
 * the Gallery photos of deleted accounts whose files a deletion couldn't
 * remove (FILES_PENDING). Files first, then the rows. Only rows a U15
 * deletion marked: an account deleted before it keeps its hidden rows until
 * the owner decides (a production data change). Never throws; at most 500
 * photos a run.
 */
export async function sweepDeletedAccountPhotos(db: Db, { clubSlug, deleteFiles = deleteStoredFiles }: { clubSlug: string; deleteFiles?: (urls: string[]) => Promise<void> }): Promise<{ photos: number; failed: string | null }> {
  try {
    const { photos, failed } = await removePendingGalleryPhotos(db, { clubSlug, deleteFiles });
    if (failed) console.error(`[account] the sweep of deleted accounts' Gallery photo files failed (${failed}); the next run tries again.`);
    return { photos, failed };
  } catch (e) {
    const failed = errorLabel(e);
    console.error(`[account] the sweep of deleted accounts' Gallery photo files failed (${failed}); the next run tries again.`);
    return { photos: 0, failed };
  }
}

/** The photo store's folder of profile pictures: avatars/<player id>/… (lib/app-account.ts savePhoto). */
const AVATAR_FOLDER = "avatars/";

/**
 * The housekeeping job's retry for profile pictures, once a run (they are
 * the account's, not a club's): files in avatars/<id>/ of an account that is
 * deleted, which the deletion couldn't remove (the store said no). Never an
 * account's whose picture child-safety evidence is about. Looks at no more
 * than `max` files of the folder a run (the store's listing; default
 * 10,000). A store that can't list (S3-compatible, today) sweeps nothing.
 * Never throws.
 */
export async function sweepDeletedAccountAvatars(
  db: Db,
  { listFiles = listStoredFiles, deleteFiles = deleteStoredFiles, max = 10_000 }: { listFiles?: (prefix: string, max?: number) => Promise<{ url: string; pathname: string }[]>; deleteFiles?: (urls: string[]) => Promise<void>; max?: number } = {},
): Promise<{ files: number; failed: string | null }> {
  try {
    const byAccount = new Map<number, string[]>();
    for (const f of await listFiles(AVATAR_FOLDER, max)) {
      const m = /^avatars\/([1-9][0-9]{0,9})\//.exec(f.pathname);
      if (m) byAccount.set(Number(m[1]), [...(byAccount.get(Number(m[1])) ?? []), f.url]);
    }
    if (byAccount.size === 0) return { files: 0, failed: null };
    const gone = (
      await db.query(
        `SELECT p.id FROM players p WHERE p.id = ANY($1::int[]) AND p.deleted_at IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM content_reports r JOIN moderation_evidence e ON e.report_id = r.id WHERE r.target_type = 'avatar' AND r.target_id = p.id)`,
        [[...byAccount.keys()].filter((id) => id <= 2_147_483_647)],
      )
    ).rows.map((r) => Number(r.id));
    const urls = gone.flatMap((id) => byAccount.get(id) ?? []);
    if (urls.length > 0) await deleteFiles(urls);
    return { files: urls.length, failed: null };
  } catch (e) {
    const failed = errorLabel(e);
    console.error(`[account] the sweep of deleted accounts' profile pictures failed (${failed}); the next run tries again.`);
    return { files: 0, failed };
  }
}

/** This deployment's photo store's listing: nothing when no store is connected or the store can't list. */
async function listStoredFiles(prefix: string, max?: number): Promise<{ url: string; pathname: string }[]> {
  const storage = publicStorage();
  if (!storage.configured() || !storage.list) return [];
  return storage.list(prefix, max);
}

/**
 * Whether a child-safety report's evidence is about this account's profile
 * picture. The delete paths then clear avatar_url but leave the file in the
 * store: the sealed evidence holds its URL, not the picture.
 */
export async function avatarKeptForEvidence(db: Db, playerId: number): Promise<boolean> {
  if (!isId(playerId)) return false;
  const { rows } = await db.query(
    `SELECT 1 FROM content_reports r JOIN moderation_evidence e ON e.report_id = r.id WHERE r.target_type = 'avatar' AND r.target_id = $1 LIMIT 1`,
    [playerId],
  );
  return rows.length > 0;
}

/**
 * Removes files from this deployment's photo store and throws when it can't
 * (no store connected, or the store saying no). A file that isn't the
 * store's own was never ours to remove: it is left, and counts as done.
 */
async function deleteStoredFiles(urls: string[]): Promise<void> {
  const storage = publicStorage();
  if (!storage.configured()) throw new Error("no photo store is connected");
  const ours = urls.filter((u) => storage.owns(u));
  if (ours.length > 0) await storage.delete(ours);
}

async function changed(tx: Db, text: string, params: unknown[]): Promise<number> {
  return (await tx.query(text, params)).rowCount ?? 0;
}

/** One transaction on one connection; ROLLBACK and throw on any failure, or on a COMMIT that didn't commit. */
async function inTransaction<T>(db: TxDb, work: (tx: TxClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  let broken: Error | undefined;
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`);
    const result = await work(client);
    const committed = await client.query("COMMIT");
    // A transaction a failed statement aborted answers COMMIT with ROLLBACK, and no error.
    if (committed?.command !== undefined && committed.command !== "COMMIT") throw new Error("forgetAccountData: nothing was changed. The transaction didn't commit.");
    return result;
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
