# Social: notes for the store reviewers (lane S)

> **Superseded for 1.0 (2 Dec 2026).** The notes that are sent to Apple are the "App Review notes" block of [`docs/store/app-store-en.md`](../../store/app-store-en.md): the reviewer signs in with the fixed review code to the real launch club (decision D2), not to a separate demo club; posts can carry photos; a post can be for the author's club or for everyone on Luvallplay; and the app calls the feature Community. Where this page says otherwise, that file wins. It is kept for the reasoning behind each answer.

Text for **App Store Connect → App Review Information → Notes** and **Play Console → App content → App access** (and the "Notes" box of a release). The owner pastes it; nothing here is submitted by CI. It sits beside lane N's listing pack ([`docs/store/`](../../store/README.md)) and covers Social only.

**Before pasting, check every line against the build being submitted.** First written 27 Nov 2026 ahead of the screens; brought up to date on 30 Nov 2026 with the screens as built (Social plan Tasks 8a–8c: the Club feed card on the new Home, the `/community` pages) and the review demo seed (Task 9). A line about something that isn't in the build must come out: a review note that describes a feature the reviewer can't find is a rejection under 2.1.

Blanks to fill are marked `[[like this]]`. Items marked **OWNER** are settings or decisions only the owner has.

## What to fill in first

| Blank | Where it comes from |
|---|---|
| `[[demo email]]` | The demo account the seed makes (`apps/web/scripts/db/seed-review-demo.mjs`, `--demo-email`; default `app.reviewer@review.example`). **OWNER**: see "How the reviewer signs in" |
| `[[demo sign-in code]]` | **Doesn't exist yet.** See "How the reviewer signs in". **OWNER** |
| `[[review demo club]]` | "Luvallplay Demo Club", the club the seed makes. Its id is what the seed prints as `SOCIAL_PILOT_TENANTS` |
| `[[safety contact]]` | **safety@luvallplay.com** (filled in below; owner, 1 Dec 2026). The value of the setting `SAFETY_CONTACT_EMAIL`, read by the child-safety lead and the backup ([`child-safety-process.md`](./child-safety-process.md)). The same address goes in Play Console → App content → Child safety; the app shows it on My profile → "Report a safety concern" and in the community rules, and `/safety/child-safety` on luvallplay.com shows it |
| `[[standards page]]` | `https://luvallplay.com/en/safety/child-safety` once the site is live at that address. **OWNER CHECK** the live URL |

## The review deployment and the demo data (OWNER)

The seed makes, on a database copy, a club with Social on, seven made-up members on `@review.example` (a reserved domain: nothing can be delivered there) with their posts, match results, a rank-up, comments and kudos, and the demo account: a member of the club, **not yet in Social**, so the reviewer goes through Join (18+ and the community rules) like anyone else. It is a dry run unless given `--apply`; running it again changes nothing; `--remove --apply` takes away the club, its people and whatever the reviewers did with it (posts, comments, kudos, blocks, reports). It sends nothing. It refuses production unless Phase 3 step 11 is live and it is given `--production-ok-step-11-live`, and then only after the owner approves the run, as `seed-five-foxes.mjs` does ([`five-foxes-test-club.md`](../five-foxes-test-club.md) has the same steps: a branch, the copy marker, a dry run, `--apply`). If a reviewer deletes the demo account, the next `--apply` makes it again with the same address.

**Which deployment.** A deployment answers the app's club endpoints only for its own club (`TENANT_SLUG`): journey APP70 proved that the demo club works on a deployment serving it and not through the Three Wolves deployment (its `/clubs/review-demo/config` and `/me` answer 404 there). So the deployment App Review's build talks to needs:

| Setting | Value |
|---|---|
| `TENANT_SLUG` | `review-demo` |
| `CLUB_SETTINGS_SOURCE` | `database` (the built-in settings are Three Wolves') |
| `SOCIAL_PILOT_TENANTS` | the id the seed prints (the demo club only) |
| `SAFETY_CONTACT_EMAIL`, `PLATFORM_MODERATOR_EMAILS`, `MODERATION_KEKS` | as in production: reports must reach a person within the times below |
| `CONTACT_INDEX_KEYS` | as in production, green on the System check. It keeps a suspension in force when the person signs up again with the same email address or phone number. **Never drop `index-1`** from the list (rows made under it can't be re-indexed). The same holds for the production switch-on ([`child-safety-process.md`](./child-safety-process.md), "Settings Social needs") |
| its database | the one the seed ran on |

**OWNER, with lanes N and T: decide which build App Review gets.** The app's home API host is fixed in the build (`VITE_API_BASE`). Either the build submitted for review talks to a review deployment set up as above, or production serves the demo club once it can serve more than one club (Phase 3 step 11 and the API serving several clubs), and the seed runs there with `--production-ok-step-11-live`. Until one of these is true, Social can't be shown to App Review and shouldn't be described in the notes.

## How the reviewer signs in (OWNER)

The app signs in with a 6-digit code sent by email (valid 10 minutes), or Sign in with Apple. **There is no fixed review code in the code.** Build plan §4.3 ("2.1 Completeness") asks for "a review demo account with a fixed sign-in code that only works for that address"; it is a production sign-in setting, so it is the owner's decision and a change of its own, reviewed for security (one address, only where it is switched on, the code kept as a secret, still counted by the sign-in limits). It was not built here.

Until it is: the demo address must be a mailbox someone can read (`--demo-email`), and a code has to reach the reviewer within 10 minutes of their asking, which App Review can't wait for. Sign in with Apple doesn't help: a reviewer's own Apple ID makes a new account that isn't in the demo club. **So the fixed code is needed before Social is submitted.**

## The taps (checked against the built screens, 30 Nov 2026)

Each was walked by a journey (`apps/app/tests/e2e/app.mjs`): APP70 with the demo account, APP62–APP69 for the rest. Walk them again on the review build.

- [ ] **Home** tab → the **"Your club"** area → the **Club feed** card. Not joined yet: one sentence and **Join**. Joined: the newest posts and **Open feed**.
- [ ] **Join** (`/community/join`, one screen since 2 Dec 2026): **Display name** (filled in as first name and last initial, changed right there), **The community rules, in short** (the ten rules by title) with **Read the community rules** (the full rules, over the screen), then the statement "By joining, you confirm you're 18 or older and agree to the community rules." directly above the one button, **Agree and join**. There is no way to join without pressing that button: Enter (Done) in the name only checks the name, and the full rules end with the same statement and button. Who sees your posts starts as **Club members** (changed later in the feed's own profile).
- [ ] **Club feed** (`/community`): newest first, match results with their scores, rank-ups, posts; **Share something with your club** and **Post**; kudos and comments on each post; **Community rules** at the foot of the page (`/community/rules`).
- [ ] **More actions** (⋯) on every post, comment and profile → **Report** (pick a reason, then **Send report**; details optional) and **Block [name]**; on your own items, **Delete**. After a report, **Block [name] too** is offered.
- [ ] **My profile** (the round initials at the top right of every screen; not the feed's own "My profile" button, which opens the person's feed profile) → **Blocked people** → **Show the people you blocked** → **Unblock**.
- [ ] **My profile** → **Report a safety concern**: the safety email and **Our child safety standards** (the public page).
- [ ] **My profile** → **Delete my account**.

## Notes to paste (English)

> **Social (user-generated content)**
>
> Luvallplay has a club feed for adult players: a profile, follows, a feed of match results, rank-ups and short posts, with kudos and comments. It has no private messages.
>
> **Where it is live.** The club feed is switched on club by club. It is live for our pilot clubs only, and the demo account's club, [[review demo club]], is one of them, so everything below works with the demo account. Players in other clubs don't see it at all until their club is added. Nothing in this build is dormant or unlocked by a hidden switch.
>
> **To reach it.** Sign in with [[demo email]] and the code [[demo sign-in code]]. On Home, under "Your club", the Club feed card has a Join button. Joining is one screen: a display name, the community rules in short with a link to the full rules, and one button, "Agree and join", directly under the statement "By joining, you confirm you're 18 or older and agree to the community rules." There is no other way to join. The feed already holds posts, match results and comments from other demo players.
>
> **Adults only.** Nobody can join the club feed without confirming they are 18 or older: the only way to join is the "Agree and join" button under that statement, and the server refuses a join without the confirmation. It is stored with its time. Children never have a sign-in in Luvallplay: a junior's profile is managed by a guardian's account and can't join. The age rating is set to match (17+).
>
> **Terms.** The community rules must be accepted before joining and can't be skipped. They forbid objectionable content and abusive behaviour, with no tolerance for it. They are always available at the foot of the feed. When the rules change, everyone is asked to agree again.
>
> **Filter.** Text is screened before it is saved (English and Vietnamese, with or without accents, and letter-for-number spellings). Clearly abusive text is refused; borderline text in a post or comment is saved but shown only to its author, never to anyone else.
>
> **Report.** Every post, comment and profile has a "More actions" (⋯) menu with Report. Pick a reason, add details if you want, and send.
>
> **Block.** The same menu has Block. It works both ways and at once: neither person sees the other's profile, posts or comments, and neither can follow the other. Blocked people are listed under My profile (the initials at the top right) → Blocked people, with Unblock.
>
> **Acting on reports.** Reports about child safety, sexual content, self-harm, violence or hate go to Luvallplay's own moderators. Other reports go to the club's admins (to Luvallplay's moderators when they are about the club's own admins), and Luvallplay's moderators see any that is still open after 18 hours. We aim to act on serious reports, including anything about a child's safety, within 12 hours, and on other reports within 24 hours; at weekends and on public holidays it can take longer. Moderators are emailed when a serious report is filed and when any report nears its deadline. A moderator can hide or remove the content, switch the club feed off for a person in one club, or suspend them from it everywhere. A suspension stays if the person deletes the account and signs up again with the same email address or phone number. The community rules publish these times and tell people how to ask for a decision to be looked at again.
>
> **Contact.** Safety concerns: safety@luvallplay.com, also shown in the app under My profile → Report a safety concern. Our child-safety standards: [[standards page]].
>
> **Deleting an account** (My profile → Delete my account) also deletes the person's club feed profile, posts, comments, kudos and follows.

## Play Console: where each piece goes

| Page | What to enter |
|---|---|
| App content → **App access** | "All or some functionality is restricted" → the demo account and code, and the "To reach it" paragraph above |
| App content → **Child safety** (Child Safety Standards policy) | Standards URL: `[[standards page]]`. Contact: `safety@luvallplay.com`. In-app reporting: Yes (More actions → Report → "A child's safety"). The questions about complying with child-safety laws and reporting to authorities: **to confirm with counsel** before answering ([`child-safety-process.md`](./child-safety-process.md)) |
| App content → **Data safety** | [`data-safety.md`](./data-safety.md) |
| App content → **Content rating**, **Target audience** | [`age-rating.md`](./age-rating.md) |
| Policy → **User Generated Content** | Covered by the notes above: terms accepted before posting, in-app report and block, moderation, and a way to remove abusive people |

## Which rule each line answers

| Rule | Answered by |
|---|---|
| Apple 1.2: terms with no tolerance for objectionable content | "Terms" |
| Apple 1.2: a method for filtering | "Filter" |
| Apple 1.2: a mechanism to report, and timely responses | "Report", "Acting on reports" |
| Apple 1.2: the ability to block abusive users | "Block" |
| Apple 1.2: published contact information | "Contact" |
| Apple 2.1: a working demo account and data | "To reach it", the review demo seed |
| Apple 2.3.1: no hidden or dormant features | "Where it is live" |
| Apple 5.1.1(v), Play account deletion | "Deleting an account" |
| Play Child Safety Standards | "Contact", the standards page |

## Not in this build (don't mention, don't promise)

- Private or direct messages in the club feed.
- **Photo posts from the app.** The composer posts words only (Task 8c: the upload waits on the photo store's handshake). A photo post made elsewhere would show its picture, but the reviewer can't make one, so the notes don't mention photos.
- Profile photos: people are shown by display name and their account profile picture (checked for explicit content when uploaded, reportable from the player card), or initials when they have none or are hidden from the leaderboard.
- Cross-club challenges, and automatic posts for new gallery photos (deferred; build plan §8 item 3).
- The Marketplace: its notes are [`marketplace-review-notes.md`](./marketplace-review-notes.md), pasted beside these when it is in the build.

## Open points

- **The response times are published as a goal.** 24 hours and 12 hours, decided by the owner on 1 Dec 2026 with a named child-safety lead and backup ([`child-safety-process.md`](./child-safety-process.md)), worded "we aim to", with "at weekends and on public holidays it can take longer": nobody guarantees weekend cover. They are on the standards page, in the website terms and in the community rules. `PLATFORM_MODERATOR_EMAILS` must hold both people's sign-in emails before this is pasted (store plan Task 10.1).
- **Real names.** The notes say nothing of real names because the club feed never shows them: people appear by the display name they chose and a random id.
- **Between review rounds,** `--remove --apply` then `--apply` puts the demo back as new (the reviewer's blocks, reports and posts go; the demo account is again not joined). A report a moderator acted on is kept (the moderation log is append-only), and then `--remove` stops and says so.
- **The Vietnamese** of the screens and the rules is a first draft; a Vietnamese speaker checks it before a Vietnamese listing mentions the club feed.
