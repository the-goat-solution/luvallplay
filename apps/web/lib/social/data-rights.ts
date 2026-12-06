// A person's rights over their Social data: deleting it with the account,
// and reading it in "Download my data".
//
// forgetSocial() is called by BOTH account-delete paths (lib/app-account.ts
// for the app, app/api/profile/delete for the website) BEFORE
// deletePlayerAccount, and it throws when it can't finish. The caller must
// fail too: the account stays, the person stays signed in and can try again.
// Nobody is signed out with their posts still online.
//
// What goes, for good (rows deleted, not marked):
//   kudos they gave and kudos on their posts; comments they wrote and
//   comments on their posts; their posts; the tags that name them in other
//   people's posts and comments, and the tags in their own words (those go
//   with the words: social_tags cascades from posts and comments; the replies of OTHER people to a
//   comment of theirs stay, as comments on the post, parent_id and reply_to_id going NULL with it, 0050); follows and blocks, both ways; a
//   club's ban of them; their post and listing photos, files included; any
//   other file in their own post and listing folders of the photo store that
//   no photo row names (uploaded and never registered); their profile.
// What is emptied:
//   reports they filed stay in the queue with no reporter and no details
//   (reporter_id and details_sealed NULL); a club ban or a handled report
//   forgets that they were the admin behind it (created_by, handled_by NULL).
// What stays, on purpose:
//   player_suspensions (a suspension outlives the account; carrySuspensions
//   first writes it against the email and phone they have now),
//   moderation_actions (ids and codes, no words), moderation_evidence (the
//   sealed copy kept for a child_safety report), and reports ABOUT them or
//   their content: the target is gone, so the queue shows "content removed".
//   And the photo of a post that such evidence is about: the sealed copy
//   holds the photo's URL, not the picture, so deleting the file would
//   destroy the evidence. The post goes; the photo's row stays, marked
//   deleted (out of every read) and marked as kept (its caption says which
//   report); the file stays in the store. Nothing in the app shows it, but
//   the file's public URL still answers to anyone who already has it.
//   Removing it is a person's decision, outside this code
//   (docs/plans/store/child-safety-process.md).
//
// Order, and why nothing is left half done. Everything is ONE transaction on
// one connection. The photo files are removed inside it, as its last step
// before COMMIT, after every row is deleted:
//   - the store can't remove a file -> it throws -> ROLLBACK: every row is
//     as it was. (A file the store did remove before failing is gone; its
//     row is still there and the next try asks the store again, which is
//     not an error.)
//   - the files go but COMMIT fails -> the rows are back, the files are
//     gone; the next try finishes the rows.
// So a retry always completes, and a failure never leaves words online
// without their account or an account without its words.
//   - a file the store can NEVER remove (no photo store connected, or a file
//     that isn't the store's own: written before the store moved) doesn't
//     stop the deletion, or it would stop every retry for good: the rows go,
//     the files stay, and they are reported (`filesLeft`, a log line with the
//     photo ids and the store's host, and an email with the count to
//     PLATFORM_MODERATOR_EMAILS). Every other store error stops it, as above.
//
// The account's row is locked for the transaction (FOR UPDATE), so a post,
// comment or follow the person sends at the same moment, and a change of
// their email or phone from another device, waits for the COMMIT instead of
// slipping in half way. carrySuspensions runs under that lock, on the same
// connection. A write can still land between this COMMIT and the account's
// own deletion, so both delete paths call forgetSocial once more afterwards
// (`carry: false`), when no new request of theirs can sign in. What is
// left: a request that was let in just before the deletion and writes after
// that second pass. Its rows belong to a deleted account, so no read shows
// them (socialAccess and every gate check deleted_at), but they are stored.
// A periodic sweep of social rows whose account is deleted would remove
// them; not built.
//
// The lock can meet someone blocking this person at the same moment the
// other way round (their statement holds the follow's row and waits for the
// account's; this one holds the account's and waits for the follow's).
// Postgres stops one of the two with a deadlock error; the whole
// transaction is then run again, up to three times.
//
// TENANT_SCOPE=enforce. The social tables are platform-wide, so all of the
// above is done for every club. player_photos is a club's table: this
// connection sees one club's photos. A photo the person posted in ANOTHER
// club's space is out of reach: its post is deleted, its row and file stay
// until that club's deployment (or a platform job) removes them. Their ids
// are returned and logged, without the person. A photo filed under another
// club that NO post points at (uploaded and never posted, or a listing's)
// can't even be counted: nothing this connection can read knows it exists.
// Lane T's cross-club read or a platform-side sweep would close both; not
// built. Until then Social must not run under `enforce` with a person in
// more than one club.
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share it.
import { runIfTableExists } from "../moderation/optional-table.ts";
import { moderationSeal, type ModerationSeal } from "../moderation/seal.ts";
import { carrySuspensions, notSuspendedSql } from "../moderation/suspensions.ts";
import { sendFilesLeftAlert, type FilesLeftAlert } from "../moderation/alerts.ts";
import { deleteSocialPhotos, deleteUnregisteredPhotoFiles, filesLeftLine, type DeleteOptions, type FileLister, type FilesLeft } from "./photos.ts";
import { socialClubsParam } from "./visible.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
type TxClient = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; command?: string }>; release(destroy?: Error | boolean): void };
/** A database that can give one connection, for the transaction (lib/database.ts's `sql`, a pg Pool). */
export type RightsDb = Db & { connect(): Promise<TxClient> };
type Env = Record<string, string | undefined>;

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;
const iso = (v: unknown): string => new Date(v as string | Date).toISOString();

export type ForgetOptions = {
  env?: Env;
  /** Removes the photo files, and throws when it can't. Default: this deployment's photo store. */
  deleteFiles?: DeleteOptions["deleteFiles"];
  /** Lists the photo store's files under a prefix (for the files no row names). Default: this deployment's photo store. */
  listFiles?: FileLister;
  /** Write the person's standing suspensions against their current email and phone first. Default true; false for the pass after the account is deleted. */
  carry?: boolean;
  /** Tells the platform's moderators that files were left behind (counts only). Default: lib/moderation/alerts.ts's email. */
  alert?: (alert: FilesLeftAlert) => Promise<unknown>;
};

export type Forgotten = {
  posts: number;
  comments: number;
  photos: number;
  /** Photos of deleted posts that this connection couldn't see (another club's, under TENANT_SCOPE=enforce): still in the store. */
  unreachablePhotoIds: number[];
  /** Photos kept, file and row, because a child_safety report's evidence is about their post. Every one this account has, not only this call's. */
  retainedForEvidence: number[];
  /** Files in their post and listing folders that no photo row named (uploaded, never registered): removed. */
  unregisteredFiles: number;
  /** Files of their deleted photos that the store can never remove (no store connected, or not its own): left, logged and alerted. */
  filesLeft: number;
};

// A wait this long for a row another request holds fails the deletion (the person tries again) instead of hanging.
const LOCK_TIMEOUT = "10s";
// Postgres: "deadlock detected". The loser of a deadlock has done nothing; it only has to go again.
const DEADLOCK = "40P01";
const TRIES = 3;
// What marks a kept photo's row (player_photos.caption; a post's photo never has a caption of its own).
const RETAINED = "retained-evidence:report:";

/**
 * What an error is, for a log line: its name and code, never its message. A
 * store's or a driver's message can carry a file's URL, and the URL of a
 * post's photo carries the account's id.
 */
export function errorLabel(e: unknown): string {
  const name = e instanceof Error ? e.name : typeof e;
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === "string" || typeof code === "number" ? `${name} (${code})` : name;
}

/**
 * After an account's rows are committed: files of its photos that the store
 * can never remove are logged (photo ids and the store's host, no URL, no
 * person) and the platform's moderators are told how many. An alert that
 * fails is logged by its label; the deletion stands.
 */
export async function tellFilesLeft(area: "social" | "market", left: FilesLeft, alert: (alert: FilesLeftAlert) => Promise<unknown>): Promise<void> {
  console.error(filesLeftLine(area, left));
  try {
    await alert({ area, files: left.files, reason: left.reason });
  } catch (e) {
    console.error(`[${area}] the alert about photo files left behind wasn't sent: ${errorLabel(e)}`);
  }
}

/**
 * Deletes everything Social holds that this person wrote or that names them,
 * except what moderation must keep (see the top of the file). Throws when it
 * can't finish, and then nothing has changed. Safe to call again, and for an
 * account with no Social data. A deadlock with another request of the same
 * people (someone blocking them at that moment) is tried again, up to three
 * times in all.
 */
export async function forgetSocial(db: RightsDb, playerId: number, options: ForgetOptions = {}): Promise<Forgotten> {
  if (!isId(playerId)) throw new Error("forgetSocial: the account id must be a positive whole number.");
  if (typeof (db as Partial<RightsDb>)?.connect !== "function") throw new Error("forgetSocial: the database must be able to give a connection (connect()), for the transaction.");
  for (let attempt = 1; ; attempt++) {
    try {
      return await forgetOnce(db, playerId, options);
    } catch (e) {
      if ((e as { code?: unknown } | null)?.code !== DEADLOCK || attempt >= TRIES) throw e;
    }
  }
}

async function forgetOnce(db: RightsDb, playerId: number, { env = process.env, deleteFiles, listFiles, carry = true, alert = (a) => sendFilesLeftAlert(a, env) }: ForgetOptions): Promise<Forgotten> {
  const client = await db.connect();
  let broken: Error | undefined;
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`);
    // Rows that name this account (a new post, comment, follow…) and a change of its email or phone wait for the COMMIT.
    await client.query(`SELECT id FROM players WHERE id = $1 FOR UPDATE`, [playerId]);
    // Under that lock, before anything is deleted: a suspension must know the email and phone the person has NOW.
    // (`not_found` is an id with no account: there is nothing to carry.)
    if (carry) await carrySuspensions(client, playerId, env);

    // Evidence first. A photo on a post that a child_safety report's evidence is about is kept, file and row: every
    // photo of it, the first (photo_id) and the carousel's (social_post_photos, 0063).
    const evidence = (
      await client.query(
        `SELECT x.photo_id, min(r.id) AS report_id
         FROM social_posts p
         JOIN content_reports r ON r.target_type = 'post' AND r.target_id = p.id
         JOIN moderation_evidence e ON e.report_id = r.id
         CROSS JOIN LATERAL (SELECT p.photo_id AS photo_id WHERE p.photo_id IS NOT NULL UNION ALL SELECT spp.photo_id FROM social_post_photos spp WHERE spp.post_id = p.id) x
         WHERE p.author_id = $1 GROUP BY x.photo_id`,
        [playerId],
      )
    ).rows;
    // The carousel's photos of their posts: the rows go with the posts below (ON DELETE CASCADE), so read them first.
    const morePosted = (
      await client.query(`SELECT spp.photo_id FROM social_post_photos spp JOIN social_posts p ON p.id = spp.post_id WHERE p.author_id = $1`, [playerId])
    ).rows.map((r) => Number(r.photo_id));

    const theirs = `SELECT id FROM social_posts WHERE author_id = $1`;
    // Tags that name them in anyone's words (0048). Tags in their own posts and comments go with those rows (ON DELETE CASCADE).
    await client.query(`DELETE FROM social_tags WHERE tagged_id = $1`, [playerId]);
    await client.query(`DELETE FROM social_kudos WHERE player_id = $1 OR post_id IN (${theirs})`, [playerId]);
    const comments = (await client.query(`DELETE FROM social_comments WHERE author_id = $1 OR post_id IN (${theirs}) RETURNING author_id`, [playerId])).rows;
    const posts = (await client.query(`DELETE FROM social_posts WHERE author_id = $1 RETURNING id, photo_id`, [playerId])).rows;
    await client.query(`DELETE FROM social_follows WHERE follower_id = $1 OR followee_id = $1`, [playerId]);
    await client.query(`DELETE FROM user_blocks WHERE blocker_id = $1 OR blocked_id = $1`, [playerId]);
    // Blocks outside Social (0029), both ways. A club's table: under TENANT_SCOPE=enforce, this club's rows here;
    // every other club's go in forgetAccountData (lib/account-data.ts), which the delete paths run next.
    // (Skipped, with a log line, where migration 0029 isn't applied yet.)
    await runIfTableExists(client, "player_blocks", `DELETE FROM player_blocks WHERE blocker_id = $1 OR blocked_id = $1`, [playerId]);
    await client.query(`DELETE FROM social_club_bans WHERE player_id = $1`, [playerId]);
    await client.query(`UPDATE social_club_bans SET created_by = NULL WHERE created_by = $1`, [playerId]);
    // Their reports stay for the moderators, without them and without their words.
    await client.query(`UPDATE content_reports SET reporter_id = NULL, details_sealed = NULL WHERE reporter_id = $1`, [playerId]);
    // A report they handled as a moderator: the action log still says who.
    await client.query(`UPDATE content_reports SET handled_by = NULL WHERE handled_by = $1`, [playerId]);

    // Photos of the deleted posts that this connection can't see (another club's rows).
    const posted = [...posts.map((r) => r.photo_id).filter((v) => v !== null).map(Number), ...morePosted];
    const seen = posted.length === 0 ? [] : (await client.query(`SELECT id FROM player_photos WHERE id = ANY($1::int[])`, [posted])).rows.map((r) => Number(r.id));
    const unreachablePhotoIds = posted.filter((id) => !seen.includes(id)).sort((a, b) => a - b);

    // The kept photos: out of every read (deleted_at), and marked, so a later call knows them with the post gone.
    let newlyRetained: number[] = [];
    for (const r of evidence) {
      const marked = await client.query(
        `UPDATE player_photos SET deleted_at = COALESCE(deleted_at, now()), caption = $3
         WHERE id = $2 AND player_id = $1 AND purpose = 'social' AND caption IS DISTINCT FROM $3 RETURNING id`,
        [playerId, Number(r.photo_id), `${RETAINED}${Number(r.report_id)}`],
      );
      newlyRetained = newlyRetained.concat(marked.rows.map((x) => Number(x.id)));
    }
    const retainedForEvidence = (
      await client.query(`SELECT id FROM player_photos WHERE player_id = $1 AND purpose IN ('social', 'market') AND deleted_at IS NOT NULL AND caption LIKE $2 ORDER BY id`, [playerId, `${RETAINED}%`])
    ).rows.map((r) => Number(r.id));

    await client.query(`DELETE FROM social_profiles WHERE player_id = $1`, [playerId]);
    // Last, so only the COMMIT can fail after it: the files, then the photo rows (no post points at them now).
    // Throws when the store can't: ROLLBACK.
    // A file the store can NEVER remove (no store, or not its own) doesn't stop it: the rows go, the files are reported below.
    const { photos, left } = await deleteSocialPhotos(client, playerId, { deleteFiles, keep: retainedForEvidence, leaveUnremovable: true });
    // Then every file in their own folders that no row (in any club, kept ones included) names: uploaded, never registered.
    const { files: unregisteredFiles } = await deleteUnregisteredPhotoFiles(client, playerId, { deleteFiles, listFiles });
    const committed = await client.query("COMMIT");
    // A transaction a failed statement aborted answers COMMIT with ROLLBACK, and no error.
    if (committed?.command !== "COMMIT") throw new Error("forgetSocial: nothing was deleted. The transaction didn't commit.");
    // No person in either line: the ids are enough for whoever has to act.
    if (unreachablePhotoIds.length > 0) {
      console.error(`[social] account deletion: ${unreachablePhotoIds.length} post photo(s) filed under another club can't be reached from this deployment and are still in the store: player_photos ids ${unreachablePhotoIds.join(", ")}.`);
    }
    if (newlyRetained.length > 0) {
      console.error(`[social] account deletion: ${newlyRetained.length} post photo(s) kept, file and row, as evidence for a child-safety report: player_photos ids ${newlyRetained.sort((a, b) => a - b).join(", ")}.`);
    }
    if (left) await tellFilesLeft("social", left, alert);
    return { posts: posts.length, comments: comments.filter((r) => Number(r.author_id) === playerId).length, photos, unreachablePhotoIds, retainedForEvidence, unregisteredFiles, filesLeft: left?.files ?? 0 };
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

/** Another person, as the export names them: never a real name, an email or an account id. `displayName` is null for someone no longer in sight. */
export type ExportedPerson = { publicId: string; displayName: string | null; since: string };

export type SocialExport = {
  profile: { publicId: string; displayName: string; bio: string; visibility: string; adultConfirmedAt: string; rulesVersion: string; joinedAt: string; updatedAt: string } | null;
  /** Every post of theirs that still exists, whatever its state (held, hidden and removed ones too). */
  /** `visibility`: who each post was for, "club" or "everyone" (Community, 0038). */
  posts: { id: number; kind: string; state: string; visibility: string; body: string | null; photoUrl: string | null; /** Its later photos (the carousel, C8), in order; left out for a post with one photo or none. */ morePhotoUrls?: string[]; createdAt: string; /** When they last changed its words (C6); null = never. */ editedAt: string | null }[];
  /** Their comments, with the id of the post each is on (not the post's words: someone else may have written it). */
  comments: { id: number; postId: number; state: string; body: string; createdAt: string; /** The comment this answers (someone else's id is only a number), null for a comment on the post (C6). */ replyToId: number | null; editedAt: string | null }[];
  /** Posts they reacted to, and with which reaction (kudos, or another type: C8a). */
  kudos: { postId: number; createdAt: string; reaction: string }[];
  /**
   * Where other people tagged them (a post's or a comment's id, no words, no one named): the tag is theirs to know about
   * and to remove. `removed`: they took it off. Tags in their own words are the "@{public id}" tokens in `posts` and `comments`.
   */
  tags: { targetType: "post" | "comment"; targetId: number; removed: boolean; createdAt: string }[];
  following: ExportedPerson[];
  blocked: ExportedPerson[];
  /** Reports they filed: what kind of thing, why, and their own words when the key can open them. Never who or what was reported. */
  reports: { targetType: string; reason: string; status: string; details: string | null; createdAt: string }[];
  /** Clubs that switched them off in their own space. */
  clubBans: { clubId: number; since: string }[];
  /** Suspensions written against this account, and their lifts. No moderator is named. */
  suspensions: { action: string; scope: string; until: string | null; reasonCode: string; createdAt: string }[];
};

export type ExportOptions = { env?: Env; seal?: ModerationSeal };

/**
 * What Social holds that this person wrote or chose, for "Download my data".
 * Nothing written by anyone else: no comments on their posts, no followers,
 * nobody who blocked them. Other people appear by public id, and by display
 * name only while they are still in sight (see below): a name someone took
 * after leaving or being suspended isn't handed out.
 *
 * A report's details are the person's own words, sealed. They are opened
 * when MODERATION_KEKS can open them and left out (null) when it can't: a
 * missing or rotated-away key never fails the download.
 *
 * Every list has a full sort order, so the export is the same every time.
 * Under TENANT_SCOPE=enforce a photo filed under another club isn't visible
 * here, so that post's `photoUrl` is null.
 */
export async function exportSocial(db: Db, playerId: number, { env = process.env, seal }: ExportOptions = {}): Promise<SocialExport> {
  const q = async (text: string) => (await db.query(text, [playerId])).rows;
  const person = (r: Record<string, unknown>): ExportedPerson => ({ publicId: String(r.public_id), displayName: typeof r.display_name === "string" ? r.display_name : null, since: iso(r.created_at) });
  const [profile] = await q(`SELECT public_id, display_name, bio, visibility, adult_confirmed_at, rules_version, created_at, updated_at FROM social_profiles WHERE player_id = $1`);
  const posts = await q(
    `SELECT p.id, p.kind, p.state, p.visibility, p.body, p.created_at, p.edited_at, ph.display_url,
            (SELECT array_agg(mph.display_url ORDER BY spp.position) FROM social_post_photos spp
             JOIN player_photos mph ON mph.id = spp.photo_id AND mph.player_id = p.author_id AND mph.purpose = 'social' AND mph.deleted_at IS NULL
             WHERE spp.post_id = p.id) AS more_urls
     FROM social_posts p
     LEFT JOIN player_photos ph ON ph.id = p.photo_id AND ph.player_id = p.author_id AND ph.purpose = 'social' AND ph.deleted_at IS NULL
     WHERE p.author_id = $1 ORDER BY p.created_at, p.id`,
  );
  const comments = await q(`SELECT id, post_id, state, body, created_at, reply_to_id, edited_at FROM social_comments WHERE author_id = $1 ORDER BY created_at, id`);
  const kudos = await q(`SELECT post_id, created_at, reaction FROM social_kudos WHERE player_id = $1 ORDER BY created_at, post_id`);
  const tags = await q(`SELECT post_id, comment_id, removed_at, created_at FROM social_tags WHERE tagged_id = $1 ORDER BY created_at, id`);
  // Someone they follow or blocked is always listed by public id (it is the person's own choice, and how to undo it).
  // The display name only while that person is still in Social where the exporter could meet them: not suspended,
  // a live account, and a club with Social in common, or an `everyone` profile that still has such a club. (Not the
  // profile gate itself: that hides across a block, and a blocked person's name is what this list is for.)
  const clubs = socialClubsParam(env);
  const allowed = (column: string) => `($2::int[] IS NULL OR ${column} = ANY($2::int[]))`;
  const other = async (table: string, mine: string, theirs: string, only = "") =>
    (
      await db.query(
        `SELECT sp.public_id, x.created_at,
                CASE WHEN pl.deleted_at IS NULL AND ${notSuspendedSql("sp.player_id", "social")}
                      AND ( EXISTS (SELECT 1 FROM social_clubs_of($1) AS vc(c) JOIN social_clubs_of(sp.player_id) AS tc(c) USING (c) WHERE ${allowed("c")})
                         OR (sp.visibility = 'everyone' AND EXISTS (SELECT 1 FROM social_clubs_of(sp.player_id) AS tc(c) WHERE ${allowed("tc.c")})))
                     THEN sp.display_name END AS display_name
         FROM ${table} x
         JOIN social_profiles sp ON sp.player_id = x.${theirs}
         JOIN players pl ON pl.id = x.${theirs}
         WHERE x.${mine} = $1 ${only} ORDER BY x.created_at, sp.public_id`,
        [playerId, clubs],
      )
    ).rows;
  const following = await other("social_follows", "follower_id", "followee_id");
  // Only blocks made by a Social id: one made by a Marketplace id is the Marketplace's (lib/marketplace/data-rights.ts),
  // and listing it here by the Social id would link the person's two identities (lib/moderation/blocks.ts).
  const blocked = await other("user_blocks", "blocker_id", "blocked_id", "AND x.blocked_via = 'social'");
  const reports = await q(`SELECT id, target_type, reason, status, details_sealed, created_at FROM content_reports WHERE reporter_id = $1 ORDER BY created_at, id`);
  const clubBans = await q(`SELECT club_id, created_at FROM social_club_bans WHERE player_id = $1 ORDER BY created_at, club_id`);
  const suspensions = await q(`SELECT action, scope, until, reason_code, created_at FROM player_suspensions WHERE player_id = $1 ORDER BY id`);

  let opener: ModerationSeal | null = null;
  const details = (r: Record<string, unknown>): string | null => {
    if (typeof r.details_sealed !== "string") return null;
    try {
      opener ??= seal ?? moderationSeal(env);
      return opener.open(Number(r.id), r.details_sealed);
    } catch {
      return null;
    }
  };

  return {
    profile: profile
      ? {
          publicId: String(profile.public_id),
          displayName: String(profile.display_name),
          bio: String(profile.bio ?? ""),
          visibility: String(profile.visibility),
          adultConfirmedAt: iso(profile.adult_confirmed_at),
          rulesVersion: String(profile.rules_version),
          joinedAt: iso(profile.created_at),
          updatedAt: iso(profile.updated_at),
        }
      : null,
    posts: posts.map((r) => ({
      id: Number(r.id),
      kind: String(r.kind),
      state: String(r.state),
      visibility: String(r.visibility),
      body: r.body === null ? null : String(r.body),
      photoUrl: typeof r.display_url === "string" ? r.display_url : null,
      ...(Array.isArray(r.more_urls) && r.more_urls.length > 0 ? { morePhotoUrls: r.more_urls.map(String) } : {}),
      createdAt: iso(r.created_at),
      editedAt: r.edited_at === null ? null : iso(r.edited_at),
    })),
    comments: comments.map((r) => ({ id: Number(r.id), postId: Number(r.post_id), state: String(r.state), body: String(r.body), createdAt: iso(r.created_at), replyToId: r.reply_to_id === null ? null : Number(r.reply_to_id), editedAt: r.edited_at === null ? null : iso(r.edited_at) })),
    kudos: kudos.map((r) => ({ postId: Number(r.post_id), createdAt: iso(r.created_at), reaction: String(r.reaction ?? "kudos") })),
    tags: tags.map((r) => ({ targetType: r.post_id === null ? ("comment" as const) : ("post" as const), targetId: Number(r.post_id ?? r.comment_id), removed: r.removed_at !== null, createdAt: iso(r.created_at) })),
    following: following.map(person),
    blocked: blocked.map(person),
    reports: reports.map((r) => ({ targetType: String(r.target_type), reason: String(r.reason), status: String(r.status), details: details(r), createdAt: iso(r.created_at) })),
    clubBans: clubBans.map((r) => ({ clubId: Number(r.club_id), since: iso(r.created_at) })),
    suspensions: suspensions.map((r) => ({ action: String(r.action), scope: String(r.scope), until: r.until === null ? null : iso(r.until), reasonCode: String(r.reason_code), createdAt: iso(r.created_at) })),
  };
}
