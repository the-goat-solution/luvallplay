// A club's mark wherever the screen holds more than one club: its crest, or
// its initials on its own colour, and its name. With one club there is
// nothing to tell apart, so ScopeTag shows nothing.
import { useCallback } from "react";
import { useCurrentClub, useMode, useMultiClub, useScopeClub, type Club, type ClubConfig } from "../hooks.tsx";
import { initials } from "../lib/home.ts";
import { clubSportIcon } from "../lib/sport.ts";
import { useClubLook } from "./club-look.ts";
import { Icon } from "./Icon.tsx";

/** The club's colour on the element, as a custom property (the page's policy allows no inline styles). */
function useClubColour(theme: ClubConfig["theme"] | undefined) {
  const mode = useMode();
  const colour = theme?.[mode].primary ?? null;
  const onColour = theme?.[mode]["on-primary"] ?? null;
  return useCallback(
    (el: HTMLElement | null) => {
      if (!el) return;
      if (colour) el.style.setProperty("--club", colour);
      else el.style.removeProperty("--club");
      if (onColour) el.style.setProperty("--on-club", onColour);
      else el.style.removeProperty("--on-club");
    },
    [colour, onColour],
  );
}

/** The club's sport as a caption-sized mark at the lower right of its crest (the parent is `.club-mark`, positioned). Nothing without a sport the app can draw. */
export function SportMark({ config }: { config: ClubConfig | null }) {
  const icon = clubSportIcon(config?.club.sports);
  if (!icon) return null;
  return (
    <span className="sport-mark" aria-hidden="true">
      <Icon name={icon} size={12} />
    </span>
  );
}

/** The round mark: the crest on a light disc, or initials on the club's colour, with the club's sport at its lower right. */
export function ClubBadge({ club, config, size = "small", sport = true }: { club: Club; config: ClubConfig | null; size?: "small" | "head"; sport?: boolean }) {
  // Without its config, the look that came with the club in the list.
  const theme = config?.theme ?? club.theme;
  const ref = useClubColour(theme);
  const logo = theme?.logoUrl;
  return (
    <span className="club-mark">
      <span className={`club-badge club-badge-${size}${logo ? " club-badge-logo" : ""}`} ref={ref} aria-hidden="true">
        {logo ? <img src={logo} alt="" width={40} height={40} /> : initials(club.name)}
      </span>
      {sport && <SportMark config={config} />}
    </span>
  );
}

/** The club's crest in the top bar, with its sport at the lower right. */
export function ClubLogo({ config, size = 40 }: { config: ClubConfig; size?: number }) {
  return (
    <span className="club-mark club-mark-logo">
      <img className="club-logo" src={config.theme.logoUrl ?? ""} alt="" width={size} height={size} />
      <SportMark config={config} />
    </span>
  );
}

/** The mark and the name, as a label on a card or a row. */
export function ClubTag({ club, config, quiet = false }: { club: Club; config: ClubConfig | null; quiet?: boolean }) {
  return (
    <span ref={useClubLook(config ?? club)} className={`club-tag${quiet ? " club-tag-quiet" : ""}`}>
      <ClubBadge club={club} config={config} sport={!quiet} />
      <span className="club-tag-name">{club.name}</span>
    </span>
  );
}

/** The tag of the club this part of the screen belongs to, when the person has more than one. */
export function ScopeTag({ quiet = false }: { quiet?: boolean }) {
  const multi = useMultiClub();
  const scope = useScopeClub();
  const { config } = useCurrentClub();
  if (!multi || !scope) return null;
  return <ClubTag club={scope} config={config} quiet={quiet} />;
}
