// A club page's Play (the new navigation): the club's play days (the calendar screen, narrowed to this club: a row
// opens the day, with sign-up and paying), and its availability polls where the club has them.
import { lazy, Suspense } from "react";
import { Link } from "@tanstack/react-router";
import { useCurrentClub, useT } from "../../hooks.tsx";
import { Icon } from "../../components/Icon.tsx";
import CalendarScreen from "../Calendar.tsx";
import { useClubPageT } from "./words.ts";

// Open matches (item 1.6): a chunk of its own, fetched only where the club has the polls module.
const OpenMatchesCard = lazy(() => import("../open-matches/ClubCard.tsx"));
// Skill ratings (item 2.2): a card in a chunk of its own, drawn only where the club has the module.
const RatingsCard = lazy(() => import("../ratings/Card.tsx"));

// The pairs ladder (item 2.8): a card in a chunk of its own, drawn only where the club has the polls module.
const LadderCard = lazy(() => import("../ladder/Card.tsx"));

// Rotating-partner nights (item 2.3): a card in a chunk of its own, drawn only where the club has the round-robin module.
const RotationCard = lazy(() => import("../rotation/Card.tsx"));

export default function ClubPlay() {
  const { current, config } = useCurrentClub();
  const t = useT(config);
  const w = useClubPageT();
  if (!current) return null;
  return (
    <>
      <CalendarScreen club={current.slug} />
      {config?.modules.includes("polls") && (
        <section className="card stack" aria-labelledby="club-polls">
          <div className="card-head">
            <h2 id="club-polls">{t("polls_title")}</h2>
            <Link to="/c/$club/polls" params={{ club: current.slug }} className="button button-quiet button-small">
              {t("home_see_all")}
              <Icon name="chevronRight" size={18} />
            </Link>
          </div>
          <p className="muted">{w("club_polls_lead")}</p>
        </section>
      )}
      {config?.modules.includes("polls") && (
        <Suspense fallback={null}>
          <OpenMatchesCard />
        </Suspense>
      )}
      {config?.modules.includes("polls") && (
        <Suspense fallback={null}>
          <LadderCard />
        </Suspense>
      )}
      {config?.modules.includes("round-robin") && (
        <Suspense fallback={null}>
          <RotationCard />
        </Suspense>
      )}
      {config?.modules.includes("ratings") && (
        <Suspense fallback={null}>
          <RatingsCard />
        </Suspense>
      )}
    </>
  );
}
