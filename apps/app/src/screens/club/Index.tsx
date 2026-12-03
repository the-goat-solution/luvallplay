// /c/<club>: the club's invite or QR link, and (the new navigation, for a member) the club's page itself, which opens
// on Posts where the club has Social, else on Play. Which one is router.tsx's ShellRoute rule (hooks.tsx useBareInvite):
// the invite for someone signed out, someone not in the club, and everyone while the new navigation is off.
import { lazy, Suspense } from "react";
import { Navigate } from "@tanstack/react-router";
import { Splash } from "../../Frame.tsx";
import { useBareInvite, useCurrentClub } from "../../hooks.tsx";
import { Bones } from "../../components/Skeleton.tsx";

const InviteScreen = lazy(() => import("../Invite.tsx").then((m) => ({ default: m.InviteScreen })));
const ClubFeed = lazy(() => import("../social/Feed.tsx").then((m) => ({ default: m.ClubFeed })));

export default function ClubIndex() {
  const bare = useBareInvite();
  const { current, config } = useCurrentClub();
  if (bare) {
    return (
      <Suspense fallback={<Splash />}>
        <InviteScreen />
      </Suspense>
    );
  }
  if (!current || !config) return <Bones spec="C201 C201" />;
  if (!config.modules.includes("social")) return <Navigate to="/c/$club/play" params={{ club: current.slug }} replace />;
  return (
    <Suspense fallback={<Bones spec="C201 C201" />}>
      <ClubFeed club={current.slug} />
    </Suspense>
  );
}
