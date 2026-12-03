// Pieces the ratings' screens share: the reliability badge, a rating's hero and
// facts, the trend line, the form chips and the partner / opponent records.
// Everything is drawn from what the endpoints answer (logic.ts reads it); no
// colour tells anything alone, each badge, chip and change carries its word.
// Loaded with those screens only.
import type { RatingsT } from "./data.ts";
import {
  OUTCOME_KEY, OUTCOME_MARK, RELIABILITY_KEY, trendLine, winRate,
  type Form, type Outcome, type Rating, type Reliability, type Tally, type TrendPoint,
} from "./logic.ts";

export function ReliabilityBadge({ reliability, t }: { reliability: Reliability; t: RatingsT }) {
  return <span className={`reliability reliability-${reliability}`}>{t(RELIABILITY_KEY[reliability].label)}</span>;
}

/** A rating's number, how sure it is (the badge, with a line saying what that means) and the range it likely sits in. */
export function RatingHero({ rating, t, heading }: { rating: Rating; t: RatingsT; heading: string }) {
  return (
    <section className="card stack rating-hero" aria-labelledby="rating-hero-title">
      <h2 id="rating-hero-title">{heading}</h2>
      <div className="rating-hero-main">
        <p className="rating-number" aria-label={`${t("rating_label")} ${rating.rating}`}>{rating.rating}</p>
        <p className="muted small rating-range">{t("range", { low: rating.low, high: rating.high })}</p>
      </div>
      <p className="rating-reliability">
        <span><span className="visually-hidden">{t("reliability_label")}: </span><ReliabilityBadge reliability={rating.reliability} t={t} /></span>
        <span className="muted small">{t(RELIABILITY_KEY[rating.reliability].hint)}</span>
      </p>
    </section>
  );
}

/** Games, record, win rate and when last played, as the app's stat tiles. */
export function RatingStats({ rating, t, dayText }: { rating: Rating; t: RatingsT; dayText: (day: string) => string }) {
  const rate = winRate(rating);
  return (
    <dl className="stats">
      <div className="stat"><dt>{t("record")}</dt><dd className="stat-value">{rating.wins}–{rating.losses}{rating.draws > 0 ? `–${rating.draws}` : ""}</dd></div>
      <div className="stat"><dt>{t("games_label")}</dt><dd className="stat-value">{rating.games}</dd></div>
      <div className="stat"><dt>{t("win_rate")}</dt><dd className="stat-value">{rate === null ? "—" : `${rate}%`}</dd></div>
      <div className="stat"><dt>{t("last_played")}</dt><dd className="stat-when">{rating.lastPlayed ? dayText(rating.lastPlayed) : t("never_played")}</dd></div>
    </dl>
  );
}

/** The rating at the end of each week played, as a line; under two weeks, the sentence that says when it appears. */
export function TrendChart({ trend, t, dayText }: { trend: readonly TrendPoint[]; t: RatingsT; dayText: (day: string) => string }) {
  const line = trendLine(trend);
  if (!line) return <p className="muted">{t("trend_empty")}</p>;
  const first = trend[0];
  const last = trend[trend.length - 1];
  const alt = t("trend_alt", { from: dayText(first.periodStart), to: dayText(last.periodStart), n: trend.length }) + ` ${t("trend_from", { rating: line.from })}. ${t("trend_now", { rating: line.to })}.`;
  return (
    <figure className="rating-trend">
      <svg viewBox="0 0 320 120" role="img" aria-label={alt} preserveAspectRatio="xMidYMid meet">
        <path className="trend-area" d={line.area} />
        <path className="trend-line" d={line.line} />
        {line.dots.map((d, i) => (
          <circle key={d.periodStart} className={i === line.dots.length - 1 ? "trend-dot trend-dot-now" : "trend-dot"} cx={d.x} cy={d.y} r={i === line.dots.length - 1 ? 5 : 3} />
        ))}
      </svg>
      <figcaption className="trend-ends" aria-hidden="true">
        <span>{t("trend_from", { rating: line.from })}</span>
        <span>{t("trend_now", { rating: line.to })}</span>
      </figcaption>
    </figure>
  );
}

export function OutcomeChip({ result, t }: { result: Outcome; t: RatingsT }) {
  return (
    <span className={`form-chip form-${result}`}>
      <span aria-hidden="true">{OUTCOME_MARK[result]}</span>
      <span className="visually-hidden">{t(OUTCOME_KEY[result])}</span>
    </span>
  );
}

/** The last results, newest first, with the split said in one line. */
export function FormChips({ form, t }: { form: Form; t: RatingsT }) {
  if (form.results.length === 0) return <p className="muted">{t("form_empty")}</p>;
  return (
    <>
      <p className="muted small">{t("form_line", { n: form.results.length, w: form.wins, l: form.losses, d: form.draws })}</p>
      <ul className="form-chips">
        {form.results.map((r, i) => <li key={i}><OutcomeChip result={r} t={t} /></li>)}
      </ul>
    </>
  );
}

/** One list of partners or opponents: name, the tally in words, and a bar of how the games went. */
export function Records({ rows, t, limit = 8 }: { rows: readonly Tally[]; t: RatingsT; limit?: number }) {
  if (rows.length === 0) return <p className="muted">{t("records_empty")}</p>;
  return (
    <ul className="records">
      {rows.slice(0, limit).map((r) => (
        <li key={r.name ?? "former"}>
          <strong>{r.name ?? t("former_player")}</strong>
          <span className="record-tally">{r.games === 1 ? t("record_games_one") : t("record_games", { n: r.games })} · {t("record_line", { w: r.wins, l: r.losses, d: r.draws })}</span>
          <span className="record-bar" aria-hidden="true">
            <span className="bar-win" style={{ width: `${(r.wins / r.games) * 100}%` }} />
            <span className="bar-draw" style={{ width: `${(r.draws / r.games) * 100}%` }} />
            <span className="bar-loss" style={{ width: `${(r.losses / r.games) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
