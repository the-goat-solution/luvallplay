import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { BANNER_COOKIE, bannerShown } from "@/lib/app-offer";
import { currentCutoverStage } from "@/lib/cutover-state";
import { getCurrentPlayer } from "@/lib/player-auth";
import { getProfileBadges } from "@/lib/profile-badges";
import { liveMatchFor } from "@/lib/arena-db";
import { ProfileShell } from "@/components/profile/ProfileShell";
import { smartAppBannerMeta } from "@/lib/store-links";
import { recordSurfaceLater } from "@/lib/surface-seen";
import { CLUB_TIME_ZONE } from "@/lib/constants";
import { clubBrand } from "@/lib/club";
import { clubPageMeta } from "@/context/club-site";

export async function generateMetadata(): Promise<Metadata> {
  return {
    ...clubPageMeta(await clubBrand()).profile,
    robots: { index: false },
    // Smart App Banner: only once NEXT_PUBLIC_APPLE_APP_ID is set (lib/store-links.ts).
    other: smartAppBannerMeta(),
  };
}

// viewport-fit=cover lets the app use the whole screen (notch, Dynamic
// Island, home indicator); every edge pads itself with the safe-area insets.
export const viewport: Viewport = {
  themeColor: "#0e2c3f",
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export const dynamic = "force-dynamic";

export default async function ProfileLayout({ children }: { children: React.ReactNode }) {
  const player = await getCurrentPlayer();
  if (!player) redirect("/login?next=/profile");
  // Where members use their account, once a day (lib/surface-seen.ts; the cutover's 60%). After the page is sent.
  recordSurfaceLater(player.id, "web_profile", CLUB_TIME_ZONE);
  const [badges, liveMatchId, stage, jar] = await Promise.all([getProfileBadges(player.id), liveMatchFor(player.id).catch(() => null), currentCutoverStage(), cookies()]);
  return (
    <ProfileShell
      player={{ firstName: player.firstName, lastName: player.lastName, email: player.email, lang: player.lang, avatarUrl: player.avatarUrl }}
      showInstallGuide={!player.installHintShown && !player.installedAt}
      badges={badges}
      liveMatchId={liveMatchId}
      appBanner={bannerShown(stage, jar.get(BANNER_COOKIE)?.value)}
    >
      {children}
    </ProfileShell>
  );
}
