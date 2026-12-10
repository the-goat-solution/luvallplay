# App Store Connect listing: English, the primary language (English (Australia), en-AU, in App Store Connect)

Bundle id `com.luvallplay.app` · Team `75XLUPLLJ9` · Primary category **Sports**, secondary **Social Networking** · Age rating **18+**, the adult tier (see [`docs/plans/store/age-rating.md`](../plans/store/age-rating.md)).

The **Store listing** workflow sends each block to App Store Connect (`docs/store/README.md`); the App Review contact and sign-in are typed there by the owner. `apps/native/tests/store-listing.test.ts` checks every limit; the limit in each heading is Apple's. The text describes only what the 2.1.3 build does: Social and the Marketplace ("From players", from 2.1.3) are on for the pilot club only, so the description speaks of them where the club has them. Juniors, Vision passes and Connected apps are not in the store build and are not mentioned. Find a club lists only clubs that chose to be listed, and its map and closest-first order need a club's position (`theme.directory`).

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
Luvallplay 3.0.0

HOME AND COMMUNITY
• Home shows the five latest community posts that involve you, with More to open Community
• Community holds Posts and Marketplace as tabs; your picture opens your own posts and listings

MARKETPLACE
• Search by name, price or place
• Say how it changes hands: delivery, pick-up or a public meet-up
• Up to 10 photos per listing, full screen with zoom
• After a trade, rate the seller or buyer; ratings stay hidden until both have rated (or a week has passed), then show publicly

ME
• All your listings in one place, and your numbers on a Stats page

FROM PLAYERS
• Buy and sell used sport gear with adults in your club: on Home, under Across Luvallplay, where your club has it
• Join with a name, confirm you're 18 or older and agree to the Marketplace rules
• No payments in the app: when a seller accepts your request, you both get the other's email to arrange payment and pick-up
• Report and block on every listing, question and answer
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
Luvallplay is a companion app for sports clubs: members book play days, manage a club membership, challenge each other in the Arena and follow their club in Community. New in 3.0.0: Marketplace moves into Community as a tab, with search, delivery options, up to 10 photos and public ratings after a trade (see MARKETPLACE).

SIGNING IN
User name: the review email address. Password: a 6-digit sign-in code for that address only. Enter the email, tap the button to get a code, and type that code (no email is sent). Sign in with Apple makes a new account with no club, so please use the review address.

THE CLUB YOU WILL SEE
The review account is an ordinary member of Three Wolves Badminton Club (Christchurch, New Zealand), our launch club, with its committee's agreement. Its play days, members, posts and listings are real, so please post, list or book only what you need to.

WHERE THINGS ARE
- Tabs: Home (first tab), Community (second tab), Clubs (third tab), Challenges (fourth tab: the Arena and the Leaderboard), Me (fifth tab). Top right: Find a club, Announcements, Settings (the gear).
- Clubs → Three Wolves: Play, Membership, Shop and Vision. Vision (Clubs → Three Wolves → Vision) is the match tracker, free in the app until 31 March 2027; it asks for the camera and microphone only for live tracking.
- Community → Join asks for a name, a confirmation of being 18 or older and agreement to the community rules. Home → Across Luvallplay → From players → Join the Marketplace asks the same, with the Marketplace rules.

MARKETPLACE
Adult members of the same club list used sport gear with their own photos, ask public questions and send "I want to buy". Nothing is paid or shipped in the app and Luvallplay takes no fee: when the seller accepts, both get a Contact button with the other's email, which the buyer is told before sending (5.1.1). Every player's listing says "Luvallplay doesn't check sellers or items. Meet in a public place and check the item before you pay." It is live for our pilot club only, Three Wolves; nothing in this build is dormant.

PAYMENTS (3.1.3(e))
Memberships, session fees and club shop goods are real-world services and goods used at the club's courts, paid by card through Stripe. No digital goods or subscriptions are sold.

USER-GENERATED CONTENT (1.2), Community and Marketplace
- Adults only: joining either needs a confirmation of being 18 or older. Children never have a sign-in.
- Terms: the rules must be accepted before joining, with no tolerance for objectionable content. The Marketplace rules also ban weapons, drugs, alcohol, tobacco or vapes, animals, fakes and adult content, and contact details in listings.
- Filter: text is screened before it is saved (abusive words; in the Marketplace also banned items, phone numbers, emails, links and chat app names). Every photo is checked before others can see it.
- Report and block: posts, comments, profiles, listings, questions and answers have a More actions menu (the three dots) with Report and Block, as do player cards. Another member's open game has "Report this game" and "Block". Blocked content disappears at once (Settings → Blocked people).
- Moderation: we aim to act on serious reports within 12 hours and on others within 24 hours; at weekends and on public holidays it can take longer. Three reports from different members hide a listing until a moderator decides. Moderators can remove content and suspend someone.
- Contact: safety@luvallplay.com, also under Settings → Report a safety concern.

ACCOUNT DELETION (5.1.1(v))
Settings → Your data → Delete my account (also luvallplay.com/en/delete-account): it deletes posts, listings, photos, questions and requests too. Please don't delete the review account.

PERMISSIONS
Location (optional, for "Use my location" on Find a club; never sent or stored), camera, microphone (Vision; nothing recorded or sent), photos, notifications: each asked for only when needed, and all can be declined.

Contact: hello@luvallplay.com.
```
