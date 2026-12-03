# Home makeover: less scrolling, "Your club" and "Across Luvallplay"

Status: design note, 30 Nov 2026. For whoever builds it (no code changed yet). Scope: `apps/app` Home only: `screens/Home.tsx` (`ClubHome`) and `screens/me/Home.tsx` (`AllClubsHome`), plus the cards they use. Rules: build plan §6.3 and §7.1 (decision AM, `rally-coral` only around social moments), and the security index's "Why some apps look AI-built" rules. Social Task 8 (`FeedPreview`) and Marketplace Task 7 (`MarketPreview`) put their cards on Home. This note fixes where those cards go and how big they are.

## 1. Before

**Order today** (`Home.tsx:95-108`; `me/Home.tsx:126-171`). Phone, one column. `.me-grid` turns into two columns (3fr/2fr) once the screen container is 44rem or wider.

| # | Block | Component | Shown when |
|---|---|---|---|
| 1 | Greeting (date, "Good evening, Mia") | `components/Greeting.tsx` | always |
| 1b | Club filter chips (several clubs only) | `Filter` in `me/Home.tsx:36` | 2+ clubs |
| 2 | Membership alert (`.notice.alert`) | `me/MembershipAlert.tsx` | past due, or ending in 14 days without renewal |
| 3 | Next up (`.card.hero.next-up`) | `me/NextUp.tsx` | always (with an empty text) |
| 4 | Join card: 2 plan tiles, days, button | `JoinCard` in `me/Membership.tsx:59` | not a member and the club sells memberships |
| 5 | Play calendar: 5 weeks, by month, all rows | `PlayCalendar`/`CalendarCard` | always |
| 6 | Messages: 3 threads, full-width button | `InboxPreview` (`me/Inbox.tsx`) / `Messages` | always |
| 7 | Welcome card (hero gradient, 3-step list, Done) | `me/Welcome.tsx` | until dismissed |
| 8 | Club shop: **every product as a full card** (square photo, fit, sizes, pay) + orders | `shop/ShopSection.tsx` | shop module on and something to show |
| 9 | *(planned)* Club feed, after 6 | `social/FeedPreview.tsx` | Social access |
| 10 | *(planned)* From players, after 8 | `market/MarketPreview.tsx` | Marketplace access |

**Height today, phone 390×844** (64px top bar + safe area, 68px tab bar). The visible content area is about **630px**. Estimates come from the CSS: `.card` padding 18px, `.card.stack` gap 14px, `.day` 64px min + 8px gap, `.button` 48px, product photo square at the card's inner width (322px).

| Block | Member, typical data | New account, not a member |
|---|---|---|
| Greeting | 56 | 56 |
| Next up | ~230 | ~120 (empty text) |
| Join card (plans stack to 1 column below a 30rem container) | 0 | ~390 |
| Calendar (2 play days a week × 5 weeks = 10 rows + 2 month headings + subtitle) | ~870 | ~870 |
| Messages (3 rows + button) | ~320 | ~200 (empty) |
| Welcome | 0 | ~260 |
| Shop (2 products × ~710 + header) | ~1,470 | ~1,470 |
| Gaps (16px) | ~100 | ~130 |
| **Total** | **~3,050px, about 4.8 screens** | **~3,500px, about 5.5 screens** |

With the planned Club feed (~320) and From players (~400), that grows to about **6 screens**.

**Tablet 1024×1366** (rail 88px, content about 888px wide, columns about 524 and 348). The left column is Next up + calendar, about 1,050px. The right column is Messages + 2 products, about 1,800px. The columns end up badly unbalanced: under the calendar the left side is blank for about 750px. The page is about 1,900px tall, about 1.5 screens.

**Problems**
1. **The shop takes about half the page.** It is a full shop, with size pickers and pay buttons, inside Home.
2. **The calendar shows all 5 weeks.** The next 2–3 days are what matter on a Home screen.
3. **Status is spread over 3 blocks.** The alert, Next up and the join card each say "where you stand" as separate cards (alert above the grid, Next up and Join inside it).
4. **Nothing says what is the club's and what is Luvallplay's.** With one club, `ScopeTag` renders nothing (`components/ClubTag.tsx:47`). The planned Marketplace card (global, other clubs' players) would sit in the same column as the club shop, and nothing would tell them apart.
5. **Full-width buttons repeated at the bottom of cards** ("Open inbox") add 62px each, and the cards all look the same.
6. **`WelcomeCard` uses an emoji fallback** (`"👋"` in `me/Welcome.tsx:11`). That breaks rule 3, and it adds a second gradient hero next to Next up.

## 2. References (what comparable apps do)

- **Apple HIG, Layout**: "Order content by relative importance… place the most important items near the top". "Group related items… use negative space, container shapes, or separator lines". "Use progressive disclosure… to reduce how much content to initially display". On wider windows, change "the amount of functionality that's visible", not the functionality itself. https://developer.apple.com/design/human-interface-guidelines/layout
- **Material (Android canonical layouts)**: compact widths (below 600dp) get one pane, with supporting content placed *below* the main content. Expanded widths split about 70/30 between main and supporting content. A "feed" is a grid of *equivalent* items. https://developer.android.com/develop/ui/compose/layouts/adaptive/canonical-layouts
- **Material cards**: only group related content in a card, don't overload cards, and use a divider rather than a card where space alone separates. Homogeneous content (galleries) works better as a list or grid than as cards. https://m2.material.io/components/cards
- **Spond**: Home brings together *your* invitations (events you were invited to) across groups, with posts, payments and polls as tabs under one heading. Events visible to a whole group, but not to you, stay inside the group. Personal items come first and group-wide items come second. https://help.spond.com/app/en/articles/765343-home-screen-spond-app
- **TeamSnap**: the "Next Event" widget shows the single next event across all teams. Home lists your teams and *today's* events, and the full chronological schedule is its own tab. https://helpme.teamsnap.com/article/1567-managing-teams-for-ios-next-event-widget, https://help.teamsnap.com/article/2926-teamsnap-one-mobile-guide-staff-parents-and-players
- **Strava (2021 redesign)**: your own stats moved to "You", and the friends feed stayed on Home. A compact "weekly snapshot" sits above the feed: personal facts first, community after. https://www.bikeradar.com/news/strava-beta-test-layout/, https://road.cc/content/tech-news/stravas-weekly-snapshot-makes-me-feel-bad-307315
- **Apple Fitness**: the Summary is a column of compact, reorderable cards. Friends' "Sharing" is kept in a separate area from your own summary. https://www.iphoneincanada.ca/2025/01/02/customize-your-fitness-app-summary-tab/, https://9to5mac.com/2023/08/07/iphone-fitness-app-whats-new-ios-17/
- **Google Fit (2020)**: the home screen became compact cards with daily goals on top and a *peek* at the latest workout. Details sit one tap away. https://9to5google.com/2020/11/17/google-fit-homepage-sleep/
- **Playtomic**: when a release removed "see all my games" from the home "Open matches" banner, reviewers complained. A shortened list needs a clear "see all". https://apps.apple.com/us/app/-/id1242321076
- **Heja**: a coach or player in several teams keeps each team's information separate. Separation by team is a selling point. https://apps.apple.com/ca/app/heja/id1157335714

**What these sources have in common:** one status block at the top (the next thing you're in). After it come short previews, each with a "see all". Your own team or club comes before community content, and the community content is visibly labelled as a separate area. Wider screens show more of the same blocks rather than different ones. (m3.material.io and help.spond.com could not be fetched from this session, so those points come from search summaries.)

## 3. After

### 3.1 Phone, one club (390×844)

```
┌ top bar: [club logo] Three Wolves              [bell] (avatar) ┐   (unchanged)
│ MONDAY 30 NOVEMBER                                          │  Greeting
│ Good evening, Mia                                           │
│ ┌ .card.hero.next-up ─────────────────────────────────────┐ │  STATUS CARD (merged)
│ │ NEXT UP                                                 │ │  h2 (label style)
│ │ Friday 4 December                                       │ │  .next-date
│ │ 7–9pm · Te Rapa Sportsdrome     [Included]              │ │  .muted + .tag inline
│ │ [ Can't make it ]                                       │ │  .button (hero style)
│ │ ┌ .notice (hero) ─────────────────────────────────────┐ │ │  alert, when needsAttention()
│ │ │ [card] Your payment didn't go through     [ Fix payment ]│ │ │  Icon card/calendar
│ │ └─────────────────────────────────────────────────────┘ │ │
│ └─────────────────────────────────────────────────────────┘ │
│ (o) THREE WOLVES · YOUR CLUB                                │  area header (.section-title)
│ ┌ .card  PLAY DAYS ─────────────────────── Show all (9) ┐   │  calendar, 3 rows
│ │ [TUE 8] Casual spots · 6 left       [Book $12]        │   │  existing DayRow
│ │ [FRI 11] ✓ Included · 7–9pm         Can't make it     │   │
│ │ [TUE 15] Casual spots · 4 left      [Book $12]        │   │
│ └───────────────────────────────────────────────────────┘   │
│ ┌ .card  MESSAGES · 1 unread ─────────────── Open inbox ┐   │  2 rows, link in header
│ │ • Court change on Friday   We're on courts 5–8…       │   │
│ │   Shuttles for the season  Thanks, I'll bring…        │   │
│ └───────────────────────────────────────────────────────┘   │
│ ┌ .card  CLUB FEED ─────────────────────── Open feed ───┐   │  FeedPreview, 2 rows (Social)
│ │ Sam beat Alex 21–17, 21–19 · 2 h                      │   │
│ │ Tui ranked up to Gold · yesterday                     │   │
│ └───────────────────────────────────────────────────────┘   │
│ ┌ .card  CLUB SHOP ──────────────────────── See all ────┐   │  compact strip
│ │ [img][img][img] →   Club tee $35 · Hoodie $60 · …     │   │  horizontal scroll
│ │ Reserved: Club tee, pay $35 at Friday's play day      │   │  one line if any order open
│ └───────────────────────────────────────────────────────┘   │
│ ♥ ACROSS LUVALLPLAY                                          │  area header + LuvallplayMark
│ ┌ [data-look-scope] .card  FROM PLAYERS ── Browse ──────┐   │  MarketPreview (Marketplace)
│ │ [photo][photo][photo][photo] →  $90 Astrox 88D …      │   │
│ │ [ Sell something ]                                    │   │
│ └───────────────────────────────────────────────────────┘   │
│ ♥ on Luvallplay                                             │  existing footer (Shell)
└ tab bar ────────────────────────────────────────────────────┘
```
Not a member: the status card's body becomes "Not booked in yet" plus one line, "Membership from $48 / 4 weeks · Fridays", and a `.button-primary` "Join". In the hero, `.button-primary` is the accent colour (`app.css:99`). The full plan tiles stay on `/membership`, as today. A casual day booked or coming up still shows above it.
New account: the welcome becomes a `.notice` under the greeting, not a hero card. It holds `welcome_title` (no emoji; `welcome_title_anon` when there's no name), the same 3-item `<ol>`, and `Done` (`.button-small`). Nothing is lost, and the second gradient goes.

**Estimated height, member:** greeting 56, status ~210, area header 36, calendar ~330, messages ~190, feed ~190, shop ~230, Across ~330, gaps ~110, about **1,680px, about 2.7 screens** (from about 6 with the planned cards). Without Social and the Marketplace it is about **1,160px, under 2 screens**. Above the fold you see the greeting, the whole status card and the start of the club area, with its name and the first play days.

### 3.2 Phone, several clubs (`AllClubsHome`)
```
Greeting
[All clubs] [(o) Three Wolves] [(o) Shuttle Stars]          ← Filter, unchanged
┌ hero: NEXT UP  (o) Shuttle Stars ───────────────────────┐ ← nextAcross + ScopeTag (as today)
│ Saturday 5 December · 9–11am · Rototuna                 │
│ .notice (o) Three Wolves · Membership ends 10 Dec [Renew]│ ← one notice per club needing it
│ (o) Shuttle Stars · Membership from $40 / 4 weeks [Join]│ ← one join line per club, max 2, then "+1 more" link to /membership
└─────────────────────────────────────────────────────────┘
(o)(o) YOUR CLUBS          (or, with one club chosen: (o) SHUTTLE STARS · YOUR CLUB)
  Play days: merged, 3 rows, each with its quiet ClubTag   (CalendarCard as today, limited)
  Messages: merged, 2 rows with quiet ClubTag               (Messages as today, limit 2)
  Club feed: posts from the shown clubs, quiet ClubTag
  Club shop: one strip; each tile has its quiet ClubTag; "See all" → /shop (all clubs, one section per club)
♥ ACROSS LUVALLPLAY
  From players
```
The failed-club `LoadError compact` and the "club disabled" notice stay where they are now (above the area), each with its `ClubTag`.

### 3.3 Tablet (container ≥ 44rem; 1024×1366 and landscape)
```
Greeting                                      (Filter on the same row at ≥ 840px if 2+ clubs)
┌ hero STATUS (full width, 2 columns inside: day | alert/join) ┐
(o) THREE WOLVES · YOUR CLUB
┌ .me-grid  3fr ───────────────────────┬ 2fr ─────────────────┐
│ Play days (5 rows, Show all)         │ Messages (3 rows)    │
│                                      │ Club feed (3 rows)   │
│ Club shop strip (full 3fr width)     │                      │
└──────────────────────────────────────┴──────────────────────┘
♥ ACROSS LUVALLPLAY
┌ From players: 4 tiles in one row, no scroll (full width) ┐  (later: ratings card beside it, .me-grid)
```
The shop moves to the left column under the calendar so the two columns come out about even (about 700 and 600px). The page is about 1,300px, which fits a portrait iPad with almost no scroll. Rows: 3 on phone, 5 on tablet for play days, and 2 or 3 for Messages and the Club feed. Choose the count with `windowClass()` (`lib/window-class.ts`; compact = phone).

### 3.4 Where the Club feed goes: the club area (decision)
The **Club feed card goes in "Your club"**, and **"Across Luvallplay" holds only things that aren't one club's**: From players now, and later ratings (G4/G5) and a "People you follow" card for cross-club social. Reasons:
1. Its posts belong to a club's space. `FeedPost.club` is always set (Social Task 4), the module is switched on per club, and a club can ban someone from it. The owner also lists "club feed" among the club's parts.
2. The card is called "Club feed". Under a Luvallplay label, players would read it as a public timeline, which it isn't: `club` visibility is the default.
3. A follow can show posts from people in *other* clubs, so the card **filters to posts whose `club.slug` is one of the clubs shown** (one club, or the filter's choice). Ask Social Task 5 for an optional `club` (or `clubs`) query on `social.feed`. Until it exists, filter the first page on the client and show up to 3. The full `/community` page still shows everything. Cross-club posts get their own Luvallplay-labelled card once there are enough of them.

### 3.5 The two areas: how they are labelled and dressed
- **Area header** (new `HomeArea` component, `components/HomeArea.tsx`): `<section aria-labelledby>` with `h2.section-title` (`app.css:1173`). Club area: `ClubBadge` (size small; size head is for the top bar's dark ground) plus the club name and " · " plus `home_your_club`. With All clubs it shows up to 3 stacked `ClubBadge`s and `home_your_clubs`. Global area: `LuvallplayMark size={16} brand` (`Frame.tsx:47`) plus `home_across`. The areas are 1.5rem apart (as `.screen.profile`), and blocks inside an area 1rem apart. That spacing and the header are the only "chrome": no boxes around areas, so no nested cards (Material: don't nest).
- **Club look inside:** the club area uses the page's tokens (the club's theme with one club). In `AllClubsHome` with one club chosen in the filter, the club area's `<section>` gets `data-look-scope` plus that club's `themeVars(config.theme[mode])`, set in an effect as `GetTheApp.tsx:24-29` does (the page's CSP forbids inline styles), so the chosen club's colours dress its area. With All clubs, rows carry `ClubTag quiet`, as today.
- **Luvallplay frame outside:** the global area's `<section>` gets `data-look-scope` plus `themeVars(schemeTheme(DEFAULT_SCHEME, mode))`, the existing GetTheApp mechanism, so From players wears Court Green and Smash Lime whatever the club. `system.css` already derives everything under `[data-look-scope]`. No `rally-coral` on Home beyond the mark's own heart (`--brand-heart`). Coral is for social moments inside `/community`.
- **The area is hidden when empty.** If the player has no Marketplace (or later ratings) access, nothing renders: no header and no "coming soon". Today that is the case for everyone outside the pilot clubs.

## 4. What merges, shrinks or moves (and why)

| Today | After | Reuse | Why |
|---|---|---|---|
| MembershipAlert + NextUp + JoinCard | **One status card**: `NextUp` gains `alerts` (rendered as `.notice` inside `.hero`, styled by `.hero .notice`, `app.css:101`) and `join` (one line + Join). `MembershipAlert` keeps its logic (`needsAttention`) and becomes an inline variant. `JoinCard` stays for `/membership` only | `.card.hero.next-up`, `.hero-head`, `ScopeTag`, `.tag`, `Icon card/calendar` | HIG "order by importance"; TeamSnap's single next event; saves ~400px for a non-member |
| Calendar, all 5 weeks | `CalendarCard` gets `limit?: number` and `exclude?: string` (the status card's date). It shows N rows without month headings. A `.button-quiet.button-small` in the header, "Show all (n)", expands in place (`aria-expanded`, focus stays). `home_cal_sub`/`cal_sub` move into the empty state | `DayRow` unchanged (booking dialog, absences, offline queue) | progressive disclosure (HIG); Playtomic: keep "see all" one tap away |
| Messages: 3 rows + full-width button | 2 rows (3 on tablet). "Open inbox" becomes a `.button-quiet.button-small` in a header row with the unread count (`me_inbox_unread`) | `.threads`, `.thread-link`, `.unread-dot`, `ClubTag quiet` | −60px a card; header actions vary the card shapes |
| Club feed (planned 3 rows + button) | Same shape as Messages: 2 or 3 rows, header link | Social Task 8 `FeedPreview` with `limit` | as above |
| Shop: full product cards | **`ShopStrip`** (new, in `ShopSection.tsx`): `section.card.stack`, a header with "See all", and a horizontal `ul` of tiles (first photo 6.5rem square, `radius-md`, name `.small`, price `.product-price`). Tile → `/shop#product-{id}`. Open orders as one `.row` line. New route **`/shop`** (lazy, under the shell, `validateSearch: clubSearch`, `isHomePath` and `titleKeyForPath` know it) renders today's full `ShopSection` unchanged | `ProductCard`, `OrderRow`, `LoadError compact` | half the page today; Material: homogeneous items as a strip/grid; buying needs size choice and is a task, not a glance |
| Welcome hero card | `.notice` with the list and Done. Remove the emoji fallback | `useDismissWelcome`, `.button-small` | one hero per screen; rule 3 |
| From players (planned) | In the Luvallplay area. One row of 4 `ListingCard`s that scrolls on a phone (no scroll on tablet). "Browse" in the header, "Sell something" as `.button` | Marketplace Task 7 `MarketPreview` | global, so it goes under the Luvallplay label, away from the club shop it sat next to |

Order inside the club area: play days, messages, club feed, shop. That runs from things to act on soon (book, can't make it, replies) to browsing. On tablet, messages and feed go in the right column.

## 5. States (every block)

| Block | Loading | Empty | Error | Offline / stale | Many |
|---|---|---|---|---|---|
| Whole Home | `HomeSkeleton` redrawn in the **new** shape: hero-height block, area header bar, 3 short `.skeleton` cards (`aria-busy`, visually hidden "Loading…") | no club → existing `NoClub` | all clubs failed → `LoadError` full | Shell's `offline_saved` notice (unchanged). Saved copy shown, actions queue (`cal_queued`) | 2+ clubs → `AllClubsHome` with Filter |
| Status card | part of the Home skeleton | `me_next_none`. With `join`: the join line + Join | n/a (from `me`) | shows saved day. "Can't make it" queues | 2+ alerts: one `.notice` each, `past_due` first. >2 join lines: 2 + link "+n more" to `/membership` |
| Play days | as Home | `cal_none` + `cal_sub` as the hint | from `me` | queued/dropped absence notices stay at the top of the card (`data-testid="absence-dropped"`) | N rows + "Show all (n)". Expanded: month headings as today |
| Messages | as Home | `me_inbox_none` / `home_inbox_none` + "Write to the club" (`/inbox/new`) | from `me` | saved threads; unread dot from saved copy | 2–3 rows; unread count in header |
| Club feed | card's own skeleton (3 `.thread`-height bars) | `social` "No games shared in your club yet" + "Write the first post" (to `/community#write`; Task 8c: the leaderboard needs Arena and leads to no profile); not joined: one sentence + Join | `LoadError compact` in place of the card | saved first page or hidden if none saved | 2–3 rows, "Open feed" |
| Club shop | strip of 3 tile-shaped `.skeleton` | module off / nothing to sell → nothing (as today) | `LoadError compact` (as today) | saved strip, tiles still open `/shop` (which says what it can't do offline) | strip scrolls. Orders: "n open orders" line |
| Across Luvallplay | its own skeleton inside the area (header shown) | no access → whole area hidden. Access, no listings → "Nothing listed near you yet" + Sell something | `LoadError compact` under the header | ~~saved listings, "Sell" disabled offline~~ **As built (Marketplace Task 7a, follow-ups):** nothing of the Marketplace is saved on the device, on purpose (other people's listings and names stay on the server; `lib/offline.ts` saves only what it names), so offline the card shows `LoadError compact` like any read that fails, and Sell opens a form whose photos and listing wait for a connection | 4 tiles + Browse (the person's own clubs' club listings are left to Browse: the club shop is just above) |
| Area headers | shown with skeletons | hidden with no blocks | n/a | n/a | 3+ clubs: 3 badges + "Your clubs" |

Accessibility: each area is a `<section>` landmark with its `h2`. Card titles stay `h2` inside the areas, as today (an h3 move would change the established `.card h2` style; keep it). "Show all" uses `aria-expanded` and `aria-controls`. The strips are `ul`s scrollable by keyboard (`tabindex=0` on the scroller with `aria-label`). Tiles are links of 44px or more.

## 6. i18n keys to add (`packages/i18n/src/app-en.ts` and `app-vi.ts`)
`home_your_club`, `home_your_clubs`, `home_across`, `home_cal_show_all` ("Show all ({n})"), `home_cal_show_less`, `home_see_all`, `home_join_line` ("Membership from {price} / 4 weeks"), `home_join_more` ("+{n} more clubs to join"), `home_shop_orders_one`, `home_shop_orders_many`, `home_shop_strip_label`, `home_listings_label`, `welcome_title_anon`, `nav_shop` (page title for `/shop`; or reuse `shop_title` in `titleKeyForPath`). Social and Market strings stay in their own namespaces (`social.ts`, `market.ts`) per their plans. Run humanizer over the English; have a Vietnamese speaker check the Vietnamese.

## 7. Patterns inventory (what exists; the builder's checklist)

**Inventory** (file counts across `screens/**` and `components/**`; CSS in `styles/app.css`):
- **Cards**: `.card` (40 files), mostly `section.card.stack` with `aria-labelledby` (30). Card title = `h2` in label style (small caps, `--label-tracking`, `app.css:73`). `.title` gives a display heading (`:82`). `.hero` (6) is the deep-brand card with an existing radial gradient (`:87`): **one per screen**. `.card-head` (5) puts a title with a trailing action/status. `.membership`/`.join`/`.next-tier` add a top or left accent border.
- **Section headings outside cards**: `h2.section-title` (`:1173`; Profile, Settings), `.month` for sub-heads in a list (`:711`), `h1` only in Greeting and page heads.
- **List rows**: `.rows > .row` + `.row-text` (settings, orders, `:613`); `.threads > .thread-link` (inbox, `:737`); `.days > .day` with `.day-tile` (calendar, `:713`); `.plans > .plan` (tiles).
- **Buttons**: `.button` (48px), `.button-small` (44px), `.button-primary`, `.button-accent`, `.button-quiet` (underlined text), `.button-on-primary`, `.button-danger`, `.icon-button`. In a `.hero`, buttons invert (`:98-100`). All targets are 44px or more.
- **Chips and tags**: `.chip-button` with `aria-pressed` (filter, sizes), `.segmented`, `.chips`, `.tag` (accent-soft pill), `.status status-*`, `.pill`/`.pill-active`, `.badge` (count), `.unread-dot`, `ClubTag`/`ClubBadge`/`ScopeTag`.
- **Empty / loading / error**: `.empty-state` + `.empty-icon` (NoClub), `.skeleton(-short|-tall)` shaped like the layout, `LoadError` (`compact` → `.notice.notice-error`), `.notice` / `.notice-error` / `Notice`, `role=status` for queued actions.
- **Spacing**: screen and grid gap 1rem; `.card.stack` 0.875rem; `.stack-tight` 0.25rem; `.actions` 0.5/0.75rem; card padding 1.125rem (1.375rem at a 36rem container). Profile sections 1.5rem.
- **Type**: `--text-xs .75`, `--text-sm .8125`, `--text-md .9375`, `--text-lg 1.0625`, `--title-sm 1.25`, `--title-md 1.5`, `--title-lg 1.875rem`. Display font for dates, prices and numbers (`.next-date`, `.plan-price`, `.stat-value`, `.day-number`); text font for everything else.
- **Radii/elevation**: `--radius-xs…xl`, `--shadow-1/2/active`, dark mode uses a hairline (`--card-border`).

**Checklist for the builder**
1. Colours only from semantic tokens and `system.css` derivations. No hex values, no new gradients (only the existing `.hero` keeps one), no new fonts. New CSS only for layout (`.home-area`, `.strip`, tile size), using tokens.
2. Icons only from `Icon.tsx`; no emoji anywhere (remove `"👋"`).
3. Every card: `section.card.stack` + `aria-labelledby` + `h2` label. A header action is `.button-quiet.button-small`, not a full-width button.
4. Rows reuse `DayRow`, `.thread-link` and `.row`. Club identity on rows is `ClubTag quiet`, and on blocks `ScopeTag`.
5. Club-scoped actions stay inside `ClubScopeProvider` (`me/Home.tsx` pattern), so a booking or "Can't make it" goes to the right club.
6. Each block owns its loading, empty, error and offline states as in §5. Skeletons match the new shapes.
7. Every string goes in `packages/i18n`, EN and VI. Copy is specific ("Court change on Friday", not "New activity!").
8. Check: phone 390×844 and tablet 1024×1366, light and dark, EN and VI, 200% text, 1 club and 3 clubs; then `ui-design-review` and `anti-slop`. The existing app journeys for Home, booking, absence and the shop must still pass, with shop buying moved to `/shop`.

## 8. Anti-"AI look" rules applied
- **Not identical cards in a column:** one hero, then list cards with header actions, then horizontal strips; the areas are separated by labelled spacing, not more boxes.
- **No new gradients:** the welcome hero (the second gradient) is removed. The Luvallplay area uses Luvallplay's own tokens through the existing `data-look-scope` mechanism, not a new palette.
- **No emoji icons, no generic "community hub" copy.** Area labels use the club's real name and logo, and the Luvallplay mark.
- **Empty states say what to do next and give one button.** An empty global area isn't shown at all.
- **Real content in screenshots** (seeded club names, play days, shop items, listings such as "Yonex Astrox 88D, 4U").

## 9. Review (after the build, 30 Nov 2026)

Built as above (Social plan Task 8b). Screenshots: `docs/design/home-makeover/before/` (the code before) and `after/` (this build), by `apps/app/tests/e2e/home-shots.mjs`: phone 390×844 and tablet 1024×1366, light and dark, English and Vietnamese, one club (Three Wolves) and two (plus the synthetic Harbour Smash, in its own maroon). Seeded: Mia's membership Fridays and the Wednesdays with casual spots over five weeks, three conversations, three products and a cash reservation, Social with three posts. Each image is the whole page in a window as tall as it (so the tab bar sits at the bottom). The review was done by hand against §3–§8 and the security index's anti-AI-look rules, the way `ui-design-review` and `anti-slop` would (neither skill is installed here).

**What changed, measured on the images:** phone, one club: 4,587px before, 1,753px after (about 7.3 screens of 630px down to 2.8). Phone, two clubs: 7,023px before, 2,042px after. Tablet, one club: 3,084px before; after, the whole page fits the 1,366px screen. Tablet, two clubs: 4,396px before, one screen after. Vietnamese adds 30–40px on a phone.

| # | Finding | Weight | Done |
|---|---|---|---|
| 1 | The shop strip opened scrolled to its end with two clubs: the second club's tiles arrived first, and when the first club's were put in front, scroll snapping (and scroll anchoring) kept the strip on the tile it was on | important | the strip waits (its skeleton) until every club shown has answered, then appears whole; `overflow-anchor: none` as well |
| 2 | Header actions looked different: "Show all (n)" (a button) underlined, "Open inbox", "Open feed" and "See all" (links) not | important | links in a card header underlined like the button |
| 3 | The Club feed's lines were cut after three or four words on a phone ("Cora C.: Footwork drill from…") | important | two lines before the cut (`social.css`, Home's card only) |
| 4 | Full-page captures put the fixed tab bar across the middle of the page and hid a calendar row | important (for review) | the script makes the window as tall as the page; both sets re-shot |
| 4b | At 200% text on a 320px phone the status card's "Included in your membership" tag (kept on one line) pushed the page sideways (APP11, and APP-DUO-SIDE's centring) | important | the tag may wrap |
| 5 | The status card on a tablet with nothing beside the day leaves its right half empty | minor | left: the hero keeps one shape at every state, and the right half fills with an alert or a join line when there is one |
| 6 | On a phone a calendar row's time ("6:30 pm – 8:30 pm") wraps beside the Book button, so each row is about 100–120px | minor | left: `DayRow` is unchanged by design (booking, absences, the offline queue); three rows still fit with the status card in about 1.4 screens |
| 7 | The club area's header is two lines on a phone with a long club name ("THREE WOLVES BADMINTON CLUB · YOUR CLUB") | minor | left: it wraps cleanly, the mark stays beside it; a short name ("Harbour Smash") is one line |
| 8 | Tablet, two clubs: the left column (5 days and the strip) ends about 240px below the right | minor | left: about even, as §3.3 expected |
| 9 | A strip tile's quiet club tag is cut ("Three Wolv…") with two clubs | minor | left: the badge's colour and initials still tell the clubs apart; the full name is on /shop |

**Checked and fine:** one hero per screen (the welcome is a notice, the second gradient is gone, no emoji); no new colours, fonts or gradients (only layout CSS on existing tokens); `rally-coral` only in the mark's heart; dark mode: the quiet tags, the hero's notices and the lime Join button keep their contrast (the journeys' axe runs pass); Vietnamese wraps without overflow ("Còn 12 chỗ", "Xem tất cả (13)", "Thành viên từ $40 / 4 tuần · Thứ Ba"); every target is 44px or more (the header actions are `.button-small`, tiles and rows at least 2.75rem); the copy is the club's (real names, dates, prices), with no "community hub" words. With two clubs and one chosen, the club area wears that club's colours over Luvallplay's page (checked by APP67).

**Not in the images:** "Across Luvallplay" never shows (nobody has the Marketplace yet; `HomeArea` renders nothing without a block, as §3.5 asks; `MarketPreview` goes in `Home.tsx` and `me/Home.tsx` where the comment says); the loading skeleton and the empty states (no days; no messages: one line and "Write to the club") are not in the images and were not looked at separately; the journeys cover a newcomer's status card and welcome (APP18) and Home failing to load (APP21).

## 10. The club feed first, and the Play calendar's two views (owner's requests, 2 Dec 2026)
- **Club feed:** no shortcut any more ("a block, not a button and a block"); its card leads the club area, right under the status card (on a tablet, the wide left column). Each post is a short entry: who and when, what (two lines), kudos and comments, a photo's thumbnail; "Open feed" and a "Write a post" entry (the feed with its composer focused). Its place is kept while its code and posts arrive. Without Social nothing of it shows and its code isn't fetched (APP66, APP67).
- **Play calendar:** Week (the default; first called Month, renamed since it shows a week) or List, the choice kept on the device (`calView`; a stored "month" still reads as the week). Week is a strip of continuous days a week to a page (scroll-snap), as iOS Calendar's: the month's name follows the scroll, today is the filled circle, the chosen day a ring, a dot per session in its club's colour (filled: going; hollow: a play day they aren't in), Today, a chevron each side of the strip (a week back or on, always shown, greyed at an end, and a sign it can be swiped), arrows from the keyboard, each day a button with its whole label ("Friday, 4 December, 1 session, Included"); the chosen day's sessions are listed under it. List is the next five. A row (date tile, time, place, where they stand, the club with several) opens the day's page (`/day/<date>?club=`); its ⋮ opens a sheet (from the bottom on a phone) with only the day's actions: Book, Can't make it or its undo, Directions, Add to calendar. "Show all (n)" opens `/calendar`, every play day by month. The status card's day is in the calendar too (a calendar that leaves out your next session reads as wrong).
- **Budget:** the sheet, the day's page and the full calendar are lazy; booking (Stripe's form) moved out of Home's chunk into the sheet. The calendar's styles (`styles/calendar.css`) load with its code, not with every screen's stylesheet.
