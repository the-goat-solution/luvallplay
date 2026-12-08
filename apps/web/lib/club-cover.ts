// A club's cover picture (build sheet C3): setting it, removing it and reading its state. The pure rules (what a
// cover must be, the metadata strip, the alt text) are packages/core/src/club-cover.ts.
//
// WHO: only a club owner or admin (a platform admin counts), and only in the admin portal: the route that calls this
// (app/api/admin/club-cover) is an /api/admin route, which the middleware and isAdminApiRequest already limit to full
// club admins with a fresh sign-in. This file checks the role AGAIN against the club it is about, in SQL, so a bug in
// a caller can't let a person set another club's cover: the club is never taken from a request, the caller passes the
// deployment's own club, and the person must hold an owner or admin role in THAT club (or be a platform admin).
// The players' app has no endpoint for this at all: it only reads the cover that rides in the club's theme.
//
// WHAT IS SERVED: the picture is public by design, like the club's logo: a club's look is presentation, and another
// club's members and people in the directory must see it. It is served from the public Blob store under an unguessable
// name, and its address and alt text ride in tenants.theme (coverUrl, coverAlt), which the club config, the club list
// and the directory already send to the app (lib/app-club-look.ts). So the app's reading of a cover needs no
// cross-club path (no SECURITY DEFINER function like 0038's), and nothing here widens what another club can read.
// The one cross-club read of club_covers is for MODERATION (0055: moderation_club_cover, moderation_club_target,
// moderation_take_down), only for filing and deciding a report. Security notes: docs/plans/build-sheet/c7-security-notes.md.
//
// CHECKS, in this order, before anything is written to the public store:
//   role, rate limit, size (before the body is read, in the route, and again here), what the file really is (its
//   first bytes), 3:1 and pixel limits, metadata (EXIF with GPS, XMP, text) removed, SafeSearch. Only a picture the
//   check approves is stored; a rejected one, or one that could not be checked (fail closed), is recorded in
//   club_covers with its verdict and never gets a file or an address. There is no moderation queue for covers: the
//   admin picks another picture.
//
// NOTIFICATIONS (docs/NOTIFICATIONS.md): none, on purpose. A cover change affects other people only visually, in a
// club header they already see; nobody is mentioned, replied to, invited or asked anything, so nobody needs telling.
//
// Takes a small `Pool` (anything that hands out a client with query and release) so the route and the tests share it.
import {
  COVER_EXTENSION,
  COVER_UPLOADS_PER_HOUR,
  checkCover,
  cleanCoverAlt,
  stripMetadata,
  type CoverRefusal,
} from "@luvallplay/core/club-cover";
import type { ModerationResult } from "./photo-moderation";
import type { ObjectStorage } from "./storage";

type Client = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; release: () => void };
export type Pool = { connect: () => Promise<Client> };

export type CoverDeps = {
  /** SafeSearch on the cleaned bytes (lib/photo-moderation.ts moderateBytes). */
  moderate: (bytes: Buffer) => Promise<ModerationResult>;
  /** The public store. */
  storage: ObjectStorage;
  /** One more upload by this person: false once they have made too many in the hour (lib/security.ts rateLimit). */
  allow: (key: string, limit: number, windowMs: number) => Promise<boolean>;
};

export type SetCoverResult =
  | { ok: true; coverUrl: string; alt: string }
  | { ok: false; code: "forbidden" | "rate_limited" | "storage_off" | "rejected" | "not_checked" | "failed" | CoverRefusal };

/** Whether the person is an owner or admin of this club (or a platform admin), and a live account. Checked in SQL, for this club. */
export async function mayEditCover(db: Pick<Client, "query">, clubId: number, playerId: number): Promise<boolean> {
  if (!Number.isSafeInteger(clubId) || clubId < 1 || !Number.isSafeInteger(playerId) || playerId < 1) return false;
  const { rows } = await db.query(
    `SELECT EXISTS (SELECT 1 FROM players p WHERE p.id = $2 AND p.deleted_at IS NULL)
        AND (EXISTS (SELECT 1 FROM club_roles r WHERE r.tenant_id = $1 AND r.player_id = $2 AND r.role IN ('owner', 'admin'))
          OR EXISTS (SELECT 1 FROM platform_admins a WHERE a.player_id = $2)) AS ok`,
    [clubId, playerId],
  );
  return rows[0]?.ok === true;
}

const folder = (clubId: number) => `clubs/${clubId}/cover`;

/**
 * Sets the club's cover from an uploaded picture. `bytes` is the whole file, `size` the size the request declared.
 * Never throws for a bad picture: the refusal comes back as a code.
 */
export async function setClubCover(
  pool: Pool,
  deps: CoverDeps,
  input: { clubId: number; actorId: number; bytes: Uint8Array; size: number; alt: unknown },
): Promise<SetCoverResult> {
  const { clubId, actorId } = input;
  const db = await pool.connect();
  let storedUrl: string | null = null;
  try {
    if (!(await mayEditCover(db, clubId, actorId))) return { ok: false, code: "forbidden" };
    if (!(await deps.allow(`club-cover:${actorId}`, COVER_UPLOADS_PER_HOUR, 60 * 60 * 1000))) return { ok: false, code: "rate_limited" };
    const alt = cleanCoverAlt(input.alt);
    if (!alt) return { ok: false, code: "bad_alt" };
    const first = checkCover(input.bytes, input.size);
    if (!first.ok) return { ok: false, code: first.refusal };
    // GPS and every other piece of metadata out; what is checked, stored and shown is the cleaned file.
    const cleaned = stripMetadata(input.bytes, first.info.type);
    if (!cleaned) return { ok: false, code: "unreadable" };
    const again = checkCover(cleaned, cleaned.length);
    if (!again.ok || again.info.type !== first.info.type) return { ok: false, code: "unreadable" };
    const info = again.info;
    const body = Buffer.from(cleaned);

    // The automatic check, before the picture reaches the public store. A check that can't run is not an approval.
    let verdict: ModerationResult;
    try {
      verdict = await deps.moderate(body);
    } catch {
      verdict = { status: "needs_review", safesearch: null, reason: "error" };
    }
    const status = verdict.status === "approved" ? "approved" : verdict.status === "rejected" ? "rejected" : "needs_review";
    if (status !== "approved") {
      await db.query(
        `INSERT INTO club_covers (tenant_id, uploaded_by, status, alt, width, height, bytes, safesearch, reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
        [clubId, actorId, status, alt, info.width, info.height, body.length, verdict.safesearch ? JSON.stringify(verdict.safesearch) : null, verdict.reason],
      );
      return { ok: false, code: status === "rejected" ? "rejected" : "not_checked" };
    }

    if (!deps.storage.configured()) return { ok: false, code: "storage_off" };
    // The type the bytes say, never the one the browser claimed; a random suffix makes the name unguessable.
    const stored = await deps.storage.put(`${folder(clubId)}/cover.${COVER_EXTENSION[info.type]}`, body, { contentType: info.type });
    storedUrl = stored.url;

    let replaced: string[] = [];
    try {
      await db.query("BEGIN");
      // One writer at a time per club, so two admins saving together can't both become "the" cover.
      await db.query(`SELECT 1 FROM tenants WHERE id = $1 FOR UPDATE`, [clubId]);
      const old = await db.query(
        // The file addresses as they were (an UPDATE's RETURNING would give the new, empty ones).
        `WITH old AS (SELECT id, file_url FROM club_covers WHERE tenant_id = $1 AND status = 'approved' FOR UPDATE),
              gone AS (UPDATE club_covers c SET status = 'removed', file_url = NULL, removed_at = now() FROM old WHERE c.id = old.id RETURNING c.id)
         SELECT old.file_url FROM old`,
        [clubId],
      );
      replaced = old.rows.map((r) => String(r.file_url ?? "")).filter(Boolean);
      await db.query(
        `INSERT INTO club_covers (tenant_id, uploaded_by, status, file_url, alt, width, height, bytes, safesearch, reason)
         VALUES ($1, $2, 'approved', $3, $4, $5, $6, $7, $8::jsonb, $9)`,
        [clubId, actorId, stored.url, alt, info.width, info.height, body.length, verdict.safesearch ? JSON.stringify(verdict.safesearch) : null, verdict.reason],
      );
      const set = await db.query(
        `UPDATE tenants SET theme = COALESCE(theme, '{}'::jsonb) || jsonb_build_object('coverUrl', $2::text, 'coverAlt', $3::text), updated_at = now() WHERE id = $1 RETURNING id`,
        [clubId, stored.url, alt],
      );
      if (set.rows.length !== 1) throw new Error("the club is gone");
      await db.query("COMMIT");
    } catch (err) {
      await db.query("ROLLBACK").catch(() => {});
      await deps.storage.delete([stored.url]).catch(() => {});
      storedUrl = null;
      console.error(`[club-cover] could not save the cover of club ${clubId}: ${(err as { code?: string } | null)?.code ?? (err as Error)?.name ?? "error"}`);
      return { ok: false, code: "failed" };
    }
    // The cover that was replaced: its file goes (never throws: a leftover file is harmless, it is no longer named anywhere).
    if (replaced.length) await deps.storage.delete(replaced).catch(() => {});
    return { ok: true, coverUrl: stored.url, alt };
  } catch (err) {
    if (storedUrl) await deps.storage.delete([storedUrl]).catch(() => {});
    console.error(`[club-cover] an upload for club ${clubId} failed: ${(err as { code?: string } | null)?.code ?? (err as Error)?.name ?? "error"}`);
    return { ok: false, code: "failed" };
  } finally {
    db.release();
  }
}

/** Removes the club's cover (the app then draws the court-line motif). False when the person may not, true otherwise (also when there was none). */
export async function removeClubCover(pool: Pool, deps: Pick<CoverDeps, "storage">, input: { clubId: number; actorId: number }): Promise<{ ok: true } | { ok: false; code: "forbidden" | "failed" }> {
  const { clubId, actorId } = input;
  const db = await pool.connect();
  try {
    if (!(await mayEditCover(db, clubId, actorId))) return { ok: false, code: "forbidden" };
    let removed: string[] = [];
    try {
      await db.query("BEGIN");
      await db.query(`SELECT 1 FROM tenants WHERE id = $1 FOR UPDATE`, [clubId]);
      const old = await db.query(
        // The file addresses as they were (an UPDATE's RETURNING would give the new, empty ones).
        `WITH old AS (SELECT id, file_url FROM club_covers WHERE tenant_id = $1 AND status = 'approved' FOR UPDATE),
              gone AS (UPDATE club_covers c SET status = 'removed', file_url = NULL, removed_at = now() FROM old WHERE c.id = old.id RETURNING c.id)
         SELECT old.file_url FROM old`,
        [clubId],
      );
      removed = old.rows.map((r) => String(r.file_url ?? "")).filter(Boolean);
      await db.query(`UPDATE tenants SET theme = COALESCE(theme, '{}'::jsonb) - 'coverUrl' - 'coverAlt', updated_at = now() WHERE id = $1`, [clubId]);
      await db.query("COMMIT");
    } catch (err) {
      await db.query("ROLLBACK").catch(() => {});
      console.error(`[club-cover] could not remove the cover of club ${clubId}: ${(err as { code?: string } | null)?.code ?? (err as Error)?.name ?? "error"}`);
      return { ok: false, code: "failed" };
    }
    if (removed.length) await deps.storage.delete(removed).catch(() => {});
    return { ok: true };
  } finally {
    db.release();
  }
}

export type CoverState = {
  /** The club's cover now, or null (the app draws the court-line motif). */
  current: { url: string; alt: string; width: number; height: number; since: string } | null;
  /** The latest upload that was NOT accepted, when it is newer than the cover: what the admin should be told. */
  lastRefused: { status: "rejected" | "needs_review"; reason: string; at: string } | null;
};

/** What the admin page shows. A database without migration 0049 answers "no cover" (the page still opens). */
export async function readCoverState(db: Pick<Client, "query">, clubId: number): Promise<CoverState> {
  try {
    const [current, latest] = await Promise.all([
      db.query(`SELECT status, file_url, alt, width, height, reason, created_at FROM club_covers WHERE tenant_id = $1 AND status = 'approved' LIMIT 1`, [clubId]),
      db.query(
        `SELECT status, file_url, alt, width, height, reason, created_at FROM club_covers
         WHERE tenant_id = $1 AND status IN ('rejected', 'needs_review') ORDER BY created_at DESC, id DESC LIMIT 1`,
        [clubId],
      ),
    ]);
    const approved = current.rows[0];
    const refused = latest.rows[0];
    const at = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v));
    return {
      current: approved ? { url: String(approved.file_url), alt: String(approved.alt), width: Number(approved.width), height: Number(approved.height), since: at(approved.created_at) } : null,
      lastRefused:
        refused && (!approved || at(refused.created_at) > at(approved.created_at))
          ? { status: refused.status === "rejected" ? "rejected" : "needs_review", reason: String(refused.reason), at: at(refused.created_at) }
          : null,
    };
  } catch (err) {
    if ((err as { code?: string })?.code === "42P01") return { current: null, lastRefused: null };
    throw err;
  }
}
