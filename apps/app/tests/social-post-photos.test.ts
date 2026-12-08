// A post's photos in the app (src/screens/social/post-photos.ts): the composer's list and the post card's carousel.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { social } from "@luvallplay/i18n/social";
import { carouselRatio, movePhoto, photoCap, photoFields, photosKept, photosToAdd, postPhotoIdsOf, shownPhotos, slideAt, type ComposerPhoto } from "../src/screens/social/post-photos.ts";

const photo = (key: string, state: ComposerPhoto["state"], id: number | null = null): ComposerPhoto => ({ key, preview: `blob:${key}`, state, id });

describe("composer photos", () => {
  test("the cap is the server's, else one (an older server)", () => {
    assert.equal(photoCap(6), 6);
    assert.equal(photoCap(undefined), 1);
    assert.equal(photoCap(0), 1);
  });

  test("a move puts the photo in its new place; off either end changes nothing", () => {
    assert.deepEqual(movePhoto(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
    assert.deepEqual(movePhoto(["a", "b", "c"], 0, 1), ["b", "a", "c"]);
    assert.deepEqual(movePhoto(["a", "b", "c"], 0, -1), ["a", "b", "c"]);
    assert.deepEqual(movePhoto(["a", "b", "c"], 2, 3), ["a", "b", "c"]);
  });

  test("only the places left are filled, and the rest are said to be left out", () => {
    const four = ["a", "b", "c", "d"].map((k, i) => photo(k, "approved", i + 1));
    assert.deepEqual(photosToAdd(["x", "y", "z"], four, 6), { add: ["x", "y"], skipped: true });
    assert.deepEqual(photosToAdd(["x"], four, 6), { add: ["x"], skipped: false });
    // A refused photo takes no place.
    assert.equal(photosKept([...four, photo("r", "rejected", 9)]), 4);
    assert.deepEqual(photosToAdd(["x"], [...four, photo("e", "approved", 5), photo("f", "approved", 6)], 6), { add: [], skipped: true });
  });

  test("the post waits while a photo uploads or failed; refused ones are never sent; the order is kept", () => {
    assert.equal(postPhotoIdsOf([photo("a", "approved", 1), photo("b", "uploading")]), "wait");
    assert.equal(postPhotoIdsOf([photo("a", "approved", 1), photo("b", "failed")]), "wait");
    assert.deepEqual(postPhotoIdsOf([photo("b", "needs_review", 7), photo("r", "rejected", 8), photo("a", "approved", 3)]), [7, 3]);
    assert.deepEqual(postPhotoIdsOf([]), []);
  });

  test("one photo goes as photoId (every server reads it); several as photoIds with the first as photoId too", () => {
    assert.deepEqual(photoFields([]), {});
    assert.deepEqual(photoFields([4]), { photoId: 4 });
    assert.deepEqual(photoFields([4, 2, 9]), { photoId: 4, photoIds: [4, 2, 9] });
  });
});

describe("the carousel", () => {
  test("its window is the first photo's shape, kept between 4:5 and 16:9; square when unknown", () => {
    assert.equal(carouselRatio(1200, 900), 4 / 3);
    assert.equal(carouselRatio(1000, 3000), 4 / 5);
    assert.equal(carouselRatio(4000, 1000), 16 / 9);
    assert.equal(carouselRatio(null, 900), 1);
    assert.equal(carouselRatio(0, 0), 1);
  });

  test("the slide in view follows the scroll, either way of reading, within the photos", () => {
    assert.equal(slideAt(0, 375, 3), 0);
    assert.equal(slideAt(390, 375, 3), 1);
    assert.equal(slideAt(-750, 375, 3), 2);
    assert.equal(slideAt(5000, 375, 3), 2);
    assert.equal(slideAt(100, 0, 3), 0);
  });

  test("only https photos are shown", () => {
    const post = { photos: [{ url: "https://a.example/1.jpg", width: 4, height: 3 }, { url: "http://a.example/2.jpg", width: null, height: null }, { url: "javascript:alert(1)", width: null, height: null }] };
    assert.deepEqual(shownPhotos(post), [{ url: "https://a.example/1.jpg", width: 4, height: 3 }]);
    assert.deepEqual(shownPhotos({}), []);
  });

  test("its words are there in English and Vietnamese", () => {
    for (const lang of ["en", "vi"] as const) {
      const w = social[lang] as Record<string, string>;
      for (const k of ["carousel_label", "carousel_slide", "carousel_prev", "carousel_next", "carousel_open", "carousel_role", "carousel_slide_role", "compose_photos_add", "compose_photos_hint", "compose_photo_moved", "photos_waiting_n"]) {
        assert.ok(w[k], `${lang} ${k}`);
      }
    }
  });
});
