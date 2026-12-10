// My stats (/me/stats, the new navigation): every number about how the person plays, in one page opened from Me
// (docs/design/app-restructure). Rank and standing, skill rating, play days by period, games, the ladder, and the
// latest history with the way to all of it. They are one club's: with several clubs the club is chosen here (kept on
// this device, for stats only). Back returns to Me. /player and /me#stats land here.
import { ClubSurface } from "../components/club-look.ts";
import { ClubScopeProvider, useClubConfigs, useClubs, useT } from "../hooks.tsx";
import { setClubChoice, useClubChoice } from "../lib/club-choice.ts";
import { spaceClub } from "../lib/nav.ts";
import { ClubTag } from "../components/ClubTag.tsx";
import PlayerScreen from "./Player.tsx";

export default function StatsScreen() {
  const t = useT(null);
  const query = useClubs();
  const clubs = query.data?.clubs ?? [];
  const configs = useClubConfigs(clubs);
  const chosen = useClubChoice("stats");
  const club = spaceClub(clubs, (c) => configs[clubs.indexOf(c)]?.modules ?? null, chosen, null);
  return (
    <section className="screen stack stats-page" data-screen="nav_stats" data-state={club ? "ready" : query.data ? "empty" : "loading"}>
      <h1 tabIndex={-1}>{t("nav_stats")}</h1>
      {clubs.length > 1 && club && (
        <div className="club-filter" role="group" aria-label={t("compete_choose_club")}>
          {clubs.map((c, i) => (
            <ClubSurface key={c.slug} config={configs[i] ?? c}>
              <button type="button" className="chip-button chip-club" aria-pressed={c.slug === club.slug} onClick={() => setClubChoice("stats", c.slug)}>
                <ClubTag club={c} config={configs[i]} />
              </button>
            </ClubSurface>
          ))}
        </div>
      )}
      {club ? (
        <ClubScopeProvider club={club}>
          <ClubSurface config={configs[clubs.indexOf(club)] ?? club}>
            <PlayerScreen embedded />
          </ClubSurface>
        </ClubScopeProvider>
      ) : query.data ? (
        // In no club yet: stats are a club's.
        <div className="card stack empty-state">
          <h2 className="title">{t("noclub_title")}</h2>
          <p className="muted">{t("noclub_body")}</p>
        </div>
      ) : null}
    </section>
  );
}
