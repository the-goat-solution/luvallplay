// The Player tab's ladder window and kit bag strip (screens/player/ladder.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { LADDER } from "@luvallplay/core/ranks";
import { kitStrip, ladderWindow } from "../src/screens/player/ladder.ts";

const TIERS = LADDER.filter((r, i) => i === 0 || LADDER[i - 1].item !== r.item).length;

test("ladder: two tiers above and two below your own", () => {
  assert.deepEqual(ladderWindow(TIERS, 5), [3, 8]);
  assert.equal(ladderWindow(TIERS, 5)[1] - ladderWindow(TIERS, 5)[0], 5);
});

test("ladder: just started shows the next three; on top, the three below", () => {
  assert.deepEqual(ladderWindow(TIERS, 0), [0, 4]);
  assert.deepEqual(ladderWindow(TIERS, TIERS - 1), [TIERS - 4, TIERS]);
});

test("ladder: one step from an end keeps what there is on that side", () => {
  assert.deepEqual(ladderWindow(TIERS, 1), [0, 4]);
  assert.deepEqual(ladderWindow(TIERS, TIERS - 2), [TIERS - 4, TIERS]);
});

test("ladder: no tier of your own shows the first few; your tier is always inside", () => {
  assert.deepEqual(ladderWindow(TIERS, -1), [0, 4]);
  for (let at = 0; at < TIERS; at++) {
    const [from, to] = ladderWindow(TIERS, at);
    assert.ok(from <= at && at < to, `tier ${at}`);
  }
});

test("kit strip: everything earned, the next three, and the rest folded into +N", () => {
  assert.deepEqual(kitStrip(0, LADDER.length), { shown: [0, 1, 2, 3], more: LADDER.length - 4 });
  assert.deepEqual(kitStrip(5, LADDER.length).shown, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(kitStrip(LADDER.length - 1, LADDER.length), { shown: LADDER.map((_, i) => i), more: 0 });
  assert.equal(kitStrip(LADDER.length - 4, LADDER.length).more, 0);
  assert.equal(kitStrip(LADDER.length - 5, LADDER.length).more, 1);
});
