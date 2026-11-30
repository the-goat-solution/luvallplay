# Brief for counsel: the club feed's community rules (lane S)

Written 30 Nov 2026 for the company's legal counsel. It covers Social, the club feed in the players' app. Social is built on branch `claude/social-build` and is **not merged or switched on yet**. Every file path below is on that branch. Read a file with `git show origin/claude/social-build:<path>`.

This brief describes what is built. It is not legal advice. We need your answers to the questions at the end before Social is switched on for real players (gate Z in the build plan).

## In one paragraph

The club feed lets adult players share match results, rank-ups and short posts with their club. Others can give kudos and comment. There are no private messages. To join, a player must tick "I'm 18 or older" and "I agree to the community rules". The rules are ten short rules. Anyone can report a post, comment or profile, and block a person. A club's admins handle ordinary reports within 24 hours. Luvallplay's own moderators handle serious reports within 12 hours. Moderators can hide or remove content, switch a person off in one club, or suspend them from every club. A suspension survives account deletion. For child-safety reports we keep a sealed copy of the reported words.

## Where the words live

| What | File |
|---|---|
| The rules, English and Vietnamese (the text players see) | `packages/i18n/src/social.ts` (keys `rules_*`, `rule_1` to `rule_10`) |
| The rules' version and date | `packages/i18n/src/social.ts` (`RULES_VERSION = "2026-12"`, `RULES_DATE = "2026-12-01"`); `packages/core/src/social/rules.ts` (`COMMUNITY_RULES_VERSION`) |
| Report reasons, which are serious, the deadlines | `packages/core/src/social/reports.ts` |
| The moderators' page words | `packages/i18n/src/moderation.ts` |
| The public child safety standards page | `apps/site/content/legal/child-safety.en.md` (on `main` too) |
| The website terms' paragraph on the club feed | `apps/site/content/legal/terms.en.md`, line 85 (on `main` too) |
| What to do with a child-safety report | `docs/plans/store/child-safety-process.md` |
| What Social stores and what is kept | `docs/plans/store/data-safety.md` |
| Age rating answers | `docs/plans/store/age-rating.md` |
| Store reviewer notes | `docs/plans/store/social-review-notes.md` |

The Vietnamese text is a first draft. A native speaker has not checked it yet.

## The rules, word for word

From `packages/i18n/src/social.ts`, English (the source). Version 2026-12, in force from 2026-12-01.

> **Community rules**
>
> Version {version}, in force from {date}
>
> These rules cover everything you post, comment and share in the club feed, in every club on Luvallplay. We don't tolerate content or behaviour that breaks them.
>
> 1. **Be a good sport.** Respect other players, win or lose. No bullying, harassment, threats or personal attacks.
> 2. **No hate.** Nothing that attacks people for their race, ethnicity, nationality, religion, gender, sexual orientation, disability, age or any other part of who they are.
> 3. **Adults only, and children are off limits.** You must be 18 or older. Never post anything that sexualises, endangers or exploits a child. We report it to the authorities.
> 4. **No sexual content.** No nudity, sexual content or sexual messages.
> 5. **No violence or self-harm.** No threats, graphic violence, or anything that encourages self-harm. If someone seems at risk, report it.
> 6. **Your own photos, with consent.** Post only photos you took or may share, of people who agreed to be in them. Never post photos of children.
> 7. **Keep private things private.** Don't share anyone's address, phone number, email or other personal details, including your own.
> 8. **No spam, scams or selling.** No ads, chain messages, or links that ask for money, codes or passwords.
> 9. **Be honest.** Don't pretend to be someone else, and don't post scores you know are wrong.
> 10. **Report and block.** Report anything that breaks these rules from its menu. Moderators look within 24 hours, or 12 for serious reports.
>
> A moderator can hide what breaks the rules, switch the club feed off for someone in a club, or suspend them from it everywhere. When the rules change, everyone is asked to agree again.

The Vietnamese version is in the same file, under `const vi`. Rule 3's Vietnamese title reads "Chỉ người lớn, và không bao giờ đụng đến trẻ em".

### The words around joining

From `packages/i18n/src/social.ts`:

- `join_intro`: "Share your Arena games and rank-ups with your club, and see theirs. Adults only."
- `join_adult`: "I'm 18 or older"
- `join_agree`: "I agree to the community rules"
- `join_again_intro`: "The community rules have changed since you joined. Read them and agree to keep using the club feed."
- `err_adult_required`: "Tick the box to confirm you're 18 or older."
- `err_rules_required`: "Tick the box to agree to the community rules."

### The words around reporting, blocking and suspension

From `packages/i18n/src/social.ts`:

- `report_sent`: "Thanks. A moderator will look at it within 24 hours."
- `report_sent_serious`: "Thanks. Luvallplay's moderators will look at it within 12 hours."
- `report_sent_danger`: "If someone is in danger now, call your local emergency number."
- `report_details_hint`: "Only moderators read this."
- `block_body`: "You won't see each other's posts, comments or profile, and any follow between you ends. They aren't told. You can unblock them in Settings."
- `state_held`: "Only you can see this until a moderator checks it."
- `state_hidden`: "A moderator hid this. Only you can see it."
- `suspended_body`: "A moderator paused your access to the club feed after a report. While it's paused, its pages are closed to you. If you think this is a mistake, email {email}."
- `safety_body`: "If someone is in danger, call your local emergency number first. To report one post or person, use the menu on it. For anything else that worries you about a player's safety, write to Luvallplay's safety team."

### The website terms

From `apps/site/content/legal/terms.en.md`, line 85:

> One part of the apps already has its own rules: the club feed, where adult players share match results and short posts. Before joining it, every player confirms they are 18 or older and agrees to its community rules (version 2026-12). There is no tolerance for objectionable content or abusive behaviour there: no bullying, hate, sexual content, violence, anything that endangers a child, spam or scams. Anyone can report a post, comment or profile and block a person, and moderators act on reports within 24 hours, or 12 for serious ones. The rules are shown in the app, and our [child safety standards](/safety/child-safety) say how we deal with child safety.

## What the app enforces

### Joining

- Both boxes must be ticked. The server refuses a join without them.
- The 18+ answer is a **self-declaration**. We store the time it was given. We do not store a date of birth. We do not check a document.
- Juniors (under 16) have no sign-in. A guardian manages their profile. A junior profile cannot join.
- The accepted rules version is stored with its time. When the version changes, everyone must agree again before they can use the feed.

### Text filter

- Text is screened before it is saved. The word lists cover English and Vietnamese, with or without accents, and letter-for-number spellings (`packages/core/src/social/screen.ts`, `word-lists.ts`).
- Clearly abusive text is refused. Borderline text is saved as "held": only the author sees it until a moderator checks it.
- The owner reviews the word lists before switch-on.

### Photos

- The app cannot post photos yet. The server can hold a post photo.
- Every photo goes through an automated image check (Google Cloud Vision SafeSearch, when switched on). A photo that needs review keeps its post held.

### Limits

- Display name up to 40 characters. Bio up to 160. Post up to 500. Comment up to 300. Report details up to 1,000.
- At most 10 text posts a day per person. At most 5 automatic posts a day. At most 20 photos a day.

### Reports

- Every post, comment and profile has Report in its menu.
- The reporter picks one of ten reasons: spam, harassment, hate, sexual, violence, self-harm, child safety, scam, prohibited item, other. Details are optional.
- **Serious reasons:** child safety, sexual content, self-harm, violence, hate (`packages/core/src/social/reports.ts`). These go to Luvallplay's moderators only, due within 12 hours.
- **Ordinary reasons** go to the club's admins, due within 24 hours.
- Reports about a club's own owners or admins go to Luvallplay's moderators.
- An ordinary report that passes its deadline moves to Luvallplay's moderators.
- A later child-safety report about the same thing raises the open report to child safety.
- A report alone hides nothing. A moderator decides.
- The moderators get an email alert. It carries the report number, reason, deadline and a link. Never the content.
- The reporter is never named to the reported person.

### Blocks

- Blocking works both ways at once. Neither person sees the other's profile, posts or comments. Follows between them end.
- The blocked person is not told.
- Blocks are listed in Settings, with Unblock.

### What moderators can do

| Who | Can do |
|---|---|
| A club's admins (club queue, `/admin/moderation`) | Hide, restore, dismiss, switch a person off in this club |
| Luvallplay's moderators (platform queue, `/admin/platform/moderation`) | Hide, restore, remove for good, dismiss, suspend from every club (7 days, 30 days or for good), lift a suspension |

- Every action needs a recent sign-in code.
- Every action writes a row to the moderation log. The row has ids, the action, the time and an optional short note (up to 200 characters). Never the content.
- A suspension can be made longer, never shorter. It can be lifted.
- A suspension blocks the person even if they delete the account and sign up again with the same email or phone (we keep keyed fingerprints of both, not the values).
- The suspended person sees `suspended_body` above. They are not told the reason.

### Appeals

- **There is no appeal process in the app.** The suspended person is told to email the safety contact "if you think this is a mistake".
- A moderator can restore content or lift a suspension, including on a closed report. Closed reports stay visible to moderators for 14 days for this.
- The code has a reason code `appeal_upheld` for lifting a suspension (`apps/web/lib/moderation/suspensions.ts`). Nothing else about appeals is built.

### Child-safety reports

The full procedure is in `docs/plans/store/child-safety-process.md`. In short:

- Only Luvallplay's moderators see them. Never the club.
- When filed, a **sealed copy** of the reported words and the author's account id is kept (`moderation_evidence`, encrypted). It stays if the content or account is deleted.
- The moderator suspends first, hides the content, looks as little as needed, reports to the authority by hand, and records it.
- The photo of a reported post is kept if the author deletes their account.
- Reporting to an authority is done by hand. Nothing is sent automatically.

## What data is kept, and for how long

From `docs/plans/store/data-safety.md`. "Deleted" means deleted when the person deletes their account.

| Data | On account deletion | How long kept |
|---|---|---|
| Display name, bio, public id, visibility | Deleted | Until account deletion |
| 18+ answer and rules version, with times | Deleted | Until account deletion |
| Posts, comments, kudos, follows | Deleted | Until account deletion or the person deletes them |
| Blocks (both ways) | Deleted | Until unblock or account deletion |
| A club switching a person off | Deleted (a ban the person made as admin stays, without their id) | Until lifted or account deletion |
| Reports the person filed | The report stays. The reporter id and the sealed details are removed | **No end date** |
| Reports about the person | Stay. They read "content removed" | **No end date** |
| Moderation log | **Kept** (the app cannot change or delete it) | **No end date** |
| Suspensions, with keyed email and phone fingerprints | **Kept** | Until the suspension ends; the row has **no end date** |
| Child-safety sealed copy | **Kept** (the app cannot change or delete it) | **No end date. Waiting for counsel** |
| Photo of a post under a child-safety report | **Kept**, file and row | **No end date. Nobody deletes it yet. Waiting for counsel** |
| The authority's reference number | Kept outside the app by the child-safety lead | Owner decides where. Waiting for counsel on how long |

Nothing in the app deletes old reports, log rows, suspensions or evidence on a timer.

Known gaps (from the Social plan, `docs/superpowers/plans/2026-11-26-social.md`):

- A kept evidence photo is in a public store. Anyone who already has its address can still fetch it. A private store is the fix. Not built.
- A suspension made after the account was deleted holds only for that account id. The same person's next account is not caught.
- When an account is deleted and the person signs up again, blocks and club switch-offs against them do not carry over. Only suspensions do. This was a choice for erasure over safety. Keeping them would mean keeping keyed contact fingerprints longer.

## Questions for counsel

Please answer in writing. Where your answer differs from our documents, your answer wins.

**Rules and terms**

1. Are the ten rules and the closing paragraph enough as binding terms for user content? Should they sit inside the app's terms of use, or link from them?
2. Rule 3 says "We report it to the authorities." Can we promise that in every country we operate in?
3. Rule 10 and the terms publish 24 and 12 hour response times. Is that a binding promise? Should the wording be softer ("aim to")?
4. Rule 6 says "Never post photos of children." Is that right for a sports club app where junior teams exist? Is the consent wording enough?
5. Does the Vietnamese version need to be the governing text for Vietnamese players? Does it need legal review in Vietnam?

**Age**

6. Is a ticked "I'm 18 or older" box enough in New Zealand and in Vietnam? Do we need any age check beyond it?
7. Does Vietnam ask for an age label of its own (Decree 147/2024)?

**Enforcement and appeals**

8. Do we need a formal appeal process? If so, what must it include (timing, who decides, a written reason)?
9. Must we tell a person why their content was hidden or why they were suspended? Today we do not.
10. A suspension "for good" survives account deletion through keyed email and phone fingerprints. Is that lawful under the New Zealand Privacy Act 2020 and Vietnam's Decree 13/2023? Must we tell people we keep them?
11. Should blocks and club switch-offs also survive account deletion, as suspensions do?

**Child safety**

12. New Zealand: what must the company report, to whom, and how fast? Is the DIA's Digital Child Exploitation Team the right channel?
13. Vietnam: what is the reporting channel, and what does Decree 147/2024 and the child-protection law ask of the platform?
14. United States: must or should we register with NCMEC's CyberTipline? The stores refer to "relevant authorities".
15. How should we answer Play Console's Child Safety questions on complying with child-safety laws and reporting to authorities?

**Retention**

16. How long must or may we keep: reports, the moderation log, suspensions, the sealed child-safety copy, a kept photo, the authority's reference?
17. When must each be destroyed, and who may do it?
18. Is keeping a reported photo in a public store, until a private store is built, acceptable for a short time? What is the longest?

**Privacy notice**

19. The app's privacy policy is not written yet. What must it say about Social: reports being confidential, what is kept after deletion and why, the image check and its provider (Google Cloud Vision)?

## Who to send answers to

The owner. Lane S updates the rules, the child-safety process and the data-safety sheet to match.
