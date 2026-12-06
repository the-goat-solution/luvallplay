// A post's photos as pure rules (build sheet C8, the photo carousel): which
// photos a request asks for, and when a post waits for its photos. No
// database here: tests/social-post-photos.test.ts runs the store.
import { test } from "node:test";
import assert from "node:assert/strict";
import { POST_PHOTOS_MAX, heldForPhotos, postPhotoIds } from "@luvallplay/core/social";

test("a post carries at most six photos", () => {
  assert.equal(POST_PHOTOS_MAX, 6);
});

test("the photos a post asks for: the list, the one photo of older apps, or both when they agree", () => {
  assert.deepEqual(postPhotoIds(undefined, undefined), { ok: true, ids: [] });
  assert.deepEqual(postPhotoIds(null, null), { ok: true, ids: [] });
  assert.deepEqual(postPhotoIds(7, undefined), { ok: true, ids: [7] });
  assert.deepEqual(postPhotoIds(undefined, [3, 1, 2]), { ok: true, ids: [3, 1, 2] });
  assert.deepEqual(postPhotoIds(null, []), { ok: true, ids: [] });
  assert.deepEqual(postPhotoIds(3, [3, 1, 2]), { ok: true, ids: [3, 1, 2] }, "the one photo is the list's first");
  assert.deepEqual(postPhotoIds(undefined, [1, 2, 3, 4, 5, 6]), { ok: true, ids: [1, 2, 3, 4, 5, 6] });
});

test("anything else is refused", () => {
  for (const [one, list] of [
    [1, [2, 1]], // the one photo isn't the first
    [1, []], // a photo, and an empty list
    [undefined, [1, 2, 3, 4, 5, 6, 7]], // seven
    [undefined, [1, 1]], // twice
    [undefined, [0]],
    [undefined, [-1]],
    [undefined, [1.5]],
    [undefined, ["1"]],
    [undefined, [2_147_483_648]],
    [undefined, "1,2"],
    [undefined, { 0: 1 }],
    ["1", undefined],
    [0, undefined],
    [true, undefined],
  ] as [unknown, unknown][]) {
    assert.deepEqual(postPhotoIds(one, list), { ok: false }, JSON.stringify([one, list]));
  }
});

test("a post waits for its photos only when none of them is approved", () => {
  assert.equal(heldForPhotos([]), false, "no photo: nothing to wait for");
  assert.equal(heldForPhotos(["approved"]), false);
  assert.equal(heldForPhotos(["needs_review"]), true, "the one photo before C8 held its post");
  assert.equal(heldForPhotos(["needs_review", "needs_review"]), true);
  assert.equal(heldForPhotos(["needs_review", "approved", "needs_review"]), false, "shown with the approved one");
});
