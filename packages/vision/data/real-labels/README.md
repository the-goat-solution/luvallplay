# Real-footage labels for Wolf Vision (doubles, December 2026)

Hand labels for four real doubles clips (60 fps phone video, 0.5× camera with iOS
distortion correction, so lens `wide`). The videos are **not** in the repository; the
owner keeps the originals. Training notes: `docs/plans/wolf-vision-training.md`.

| clip | view | length | hits (rough) | shuttle labels (positive / negative frames) |
|---|---|---|---|---|
| a | behind a baseline, dim, busy court on the right | 29 s | 17 | 92 / 86 |
| b | behind a baseline, brighter | 36 s | 15 | 65 / 120 |
| c | side-on, portrait, ~2 m high | 45 s | 24 | 67 / 129 |
| d | side-on, portrait, very dark, 59.94 fps | 47 s | 12 | 67 / 62 |

* `clips/<n>.json`: court taps (640-px proxy coordinates, line centres) and rough hit
  times. **The hit times are unreliable** (some do not match the video: dead balls,
  shuttle already on the floor, etc.); do not score against them without checking. The taps
  fit with 0.2–0.6 px RMS.
* `shuttle/labels.<n>.json`: per-frame answer to "which engine candidate is the shuttle"
  (`shuttle`: candidate index, `null` = none of the candidates / no shuttle in play, `"?"` =
  undecided, e.g. a shuttle in a hand or tossed between rallies). Made by eye on zoomed 4K
  tiles, not from the engine's flight or the checker scores. 13–35 % of in-play frames show
  the shuttle with **no candidate on it** (clip b the worst): those are `null`.
* `persons/<n>.persons.json`: person boxes from `scripts/persons.py` (MediaPipe
  EfficientDet-Lite0, person only). The engine needs them; without them it tracks bodies
  as shuttle flights.

## Reproduce
Make the 640-px proxies (put them in `clips/proxy/`, which is git-ignored):

    ffmpeg -i X.mov -vf scale=640:-2 -c:v libx264 -preset veryfast -crf 23 -c:a aac -b:a 96k clips/proxy/<n>.mp4

Then, from the repository root:

    node packages/vision/scripts/real-footage.ts --out=real-cand.bin \
      --persons-dir=packages/vision/data/real-labels/persons \
      --cand-labels=$(ls packages/vision/data/real-labels/shuttle/labels.?.json | paste -sd,) \
      packages/vision/data/real-labels/clips/{a,b,c,d}.json
    node packages/vision/scripts/train-checker.ts 30 --data=sim30.bin --extra=real-cand.bin --holdout-real=c

Labels carry hashes of the engine, checker, person boxes, video and setup they were made
with. A change to any of them prints `!!!` and frames whose candidates changed are skipped:
regenerate the review set (`--review-out`) and re-label those frames rather than forcing it.
A 59.94 fps proxy must be paired with its original by frame index (the default now).

## What the labels showed (leave-one-out, the bundled checker 0.775–0.915 AUC on these clips)
Training the checker on three clips and testing on the fourth moved the held-out real AUC
by +0.012 (a), +0.026 (b), +0.004 (d) and **−0.028 (c)**; stronger L2 did not fix c. No
weights were written. More side-on clips are needed before the real-footage data can be
trusted to retrain the checker.
