// The club's look for the admin (Track A step A3, build plan §6.2.4 layer 4;
// decision AM). The owner's choice of 30 Nov: the club's colours and logo
// on the admin's own clean layout. Sidebar, buttons, links, focus rings and
// badges take the club's primary and accent; surfaces stay white and grey,
// text stays in the system font, and it is light only for now.
//
// The colours are the club's semantic tokens (packages/ui), resolved from
// its stored theme exactly as the players' app gets them, and set as CSS
// custom properties on the admin frame. Admin styles read them with today's
// navy as the fallback: var(--primary, #1a2a4a).
import { resolveClubTheme } from "@luvallplay/ui";
import { getClubPresentation } from "./repos/clubs";
import { defaultTenantSlug } from "./tenant-members";

/** The tokens the admin uses, as CSS custom properties. */
export const ADMIN_THEME_TOKENS = ["primary", "on-primary", "accent", "on-accent", "focus"] as const;

export type AdminTheme = {
  /** `--primary` and friends, for the admin frame's style attribute. */
  vars: Record<`--${(typeof ADMIN_THEME_TOKENS)[number]}`, string>;
  /** The club's logo (a path on this site or an https address), or null for its name alone. */
  logoUrl: string | null;
};

/** A stored theme (tenants.theme) as the admin's colours and logo. Pure. */
export function adminThemeOf(stored: unknown, slug: string): AdminTheme {
  const theme = resolveClubTheme(stored, slug);
  const vars = Object.fromEntries(ADMIN_THEME_TOKENS.map((t) => [`--${t}`, theme.light[t]])) as AdminTheme["vars"];
  return { vars, logoUrl: theme.logoUrl };
}

/** This deployment's club's admin look. Never throws: on any error, the club's tokens without its stored theme. */
export async function adminTheme(): Promise<AdminTheme> {
  const slug = defaultTenantSlug();
  const stored = await getClubPresentation(slug).catch((err) => {
    console.error("[admin] could not read the club's theme:", err);
    return null;
  });
  return adminThemeOf(stored?.theme, slug);
}
