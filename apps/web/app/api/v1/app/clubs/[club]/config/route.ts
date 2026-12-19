import { currencyExponent } from "@luvallplay/core/money";
import { apiBaseForRegion, appRoute, requestOrigin } from "@/lib/app-api";
import { appClubTheme } from "@/lib/app-club-look";
import { enabledModules } from "@/lib/club-modules";
import { sql } from "@/lib/database";
import { getSiteUrl } from "@/lib/email-layout";
import { getClubPresentation } from "@/lib/repos/clubs";
import { verifiedClubApiBases } from "@/lib/club-api-host";

// What the app needs to dress itself as this club and to know what the club
// has switched on. Public, so an invite link can apply the club's look
// before sign-in; nothing in it is private.
const route = appRoute("clubs.config", async ({ club, request }) => {
  const stored = await getClubPresentation(club.slug).catch((err) => {
    console.error("[app-api] could not read the club's theme:", err);
    return null;
  });
  const modules = [...(await enabledModules(sql))].sort();
  const mode = stored?.paymentMode;
  // The club's own API host when it is verified to be served here (MULTI_CLUB; lib/club-api-host.ts), else the region's.
  const own = (await verifiedClubApiBases(sql, [club.slug]).catch(() => new Map<string, string>())).get(club.slug);
  return {
    club: {
      slug: club.slug,
      name: club.name,
      country: club.country,
      region: club.region,
      timezone: club.timezone,
      currency: club.currency,
      currencyExponent: currencyExponent(club.currency),
      languages: club.languages,
      paymentMode: mode === "offline" || mode === "online" ? mode : ("free" as const),
      sports: stored?.sports ?? [],
      webUrl: getSiteUrl(),
      stripeKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || null,
    },
    apiBase: own ?? apiBaseForRegion(club.region, request) ?? `${new URL(request.url).origin}/api/v1/app`,
    modules,
    theme: appClubTheme(stored?.theme, club.slug, requestOrigin(request)),
    terms: club.terms,
    settings: {
      playDays: { bookingWindowDays: club.playDays.bookingWindowDays, bookingCutoffHour: club.playDays.bookingCutoffHour },
      memberships: { days: club.memberships.days },
      donations: club.donations,
    },
  };
});

export const GET = route.handle;
export const OPTIONS = route.preflight;
