// Singles (1v1) challenges and team-up requests sent from a profile or rank card (docs/plans/challenges.md,
// "Singles"; migration 0052): the points replay, who may send what, and who is told (lib/arena-notify.ts,
// docs/NOTIFICATIONS.md "The Arena"). No database: the notice's reads go to a fake.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PAIR_ASKS_PER_DAY,
  SINGLES_PENDING_MAX,
  achievementsFrom,
  pairAskBlocker,
  replayChallenges,
  singlesChallengeBlocker,
  type ReplayChallenge,
} from "../lib/ranks.ts";
import { arenaNotice, arenaReach, type ArenaNoticeEvent } from "../lib/arena-notify.ts";
import { NOTICE_TYPES } from "@luvallplay/core/notices";

const doubles = (id: number, date: string, posting: [number, number, number], accepting: [number, number, number], ps: number, as: number): ReplayChallenge => ({
  id, at: `${date}T10:00:00Z`, date, posting: { pairId: posting[0], players: [posting[1], posting[2]] }, accepting: { pairId: accepting[0], players: [accepting[1], accepting[2]] }, postingScore: ps, acceptingScore: as, retiredBy: null,
});
const singles = (id: number, date: string, a: number, b: number, ps: number, as: number): ReplayChallenge => ({
  id, at: `${date}T12:00:00Z`, date, format: "singles", posting: { pairId: 0, players: [a] }, accepting: { pairId: 0, players: [b] }, postingScore: ps, acceptingScore: as, retiredBy: null,
});

test("singles replay: the same points as doubles, for one player a side", () => {
  const base = (p: number) => (p === 1 ? 400 : 0); // 1 is a Pro Racket, 2 is new
  const { results } = replayChallenges([singles(1, "2027-01-05", 1, 2, 18, 21)], base);
  assert.equal(results.length, 2, "one result per player");
  const r2 = results.find((r) => r.playerId === 2)!;
  assert.deepEqual([r2.won, r2.base, r2.giantKiller, r2.newRival, r2.crownBounty, r2.total, r2.pairId], [true, 2, 2, 1, 0, 5, 0]);
  const r1 = results.find((r) => r.playerId === 1)!;
  assert.deepEqual([r1.won, r1.total], [false, 1], "losing costs nothing; New rival still counts");
});

test("singles replay: never crowns, never takes or defends the crown, and the crown pair can't lose it there", () => {
  const wp = () => 50; // everyone at Wooden Racket: the first doubles game between them crowns its winners
  const { crown, crownHistory, results } = replayChallenges(
    [singles(1, "2027-01-01", 1, 3, 21, 10), doubles(2, "2027-01-02", [10, 1, 2], [20, 3, 4], 21, 15), singles(3, "2027-01-03", 5, 1, 21, 9)],
    wp,
  );
  assert.equal(crownHistory.length, 1, "only the doubles game crowned anyone");
  assert.equal(crown?.pairId, 10, "player 1 losing a singles game doesn't cost pair 10 the crown");
  assert.equal(results.find((r) => r.challengeId === 3 && r.playerId === 5)!.crownBounty, 0);
  assert.equal(results.find((r) => r.challengeId === 2 && r.playerId === 1)!.newRival, 0, "3 was met in singles already: not a new rival");
});

test("singles history never counts towards Loyal Partner", () => {
  const games = Array.from({ length: 20 }, (_, i) => ({ challengeId: i + 1, date: `2027-02-${String(i + 1).padStart(2, "0")}`, won: false, retired: false, own: 10, other: 21, partnerId: null, opponentPairKey: `9-9`, giantKiller: false, crownBounty: false }));
  assert.equal(achievementsFrom(games, { ironWolf: null, polished: null })["loyal-partner"], undefined);
});

test("who may send a singles challenge", () => {
  const ok = { reach: "ok" as const, from: 1, between: null, pending: 0, sameTwoDates: [], today: "2027-01-10" };
  assert.equal(singlesChallengeBlocker(ok), null);
  assert.equal(singlesChallengeBlocker({ ...ok, reach: "self" }), "own");
  assert.equal(singlesChallengeBlocker({ ...ok, reach: "not_found" }), "not_found");
  assert.equal(singlesChallengeBlocker({ ...ok, reach: "blocked" }), "cant_reach");
  assert.equal(singlesChallengeBlocker({ ...ok, reach: "suspended" }), "cant_reach");
  assert.equal(singlesChallengeBlocker({ ...ok, between: { id: 4, status: "open", postedBy: 1 } }), "already_challenged");
  assert.equal(singlesChallengeBlocker({ ...ok, between: { id: 4, status: "open", postedBy: 2 } }), "they_challenged");
  assert.equal(singlesChallengeBlocker({ ...ok, between: { id: 4, status: "live", postedBy: 2 } }), "singles_busy");
  assert.equal(singlesChallengeBlocker({ ...ok, pending: SINGLES_PENDING_MAX }), "too_many_pending");
  assert.equal(singlesChallengeBlocker({ ...ok, sameTwoDates: ["2027-01-10", "2027-01-10", "2027-01-10"] }), "cap_today", "the same two: three a day, as the same four in doubles");
});

test("who may ask someone to team up", () => {
  const ok = { reach: "ok" as const, partners: false, busy: false, asksToday: 0, alreadyAsked: false };
  assert.equal(pairAskBlocker(ok), null);
  assert.equal(pairAskBlocker({ ...ok, reach: "self" }), "own");
  assert.equal(pairAskBlocker({ ...ok, reach: "blocked" }), "cant_reach");
  assert.equal(pairAskBlocker({ ...ok, partners: true }), "already_partners");
  assert.equal(pairAskBlocker({ ...ok, alreadyAsked: true }), "already_asked");
  assert.equal(pairAskBlocker({ ...ok, busy: true }), "pair_busy");
  assert.equal(pairAskBlocker({ ...ok, asksToday: PAIR_ASKS_PER_DAY }), "too_many_asks");
});

// A database that answers the two reads a notice makes: may the two deal with each other, and the actor's name.
function fakeDb(opts: { member?: boolean; unblocked?: boolean; unsuspended?: boolean; name?: string } = {}) {
  const asked: string[] = [];
  return {
    asked,
    query: async (text: string) => {
      asked.push(text);
      if (text.includes("AS unblocked")) return { rows: opts.member === false ? [] : [{ unblocked: opts.unblocked ?? true, unsuspended: opts.unsuspended ?? true }] };
      if (text.includes("AS name")) return { rows: [{ name: opts.name ?? "Linh" }] };
      return { rows: [] };
    },
  };
}
const club = { clubName: () => "Test Club", club: "test" };

test("reach: self, not in the club, blocked, suspended, ok", async () => {
  assert.equal(await arenaReach(fakeDb(), 1, 1, "test"), "self");
  assert.equal(await arenaReach(fakeDb({ member: false }), 1, 2, "test"), "not_found");
  assert.equal(await arenaReach(fakeDb({ unblocked: false }), 1, 2, "test"), "blocked");
  assert.equal(await arenaReach(fakeDb({ unsuspended: false }), 1, 2, "test"), "suspended");
  assert.equal(await arenaReach(fakeDb(), 1, 2, "test"), "ok");
  const db = fakeDb();
  await arenaReach(db, 1, 2, "test");
  assert.match(db.asked[0], /user_blocks/, "Social and Marketplace blocks count");
  assert.match(db.asked[0], /player_blocks/, "a block from a club card counts");
  assert.match(db.asked[0], /player_suspensions/);
  assert.match(db.asked[0], /cm\.status = 'active'/, "only active members (a banned or departed member isn't reached)");
  assert.match(db.asked[0], /deleted_at IS NULL/);
});

test("a singles challenge tells the person challenged, with a push and the Arena to answer in", async () => {
  const n = await arenaNotice(fakeDb(), { type: "singles_sent", actorId: 1, to: 2, challengeId: 9 }, club);
  assert.equal(n?.to, 2);
  assert.equal(n?.input.kind, "challenge");
  assert.equal(n?.input.type, "challengeSingles");
  assert.equal(NOTICE_TYPES.challengeSingles.kind, "challenge");
  assert.match(n!.input.title, /^Linh challenged you to a singles game \(1v1\)$/);
  assert.equal(n?.input.path, "/arena");
  assert.equal(n?.input.actor, "Linh");
  assert.notEqual(n?.input.push, false);
});

test("the answer goes back to the sender: accepted with a push, declined to the Inbox only", async () => {
  const yes = await arenaNotice(fakeDb({ name: "Huy" }), { type: "singles_answered", actorId: 2, to: 1, challengeId: 9, accepted: true }, club);
  assert.equal(yes?.to, 1);
  assert.equal(yes?.input.type, "challengeAnswer");
  assert.match(yes!.input.title, /Huy accepted your singles challenge/);
  assert.notEqual(yes?.input.push, false);
  const no = await arenaNotice(fakeDb({ name: "Huy" }), { type: "singles_answered", actorId: 2, to: 1, challengeId: 9, accepted: false }, club);
  assert.match(no!.input.title, /Huy declined/);
  assert.equal(no?.input.push, false);
});

test("team-up requests: the person asked is told; the asker hears the answer", async () => {
  const ask = await arenaNotice(fakeDb(), { type: "pair_asked", actorId: 1, to: 2 }, club);
  assert.deepEqual([ask?.to, ask?.input.type, ask?.input.kind], [2, "pairRequest", "challenge"]);
  assert.match(ask!.input.title, /Linh wants to team up/);
  const yes = await arenaNotice(fakeDb({ name: "Huy" }), { type: "pair_answered", actorId: 2, to: 1, accepted: true }, club);
  assert.deepEqual([yes?.to, yes?.input.type], [1, "pairAnswer"]);
  const no = await arenaNotice(fakeDb({ name: "Huy" }), { type: "pair_answered", actorId: 2, to: 1, accepted: false }, club);
  assert.equal(no?.input.push, false);
});

test("nobody is told about their own action, or by/about someone blocked, suspended or gone", async () => {
  const events: ArenaNoticeEvent[] = [
    { type: "singles_sent", actorId: 1, to: 2, challengeId: 9 },
    { type: "singles_answered", actorId: 2, to: 1, challengeId: 9, accepted: true },
    { type: "pair_asked", actorId: 1, to: 2 },
    { type: "pair_answered", actorId: 2, to: 1, accepted: false },
  ];
  for (const e of events) {
    assert.equal(await arenaNotice(fakeDb(), { ...e, to: e.actorId } as ArenaNoticeEvent, club), null, `${e.type}: not to oneself`);
    assert.equal(await arenaNotice(fakeDb({ unblocked: false }), e, club), null, `${e.type}: blocked`);
    assert.equal(await arenaNotice(fakeDb({ unsuspended: false }), e, club), null, `${e.type}: suspended`);
    assert.equal(await arenaNotice(fakeDb({ member: false }), e, club), null, `${e.type}: not an active member any more`);
  }
});
