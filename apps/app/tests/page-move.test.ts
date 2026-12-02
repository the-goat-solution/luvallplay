// Into a page of its own and back out of it, the two pages moving as a pair (lib/page-move.ts).
import { test } from "node:test";
import assert from "node:assert/strict";

// A page with view transitions, as far as the module needs one (it reads them when it loads).
type Transition = { update: () => Promise<unknown>; skipped: boolean; done: Promise<void>; finished: Promise<void> };
const transitions: Transition[] = [];
const dataset: Record<string, string> = {};
let popstate: ((e: unknown) => void) | undefined;
Object.assign(globalThis, {
  document: {
    documentElement: { dataset },
    startViewTransition(update: () => Promise<unknown>) {
      let finish!: () => void;
      const finished = new Promise<void>((r) => (finish = r));
      const t: Transition & { skipTransition(): void; updateCallbackDone: Promise<void> } = {
        update, skipped: false, finished, done: Promise.resolve(), updateCallbackDone: Promise.resolve(),
        skipTransition() { t.skipped = true; },
      };
      // The browser pictures the old page, then calls the update; the move ends after it.
      t.updateCallbackDone = t.done = Promise.resolve().then(update).then(() => undefined);
      void t.done.finally(() => setTimeout(finish, 5));
      transitions.push(t);
      return t;
    },
  },
  addEventListener: (type: string, fn: (e: unknown) => void) => void (type === "popstate" && (popstate = fn)),
});
const { moveOf, startMoves, moving, holdMove } = await import("../src/lib/page-move.ts");

test("forward into a page that has a Back, back out of one; never between tabs, on a replace, or to the same page", () => {
  assert.equal(moveOf("PUSH", "/home", "/inbox"), "forward");
  assert.equal(moveOf("PUSH", "/home", "/shop"), "forward");
  assert.equal(moveOf("PUSH", "/inbox", "/inbox/7"), "forward");
  assert.equal(moveOf("PUSH", "/profile", "/membership"), "forward");
  assert.equal(moveOf("FORWARD", "/home", "/profile"), "forward", "the browser's Forward");
  assert.equal(moveOf("BACK", "/inbox", "/home"), "back");
  assert.equal(moveOf("BACK", "/day/2026-12-05", "/home"), "back");
  assert.equal(moveOf("BACK", "/membership", "/profile"), "back");
  assert.equal(moveOf("PUSH", "/home", "/arena"), null, "a tab");
  assert.equal(moveOf("PUSH", "/profile", "/arena"), null, "a tab from an inner page");
  assert.equal(moveOf("BACK", "/arena", "/home"), null, "back between tabs");
  assert.equal(moveOf("REPLACE", "/settings", "/profile"), null, "a redirect");
  assert.equal(moveOf("GO", "/inbox", "/home"), null);
  assert.equal(moveOf("PUSH", "/inbox", "/inbox"), null);
  assert.equal(moveOf(undefined, undefined, "/home"), null, "the first load");
});

function fakeRouter() {
  const loads: unknown[] = [];
  const router = {
    state: { location: { pathname: "/home" } },
    history: { location: { pathname: "/inbox" } },
    load: async (opts?: unknown): Promise<void> => void loads.push(opts),
  };
  return { router, loads };
}

test("a move runs the router's load inside a view transition, marked on <html> until it ends; anything else loads as before", async () => {
  const { router, loads } = fakeRouter();
  startMoves(router as never);
  await router.load({ action: { type: "PUSH" } });
  assert.equal(transitions.length, 1);
  assert.equal(loads.length, 1, "loaded once, in the update");
  assert.equal(dataset.move, "forward");
  assert.equal(moving(), true);
  await transitions[0].finished;
  assert.equal(dataset.move, undefined, "the mark goes when the move ends");
  assert.equal(moving(), false);

  router.state.location.pathname = "/home";
  router.history.location.pathname = "/arena";
  await router.load({ action: { type: "PUSH" } });
  assert.equal(transitions.length, 1, "a tab: no transition");
  assert.equal(loads.length, 2);
  await router.load({ sync: true } as never);
  assert.equal(transitions.length, 1, "the first load: no transition");
});

test("Back: the move is 'back'; a back the browser has already animated (a swipe in Safari) gets no second move", async () => {
  const { router } = fakeRouter();
  startMoves(router as never);
  router.state.location.pathname = "/inbox";
  router.history.location.pathname = "/home";
  const before = transitions.length;
  const load = router.load({ action: { type: "BACK" } });
  assert.equal(dataset.move, "back");
  await load;
  assert.equal(transitions.length, before + 1);
  await transitions.at(-1)!.finished;
  popstate?.({ hasUAVisualTransition: true });
  await router.load({ action: { type: "BACK" } });
  assert.equal(transitions.length, before + 1, "the browser's own move stands");
  popstate?.({ hasUAVisualTransition: false });
  await router.load({ action: { type: "BACK" } });
  assert.equal(transitions.length, before + 2);
  await transitions.at(-1)!.finished;
});

test("the new page is pictured only once what the shell holds it for has settled (a Duo's bars); a slow page skips the move", async () => {
  const { router } = fakeRouter();
  let release!: () => void;
  router.load = async () => holdMove(new Promise<void>((r) => (release = r)));
  startMoves(router as never);
  let pictured = false;
  const load = router.load({ action: { type: "PUSH" } }).then(() => (pictured = true));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(pictured, false, "still the old page");
  release();
  await load;
  assert.equal(pictured, true);
  await transitions.at(-1)!.finished;

  const slow = fakeRouter().router;
  slow.load = () => new Promise<void>((r) => setTimeout(r, 400));
  startMoves(slow as never);
  const going = slow.load({ action: { type: "PUSH" } });
  await new Promise((r) => setTimeout(r, 350));
  assert.equal(transitions.at(-1)!.skipped, true, "no frozen screen past 300 ms");
  assert.equal(moving(), false, "the shell's own move takes over");
  await going;
});
