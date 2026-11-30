# Marketplace: notes for the store reviewers (lane S)

Text for **App Store Connect → App Review Information → Notes** and **Play Console → App content → App access**, for a build that has the Marketplace in it. The owner pastes it; nothing here is submitted by CI. It goes beside [`social-review-notes.md`](./social-review-notes.md), which covers the club feed, the demo account and how the reviewer signs in. The demo account, the sign-in code and the review deployment are the same for both, so read that file first.

**Before pasting, check every line against the build being submitted.** Written 30 Nov 2026 from the screens as built (Marketplace plan Task 7a: Home's "From players", the `/market` pages) and the review demo seed (Task 7b). A line about something the reviewer can't find in the build must come out: a review note that describes a missing feature is a rejection under 2.1.

Blanks to fill are marked `[[like this]]`. Items marked **OWNER** are settings or decisions only the owner has.

## What to fill in first

| Blank | Where it comes from |
|---|---|
| `[[demo email]]`, `[[demo sign-in code]]` | As in [`social-review-notes.md`](./social-review-notes.md). **The fixed review code is still needed** (that file's "How the reviewer signs in") |
| `[[review demo club]]` | "Luvallplay Demo Club", made by `apps/web/scripts/db/seed-review-demo.mjs`. Its id is what the seed prints as `MARKET_PILOT_TENANTS` (and `SOCIAL_PILOT_TENANTS`) |
| `[[safety contact]]` | `SAFETY_CONTACT_EMAIL`, as for Social. **OWNER** |

## The demo data (OWNER)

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
> **Acting on reports.** Moderators look at reports within 24 hours. Reports of prohibited items and scams go first. When three different established members report a listing within a day, it is hidden at once until a moderator decides. A moderator can hide or remove a listing, and pause a person's access to the Marketplace or suspend them.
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
- Editing a listing or reordering photos in the app (a seller removes and lists again; Admin edits the club's listings).
- Listings from other clubs: a person sees the listings of their own clubs only.

## Open points

- **The rules after joining.** In this build the Marketplace rules are shown in full only on the Join screen ("Read the Marketplace rules"); the Sell form and the question box repeat the contact rule. Apple 1.2 asks for the terms to be agreed, which Join does; a "Marketplace rules" link in Browse or My listings would make them easy to find again. **For the app (lane S)**, a small follow-up.
- **A club with the Marketplace and not the club feed** has no "Report a safety concern" or "Blocked people" in My profile (both are Social's). The demo club has both, so the review isn't affected; a pilot club with the Marketplace alone would be. **For the app (lane S)** before such a club goes live.
- **The response time is a published promise.** 24 hours is the plan's number; the named moderator is the owner's decision at gate Z. Don't paste it until someone is on the rota.
- **The Marketplace rules** were written in Task 7a, when none existed; **the owner and counsel read them** before the first submission with the Marketplace.
- **The Vietnamese** of the screens and the rules is a first draft; a Vietnamese speaker checks it first.
- **The website's terms** gained a Marketplace paragraph beside the club feed's (30 Nov 2026); the apps' own terms and privacy policy, when written, must say the same.
