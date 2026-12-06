import { test } from "node:test";
import assert from "node:assert/strict";
import { COURT, courtCornersFor, courtLines, courtSpan, modeOfTeams, onCourt, playersIn } from "../../../packages/vision/src/match-analyzer.ts";
import { IdentityTracker, SINGLES_SLOTS, slotsFor, type PersonObs } from "../../../packages/vision/src/engine/identity.ts";
import { HitFusion, expectedPrecision, expectedRecall, type FusionContext } from "../../../packages/vision/src/engine/hits.ts";
import { MatchSim } from "../../../packages/vision/src/engine/sim.ts";
import { runSim, scoreHits, sideOfPlayer } from "../../../packages/vision/src/engine/simrun.ts";
import { saveStatsSchema } from "../lib/match-stats-db.ts";
import { labelSchema, labelsPayload } from "../lib/wolf-vision-db.ts";
import { shareSchema } from "../lib/wolf-vision-share.ts";
import { renderStatsEmail } from "../lib/wolf-vision-email.ts";

// Singles: one player a side. These pin the geometry, the identity rules, the two-player hit decoding, the
// simulator's singles games and the server shapes. The numbers are simulator-only: no real singles footage.

test("singles geometry: narrower court, same length; the alleys are out of play", () => {
  assert.equal(playersIn("singles"), 2);
  assert.equal(playersIn("doubles"), 4);
  const s = courtSpan("singles");
  const d = courtSpan("doubles");
  assert.ok(Math.abs(s.x0 - COURT.singlesInset) < 1e-9 && Math.abs(s.x1 - (COURT.width - COURT.singlesInset)) < 1e-9);
  assert.equal(s.y0, d.y0);
  assert.equal(s.y1, d.y1);
  // Detections just outside the doubles side line still count for doubles (a 1 m margin); singles is 0.46 m tighter.
  const alley = { x: -0.8, y: 3 };
  assert.ok(onCourt(alley, "doubles"));
  assert.ok(!onCourt(alley, "singles"));
  assert.ok(onCourt({ x: 3.05, y: 3 }, "singles"));
  const corners = courtCornersFor("singles");
  assert.equal(corners.length, 4);
  assert.ok(corners.every((c) => Math.abs(c.x - s.x0) < 1e-9 || Math.abs(c.x - s.x1) < 1e-9));
  assert.ok(courtLines("singles").some((l) => l.faint), "doubles-only lines are marked faint in singles");
  assert.ok(!courtLines("doubles").some((l) => l.faint));
});

test("singles mode follows the teams: one player a team is singles", () => {
  const one = { name: "A", players: [{}] };
  const two = { name: "B", players: [{}, {}] };
  assert.equal(modeOfTeams([one, one]), "singles");
  assert.equal(modeOfTeams([two, two]), "doubles");
});

test("singles identity: two players are picked up, the alley person is not, nobody crosses the net", () => {
  const slots = slotsFor("singles");
  assert.equal(slots, SINGLES_SLOTS);
  const tr = new IdentityTracker(slots, "singles");
  const look = (v: number) => {
    const l = new Array(33).fill(0);
    l[0] = l[11] = l[22] = v;
    return l;
  };
  const obs = (x: number, y: number, v: number): PersonObs => ({ box: [x * 100, 500 - 170, 50, 170], score: 0.9, look: look(v), p: { x, y }, mpp: 0.01 });
  for (let k = 0; k <= 60; k++) {
    const t = k / 15;
    const near = obs(3 + Math.sin(t), 3.4, 1);
    const far = obs(3 - Math.sin(t), 10, 0.2);
    // A spectator standing in the doubles alley, outside the singles court.
    const spectator = obs(-0.4, 4, 0.6);
    tr.update(t, [spectator, far, near]);
  }
  assert.ok(tr.ready);
  const t = 60 / 15;
  const a = tr.positionAt(0, t)!;
  const b = tr.positionAt(1, t)!;
  assert.ok(a.y < COURT.length / 2, `player 0 stays on the near side (y ${a.y.toFixed(1)})`);
  assert.ok(b.y > COURT.length / 2, `player 1 stays on the far side (y ${b.y.toFixed(1)})`);
  assert.ok(a.x > 0 && b.x > 0, "the person beside the court is not a player");
});

function ctx2(q = 0.9): FusionContext {
  return {
    quality: q,
    sideOf: (p) => (p === 0 ? 0 : 1),
    playersOn: (s) => [s],
    reach: () => null,
    swingNear: () => 0,
    players: 2,
    mode: "singles",
    audioOn: true,
  };
}

test("singles hits: strict alternation, and a missed reply is predicted", () => {
  const f = new HitFusion();
  // 0, 1, then 1 again 2.2 s later: the near player's reply is missing between them.
  for (const [t, p] of [[1, 0], [2.1, 1], [4.3, 1]] as const) {
    f.addCue({ t, kind: "audio", strength: 0.95 });
    f.addCue({ t: t + 0.07, kind: "swing", strength: 1, player: p });
  }
  f.update(10, ctx2());
  const H = f.hits;
  assert.equal(H.length, 4);
  assert.equal(H[2].status, "predicted");
  assert.equal(H[2].player, 0);
  assert.ok(H[2].t > 2.1 && H[2].t < 4.3);
  // After the repair the rally strictly alternates.
  for (let i = 1; i < H.length; i++) assert.notEqual(H[i].player, H[i - 1].player);
});

test("singles hits: the model tables are per mode and sensible", () => {
  for (const q of [0.3, 0.6, 0.9]) {
    for (const audio of [true, false]) {
      const r = expectedRecall(q, audio, "singles");
      const p = expectedPrecision(q, audio, "singles");
      assert.ok(r > 0 && r <= 1 && p > 0 && p <= 1, `q ${q} audio ${audio}: recall ${r}, precision ${p}`);
    }
  }
  assert.ok(expectedRecall(0.3, true, "singles") < expectedRecall(0.9, true, "singles"));
  assert.ok(expectedRecall(0.8, false, "singles") < expectedRecall(0.8, true, "singles"));
});

test("singles simulator: two players, strictly alternating truth hits, all inside the singles court", () => {
  const sim = new MatchSim({ w: 320, h: 180, seed: 5, mode: "singles" });
  assert.equal(sim.mode, "singles");
  assert.equal(sim.players.length, 2);
  const span = courtSpan("singles");
  for (let k = 0; k < 30 * 40; k++) {
    const f = sim.step();
    for (const p of f.truth.players) assert.ok(p.x >= span.x0 - 0.8 && p.x <= span.x1 + 0.8, `player x ${p.x.toFixed(2)} wanders outside the singles court`);
  }
  assert.ok(sim.hits.length >= 10, `only ${sim.hits.length} hits in 40 s`);
  assert.ok(sim.hits.every((h) => h.player === 0 || h.player === 1));
  // Within a rally, the hitter alternates; a rally gap restarts.
  let alternating = 0;
  for (let i = 1; i < sim.hits.length; i++) if (sim.hits[i].player !== sim.hits[i - 1].player) alternating++;
  assert.ok(alternating / (sim.hits.length - 1) > 0.8, `alternation ${alternating}/${sim.hits.length - 1}`);
});

test("scoreHits: singles side is player 0 near, player 1 far", () => {
  assert.equal(sideOfPlayer(0, "singles"), 0);
  assert.equal(sideOfPlayer(1, "singles"), 1);
  assert.equal(sideOfPlayer(1, "doubles"), 0);
  assert.equal(sideOfPlayer(2, "doubles"), 1);
  const truth = [{ t: 1, player: 0 }, { t: 2, player: 1 }];
  const found = [
    { t: 1.05, player: 0, p: 0.9, status: "seen" as const },
    { t: 2.05, player: 0, p: 0.9, status: "seen" as const },
  ];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const s = scoreHits(truth, found as any, 0.25, "singles");
  assert.equal(s.matched, 2);
  assert.equal(s.rightPlayer, 1);
  assert.equal(s.rightSide, 1, "the second hit was given to the wrong side");
});

test("singles end to end: the engine finds most hits and tells the two players apart (simulator)", () => {
  const r = runSim({ w: 640, h: 360, seed: 21, mode: "singles" }, 30);
  assert.ok(r.identity > 0.95, `identity ${r.identity.toFixed(2)}`);
  assert.ok(r.hits.truth >= 10);
  assert.ok(r.hits.precision >= 0.8, `precision ${r.hits.precision.toFixed(2)}`);
  assert.ok(r.hits.recall >= 0.6, `recall ${r.hits.recall.toFixed(2)}`);
  assert.ok(r.hits.side >= 0.8, `right side ${r.hits.side.toFixed(2)}`);
});

const player = (i: number) => ({ playerId: i, hits: 10, distance: 400, topSpeed: 4 });
const stats = (n: number) => ({ challengeId: 1, mode: "live" as const, duration: 600, rallies: 20, longestRally: 9, avgRallyShots: 4, fastestShotKmh: null, players: Array.from({ length: n }, (_, i) => player(i + 1)) });

test("stats schema: two players (singles) or four (doubles), nothing else", () => {
  assert.ok(saveStatsSchema.safeParse(stats(2)).success);
  assert.ok(saveStatsSchema.safeParse(stats(4)).success);
  assert.ok(!saveStatsSchema.safeParse(stats(1)).success);
  assert.ok(!saveStatsSchema.safeParse(stats(5)).success);
});

test("labels: singles hits are players 0 and 1; singles is saved as an object, doubles stays a bare array", () => {
  const hits = [{ t: 1, player: 0, rally: 0 }, { t: 2, player: 1, rally: 0 }];
  const singles = labelSchema.parse({ videoName: "v", duration: 10, mode: "singles", hits });
  assert.deepEqual(labelsPayload(singles), { mode: "singles", hits });
  const doubles = labelSchema.parse({ videoName: "v", duration: 10, hits });
  assert.deepEqual(labelsPayload(doubles), hits);
  assert.ok(!labelSchema.safeParse({ videoName: "v", duration: 10, mode: "singles", hits: [{ t: 1, player: 2, rally: 0 }] }).success);
  assert.ok(labelSchema.safeParse({ videoName: "v", duration: 10, mode: "doubles", hits: [{ t: 1, player: 3, rally: 0 }] }).success);
});

const share = (n: number) => ({
  teams: ["A", "B"],
  duration: 600,
  rallies: 10,
  longestRally: 5,
  avgRallyShots: 3,
  fastestShotKmh: null,
  players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, team: i < n / 2 ? 0 : 1, hits: 5, distance: 100, topSpeed: 3 })),
});

test("share schema: two or four players, not three", () => {
  assert.ok(shareSchema.safeParse(share(2)).success);
  assert.ok(shareSchema.safeParse(share(4)).success);
  assert.ok(!shareSchema.safeParse(share(3)).success);
  assert.ok(!shareSchema.safeParse(share(1)).success);
});

test("stats email: a singles game is called singles", () => {
  const e = renderStatsEmail({
    siteUrl: "https://example.org/",
    recipientName: "Anna",
    recipientIndex: 1,
    recordedBy: "Tim",
    playedAt: "Fri",
    teams: ["Tim", "Anna"],
    duration: 600,
    rallies: 10,
    longestRally: 5,
    avgRallyShots: 3,
    fastestShotKmh: null,
    players: [
      { name: "Tim", team: 0, hits: 20, distance: 300, topSpeed: 4 },
      { name: "Anna", team: 1, hits: 22, distance: 310, topSpeed: 4.2 },
    ],
  });
  assert.ok(e.html.includes("singles game"));
  assert.ok(e.html.includes("both players"));
  assert.ok(!e.html.includes("all four players"));
});
