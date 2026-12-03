# Navigation advice: global shell, club pages inside (3 Dec 2026)

Written from `nav-inventory.md` (what the app does today) plus the sources below. Confidence: **medium**. The tab-count guidance and the Strava facts were fetched or searched; the comparisons with Facebook Groups, Discord, Spond and Playtomic are from general knowledge and were not verified (the research agent could not reach Material 3, Nielsen Norman Group or the help centres from this session's network).

## Recommendation (decided direction)

Global, Luvallplay-branded bottom tabs and top bar. A club's own features live inside that club's page, which wears the club's theme.

| Bottom tab | Holds |
|-----------|-------|
| Home | Next play day across clubs, what needs a reply, quick actions |
| Community | The global feed, club chip on each post |
| Clubs | Your clubs and find-clubs; with one club it opens onto that club's page |
| Compete | Arena and Leaderboard merged, scope switch (My club, City, Country, World) |
| Me | Your stats, memberships across clubs, settings |

Top bar (Luvallplay mark, always): search (clubs and people) and a notifications bell; messages move under the bell; the avatar goes.

Club page sections (top of the page, not the bottom bar): Posts, Play, Shop, About, Vision where the club has it. Modules a club lacks do not appear. The club is in the URL (`/c/$club/...`).

## Why

- Platform guidance: three to five bottom destinations of equal weight ([Android](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns)); the fewest tabs that work, avoid overflow ([Apple](https://developer.apple.com/design/human-interface-guidelines/tab-bars.md); live page not opened, check the wording).
- Today the tabs mix global and club content, show a tab if any club has the module, and can switch the club silently (see inventory section 2).
- Leaderboard: mobile club boards elsewhere show a short top list with your own standing below ([Strava](https://support.strava.com/hc/en-us/articles/221622188-Clubs-on-the-Mobile-App)). Ours shows the top 50 and pins "me" only when outside it, with no jump-to-me.

## Leaderboard filters (N1)

One scope control, one Filters button opening a sheet (period, points source, age band, sport) with a count badge and a summary line, your row always pinned, "Jump to me", provisional players listed apart with the reliability badge. Global boards are opt-in with no juniors (as `packages/core/src/rating/boards.ts` requires) and need rating storage (item 2.1) first.

## Risks

One extra tap for single-club players; deep links and push links while routes change; store builds hold some modules back; flag the restructure per rule C12 until verified.

## What would change this

A real test with clubs showing that the Clubs tab is not understood, or Vision needing its own tab.
