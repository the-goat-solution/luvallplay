// Home for a person in two or more clubs (hooks.tsx explains the idea):
// every club's Home brought together, in Luvallplay's look, in the shape of
// one club's (docs/design/home-makeover.md §3.2). Each card and row carries
// its club's tag and acts on its club (it sits in that club's scope), so a
// "Can't make it", a booking or a payment always goes to the right one.
// Memberships and photos are in My profile.
//
// - The filter: all clubs, or one; remembered on this device.
// - The status card: the next play day across clubs; a notice for each club
//   whose membership needs something; a join line per club they aren't in
//   yet (two, then "n more").
//   The Play calendar (each club's dots in its own colour) opens inside it.
// - Community highlights and Marketplace highlights, as on one club's Home
//   (docs/design/app-restructure). The messages are the icon in the top bar;
//   a club's own pages (membership, shop, polls) are reached from Me and
//   from the club's page.
// Each club's Me is the same query as when that club is shown on its own, so
// they share the cache (and the saved copy for offline).
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQueries } from "@tanstack/react-query";
import { apiForClub, store } from "../../app.ts";
import { ClubScopeProvider, useClubConfigs, useMode, usePrefs, useSession, useT, type Club, type ClubConfig, useWho } from "../../hooks.tsx";
import { firstOf, needsAttention, nextAcross } from "../../lib/home.ts";
import { calendarRows } from "./calendar-data.ts";
import { ClubTag } from "../../components/ClubTag.tsx";
import { useClubLook } from "../../components/club-look.ts";
import { LoadError } from "../../components/LoadError.tsx";
import { meKey, type Me, useQueue, withWaiting } from "./data.ts";
import { JoinLine } from "./JoinLine.tsx";
import { MembershipAlert } from "./MembershipAlert.tsx";
import { Greeting } from "../../components/Greeting.tsx";
import { PageSkeleton } from "../../components/LazySkeleton.tsx";
import { useSkeleton } from "../../lib/skeleton-timing.ts";
import { NextUp } from "./NextUp.tsx";
import { LazyCalendarCard as CalendarCard } from "./LazyCalendarCard.tsx";
import { WelcomeNotice } from "./Welcome.tsx";
import { LazyFeedPreview } from "../social/LazyFeedPreview.tsx";
import { LazyMarketPreview } from "../market/LazyMarketPreview.tsx";

type T = ReturnType<typeof useT>;
type Loaded = { club: Club; config: ClubConfig | null; me: Me };

function FilterChip({ club, config, pressed }: { club: Club; config: ClubConfig | null; pressed: boolean }) {
  return (
    <button ref={useClubLook(config ?? club)} type="button" className="chip-button chip-club" aria-pressed={pressed} onClick={() => store.set({ homeClub: club.slug })}>
      <ClubTag club={club} config={config} />
    </button>
  );
}

function Filter({ clubs, configs, chosen, t }: { clubs: Club[]; configs: (ClubConfig | null)[]; chosen: string | null; t: T }) {
  return (
    <div className="club-filter" role="group" aria-label={t("home_filter")}>
      <button type="button" className="chip-button" aria-pressed={chosen === null} onClick={() => store.set({ homeClub: null })}>
        {t("home_all_clubs")}
      </button>
      {clubs.map((c, i) => (
        <FilterChip key={c.slug} club={c} config={configs[i]} pressed={chosen === c.slug} />
      ))}
    </div>
  );
}

export function AllClubsHome({ clubs }: { clubs: Club[] }) {
  const who = useWho();
  const { homeClub } = usePrefs();
  const { waiting } = useQueue();
  const session = useSession();
  const t = useT(null);
  const mode = useMode();
  const configs = useClubConfigs(clubs);
  const results = useQueries({
    queries: clubs.map((c) => ({
      queryKey: meKey(c.slug, who),
      queryFn: ({ signal }: { signal: AbortSignal }) => apiForClub(c.apiBase).me.home({ club: c.slug }, { signal }),
      enabled: !!who,
      staleTime: 30_000,
    })),
  });

  const settled = results.every((r) => r.data || r.isError);
  // Choices that still wait on this device show over what each club last said.
  const all: Loaded[] = clubs.flatMap((club, i) => (results[i].data ? [{ club, config: configs[i], me: withWaiting(results[i].data as Me, club.slug, waiting) }] : []));
  const failed = clubs.filter((_, i) => !results[i].data && results[i].isError);
  // A filter for a club the person has left: all clubs again.
  const chosen = homeClub && clubs.some((c) => c.slug === homeClub) ? homeClub : null;
  const shown = chosen ? all.filter((l) => l.club.slug === chosen) : all;

  const phase = useSkeleton(!settled);
  if (settled && all.length === 0) {
    const retry = () => results.forEach((r) => r.isError && void r.refetch());
    return (
      <section className="screen stack" data-screen="nav_home" data-state="error">
        <LoadError onRetry={retry} />
      </section>
    );
  }
  if (!settled || phase === 1) return <PageSkeleton />;

  const next = nextAcross(shown.map((l) => ({ club: l, calendar: l.me.calendar })));
  const rows = calendarRows(shown, true, mode);
  const welcome = all.find((l) => l.me.welcome);
  const alerts = shown.filter((l) => needsAttention(l.me.membership)).sort((a, b) => Number(needsAttention(b.me.membership) === "past_due") - Number(needsAttention(a.me.membership) === "past_due"));
  const joins = firstOf(shown.filter((l) => !l.me.membership && l.me.join), 2);
  const firstMore = shown.filter((l) => !l.me.membership && l.me.join)[2];
  // One club shown: its membership is on the status card too (days left, when it ends).
  const only = shown.length === 1 ? shown[0] : null;

  return (
    <section className="screen stack" data-screen="nav_home" data-state="ready" data-home="clubs" data-split="" data-still={phase > 1 || undefined}>
      <div className="home-lead">
      <div className="home-top">
        <Greeting firstName={session.data?.player.firstName ?? all[0].me.player.firstName} />
        <Filter clubs={clubs} configs={configs} chosen={chosen} t={t} />
      </div>
      {welcome && (!chosen || welcome.club.slug === chosen) && (
        <ClubScopeProvider club={welcome.club}>
          <WelcomeNotice firstName={welcome.me.player.firstName} />
        </ClubScopeProvider>
      )}
      {clubs.filter((c) => c.status === "disabled" && (!chosen || c.slug === chosen)).map((c) => (
        <p key={c.slug} className="notice notice-error" role="status">{t("club_disabled", { club: c.name })}</p>
      ))}
      {failed.filter((c) => !chosen || c.slug === chosen).map((c) => (
        <ClubScopeProvider key={c.slug} club={c}>
          <div className="stack-tight">
            <ClubTag club={c} config={configs[clubs.indexOf(c)]} />
            <LoadError compact onRetry={() => void results[clubs.indexOf(c)].refetch()} />
          </div>
        </ClubScopeProvider>
      ))}
      <Scoped club={next?.club.club ?? null}>
        <NextUp day={next?.item ?? null} config={next?.club.config ?? next?.club.club} membership={only?.me.membership ?? null} calendar={<CalendarCard rows={rows} sub={t("home_cal_sub")} embedded />} days={rows.length}>
          {alerts.map((l) => (
            <ClubScopeProvider key={`alert:${l.club.slug}`} club={l.club}>
              <MembershipAlert m={l.me.membership} inline />
            </ClubScopeProvider>
          ))}
          {joins.shown.map((l) => (
            <ClubScopeProvider key={`join:${l.club.slug}`} club={l.club}>
              <JoinLine join={l.me.join as NonNullable<Me["join"]>} />
            </ClubScopeProvider>
          ))}
          {joins.more > 0 && firstMore && (
            <div>
              <Link to="/membership" className="button button-quiet button-small" onClick={() => store.set({ club: firstMore.club.slug })}>
                {t("home_join_more", { n: joins.more })}
              </Link>
            </div>
          )}
        </NextUp>
      </Scoped>
      </div>
      <div className="home-area"><div className="home-highlights">
        <LazyFeedPreview clubs={shown.map((l) => l.club.slug)} />
        <LazyMarketPreview />
        </div>
      </div>
    </section>
  );
}

function Scoped({ club, children }: { club: Club | null; children: ReactNode }) {
  return club ? <ClubScopeProvider club={club}>{children}</ClubScopeProvider> : <>{children}</>;
}
