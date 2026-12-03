import { NextResponse } from "next/server";
import { COVER_MAX_BYTES } from "@luvallplay/core/club-cover";
import { adminContextFromCookies, readCookie } from "@/lib/admin-access";
import { auditedRoute } from "@/lib/admin-audit";
import { removeClubCover, setClubCover, type CoverDeps, type SetCoverResult } from "@/lib/club-cover";
import { sql } from "@/lib/database";
import { moderateBytes } from "@/lib/photo-moderation";
import { getClientIp, isAdminRequest, rateLimit } from "@/lib/security";
import { publicStorage } from "@/lib/storage";
import { tenantSlugSetting } from "@/lib/tenant-settings";

export const runtime = "nodejs";

// The club's cover picture (build sheet C3). Admin portal only: a club owner or admin (a platform admin counts),
// signed in within 12 hours (isAdminRequest, the same check every /api/admin route makes, and the middleware makes
// it first). The players' app has no route for this; it only shows the cover in the club's theme.
//
// POST   multipart form: `file` (JPEG, PNG or WebP, the 3:1 crop the admin page makes) and `alt` (the picture in words).
// DELETE removes the cover (the app then draws the court-line motif).
//
// The club is never read from the request: it is the club this deployment serves, and lib/club-cover.ts checks the
// person's role in that club again. Every call leaves an audit row (auditedRoute).
//
// No notice goes to anyone (docs/NOTIFICATIONS.md): a cover change affects other people only visually.

/** Room for the form's other field and the multipart framing around the file. */
const FORM_OVERHEAD = 16 * 1024;

const STATUS: Record<string, number> = {
  forbidden: 403,
  rate_limited: 429,
  too_big: 413,
  bad_type: 415,
  unreadable: 422,
  animated: 422,
  bad_size: 422,
  bad_shape: 422,
  bad_alt: 422,
  rejected: 422,
  not_checked: 422,
  storage_off: 503,
  failed: 500,
};

const deps = (): CoverDeps => ({
  moderate: moderateBytes,
  storage: publicStorage(),
  allow: async (key, limit, windowMs) => (await rateLimit(key, limit, windowMs, undefined, { failClosed: true })) === true,
});

/** A browser says where a request came from: another site's page can't make an admin's browser change the cover. */
function fromOurOwnPage(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

async function clubId(): Promise<number | null> {
  const { rows } = await sql.query(`SELECT id FROM tenants WHERE slug = $1`, [tenantSlugSetting()]);
  const id = Number(rows[0]?.id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** The signed-in admin's account id, or null. The role itself is checked again in SQL by lib/club-cover.ts. */
async function actor(request: Request): Promise<number | null> {
  const ctx = await adminContextFromCookies((n) => readCookie(request, n)).catch(() => null);
  return ctx?.player.id ?? null;
}

const refusal = (code: Exclude<SetCoverResult, { ok: true }>["code"]) => NextResponse.json({ error: code }, { status: STATUS[code] ?? 400, headers: { "Cache-Control": "no-store" } });

export const POST = auditedRoute("club.cover_set", async function POST(request: Request) {
  if (!fromOurOwnPage(request)) return refusal("forbidden");
  if (!(await isAdminRequest(request))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!process.env.POSTGRES_URL) return NextResponse.json({ error: "Database is not configured" }, { status: 503 });
  const actorId = await actor(request);
  if (!actorId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Refuse a big body BEFORE it is read: the declared length must be there and small. (Without it, or too big, the
  // body is never buffered.)
  const declared = Number(request.headers.get("content-length"));
  if (!Number.isFinite(declared) || declared <= 0) return NextResponse.json({ error: "length_required" }, { status: 411 });
  if (declared > COVER_MAX_BYTES + FORM_OVERHEAD) return refusal("too_big");
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) return refusal("bad_type");

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return refusal("unreadable");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return refusal("unreadable");
  // The size is checked before the bytes are copied out, then again on the bytes themselves.
  if (file.size <= 0 || file.size > COVER_MAX_BYTES) return refusal("too_big");
  const id = await clubId();
  if (!id) return NextResponse.json({ error: "Club not found" }, { status: 404 });

  const result = await setClubCover(sql, deps(), { clubId: id, actorId, bytes: new Uint8Array(await file.arrayBuffer()), size: file.size, alt: form.get("alt") });
  if (!result.ok) return refusal(result.code);
  return NextResponse.json({ ok: true, coverUrl: result.coverUrl, alt: result.alt }, { headers: { "Cache-Control": "no-store" } });
});

export const DELETE = auditedRoute("club.cover_removed", async function DELETE(request: Request) {
  if (!fromOurOwnPage(request)) return refusal("forbidden");
  if (!(await isAdminRequest(request))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!process.env.POSTGRES_URL) return NextResponse.json({ error: "Database is not configured" }, { status: 503 });
  const actorId = await actor(request);
  if (!actorId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Removing is cheap, but it is still a write by a person: a gentle limit keeps a stuck script from hammering it.
  if (!(await deps().allow(`club-cover-remove:${actorId}:${getClientIp(request)}`, 30, 60 * 60 * 1000))) return refusal("rate_limited");
  const id = await clubId();
  if (!id) return NextResponse.json({ error: "Club not found" }, { status: 404 });
  const result = await removeClubCover(sql, { storage: publicStorage() }, { clubId: id, actorId });
  if (!result.ok) return refusal(result.code);
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
});
