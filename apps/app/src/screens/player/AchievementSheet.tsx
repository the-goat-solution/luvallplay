// One achievement, opened from the Player tab: the badge large, what it is, how
// it is earned, when it was (or how far on the person is), and, for a badge they
// have, "Share". A sheet from the bottom on a phone, a dialog on a wide screen
// (components/Dialog.tsx). Loaded only when a badge is tapped (LazyAchievement
// in RankCard.tsx); the picture and Social's posting come later still, on
// "Share" (AchievementShare.tsx).
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ACHIEVEMENTS, type AchievementKey } from "@luvallplay/core/ranks";
import { AchievementIcon } from "../../components/RankIcon.tsx";
import { Dialog } from "../../components/Dialog.tsx";
import { Icon } from "../../components/Icon.tsx";
import { useCurrentClub, useT } from "../../hooks.tsx";
import "../../styles/achievement.css";
import { earnedDate, progressOf, type AchievementProgress } from "../../lib/achievement-share.ts";
import { useArenaT } from "../arena/words.ts";
import { describeKey, progressKey } from "./achievement-copy.ts";
import { useAchT } from "./useAchT.ts";

const AchievementShare = lazy(() => import("./AchievementShare.tsx").then((m) => ({ default: m.AchievementShare })));

export function AchievementSheet({ kind, earned, progress, player, locale, onClose }: {
  kind: AchievementKey;
  /** The day it was earned ("2026-11-02"), if it was. */
  earned: string | undefined;
  progress: Partial<Record<string, AchievementProgress>> | undefined;
  player: string;
  locale: string;
  onClose: () => void;
}) {
  const { t, lang } = useAchT();
  const app = useT(useCurrentClub().config);
  const { t: arena } = useArenaT();
  const [sharing, setSharing] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const opened = useRef(false);
  // Coming back from sharing, focus goes to the badge's name, not to the page behind.
  useEffect(() => {
    if (opened.current && !sharing) heading.current?.focus();
    if (sharing) opened.current = true;
  }, [sharing]);
  const a = ACHIEVEMENTS.find((x) => x.key === kind)!;
  const name = a[lang];
  const date = earned ? earnedDate(earned, locale) : null;
  const prog = progressOf(kind, earned, progress);

  return (
    <Dialog label={sharing ? t("share_title") : name} onClose={onClose} className="ach-sheet sheet">
      {sharing && earned && date ? (
        <Suspense fallback={<div className="share-rank-wait" aria-busy="true" />}>
          <AchievementShare kind={kind} name={name} how={a.how[lang]} player={player} date={date} onBack={() => setSharing(false)} onClose={onClose} />
        </Suspense>
      ) : (
        <div className="stack ach-detail" data-state={earned ? "earned" : "locked"}>
          <div className="ach-top">
            <span className="ach-badge-art"><span className={earned ? undefined : "ach-dim"}><AchievementIcon kind={kind} px={104} /></span></span>
            <button type="button" className="icon-button ach-close" aria-label={arena("card_close")} onClick={onClose}><Icon name="close" size={22} /></button>
          </div>
          <div className="ach-head">
            <h2 ref={heading} tabIndex={-1}>{name}</h2>
            <span className={`pill${earned ? " pill-active" : ""}`}>{earned && date ? t("earned_on", { date }) : t("locked")}</span>
          </div>
          <dl className="ach-facts">
            <div><dt>{t("what")}</dt><dd>{t(describeKey(kind))}</dd></div>
            <div><dt>{t("how")}</dt><dd>{a.how[lang]}</dd></div>
          </dl>
          {prog && (
            <div className="ach-progress">
              <progress max={prog.need} value={prog.have} aria-label={t("progress")} />
              <p className="small">{t(progressKey(kind), { have: prog.have, need: prog.need })}</p>
            </div>
          )}
          <p className="ach-wp">
            <span className={`pill${earned ? " pill-active" : ""}`}>{t("wp_badge", { n: a.wp })}</span>
            <span className="muted small">{t(earned ? "points_earned" : "points_once")}</span>
          </p>
          <div className="ach-actions">
            {earned && (
              <button type="button" className="button button-accent" onClick={() => setSharing(true)}>
                <Icon name="share" size={20} />
                {app("share_open")}
              </button>
            )}
            <button type="button" className="button button-quiet" onClick={onClose}>{arena("card_close")}</button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
