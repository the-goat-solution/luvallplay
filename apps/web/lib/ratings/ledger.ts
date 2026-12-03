// Rating persistence, stage 1 (build sheet item 2.1; design
// docs/plans/build-sheet/2.1-rating-persistence-design.md §2): one club's
// verified games into the ledger (rating_matches, migration 0051).
//
// Rules of this file:
// - Only the core's checks decide what counts (packages/core/src/rating:
//   verifyMatchResult, verifyArenaChallenge). A recorded result counts once the
//   other side confirmed it or an admin validated it; an Arena challenge once
//   both sides did. Nothing here decides on its own.
// - Every source query names the club (`clubId`), and row-level security
//   narrows it again under TENANT_SCOPE=enforce: run it in that club's context.
// - The ledger's primary key is the game's id ("result:<club>:<id>"), so a game
//   is ledgered once however often it is validated, confirmed or retried, and
//   two refreshes at once can't both add it (ON CONFLICT DO NOTHING). A ledger
//   row is only ever touched for the club it belongs to.
// - A ledgered game that stops counting (voided, disputed) is excluded, never
//   deleted; it counts again if it is validated again. One the replay itself
//   refused (a merge that put one person on both sides) stays out
//   ("replay:" reasons are never re-included here).
// - A game's rated week is fixed when it is ledgered: its own week, or the
//   oldest open week when its own has frozen (`ratedPeriodFor`).
//
// Takes a small `Db` (lib/polls/store.ts), so tests and scripts share it.
import {
  disciplineOfSides,
  ratedPeriodFor,
  verifyArenaChallenge,
  verifyMatchResult,
  type RatingDiscipline,
  type Verdict,
} from "@luvallplay/core/rating";
import { scoredSportOf } from "@luvallplay/core/match-results";
import type { Db } from "../polls/store.ts";

export type { Db };
type Row = Record<string, unknown>;

/** Which sport and discipline a change touched: stage 2 rebuilds those. */
export type Touched = { sport: string; discipline: RatingDiscipline };

export type LedgerSync = {
  /** The club's local date the sync ran on (rated weeks are fixed by it). */
  today: string;
  added: number;
  reincluded: number;
  excluded: number;
  touched: Touched[];
};

export type LedgerOptions = {
  /** The Arena's challenges table for this deployment, or null to leave the Arena out (preview sandboxes). */
  arenaTable: string | null;
  /** The club's local date, when the caller knows it (tests); read from the club's time zone otherwise. */
  today?: string;
};

type Candidate = { verdict: Verdict; matchId: string; source: string };

const ints = (v: unknown): number[] => (Array.isArray(v) ? v.map(Number) : []);

/** The club's recorded game results (build sheet item 1.5), each with the core's verdict. */
async function matchResultCandidates(db: Db, clubId: number): Promise<Candidate[]> {
  const rows = (
    await db.query(
      `SELECT r.id, r.status, r.validated_by, r.sport, r.winner, r.played_on::text AS played_on,
              coalesce(array_agg(rp.player_id ORDER BY rp.player_id) FILTER (WHERE rp.side = 'a'), '{}') AS side_a,
              coalesce(array_agg(rp.player_id ORDER BY rp.player_id) FILTER (WHERE rp.side = 'b'), '{}') AS side_b
         FROM match_results r
         LEFT JOIN match_result_players rp ON rp.tenant_id = r.tenant_id AND rp.result_id = r.id
        WHERE r.tenant_id = $1
        GROUP BY r.id`,
      [clubId],
    )
  ).rows;
  return rows.map((r: Row) => {
    const verdict = verifyMatchResult(
      { id: Number(r.id), clubId, status: String(r.status), validatedBy: (r.validated_by as string | null) ?? null, sideA: ints(r.side_a), sideB: ints(r.side_b), playedOn: (r.played_on as string | null) ?? null, winner: (r.winner as string | null) ?? null },
      String(r.sport),
    );
    return { verdict, matchId: `result:${clubId}:${Number(r.id)}`, source: "match-result" };
  });
}

/** The club's finished, disputed or voided Arena challenges, each with the core's verdict. The Arena's sport is the club's. */
async function arenaCandidates(db: Db, clubId: number, table: string, sport: string): Promise<Candidate[]> {
  if (!/^[a-z_]+$/.test(table)) throw new Error("ratings: the Arena table name isn't a plain name.");
  const rows = (
    await db.query(
      `SELECT id, status, p1, p2, a1, a2, played_on::text AS played_on, score_posting, score_accepting, retired_by,
              entered_by, confirmed_by, auto_confirmed, disputed_at, resolved_by_admin
         FROM ${table} WHERE tenant_id = $1 AND status IN ('completed', 'disputed', 'void')`,
      [clubId],
    )
  ).rows;
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return rows.map((c: Row) => ({
    verdict: verifyArenaChallenge(
      {
        id: Number(c.id),
        clubId,
        status: String(c.status),
        posting: [num(c.p1), num(c.p2)],
        accepting: [num(c.a1), num(c.a2)],
        playedOn: (c.played_on as string | null) ?? null,
        scorePosting: num(c.score_posting),
        scoreAccepting: num(c.score_accepting),
        retiredBy: (c.retired_by as string | null) ?? null,
        enteredBy: num(c.entered_by),
        confirmedBy: num(c.confirmed_by),
        autoConfirmed: c.auto_confirmed === true,
        disputedAt: c.disputed_at ? String(c.disputed_at) : null,
        resolvedByAdmin: c.resolved_by_admin === true,
      },
      sport,
    ),
    matchId: `arena:${clubId}:${Number(c.id)}`,
    source: "arena",
  }));
}

/**
 * Brings one club's games into the ledger: new verified games are added
 * (once), ledgered games that stopped counting are excluded, and excluded
 * ones that count again come back. Safe to run any number of times, and
 * concurrently: every write is one statement keyed on the game's id.
 */
export async function syncClubLedger(db: Db, clubId: number, options: LedgerOptions): Promise<LedgerSync> {
  const club = (await db.query(`SELECT sports, (now() AT TIME ZONE timezone)::date::text AS today FROM tenants WHERE id = $1`, [clubId])).rows[0];
  if (!club) throw new Error(`ratings: no club ${clubId}`);
  const today = options.today ?? String(club.today);
  const clubSport = scoredSportOf(Array.isArray(club.sports) ? club.sports.map(String) : []);

  const candidates = await matchResultCandidates(db, clubId);
  if (options.arenaTable && clubSport) candidates.push(...(await arenaCandidates(db, clubId, options.arenaTable, clubSport)));

  const counting: Row[] = [];
  const notCounting: { match_id: string; reason: string }[] = [];
  for (const c of candidates) {
    const m = c.verdict.match;
    const discipline = m ? disciplineOfSides(m.sideA.length, m.sideB.length) : null;
    if (m && discipline && m.clubId === clubId) {
      counting.push({ match_id: m.id, source: m.source, sport: m.sport, discipline, played_on: m.date, side_a: m.sideA, side_b: m.sideB, winner: m.winner, rated_period: ratedPeriodFor(m.date, today) });
    } else {
      notCounting.push({ match_id: c.matchId, reason: c.verdict.excluded ?? "not_rated" });
    }
  }

  const touched = new Map<string, Touched>();
  const touch = (r: Row) => touched.set(`${r.sport}:${r.discipline}`, { sport: String(r.sport), discipline: r.discipline as RatingDiscipline });
  let added = 0;
  let reincluded = 0;
  let excluded = 0;

  if (counting.length > 0) {
    const done = (
      await db.query(
        `INSERT INTO rating_matches AS m (match_id, source, club_id, sport, discipline, played_on, side_a, side_b, winner, rated_period)
         SELECT x.match_id, x.source, $1, x.sport, x.discipline, x.played_on::date,
                ARRAY(SELECT jsonb_array_elements_text(x.side_a)::integer), ARRAY(SELECT jsonb_array_elements_text(x.side_b)::integer),
                x.winner, x.rated_period
           FROM jsonb_to_recordset($2::jsonb) AS x(match_id text, source text, sport text, discipline text, played_on text, side_a jsonb, side_b jsonb, winner text, rated_period integer)
         ON CONFLICT (match_id) DO UPDATE SET excluded_at = NULL, excluded_reason = NULL
          WHERE m.club_id = EXCLUDED.club_id AND m.excluded_at IS NOT NULL AND m.excluded_reason NOT LIKE 'replay:%'
         RETURNING m.sport, m.discipline, (xmax = 0) AS inserted`,
        [clubId, JSON.stringify(counting)],
      )
    ).rows;
    for (const r of done) {
      touch(r);
      if (r.inserted === true) added++;
      else reincluded++;
    }
  }
  if (notCounting.length > 0) {
    const done = (
      await db.query(
        `UPDATE rating_matches m SET excluded_at = now(), excluded_reason = left(x.reason, 40)
           FROM jsonb_to_recordset($2::jsonb) AS x(match_id text, reason text)
          WHERE m.match_id = x.match_id AND m.club_id = $1 AND m.excluded_at IS NULL
         RETURNING m.sport, m.discipline`,
        [clubId, JSON.stringify(notCounting)],
      )
    ).rows;
    for (const r of done) touch(r);
    excluded = done.length;
  }
  return { today, added, reincluded, excluded, touched: [...touched.values()] };
}
