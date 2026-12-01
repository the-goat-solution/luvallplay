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

/** The tokens the sign-in page's stylesheet (components/profile/profile.module.css) reads, taken from the club's theme. */
export type LoginTheme = {
  vars: Record<"--navy-dark" | "--navy-mid" | "--navy" | "--cream" | "--bronze-light", string>;
  /** The browser bar colour (the page's dark background). */
  themeColor: string;
  logoUrl: string | null;
};

/**
 * A stored theme as the sign-in page's colours (W7 7.6). Three Wolves' own
 * theme maps onto the navy, cream and bronze the page has always used; another
 * club's scheme gives its own. Pure.
 */
export function loginThemeOf(stored: unknown, slug: string): LoginTheme {
  const theme = resolveClubTheme(stored, slug);
  const dark = theme.light["primary-strong"] ?? theme.light.primary;
  return {
    vars: {
      "--navy-dark": dark,
      "--navy-mid": theme.dark.primary,
      "--navy": theme.light.primary,
      "--cream": theme.light.surface,
      "--bronze-light": theme.dark.accent,
    },
    themeColor: dark,
    logoUrl: theme.logoUrl,
  };
}

/** This deployment's club's sign-in look. Never throws, like adminTheme. */
export async function loginTheme(): Promise<LoginTheme> {
  const slug = defaultTenantSlug();
  const stored = await getClubPresentation(slug).catch(() => null);
  return loginThemeOf(stored?.theme, slug);
}
