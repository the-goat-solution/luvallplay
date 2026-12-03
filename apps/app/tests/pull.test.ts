// The pull gestures' rules (lib/pull.ts): the rubber band, which end a pull belongs to, and when it refreshes.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { holdsInput, mayPull, PULL_LIMIT_BOTTOM, PULL_LIMIT_TOP, PULL_TRIGGER, pullEdge, pullProgress, rubber, stretch } from "../src/lib/pull.ts";

describe("the rubber band", () => {
  test("nothing for no movement or the wrong way; follows closely at first; never passes its limit", () => {
    assert.equal(rubber(0, 100), 0);
    assert.equal(rubber(-20, 100), 0);
    assert.ok(rubber(10, 100) > 7 && rubber(10, 100) <= 10, "almost one to one at the start");
    let last = 0;
    for (const dy of [20, 60, 140, 400, 5000]) {
      const d = rubber(dy, PULL_LIMIT_TOP);
      assert.ok(d > last, `${dy}: always a little further`);
      assert.ok(d < PULL_LIMIT_TOP, `${dy}: but never the limit`);
      last = d;
    }
    assert.ok(rubber(1e9, PULL_LIMIT_TOP) < PULL_LIMIT_TOP + 0.001);
  });
  test("resists more as it goes: the second hundred px move the page less than the first", () => {
    assert.ok(rubber(200, 120) - rubber(100, 120) < rubber(100, 120) - rubber(0, 120));
  });
});

describe("which end a pull is", () => {
  const page = (scrollTop: number) => ({ scrollTop, scrollHeight: 2000, clientHeight: 700 });
  test("down from the top refreshes; up from the bottom stretches; the middle is scrolling", () => {
    assert.equal(pullEdge(page(0), 10), "top");
    assert.equal(pullEdge(page(0), -10), null, "up at the top is a scroll");
    assert.equal(pullEdge(page(1300), -10), "bottom");
    assert.equal(pullEdge(page(1300), 10), null, "down at the bottom is a scroll");
    assert.equal(pullEdge(page(400), 10), null);
    assert.equal(pullEdge(page(400), -10), null);
  });
  test("a bounce that left the top a pixel above it (iOS reports negatives) is still the top", () => {
    assert.equal(pullEdge(page(-12), 10), "top");
  });
  test("a page too short to scroll has both ends", () => {
    const short = { scrollTop: 0, scrollHeight: 500, clientHeight: 700 };
    assert.equal(pullEdge(short, 10), "top");
    assert.equal(pullEdge(short, -10), "bottom");
  });
});

describe("when it refreshes", () => {
  test("the ring fills to the trigger and is ready from there", () => {
    assert.deepEqual(pullProgress(0), { progress: 0, ready: false });
    assert.equal(pullProgress(PULL_TRIGGER / 2).progress, 0.5);
    assert.deepEqual(pullProgress(PULL_TRIGGER), { progress: 1, ready: true });
    assert.deepEqual(pullProgress(PULL_TRIGGER * 3), { progress: 1, ready: true });
    assert.equal(pullProgress(-5).progress, 0);
  });
  test("the trigger is reachable on the band at the top", () => {
    assert.ok(rubber(300, PULL_LIMIT_TOP) > PULL_TRIGGER, "a pull of 300px gets past the trigger");
  });
  test("the stretch at the bottom is Apple's: about half the finger at first on a phone, resisting more, capped", () => {
    const d = (dy: number) => stretch(dy, 700);
    assert.ok(d(100) > 40 && d(100) < 60, `100px of finger lifts ${d(100)}`);
    assert.ok(d(150) > 60 && d(150) < 85, `150px of finger lifts ${d(150)}`);
    assert.ok(d(250) - d(150) < d(150) - d(50), "more resistance as it goes");
    assert.equal(d(0), 0);
    assert.ok(d(1e6) <= PULL_LIMIT_BOTTOM, "never past the cap");
    assert.ok(stretch(100, 100) > 0, "a very short scroller still stretches");
  });
  test("not from a dialog, a field or a canvas, nor from what says data-no-pull", () => {
    const on = (blocked: boolean) => ({ closest: () => (blocked ? {} : null) });
    assert.equal(mayPull(on(false)), true);
    assert.equal(mayPull(on(true)), false);
    assert.equal(mayPull(null), false);
  });
});

describe("a refresh keeps what the person hasn't sent", () => {
  const page = (...fields: { tagName: string; type?: string; value?: string; files?: { length: number }; textContent?: string }[]) => ({ querySelectorAll: () => fields });
  const input = (type: string, value = "") => ({ tagName: "INPUT", type, value });
  const area = (value = "") => ({ tagName: "TEXTAREA", type: "textarea", value });
  test("an empty screen, empty fields, switches and buttons: drawn anew", () => {
    assert.equal(holdsInput(null), false);
    assert.equal(holdsInput(page()), false);
    assert.equal(holdsInput(page(area(), input("text"), input("search", "  "), input("checkbox", "on"), input("radio", "a"), input("hidden", "x"), { tagName: "INPUT", type: "file", files: { length: 0 } })), false);
  });
  test("a post's draft, a reply, a typed code, a chosen photo or a field being typed in: kept", () => {
    assert.equal(holdsInput(page(area("Anyone for Thursday?"))), true);
    assert.equal(holdsInput(page(input("text", "Mia"))), true);
    assert.equal(holdsInput(page({ tagName: "INPUT", type: "file", files: { length: 1 } })), true);
    assert.equal(holdsInput(page({ tagName: "DIV", textContent: "a draft" })), true);
    const empty = area();
    assert.equal(holdsInput(page(empty), empty), true, "the field the person is in, even while empty");
    const tick = input("checkbox");
    assert.equal(holdsInput(page(tick), tick), false, "a focused switch is not unsent words");
  });
});
