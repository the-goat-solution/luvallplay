// Home's way into your clubs (the new navigation, lib/nav-flag.ts): each club's logo, large, with its name under it,
// opening the club's page. In Home's leading column, so on a wide screen it is on the left.
import { useId } from "react";
import { Link } from "@tanstack/react-router";
import { useT, type Club, type ClubConfig } from "../hooks.tsx";
import { ClubBadge } from "./ClubTag.tsx";
import { useClubLook } from "./club-look.ts";

function Shortcut({ club, config }: { club: Club; config: ClubConfig | null }) {
  return (
    <Link ref={useClubLook(config ?? club)} to="/c/$club" params={{ club: club.slug }} className="club-shortcut">
      <ClubBadge club={club} config={config} sport={false} />
      <span className="club-shortcut-name">{club.name}</span>
    </Link>
  );
}

export function ClubShortcuts({ clubs }: { clubs: { club: Club; config: ClubConfig | null }[] }) {
  const t = useT(null);
  const id = useId();
  if (clubs.length === 0) return null;
  return (
    <nav className="club-shortcuts" aria-labelledby={id}>
      <h2 className="section-title" id={id}>{t(clubs.length > 1 ? "home_your_clubs" : "home_your_club")}</h2>
      <ul>
        {clubs.map(({ club, config }) => (
          <li key={club.slug}>
            <Shortcut club={club} config={config} />
          </li>
        ))}
      </ul>
    </nav>
  );
}
