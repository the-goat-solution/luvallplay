// Me (the new navigation's last tab, lib/nav-flag.ts): who you are and everything that is yours, in one screen. Your
// stats (the Player screen, for one club: with several, chosen here and kept for Me only), then My profile's sections:
// memberships across clubs, photos, family, listings, club websites, settings. /player, /profile and /settings land
// here (#stats, #settings).
import { ClubSurface } from "../components/club-look.ts";
import { useEffect } from "react";
import { ClubScopeProvider, useClubConfigs, useClubs, useT } from "../hooks.tsx";
import { setClubChoice, useClubChoice } from "../lib/club-choice.ts";
import { spaceClub } from "../lib/nav.ts";
import { ClubTag } from "../components/ClubTag.tsx";
import PlayerScreen from "./Player.tsx";
import { useClubPageT } from "./club/words.ts";
import ProfileScreen from "./Profile.tsx";

export default function MeTab() {
  const t = useT();
  const w = useClubPageT();
  const clubs = useClubs().data?.clubs ?? [];
  const configs = useClubConfigs(clubs);
  const chosen = useClubChoice("stats");
  const club = spaceClub(clubs, (c) => configs[clubs.indexOf(c)]?.modules ?? null, chosen, null);
  useEffect(() => {
    const at = window.location.hash.slice(1);
    if (at === "stats" || at === "settings") document.getElementById(at)?.scrollIntoView();
  }, []);
  const stats = club && (
    <section className="stack profile-section" id="stats" aria-labelledby="me-stats">
      <h2 className="section-title" id="me-stats">{w("me_stats")}</h2>
      {clubs.length > 1 && (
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
      <ClubScopeProvider club={club}>
        <ClubSurface config={configs[clubs.indexOf(club)] ?? club}>
          <PlayerScreen embedded />
        </ClubSurface>
      </ClubScopeProvider>
    </section>
  );
  return <ProfileScreen stats={stats} />;
}
