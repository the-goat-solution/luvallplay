// The launch screen's command-line script: the club's own Vercel project,
// its settings and its domain (design §2, Ruling R5). Pure text; no command
// is run by the app.
import { countryOf, type Draft } from "@luvallplay/core/onboarding";

/** A value for a POSIX shell: in single quotes, any single quote in it closed, escaped and reopened. */
export function shellQuote(v: string): string {
  return `'${v.replace(/'/g, `'\\''`)}'`;
}

/** The club's address (its subdomain of the platform's first domain). */
export function clubHost(slug: string, env: Record<string, string | undefined> = process.env): string {
  const domain = (env.PLATFORM_DOMAINS ?? "").split(",").map((s) => s.trim().toLowerCase()).find(Boolean) ?? "luvallplay.com";
  return `${slug}.${domain}`;
}

/**
 * Every value is quoted: the slug is checked when it is saved, but the script
 * never relies on that.
 */
export function vercelScript(d: Draft, env: Record<string, string | undefined> = process.env): string {
  const slug = d.club.slug || "your-club";
  const host = clubHost(slug, env);
  const project = `luvallplay-club-${slug}`;
  const q = shellQuote;
  const setting = (k: string, v: string) => `printf '%s' ${q(v)} | vercel env add ${k} production`;
  return [
    "cd apps/web",
    `vercel project add ${q(project)}`,
    `vercel link --yes --project ${q(project)}`,
    setting("TENANT_SLUG", slug),
    setting("CLUB_SETTINGS_SOURCE", "database"),
    setting("TENANT_SCOPE", "enforce"),
    setting("NEXT_PUBLIC_SITE_URL", `https://${host}`),
    setting("REGION", countryOf(d.club.country)?.region ?? "syd"),
    setting("DEPLOYMENT_HOSTS", host),
    "# APP_DATABASE_URL, POSTGRES_URL and the other production settings: copy them from the main project",
    `vercel domains add ${q(host)} ${q(project)}`,
    "vercel deploy --prod",
  ].join("\n");
}
