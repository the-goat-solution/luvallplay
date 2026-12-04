// Skill ratings' small rules (build sheet item 2.2): what the screens work out
// from the answers of the ratings endpoints, and nothing the server decides.
// The rating, its reliability and the board's order are the server's
// (packages/core/src/rating); here only the readings of them a screen needs:
// recent form, partner and opponent records, the trend's line, and the words'
// keys. Pure, so tests/ratings.test.ts can read it.
import type { ResponseOf } from "@luvallplay/api/contract";
import type { RatingsKey } from "@luvallplay/i18n/ratings";

export type Rating = NonNullable<ResponseOf<"ratings.board">["you"]>;
export type Discipline = Rating["discipline"];
export type Reliability = Rating["reliability"];
export type HistoryWeek = ResponseOf<"ratings.history">["weeks"][number];
export type HistoryGame = HistoryWeek["games"][number];
export type Outcome = HistoryGame["result"];

export const DISCIPLINES: readonly Discipline[] = ["doubles", "singles"];
export const DISCIPLINE_KEY: Record<Discipline, RatingsKey> = { doubles: "doubles", singles: "singles" };
export const RELIABILITY_KEY: Record<Reliability, { label: RatingsKey; hint: RatingsKey }> = {
  low: { label: "reliability_low", hint: "reliability_low_hint" },
  medium: { label: "reliability_medium", hint: "reliability_medium_hint" },
  high: { label: "reliability_high", hint: "reliability_high_hint" },
};
export const OUTCOME_KEY: Record<Outcome, RatingsKey> = { win: "form_win", loss: "form_loss", draw: "form_draw" };
/** The one letter on a form chip (the chip also carries the word for a screen reader and a colour-blind eye). */
export const OUTCOME_MARK: Record<Outcome, string> = { win: "W", loss: "L", draw: "D" };

/** The sentence for a failed read: the server's code (403 not_member, 404 not_found), else the general one. */
export function ratingsErrorKey(err: unknown): RatingsKey {
  const code = (err as { code?: string } | null)?.code ?? "";
  if (code === "not_member") return "err_not_member";
  if (code === "not_found") return "err_not_found";
  return "err_failed";
}

/** "1 game" or "{n} games". */
export function gamesKey(n: number): { key: RatingsKey; n: number } {
  return n === 1 ? { key: "games_one", n } : { key: "games_n", n };
}

/** The share of games won, in whole percent, or null before any game (a draw counts as a game, not a win). */
export function winRate(r: Pick<Rating, "wins" | "losses" | "draws">): number | null {
  const games = r.wins + r.losses + r.draws;
  return games > 0 ? Math.round((r.wins / games) * 100) : null;
}

/** The rating of one discipline in a list of them, or null. */
export function ratingOf<R extends { discipline: Discipline }>(list: readonly R[], d: Discipline): R | null {
  return list.find((r) => r.discipline === d) ?? null;
}

/**
 * The disciplines worth offering on a profile: those the person has a rating in, doubles first; both when they have
 * none (the screen then says "no rating yet" in either).
 */
export function offeredDisciplines(list: readonly { discipline: Discipline }[]): Discipline[] {
  const have = DISCIPLINES.filter((d) => list.some((r) => r.discipline === d));
  return have.length > 0 ? have : [...DISCIPLINES];
}

/** The discipline to open on: the wanted one when offered, else the first offered. */
export function openDiscipline(offered: readonly Discipline[], wanted: Discipline | null): Discipline {
  return wanted && offered.includes(wanted) ? wanted : (offered[0] ?? "doubles");
}

// ── History: the games, newest first ─────────────────────────────────────

/** Every game of the weeks, newest first: this week's open games, then the frozen weeks, each by date (later entry first on a day). */
export function gamesNewestFirst(pending: readonly HistoryWeek[], weeks: readonly HistoryWeek[]): HistoryGame[] {
  const byWeek = (w: HistoryWeek) => [...w.games].reverse().sort((a, b) => b.date.localeCompare(a.date));
  const ordered = [...pending].sort((a, b) => b.periodStart.localeCompare(a.periodStart));
  return [...ordered, ...weeks].flatMap(byWeek);
}

/** The last `n` results, newest first, and how they split. */
export type Form = { results: Outcome[]; wins: number; losses: number; draws: number };
export function formOf(games: readonly HistoryGame[], n = 10): Form {
  const results = games.slice(0, n).map((g) => g.result);
  return {
    results,
    wins: results.filter((r) => r === "win").length,
    losses: results.filter((r) => r === "loss").length,
    draws: results.filter((r) => r === "draw").length,
  };
}

export type Tally = { name: string | null; wins: number; losses: number; draws: number; games: number };

/**
 * How the person has fared with each partner, or against each opponent: one entry per name, most games first (then
 * most wins, then name). A deleted account has no name; those fold into one entry with a null name, last.
 * Two players who share a name show as one: the endpoint gives names only, never who they are.
 */
export function recordsOf(games: readonly HistoryGame[], side: "partners" | "opponents"): Tally[] {
  const byName = new Map<string | null, Tally>();
  for (const g of games) {
    for (const p of g[side]) {
      const name = p.name?.trim() ? p.name : null;
      const row = byName.get(name) ?? { name, wins: 0, losses: 0, draws: 0, games: 0 };
      row.games += 1;
      if (g.result === "win") row.wins += 1;
      else if (g.result === "loss") row.losses += 1;
      else row.draws += 1;
      byName.set(name, row);
    }
  }
  return [...byName.values()].sort((a, b) => {
    if ((a.name === null) !== (b.name === null)) return a.name === null ? 1 : -1;
    return b.games - a.games || b.wins - a.wins || (a.name ?? "").localeCompare(b.name ?? "");
  });
}

/**
 * Adds a page of older weeks to the ones held (a week held is kept as it is; one returned twice, by a page edge that
 * moved while the person scrolled, shows once). Newest first stays newest first.
 */
export function addWeeks(held: readonly HistoryWeek[], more: readonly HistoryWeek[]): HistoryWeek[] {
  const seen = new Set(held.map((w) => w.periodStart));
  return [...held, ...more.filter((w) => !seen.has(w.periodStart))];
}

/** A week's change in words: the key and the size to one decimal ("Up 12.3"), or "No change" under a twentieth of a point. */
export function changeKey(change: number): { key: RatingsKey; n: string } {
  if (Math.abs(change) < 0.05) return { key: "change_flat", n: "0" };
  return { key: change > 0 ? "change_up" : "change_down", n: Math.abs(change).toFixed(1) };
}

/** "{n} weeks sat out" for the weeks before a week of play (none: nothing to say). */
export function idleKey(weeks: number): { key: RatingsKey; n: number } | null {
  if (weeks <= 0) return null;
  return weeks === 1 ? { key: "idle_week_one", n: 1 } : { key: "idle_weeks", n: weeks };
}

// ── The trend line ───────────────────────────────────────────────────────

export type TrendPoint = { periodStart: string; rating: number };
export type TrendLine = {
  /** The line, as an SVG path. */
  line: string;
  /** The line closed down to the floor, for a soft fill under it. */
  area: string;
  dots: { x: number; y: number; periodStart: string; rating: number }[];
  from: number;
  to: number;
  low: number;
  high: number;
};

/**
 * The trend as a line in a box of `width` by `height` (padding `pad` all round): oldest on the left, the scale just
 * wide enough for the weeks shown (a flat run is drawn in the middle, not stretched). Needs two weeks; fewer, null.
 */
export function trendLine(trend: readonly TrendPoint[], width = 320, height = 120, pad = 12): TrendLine | null {
  if (trend.length < 2) return null;
  const ratings = trend.map((p) => p.rating);
  let low = Math.min(...ratings);
  let high = Math.max(...ratings);
  if (high - low < 10) {
    const mid = (high + low) / 2;
    low = mid - 5;
    high = mid + 5;
  }
  const x = (i: number) => pad + (i / (trend.length - 1)) * (width - 2 * pad);
  const y = (r: number) => pad + (1 - (r - low) / (high - low)) * (height - 2 * pad);
  const dots = trend.map((p, i) => ({ x: round(x(i)), y: round(y(p.rating)), periodStart: p.periodStart, rating: p.rating }));
  const line = dots.map((d, i) => `${i === 0 ? "M" : "L"}${d.x} ${d.y}`).join(" ");
  const floor = height - pad;
  const area = `${line} L${dots[dots.length - 1].x} ${floor} L${dots[0].x} ${floor} Z`;
  return { line, area, dots, from: ratings[0], to: ratings[ratings.length - 1], low: Math.min(...ratings), high: Math.max(...ratings) };
}

const round = (n: number) => Math.round(n * 10) / 10;

/** The chance given to the person's side before a game, in whole percent. */
export const expectedPct = (expected: number): number => Math.round(Math.min(1, Math.max(0, expected)) * 100);
