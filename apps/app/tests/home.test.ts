// Several clubs: the navigation rules and Home's merging (src/lib/nav.ts, src/lib/home.ts).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { isHomePath, moduleForPath, spaceClub, titleKeyForPath, visibleTabsAcross } from "../src/lib/nav.ts";
import { areaShown, daysUntil, firstOf, homeLimits, initials, latestThreads, limitRows, mergeCalendars, nextAcross, openOrders, partOfDay, stripTiles, todayAt, whenNear } from "../src/lib/home.ts";

// Start times are instants (UTC here); "19:00" is short for that time on the day.
const day = (date: string, extra: Partial<{ startTime: string | null; paused: boolean; booked: boolean; included: boolean }> = {}) => {
  const { startTime = "19:00", ...rest } = extra;
  return { date, startTime: startTime && `${date}T${startTime}:00Z`, paused: false, booked: false, included: false, ...rest };
};
const hhmm = (iso: string | null) => iso?.slice(11, 16) ?? null;

describe("several clubs: where Home ends and a club's space begins", () => {
  test("Home is Me, the inbox, Settings and the welcome; the tabs of a club's modules are its spaces", () => {
    for (const p of ["/", "/home", "/me", "/welcome", "/inbox", "/inbox/new", "/inbox/12", "/settings", "/profile"]) assert.equal(isHomePath(p), true, p);
    for (const p of ["/player", "/arena", "/leaderboard", "/vision", "/vision/track", "/membership", "/inboxes"]) assert.equal(isHomePath(p), false, p);
    assert.equal(moduleForPath("/arena"), "arena");
    assert.equal(moduleForPath("/leaderboard"), "arena");
    assert.equal(moduleForPath("/vision/label"), "vision");
    assert.equal(moduleForPath("/player"), null);
    assert.equal(moduleForPath("/membership"), null);
  });

  test("the tabs across clubs: a tab shows when one club has its module; unknown clubs add nothing", () => {
    const ids = (m: (string[] | null)[]) => visibleTabsAcross(m).map((t) => t.id);
    assert.deepEqual(ids([["vision"], ["arena"]]), ["home", "player", "arena", "leaderboard", "vision"]);
    assert.deepEqual(ids([["vision"], null]), ["home", "player", "vision"]);
    assert.deepEqual(ids([null, null]), ["home", "player"]);
  });

  test("a space shows the chosen club when it has the module, else the first that does", () => {
    const clubs = [{ slug: "a", m: ["vision"] }, { slug: "b", m: ["arena", "vision"] }, { slug: "c", m: null as string[] | null }];
    const pick = (chosen: string | null, module: string | null) => spaceClub(clubs, (c) => c.m, chosen, module)?.slug ?? null;
    assert.equal(pick("a", "vision"), "a");
    assert.equal(pick("a", "arena"), "b", "the chosen club has the Arena off");
    assert.equal(pick("c", null), "c", "every club has Player");
    assert.equal(pick("c", "arena"), null, "the chosen club is still loading: wait, don't open another club");
    assert.equal(spaceClub([{ slug: "x", m: null }, ...clubs], (c) => c.m, null, "vision"), null, "the first club is still loading: wait");
    assert.equal(pick("gone", null), "a", "a club the person left: the first");
    assert.equal(pick(null, "gallery"), null);
  });
});

describe("several clubs: Home brings their Me together", () => {
  test("next up: the earliest day the person is in, across clubs", () => {
    const a = { club: "a", calendar: [day("2026-12-04", { included: true, startTime: "19:00" })] };
    const b = { club: "b", calendar: [day("2026-12-01"), day("2026-12-04", { booked: true, startTime: "18:00" })] };
    assert.deepEqual(nextAcross([a, b]), { club: "b", item: b.calendar[1] });
    assert.equal(nextAcross([{ club: "a", calendar: [day("2026-12-01", { included: true, paused: true })] }]), null, "a paused day isn't next");
    assert.equal(nextAcross([]), null);
  });

  test("the calendar: every club's days by day and time; a tie keeps the person's order of clubs", () => {
    const rows = mergeCalendars([
      { club: "a", calendar: [day("2026-12-04"), day("2026-12-02", { startTime: "20:00" })] },
      { club: "b", calendar: [day("2026-12-02", { startTime: "18:30" }), day("2026-12-04")] },
    ]);
    assert.deepEqual(rows.map((r) => `${r.club}:${r.item.date}:${hhmm(r.item.startTime)}`), ["b:2026-12-02:18:30", "a:2026-12-02:20:00", "a:2026-12-04:19:00", "b:2026-12-04:19:00"]);
    const noTime = mergeCalendars([{ club: "a", calendar: [day("2026-12-02", { startTime: null }), day("2026-12-02", { startTime: "08:00" })] }]);
    assert.deepEqual(noTime.map((r) => hhmm(r.item.startTime)), ["08:00", null], "no start time: midday");
  });

  test("messages: the latest across clubs, newest first, as many as asked", () => {
    const t = (id: number, at: string) => ({ id, lastMessageAt: at });
    const merged = latestThreads([{ club: "a", threads: [t(1, "2026-11-20T10:00:00Z"), t(2, "2026-11-24T10:00:00Z")] }, { club: "b", threads: [t(1, "2026-11-22T10:00:00Z")] }], 2);
    assert.deepEqual(merged.map((m) => `${m.club}:${m.item.id}`), ["a:2", "b:1"]);
  });

  test("a club's initials for its badge", () => {
    assert.equal(initials("Three Wolves Badminton Club"), "TW");
    assert.equal(initials("Harbour Smash"), "HS");
    assert.equal(initials("The Club of Shuttles"), "S");
    assert.equal(initials("Câu lạc bộ Sài Gòn"), "CL");
    assert.equal(initials("  "), "?");
  });
});

describe("Home's greeting", () => {
  test("morning from 5 until noon, afternoon until 6pm, evening the rest", () => {
    assert.deepEqual([0, 4, 5, 11, 12, 17, 18, 23].map(partOfDay), ["evening", "evening", "morning", "morning", "afternoon", "afternoon", "evening", "evening"]);
  });
});

describe("Home's shape (docs/design/home-makeover.md)", () => {
  test("/shop is Home's page (the full club shop, from Home's strip), with the shop's name as its title", () => {
    assert.equal(isHomePath("/shop"), true);
    assert.equal(isHomePath("/shops"), false);
    assert.equal(titleKeyForPath("/shop"), "shop_title");
    assert.equal(moduleForPath("/shop"), null);
  });

  test("rows: 3 play days and 2 posts on a phone, 5 and 3 once there's room", () => {
    assert.deepEqual(homeLimits("compact"), { days: 3, feed: 2 });
    for (const c of ["medium", "expanded", "large"] as const) assert.deepEqual(homeLimits(c), { days: 5, feed: 3 });
  });

  test("the calendar: N rows without the status card's day; Show all gives every row; nothing to expand when it all fits", () => {
    const rows = ["d1", "d2", "d3", "d4", "d5"];
    const skip = (r: string) => r === "d1";
    assert.deepEqual(limitRows(rows, { limit: 3, skip }), { shown: ["d2", "d3", "d4"], more: true });
    assert.deepEqual(limitRows(rows, { limit: 3, skip, expanded: true }), { shown: rows, more: true }, "expanded: every row, the status card's too");
    assert.deepEqual(limitRows(["d1", "d2"], { limit: 3 }), { shown: ["d1", "d2"], more: false });
    assert.deepEqual(limitRows(["d1", "d2"], { limit: 3, skip }), { shown: ["d2"], more: true }, "the skipped day is behind Show all");
    assert.deepEqual(limitRows(["d1"], { limit: 3, skip }), { shown: ["d1"], more: false }, "only the status card's day: shown rather than an empty card");
    assert.deepEqual(limitRows([], { limit: 3 }), { shown: [], more: false });
    assert.deepEqual(limitRows(rows, {}), { shown: rows, more: false }, "no limit (Membership's own calendar): everything");
  });

  test("join lines: at most two, then how many more", () => {
    assert.deepEqual(firstOf(["a", "b", "c", "d"], 2), { shown: ["a", "b"], more: 2 });
    assert.deepEqual(firstOf(["a"], 2), { shown: ["a"], more: 0 });
  });

  test("the shop strip: first photo, the person's language, sold out last; open orders are reserved or paid", () => {
    const p = (id: number, available: number, images: string[] = [`/p${id}.webp`, "/back.webp"]) => ({ id, nameEn: `Tee ${id}`, nameVi: id === 2 ? "" : `Áo ${id}`, priceCents: 3500, images, available });
    assert.deepEqual(stripTiles([p(1, 0), p(2, 3), p(3, 1, [])], "vi"), [
      { id: 2, name: "Tee 2", priceCents: 3500, image: "/p2.webp", soldOut: false },
      { id: 3, name: "Áo 3", priceCents: 3500, image: null, soldOut: false },
      { id: 1, name: "Áo 1", priceCents: 3500, image: "/p1.webp", soldOut: true },
    ]);
    assert.equal(stripTiles([p(1, 2)], "en")[0].name, "Tee 1");
    const o = (id: number, status: string) => ({ id, status });
    assert.deepEqual(openOrders([o(1, "reserved_cash"), o(2, "paid"), o(3, "collected"), o(4, "cancelled"), o(5, "pending_payment"), o(6, "expired")]).map((x) => x.id), [1, 2]);
  });

  test("an area shows only with a block in it: Across Luvallplay is hidden while it has nothing", () => {
    assert.equal(areaShown([]), false);
    assert.equal(areaShown([null, false, undefined]), false);
    assert.equal(areaShown([null, "From players"]), true);
  });
});

describe("how near the next play day is", () => {
  test("today at the club is the club's date, not the device's", () => {
    const noon = new Date("2026-12-03T23:30:00Z");
    assert.equal(todayAt("Pacific/Auckland", noon), "2026-12-04", "already Friday in Christchurch");
    assert.equal(todayAt("America/Los_Angeles", noon), "2026-12-03");
    assert.equal(todayAt("Not/AZone", noon), "2026-12-03", "an unknown zone reads as UTC");
    assert.equal(todayAt("", noon), "2026-12-03");
  });
  test("whole days between club dates, over a month and a year end", () => {
    assert.equal(daysUntil("2026-12-04", "2026-12-04"), 0);
    assert.equal(daysUntil("2026-12-04", "2026-12-01"), 3);
    assert.equal(daysUntil("2027-01-02", "2026-12-30"), 3);
    assert.equal(daysUntil("2026-12-01", "2026-12-04"), -3);
  });
  test("a chip for today, tomorrow and the days up to a week; nothing further off or past", () => {
    assert.deepEqual(whenNear(0), { kind: "today" });
    assert.deepEqual(whenNear(1), { kind: "tomorrow" });
    assert.deepEqual(whenNear(2), { kind: "days", n: 2 });
    assert.deepEqual(whenNear(6), { kind: "days", n: 6 });
    assert.equal(whenNear(7), null);
    assert.equal(whenNear(-1), null);
  });
});
