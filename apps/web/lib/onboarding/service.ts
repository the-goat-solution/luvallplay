// The platform console's club wizard, wired to the app: the database (as the
// new club where its own rows are written), roles, uploads and the one email.
// Server only. The rules live in packages/core/src/onboarding and the files
// beside this one, which the tests run directly.
import { MODULES } from "@luvallplay/modules";
import { importBrand } from "@luvallplay/ui";
import {
  chosenModules,
  countryOf,
  normaliseRows,
  type Draft,
  type Mapping,
  type DateOrder,
  type Normalised,
  type Sheet,
  type Weekday,
} from "@luvallplay/core/onboarding";
import { sql } from "@/lib/database";
import { runAsClub } from "@/lib/tenant-context";
import { setRoleByEmail, normalizeEmail, type Actor, type Db as RoleDb } from "@/lib/admin-roles";
import { sealStoredPhone } from "@/lib/pii/contact";
import { getResend } from "@/lib/email";
import { escapeHtml } from "@/lib/email-layout";
import { createClub, type CreateResult } from "./create-club.ts";
import { ownClubFile } from "./uploads.ts";
export { clubHost } from "./launch.ts";
import { importPlayers, type ImportResult } from "./import-players.ts";
import type { Db, Onboarding } from "./store.ts";

/** The registry's modules, as the wizard needs them. */
export const WIZARD_MODULES = MODULES.map((m) => ({ id: m.id, core: m.core, requires: m.requires, payments: m.payments, paymentModes: m.paymentModes, availability: m.availability }));

export const platformDb: Db = { query: (text, params) => sql.query(text, params) };

/** The club's own date today (YYYY-MM-DD) in its time zone. */
export function clubToday(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** What tenants.theme stores for the answers: a scheme, or the club's own two colours made readable (packages/ui importBrand). */
export function themeFor(d: Draft): Record<string, unknown> {
  if (d.look.scheme) return { scheme: d.look.scheme };
  const brand = importBrand({ primary: d.look.primary, accent: d.look.accent });
  return brand ? { light: brand.theme.light, dark: brand.theme.dark } : {};
}

/** One pooled connection acting as `slug` (row-level security under enforce), released afterwards. */
export async function withClub<T>(slug: string, fn: (client: Db) => Promise<T>): Promise<T> {
  return runAsClub(slug, async () => {
    const client = await sql.connect();
    try {
      return await fn(client as unknown as Db);
    } finally {
      client.release();
    }
  });
}

/** Makes the email the club's owner: an existing role or pending invite is left as it is. */
export async function inviteOwner(actor: Actor, slug: string, rawEmail: string): Promise<"invited" | "granted" | "already"> {
  const email = normalizeEmail(rawEmail);
  return runAsClub(slug, async () => {
    const db: RoleDb = { query: (text, params) => sql.query(text, params) };
    const { rows } = await db.query(
      `SELECT EXISTS (SELECT 1 FROM club_roles r JOIN players p ON p.id = r.player_id JOIN tenants t ON t.id = r.tenant_id WHERE t.slug = $1 AND p.email = $2 AND r.role = 'owner')
           OR EXISTS (SELECT 1 FROM admin_invites i JOIN tenants t ON t.id = i.tenant_id WHERE t.slug = $1 AND i.email = $2 AND i.role = 'owner' AND i.accepted_at IS NULL AND i.revoked_at IS NULL) AS has`,
      [slug, email],
    );
    if (rows[0]?.has === true) return "already";
    const result = await setRoleByEmail(db, actor, { email, role: "owner" });
    return result.kind === "invited" ? "invited" : "granted";
  });
}

export async function createClubFor(actor: Actor, o: Onboarding): Promise<CreateResult> {
  // The theme names only this draft's own files in our store (lib/onboarding/uploads.ts).
  const look = o.draft.look;
  const pinned: Onboarding = {
    ...o,
    draft: { ...o.draft, look: { ...look, logoUrl: ownClubFile(look.logoUrl, o.id) ? look.logoUrl : null, font: look.font && ownClubFile(look.font.src, o.id) ? look.font : null } },
  };
  return createClub(
    { db: platformDb, withClub, modules: WIZARD_MODULES, today: (tz) => clubToday(tz), inviteOwner: (slug, email) => inviteOwner(actor, slug, email) },
    pinned,
    themeFor(pinned.draft),
  );
}

/** The import's rules for this club, from its answers. */
export function normaliseFor(d: Draft, sheet: Sheet, mapping: Mapping, dateOrder: DateOrder): Normalised {
  const country = countryOf(d.club.country);
  const days = [...new Set(d.setup.playDays.map((p) => p.day))] as Weekday[];
  return normaliseRows(sheet.rows, mapping, {
    hints: { dateOrder },
    callingCode: country?.callingCode ?? "64",
    membershipDays: days,
    cycleDays: { monthly: 28, quarterly: 84 },
    memberships: chosenModules(d, WIZARD_MODULES).has("memberships"),
    firstLine: sheet.firstLine,
  });
}

/** The rows into the club, as the club; then each new account's phone number sealed (best effort, as sign-up does). */
export async function importInto(slug: string, tenantId: number, timezone: string, n: Normalised): Promise<ImportResult> {
  const result = await withClub(slug, (c) => importPlayers(c, tenantId, n.rows, clubToday(timezone)));
  for (const id of result.newWithPhone) {
    try {
      await sealStoredPhone(platformDb, id);
    } catch {
      // Only the id is logged, never the number (lib/pii/contact.ts). The backfill seals it later.
      console.error(`[onboarding] the phone number of imported account ${id} could not be sealed; the backfill will seal it.`);
    }
  }
  return result;
}

/** A created club as the launch screen shows it: its members, and whether every part of it exists. Read as the club. */
export async function createdClubState(slug: string, tenantId: number): Promise<{ members: number; complete: boolean }> {
  return withClub(slug, async (c) => {
    const { rows } = await c.query(
      `SELECT (SELECT count(*) FROM club_members WHERE tenant_id = $1)::int AS members,
              (SELECT count(*) FROM tenant_modules WHERE tenant_id = $1)::int AS modules`,
      [tenantId],
    );
    return { members: Number(rows[0]?.members ?? 0), complete: Number(rows[0]?.modules ?? 0) >= WIZARD_MODULES.length };
  });
}

/** A plain email to someone who applied to start a club (no club's branding: the club may not exist). Used when an application is declined. */
export async function sendApplicantEmail(input: { to: string; lang: "en" | "vi"; subject: string; body: string }): Promise<void> {
  const from = process.env.EMAIL_FROM;
  if (!from) throw new Error("EMAIL_FROM is not configured");
  const html = `<!doctype html><html lang="${input.lang}"><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#1b1f1d;max-width:560px;margin:0 auto;padding:24px">
<p style="white-space:pre-line">${escapeHtml(input.body)}</p></body></html>`;
  await getResend().emails.send({ from, to: input.to, subject: input.subject, html, text: input.body });
}

/** The one email the wizard sends, only when the admin presses the button: the owner's sign-in link. (Also the approval email of an application: the applicant is the owner.) */
export async function sendOwnerLink(input: { to: string; host: string; lang: "en" | "vi"; subject: string; body: string; button: string }): Promise<void> {
  const from = process.env.EMAIL_FROM;
  if (!from) throw new Error("EMAIL_FROM is not configured");
  const link = `https://${input.host}/login?next=%2Fadmin`;
  const html = `<!doctype html><html lang="${input.lang}"><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#1b1f1d;max-width:560px;margin:0 auto;padding:24px">
<p>${escapeHtml(input.body)}</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#0e6b4f;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none">${escapeHtml(input.button)}</a></p>
<p style="color:#555;font-size:14px">${escapeHtml(link)}</p></body></html>`;
  await getResend().emails.send({ from, to: input.to, subject: input.subject, html, text: `${input.body}\n\n${input.button}: ${link}` });
}

/** The sign-in code of the public "Start your club" pages: a plain email, no club's branding (the applicant has no club yet). */
export async function sendStartCodeEmail(input: { to: string; lang: "en" | "vi"; subject: string; body: string; code: string }): Promise<void> {
  const from = process.env.EMAIL_FROM;
  if (!from) throw new Error("EMAIL_FROM is not configured");
  const html = `<!doctype html><html lang="${input.lang}"><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#1b1f1d;max-width:560px;margin:0 auto;padding:24px">
<p style="font-size:34px;font-weight:700;letter-spacing:10px;font-family:'Courier New',monospace;margin:8px 0 20px">${escapeHtml(input.code)}</p>
<p>${escapeHtml(input.body)}</p></body></html>`;
  await getResend().emails.send({ from, to: input.to, subject: input.subject, html, text: input.body });
}
