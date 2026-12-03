// Membership (from Me's membership or join card): joining, or managing what
// you have, all in the app with Stripe for payments, as on the website.
import { Navigate } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";
import { useCurrentClub, useT } from "../hooks.tsx";
import { JoinPanel } from "./membership/JoinPanel.tsx";
import { ManageCard } from "./membership/ManageCard.tsx";
import { CashPending } from "./membership/CashPending.tsx";
import { useMembership } from "./membership/data.ts";
import { LoadError } from "../components/LoadError.tsx";
import { PageSkeleton } from "../components/Skeleton.tsx";
import { useSkeleton } from "../lib/skeleton-timing.ts";
import { Icon } from "../components/Icon.tsx";

// The club's cash asks, for its owners and admins: its own chunk, fetched only for them.
const CashAdmin = lazy(() => import("./membership/CashAdmin.tsx"));

export default function MembershipScreen() {
  const { config, current } = useCurrentClub();
  const t = useT(config);
  const state = useMembership();
  const [said, setSaid] = useState<string | null>(null);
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
      ) : s.cashRequest ? (
        // Asked to join paying in cash: pending until the club confirms it has the cash (no membership until then).
        <CashPending request={s.cashRequest} onDone={setSaid} />
      ) : (
        <>
          {said && <p className="notice" role="status">{said}</p>}
          <JoinPanel state={s} />
        </>
      )}
      {current?.canOpenAdmin && (
        <Suspense fallback={null}>
          <CashAdmin clubName={current.name} />
        </Suspense>
      )}
    </div>
  );
}
