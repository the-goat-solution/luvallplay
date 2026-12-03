// The picture that stands for a club's sport, drawn small at the lower right of its crest (components/ClubTag.tsx).
// The club's own list of sports (its config) names them as the scoring packs do (packages/core scoring/rules.ts);
// the first sport the app can draw is the club's mark. A sport with no picture shows none: better nothing than the wrong one.
import type { IconName } from "../components/Icon.tsx";

const SPORT_ICON: Record<string, IconName> = {
  badminton: "shuttle",
  pickleball: "pickleball",
  "table-tennis": "table-tennis",
  squash: "squash",
  volleyball: "volleyball",
  tennis: "tennis",
  futsal: "football",
  football: "football",
  basketball: "basketball",
};

/** The icon for a sport's name (any case, spaces or underscores for hyphens), or null. */
export function sportIcon(sport: string): IconName | null {
  return SPORT_ICON[sport.trim().toLowerCase().replace(/[\s_]+/g, "-")] ?? null;
}

/** The icon for a club's sports: the first one that has a picture. */
export function clubSportIcon(sports: readonly string[] | null | undefined): IconName | null {
  for (const s of sports ?? []) {
    const icon = sportIcon(s);
    if (icon) return icon;
  }
  return null;
}
