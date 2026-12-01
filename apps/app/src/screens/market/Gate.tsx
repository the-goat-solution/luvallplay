// What every Marketplace page asks first (market.me): without access nothing
// of the Marketplace shows and the address goes Home, as an address the app
// doesn't have does (router.tsx); not joined yet (or joined under older
// rules) goes to Join where the page needs a member; suspended says so.
import type { ReactNode } from "react";
import { Link, Navigate, useLocation } from "@tanstack/react-router";
import { LoadError } from "../../components/LoadError.tsx";
import { useT } from "../../hooks.tsx";
import { useMarketMe } from "./data.ts";
import type { MarketMe } from "./logic.ts";
import { useMarketT } from "./words.ts";
import "../../styles/market.css";

export function MarketGate({ need, skeleton, children }: { need: "access" | "joined"; skeleton: ReactNode; children: (me: MarketMe) => ReactNode }) {
  const me = useMarketMe();
  const path = useLocation({ select: (l) => l.pathname });
  switch (me.state) {
    case "off":
      return <Navigate to="/home" replace />;
    case "loading":
      return <>{skeleton}</>;
    case "error":
      return (
        <section className="screen stack" data-screen="nav_market" data-state="error">
          <LoadError onRetry={me.retry} />
        </section>
      );
    case "suspended":
      return <Suspended />;
    case "join":
    case "rules":
      return need === "access" ? <>{children(me.data as MarketMe)}</> : <Navigate to="/market/$id" params={{ id: "join" }} search={{ next: path } as never} replace />;
    default:
      return <>{children(me.data as MarketMe)}</>;
  }
}

/** Paused by a moderator: every market.* page answers 403 suspended, so this says that. */
export function Suspended() {
  const { t } = useMarketT();
  const app = useT();
  return (
    <section className="screen stack market" data-screen="nav_market" data-state="suspended">
      <div className="card stack">
        <h1 className="title">{t("suspended_title")}</h1>
        <p>{t("suspended_body")}</p>
        <div>
          <Link to="/home" className="button">{app("nav_home")}</Link>
        </div>
      </div>
    </section>
  );
}

/** A listing the person can't see, or that isn't there: the two read the same (the API answers both 404 not_found). */
export function Missing({ text }: { text: string }) {
  const { t } = useMarketT();
  return (
    <section className="screen stack market" data-screen="nav_market" data-state="missing">
      <div className="card stack empty-state">
        <h1 className="title" tabIndex={-1}>{text}</h1>
        <Link to="/market" className="button button-primary">{t("back_to_market")}</Link>
      </div>
    </section>
  );
}

/** The loading shape of a Marketplace page: its heading, then tiles the size of listings (or a form's card). */
export function MarketSkeleton({ title, kind = "grid" }: { title: string; kind?: "grid" | "card" }) {
  const { t } = useMarketT();
  return (
    <section className="screen stack market" data-screen="nav_market" data-state="loading" aria-busy="true">
      <h1>{title}</h1>
      <p className="visually-hidden" role="status">{t("loading")}</p>
      {kind === "grid" ? (
        <ul className="market-grid" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="market-tile-skeleton skeleton" />
          ))}
        </ul>
      ) : (
        <div className="card skeleton skeleton-tall" aria-hidden="true" />
      )}
    </section>
  );
}
