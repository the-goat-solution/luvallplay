import { test } from "node:test";
import assert from "node:assert/strict";
import { clubMeta } from "../lib/club-meta.ts";

test("Three Wolves keeps its wording", () => {
  const m = clubMeta({ slug: "three-wolves", name: "Three Wolves Badminton Club", shortName: "Three Wolves", place: "Christchurch, NZ" });
  assert.equal(m.title, "Three Wolves Badminton Club — Christchurch, NZ");
  assert.match(m.description, /Badminton sessions in Christchurch/);
});
test("another club names itself, not Three Wolves", () => {
  const m = clubMeta({ slug: "one-day-or-day-one", name: "One day or day one", shortName: "One day or day one", place: "Quận 3, Thành phố Hồ Chí Minh, VN" });
  for (const s of Object.values(m)) assert.doesNotMatch(s, /Wolves|Christchurch/);
  assert.equal(m.appTitle, "One day or day one");
});
