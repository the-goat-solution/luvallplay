// What every Social page asks first (social.me): without access nothing of
// Social shows and the address goes Home, as an address the app doesn't
// have does (router.tsx); not joined yet (or joined under older rules) goes
// to Join; suspended says so.
import type { ReactNode } from "react";
import { Navigate } from "@tanstack/react-router";
import { LoadError } from "../../components/LoadError.tsx";
import { useSocialMe } from "./data.ts";
import type { SocialMe } from "./logic.ts";
import { useSocialT } from "./words.ts";
import "../../styles/social.css";

export function SocialGate({ need, skeleton, children }: { need: "access" | "joined"; skeleton: ReactNode; children: (me: SocialMe) => ReactNode }) {
  const me = useSocialMe();
  switch (me.state) {
    case "off":
      return <Navigate to="/home" replace />;
    case "loading":
      return <>{skeleton}</>;
    case "error":
      return (
        <section className="screen stack" data-screen="nav_community" data-state="error">
          <LoadError onRetry={() => void me.refetch()} />
        </section>
      );
    case "suspended":
      return need === "access" ? <>{children(me.data as SocialMe)}</> : <Suspended me={me.data as SocialMe} />;
    case "join":
    case "rules":
      return need === "access" ? <>{children(me.data as SocialMe)}</> : <Navigate to="/community/join" replace />;
    default:
      return <>{children(me.data as SocialMe)}</>;
  }
}

export function Suspended({ me }: { me: SocialMe }) {
  const { t } = useSocialT();
  return (
    <section className="screen stack" data-screen="nav_community" data-state="suspended">
      <div className="card stack">
        <h1 className="title">{t("suspended_title")}</h1>
        <p>{me.safetyContact ? t("suspended_body", { email: me.safetyContact }) : t("suspended_body_plain")}</p>
      </div>
    </section>
  );
}

/** The loading shape of a Social page: its heading, then cards the size of posts. */
export function SocialSkeleton({ title, cards = 3 }: { title: string; cards?: number }) {
  const { t } = useSocialT();
  return (
    <section className="screen stack social" data-screen="nav_community" data-state="loading" aria-busy="true">
      <h1>{title}</h1>
      <p className="visually-hidden" role="status">{t("loading")}</p>
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} className="card skeleton social-post-skeleton" />
      ))}
    </section>
  );
}
