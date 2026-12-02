// The automatic cutover's rules (lib/cutover-engine.ts; the sunset plan §5
// and the owner's D1–D5): dates, play days and the holiday freeze, the store
// approval, the 60% gate and the "pages move" email, the hold and the
// owner's hand, and the stages whose code isn't built yet.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  APP_PERCENT_NEEDED,
  APP_SHARE_NEEDED,
  EMPTY_STATE,
  MIN_ACTIVE_MEMBERS,
  STAGE_BUILT,
  STAGE_DATES,
  addDays,
  decideCutover,
  firstSwitchDay,
  inHolidayFreeze,
  isDateKey,
  isSwitchDay,
  parseCutoverState,
  readCutoverEnv,
  type CutoverEnv,
  type CutoverInputs,
  type CutoverState,
} from "../lib/cutover-engine.ts";

// The club plays on Wednesday and Friday evenings (lib/constants.ts MEMBERSHIP_ACCESS_DAYS).
const playsOn = (day: string) => [3, 5].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
const ALL_BUILT = { 1: true, 2: true, 3: true, 4: true } as const;
const ENV: CutoverEnv = { appUrl: true, storeLinks: true, startDate: "2026-12-16", hold: false, override: null, sendEmails: true };
const MET = { active: 50, inApp: 31 }; // 62%
const NOT_MET = { active: 50, inApp: 29 }; // 58%

function inputs(over: Partial<CutoverInputs> = {}): CutoverInputs {
  return {
    today: "2027-01-05",
    env: ENV,
    state: { ...EMPTY_STATE, reached: {} },
    isPlayDay: playsOn,
    usage: MET,
    pending: { invite: 0, pages_move: 0 },
    batch: 40,
    built: ALL_BUILT,
    ...over,
  };
}
const at = (stage: 0 | 1 | 2 | 3 | 4, reached: CutoverState["reached"], pagesMove: CutoverState["pagesMove"] = null): CutoverState => ({ stage, reached, pagesMove });

describe("days", () => {
  test("the owner's dates (D2) are mornings without a play session, outside the holiday freeze", () => {
    assert.deepEqual([STAGE_DATES[2].earliest, STAGE_DATES[3].earliest, STAGE_DATES[4].earliest], ["2027-01-05", "2027-01-07", "2027-01-11"]);
    for (const d of ["2027-01-05", "2027-01-07", "2027-01-11", "2027-01-18"]) assert.equal(isSwitchDay(d, playsOn), true, d);
    assert.deepEqual(["2027-01-05", "2027-01-07", "2027-01-11", "2027-01-18"].map((d) => new Date(`${d}T00:00:00Z`).getUTCDay()), [2, 4, 1, 1]);
  });

  test("no switch on a play day (Wednesday, Friday, or a session in the calendar) or from 24 Dec to 4 Jan", () => {
    assert.equal(isSwitchDay("2027-01-06", playsOn), false, "Wednesday");
    assert.equal(isSwitchDay("2027-01-08", playsOn), false, "Friday");
    assert.equal(isSwitchDay("2027-01-12", (d) => d === "2027-01-12"), false, "an extra session on a Tuesday");
    for (const d of ["2026-12-24", "2026-12-28", "2026-12-31", "2027-01-01", "2027-01-04"]) assert.equal(inHolidayFreeze(d), true, d);
    for (const d of ["2026-12-23", "2027-01-05"]) assert.equal(inHolidayFreeze(d), false, d);
    assert.equal(firstSwitchDay("2026-12-24", playsOn), "2027-01-05");
    assert.equal(firstSwitchDay("2027-01-06", playsOn), "2027-01-07");
    assert.equal(addDays("2026-12-30", 3), "2027-01-02");
  });

  test("dates and stored states are checked for their shape", () => {
    assert.equal(isDateKey("2026-12-16"), true);
    for (const v of ["2026-13-01", "2026-02-30", "16/12/2026", "", null, 20261216]) assert.equal(isDateKey(v), false, String(v));
    assert.deepEqual(parseCutoverState(null), EMPTY_STATE);
    assert.deepEqual(parseCutoverState({ stage: 7, reached: { "1": "nope" }, pagesMove: { date: "x" } }), EMPTY_STATE);
    assert.deepEqual(parseCutoverState({ stage: 2, reached: { "1": "2026-12-17", "2": "2027-01-05" }, pagesMove: { date: "2027-01-05", announcedOn: "2027-01-02" }, lease: "x" }), {
      stage: 2,
      reached: { "1": "2026-12-17", "2": "2027-01-05" },
      pagesMove: { date: "2027-01-05", announcedOn: "2027-01-02" },
    });
  });

  test("the environment: start date, hold and dry run", () => {
    const e = readCutoverEnv({ PLAYER_APP_CUTOVER_START: " 2026-12-16 ", PLAYER_APP_CUTOVER: "HOLD", CUTOVER_EMAILS: "send" }, { appUrl: true, storeLinks: true, override: null });
    assert.deepEqual(e, { appUrl: true, storeLinks: true, startDate: "2026-12-16", hold: true, override: null, sendEmails: true });
    const f = readCutoverEnv({ PLAYER_APP_CUTOVER_START: "16 Dec", CUTOVER_EMAILS: "yes" }, { appUrl: true, storeLinks: false, override: 2 });
    assert.equal(f.startDate, null);
    assert.equal(f.hold, false);
    assert.equal(f.sendEmails, false, "anything but 'send' is a dry run");
    assert.equal(f.override, 2);
  });
});

describe("stage 1: only after both stores approved (D1)", () => {
  const zero = (over: Partial<CutoverInputs>) => decideCutover(inputs({ today: "2026-12-17", ...over }));

  test("store links and the start date set, the day reached, a morning without play: stage 1 and the invitation", () => {
    const d = zero({ pending: { invite: 120, pages_move: 120 } });
    assert.equal(d.advanceTo, 1);
    assert.deepEqual(d.send, ["invite"]);
    assert.deepEqual(d.next, { stage: 2, earliest: "2027-01-05" });
  });

  test("waits without both store links, without the start date, before it, on a play day, in the freeze", () => {
    assert.equal(zero({ env: { ...ENV, storeLinks: false } }).advanceTo, null);
    assert.match(zero({ env: { ...ENV, storeLinks: false } }).waiting.join(" "), /store links/);
    assert.equal(zero({ env: { ...ENV, startDate: null } }).advanceTo, null);
    assert.equal(zero({ today: "2026-12-15" }).advanceTo, null, "before the start date");
    assert.equal(zero({ today: "2026-12-16" }).advanceTo, null, "Wednesday: play day");
    assert.equal(zero({ today: "2026-12-29", env: { ...ENV, startDate: "2026-12-28" } }).advanceTo, null, "holiday freeze");
    assert.equal(zero({ today: "2027-01-05", env: { ...ENV, startDate: "2026-12-28" } }).advanceTo, 1, "first morning after the freeze");
  });

  test("invitations wait out the holidays (24 Dec–4 Jan) and go again from 5 Jan; the 'pages move' email doesn't wait", () => {
    const one = at(1, { "1": "2026-12-22" });
    assert.deepEqual(decideCutover(inputs({ today: "2026-12-23", state: one, pending: { invite: 5, pages_move: 5 } })).send, ["invite"]);
    for (const today of ["2026-12-24", "2026-12-31", "2027-01-04"]) assert.deepEqual(decideCutover(inputs({ today, state: one, pending: { invite: 5, pages_move: 0 } })).send, [], today);
    assert.deepEqual(decideCutover(inputs({ today: "2027-01-05", state: one, pending: { invite: 5, pages_move: 0 } })).send, ["invite"]);
    const told = at(1, { "1": "2026-12-17" }, { date: "2027-01-05", announcedOn: "2027-01-02" });
    assert.deepEqual(decideCutover(inputs({ today: "2027-01-03", state: told, pending: { invite: 5, pages_move: 5 } })).send, ["pages_move"]);
  });

  test("the invitation is a dry run unless CUTOVER_EMAILS=send", () => {
    const d = zero({ env: { ...ENV, sendEmails: false }, pending: { invite: 5, pages_move: 5 } });
    assert.equal(d.advanceTo, 1);
    assert.deepEqual(d.send, ["invite"]);
    assert.match(d.waiting.join(" "), /dry run/);
  });
});

describe("stage 2: by itself at 60% (D4), with members told 2–3 days before (D5)", () => {
  const one = at(1, { "1": "2026-12-17" });

  test("60% of at least 10 recently active members", () => {
    assert.equal(APP_SHARE_NEEDED, 0.6);
    assert.equal(APP_PERCENT_NEEDED, 60);
    const d = decideCutover(inputs({ today: "2027-01-02", state: one, usage: { active: 10, inApp: 6 }, pending: { invite: 0, pages_move: 20 } }));
    assert.deepEqual(d.share, { active: 10, inApp: 6, percent: 60, met: true });
    assert.equal(decideCutover(inputs({ today: "2027-01-02", state: one, usage: { active: MIN_ACTIVE_MEMBERS - 1, inApp: MIN_ACTIVE_MEMBERS - 1 } })).share.met, false, "too few to judge");
    assert.equal(decideCutover(inputs({ today: "2027-01-02", state: one, usage: NOT_MET })).share.met, false);
    assert.equal(decideCutover(inputs({ today: "2027-01-02", state: one, usage: { active: 0, inApp: 0 } })).share.percent, null);
  });

  test("the 'pages move' email starts 3 days before the first possible day, naming it", () => {
    assert.equal(decideCutover(inputs({ today: "2027-01-01", state: one, pending: { invite: 0, pages_move: 20 } })).announce, null, "4 days before: not yet");
    const d = decideCutover(inputs({ today: "2027-01-02", state: one, pending: { invite: 0, pages_move: 20 } }));
    assert.deepEqual(d.announce, { date: "2027-01-05" });
    assert.deepEqual(d.send, ["pages_move"]);
    assert.equal(d.advanceTo, null);
  });

  test("below 60%, nobody is told and stage 2 waits, past its earliest day too", () => {
    for (const today of ["2027-01-02", "2027-01-05", "2027-01-19"]) {
      const d = decideCutover(inputs({ today, state: one, usage: NOT_MET, pending: { invite: 0, pages_move: 20 } }));
      assert.equal(d.announce, null, today);
      assert.equal(d.advanceTo, null, today);
      assert.deepEqual(d.send, [], today);
    }
    assert.match(decideCutover(inputs({ today: "2027-01-05", state: one, usage: NOT_MET })).waiting.join(" "), /60%/);
  });

  test("reached later (Mon 18 Jan): the date named is at least 2 days ahead and a morning without play", () => {
    const d = decideCutover(inputs({ today: "2027-01-18", state: one, pending: { invite: 0, pages_move: 20 } }));
    assert.deepEqual(d.announce, { date: "2027-01-21" }, "Wed 20 is a play day: Thu 21");
  });

  test("a long list starts earlier, so the last batch still goes 2 days ahead", () => {
    const d = decideCutover(inputs({ today: "2027-01-01", state: one, pending: { invite: 0, pages_move: 70 }, batch: 40 }));
    assert.deepEqual(d.announce, { date: "2027-01-05" });
  });

  test("a dry run tells nobody, records no date, and so never reaches stage 2", () => {
    const d = decideCutover(inputs({ today: "2027-01-02", state: one, env: { ...ENV, sendEmails: false }, pending: { invite: 0, pages_move: 20 } }));
    assert.equal(d.announce, null);
    assert.match(d.waiting.join(" "), /dry run/);
    assert.equal(decideCutover(inputs({ today: "2027-01-05", state: one, env: { ...ENV, sendEmails: false } })).advanceTo, null);
  });

  test("stage 2 on the day members were told, once every email has gone; the date holds even if the share dips", () => {
    const told = at(1, { "1": "2026-12-17" }, { date: "2027-01-05", announcedOn: "2027-01-02" });
    assert.equal(decideCutover(inputs({ today: "2027-01-04", state: told })).advanceTo, null);
    assert.equal(decideCutover(inputs({ today: "2027-01-05", state: told, pending: { invite: 0, pages_move: 3 } })).advanceTo, null, "emails still to go");
    assert.equal(decideCutover(inputs({ today: "2027-01-05", state: told, usage: NOT_MET })).advanceTo, 2);
    const late = at(1, { "1": "2026-12-17" }, { date: "2027-01-05", announcedOn: "2027-01-04" });
    assert.equal(decideCutover(inputs({ today: "2027-01-05", state: late })).advanceTo, null, "less than 2 days' notice");
    assert.equal(decideCutover(inputs({ today: "2027-01-06", state: told })).advanceTo, null, "a missed day lands on a play day: waits");
    assert.equal(decideCutover(inputs({ today: "2027-01-07", state: told })).advanceTo, 2);
  });

  test("stage 2 waits while more than 1 in 10 of those to tell couldn't be emailed (given up on)", () => {
    const told = at(1, { "1": "2026-12-17" }, { date: "2027-01-05", announcedOn: "2027-01-02" });
    assert.equal(decideCutover(inputs({ today: "2027-01-05", state: told, undeliverable: { gaveUp: 1, total: 10 } })).advanceTo, 2);
    const d = decideCutover(inputs({ today: "2027-01-05", state: told, undeliverable: { gaveUp: 2, total: 10 } }));
    assert.equal(d.advanceTo, null);
    assert.match(d.waiting.join(" "), /2 of 10 members couldn't be emailed/);
  });

  test("a week of invitations first: stage 1 on Mon 4 Jan's approval means stage 2 no earlier than Mon 11 Jan", () => {
    assert.equal(decideCutover(inputs({ today: "2027-01-08", state: at(1, { "1": "2027-01-05" }), pending: { invite: 0, pages_move: 10 } })).announce, null);
    const d = decideCutover(inputs({ today: "2027-01-09", state: at(1, { "1": "2027-01-05" }), pending: { invite: 0, pages_move: 10 } }));
    assert.deepEqual(d.announce, { date: "2027-01-12" });
  });
});

describe("stages 3 and 4: their dates and distances", () => {
  test("stage 3 from Thu 7 Jan, 2 days after stage 2; stage 4 from Mon 11 Jan, 4 days after stage 3", () => {
    const two = at(2, { "1": "2026-12-17", "2": "2027-01-05" });
    assert.equal(decideCutover(inputs({ today: "2027-01-07", state: two })).advanceTo, 3);
    const twoLate = at(2, { "1": "2026-12-17", "2": "2027-01-07" });
    assert.equal(decideCutover(inputs({ today: "2027-01-07", state: twoLate })).advanceTo, null, "a stage already moved today");
    assert.equal(decideCutover(inputs({ today: "2027-01-08", state: twoLate })).advanceTo, null, "Friday");
    assert.equal(decideCutover(inputs({ today: "2027-01-09", state: twoLate })).advanceTo, 3);
    const three = at(3, { "1": "2026-12-17", "2": "2027-01-05", "3": "2027-01-07" });
    assert.equal(decideCutover(inputs({ today: "2027-01-10", state: three })).advanceTo, null, "before 11 Jan");
    assert.equal(decideCutover(inputs({ today: "2027-01-11", state: three })).advanceTo, 4);
    const four = decideCutover(inputs({ today: "2027-01-18", state: at(4, { "4": "2027-01-11" }) }));
    assert.equal(four.advanceTo, null);
    assert.equal(four.next, null);
    assert.match(four.waiting.join(" "), /2027-01-18/);
  });

  test("the whole run, morning by morning, with approval on Wed 16 Dec: Thu 17 Dec, Tue 5 Jan, Thu 7 Jan, Mon 11 Jan", () => {
    let state: CutoverState = { ...EMPTY_STATE, reached: {} };
    let pending = { invite: 80, pages_move: 80 };
    const moves: string[] = [];
    for (let today = "2026-12-14"; today <= "2027-01-25"; today = addDays(today, 1)) {
      const d = decideCutover(inputs({ today, state, pending }));
      if (d.advanceTo) {
        state = { ...state, stage: d.advanceTo, reached: { ...state.reached, [d.advanceTo]: today } };
        moves.push(`${today}:${d.advanceTo}`);
      }
      if (d.announce) {
        state = { ...state, pagesMove: { date: d.announce.date, announcedOn: today } };
        moves.push(`${today}:told ${d.announce.date}`);
      }
      for (const kind of d.send) pending = { ...pending, [kind]: Math.max(0, pending[kind] - 40) };
    }
    assert.deepEqual(moves, ["2026-12-17:1", "2027-01-01:told 2027-01-05", "2027-01-05:2", "2027-01-07:3", "2027-01-11:4"]);
  });
});

describe("hold, the owner's hand, no address, unbuilt stages", () => {
  const ready = inputs({ today: "2027-01-07", state: at(2, { "1": "2026-12-17", "2": "2027-01-05" }) });

  test("PLAYER_APP_CUTOVER=hold freezes: no stage, no email", () => {
    const d = decideCutover({ ...ready, env: { ...ENV, hold: true }, pending: { invite: 5, pages_move: 5 } });
    assert.equal(d.mode, "hold");
    assert.equal(d.advanceTo, null);
    assert.deepEqual(d.send, []);
    assert.equal(d.stage, 2);
  });

  test("PLAYER_APP_STAGE wins over the stored stage, and the job then does nothing", () => {
    const d = decideCutover({ ...ready, env: { ...ENV, override: 1 }, pending: { invite: 5, pages_move: 5 } });
    assert.equal(d.mode, "override");
    assert.equal(d.stage, 1);
    assert.equal(d.advanceTo, null);
    assert.deepEqual(d.send, []);
    assert.equal(decideCutover({ ...ready, env: { ...ENV, override: 4 } }).stage, 4);
  });

  test("without the app's address everything is off: stage 0, whatever is stored", () => {
    const d = decideCutover({ ...ready, env: { ...ENV, appUrl: false } });
    assert.equal(d.mode, "off");
    assert.equal(d.stage, 0);
    assert.equal(d.advanceTo, null);
  });

  test("a stage whose code isn't in this build is never reached, and its email never sent", () => {
    assert.equal(STAGE_BUILT[2], true, "the /profile forward (T2.1) is built");
    const notYet = { ...ALL_BUILT, 2: false };
    const one = at(1, { "1": "2026-12-17" });
    const d = decideCutover(inputs({ today: "2027-01-02", state: one, built: notYet, pending: { invite: 0, pages_move: 20 } }));
    assert.equal(d.announce, null);
    assert.deepEqual(d.send, []);
    assert.equal(decideCutover(inputs({ today: "2027-01-05", state: { ...one, pagesMove: { date: "2027-01-05", announcedOn: "2027-01-02" } }, built: notYet })).advanceTo, null);
    assert.match(decideCutover(inputs({ today: "2027-01-05", state: one, built: notYet })).waiting.join(" "), /isn't in this build/);
  });
});
