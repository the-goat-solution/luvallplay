// Entering a club other than the deployment's own (MULTI_CLUB, Phase 3 step
// 11). Server only.
//
// Row-level security already holds every statement of the work to the club
// it runs as (runAsClub). What it can't hold are the few values the process
// keeps once for its club: the brand (name, inbox, bank account, email
// colours: lib/club-brand.ts), the club's names for things (lib/club-terms.ts)
// and the site's address in links (lib/email-layout.ts getSiteUrl). This
// reads them for the club the work runs as and keeps them per club, so an
// email, a push or an answer made for club B says B's name and links to B's
// site, never the deployment's club's.
//
// A no-op unless the work runs as another club with MULTI_CLUB active
// (otherClubInContext): the deployment's own club is exactly as before.
import { brandOf, applyClubBrand } from "./club-brand.ts";
import { getClubConfig, type ClubConfig } from "./club-config.ts";
import { rememberClubSite } from "./club-site-url.ts";
import { applyClubTerms, applyOtherClubWords } from "./club-terms.ts";
import { clubWordsOf } from "../context/club-site.ts";
import { otherClubInContext } from "./tenant-settings.ts";

type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

const TTL_MS = 60_000;
const entered = new Map<string, number>();

/** For tests. */
export function forgetEnteredClubs(): void {
  entered.clear();
}

/**
 * Reads and keeps the brand, names and address of the club the work runs as
 * (when it isn't the deployment's own). `config`: the club's settings when
 * the caller already has them. At most once a minute per club per process.
 * Throws when the club's settings can't be read: nothing is sent for a club
 * whose name isn't known.
 */
export async function enterOtherClub(db: Db, config?: ClubConfig, now = Date.now()): Promise<void> {
  const slug = otherClubInContext();
  if (!slug) return;
  const at = entered.get(slug);
  if (at !== undefined && now - at < TTL_MS) return;
  const settings = config && config.slug === slug ? config : await getClubConfig(db, now);
  const brand = brandOf(settings);
  applyClubBrand(brand);
  applyClubTerms(settings.terms);
  applyOtherClubWords(clubWordsOf({ ...brand, currency: settings.currency }));
  const { rows } = await db.query(`SELECT custom_domain FROM tenants WHERE slug = $1`, [slug]);
  rememberClubSite(slug, (rows[0]?.custom_domain as string | null | undefined) ?? null);
  if (entered.size >= 1000) entered.clear();
  entered.set(slug, now);
}
