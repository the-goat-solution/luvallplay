# N1 wider rating boards: security notes

A club's skill-rating board lists that club's members. N1 adds City, Country and World boards that cross clubs. That is
the first place where a person is shown to people outside their clubs by something other than a post, so this note
covers what the code does about each risk, and why.

Code: `packages/core/src/rating/scopes.ts` (who is on which board, which scopes are offered, pure),
`apps/web/lib/ratings/global.ts` (opt-in, the read, the viewer's place), migration
`packages/db/migrations/0068_rating_global_boards.sql` (table and the one cross-club function),
`apps/web/lib/app-ratings.ts` (the endpoint, its extra limit), `apps/web/app/api/v1/app/account/privacy/route.ts` (the
switch). Tests: `apps/web/tests/rating-scopes.test.ts`, `apps/web/tests/rating-global.test.ts` (real Postgres).

## Who is on a wider board

One rule set, in one place, the database function `rating_global_rows(viewer, sport, discipline, country)`. A person
comes out only when all of these hold:

- they opted in: a row in `rating_global_profiles` (default: no row). The row is the whole switch; turning it off
  DELETES it, so they are off every board at the very next read, and nothing is kept (a new handle is drawn if they
  come back, so the old one cannot be followed);
- they confirmed they are 18 or over when they turned it on (`adult_confirmed_at NOT NULL`: a row cannot exist without
  it, and the endpoint refuses `adultConfirmed` other than `true`);
- the account is live (`deleted_at IS NULL`), has no standing suspension from Social or everything (by account id), is
  visible on leaderboards (`players.leaderboard_visible` and `club_members.leaderboard_visible`), and has a counted game
  in the sport and discipline asked for;
- they have an ACTIVE membership of an active club that has the `ratings` module on and is not private
  (`tenants.privacy <> 'private'`). That club is their place;
- nobody blocked by, or blocking, the viewer (`player_blocks` of any club, and `user_blocks`), either direction.

The pure layer re-checks the rest (settled or provisional, active within 180 days, never a junior: `leaderboard()` in
`boards.ts`).

## Junior exposure

A junior has no account: `junior_profiles` has no sign-in and `ratings.player_id` is a foreign key to `players`, so a
junior cannot have a rating or an opt-in. The only gate for everyone else is the 18-or-over confirmation, held in the
row itself, the same kind of confirmation Social and the Marketplace keep. The platform holds no birth date for accounts,
so it cannot be checked beyond that; that is the residual risk (a person lying). A moderator can delete the row. The
function reads only rows of `rating_global_profiles`, so there is no path around it, and the test shows a guardian's
account (with a junior profile) is absent until they opt in themselves.

## Privacy leaks: what a row says

A wider board row is `{ rank, playerId: 0, handle, name, rating, rd, games, reliability, you }`.

- **Name:** the display name the club board already shows (display name, else first name and the initial of the last).
- **Handle:** 12 random letters and digits, drawn per opt-in, the person's name on this surface instead of an account
  id. `playerId` is always 0 here, so no id can be counted through. It is not a profile link: another person's row has
  no profile to open.
- **Never:** email, account id, club id or slug, which club a person plays at, anything club-private. The function does
  not return a club column; it returns the club's city and country only to place a row, and the app code drops them
  (`WideEntry` has no place). A person with two clubs gives two rows, merged by handle.
- **The viewer's own place** (`global.place`: their club's city and country) is the club's public directory data, shown
  to a member of that club.
- A private club never places a member on a city or country board; a club not listed in the directory has no city, so
  City never uses it.
- Export (`player-export.ts`) lists the person's own handle and the date; account deletion and merge remove the row.

## Enumeration

- Wider boards are two-way: the function returns nothing to a viewer who has not opted in, so you cannot browse them
  without being on them (and be an 18+ confirmed person).
- A board is capped: 200 ranked and 100 provisional rows, plus the viewer's own row. No pagination, no filter by
  name, no lookup by handle or by id: nothing to iterate.
- What a determined opted-in adult can do is read the whole capped board, by design; handles rotate on opt-out/in.
- `ratings.board` with `scope` is limited to 30 a minute per person across servers (`rateLimit`, fail closed), on top of
  the endpoint's 120 a minute. Asking is counted before the read, so a person who is not on cannot probe for free.

## Tenant leaks and row-level security

`club_members`, `player_blocks` and `tenant_modules` are club tables under row-level security; a cross-club read cannot
come from the app's role. Like 0023's `social_clubs_of` and 0055's functions, the one place it is done is a narrow
`SECURITY DEFINER` function with a fixed `search_path`, callable by the app's role only (`REVOKE ALL ... FROM PUBLIC`).
The migration refuses to run as a role without `BYPASSRLS`. It takes the viewer's id as an argument and checks the
viewer opted in itself; the app passes the session's player, never a request value. `rating_global_profiles` is a
platform table (no `tenant_id`), listed in `PLATFORM_TABLES`; UPDATE is revoked from the app role. Nothing is applied to
production here.

## Caching

Nothing is cached, in memory or shared. The answer depends on the viewer (blocks, own row, opted in), and the wrapper
sends `Cache-Control: no-store` (a test asserts it). React Query keys carry the person, the club, the sport, the format
and the scope; turning the switch on or off invalidates every `ratings` and `profile` query, and a 403 `not_opted_in`
puts the screen back on the club board. An opt-out is a DELETE the next request sees, so no stale layer can keep a
person listed.

## Other things considered

- **Suspension by email or phone** is matched by the app, not SQL (blind indexes need the key). The function matches by
  account id only; a re-registered suspended person has no opt-in row until they make one. Accepted: ratings are not
  Social, and the opt-in is a fresh act.
- **Request values:** `scope` is an enum; sport and discipline are validated by the existing schema; the club is the one
  the wrapper resolved. Country and city come from the club row, never from the request.
- **Notifications:** none. The switch changes only the person's own visibility; nobody is mentioned, replied to, invited
  or asked anything.
- **Limit of the cap:** the function itself stops at 20,000 rows. At that size a materialised board should replace it.
