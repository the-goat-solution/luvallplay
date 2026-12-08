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

## Clubs from the platform (public endpoint)

Clubs on the platform that opted in to the directory (`theme.directory.listed`, active, not private, country NZ, badminton) now appear on the page next to the site's curated list.

How: `GET /api/public/nz-clubs` in `apps/web` (no sign-in, GET and OPTIONS only, 60 requests a minute per address, `Cache-Control: public, s-maxage=600, stale-while-revalidate=3600`, CORS `*`, the query string is ignored so nothing is reflected, at most 100 clubs). It reads the same `listDirectory` the app's Clubs tab uses and returns only `name, city, logoUrl (https), slug, sport, country`: no member count (not even the rounded one), person, junior, id, position or theme. It is outside `packages/api`'s contract (that is the signed-in `/api/v1/app` surface), so no contract snapshot or `POST_ENDPOINTS`/`SESSION_ENDPOINTS` list changes; `packages/modules/src/routes.ts` gives `/api/public` to `core` (the route-ownership test needs an owner). No migration.

The site (`apps/site/lib/nz-clubs.ts`) fetches it on the server only, with a 3 second timeout, `revalidate` 600 s (page and fetch), and checks every field. Any failure (offline, 503, slow, not JSON, too big) gives no platform clubs and the page is the curated list alone, with no message. Duplicates (same name, and same city when both have one, accents and case ignored) keep the curated entry. The endpoint address is `NEXT_PUBLIC_APP_API_BASE` (already used by the delete-account page; default the production app host).

### What was checked (production build, Chromium, Playwright)

| Check | Result |
|-------|--------|
| Endpoint mocked with 2 clubs: 320, 375 and 1200 px, en, vi, zh | 3 cards (2 platform, 1 curated), alphabetical; no horizontal scroll; one `h1`; no tap target under 32 px; count line "3 clubs listed" |
| Endpoint answering 503, and an endpoint that never answers | Curated list only (1 club), same layout as before; build finished (about 19 s with a hung endpoint, the 3 s timeout across workers) |
| JSON-LD | `SportsClub` for platform clubs with `name, sport, url, address` only; `addressLocality` left out when the club has no city |

### Findings and what was done

- Next needs a literal `revalidate` in the page file; a constant imported from the lib broke the build ("Invalid segment configuration"). The page holds `600`, and a test pins it to the fetch's constant.
- The first wording ("On Luvallplay" chip and "Listed by the club itself on Luvallplay." under it) said the same thing twice. The line is now "Listed by the club itself."
- A platform card has no schedule, audience or description (the platform does not publish them), so it is shorter than a curated card: chip "On Luvallplay", name, city, one line, "View club". Its button opens the club's page in the app (`/c/<slug>`), and says so in its hidden label.
- No logo is shown for platform clubs: the site's content policy only allows images from its own origin and Sanity, and a club's logo can be any https address. The endpoint still returns `logoUrl`; showing it needs a decision on the policy (or the site proxying/resizing it).
- Next keeps a fetched answer in its data cache between builds for the revalidate time, so a local build right after another may show the earlier answer; delete `.next` to test a changed endpoint.
- Not tested: a real phone, a screen reader, a slow-but-answering endpoint (3 s boundary), the real production endpoint (the mock stood in), and whether `/c/<slug>` shows a signed-out visitor a useful page for every listed club.
