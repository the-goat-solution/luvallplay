// What every Social page asks first (social.me): without access nothing of
// Social shows and the address goes Home, as an address the app doesn't
// have does (router.tsx); not joined yet (or joined under older rules) goes
// to Join; suspended says so.
import type { ReactNode } from "react";
import { Link, Navigate, useRouter } from "@tanstack/react-router";
import { LoadError } from "../../components/LoadError.tsx";
import { useSocialMe } from "./data.ts";
import type { SocialMe } from "./logic.ts";
import { useSocialT } from "./words.ts";
import { goesBack } from "../../lib/back.ts";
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
          <LoadError onRetry={me.retry} />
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

/**
 * Paused by a moderator: the club feed's pages are closed (social.* answers
 * 403 suspended), so this says that, and where to go: Settings' blocked
 * people and safety contact still work (blocking and reporting don't close).
 */
export function Suspended({ me }: { me: SocialMe }) {
  const { t } = useSocialT();
  return (
    <section className="screen stack" data-screen="nav_community" data-state="suspended">
      <div className="card stack">
        <h1 className="title">{t("suspended_title")}</h1>
        <p>{me.safetyContact ? t("suspended_body", { email: me.safetyContact }) : t("suspended_body_plain")}</p>
        <div>
          <Link to="/profile" hash="blocked-people" className="button">{t("suspended_settings")}</Link>
        </div>
      </div>
    </section>
  );
}

/** Something the person can't see, or that isn't there: the two read the same (Review Focus 6). */
export function Missing({ text }: { text: string }) {
  const router = useRouter();
  const { t } = useSocialT();
  return (
    <section className="screen stack social" data-screen="nav_community" data-state="missing">
      <div className="card stack empty-state">
        <h1 className="title">{text}</h1>
        <Link to="/community" onClick={goesBack(router, "/community")} className="button button-primary">{t("back_to_feed")}</Link>
      </div>
    </section>
  );
}
