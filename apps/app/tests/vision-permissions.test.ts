// Vision with the microphone denied or missing: it must carry on with video
// only (no impact sounds) and say why, never throw.
import { test } from "node:test";
import assert from "node:assert/strict";
import { startAudio } from "../../../packages/vision/src/ui/mic.ts";

const reject = (name: string) => async () => {
  throw Object.assign(new Error(name), { name });
};

test("a denied microphone resolves to video-only, reason denied", async () => {
  assert.deepEqual(await startAudio(reject("NotAllowedError")), { audio: false, reason: "denied" });
  assert.deepEqual(await startAudio(reject("SecurityError")), { audio: false, reason: "denied" });
});

test("no microphone, or no getUserMedia at all, resolves to video-only, reason unavailable", async () => {
  assert.deepEqual(await startAudio(reject("NotFoundError")), { audio: false, reason: "unavailable" });
  assert.deepEqual(await startAudio(undefined), { audio: false, reason: "unavailable" });
});

test("a granted microphone hands back its stream", async () => {
  const stream = { getTracks: () => [] } as unknown as MediaStream;
  assert.deepEqual(await startAudio(async () => stream), { audio: true, stream });
});
