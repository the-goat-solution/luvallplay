// My profile: back to the club's own website (a gap the cutover listed: the
// website's profile has "Back to site"). One row per club that has a website;
// it opens outside the app (in the store app, the in-app browser: lib/native/open.ts).
// A card with the club's website as a globe, its name and where it opens, and an arrow out.
import { useCurrentClub, useT } from "../../hooks.tsx";
import { Icon } from "../../components/Icon.tsx";
import { webHref } from "./parts.tsx";

export function WebsiteEntry() {
  const { current, config } = useCurrentClub();
  const t = useT(config);
  const href = webHref(config?.club.webUrl ?? null, "/");
  if (!href || !current) return null;
  return (
    <a className="card website-link link-out" href={href} target="_blank" rel="noopener noreferrer" data-entry="website">
      <span className="website-icon" aria-hidden="true"><Icon name="globe" size={22} /></span>
      <span className="website-text">
        <strong>{t("profile_website", { club: current.name })}</strong>
        <span className="muted small">{t("profile_website_sub")}</span>
      </span>
      <span className="website-go" aria-hidden="true"><Icon name="external" size={18} /></span>
    </a>
  );
}
