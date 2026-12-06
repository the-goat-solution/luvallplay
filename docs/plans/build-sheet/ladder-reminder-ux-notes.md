# Pairs ladder: the "2 days left" reminder, UX notes

The reminder has no screen of its own. The user-facing surface is one notice (the Inbox line and the phone push).
The code is `apps/web/lib/ladder/notify.ts` (`challengeReminder`, `playReminder`), the claim is in
`apps/web/lib/ladder/store.ts` (`sweepLadder`), and the rules are in `docs/plans/pairs-ladder-rules.md`
("The reminder: how it works"). No app screen changed, so the first-screen budget is untouched.

## The two notices

| Who | Title (the Inbox's first line and the push headline) | Body |
|---|---|---|
| The challenged pair, once | About 2 days left to answer {pair}'s challenge | If nobody answers, they take your place without playing. Accept or decline before time runs out. |
| All four players of an accepted game, once | About 2 days left to play {pair} | Play your ladder game and enter the score, or the challenge ends and nobody moves. |

`{pair}` is the other pair as the reader may name it: its own name, or the two first names ("Ann and Bob"), or "a
player" for someone the reader blocked or whose account is gone. Both notices open the Play page (`/c/<club>/play`),
where the ladder card and the Accept / Decline buttons are.

## Checks and what they found

- **What is at stake is in the first screenful.** The answer reminder's body says the one thing that matters: a
  place is lost without a game. The play reminder says what happens too (the challenge ends, nobody moves), so it does
  not scare anyone. The two read differently on purpose: one costs a place, the other costs nothing.
- **"About 2 days", not "2 days".** The job runs once a day, so a person is told with between 1 and 2 days left.
  "2 days left" would be wrong half of the time. The notices say "about".
- **Width.** The Inbox shows the title as the first line and the body under it; a lock screen is cut at 120
  characters (`lockScreenLine`). Worst case for the title is a 40-character pair name (the limit): 28 + 40 + 12 = 80
  characters. Two long first names ("Alexandria Montgomery and Bartholomew Featherstone") give about 100. Both fit under
  120, and the body (96 and 82 characters) reads on two short lines at 375 px. No line starts with a bare "they":
  the title always names the pair first.
- **No stutter.** "answer" is in the title and "answers" in the body, once each; "Accept or decline" is the
  buttons' own words on the Play page, so the person finds them. Nothing else repeats.
- **No chat, no dead end.** The notice never asks for a reply. The tap opens the page that has the buttons.
- **Said once.** The claim is one UPDATE per kind, so a retried or repeated night sends nothing again. A person who
  answered since the claim gets nothing (the status is read again when the notice is built).
- **Push choice.** Both are `challenge` notices: a person who has not switched challenge pushes on gets the Inbox line
  only; one who turned them off gets the same. No new category, no new switch.
- **Language.** Every ladder notice is English today (`ladderNotices` writes plain English; the screens use
  `packages/i18n/src/ladder.ts`). The reminder follows them rather than starting a different habit. The wording to use
  when notices are translated, kept here so it is not lost (Vietnamese says "thách đấu" and "bảng thách đấu", never
  "bảng xếp hạng"; Chinese follows `docs/i18n/zh-glossary.md`: 天梯, 挑战):

| | Vietnamese | Chinese |
|---|---|---|
| Answer title | Còn khoảng 2 ngày để trả lời thách đấu của {pair} | 距离回应 {pair} 的挑战还有约 2 天 |
| Answer body | Nếu không ai trả lời, họ sẽ lên thay chỗ của bạn mà không cần chơi. Hãy nhận lời hoặc từ chối trước khi hết hạn. | 如果没有人回应，对方将不经比赛取代你们的位置。请在时间用完前接受或拒绝。 |
| Play title | Còn khoảng 2 ngày để chơi với {pair} | 距离与 {pair} 的天梯比赛截止还有约 2 天 |
| Play body | Hãy chơi trận thách đấu và nhập tỷ số, nếu không thách đấu sẽ kết thúc và không ai đổi chỗ. | 请打完比赛并录入比分，否则挑战将结束，双方位置保持不变。 |

## Known limits

- A reminder is lost, never doubled, if the send fails after the claim (claim first, then send).
- A challenge whose last 2 days had begun when migration 0066 ran gets no reminder (so deploying sends no burst).
- The answer reminder says the challenger takes the place, as the first notice does. If that pair already climbed
  without playing in the last 30 days the lapse moves nobody; the lapse notice then says so. Kept consistent with the
  challenge notice, which makes the same plain statement.
