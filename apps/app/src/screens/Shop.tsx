// The club shop, opened out from Home's strip (docs/design/home-makeover.md
// §4): every product as a full card (photos, fit, sizes, pay by card or
// reserve for cash) and your orders, exactly as Home showed them before
// (shop/ShopSection.tsx). One of Home's pages: with several clubs, one
// section per club, or the club in ?club=. A tile's #product-<id> is
// scrolled to once the products are there. No shop: Home.
import { useEffect } from "react";
import { Link, Navigate, useLocation, useParams, useSearch } from "@tanstack/react-router";
import { ClubScopeProvider, useClubConfigs, useClubs, useCurrentClub, useT } from "../hooks.tsx";
import { Icon } from "../components/Icon.tsx";
import { ShopSection } from "./shop/ShopSection.tsx";
import { Bones } from "../components/Skeleton.tsx";
import { useSkeleton } from "../lib/skeleton-timing.ts";

/** Brings the product asked for into view once its card exists (the shop arrives after the page). */
function useScrollToHash(hash: string) {
  useEffect(() => {
    if (!hash) return;
    let frame = 0;
    let tries = 0;
    const look = () => {
      const el = document.getElementById(hash);
      if (el) (el.closest("article") ?? el).scrollIntoView({ block: "start" });
      else if (tries++ < 120) frame = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [hash]);
}

export default function ShopScreen() {
  const clubs = useClubs().data?.clubs ?? null;
  const configs = useClubConfigs(clubs);
  const { config } = useCurrentClub();
  // The club: ?club= on /shop, or a club page's own (/c/<club>/shop).
  const search = { club: (useSearch({ strict: false }) as { club?: string }).club ?? (useParams({ strict: false }) as { club?: string }).club };
  const hash = useLocation({ select: (l) => l.hash });
  const several = (clubs?.length ?? 0) > 1;
  const t = useT(several ? null : config);
  useScrollToHash(hash);
  const known = clubs !== null && configs.every(Boolean);
  const phase = useSkeleton(!known);
  const withShop = (clubs ?? []).filter((c, i) => configs[i]?.modules.includes("shop") && (!several || !search.club || c.slug === search.club));
  if (known && withShop.length === 0) return <Navigate to="/home" replace />;
  return (
    <div className="screen" data-screen="shop" data-state={known ? "ready" : "loading"}>
      <h1 className="page-title">{t("shop_title")}</h1>
      <p className="muted small">{t("shop_sub")}</p>
      {!known || phase === 1 ? (
        <Bones page="shop" />
      ) : several ? (
        withShop.map((c) => (
          <ClubScopeProvider key={c.slug} club={c}>
            <ShopSection />
          </ClubScopeProvider>
        ))
      ) : (
        <ShopSection head={false} />
      )}
    </div>
  );
}
