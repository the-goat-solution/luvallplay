# Store listing: English (Australia), the default language

Package `com.luvallplay.app` · Category: **Sports** · Tags: Sports, Social · Content rating: **Mature 17+** (see `docs/plans/store/age-rating.md`) · Target audience: 18 and over

The limits in each heading are Play's; `apps/native/tests/store-listing.test.ts` checks them. The text describes the 1.0 build: Social is in (pilot clubs only), Vision is free until 31 March 2027, and Marketplace, Juniors, Vision passes, Find a club and Connected apps are not in the store build and are not mentioned.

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

Book and manage your play
• See the next session at your club and book your spot in a few taps
• Can't make it? Cancel in the app and the club knows straight away
• Check your membership, what's included and when it renews
• Pay your club's memberships, session fees and shop orders securely online. These are real-world club services, paid by card through Stripe

Compete with your club
• Challenge other players and confirm match results
• Climb the club leaderboard and see how you rank in the Arena
• Earn points and rank-ups as you play

Track your matches with the Vision tracker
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
• Sign in with a one-time code sent to your email: no password to remember
• Download a copy of your data, or delete your account, from My profile
• English and Vietnamese

Luvallplay is made for clubs of every size. Ask your club to join, or start your own at luvallplay.com.

Players aged 18 and over. Questions or a safety concern: hello@luvallplay.com and safety@luvallplay.com.
```

## Release notes (version 1.0; max 500)
```
Welcome to Luvallplay 1.0. Book and cancel sessions, see your membership, challenge players in the Arena, climb the leaderboard, track matches with Vision and follow your club in Community.
```

## Graphics (generated, not drafted by hand)
- App icon 512×512: `apps/app/icons/android/play-store-512.png` (made by `pnpm --filter app icons`).
- Feature graphic 1024×500, phone screenshots (1080×1920), 7" and 10" tablet screenshots, in English and Vietnamese: `pnpm --filter native store:screenshots` writes them to `docs/store/screenshots/android/{en,vi}/` (captions in `screenshot-captions.{en,vi}.json`). The PNGs are not committed; capture them from the release build right before submission.
- Play wants at least 2 phone screenshots (4 or more recommended), at most 8 per device type.

## Contact and policy (Main store listing → Store settings)
- Support email, website and **privacy policy URL**: **OWNER CHECK**: confirm the live luvallplay.com pages (privacy, terms, support) before pasting their addresses. Play checks the privacy URL loads.
- Developer name shown: "Luvallplay" (organisation account, The GOAT Solution).
- Account deletion (Data safety → account deletion URL and the in-app path): in the app, My profile → Delete my account; on the web, `https://luvallplay.com/en/delete-account`. **OWNER CHECK** the live page.
- Support email: hello@luvallplay.com. Safety contact (Child Safety Standards): safety@luvallplay.com.
