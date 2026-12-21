// The weekly recap's pure part (build sheet item 2.5): which week is due when,
// and what a week's recap says from the ledger, the rating lines and the board
// (packages/core/src/recap). No database: the tables below are the rules.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { recapDueSomewhere } from "@luvallplay/core/recap";
import {
  UPSET_MAX_CHANCE,
  buildRecap,
  isoWeekKey,
  recapDue,
  weekOf,
  type RecapInput,
  type RecapPlayer,
} from "@luvallplay/core/recap";

const WEEK = weekOf("2026-12-02"); // Monday 30 November to Sunday 6 December 2026

describe("the week and when it is due", () => {
  test("ISO week keys, including the years' edges", () => {
    const table: [string, string][] = [
      ["2026-11-30", "2026-W49"],
      ["2026-12-06", "2026-W49"],
      ["2026-12-07", "2026-W50"],
      ["2026-01-01", "2026-W01"],
      ["2025-12-29", "2026-W01"],
      ["2027-01-01", "2026-W53"],
      ["2027-01-04", "2027-W01"],
      ["2024-12-30", "2025-W01"],
      ["2021-01-03", "2020-W53"],
    ];
    for (const [date, key] of table) assert.equal(isoWeekKey(date), key, date);
    assert.throws(() => isoWeekKey("2026-02-30"));
    assert.throws(() => isoWeekKey("tomorrow"));
  });

  test("a week runs Monday to Sunday", () => {
    assert.deepEqual(weekOf("2026-12-06"), { start: "2026-11-30", end: "2026-12-06", key: "2026-W49" });
    assert.deepEqual(weekOf("2026-11-30"), { start: "2026-11-30", end: "2026-12-06", key: "2026-W49" });
    assert.deepEqual(weekOf("2027-01-01"), { start: "2026-12-28", end: "2027-01-03", key: "2026-W53" });
  });

  test("due from Sunday 18:00 until Monday 06:00 club time, for the week that ends on that Sunday", () => {
    const table: [string, number, string | null][] = [
      ["2026-12-06", 17, null], // Sunday afternoon: not yet
      ["2026-12-06", 18, "2026-W49"],
      ["2026-12-06", 23, "2026-W49"],
      ["2026-12-07", 0, "2026-W49"], // after midnight: still that Sunday's week
      ["2026-12-07", 5, "2026-W49"],
      ["2026-12-07", 6, null], // Monday morning: over
      ["2026-12-05", 20, null], // Saturday
      ["2026-12-09", 12, null],
      ["2027-01-03", 19, "2026-W53"], // a Sunday at the year's end
      ["2027-01-04", 2, "2026-W53"],
    ];
    for (const [date, hour, key] of table) assert.equal(recapDue({ date, hour })?.key ?? null, key, `${date} ${hour}:00`);
    assert.throws(() => recapDue({ date: "2026-12-06", hour: 24 }));
    assert.throws(() => recapDue({ date: "2026-12-06", hour: 1.5 }));
  });
});

// A settled player (10 games, RD 60) unless said otherwise.
function player(id: number, from: number, to: number, o: Partial<{ eligible: boolean; onBoard: boolean; weekGames: number; rd: number; beforeGames: number; afterGames: number; beforeRd: number }> = {}): RecapPlayer {
  const weekGames = o.weekGames ?? 2;
  const afterGames = o.afterGames ?? 10;
  return {
    playerId: id,
    // Opted out (not eligible) means off the board too, unless a test says the person is on it but may not be named.
    onBoard: o.onBoard ?? o.eligible ?? true,
    eligible: o.eligible ?? true,
    before: { rating: from, rd: o.beforeRd ?? o.rd ?? 60, games: o.beforeGames ?? afterGames - weekGames, lastPlayed: "2026-11-20" },
    after: { rating: to, rd: o.rd ?? 60, games: afterGames, lastPlayed: "2026-12-05" },
    weekGames,
  };
}

const game = (id: string, a: number[], b: number[], winner: "a" | "b" | "draw" = "a") => ({ id, sideA: a, sideB: b, winner });

function input(over: Partial<RecapInput> = {}): RecapInput {
  return { week: WEEK, matches: [game("result:1:1", [1, 2], [3, 4])], players: [], lines: [], ...over };
}

describe("a week with nothing to report", () => {
  test("no validated games: no recap at all (nothing is posted)", () => {
    assert.equal(buildRecap(input({ matches: [], players: [player(1, 1500, 1520)] })), null);
  });

  test("games but nobody who may be named: the count only", () => {
    const r = buildRecap(input({ players: [player(1, 1500, 1540, { eligible: false }), player(2, 1500, 1540, { eligible: false })] }));
    assert.deepEqual(r, { week: WEEK, matches: 1, notable: [], movers: [], climb: null, poll: null });
  });

  test("the same game listed twice counts once", () => {
    const r = buildRecap(input({ matches: [game("result:1:1", [1, 2], [3, 4]), game("result:1:1", [1, 2], [3, 4]), game("arena:1:7", [1, 3], [2, 4], "b")] }));
    assert.equal(r?.matches, 2);
  });
});

describe("top movers", () => {
  test("the three largest gains, largest first, on the whole points shown", () => {
    const players = [player(1, 1500, 1510), player(2, 1500, 1560), player(3, 1500, 1530), player(4, 1500, 1545), player(5, 1500, 1490)];
    const r = buildRecap(input({ players }))!;
    assert.deepEqual(r.movers.map((m) => [m.playerId, m.change]), [[2, 60], [4, 45], [3, 30]]);
    assert.deepEqual(r.movers[0], { playerId: 2, before: 1500, after: 1560, change: 60 });
  });

  test("fewer than three movers: just those, and none when nobody gained", () => {
    const some = buildRecap(input({ players: [player(1, 1500, 1520), player(2, 1500, 1480), player(3, 1500, 1500)] }))!;
    assert.deepEqual(some.movers.map((m) => m.playerId), [1]);
    const none = buildRecap(input({ players: [player(2, 1500, 1480), player(3, 1500, 1500)] }))!;
    assert.deepEqual(none.movers, []);
  });

  test("a gain that rounds to nothing is not a gain; fractions round as the board shows them", () => {
    const r = buildRecap(input({ players: [player(1, 1500.2, 1500.4), player(2, 1500.4, 1501.6)] }))!;
    // 1500.2 -> 1500.4 is 1500 -> 1500: nothing. 1500.4 -> 1501.6 is 1500 -> 1502: +2.
    assert.deepEqual(r.movers.map((m) => [m.playerId, m.change]), [[2, 2]]);
  });

  test("a tie on points goes to who played more, then the steadier rating, then the lower id", () => {
    const players = [
      player(7, 1500, 1520, { weekGames: 2, rd: 70 }),
      player(5, 1500, 1520, { weekGames: 3, rd: 90 }),
      player(6, 1500, 1520, { weekGames: 2, rd: 60 }),
      player(4, 1500, 1520, { weekGames: 2, rd: 60 }),
    ];
    assert.deepEqual(buildRecap(input({ players }))!.movers.map((m) => m.playerId), [5, 4, 6]);
  });

  test("a provisional player (under 5 games, or RD over 110) is never a mover, however big the jump", () => {
    const players = [
      player(1, 1500, 1650, { afterGames: 3, weekGames: 3 }), // new: 3 games
      player(2, 1500, 1640, { rd: 111 }), // RD too wide
      player(3, 1500, 1620, { afterGames: 4, weekGames: 1 }), // 4 games
      player(4, 1500, 1510), // settled
      player(5, 1500, 1520, { afterGames: 5, weekGames: 1, rd: 110 }), // exactly settled (5 games, RD 110)
    ];
    assert.deepEqual(buildRecap(input({ players }))!.movers.map((m) => m.playerId), [5, 4]);
  });

  test("only people who played this week", () => {
    const r = buildRecap(input({ players: [player(1, 1500, 1520, { weekGames: 0 }), player(2, 1500, 1510)] }))!;
    assert.deepEqual(r.movers.map((m) => m.playerId), [2]);
  });

  test("someone who opted out of ranking, or may not be named, is left out even with the biggest gain", () => {
    const r = buildRecap(input({ players: [player(1, 1500, 1600, { eligible: false }), player(2, 1500, 1510)] }))!;
    assert.deepEqual(r.movers.map((m) => m.playerId), [2]);
  });
});

describe("biggest climb", () => {
  // Before: 1 (1600), 2 (1550), 3 (1500), 4 (1450). Everyone settled.
  const board = (to: Record<number, number>, o: Record<number, Partial<Parameters<typeof player>[3]>> = {}) =>
    [[1, 1600], [2, 1550], [3, 1500], [4, 1450]].map(([id, from]) => player(id, from, to[id] ?? from, { weekGames: to[id] === undefined ? 0 : 2, ...o[id] }));

  test("4th to 1st beats 3rd to 2nd", () => {
    const r = buildRecap(input({ players: board({ 4: 1650, 3: 1560 }) }))!;
    assert.deepEqual(r.climb, { playerId: 4, from: 4, to: 1, places: 3 });
  });

  test("no one rose: no climb", () => {
    assert.equal(buildRecap(input({ players: board({ 1: 1610, 2: 1555 }) }))!.climb, null);
    assert.equal(buildRecap(input({ players: board({}) }))!.climb, null);
  });

  test("someone who only slipped is not a climb; the one who passed them is", () => {
    // 1 falls from 1600 to 1500 and 2 rises past it. 3 did not play, so its shared 2nd place is not a climb.
    const r = buildRecap(input({ players: board({ 1: 1500, 2: 1620 }) }))!;
    assert.deepEqual(r.climb, { playerId: 2, from: 2, to: 1, places: 1 });
  });

  test("equal climbs: the larger rating gain, then who played more, then the lower id", () => {
    const equalPlaces = (gain3: number, gain4: number, games3: number, games4: number) =>
      buildRecap(
        input({
          players: [
            player(1, 1600, 1600, { weekGames: 0 }),
            player(2, 1550, 1540, { weekGames: 2 }),
            player(3, 1540, 1540 + gain3, { weekGames: games3 }),
            player(4, 1530, 1530 + gain4, { weekGames: games4 }),
          ],
        }),
      )!.climb;
    // 3 passes 2 (3rd to 2nd) and 4 passes 2 (4th to 3rd): one place each.
    assert.deepEqual(equalPlaces(15, 20, 2, 2), { playerId: 4, from: 4, to: 3, places: 1 }); // 4 gained more
    assert.deepEqual(equalPlaces(25, 20, 2, 2), { playerId: 3, from: 3, to: 2, places: 1 }); // 3 gained more
    assert.equal(equalPlaces(20, 20, 2, 3)?.playerId, 4); // level on points: 4 played more
    assert.equal(equalPlaces(20, 20, 2, 2)?.playerId, 3); // level on both: the lower id
  });

  test("a provisional player is not on the board: never a climb, and not counted in anyone's place", () => {
    // 5 is new (3 games) and shoots past everyone: not ranked before or after.
    const players = [...board({ 3: 1510 }), player(5, 1400, 1700, { afterGames: 3, weekGames: 3 })];
    const r = buildRecap(input({ players }))!;
    assert.equal(r.climb, null);
    assert.equal(r.movers.some((m) => m.playerId === 5), false);
  });

  test("a player who settles this week was not ranked before, so they have nothing to climb from", () => {
    // 5 had 3 games before and 6 after: ranked only afterwards.
    const players = [...board({}), player(5, 1500, 1700, { beforeGames: 3, afterGames: 6, weekGames: 3 })];
    assert.equal(buildRecap(input({ players }))!.climb, null);
  });

  test("a player who opted out of ranking is not on the board and does not hold anyone's place", () => {
    // Without 1 (opted out, 1600) the order before is 2, 3, 4; 4 jumps to the top.
    const players = board({ 4: 1700 }).map((p) => (p.playerId === 1 ? { ...p, eligible: false, onBoard: false } : p));
    assert.deepEqual(buildRecap(input({ players }))!.climb, { playerId: 4, from: 3, to: 1, places: 2 });
  });

  test("someone on the board who may not be named still holds their place, and is never the climber", () => {
    // 1 (1600) is on the board but not eligible to be named (no Community profile): 4 passes 1, 2 and 3.
    const players = board({ 4: 1700, 3: 1520 }).map((p) => (p.playerId === 1 ? { ...p, eligible: false } : p));
    assert.deepEqual(buildRecap(input({ players }))!.climb, { playerId: 4, from: 4, to: 1, places: 3 });
    const climbingUnnamed = board({ 1: 1500, 2: 1520 }).map((p) => (p.playerId === 2 ? { ...p, eligible: false } : p));
    assert.equal(buildRecap(input({ players: climbingUnnamed }))!.climb, null);
  });

  test("players level on the shown rating share a place", () => {
    // 3 rises to the same shown rating as 2: both 2nd.
    const r = buildRecap(input({ players: board({ 3: 1550 }) }))!;
    assert.deepEqual(r.climb, { playerId: 3, from: 3, to: 2, places: 1 });
  });
});

describe("notable games", () => {
  const people = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => player(id, 1500, 1500, { weekGames: 0 }));
  const lines = (matchId: string, ids: number[], expected: number) => ids.map((playerId) => ({ playerId, matchId, expected }));

  test("upsets only, the longest odds first, at most three", () => {
    const matches = [game("g1", [1, 2], [3, 4]), game("g2", [1, 3], [2, 4]), game("g3", [5, 6], [7, 8]), game("g4", [1, 4], [2, 3]), game("g5", [5, 7], [6, 8])];
    const all = [...lines("g1", [1, 2], 0.31), ...lines("g2", [1, 3], 0.12), ...lines("g3", [5, 6], 0.4), ...lines("g4", [1, 4], 0.55), ...lines("g5", [5, 7], 0.2)];
    const r = buildRecap(input({ matches, players: people, lines: all }))!;
    assert.deepEqual(r.notable.map((n) => [n.matchId, n.chance]), [["g2", 12], ["g5", 20], ["g1", 31]]);
    assert.equal(UPSET_MAX_CHANCE, 0.4);
  });

  test("a favourite's win, a draw and a game with no rating line are not notable; the chance is the winners' mean", () => {
    const matches = [game("w", [1, 2], [3, 4]), game("d", [1, 2], [3, 4], "draw"), game("n", [1, 2], [3, 4]), game("m", [1, 2], [3, 4], "b")];
    const all = [...lines("w", [1, 2], 0.7), ...lines("d", [1, 2], 0.1), { playerId: 3, matchId: "m", expected: 0.2 }, { playerId: 4, matchId: "m", expected: 0.3 }];
    const r = buildRecap(input({ matches, players: people, lines: all }))!;
    assert.deepEqual(r.notable, [{ matchId: "m", winners: [3, 4], losers: [1, 2], chance: 25 }]);
  });

  test("a game with anyone who may not be named is left out whole", () => {
    const matches = [game("a", [1, 2], [3, 4]), game("b", [5, 6], [7, 8])];
    const all = [...lines("a", [1, 2], 0.1), ...lines("b", [5, 6], 0.2)];
    const players = people.map((p) => (p.playerId === 4 ? { ...p, eligible: false } : p));
    const r = buildRecap(input({ matches, players, lines: all }))!;
    assert.deepEqual(r.notable.map((n) => n.matchId), ["b"]);
    assert.equal(r.matches, 2);
  });

  test("equal odds keep a fixed order", () => {
    const matches = [game("z", [1, 2], [3, 4]), game("y", [5, 6], [7, 8])];
    const all = [...lines("z", [1, 2], 0.3), ...lines("y", [5, 6], 0.3)];
    assert.deepEqual(buildRecap(input({ matches, players: people, lines: all }))!.notable.map((n) => n.matchId), ["y", "z"]);
  });
});

describe("the poll", () => {
  test("an open poll is carried through; none is null", () => {
    assert.deepEqual(buildRecap(input({ poll: { id: 9, title: "Next week" } }))!.poll, { id: 9, title: "Next week" });
    assert.equal(buildRecap(input())!.poll, null);
    assert.equal(buildRecap(input({ poll: null }))!.poll, null);
  });
});

describe("the recap job needs no database outside the window (the compute diet)", () => {
  const at = (iso: string) => recapDueSomewhere(new Date(iso));
  test("in UTC, Sunday 04:00 to Monday 18:00 holds every time zone's Sunday 18:00 to Monday 06:00", () => {
    // 2026-12-20 is a Sunday.
    assert.equal(at("2026-12-20T03:59:00Z"), false);
    assert.equal(at("2026-12-20T04:00:00Z"), true, "Sunday 18:00 at UTC+14 (Kiribati)");
    assert.equal(at("2026-12-20T05:00:00Z"), true, "Sunday 18:00 in New Zealand's summer");
    assert.equal(at("2026-12-21T17:59:00Z"), true, "Monday 05:59 at UTC-12");
    assert.equal(at("2026-12-21T18:00:00Z"), false);
    for (const day of ["2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"]) assert.equal(at(`${day}T12:00:00Z`), false, day);
  });
  test("every two hours on Sunday and Monday (UTC) gives each time zone's twelve hours at least five calls", () => {
    const calls: Date[] = [];
    for (const day of ["2026-12-20", "2026-12-21"]) for (let h = 0; h < 24; h += 2) calls.push(new Date(`${day}T${String(h).padStart(2, "0")}:35:00Z`));
    for (let offset = -12 * 60; offset <= 14 * 60; offset += 15) {
      const inWindow = calls.filter((c) => {
        const local = new Date(c.getTime() + offset * 60_000);
        const dow = local.getUTCDay();
        const hour = local.getUTCHours();
        return (dow === 0 && hour >= 18) || (dow === 1 && hour < 6);
      });
      assert.ok(inWindow.length >= 5, `offset ${offset} min: ${inWindow.length} calls`);
      for (const c of inWindow) assert.equal(recapDueSomewhere(c), true);
    }
  });
});
