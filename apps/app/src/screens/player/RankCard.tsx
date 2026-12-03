// The Player tab's rank: points, league step, how far to the next rank, the
// split by source and, in the same card, the kit bag as one strip of small
// pictures; then the achievements as a dense grid of badges (each with its
// one-off WP bonus), and the ladder around the person's own tier. With the
// ladder's own pictures, as on the website.
import { lazy, Suspense, useLayoutEffect, useRef, useState } from "react";
import { AchievementIcon, RankIcon } from "../../components/RankIcon.tsx";
import { ACHIEVEMENTS, ITEMS, LADDER, LEAGUES, TOP_INDEX, nextRank, type AchievementKey } from "@luvallplay/core/ranks";
import type { ArenaState } from "../arena/data.ts";
import { useArenaT } from "../arena/words.ts";
import { InfoTip } from "../../components/InfoTip.tsx";
import { useCurrentClub, useSession, useT } from "../../hooks.tsx";
import { Dialog } from "../../components/Dialog.tsx";
import { Icon } from "../../components/Icon.tsx";
import { LazyShareRank } from "../leaderboard/LazyShareRank.tsx";
import { kitStrip, ladderWindow } from "./ladder.ts";
import "../../styles/rank-card.css";

const AchievementSheet = lazy(() => import("./AchievementSheet.tsx").then((m) => ({ default: m.AchievementSheet })));

type Me = NonNullable<ArenaState["me"]>;
/** The kit bag's picked item: a ladder index, or the "+N" tail. */
type Picked = number | "more";

export function RankCard({ me, locale }: { me: Me; locale: string }) {
  const { t, rank: name, lang } = useArenaT();
  const app = useT(useCurrentClub().config);
  const r = me.rank;
  const current = LADDER[r.shown];
  const next = nextRank(Math.min(r.earned, LADDER.length - 1));
  const kit = kitStrip(r.earned, LADDER.length);
  // The latest item earned is picked to start with, so the caption always says something useful.
  const [picked, setPicked] = useState<Picked>(r.earned);
  const [sharing, setSharing] = useState(false);
  const [opened, setOpened] = useState<AchievementKey | null>(null);
  const myId = useSession().data?.player.id ?? null;
  const strip = useRef<HTMLUListElement>(null);
  // A long bag starts scrolled to its end, on a whole item: the first picture in view is never cut at the card's edge.
  // The strip gets a little room after its last item so the scroll can stop on an item boundary.
  useLayoutEffect(() => {
    const el = strip.current;
    if (!el) return;
    el.style.paddingRight = "";
    const max = el.scrollWidth - el.clientWidth;
    if (max <= 0) return;
    const pad = parseFloat(getComputedStyle(el).paddingLeft || "0");
    const box = el.getBoundingClientRect();
    const starts = Array.from(el.children, (li) => li.getBoundingClientRect().left - box.left + el.scrollLeft - pad);
    const stop = starts.find((x) => x >= max - 0.5);
    if (stop === undefined) return void (el.scrollLeft = max);
    el.style.paddingRight = `${parseFloat(getComputedStyle(el).paddingRight || "0") + (stop - max)}px`;
    el.scrollLeft = stop;
  }, [r.earned]);

  const fromAch = r.wpAchievements ?? 0;
  const earnedCount = ACHIEVEMENTS.filter((a) => me.achievements[a.key]).length;
  const earnedWp = ACHIEVEMENTS.reduce((s, a) => (me.achievements[a.key] ? s + a.wp : s), 0);
  const top = LADDER[TOP_INDEX];

  const caption = (() => {
    if (picked === "more") return <span>{app("rc_kit_more_caption", { n: kit.more, name: name(top.index), wp: top.wp })}</span>;
    const item = LADDER[picked];
    const have = picked <= r.earned;
    return (
      <>
        <span className={`pill${have ? " pill-active" : ""}`}>{have ? app("rc_kit_earned") : app("rc_kit_next", { n: Math.max(0, item.wp - r.wpTotal) })}</span>
        <span className="kit-caption-name">{app("rc_kit_item", { name: name(picked), wp: item.wp })}</span>
      </>
    );
  })();

  return (
    <>
      <section className="card stack rank-card" aria-labelledby="rank-title">
        <h2 id="rank-title">{t("wp_title")}<InfoTip label={app("info_label")}>{t("how_body")}</InfoTip></h2>
        <div className="rank-hero">
          <RankIcon index={r.shown} tarnished={r.tarnishing} px={92} />
          <div className="stack-tight">
            <span className={`rank-name${r.tarnishing ? " tarnished" : ""}`}>{name(r.shown)}</span>
            <span className="muted small">{t("league_step", { league: LEAGUES[current.league][lang], s: current.step, n: current.steps })}</span>
            <span className="score-big">{t("wp_total", { n: r.wpTotal })}</span>
            {r.seat && (
              <span className="pill pill-active seat-pill">
                <RankIcon index={r.shown} seat={r.seat} px={20} />
                {t(r.seat === "alpha" ? "seat_alpha" : "seat_silver")}
              </span>
            )}
          </div>
        </div>
        {myId !== null && (
          <div>
            <button type="button" className="button button-small" aria-haspopup="dialog" onClick={() => setSharing(true)}>
              <Icon name="share" size={18} />
              {app("share_open")}
            </button>
          </div>
        )}
        <progress max={1} value={r.progress} aria-label={next ? t("to_next", { n: Math.max(0, next.wp - r.wpTotal), rank: name(next.index) }) : t("top")} />
        <p className="small">{next ? t("to_next", { n: Math.max(0, next.wp - r.wpTotal), rank: name(next.index) }) : t("top")}</p>
        {r.tarnishing && <p className="notice">{r.daysToSlip ? t("tarnishing", { d: r.daysToSlip }) : t("tarnishing_floor")}</p>}
        <dl className="stats stats-4 rc-sources">
          {([["wp_play_days", r.wpPlayDays], ["wp_rr", r.wpRoundRobin], ["wp_challenges", r.wpChallenges], ["wp_bonuses", r.wpBonuses]] as const).map(([k, v]) => (
            <div key={k} className="stat">
              <dt>{t(k)}</dt>
              <dd>
                <span className="stat-value">{v}</span>
                {k === "wp_bonuses" && fromAch > 0 && <span className="rc-source-note">{fromAch === v ? app("rc_wp_all_from_ach") : app("rc_wp_from_ach", { n: fromAch })}</span>}
              </dd>
            </div>
          ))}
        </dl>

        <div className="rc-kit" role="group" aria-labelledby="kit-title">
          <h3 id="kit-title" className="rc-sub">
            {t("kit_bag")}
            <span className="rc-count">{app("rc_kit_count", { n: r.earned + 1, total: LADDER.length })}</span>
            <InfoTip label={app("info_label")}>{t("kit_bag_body")}</InfoTip>
          </h3>
          <ul className="kit kit-strip" ref={strip}>
            {kit.shown.map((i) => (
              <li key={i}>
                <button type="button" className={`kit-item${i > r.earned ? " locked" : ""}${i === r.earned ? " kit-latest" : ""}`} aria-pressed={picked === i} onClick={() => setPicked(i)}>
                  <RankIcon index={i} px={40} />
                </button>
              </li>
            ))}
            {kit.more > 0 && (
              <li>
                <button type="button" className="kit-item kit-more" aria-pressed={picked === "more"} aria-label={app("rc_kit_more_label", { n: kit.more })} onClick={() => setPicked("more")}>
                  +{kit.more}
                </button>
              </li>
            )}
          </ul>
          <p className="kit-caption small" aria-live="polite">{caption}</p>
        </div>
      </section>
      {sharing && myId !== null && (
        <Dialog label={app("share_title")} onClose={() => setSharing(false)} className="share-card">
          <LazyShareRank id={myId} onClose={() => setSharing(false)} />
        </Dialog>
      )}
      <section className="card stack rc-ach" aria-labelledby="ach-title">
        <div className="rc-ach-head">
          <h2 id="ach-title">{t("achievements")}</h2>
          <span className="muted small">
            {app("rc_ach_count", { n: earnedCount, total: ACHIEVEMENTS.length })}
            {earnedWp > 0 && <> · {app("rc_ach_wp_earned", { n: earnedWp })}</>}
          </span>
        </div>
        <ul className="achievements ach-grid">
          {ACHIEVEMENTS.map((a) => {
            const when = me.achievements[a.key];
            return (
              <li key={a.key} className={when ? "earned" : "locked"}>
                <button
                  type="button"
                  className="ach-tile"
                  aria-haspopup="dialog"
                  aria-label={app(when ? "rc_ach_label_earned" : "rc_ach_label_locked", { name: a[lang], wp: a.wp })}
                  onClick={() => setOpened(a.key)}
                >
                  <AchievementIcon kind={a.key} px={40} />
                  <span className="ach-name">{a[lang]}</span>
                  <span className="ach-wp-badge">{app("rc_ach_wp", { n: a.wp })}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      {opened && (
        <Suspense fallback={null}>
          <AchievementSheet kind={opened} earned={me.achievements[opened]} progress={me.progress} player={me.name} locale={locale} onClose={() => setOpened(null)} />
        </Suspense>
      )}
    </>
  );
}

export function RankLadder({ me }: { me: Me | null }) {
  const { t, lang } = useArenaT();
  const app = useT(useCurrentClub().config);
  const tiers = LADDER.filter((r, i) => i === 0 || LADDER[i - 1].item !== r.item);
  const mine = me ? LADDER[me.rank.shown].item : null;
  // Two tiers above and two below the person's own; the next three for a beginner, the three below for the top.
  const [from, to] = ladderWindow(tiers.length, tiers.findIndex((r) => r.item === mine));
  const shown = tiers.slice(from, to);
  return (
    <section className="card stack" aria-labelledby="ladder-title">
      <h2 id="ladder-title">{t("ranks_title")}<InfoTip label={app("info_label")}>{t("ranks_sub")}</InfoTip></h2>
      <ol className="rows ladder">
        {[...shown].reverse().map((r) => (
          <li key={r.index} className={`row${r.item === mine ? " ladder-here" : ""}`} aria-current={r.item === mine ? "true" : undefined}>
            <RankIcon index={r.index} px={34} />
            <span className="row-text">
              <strong>{ITEMS[r.item][lang]}</strong>
              <span className="muted small">{r.wp > 0 ? t("ranks_from", { n: r.wp }) : t("ranks_start")}</span>
            </span>
            {r.item === mine && <span className="pill pill-active">{t("ranks_you_here")}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}
