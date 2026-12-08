# Loading states: page skeletons

Status: built, 2 Dec 2026 (lane U). Scope: `apps/app`, every page in the shell. Code: `components/Skeleton.tsx`,
`lib/skeleton-pages.ts`, `lib/skeleton-timing.ts`, `components/LazySkeleton.tsx`, `styles/skeleton.css`, `.skeleton` in
`styles/app.css`. Tests: `tests/skeleton.test.ts`, journeys APP81–APP83 in `tests/e2e/app.mjs`.

## What

While a page's data (or its code) is on the way, the page shows **its own layout in placeholder blocks**: the same
sections in the same order, the same heights and card shapes, the page's own spacing. When the data comes, the real
page takes the skeleton's place and nothing moves. This is the pattern Facebook's feed made the reference (2015–),
and LinkedIn's and YouTube's home feeds use: grey shapes where text, pictures and cards will be, real chrome around
them (the top bar and tab bar never become placeholders).

- A **page skeleton** (`PageSkeleton`) replaces a whole page whose content all depends on data: Home, Player, Arena,
  Membership; and every page while its code loads (the router's pending screen).
- **Bones** stand in for part of a page that is already there: the board under the Leaderboard's real periods, the
  trial and modes under Vision's real hero, Shop's products under its real title, the calendar's months, a day,
  Family's children, the list of conversations inside its card, a conversation, Settings' account cards (picture,
  details; privacy, your data) and a club's membership card on My profile.
- Never a spinner for a page; never a grey slab of a made-up height (the old `.skeleton-tall`); never "Loading…" text
  where content will be.

Research (December 2026): NN/g ("Skeleton Screens 101"; response-time limits 0.1 s / 1 s / 10 s): a skeleton for
a page that loads in under about 10 s, a progress bar beyond; a skeleton must be a *content* placeholder, not a
*frame* (a frame that only shows the page's outline tells nothing). Apple HIG (Loading, Progress indicators): the best
loading finishes before people notice; show content as soon as you can; keep the indicator in a consistent place.
Material 3: loading indicators for short waits, determinate progress when it can be measured; placeholders should
match the content's type, layout and size (also SAP Fiori, Workday Canvas, eBay Playbook). Accessibility: Adrian
Roselli, "More Accessible Skeletons" (2020), Fluent 2, Semrush Intergalactic: `aria-busy` alone is unreliable, so the
blocks are `aria-hidden` and one polite status says it is loading. (nngroup.com and m3.material.io could not be
fetched from the build environment; their guidance was read through search results and other design systems.)

## When (timing)

`lib/skeleton-timing.ts`, the same rule everywhere:

| | |
|---|---|
| **Delay: 300 ms** | A load quicker than this shows nothing: the content simply appears. Under ~300 ms a placeholder is a flash that reads as a glitch. The skeleton is mounted at once, invisible (`data-wait`: `visibility: hidden`), so its room is kept. |
| **Minimum: 500 ms** | A skeleton that did show stays at least 500 ms from when it became visible, then the content replaces it (a load that ends at 320 ms shows content at 800 ms, never a 20 ms skeleton). A long load shows content the moment it arrives. |
| **Chains** | Some pages hand from one skeleton to the next (the router's while the code comes, then the page's; the Marketplace's page, its gate, the listing; the club feed's gate, then the post). They share one clock (`clock` in `lib/skeleton-timing.ts`): one replacing an unseen one within 100 ms carries on its wait (300 ms in all, not 300 each); one replacing a visible one shows at once and carries on its minimum; content drawn right after a skeleton doesn't slide in (`data-still`). |
| **First load only** | `loading` is "no data yet", never `isFetching`: a page with data (the device's saved copy, `lib/offline.ts`, or an earlier visit) shows it while it refreshes. Leaderboard keeps the previous board while another period loads (`placeholderData`). |
| **Code** | The router waits 300 ms (`defaultPendingMs`) with the page you came from still up, then shows the new page's skeleton for at least 500 ms (the router's own `pendingMinMs`, whose default is our minimum). When the page's code arrives and its data is still loading, its own skeleton takes over with no gap. A page without a skeleton (the Vision tracker, a camera stage) keeps the page before up however long its code takes (`pendingMs: Infinity` on its route). The skeletons' own chunk is fetched as the app starts (`router.tsx`), and the router's and Home's reference to it (`LazySkeleton.tsx`) never suspends: until it is there, nothing (never the shell's mark over the page). |
| **Failure** | An error ends the wait: the page says so (`LoadError`, "Try again"), never a skeleton for ever. |

## Motion

- `.skeleton`: a shade of the ink on the card (`color-mix(in oklab, var(--ink) 9%, var(--surface-raised))`, light and
  dark from the same tokens) with a light sweeping across it (1.6 s, linear): a gradient in `::after` moved by
  `translate`, which the compositor runs without repainting the block. A shimmer reads as "working"; a pulse reads as
  "waiting"; both are fine, the sweep is the more common in feeds.
- The Arena's, the Leaderboard's and Vision's skeletons stand on their floodlit stage, as the pages do.
- The skeleton fades in (0.2 s) when its delay is over.
- Content that replaces a skeleton the person saw does not slide in (Home's arrival slide is off: `data-still`); a
  page you go back to is where you left it and doesn't slide either (`data-return`, see below).
- `prefers-reduced-motion: reduce`: no sweep (the light waits off the block), no fade: still blocks.

## Accessibility

- The skeleton's root has the page's `data-screen` and `data-state="loading"`; its blocks are in one wrapper that is
  `aria-hidden`, `aria-busy` and (while waiting) `visibility: hidden`, not focusable, no text.
- One `role="status"` (polite) per page skeleton, outside that wrapper, mounted empty from the start and filled once,
  when the skeleton shows: "Loading…" / "Đang tải…" (`loading` in the app's words). Not at all for a quick load, and
  not again when a skeleton takes over from one already said. Parts (Bones) say nothing: the page is there.

## Going back to Home (the jump)

Measured on a 393×852 window, CPU slowed 4×, slow 4G, Home scrolled 900 px, Messages and back: the router restored the
scroll exactly, but Home's blocks replayed their arrival slide (each 14 px up, nested in the area's own 14 px: the
calendar card's first frame 26 px low, settling over 0.45 s), and the first frame was drawn in the fallback font
because the club's fonts had been thrown away on Messages (Luvallplay's look) and made again (2 px taller once they
swapped in). Now: the shell marks a return (`data-return`, the history index went down) and the slide is off; the
club's `FontFace`s are kept and re-added already loaded (one that failed is made afresh); the look is applied before
paint (`useLayoutEffect`). A forward move, or a replace after a Back, is an arrival again. Every frame after Back has
Home's blocks where they were left (APP83).

### The move back (still, but not abrupt)

With the slide off, Back had no motion at all: the page you left vanished and Home was simply there. Going into a page
of its own and back out are now one move and its reverse (`lib/page-move.ts`, styles/app.css "Into a page of its own"):

- Forward (into Messages, My profile, the shop, a day, the club feed…): the new page comes in 1.5 rem from the trailing
  side, fading up, over the page you leave, which steps 0.75 rem back. Back: the page slides 1.5 rem off to the trailing
  side, fading out, and Home comes forward from 0.75 rem behind. 0.26 s, `--ease-out`.
- Where the browser has view transitions (Chromium and Android's WebView; Safari and iOS's web view from 18), the router's
  load runs inside `document.startViewTransition`, so the page you leave is a picture taken before anything of the new
  one is drawn, and only pictures move: Home is laid out once, at its restored scroll, before its first frame. The top
  bar and the tab bar are pictures of their own (`view-transition-name`) and cross-fade where they stand. Every way back
  goes through the router's load (the top bar's Back, the Duo's system Back, Android's back button, the browser's), so
  all move alike; a back the browser has already animated (Safari's edge swipe, `hasUAVisualTransition`) doesn't move
  twice. A page whose code or data takes over 300 ms skips the move (no frozen screen) and shows its skeleton. A tap
  while it moves goes through to the page it moves to (`::view-transition { pointer-events: none }`).
- Without view transitions (iOS 15 to 17, and a low-end Android phone: 2 GB or less, or 4 cores or fewer): the shell's
  CSS move (`data-enter`): only the page that comes moves (`in`: from the trailing side; `out`: from just behind).
  Horizontal only, so Home's blocks keep their place. It runs only for a move (`lastMove()`): not for a tab tapped from
  a page of its own (on the rail and the sidebar), nor after the browser's own swipe back.
- On a Duo the system's bars step aside or come back as you go; in a view transition the page you leave stays on screen
  until they report their new room (at most 0.35 s, `holdMove`), so the new page is pictured once, at its final width.
  The system's Back closes a sheet or dialog first, as Escape and Android's back button do.
- `prefers-reduced-motion: reduce`: nothing moves (no view transition, no names for one, no CSS move).
- After the top bar's Back, the focus goes to the page's content (`<main>`), as after any other link.

APP83 records every frame forward and back with view transitions, without them, and with reduced motion: the move runs
(nothing at all with reduced motion), and Home's scroll and its blocks' layout are the same on every frame; APP83b checks that a
frame mid-move differs from where it ends; APP-DUO-BACK does it with the Duo's system Back.

## Adding a page

1. Measure the loaded page on a 393 px wide phone: its blocks' heights in order (the top-level children of
   `.screen`, and of `.me-grid`'s columns).
2. Add an entry to `PAGES` in `lib/skeleton-pages.ts`:
   `page(/^\/thing$/, "data-screen", "classes", head, body)`. `head` is what the page draws itself while its data
   loads (a real heading, a hero); `body` is what waits on data; `wide(…)` adds other sizes from 600 px (and under
   360 px), `onStage(…)` puts it on the stage. Words: `T` heading, `t` focus page's heading
   (`h1.page-title`), `H` section heading, `P2` two lines, `C200` a 200 px card, `R3`/`r3` rows, `B120` a block,
   `O80` a circle, `K3` pills, `G6` tiles, `S4` stat tiles, `X200` a stage hero, `{cls … }` a box with the page's
   own classes (its spacing), `[ … | … ]` two columns. Use the page's own wrapper classes so the gaps are its gaps.
3. In the page: `const phase = useSkeleton(!data && !query.isError)`; while `!data || phase === 1` render
   `<PageSkeleton name="thing" />` (whole page) or `<Bones page="thing" />` (the body under a real head); an error
   still renders `LoadError`.
4. Check it with the page held back (the e2e journeys hold the API with `context.route`): the blocks' tops match the
   loaded page's within a few pixels at 320 and 393, iPad and Duo; light and dark.

Kept on the first screen: the timing (`lib/skeleton-timing.ts`) and the reference that waits for the chunk
(`LazySkeleton.tsx`), about 0.6 KB; the skeletons and their styles are their own chunk (`Skeleton-*.js`, ~2.7 KB
gzipped, with the stage's; `.css` ~0.6 KB), fetched as the app starts.
