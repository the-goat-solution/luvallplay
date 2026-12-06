# Pairs ladder: the holiday pause and the season end, UX notes

How it was checked: the real screens, rendered with Playwright at 375 x 812 (2x), on a production build of
`apps/web` over a fresh Postgres and a production build of `apps/app` (the same harness idea as
`apps/app/tests/e2e/home-shots.mjs`; the app's V2 navigation switched on, because the ladder card lives on the club's
Play page, `/c/three-wolves/play`). Three pairs, one challenge pending, then: Mia opens the pause form, ticks the
box, pauses; the other pair looks at the board and the Inbox; Mia's partner ends the pause early; the owner ends the
season from `/admin/ladder`; Mia reads "Last season" in English and Vietnamese. The rules and how it works:
`docs/plans/pairs-ladder-rules.md` ("The holiday pause", "The season"). The notices: `docs/NOTIFICATIONS.md`.

## What was checked and found

| Screen | Check | Result |
|---|---|---|
| Card, no pause | The way in is one quiet button, "Pause for a holiday", next to "Leave the ladder"; it does not compete with the challenge buttons | Fine |
| Pause form | One number field (days, 1 to 21) with the return day written under it ("You will be back on 14 Dec") before anything is confirmed; the pauses left are shown ("2 of 2") | Fine |
| Pause form with a challenge pending | The cost is said in plain words in red before the button ("Pausing cancels it: nobody moves, no points change, and they are told why"), the button stays off until the box is ticked, and the box names the pair | Fine. The box is 24 px but its whole row is the label (44 px high), so the tap target is big enough; no change |
| Pause form, the blocked cases | An accepted game, no pauses left (says when the next one may start), already paused: each is one plain sentence in place of the form, never a dead button | Fine (unit-tested in `apps/app/tests/ladder.test.ts`) |
| Paused card | The banner says until when and what it means in one bold sentence, the grace rule under it, "End the pause now" below. The partner sees the same and can end it | Fine |
| Board | Everyone sees "Paused until 14 Dec" under the pair; after it ends "Open to challenges from 10 Dec" (the 3 days) | Fine |
| After ending early | "Welcome back. Nobody can challenge your pair until 10 Dec." The challenge buttons are back at once for the pair itself | Fine |
| Inbox | The other pair's line: "Your challenge was cancelled: <pair> went on a holiday pause", with the body saying nobody moves and nobody gets points. The partner's line: "<name> paused your ladder pair until Mon 14 Dec" | Found and fixed: the title read "<pair> is on a holiday pause" with a two-person name ("Mia M. and Pete P. is"); it now says "went on" |
| Admin ladder page, 375 px | No sideways scroll; the pause rule line under the title; pause badge beside a paused pair | Fine |
| Admin Seasons section | Month and day for the suggested date, then the End the season form: the confirmation word is typed (END SEASON) and the browser's own confirm repeats what will happen | Found and fixed: the suggestion and the "cannot be undone" paragraphs were in the page's larger body text; both are now the muted size like the other helper text |
| Ending with the wrong word | Nothing changes; the toast says "Type the confirmation word exactly to end the season." | Fine |
| Ending twice | A second tap on an old page is refused (the page's last season id is sent with the form) | Fine (tested in `ladder-pause-season.test.ts`) |
| "Last season" in the app | A closed section at the bottom of the card; open, it says when it ended, "You finished number 3 with 0 points", and the final table, read-only. Vietnamese: "Mùa giải trước", "bảng thách đấu" kept | Fine |
| Season notice | "The season ended: you finished #3 with 0 points" and "Points are back to zero; places are kept." in the Inbox | Fine |

## Known, left alone

- "with Pete P.." (two full stops) on the pair line is older than this work: the sentence ends in a full stop and a
  short name ends in one too. It shows in Vietnamese as well. Worth a small fix in the ladder words (drop the final
  full stop of the sentence), not done here because it touches the existing card text.
- The admin page reads the Latin-script language, so the Chinese words for the season are used in the app only.
- The phone's bottom bar covers the lowest line in an element screenshot; in use the page scrolls past it.

## First-screen budget

The pause and season screens are in the ladder card's own lazy chunk. Only the shared route table in the first
screen grew: one entry, `ladder.pause` (start with `days` 1 to 21, end with `days` 0), instead of two, to stay inside
the 162.6 KB limit without raising it.
