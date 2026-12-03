// Home's two areas (docs/design/home-makeover.md §3.5): "Your club", under
// the club's mark and name, and "Across Luvallplay", under Luvallplay's mark,
// for what isn't one club's (From players, later ratings). An area is a
// landmark with its heading and no box of its own (no cards in cards); it
// isn't there at all while it has nothing in it (no "coming soon").
//
// Its look: `look` dresses the club area in that club's colours (Home for
// several clubs, narrowed to one); the Luvallplay area always wears
// Luvallplay's, whatever the page's, through the same [data-look-scope]
// mechanism as GetTheApp.tsx (the CSP allows no inline styles, so the tokens
// are set from an effect).
import { Children, useEffect, useId, useRef, type ReactNode } from "react";
import { useMode, useT, type Club, type ClubConfig } from "../hooks.tsx";
import { areaShown } from "../lib/home.ts";
import { themeVars, type Mode } from "../lib/theme.ts";
import { LuvallplayMark } from "../Frame.tsx";
import { ClubBadge } from "./ClubTag.tsx";
import { Link } from "@tanstack/react-router";
import { navV2Enabled } from "../lib/nav-flag.ts";

/** The club area's heading: with the new navigation (lib/nav-flag.ts) it opens the club's page. */
function ClubHeading({ club, children }: { club: Club; children: ReactNode }) {
  if (!navV2Enabled()) return <>{children}</>;
  return (
    <Link to="/c/$club" params={{ club: club.slug }} className="home-area-link">
      {children}
    </Link>
  );
}

type ClubArea = { kind: "club"; clubs: { club: Club; config: ClubConfig | null }[]; look?: ClubConfig | null };
type AcrossArea = { kind: "across" };

function useLookVars(kind: "club" | "across", look: ClubConfig | null | undefined, mode: Mode, shown: boolean) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !shown) return;
    let set: string[] = [];
    let live = true;
    const apply = (vars: Record<string, string>) => {
      if (!live) return;
      for (const [name, value] of Object.entries(vars)) el.style.setProperty(name, value);
      set = Object.keys(vars);
    };
    if (kind === "across") void import("../lib/luvallplay-look.ts").then((m) => apply(m.luvallplayVars(mode)));
    else if (look) apply(themeVars(look.theme[mode]));
    return () => {
      live = false;
      for (const name of set) el.style.removeProperty(name);
    };
  }, [kind, look, mode, shown]);
  return ref;
}

export function HomeArea(props: (ClubArea | AcrossArea) & { children: ReactNode }) {
  const t = useT();
  const mode = useMode();
  const id = useId();
  const look = props.kind === "club" ? props.look : null;
  const shown = areaShown(Children.toArray(props.children));
  const ref = useLookVars(props.kind, look, mode, shown);
  if (!shown) return null;
  const scoped = props.kind === "across" || !!look;
  return (
    <section ref={ref} className={`home-area home-area-${props.kind}`} aria-labelledby={id} data-look-scope={scoped ? "" : undefined}>
      <h2 className="section-title home-area-head" id={id}>
        {props.kind === "across" ? (
          <>
            <LuvallplayMark size={16} brand />
            <span>{t("home_across")}</span>
          </>
        ) : props.clubs.length === 0 ? (
          <span>{t("home_your_club")}</span>
        ) : props.clubs.length === 1 ? (
          <ClubHeading club={props.clubs[0].club}>
            <ClubBadge club={props.clubs[0].club} config={props.clubs[0].config} />
            <span>
              {props.clubs[0].club.name}
              <span className="visually-hidden">, {t("home_your_club")}</span>
            </span>
          </ClubHeading>
        ) : (
          <>
            <span className="home-area-badges">
              {props.clubs.slice(0, 3).map((c) => <ClubBadge key={c.club.slug} club={c.club} config={c.config} />)}
            </span>
            <span>{t("home_your_clubs")}</span>
          </>
        )}
      </h2>
      {props.children}
    </section>
  );
}

/**
 * The club area's cards: on a phone one column, the club feed first (what the
 * club is saying, right under the status card), then the play days and the
 * shop; with more room two columns, the feed on the wider left and the play
 * days and the shop beside it. A column with nothing in it (a club without
 * Social) isn't kept: the other takes the width (.me-grid:has(> .stack:empty)).
 */
export function AreaColumns({ compact, days, feed, shop }: { compact: boolean; days: ReactNode; feed: ReactNode; shop: ReactNode }) {
  if (compact) {
    return (
      <>
        {feed}
        {days}
        {shop}
      </>
    );
  }
  return (
    <div className="me-grid">
      <div className="stack">{feed}</div>
      <div className="stack">
        {days}
        {shop}
      </div>
    </div>
  );
}
