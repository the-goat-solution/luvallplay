# Notifications: how they work, and how to add one

Every notification a person gets goes through **one helper**, `notifyPlayer`
(`apps/web/lib/notify-player.ts`). It follows the person's own choices:

| Channel | Where the choice is | Default |
|---|---|---|
| Push on the phone | Settings → How you're notified → *Tell me about* (one switch per **kind**) | off, except Community (see below) |
| Messages in the app (Inbox → "Notifications") | Settings → *Messages in the app* | on |
| Email | Settings → *Email* (each call site sends its own email, and asks `notifyPlayer` whether to) | on |

Nothing is sent from a preview or test deployment. Setup keys: `docs/SETUP-push.md`.

## Kind and type

- **Kind** is what a person switches on or off: `challenge`, `result`, `message`,
  `reminder`, `roster`, `payment`, `social`. Few, and each is a promise.
- **Type** is what happened: `comment`, `kudos`, `follow`, … Many. Each type picks
  its icon and colour for the banner, and belongs to one kind.

Both live in `packages/core/src/notices.ts` (`PUSH_KINDS`, `NOTICE_TYPES`).
`apps/web/tests/notice-registry.test.ts` fails if a kind is missing from the
database CHECK, the API schema, the Settings screen or either language, or if a
type's icon doesn't exist.

## Adding a notification for a new feature (do this with the feature, not after)

Whenever a feature lets one person do something that **concerns another**
(being tagged or mentioned, a reply, an invitation accepted, a listing
question or offer, a poll opened or closed, a result confirmed, …), it must tell
that person. The checklist:

1. **Type**: add it to `NOTICE_TYPES` (`packages/core/src/notices.ts`) with the
   kind it belongs to, an icon from `apps/app/src/components/Icon.tsx` (draw one
   if none fits), and a tone (`primary`, `accent`, `heart`).
2. **Kind**: reuse one unless the person should be able to switch it off on its
   own. A new kind needs, in the same pull request: `PUSH_KINDS`; a migration
   that rewrites `push_prefs_category_check` (copy `0041_push_social_kind.sql`)
   plus `packages/db/schema.ts`, `docs/schema/production.sql` and a data-guard
   expectation; `pushKindSchema` and `pushKinds` in
   `packages/api/src/schemas/account.ts` (then `pnpm --filter @luvallplay/api snapshot`);
   the switch in `apps/app/src/screens/settings/Notifications.tsx` (including the
   "turn push on" list); `push_kind_<kind>` in both `app-en.ts` and `app-vi.ts`.
3. **Send it** from the feature, after the action has committed and after the
   response (`after()`), with `notifyPlayer(playerId, { kind, type, clubName,
   title, body, actor, path, group?, inapp? })`:
   - `title` is the banner's headline ("Linh mentioned you in a post"); `body`
     the words, kept short (it is read on a lock screen); `actor` is a display
     name, never an email or a real name that person didn't make public.
   - `path` is a screen inside the app. Make sure it opens for the receiver.
   - `group` makes later notices replace earlier ones ("kudos on post 7").
   - `inapp: false` keeps chatty notices out of the Inbox; `push: false` keeps a
     notice that needs no answer out of the phone's notifications (Inbox only).
4. **Privacy**: tell only someone who could *see* the thing. Reuse the feature's
   own visibility SQL for the **receiver** (see `apps/web/lib/social/notify.ts`:
   blocks, suspensions, bans, deleted accounts, held content). Never tell a person
   about their own action. Never put anything in a notice the receiver couldn't
   read in the app.
5. **Test it**: the notice for the receiver, and the cases that tell nobody.
6. **Foreground**: nothing to do. While the app is open the banner
   (`apps/app/src/components/NoticeBanner.tsx`) shows the same notice from the
   push's data, and a tap opens `path`.

## Community (Social) today

| Event | Who is told | Kind / type | Inbox |
|---|---|---|---|
| A visible comment on your post | the post's author | social / comment | yes |
| Kudos (or another reaction: Well played, On fire, Brilliant, Funny) newly given on your post; changing its type tells no one | the post's author ("Linh and 2 others gave kudos…", or "…reacted…" once any reaction is another type) | social / kudos | no |
| Someone follows you | the person followed | social / follow | yes |
| You are tagged in a visible post or comment | the tagged person | social / mention | yes |
| A visible reply to your comment | the comment's author, and the post's author if a different person | social / reply | yes |
| A moderator takes down your post, comment, tag or club cover | its author (the uploader, for a cover) | social / moderated | yes (no push) |

The `social` kind is **on** for anyone with a phone registered until they switch
it off (every other kind is opt-in). Not yet built, and needing a notice when
they are: a reported post decision for the reporter, and a club announcement.

## Marketplace trades and trade ratings

Sent by `apps/web/lib/marketplace/trade-notify.ts` (`tellAboutTrade`), after the answer. "Ratings" here are
trade ratings (what a seller and a buyer say about each other after a sale), not skill ratings. The contract:
`docs/design/marketplace-v2-backend/API.md`.

| Event | Who is told | Kind / type | Inbox |
|---|---|---|---|
| A seller marks a listing sold to the buyer they confirmed | the buyer ("Did you get it?") | social / tradeConfirm | yes |
| A trade completes (the buyer confirmed, or 7 days passed) | the seller; the buyer too when it completed by itself | social / tradeRate | yes |
| The other person of a trade rates you | the person rated (never the stars or the words) | social / tradeRated | yes |
| The buyer says the sale didn't happen | the seller | social / tradeDisputed | yes (no push) |

- **Once each.** A claim column per notice (`market_trades.confirm_asked_at`, `rate_asked_at`,
  `dispute_told_at`; `market_trade_ratings.told_at`) is set by one `UPDATE … WHERE … IS NULL`, so a retry,
  the daily job and a second request never send it twice.
- **Who is not told.** Nobody across a block, nobody about a suspended or deleted person, nobody who has
  lost the Marketplace, and nothing about a listing a moderator took down.
- **Where it opens.** `/market/<listingId>`: the listing's own answer carries the trade for its two people.
- **The daily job** (`/api/cron/market-expire`) completes trades whose 7 days passed and sends their rate
  requests; a trade completed lazily by a read is asked for by the same job.

## Platform staff: bug reports

A person can report a bug or an error from Settings → About → Report a problem (`account.bugReport`,
`apps/web/lib/bug-reports.ts`). It is kept in `bug_reports` and **every platform admin is emailed** (after the
response, so a failing email never fails the report); they read and close it in Admin → Platform → Bug reports.
It is not a `notifyPlayer` notice: staff are told by email only, nothing goes to a club's admins, and the reporter
is told nothing back (no reply feature yet). The email has the report's number, system, build, screen and their
words, and goes only where email is set up (`RESEND_API_KEY`, `EMAIL_FROM`).

## Platform staff and applicants: club applications

A club can apply to start from the public "Start your club" page (onboarding plan O-4,
`apps/web/lib/onboarding/store.ts`; off unless `SELF_SERVE_CLUBS=on` and the §11.3 readiness gates are
ticked). Submitting writes no club. Email only, like bug reports (staff and an applicant whose club doesn't
exist yet have no club inbox):

| Event | Who is told | How |
|---|---|---|
| An application is submitted | every platform admin (`platform_admins`, open accounts) and the shared inbox hello@luvallplay.com (`START_ALERT_EMAIL` overrides it; `off` turns it off) | email: the club's name, sport, country and address, never the applicant's details (`tellStaffAboutApplication`, `lib/onboarding/notify.ts`, sent after the response) |
| A platform admin approves it (the club is created) | the applicant, who is its owner | email: the club's sign-in link (`sendOwnerLink`) |
| A platform admin declines it | the applicant | email: the platform admin's reason (`sendApplicantEmail`) |

The applicant's address is the one their sign-in code went to: submitting makes it the owner's email,
whatever the form said. A failing email never undoes the approval or the decline; the console says so, and
the owner's link can be sent again from the club's Launch step.

### Tags (`mention`, build sheet items C4 and C5)

Sent by `apps/web/lib/social/mentions.ts` (`tellAboutMentions`), after the answer,
for each person tagged with `@{publicId}` in a post or comment.

- **Once.** A `social_tags.notified_at` claim (one `UPDATE ... WHERE notified_at IS NULL`)
  decides who is told, so a retry, an edit or two requests at once tell a person
  once. A person who takes their tag off is not told again.
- **Never the actor, never a blocked or suspended person, never a club-banned one.** Checked again
  when the notice is sent, not only when the tag was made. A failure to notify never fails the post.
- **Held or hidden content tells nobody.** A post held for its photo, or a hidden
  post or comment, claims nothing. When it is shown (an admin approving the photo,
  `lib/photos-db.ts`; a moderator restoring it, `lib/moderation/queue.ts`) the people
  tagged are told then (`mentions-after.ts`). Content that was already told and is hidden and restored
  is not told again.
- **The opt-out.** `mention` is the `social` kind: the same Community switch as comments
  turns its push off. The inbox item is kept. The banner and the inbox item link to the post
  (`/community/posts/<id>`) and use the rally-coral dot.
- **Not batched.** The group is the target (`mention:post:<id>` or `mention:comment:<id>`), so
  a mention never replaces another person's notice. A comment on your post that also tags you
  sends the mention only.
- **At most 50 a day** for one writer (a cap that stops one account from flooding people).
- **At most 5 a day to any one person** from one writer (C7: a writer can't buzz the same person again and again; the person's own remedy, a block, still works at once). The tags stand; only the extra notices stop.
- Tags are for people who share a Social club and are visible to the writer
  (`profileVisibleSql`); juniors can never be tagged; at most 10 a post or comment.

### Replies, edits and deletes (`reply`, build sheet item C6)

Sent by `apps/web/lib/social/replies.ts` (`tellAboutReply`), after the answer, for a
comment written with a `parentId`. One level of replies: a reply to a reply hangs under the
top-level comment, and says whom it answers (`reply_to_id`).

- **Who.** The author of the comment answered, and the post's author if that is a different person.
  Each is told once; the person who wrote the reply is never told. A reply carries `type: "reply"`
  instead of the plain `comment` notice, so the post's author is not told twice.
- **Once.** `social_comments.reply_notified_at` is claimed by one `UPDATE ... WHERE reply_notified_at IS NULL`,
  only while the reply and its post are visible. A retry, an edit or two requests at once tell nobody twice.
- **Never a blocked, suspended or club-banned person**, and never someone who can no longer see the post or the comment.
  Checked when the notice is sent. A failure to notify never fails the reply.
- **Held or hidden replies tell nobody.** When they are shown (the photo or moderation hooks in
  `mentions-after.ts`, which now also calls `tellAboutReply`) the people are told then, once.
- **A reply that tags someone** sends the mention to that person only: a person tagged in the reply is
  skipped by the reply notice, so nobody gets two.
- **The opt-out and the link.** `reply` is the `social` kind (the Community switch turns its push off, the
  inbox item stays). It links to the post (`/community/posts/<id>`). The group is `reply:comment:<id>`:
  never batched with another person's notice.
- **Editing** (author only, no time window; the words go through the same screen and hold as new ones):
  an edit never tells anyone who was already told. A person tagged for the first time by an edit is told once
  (a `mention`); a tag taken out of the words stops being a tag; if the same person is put back they are not
  told again (`social_tags.dropped_by_edit` remembers it). An edit is never a notice by itself, and an edit
  of held content releases nothing.
- **Deleting** your own comment or post notifies nobody. Replies to a deleted comment stay, under "This comment was removed."
- **An open report freezes the words.** While a report on the post or comment, or on a tag in it, is open,
  its author can't edit it (409 `under_review`): an edit can't scrub what a moderator is about to look at.
  Deleting stays allowed: it takes the content out of everyone's sight, which is what a report asks for, and a
  child-safety report keeps its sealed evidence either way.

### Moderation (`moderated`, build sheet item C7)

Sent by `apps/web/lib/moderation/takedown-notice.ts` (`tellAboutTakedown`), after the answer
(`after-takedown.ts`, from `act()`'s `onTakenDown`), when a moderator hides or removes someone's
content from the review queue, or takes it down from the app (`POST /api/v1/app/moderation/removals`).

- **Who.** The author of the post or comment, the person who wrote a tag, or the admin who uploaded a
  club's cover. Never the moderator themselves; never a deleted account. A failure to notify never fails the action.
- **What.** "A moderator took down your post" (comment, a tag you added, your club's cover picture), that it
  went against the community rules, and how long they have to ask for a second look. Nothing of the content
  itself. The Inbox only (`push: false`): a take-down is not urgent, and a push about it on a lock screen
  could be read by someone else. It links to the post (`/community/posts/<id>`), or the club's page for a cover.
- **Once.** One action is one notice; the group is `moderated:<type>:<id>`, never batched with another.
  Restoring tells nobody (the content is simply back).
- **Reports themselves tell no player.** A tag (`tag`, by the person tagged only, named `post:<id>` or
  `comment:<id>`) and a club's cover (`club_cover`, by club slug; a private club's only by its members; always
  Luvallplay's own queue) are reported into the same `content_reports` queues as everything else. A cover
  report emails `PLATFORM_MODERATOR_EMAILS` (the `filed` alert), and a serious reason the `serious` one, as
  for any report. Telling the reporter about a decision is still not built (above).
- **A moderator's take-down from the app** is filed as the moderator's own report and hidden through the
  queue (`moderation_actions` logs it; it shows in the handled list and can be restored there). A club admin
  with a serious reason hides it at once and leaves the report open for Luvallplay's moderators. Removing for
  good, suspending and banning stay in the admin portal, behind its step-up sign-in.

## The Arena: singles challenges and team-up requests (module `arena`)

Sent by `apps/web/lib/arena-notify.ts` (`tellArena`), from `lib/arena-db.ts` after the
change committed and after the answer, only by the call that made it (a second accept or
decline finds nothing open and is refused, so nobody is told twice). All are the `challenge`
kind (listed before the plain `challenge` type in `NOTICE_TYPES`), so the person's own
"Challenges" switch rules the push. Every notice opens `/arena`, where the answer buttons
are (the same answers are on the other person's profile and rank card); opening it never
answers. Never to the person who did it, to someone blocked either way with them (Social,
Marketplace or a club card), to or from a suspended person, or to anyone who isn't an
active member with a live account (`arenaReach`, read again when the notice is sent).
Preview deployments' test tables tell nobody.

| Event | Who is told | Kind / type | Push | Inbox |
|---|---|---|---|---|
| A singles (1v1) challenge is sent from a profile or rank card | the person challenged | challenge / challengeSingles | yes (it needs an answer) | yes |
| The person challenged accepts | the sender | challenge / challengeAnswer | yes (arrange the game) | yes |
| The person challenged declines | the sender | challenge / challengeAnswer | no | yes |
| Someone asks you to team up from your profile or rank card | the person asked | challenge / pairRequest | yes (it needs an answer) | yes |
| The person asked teams up | the asker | challenge / pairAnswer | yes | yes |
| The person asked says no | the asker | challenge / pairAnswer | no | yes |

A team-up made by reading out a 5-digit code or scanning a QR is answered side by side, so
it tells nobody; doubles challenges keep their own plain `challenge` / `result` notices
(accepted, a score to confirm). The group is per challenge (`arena:challenge:<id>`) or per
two people (`arena:pair:<asker>:<asked>`), so an answer replaces its question on the phone.

## Polls and lineups (module `polls`)

Sent by `apps/web/lib/polls/notify.ts`, from `lib/app-polls.ts` after the answer,
and only by the call that made the change (closing a closed poll, publishing a
published lineup, leaving twice: no event, so nobody is told twice). Nothing is
sent when the club's polls module is off. Never to the person who did it, to
someone blocked either way with them or suspended, or to anyone who is not an
active member with a live account (a junior has no account).

| Event | Who is told | Kind / type | Push | Inbox |
|---|---|---|---|---|
| A poll is opened | every active member | roster / poll | yes (needs an answer) | yes |
| A poll is closed by an admin | members who answered, with the best time | roster / pollClosed | no | yes |
| A lineup is published | people on it and on the waiting list, each with their place | roster / lineup | no | yes |
| A spot frees and you move up | the person who moves onto a court | roster / spotOpened | yes (needs a response) | yes |

A result posted is the Arena's own notice (`result` kind, `lib/arena-db.ts`); a
poll has no result of its own, so nothing is added. A poll that closes by its
time (not by an admin) tells nobody: nothing runs at that moment.

## Open matches (module `polls`, build sheet item 1.6)

Sent by `apps/web/lib/open-matches/notify.ts`, from `lib/app-open-matches.ts` after
the answer, and only by the call that made the change (tapping Join twice, leaving
twice, cancelling a cancelled game: no event, so nobody is told twice). Nothing is
sent when the club's polls module is off. Never to the person who did it, to someone
blocked either way with them or suspended, or to anyone who is not an active member
with a live account (the same receiver rule as polls). All are `roster` notices, so a
push goes only to those who switched roster notices on.

Every notice opens `/c/<club>/open-matches/<id>`: a page that **shows** the game and
its one big Join button. Opening it (a GET) never joins; the person's own tap does, and
if someone took the last slot first the tap answers "full" and changes nothing.

| Event | Who is told | Kind / type | Push | Inbox |
|---|---|---|---|---|
| A member posts a game that needs players | every active member (at most 500) | roster / openMatch | yes (a game needs a player) | yes |
| Someone joins and a slot is still free | the poster | roster / openMatchJoined | no | yes |
| Someone joins and takes the last slot | everyone in the game but that person (the poster gets this one, not "joined") | roster / openMatchFull | no | yes |
| A joiner leaves | the others still in it | roster / openMatchLeft | no | yes |
| The poster cancels | everyone who had joined | roster / openMatchCancelled | yes (they would turn up) | yes |
| A joiner leaves a **full** game, so a slot is free again | active members not in the game, not blocked either way with the poster or the leaver, not suspended (at most 500) | roster / openMatchSlot | yes (a slot needs someone to take it) | yes |

A game that reaches its time tells nobody (nothing runs at that moment), and one
that is already full, cancelled or begun when the "posted" notice is worked out sends
none. At most three open games per member keeps the volume sane; all six notices
share one `group` per game, so a later one replaces an earlier one on the phone.

**The slot-freed notice (`openMatchSlot`, build sheet item 1.7)** is sent only when the
leave took a *full* game back to open (`wasFull`); a leave from a game with room tells
the club nothing (its members were already asked when it was posted). It never names
the person who left, and the people still in the game get the plain "left" notice
instead. It is claimed once per 30 minutes per game by one
`UPDATE open_matches SET slot_freed_notified_at = now() WHERE ... slot_freed_notified_at IS NULL OR < now() - 30 minutes`
(migration 0056), so a retry, a double tap, or someone joining and leaving a full game in
a loop tells the club once. A game that is cancelled, begun or full again by the time it
is worked out sends none and keeps its claim free.

## Build sheet 1.7: the four triggers at a glance

Each fires once, only by the call that made the change, and never to the person who did it.
Push only where the person has to answer; everything else is the Inbox.

| Trigger | Who is told | Push or Inbox | Opens |
|---|---|---|---|
| Poll opened (`poll`) | every active member | push + Inbox (reply with your times) | `/polls/<id>` |
| Lineup published (`lineup`) | people on it and on the waiting list, each with their place | Inbox only | `/polls/<id>` |
| Slot freed, waiting list (`spotOpened`) | the person who moves from the waiting list onto a court | push + Inbox (take it or step out) | `/polls/<id>` |
| Slot freed, open game (`openMatchSlot`) | active members not in the full game | push + Inbox (take it) | `/c/<club>/open-matches/<id>` |
| Result posted (`resultConfirm`, `resultSaved`, ...) | the opponents (and the partner), then the entering side on confirm or dispute | push only when an answer is needed (confirm, an admin settling a dispute), else Inbox | `/c/<club>/open-matches/<id>` |

All are `roster` or `result` kind notices: the person's own "Tell me about" switch rules
the push, and the "Messages in the app" switch rules the Inbox. Server-sent notice text is
English, like the other server-sent notices (see "Not done yet"); no app string is added.

## Rotating-partner nights (module `round-robin`, build sheet item 2.3)

Sent by `apps/web/lib/rotation/notify.ts`, from the admin console's server actions
(`app/admin/(console)/rotation/actions.ts`) after the answer, and only by the call that
made the change: starting a round that is already started is refused (`round_open`), and
finishing a finished night changes nothing, so nobody is told twice. Nothing is sent when
the club's round-robin module is off. An admin plans, runs and scores a night; a player
only reads it, so the notices are how a player learns where to go.

Never to the admin who did it, to someone blocked either way with them or suspended, or
to anyone who is not an active member with a live account (the same receiver rule as
polls). A partner or opponent the receiver has blocked, or whose account is gone, is
"a player" in the text. Both are `roster` notices, so a push goes only to those who
switched roster notices on. Every notice opens `/c/<club>/play`, where the night's card
shows the leaderboard and "my next match"; opening it never changes anything. Both share
one `group` per night, so a later one replaces an earlier one on the phone.

| Event | Who is told | Kind / type | Push | Inbox |
|---|---|---|---|---|
| The admin starts a round | every player on a court: their court, partner and opponents | roster / rotationRound | yes (they must walk to the court) | yes |
| The admin starts a round | every player sitting that round out | roster / rotationRound | no | yes |
| The admin finishes the night | every player: where they came out | roster / rotationFinished | no | yes |

A Mexicano night (build sheet item 2.6) sends the same two notices and no new one. Its
round 1 is drawn when the night is saved, but every later round is made from the table at
the moment the admin starts it (`startRound` makes the round and starts it in one
transaction), so the round-start notice is read from the stored round after that commit and
is correct for a round generated late. Adding a round to keep a Mexicano night going is the
same action and the same notice.

A King of the Court night (build sheet item 2.7) also sends the same two notices and no new
one, and each round is made the same way (from the stored scores, in the transaction that
starts it). The wording follows the format: the round-start title names the court ("Round 3:
court 1 (King court)"), and from round 2 the body says how the player got there ("You moved
up from court 3.", "You moved down from court 1.", "You stay on the King court.", "You stay
on court 4."; nothing about it in round 1 or for someone coming back from a bye, who gets the
usual court, partner and opponents). Players sitting a round out get the same Inbox-only
notice as in the other formats. The finished notice adds the court reached ("You finished 1st
on the King court with 87 points."), because the final table is by court reached, then points.
All of it is read at send time from the stored rounds and scores, so a correction made before
the finish is reflected. Once a later round has been made from a game, the admin can still
correct that game's points but not flip its winner (`result_locked`), so the court a player
is told they moved to never disagrees with the table.

Planning a night, planning it again, scoring a match (or correcting a score) and
cancelling a draft tell nobody: a draft is the admin's, and a score is read on the
leaderboard, which is computed from the stored scores. Social results never move
ratings: the rotation tables are never read by the rating code.

## Pairs ladder and challenge matches (module `polls`, build sheet item 2.8)

Sent by `apps/web/lib/ladder/notify.ts`. Players register as a standing pair, the pairs sit
on a ladder (1 is the top) and a pair may challenge a pair up to 3 places above
(`packages/core/src/ladder/rules.ts`, `LADDER_RULES`). Each person's tap in the app
(`lib/app-ladder.ts`), an admin's removal or cancel (`app/admin/(console)/ladder/actions.ts`)
and the nightly job (`app/api/cron/ladder`) send their notices after the change committed
(`after()`), and only for what that call changed: answering the same way twice, settling a
result twice, or running the job twice tells nobody again. Nothing is sent when the club's
`polls` module is off. There is no chat: a notice says what happened and where to go.

Never to the person who did it, to someone blocked either way with them or suspended, or to
anyone who is not an active member with a live account (the receiver rule of polls). A pair
or player the receiver has blocked, or whose account is gone, is "a player" in the text. The
system acts as actor 0 (a lapse, an expiry, a settled result), so all its players are told.
Pair and challenge notices are `challenge` notices, lapses, expiries and results are `result`
notices; so a push goes only to those who switched that kind on. Every notice opens
`/c/<club>/play` (the club's Play page, where the ladder card is). Each pair, and each challenge,
shares one `group`, so a later notice replaces an earlier one on the phone.

| Event | Who is told | Kind / type | Push | Inbox |
|---|---|---|---|---|
| A player asks someone to be their pair | the asked person | challenge / ladderPair | yes (it needs an answer) | yes |
| The partner answers yes or no | the person who asked | challenge / ladderPair | no | yes |
| A pair ends (a player leaves it, an admin removes it, or a player left the club) | the other player (and both, for an admin or the club) | challenge / ladderPair | no | yes |
| A pair challenges another | both players of the challenged pair: 7 days to answer, silence gives the challenger the place, and (past the pair's free decline) so would a decline | challenge / ladderChallenge | yes (it needs an answer) | yes |
| The challenged pair accepts | both challengers (the game, due in 14 days), and the answering person's partner | challenge / ladderChallenge | no | yes |
| The challenged pair declines (its free decline) | both challengers (they can try again in 7 days) | challenge / ladderChallenge | no | yes |
| The challenged pair declines past its free decline (1 in 30 days) | both challengers (you take their place, your new place) and the decliner's partner (your pair gave up its place, your new place) | result / ladderResult | no | yes |
| The challenger takes it back, or an admin cancels it, or a pair in it ends | the pair that did not do it (both pairs, but the actor, for an admin or a pair ending) | challenge / ladderChallenge | no | yes |
| Nobody answered in 7 days | all four: a forfeit win for the challenger (the pairs swap, no bonus), or nothing moves if that pair already climbed without playing in the last 30 days | result / ladderResult | no | yes |
| About 2 days (or fewer) are left to answer a pending challenge, once | both players of the challenged pair, apart from anyone who left, is suspended, or blocked the challenger: "about 2 days left to answer; if nobody answers they take your place" | challenge / ladderChallenge | yes (the place is at stake) | yes |
| About 2 days (or fewer) are left to play an accepted game, once | all four: "play your ladder game and enter the score, or the challenge ends and nobody moves" | challenge / ladderChallenge | yes (a nudge) | yes |
| The accepted game was not played in 14 days | all four: it ended, nothing moves | result / ladderResult | no | yes |
| The game's result is validated | all four: who won, whether the pairs swapped, the bonus ladder points, and the place now | result / ladderResult | no | yes |
| A pair starts a holiday pause | the other player of that pair: "<partner> paused your ladder pair until <date>"; nobody can challenge you and you cannot challenge anyone while it lasts, the place is kept, either of you can end it early | challenge / ladderPair | no | yes |
| A pair starts a pause with a pending challenge in it | the OTHER pair of each cancelled challenge (both players): "Your challenge was cancelled: <pair> went on a holiday pause", and in the body that nobody moves and nobody gets points. The pair that paused is not told (it confirmed the cancel first) | challenge / ladderChallenge | no | yes |
| A pause is ended early by one player | the other player of that pair: back on the ladder, nobody can challenge the pair for 3 days | challenge / ladderPair | no | yes |
| A pause ran out (the nightly job) | both players: back on the ladder, nobody can challenge the pair for 3 days, they can challenge now | challenge / ladderPair | no | yes |
| The club admin ends the season | every player of every pair on the final table, once: "The season ended: you finished #N with X points. Points are back to zero; places are kept." Sent to all, including an admin who plays | result / ladderResult | no | yes |

The two reminders are sent by the nightly job, once per challenge and kind: the sweep claims
each in the same UPDATE that checks the challenge is still open and inside its last 2 days
(`ladder_challenges.reminded_at`, `play_reminded_at`, migration 0066), then sends only what it
claimed, so a retried or repeated run tells nobody again. They are not sent for a challenge
whose whole window was 2 days or less, nor once it was answered, taken back, lapsed or expired
(the notice re-checks the status when it is built). How it works and why:
`docs/plans/pairs-ladder-rules.md`, "The reminder: how it works".

The pause and the season notices follow the same rules (never to the person who did it, blocked or
suspended people, or non-members; English only; no push, the Inbox always unless turned off).
A pause that ran out is announced by the nightly job's sweep (`sweepLadder`, event `pauseEnded`
with actor 0), at most once: the sweep closes the pause row in the same statement, so a repeated
run tells nobody again. An early end by a player is a change like any other (`endPause`); ending a
pause that is not going tells nobody. The season notice is sent from the admin's "End the season"
action (event `seasonEnded`, actor 0) to the final table saved with it; ending the season is
refused when the page is out of date, so a double tap tells nobody twice. How they work and why:
`docs/plans/pairs-ladder-rules.md`, "The holiday pause" and "The season".

The ladder moves only when the challenge game's result is validated through the existing
results flow (`lib/app-match-results.ts`, which also moves the ratings), on a lapse, or on
a decline past the pair's free one (the challenger takes the place: a swap with no game, no
points and no win or loss; a pair climbs without playing at most once in 30 days, by a lapse
or such a decline). The app shows the challenged pair, before it answers, when a decline
would cost its place. The challenger winning swaps the two pairs and earns
`LADDER_RULES.winBonus` ladder points (10; not Wolf Points, never a rating); the defender
winning moves nobody. Two pairs that played wait 7 days before challenging each other again
(a refusal, no notice). The rules and why: `docs/plans/pairs-ladder-rules.md`. Settling is idempotent and the
nightly job settles any validated result that was missed. Creating, withdrawing and
answering a pair or challenge never touches a rating: no rating code reads the ladder tables.

## Recorded game results (module `polls`, build sheet item 1.5)

Sent by `apps/web/lib/match-results/notify.ts`, from `lib/app-match-results.ts` after
the answer (`after()`), and only by the call that made the change: a second confirm,
dispute or withdraw is refused (409) and tells nobody. Nothing is sent when the club's
polls module is off. Never to the person who did it, to someone blocked either way
with them or suspended, or to anyone who is not an active member with a live account
(the polls receiver rule). All are kind `result` (listed before `result` in
`NOTICE_TYPES`, so the app's "last of a kind wins" look is the specific one). Every
notice opens `/c/<club>/open-matches/<game id>`, where the score card is. Opening it
never confirms: the person's own tap does. A notice failing never fails the request.

| Event | Who is told | Kind / type | Push | Inbox |
|---|---|---|---|---|
| A player enters a score and the club asks for the other side's word | the opponents | result / resultConfirm | yes (it needs an answer) | yes |
| A player enters a score and the club doesn't ask (saved as validated at once) | the opponents | result / resultSaved | no | yes |
| A doubles result is entered | the entering side's partner | result / resultSaved | no | yes |
| The other side confirms | the entering side | result / resultValidated | no | yes |
| The other side disputes | the entering side | result / resultDisputed | no | yes |
| The other side disputes | the club's owners and admins | result / resultDisputed | yes (an admin has to settle it) | yes |
| The entering side takes it back | the opponents | result / resultVoided | no | yes |
| An admin validates or voids a dispute | every player in the game except that admin | result / resultValidated or resultVoided | no | yes |

A validated result is the data rating persistence (2.1) reads; no notice is sent for
the rating itself here.

## Skill ratings (module `ratings`, build sheet item 2.1)

**No notice, on purpose.** A rating moves only when a recorded result starts or stops
counting (the other side confirms, disputes, or an admin validates or voids it) or an
Arena challenge is confirmed, and every player of that game is already told about that
change (the table above, and the Arena's own messages). The rating that follows is
derived from it, so it isn't announced a second time; the design
(`docs/plans/build-sheet/2.1-rating-persistence-design.md`) has no rating notice. The
nightly job (`/api/cron/ratings`) that freezes a week sends nothing either. Nobody's
action changes another person's rating except through a result, so there is no
"someone did something to you" event without a notice. Stated in code in
`apps/web/lib/ratings/job.ts` and `apps/web/lib/app-ratings.ts`. If 2.2's screens want
a "your rating changed this week" summary, it is a new type added with them.

## Weekly recap (module `social`, needs `ratings`, build sheet item 2.5)

**No push and no inbox item, on purpose.** Each Sunday evening (club time) a club that
turned the recap on gets one recap card at the top of its Community page: the week's
validated games, the three biggest rating gains, the biggest climb on the board, the
week's upsets and the link to the open availability poll. It is information that
repeats weekly and nobody has to act on; a buzz every week would be noise, and the
poll it links to already has its own notice (Polls and lineups above). It is read
where people already look: the club's page. The owner asked for in-app only.

- **Stored once per club per ISO week.** `social_club_recaps` has a unique
  `(club_id, week_key)`; the job inserts with `ON CONFLICT DO NOTHING`, so running it
  again, every two hours or at once, posts nothing more (`apps/web/lib/social/recaps.ts`).
- **Gates, in order.** Club is active; it is Sunday 18:00 to Monday 06:00 in the club's
  own timezone; Community and Skill ratings are both on for the club; the club's switch
  (Admin, Settings, "Weekly recap post", `club_settings` key `weekly_recap`) is on. It
  is off by default. A week with no validated games posts nothing.
- **Nobody is named who should not be.** The stored payload holds account ids only.
  Names are filled in when someone reads it, and drop out per reader for anyone who is
  blocked either way, suspended, deleted or banned from the club's space. Only people
  who are on the board (not opted out), have a Community profile and have Community in
  the club are ever named; people still on the board hold their place. Players with
  too few games (provisional) are not listed as movers, as on the ratings screen.
- **Job.** `/api/cron/weekly-recap`, every two hours at minute 35 on Sundays and Mondays
  UTC (`35 */2 * * 0,1`), so each club's twelve hours get six calls; a call when no time
  zone is in the window answers without the database (the compute diet,
  `docs/superpowers/plans/2026-12-21-database-compute-diet.md`). Authorised by
  `CRON_SECRET` like the other cron routes.

## Joining a club (build sheet item 1.2)

| Event | Who is told | Kind / type | Inbox |
|---|---|---|---|
| Someone asks to join a club | the club's owners and admins (not the asker, not anyone suspended or blocked either way) | roster / join_request | yes |
| An owner or admin approves or declines a request | the asker only (not the admin who decided, not if suspended) | roster / join_answer | yes |

Sent once each, after the response (`apps/web/lib/club-join/notify.ts`). They use the
`roster` kind, so a push goes only to those who switched roster notices on; the
Inbox has them unless the person turned that off. A request withdrawn, or an invite-link join, tells nobody.

## Not done yet

- Pictures in a banner: the sender accepts an `https` image (`image`), but no
  notice sends one (post photos aren't public URLs), and iOS shows it only with
  a notification service extension.
- Notices are in English, like the other server-sent notices; the app's own
  chrome is translated.
- A Chinese (`zh`) account gets the English notice or email too (never Vietnamese): the server
  reads its language through `serverLang` (`@luvallplay/i18n`) and `player.lang`, which are `en` or
  `vi` only. Whether to translate by language is build plan item Z5 (`docs/i18n/zh-chinese.md`).

## Memberships paid in cash, and members changing theirs (module `memberships`)

Sent by `apps/web/lib/membership-cash/notify.ts` (`tellAboutCash`), after the answer, from
`lib/app-membership.ts` and the admin console's Members page. All of the `payment` kind (no new
switch). Never to the person who acted, a suspended or deleted account, or (for admins) someone
blocked either way with the member; other admins still hear, so an ask is never lost.

| Event | Who is told | Kind / type | Push | Inbox |
|---|---|---|---|---|
| A member asks to join or renew paying in cash | the club's owners and admins (and the club's admin email) | payment / cashRequest | yes (needs an answer) | yes |
| An admin confirms the cash was received | the member (their membership is active) | payment / cashConfirmed | yes | yes |
| An admin rejects it | the member | payment / cashRejected | yes | yes |
| A member changes plan or day, turns auto-renew off, or back on (in the app) | the club's owners and admins | payment / membershipChange | no | yes |

A member withdrawing their own pending ask tells nobody (nothing was paid or booked).
