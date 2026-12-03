// Asking where the phone is (src/lib/native/where.ts). In the iPhone app the web view's own geolocation puts a second
// question after iOS's ("localhost" would like to use your current location), so the shell's `Where` plugin asks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { askPosition } from "../src/lib/native/where.ts";

const here = { latitude: -41.29, longitude: 174.78 };
const webNever = { getCurrentPosition: () => assert.fail("the web view must not be asked") } as unknown as Geolocation;
const web = (answer: "ok" | number) =>
  ({
    getCurrentPosition: (ok: (p: { coords: typeof here & { accuracy: number } }) => void, no: (e: { code: number }) => void) =>
      answer === "ok" ? ok({ coords: { ...here, accuracy: 20 } }) : no({ code: answer }),
  }) as unknown as Geolocation;

test("the iPhone app asks the shell, never the web view", async () => {
  assert.deepEqual(await askPosition(webNever, { get: async () => here }, "ios"), here);
});

test("the iPhone app: a refusal is told apart from not being able to find you", async () => {
  const refuses = (code: string) => ({ get: async () => { throw Object.assign(new Error("no"), { code }); } });
  assert.equal(await askPosition(webNever, refuses("denied"), "ios"), "denied");
  assert.equal(await askPosition(webNever, refuses("failed"), "ios"), "failed");
});

test("Android and the browser ask once through the web view", async () => {
  for (const os of ["android", "web"] as const) {
    assert.deepEqual(await askPosition(web("ok"), undefined, os), here);
    assert.equal(await askPosition(web(1), undefined, os), "denied");
    assert.equal(await askPosition(web(3), undefined, os), "failed");
  }
});

test("an iPhone shell without the plugin still asks, through the web view", async () => {
  assert.deepEqual(await askPosition(web("ok"), undefined, "ios"), here);
});
