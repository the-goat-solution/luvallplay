// Deleting an account, beyond the account row and Social (store launch U15:
// Google Play and Apple require that data tied to a deleted account goes,
// unless there is a stated reason to keep it).
//
// forgetAccountData() is called by BOTH account-delete paths
// (lib/app-account.ts for the app, app/api/profile/delete for the website),
// twice, like forgetSocial: once after forgetSocial and BEFORE the account
// row is scrubbed (it throws when the database can't finish, and then the
// caller fails too: the person stays signed in and can try again), and once
// more at the very end (`final: true`), best effort, for anything written
// while the account was going (forgetAppleSignIn records an event, for one).
//
// What goes, for good (rows deleted):
//   platform tables  auth_codes for the account's email (sign-in codes, any
//                    letter case), player_events, player_sport_profiles (how
//                    the person said they play, build sheet item 1.1),
//                    ratings and rating_history (their skill ratings, item
//                    2.1; and the opt-in to wider boards, N1: rating_global_profiles; the games stay in rating_matches by bare ids, which
//                    opponents' history shows as "a former player"); and, in the FINAL pass
//                    only, push_prefs and notify_channels. A missing
//                    notify_channels row means "email on": deleted before the
//                    account row is scrubbed, a deletion that then failed
//                    would have switched emails back on for a live account.
//   every club       casual_play_profiles and past-dated player_absences
//                    (the account's rows, and rows filed under its email that
//                    no account is linked to; never a row linked to another
//                    account), player_blocks both ways, api_tokens,
//                    webhook_endpoints (their deliveries go with them, ON
//                    DELETE CASCADE), their poll_votes, poll_lineup_entries and
//                    club_join_requests, their open (pending) membership_cash_requests,
//                    their places in other people's
//                    open games (the slot is given back), and the person's
//                    Gallery photos, files first (below)
// What is emptied: the open games they posted lose the place and note they
// wrote, and one still to come is cancelled (a game is never deleted:
// migration 0046). Polls and lineups they made for a club stay, as the
// club's records; the account row they point at no longer names anyone.
// What is unlinked (player_id NULL, the rest kept):
//   every club       wv_updates and wv_labels: Wolf Vision's training numbers
//                    (model weights, sample counts, hand-marked hit times).
//                    Not personal once no account is named; the shared model
//                    was averaged from them. A labelling set's video name is
//                    cleared too: a file name can hold a name.
// What stays until its day has passed: future-dated player_absences. A
//   membership is a payment record and stays with its email, and the roster
//   matches absences to it by that email: deleting them would put the person
//   back on a play day they said they'd miss and take a spot from someone
//   else. They stay linked to the deleted account (user_id), and the
//   housekeeping rule `deleted_account_absences` (lib/housekeeping.ts)
//   removes them once their day has passed.
// The account row itself (minigame_name among what is cleared) is
// deletePlayerAccount's (lib/player-db.ts); Social is forgetSocial's.
// What stays, on purpose: a rotating-partner night's rounds, matches and
// scores (rotation_*, item 2.3): the club's record and the other players'
// standings; the account row they point at no longer names anyone, so the
// person shows as "a player". The pairs ladder (ladder_pairs, ladder_challenges,
// item 2.8) stays the same way: a pair, its place and its challenges are the club's
// record and the other pairs' ladder, and a deleted account is "a player" in it
// (the ladder's own sweep takes a pair whose player left off the ladder). Payment records with their names, emails and
// phones (memberships, bookings, shop orders, …: tax), the Stripe customer
// id on the account row (refunds are matched by it), moderation records,
// child-safety evidence (rows and files: below), sms_sends (hashes only:
// texting limits), casual_play_sessions (the club's record of a day's board,
// by first names and ids derived from emails).
//
// Every club. Club-owned tables are behind row-level security: under
// TENANT_SCOPE=enforce a connection reaches one club's rows. So the club
// part runs once for EACH club in this database (every row of tenants, not
// only the clubs the person is a member of: an absence or a casual-play row
// is filed by email, with or without membership), each in its own
// transaction, inside that club's context (`asClub`: lib/tenant-context.ts
// runAsClub, as the scheduled jobs run), so the connection is the app's role
// for that club. Every statement also names its club, so under `off` the
// owner's connection touches the same rows. A club whose transaction fails
// rolls back on its own and the others still go through; the call then
// throws once, at the end. Asking again finishes: every statement is safe to
// run twice.
//
// Child-safety protection. A Gallery photo or a profile picture is kept,
// file and all, when a child-safety report is about it: a content_reports
// row with reason child_safety (sealed evidence or not), or a sealed
// evidence row. Removing it is a person's decision
// (docs/plans/store/child-safety-process.md).
//
// Gallery photos and their files. A photo kept for a report keeps its row,
// out of every read (deleted_at), its caption (the person's words; the
// sealed evidence holds them) replaced by the report it is kept for. Every
// other Gallery photo of theirs is marked in the club's transaction
// (deleted_at, the caption replaced by FILES_PENDING): out of every read at
// once. After the COMMIT the files are removed from the store, and only then
// the rows. A store that can't is logged (what failed, never a URL: it names
// the account) and does NOT fail the deletion: the marked rows wait, and the
// housekeeping job (sweepDeletedAccounts) finishes them every day. That part
// of the job is not behind HOUSEKEEPING_APPLY: it only finishes a deletion
// the person asked for, on rows a deletion marked.
//
// The profile picture (forgetAvatar, after the account row has lost it).
// Its file is kept when a child-safety report is about the account's picture
// (by the account's id, or by the picture's URL inside a sealed evidence),
// or when any account, live or deleted, still points at the URL (a merge
// moves a duplicate's picture onto the kept account: lib/player-merge.ts).
// A file the store couldn't remove is recorded for the retry: a player_photos
// row (purpose 'gallery', status hidden, deleted_at set: out of every read;
// caption AVATAR_PENDING; the three URL columns hold the one URL), and so is
// one kept only because sealed evidence couldn't be opened to say. The
// housekeeping job retries only recorded URLs, checks the same protections
// again, and removes files only when HOUSEKEEPING_APPLY=1 (count only
// otherwise). Nothing lists the store's folders.
//
// Takes a small `Db`, like lib/social/data-rights.ts, so tests and scripts share it.
import { runIfTableExists } from "./moderation/optional-table.ts";
import { moderationSeal, type ModerationSeal } from "./moderation/seal.ts";
import { errorLabel } from "./social/data-rights.ts";
import { publicStorage } from "./storage.ts";
import { defaultTenantSlug } from "./tenant-members.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }> };
type TxClient = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null; command?: string }>; release(destroy?: Error | boolean): void };
/** A database that can give one connection, for a transaction (lib/database.ts's `sql`, a pg Pool). */
export type TxDb = Db & { connect(): Promise<TxClient> };
/** Runs `fn` as the club `slug`'s (lib/tenant-context.ts runAsClub): the scoped connection then reaches that club's rows. */
export type AsClub = <T>(slug: string, fn: () => Promise<T>) => Promise<T>;
type DeleteFiles = (urls: string[]) => Promise<void>;

/** A kept Gallery photo's caption: the report it is kept for. (The same mark as a kept Social photo's: lib/social/data-rights.ts.) */
const RETAINED = "retained-evidence:report:";
/** A deleted account's Gallery photo whose files are still to be removed: out of every read, waiting for the store. */
export const FILES_PENDING = "account-deleted:files-pending";
/** A deleted account's profile picture whose file the store couldn't remove: the URL, recorded for the retry. */
export const AVATAR_PENDING = "account-deleted:avatar-pending";
// A wait this long for a row another request holds fails the deletion (the person tries again) instead of hanging.
const LOCK_TIMEOUT = "10s";
/** The most photos one sweep of one club takes on. */
const SWEEP_MAX = 500;

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1 && v <= 2_147_483_647;

/** A child-safety report is about this Gallery photo (`ph` is its row's alias): one with that reason, or one with sealed evidence. */
const GALLERY_PROTECTED = `EXISTS (SELECT 1 FROM content_reports r WHERE r.target_type = 'gallery_photo' AND r.target_id = ph.id
  AND (r.reason = 'child_safety' OR EXISTS (SELECT 1 FROM moderation_evidence e WHERE e.report_id = r.id)))`;
/** Not one of these rows: a recorded profile picture is the avatar retry's, never the Gallery's. */
const NOT_AVATAR = `ph.caption IS DISTINCT FROM '${AVATAR_PENDING}'`;

export type AccountDataOptions = {
  /** Runs the club part as each club's (lib/tenant-context.ts runAsClub). Required: without it, under enforce, only this deployment's club would be reached. */
  asClub: AsClub;
  /** The pass after the account row is scrubbed: also push_prefs and notify_channels. */
  final?: boolean;
  /** Removes files from the photo store, and throws when it can't. Default: this deployment's photo store. */
  deleteFiles?: DeleteFiles;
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
 * in every club (see the top of the file). Every club is gone through; when
 * the database couldn't finish one or more, it throws once at the end (with
 * the first failure's code). A photo store that can't is logged, and the
 * housekeeping job finishes it. Safe to call again, and for an account with
 * nothing. `player.email` is the account's address as it was before the
 * account row was scrubbed (rows filed by email are found by it).
 */
export async function forgetAccountData(db: TxDb, player: { id: number; email: string }, { asClub, final = false, deleteFiles = deleteStoredFiles }: AccountDataOptions): Promise<ForgottenAccount> {
  if (!isId(player?.id)) throw new Error("forgetAccountData: the account id must be a positive whole number.");
  const email = typeof player.email === "string" ? player.email.trim().toLowerCase() : "";
  if (!email) throw new Error("forgetAccountData: the account's email is needed, to find the rows filed by it.");
  if (typeof asClub !== "function") throw new Error("forgetAccountData: `asClub` is required, to reach every club.");
  const removed: Record<string, number> = {};
  const add = (table: string, n: number) => {
    if (n > 0) removed[table] = (removed[table] ?? 0) + n;
  };
  const failures: unknown[] = [];

  // The account's own tables (platform-wide: no club, no row-level security). One transaction.
  try {
    await inTransaction(db, async (tx) => {
      add("auth_codes", await changed(tx, `DELETE FROM auth_codes WHERE lower(trim(email)) = $1`, [email]));
      // ratings and rating_history in both passes: the ratings job could seed a row again in between (it skips deleted accounts).
      const tables = final
        ? ["player_events", "player_sport_profiles", "rating_global_profiles", "rating_history", "ratings", "push_prefs", "notify_channels"]
        : ["player_events", "player_sport_profiles", "rating_global_profiles", "rating_history", "ratings"];
      for (const table of tables) add(table, await changed(tx, `DELETE FROM ${table} WHERE player_id = $1`, [player.id]));
      // Club applications made from /start: a draft, a waiting or a declined one holds their name and email in its answers, so it goes with the account (nobody is left to answer it). One that became a club stays: that club exists and has its own record.
      add("club_onboardings", await changed(tx, `DELETE FROM club_onboardings WHERE applicant_player_id = $1 AND status <> 'created'`, [player.id]));
    });
  } catch (e) {
    failures.push(e);
  }

  // Every club in this database, one transaction each, as that club's. One failing doesn't stop the others.
  const clubs = (await db.query(`SELECT id, slug FROM tenants ORDER BY id`)).rows.map((r) => ({ id: Number(r.id), slug: String(r.slug) }));
  let galleryPhotos = 0;
  const filesPending: number[] = [];
  const keptForEvidence: number[] = [];
  const newlyKept: number[] = [];
  for (const club of clubs) {
    try {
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
    } catch (e) {
      failures.push(e);
    }
  }
  if (galleryPhotos > 0) add("player_photos", galleryPhotos);
  // No person in the line: the ids are enough for whoever has to act.
  if (newlyKept.length > 0) {
    console.error(`[account] account deletion: ${newlyKept.length} Gallery photo(s) kept, files and row, as evidence for a child-safety report: player_photos ids ${newlyKept.sort((a, b) => a - b).join(", ")}.`);
  }
  if (failures.length > 0) {
    const first = failures[0] as { code?: unknown } | null;
    throw Object.assign(new Error(`forgetAccountData: ${failures.length} part(s) couldn't be finished (the account's own tables, or a club's); asking again finishes.`), {
      ...(first?.code !== undefined ? { code: first.code } : {}),
      failures,
    });
  }
  return { clubs: clubs.length, removed, galleryPhotos, filesPending: filesPending.sort((a, b) => a - b), keptForEvidence: keptForEvidence.sort((a, b) => a - b) };
}

/** One club's rows, on its transaction. Answers the Gallery photos kept as evidence. */
async function forgetClubRows(tx: TxClient, clubId: number, playerId: number, email: string, add: (table: string, n: number) => void): Promise<{ kept: number[]; newlyKept: number[] }> {
  const p = [playerId, clubId];
  // The account's rows, and rows filed under its address that no account is linked to. Never another account's.
  const mine = `(user_id = $1 OR (user_id IS NULL AND lower(trim(email)) = $3))`;
  // (Skipped, with a log line, where migration 0029 isn't applied yet.)
  add("player_blocks", await runIfTableExists(tx, "player_blocks", `DELETE FROM player_blocks WHERE tenant_id = $2 AND (blocker_id = $1 OR blocked_id = $1)`, p));
  add("casual_play_profiles", await changed(tx, `DELETE FROM casual_play_profiles WHERE tenant_id = $2 AND ${mine}`, [...p, email]));
  // Past absences go. Future ones stay for the kept membership's roster (see the top of the file), linked to this account
  // so the housekeeping rule finds them once the account is deleted (user_id alone: the link trigger fires only on email).
  // Deleting the account row unlinks them again (link_account_to_rows, 0005), and no column marks them as a deleted
  // account's afterwards (the email is the person's real one, as the membership's): only the FINAL pass, after the
  // account row is scrubbed, links them for good. If it fails, finishAccountData logs it as needing action.
  add("player_absences", await changed(tx, `DELETE FROM player_absences WHERE tenant_id = $2 AND session_date < current_date AND ${mine}`, [...p, email]));
  await tx.query(`UPDATE player_absences SET user_id = $1 WHERE tenant_id = $2 AND session_date >= current_date AND user_id IS NULL AND lower(trim(email)) = $3`, [...p, email]);
  add("api_tokens", await changed(tx, `DELETE FROM api_tokens WHERE tenant_id = $2 AND player_id = $1`, p));
  // Their deliveries go with them (ON DELETE CASCADE): the payloads named the person.
  add("webhook_endpoints", await changed(tx, `DELETE FROM webhook_endpoints WHERE tenant_id = $2 AND player_id = $1`, p));
  add("club_join_requests", await changed(tx, `DELETE FROM club_join_requests WHERE tenant_id = $2 AND player_id = $1`, p));
  // An open ask to pay a membership in cash goes (nothing was paid); a confirmed or rejected one is a payment record, kept like the membership.
  add("membership_cash_requests", await runIfTableExists(tx, "membership_cash_requests", `DELETE FROM membership_cash_requests WHERE tenant_id = $2 AND player_id = $1 AND status = 'pending'`, p));
  add("poll_votes", await changed(tx, `DELETE FROM poll_votes WHERE tenant_id = $2 AND player_id = $1`, p));
  // The lineups they had a place in count as changed (an admin editing one starts from the new list).
  add(
    "poll_lineup_entries",
    await changed(
      tx,
      `WITH gone AS (DELETE FROM poll_lineup_entries WHERE tenant_id = $2 AND player_id = $1 RETURNING lineup_id),
            touched AS (UPDATE poll_lineups SET version = version + 1, updated_at = now() WHERE tenant_id = $2 AND id IN (SELECT lineup_id FROM gone))
       SELECT lineup_id FROM gone`,
      p,
    ),
  );
  // Their place in other people's open games, giving the slot back. Their own games keep their row (never deleted):
  // the words they wrote go, and one still to come is cancelled.
  add(
    "open_match_players",
    await changed(
      tx,
      `WITH gone AS (
         DELETE FROM open_match_players j USING open_matches m
          WHERE j.tenant_id = $2 AND j.player_id = $1 AND m.tenant_id = j.tenant_id AND m.id = j.match_id AND m.created_by <> $1
          RETURNING j.match_id
       ), freed AS (
         UPDATE open_matches SET filled = filled - 1, updated_at = now() WHERE tenant_id = $2 AND id IN (SELECT match_id FROM gone)
       )
       SELECT match_id FROM gone`,
      p,
    ),
  );
  add(
    "open_matches",
    await changed(
      tx,
      `UPDATE open_matches SET place = NULL, note = NULL, updated_at = now(),
              cancelled_at = CASE WHEN starts_at > now() THEN COALESCE(cancelled_at, now()) ELSE cancelled_at END
        WHERE tenant_id = $2 AND created_by = $1 AND (place IS NOT NULL OR note IS NOT NULL OR (cancelled_at IS NULL AND starts_at > now()))`,
      p,
    ),
  );
  // A result of a game keeps its scores and its players (other people's record), but the note they wrote with a dispute goes.
  add("match_results", await changed(tx, `UPDATE match_results SET dispute_note = NULL, updated_at = now() WHERE tenant_id = $2 AND disputed_by = $1 AND dispute_note IS NOT NULL`, p));
  add("wv_updates", await changed(tx, `UPDATE wv_updates SET player_id = NULL WHERE tenant_id = $2 AND player_id = $1`, p));
  add("wv_labels", await changed(tx, `UPDATE wv_labels SET player_id = NULL, video_name = '' WHERE tenant_id = $2 AND player_id = $1`, p));

  // Gallery photos. Kept first: out of every read, marked with the (first) report it is kept for.
  const newlyKept = (
    await tx.query(
      `UPDATE player_photos ph SET deleted_at = COALESCE(ph.deleted_at, now()), featured = false,
              caption = '${RETAINED}' || (SELECT min(r.id) FROM content_reports r WHERE r.target_type = 'gallery_photo' AND r.target_id = ph.id)
       WHERE ph.tenant_id = $2 AND ph.player_id = $1 AND ph.purpose = 'gallery' AND ${NOT_AVATAR} AND ${GALLERY_PROTECTED}
         AND (ph.caption IS NULL OR ph.caption NOT LIKE '${RETAINED}%')
       RETURNING ph.id`,
      p,
    )
  ).rows.map((r) => Number(r.id));
  const kept = (await tx.query(`SELECT ph.id FROM player_photos ph WHERE ph.tenant_id = $2 AND ph.player_id = $1 AND ph.purpose = 'gallery' AND ${NOT_AVATAR} AND ${GALLERY_PROTECTED} ORDER BY ph.id`, p)).rows.map((r) => Number(r.id));
  // The rest: out of every read now, their words gone; the files and the rows go after the COMMIT.
  await tx.query(
    `UPDATE player_photos ph SET deleted_at = COALESCE(ph.deleted_at, now()), featured = false, caption = $3
     WHERE ph.tenant_id = $2 AND ph.player_id = $1 AND ph.purpose = 'gallery' AND ${NOT_AVATAR} AND NOT ${GALLERY_PROTECTED} AND ph.caption IS DISTINCT FROM $3`,
    [...p, FILES_PENDING],
  );
  return { kept, newlyKept };
}

type Removed = { photos: number; pending: number[]; failed: string | null };

/**
 * Removes the files of a club's Gallery photos marked FILES_PENDING, then
 * their rows: one account's (`playerId`, during its deletion) or every
 * deleted account's (the sweep). Never a photo a child-safety report is
 * about. Never throws: a database or a store that can't is answered
 * (`failed`: the error's name and code, never its message, which can carry
 * a URL) and the rows stay for the next try.
 */
async function removePendingGalleryPhotos(db: Db, { clubId, playerId, deleteFiles }: { clubId: number; playerId?: number; deleteFiles: DeleteFiles }): Promise<Removed> {
  const which = `ph.purpose = 'gallery' AND ph.deleted_at IS NOT NULL AND ph.caption = $1 AND NOT ${GALLERY_PROTECTED} AND ph.tenant_id = $2
    AND ${playerId === undefined ? `EXISTS (SELECT 1 FROM players a WHERE a.id = ph.player_id AND a.deleted_at IS NOT NULL)` : `ph.player_id = $3`}`;
  const params = [FILES_PENDING, clubId, ...(playerId === undefined ? [] : [playerId])];
  let ids: number[] = [];
  try {
    const waiting = (await db.query(`SELECT ph.id, ph.original_url, ph.display_url, ph.thumb_url FROM player_photos ph WHERE ${which} ORDER BY ph.id LIMIT ${SWEEP_MAX}`, params)).rows;
    if (waiting.length === 0) return { photos: 0, pending: [], failed: null };
    ids = waiting.map((r) => Number(r.id));
    await deleteFiles([...new Set(waiting.flatMap((r) => [r.original_url, r.display_url, r.thumb_url].map(String)))]);
    // The files are gone. The rows, checked again as they are deleted (a report filed meanwhile keeps its row).
    const gone = await db.query(`DELETE FROM player_photos ph WHERE ph.id = ANY($${params.length + 1}::int[]) AND ${which}`, [...params, ids]);
    return { photos: gone.rowCount ?? 0, pending: [], failed: null };
  } catch (e) {
    return { photos: 0, pending: ids, failed: errorLabel(e) };
  }
}

/** An account id from a profile picture's URL (avatars/<id>/…), when it has one. */
function folderAccount(url: string): number | null {
  const m = /\/avatars\/([1-9][0-9]{0,9})\//.exec(url);
  return m && isId(Number(m[1])) ? Number(m[1]) : null;
}

/** What sealed avatar evidence says: the picture URLs it holds, or that one couldn't be opened (the error's name and code). */
type PictureEvidence = { urls: Set<string> } | { unopened: string };

/**
 * The profile-picture URLs that sealed child-safety evidence holds, or, when
 * one can't be opened (no key, a key rotated away), the error's label: then
 * every picture counts as protected until it can be. Read once per call.
 */
async function evidencePictureUrls(db: Db, seal: ModerationSeal): Promise<PictureEvidence> {
  const { rows } = await db.query(`SELECT e.report_id, e.sealed FROM moderation_evidence e JOIN content_reports r ON r.id = e.report_id WHERE r.target_type = 'avatar'`);
  const urls = new Set<string>();
  for (const r of rows) {
    try {
      const content = (JSON.parse(seal.openEvidence(Number(r.report_id), String(r.sealed))) as { content?: { avatarUrl?: unknown } }).content;
      if (typeof content?.avatarUrl === "string") urls.add(content.avatarUrl);
    } catch (e) {
      return { unopened: errorLabel(e) };
    }
  }
  return { urls };
}

/**
 * Whether a profile picture's file must stay: any account (live or deleted)
 * still points at the URL; a child-safety report (that reason, or sealed
 * evidence) is about the picture or the profile of the account it was taken
 * from or of the account its folder is named for; sealed evidence names one
 * of those accounts as its author (a report about something the person
 * posted: the picture is the identifier the authorities would want, and
 * nothing else keeps it); or sealed evidence holds this URL (or can't be
 * opened to say).
 */
async function pictureProtected(db: Db, url: string, accountIds: number[], evidence: PictureEvidence): Promise<boolean> {
  if ("unopened" in evidence || evidence.urls.has(url)) return true;
  const ids = [...new Set(accountIds.filter(isId))];
  const { rows } = await db.query(
    `SELECT EXISTS (SELECT 1 FROM players WHERE avatar_url = $1)
         OR EXISTS (SELECT 1 FROM content_reports r WHERE r.target_type IN ('avatar', 'profile') AND r.target_id = ANY($2::bigint[])
                      AND (r.reason = 'child_safety' OR EXISTS (SELECT 1 FROM moderation_evidence e WHERE e.report_id = r.id)))
         OR EXISTS (SELECT 1 FROM moderation_evidence e WHERE e.author_player_id = ANY($2::int[])) AS kept`,
    [url, ids],
  );
  return rows[0]?.kept === true;
}

export type AvatarOptions = { deleteFiles?: DeleteFiles; seal?: ModerationSeal };

/**
 * The profile picture an account just lost (setPlayerAvatar(id, null)
 * answered its URL), at its deletion: the file is removed unless it must
 * stay (pictureProtected). Recorded for the housekeeping job's retry, which
 * asks again every run: a file the store couldn't remove, a check that
 * failed, and a picture kept only because sealed evidence couldn't be opened
 * (it may turn out not to be the one). Never throws; in doubt the file stays
 * (a leftover file is less harm than lost evidence).
 */
export async function forgetAvatar(db: Db, playerId: number, url: string | null | undefined, { deleteFiles = deleteStoredFiles, seal = moderationSeal() }: AvatarOptions = {}): Promise<"none" | "deleted" | "kept" | "pending"> {
  if (!url || !isId(playerId)) return "none";
  const record = async (said: string): Promise<"pending" | "kept"> => {
    try {
      await db.query(
        `INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, caption, consent_at, deleted_at, bytes)
         SELECT COALESCE(app_tenant_id(), (SELECT id FROM tenants WHERE slug = $3)), $1, 'gallery', 'hidden', $2, $2, $2, $4, now(), now(), 0
         WHERE NOT EXISTS (SELECT 1 FROM player_photos x WHERE x.caption = $4 AND x.display_url = $2)`,
        [playerId, url, defaultTenantSlug(), AVATAR_PENDING],
      );
      console.error(said);
      return "pending";
    } catch (e) {
      console.error(`${said} It couldn't be recorded for the retry either (${errorLabel(e)}).`);
      return "kept";
    }
  };
  const failed = (why: string) => `[account] account deletion: the profile picture's file couldn't be removed (${why}); the housekeeping job tries again.`;
  let keep: boolean;
  try {
    const evidence = await evidencePictureUrls(db, seal);
    if ("unopened" in evidence) return record(`[account] account deletion: the profile picture's file is kept for retry: evidence could not be opened (${evidence.unopened}).`);
    keep = await pictureProtected(db, url, [playerId, folderAccount(url) ?? 0], evidence);
  } catch (e) {
    return record(failed(errorLabel(e)));
  }
  if (keep) {
    console.error("[account] account deletion: the profile picture's file is kept: a child-safety report or another account refers to it.");
    return "kept";
  }
  try {
    await deleteFiles([url]);
    return "deleted";
  } catch (e) {
    return record(failed(errorLabel(e)));
  }
}

/**
 * The final pass (forgetAccountData with `final: true`), once the account row
 * is scrubbed. Never throws. It is the only pass that removes the
 * notification choices and that links the kept future absences to the
 * deleted account (the account row's deletion unlinks them: migration 0005,
 * link_account_to_rows); nothing else can find those absences afterwards, as
 * no column says they were this account's. So a failure is logged as needing
 * action, by the account id only: running this again for it finishes.
 */
export async function finishAccountData(db: TxDb, player: { id: number; email: string }, { asClub, deleteFiles }: Omit<AccountDataOptions, "final">): Promise<void> {
  try {
    await forgetAccountData(db, player, { asClub, deleteFiles, final: true });
  } catch (e) {
    console.error(
      `[account] account deletion: the final pass failed (${errorLabel(e)}); needs action: run it again for account id ${Number(player?.id)} (until then its notification choices stay and its future absences aren't linked to it).`,
    );
  }
}

export type SweepResult = {
  /** Gallery photos of deleted accounts removed, files and rows. */
  photos: number;
  avatars: {
    /** Recorded profile pictures whose file was removed (HOUSEKEEPING_APPLY=1). */
    deleted: number;
    /** Recorded and free to remove, but only counted (a dry run). */
    waiting: number;
    /** Recorded, but a report or an account refers to it: kept, and asked again next run. */
    protected: number;
  };
  /** What failed, by club: the error's name and code. The next run tries again. */
  failed: string[];
};

/**
 * The housekeeping job's retry, once a run, in every club of this database
 * (every row of tenants: a deletion marks rows in all of them), each in that
 * club's context:
 * - Gallery photos a deletion marked FILES_PENDING, of deleted accounts:
 *   files, then rows. Always (it finishes deletions the person asked for).
 * - Profile pictures a deletion recorded (AVATAR_PENDING): only those URLs,
 *   checked again against every protection; the file and the record go only
 *   with `apply` (HOUSEKEEPING_APPLY=1), otherwise counted.
 * Only rows a U15 deletion marked: an account deleted before it keeps its
 * hidden rows until the owner decides. Never throws; at most 500 of each a
 * club and run.
 */
export async function sweepDeletedAccounts(db: Db, { asClub, apply, deleteFiles = deleteStoredFiles, seal = moderationSeal() }: { asClub: AsClub; apply: boolean; deleteFiles?: DeleteFiles; seal?: ModerationSeal }): Promise<SweepResult> {
  const out: SweepResult = { photos: 0, avatars: { deleted: 0, waiting: 0, protected: 0 }, failed: [] };
  let clubs: { id: number; slug: string }[];
  try {
    clubs = (await db.query(`SELECT id, slug FROM tenants ORDER BY id`)).rows.map((r) => ({ id: Number(r.id), slug: String(r.slug) }));
  } catch (e) {
    out.failed.push(errorLabel(e));
    console.error(`[account] the sweep of deleted accounts' photo files failed (${errorLabel(e)}); the next run tries again.`);
    return out;
  }
  let evidence: PictureEvidence | null = null;
  for (const club of clubs) {
    try {
      await asClub(club.slug, async () => {
        const gallery = await removePendingGalleryPhotos(db, { clubId: club.id, deleteFiles });
        out.photos += gallery.photos;
        if (gallery.failed) throw Object.assign(new Error(gallery.failed), { label: gallery.failed });
        const recorded = (
          await db.query(`SELECT ph.id, ph.player_id, ph.display_url FROM player_photos ph WHERE ph.tenant_id = $1 AND ph.purpose = 'gallery' AND ph.caption = $2 AND ph.deleted_at IS NOT NULL ORDER BY ph.id LIMIT ${SWEEP_MAX}`, [
            club.id,
            AVATAR_PENDING,
          ])
        ).rows;
        for (const r of recorded) {
          const url = String(r.display_url);
          evidence ??= await evidencePictureUrls(db, seal);
          if (await pictureProtected(db, url, [Number(r.player_id), folderAccount(url) ?? 0], evidence)) {
            out.avatars.protected++;
          } else if (!apply) {
            out.avatars.waiting++;
          } else {
            await deleteFiles([url]);
            await db.query(`DELETE FROM player_photos WHERE id = $1 AND caption = $2`, [Number(r.id), AVATAR_PENDING]);
            out.avatars.deleted++;
          }
        }
      });
    } catch (e) {
      const label = (e as { label?: string }).label ?? errorLabel(e);
      out.failed.push(`${club.slug}: ${label}`);
      console.error(`[account] the sweep of deleted accounts' photo files failed for ${club.slug} (${label}); the next run tries again.`);
    }
  }
  return out;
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
