// Me (the new navigation's last tab, lib/nav-flag.ts): who you are and everything that is yours, in one screen
// (screens/Profile.tsx): your picture and name, the way to My stats (/me/stats, screens/Stats.tsx), then tabs:
// Overview (how you play, memberships, photos, family, your clubs' pages), Posts and Listings. /profile lands here,
// /player on My stats; an old link to /me#stats goes on to My stats.
import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import ProfileScreen from "./Profile.tsx";

export default function MeTab() {
  const navigate = useNavigate();
  useEffect(() => {
    if (window.location.hash === "#stats") void navigate({ to: "/me/stats", replace: true });
  }, [navigate]);
  return <ProfileScreen />;
}
