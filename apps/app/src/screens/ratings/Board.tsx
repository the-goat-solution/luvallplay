// The club's skill ratings (module `ratings`, build sheet item 2.2): your own
// rating on top, then the ranked players best first, then the ones still
// settling (fewer than 5 counted games, or too unsure to rank), in doubles or
// singles. Each row opens that player's profile. The order, the ranks and who
// shows are the server's (apps/web/lib/ratings); this only shows them. Without
// the module, Home. Reads only, and nothing is announced to anyone.
import { useState } from "react";
import { Link, Navigate } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import { useSkeleton } from "../../lib/skeleton-timing.ts";
import { useRatingsApi, useRatingsBoard, useRatingsT, type BoardEntry, type RatingsT } from "./data.ts";
import { ReliabilityBadge } from "./parts.tsx";
import { DISCIPLINES, DISCIPLINE_KEY, gamesKey, ratingsErrorKey, type Discipline } from "./logic.ts";
import "../../styles/ratings.css";

export default function RatingsBoardScreen() {
  const { on, known } = useRatingsApi();
  const t = useRatingsT();
  const [discipline, setDiscipline] = useState<Discipline>("doubles");
  const board = useRatingsBoard(discipline);
  const phase = useSkeleton(!board.data && !board.isError);
  if (known && !on) return <Navigate to="/home" replace />;
  const b = board.data;
  return (
    <div className="screen stack" data-screen="ratings" data-state={b ? "ready" : board.isError ? "error" : "loading"}>
      <h1 className="page-title">{t("title")}</h1>
      <p className="muted small">{t("sub")}</p>
      <div className="ratings-switch">
        <span className="visually-hidden" id="ratings-format">{t("discipline_label")}</span>
        <div className="segmented" role="group" aria-labelledby="ratings-format">
          {DISCIPLINES.map((d) => (
            <button key={d} type="button" aria-pressed={discipline === d} onClick={() => setDiscipline(d)}>{t(DISCIPLINE_KEY[d])}</button>
          ))}
        </div>
      </div>
      {board.isError && !b ? (
        <BoardError error={board.error} t={t} onRetry={() => void board.refetch()} />
      ) : !b || phase === 1 ? (
        <Bones page="leaderboard" />
      ) : b.sport === null ? (
        <div className="card stack empty-state">
          <span className="empty-icon"><Icon name="trophy" size={28} /></span>
          <p className="muted">{t("sport_none")}</p>
        </div>
      ) : (
        <div className="stack" aria-busy={board.isFetching}>
          <YourCard b={b} t={t} />
          {b.ranked.length === 0 && b.provisional.length === 0 ? (
            <div className="card stack empty-state">
              <span className="empty-icon"><Icon name="trophy" size={28} /></span>
              <h2>{t("empty_title")}</h2>
              <p className="muted">{t("empty_body")}</p>
            </div>
          ) : (
            <>
              {b.ranked.length > 0 && (
                <section className="stack" aria-labelledby="ratings-ranked">
                  <div className="card-head">
                    <h2 id="ratings-ranked">{t("ranked_title")}</h2>
                    <span className="muted small">{b.ranked.length === 1 ? t("ranked_count_one") : t("ranked_count", { n: b.ranked.length })}</span>
                  </div>
                  <ol className="ratings-list">{b.ranked.map((e) => <Row key={e.playerId} e={e} t={t} />)}</ol>
                </section>
              )}
              {b.provisional.length > 0 && (
                <section className="stack" aria-labelledby="ratings-provisional">
                  <h2 id="ratings-provisional">{t("provisional_title")}</h2>
                  <p className="muted small">{t("provisional_hint")}</p>
                  <ul className="ratings-list">{b.provisional.map((e) => <Row key={e.playerId} e={e} t={t} settling />)}</ul>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function BoardError({ error, t, onRetry }: { error: unknown; t: RatingsT; onRetry: () => void }) {
  const key = ratingsErrorKey(error);
  // A refusal says why (not a member, no such player); a failed read gets Try again.
  if (key !== "err_failed") return <p className="notice notice-error" role="alert">{t(key)}</p>;
  return <LoadError onRetry={onRetry} />;
}

/** Your own rating for the format shown, or the line that says how to get one. Opens your profile. */
function YourCard({ b, t }: { b: NonNullable<ReturnType<typeof useRatingsBoard>["data"]>; t: RatingsT }) {
  const you = b.you;
  return (
    <section className="card stack" aria-labelledby="ratings-you" data-section="ratings-you">
      <div className="card-head">
        <h2 id="ratings-you">{t("your_rating")}</h2>
        <Link to="/ratings/$id" params={{ id: "me" }} className="button button-quiet button-small">
          {t("your_profile")}
          <Icon name="chevronRight" size={18} />
        </Link>
      </div>
      {you ? (
        <>
          <div className="rating-hero-main">
            <p className="rating-number" aria-label={`${t("rating_label")} ${you.rating}`}>{you.rating}</p>
            <p className="muted small rating-range">{t("range", { low: you.low, high: you.high })}</p>
          </div>
          <p className="rating-reliability">
            <span><span className="visually-hidden">{t("reliability_label")}: </span><ReliabilityBadge reliability={you.reliability} t={t} /></span>
            <span className="muted small">{t(gamesKey(you.games).key, { n: you.games })}</span>
          </p>
        </>
      ) : (
        <>
          <h3>{t("unrated_title")}</h3>
          <p className="muted">{t("unrated_body")}</p>
        </>
      )}
    </section>
  );
}

/** One player: rank (ranked list only), name with reliability and games, the rating. The whole row opens the profile. */
function Row({ e, t, settling = false }: { e: BoardEntry; t: RatingsT; settling?: boolean }) {
  const g = gamesKey(e.games);
  const inner = (
    <>
      <span className={`ratings-rank${e.rank > 0 && e.rank <= 3 ? " ratings-rank-top" : ""}`}>
        {!settling && <><span aria-hidden="true">{e.rank}</span><span className="visually-hidden">{t("rank_label", { rank: e.rank })}</span></>}
      </span>
      <span className="ratings-name">
        <strong>{e.name}{e.you && <em> · {t("you")}</em>}</strong>
        <span className="ratings-facts">
          <ReliabilityBadge reliability={e.reliability} t={t} />
          <span>{t(g.key, { n: g.n })}</span>
        </span>
      </span>
      <span className="ratings-value"><span className="visually-hidden">{t("rating_label")} </span>{e.rating}</span>
    </>
  );
  const cls = `${e.you ? "ratings-mine" : ""}${settling ? " ratings-settling" : ""}`.trim();
  return (
    <li className={cls || undefined}>
      {e.you ? (
        <Link to="/ratings/$id" params={{ id: "me" }} className="ratings-link">{inner}</Link>
      ) : (
        <Link to="/ratings/$id" params={{ id: String(e.playerId) }} className="ratings-link">{inner}</Link>
      )}
    </li>
  );
}
