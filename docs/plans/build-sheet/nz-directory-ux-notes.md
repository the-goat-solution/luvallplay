# NZ badminton club directory (build sheet 3.7): UX notes

Page: `/{lang}/nz-badminton-clubs` on the public site (English, Vietnamese, Chinese). Tested by rendering the production build in Chromium at 320, 375 and 1200 px in all three languages (Playwright), plus axe at 375 px.

## What was checked

| Check | Result |
|-------|--------|
| Horizontal scroll at 320 and 375 px | None, all three languages |
| One `h1`, heading order h1, h2, h3 | Yes |
| Tap targets in `main` (links and buttons under 32 px high) | None |
| axe (WCAG A/AA rules) at 375 px, en, vi, zh | 0 violations |
| Club card: name, place, schedule, "View club" with a hidden "(name, opens the club's own site)" | Reads correctly; the link is the club's own site, as on Find a club |
| Chinese strings | Page counts as complete in `lib/zh.ts` (85 of 85), so it is indexed and in the sitemap in `zh` |
| Count line | "1 club listed" (status role); "N clubs listed" |
| With no club in the list | Plain empty message and the "Invite a club" button; no empty list in the schema |

## Flow

1. Find a club page and For clubs page and Guides page each link to the directory.
2. The directory shows the clubs, then "Don't see your club?" (invite a club, or find a club in any sport), then "Run your club free in New Zealand" (Start your club, what free means, setup checklist, guides).
3. The offer sentence reuses the wording of the pricing page and waitlist (founding clubs free, starting in New Zealand, notice before anything changes). No new terms.

## Findings and what was done

- The page is short today (one club). The lead says so honestly and the "Don't see your club?" block comes straight after the list, so the page is useful and not a dead end. No filter is shown: with so few clubs a filter only gets in the way.
- The "Start your club" button is narrower than the three secondary buttons beside it on a phone, because the secondary labels wrap to two lines. Accepted: it stays the clear primary action (filled, first) and all four are full tap height. Revisit when the guides and pricing pages get the same row.
- Not tested in a real phone browser or with a screen reader; axe and viewport rendering only.

## In the app (global search)

The top bar's search already opens Find a club (`/clubs/find`), which searches every listed club by name, city and sport and opens the club page or join flow. Nothing new was needed to make the listed clubs findable. One gap was closed: typing a country ("NZ", "New Zealand", "Australia") now finds that country's listed clubs, so "NZ badminton" works. The directory answer carries an optional `country` (two capital letters, from the club's record; absent from an older server), and the names come from the browser (`Intl.DisplayNames`, English and Vietnamese), so no list ships and the first-screen script is unchanged (162.6 KB, same as before; all of this is in the lazy Find a club chunk). The app search UI was not re-rendered at 375 px: the screen is unchanged, only what matches.
