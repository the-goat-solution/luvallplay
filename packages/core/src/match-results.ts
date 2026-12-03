// Score capture and validation (3-week build sheet item 1.5, module `polls`):
// the rules for a played game's result, sport by sport, with no I/O.
//
// A result is the games' scores of one match (best of 1, 3 or 5), typed by one
// player of the game and checked here, by the same scoring rules the Arena and
// the D0.4 table use (./scoring/rules.ts: `isValidGame`, `checkMatch`,
// `withVariant`). Nothing impossible is ever saved: the server asks this file
// again whatever the app showed, and answers with the reason for each game
// that is wrong, so the screen can say so game by game.
//
// Status (data for rating persistence, 2.1: only `validated` results count):
//   entered    the scores pass the rules and the club wants the other side's
//              word first; waiting for the other side to confirm or dispute
//   validated  the scores pass the rules and, where the club asks for it, the
//              other side confirmed (or an admin settled a dispute)
//   disputed   the other side says the score is wrong: unvalidated, an admin settles it
//   void       withdrawn by whoever entered it, or voided by an admin
//
// Pure: the API (apps/web/lib/match-results) asks these and never decides on its own.
import { checkMatch, gameWinner, scoringFor, withVariant, type GameRules, type GameScore, type RallyVariant, type ScoringRules } from "./scoring/index.ts";

// ── Rules a game is played to ───────────────────────────────────────────────

/** What a result was played to: kept on the result, so a club changing its rules later never changes an old one. */
export type RuleSet = { sport: string; target: number; winBy: number; cap: number | null; bestOf: number };

/** The scoring rules for a rule set, or null when the sport has no rally pack or the numbers can't make a game. */
export function rulesFromSet(set: RuleSet): ScoringRules | null {
  const base = scoringFor(set.sport);
  if (!base || base.game.kind !== "rally") return null;
  try {
    return withVariant(base, { target: set.target, winBy: set.winBy, cap: set.cap, bestOf: set.bestOf });
  } catch {
    return null;
  }
}

/** A sport's usual rules as a rule set (a club variant on top, validated by withVariant), or null. */
export function ruleSetFor(sport: string, variant: RallyVariant = {}): RuleSet | null {
  const base = scoringFor(sport);
  if (!base || base.game.kind !== "rally") return null;
  try {
    const r = withVariant(base, variant);
    if (r.game.kind !== "rally") return null;
    return { sport, target: r.game.target, winBy: r.game.winBy, cap: r.game.cap, bestOf: r.bestOf[0] };
  } catch {
    return null;
  }
}

/**
 * The first of a club's sports that has a rally scoring pack (the club's
 * sports are in its own order). Null when none has: a club that plays only a
 * goals sport, or one with no scoring pack, can't record a result here.
 */
export function scoredSportOf(sports: readonly string[]): string | null {
  for (const s of sports) {
    const pack = scoringFor(s);
    if (pack && pack.game.kind === "rally") return s;
  }
  return null;
}

/**
 * The other ways a sport is commonly played, beyond its pack: a club can
 * play to 15 (cap 21) or best of 5. Anything not listed here is the pack's
 * own numbers (and the club's default), so a sport added to the packs works
 * with no entry here.
 */
const USUAL_VARIANTS: Record<string, { targets: { target: number; cap: number | null }[]; bestOf: number[] }> = {
  badminton: { targets: [{ target: 21, cap: 30 }, { target: 15, cap: 21 }], bestOf: [3, 1, 5] },
};

/** What a person may pick when entering a result: the club's own rules first, then the sport's other usual ones. */
export function entryChoices(clubDefault: RuleSet): { targets: { target: number; winBy: number; cap: number | null }[]; bestOf: number[] } {
  const usual = USUAL_VARIANTS[clubDefault.sport];
  const targets = [{ target: clubDefault.target, winBy: clubDefault.winBy, cap: clubDefault.cap }];
  for (const t of usual?.targets ?? []) {
    if (!targets.some((x) => x.target === t.target)) targets.push({ target: t.target, winBy: clubDefault.winBy, cap: t.cap });
  }
  const bestOf = [clubDefault.bestOf, ...(usual?.bestOf ?? scoringFor(clubDefault.sport)?.bestOf ?? [])].filter((n, i, all) => all.indexOf(n) === i);
  return { targets, bestOf };
}

/** The rule set a person asked for, if the club and sport allow it; the club's default when they asked for nothing. */
export function pickRuleSet(clubDefault: RuleSet, asked: { target?: number | null; bestOf?: number | null } = {}): RuleSet | null {
  const choices = entryChoices(clubDefault);
  const t = asked.target == null ? choices.targets[0] : choices.targets.find((x) => x.target === asked.target);
  const bestOf = asked.bestOf == null ? clubDefault.bestOf : choices.bestOf.find((n) => n === asked.bestOf);
  if (!t || bestOf === undefined) return null;
  const set: RuleSet = { sport: clubDefault.sport, target: t.target, winBy: t.winBy, cap: t.cap, bestOf };
  return rulesFromSet(set) ? set : null;
}

/** A club's own default from its settings (`scoring: { target, winBy, cap, bestOf }`); anything unusable gives the sport's own rules. */
export function clubRuleSet(sport: string, raw: unknown): RuleSet | null {
  const own = ruleSetFor(sport);
  if (!own) return null;
  if (!raw || typeof raw !== "object") return own;
  const o = raw as Record<string, unknown>;
  const variant: RallyVariant = {};
  if (typeof o.target === "number") variant.target = o.target;
  if (typeof o.winBy === "number") variant.winBy = o.winBy;
  if (typeof o.cap === "number" || o.cap === null) variant.cap = o.cap as number | null;
  if (typeof o.bestOf === "number") variant.bestOf = o.bestOf;
  return ruleSetFor(sport, variant) ?? own;
}

// ── One game ────────────────────────────────────────────────────────────────

/** Why one game's score can't be the final score of a game. */
export type GameProblem =
  | "not_whole" //       not a whole number
  | "negative" //        below zero
  | "tie" //             level (a rally game always has a winner)
  | "unfinished" //      the winner is short of the target: the game isn't over
  | "need_two_clear" //  the winner isn't far enough ahead (21-20; 24-23)
  | "ended_earlier" //   it would have ended sooner (22-19; 25-20)
  | "over_cap" //        beyond the cap (31-29)
  | "too_big"; //        a goals game past the typing-mistake limit

/**
 * The first thing wrong with `a`–`b` as the final score of one game, or null
 * when it can be. Agrees with `isValidGame` on every score (tested).
 */
export function explainGame(game: GameRules, a: number, b: number): GameProblem | null {
  if (typeof a !== "number" || typeof b !== "number" || !Number.isInteger(a) || !Number.isInteger(b)) return "not_whole";
  if (a < 0 || b < 0) return "negative";
  if (game.kind === "goals") {
    if (a > game.max || b > game.max) return "too_big";
    return !game.draws && a === b ? "tie" : null;
  }
  if (a === b) return "tie";
  const win = Math.max(a, b);
  const lose = Math.min(a, b);
  if (win < game.target) return "unfinished";
  if (win === game.target) return lose <= game.target - game.winBy ? null : "need_two_clear";
  if (game.cap !== null) {
    if (win > game.cap) return "over_cap";
    if (win === game.cap) return lose >= game.cap - game.winBy ? null : "ended_earlier";
  }
  const lead = win - lose;
  if (lead === game.winBy) return null;
  return lead < game.winBy ? "need_two_clear" : "ended_earlier";
}

// ── A whole match ───────────────────────────────────────────────────────────

/** What is wrong with the games taken together (rather than one score). */
export type MatchProblem = "bad_format" | "no_games" | "too_few_games" | "too_many_games";

export type GamesVerdict =
  | { ok: true; winner: "a" | "b"; gamesA: number; gamesB: number }
  | {
      ok: false;
      /** One entry per wrong game, in order, with its number (0 is the first). */
      games: { game: number; problem: GameProblem }[];
      /** Set only when every game's score is fine but the games together aren't a finished match. `game` is the first one played after the match was won. */
      match?: { problem: MatchProblem; game?: number };
    };

/** The most games a result may hold (best of 5). */
export const MAX_GAMES = 5;

/**
 * Checks the typed games against a rule set: each game is a possible score
 * (and each wrong game is named, so the screen can say which), the games
 * decide a best-of-N match, and nobody played on after it was won.
 * A drawn match can't be a result here (rally sports have no draws).
 */
export function checkGames(set: RuleSet, games: readonly GameScore[]): GamesVerdict {
  const rules = rulesFromSet(set);
  if (!rules) return { ok: false, games: [], match: { problem: "bad_format" } };
  if (!Array.isArray(games) || games.length === 0) return { ok: false, games: [], match: { problem: "no_games" } };
  if (games.length > MAX_GAMES) return { ok: false, games: [], match: { problem: "too_many_games", game: MAX_GAMES } };
  const bad: { game: number; problem: GameProblem }[] = [];
  games.forEach(([a, b], i) => {
    const deciding = set.bestOf > 1 && i === set.bestOf - 1;
    const problem = explainGame(deciding && rules.decider ? rules.decider : rules.game, a, b);
    if (problem) bad.push({ game: i, problem });
  });
  if (bad.length > 0) return { ok: false, games: bad };
  const v = checkMatch(rules, games, set.bestOf);
  if (v.ok) return v.winner === "draw" ? { ok: false, games: [], match: { problem: "bad_format" } } : { ok: true, winner: v.winner, gamesA: v.gamesA, gamesB: v.gamesB };
  if (v.reason === "too_many_games") {
    // The first game after someone had won the match.
    const needed = (set.bestOf + 1) / 2;
    let a = 0;
    let b = 0;
    let extra = games.length - 1;
    for (let i = 0; i < games.length; i++) {
      if (a === needed || b === needed) {
        extra = i;
        break;
      }
      if (gameWinner(games[i][0], games[i][1]) === "a") a++;
      else b++;
    }
    return { ok: false, games: [], match: { problem: "too_many_games", game: extra } };
  }
  return { ok: false, games: [], match: { problem: v.reason === "too_few_games" ? "too_few_games" : "bad_format" } };
}

// ── Who played ──────────────────────────────────────────────────────────────

export type SideError = "players_invalid" | "partner_required" | "partner_invalid" | "not_in_game";

/**
 * The two sides of a result from the people in the game and the one entering it.
 * A game of two is singles; a game of four is doubles and the entering person
 * names their partner (the other two are the opponents). Any other size can't
 * be recorded as one result (v1).
 */
export function sidesFor(args: { inGame: readonly number[]; enteredBy: number; partnerId?: number | null }): { ok: true; a: number[]; b: number[]; discipline: "singles" | "doubles" } | { ok: false; code: SideError } {
  const { inGame, enteredBy } = args;
  if (new Set(inGame).size !== inGame.length) return { ok: false, code: "players_invalid" };
  if (!inGame.includes(enteredBy)) return { ok: false, code: "not_in_game" };
  if (inGame.length === 2) {
    if (args.partnerId != null) return { ok: false, code: "partner_invalid" };
    return { ok: true, a: [enteredBy], b: inGame.filter((p) => p !== enteredBy), discipline: "singles" };
  }
  if (inGame.length !== 4) return { ok: false, code: "players_invalid" };
  if (args.partnerId == null) return { ok: false, code: "partner_required" };
  if (args.partnerId === enteredBy || !inGame.includes(args.partnerId)) return { ok: false, code: "partner_invalid" };
  return { ok: true, a: [enteredBy, args.partnerId], b: inGame.filter((p) => p !== enteredBy && p !== args.partnerId), discipline: "doubles" };
}

// ── Status ──────────────────────────────────────────────────────────────────

export const RESULT_STATUSES = ["entered", "validated", "disputed", "void"] as const;
export type ResultStatus = (typeof RESULT_STATUSES)[number];
/** How a result became validated: by the rules alone, by the other side's confirmation, or by an admin. */
export type ValidatedBy = "rules" | "confirmed" | "admin";

/**
 * The status a new result is saved with. The scores have already passed the
 * rules, so with no confirmation asked for it is validated at once; where the
 * club asks for the other side's word it waits as `entered`.
 */
export function statusOnEntry(confirmationRequired: boolean): { status: "entered" | "validated"; validatedBy: ValidatedBy | null } {
  return confirmationRequired ? { status: "entered", validatedBy: null } : { status: "validated", validatedBy: "rules" };
}

export type ResultAction = "confirm" | "dispute" | "withdraw" | "admin_validate" | "admin_void";
/** Where the person acting stands: on the side that entered it, on the other side, or only an admin. */
export type Standing = "entering" | "other" | "admin";
export type TransitionError = "wrong_side" | "disputed" | "void" | "not_entered" | "already_validated" | "not_disputed" | "forbidden";

/**
 * What an action does to a result's status. `changed` is false when there is
 * nothing to do (confirming a validated result already confirmed, voiding a
 * void one), so a retry tells nobody twice; the database makes the same
 * decision in one statement, this is the written rule and its test table.
 * - confirm: only the other side. entered -> validated; validated stays.
 * - dispute: only the other side, of an entered or validated result -> disputed.
 * - withdraw: the side that entered it, while it still waits (entered) -> void.
 * - admin_validate: an admin settles a disputed (or waiting) result as it was typed -> validated.
 * - admin_void: an admin voids anything that isn't void already.
 */
export function transition(
  status: ResultStatus,
  action: ResultAction,
  standing: Standing,
  confirmedAlready = false,
): { ok: true; status: ResultStatus; validatedBy?: ValidatedBy; changed: boolean } | { ok: false; code: TransitionError } {
  if (action === "admin_validate" || action === "admin_void") {
    if (standing !== "admin") return { ok: false, code: "forbidden" };
    if (action === "admin_void") return status === "void" ? { ok: true, status, changed: false } : { ok: true, status: "void", changed: true };
    if (status === "void") return { ok: false, code: "void" };
    if (status === "validated") return { ok: true, status, changed: false };
    return { ok: true, status: "validated", validatedBy: "admin", changed: true };
  }
  if (status === "void") return { ok: false, code: "void" };
  if (action === "withdraw") {
    if (standing !== "entering") return { ok: false, code: "wrong_side" };
    if (status !== "entered") return { ok: false, code: status === "validated" ? "already_validated" : "disputed" };
    return { ok: true, status: "void", changed: true };
  }
  // confirm and dispute are the other side's.
  if (standing !== "other") return { ok: false, code: "wrong_side" };
  if (action === "confirm") {
    if (status === "disputed") return { ok: false, code: "disputed" };
    if (status === "entered") return { ok: true, status: "validated", validatedBy: "confirmed", changed: true };
    return { ok: true, status, changed: !confirmedAlready };
  }
  if (status === "disputed") return { ok: true, status, changed: false };
  return { ok: true, status: "disputed", changed: true };
}

/** Per-sport sanity: whether the sport can record a result here at all (a rally pack). */
export const canRecordResult = (sport: string): boolean => ruleSetFor(sport) !== null;
