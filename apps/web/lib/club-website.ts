// Another club's website, from this deployment (MULTI_CLUB, Phase 3 step 11,
// owner's decision 1). Server only.
//
// The pages under app/ are the deployment's own club's website: they are
// built from its Sanity content (hero, about, photos, reviews), its static
// files and its process-wide integrations, so they can't be shown under
// another club's name; doing so would put the deployment's club's photos,
// reviews and wording on another club's host. A club served here instead
// gets its page from the club website templates (@luvallplay/site-templates):
// the templates render a whole document from the club's OWN rows only
// (tenants: name, look, inbox, place; tenant_modules; its play days), read
// as that club (runAsClub: row-level security), with the links into the app.
//
// The club comes only from the request's host, looked up server side by the
// same routing as every request (lib/tenant-routing.ts routeHost): it must
// be another club of this region, active, with its Website module on. Nothing
// a visitor sends names a club. Anything else answers null (the route says
// 404). With MULTI_CLUB off: always null.
//
// What is not here yet (design note, "Known limits"): the club's own content
// (about, photos, reviews, FAQ: the Website editor and its table are Phase 6
// W2), its prices, and every other page of the deployment's website.
import { resolveClubTheme } from "@luvallplay/ui";
import { emptySiteContent, renderDocument, renderSite, type SiteData, type SiteLang } from "@luvallplay/site-templates";
import { PUBLIC_APP_ORIGIN, clubForPath } from "./app-api.ts";
import { playerAppUrl } from "./app-cutover.ts";
import { enabledModules } from "./club-modules.ts";
import { sql } from "./database.ts";
import { getClubPresentation } from "./repos/clubs.ts";
import { runAsClub } from "./tenant-context.ts";
import { routeHost } from "./tenant-routing.ts";
import { multiClubActive } from "./tenant-settings.ts";

export { CLUB_WEBSITE_PATH } from "./club-website-path.ts";

/** How many coming play days the page lists. */
const PLAY_DAYS_SHOWN = 4;

/** The page's language: ?lang=en|vi when the club has it, else the club's first language the templates speak, else English. */
export function siteLangFor(asked: string | null, clubLanguages: readonly string[]): SiteLang {
  const spoken = clubLanguages.filter((l): l is SiteLang => l === "en" || l === "vi");
  if ((asked === "en" || asked === "vi") && (spoken.includes(asked) || asked === "en")) return asked;
  return spoken[0] ?? "en";
}

type PlayDayRow = { date: string; starts: string | null };

/** The page's language written the club's country's way (en + NZ → en-NZ); the language alone when Intl can't read it. */
function localeFor(lang: SiteLang, country: string): string {
  try {
    return Intl.getCanonicalLocales(`${lang}-${country}`)[0];
  } catch {
    return lang;
  }
}

/** "Fri 4 Dec" and "7:00 pm" for a play day, in the club's time zone and the page's language, the club's country's way. */
export function playDayWords(row: PlayDayRow, lang: SiteLang, timeZone: string, country: string): { label: string; time: string } {
  const locale = localeFor(lang, country);
  const day = new Date(`${row.date}T12:00:00Z`);
  const label = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(day);
  let time = "";
  if (row.starts) {
    const at = new Date(row.starts);
    if (!Number.isNaN(at.getTime())) time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone }).format(at);
  }
  return { label, time };
}

const cache = new Map<string, { at: number; html: string }>();
const TTL_MS = 60_000;

/** For tests. */
export function forgetClubWebsites(): void {
  cache.clear();
}

/**
 * The HTML of the home page of the club whose host this is, when it is
 * another active club of this region with its website on and MULTI_CLUB is
 * active; null otherwise. Kept a minute per club and language.
 */
export async function otherClubWebsite(host: string | null, askedLang: string | null, now = Date.now()): Promise<string | null> {
  if (!multiClubActive()) return null;
  const verdict = await routeHost(sql, host);
  if (!verdict.serve || !verdict.otherClub || verdict.apiHost || verdict.decision.action !== "serve") return null;
  const slug = verdict.decision.tenant;
  // Active clubs of this region only: a club being set up has no public website yet (null player: the public).
  const config = await clubForPath(slug, null, now);
  if (!config || config.slug !== slug) return null;
  const lang = siteLangFor(askedLang, config.languages);
  const key = `${slug}|${lang}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < TTL_MS) return hit.html;

  const html = await runAsClub(slug, async () => {
    const modules = await enabledModules(sql);
    if (!modules.has("website")) return null;
    const stored = await getClubPresentation(slug);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: config.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
    const days = modules.has("play-days")
      ? ((
          await sql.query(
            `SELECT date::text AS date, event_start_time AS starts FROM sessions
             WHERE tenant_id = (SELECT id FROM tenants WHERE slug = $1) AND date >= $2::date
             ORDER BY date LIMIT $3`,
            [slug, today, PLAY_DAYS_SHOWN],
          )
        ).rows as { date: string; starts: Date | string | null }[])
      : [];
    const theme = resolveClubTheme(stored?.theme ?? config.theme, slug);
    const app = playerAppUrl() ?? PUBLIC_APP_ORIGIN;
    const clubInApp = `${app}/c/${encodeURIComponent(slug)}`;
    const both = config.languages.includes("en") && config.languages.includes("vi");
    const mode = stored?.paymentMode;
    const data: SiteData = {
      club: { name: config.name, logoUrl: theme.logoUrl },
      lang,
      theme,
      charging: mode === "offline" || mode === "online" ? mode : "free",
      prices: [],
      playDays: days.map((d) => ({ ...playDayWords({ date: d.date, starts: d.starts instanceof Date ? d.starts.toISOString() : d.starts }, lang, config.timezone, config.country), spotsLeft: null })),
      modules: { memberships: modules.has("memberships"), casualPlay: modules.has("casual-play"), gallery: false },
      links: { join: clubInApp, book: clubInApp, app, ...(both ? { languages: { en: "/?lang=en", vi: "/?lang=vi" } } : {}) },
    };
    const content = emptySiteContent();
    if (config.place) content.schedule.address = { en: config.place };
    if (config.contactEmail) content.contact.email = config.contactEmail;
    return renderDocument(renderSite(content, data));
  });
  if (html === null) return null;
  if (cache.size >= 1000) cache.clear();
  cache.set(key, { at: now, html });
  return html;
}
