import { Navigation } from "@/components/Navigation";
import { Hero } from "@/components/Hero";
import { About } from "@/components/About";
import { Schedule } from "@/components/Schedule";
import { Gallery } from "@/components/Gallery";
import { AppFeatures } from "@/components/AppFeatures";
import { GetTheApp } from "@/components/GetTheApp";
import { storeLinks } from "@/lib/store-links";
import { Membership } from "@/components/Membership";
import { Reviews } from "@/components/Reviews";
import { Donate } from "@/components/Donate";
import { Footer } from "@/components/Footer";
import { ClientShell } from "@/components/ClientShell";
import { SignupPauseProvider } from "@/context/SignupPauseContext";
import { getPausedDays } from "@/lib/day-requests";
import {
  fetchSiteSettings,
  fetchHero,
  fetchAbout,
  fetchGallery,
  fetchScheduleSettings,
} from "@/lib/sanity-queries";
import { getMaxCasualSpots, getPricingPlans } from "@/lib/business-config";
import { buildGalleryPool } from "@/lib/gallery-pool";
import { clubBrand } from "@/lib/club";
import { clubPhotos } from "@/context/club-site";
import { LeaderboardTeaser } from "@/components/leaderboard/LeaderboardTeaser";
import { teaserBoard } from "@/lib/leaderboard-data";
import { enabledModules } from "@/lib/club-modules";
import { sql } from "@/lib/database";
import { orFallbackAtBuild, watchRender } from "@/lib/page-guard";

// Built once and served from the cache (the compute diet: crawlers and visitors never wake the database), rebuilt at
// most every 6 hours, and at once after an edit: Admin's settings, schedule, modules, photos and look, the Sanity
// webhook (app/api/revalidate) and every change to the points board (the "leaderboard" tag) purge it.
export const revalidate = 21600;

function getCalendarSubscribeLinks(calendarId: string | undefined) {
  if (!calendarId) return undefined;
  return {
    googleUrl: `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(calendarId)}`,
    icsUrl: `webcal://calendar.google.com/calendar/ical/${encodeURIComponent(calendarId)}/public/basic.ics`,
  };
}

export default async function HomePage() {
  const render = watchRender();
  const [
    siteSettings,
    hero,
    about,
    gallery,
    scheduleSettings,
    pricingPlans,
    pausedDays,
    teaser,
  ] = await Promise.all([
    fetchSiteSettings(),
    fetchHero(),
    fetchAbout(),
    fetchGallery(),
    fetchScheduleSettings(),
    // Business config lives in the database now (lib/business-config.ts).
    orFallbackAtBuild(getPricingPlans(), null),
    getPausedDays(),
    // Top five, first names only (the full board is in the app's Arena).
    process.env.POSTGRES_URL ? teaserBoard().catch(() => []) : Promise.resolve([]),
  ]);

  const maxCasualSpots = await orFallbackAtBuild(getMaxCasualSpots(scheduleSettings?.maxCasualSpots), scheduleSettings?.maxCasualSpots ?? null);
  const schedule = scheduleSettings || maxCasualSpots !== null ? { ...(scheduleSettings ?? {}), maxCasualSpots: maxCasualSpots ?? undefined } : undefined;
  // "Get the app": only once the store URLs are set (lib/store-links.ts).
  const stores = storeLinks();
  const calendarSubscribe = getCalendarSubscribeLinks(process.env.GOOGLE_CALENDAR_ID);
  // Club photos plus approved player photos (see lib/gallery-pool.ts).
  // Three Wolves' bundled photos stay on its own site (context/club-site.ts).
  const galleryPool = clubPhotos(await buildGalleryPool(gallery), await clubBrand());

  // A module that is off takes its section of the site with it (build plan §6.2.3).
  const on = await enabledModules(sql);
  // Built from fallbacks because the database was unavailable: keep the last good copy instead.
  render.check();

  return (
    <SignupPauseProvider pausedDays={pausedDays}>
      <Navigation />
      <Hero
        backgroundImage={hero?.backgroundImageUrl}
        tagline={hero?.tagline}
      />
      <About stats={siteSettings?.stats} cms={about ?? undefined} />
      <Schedule
        scheduleSettings={schedule}
        calendarSubscribe={calendarSubscribe}
      />
      {on.has("gallery") && <Gallery images={galleryPool} />}
      <AppFeatures />
      {stores.any && <GetTheApp appStoreUrl={stores.appStore} playStoreUrl={stores.playStore} />}
      {on.has("arena") && <LeaderboardTeaser rows={teaser} />}
      {on.has("memberships") && <Membership pricingPlans={pricingPlans ?? undefined} />}
      <Reviews googleReviewUrl={siteSettings?.googleReviewUrl} />
      {on.has("donations") && <Donate />}
      <Footer />
      <ClientShell
        galleryImages={galleryPool}
        pricingPlans={pricingPlans ?? undefined}
      />
    </SignupPauseProvider>
  );
}
