// The Marketplace rules (/market/rules), to read again after joining: from
// Browse, My listings and Settings (as Social's /community/rules). The
// version is the one market.me names; someone who joined under older rules
// is offered to agree again.
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { PageSkeleton } from "../../components/Skeleton.tsx";
import { MarketGate } from "./Gate.tsx";
import { RulesText } from "./JoinMarket.tsx";
import { useMarketT } from "./words.ts";
import { navV2 } from "../../lib/nav-v2-load.ts";

export default function MarketRulesScreen() {
  const { t } = useMarketT();
  return (
    <MarketGate need="access" skeleton={<PageSkeleton />}>
      {(me) => (
        <section className="screen stack market" data-screen="nav_market" data-state="ready" data-testid="market-rules">
          {/* The new navigation's top bar has Back. */}
          {!navV2 && (
            <Link to="/market" search={{}} className="back">
              <Icon name="chevronLeft" size={20} />
              {t("back_to_market")}
            </Link>
          )}
          <div className="card stack">
            <h1 className="title">{t("rules_title")}</h1>
            <p className="muted small">{t("rules_version_line", { version: me.rulesVersion })}</p>
            <RulesText t={t} />
            {me.member && !me.rulesCurrent && (
              <div>
                <Link to="/market/$id" params={{ id: "join" }} className="button button-primary">{t("preview_rules_open")}</Link>
              </div>
            )}
          </div>
        </section>
      )}
    </MarketGate>
  );
}
