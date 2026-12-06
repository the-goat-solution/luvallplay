# Wolf Vision: automatic court detection

Status: built, behind a button, never applied silently. **No real footage was used anywhere in this work.** Every number below comes from a synthetic renderer that I wrote, so it says how the method behaves on pictures I could imagine, not how it behaves on a real hall. Read the "What real footage is needed" section before trusting any of it.

## What it does

In the calibrate step, a new button "Find the court for me" takes one frame, looks for the court, and shows the lines it believes are the court painted over the frame. The person then chooses:

- **Yes, use it**: the taps, the lens setting and the field of view are filled in as if the person had tapped them.
- **Swap the ends**: the court is symmetric, so a half-turn is an equally valid reading; the detector picks the reading with the camera at the low-y end and the person can flip it.
- **No, I will mark it by hand**: back to the 4+ manual taps, unchanged.

When the detector is not sure (confidence under 0.6), says there is no court, or the picture is too dark, it shows nothing to accept and offers only "Mark it by hand" and "Try again". Nothing is ever applied without the person pressing the button.

The quality factor C ("court fit", `courtFactor` from `cam.rms`) keeps working: taps made from a fitted model sit on that model almost exactly, so `cam.rms` would read as a perfect fit. The analyzer therefore raises `cam.rms` to the detector's own model-to-paint error for as long as the taps are untouched (any edit drops it). The detector's field of view is passed to `MatchEngine` through the existing `hfov` option.

## Files

| file | what |
|---|---|
| `packages/vision/src/engine/court-camera.ts` | court model, pinhole camera with unknown focal length, homography to pose and focal length |
| `packages/vision/src/engine/court-detect.ts` | the detector (`detectCourt`) |
| `packages/vision/src/engine/court-synth.ts` | synthetic scene renderer with exact ground truth |
| `packages/vision/src/engine/court-eval.ts`, `packages/vision/scripts/court-eval.mjs` | evaluation harness (4 workers) |
| `packages/vision/src/ui/CourtAutoDetect.tsx` | the confirm / fall back screen, lazy-loaded |
| `apps/web/tests/court-detect.test.ts` | tests (synthetic) |

`lens.ts` is not touched. `MatchAnalyzer.tsx` gets a lazy import, one state pair, a button, the `hfov` pass-through and the `cam.rms` floor.

The detector is only reachable through `import()` from the lazily loaded `CourtAutoDetect`, which is itself lazy. The apps/app first-screen JavaScript is 162.4 KB gzipped (budget 162.5 KB) with this change, and `court-detect` and `CourtAutoDetect` are separate chunks.

## How it works

Classical, no training, runs in the browser (about 2.6 s per frame on this machine, one thread, on a 768 px wide copy; it blocks the page for that long, a Worker would be the next step).

1. **Line evidence.** A multi-scale ridge filter (box radii 0, 1, 2, 4; four orientations) finds thin bright or dark strokes, normalised by local brightness. Bright and dark strokes are kept apart and one polarity is chosen globally; this removes the false dark "line" between two bright ones.
2. **Lines.** A Hough transform with the points undistorted for each candidate lens curvature λ (division model, the one in `lens.ts`), peeling the points of each found line, then a total-least-squares refit. Near-duplicate lines are merged.
3. **Families.** Lines are grouped by common vanishing point. The court has 11 paint lines the model uses: 5 lengthwise (x = 0, 0.46, 3.05, 5.64, 6.1 m; the centre line is split at the net) and 6 crosswise (y = 0, 0.76, 4.72, 8.68, 12.64, 13.4 m).
4. **Hypotheses.** For a family, three lines fix a 1-D projective map from line index to position, which predicts where the other court lines must be; each assignment of lines to court lines gives a candidate homography. Pair-wise hypotheses are the fallback.
5. **Focal length.** For each homography the focal length follows from the rotation constraints (K⁻¹h1 ⟂ K⁻¹h2, equal norm) with the principal point at the centre, scanned on a log grid from 10 to 150 mm (35 mm equivalent). Seen nearly square-on, f is weakly determined; `fSigma` reports that.
6. **Scoring.** Each hypothesis is projected through its homography and scored on how much of its visible paint lies on ridges (chance-corrected precision), how much ridge mass it explains (recall), and a size factor against degenerate tiny models.
7. **Refinement.** Levenberg-Marquardt over (ln f, rotation, camera position, λ) with Huber weights and a weak λ prior.
8. **Verdict.** Confidence is a weighted geometric mean of precision, recall, rms, number of supported lines and hit count. Under 0.6 means no suggestion.
9. **Hand-over.** Up to 12 spread crossings (corners first) become `CourtTap[]`, the camera is fitted from them with `fitCamera` like manual taps, and the painted lines are returned as polylines for the overlay.

## Measured on synthetic scenes

Renderer: random focal length (13 to 120 mm equivalent, 5 buckets), camera height, pitch (look-down at least 7 degrees) and yaw (72% from behind a baseline, 28% side views), lens distortion tied to focal length, five floor looks (including wood planks and neighbouring courts), line colours, light tilt, vignette, glare, shadows, capsule players, net with tape, wall clutter with an advertising band, partial crops, blur and noise. Ground truth is exact.

Success: suggested, and median error over the visible court landmarks at most 10 px at 1920 wide. Wrong accept: error over 30 px. Run: `node --disable-warning=ExperimentalWarning packages/vision/scripts/court-eval.mjs --n 300 --negatives 50 --seed 1`. 300 court scenes, 50 scenes with no badminton court, 321 s on 4 workers.

| focal length (35 mm eq.) | n | success | wrong accept | median corner error px | median landmark error px | median focal error |
|---|---:|---:|---:|---:|---:|---:|
| 13-18 mm (0.5x, action cam) | 60 | 32% | 0% | 1.2 | 0.8 | 0% |
| 18-28 mm (1x) | 60 | 30% | 2% | 1.1 | 0.8 | 0% |
| 28-45 mm (tripod wide) | 60 | 33% | 0% | 1.1 | 0.9 | 0% |
| 45-75 mm (2x-3x) | 60 | 38% | 0% | 1.0 | 0.9 | 0% |
| 75-120 mm (zoomed tripod) | 60 | 35% | 0% | 1.2 | 0.9 | 0% |
| **all** | 300 | **34%** | **0%** | 1.1 | 0.9 | 0% |

By nuisance (success): clean scene 53%; normal light 39%, bright 32%, dark 10%; no players 48%, net only 41%, 1-3 players 19%, 4+ players 26%; whole court in frame 39%, a corner out of frame 23%; glare 33%; shadow 28%; wood floor 11%; neighbouring court 19%; camera from the side (azimuth over 50 degrees) 5%; camera low (pitch under 12 degrees) 29%.

Pictures with no badminton court (tennis, basketball, grid, stripes), 50 in total: 0% suggested.

What these numbers mean:

- **When it answers, it is accurate**: median corner error 1.1 px and landmark error 0.9 px at 1920 wide, focal length within a fraction of a percent. It rarely answers wrongly (0 to 2%) and never invented a court in the 50 non-court pictures. That is the property the person needs, because a wrong suggestion is the expensive failure.
- **It often says nothing**: 66% of these (deliberately hard) synthetic scenes get no suggestion, and the person falls back to taps. Side views, dark halls, wood floors with plank seams, neighbouring courts and several players standing on the paint are where it gives up. The recall is a limitation, not a finished feature, and it is not the same as the recall on real footage, which could be higher or lower. My scenes include a larger share of nuisances than a typical well-lit hall.
- Focal bucket makes little difference to success; the nuisances do. That is what a model of the whole court with a free focal length should do.

## Learned model: not shipped

I tested what a learned line detector could add before building one. `DetectOptions.lineMap` lets any model replace the hand-made ridge strength. As an upper bound I fed it the **ground-truth line mask** of the renderer (a perfect line detector) on 25 scenes: success rose from 7/25 (28%) to 13/25 (52%). So even a perfect per-pixel line model fixes less than half of the failures; the rest fail in the hypothesis step (few visible lines, partial crops, side views where crosswise lines are a few pixels long). A real tiny net trained on my synthetic styles would recover only a fraction of that gain, would be tuned to my own renderer (the thing I cannot validate against real halls), and would add weights to maintain. It does not earn its place yet. The hook is left in place so a model trained on real labelled frames can be dropped in and compared on the same harness.

## What real footage is needed

None was used. To know the real success rate, and to decide whether to train anything:

- **Count**: at least 300 labelled frames, so that every focal-length bucket above has at least 40 frames, and at least 100 frames in the weak conditions (side views, dark halls, wood floors with seams, neighbouring courts, four players on court).
- **Focal lengths**: phone 0.5x, 1x, 2x and 3x, an action camera (wide and linear modes), and a tripod with the lens zoomed in, so that 13 to 120 mm equivalent is each covered. Note the real equivalent focal length from the camera's metadata or a lens chart, because that is what the focal-length estimate is checked against.
- **Angles**: behind the baseline (centre and off-centre), from a corner, from a gallery or side wall, camera heights from floor level to about 6 m, including side views over 50 degrees.
- **Venues**: at least 10 different halls and floors (wood, green and blue synthetic, with and without neighbouring courts, different line colours and wear, daylight and artificial light, glare from windows).
- **Labels**: the 4 outer corners and the visible line crossings of one court per frame (the same points the manual taps use), whether the whole court is in frame, and a flag for frames where a person could not place the court at all (so false suggestions can be measured on real pictures with no usable court, and on non-badminton halls).
- **Measure** with the same harness: success at 10 px, wrong accepts at 30 px, false suggestions, per bucket and per nuisance; if real recall is poor in a specific condition, that is where a learned line model (using the `lineMap` hook) would then be worth training.

## Known limits

- The 180 degree flip of the court is a valid alternative reading; the person must check which end is near (the screen says so).
- Lens distortion is limited to the division model's range (λ from 0 to -0.35); fisheye is not modelled.
- Runs on the main thread for a couple of seconds.
- A court seen almost square-on gives a weak focal length (`fSigma` is large); the confidence does not yet account for it separately.
- Singles mode is being added by another builder; singles and doubles share the painted lines used here, so the detector is not affected, but the court-line sets in `match-analyzer.ts` were not touched.
