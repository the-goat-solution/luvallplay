// The store app (Phase 5): the session token lives in the phone's secret
// store, which answers asynchronously, so the app waits for it at start; in
// a browser nothing changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isNative, platform, plugin, sellsPasses, visionFreeInNative, storeVisionAccess, recordStatsHint, VISION_TRIAL_END } from "../src/lib/native/platform.ts";
import { nativeSecrets } from "../src/lib/native/secure-storage.ts";
import { memoryStorage, type SecretStore } from "../src/lib/storage.ts";
import { createStore } from "../src/lib/store.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A secret store that answers after a moment, as the Keychain does, and records what it was asked. */
function slowSecrets(initial: Record<string, string> = {}, delay = 5) {
  const kept = new Map(Object.entries(initial));
  const calls: string[] = [];
  const store: SecretStore = {
    async get(k) {
      await wait(delay);
      return kept.get(k) ?? null;
    },
    async set(k, v) {
      calls.push(`set ${k}`);
      await wait(delay);
      kept.set(k, v);
    },
    async remove(k) {
      calls.push(`remove ${k}`);
      await wait(delay);
      kept.delete(k);
    },
  };
  return { store, kept, calls };
}

test("in a browser: not native, no plugins, and the store is ready at once with the token from the page's storage", async () => {
  assert.deepEqual([isNative(), platform(), plugin("SecureStoragePlugin"), nativeSecrets()], [false, "web", undefined, undefined]);
  const storage = memoryStorage();
  storage.set("token", "t-web");
  const s = createStore(storage);
  assert.equal(s.get().token, "t-web");
  await s.ready();
  s.set({ token: "t2" });
  assert.equal(storage.get("token"), "t2");
});

test("in the store app: the token comes from the secret store once ready, and is never written to plain storage", async () => {
  const storage = memoryStorage();
  storage.set("lang", "vi");
  const secrets = slowSecrets({ token: "t-kept" });
  const s = createStore(storage, secrets.store);
  let told = 0;
  s.subscribe(() => told++);
  assert.equal(s.get().token, null, "not known yet");
  assert.equal(s.get().lang, "vi", "the plain choices are there at once");
  await s.ready();
  assert.equal(s.get().token, "t-kept");
  assert.equal(told, 1);

  s.set({ token: "t-new", club: "three-wolves" });
  s.signOut();
  s.set({ token: "t-last" });
  await wait(40);
  assert.equal(storage.get("token"), null);
  assert.equal(storage.get("club"), null);
  assert.equal(secrets.kept.get("token"), "t-last", "writes land in the order they were made");
  assert.deepEqual(secrets.calls, ["set token", "remove token", "set token"]);
});

test("in the store app: a token left in plain storage is moved to the secret store once; signing in while it loads stands", async () => {
  const storage = memoryStorage();
  storage.set("token", "t-plain");
  const secrets = slowSecrets();
  const s = createStore(storage, secrets.store);
  await s.ready();
  assert.equal(s.get().token, "t-plain");
  assert.equal(storage.get("token"), null);
  assert.equal(secrets.kept.get("token"), "t-plain");

  const late = slowSecrets({ token: "t-old" }, 20);
  const s2 = createStore(memoryStorage(), late.store);
  s2.set({ token: "t-fresh" });
  await s2.ready();
  await wait(60);
  assert.equal(s2.get().token, "t-fresh");
  assert.equal(late.kept.get("token"), "t-fresh");
});

test("the secret store's plugin: a missing key is null, keys carry the app's prefix, a failing store degrades to signed out", async () => {
  const kept = new Map<string, string>();
  const native = {
    get: async ({ key }: { key: string }) => {
      if (!kept.has(key)) throw new Error("Item with given key does not exist");
      return { value: kept.get(key) as string };
    },
    set: async ({ key, value }: { key: string; value: string }) => void kept.set(key, value),
    remove: async ({ key }: { key: string }) => {
      if (!kept.delete(key)) throw new Error("not found");
    },
  };
  const secrets = nativeSecrets("lp.", native) as SecretStore;
  assert.equal(await secrets.get("token"), null);
  await secrets.set("token", "abc");
  assert.deepEqual([...kept], [["lp.token", "abc"]]);
  assert.equal(await secrets.get("token"), "abc");
  await secrets.remove("token");
  await secrets.remove("token");
  assert.equal(await secrets.get("token"), null);

  const broken: SecretStore = { get: () => Promise.reject(new Error("locked")), set: () => Promise.reject(new Error("locked")), remove: () => Promise.reject(new Error("locked")) };
  const s = createStore(memoryStorage(), broken);
  await s.ready();
  assert.equal(s.get().token, null);
  s.set({ token: "t" });
  await wait(5);
  assert.equal(s.get().token, "t", "kept for this run");
});

test("Vision passes are sold in a browser and never in a store app (until Play Billing exists)", () => {
  const g = globalThis as { Capacitor?: unknown };
  assert.equal(sellsPasses(), true);
  for (const p of ["android", "ios"]) {
    g.Capacitor = { isNativePlatform: () => true, getPlatform: () => p };
    assert.equal(sellsPasses(), false, p);
  }
  delete g.Capacitor;
  assert.equal(sellsPasses(), true);
});

test("Vision is free in a store app until 31 March 2027 (NZ time), and the notice takes over after", () => {
  const g = globalThis as { Capacitor?: unknown };
  const before = Date.parse("2027-03-31T23:59:59+13:00");
  const after = Date.parse("2027-04-01T00:00:00+13:00");
  assert.equal(VISION_TRIAL_END, after);
  assert.equal(visionFreeInNative(before), false, "a browser is never covered by the store-app trial");
  g.Capacitor = { isNativePlatform: () => true, getPlatform: () => "ios" };
  assert.equal(visionFreeInNative(before), true);
  assert.equal(visionFreeInNative(after), false);
  assert.equal(storeVisionAccess(before), "open");
  assert.equal(storeVisionAccess(after), "update");
  delete g.Capacitor;
  assert.equal(storeVisionAccess(before), undefined, "the web is unchanged");
});

test("the Arena's line under Record stats: the website's trial and price in a browser; the store app's own date, and never a price", async () => {
  const { ARENA_COPY } = await import("../src/screens/arena/copy.ts");
  const g = globalThis as { Capacitor?: unknown };
  const before = VISION_TRIAL_END - 1;
  delete g.Capacitor;
  assert.deepEqual(recordStatsHint(true, before), { free: true, hint: "rec_stats_hint_trial" });
  assert.deepEqual(recordStatsHint(false, before), { free: false, hint: "rec_stats_hint" }, "a browser after the website's trial: the price");
  g.Capacitor = { isNativePlatform: () => true, getPlatform: () => "ios" };
  try {
    // The website's trial ends a month earlier: the store app doesn't follow it either way.
    for (const webTrial of [true, false]) {
      assert.deepEqual(recordStatsHint(webTrial, before), { free: true, hint: "rec_stats_hint_store" });
      assert.deepEqual(recordStatsHint(webTrial, VISION_TRIAL_END), { free: false, hint: "rec_stats_hint_plain" });
    }
  } finally {
    delete g.Capacitor;
  }
  assert.match(ARENA_COPY.en.rec_stats_hint_store, /free until 31 March 2027/);
  assert.match(ARENA_COPY.vi.rec_stats_hint_store, /31\/3\/2027/);
  for (const lang of ["en", "vi"] as const) for (const key of ["rec_stats_hint_store", "rec_stats_hint_plain"] as const) assert.doesNotMatch(ARENA_COPY[lang][key], /\$|28/, `${lang} ${key}: no price, not the website's date`);
});
