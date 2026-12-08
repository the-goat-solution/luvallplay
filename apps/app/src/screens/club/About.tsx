// A club page's About (the new navigation; its tab is "Membership"): the membership (joining, or managing yours: the
// membership screen), how people join the club, and where the club plays. The club's website is the link button in
// the page's header (ClubSpace.tsx), not a block here.
//
// How people join: the club's owners and admins set it (JoinAdmin.tsx, its own chunk: the level, the invite link,
// the requests); every other member only reads it. Which one is the server's `canManage` (clubs.joinState), and the
// server checks the role again on every admin read and write (apps/web/lib/app-club-join.ts).
import { lazy, Suspense } from "react";
import { useCurrentClub } from "../../hooks.tsx";
import MembershipScreen from "../Membership.tsx";
import ClubPlace from "./ClubPlace.tsx";
import { useJoinState, useJoinT } from "./join-data.ts";
import { useClubPageT } from "./words.ts";

const JoinAdmin = lazy(() => import("./JoinAdmin.tsx"));

/** How people join: the admin's card for owners and admins, a line to read for everyone else in the club. */
function Joining({ slug, clubName, apiBase }: { slug: string; clubName: string; apiBase?: string }) {
  const t = useJoinT();
  const state = useJoinState(slug, undefined, apiBase).data;
  if (!state) return null;
  if (state.canManage) {
    return (
      <Suspense fallback={null}>
        <JoinAdmin slug={slug} clubName={clubName} apiBase={apiBase} />
      </Suspense>
    );
  }
  if (state.action !== "member") return null;
  return (
    <section className="card stack-tight" aria-labelledby="club-joining" data-section="joining-info">
      <h2 id="club-joining" className="title">{t("member_join_title")}</h2>
      <p>{t(`member_level_${state.privacy}`)}</p>
      <p className="muted small">{t("member_join_who")}</p>
    </section>
  );
}

export default function ClubAbout() {
  const { config, current } = useCurrentClub();
  const w = useClubPageT();
  if (!config) return null;
  return (
    <>
      {config.modules.includes("memberships") ? <MembershipScreen /> : <p className="card muted">{w("club_no_membership")}</p>}
      {current && <Joining slug={current.slug} clubName={current.name} apiBase={current.apiBase} />}
      {current && <ClubPlace slug={current.slug} clubName={current.name} apiBase={current.apiBase} />}
    </>
  );
}
