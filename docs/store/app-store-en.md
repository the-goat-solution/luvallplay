# App Store Connect listing: English (U.S.), the primary language

Bundle id `com.luvallplay.app` · Team `75XLUPLLJ9` · Primary category **Sports**, secondary **Social Networking** · Age rating **17+** (see [`docs/plans/store/age-rating.md`](../plans/store/age-rating.md)).

The owner pastes each block into App Store Connect (App Store tab → the version → the language). Nothing here is submitted by CI. `apps/native/tests/store-listing.test.ts` checks every limit; the limit in each heading is Apple's. The text describes only what the 1.0 build does: Social is on for the pilot club only, so the description speaks of Community (once the club feed) where the club has it. Marketplace, Juniors, Vision passes, Find a club and Connected apps are not in the store build and are not mentioned.

## Name (max 30)
```
Luvallplay
```

## Subtitle (max 30)
```
Club sport, booked and played
```

## Promotional text (max 170)
```
Book your next session, challenge players at your club, climb the leaderboard and track your matches with Vision. One app for club sport.
```

## Description (max 4000)
```
Luvallplay is the app for people who play club sport. One app, every club you belong to.

Book and manage your play
• See the next session at your club and book your spot in a few taps
• Can't make it? Cancel in the app and the club knows straight away
• Check your membership, what's included and when it renews
• Pay your club's memberships, session fees and shop orders securely online. These are real-world club services, paid by card through Stripe

Compete with your club
• Challenge other players and confirm match results
• Climb the club leaderboard and see how you rank in the Arena
• Earn points and rank-ups as you play

Track your matches with Vision
• Point your phone at the court, or analyse a match video, and get hits, rallies, speed and distance for each player
• The analysis runs on your phone: your video stays with you
• Vision is free in the app until 31 March 2027

Community: your club's posts and results (for clubs that have switched it on)
• Match results, rank-ups and short posts from players at your club, with kudos and comments
• For adults only: you confirm you are 18 or older and agree to the community rules before you join
• Report or block anyone from the menu on any post, comment or profile

Stay in touch
• Your club's messages and announcements in one inbox
• Choose which notifications you want: challenges, match results, play-day reminders and more. Nothing is switched on until you say so

Your data, your control
• Sign in with a one-time code sent to your email, or with Apple: no password to remember
• Download a copy of your data, or delete your account, from My profile
• English and Vietnamese

Luvallplay is made for clubs of every size. Ask your club to join, or start your own at luvallplay.com.

Players aged 18 and over. Questions or a safety concern: hello@luvallplay.com and safety@luvallplay.com.
```

## Keywords (max 100 bytes, comma-separated, no spaces after commas)
```
badminton,club,sports,booking,membership,leaderboard,match,tracker,court,players,doubles,racket
```

## What's new in this version (max 4000)
```
Welcome to Luvallplay 1.0. Book and cancel sessions, see your membership, challenge players in the Arena, climb the leaderboard, track matches with Vision and follow your club in Community.
```

## URLs
```
Support URL:   https://luvallplay.com/en/support
Marketing URL: https://luvallplay.com
Privacy URL:   https://luvallplay.com/en/privacy
```

## Copyright
```
2026 The GOAT Solution
```

## Contact for App Review
- First and last name, phone, email: **OWNER** (the person who answers a reviewer within a day).
- Support contact shown to players: hello@luvallplay.com. Safety contact: safety@luvallplay.com.

## Sign-in information (App Review Information)
- User name: the review email address. **OWNER** (the address set in `REVIEW_SIGNIN_EMAIL`, see [`docs/plans/store/review-signin.md`](../plans/store/review-signin.md)).
- Password: the 6-digit review sign-in code. **OWNER**. It goes in this field only. It is never written in the notes below, in this repository or in chat.

## App Review notes (max 4000)
```
Thank you for reviewing Luvallplay. It is a companion app for sports clubs: members book play days, manage a club membership, challenge each other in the Arena and follow their club in Community.

SIGNING IN
Use the User name and Password fields above: the User name is the demo email address and the Password is a 6-digit sign-in code that works only for that address. On the sign-in screen enter the email address, tap the button to get a code, and type the code from the Password field (no email is sent to the demo address). Sign in with Apple is also offered on the sign-in screen. The demo account belongs to a club with play days, an Arena, a leaderboard, Vision and Community already filled with demo data. Every person in the demo is made up.

WHERE THINGS ARE
- Home (first tab): the next play day, the play calendar, messages, Membership and Community.
- Arena (third tab): challenges, live games and the pair. Leaderboard (fourth tab): the club's points board.
- Vision (fifth tab): the match tracker. Vision is free in the app until 31 March 2027, so there is no payment step; the Phone camera and Analyse a video buttons open it. It asks for camera access only when you start live tracking; if you decline, the screen explains how to turn it on in Settings.
- Membership: Home → Membership (or My profile). My profile is the round initials at the top right of every screen; it also holds Settings, Blocked people, Report a safety concern and Delete my account.
- Community (Social): Home → Community card → Join. Joining asks for a display name, who can see your posts, a confirmation that you are 18 or older, and agreement to the community rules. Community already holds posts, match results and comments from demo players. Each post is for the author's club (the default) or, if they choose, for everyone on Luvallplay; All and My club filter the list.

PAYMENTS (guideline 3.1.3(e))
Club memberships, casual session fees, the club's overdue-bill page and club shop goods are real-world services and goods that are used outside the app (at the club's courts and venues). They are paid by card through Stripe, a payment provider, not through in-app purchase. No digital goods or subscriptions to digital content are sold in the app. Vision, the only digital feature, is free in the app for now and is not sold.

USER-GENERATED CONTENT (guideline 1.2)
- Adults only: nobody can join Community without confirming they are 18 or older; the app is rated 17+. Children never have a sign-in.
- Terms: the community rules must be accepted before joining, forbid objectionable content and abusive behaviour with no tolerance for it, and are always available at the foot of Community.
- Filter: text is screened before it is saved; clearly abusive text is refused and borderline text is shown only to its author.
- Report and block: every post, comment and profile has a More actions menu (the three dots) with Report and Block. Blocked people are listed under My profile → Blocked people, with Unblock.
- Moderation: reports about child safety, sexual content, self-harm, violence or hate go to Luvallplay's own moderators. We aim to act on serious reports within 12 hours and on others within 24 hours; at weekends and on public holidays it can take longer. A moderator can remove content or suspend someone.
- Contact: safety@luvallplay.com, also shown in the app under My profile → Report a safety concern.

ACCOUNT DELETION (guideline 5.1.1(v))
My profile → Delete my account removes the account, its Community profile, posts, comments, kudos and follows.

PERMISSIONS
Camera (Vision live tracking), photos (a picture or video the person chooses) and notifications. Each is asked for only when the person uses the feature that needs it, and the app keeps working with any of them declined.

Contact for anything else: hello@luvallplay.com.
```
