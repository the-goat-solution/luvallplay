// The system's tab bar and top bar on iPhone Duo, as the store app's page talks to them (lib/native/nav.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NO_NAV, hideNav, normalizeNav, onNavEvents, pushNav, startNav, type NavPlugin, type NavReport, type NavState } from "../src/lib/native/nav.ts";

const state: NavState = {
  tabs: [{ id: "home", label: "Home", symbol: "house" }, { id: "arena", label: "Arena", symbol: "sportscourt", badge: 2 }],
  selected: "home",
  title: "Home",
  focus: false,
  active: null,
  tint: "#0e6b4f",
  background: "#f6f8f7",
  back: null,
  messages: { badge: 3, label: "Messages" },
  profile: { label: "Profile", initials: "AB", avatarUrl: null },
  visible: true,
};
const duo: NavReport = { available: true, insets: { top: 44, bottom: 49, leading: 0, trailing: 0 }, barTop: 44 };

function fake(report: NavReport = duo) {
  const listeners: Record<string, (x?: unknown) => void> = {};
  const sets: NavState[] = [];
  const removed: string[] = [];
  const native = {
    get: async () => report,
    set: async (s: NavState) => (sets.push(s), report),
    addListener: (event: string, l: (x?: unknown) => void) => {
      listeners[event] = l;
      return { remove: async () => void removed.push(event) };
    },
  } as unknown as NavPlugin;
  return { native, listeners, sets, removed };
}

test("a report is made safe: not available unless the shell says so, and insets are plain non-negative numbers", () => {
  assert.equal(normalizeNav(undefined), NO_NAV);
  assert.equal(normalizeNav({ available: false, insets: { top: 9 } }), NO_NAV);
  assert.equal(normalizeNav({ available: "yes" }), NO_NAV);
  assert.deepEqual(normalizeNav({ available: true, insets: { top: 44, bottom: -3, leading: "x", trailing: NaN } }), { available: true, insets: { top: 44, bottom: 0, leading: 0, trailing: 0 }, barTop: 0 });
  assert.deepEqual(normalizeNav({ available: true }), { available: true, insets: { top: 0, bottom: 0, leading: 0, trailing: 0 }, barTop: 0 });
  assert.equal(normalizeNav({ available: true, barTop: 44 }).barTop, 44, "the top bar's height is kept");
  assert.equal(normalizeNav({ available: true, barTop: -4 }).barTop, 0);
});

test("without the plugin (a browser, Android, an ordinary iPhone) nothing is available and nothing is sent", async () => {
  const store = startNav(undefined);
  assert.equal(store.get(), NO_NAV);
  await pushNav(state, undefined);
  const stop = onNavEvents({ onTab: () => assert.fail() }, undefined);
  stop();
});

test("the store follows the shell: the first report, then each change, once; a snapshot stays the same object until it changes", async () => {
  const { native, listeners } = fake();
  const store = startNav(native);
  assert.equal(store.get(), NO_NAV);
  let calls = 0;
  const off = store.subscribe(() => calls++);
  await new Promise((done) => setTimeout(done));
  assert.deepEqual(store.get(), duo);
  assert.equal(calls, 1);
  const snapshot = store.get();
  listeners.navChange?.({ ...duo, insets: { ...duo.insets } });
  assert.equal(store.get(), snapshot, "an identical report changes nothing");
  assert.equal(calls, 1);
  listeners.navChange?.({ available: true, insets: { top: 44, bottom: 83, leading: 0, trailing: 0 } });
  assert.equal(store.get().insets.bottom, 83);
  assert.equal(calls, 2);
  listeners.navChange?.({ available: false, insets: { top: 0, bottom: 0, leading: 0, trailing: 0 } });
  assert.equal(store.get(), NO_NAV);
  off();
  listeners.navChange?.(duo);
  assert.equal(calls, 3, "an unsubscribed listener is not called");
});

test("pushNav sends the state, and sends the same state only once", async () => {
  const { native, sets } = fake();
  await pushNav(state, native);
  await pushNav({ ...state }, native);
  assert.equal(sets.length, 1);
  await pushNav({ ...state, selected: "arena" }, native);
  assert.equal(sets.length, 2);
  assert.equal(sets[1]?.selected, "arena");
});

test("a failed send is tried again next time", async () => {
  let fail = true;
  const sets: NavState[] = [];
  const native = { get: async () => duo, set: async (s: NavState) => { if (fail) throw new Error("no"); sets.push(s); return duo; }, addListener: () => ({ remove: async () => {} }) } as unknown as NavPlugin;
  await pushNav(state, native);
  fail = false;
  await pushNav(state, native);
  assert.equal(sets.length, 1);
});

test("taps reach the handlers, and stopping removes the listeners", async () => {
  const { native, listeners, removed } = fake();
  const seen: string[] = [];
  const stop = onNavEvents({ onTab: (id) => seen.push(`tab:${id}`), onMessages: () => seen.push("messages"), onProfile: () => seen.push("profile"), onBack: () => seen.push("back") }, native);
  listeners.tabSelected?.({ id: "arena" });
  listeners.tabSelected?.({ id: 5 });
  listeners.messagesTapped?.();
  listeners.profileTapped?.();
  listeners.backTapped?.();
  assert.deepEqual(seen, ["tab:arena", "messages", "profile", "back"]);
  stop();
  await new Promise((done) => setTimeout(done));
  assert.deepEqual(removed.sort(), ["backTapped", "messagesTapped", "profileTapped", "searchTapped", "tabSelected"]);
});

test("after a sign-out the system's bars are hidden (no stale title or Back over sign-in), once, and shown again by the next state", async () => {
  const { native, sets } = fake();
  await pushNav({ ...state, title: "My profile", back: { label: "Home" }, focus: true }, native);
  await hideNav(native);
  await hideNav(native);
  assert.equal(sets.length, 2, "hiding is sent once");
  const hidden = sets[1]!;
  assert.equal(hidden.visible, false);
  assert.equal(hidden.back, null, "no Back");
  assert.deepEqual(hidden.tabs, []);
  assert.equal(hidden.title, "");
  await pushNav(state, native);
  assert.equal(sets.at(-1)?.visible, true, "signing in again raises them");
  await hideNav(undefined);
});

test("the signed-out pages and the shell hide the bars when there is no token", () => {
  const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
  assert.match(read("../src/screens/SignIn.tsx"), /useEffect\(\(\) => void hideNav\(\), \[\]\)/, "SignedOutPage hides them");
  assert.match(read("../src/screens/Shell.tsx"), /if \(native && !prefs\.token\) void hideNav\(\)/, "the shell hides them on sign-out");
});
