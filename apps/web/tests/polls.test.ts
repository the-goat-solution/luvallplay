// Availability polls (build sheet item 1.3, module `polls`): the pure rules in
// packages/core/src/polls. A club admin offers 2-4 times; members answer
// yes, maybe or no for each; the admin sees which time suits most people.
// The screens and the API only ask these; they never decide on their own.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  POLL_ANSWERS,
  POLL_LIMITS,
  checkNewPoll,
  checkVotes,
  isPollOpen,
  rankOptions,
  tallyOptions,
  voterNameShown,
} from "@luvallplay/core/polls";

const NOW = new Date("2026-12-07T09:00:00.000Z");
const at = (iso: string) => new Date(iso).toISOString();
const slot = (startsAt: string, extra: { endsAt?: string | null; capacity?: number | null } = {}) => ({ startsAt, ...extra });

test("the answers and limits are what the screens and the database share", () => {
  assert.deepEqual(POLL_ANSWERS, ["yes", "maybe", "no"]);
  assert.equal(POLL_LIMITS.minOptions, 2);
  assert.equal(POLL_LIMITS.maxOptions, 4);
  assert.equal(POLL_LIMITS.title, 120);
  assert.equal(POLL_LIMITS.capacity, 500);
});

test("a new poll: a title, 2 to 4 future times, cleaned and in time order", () => {
  const r = checkNewPoll(
    {
      title: "  Which   night next week? ",
      options: [slot("2026-12-12T07:00:00Z", { endsAt: "2026-12-12T09:00:00Z", capacity: 16 }), slot("2026-12-10T07:00:00Z")],
      closesAt: "2026-12-09T09:00:00Z",
    },
    NOW,
  );
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.value.title, "Which night next week?");
  assert.deepEqual(r.value.options, [
    { position: 1, startsAt: at("2026-12-10T07:00:00Z"), endsAt: null, capacity: null },
    { position: 2, startsAt: at("2026-12-12T07:00:00Z"), endsAt: at("2026-12-12T09:00:00Z"), capacity: 16 },
  ]);
  assert.equal(r.value.closesAt, at("2026-12-09T09:00:00Z"));
});

test("a new poll without a closing time stays open until the admin closes it", () => {
  const r = checkNewPoll({ title: "Saturday or Sunday?", options: [slot("2026-12-12T07:00:00Z"), slot("2026-12-13T07:00:00Z")] }, NOW);
  assert.ok(r.ok);
  assert.equal(r.value.closesAt, null);
});

test("a new poll's refusals, each with its own code", () => {
  const two = [slot("2026-12-10T07:00:00Z"), slot("2026-12-11T07:00:00Z")];
  const cases: [string, Parameters<typeof checkNewPoll>[0]][] = [
    ["title_required", { title: "   ", options: two }],
    ["title_too_long", { title: "x".repeat(121), options: two }],
    ["too_few_options", { title: "T", options: [two[0]] }],
    ["too_many_options", { title: "T", options: [...two, slot("2026-12-12T07:00:00Z"), slot("2026-12-13T07:00:00Z"), slot("2026-12-14T07:00:00Z")] }],
    ["option_invalid", { title: "T", options: [two[0], slot("next Tuesday")] }],
    ["option_in_past", { title: "T", options: [two[0], slot("2026-12-07T08:59:00Z")] }],
    ["option_in_past", { title: "T", options: [two[0], slot(NOW.toISOString())] }],
    ["duplicate_option", { title: "T", options: [two[0], slot("2026-12-10T07:00:00.000Z")] }],
    ["end_before_start", { title: "T", options: [two[0], slot("2026-12-11T07:00:00Z", { endsAt: "2026-12-11T07:00:00Z" })] }],
    ["end_before_start", { title: "T", options: [two[0], slot("2026-12-11T07:00:00Z", { endsAt: "yesterday" })] }],
    ["capacity_invalid", { title: "T", options: [two[0], slot("2026-12-11T07:00:00Z", { capacity: 0 })] }],
    ["capacity_invalid", { title: "T", options: [two[0], slot("2026-12-11T07:00:00Z", { capacity: 501 })] }],
    ["capacity_invalid", { title: "T", options: [two[0], slot("2026-12-11T07:00:00Z", { capacity: 2.5 })] }],
    ["closes_invalid", { title: "T", options: two, closesAt: "soon" }],
    ["closes_in_past", { title: "T", options: two, closesAt: "2026-12-07T08:00:00Z" }],
    ["closes_after_options", { title: "T", options: two, closesAt: "2026-12-11T07:00:01Z" }],
  ];
  for (const [code, input] of cases) {
    const r = checkNewPoll(input, NOW);
    assert.deepEqual(r, { ok: false, code }, `${code}: ${JSON.stringify(input)}`);
  }
  // Closing exactly when the last time starts is fine: answers are in by then.
  assert.ok(checkNewPoll({ title: "T", options: two, closesAt: "2026-12-11T07:00:00Z" }, NOW).ok);
});

test("open or closed: closed early by an admin, or past its closing time; never reopened by the clock", () => {
  assert.equal(isPollOpen({ closedAt: null, closesAt: null }, NOW), true);
  assert.equal(isPollOpen({ closedAt: null, closesAt: "2026-12-07T09:00:01Z" }, NOW), true);
  assert.equal(isPollOpen({ closedAt: null, closesAt: NOW.toISOString() }, NOW), false, "closes at that moment");
  assert.equal(isPollOpen({ closedAt: null, closesAt: "2026-12-06T09:00:00Z" }, NOW), false);
  assert.equal(isPollOpen({ closedAt: "2026-12-06T09:00:00Z", closesAt: "2026-12-20T09:00:00Z" }, NOW), false, "closed early");
});

test("votes: one answer per offered time, only while the poll is open and the time is still ahead", () => {
  const poll = {
    closedAt: null,
    closesAt: null,
    options: [
      { id: 11, startsAt: "2026-12-10T07:00:00Z" },
      { id: 12, startsAt: "2026-12-11T07:00:00Z" },
      { id: 13, startsAt: "2026-12-07T08:00:00Z" },
    ],
  };
  assert.deepEqual(checkVotes(poll, [{ optionId: 11, answer: "yes" }, { optionId: 12, answer: "no" }], NOW), {
    ok: true,
    value: [{ optionId: 11, answer: "yes" }, { optionId: 12, answer: "no" }],
  });
  assert.deepEqual(checkVotes(poll, [], NOW), { ok: false, code: "no_votes" });
  assert.deepEqual(checkVotes(poll, [{ optionId: 99, answer: "yes" }], NOW), { ok: false, code: "unknown_option" });
  assert.deepEqual(checkVotes(poll, [{ optionId: 11, answer: "perhaps" as never }], NOW), { ok: false, code: "invalid_answer" });
  assert.deepEqual(checkVotes(poll, [{ optionId: 11, answer: "yes" }, { optionId: 11, answer: "no" }], NOW), { ok: false, code: "duplicate_option" });
  assert.deepEqual(checkVotes(poll, [{ optionId: 13, answer: "yes" }], NOW), { ok: false, code: "option_started" });
  assert.deepEqual(checkVotes({ ...poll, closedAt: "2026-12-07T08:30:00Z" }, [{ optionId: 11, answer: "yes" }], NOW), { ok: false, code: "poll_closed" });
  assert.deepEqual(checkVotes({ ...poll, closesAt: "2026-12-07T08:30:00Z" }, [{ optionId: 11, answer: "yes" }], NOW), { ok: false, code: "poll_closed" });
});

const OPTIONS = [
  { id: 1, position: 1, startsAt: "2026-12-10T07:00:00Z", capacity: null },
  { id: 2, position: 2, startsAt: "2026-12-11T07:00:00Z", capacity: 2 },
  { id: 3, position: 3, startsAt: "2026-12-12T07:00:00Z", capacity: null },
  { id: 4, position: 4, startsAt: "2026-12-09T07:00:00Z", capacity: null },
];
const VOTES = [
  { optionId: 1, playerId: 100, answer: "yes" as const },
  { optionId: 1, playerId: 101, answer: "maybe" as const },
  { optionId: 2, playerId: 100, answer: "yes" as const },
  { optionId: 2, playerId: 101, answer: "yes" as const },
  { optionId: 2, playerId: 102, answer: "yes" as const },
  { optionId: 3, playerId: 100, answer: "yes" as const },
  { optionId: 3, playerId: 101, answer: "no" as const },
  { optionId: 4, playerId: 102, answer: "maybe" as const },
  { optionId: 4, playerId: 101, answer: "yes" as const },
];

test("the tally counts each answer per time, with room left against the time's capacity", () => {
  const t = tallyOptions(OPTIONS, VOTES);
  assert.deepEqual(
    t.map((o) => [o.id, o.yes, o.maybe, o.no, o.spotsLeft]),
    [
      [1, 1, 1, 0, null],
      [2, 3, 0, 0, -1],
      [3, 1, 0, 1, null],
      [4, 1, 1, 0, null],
    ],
  );
  // A vote for a time the poll doesn't have is ignored, not counted somewhere else.
  assert.deepEqual(tallyOptions(OPTIONS.slice(0, 1), VOTES).map((o) => o.yes), [1]);
});

test("the overlap summary: most yes first, then most maybe, then fewest no, then the earlier time", () => {
  const ranked = rankOptions(tallyOptions(OPTIONS, VOTES));
  // 2 has 3 yes. 1 and 4 tie on 1 yes and 1 maybe and 0 no: the earlier (4, on the 9th) first. 3 has a no.
  assert.deepEqual(ranked.map((o) => o.id), [2, 4, 1, 3]);
  assert.deepEqual(ranked.map((o) => o.rank), [1, 2, 2, 4], "ties share a rank");
  assert.equal(ranked[0].best, true);
  assert.deepEqual(ranked.map((o) => o.best), [true, false, false, false]);
  // Nobody has answered: no time is "best", every time shares rank 1, in time order.
  const empty = rankOptions(tallyOptions(OPTIONS, []));
  assert.deepEqual(empty.map((o) => [o.id, o.rank, o.best]), [[4, 1, false], [1, 1, false], [2, 1, false], [3, 1, false]]);
  // Two times level on everything: both are best.
  const level = rankOptions(tallyOptions(OPTIONS.slice(0, 2), [{ optionId: 1, playerId: 1, answer: "yes" }, { optionId: 2, playerId: 1, answer: "yes" }]));
  assert.deepEqual(level.map((o) => [o.id, o.rank, o.best]), [[1, 1, true], [2, 1, true]]);
});

test("whose name a person sees: an admin sees every member; a member sees themselves and members who show on the leaderboard", () => {
  assert.equal(voterNameShown({ viewerId: 1, voterId: 2, viewerIsAdmin: true, voterVisible: false }), true);
  assert.equal(voterNameShown({ viewerId: 2, voterId: 2, viewerIsAdmin: false, voterVisible: false }), true, "your own");
  assert.equal(voterNameShown({ viewerId: 1, voterId: 2, viewerIsAdmin: false, voterVisible: true }), true);
  assert.equal(voterNameShown({ viewerId: 1, voterId: 2, viewerIsAdmin: false, voterVisible: false }), false, "hidden from the leaderboard: a count only");
});

test("the module is off for every club until a club is in POLLS_PILOT_TENANTS (and its own switch is on)", async () => {
  const { hiddenModuleOn } = await import("../lib/juniors/switch-rule.ts");
  const { MODULES } = await import("@luvallplay/modules");
  assert.equal(MODULES.find((m) => m.id === "polls")?.availability, "hidden", "ships dark");
  const PROD = { VERCEL_ENV: "production" };
  for (const env of [{}, PROD, { VERCEL_ENV: "preview" }, { ...PROD, POLLS_AVAILABILITY: "available" }, { ...PROD, SOCIAL_PILOT_TENANTS: "1" }]) {
    for (const club of [1, 2, null]) assert.equal(hiddenModuleOn("polls", null, env, club), false, `${JSON.stringify(env)} ${club}`);
  }
  assert.equal(hiddenModuleOn("polls", null, { ...PROD, POLLS_PILOT_TENANTS: "1" }, 1), true);
  assert.equal(hiddenModuleOn("polls", null, { ...PROD, POLLS_PILOT_TENANTS: "1" }, 2), false);
  assert.equal(hiddenModuleOn("social", null, { ...PROD, POLLS_PILOT_TENANTS: "1" }, 1), false, "the polls list opens nothing else");
  assert.equal(hiddenModuleOn("polls", null, { VERCEL_ENV: "preview", POLLS_AVAILABILITY: "available" }, 2), true, "outside production the word opens it");
});
