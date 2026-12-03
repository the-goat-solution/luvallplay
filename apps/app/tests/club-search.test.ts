import { test } from "node:test";
import assert from "node:assert/strict";
import { completions, distanceKm, matchesClub, nearestFirst, positionOf, suggestClubs, type FoundClub } from "../src/lib/club-search.ts";

const AUCKLAND = { latitude: -36.8485, longitude: 174.7633 };
const HAMILTON = { latitude: -37.787, longitude: 175.2793 };
const club = (slug: string, over: Partial<FoundClub> = {}): FoundClub => ({ slug, name: slug, logoUrl: null, sports: ["badminton"], city: null, memberCount: null, position: null, ...over });

test("distance: Auckland to Hamilton is about 110 km, and a place to itself is 0", () => {
  const km = distanceKm(AUCKLAND, HAMILTON);
  assert.ok(km > 105 && km < 120, String(km));
  assert.equal(distanceKm(AUCKLAND, AUCKLAND), 0);
});

test("a position needs both numbers", () => {
  assert.equal(positionOf({ latitude: 1 }), null);
  assert.equal(positionOf({ latitude: null, longitude: 2 }), null);
  assert.deepEqual(positionOf({ latitude: 0, longitude: 0 }), { latitude: 0, longitude: 0 });
});

test("nearest first, a club with no position last; by name without a position", () => {
  const all = [club("Zed", { position: AUCKLAND }), club("Anon"), club("Bay", { position: HAMILTON })];
  assert.deepEqual(nearestFirst(all, AUCKLAND, "en").map((c) => c.name), ["Zed", "Bay", "Anon"]);
  assert.deepEqual(nearestFirst(all, null, "en").map((c) => c.name), ["Anon", "Bay", "Zed"]);
});

test("matching: name, city and sport in either language, accents or not", () => {
  const c = { name: "Cầu Lông Hà Nội", city: "Auckland", sports: ["table_tennis"] };
  for (const typed of ["ha noi", "auck", "table tennis", "bong ban", "cau auck"]) assert.ok(matchesClub(c, typed), typed);
  for (const typed of ["squash", "wellington", ""]) assert.ok(!matchesClub(c, typed), typed);
});

test("suggestions: not mine, with a reason; a played sport outweighs the rest; nearest first with a position", () => {
  const mine = [{ slug: "mine", sports: ["badminton"], city: "Auckland" }];
  const all = [
    club("mine", { city: "Auckland" }),
    club("near-city", { sports: ["squash"], city: "Auckland", position: HAMILTON }),
    club("plays", { sports: ["Pickleball"], position: AUCKLAND }),
    club("like"),
    club("nothing", { sports: ["football"], city: "Napier" }),
  ];
  const out = suggestClubs(all, { plays: ["pickleball"], clubs: mine }, null, "en");
  assert.deepEqual(out.map((x) => x.club.slug), ["plays", "like", "near-city"]);
  assert.deepEqual(out[0].reasons, [{ kind: "play", sport: "Pickleball" }]);
  assert.deepEqual(out[1].reasons, [{ kind: "like", sport: "badminton" }]);
  assert.deepEqual(out[2].reasons, [{ kind: "city", city: "Auckland" }]);
  assert.deepEqual(suggestClubs(all, { plays: ["pickleball"], clubs: mine }, HAMILTON, "en").map((x) => x.club.slug), ["near-city", "plays", "like"]);
  assert.deepEqual(suggestClubs(all, { plays: [], clubs: [] }, null, "en"), []);
});

test("completions: what begins with the typing first, no repeats, never the typing itself", () => {
  const all = [club("Auckland Aces", { city: "Auckland" }), club("North Auck Smashers", { city: "Auckland" }), club("Tauranga", { city: "Tauranga" })];
  assert.deepEqual(completions(all, "auck", "en"), ["Auckland", "Auckland Aces", "North Auck Smashers"]);
  assert.deepEqual(completions(all, "bad", "en"), ["Badminton"]);
  assert.deepEqual(completions(all, "Badminton", "en"), []);
  assert.deepEqual(completions(all, "cau", "vi"), ["Cầu lông"]);
  assert.deepEqual(completions(all, "  ", "en"), []);
});
