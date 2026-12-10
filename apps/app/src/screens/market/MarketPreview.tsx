// Home's "Marketplace highlights" (docs/design/app-restructure): up to six listings from the person's Marketplace
// clubs as tiles in a row (scrolling sideways on a phone), those with a photo first, then the newest, and "Show all",
// which opens Community's Marketplace tab. Self-contained, for Home to place:
// - no Marketplace (or suspended), a failure, or nothing listed: nothing at all. Home is for what there is to see;
//   selling and joining start in the Marketplace itself;
// - access but not joined (or the rules changed): the same tiles. A listing can be read by anyone with access;
//   asking, buying and selling lead through the Marketplace's own join step (screens/market/Gate.tsx);
// - loading: nothing held (whether there is anything to show isn't known yet), unless this device already has the
//   listings, in which case they are shown at once.
import { useId } from "react";
import { Link } from "@tanstack/react-router";
import { hub } from "@luvallplay/i18n/hub";
import { useT } from "../../hooks.tsx";
import { useNs } from "../../lib/ns-words.ts";
import { useBrowse, useMarketMe } from "./data.ts";
import { ListingCard } from "./ListingCard.tsx";
import { highlightListings } from "./logic.ts";
import { useMarketT } from "./words.ts";
import "../../styles/market.css";

const SHOWN = 6;

export function MarketPreview() {
  const { t } = useMarketT();
  const app = useT(null);
  const w = useNs("hub", hub);
  const titleId = useId();
  const me = useMarketMe();
  const access = me.state === "on" || me.state === "join" || me.state === "rules";
  const browse = useBrowse({}, access);
  if (!access) return null;
  const listings = highlightListings(browse.data?.pages[0]?.listings ?? [], SHOWN);
  if (listings.length === 0) return null;
  return (
    <section className="card stack market-preview" aria-labelledby={titleId} data-testid="market-preview">
      <div className="card-head">
        <h2 id={titleId}>{w("home_market")}</h2>
        <Link to="/market" search={{}} className="button button-quiet button-small">
          {app("home_see_all")}
        </Link>
      </div>
      <ul className="strip market-strip" tabIndex={0} aria-label={w("home_market_strip")}>
        {listings.map((l) => (
          <li key={l.id}>
            <ListingCard listing={l} t={t} brief />
          </li>
        ))}
      </ul>
    </section>
  );
}
