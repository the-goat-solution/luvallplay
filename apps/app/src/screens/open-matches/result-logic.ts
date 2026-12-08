// Score entry's live checks (build sheet item 1.5): what a typed set-by-set
// score says about itself before it is sent. These are the SAME rules the
// server asks again on save (packages/core/src/match-results.ts), so the screen
// never shows a game as fine that the server will refuse, and never the other
// way round. Pure: no React, no network. Loaded with the result card (lazy).
import { checkGames, explainGame, rulesFromSet, MAX_GAMES, type GameProblem, type MatchProblem, type RuleSet } from "@luvallplay/core/match-results";
import type { MatchResultsKey } from "@luvallplay/i18n/match-results";

/** A game as typed: the two boxes' text (yours, theirs). */
export type Row = [string, string];

export type RowState =
  | { state: "empty" }
  | { state: "ok" }
  | { state: "bad"; problem: GameProblem };

export type Live = {
  rows: RowState[];
  /** Set when every game is fine on its own but the games together aren't a finished match, or there are none. */
  match: { problem: MatchProblem; game?: number } | null;
  /** The games to send: only when every row is complete and the whole match passes. */
  send: [number, number][] | null;
  /** Games won by (you, them), when the match passes. */
  won: { you: number; them: number } | null;
};

const WHOLE = /^\d{1,3}$/;

/** A box's text as a number, or null when it is empty. Anything else that isn't a whole number is NaN, which the rules call "not whole". */
export function boxValue(text: string): number | null {
  const s = text.trim();
  if (s === "") return null;
  return WHOLE.test(s) ? Number(s) : Number.NaN;
}

/** What the typed rows say, against the rules the result will be played to. */
export function liveCheck(set: RuleSet, rows: readonly Row[]): Live {
  const rules = rulesFromSet(set);
  const states: RowState[] = rows.map(([a, b], i) => {
    const x = boxValue(a);
    const y = boxValue(b);
    if (x === null || y === null) return { state: "empty" };
    if (!rules) return { state: "bad", problem: "not_whole" };
    const deciding = set.bestOf > 1 && i === set.bestOf - 1;
    const problem = explainGame(deciding && rules.decider ? rules.decider : rules.game, x, y);
    return problem ? { state: "bad", problem } : { state: "ok" };
  });
  const complete = rows.length > 0 && states.every((s) => s.state === "ok");
  if (!complete) return { rows: states, match: rows.length === 0 ? { problem: "no_games" } : null, send: null, won: null };
  const games = rows.map(([a, b]) => [Number(a), Number(b)] as [number, number]);
  const v = checkGames(set, games);
  if (v.ok) return { rows: states, match: null, send: games, won: { you: v.gamesA, them: v.gamesB } };
  // checkGames can only name a match problem here: every game passed on its own.
  return { rows: states, match: v.match ?? { problem: "bad_format" }, send: null, won: null };
}

/** The words for a game's problem. */
export const problemKey = (p: GameProblem): MatchResultsKey => `p_${p}`;
/** The words for a match's problem. */
export const matchProblemKey = (p: MatchProblem): MatchResultsKey => `m_${p}`;

/** More games can be added until the match could have no more. */
export const canAddGame = (set: RuleSet, rows: readonly Row[]): boolean => rows.length < Math.min(set.bestOf, MAX_GAMES);

/** Rows to start with: one empty game, the way a person starts typing. */
export const blankRows = (): Row[] => [["", ""]];

/** Every refusal code the server answers with, to its sentence. An unknown one is the general sentence. */
export const RESULT_ERRORS: Record<string, MatchResultsKey> = {
  not_member: "err_not_member",
  forbidden: "err_forbidden",
  not_found: "err_not_found",
  suspended: "err_suspended",
  cancelled: "err_cancelled",
  not_started: "err_not_started",
  not_in_game: "err_not_in_game",
  no_rules: "err_no_rules",
  players_invalid: "err_players_invalid",
  partner_required: "err_partner_required",
  partner_invalid: "err_partner_invalid",
  rules_invalid: "err_rules_invalid",
  exists: "err_exists",
  bad_score: "err_bad_score",
  wrong_side: "err_wrong_side",
  disputed: "err_disputed",
  void: "err_void",
  already_validated: "err_already_validated",
  not_entered: "err_not_entered",
  not_disputed: "err_not_disputed",
};

export function resultErrorKey(err: unknown): MatchResultsKey {
  const code = (err as { code?: string } | null)?.code ?? "";
  return RESULT_ERRORS[code] ?? "err_failed";
}

/** The status line's key for a result. */
export const statusKey = (s: "entered" | "validated" | "disputed" | "void"): MatchResultsKey => `status_${s}`;
