// Sharing an achievement (screens/player/AchievementSheet.tsx, AchievementShare.tsx):
// the choices made before anything is drawn or posted, and how the picture reaches
// the phone's share sheet or, where a browser can't share files, a download.
// The picture itself (a 1080 × 1350 JPEG) is checked in the app journeys, where a canvas exists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACHIEVEMENTS } from "@luvallplay/core/ranks";
import { canPostToFeed, earnedDate, pictureFileName, progressOf } from "../src/lib/achievement-share.ts";
import { canShareImage, shareImage } from "../src/lib/native/files.ts";
import { ACH_COPY, describeKey, progressKey } from "../src/screens/player/achievement-copy.ts";

const space = { id: 7 };

test("Post to the club feed: only with Social on for the club, the club joined and photos to upload", () => {
  assert.equal(canPostToFeed({ socialOn: true, space, photoMode: "direct", playerId: 3 }), true);
  assert.equal(canPostToFeed({ socialOn: false, space, photoMode: "direct", playerId: 3 }), false, "Social off");
  assert.equal(canPostToFeed({ socialOn: true, space: null, photoMode: "direct", playerId: 3 }), false, "not joined");
  assert.equal(canPostToFeed({ socialOn: true, space, photoMode: null, playerId: 3 }), false, "photos not possible");
  assert.equal(canPostToFeed({ socialOn: true, space, photoMode: "direct", playerId: null }), false, "signed out");
});

test("the picture's file name is plain, in either language", () => {
  assert.equal(pictureFileName("Hot Streak"), "hot-streak-achievement.jpg");
  assert.equal(pictureFileName("Trận Đầu"), "tran-dau-achievement.jpg");
  assert.equal(pictureFileName("???"), "achievement-achievement.jpg");
});

test("the day earned is written for the person's locale, whatever their time zone", () => {
  assert.equal(earnedDate("2026-11-02", "en-GB"), "2 Nov 2026");
  assert.match(earnedDate("2026-11-02", "vi"), /2026/);
});

test("progress is shown only for a locked, counted-up badge, and never past the goal", () => {
  const p = { "hot-streak": { have: 3, need: 5 }, "social-wolf": { have: 99, need: 10 } };
  assert.deepEqual(progressOf("hot-streak", undefined, p), { have: 3, need: 5 });
  assert.equal(progressOf("hot-streak", "2026-11-02", p), null, "earned: no progress bar");
  assert.equal(progressOf("first-blood", undefined, p), null, "not counted up");
  assert.deepEqual(progressOf("social-wolf", undefined, p), { have: 10, need: 10 });
  assert.equal(progressOf("hot-streak", undefined, undefined), null, "an older server sends none");
});

test("every achievement has its words in both languages, and a progress line where it is counted", () => {
  for (const a of ACHIEVEMENTS) {
    for (const lang of ["en", "vi"] as const) {
      assert.ok(ACH_COPY[lang][describeKey(a.key)].length > 10, `${a.key} ${lang}`);
    }
  }
  for (const k of ["social-wolf", "loyal-partner", "hot-streak"] as const) {
    for (const lang of ["en", "vi"] as const) assert.match(ACH_COPY[lang][progressKey(k)], /\{have\}.*\{need\}/);
  }
});

test("Share image…: a browser that can share files gets the JPEG in its share sheet", async () => {
  const shared: { files: File[]; title?: string }[] = [];
  const web = { canShare: () => true, share: async (d: { files: File[]; title?: string }) => void shared.push(d) };
  assert.equal(canShareImage(undefined, web), true);
  await shareImage("hot-streak-achievement.jpg", new Blob(["x"], { type: "image/jpeg" }), undefined, web);
  assert.equal(shared.length, 1);
  assert.equal(shared[0].files[0].name, "hot-streak-achievement.jpg");
  assert.equal(shared[0].files[0].type, "image/jpeg");
});

test("Share image…: closing the share sheet is not a failure", async () => {
  const web = { canShare: () => true, share: () => Promise.reject(Object.assign(new Error("Share canceled"), { name: "AbortError" })) };
  await shareImage("a.jpg", new Blob(["x"], { type: "image/jpeg" }), undefined, web);
});

test("a browser that can't share files is told so (the button then says Download image)", () => {
  assert.equal(canShareImage(undefined, {}), false);
  assert.equal(canShareImage(undefined, { share: async () => {}, canShare: () => false }), false);
  assert.equal(canShareImage(undefined, { share: async () => {} }), false);
  assert.equal(canShareImage({ filesystem: { writeFile: async () => ({ uri: "" }) }, share: { share: async () => {} } }, {}), true, "the store app always has a share sheet");
});
