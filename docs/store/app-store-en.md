# App Store Connect listing: English, the primary language (English (Australia), en-AU, in App Store Connect)

Bundle id `com.luvallplay.app` · Team `75XLUPLLJ9` · Primary category **Sports**, secondary **Social Networking** · Age rating **18+**, the adult tier (see [`docs/plans/store/age-rating.md`](../plans/store/age-rating.md)).

The **Store listing** workflow sends each block to App Store Connect (`docs/store/README.md`); the App Review contact and sign-in are typed there by the owner. `apps/native/tests/store-listing.test.ts` checks every limit; the limit in each heading is Apple's. The text describes only what the 2.1.2 build does: Social is on for the pilot club only, so the description speaks of Community where the club has it. Marketplace, Juniors, Vision passes and Connected apps are not in the store build and are not mentioned. Find a club lists only clubs that chose to be listed, and its map and closest-first order need a club's position (`theme.directory`).

## Name (max 30)
```
Luvallplay: Club Sport
```

## Subtitle (max 30)
```
Book, play, rank. Club sport.
```

## Promotional text (max 170)
```
Find your club, book your next session, answer club polls, challenge players and track matches with Vision. One app for club sport.
```

## Description (max 4000)
```
Luvallplay is the app for people who play club sport. One app, every club you belong to.

Find your club
• Search the clubs listed on Luvallplay by name or city, as a list or on a map
• Share your location, if you like, to see the closest first: it stays on your phone
• Join a club, or ask to join where the club takes members by request

Book and manage your play
• See your next play day and book your spot in a few taps
• Can't make it? Cancel in the app and the club knows straight away
• Get directions, or add a play day to your calendar
• Say which times work in your club's polls, and see your court or your place on the waiting list
• Need players? Post a game, and club members can join with one tap
• Check your membership, what's included and when it renews
• Pay your club's memberships, session fees and shop orders securely online. These are real-world club services, paid by card through Stripe

Compete with your club
• Challenge other players and confirm match results
• Climb the club leaderboard, see how you rank in the Arena and share your rank

Track your matches with Vision
• Point your phone at the court, or analyse a match video, and get hits, rallies, speed and distance for each player
• The analysis runs on your phone: your video stays with you
• Vision is free in the app until 31 March 2027

Community: your club's posts and results (for clubs that have switched it on)
• Match results, rank-ups and short posts from players at your club, with kudos and comments
• For adults only: you confirm you are 18 or older and agree to the community rules before you join
• Report or block anyone from the menu on any post, comment or profile

Stay in touch
• Your club's messages and announcements in one place
• Choose which notifications you want. Nothing is switched on until you say so

Your data, your control
• Sign in with a one-time code sent to your email, or with Apple: no password to remember
• Download a copy of your data, or delete your account, in Settings
• English and Vietnamese

Luvallplay is made for clubs of every size. Ask your club to join at luvallplay.com.

Players aged 18 and over. Questions or a safety concern: hello@luvallplay.com and safety@luvallplay.com.
```

## Keywords (max 100 bytes, comma-separated, no spaces after commas)
```
badminton,club,sports,booking,membership,leaderboard,match,tracker,court,players,doubles,racket
```

## What's new in this version (max 4000)
```
Welcome to Luvallplay 2.0, with a new layout: Home, Community, Clubs, Challenges and Me.

CLUBS
• Find a club by name or city, as a list or on a map
• Share your location to see the closest first. It stays on your phone
• Join a club, or ask to join
• Each club now shows its own colours and fonts

PLAY
• Answer your club's polls, and see your court or waiting-list place
• Post a game that needs players, or join one
• Get directions to your next play day, or add it to your calendar

YOU
• Add your level and playing style, seen only by you
• Share your rank
• Settings and Announcements have pages of their own
• Notifications for Community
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
Luvallplay is a companion app for sports clubs: members book play days, manage a club membership, challenge each other in the Arena and follow their club in Community. New in 2.1.2: kudos lists, problem reports, phone sign-in, singles challenges, cash membership payments and achievement bonus points.

SIGNING IN
The User name above is the review email address and the Password is a 6-digit sign-in code that works only for that address. On the sign-in screen enter the email address, tap the button to get a code, and type that code (no email is sent to the review address). Sign in with Apple is offered too; a new account made that way belongs to no club yet, so please use the review address to see the app in full.

THE CLUB YOU WILL SEE
The review account is an ordinary member of Three Wolves Badminton Club (Christchurch, New Zealand), our launch club, with its committee's agreement. Its play days, leaderboard, members and Community posts are real, so please post or book only what the review needs.

WHERE THINGS ARE
- Tabs: Home (first tab), Community (second tab), Clubs (third tab), Challenges (fourth tab: the Arena and the Leaderboard), Me (fifth tab).
- Top right: search (Find a club), Announcements and Settings (the gear).
- The club's page: Clubs → Three Wolves, with Play (play days, polls, open games), Membership, Shop and Vision.
- Vision (Clubs → Three Wolves → Vision): the match tracker. It is free in the app until 31 March 2027, so there is no payment step; "Phone camera" and "Analyse a video" open it. It asks for the camera and microphone only when you start live tracking.
- Community: Community → Join. Joining asks for a display name, a confirmation that you are 18 or older, and agreement to the community rules.

PAYMENTS (guideline 3.1.3(e))
Club memberships, session fees and club shop goods are real-world services and goods used outside the app, at the club's courts. They are paid by card through Stripe, not in-app purchase. No digital goods or digital subscriptions are sold. Vision, the only digital feature, is free in the app and is not sold.

USER-GENERATED CONTENT (guideline 1.2)
- Adults only: nobody can join Community without confirming they are 18 or older; the app is rated for adults (18+). Children never have a sign-in.
- Terms: the community rules must be accepted before joining. They forbid objectionable content and abusive behaviour, with no tolerance for it.
- Filter: text is screened before it is saved, including the place and note of an open game; clearly abusive text is refused. A photo in a post is checked before anyone else can see it.
- Report and block: every Community post, comment and profile has a More actions menu (the three dots) with Report and Block. Player cards in Challenges have Report and Block too. Another member's open game has "Report this game" and "Block" on its page. A blocked person's content disappears at once. Settings → Blocked people lists them, with Unblock.
- Moderation: reports about child safety, sexual content, self-harm, violence or hate go to Luvallplay's own moderators. We aim to act on serious reports within 12 hours and on others within 24 hours; at weekends and on public holidays it can take longer. A moderator can remove content or suspend someone.
- Contact: safety@luvallplay.com, also in the app under Settings → Report a safety concern.

ACCOUNT DELETION (guideline 5.1.1(v))
Settings → Your data → Delete my account. Also at luvallplay.com/en/delete-account. Please don't delete the review account.

PERMISSIONS
Location (optional; asked only when you tap "Use my location" on Find a club, to sort clubs by distance on the phone; never sent or stored), camera (Vision, a partner's pair code, a photo for your profile or club), microphone (Vision listens for each hit; nothing is recorded or sent), photos and notifications. Each is asked for only when the feature needs it, and the app works with any of them declined.

Contact for anything else: hello@luvallplay.com.
```
