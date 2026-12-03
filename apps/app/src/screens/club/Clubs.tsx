// The Clubs tab (the new navigation, lib/nav-flag.ts). One club: straight onto its page (a single-club player reaches
// it in one tap). Several: the person's clubs (crest, name, next play day) and find-a-club. None: find-a-club, with
// what the app does once they have a club.
import { useQueries } from "@tanstack/react-query";
import { Link, Navigate } from "@tanstack/react-router";
import { apiForClub } from "../../app.ts";
import { useClubConfigs, useClubs, useLang, useT, useWho, type Club, type ClubConfig } from "../../hooks.tsx";
import { ClubBadge } from "../../components/ClubTag.tsx";
import { Icon } from "../../components/Icon.tsx";
import { dayLabel, localeOf } from "../../lib/format.ts";
import { meKey, type Me } from "../me/data.ts";
import { useClubPageT } from "./words.ts";
import "../../styles/club.css";

/** The next play day that isn't paused, from the club's Home (the same query Home uses, so usually already here). */
function nextDay(me: Me | undefined): string | null {
  return me?.calendar.find((d) => !d.paused)?.date ?? null;
}

function ClubRow({ club, config, me }: { club: Club; config: ClubConfig | null; me: Me | undefined }) {
  const w = useClubPageT();
  const lang = useLang();
  const next = nextDay(me);
  return (
    <li className="row">
      <Link to="/c/$club" params={{ club: club.slug }} className="club-row">
        <ClubBadge club={club} config={config} />
        <span className="row-text">
          <strong>{club.name}</strong>
          {me && <span className="muted small">{next ? w("club_next_day", { date: dayLabel(next, localeOf(lang, config?.club.country ?? "")) }) : w("club_no_next")}</span>}
        </span>
        <Icon name="chevronRight" size={20} />
      </Link>
    </li>
  );
}

/** The way to find a club: the find screen (its search is wired up there). */
export function FindEntry() {
  const t = useT();
  const w = useClubPageT();
  return (
    <section className="card stack" aria-labelledby="find-a-club">
      <h2 id="find-a-club">{t("clubs_find")}</h2>
      <p className="muted">{w("clubs_find_sub")}</p>
      <div>
        <Link to="/clubs/find" className="button">
          <Icon name="search" size={18} />
          {t("clubs_find")}
        </Link>
      </div>
    </section>
  );
}

export default function ClubsScreen() {
  const who = useWho();
  const t = useT();
  const clubs = useClubs().data?.clubs ?? [];
  const configs = useClubConfigs(clubs);
  const homes = useQueries({
    queries: clubs.map((c) => ({
      queryKey: meKey(c.slug, who),
      queryFn: ({ signal }: { signal: AbortSignal }) => apiForClub(c.apiBase).me.home({ club: c.slug }, { signal }),
      enabled: !!who && clubs.length > 1,
      staleTime: 30_000,
    })),
  });
  if (clubs.length === 1) return <Navigate to="/c/$club" params={{ club: clubs[0].slug }} replace />;
  return (
    <section className="screen stack" data-screen="nav_clubs" data-state="ready">
      <h1 className="page-title">{t("nav_clubs")}</h1>
      {clubs.length === 0 ? (
        <div className="card stack empty-state">
          <span className="empty-icon"><Icon name="shield" size={28} /></span>
          <h2 className="title">{t("noclub_title")}</h2>
          <p className="muted">{t("noclub_body")}</p>
        </div>
      ) : (
        <section className="card stack club-list" aria-labelledby="your-clubs">
          <h2 id="your-clubs">{t("your_clubs")}</h2>
          <ul className="rows">
            {clubs.map((c, i) => (
              <ClubRow key={c.slug} club={c} config={configs[i]} me={homes[i]?.data as Me | undefined} />
            ))}
          </ul>
        </section>
      )}
      <FindEntry />
    </section>
  );
}
