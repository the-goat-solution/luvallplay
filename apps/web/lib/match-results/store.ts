// Score capture and validation (build sheet item 1.5, module `polls`; tables
// from migration 0047). The rules are packages/core/src/match-results.ts (which
// uses the scoring packs of packages/core/src/scoring); this file reads and
// writes the rows and asks the rules every time. The client's own check of a
// score is a convenience: nothing is saved that these rules refuse.
//
// Rules of this file:
// - A result belongs to an open match (0046) that has begun, and only a player
//   of that game can enter one. The people on it are the game's own players:
//   two (singles) or four (doubles, the person entering names their partner).
//   Side a is always the side of whoever entered it.
// - Every query names the club (`clubId`, the deployment's club the API wrapper
//   checked), and row-level security narrows it again under TENANT_SCOPE=enforce.
// - A result is seen by its players and by the club's admins, nobody else.
// - Every change is ONE statement that names the status it expects, so a
//   confirm and a dispute at the same moment can't both win, and a retry
//   changes nothing (`changed` is false): nobody is told twice. The caller
//   (lib/app-match-results.ts) sends the notices (lib/match-results/notify.ts).
// - What the club asks for is in its `polls` module settings (a club with no
//   settings gets the sport's usual rules and no confirmation step):
//     scoring: { target, winBy, cap, bestOf }   the club's own rules (withVariant)
//     requireResultConfirmation: true           the other side must confirm
//
// Takes a small `Db`, like lib/open-matches/store.ts, so tests and scripts share it.
import { DISPLAY_NAME_SQL } from "@luvallplay/core/stats-periods";
import {
  checkGames,
  clubRuleSet,
  entryChoices,
  pickRuleSet,
  scoredSportOf,
  sidesFor,
  statusOnEntry,
  transition,
  type GamesVerdict,
  type ResultAction,
  type ResultStatus,
  type RuleSet,
  type Standing,
  type TransitionError,
  type ValidatedBy,
} from "@luvallplay/core/match-results";
import { err, ok, type Result } from "../moderation/result.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import type { Db, Viewer } from "../polls/store.ts";

export type { Db, Viewer };

const iso = (v: unknown): string | null => (v === null || v === undefined ? null : new Date(v as string).toISOString());
type Row = Record<string, unknown>;

export type ResultPerson = { name: string | null; you: boolean };
export type ResultView = {
  id: number;
  openMatchId: number;
  status: ResultStatus;
  confirmationRequired: boolean;
  validatedBy: ValidatedBy | null;
  sport: string;
  discipline: "singles" | "doubles";
  rules: { target: number; winBy: number; cap: number | null; bestOf: number };
  games: [number, number][];
  gamesA: number;
  gamesB: number;
  winner: "a" | "b";
  playedOn: string;
  enteredAt: string;
  sideA: ResultPerson[];
  sideB: ResultPerson[];
  yourSide: "a" | "b" | null;
  confirmed: boolean;
  disputeNote: string | null;
  canConfirm: boolean;
  canDispute: boolean;
  canWithdraw: boolean;
  canResolve: boolean;
};

export type EntryView = {
  sport: string;
  discipline: "singles" | "doubles";
  confirmationRequired: boolean;
  players: { id: number; name: string | null }[];
  defaults: { target: number; winBy: number; cap: number | null; bestOf: number };
  choices: { targets: { target: number; winBy: number; cap: number | null }[]; bestOf: number[] };
};

export type ForMatch = { result: ResultView | null; entry: EntryView | null; blocked: string | null };

// ── The club's own settings ─────────────────────────────────────────────────

export type ClubScoring = { sport: string | null; timeZone: string; defaults: RuleSet | null; confirmationRequired: boolean };

/** The club's sport, rules and whether results wait for the other side (from its `polls` module settings). */
export async function clubScoring(db: Db, clubId: number): Promise<ClubScoring | null> {
  const r = (
    await db.query(
      `SELECT t.sports, t.timezone, (SELECT m.settings FROM tenant_modules m WHERE m.tenant_id = t.id AND m.module_id = 'polls') AS settings FROM tenants t WHERE t.id = $1`,
      [clubId],
    )
  ).rows[0];
  if (!r) return null;
  const sport = scoredSportOf(Array.isArray(r.sports) ? r.sports.map(String) : []);
  const settings = r.settings && typeof r.settings === "object" ? (r.settings as Record<string, unknown>) : {};
  return {
    sport,
    timeZone: String(r.timezone),
    defaults: sport ? clubRuleSet(sport, settings.scoring) : null,
    confirmationRequired: settings.requireResultConfirmation === true,
  };
}

// ── Reading ─────────────────────────────────────────────────────────────────

/** Which side the viewer is on in a result, and what each action would do for them. */
function standingOf(side: "a" | "b" | null, admin: boolean, action: ResultAction): Standing {
  if (action === "admin_validate" || action === "admin_void") return admin ? "admin" : "other";
  return side === "a" ? "entering" : side === "b" ? "other" : "admin";
}

async function loadViews(db: Db, clubId: number, viewer: Viewer, where: string, params: unknown[]): Promise<ResultView[]> {
  const heads = (
    await db.query(
      `SELECT r.id, r.open_match_id, r.status, r.confirmation_required, r.validated_by, r.sport, r.discipline, r.rules, r.games, r.games_a, r.games_b,
              r.winner, r.played_on::text AS played_on, r.entered_at, r.entered_by, r.confirmed_by, r.dispute_note
         FROM match_results r
        WHERE r.tenant_id = $1 AND ${where}
        ORDER BY r.id DESC LIMIT 50`,
      [clubId, ...params],
    )
  ).rows;
  if (heads.length === 0) return [];
  const people = (
    await db.query(
      `SELECT rp.result_id, rp.player_id, rp.side, p.deleted_at IS NULL AS live, ${DISPLAY_NAME_SQL} AS name
         FROM match_result_players rp JOIN players p ON p.id = rp.player_id
        WHERE rp.tenant_id = $1 AND rp.result_id = ANY($2::int[])
        ORDER BY rp.result_id, rp.side, (rp.player_id = ANY($3::int[])) DESC, rp.player_id`,
      [clubId, heads.map((h: Row) => Number(h.id)), heads.map((h: Row) => Number(h.entered_by))],
    )
  ).rows;
  return heads.map((h: Row): ResultView => {
    const id = Number(h.id);
    const mine = people.filter((p: Row) => Number(p.result_id) === id);
    const yourSide = (mine.find((p: Row) => Number(p.player_id) === viewer.playerId)?.side as "a" | "b" | undefined) ?? null;
    const person = (p: Row): ResultPerson => {
      const name = String(p.name ?? "").trim();
      return { name: p.live === true && name !== "" ? name : null, you: Number(p.player_id) === viewer.playerId };
    };
    const status = String(h.status) as ResultStatus;
    const confirmed = h.confirmed_by !== null;
    const can = (action: ResultAction) => {
      const t = transition(status, action, standingOf(yourSide, viewer.admin, action), confirmed);
      return t.ok && t.changed;
    };
    return {
      id,
      openMatchId: Number(h.open_match_id),
      status,
      confirmationRequired: h.confirmation_required === true,
      validatedBy: (h.validated_by as ValidatedBy | null) ?? null,
      sport: String(h.sport),
      discipline: h.discipline as "singles" | "doubles",
      rules: h.rules as ResultView["rules"],
      games: (h.games as [number, number][]).map(([a, b]) => [Number(a), Number(b)]),
      gamesA: Number(h.games_a),
      gamesB: Number(h.games_b),
      winner: h.winner as "a" | "b",
      playedOn: String(h.played_on),
      enteredAt: iso(h.entered_at)!,
      sideA: mine.filter((p: Row) => p.side === "a").map(person),
      sideB: mine.filter((p: Row) => p.side === "b").map(person),
      yourSide,
      confirmed,
      disputeNote: (h.dispute_note as string | null) ?? null,
      canConfirm: yourSide !== null && can("confirm"),
      canDispute: yourSide !== null && can("dispute"),
      canWithdraw: yourSide !== null && can("withdraw"),
      canResolve: viewer.admin && status !== "void",
    };
  });
}

/** The people in an open match, in the order they joined; null when the club has no such game. */
async function gamePeople(db: Db, clubId: number, matchId: number) {
  const m = (await db.query(`SELECT starts_at, cancelled_at FROM open_matches WHERE tenant_id = $1 AND id = $2`, [clubId, matchId])).rows[0];
  if (!m) return null;
  const people = (
    await db.query(
      `SELECT mp.player_id, p.deleted_at IS NULL AS live, ${DISPLAY_NAME_SQL} AS name,
              EXISTS (SELECT 1 FROM club_members cm WHERE cm.tenant_id = mp.tenant_id AND cm.user_id = mp.player_id AND cm.status = 'active') AS active
         FROM open_match_players mp JOIN players p ON p.id = mp.player_id
        WHERE mp.tenant_id = $1 AND mp.match_id = $2 ORDER BY mp.joined_at, mp.player_id`,
      [clubId, matchId],
    )
  ).rows;
  return {
    startedAt: iso(m.starts_at)!,
    cancelled: m.cancelled_at !== null,
    people: people.map((p: Row) => ({ id: Number(p.player_id), name: String(p.name ?? "").trim() || null, ok: p.live === true && p.active === true })),
  };
}

/** A game's result and, when the viewer could enter one, what they may type. Null when the viewer has nothing to do with this game. */
export async function resultForMatch(db: Db, clubId: number, matchId: number, viewer: Viewer, now = new Date()): Promise<ForMatch | null> {
  const game = await gamePeople(db, clubId, matchId);
  if (!game) return null;
  const inGame = game.people.some((p) => p.id === viewer.playerId);
  if (!inGame && !viewer.admin) return null;
  const [result] = await loadViews(db, clubId, viewer, `r.open_match_id = $2 AND r.status <> 'void'`, [matchId]);
  if (result) return { result, entry: null, blocked: null };
  if (!inGame) return { result: null, entry: null, blocked: "not_in_game" };
  if (game.cancelled) return { result: null, entry: null, blocked: "cancelled" };
  if (Date.parse(game.startedAt) > now.getTime()) return { result: null, entry: null, blocked: "not_started" };
  const club = await clubScoring(db, clubId);
  if (!club?.sport || !club.defaults) return { result: null, entry: null, blocked: "no_rules" };
  // Two people play singles, four play doubles; anything else, or someone who has left the club, can't be recorded as one result.
  if (!(game.people.length === 2 || game.people.length === 4) || !game.people.every((p) => p.ok)) return { result: null, entry: null, blocked: "players_invalid" };
  const defaults = club.defaults;
  return {
    result: null,
    blocked: null,
    entry: {
      sport: defaults.sport,
      discipline: game.people.length === 2 ? "singles" : "doubles",
      confirmationRequired: club.confirmationRequired,
      players: game.people.filter((p) => p.id !== viewer.playerId).map((p) => ({ id: p.id, name: p.name })),
      defaults: { target: defaults.target, winBy: defaults.winBy, cap: defaults.cap, bestOf: defaults.bestOf },
      choices: entryChoices(defaults),
    },
  };
}

export async function getResult(db: Db, clubId: number, id: number, viewer: Viewer): Promise<ResultView | null> {
  const [view] = await loadViews(db, clubId, viewer, `r.id = $2`, [id]);
  if (!view) return null;
  // Only its players and the club's admins see a result.
  return view.yourSide !== null || viewer.admin ? view : null;
}

// ── Entering ────────────────────────────────────────────────────────────────

export type EnterInput = { partnerId?: number | null; games: readonly (readonly [number, number])[]; target?: number | null; bestOf?: number | null };
export type EnterError =
  | "not_found"
  | "forbidden"
  | "suspended"
  | "cancelled"
  | "not_started"
  | "no_rules"
  | "players_invalid"
  | "partner_required"
  | "partner_invalid"
  | "rules_invalid"
  | "exists"
  | "bad_score";

/** The text for a refused score, for the API's message and the logs: "game 2: need_two_clear; game 3: tie". */
export function problemsText(v: Extract<GamesVerdict, { ok: false }>): string {
  const parts = v.games.map((g) => `game ${g.game + 1}: ${g.problem}`);
  if (v.match) parts.push(`${v.match.problem}${v.match.game !== undefined ? ` (game ${v.match.game + 1})` : ""}`);
  return parts.join("; ");
}

export type EnterRefused = { code: EnterError; verdict?: Extract<GamesVerdict, { ok: false }> };

/**
 * Saves a result: the rules are checked again here, whatever the app showed.
 * Validated at once unless the club asks for the other side's word, then it
 * waits as `entered`. One statement writes the result and its players, and the
 * partial unique index lets only one result per game stand.
 */
export async function enterResult(db: Db, clubId: number, matchId: number, viewer: Viewer, input: EnterInput, now = new Date()): Promise<{ ok: true; value: ResultView } | ({ ok: false } & EnterRefused)> {
  const refuse = (code: EnterError, verdict?: Extract<GamesVerdict, { ok: false }>) => ({ ok: false as const, code, verdict });
  const game = await gamePeople(db, clubId, matchId);
  if (!game) return refuse("not_found");
  if (!game.people.some((p) => p.id === viewer.playerId)) return refuse("forbidden");
  if (game.cancelled) return refuse("cancelled");
  if (Date.parse(game.startedAt) > now.getTime()) return refuse("not_started");
  const club = await clubScoring(db, clubId);
  if (!club?.sport || !club.defaults) return refuse("no_rules");
  if (!game.people.every((p) => p.ok)) return refuse("players_invalid");
  const sides = sidesFor({ inGame: game.people.map((p) => p.id), enteredBy: viewer.playerId, partnerId: input.partnerId ?? null });
  if (!sides.ok) return refuse(sides.code === "not_in_game" ? "forbidden" : sides.code);
  const rules = pickRuleSet(club.defaults, { target: input.target ?? null, bestOf: input.bestOf ?? null });
  if (!rules) return refuse("rules_invalid");
  const verdict = checkGames(rules, input.games);
  if (!verdict.ok) return refuse("bad_score", verdict);

  const standing = (await db.query(`SELECT ${notSuspendedSql("p.id", "social")} AS ok FROM players p WHERE p.id = $1 AND p.deleted_at IS NULL`, [viewer.playerId])).rows[0];
  if (standing?.ok !== true) return refuse("suspended");

  const initial = statusOnEntry(club.confirmationRequired);
  const ids = [...sides.a, ...sides.b];
  const sideOf = [...sides.a.map(() => "a"), ...sides.b.map(() => "b")];
  let made: Row | undefined;
  try {
    made = (
      await db.query(
        `WITH r AS (
           INSERT INTO match_results (tenant_id, open_match_id, sport, discipline, rules, games, games_a, games_b, winner, played_on,
                                      status, confirmation_required, validated_by, validated_at, entered_by)
           SELECT m.tenant_id, m.id, $3::text, $4::text, $5::jsonb, $6::jsonb, $7::smallint, $8::smallint, $9::text, (m.starts_at AT TIME ZONE $10::text)::date,
                  $11::text, $12::boolean, $13::text, CASE WHEN $11::text = 'validated' THEN now() END, $14::integer
             FROM open_matches m
            WHERE m.tenant_id = $1 AND m.id = $2 AND m.cancelled_at IS NULL AND m.starts_at <= now()
           RETURNING tenant_id, id
         ), p AS (
           INSERT INTO match_result_players (tenant_id, result_id, player_id, side)
           SELECT r.tenant_id, r.id, x.player_id, x.side FROM r, unnest($15::int[], $16::text[]) AS x(player_id, side)
         )
         SELECT id FROM r`,
        [
          clubId, matchId, rules.sport, sides.discipline, JSON.stringify({ target: rules.target, winBy: rules.winBy, cap: rules.cap, bestOf: rules.bestOf }),
          JSON.stringify(input.games.map(([a, b]) => [a, b])), verdict.gamesA, verdict.gamesB, verdict.winner, club.timeZone,
          initial.status, club.confirmationRequired, initial.validatedBy, viewer.playerId, ids, sideOf,
        ],
      )
    ).rows[0];
  } catch (e) {
    // A result for this game is already there (someone entered it a moment ago).
    if ((e as { code?: string }).code === "23505") return refuse("exists");
    throw e;
  }
  if (!made) return refuse("not_started");
  const view = await getResult(db, clubId, Number(made.id), viewer);
  return view ? { ok: true, value: view } : refuse("not_found");
}

// ── The other side, the entering side and the admin ─────────────────────────

export type ChangeError = "not_found" | "forbidden" | TransitionError;
export type Change = { result: ResultView; changed: boolean };

async function sideOfViewer(db: Db, clubId: number, id: number, playerId: number): Promise<{ side: "a" | "b" | null; exists: boolean }> {
  const r = (
    await db.query(
      `SELECT (SELECT rp.side FROM match_result_players rp WHERE rp.tenant_id = r.tenant_id AND rp.result_id = r.id AND rp.player_id = $3) AS side
         FROM match_results r WHERE r.tenant_id = $1 AND r.id = $2`,
      [clubId, id, playerId],
    )
  ).rows[0];
  return { exists: !!r, side: (r?.side as "a" | "b" | null) ?? null };
}

/**
 * Runs one action: the statement for it changes the row only if it still
 * stands where the rules expected; when it changed nothing, the written rules
 * (`transition`) say whether that was a harmless repeat or a refusal.
 */
async function act(
  db: Db,
  clubId: number,
  id: number,
  viewer: Viewer,
  action: ResultAction,
  statement: string,
  params: unknown[],
): Promise<Result<Change, ChangeError>> {
  const { exists, side } = await sideOfViewer(db, clubId, id, viewer.playerId);
  if (!exists) return err("not_found");
  const isAdminAction = action === "admin_validate" || action === "admin_void";
  if (!isAdminAction && side === null) return err("not_found");
  if (isAdminAction && !viewer.admin) return err("forbidden");
  const done = await db.query(statement, [clubId, id, viewer.playerId, ...params]);
  const view = await getResult(db, clubId, id, viewer);
  if (!view) return err("not_found");
  if (done.rows.length > 0) return ok({ result: view, changed: true });
  // Nothing changed: a repeat that is fine (a confirm already given, a dispute already made), or a refusal.
  const t = transition(view.status, action, standingOf(side, viewer.admin, action), view.confirmed);
  return t.ok ? ok({ result: view, changed: false }) : err(t.code);
}

const SIDE_B = `EXISTS (SELECT 1 FROM match_result_players p WHERE p.tenant_id = r.tenant_id AND p.result_id = r.id AND p.player_id = $3 AND p.side = 'b')`;

/** The other side says the score is right: a waiting result is validated; a validated one just gets the word. */
export function confirmResult(db: Db, clubId: number, id: number, viewer: Viewer) {
  return act(
    db, clubId, id, viewer, "confirm",
    `UPDATE match_results r SET status = 'validated',
            validated_by = 'confirmed', validated_at = CASE WHEN r.status = 'entered' THEN now() ELSE r.validated_at END,
            confirmed_by = $3, confirmed_at = now(), updated_at = now()
      WHERE r.tenant_id = $1 AND r.id = $2 AND r.status IN ('entered', 'validated') AND r.confirmed_by IS NULL AND ${SIDE_B}
      RETURNING r.id`,
    [],
  );
}

/** The other side says it is wrong: the result is unvalidated until an admin settles it. */
export function disputeResult(db: Db, clubId: number, id: number, viewer: Viewer, note: string | null) {
  return act(
    db, clubId, id, viewer, "dispute",
    `UPDATE match_results r SET status = 'disputed', validated_by = NULL, validated_at = NULL,
            disputed_by = $3, disputed_at = now(), dispute_note = $4, updated_at = now()
      WHERE r.tenant_id = $1 AND r.id = $2 AND r.status IN ('entered', 'validated') AND ${SIDE_B}
      RETURNING r.id`,
    [note],
  );
}

/** Whoever entered a waiting result takes it back (a typing mistake); it can be entered again. */
export function withdrawResult(db: Db, clubId: number, id: number, viewer: Viewer) {
  return act(
    db, clubId, id, viewer, "withdraw",
    `UPDATE match_results r SET status = 'void', updated_at = now()
      WHERE r.tenant_id = $1 AND r.id = $2 AND r.status = 'entered' AND r.entered_by = $3
      RETURNING r.id`,
    [],
  );
}

/** A club admin settles a result: validate it as typed, or void it. */
export function resolveResult(db: Db, clubId: number, id: number, viewer: Viewer, outcome: "validate" | "void") {
  return outcome === "validate"
    ? act(
        db, clubId, id, viewer, "admin_validate",
        `UPDATE match_results r SET status = 'validated', validated_by = 'admin', validated_at = now(), resolved_by = $3, resolved_at = now(), updated_at = now()
          WHERE r.tenant_id = $1 AND r.id = $2 AND r.status IN ('disputed', 'entered')
          RETURNING r.id`,
        [],
      )
    : act(
        db, clubId, id, viewer, "admin_void",
        `UPDATE match_results r SET status = 'void', resolved_by = $3, resolved_at = now(), updated_at = now()
          WHERE r.tenant_id = $1 AND r.id = $2 AND r.status <> 'void'
          RETURNING r.id`,
        [],
      );
}
