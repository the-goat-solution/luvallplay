// Community's frame (docs/design/app-restructure): the page's title, the person's own picture on the right (the way
// to their profile: all their posts and their listings), and the two tabs, Posts (/community) and Marketplace
// (/market). Each tab's screen draws this at its top and wraps the rest in the tab's panel, so the frame is the same
// on both and every old address (/market, a shared link) lands on its tab.
// - Only one of the two for this person (a club without Social, or without the Marketplace): no tabs, just the title.
// - No Community profile yet (Social off, or not joined): the picture leads to Me, where their listings are.
import type { ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { hub } from "@luvallplay/i18n/hub";
import { useSession, useT } from "../../hooks.tsx";
import { navV2Enabled } from "../../lib/nav-flag.ts";
import { useNs } from "../../lib/ns-words.ts";
import { Picture } from "../../components/Picture.tsx";
import { TabPanel, Tabs } from "../../components/Tabs.tsx";
import { hubTabs, type HubTab } from "../../lib/hub.ts";
import { useMarketMe } from "../market/data.ts";
import { useSocialMe } from "../social/data.ts";
import { personInitials } from "../social/logic.ts";
import "../../styles/social.css";

export type { HubTab };
const BASE = "community";
const HREF: Record<HubTab, string> = { posts: "/community", marketplace: "/market" };

export function HubHead({ tab }: { tab: HubTab }) {
  const t = useT(null);
  const w = useNs("hub", hub);
  const navigate = useNavigate();
  const session = useSession();
  const social = useSocialMe();
  const market = useMarketMe();
  const profile = social.state === "on" ? (social.data?.profile ?? null) : null;
  const player = session.data?.player;
  const name = profile?.displayName ?? [player?.firstName, player?.lastName].filter(Boolean).join(" ");
  const tabs = hubTabs(social.state !== "off", market.state !== "off", tab);
  const picture = <Picture className="social-avatar" src={profile?.avatarUrl ?? player?.avatarUrl} initials={personInitials(name)} />;
  return (
    <>
      <div className="social-title hub-title">
        <h1 tabIndex={-1}>{t("nav_community")}</h1>
        {profile ? (
          <Link to="/community/people/$id" params={{ id: profile.publicId }} className="hub-me" aria-label={t("nav_profile")} title={t("nav_profile")}>
            {picture}
          </Link>
        ) : (
          <Link to={navV2Enabled() ? "/me" : "/profile"} className="hub-me" aria-label={t("nav_profile")} title={t("nav_profile")}>
            {picture}
          </Link>
        )}
      </div>
      {tabs.length > 1 && (
        <Tabs
          base={BASE}
          label={w("tabs_label")}
          current={tab}
          tabs={tabs.map((id) => ({ id, label: w(id === "posts" ? "tab_posts" : "tab_market"), href: HREF[id] }))}
          onChoose={(id) => void navigate({ to: HREF[id], replace: true, resetScroll: false })}
        />
      )}
    </>
  );
}

/** The tab's own content, named by its tab (a plain block when there are no tabs to name it). */
export function HubPanel({ tab, children }: { tab: HubTab; children: ReactNode }) {
  const social = useSocialMe();
  const market = useMarketMe();
  if (hubTabs(social.state !== "off", market.state !== "off", tab).length < 2) return <div className="stack tab-panel">{children}</div>;
  return <TabPanel base={BASE} id={tab}>{children}</TabPanel>;
}
