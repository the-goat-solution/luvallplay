# C8a: reaction types on Community posts, UX test notes

Date: 6 Dec 2026. Build sheet item C8 part (a). Tested on the real screens: a production build of `apps/web` on a fresh
local Postgres 16 and the app's production build, driven by Playwright at 375 px, light and dark, English and
Vietnamese. The walk is a script so it can be run again: `apps/app/tests/e2e/reaction-shots.mjs`
(`(cd ../web && E2E_BUILD=1 pnpm build) && node tests/e2e/reaction-shots.mjs`).

## What was built

- Five types, kudos first and the default: **Kudos** (heart), **Well played** (trophy), **On fire** (flame),
  **Brilliant** (star), **Funny** (a new smiling-face icon in the app's own 24 px, 2 px stroke set). No emoji, no new
  colour: the given type uses the coral (`--brand-heart`) that kudos always used.
- One reaction per person per post. A tap on the button gives kudos, or takes back whatever was given (as before).
  The arrow beside it opens the list of types; so does holding the button (450 ms). Choosing the type already given
  takes it back; another type changes it.
- The line under a post shows the icons of the three types given most, then "You, Olivia O. and 1 other". Its sheet
  ("Reactions") lists each person with their type (icon with its name for a screen reader) and, when more than one
  type was given, filters: All, then each type with its count.
- The author is told once, by the existing grouped kudos notice ("…gave kudos to your post", or "…reacted to your
  post" once any reaction is another type). Changing the type never tells anyone.

## Flow walked (all passed)

1. Feed, 375 px: the button and its arrow are one pill; the line under a post with three types.
2. Tap gives kudos; the button does not move (0 px, measured).
3. Arrow opens the list; focus lands on the type given; arrow keys move; Enter changes to Well played; focus goes back
   to the button; its name becomes "Your reaction: Well played (1 reaction)".
4. Escape closes the list and puts focus back on the arrow.
5. Holding the button opens the list without taking the reaction back; Funny is chosen; the server has one row,
   `funny`.
6. A tap takes it back (the row is deleted).
7. The server refusing (503): shown at once, put back, and "Your reaction didn't go through. Try again." in an alert.
8. The list of who reacted: each person's type named ("Kudos", "Well played", "On fire"); the On fire filter leaves one
   person.
9. Reduced motion: the list appears without its 120 ms slide.

Checks: every control at least 44 × 44 px (button, arrow, each type in the list, each filter, the line); the list fits
the 375 px screen; axe (WCAG 2.1 AA and best practice) finds nothing in the reaction controls or the sheet.

## Found and fixed during the test

| Finding | Fix |
|---|---|
| A refused reaction showed no message: the button ran its own copy of the action, the card watched another | The card passes its action to the button (`ReactButton` takes `kudos`), so the alert shows |
| The reader's first reaction added the "who reacted" line above the button, pushing the button down under the finger (layout shift) | The line shows only once someone other than the reader has reacted (`reactionLineShown`); the pressed button already says the reader's own |
| The button was `disabled` while a tap was on its way, which drops keyboard focus | `aria-disabled` instead; a tap meanwhile does nothing |
| Holding a button opens the phone's own menu or selects the count | The held press suppresses the context menu; no text selection on the button |
| Long press is not discoverable or usable by keyboard, switch or screen reader | The visible arrow ("More reactions") is the way for everyone; holding is a shortcut |
| Trophy and face icons filled solid looked like blobs | They stay outlined when given; heart, flame and star fill |

## Left as they are

- axe reports `aria-allowed-role` on the composer's `#write` box: not part of this change (it was there before).
- Vietnamese words fit on one line in the list at 375 px; Chinese is a first draft (glossary: 回应).
- The Home feed preview still shows the total with a heart ("3 kudos"): it counts every type.

## Screenshots (in `screens/c8a/`, small PNGs)

- `light-en-1-feed.png`: the feed, one post with three types under it.
- `light-en-2-picker.png`, `dark-en-2-picker.png`, `light-vi-2-picker.png`: the list of types open.
- `light-en-4-refused.png`: a refused reaction, put back and said.
- `light-en-5-list.png`: who reacted, with filters.
- `dark-en-6-filtered.png`: filtered to On fire.
