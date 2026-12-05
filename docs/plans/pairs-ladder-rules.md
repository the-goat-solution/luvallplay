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
| Silence (lapse) | The challenger takes the place without playing: a swap, no ladder points, not a win or a loss | The near-universal club rule. Without it a pair at the top could sit still forever. The challenge notice says so up front. | Nothing moves (rewards ignoring); a loss on the record (unfair to a pair on holiday). | Lapse rate; complaints from pairs who were away. A reminder 2 days before the lapse is wanted (see "Not done"). |
| One climb without playing per 30 days (`forfeitCooldownDays`) | A pair climbs without playing (a lapse or a decline that gives the place) at most once in 30 days; otherwise the challenge just ends | Stops a pair climbing the ladder on absent or friendly pairs (two friends could otherwise trade places on purpose). Was "a forfeit win at most once in 30 days"; now also covers the decline below. | No limit (farming); count per defender instead (does not stop one pair farming many). | How often the cap blocks a climb. |
| Declining (`freeDeclines`, `declineWindowDays`) | 1 free decline per 30 days. A further decline in that time gives the challenger the place (a swap, no ladder points, not a win or a loss; subject to the 30-day climb cap above) | Real clubs mostly say "you cannot refuse". Social players do get injured and go on holiday, so one decline a month is free; after that, refusing to play is the same as not answering. The app shows the warning, and the decline button says "Decline and give up our place", before they decide; the challenge notice says it too. | Every decline is a forfeit (harsh for social players); declines are always free (a top pair can decline everything and never move: the hole in the first version); drop a place after N declines (another rule to learn). | Decline rate; whether pairs at the top decline more than others. |
| Decline block (`declineCooldownDays`) | The same challenger cannot challenge the same pair for 7 days after a decline | Stops a pair asking the same pair again and again; they can challenge someone else at once. | 14 days. | Kept as is. |
| Play-by window (`playDays`) | 14 days after the yes | Four people have to meet: two club nights. Not played in time: the challenge ends, nobody moves. | 7 days (too tight for four people), 21 days (pairs stay "busy" too long, the ladder stalls). | Expiry rate: above about 20%, try 21 days. |
| No instant rematch (`rematchCooldownDays`) | Two pairs that played a challenge wait 7 days before either challenges the other | After a swap the loser could challenge straight back, again and again; the bonus could be farmed by two pairs taking turns. Clubs use 14 days or "play two others first". 7 days suits weekly club nights and keeps it light. | 14 days; "play another pair first" (harder to explain and to show). | Repeat pairings; if two pairs still ping-pong, try 14. |
| Winner bonus (`winBonus`) | 10 ladder points for a played win as the challenger; 0 for a defender's win, a forfeit or a given-up place | Ladder points reward taking on a challenge and winning it. They are only a tally on the ladder (wins, losses, points); they never order the ladder, are never Wolf Points and never touch a rating. | Points for defenders too (rewards sitting still); points for forfeits (rewards farming). | Whether anyone looks at points; a season reset may be wanted. |
| Rating | A challenge game is an ordinary game: its validated result moves ratings like any other. Forfeits, declines and given-up places move no rating (no game, no result) | Ratings measure skill; only a played, confirmed game says anything about skill. The test `ladder-api.test.ts` checks no rating code reads the ladder tables. | Seed the ladder by rating, or block challenges between very different ratings. | See "Fairness" below. |
| Inactivity | No separate drop | The challenge rules already deal with it: a pair that never plays loses its place to the first pair that challenges it and gets no answer. A timed drop would punish holidays and needs a "pause" setting the club does not have yet. | Drop 2 places after 30 days without a game; drop to the bottom after two forfeits. | If the top pairs go stale (nobody challenges them either), add a monthly drop or a "pause" option (it needs a column, so a migration). |
| New pairs | Start at the bottom | The usual rule; simple; climbing is the fun part. | Seed by the two players' ratings (ratings are new and often low-reliability; doubles ratings of a new pair are not a pair's strength). | If strong new pairs take weeks to reach their level, consider seeding by rating once ratings are reliable. |
| Pairs per club (`maxPairs`) | 200 | The database checks positions 1-200; far more than a club needs. | | |
| Pair name (`nameMax`) | Optional, up to 40 characters | Fits one line on a phone; the database checks the same. | | |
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

## Not done (needs an owner decision or a migration)

- **A reminder before a lapse** ("2 days left to answer"). Silence costs the place, so a
  second nudge is fairer. Sending it exactly once needs a `reminded_at` column on
  `ladder_challenges` (migration 0062); without one a retried nightly job could send it twice.
  Recommended next.
- **A "pause" for holidays and injuries** (no challenges to or from a paused pair, no lapse).
  Needs a column and a rule for how long a pause may last.
- **Season resets** of ladder points (and maybe positions), e.g. every winter season.
- **Club-level settings** for these numbers (the `polls` module's `settings`), once a club asks.

## Data to watch

Answer time, decline and lapse rates (by position), expiry rate, how often the climb cap
and the decline rule change the ladder, challenge distance (1, 2 or 3 places), repeat
pairings, and how long the top 3 stay unchanged.
