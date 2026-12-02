// The Marketplace's pages: /market (Browse), and /market/<id>, a listing's
// page (its edit form with ?edit=1) or one of /market/new, /market/mine,
// /market/join, /market/rules. The router knows
// two addresses and this one small chunk, so the app's first screen carries
// none of the pages' own code or lists of chunks; each page is still its own
// chunk, fetched when it opens.
import { lazy, Suspense } from "react";
import { Navigate, useParams, useSearch } from "@tanstack/react-router";
import { useClubConfigStates, useClubs } from "../../hooks.tsx";
import { PageSkeleton } from "../../components/Skeleton.tsx";

const Browse = lazy(() => import("./Browse.tsx"));
const ListingForm = lazy(() => import("./ListingForm.tsx"));
const MyListings = lazy(() => import("./MyListings.tsx"));
const JoinMarket = lazy(() => import("./JoinMarket.tsx"));
const ListingDetail = lazy(() => import("./ListingDetail.tsx"));
const EditListing = lazy(() => import("./EditListing.tsx"));
const MarketRules = lazy(() => import("./MarketRules.tsx"));

/** Home's "From players" card, loaded through this small chunk too: Home's own chunk then names one file, not the card's every chunk. */
export const loadMarketPreview = () => import("./MarketPreview.tsx");

export default function MarketPage() {
  const { id = "" } = useParams({ strict: false }) as { id?: string };
  const { edit } = useSearch({ strict: false }) as { edit?: unknown };
  // Without the Marketplace in any of the person's clubs: Home, before any page's code is fetched
  // (each page's own gate asks market.me; a club whose config can't be read is left to it to say so).
  const clubs = useClubs().data?.clubs ?? null;
  const { configs, failed } = useClubConfigStates(clubs);
  const on = configs.some((c) => !!c?.modules.includes("marketplace"));
  if (!on && !failed) return clubs !== null && configs.every((c) => c !== null) ? <Navigate to="/home" replace /> : null;
  const Screen = id === "" ? Browse : id === "new" ? ListingForm : id === "mine" ? MyListings : id === "join" ? JoinMarket : id === "rules" ? MarketRules : edit ? EditListing : ListingDetail;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Screen />
    </Suspense>
  );
}
