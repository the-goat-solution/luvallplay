// Photos for Social posts and Marketplace listings.
//
// They are rows of player_photos, like a Gallery photo, with their own
// `purpose` ('social' or 'market', migration 0025). The same image check
// reads every one (lib/photo-moderation.ts) and a held one waits in the same
// admin review (Admin → Photos). What differs from the Gallery's photos
// (lib/photos-service.ts):
//
// - They never join the Gallery, "My photos" or the Gallery's 20 a day:
//   everything there reads `purpose = 'gallery'`.
// - No Gallery consent is asked or stored (consent_at stays empty): the
//   photo is shown with the post or the listing it was uploaded for.
// - ONE file, not three. The file the image check reads is the file every
//   page shows: the row's three URL columns all hold it, so no column can
//   carry a picture nobody checked. (The Gallery stores an original, a
//   display copy and a thumbnail, and checks the display copy.)
// - The file must be in OUR photo store, by its exact host (ownStoreHost()),
//   in the person's own folder for this purpose. Any other store's owner
//   could change the file after the check. With no store connected nothing
//   is accepted.
// - One file is one photo (a unique index): the same URL can't be
//   registered twice, so deleting one photo never removes another's file.
//   And one photo is in at most one post (a unique index on the post).
// - A post has up to six (C8, the carousel): the first is the post's
//   photo_id, the others rows of social_post_photos (0063). Each is one of
//   these photos with every rule above, read with the same checks
//   (postPhotoJoinSql, morePostPhotos).
// - Their own daily cap, per person and purpose, counted and written behind
//   the person's lock (lib/player-lock.ts) so parallel requests can't pass it.
//   It is counted twice: over the upload tokens handed out (a counter in
//   rate_limits) and over the photos registered. Counting registered photos
//   alone let someone take tokens all day, upload, and never register: files
//   nobody checked, in the public store.
// - A file in a person's folder that no row names (uploaded, never
//   registered) is removed with the account, and by a sweep once it is a day
//   old (sweepUnregisteredPhotoFiles, run by the moderation deadlines job).
// - Nobody is emailed about a held or a blocked photo. The Gallery's alert
//   goes to the deployment's own admin list, which is not this photo's
//   club's; the photo waits in Admin → Photos, and moderation alerts are the
//   moderation pages' job.
// - Deleting removes the files FIRST and says so when it can't, so a row is
//   never dropped while its public file is still there. The exception is a
//   file the store can NEVER remove (no store connected, or not the store's
//   own: UnremovableFiles): deleting an account then drops the rows anyway
//   and reports the files for an operator, so a moved store can't block
//   everyone's erasure for good.
// - The path is the account's, not a club's `gallery` module: the caller has
//   already checked Social (socialAccess) or the Marketplace. The person
//   must still be an active member of the club the photo is filed under.
//
// player_photos is a club's table (tenant_id, row-level security). The photo
// is stored under the club it is for. Under TENANT_SCOPE=enforce the
// connection sees one club's rows: a photo can be registered for that club
// only (another answers `not_member`), and usablePostPhoto, the feed's join
// and deleteSocialPhotos see that club's photos only.
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share it.
import { createHash } from "node:crypto";
import { z } from "zod";
import { err, ok, type Result } from "../moderation/result.ts";
import { moderateImage, type ModerationResult } from "../photo-moderation.ts";
import { ownBlob, ownStoreHost, photoUploadAnswer } from "../photos-service.ts";
import { withPlayerLock, type LockPool } from "../player-lock.ts";
import { LIST_MAX, publicStorage, type ListedObject } from "../storage.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
/** A `Db` that can also hand out a connection, for the daily cap's lock (the app's `sql` is one). */
export type LockDb = Db & LockPool;

export type SocialPhotoPurpose = "social" | "market";
export const SOCIAL_PHOTO_PURPOSES: readonly SocialPhotoPurpose[] = ["social", "market"];

/** Photos a person may upload in 24 hours, for each purpose on its own. */
export const SOCIAL_PHOTOS_PER_DAY = 20;

/** The photo store's top folder for each purpose: <folder>/<player id>/… */
export const SOCIAL_PHOTO_FOLDERS: Record<SocialPhotoPurpose, string> = { social: "social-photos", market: "market-photos" };

const MAX_INT4 = 2_147_483_647;
const id = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1 && v <= MAX_INT4;
const isPurpose = (v: unknown): v is SocialPhotoPurpose => v === "social" || v === "market";

/** The one uploaded file of a photo and its size, as the device reports them. */
const fileSchema = z.object({
  url: z.string().url().max(500),
  width: z.number().int().positive().max(20000).nullable(),
  height: z.number().int().positive().max(20000).nullable(),
  bytes: z.number().int().nonnegative().max(100 * 1024 * 1024),
});

export type SocialPhotoInput = { clubId: number; purpose: SocialPhotoPurpose } & z.infer<typeof fileSchema>;

export type RegisteredPhoto = { id: number; status: "approved" | "needs_review" | "rejected" };

export type RegisterOptions = {
  /** The image check, given the photo's one file. Default: lib/photo-moderation.ts. */
  moderate?: (url: string) => Promise<ModerationResult>;
  /**
   * Who may file a photo under the club. Default: an active member of it.
   * Admin's club listings (Marketplace Task 6) pass the club's owners and
   * admins, who needn't be members.
   */
  allowed?: (db: Db, playerId: number, clubId: number) => Promise<boolean>;
};

/** Is this person an active member of this club, as this connection sees it? */
async function memberOf(db: Db, playerId: number, clubId: number): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM club_members cm
     JOIN tenants t ON t.id = cm.tenant_id AND t.status = 'active'
     JOIN players p ON p.id = cm.user_id AND p.deleted_at IS NULL
     WHERE cm.tenant_id = $1 AND cm.user_id = $2 AND cm.status = 'active'`,
    [clubId, playerId],
  );
  return rows.length > 0;
}

const TODAY = `SELECT count(*)::int AS n FROM player_photos WHERE player_id = $1 AND purpose = $2 AND created_at > now() - interval '24 hours'`;
/** The upload tokens handed out to this person for this purpose: one counter row in rate_limits, by hashed key, for 24 hours from the first. */
const tokenKey = (playerId: number, purpose: SocialPhotoPurpose) => createHash("sha256").update(`social.photo-upload-tokens:${purpose}:${playerId}`).digest("hex");
const TOKENS = `SELECT count FROM rate_limits WHERE key_hash = $1 AND reset_at > now()`;
const ONE_MORE_TOKEN = `INSERT INTO rate_limits AS r (key_hash, count, reset_at) VALUES ($1, 1, now() + interval '24 hours')
  ON CONFLICT (key_hash) DO UPDATE SET
    count = CASE WHEN r.reset_at <= now() THEN 1 ELSE r.count + 1 END,
    reset_at = CASE WHEN r.reset_at <= now() THEN EXCLUDED.reset_at ELSE r.reset_at END`;
/** What `refuse` answers at the day's cap; photoUploadAnswer turns any refusal of ours into its `daily_limit` code. */
const AT_THE_CAP = "Daily photo limit reached";

/**
 * Answers the Blob client's upload call for a post's or a listing's photo:
 * the same answer as the Gallery's (lib/photos-service.ts), into this
 * purpose's own folder, refused for someone who isn't a member of the club
 * or who is at the day's cap. Behind the person's lock (the same one as
 * registering), a token is handed out only while both the tokens handed out
 * and the photos registered in the last 24 hours are under the cap, and the
 * token is counted before it goes. (The token count is a fixed window from
 * the first token, so at most twice the cap can go in any 24 hours across
 * two windows; registering still counts the last 24 hours.) Answers in the
 * contract's codes (`social.photoUpload`): 400 invalid, 403 not_member, 429
 * rate_limited, 503 not_configured.
 */
export async function socialPhotoUploadAnswer(
  db: LockDb,
  request: Request,
  playerId: number,
  input: { clubId: number; purpose: SocialPhotoPurpose },
  body: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  if (!id(playerId) || !id(input?.clubId) || !isPurpose(input?.purpose)) return { status: 400, json: { error: "invalid" } };
  if (!(await memberOf(db, playerId, input.clubId))) return { status: 403, json: { error: "not_member" } };
  const answer = await photoUploadAnswer(request, playerId, body, {
    folder: SOCIAL_PHOTO_FOLDERS[input.purpose],
    refuse: () =>
      withPlayerLock(db, playerId, `${input.purpose}.photos`, async (tx) => {
        const key = tokenKey(playerId, input.purpose);
        const registered = Number((await tx.query(TODAY, [playerId, input.purpose])).rows[0]?.n ?? 0);
        const tokens = Number((await tx.query(TOKENS, [key])).rows[0]?.count ?? 0);
        if (registered >= SOCIAL_PHOTOS_PER_DAY || tokens >= SOCIAL_PHOTOS_PER_DAY) return AT_THE_CAP;
        await tx.query(ONE_MORE_TOKEN, [key]);
        return null;
      }),
  });
  if (answer.status !== 400) return answer;
  // photoUploadAnswer answers a refusal with a fixed code (lib/photos-service.ts UploadRefusal). Here they become
  // the contract's codes: the day's cap is 429 rate_limited, everything else 400 invalid. The store library's own
  // words are logged there and never reach the person.
  if (answer.json.error === "daily_limit") return { status: 429, json: { error: "rate_limited" } };
  return { status: 400, json: { error: "invalid" } };
}

/**
 * Registers an uploaded photo for a post or a listing, runs the image check
 * on its file and files it. The answer's status is what the row ended as:
 * `approved`, `needs_review` (held for an admin; a post with it stays held)
 * or `rejected` (never shown; also told for a photo an admin hid meanwhile).
 *
 * `invalid`: not one file in our own store, in the person's own folder for
 * this purpose (or no store is connected). `duplicate`: that file is a photo
 * already. At most SOCIAL_PHOTOS_PER_DAY a day for each purpose, whatever
 * came of them.
 */
export async function registerSocialPhoto(
  db: LockDb,
  playerId: number,
  input: SocialPhotoInput,
  { moderate = moderateImage, allowed = memberOf }: RegisterOptions = {},
): Promise<Result<RegisteredPhoto, "invalid" | "not_member" | "rate_limited" | "duplicate">> {
  const file = fileSchema.safeParse(input);
  if (!id(playerId) || !file.success || !id(input.clubId) || !isPurpose(input.purpose)) return err("invalid");
  const { url, width, height, bytes } = file.data;
  const { clubId, purpose } = input;
  if (!ownBlob(url, playerId, SOCIAL_PHOTO_FOLDERS[purpose], { host: ownStoreHost() })) return err("invalid");
  if (!(await allowed(db, playerId, clubId))) return err("not_member");

  // Count, then insert, one request of this person at a time. The one file
  // goes in all three columns: whichever a page reads, it is the checked one.
  const made = await withPlayerLock(db, playerId, `${purpose}.photos`, async (tx) => {
    if ((await tx.query(`SELECT 1 FROM player_photos WHERE display_url = $1 AND purpose <> 'gallery'`, [url])).rows.length > 0) return "duplicate" as const;
    if (Number((await tx.query(TODAY, [playerId, purpose])).rows[0]?.n ?? 0) >= SOCIAL_PHOTOS_PER_DAY) return "rate_limited" as const;
    // Another club's row with this file is out of this connection's sight under enforce: the index still refuses it.
    const { rows } = await tx.query(
      `INSERT INTO player_photos (tenant_id, player_id, purpose, original_url, display_url, thumb_url, width, height, bytes)
       VALUES ($1, $2, $3, $4, $4, $4, $5, $6, $7)
       ON CONFLICT (display_url) WHERE purpose <> 'gallery' DO NOTHING RETURNING id`,
      [clubId, playerId, purpose, url, width, height, bytes],
    );
    return rows[0] ? Number(rows[0].id) : ("duplicate" as const);
  });
  if (typeof made === "string") return err(made);

  // The check takes seconds and talks to another service: outside the lock.
  // Until it answers the row is `pending`, which nothing shows and no post can use.
  let result: ModerationResult;
  try {
    result = await moderate(url);
  } catch (e) {
    // The check never decides by failing: held for an admin.
    result = { status: "needs_review", safesearch: null, reason: "error", detail: (e as Error)?.message };
  }
  const checked = result.status === "approved" || result.status === "rejected" ? result.status : "needs_review";
  // Only a row still waiting takes the check's answer. An admin who decided
  // meanwhile is not overruled, and the answer is what the row now says.
  await db.query(`UPDATE player_photos SET status = $2, safesearch = $3::jsonb WHERE id = $1 AND status = 'pending'`, [made, checked, result.safesearch ? JSON.stringify(result.safesearch) : null]);
  const now = (await db.query(`SELECT status FROM player_photos WHERE id = $1 AND deleted_at IS NULL`, [made])).rows[0]?.status;
  if (now === undefined) return err("invalid");
  return ok({ id: made, status: now === "approved" || now === "needs_review" ? now : "rejected" });
}

export type PostPhoto = {
  id: number;
  /** `needs_review`: the caller keeps the post held until an admin approves the photo. */
  status: "approved" | "needs_review";
  /** The club the photo is filed under. A post shows it in that club's space. */
  clubId: number;
  /** The photo's one file: the one that was checked. */
  url: string;
  width: number | null;
  height: number | null;
};

/**
 * The photo (alias `ph`) is in no post: neither a post's first photo
 * (social_posts.photo_id) nor a later one (social_post_photos, 0063, the
 * carousel). One photo is in at most one post.
 */
const NOT_IN_A_POST = (ph: string) =>
  `NOT EXISTS (SELECT 1 FROM social_posts po WHERE po.photo_id = ${ph}.id) AND NOT EXISTS (SELECT 1 FROM social_post_photos spp WHERE spp.photo_id = ${ph}.id)`;

/**
 * The photo a new post may carry: the author's own, uploaded for a post, not
 * deleted, not in a post already, and approved or still waiting for an admin
 * (then the caller holds the post). Null for anything else: someone else's
 * photo, a Gallery or a listing photo, a deleted, blocked, hidden or
 * not-yet-checked one, one another post has, an id that isn't one.
 *
 * Two posts made with the same photo at the same moment both get it here;
 * the second insert is refused by social_posts_photo_id_key (23505), which
 * the caller answers as `photo_not_found`.
 */
export async function usablePostPhoto(db: Db, authorId: number, photoId: unknown): Promise<PostPhoto | null> {
  if (!id(authorId) || !id(photoId)) return null;
  const { rows } = await db.query(
    `SELECT ph.id, ph.status, ph.tenant_id, ph.display_url, ph.width, ph.height FROM player_photos ph
     WHERE ph.id = $2 AND ph.player_id = $1 AND ph.purpose = 'social' AND ph.deleted_at IS NULL AND ph.status IN ('approved', 'needs_review')
       AND ${NOT_IN_A_POST("ph")}`,
    [authorId, photoId],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: Number(r.id),
    status: r.status === "approved" ? "approved" : "needs_review",
    clubId: Number(r.tenant_id),
    url: String(r.display_url),
    width: r.width === null ? null : Number(r.width),
    height: r.height === null ? null : Number(r.height),
  };
}

const ALIAS = /^[a-z_][a-z0-9_]*$/;

/**
 * The feed's join to a post's photo, checked again on every read: the row is
 * there only while the photo is still the author's own post photo, filed
 * under the post's club, approved and not deleted. A photo an admin later
 * hides or blocks, or that is deleted, drops out of the post (the columns
 * read NULL) without the post being touched. `post` and `photo` are table
 * aliases from the code; anything else throws. Use it as
 *   FROM social_posts p ${postPhotoJoinSql("p", "ph")}
 * and read ph.display_url (the checked file), ph.width and ph.height.
 *
 * `viewerParam` ("$1", the account reading): a post shared with everyone
 * (0038) from a club whose rows this connection can't read (another club's,
 * under TENANT_SCOPE=enforce) gets its photo through
 * social_everyone_post_photo, under the same conditions and the function's
 * own floor (the post is `everyone` and `visible`, no block either way, no
 * ban). Asked only when the club's own row isn't readable, and never for a
 * `club` post: those cross no club.
 */
export function postPhotoJoinSql(post: string, photo: string, viewerParam?: string): string {
  for (const alias of [post, photo]) if (!ALIAS.test(alias)) throw new Error(`postPhotoJoinSql: "${alias}" is not a table alias.`);
  if (post === photo) throw new Error("postPhotoJoinSql: the two aliases must differ.");
  if (viewerParam !== undefined && !/^\$[1-9][0-9]*$/.test(viewerParam)) throw new Error(`postPhotoJoinSql: "${viewerParam}" is not a parameter like $1.`);
  const checked = (t: string) => `${t}.id = ${post}.photo_id AND ${t}.player_id = ${post}.author_id AND ${t}.tenant_id = ${post}.club_id AND ${t}.purpose = 'social' AND ${t}.status = 'approved' AND ${t}.deleted_at IS NULL`;
  if (viewerParam === undefined) return `LEFT JOIN player_photos ${photo} ON ${checked(photo)}`;
  // The club's own row first; the function only when that isn't readable here. Both give id, display_url, width, height.
  return `LEFT JOIN LATERAL (
       (SELECT ppj.id, ppj.display_url, ppj.width, ppj.height FROM player_photos ppj WHERE ${checked("ppj")})
       UNION ALL
       (SELECT ${post}.photo_id, ppg.display_url, ppg.width, ppg.height FROM social_everyone_post_photo(${post}.id, ${viewerParam}::int, false) ppg
        WHERE ${post}.visibility = 'everyone' AND ${post}.photo_id IS NOT NULL)
       LIMIT 1) ${photo} ON true`;
}

/**
 * Of these photos, the ones a post already has (as its first photo or a later
 * one). Asked again behind the author's lock when a post is written: the look
 * in usablePostPhoto comes before the lock, and a photo's two places have a
 * unique key each but none across both.
 */
export async function photosInPosts(db: Db, photoIds: number[]): Promise<number[]> {
  if (photoIds.length === 0) return [];
  const { rows } = await db.query(
    `SELECT photo_id FROM social_posts WHERE photo_id = ANY($1::int[]) UNION SELECT photo_id FROM social_post_photos WHERE photo_id = ANY($1::int[])`,
    [photoIds],
  );
  return rows.map((r) => Number(r.photo_id));
}

/** One photo of a post as a reader sees it: the checked file and its size. */
export type ShownPhoto = { url: string; width: number | null; height: number | null };

/**
 * The later photos (positions 2 to 6, the carousel: social_post_photos, 0063)
 * of these posts, for `viewerId`, in order. The same checks on every read as
 * the first photo's join (postPhotoJoinSql): each photo is the author's own
 * post photo, filed under the post's club, approved and not deleted, so one
 * still waiting for an admin, refused, hidden or deleted is simply not there
 * (and its post shows the others). A post shared with everyone from a club
 * this connection can't read (TENANT_SCOPE=enforce) gets them through
 * social_everyone_post_more_photos, under that function's own floor. Only for
 * posts the caller has already found the viewer may see (postVisibleSql):
 * this reads photos, it doesn't decide who sees a post.
 */
export async function morePostPhotos(db: Db, viewerId: number, postIds: number[]): Promise<Map<number, ShownPhoto[]>> {
  const shown = new Map<number, ShownPhoto[]>();
  if (postIds.length === 0 || !id(viewerId)) return shown;
  const { rows } = await db.query(
    `SELECT DISTINCT ON (x.post_id, x.position) x.post_id, x.position, x.display_url, x.width, x.height FROM (
       SELECT spp.post_id, spp.position, ph.display_url, ph.width, ph.height
       FROM social_post_photos spp
       JOIN social_posts p ON p.id = spp.post_id
       JOIN player_photos ph ON ph.id = spp.photo_id AND ph.player_id = p.author_id AND ph.tenant_id = p.club_id
        AND ph.purpose = 'social' AND ph.status = 'approved' AND ph.deleted_at IS NULL
       WHERE spp.post_id = ANY($1::bigint[])
       UNION ALL
       SELECT g.post_id, g.position, g.display_url, g.width, g.height FROM social_everyone_post_more_photos($1::bigint[], $2::int, false) g
     ) x ORDER BY x.post_id, x.position`,
    [postIds, viewerId],
  );
  for (const r of rows) {
    const postId = Number(r.post_id);
    const list = shown.get(postId) ?? [];
    list.push({ url: String(r.display_url), width: r.width === null ? null : Number(r.width), height: r.height === null ? null : Number(r.height) });
    shown.set(postId, list);
  }
  return shown;
}

/**
 * How many photos of each of these posts (first and later) are still waiting
 * for the image check or an admin: for the AUTHOR's own posts only, so the
 * app can say "1 photo is waiting for a check" where the carousel shows the
 * others. Never asked for anyone else's post: a waiting photo is the
 * author's business until it is approved.
 */
export async function waitingPostPhotos(db: Db, authorId: number, postIds: number[]): Promise<Map<number, number>> {
  const waiting = new Map<number, number>();
  if (postIds.length === 0 || !id(authorId)) return waiting;
  const { rows } = await db.query(
    `SELECT p.id AS post_id, count(*)::int AS n
     FROM social_posts p
     CROSS JOIN LATERAL (SELECT p.photo_id AS photo_id WHERE p.photo_id IS NOT NULL UNION ALL SELECT spp.photo_id FROM social_post_photos spp WHERE spp.post_id = p.id) x
     JOIN player_photos ph ON ph.id = x.photo_id AND ph.player_id = p.author_id AND ph.purpose = 'social' AND ph.deleted_at IS NULL AND ph.status IN ('pending', 'needs_review')
     WHERE p.id = ANY($1::bigint[]) AND p.author_id = $2
     GROUP BY p.id`,
    [postIds, authorId],
  );
  for (const r of rows) waiting.set(Number(r.post_id), Number(r.n));
  return waiting;
}

/**
 * Files the store can NEVER remove, however often it is asked: no photo
 * store is connected (`no_store`), or the files aren't the store's own
 * (`not_ours`: written when the deployment used another store, or another
 * host). Asking again can't help, so an account's deletion doesn't wait for
 * them: the rows go, and the files are reported for an operator (the
 * callers' `filesLeft`). Any other error from a store is taken as one that
 * may pass, and stops the caller.
 */
export class UnremovableFiles extends Error {
  readonly reason: "no_store" | "not_ours";
  readonly urls: string[];
  constructor(reason: "no_store" | "not_ours", urls: string[]) {
    super(reason === "no_store" ? `no photo store is connected, so ${urls.length} file(s) can't be removed.` : `${urls.length} file(s) are not in this deployment's photo store and can't be removed by it.`);
    this.name = "UnremovableFiles";
    this.reason = reason;
    this.urls = urls;
  }
}

/**
 * Removes files from this deployment's photo store and throws when it can't:
 * UnremovableFiles when no store is connected or a file isn't the store's
 * own (the store's own files are removed first), the store's error when it
 * says no. (lib/public-blob.ts's deletePublicBlobs, which the Gallery uses,
 * logs a failure and carries on; here a failure has to reach the caller.)
 */
async function deleteStoredFiles(urls: string[]): Promise<void> {
  const storage = publicStorage();
  if (!storage.configured()) throw new UnremovableFiles("no_store", urls);
  const strangers = urls.filter((u) => !storage.owns(u));
  const ours = urls.filter((u) => storage.owns(u));
  if (ours.length > 0) await storage.delete(ours);
  if (strangers.length > 0) throw new UnremovableFiles("not_ours", strangers);
}

/** Files of deleted photo rows that the store can never remove: what an operator needs, without a URL (a URL carries the account's id). */
export type FilesLeft = { reason: "no_store" | "not_ours"; files: number; photoIds: number[]; hosts: string[] };

const hostOf = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return "(not a URL)";
  }
};

/** What is left, from the store's answer and the photos' files. */
function filesLeftFrom(e: UnremovableFiles, files: { photoId: number; url: string }[]): FilesLeft {
  const left = new Set(e.urls);
  return {
    reason: e.reason,
    files: left.size,
    photoIds: [...new Set(files.filter((f) => left.has(f.url)).map((f) => f.photoId))].sort((a, b) => a - b),
    hosts: [...new Set(e.urls.map(hostOf))].sort(),
  };
}

/**
 * Removes the files of photos whose rows are already gone (forgetMarket,
 * after its COMMIT). Answers what the store can never remove (null when
 * nothing is left); throws the store's error when it may pass.
 */
export async function removePhotoFiles(files: { photoId: number; url: string }[], deleteFiles: (urls: string[]) => Promise<void> = deleteStoredFiles): Promise<FilesLeft | null> {
  const urls = [...new Set(files.map((f) => f.url))];
  if (urls.length === 0) return null;
  try {
    await deleteFiles(urls);
    return null;
  } catch (e) {
    if (e instanceof UnremovableFiles) return filesLeftFrom(e, files);
    throw e;
  }
}

/** The log line for files left behind: counts, the reason, the store's host and the photo ids; never a URL or a person. */
export function filesLeftLine(area: "social" | "market", left: FilesLeft): string {
  const what = area === "market" ? "listing photo" : "post or listing photo";
  const why = left.reason === "no_store" ? `no photo store is connected; the files are at ${left.hosts.join(", ")}` : `not its own: ${left.hosts.join(", ")}`;
  return `[${area}] account deletion: ${left.files} ${what} file(s) can't be removed by this deployment's photo store (${why}). The rows are gone; the files are left for an operator: player_photos ids ${left.photoIds.join(", ")}.`;
}

export type DeleteOptions = {
  /** Only this photo (a post's photo, when its author deletes the post). Default: all of them. */
  only?: number;
  /** Only these photos (a deleted account's listing photos: lib/marketplace/data-rights.ts). An empty list removes nothing. Default: all of them. */
  among?: number[];
  /** Photos to leave alone, rows and files (kept as evidence: lib/social/data-rights.ts). */
  keep?: number[];
  /** Removes the files, and throws when it can't. Default: this deployment's photo store. */
  deleteFiles?: (urls: string[]) => Promise<void>;
  /**
   * Deleting an account: files the store can NEVER remove (UnremovableFiles)
   * don't stop the rows; the answer's `left` says which (forgetSocial reports
   * them). Default false: they throw, like any other failure (a post's photo).
   */
  leaveUnremovable?: boolean;
};

/**
 * Removes every photo this person uploaded for posts and listings, with the
 * files (deleting an account). Gallery photos are left alone.
 *
 * The files go FIRST. If the store can't remove them this THROWS and no row
 * is touched: the caller must fail too (the account stays), and asking again
 * asks the store again. With `leaveUnremovable`, files the store can never
 * remove (no store, or not its own) don't stop it: the rows go, and `left`
 * says which files stayed. Only then do the rows go. A photo a post still
 * points at can't be deleted as a row (the post's foreign key): it is marked
 * deleted, which takes it out of every read. Call this after the person's
 * posts are gone and every row goes.
 *
 * Answers how many photos were newly removed. Rows marked deleted before are
 * asked of the store again each time (removing a file that is gone is not an
 * error) and are dropped once no post points at them.
 */
export async function deleteSocialPhotos(
  db: Db,
  playerId: number,
  { only, among, keep = [], deleteFiles = deleteStoredFiles, leaveUnremovable = false }: DeleteOptions = {},
): Promise<{ photos: number; left?: FilesLeft }> {
  if (!id(playerId) || (only !== undefined && !id(only))) return { photos: 0 };
  if (!Array.isArray(keep) || !keep.every(id)) throw new Error("deleteSocialPhotos: `keep` must be a list of photo ids.");
  if (among !== undefined && (!Array.isArray(among) || !among.every(id))) throw new Error("deleteSocialPhotos: `among` must be a list of photo ids.");
  if (among !== undefined && among.length === 0) return { photos: 0 };
  const mine = (
    await db.query(
      `SELECT id, original_url, display_url, thumb_url, deleted_at FROM player_photos
       WHERE player_id = $1 AND purpose IN ('social', 'market') AND ($2::int IS NULL OR id = $2) AND NOT (id = ANY($3::int[])) AND ($4::int[] IS NULL OR id = ANY($4::int[])) ORDER BY id`,
      [playerId, only ?? null, keep, among ?? null],
    )
  ).rows;
  if (mine.length === 0) return { photos: 0 };
  // The three columns hold one file; a row written by hand could hold more.
  const files = mine.flatMap((r) => [r.original_url, r.display_url, r.thumb_url].map((u) => ({ photoId: Number(r.id), url: String(u) })));
  let left: FilesLeft | undefined;
  try {
    await deleteFiles([...new Set(files.map((f) => f.url))]);
  } catch (e) {
    // A file the store can never remove doesn't keep an account's rows (and the person's erasure) waiting: it is reported.
    if (!(leaveUnremovable && e instanceof UnremovableFiles)) throw e;
    left = filesLeftFrom(e, files);
  }
  // The files are gone. One statement: the rows no post points at are deleted, the rest marked.
  await db.query(
    `WITH mine AS (
       SELECT ph.id, (EXISTS (SELECT 1 FROM social_posts po WHERE po.photo_id = ph.id) OR EXISTS (SELECT 1 FROM social_post_photos spp WHERE spp.photo_id = ph.id)) AS in_post
       FROM player_photos ph WHERE ph.id = ANY($2::int[]) AND ph.player_id = $1 AND ph.purpose IN ('social', 'market')
       FOR UPDATE OF ph
     ), gone AS (
       DELETE FROM player_photos ph USING mine WHERE ph.id = mine.id AND NOT mine.in_post
     )
     UPDATE player_photos ph SET deleted_at = now() FROM mine WHERE ph.id = mine.id AND mine.in_post AND ph.deleted_at IS NULL`,
    [playerId, mine.map((r) => Number(r.id))],
  );
  const photos = mine.filter((r) => r.deleted_at === null).length;
  return left ? { photos, left } : { photos };
}

/** Lists stored files; the default is this deployment's photo store. */
export type FileLister = (prefix: string, max?: number) => Promise<ListedObject[]>;

let saidCantList = false;
/** This deployment's photo store's listing: nothing when no store is connected or the store can't list (said once). */
async function listStoredFiles(prefix: string, max?: number): Promise<ListedObject[]> {
  const storage = publicStorage();
  if (!storage.configured()) return [];
  if (!storage.list) {
    if (!saidCantList) console.warn(`[social] the photo store (${storage.name}) can't list its files: unregistered photo files are not swept.`);
    saidCantList = true;
    return [];
  }
  return storage.list(prefix, max);
}

/** Which of these URLs a photo row names, in any club, deleted or not (social_photo_files_known, migration 0027). */
async function knownFiles(db: Db, urls: string[]): Promise<Set<string>> {
  const known = new Set<string>();
  for (let i = 0; i < urls.length; i += 500) {
    const { rows } = await db.query(`SELECT u FROM social_photo_files_known($1::text[]) AS u`, [urls.slice(i, i + 500)]);
    for (const r of rows) known.add(String(r.u));
  }
  return known;
}

export type FolderOptions = {
  /** Lists the store's files under a prefix. Default: this deployment's photo store. */
  listFiles?: FileLister;
  /** Removes the files, and throws when it can't. Default: this deployment's photo store. */
  deleteFiles?: (urls: string[]) => Promise<void>;
};

/**
 * Removes the files in this person's own post and listing folders that no
 * photo row names, in any club: uploaded and never registered (or refused
 * at registration). Deleting an account calls it after deleteSocialPhotos,
 * on the same transaction, so the rows it removed no longer count and the
 * files it kept (evidence, or another club's rows) still do. Throws when
 * the store can't delete. Answers how many files went.
 */
export async function deleteUnregisteredPhotoFiles(db: Db, playerId: number, { listFiles = listStoredFiles, deleteFiles = deleteStoredFiles }: FolderOptions = {}): Promise<{ files: number }> {
  if (!id(playerId)) return { files: 0 };
  const listed: string[] = [];
  for (const purpose of SOCIAL_PHOTO_PURPOSES) {
    const prefix = `${SOCIAL_PHOTO_FOLDERS[purpose]}/${playerId}/`;
    for (const f of await listFiles(prefix)) if (f.pathname.startsWith(prefix)) listed.push(f.url);
  }
  if (listed.length === 0) return { files: 0 };
  const known = await knownFiles(db, listed);
  const orphans = [...new Set(listed.filter((u) => !known.has(u)))];
  if (orphans.length > 0) await deleteFiles(orphans);
  return { files: orphans.length };
}

/** A file must be at least this old before the sweep removes it: an upload being registered right now is left alone. */
export const UNREGISTERED_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * The periodic sweep: removes files in the post and listing folders of the
 * photo store that are more than a day old and that no photo row names, in
 * any club. Looks at no more than `max` files of each folder a run (the
 * store's listing; default 10,000). Throws when the store can't delete.
 */
export async function sweepUnregisteredPhotoFiles(
  db: Db,
  { listFiles = listStoredFiles, deleteFiles = deleteStoredFiles, now = new Date(), max = LIST_MAX }: FolderOptions & { now?: Date; max?: number } = {},
): Promise<{ checked: number; deleted: number }> {
  const before = now.getTime() - UNREGISTERED_GRACE_MS;
  const old: string[] = [];
  for (const purpose of SOCIAL_PHOTO_PURPOSES) {
    const folder = `${SOCIAL_PHOTO_FOLDERS[purpose]}/`;
    for (const f of await listFiles(folder, max)) {
      if (f.pathname.startsWith(folder) && /^[1-9][0-9]*\//.test(f.pathname.slice(folder.length)) && f.uploadedAt.getTime() < before) old.push(f.url);
    }
  }
  if (old.length === 0) return { checked: 0, deleted: 0 };
  const known = await knownFiles(db, old);
  const orphans = [...new Set(old.filter((u) => !known.has(u)))];
  if (orphans.length > 0) await deleteFiles(orphans);
  return { checked: old.length, deleted: orphans.length };
}

/** How often the sweep runs at most: the deadlines job that calls it runs every 30 minutes. */
export const SWEEP_EVERY_MS = 6 * 60 * 60 * 1000;
const SWEEP_KEY = createHash("sha256").update("social.photo-sweep:last-run").digest("hex");

export type SweepRun = { ran: false } | { ran: true; checked: number; deleted: number } | { ran: true; failed: string };

/**
 * The sweep, at most once every SWEEP_EVERY_MS across every server (a claim
 * in rate_limits), for a job that runs more often. Never throws: a failure
 * is answered (its name and code, never its message: a store's message can
 * hold a URL, which holds an account's id) and the next claim tries again.
 */
export async function sweepUnregisteredPhotoFilesNow(db: Db, options: FolderOptions & { now?: Date; max?: number } = {}): Promise<SweepRun> {
  const claimed = await db.query(
    `INSERT INTO rate_limits AS r (key_hash, count, reset_at) VALUES ($1, 1, now() + ($2::bigint * interval '1 millisecond'))
     ON CONFLICT (key_hash) DO UPDATE SET count = 1, reset_at = EXCLUDED.reset_at WHERE r.reset_at <= now()
     RETURNING 1 AS mine`,
    [SWEEP_KEY, SWEEP_EVERY_MS],
  );
  if (claimed.rows.length === 0) return { ran: false };
  try {
    return { ran: true, ...(await sweepUnregisteredPhotoFiles(db, options)) };
  } catch (e) {
    const name = e instanceof Error ? e.name : typeof e;
    const code = (e as { code?: unknown } | null)?.code;
    const failed = typeof code === "string" || typeof code === "number" ? `${name} (${code})` : name;
    console.error(`[social] the sweep of unregistered photo files failed: ${failed}`);
    return { ran: true, failed };
  }
}
