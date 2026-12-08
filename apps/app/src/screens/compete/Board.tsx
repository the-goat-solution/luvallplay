// Compete's board (build sheet N1, behind lib/nav-flag.ts: the new navigation's /leaderboard; today's is
// screens/Leaderboard.tsx, untouched). The scope (which club) is the one control above it (Shell.tsx CompeteBar). Here:
// one Filters button with the applied filters said in a line beside it (nothing hides behind a default), Clear, the
// points of the club for the period, and the viewer's own row always shown: in the list when it is on screen, pinned
// at the foot when it is not, with "Jump to me". The filters are the address's (lib/board-search.ts).
// The points' categories (All / Challenges / Play days / Round robin) are a group in the Filters sheet, said in the
// summary beside the button; while the list runs from the top tier down, a line where it steps into each rank tier
// (its icon, name and threshold) keeps the ranks apart.
import { lazy, Suspense, useEffect, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { ITEMS, LADDER, nextRank } from "@luvallplay/core/ranks";
import { boardSearch, queryOf } from "../../lib/board-search.ts";
import { activeFilters, applyDraft, cleared, needsPin, meState, sportOptions, windowOf, type Draft, type Query } from "../../lib/compete-board.ts";
import { useCurrentClub, useLang, useUiLang, useT } from "../../hooks.tsx";
import { localeOf } from "../../lib/format.ts";
import { useSkeleton } from "../../lib/skeleton-timing.ts";
import { useArenaT } from "../arena/words.ts";
import { useBoard, type Board, type BoardRow } from "../leaderboard/data.ts";
import { PlayerCard } from "../leaderboard/PlayerCard.tsx";
import { RankIcon } from "../../components/RankIcon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import { Meter, Stage } from "../../components/Stage.tsx";
import { Icon } from "../../components/Icon.tsx";
import { InfoTip } from "../../components/InfoTip.tsx";
import { useRatingsBoard, useRatingsT } from "../ratings/data.ts";
import { PERIOD_LABEL, SOURCE_LABEL, scopeName, sportLabel } from "./labels.ts";
import type { Scope } from "./Scope.tsx";
import { useMeRow } from "./useMeRow.ts";
import { useCompeteT } from "./words.ts";
import "../../styles/compete.css";
import { Picture } from "../../components/Picture.tsx";

// The sheet comes only when asked for: the first screen and this screen's own chunk don't carry it.
// Skill ratings (item 2.2): a card in a chunk of its own, drawn only where the club has the module.
const RatingsCard = lazy(() => import("../ratings/Card.tsx"));
// The rating board (ranked by skill rating, item 2.2) likewise: only a person who chose it loads it.
const RatingsView = lazy(() => import("./Ratings.tsx"));
const FiltersSheet = lazy(() => import("./FiltersSheet.tsx").then((m) => ({ default: m.FiltersSheet })));
// The scope control for the rating board (N1: Club, and the wider boards City, Country, World for people who turned them on).
const ScopeBar = lazy(() => import("./Scope.tsx"));

const tierOf = (index: number) => LADDER[Math.max(0, Math.min(LADDER.length - 1, index))].item;
/** The first step of a rank tier (the racket itself, before its kit add-ons): where its line on the board says it starts. */
const tierStart = (index: number) => LADDER.find((r) => r.item === tierOf(index))!;

function rangeTitle(b: Board, t: ReturnType<typeof useT>, locale: string): string {
  const r = b.range;
  if (r.period === "lifetime" || !r.start) return t("lb_lifetime");
  if (r.period === "year") return b.isCurrent ? `${t("lb_ytd")} ${r.key}` : r.key;
  if (r.period === "quarter") return r.key.replace(/^(\d{4})-(Q\d)$/, "$2 $1");
  return new Date(`${r.start}T00:00:00Z`).toLocaleDateString(locale, { timeZone: "UTC", month: "long", year: "numeric" });
}

export default function CompeteBoardScreen() {
  const { config } = useCurrentClub();
  const t = useT(config);
  const lang = useLang();
  const dateLang = useUiLang();
  const w = useCompeteT();
  const { rank } = useArenaT();
  const navigate = useNavigate({ from: "/leaderboard" });
  const q: Query = queryOf(boardSearch(useSearch({ from: "/shell/leaderboard" }) as Record<string, unknown>));
  // A filter or another period is the same page: Back leaves the board, never steps through what was chosen.
  const setQ = (next: Query) => void navigate({ search: boardSearch(next as Record<string, unknown>), replace: true });
  const [selected, setSelected] = useState<number | null>(null);
  const [filtering, setFiltering] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // Ranked by skill rating (item 2.2, only a club with the ratings module): its own board and filters, same screen.
  const ratingsOn = !!config?.modules.includes("ratings");
  const byRating = q.by === "rating" && ratingsOn;
  const board = useBoard({ source: q.source, period: q.period, ...(q.key ? { key: q.key } : {}) }, !byRating);
  // Which board of the rating board: the club's, or a wider one (N1). Held here, not in the address: a shared link opens the
  // club's board, and a wider board is for the person who turned them on.
  const [scope, setScope] = useState<Scope>("club");
  const scoped = byRating ? scope : "club";
  const ratingBoard = useRatingsBoard(q.discipline ?? "doubles", q.sport, byRating, scoped);
  // The answer decides what is offered: back to the club's board when wider boards are off for this person, or this one
  // has no people (another sport or format, or the person left).
  const here = ratingBoard.data;
  const refusedWide = (ratingBoard.error as { code?: string } | null)?.code === "not_opted_in";
  useEffect(() => {
    if (scoped === "club") return;
    if (refusedWide || (here && !ratingBoard.isPlaceholderData && (!here.global?.optedIn || !here.global.scopes.some((s) => s.scope === scoped)))) setScope("club");
  }, [scoped, refusedWide, here, ratingBoard.isPlaceholderData]);
  const b = board.data;
  const phase = useSkeleton(!b && !board.isError);
  const locale = localeOf(dateLang, config?.club.country ?? "");
  const rt = useRatingsT();
  const sports = sportOptions(config?.club.sports);

  // Your own row in the list, and whether it is on screen (the pinned row steps in when it is not). For a row below the
  // first fifty "Jump to me" shows the rest of the list first, then scrolls.
  const meRow = useMeRow();

  const filters = activeFilters(byRating ? q : { ...q, by: undefined });
  const clear = () => setQ(cleared());
  const apply = (d: Draft) => {
    setFiltering(false);
    setQ(applyDraft(q, d));
  };

  const breakdown = (r: BoardRow) => {
    if (b?.source !== "all") return "";
    const parts: string[] = [];
    if (r.play) parts.push(r.play === 1 ? t("lb_day") : t("lb_days", { n: r.play }));
    if (r.rr) parts.push(t("lb_rr_part", { n: r.rr }));
    if (r.challenges) parts.push(r.challenges === 1 ? t("lb_ch_part1") : t("lb_ch_part", { n: r.challenges }));
    return parts.join(" · ");
  };
  // Tier lines only while the list runs from the highest tier down (always so for all points, all time).
  const tierLines = (rows: readonly BoardRow[]) => rows.every((r, i) => i === 0 || r.index <= rows[i - 1].index);
  const row = (r: BoardRow, mine: boolean) => (
    <li key={r.playerId} ref={mine ? meRow.setRow : undefined} className={`board-row${mine ? " board-mine" : ""}`}>
      <button type="button" className="board-button" aria-haspopup="dialog" onClick={() => setSelected(r.playerId)}>
        <span className={`board-rank${r.rank <= 3 ? ` board-top${r.rank}` : ""}`}>{r.rank}</span>
        <span className="board-face">
          <Picture className="avatar avatar-small" src={r.avatarUrl} initials={r.initials} lazy />
          <RankIcon index={r.index} tarnished={r.tarnishing} px={22} className="board-face-rank" />
        </span>
        <span className="row-text">
          <span>
            <strong>{r.name}</strong>
            {mine && <em> · {t("lb_you")}</em>}
            {r.seat && (
              <span className="tag board-seat">
                <RankIcon index={r.index} seat={r.seat} px={16} />
                <span className="board-seat-text">{t(r.seat === "alpha" ? "lb_alpha" : "lb_silver")}</span>
              </span>
            )}
          </span>
          <span className="muted small">{[ITEMS[tierOf(r.index)][lang], breakdown(r)].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="board-value">{t("lb_wp_val", { n: r.value })}</span>
      </button>
    </li>
  );

  const me = b ? meState(b) : null;
  const { shown, hidden } = windowOf(b?.rows ?? [], expanded);
  const pinned = !!b && !!me && needsPin(me, meRow.onScreen);
  const next = b?.me.ladder ? nextRank(b.me.ladder.index) : null;
  const periodText = b ? rangeTitle(b, t, locale) : t(PERIOD_LABEL[q.period]);
  const count = b ? (b.rows.length === 1 ? w("compete_count_1") : w("compete_count", { n: b.rows.length })) : "";
  // What is applied, said in one line: the ranking, then its own filters, a default included (nothing hides behind one).
  const ratingSport = ratingBoard.data?.sport ?? q.sport ?? sports[0] ?? null;
  const summary = byRating
    ? [w("compete_by_rating"), rt(q.discipline ?? "doubles"), ratingSport ? sportLabel(ratingSport, lang) : null, scoped !== "club" ? scopeName(scoped, here?.global?.place, w, dateLang) : null].filter(Boolean).join(" · ")
    : null;

  const toMe = () => {
    if (me?.kind === "listed" && me.index >= shown.length) {
      setExpanded(true);
      meRow.jump();
    } else meRow.reach();
  };

  return (
    <Stage>
      <div className="screen leaderboard compete-board" data-screen="nav_leaderboard" data-state={b ? "ready" : board.isError ? "error" : "loading"}>
        <header className="stage-hero">
          {config && <p className="stage-kicker">{config.club.name}</p>}
          <h1>{t("lb_title")}</h1>
        </header>

        {config?.modules.includes("ratings") && (
          <Suspense fallback={null}>
            <RatingsCard />
          </Suspense>
        )}

        <div className="compete-filters">
          <button
            type="button"
            className="button compete-filters-button"
            aria-haspopup="dialog"
            aria-label={filters.length ? w("compete_filters_applied", { n: filters.length }) : w("compete_filters")}
            onClick={() => setFiltering(true)}
          >
            {w("compete_filters")}
            {filters.length > 0 && <span className="compete-count" aria-hidden="true">{filters.length}</span>}
          </button>
          <p className="compete-summary">
            <span className="visually-hidden">{w("compete_applied")}: </span>
            {summary ?? (
              <>
                {periodText} · <strong>{t(SOURCE_LABEL[q.source])}</strong>
              </>
            )}
          </p>
          {filters.length > 0 && <button type="button" className="button button-quiet" onClick={clear}>{w("compete_clear")}</button>}
        </div>

        {byRating && (
          <Suspense fallback={null}>
            <ScopeBar global={here?.global} scope={scoped} onScope={setScope} />
          </Suspense>
        )}

        {byRating ? (
          <Suspense fallback={<Bones page="leaderboard" />}>
            <RatingsView board={ratingBoard} filtersOn={filters.length > 0} onClear={clear} scope={scoped} onTurnedOff={() => setScope("club")} />
          </Suspense>
        ) : (
        <>
        {board.isError && !b && <LoadError onRetry={() => void board.refetch()} />}
        {!b || phase === 1 ? (
          !board.isError && <Bones page="leaderboard" />
        ) : (
          <div className="stack" aria-busy={board.isFetching}>
            <p className="visually-hidden" role="status">{board.isFetching ? "" : count}</p>
            {b.period !== "lifetime" && (
              <div className="period-stepper">
                <button type="button" className="icon-button" aria-label={t("lb_prev")} disabled={!b.prevKey} onClick={() => setQ({ ...q, key: b.prevKey ?? undefined })}>‹</button>
                <h2>{periodText}</h2>
                <button type="button" className="icon-button" aria-label={t("lb_next")} disabled={!b.nextKey} onClick={() => setQ({ ...q, key: b.nextKey ?? undefined })}>›</button>
              </div>
            )}
            <div className="compete-meta">
              <p className="muted small">
                {count} <InfoTip label={t("info_label")}>{t("lb_how")}</InfoTip>
              </p>
              <button type="button" className="button button-quiet compete-jump" disabled={me?.kind !== "listed"} onClick={toMe}>
                {w("compete_jump")}
              </button>
            </div>
            {me && me.kind !== "listed" && (
              // Not on the board (hidden by choice, or no points yet): said here, where it can't be missed.
              <p className="notice compete-standing" data-kind={me.kind}>{me.kind === "hidden" ? t("lb_hidden_self", { rank: me.rank }) : w("compete_unranked")}</p>
            )}
            {b.me.ladder && next && (
              <div className="card next-tier">
                <RankIcon index={next.index} px={48} />
                <span className="next-tier-text">
                  <strong>{t("lb_next_tier", { tier: rank(next.index) })}</strong>
                  <Meter
                    value={(b.me.ladder.wpTotal - LADDER[b.me.ladder.index].wp) / Math.max(1, next.wp - LADDER[b.me.ladder.index].wp)}
                    label={t("lb_next_tier", { tier: rank(next.index) })}
                  />
                  <span className="muted small">{t("lb_next_tier_to_go", { n: Math.max(1, next.wp - b.me.ladder.wpTotal), total: b.me.ladder.wpTotal })}</span>
                </span>
              </div>
            )}
            {b.rows.length === 0 ? (
              <div className="card stack empty-state">
                <span className="empty-icon"><Icon name="trophy" size={28} /></span>
                <p className="muted">{filters.length ? w("compete_no_match") : t("lb_empty")}</p>
                {filters.length > 0 && <button type="button" className="button" onClick={clear}>{w("compete_clear_all")}</button>}
              </div>
            ) : (
              <>
                <ol className={`board${board.isPlaceholderData ? " compete-stale" : ""}`} key={`${b.source}-${b.range.key}`}>
                  {shown.flatMap((r, i) => {
                    const out = [];
                    if (tierLines(shown) && (i === 0 || tierOf(shown[i - 1].index) !== tierOf(r.index))) {
                      const start = tierStart(r.index);
                      out.push(
                        <li key={`tier${r.playerId}`} className="tier-line" aria-hidden="true">
                          <RankIcon index={start.index} px={22} />
                          <span>{ITEMS[start.item][lang]}</span>
                          <small>{start.wp > 0 ? t("lb_tier_from", { n: start.wp }) : t("lb_tier_start")}</small>
                        </li>,
                      );
                    }
                    out.push(row(r, r.playerId === b.me.id));
                    return out;
                  })}
                </ol>
                {hidden > 0 && <button type="button" className="button button-quiet" onClick={() => setExpanded(true)}>{w("compete_show_all", { n: b.rows.length })}</button>}
              </>
            )}
            {pinned && me?.kind === "listed" && (
              <div className="compete-pinned">
                <button type="button" className="board-button" aria-label={w("compete_pinned", { rank: me.row.rank, points: t("lb_wp_val", { n: me.row.value }) })} onClick={toMe}>
                  <span className="board-rank">{me.row.rank}</span>
                  <span className="row-text"><strong>{t("lb_you")}</strong></span>
                  <span className="board-value">{t("lb_wp_val", { n: me.row.value })}</span>
                </button>
              </div>
            )}
          </div>
        )}
        </>
        )}
        {filtering && (
          <Suspense fallback={null}>
            <FiltersSheet
              draft={{ source: q.source, period: q.period, by: byRating ? "rating" : "points", sport: q.sport, discipline: q.discipline }}
              ratings={ratingsOn}
              sports={sports}
              ownSport={ratingBoard.data?.sport ?? sports[0] ?? null}
              onApply={apply}
              onClose={() => setFiltering(false)}
            />
          </Suspense>
        )}
        {selected !== null && <PlayerCard id={selected} onClose={() => setSelected(null)} />}
      </div>
    </Stage>
  );
}
