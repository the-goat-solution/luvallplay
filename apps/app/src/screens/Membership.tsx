// Membership (from Me's membership or join card): joining, or managing what
// you have, all in the app with Stripe for payments, as on the website.
import { Link, Navigate } from "@tanstack/react-router";
import { useCurrentClub, useT } from "../hooks.tsx";
import { JoinPanel } from "./membership/JoinPanel.tsx";
import { ManageCard } from "./membership/ManageCard.tsx";
import { useMembership } from "./membership/data.ts";
import { LoadError } from "../components/LoadError.tsx";
import { PageSkeleton } from "../components/Skeleton.tsx";
import { useSkeleton } from "../lib/skeleton-timing.ts";
import { Icon } from "../components/Icon.tsx";

export default function MembershipScreen() {
  const { config } = useCurrentClub();
  const t = useT(config);
  const state = useMembership();
  const s = state.data;
  const phase = useSkeleton(!s && !state.isError);
  // The club has memberships switched off: nothing is asked for (membership/data.ts), so this would wait for ever. Home instead, as the shop does.
  if (config && !config.modules.includes("memberships")) return <Navigate to="/home" replace />;
  if (!(!s && state.isError) && (!s || phase === 1)) return <PageSkeleton name="membership" />;
  const cardUpdated = new URLSearchParams(window.location.search).get("card") === "updated";
  return (
    <div className="screen" data-screen="membership" data-state={s ? "ready" : state.isError ? "error" : "loading"}>
      <h1 className="page-title">{t("me_membership")}</h1>
      {!s ? (
        <LoadError onRetry={() => void state.refetch()} />
      ) : s.membership ? (
        <ManageCard m={s.membership} state={s} cardUpdated={cardUpdated} />
      ) : (
        <JoinPanel state={s} />
      )}
    </div>
  );
}
