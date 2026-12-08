// Compete's skill-rating board (build sheet N1 with item 2.2): what the board below the Filters button shows when it is
// ranked by skill rating. The same screen, filters and own-row rules as the points board (screens/compete/Board.tsx):
// the ranked players best first, then the ones still settling listed apart with the reliability badge (as the club's
// ratings screen has them), your own row in the list when it is on screen and pinned at the foot when it is not, "Jump
// to me", and the empty, loading and error states. The order, the ranks and who shows are the server's
// (apps/web/lib/ratings); nothing here computes a rating. A chunk of its own, drawn only when asked for.
// A wider board (N1: City, Country, World) is the same list: its people are named and numbered by the server (a name, a
// rating, a handle that is not an account), so only your own row opens a profile, and its foot says you are on it and
// how to leave.
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import { needsPin, ratingMe } from "../../lib/compete-board.ts";
import { useSkeleton } from "../../lib/skeleton-timing.ts";
import { useRatingsBoard, useRatingsT, type BoardEntry, type RatingsT } from "../ratings/data.ts";
import { ReliabilityBadge } from "../ratings/parts.tsx";
import { gamesKey, ratingsErrorKey } from "../ratings/logic.ts";
import { useCompeteT } from "./words.ts";
import { useMeRow } from "./useMeRow.ts";
import { WideFoot, type Scope } from "./Scope.tsx";
import "../../styles/ratings.css";
import "../../styles/compete.css";

type Props = { board: ReturnType<typeof useRatingsBoard>; filtersOn: boolean; onClear: () => void; scope?: Scope; onTurnedOff?: () => void };

export default function RatingsView({ board, filtersOn, onClear, scope = "club", onTurnedOff }: Props) {
  const t = useRatingsT();
  const w = useCompeteT();
  const me = useMeRow();
  const b = board.data;
  const phase = useSkeleton(!b && !board.isError);
  if (board.isError && !b) {
    const key = ratingsErrorKey(board.error);
    // A refusal says why (not a member); a failed read gets Try again.
    return key === "err_failed" ? <LoadError onRetry={() => void board.refetch()} /> : <p className="notice notice-error" role="alert">{t(key)}</p>;
  }
  if (!b || phase === 1) return <Bones page="leaderboard" />;
  if (b.sport === null) {
    return (
      <div className="card stack empty-state">
        <span className="empty-icon"><Icon name="trophy" size={28} /></span>
        <p className="muted">{t("sport_none")}</p>
      </div>
    );
  }

  const state = ratingMe(b);
  const mine = state.kind === "ranked" || state.kind === "settling" ? state.entry : null;
  const pinned = !!mine && needsPin({ kind: "listed", row: mine, index: 0 }, me.onScreen);
  const wide = scope !== "club";
  const count = b.ranked.length === 1 ? t("ranked_count_one") : t("ranked_count", { n: b.ranked.length });

  return (
    <div className="stack" aria-busy={board.isFetching}>
      <p className="visually-hidden" role="status">{board.isFetching ? "" : count}</p>
      <div className="compete-meta">
        <p className="muted small">{count}</p>
        <button type="button" className="button button-quiet compete-jump" disabled={!mine} onClick={me.reach}>
          {w("compete_jump")}
        </button>
      </div>
      {state.kind === "not_shown" && <p className="notice compete-standing" data-kind="not_shown">{w("compete_not_shown", { rating: state.rating })}</p>}
      {state.kind === "unrated" && <p className="notice compete-standing" data-kind="unrated">{w("compete_unrated")}</p>}
      {b.ranked.length === 0 && b.provisional.length === 0 ? (
        <div className="card stack empty-state">
          <span className="empty-icon"><Icon name="trophy" size={28} /></span>
          <p className="muted">{wide ? w("compete_wide_empty_all") : filtersOn ? w("compete_no_match_rating") : t("empty_body")}</p>
          {filtersOn && <button type="button" className="button" onClick={onClear}>{w("compete_clear_all")}</button>}
        </div>
      ) : (
        <>
          {b.ranked.length > 0 && (
            <section className="stack" aria-labelledby="compete-ranked">
              <h2 id="compete-ranked" className="visually-hidden">{t("ranked_title")}</h2>
              <ol className={`board${board.isPlaceholderData ? " compete-stale" : ""}`}>
                {b.ranked.map((e) => <RatingRow key={e.handle ?? e.playerId} e={e} t={t} wide={wide} setRow={e.you ? me.setRow : undefined} />)}
              </ol>
            </section>
          )}
          {b.provisional.length > 0 && (
            <section className="stack" aria-labelledby="compete-settling">
              <h2 id="compete-settling">{t("provisional_title")}</h2>
              <p className="muted small">{t("provisional_hint")}</p>
              <ul className={`board${board.isPlaceholderData ? " compete-stale" : ""}`}>
                {b.provisional.map((e) => <RatingRow key={e.handle ?? e.playerId} e={e} t={t} wide={wide} settling setRow={e.you ? me.setRow : undefined} />)}
              </ul>
            </section>
          )}
        </>
      )}
      {wide && onTurnedOff && <WideFoot onOff={onTurnedOff} />}
      {pinned && mine && (
        <div className="compete-pinned">
          <button
            type="button"
            className="board-button"
            aria-label={state.kind === "settling" ? w("compete_pinned_settling", { rating: mine.rating }) : w("compete_pinned_rating", { rank: mine.rank, rating: mine.rating })}
            onClick={me.reach}
          >
            <span className="board-rank">{state.kind === "settling" ? "" : mine.rank}</span>
            <span className="row-text"><strong>{t("you")}</strong></span>
            <span className="board-value">{mine.rating}</span>
          </button>
        </div>
      )}
    </div>
  );
}

/** One player: rank (ranked list only), name, reliability badge (a word, never colour alone) and games, the rating. The whole row opens the profile. */
function RatingRow({ e, t, settling = false, wide = false, setRow }: { e: BoardEntry; t: RatingsT; settling?: boolean; wide?: boolean; setRow?: (el: HTMLLIElement | null) => void }) {
  const g = gamesKey(e.games);
  const inner = (
    <>
      <span className={`board-rank${!settling && e.rank > 0 && e.rank <= 3 ? ` board-top${e.rank}` : ""}`}>
        {!settling && (
          <>
            <span aria-hidden="true">{e.rank}</span>
            <span className="visually-hidden">{t("rank_label", { rank: e.rank })}</span>
          </>
        )}
      </span>
      <span className="row-text">
        <span>
          <strong>{e.name}</strong>
          {e.you && <em> · {t("you")}</em>}
        </span>
        <span className="rating-facts">
          <ReliabilityBadge reliability={e.reliability} t={t} />
          <span className="muted small">{t(g.key, { n: g.n })}</span>
        </span>
      </span>
      <span className="board-value">
        <span className="visually-hidden">{t("rating_label")} </span>
        {e.rating}
      </span>
    </>
  );
  return (
    <li ref={setRow} className={`board-row${e.you ? " board-mine" : ""}${settling ? " compete-settling" : ""}`}>
      {wide && !e.you ? (
        // Another person on a wider board has no profile to open: their account isn't shared, only a name and a rating.
        <div className="board-button board-static">{inner}</div>
      ) : (
        <Link to="/ratings/$id" params={{ id: e.you ? "me" : String(e.playerId) }} className="board-button">{inner}</Link>
      )}
    </li>
  );
}
