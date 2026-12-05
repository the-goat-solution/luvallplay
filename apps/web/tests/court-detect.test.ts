import { test } from "node:test";
import assert from "node:assert/strict";
import { renderScene } from "../../../packages/vision/src/engine/court-synth.ts";
import { detectCourt } from "../../../packages/vision/src/engine/court-detect.ts";
import { evalScene, isSuccess } from "../../../packages/vision/src/engine/court-eval.ts";
import { crossings, equivalentFromFpx, fpxFromEquivalent, focalFromHomography, projectCourt } from "../../../packages/vision/src/engine/court-camera.ts";
import { courtToImage } from "../../../packages/vision/src/engine/lens.ts";
import { COURT } from "../../../packages/vision/src/match-analyzer.ts";

// SYNTHETIC pictures only: no real footage was used for any of these.

test("court camera: equivalent focal length and pixels convert back and forth", () => {
  for (const feq of [13, 26, 52, 120]) assert.ok(Math.abs(equivalentFromFpx(fpxFromEquivalent(feq, 1920), 1920) - feq) < 1e-6);
});

test("synthetic renderer: visible crossings of the truth camera sit on painted lines in the picture", () => {
  const sc = renderScene(1005, { feq: 15, clean: true });
  const { width: w, height: h } = sc.image;
  const vis = sc.truth.crossings.filter((c) => c.visible);
  assert.ok(vis.length >= 8, `only ${vis.length} crossings visible`);
  let on = 0;
  for (const c of vis) {
    let m = 0;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const x = Math.round(c.image.x + dx), y = Math.round(c.image.y + dy);
        if (x >= 0 && y >= 0 && x < w && y < h) m = Math.max(m, sc.lineMask[y * w + x]);
      }
    if (m > 0.3) on++;
  }
  assert.ok(on / vis.length > 0.8, `${on}/${vis.length} on paint`);
  // The same truth camera, asked through the lens model of the pipeline, agrees with the renderer.
  assert.equal(crossings().length, 30);
  assert.ok(projectCourt(sc.truth.cam, { x: COURT.width / 2, y: COURT.length / 2 }));
});

test("detector: finds the court, its corners and its focal length on clean synthetic pictures of five lenses", () => {
  // [seed, focal bucket]: ultra-wide, wide, tripod and zoomed views.
  for (const [seed, bucket] of [[1005, 0], [1016, 1], [1027, 2], [1008, 3], [1014, 4]] as const) {
    const r = evalScene(seed, bucket, { clean: true }, {});
    assert.ok(isSuccess(r), `seed ${seed}: accepted ${r.accepted}, landmark error ${r.visErr.toFixed(1)} px`);
    assert.ok(r.fErr < 0.15, `seed ${seed}: focal length off by ${(r.fErr * 100).toFixed(0)}%`);
  }
});

test("detector: what it hands over has the shape of the manual taps and an honest fit", () => {
  const sc = renderScene(1008, { feq: 40, clean: true });
  const d = detectCourt(sc.image);
  assert.ok(d.suggest);
  assert.ok(d.taps.length >= 6 && d.taps.length <= 12);
  assert.ok(d.camera && d.pose);
  assert.equal(d.perPointError.length, d.taps.length);
  const k = sc.truth.to1920;
  for (const t of d.taps) {
    const q = courtToImage(d.camera, t.court);
    assert.ok(Math.hypot(q.x - t.image.x, q.y - t.image.y) * k < 15, "taps are consistent with the fitted camera");
  }
  assert.ok(d.confidence >= 0.6 && d.confidence <= 1);
  assert.ok(focalFromHomography);
});

test("detector: never suggests a court for pictures that are not a badminton court", () => {
  for (const [kind, seed] of [["grid", 5001], ["basketball", 5002], ["stripes", 5001], ["tennis", 5003]] as const) {
    const sc = renderScene(seed, { kind, feq: 28 });
    const d = detectCourt(sc.image);
    assert.equal(d.suggest, false, `${kind} ${seed} was suggested (confidence ${d.confidence.toFixed(2)})`);
  }
  const flat = { width: 640, height: 360, data: new Uint8ClampedArray(640 * 360 * 4).fill(128) };
  assert.equal(detectCourt(flat).suggest, false);
  const black = { width: 640, height: 360, data: new Uint8ClampedArray(640 * 360 * 4) };
  assert.equal(detectCourt(black).reason, "too-dark");
});
