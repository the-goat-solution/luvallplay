# Pairs ladder: the rules and why (build sheet 2.8)

Status: decided 5 Dec 2026, delegated by the owner ("use research, make sure it is sensible;
we will improve later"). The numbers live in one place, `LADDER_RULES` in
`packages/core/src/ladder/rules.ts`; changing one is a one-line change (plus the tests that
pin it). Notifications: `docs/NOTIFICATIONS.md`, "Pairs ladder".

## Who it is for

Small recreational New Zealand clubs: mostly social players of mixed ability, doubles, one or
two club nights a week. There is no chat in the platform, so people arrange a game in person
at club night (or however they already talk). The ladder shows only where the club has the
`polls` module on. The rules have to be short enough to read once, hard to game, and
forgiving of a holiday or a busy week.

## What real club ladders do (research summary)

From published rules of squash, tennis, badminton and pickleball club ladders (UK ClubSpark
clubs, NZ and Australian clubs, US club and college ladders, Tennis Australia's guidance, and
ladder-app guides such as Skedge and pickleball.com). There is no single standard; clubs set
their own. The common patterns:

- **Challenge reach:** most often 3 places above; 2, 4 and 6 also appear. New players usually
  start at the bottom (sometimes with one "jump" challenge, or placed by grade).
- **Answer window:** from 12-48 hours (keen, app-driven ladders) to 3-10 days (club ladders,
  often "always includes a weekend").
- **Play-by window:** about 7-14 days after contact; some clubs give 5, some 21.
- **No answer / refusal:** nearly always a loss for the challenged player: "you cannot refuse a
  challenge", "no response after 3 days and the challenger moves up". Some clubs let the
  challenger withdraw instead, or allow one decline when the proposed time really does not suit.
- **Ducking and inactivity:** dropping 1-2 places after 2-8 weeks without a match, or to the
  bottom after two forfeits; some ladders give a grace month for an injury.
- **Rematches and farming:** a wait of about 14 days before the same two meet again, or "play
  two other players first".
- **Result on a win:** the challenger takes the loser's place (or swaps); a defender's win moves
  nobody. Rating-based (Elo) ladders exist (UTR, CourtReserve) but club ladders are
  position-based.

The research ran on search results only: the fetcher could not reach the club sites
(`www.tennis.com.au`, `clubspark.kiwi`, `pickleball.nicerweb.com` are outside the session's
network), so the specific numbers above come from the search engine's summaries of those pages.

## The rules

| Rule | Value | Why | Alternatives considered | Revisit with data |
|---|---|---|---|---|
| Challenge reach (`maxReach`) | 3 places above | The commonest club rule. Far enough to climb in a season, near enough that games stay roughly even in a mixed-ability club. | 2 (slow on a 20-pair ladder), 4-6 (lopsided games, the top gets swamped). | If the median challenge is always 1 place, or the top 3 never change, try 4. |
| Answer window (`respondDays`) | 7 days | A week always holds a club night, where people meet in person (there is no chat). The push for "challenge" is off until a person turns it on, so many will only see it in their Inbox. | 48 hours (fine for app-first ladders, too short when the notice may sit unread until club night); 3 days. | Time to answer: if most answer within 2 days, shorten to 5. |
| Silence (lapse) | The challenger takes the place without playing: a swap, no ladder points, not a win or a loss | The near-universal club rule. Without it a pair at the top could sit still forever. The challenge notice says so up front. | Nothing moves (rewards ignoring); a loss on the record (unfair to a pair on holiday). | Lapse rate; complaints from pairs who were away. Whether the reminder (next row) cuts the lapse rate. |
| One climb without playing per 30 days (`forfeitCooldownDays`) | A pair climbs without playing (a lapse or a decline that gives the place) at most once in 30 days; otherwise the challenge just ends | Stops a pair climbing the ladder on absent or friendly pairs (two friends could otherwise trade places on purpose). Was "a forfeit win at most once in 30 days"; now also covers the decline below. | No limit (farming); count per defender instead (does not stop one pair farming many). | How often the cap blocks a climb. |
| Declining (`freeDeclines`, `declineWindowDays`) | 1 free decline per 30 days. A further decline in that time gives the challenger the place (a swap, no ladder points, not a win or a loss; subject to the 30-day climb cap above) | Real clubs mostly say "you cannot refuse". Social players do get injured and go on holiday, so one decline a month is free; after that, refusing to play is the same as not answering. The app shows the warning, and the decline button says "Decline and give up our place", before they decide; the challenge notice says it too. | Every decline is a forfeit (harsh for social players); declines are always free (a top pair can decline everything and never move: the hole in the first version); drop a place after N declines (another rule to learn). | Decline rate; whether pairs at the top decline more than others. |
| Decline block (`declineCooldownDays`) | The same challenger cannot challenge the same pair for 7 days after a decline | Stops a pair asking the same pair again and again; they can challenge someone else at once. | 14 days. | Kept as is. |
| Reminder (`remindDays`) | Once, when 2 days or fewer are left: the challenged pair is told "about 2 days left to answer" and that the challenger takes its place if nobody answers; once a challenge is accepted, all four are told "about 2 days left to play" | Silence costs the place, so a second nudge is fairer than a lapse that nobody saw coming. One, not a drip: a place is at stake, not a deadline to nag about. It says plainly what is at stake. No chat: a notice and a push, nothing to reply to. | Two or three reminders (nagging); a reminder 1 day before (too late to arrange four people); none (the old behaviour). | Lapse and expiry rates before and after; whether answers arrive after the reminder. |
| Play-by window (`playDays`) | 14 days after the yes | Four people have to meet: two club nights. Not played in time: the challenge ends, nobody moves. | 7 days (too tight for four people), 21 days (pairs stay "busy" too long, the ladder stalls). | Expiry rate: above about 20%, try 21 days. |
| No instant rematch (`rematchCooldownDays`) | Two pairs that played a challenge wait 7 days before either challenges the other | After a swap the loser could challenge straight back, again and again; the bonus could be farmed by two pairs taking turns. Clubs use 14 days or "play two others first". 7 days suits weekly club nights and keeps it light. | 14 days; "play another pair first" (harder to explain and to show). | Repeat pairings; if two pairs still ping-pong, try 14. |
| Winner bonus (`winBonus`) | 10 ladder points for a played win as the challenger; 0 for a defender's win, a forfeit or a given-up place | Ladder points reward taking on a challenge and winning it. They are only a tally on the ladder (wins, losses, points); they never order the ladder, are never Wolf Points and never touch a rating. The points start again at zero each season ("The season", below); places are kept. | Points for defenders too (rewards sitting still); points for forfeits (rewards farming). | Whether anyone looks at points. |
| Rating | A challenge game is an ordinary game: its validated result moves ratings like any other. Forfeits, declines and given-up places move no rating (no game, no result) | Ratings measure skill; only a played, confirmed game says anything about skill. The test `ladder-api.test.ts` checks no rating code reads the ladder tables. | Seed the ladder by rating, or block challenges between very different ratings. | See "Fairness" below. |
| Inactivity | No separate drop | The challenge rules already deal with it: a pair that never plays loses its place to the first pair that challenges it and gets no answer. A timed drop would punish holidays; the holiday pause ("The holiday pause", below) now covers a pair that is away. | Drop 2 places after 30 days without a game; drop to the bottom after two forfeits. | If the top pairs go stale (nobody challenges them either), add a monthly drop. |
| New pairs | Start at the bottom | The usual rule; simple; climbing is the fun part. | Seed by the two players' ratings (ratings are new and often low-reliability; doubles ratings of a new pair are not a pair's strength). | If strong new pairs take weeks to reach their level, consider seeding by rating once ratings are reliable. |
| Pairs per club (`maxPairs`) | 200 | The database checks positions 1-200; far more than a club needs. | | |
| Pair name (`nameMax`) | Optional, up to 40 characters | Fits one line on a phone; the database checks the same. | | |
| Holiday pause (`pauseMaxDays`, `pausesPerYear`, `pauseWindowDays`, `pauseGraceDays`) | A pair may pause for up to 21 days, at most twice in any 12 months; after a pause ends nobody may challenge the pair for 3 days | The one thing a recreational club ladder must forgive is a holiday or an injury: without it the pair's place falls to the first pair that challenges while it is away. Capped so a pair cannot park a top place all year; the 3 days let the pair see the notices that piled up. | No cap on length (parks a place); a fixed calendar quarter (a pair's holiday rarely fits it); counting per pair instead of per two players (a new pair of the same two would start with a clean count). | How often pauses are used, how long they last, whether the limit blocks anyone, whether the top pairs pause more than others. |
| One live pair per person | Yes | One ladder, one place per person; otherwise one strong player could hold several places. | A person in several pairs (fairer for clubs with fixed and mixed partners, but confusing). | If clubs ask for mixed and level doubles ladders, add more than one ladder per club. |

## Fairness when pairs are far apart

Reach 3 keeps most games between pairs that are near each other. In a mixed-ability club the
ladder sorts itself: a strong pair climbs 3 places a week, and a weaker pair that challenges
too high loses the game and stays put (no points lost, no place lost). Ratings carry the real
skill measure: beating a stronger pair moves a rating more (the rating rules, item 2.1). We
did not add a rating gap limit: it would stop the climbing that is the point of the ladder,
and ratings are new. Revisit if results show many one-sided challenge games.

## Words

- **English: "ladder".** The feature is called "Pairs ladder". The build sheet's glossary had
  proposed "ladder" → "ranking"; we keep "ladder" because it is the word racquet clubs use
  (squash, tennis and badminton ladders), and the picture explains the rule: you climb by
  challenging the pairs just above you. "Ranking" would be a third word next to
  "leaderboard" (the list of players) and "rank" (Arena tiers), and "rating" is skill. The Arena
  module (Three Wolves only) also says "the ladder" for its rank tiers; that screen is the
  Arena's own theming and is left alone. A club with both shows "Pairs ladder" as the card's
  title, so the two do not read as one.
- **Vietnamese: "bảng thách đấu"** ("the challenge board"; "Bảng thách đấu cặp đôi" as the
  name). The first draft said "bảng xếp hạng", which is the leaderboard everywhere else in the
  app. Ladder points are "điểm thách đấu". A test keeps "bảng xếp hạng" out of the ladder's
  Vietnamese. Needs a native review.
- **Chinese: 天梯** ("双人天梯" for the name, 天梯积分 for the points), settled in the Dec 2026 Chinese review (`docs/i18n/zh-glossary.md`). The app card has Chinese words (`zh-ns-e.ts`); the admin ladder page still shows English or Vietnamese because it reads the Latin-script `lang`, not the account language.

## Not done (needs an owner decision)

- **Club-level settings** for these numbers (the `polls` module's `settings`), once a club asks.
- **Running the season end by itself** on the suggested date. It is deliberately admin-only today.
- **Resetting wins and losses** each season (today only the points reset; see "The season").

## The reminder: how it works

The nightly job (`/api/cron/ladder`, once a day) sweeps each club. After the lapses and
expiries, it claims every open challenge that is inside its last `LADDER_RULES.remindDays`
(2) days with one UPDATE per kind: `reminded_at` for a pending challenge (the defender pair
is told), `play_reminded_at` for an accepted one (all four are told). The UPDATE sets the
column only where it is still empty and the challenge is still open and still ahead of its
deadline, and only the rows it returns are announced. A retried, repeated or parallel run
finds nothing left to claim, so each challenge gets at most one reminder of each kind.
Claim first, then send: if the send fails, nobody is reminded twice; a rare missed
reminder is accepted over a repeated one.

- The job runs once a day, so the reminder reaches people with between 1 and 2 days left
  (the text says "about 2 days"). The first run after a challenge enters the window sends it.
- A challenge whose whole window was 2 days or less is never reminded (the deadline was
  told when it began). With `respondDays` at 7 this does not happen; it guards a changed rule.
- Answered, taken back, lapsed or expired challenges are not reminded (their status is not
  open); a claim for one that was answered a moment ago says nothing when the notice is built.
- Who is told: the answer reminder goes to the defender pair, apart from anyone who left the
  club, is suspended, or blocked (or was blocked by) the challenger; the play reminder to the
  four players by the system rule. A `challenge` notice, so the person's push choice for that
  kind decides the push; the Inbox gets it always (unless turned off).
- Migration 0066 adds the two columns. Challenges already inside their last 2 days when it
  runs are marked as reminded, so deploying sends no burst; those still more than 2 days
  from the deadline are reminded on time. The cost: a pair with a deadline inside 2 days at
  deploy time gets no reminder, only the lapse or expiry notice as before.
- The words (English only, like every ladder notice): `docs/plans/build-sheet/ladder-reminder-ux-notes.md`.

## The holiday pause: how it works

Owner-approved rules (6 Dec 2026). Migration 0067 adds `ladder_pairs.paused_until` and
`protected_until` and the history table `ladder_pauses`. The numbers are in `LADDER_RULES`;
the pure checks (`pauseProblem`, `pauseBlocksChallenge`, `isPaused`, `inPauseGrace`,
`pauseEnd`, `graceEnd`) are in `packages/core/src/ladder/rules.ts`, the writes in
`apps/web/lib/ladder/store.ts` (`startPause`, `endPause`, and the sweep).

- **Starting.** Either player of an active pair picks a number of days, 1 to 21, on the ladder
  card ("Take a holiday pause"). The pause ends at that moment, `now + days`; the screen shows
  the return day in the club's time zone. At most 2 pauses in the last 365 days (a rolling 12
  months), counted by the same two players, so a new pair of the same two does not reset it.
- **Only with no accepted challenge.** A pair that has an accepted game cannot start a pause
  (the screen says to play it or have it called off first: 409 `has_accepted`). Pending
  challenges are cancelled automatically, but only after the person ticks a box that says so
  (409 `confirm_cancel` until they do). All open challenges involving the pair are cancelled in
  the same transaction: nobody moves and no points change.
- **While paused.** Nobody can challenge the pair, and the pair cannot challenge (409
  `paused` / `defender_paused`). The place on the ladder is kept. The nightly lapse, expiry and
  reminder sweep ignores the pair. Everyone in the club sees a "Paused until {date}" badge.
- **Ending.** On its own: the nightly job (`sweepLadder`) closes every pause whose end has
  passed. Early: either player taps "End the pause". Either way the pair gets
  `protected_until = end + 3 days` (from now, when ended early): for those 3 days nobody can
  challenge it (409 `defender_resting`, a "Resting" badge), but the pair can challenge.
- **Judged by the clock.** The rules read `paused_until` and `protected_until` against the
  current time, so a pause is exact even if the nightly job runs late; the job only tidies the
  history row and sends the "your pause ended" notice.
- **Leaving.** A pair that ends or leaves the ladder while paused closes the pause with it.
- **Notices.** The partner is told a pause began; the other pair is told, in plain words, that
  its challenge was cancelled because the pair went on a holiday pause, and that nobody moves
  and nobody gets points; both players are told when it ran out; the partner when it was ended
  early. See `docs/NOTIFICATIONS.md`. No chat.
- **API.** `ladder.pause` (`POST /clubs/{club}/ladder/pairs/{id}/break`, body `days` 0 to 21,
  `confirmCancel`): `days` 0 ends the pause. `ladder.get` carries `me.pause` and a
  `pausedUntil` / `protectedUntil` on each pair. The UX notes:
  `docs/plans/build-sheet/ladder-pause-season-ux-notes.md`.

## The season: how it works

Owner-approved rules (6 Dec 2026). Migration 0067 adds `ladder_seasons` (one row per season
that ended) and `ladder_season_results` (the final table: pair, position, points).

- **Ending a season is the club admin's choice.** On the admin Ladder page, "Seasons", the admin
  types the confirmation word ("END" in English) and confirms. Nothing ends a season by itself.
  The page remembers the latest season it showed, so a second tap, or a second admin on an old
  page, changes nothing (`stale`). A club with no active pair has nothing to end (`empty`).
- **What happens.** One transaction under the club's ladder lock saves the final standings
  (every active pair: its position and its points) and records the moment. Ladder points are
  not stored: they are the sum of the bonuses of challenges settled after the latest season's
  end (`settled_at` is now `clock_timestamp()` so a game finishing as the season ends lands on
  one side or the other). So the points go back to zero and no challenge row is rewritten.
- **Places are kept.** Positions do not change. Wins and losses stay all-time (a decision for
  the owner to revisit: see "Not done").
- **Where it shows.** The admin ladder page lists the last 5 final tables. The players' app
  shows the most recent one, read-only, as "Last season" at the bottom of the ladder card
  (a pair's name is hidden from a viewer who blocked them, as on the board).
- **The suggested date.** The club's setting `ladder_season_end` ("MM-DD", default 1 Dec) is a
  reminder: the admin page says when the next season is suggested to end. It is never run
  automatically.
- **Notice.** Every player on the final table is told once: "The season ended: you finished #N
  with X points" with "Points are back to zero; places are kept". Sent to all, including an
  admin who plays.

## Data to watch

Answer time, decline and lapse rates (by position), expiry rate, how often the climb cap
and the decline rule change the ladder, challenge distance (1, 2 or 3 places), repeat
pairings, and how long the top 3 stay unchanged.
