// /c/<club>: the club's invite or QR link, and (the new navigation, for a member) the club's page itself, which opens
// on Play (its posts are in Community: screens/social/ClubGroup.tsx). Which one is router.tsx's ShellRoute rule
// (hooks.tsx useBareInvite): the invite for someone signed out, someone not in the club, and everyone while the new
// navigation is off.
import { lazy, Suspense } from "react";
import { Navigate } from "@tanstack/react-router";
import { Splash } from "../../Frame.tsx";
import { useBareInvite, useCurrentClub } from "../../hooks.tsx";
import { Bones } from "../../components/Skeleton.tsx";

const InviteScreen = lazy(() => import("../Invite.tsx").then((m) => ({ default: m.InviteScreen })));

export default function ClubIndex() {
  const bare = useBareInvite();
  const { current } = useCurrentClub();
  if (bare) {
    return (
      <Suspense fallback={<Splash />}>
        <InviteScreen />
      </Suspense>
    );
  }
  if (!current) return <Bones spec="C201 C201" />;
  return <Navigate to="/c/$club/play" params={{ club: current.slug }} replace />;
}
