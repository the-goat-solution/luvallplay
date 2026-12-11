# Wolf Vision: training and what still needs real footage

How the learned part of Wolf Vision (the shuttle checker) is trained, how the
simulator and real labelled footage feed it, and which numbers are measured on
the simulator only. Engine and numbers: `match-analyzer-auto.md`.

**Everything measured so far for singles is on the simulator. No real singles
footage has been used, anywhere (training, tuning or testing).** Doubles has
real-footage checks (four clips, in the engine doc) but no labelled hit counts
either.

## What is learned

Only the shuttle checker (`packages/vision/src/engine/checker.ts`): 151 inputs
(7×7 patches of two frame differences and the picture, plus four blob measures)
→ 16 hidden → 1, about 2,500 weights. It scores each moving blob as "shuttle"
or "not a shuttle". Everything else (identity tracking, hit fusion, rally
decoding, the quality score and the recall/precision tables) is hand-built
with constants fitted on the simulator.

The bundled weights are in `src/engine/models/shuttle-checker.ts`. Online,
each session also nudges its copy from the tracker's own confirmed flights
(self-labels) and can send the weights (never images) to be averaged into a
shared model (`apps/web/lib/wolf-vision-db.ts`).

## The training script

    node packages/vision/scripts/train-checker.ts [seconds=30] [--write] [--l2=0.4] [--epochs=2]
         [--data=cache-file] [--extra=cache-file] [--only=doubles|singles]

Node only, no dependencies, no GPU, no torch. Generating the games is the slow
part (roughly 20 to 30 minutes on one core for the default 10 conditions × 4
training seeds × 30 s plus 2 held-out seeds, timed while another job shared the machine); `--data` caches the candidates so
re-training is a minute.

1. **Exact labels from the simulator.** `MatchSim` knows where the shuttle
   really is. The engine's `onCandidates` hook hands over every candidate blob
   of every frame with its features; one within 4 px of the true shuttle (at
   640 px wide) is a positive, one over 12 px away is a negative, those in
   between are dropped.
2. **Conditions**: doubles and singles, each at 1×, dim + noisy, shaky,
   0.5× ultra-wide and a worst case (dim, noise, shake, same shorts, detector
   misses together). Training seeds 101–104, held-out seeds 201–202: never the
   same game.
3. **Anchored fine-tuning.** It starts from the bundled weights and pulls
   every step back towards them (L2), because those also learned from six real
   matches whose footage is not in the repository; training from scratch on the
   simulator would forget that. Classes are balanced (positives weighted up to
   8×), 2 epochs of SGD, a seeded shuffle.
4. **Gate for `--write`.** The weights are written only if the held-out AUC
   improves overall (by at least 0.002), the doubles AUC does not drop (more
   than 0.001), and the weights moved at most 15 % from the bundled ones. The
   header comment of `shuttle-checker.ts` is rewritten with the numbers and
   says the singles figures are simulated.

### Last run (simulator, held-out games)

| | before | after |
|---|---|---|
| AUC, all | 0.953 | 0.964 |
| AUC, doubles | 0.949 | 0.964 |
| AUC, singles | 0.956 | 0.964 |

504,853 training candidates (238,632 of them singles), 257,109 held-out
candidates (122,011 singles); weights moved 14.8 %. Per condition the held-out
AUC is 0.94–0.98 for both modes (the dim + noisy singles condition is the
lowest and moved least, 0.938 → 0.941). These are AUCs on candidate blobs from
the same simulator the model was trained on with other seeds; they say the
retraining did not break doubles and that singles frames look like doubles
frames to the checker (they should: the shuttle looks the same), not how many
more hits a real hall will give.

What the checker did to the hit-level numbers is in the engine doc
(measured after the retrain, same seeds as before).

## How real labelled footage feeds it

There are three places real footage can enter, in this order of value.

### 1. Labels (hit times and who hit), to measure

`LabelTool` (`packages/vision/src/ui/LabelTool.tsx`, at `/profile/wolf-vision/label`) plays a match video slowly; the labeller presses a key at each
hit. Doubles: 1 near-left, 2 near-right, 3 far-left, 4 far-right. **Singles: 1
near, 2 far.** R starts a new rally. A video has no challenge to say which
game it is, so the labeller picks Doubles or Singles first (it locks once
there are hits). The payload:

    { "videoName": "...", "duration": 612.4, "mode": "singles",
      "hits": [ { "t": 12.84, "player": 0, "rally": 0 }, ... ] }

`mode` is absent in labels made before singles (doubles). It is saved by
`/api/wolf-vision/labels` into the existing `wv_labels.hits` column with no
migration: doubles stays the bare array it always was, singles is stored as
`{ "mode": "singles", "hits": [...] }`, so a reader tells them apart by the
shape (`labelsPayload` in `wolf-vision-db.ts`). Singles hit players are only
0 and 1.

Labels measure; they do not train the checker directly (a hit time does not
say which blob was the shuttle). Replay the labelled video through the engine
(the analyzer's upload path, 640 px analysis, as in the engine doc's real
footage section) and compare found hits with the labels, ±0.25 s, with
`scoreHits` from `simrun.ts` (pass `mode`). That gives real precision, recall
and right-hitter, per angle, and is what the recall/precision tables and the
singles alternation weight (`ALTERNATION.singles = 1.5` in `hits.ts`) should be
refitted against. `eval-sim.ts` shows the form of the table and the fit.

### 2. Self-labels, to adapt

Every real session already produces self-labelled candidates (confirmed
flights are positives, tracks that die unconfirmed are negatives; right 57 %
and 98 % of the time on the simulator). These are what the online step and the
federated average use. Footage of singles needs nothing new for this.

### 3. Candidate dumps, to retrain offline

`--extra=file` adds training candidates from a cache file in the script's own
format (`file`: float32 rows of 151 features + label; `file.json`:
`{ sizes, conds }`). Candidates from real footage can be labelled when a
labelled hit time gives the shuttle's position (a frame at a labelled contact,
the blob nearest the racket and moving away) or by hand. The held-out score
stays simulated, so check any new weights on held-out real clips too before
shipping.

By hand: `scripts/real-footage.ts --review-out=dir clip.json` replays a clip
and writes zoomed, numbered pictures of every engine candidate for chosen
frames (around labelled hits, in confirmed flights, and far from both), with
`--review-video=` the tiles come from the original file instead of the
640-px proxy. A person fills in `labels.template.json` (which candidate is
the shuttle, or none) and `--cand-labels=` turns it into a cache: the chosen
candidate is a positive, the others in that frame negatives, unlisted frames
nothing. Each frame carries a hash of its candidate positions, so labels made
before an engine change are skipped, not misapplied. Details in the script's
header.

## What needs real footage to confirm

| Number | Now | What is needed |
|---|---|---|
| Singles hit recall / precision / right-hitter | simulator only (engine doc) | labelled real singles matches, below |
| Singles recall/precision tables (`SINGLES_*` in `hits.ts`) and the stated "N̂ ± range" | fitted on 4 simulated conditions | the same labelled matches; refit with `eval-sim.ts`'s regression on real (Q, recall, precision) points |
| Singles alternation weight 1.5 | simulator sweep (1.1 → 2.4) | real rallies: other courts' sounds and fast net exchanges are where a higher weight costs most |
| Singles identity (two players, nobody crossing the net) | 1.00 on the simulator | real singles, kit colours alike and different |
| Singles court geometry (singles side lines, back line as the long service line) | exact in the simulator and tests | real clips with the singles lines tapped |
| Checker AUC for singles | 0.964 simulated | real singles candidates (self-labels or labelled) |
| Doubles hit-level numbers | simulator; real clips only qualitative | the same labelling for doubles |

### The footage to record

- **Matches**: real singles, several halls, at least 5, different floors,
  lighting and kit colours (include one match where both players wear the same
  colour and one in a dim hall). Rallies of every length; both serving ends.
- **Quantity**: a few hundred labelled hits per angle (about 600 hits is 10
  minutes of play) and at least 5 matches overall, so a single hall does not
  decide the numbers. For a recall figure with ±3 % at 95 % confidence you need
  roughly 1,000 labelled hits.
- **Angles** (the three the app asks for): behind a baseline and high (2 m or
  more, whole court in frame) at 1×; court level at the side; 0.5× ultra-wide
  behind a baseline. Each at 30 and 60 fps where the phone allows. The
  singles court needs the four singles corners and the net tapped (the corner
  taps are asked for first in singles).
- **Sound on**, plus at least one match per angle recorded with a noisy hall
  (other courts running) and the same match analysed with the mic off, to
  check the "no sound" table.
- **Labels**: one labelling pass per match with `LabelTool` in Singles mode
  (1 near, 2 far), hit times at the moment of contact, rally breaks marked with
  R. A second labeller on a sample of two matches shows how much of the error
  is the labels.

Until then the singles figures in the app (the "about N hits ± m" range and
the recall shown with quality) come from simulator fits and may be off in a
real hall in either direction.
