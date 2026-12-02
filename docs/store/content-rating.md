# Content rating and target audience: draft answers

For Play Console → App content → Content rating (IARC questionnaire) and Target audience and content. Answers are for the Android app as built, with Community (Social) in it (brought together with [`../plans/store/age-rating.md`](../plans/store/age-rating.md) on 2 Dec 2026, which has the reasons); the owner (not CI) submits them, and the person who submits is the one who attests them.

## IARC questionnaire

**Category:** *Social networking* if Play offers it for an app with a feed, profiles and follows; otherwise *All other app types*, with the same answers below.

| Question | Answer |
|---|---|
| Violence (of any kind, including cartoon) | No |
| Sexual content or nudity | No |
| Profanity or crude humour | No |
| Controlled substances (drugs, alcohol, tobacco) | No |
| Gambling or simulated gambling | **No.** Points and ranks have no cash value and can't be bought. |
| Horror or fear | No |
| Discrimination, hate | No |
| Do users interact or exchange content? | **Yes**: Community posts, photos, comments and profiles; club messages; photos shared with a club |
| Is user-generated content moderated? | **Yes**: a text filter, an image check on photos, report on every item, block, and moderators. We aim to act on reports within 24 hours (serious ones within 12); at weekends and on public holidays it can take longer |
| Can users report content and block other users? | **Yes**: the More actions menu (⋯) on every post, comment, profile and player card |
| Can users communicate privately (direct messages)? | **No** between members. A member can write to their club and the club replies (the inbox) |
| Does the app share the user's location with other users? | No |
| Does it allow digital purchases? | **No in this build** (passes are hidden until Play Billing exists). Club memberships and session fees are real-world services paid through Stripe. Change this answer when Vision passes ship. |
| Does it let users send unrestricted web access or open links? | The app opens `https` pages in an in-app browser (Stripe's billing page, receipts, a club's website). Answer as Play defines "web browsing": **No**, it isn't a browser. |
| Is it directed at children? | **No** |

Expected result: a higher tier than a plain sports app, carried by "Users interact" and user-generated content. Take the rating the questionnaire gives. If it comes out below Mature 17+, don't re-answer to push it up: Target audience (below) and the listing say 18+.

## Target audience and content

| Item | Answer |
|---|---|
| Target age groups | **18 and over only** (§4.5.1 step 5). Don't tick any age group under 18. |
| Appeals to children? | No. Sport clubs, a sign-in by email code, and payments are not child-directed. |
| Ads | No ads |
| Families policy | Not applicable until Juniors is switched on; that needs its own review first (guardian-managed junior profiles). |
| Child safety standards (social apps) | Required: the standards page `https://luvallplay.com/en/safety/child-safety` and the contact `safety@luvallplay.com` |

## Other App content declarations (same section)

| Declaration | Answer |
|---|---|
| Privacy policy | `https://luvallplay.com/en/privacy` (the apps' policy, published 2 Dec 2026) |
| App access (login needed) | **Yes**: provide Play's reviewers a test account with a fixed sign-in code (see plan §4.3, "2.1 Completeness": the review demo account). The account exists (the review address, a member of the launch club); type its address and fixed code here, as in App Store Connect. |
| Government app, financial features, health | No / No (payments are for club fees via Stripe, not a financial service) / No |
| News app, COVID-19 app | No |
| Advertising ID | **No**: the app doesn't use it |
