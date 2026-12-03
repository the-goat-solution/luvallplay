// A club page's About (the new navigation): the membership (joining, or managing yours: the membership screen), where
// the club plays, and its website.
import { useCurrentClub, useT } from "../../hooks.tsx";
import { Icon } from "../../components/Icon.tsx";
import MembershipScreen from "../Membership.tsx";
import { WebsiteEntry } from "../me/WebsiteEntry.tsx";
import { useClubPageT } from "./words.ts";

export default function ClubAbout() {
  const { config } = useCurrentClub();
  const t = useT(config);
  const w = useClubPageT();
  if (!config) return null;
  const where = [config.club.region, config.club.country].filter(Boolean).join(", ");
  return (
    <>
      {config.modules.includes("memberships") ? <MembershipScreen /> : <p className="card muted">{w("club_no_membership")}</p>}
      {where && (
        <section className="card stack" aria-labelledby="club-where">
          <h2 id="club-where">{w("club_where")}</h2>
          <p className="row-text">
            <span><Icon name="pin" size={18} /> {where}</span>
          </p>
        </section>
      )}
      <WebsiteEntry />
    </>
  );
}
