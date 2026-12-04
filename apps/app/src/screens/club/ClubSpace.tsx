// A club's page (the new navigation, build sheet N0 and C2; lib/nav-flag.ts): the club is the address's (/c/<club>),
// never a stored choice, so nothing else can change it. Inside, everything is that club's (ClubScopeProvider) and wears
// its look (its tokens set on this element only, rule C7): the top bar and the tabs around it stay Luvallplay's.
//
// Its own sections (Play, Membership, Shop, Vision; those the club has) sit at the top, under the header with the
// cover; a page inside one (a play day, a poll, the tracker) shows on its own, with Back. Each section's content is an
// existing screen (router.tsx), only hosted here.
//
// Someone signed out or not in the club gets its invite instead (router.tsx ShellRoute, screens/club/Index.tsx).
import { useEffect } from "react";
import { Link, Navigate, Outlet, useLocation, useParams } from "@tanstack/react-router";
import { store } from "../../app.ts";
import { ClubScopeProvider, useBareInvite, useClubConfig, useClubs, useLang, useT, type Club, type ClubConfig } from "../../hooks.tsx";
import { useClubLook } from "../../components/club-look.ts";
import { clubOfPath, clubPath, clubSections, sectionOfPath, type ClubSectionId } from "../../lib/nav-v2.ts";
import { clubSportIcon } from "../../lib/sport.ts";
import { ClubBadge } from "../../components/ClubTag.tsx";
import { CourtArt } from "../../components/CourtArt.tsx";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import { OutsideLink } from "../../components/OutsideLink.tsx";
import { clubSportName, clubWebsite, coverAltOf, coverOf } from "./club-page.ts";
import { useClubPageT } from "./words.ts";
import "../../styles/club.css";

/**
 * The header: the cover (the club's picture, or the court-line motif) across the page's whole width on a phone, the
 * crest, name and sport over its foot with a button to the club's website (when it has one; it opens outside the app,
 * in the in-app browser in the store app), then the sections.
 */
function ClubHeader({ club, config, section }: { club: Club; config: ClubConfig; section: ClubSectionId }) {
  const t = useT(config);
  const w = useClubPageT();
  const cover = coverOf(config);
  const sport = clubSportName(config.club.sports, useLang());
  const sportIcon = clubSportIcon(config.club.sports);
  const website = clubWebsite(config.club.webUrl);
  return (
    <header className="club-head">
      <div className="club-cover">
        {cover ? <img className="club-cover-image" src={cover} alt={coverAltOf(config)} width={1500} height={500} loading="lazy" decoding="async" /> : <CourtArt />}
        <div className="club-cover-scrim" />
        <div className="club-id">
          <ClubBadge club={club} config={config} size="head" sport={false} />
          <div className="club-id-text">
            <p className="club-title">{club.name}</p>
            {sport && (
              <p className="club-sport">
                {sportIcon && <Icon name={sportIcon} size={16} />}
                {sport}
              </p>
            )}
          </div>
          {website && (
            <OutsideLink href={website} className="club-web" label={w("club_website", { club: club.name })}>
              <Icon name="external" size={20} />
            </OutsideLink>
          )}
        </div>
      </div>
      <nav className="club-sections" aria-label={w("club_sections", { club: club.name })}>
        <ul>
          {clubSections(config.modules).map((s) => (
            <li key={s.id}>
              {/* In place of this section: Back leaves the club page, never steps through its sections. */}
              <Link to={clubPath(club.slug, s.sub) as "/home"} replace className="club-section" activeOptions={{ exact: true }} activeProps={{}} aria-current={s.id === section ? "page" : undefined}>
                {t(s.label)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}

export default function ClubSpace() {
  const bare = useBareInvite();
  const { club: slug = "" } = useParams({ strict: false }) as { club?: string };
  const pathname = useLocation({ select: (l) => l.pathname });
  const clubs = useClubs().data?.clubs ?? null;
  const club = clubs?.find((c) => c.slug === slug) ?? null;
  const query = useClubConfig(club?.slug ?? null, club?.apiBase);
  const config = query.data ?? null;
  // The last club opened: where an address without a club (a link inside a screen not moved yet, lib/nav-v2.ts
  // redirectV2) goes. Read only for that; what this page shows is the address's club.
  useEffect(() => {
    if (club && store.get().club !== club.slug) store.set({ club: club.slug });
  }, [club]);
  // The club's look, on this page only (from the list of your clubs until, or unless, its config is read).
  const look = useClubLook(config ?? club);

  // Someone not in the club, or signed out: the invite, on a page of its own (Index.tsx).
  if (bare) return <Outlet />;
  // On the way out (the address has moved on, this page not yet): nothing, and above all no redirect back here.
  if (clubOfPath(pathname) !== slug) return null;
  // A page of a club they aren't in: its invite (to Home when they're signed in, as an invite does).
  if (clubs && !club) return <Navigate to="/c/$club" params={{ club: slug }} replace />;
  const section = sectionOfPath(pathname);
  // A section the club doesn't have (its module is off): the club's page.
  if (config && section && !clubSections(config.modules).some((s) => s.id === section)) {
    return <Navigate to="/c/$club" params={{ club: slug }} replace />;
  }
  return (
    <div ref={look} className="club-space" data-look-scope="" data-section={section ?? undefined}>
      {club && config && section && <ClubHeader club={club} config={config} section={section} />}
      {club && config ? (
        <ClubScopeProvider club={club}>
          <Outlet />
        </ClubScopeProvider>
      ) : club && query.errorUpdateCount > 0 ? (
        // Its server doesn't answer for it: said, with a way to try again, never left loading. By "has failed", not by
        // "failing now": whatever asks again (the error box itself reads the current club) puts a query with no data back
        // to loading, which would swap the box out and in again without end.
        <LoadError onRetry={() => void query.refetch()} />
      ) : (
        <Bones page="calendar" />
      )}
    </div>
  );
}
