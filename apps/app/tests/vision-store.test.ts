// Vision in the store apps: free until the trial end, then an update notice;
// the web keeps its own trial and passes. Plus the microphone follow-ups.
import { test } from "node:test";
import assert from "node:assert/strict";
import { initialPayState, shouldConsultPasses, mayShareTraining, micNoteFor, VISION_STORE_UPDATING } from "../../../packages/vision/src/ui/access.ts";
import { startAudio } from "../../../packages/vision/src/ui/mic.ts";
import { publicAppUrl, PUBLIC_APP_URL } from "../src/lib/native/public-url.ts";

test("store app before the end date: no pass is consulted and nothing is gated", () => {
  assert.equal(initialPayState("open", true), "free");
  assert.equal(shouldConsultPasses("free"), false);
});

test("store app after the end date: the update notice shows, no pass is consulted", () => {
  assert.equal(initialPayState("update", false), "free");
  assert.equal(VISION_STORE_UPDATING.en, "Vision is being updated. Check for an app update.");
  assert.match(VISION_STORE_UPDATING.vi, /cập nhật/);
});

test("web is unchanged: the trial, then the pass check", () => {
  assert.equal(initialPayState(undefined, true), "trial");
  assert.equal(initialPayState(undefined, false), "loading");
  assert.equal(shouldConsultPasses("trial"), false);
  assert.equal(shouldConsultPasses("loading"), true);
});

test("the microphone note is its own state: denied, missing, or none", () => {
  assert.equal(micNoteFor({ audio: false, reason: "denied" }), "micDenied");
  assert.equal(micNoteFor({ audio: false, reason: "unavailable" }), "micMissing");
  assert.equal(micNoteFor({ audio: true, stream: {} as MediaStream }), null);
});

test("a microphone that arrives after stop() is stopped, not left on", async () => {
  let release!: (s: MediaStream) => void;
  let stopped = 0;
  const stream = { getTracks: () => [{ stop: () => stopped++ }] } as unknown as MediaStream;
  let isStopped = false;
  const started = startAudio(() => new Promise<MediaStream>((r) => (release = r)), () => isStopped);
  isStopped = true; // MicListener.stop() ran while the permission prompt was open
  release(stream);
  assert.deepEqual(await started, { audio: false, reason: "unavailable" });
  assert.equal(stopped, 1, "the late stream's tracks were stopped");
});

test("a microphone that arrives while still wanted is handed back untouched", async () => {
  let stopped = 0;
  const stream = { getTracks: () => [{ stop: () => stopped++ }] } as unknown as MediaStream;
  assert.deepEqual(await startAudio(async () => stream, () => false), { audio: true, stream });
  assert.equal(stopped, 0);
});

test("the Stripe return_url comes back into the app: the public address in the store app, the page's own origin in a browser", () => {
  assert.equal(publicAppUrl("/membership?paid=1", true, "capacitor://localhost"), `${PUBLIC_APP_URL}/membership?paid=1`);
  assert.equal(publicAppUrl("/membership?paid=1", false, "https://app.example.com"), "https://app.example.com/membership?paid=1");
});

test("opted-in training upload: skipped only where the server has no database (pay state free on the web), still sent from a store app", () => {
  assert.equal(mayShareTraining("free", undefined), false, "web with no database");
  assert.equal(mayShareTraining("free", "open"), true, "store app, free period");
  assert.equal(mayShareTraining("free", "update"), true, "store app after the trial");
  for (const s of ["trial", "ready", "loading", "signed_out"] as const) assert.equal(mayShareTraining(s, undefined), true, s);
});
