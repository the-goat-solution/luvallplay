# Marketplace: notes for the store reviewers (lane S)

Text for **App Store Connect → App Review Information → Notes** and **Play Console → App content → App access**, for a build that has the Marketplace in it. The owner pastes it; nothing here is submitted by CI. It goes beside [`social-review-notes.md`](./social-review-notes.md), which covers the club feed, the demo account and how the reviewer signs in. The demo account, the sign-in code and the review deployment are the same for both, so read that file first.

**Before pasting, check every line against the build being submitted.** Written 30 Nov 2026 from the screens as built (Marketplace plan Task 7a: Home's "From players", the `/market` pages) and the review demo seed (Task 7b). A line about something the reviewer can't find in the build must come out: a review note that describes a missing feature is a rejection under 2.1.

Blanks to fill are marked `[[like this]]`. Items marked **OWNER** are settings or decisions only the owner has.

## Ruling: 1.0 or 1.1 (1 Dec 2026)

**Ruling: the Marketplace ships switched OFF in 1.0 and is switched on for Three Wolves with 1.1, submitted with these notes.** Its code may be in the 1.0 binary, dark: `MARKET_PILOT_TENANTS` stays empty on production and the club has no `marketplace` row, so no member, and no reviewer, sees any of it. Switch it on (the workflow's `market-on`, then `MARKET_PILOT_TENANTS`; [`../../rehearsals/2026-12-market-switch-on.md`](../../rehearsals/2026-12-market-switch-on.md)) on the day 1.1 is submitted, so the reviewer finds it live, as Social is switched on for 1.0. **Not between 1.0's approval and 1.1's submission:** the store apps carry the app's code, so switching it on then would light up, in an approved binary, a feature App Review never saw (guideline 2.3.1, "no hidden, dormant or undocumented features"), and the players' web app can't be switched separately (one server switch serves both).

**Cost if wrong.** If the Marketplace was in fact ready for 1.0, waiting costs Three Wolves' members one more release (the time 1.1 takes to build and review, typically days to two weeks) before they can sell kit in the app; Social, the club's channel, is not delayed. If it went into 1.0 and that was wrong, the cost is a rejection or a hold of 1.0 itself, and with it Social and the Three Wolves cutover, under rules the Marketplace alone adds (1.2 for listings, 3.1 questions about selling, 5.1.1 for the email given to a trade partner), plus a production migration (`0031`–`0035`) run in launch week.

**Why it isn't clearly safe for 1.0:**

- **It wasn't in `main` until 1 Dec 2026.** It was built and reviewed on its own branch and merged into the single-club branch on 1 Dec with its migrations renumbered (`0031`–`0035`); the run on a Postgres 18 copy of production after the merge is still to do, and none of the five migrations is on production.
- **The 1.0 forms, listing and notes don't describe it** ([`docs/store/README.md`](../../store/README.md): the listing promises only what the build does). The data it adds needs no new App Privacy or Data safety *type* (below), but the rows' wording, these notes and the demo listings have to go in together.
- **The open points at the end of this page** (the Vietnamese checked; the Marketplace rules read by the owner and counsel; a named moderator for its 24-hour promise) are not done.
- **One club is not a reason to wait.** Nothing in the code needs a second club (the rehearsal page above): with Three Wolves alone, members list, browse, ask, buy and sell among themselves, and the club sells its own kit with the Club badge.

## One club: what the reviewer and the members get

With Three Wolves as the only club, the Marketplace is the club's own: a person sees the listings of their own clubs only. Everything in "The taps" below works in that one club (journeys APP71 to APP78; `apps/web/tests/one-club.test.ts`). Two things to know:

- **Which account App Review uses.** Owner decision D2 (store plan, 1 Dec 2026): the App Review account is an ordinary member of Three Wolves on production (the separate `review-demo` deployment below is not used for 1.0). For 1.1 the same account goes through Join on the Marketplace. **There are no demo listings on production**: before submitting 1.1, the committee lists one or two real things from the club (Admin → Club listings) and a member or two lists their own, so the reviewer doesn't find an empty market. No made-up members in a real club (store plan 10.8).
- **The club's own listings** give their buyer Three Wolves' built-in contact address (the one the club's emails use, `CLUB_CONTACT_EMAIL`), never an admin's own; there is no Admin field for a club's address, so this fallback is what lets Three Wolves list at all (`apps/web/lib/marketplace/club-contact.ts`).

## Payments and guideline 3.1

**Nothing is paid in or through the app, so 3.1 (In-App Purchase) doesn't apply.** Checked in the code: no `market.*` endpoint takes a payment, there is no price checkout, no Stripe call, no fee, and nothing digital is sold. A buyer sends a request ("I want to buy"), the seller accepts, and both get the other's email to arrange payment and pick-up in person. The goods are physical sport gear between people (and the club's own kit), which guidelines 3.1.3(e) ("goods and services outside of the app") and 3.1.5 allow to be paid outside the app; here nothing is paid in it at all. Play's Payments policy is the same for physical goods.

Keep it that way: **a payment step in the Marketplace** (Stripe for club listings is in the plan, waiting on Stripe Connect, audit H5) must stay a physical-goods payment outside In-App Purchase, and if anything digital were ever sold (a "promoted" listing, a boost, a fee to list), that is an In-App Purchase on iOS (3.1.1) and Play Billing on Android. **Flag for review before building either.**

## The data it adds (App Privacy and Data safety)

No new data **type** for either store: every type the Marketplace uses is already declared for 1.0 (Name, Email Address, User ID, Photos, Other User Content, Other Data Types / Other info, App interactions). What changes is the wording of those rows, and one note on Play about the email given to a trade partner. The rows are in [`docs/store/data-map.json`](../../store/data-map.json) (`market.*`, `inStoreBuild: false` until it is switched on), and the edits to make on the day are in [`docs/store/app-privacy-apple.md`](../../store/app-privacy-apple.md) and [`docs/store/data-safety.md`](../../store/data-safety.md), "When the Marketplace is switched on". The detail is in [`data-safety.md`](./data-safety.md), "The Marketplace".

## Age rating

No change: 17+ (18+ in Apple's new tiers) / Mature 17+ is already set by Social's user-generated content. The questionnaire answers that widen are in [`age-rating.md`](./age-rating.md), "The Marketplace"; the one that is new in kind is IARC's "shares users' personal information with other users": **yes, only at the user's action** (the email given to the agreed trade partner).

## What to fill in first

| Blank | Where it comes from |
|---|---|
| `[[demo email]]`, `[[demo sign-in code]]` | As in [`social-review-notes.md`](./social-review-notes.md). **The fixed review code is still needed** (that file's "How the reviewer signs in") |
| `[[review demo club]]` | **Three Wolves** while D2 holds (the reviewer is a Three Wolves member on production; `MARKET_PILOT_TENANTS` = its id). Only with the separate review deployment: "Luvallplay Demo Club", made by `apps/web/scripts/db/seed-review-demo.mjs`, whose id the seed prints as `MARKET_PILOT_TENANTS` (and `SOCIAL_PILOT_TENANTS`) |
| `[[safety contact]]` | `SAFETY_CONTACT_EMAIL`, as for Social. **OWNER** |

## The demo data (OWNER)

**Only for the separate review deployment** (`review-demo`). If D2 holds (the reviewer is a Three Wolves member on production), skip this section: production gets no made-up members or listings; see "One club" above.

The review demo seed now also makes the Marketplace in the demo club (dry run unless `--apply`; repeatable; `--remove --apply` takes it all away, with whatever the reviewer did there; it sends nothing):

- the club's Marketplace switched on: its module row, and the deployment's `MARKET_PILOT_TENANTS` (the seed prints the value: the demo club only);
- five made-up members joined (18+ and the Marketplace rules), each with one listing: "Yonex Astrox 88D, 4U, restrung in October" (Wellington), "Court shoes, size 42, worn twice" (Lower Hutt), "Racquet bag, holds 6, black and red" (Porirua), "Feather shuttles, 2 tubes, speed 77" (Wellington), "Overgrips, pack of 10, mixed colours" (Upper Hutt);
- the club's own listing with the **Club** badge: "Club tee, size M, never worn";
- on the Astrox listing, a public question ("Is the grip original, or has it been replaced?") with the seller's answer.

The demo account is a member of the club and **not yet in the Marketplace**, so the reviewer goes through Join (18+ and the Marketplace rules) like anyone else.

**Listings last 30 days**, as everyone's do, counted from the day the seed first made them. Run `--remove --apply` then `--apply` within about three weeks before each review round, or the listings will have expired by the time the reviewer looks.

**The photos are drawings with no file.** Each demo listing has approved photo rows, as the app requires, but they hold flat drawings as `data:` URLs and the app shows only `https` photos, so the tiles and the listing page show the picture placeholder. To show real pictures, the owner can list one or two things from an owner's account on the review deployment (that needs the photo store connected there; without it the Sell form says photos can't be added).

**The deployment** is the one in [`social-review-notes.md`](./social-review-notes.md) ("Which deployment"), with one more setting:

| Setting | Value |
|---|---|
| `MARKET_PILOT_TENANTS` | the id the seed prints (the demo club only) |
| the photo store (`BLOB_READ_WRITE_TOKEN`, as production) | needed only if the reviewer is to list something with photos |

## The taps (checked against the built screens, 30 Nov 2026)

Journeys APP71–APP75 (`apps/app/tests/e2e/app.mjs`) walk each of these on the harness's club. Walk them again with the demo account on the review build.

- [ ] **Home** tab → **Across Luvallplay** → **From players**. Not joined yet: one sentence and **Join the Marketplace**. Joined: the four newest listings as tiles, **Browse the market** and **Sell something**.
- [ ] **Join**: a name for the Marketplace (empty uses the club feed name, if any), **I'm 18 or older**, **Read the Marketplace rules** (opens them over the form) and **I agree to the Marketplace rules**, then **Join**. Neither box can be skipped.
- [ ] **Browse** (`/market`): search, sport and category filters, the listings as photo tiles (price, title, town; the Club badge on the club's).
- [ ] **A player's listing**: price, title, condition, category, sport and town, "Sold by [name]" and the notice **"Luvallplay doesn't check sellers or items. Meet in a public place and check the item before you pay."**; then **Questions** (public; **Ask the seller**, "No phone numbers, emails or links").
- [ ] **The club's listing** ("Club tee"): the **Club** badge, "Sold by Luvallplay Demo Club", "Listed by the club. You pay the club directly; nothing goes through Luvallplay." No unverified notice.
- [ ] **More actions** (⋯) on a listing, a question and an answer → **Report listing / question / answer** (reasons include "prohibited item" and "scam"), and **Block [name]** on a player's listing.
- [ ] **I want to buy** → the sheet says "If the seller accepts, they'll get your email address, and you'll get theirs" and "You pay when you meet. No payment goes through Luvallplay." → **Send my request** → **Waiting for the seller**, with **Take back my request**. The demo sellers are made up and never accept, so the reviewer can't reach **Contact seller** with them (journey APP73 shows it: after the seller accepts, both get a `mailto:` link to the other's address).
- [ ] **Sell something** (`/market/new`): photos first, then title, price, category, condition and town; "No phone numbers, emails or links. Buyers ask questions here." comes first.
- [ ] **My profile** → **My listings**: what you sell, requests to buy (Accept, Decline, Contact buyer, Release), Renew, Mark sold, Remove.
- [ ] **My profile** → **Blocked people** (lists people blocked in the Marketplace too) and **Report a safety concern** (the safety contact). Both are shown because the demo club also has the club feed.
- [ ] **My profile** → **Delete my account**: also deletes the person's listings, photos, questions, requests and notices.

## Notes to paste (English)

> **Marketplace (user-generated listings)**
>
> Luvallplay has a small marketplace where adult players in the same club buy and sell used sport gear to each other. **No payments, shipping or checkout happen in the app**: buyer and seller arrange payment and pick-up between themselves, in person. Luvallplay takes no fee and sells nothing through it. A club can also list its own spare gear, shown with a "Club" badge.
>
> **Where it is live.** The Marketplace is switched on club by club. It is live for our pilot clubs only, and the demo account's club, [[review demo club]], is one of them, so everything below works with the demo account. Nothing in this build is dormant or unlocked by a hidden switch.
>
> **To reach it.** Sign in with [[demo email]] and the code [[demo sign-in code]]. On Home, under "Across Luvallplay", the "From players" card has a "Join the Marketplace" button. Joining asks for a name, a confirmation of being 18 or older, and agreement to the Marketplace rules. The Marketplace already holds listings from other demo players and from the club, with a question and its answer.
>
> **Adults only.** Nobody can list, ask or buy without confirming they are 18 or older. Juniors have no sign-in in Luvallplay and can't join.
>
> **Rules.** The Marketplace rules must be accepted before joining: sport gear only, as described, with your own photos; no banned items (weapons, drugs or medicine, alcohol, tobacco or vapes, animals, fakes, adult content, personal data, gift cards, vouchers or tickets); no contact details in listings, questions or answers; report what's wrong. When the rules change, everyone is asked to agree again.
>
> **Filter.** Listings, questions and answers are screened before they are saved (English and Vietnamese): banned items, abusive words, and phone numbers, emails, links and chat app names are refused. Every listing photo is checked before others see it, and a listing is shown only once all its photos are approved.
>
> **Unverified sellers.** Every player's listing carries the notice "Luvallplay doesn't check sellers or items. Meet in a public place and check the item before you pay."
>
> **Contact details.** No one's email is shown until a seller accepts a buyer's request. The request screen says so before it is sent ("If the seller accepts, they'll get your email address, and you'll get theirs"), and the buyer must send it. Only then do both see a "Contact" button that opens their own email app. There is no chat in the Marketplace.
>
> **Report and block.** Every listing, question and answer has a "More actions" (⋯) menu with Report (reasons include "prohibited item" and "scam"). The same menu on a player's listing has Block: neither person then sees the other's listings or questions, and neither can buy from the other.
>
> **Acting on reports.** Moderators aim to look at reports within 24 hours (at weekends and on public holidays it can take longer). Reports of prohibited items and scams go first. When three different established members report a listing within a day, it is hidden at once until a moderator decides. A moderator can hide or remove a listing, and pause a person's access to the Marketplace or suspend them.
>
> **Contact.** Safety concerns: [[safety contact]], also shown in the app under My profile → Report a safety concern.
>
> **Deleting an account** (My profile → Delete my account) also deletes the person's listings and their photos, questions, requests and notices. A record of whose email was given to whom (ids and a time, no email) is kept, to trace misuse.

## Play Console: where each piece goes

| Page | What to enter |
|---|---|
| App content → **App access** | The demo account and code (as for Social), and the "To reach it" paragraph above |
| App content → **Data safety** | [`data-safety.md`](./data-safety.md), "The Marketplace" |
| App content → **Content rating**, **Target audience** | [`age-rating.md`](./age-rating.md), "The Marketplace" |
| Policy → **User Generated Content** | The notes above: rules accepted before listing, filter, in-app report and block, moderation |
| Policy → **Payments** | Nothing to declare: physical goods between people, no payment in the app (the "Marketplace" paragraph). **To confirm with lane N** whether Play's form asks |

## Which rule each line answers

| Rule | Answered by |
|---|---|
| Apple 1.2: terms with no tolerance for objectionable content | "Rules" |
| Apple 1.2: a method for filtering | "Filter" |
| Apple 1.2: report, timely responses, block, contact | "Report and block", "Acting on reports", "Contact" |
| Apple 2.1: a working demo account and data | "To reach it", the review demo seed |
| Apple 2.3.1: no hidden or dormant features | "Where it is live" |
| Apple 3.1.3(e) / 3.1.5: goods consumed outside the app; no in-app purchase needed | "No payments, shipping or checkout happen in the app" |
| Apple 5.1.1: data shared only with consent | "Contact details" |
| Apple 5.1.1(v), Play account deletion | "Deleting an account" |

## Not in this build (don't mention, don't promise)

- Payments, shipping, offers or prices to negotiate in the app; fees.
- Chat or messages between buyer and seller.
- Answers on a **club's** listing: nobody can answer there yet, so the app hides questions on club listings.
- Listings from other clubs: a person sees the listings of their own clubs only. With one club (Three Wolves), that is the club's own market.

(Editing a listing, its photos' order included, is in the build since Task 7a's follow-ups: journey APP76. A change to the price, words, condition or photos makes new terms, and a waiting buyer is told.)

## Open points

- **The rules after joining.** Done since the follow-ups: My listings links to the rules (`/market/rules`). Check the link on the 1.1 build.
- **A club with the Marketplace and not the club feed** now has "Blocked people" in My profile; "Report a safety concern" is still shown with Social only. Three Wolves will have both, so the review isn't affected; a club with the Marketplace alone would be. **For the app (lane S)** before such a club goes live.
- **The response time is a published promise.** 24 hours is the plan's number. **Done:** the owner, Timba, is the Marketplace's named moderator (owner decision, 9 Dec 2026); their sign-in email must be in `PLATFORM_MODERATOR_EMAILS`.
- **The Marketplace rules** were written in Task 7a, when none existed; **the owner and counsel read them** before the first submission with the Marketplace.
- **The Vietnamese** of the screens and the rules is a first draft; a Vietnamese speaker checks it first.
- **The website's terms** gained a Marketplace paragraph beside the club feed's (30 Nov 2026); the apps' own terms and privacy policy, when written, must say the same.
