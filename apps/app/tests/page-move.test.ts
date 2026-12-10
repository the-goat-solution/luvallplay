// Into a page of its own and back out of it, the two pages moving as a pair (lib/page-move.ts).
import { test } from "node:test";
import assert from "node:assert/strict";

// A page with view transitions, as far as the module needs one (it reads the document when it loads).
type Transition = { update: () => Promise<unknown>; skipped: boolean; finished: Promise<void>; ready: Promise<void>; updateCallbackDone: Promise<void>; skipTransition(): void };
const transitions: Transition[] = [];
const dataset: Record<string, string> = {};
let popstate: ((e: unknown) => void) | undefined;
let reduce = false;
let throws = false;
const nav = { userAgent: "Mozilla/5.0 (iPhone)", hardwareConcurrency: 6, deviceMemory: undefined as number | undefined };
const doc = {
  documentElement: { dataset },
  startViewTransition(update: () => Promise<unknown>) {
    if (throws) throw new Error("InvalidStateError");
    let finish!: () => void;
    const finished = new Promise<void>((r) => (finish = r));
    const t: Transition = {
      update, skipped: false, finished, ready: Promise.resolve(), updateCallbackDone: Promise.resolve(),
      skipTransition() { t.skipped = true; },
    };
    // The browser pictures the old page, then calls the update; the move ends a moment after it.
    t.updateCallbackDone = Promise.resolve().then(update).then(() => undefined);
    void t.updateCallbackDone.catch(() => {}).finally(() => setTimeout(finish, 5));
    transitions.push(t);
    return t;
  },
};
Object.assign(globalThis, {
  window: globalThis,
  document: doc,
  matchMedia: (q: string) => ({ matches: reduce && q.includes("reduce") }),
  addEventListener: (type: string, fn: (e: unknown) => void) => void (type === "popstate" && (popstate = fn)),
});
Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true });
const { moveOf, startMoves, moving, holdMove, lastMove, canTransition } = await import("../src/lib/page-move.ts");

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

test("a view transition only where it's welcome: not with reduced motion, not on a low-end Android phone", () => {
  assert.equal(canTransition(), true);
  reduce = true;
  assert.equal(canTransition(), false, "reduced motion");
  reduce = false;
  Object.assign(nav, { userAgent: "Mozilla/5.0 (Linux; Android 14)", hardwareConcurrency: 4 });
  assert.equal(canTransition(), false, "four cores");
  Object.assign(nav, { hardwareConcurrency: 8, deviceMemory: 2 });
  assert.equal(canTransition(), false, "2 GB");
  Object.assign(nav, { deviceMemory: 8 });
  assert.equal(canTransition(), true, "a capable Android phone");
  Object.assign(nav, { userAgent: "Mozilla/5.0 (iPhone)", hardwareConcurrency: 4, deviceMemory: undefined });
  assert.equal(canTransition(), true, "an iPhone (Safari reports few cores)");
  Object.assign(nav, { hardwareConcurrency: 6 });
});

function fakeRouter(from = "/home", to = "/inbox") {
  const loads: unknown[] = [];
  const router = {
    state: { location: { pathname: from } },
    history: { location: { pathname: to } },
    load: async (opts?: unknown): Promise<void> => void loads.push(opts),
  };
  return { router, loads };
}
const settle = () => new Promise((r) => setTimeout(r, 30));

test("a move runs the router's load inside a view transition, marked on <html> until it ends; anything else loads as before", async () => {
  const { router, loads } = fakeRouter();
  startMoves(router as never);
  const before = transitions.length;
  await router.load({ action: { type: "PUSH" } });
  assert.equal(transitions.length, before + 1);
  assert.equal(loads.length, 1, "loaded once, in the update");
  assert.equal(lastMove(), "forward");
  assert.equal(dataset.move, "forward");
  assert.equal(moving(), true);
  await settle();
  assert.equal(dataset.move, undefined, "the mark goes when the move ends");
  assert.equal(moving(), false);

  router.history.location.pathname = "/arena";
  await router.load({ action: { type: "PUSH" } });
  assert.equal(transitions.length, before + 1, "a tab: no transition");
  assert.equal(lastMove(), null);
  assert.equal(loads.length, 2);
  await router.load({ sync: true } as never);
  assert.equal(transitions.length, before + 1, "the first load: no transition");
});

test("Back is 'back'; a back the browser has already animated (a swipe in Safari) is 'ua' and gets no second move", async () => {
  const { router } = fakeRouter("/inbox", "/home");
  startMoves(router as never);
  const before = transitions.length;
  const load = router.load({ action: { type: "BACK" } });
  assert.equal(dataset.move, "back");
  assert.equal(lastMove(), "back");
  await load;
  await settle();
  popstate?.({ hasUAVisualTransition: true });
  await router.load({ action: { type: "BACK" } });
  assert.equal(transitions.length, before + 1, "the browser's own move stands");
  assert.equal(lastMove(), "ua", "and the shell's CSS move doesn't run either");
  popstate?.({ hasUAVisualTransition: false });
  await router.load({ action: { type: "BACK" } });
  assert.equal(transitions.length, before + 2);
  await settle();
});

test("with reduced motion a move is recorded but no transition runs; a transition that can't start loads as before", async () => {
  const { router, loads } = fakeRouter();
  startMoves(router as never);
  const before = transitions.length;
  reduce = true;
  await router.load({ action: { type: "PUSH" } });
  reduce = false;
  assert.equal(transitions.length, before);
  assert.equal(lastMove(), "forward");
  assert.equal(dataset.move, undefined);
  throws = true;
  await router.load({ action: { type: "PUSH" } });
  throws = false;
  assert.equal(loads.length, 2, "loaded all the same");
  assert.equal(dataset.move, undefined, "no mark left behind");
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
  await settle();

  const slow = fakeRouter().router;
  slow.load = () => new Promise<void>((r) => setTimeout(r, 400));
  startMoves(slow as never);
  const going = slow.load({ action: { type: "PUSH" } });
  await new Promise((r) => setTimeout(r, 350));
  assert.equal(transitions.at(-1)!.skipped, true, "no frozen screen past 300 ms");
  assert.equal(moving(), false, "the shell's own move takes over");
  await going;
  await settle();
});

test("a move started before the last one ended: the older one's slow timer and its end leave the newer one's mark and hold alone", async () => {
  const first = fakeRouter().router;
  first.load = () => new Promise<void>((r) => setTimeout(r, 200));
  startMoves(first as never);
  const one = first.load({ action: { type: "PUSH" } });
  await new Promise((r) => setTimeout(r, 10));
  const second = fakeRouter("/inbox", "/home").router;
  let release!: () => void;
  second.load = async () => holdMove(new Promise<void>((r) => (release = r)));
  startMoves(second as never);
  const two = second.load({ action: { type: "BACK" } });
  await one;
  await new Promise((r) => setTimeout(r, 350));
  assert.equal(dataset.move, "back", "the newer move's mark stays");
  assert.equal(moving(), true);
  release();
  await two;
  await settle();
  assert.equal(dataset.move, undefined);
});

test("under the new navigation its own pages move, and its tabs don't", async () => {
  const { backTargetV2 } = await import("../src/lib/nav-v2.ts");
  const move = (action: string, from: string, to: string) => moveOf(action, from, to, backTargetV2);
  assert.equal(move("PUSH", "/home", "/c/three-wolves/play"), "forward", "a club's page");
  assert.equal(move("BACK", "/c/three-wolves/play", "/home"), "back");
  assert.equal(move("BACK", "/community/clubs/three-wolves", "/community"), "back");
  assert.equal(move("BACK", "/settings", "/me"), "back");
  assert.equal(move("BACK", "/clubs/find", "/home"), "back");
  assert.equal(move("BACK", "/market/mine", "/market"), "back");
  assert.equal(move("PUSH", "/home", "/market"), null, "the Marketplace is a tab of Community");
  assert.equal(move("PUSH", "/me", "/me/stats"), "forward", "My stats opens from Me");
  assert.equal(move("BACK", "/me/stats", "/me"), "back");
  assert.equal(move("PUSH", "/home", "/community"), null, "Community is a tab here, not a page");
  assert.equal(move("BACK", "/community", "/home"), null);
  assert.equal(move("REPLACE", "/c/three-wolves/play", "/c/three-wolves/shop"), null, "another section of the club");
});

test("Back with no page before it replaces this one and still moves as Back", async () => {
  const { asBack } = await import("../src/lib/page-move.ts");
  const { router } = fakeRouter("/c/three-wolves/play", "/clubs");
  startMoves(router as never);
  asBack();
  await router.load({ action: { type: "REPLACE" } });
  assert.equal(lastMove(), "back");
  await settle();
  router.history.location.pathname = "/home";
  await router.load({ action: { type: "REPLACE" } });
  assert.equal(lastMove(), null, "only the load that was asked for");
});
