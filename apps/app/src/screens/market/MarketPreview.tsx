// Home's "From players" card (Marketplace plan, Task 7; docs/design/
// home-makeover.md §3.5, §4, §5), in the "Across Luvallplay" area, after
// the club area and its shop. Self-contained, for Home to place:
// - no Marketplace (or suspended): nothing at all, not even the area;
// - access, not joined: one sentence and Join; joined under older rules:
//   that the rules changed, and Read the new rules;
// - joined, nothing listed: "Nothing listed near you yet" and Sell something;
// - otherwise the 4 newest listings for the person's sports, as tiles in a
//   row (scrolling sideways on a phone), then Browse the market and Sell
//   something. Club listings aren't among them: they are the person's own
//   clubs' (the club shop is just above); Browse has them, with the badge;
// - loading: the area's heading and the card's own shape; a failure:
//   LoadError compact under the heading.
// The area wears Luvallplay's look (HomeArea kind="across"), whatever the club's.
import { useId, type ComponentType, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { LoadError } from "../../components/LoadError.tsx";
import { useBrowse, useMarketMe } from "./data.ts";
import { ListingCard } from "./ListingCard.tsx";
import { useMarketT } from "./words.ts";
import "../../styles/market.css";

const SHOWN = 4;

/** `Area`: Home's "Across Luvallplay" area (components/HomeArea.tsx), passed in so this chunk doesn't split it from Home's. */
export function MarketPreview({ Area }: { Area: ComponentType<{ kind: "across"; children: ReactNode }> }) {
  const { t } = useMarketT();
  const titleId = useId();
  const me = useMarketMe();
  const joined = me.state === "on";
  const browse = useBrowse({}, joined);

  if (me.state === "off" || me.state === "suspended") return null;
  const area = (children: ReactNode) => <Area kind="across">{children}</Area>;
  if (me.state === "error") return area(<LoadError compact onRetry={me.retry} />);
  if (joined && browse.isError && !browse.data) return area(<LoadError compact onRetry={() => void browse.refetch()} />);

  const head = (
    <div className="card-head">
      <h2 id={titleId}>{t("preview_title")}</h2>
      {joined && (
        <Link to="/market" search={{}} className="button button-quiet button-small">
          {t("preview_browse")}
        </Link>
      )}
    </div>
  );

  if (me.state === "loading" || (joined && !browse.data)) {
    return area(
      <section className="card stack market-preview" aria-labelledby={titleId} aria-busy="true">
        {head}
        <p className="visually-hidden" role="status">{t("loading")}</p>
        <ul className="strip market-strip" aria-hidden="true">
          {Array.from({ length: SHOWN }, (_, i) => <li key={i} className="market-tile-skeleton skeleton" />)}
        </ul>
      </section>,
    );
  }

  if (!joined) {
    const again = me.state === "rules";
    return area(
      <section className="card stack market-preview" aria-labelledby={titleId} data-testid="market-preview">
        {head}
        <p className="muted">{t(again ? "join_again_intro" : "preview_join_body")}</p>
        <div>
          <Link to="/market/$id" params={{ id: "join" }} className="button button-primary">{t(again ? "preview_rules_open" : "preview_join")}</Link>
        </div>
      </section>,
    );
  }

  // The newest for the person's sports: browse already keeps to their Marketplace clubs, whose sports they play.
  const listings = (browse.data?.pages[0]?.listings ?? []).filter((l) => !l.club).slice(0, SHOWN);
  return area(
    <section className="card stack market-preview" aria-labelledby={titleId} data-testid="market-preview">
      {head}
      {listings.length === 0 ? (
        <p className="muted"><strong>{t("preview_none")}</strong></p>
      ) : (
        <ul className="strip market-strip" tabIndex={0} aria-label={t("preview_strip_label")}>
          {listings.map((l) => (
            <li key={l.id}>
              <ListingCard listing={l} t={t} />
            </li>
          ))}
        </ul>
      )}
      <div>
        <Link to="/market/$id" params={{ id: "new" }} className="button">{t("preview_sell")}</Link>
      </div>
    </section>,
  );
}
