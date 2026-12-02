// The on-screen keyboard's room (lib/keyboard-inset.ts): what the Join screen
// and the share sheets keep their button above. The screens themselves, with
// the keyboard stood in for, are in the app journeys (APP63K).
import { test } from "node:test";
import assert from "node:assert/strict";
import { keyboardInset, keyboardLift, overlapOf } from "../src/lib/keyboard-inset.ts";

test("iOS lays the keyboard over the page: the part of the window below what can be seen is the keyboard", () => {
  // iPhone 15 (393 × 852) with the keyboard up: 516 points can be seen.
  assert.equal(keyboardInset(852, { height: 516, offsetTop: 0 }), 336);
  // iOS moved the page up 120 points to show the field: that much less is under the keyboard.
  assert.equal(keyboardInset(852, { height: 516, offsetTop: 120 }), 216);
});

test("no keyboard: nothing; a browser that shortens the page itself (Chrome, resizes-content): nothing either", () => {
  assert.equal(keyboardInset(852, { height: 852, offsetTop: 0 }), 0);
  assert.equal(keyboardInset(516, { height: 516, offsetTop: 0 }), 0);
});

test("small differences (the browser's bars, rounding) and a pinch-zoomed page aren't a keyboard", () => {
  assert.equal(keyboardInset(852, { height: 800.4, offsetTop: 0 }), 0);
  assert.equal(keyboardInset(852, { height: 426, offsetTop: 200, scale: 2 }), 0);
  assert.equal(keyboardInset(852, { height: 772, offsetTop: 0 }), 80, "80 points and over is");
});

test("a sticky bar already stands on its scroller's bottom padding (the tab bar's room): it rises only by what the keyboard covers beyond that", () => {
  // The tab bar's room on an iPhone: 68 + 20 + 34 points; the keyboard 336.
  assert.equal(keyboardLift(336, 122), 214);
  assert.equal(keyboardLift(0, 122), 0, "no keyboard: where it was");
  assert.equal(keyboardLift(100, 122), 0, "a keyboard lower than the padding: where it was");
  assert.equal(keyboardLift(300, 0), 300, "a scroller with no bottom padding (the Duo's side layout): the whole keyboard");
});

test("a field the risen bar would cover is scrolled until its bottom edge is 8 points above the bar", () => {
  assert.equal(overlapOf(300, 250), 58);
  assert.equal(overlapOf(242, 250), 0, "already 8 above: nothing");
  assert.equal(overlapOf(100, 250), 0);
  assert.equal(overlapOf(244.2, 250), 3, "rounded up, so it's never short");
});
