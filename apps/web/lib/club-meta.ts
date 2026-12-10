// The club's name in the page title, the description, the iPhone home-screen
// title and the installable-app manifest. One club per deployment, so these
// follow the club's settings; Three Wolves keeps its own wording.
import { CLUB_SLUG } from "./constants.ts";

export type ClubMetaInput = { slug: string; name: string; shortName: string; place: string | null | undefined };

export function clubMeta(c: ClubMetaInput) {
  if (c.slug === CLUB_SLUG) {
    return {
      title: `${c.name} — ${c.place || "Christchurch, NZ"}`,
      description: `${c.name} — Badminton sessions in Christchurch. All skill levels welcome.`,
      appTitle: c.shortName,
      manifestDescription: "Your Three Wolves membership, play days, leaderboard and club shop.",
    };
  }
  const where = c.place ? ` — ${c.place}` : "";
  return {
    title: `${c.name}${where}`,
    description: `${c.name}${where}. All skill levels welcome.`,
    appTitle: c.shortName || c.name,
    manifestDescription: `Your ${c.shortName || c.name} membership, play days and leaderboard.`,
  };
}
