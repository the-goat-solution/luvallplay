// Updates over the air (lib/native/ota.ts): what the app accepts from the manifest, and what it does with it.
import assert from "node:assert/strict";
import test from "node:test";
import { checkForUpdate, readManifest, seriesOf, startOta, type UpdaterPlugin } from "../src/lib/native/ota.ts";

const HOME = "https://abc123.public.blob.vercel-storage.com/ota/production/ios/latest.json";
const SUM = "a".repeat(64);
const good = { version: "2.1.0-ota.14", url: "https://abc123.public.blob.vercel-storage.com/ota/production/ios/2.1.0-ota.14.zip", checksum: SUM, shell: "2.1" };

type Calls = { downloaded: unknown[]; nexted: string[]; ready: number };
function updater(over: { native?: string; current?: string; bundles?: { id: string; version: string; status?: string }[]; fail?: boolean } = {}): UpdaterPlugin & { calls: Calls } {
  const calls: Calls = { downloaded: [], nexted: [], ready: 0 };
  return {
    calls,
    notifyAppReady: async () => void calls.ready++,
    current: async () => ({ native: over.native ?? "2.1.0", bundle: { id: "c", version: over.current ?? "builtin" } }),
    list: async () => ({ bundles: over.bundles ?? [] }),
    download: async (o) => {
      if (over.fail) throw new Error("checksum");
      calls.downloaded.push(o);
      return { id: "new", version: o.version };
    },
    next: async (o) => void calls.nexted.push(o.id),
  };
}
const answer = (body: unknown, ok = true) => (async () => ({ ok, json: async () => body }) as Response) as unknown as typeof fetch;

test("the manifest is read only when every field is right and the zip is on the manifest's own host", () => {
  assert.deepEqual(readManifest(good, HOME), good);
  assert.equal(readManifest({ ...good, url: "https://evil.example/x.zip" }, HOME), null);
  assert.equal(readManifest({ ...good, url: "http://abc123.public.blob.vercel-storage.com/x.zip" }, HOME), null);
  assert.equal(readManifest({ ...good, checksum: "xyz" }, HOME), null);
  assert.equal(readManifest({ ...good, checksum: SUM.toUpperCase() }, HOME), null);
  assert.equal(readManifest({ ...good, shell: "2" }, HOME), null);
  assert.equal(readManifest({ ...good, version: "builtin" }, HOME), null);
  assert.equal(readManifest({ ...good, version: "../x" }, HOME), null);
  assert.equal(readManifest(null, HOME), null);
  assert.equal(readManifest("text", HOME), null);
});

test("the series of a shell version: major.minor", () => {
  assert.equal(seriesOf("2.1.0"), "2.1");
  assert.equal(seriesOf("2.10.3"), "2.10");
  assert.equal(seriesOf("junk"), "");
});

test("a newer bundle for this shell is downloaded, then set for the next start (not now)", async () => {
  const u = updater();
  assert.equal(await checkForUpdate({ manifestUrl: HOME, updater: u, fetcher: answer(good) }), "set");
  assert.deepEqual(u.calls.downloaded, [{ url: good.url, version: good.version, checksum: SUM }]);
  assert.deepEqual(u.calls.nexted, ["new"]);
});

test("the bundle already running is left alone", async () => {
  const u = updater({ current: good.version });
  assert.equal(await checkForUpdate({ manifestUrl: HOME, updater: u, fetcher: answer(good) }), "same");
  assert.equal(u.calls.downloaded.length, 0);
});

test("a bundle for another shell series is never taken (a store update is needed first)", async () => {
  const u = updater({ native: "2.0.4" });
  assert.equal(await checkForUpdate({ manifestUrl: HOME, updater: u, fetcher: answer(good) }), "other-shell");
  assert.equal(u.calls.downloaded.length, 0);
  const newer = updater({ native: "2.2.0" });
  assert.equal(await checkForUpdate({ manifestUrl: HOME, updater: newer, fetcher: answer(good) }), "other-shell");
});

test("an older bundle named by the manifest is taken too: putting a bundle back is how a bad one is undone", async () => {
  const u = updater({ current: "2.1.0-ota.20" });
  assert.equal(await checkForUpdate({ manifestUrl: HOME, updater: u, fetcher: answer(good) }), "set");
});

test("a bundle this phone dropped for not starting is not tried again", async () => {
  const u = updater({ bundles: [{ id: "x", version: good.version, status: "error" }] });
  assert.equal(await checkForUpdate({ manifestUrl: HOME, updater: u, fetcher: answer(good) }), "failed-before");
  assert.equal(u.calls.downloaded.length, 0);
});

test("a bundle already downloaded is set without downloading again", async () => {
  const u = updater({ bundles: [{ id: "have", version: good.version, status: "pending" }] });
  assert.equal(await checkForUpdate({ manifestUrl: HOME, updater: u, fetcher: answer(good) }), "set");
  assert.equal(u.calls.downloaded.length, 0);
  assert.deepEqual(u.calls.nexted, ["have"]);
});

test("every failure is silent: no answer, a bad file, a refused download", async () => {
  assert.equal(await checkForUpdate({ manifestUrl: HOME, updater: updater(), fetcher: answer({}, false) }), "error");
  assert.equal(await checkForUpdate({ manifestUrl: HOME, updater: updater(), fetcher: answer({ nope: 1 }) }), "bad-manifest");
  assert.equal(await checkForUpdate({ manifestUrl: HOME, updater: updater(), fetcher: (async () => { throw new Error("offline"); }) as unknown as typeof fetch }), "error");
  assert.equal(await checkForUpdate({ manifestUrl: HOME, updater: updater({ fail: true }), fetcher: answer(good) }), "error");
});

test("a build without an address, or a shell without the plugin, never looks", async () => {
  assert.equal(await checkForUpdate({ manifestUrl: "", updater: updater() }), "off");
  assert.equal(await checkForUpdate({ manifestUrl: HOME, updater: undefined }), "off");
});

test("start: says the app is ready even with no address; looks again only after half an hour, and only when visible", async () => {
  const bare = updater();
  startOta({ updater: bare, manifestUrl: "", later: (run) => run() });
  await new Promise((r) => setImmediate(r));
  assert.equal(bare.calls.ready, 1);

  let looked = 0;
  const u = updater();
  const real = globalThis.fetch;
  globalThis.fetch = (async () => { looked++; return { ok: false } as Response; }) as unknown as typeof fetch;
  try {
    let t = 0;
    let listener: () => void = () => {};
    const doc = { visibilityState: "visible" as DocumentVisibilityState, addEventListener: (_: string, f: () => void) => void (listener = f) };
    startOta({ updater: u, manifestUrl: HOME, now: () => t, doc: doc as never, later: (run) => run() });
    await new Promise((r) => setImmediate(r));
    assert.equal(looked, 1);
    t = 10 * 60 * 1000;
    listener();
    assert.equal(looked, 1);
    t = 31 * 60 * 1000;
    doc.visibilityState = "hidden";
    listener();
    assert.equal(looked, 1);
    doc.visibilityState = "visible";
    listener();
    await new Promise((r) => setImmediate(r));
    assert.equal(looked, 2);
  } finally {
    globalThis.fetch = real;
  }
});
