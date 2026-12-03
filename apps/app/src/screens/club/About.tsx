// A club page's About (the new navigation): the membership (joining, or managing yours: the membership screen), where
// the club plays, and its website. For the club's owners and admins, who can join and the requests waiting
// (JoinAdmin.tsx, its own chunk).
import { lazy, Suspense } from "react";
import { useCurrentClub, useLang, useT } from "../../hooks.tsx";
import { Icon } from "../../components/Icon.tsx";
import MembershipScreen from "../Membership.tsx";
import { WebsiteEntry } from "../me/WebsiteEntry.tsx";
import { clubCountryName } from "./club-page.ts";
import { useClubPageT } from "./words.ts";

const JoinAdmin = lazy(() => import("./JoinAdmin.tsx"));

export default function ClubAbout() {
  const { config, current } = useCurrentClub();
  const t = useT(config);
  const w = useClubPageT();
  const lang = useLang();
  if (!config) return null;
  const where = clubCountryName(config.club.country, lang);
  return (
    <>
      {config.modules.includes("memberships") ? <MembershipScreen /> : <p className="card muted">{w("club_no_membership")}</p>}
      {current?.canOpenAdmin && (
        <Suspense fallback={null}>
          <JoinAdmin slug={current.slug} clubName={current.name} apiBase={current.apiBase} />
        </Suspense>
      )}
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
