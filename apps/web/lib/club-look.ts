// A club's look and its place in the app's club finder, set by the club's own owner or admin (Admin → Look & listing).
//
// Until now both could only be set while a club was being made (the new-club wizard's Look step, read only once the club
// exists) or by editing the database. They are two parts of tenants.theme, the club's presentation record:
//   - the colours: `scheme` (one of the 12 ready-made schemes), or `light` / `dark` token maps made from the club's own
//     two colours (packages/ui importBrand), exactly as the wizard stores them (lib/onboarding/service.ts themeFor);
//   - the listing: `directory.listed`, `directory.city` (lib/app-club-directory.ts reads them; the club's address and
//     position, `directory.address/latitude/longitude`, are set from the club's page in the app: lib/app-club-place.ts).
//
// WHO: a club owner or admin (a platform admin counts), checked here in SQL for the club this deployment serves
// (mayEditCover is that same check: role in THIS club, a live account). The page's server action has already checked the
// 12-hour sign-in; the club is never taken from a request.
//
// HOW IT IS WRITTEN: one UPDATE that merges into the stored theme, so the logo, cover, fonts and the rest of the
// directory entry are never touched, and a cover saved at the same moment (lib/club-cover.ts merges the same way) isn't lost.
//
// PRIVACY: a private (invite only) club, or one that is not active, is never listed (lib/app-club-directory.ts); asking
// to list one is refused here rather than saved and ignored. Turning the listing off is always allowed.
//
// NOTIFICATIONS (docs/NOTIFICATIONS.md): none, on purpose. A change of colours or of the public listing concerns nobody
// in particular: nobody is mentioned, replied to, invited or asked anything.
import { COLOR_SCHEMES, importBrand } from "@luvallplay/ui";
import { mayEditCover } from "./club-cover";

type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

/** The scheme a club shows when its theme names none (packages/ui DEFAULT_SCHEME). */
const DEFAULT_SCHEME_ID = "court-green";
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
/** The longest city the directory keeps (lib/app-club-directory.ts reads 100 characters). */
export const LISTING_CITY_MAX = 100;

export type LookChoice = { kind: "scheme"; scheme: string } | { kind: "own"; primary: string; accent: string };
export type LookResult = { ok: true } | { ok: false; code: "forbidden" | "not_found" | "bad_scheme" | "bad_colours" };
export type ListingResult = { ok: true } | { ok: false; code: "forbidden" | "not_found" | "bad_city" | "not_listable" };

/** What the theme stores for a choice: the keys to set. The keys the other choice would have left are removed by the UPDATE. Null when it can't be made. */
export function lookPatch(choice: LookChoice): Record<string, unknown> | null {
  if (choice.kind === "scheme") return COLOR_SCHEMES.some((s) => s.id === choice.scheme) ? { scheme: choice.scheme } : null;
  if (!COLOR_RE.test(choice.primary) || !COLOR_RE.test(choice.accent)) return null;
  const brand = importBrand({ primary: choice.primary, accent: choice.accent });
  return brand ? { light: brand.theme.light, dark: brand.theme.dark } : null;
}

/** The directory entry's keys to set: whether the club is listed, and its city (kept when the listing is switched off). */
export function listingPatch(input: { listed: boolean; city: string }): Record<string, unknown> | null {
  const city = input.city.replace(/\s+/g, " ").trim();
  if (input.listed && (city.length < 1 || city.length > LISTING_CITY_MAX)) return null;
  if (city.length > LISTING_CITY_MAX) return null;
  return input.listed ? { listed: true, city } : city ? { listed: false, city } : { listed: false };
}

export type LookState = {
  clubId: number;
  slug: string;
  name: string;
  /** The ready-made scheme in use, or "own" when the club's own two colours are. */
  scheme: string;
  /** The club's own colours, for the picker's colour inputs (the scheme's, when the club uses a scheme). */
  primary: string;
  accent: string;
  logoUrl: string | null;
  listed: boolean;
  city: string;
  /** Whether the club's hall has an address and position (set from its page in the app). */
  hasPlace: boolean;
  status: string;
  private: boolean;
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The club's stored look and listing, as the page shows them. Null when there is no such club. */
export async function readLookState(db: Db, slug: string): Promise<LookState | null> {
  const { rows } = await db.query(
    `SELECT id, slug, name, status, theme, COALESCE(to_jsonb(tenants) ->> 'privacy', 'public') AS privacy FROM tenants WHERE slug = $1`,
    [slug],
  );
  const r = rows[0];
  if (!r) return null;
  const theme = isObj(r.theme) ? r.theme : {};
  const dir = isObj(theme.directory) ? theme.directory : {};
  const own = isObj(theme.light) || isObj(theme.dark);
  const known = typeof theme.scheme === "string" && COLOR_SCHEMES.some((s) => s.id === theme.scheme) ? theme.scheme : DEFAULT_SCHEME_ID;
  const base = COLOR_SCHEMES.find((s) => s.id === known) ?? COLOR_SCHEMES[0];
  const light = isObj(theme.light) ? theme.light : {};
  const hex = (v: unknown, fallback: string) => (typeof v === "string" && COLOR_RE.test(v) ? v : fallback);
  const logo = typeof theme.logoUrl === "string" && /^https:\/\/[^\s"'<>]+$/.test(theme.logoUrl) ? theme.logoUrl : null;
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  return {
    clubId: Number(r.id),
    slug: String(r.slug),
    name: String(r.name),
    scheme: own ? "own" : known,
    primary: own ? hex(light.primary, base.light.primary) : base.light.primary,
    accent: own ? hex(light.accent, base.light.accent) : base.light.accent,
    logoUrl: logo,
    listed: dir.listed === true,
    city: typeof dir.city === "string" ? dir.city : "",
    hasPlace: typeof dir.address === "string" && dir.address.trim() !== "" && num(dir.latitude) && num(dir.longitude),
    status: String(r.status),
    private: r.privacy === "private",
  };
}

/** Sets the club's colours. The role is checked here, for this club, whatever the caller did. */
export async function setClubLook(db: Db, input: { clubId: number; actorId: number; choice: LookChoice }): Promise<LookResult> {
  if (!(await mayEditCover(db, input.clubId, input.actorId))) return { ok: false, code: "forbidden" };
  const patch = lookPatch(input.choice);
  if (!patch) return { ok: false, code: input.choice.kind === "scheme" ? "bad_scheme" : "bad_colours" };
  const done = await db.query(
    `UPDATE tenants SET theme = (COALESCE(theme, '{}'::jsonb) - 'scheme' - 'light' - 'dark') || $2::jsonb, updated_at = now() WHERE id = $1 RETURNING id`,
    [input.clubId, JSON.stringify(patch)],
  );
  return done.rows[0] ? { ok: true } : { ok: false, code: "not_found" };
}

/** Lists the club in the app's club finder, or takes it out. Listing a private or inactive club is refused. */
export async function setClubListing(db: Db, input: { clubId: number; actorId: number; listed: boolean; city: string }): Promise<ListingResult> {
  if (!(await mayEditCover(db, input.clubId, input.actorId))) return { ok: false, code: "forbidden" };
  const patch = listingPatch({ listed: input.listed, city: input.city });
  if (!patch) return { ok: false, code: "bad_city" };
  // Only when listing: the club's status and privacy, read in the same statement that writes (no gap to change them in).
  const guard = input.listed ? `AND status = 'active' AND COALESCE(to_jsonb(tenants) ->> 'privacy', 'public') <> 'private'` : "";
  const done = await db.query(
    `UPDATE tenants SET theme = jsonb_set(COALESCE(theme, '{}'::jsonb), '{directory}', COALESCE(theme -> 'directory', '{}'::jsonb) || $2::jsonb), updated_at = now()
     WHERE id = $1 ${guard} RETURNING id`,
    [input.clubId, JSON.stringify(patch)],
  );
  if (done.rows[0]) return { ok: true };
  return { ok: false, code: input.listed ? "not_listable" : "not_found" };
}
