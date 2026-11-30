// My profile's way into the Marketplace: "My listings", for someone with it.
// Fetched only for someone with a Marketplace club (LazyEntry.tsx).
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { useMarketMe } from "./data.ts";
import { useMarketT } from "./words.ts";

export function MarketEntry() {
  const { t } = useMarketT();
  const me = useMarketMe();
  if (me.state !== "on" && me.state !== "join" && me.state !== "rules") return null;
  return (
    <Link to="/market/$id" params={{ id: "mine" }} className="card row" data-entry="market">
      <span className="row-text">
        <strong>{t("my_listings")}</strong>
        <span className="muted small">{t("my_listings_sub")}</span>
      </span>
      <Icon name="chevronRight" size={20} />
    </Link>
  );
}
