// Why the camera would not open decides what the screen says: denied (turn it on in Settings) or failed (try again or use a video).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cameraProblemFor } from "../../../packages/vision/src/ui/camera.ts";

const err = (name: string) => Object.assign(new Error(name), { name });

test("a camera the person or the phone refused is denied", () => {
  assert.equal(cameraProblemFor(err("NotAllowedError")), "denied");
  assert.equal(cameraProblemFor(err("SecurityError")), "denied");
});

test("no camera, a busy one or anything else is failed, never thrown", () => {
  assert.equal(cameraProblemFor(err("NotFoundError")), "failed");
  assert.equal(cameraProblemFor(err("NotReadableError")), "failed");
  assert.equal(cameraProblemFor(null), "failed");
  assert.equal(cameraProblemFor(undefined), "failed");
});
