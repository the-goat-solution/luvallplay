# N1 wider boards: UX notes

What was built, what the walk found, and what is left. Screens are in `screens/n1/` (375 px, light and dark).

## What a person sees

- **Compete, ranked by skill rating:** under the filters row, one control. A person on wider boards sees Club, plus City,
  Country and World only where they have people (the server says which: at least two people, and a wider scope only
  when it adds someone over the narrower one). A person who is not on gets one quiet button, "Wider boards", and a line
  saying only players who turned them on are listed, never juniors.
- **The consent sheet:** what others will see (name, rating, games; not email, club or account), the 18-or-over
  checkbox, "Turn on". Not ticking says why, in an alert, instead of leaving the button dead.
- **A wider board:** the same list as the club's: ranked, then "Still settling" with the reliability word, your row
  marked, "Jump to me", your row pinned when it has scrolled away. Other people's rows are plain (no profile to open);
  yours opens your rating. The foot says you are on wider boards and has "Turn off wider boards" (no question: it takes
  effect at once).
- **Settings, Privacy:** the same switch, with the same sheet to turn on.
- The applied-filters line names the board ("Skill rating · Doubles · Badminton · City · Auckland").
- Where City comes from: the club in the request's directory city (`tenants.theme.directory.city`, only for a club listed
  in the directory); Country from `tenants.country`. A person's place is the club they play for. Private clubs place
  nobody. A club with no listed city has no City board.

## Decisions

- **Two-way:** you see wider boards by being on them. It gives one place to confirm 18+ and keeps "your row is always
  there" true. Alternative if the owner wants to browse without being on: allow viewing with an adult confirmation held
  elsewhere (social profile); a small change in `rating_global_rows`.
- **The scope is not in the address.** `board-search.ts` is in the first screen and the budget has about 16 bytes of
  headroom, so the scope is held on the screen. A shared link opens the club board (right for a privacy feature).
- **No new route** in the shared client: the opt-in rides on `account.privacy` (optional `globalBoards`,
  `adultConfirmed`), the state on `ratings.board` (`global`) and `account.profile` (`globalBoards`).

## Walk (production build, real route code on a seeded database, 375 px)

Seeded: opted-in and not-opted-in players, a junior and its guardian, a person the viewer blocked, a suspended person,
clubs in Wellington and Sydney. Checked: World lists the 8 expected people and none of the not-opted-in, blocked,
suspended or junior; the viewer's row is marked; Nina (2 games) is under "Still settling" with "Low"; the foot note and
off switch appear; the consent sheet refuses without the tick, then turns on and the scope control appears; Settings
shows the switch; no horizontal scroll; light and dark read well; no console errors from the new code.

Findings and fixes: the control first sat behind the sticky header after a scroll (no change needed: it scrolls with the
page); the error notice in the sheet is quiet but legible (left as the shared notice style). Not changed: on the club
board the pinned own row covers the first rows until scrolled (existing behaviour of the points board too).

## Not done / for the owner

- Screen-reader pass with a real device; keyboard path was checked by structure (group of buttons with `aria-pressed`,
  dialog with a labelled form), not by hand.
- Filters sheet period and age-band filters from the build sheet are not part of this item (age bands need birth data
  accounts do not have).
