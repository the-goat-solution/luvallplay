# Players' app: navigation inventory (as of today)

Paths are relative to `apps/app/src/` unless they start with `packages/` or `apps/web/`.
"Module" is the registry id in `packages/modules/src/registry.ts`; `null` means every club has it.

## 1. Routes and screens

Router: `router.tsx`. Only `/c/$club` has a club in the path. Everywhere else the club is implied (stored choice `prefs.club`, or `?club=<slug>` on some routes).

| Route | Screen file | Scope today | Proposed tag | Module gate |
|---|---|---|---|---|
| `/` | redirect to `/home` or `/signin` | n/a | n/a | n/a |
| `/signin` | `screens/SignIn.tsx` | global | GLOBAL | none |
| `/c/$club` | `screens/Invite.tsx` (invite or QR; sets `prefs.club`, then `/home`) | one club | CLUB-SCOPED (the only club-in-URL route) | none |
| `/handover` | `screens/Handover.tsx` (website cutover) | global | GLOBAL | none |
| `/home` | `screens/Home.tsx`. One club: `ClubHome`. Several: `screens/me/Home.tsx` AllClubsHome. None: `NoClub` | mixed | Becomes the Community/home feed. The club parts move into the club page | none |
| `/me` | redirect to `/home` | n/a | n/a | n/a |
| `/profile` | `screens/Profile.tsx`: memberships per club, photos per club, plus Settings as a section (`screens/Settings.tsx`, `settings/*`) | mixed | GLOBAL shell. Memberships and photos are CLUB-SCOPED sections | `memberships` and `gallery` for sections |
| `/settings` | redirect to `/profile#settings` | n/a | GLOBAL | none |
| `/welcome` | `screens/Welcome.tsx` (asks first name) | global | GLOBAL | none |
| `/inbox`, `/inbox/new`, `/inbox/$id` (`?club=`) | `screens/Inbox.tsx`, `inbox/data.ts`. Threads are with ONE club's admins; with several clubs the list merges all clubs and "new message" first picks a club | per-club threads, global list | GLOBAL list (notifications). Threads are CLUB-SCOPED | `messages` (core) |
| `/player` | `screens/Player.tsx` + `player/*` (rank card, play stats, 26-week heatmap, round robin, place table, ladder) | CLUB | CLUB | null for stats. Rank card needs `arena` |
| `/arena` | `screens/Arena.tsx` + `arena/*` | CLUB | CLUB | `arena` |
| `/leaderboard` (`?source&period&key`) | `screens/Leaderboard.tsx` + `leaderboard/*` | CLUB (points board of one club). Note: the data is `loadWorldCached` (see section 4) | CLUB, plus a possible GLOBAL cross-club board | `arena` |
| `/vision`, `/vision/track`, `/vision/label` | `screens/Vision.tsx`, `VisionTrack.tsx`, `VisionLabel.tsx`, `vision/data.ts` | CLUB | CLUB | `vision` (also needs sport badminton: `lib/modules.ts`) |
| `/membership` | `screens/Membership.tsx` + `membership/*` | CLUB | CLUB | `memberships` |
| `/family` | `screens/Family.tsx` (guardian's children) | CLUB | CLUB | `juniors` (held back in store builds: `lib/modules.ts`) |
| `/shop` (`?club=`) | `screens/Shop.tsx` + `shop/*`. Several clubs: one section per club | CLUB (shown across clubs) | CLUB | `shop` |
| `/calendar` | `screens/Calendar.tsx` (uses `prefs.homeClub` filter) | CLUB (shown across clubs) | CLUB | `play-days` (core) |
| `/day/$date` (`?club=`) | `screens/Day.tsx`: sign-up, pay, cancel for one play day | CLUB | CLUB | `play-days`, plus `court-board`, `round-robin`, `memberships` for parts |
| `/polls`, `/polls/new`, `/polls/$id` | `screens/polls/*` | CLUB | CLUB | `polls` (hidden, pilot only) |
| `/community`, `/community/join`, `/community/rules`, `/community/people/$id`, `/community/posts/$id` | `screens/social/*` | GLOBAL (spans the person's Social clubs; `isGenericPath`) | GLOBAL | `social` (`scope: "global"`, hidden availability) |
| `/market`, `/market/$id` (also `/new`, `/mine`, `/join`) | `screens/market/Page.tsx` + `market/*` | GLOBAL | GLOBAL | `marketplace` (`scope: "global"`, held back in store builds) |

Settings sections (`screens/settings/*`, inside `/profile#settings`): `Account`, `Notifications`, `PhoneForm`, `ConnectedApps`, `Social`, `Install`, `ClubAdmin` and `ClubBlocks` (per club), `TestCrash`. Mostly GLOBAL. `ClubAdmin` and `ClubBlocks` are CLUB-SCOPED.

Home cards (`screens/me/*`): NextUp, MembershipAlert, JoinLine, PlayCalendar, ShopStrip, FeedPreview, MarketPreview, Photos. Each is a CLUB-SCOPED card (except FeedPreview and MarketPreview, which are GLOBAL) that links out to a club-scoped screen.

## 2. Navigation chrome today, and how the active club is chosen

Source: `lib/nav.ts` (TABS), `screens/Shell.tsx`.

| Element | Opens | Gate |
|---|---|---|
| Tab 1 Home | `/home` | null |
| Tab 2 Player | `/player` | null |
| Tab 3 Arena | `/arena` (red badge = waiting challenge count) | `arena` |
| Tab 4 Leaderboard | `/leaderboard` | `arena` |
| Tab 5 Vision | `/vision` | `vision` |
| Top bar right: message icon (unread badge, summed across clubs) | `/inbox` | null |
| Top bar right: avatar | `/profile` (memberships, photos, settings) | null |
| Top bar left | Back (non-tab screens), else the club's logo and name, or the Luvallplay mark | n/a |

The tabs render as a bottom bar on phones, a side rail on wide or Duo windows, and native bars in the store app.

Not in any tab. Reached only from Home cards or shortcuts: shop, calendar, day, membership, polls, community, market, family. The Home shortcut row is Messages, Membership, Shop, Polls, gated by module.

**Active club selection**
- `hooks.tsx` `useCurrentClub()` returns the club of the enclosing `ClubScopeProvider`, else `prefs.club`, else the first club in the list. There is no URL param except `/c/$club` (invite) and `?club=` on inbox, shop and day.
- One club: that club is the app's. Shell shows its logo and name and its theme everywhere, except profile, settings, inbox, community and welcome, which wear the Luvallplay look (`isGenericPath`).
- Several clubs, `isHomePath` screens (`/home`, `/profile`, `/inbox`, `/community`, `/market`, `/shop`, `/calendar`, `/welcome`): header shows "Luvallplay", with every club merged. Home has a club filter chip row (`prefs.homeClub`).
- Several clubs, a club space (`/player`, `/arena`, `/leaderboard`, `/vision`, `/membership`, `/polls`, `/family`): `spaceClub()` picks `prefs.club` if it has the module, else the first club that does. Header shows the `SpacePicker` (crest, name, chevron), a dropdown of the clubs that have the module. Choosing writes `store.set({club})`. Entering a club's card from Home calls `useEnterClub()`.
- Awkward: the club tabs show a tab if ANY club has the module (`visibleTabsAcross`). The tab label uses the picked club's terms. A club can silently change when switching tabs (a club without Vision falls back to another). There are two stored choices (`club` and `homeClub`).

## 3. Leaderboard filters

What the players' app has today (UI file `screens/Leaderboard.tsx`; URL: `lib/board-search.ts`; API schema: `packages/api/src/schemas/leaderboard.ts`; server: `apps/web/app/api/v1/app/clubs/[club]/leaderboard/route.ts` -> `apps/web/lib/app-leaderboard.ts` `pointsBoard()` -> `apps/web/lib/leaderboard-data.ts` `selectBoard()`/`cachedBoard`):

| Control | Options | Default | Where defined | UI |
|---|---|---|---|---|
| Period | month, quarter, year, lifetime | lifetime | `PERIODS` in `board-search.ts`, `BOARD_PERIODS` in the API schema, `PERIODS` in `leaderboard-data.ts`/`stats-db` | Segmented control in the hero. Labels "Month, Quarter, Year-to-date, All time" |
| Period step | previous or next period key (`2026-10`, `2026-Q3`, `2025`) | current | `key`; `prevKey` and `nextKey` from `selectBoard` | ‹ title › stepper under the hero. Only shown meaningfully when period is not lifetime. The title is the stepper |
| Source ("Points from") | all, challenges, play (attendance), rr (round robin) | all | `SOURCES` in `board-search.ts`, `BOARD_SOURCES` in the API schema, `lib/leaderboard-data.ts` | Chip row plus an info tip |

Total: 3 controls (2 filters plus a stepper), all in the URL. Defaults stay out of the address. Clean and small.

The global rating boards from the brief are NOT in the app or the app's API:
- `packages/core/src/rating/boards.ts` defines scope (city, country, world), age band (`18-34, 35-44, 45-54, 55-64, 65+`), gender (women or men), provisional versus ranked (min 5 games, RD ≤ 110, active within 180 days), opt-in, no juniors. It is used only by `apps/web/tests/rating.test.ts`. No route, no screen.
- There is NO sport filter anywhere. There is no "board type" other than the points source.
- `apps/web/app/api/v1/leaderboard/route.ts` is a separate public API (`metric=attendance|rr`, `period`, `key`), not used by the app.

What is awkward today:
- The board is one club's Wolf Points. Nothing shows other clubs, city, country or world, so "global leaderboard" does not exist yet in the product.
- Hidden defaults: all-time plus all sources; the period stepper only matters for non-lifetime. Changing source keeps `key` only when viewing a past period.
- Only the top 50 of up to 200 rows are shown (`slice(0, 50)`). "Me" is pinned below the list only when outside the top 50. There is no jump-to-me or "around me" view.
- Opt-out: a hidden player sees only a notice with their own rank (`lb_hidden_self`).
- The tier lines appear only when rows are in tier order (`tiersInOrder`).
- Period is above the fold in the hero. Source is below the podium. The two filters are far apart.
- Rows open a `PlayerCard` dialog with a "Challenge" button (`/arena?vs=<id>`).

## 4. Arena and Leaderboard overlap

| Item | Arena (`screens/Arena.tsx`, `arena/data.ts`) | Leaderboard (`screens/Leaderboard.tsx`) | Player (`screens/Player.tsx`) |
|---|---|---|---|
| Module | `arena` | `arena` | null, rank card only with `arena` |
| API | `arena.state` (polled every 5 seconds) | `leaderboard.board` and `leaderboard.player` | `arena.state` + player stats |
| Data | challenges (open, live, mine), pair, rank and ladder, crown, feed | Wolf Points (WP) per player, per period and source (challenges are 1 of 3 sources) | Rank card, ladder, places table by period |
| Server | `arena-db` | `getPointsBoard` and `loadWorldCached` (same world, same ranks) | same |

- Both screens are about the same thing: Wolf Points (WP) and tiers (RankIcon, `LADDER` from `@luvallplay/core/ranks`). Leaderboard shows club ranking by WP. Arena shows your pair, challenges, the crown (top player) and a feed; the Wolf Points rank-up dialog (`RankUp`) lives in Arena. Player shows your own tier, next tier and ladder. The next-tier meter appears on Leaderboard and the rank card on Player and Arena, three places for one idea.
- Leaderboard's "challenges" source is Arena's results; "Challenge" on a player card jumps to Arena. Both are `arena` module and share a tab badge (Arena only).
- Wolf Points ranks (tiers) are club-wide cumulative (all-time `index`), shown also on the board's rows even for a month board.
- Net: Arena = doing (challenge, play, score). Leaderboard = comparing. Player = reading yourself. For a redesign, Arena + Leaderboard + Player's rank card could be one club "Compete" area, with Leaderboard as a tab or section inside it.

## 5. One club versus several

| | One club | Several clubs | None |
|---|---|---|---|
| Header | Club logo and name, club theme, except profile, settings, inbox, community and welcome (Luvallplay look) | Home and generic pages: Luvallplay brand. Club spaces: `SpacePicker` and the club's look | Brand only; no tabs (`data-tabs="none"`) |
| Tabs | That club's modules (`visibleTabs`) | Union across clubs (`visibleTabsAcross`) | none |
| Home | `ClubHome` (that club's status card, calendar, feed, shop strip) | `AllClubsHome` (merged, with a club filter chip row, per-club tags) | `NoClub` card with "Find a club" (external website link; store app shows Support instead) |
| Switcher | none | `SpacePicker` (only on club spaces; only the clubs having the module) and the Home filter chips | n/a |
| Inbox | that club's threads | merged list, club tags, new message starts with a club picker | n/a |
| "Find clubs" | not present in the app (website only) | not present | external link only |

Missing for the redesign: there is no in-app club directory or "find clubs", no club page, no club in the URL (apart from `/c/$club` invite), no notifications screen separate from the message Inbox, and no GLOBAL Community in the bar (Community is a card on Home and `/community` outside the tabs).
