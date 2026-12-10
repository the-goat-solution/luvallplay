# Store listing: English (Australia), the default language

Package `com.luvallplay.app` · Category: **Sports** · Tags: Sports, Social · Content rating: **Mature 17+** (see `docs/plans/store/age-rating.md`) · Target audience: 18 and over

The limits in each heading are Play's; `apps/native/tests/store-listing.test.ts` checks them. The text describes the 3.0.0 build: Social is in (pilot clubs only), the Marketplace ("From players") is in for pilot clubs only (from 2.1.3: lib/modules.ts), Vision is free until 31 March 2027, Find a club is in, and Juniors, Vision passes and Connected apps are not in the store build and are not mentioned.

## App name (max 30)
```
Luvallplay
```

## Short description (max 80)
```
Book sessions, join your club, play in the Arena and track your matches.
```

## Full description (max 4000)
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

Track your matches with the Vision tracker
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
• Sign in with a one-time code sent to your email: no password to remember
• Download a copy of your data, or delete your account, in Settings
• English and Vietnamese

Luvallplay is made for clubs of every size. Ask your club to join at luvallplay.com.

Players aged 18 and over. Questions or a safety concern: hello@luvallplay.com and safety@luvallplay.com.
```

## Release notes (version 3.0.0; max 500)
```
Luvallplay 3.0.0:
• Home shows the five latest community posts that involve you
• Community now holds Posts and Marketplace as tabs
• Marketplace: search by name, price or place; delivery, pick-up or public meet-up; up to 10 photos with zoom
• Rate the seller or buyer after a trade; ratings are public
• Me: all your listings, and a Stats page
```
Luvallplay 2.1.3:
• From players: buy and sell used sport gear with adults in your club, on Home where your club has it
• No payments in the app: buyer and seller arrange payment and pick-up themselves
• Report and block on every listing, question and answer
```
Luvallplay 2.1.2:
• Kudos lists, and report a problem from Settings
• Sign in with your phone number
• Challenge someone to singles, or ask them to team up
• Change plan or cancel your membership in the app
• Achievements earn bonus points
• How you play: pick Left, Right, Front, Back or Any
• Simplified Chinese in Settings
• A fuller Me page and larger club covers
```
Luvallplay 2.1.2:
• See who gave kudos to a post, and report a problem from Settings
• Sign in with your phone number
• Challenge someone to a singles game from their profile, or ask them to team up
• Change plan or cancel your membership in the app
• Achievements now earn bonus points
• A fuller Me page: change your picture from it, see all your photos and history
• Clubs: a larger cover, a link to the club's website and where to find the club
```

## Graphics (generated, not drafted by hand)
- App icon 512×512: `apps/app/icons/android/play-store-512.png` (made by `pnpm --filter app icons`).
- Feature graphic 1024×500, phone screenshots (1080×1920), 7" and 10" tablet screenshots, in English and Vietnamese: `pnpm --filter native store:screenshots` writes them to `docs/store/screenshots/android/{en,vi}/` (captions in `screenshot-captions.{en,vi}.json`). The PNGs are not committed; capture them from the release build right before submission.
- Play wants at least 2 phone screenshots (4 or more recommended), at most 8 per device type.

## Contact and policy (Main store listing → Store settings)
- Support email, website and **privacy policy URL**: **OWNER CHECK**: confirm the live luvallplay.com pages (privacy, terms, support) before pasting their addresses. Play checks the privacy URL loads.
- Developer name shown: "Luvallplay" (organisation account, The GOAT Solution).
- Account deletion (Data safety → account deletion URL and the in-app path): in the app, Settings (the gear at the top) → Your data → Delete my account; on the web, `https://luvallplay.com/en/delete-account`. **OWNER CHECK** the live page.
- Support email: hello@luvallplay.com. Safety contact (Child Safety Standards): safety@luvallplay.com.
