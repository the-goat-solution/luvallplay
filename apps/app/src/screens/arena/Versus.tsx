// The moment a challenge you're in is accepted, as on the website: the two
// pairs slide in, "VS" lands, then "Let's go" (seen, not shown again) or
// "Later" (a pill on the Arena brings it back). Which games were seen or put
// off is kept on this device.
import { useEffect, useRef } from "react";
import "../../styles/versus.css";
import { RankIcon } from "../../components/RankIcon.tsx";
import { focus } from "../../lib/focus.ts";
import { faces, isSingles, pairTitle, type Challenge, type Pair } from "./data.ts";
export { useVersus } from "./versus-store.ts";
import type { ArenaT } from "./words.ts";
import { Picture } from "../../components/Picture.tsx";

function Duo({ pair }: { pair: Pair }) {
  return (
    <div className="vs-duo">
      {faces(pair.players).map((p) => (
        <span key={p.id} className="vs-face">
          <Picture className="avatar" src={p.avatarUrl} initials={p.initials} />
          <RankIcon index={p.rank} px={28} className="vs-face-rank" />
        </span>
      ))}
    </div>
  );
}

export function Versus({ c, t, onGo, onLater }: { c: Challenge; t: ArenaT; onGo: () => void; onLater: () => void }) {
  const go = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    go.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onLater();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onLater]);
  // The splash is a whole screen of its own: the shell (and, on the iPhone app, the system's top bar and tabs,
  // which sit above the web view) steps aside while it shows. Otherwise the bar hides "Later" and the tabs hide "Let's go".
  const showing = !!c.accepting;
  useEffect(() => {
    if (!showing) return;
    focus.set(true);
    return () => focus.set(false);
  }, [showing]);
  if (!c.accepting) return null;
  const offer = c.mySide === "accepting" ? c.offer : null;
  return (
    <div className="vs-screen" role="dialog" aria-modal="true" aria-labelledby="vs-title" data-testid="versus">
      <button type="button" className="button button-small vs-later" onClick={onLater} aria-label={t("vs_minimize")}>
        {t("vs_minimize_short")}
      </button>
      <div className="vs-half vs-half-top">
        <Duo pair={c.posting} />
        <strong className="vs-who">{pairTitle(c.posting)}</strong>
        <span className="vs-sub">{t("vs_threw")}</span>
      </div>
      <div className="vs-half vs-half-bottom">
        <Duo pair={c.accepting} />
        <strong className="vs-who">{pairTitle(c.accepting)}</strong>
        <span className="vs-sub">{t("vs_took")}</span>
      </div>
      {/* On the seam between the two halves (styles/versus.css), never over a face. */}
      <div className="vs-seam" aria-hidden="true">
        <span className="vs-spark" />
        <div className="vs-big">{t("vs")}</div>
      </div>
      <div className="vs-foot stack-tight">
        <h2 id="vs-title" className="vs-kicker">{t("vs_accepted")}</h2>
        {isSingles(c) && <p className="vs-kicker">{t("singles_tag")}</p>}
        <p>{t("vs_body")}</p>
        {offer?.giantKiller && <p className="vs-kicker">{t("chip_gk")}</p>}
        <div>
          <button ref={go} type="button" className="button button-primary" onClick={onGo}>{t("vs_go")}</button>
        </div>
      </div>
    </div>
  );
}

/** "Your match is on · Open": the splash put off with Later. */
export function VersusPill({ c, t, onOpen }: { c: Challenge; t: ArenaT; onOpen: () => void }) {
  return (
    <p className="notice vs-pill">
      <strong>{t("vs_waiting")}</strong> · {c.accepting ? `${pairTitle(c.posting)} ${t("vs")} ${pairTitle(c.accepting)}` : pairTitle(c.posting)}{" "}
      <button type="button" className="button button-small" onClick={onOpen}>{t("vs_open")}</button>
    </p>
  );
}
