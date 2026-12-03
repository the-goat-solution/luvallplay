// The Player tab's rank: points, league step, how far to the next rank, the
// split by source, the kit bag and achievements; then the whole ladder. With
// the ladder's own pictures, as on the website.
import { lazy, Suspense, useState } from "react";
import { AchievementIcon, RankIcon } from "../../components/RankIcon.tsx";
import { ACHIEVEMENTS, ITEMS, LADDER, LEAGUES, nextRank, type AchievementKey } from "@luvallplay/core/ranks";
import type { ArenaState } from "../arena/data.ts";
import { useArenaT } from "../arena/words.ts";
import { InfoTip } from "../../components/InfoTip.tsx";
import { useCurrentClub, useSession, useT } from "../../hooks.tsx";
import { Dialog } from "../../components/Dialog.tsx";
import { Icon } from "../../components/Icon.tsx";
import { LazyShareRank } from "../leaderboard/LazyShareRank.tsx";

const AchievementSheet = lazy(() => import("./AchievementSheet.tsx").then((m) => ({ default: m.AchievementSheet })));

/** How many tiers the ladder shows below and above the person's own. */
const LADDER_REACH = 3;

type Me = NonNullable<ArenaState["me"]>;

export function RankCard({ me, locale }: { me: Me; locale: string }) {
  const { t, rank: name, lang } = useArenaT();
  const app = useT(useCurrentClub().config);
  const r = me.rank;
  const current = LADDER[r.shown];
  const next = nextRank(Math.min(r.earned, LADDER.length - 1));
  const kit = LADDER.slice(0, Math.min(LADDER.length, r.earned + 4));
  const [picked, setPicked] = useState<number | null>(null);
  const [sharing, setSharing] = useState(false);
  const [opened, setOpened] = useState<AchievementKey | null>(null);
  const myId = useSession().data?.player.id ?? null;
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
        <dl className="stats stats-4">
          {([["wp_play_days", r.wpPlayDays], ["wp_rr", r.wpRoundRobin], ["wp_challenges", r.wpChallenges], ["wp_bonuses", r.wpBonuses]] as const).map(([k, v]) => (
            <div key={k} className="stat"><dt>{t(k)}</dt><dd className="stat-value">{v}</dd></div>
          ))}
        </dl>
      </section>
      {sharing && myId !== null && (
        <Dialog label={app("share_title")} onClose={() => setSharing(false)} className="share-card">
          <LazyShareRank id={myId} onClose={() => setSharing(false)} />
        </Dialog>
      )}
      <section className="card stack" aria-labelledby="kit-title">
        <h2 id="kit-title">{t("kit_bag")}<InfoTip label={app("info_label")}>{t("kit_bag_body")}</InfoTip></h2>
        <ul className="kit">
          {kit.map((k) => (
            <li key={k.index}>
              <button type="button" className={`kit-item${k.index > r.earned ? " locked" : ""}`} aria-pressed={picked === k.index} onClick={() => setPicked(k.index)}>
                <RankIcon index={k.index} px={52} />
                <span className="small">{name(k.index)}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="muted small" aria-live="polite">{picked !== null ? `${name(picked)} · ${LADDER[picked].wp} WP` : ""}</p>
      </section>
      <section className="card stack" aria-labelledby="ach-title">
        <h2 id="ach-title">{t("achievements")}</h2>
        <ul className="achievements">
          {ACHIEVEMENTS.map((a) => {
            const when = me.achievements[a.key];
            return (
              <li key={a.key} className={when ? "earned" : "locked"}>
                <button type="button" className="ach-tile" aria-haspopup="dialog" onClick={() => setOpened(a.key)}>
                  <AchievementIcon kind={a.key} px={52} />
                  <strong>{a[lang]}</strong>
                  <span className="muted small">
                    {when ? new Date(`${when}T00:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : a.how[lang]}
                  </span>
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
  // Only the three tiers below and the three above the person's own (the first few for someone with none).
  const at = tiers.findIndex((r) => r.item === mine);
  const shown = at < 0 ? tiers.slice(0, 2 * LADDER_REACH + 1) : tiers.slice(Math.max(0, at - LADDER_REACH), at + LADDER_REACH + 1);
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
