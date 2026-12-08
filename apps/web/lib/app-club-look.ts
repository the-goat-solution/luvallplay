// A club's look as the players' app takes it: its colours, logo and fonts. Sent with the club's config, and with every
// club the app lists (the person's own, and the directory), so a club wears its look even where this deployment doesn't
// serve it. Presentation only: nothing in it is private.
import { resolveClubTheme, type ResolvedClubTheme } from "@luvallplay/ui";

/**
 * `origin` is the address the app reached us by (lib/app-api.ts requestOrigin). A logo or font stored as a path is a
 * file of this deployment, given at that address: it answers there with no redirect and lets the app read it. The
 * site's public address may not (an apex that redirects to www, a protected preview address), and a font fetched that
 * way is refused.
 */
export function appClubTheme(stored: unknown, slug: string, origin: string): ResolvedClubTheme {
  const theme = resolveClubTheme(stored, slug);
  const onHost = (path: string) => (path.startsWith("/") && !path.startsWith("//") ? `${origin}${path}` : path);
  return {
    ...theme,
    logoUrl: theme.logoUrl && onHost(theme.logoUrl),
    fonts: theme.fonts.map((f) => ({ ...f, src: onHost(f.src) })),
  };
}
