# Brief for counsel: the club feed's community rules (lane S)

Written 30 Nov 2026 for the company's legal counsel; brought up to date on 1 Dec 2026 with the final rules, and on 2 Dec 2026 for joining in one step (question 6). It covers Social, the club feed in the players' app. Social is merged (#284) and runs hidden: its database changes (migrations 0022 to 0027) are on production, and no club has it switched on. The 1.0 store build switches it on for one pilot club only (store plan, Task 10.6). Every file path below is on `main`.

**Status of the rules: approved by the owner (1 Dec 2026, under D4), counsel review pending (January 2027).** The rules below are the final text for 1.0. The child-safety lead and backup are named (`child-safety-process.md`), and the response times are published **as a goal, not a guarantee** ("we aim to"; "at weekends and on public holidays it can take longer"): nobody guarantees weekend cover (owner, 1 Dec 2026). This is our answer so far to question 3.

This brief describes what is built. It is not legal advice. Where your answers change what the rules promise, the rules change and everyone is asked to agree again.

## In one paragraph

The club feed lets adult players share match results, rank-ups and short posts with their club. Others can give kudos and comment. There are no private messages. To join, a player presses one button, "Agree and join", which sits directly under the statement "By joining, you confirm you're 18 or older and agree to the community rules." (since 2 Dec 2026; before that, two boxes to tick). There is no other way to join. The rules are ten short rules and four short paragraphs after them. Anyone can report a post, comment or profile, and block a person. A club's admins handle ordinary reports, and Luvallplay's own moderators see any still open after 18 hours; Luvallplay's moderators handle serious reports. We aim to act within 24 hours, or 12 for serious reports, and say it can take longer at weekends and on public holidays. Moderators can hide or remove content, switch a person off in one club, or suspend them from every club. A suspension survives account deletion. For child-safety reports we keep a sealed copy of the reported words. A person who thinks a moderator got it wrong can email the safety contact within 14 days.

## Where the words live

| What | File |
|---|---|
| The rules, English and Vietnamese (the text players see) | `packages/i18n/src/social.ts` (keys `rules_*`, `rule_1` to `rule_10`), shown by `apps/app/src/screens/social/CommunityRules.tsx` |
| The rules' version and date | `packages/i18n/src/social.ts` (`RULES_VERSION = "2026-12"`, `RULES_DATE = "2026-12-01"`); `packages/core/src/social/rules.ts` (`COMMUNITY_RULES_VERSION`) |
| Report reasons, which are serious, the deadlines | `packages/core/src/social/reports.ts` |
| What moderators can do, the suspension lengths, the 14 days to ask again, when Luvallplay's moderators see a club's report | `apps/web/lib/moderation/queue.ts` (`act`, `SUSPENSION_DAYS`, `APPEAL_DAYS`, `HANDLED_DAYS`, `PLATFORM_SEES_AT`) |
| The test that holds the rules to that code | `apps/web/tests/social-rules.test.ts` ("the community rules' times, serious reasons, …") |
| The moderators' page words | `packages/i18n/src/moderation.ts` |
| The public child safety standards page | `apps/site/content/legal/child-safety.en.md` and `.vi.md` |
| The website terms' paragraph on the club feed | `apps/site/content/legal/terms.en.md`, line 85 (live, times softened to "aim to" on 1 Dec); the draft app terms, `apps/site/content/legal/drafts/terms.en.md`, line 53 (not published yet; still says "act on reports within 24 hours" and needs the same softening before it is published) |
| What to do with a child-safety report | `docs/plans/store/child-safety-process.md` |
| What Social stores and what is kept | `docs/plans/store/data-safety.md` |
| Age rating answers | `docs/plans/store/age-rating.md` |
| Store reviewer notes | `docs/plans/store/social-review-notes.md` |

The Vietnamese text is a first draft. A native speaker has not checked it yet.

## The rules, word for word

From `packages/i18n/src/social.ts`, English (the source). Version 2026-12, in force from 2026-12-01. Final for 1.0, 1 Dec 2026. `{email}` is the safety contact, safety@luvallplay.com (the setting `SAFETY_CONTACT_EMAIL`); if the app has no contact from the server, that sentence says "write to Luvallplay's safety team" instead.

> **Community rules**
>
> Version {version}, in force from {date}
>
> These rules are for everyone in the club feed, in every club on Luvallplay. They cover everything you post, comment and write in your profile. We don't tolerate content or behaviour that breaks them.
>
> 1. **Be a good sport.** Respect other players, win or lose. No bullying, harassment, threats or personal attacks.
> 2. **No hate.** Nothing that attacks people for their race, ethnicity, nationality, religion, gender, sexual orientation, disability, age or any other part of who they are.
> 3. **Adults only. Children are off limits.** You must be 18 or older to join. Never post anything that sexualises, endangers or exploits a child. An account that does is suspended from the club feed in every club, and we report child sexual abuse material to the authorities.
> 4. **No sexual content.** No nudity, sexual content or sexual messages.
> 5. **No violence or self-harm.** No threats, graphic violence, or anything that encourages self-harm. If someone seems at risk, report it. If they are in danger now, call your local emergency number.
> 6. **Your own photos, with consent.** Post only photos you took or may share, of people who agreed to be in them. Never post photos of children.
> 7. **Keep private things private.** Don't share anyone's address, phone number, email or other personal details, including your own.
> 8. **No spam, scams or selling.** No ads, selling, chain messages, or links that ask for money, codes or passwords.
> 9. **Be honest.** Don't pretend to be someone else, and don't post scores you know are wrong.
> 10. **Report and block.** Every post, comment and profile has a More actions menu with Report and Block. The person you report is never told who reported them. A block works both ways at once: you stop seeing each other's posts, comments and profile, and they aren't told. You can unblock them in Settings.
>
> Reports about a child's safety, sexual content, violence, self-harm or hate are serious: they go to Luvallplay's own moderators. Other reports are handled by your club's admins or by Luvallplay's moderators, who also see any report still open after 18 hours. We aim to act on serious reports within 12 hours, and on other reports within 24 hours. At weekends and on public holidays it can take longer.
>
> Some words can't be posted at all, and posts or comments with certain other words are held: only you see them. A report alone takes nothing down: a moderator decides. A moderator can hide or remove what breaks the rules, switch the club feed off for someone in one club, or suspend them from it in every club for 7 days, 30 days or for good.
>
> If you think a moderator got it wrong, email {email} within 14 days of the decision. Luvallplay's moderators look again, and can put back what was hidden or lift a suspension.
>
> When the rules change, everyone is asked to agree again before using the club feed.

The Vietnamese version is in the same file, under `const vi`. Rule 3's Vietnamese title reads "Chỉ dành cho người lớn. Không bao giờ đụng đến trẻ em".

### What changed from the 30 Nov draft, and why

The version stays 2026-12: nobody has agreed to the rules on production yet (Social is on for no club there). If anyone agrees to an earlier text before this one ships, the version must go up so they are asked again.

- **Rule 3** said "We report it to the authorities" about anything that endangers a child. It now says what happens to the account (a moderator suspends it in every club, step 1 of the child-safety process) and reports **child sexual abuse material**, the same promise as the public standards page. Reporting is done by hand by the child-safety lead; question 2 still stands.
- **Rule 10** now says how to block and what a block does, and that the reporter is never named. The times moved to their own paragraph and say **which** reports are serious, matching the code's list. They are a goal ("we aim to"), with a line for weekends and public holidays (owner, 1 Dec 2026: no guaranteed weekend cover). The report-sent messages in the app say "aim to" as well.
- **The last paragraphs** are new: the word filter as it really works (held text is seen only by its author; see "Held text" below), that a report alone takes nothing down, the suspension lengths a moderator can choose, and a way to ask again.
- **Rule 5** adds the emergency number, as the report screen does. **Rule 8** adds "selling", which its title already named.

### Each promise, and the code that keeps it

| The rules say | Kept by |
|---|---|
| 18 or older to join | The only way to join is the "Agree and join" button under the 18-or-older statement (`apps/app/src/screens/social/JoinSocial.tsx`); the server refuses a join without that confirmation (`apps/web/lib/social/profiles.ts`, `adult_required`) and stores it with its time. Juniors have no sign-in of their own. A self-declaration only (question 6) |
| Moderators act on breaches | `apps/web/lib/moderation/queue.ts` `act`: hide, restore, remove, dismiss, switch off in a club (`club_ban`), suspend, lift |
| Suspended from the club feed in every club | `act("suspend")` writes a suspension with scope `all` (`suspensions.ts`); every club feed page then answers "suspended" |
| We report child sexual abuse material | **Not code.** Step 4 of `child-safety-process.md`, by the child-safety lead. The sealed evidence copy that makes it possible is code (`reports.ts`, `moderation_evidence`) |
| More actions menu with Report and Block on every post, comment and profile | `apps/app/src/components/ReportSheet.tsx` and the menus in `apps/app/src/screens/social`; `apps/web/lib/moderation/reports.ts`, `blocks.ts` |
| The reporter is never named to the reported person | No page or answer shows a report's reporter to anyone but the moderators (`reports.ts`, `queue.ts`) |
| A block works both ways at once; they aren't told; unblock in Settings | `apps/web/lib/moderation/blocks.ts` (both ways, follows end, same statement); no notice is sent; Settings lists blocks with Unblock |
| Serious reasons go to Luvallplay's moderators; others to the club's admins or Luvallplay's, who also see any still open after 18 hours; we aim to act within 12 and 24 hours | `packages/core/src/social/reports.ts` (`SERIOUS`, `REPORT_DUE_HOURS`); routing in `reports.ts`. At 75% of a report's time (`PLATFORM_SEES_AT`: 9 of 12 hours, 18 of 24) the deadlines job (`deadlines.ts`) emails Luvallplay's moderators and their page lists the report, a club's too (`platformQueue`); past its deadline a club report moves to their queue. The named lead and backup work to the goal (`child-safety-process.md`); there is no guaranteed weekend cover |
| Some words can't be posted; others are held and only you see them | `packages/core/src/social/screen.ts` (`reject`, `hold`); posts and comments save `held` and show only to their author (`posts.ts`, `comments.ts`, `feed.ts`); a profile's words are refused instead |
| A report alone takes nothing down | `reports.ts`: no report, or number of reports, hides anything |
| Hide or remove; switch off in one club; suspend for 7 days, 30 days or for good | `queue.ts` `act`, `SUSPENSION_DAYS = [7, 30]` and "for good" (`days: null`) |
| Email within 14 days; Luvallplay's moderators can put back what was hidden or lift a suspension | `APPEAL_DAYS = 14`. Handled reports stay on the moderators' pages for `HANDLED_DAYS = 30`, so an appeal sent on day 14 and read days later can still be acted on; `restore` (hidden only) and `unsuspend` still work on a closed report (`AFTERWARDS` in `queue.ts`); the mailbox is read by the lead and backup |
| When the rules change, everyone agrees again | `COMMUNITY_RULES_VERSION`; the app sends anyone with an older version back to Join (`err_rules_outdated`) |

`apps/web/tests/social-rules.test.ts` fails if the hours, the serious reasons, the suspension lengths, the 14 days or what can be undone change in the code without the rules changing too; if the handled list doesn't run at least two weeks past the 14 days; or if any Social text gives a time without "aim". The site's tests require "aim to" wherever a published notice gives a time for reports.

### What the rules deliberately don't promise

- **A time for an appeal answer**, or a written reason. Nothing in the app tracks an email (questions 8 and 9).
- **That a removed post can come back.** Remove is for good: `restore` works on hidden content only.
- **That a club switch-off can be lifted.** There is no "lift" for it in the app (`club_unban` is in the action list but nothing does it).
- **A guaranteed response time.** The hours are a goal; it can take longer at weekends and on public holidays.
- **That held text is released or checked.** Nobody but its author sees a held post or comment, so nobody else can report it, no moderator page lists it, and no action makes it visible. The app's words say so. See "Held text" below.
- **That a suspension follows a new account.** It does (keyed email and phone fingerprints) only for the same email address or verified phone number, and only with `CONTACT_INDEX_KEYS` set (a launch requirement; the key `index-1` is never dropped). The public standards page says "signs up again with the same email address or phone number"; the rules don't mention it.

### The words around joining

Since 2 Dec 2026 joining is one screen with one button (`apps/app/src/screens/social/JoinSocial.tsx`): the display name, the ten rules by title with a link that opens the full rules, then this statement directly above the button. The full rules end with the same statement and button. Pressing Enter in the name field does not join. There are no boxes to tick any more.

From `packages/i18n/src/social.ts`:

- `join_intro`: "Share your games with your club, and see theirs. Adults only."
- `join_consent` (the statement, above the button): "By joining, you confirm you're 18 or older and agree to the community rules." Vietnamese: "Khi tham gia, bạn xác nhận mình từ 18 tuổi trở lên và đồng ý với quy tắc cộng đồng."
- `join_agree_button` (the button): "Agree and join". Vietnamese: "Đồng ý và tham gia"
- `join_again_intro`: "The community rules have changed since you joined. Read them and agree to keep using the club feed."
- `join_again_consent` (agreeing to changed rules, above "Agree and continue"): "By continuing, you confirm you're 18 or older and agree to the community rules as they are now." Vietnamese: "Khi tiếp tục, bạn xác nhận mình từ 18 tuổi trở lên và đồng ý với quy tắc cộng đồng hiện hành."
- `err_adult_required` (only if a join reaches the server without the confirmation): "You need to be 18 or older to join."
- `err_rules_app_old` (the server has newer rules than the app on the phone shows, so the app's agreement is refused): "The community rules have changed since this version of the app. Update the app to read the new rules and agree to them."

### The words around reporting, blocking and suspension

From `packages/i18n/src/social.ts`:

- `report_sent`: "Thanks. We aim to have a moderator look at it within 24 hours."
- `report_sent_serious`: "Thanks. Luvallplay's moderators aim to look at it within 12 hours."
- `report_sent_danger`: "If someone is in danger now, call your local emergency number."
- `report_details_hint`: "Only moderators read this."
- `block_body`: "You won't see each other's posts, comments or profile, and any follow between you ends. They aren't told. You can unblock them in Settings."
- `state_held`: "Only you can see this: it has words or a photo we don't show in the club feed."
- `compose_held`: "Posted, but only you can see it: it has words we don't show in the club feed."
- `state_hidden`: "A moderator hid this. Only you can see it."
- `suspended_body`: "A moderator paused your access to the club feed after a report. While it's paused, its pages are closed to you. If you think this is a mistake, email {email}."
- `safety_body`: "If someone is in danger, call your local emergency number first. To report one post or person, use the menu on it. For anything else that worries you about a player's safety, write to Luvallplay's safety team."

### The website terms

From `apps/site/content/legal/terms.en.md`, line 85:

> One part of the apps already has its own rules: the club feed, where adult players share match results and short posts. Before joining it, every player confirms they are 18 or older and agrees to its community rules (version 2026-12). There is no tolerance for objectionable content or abusive behaviour there: no bullying, hate, sexual content, violence, anything that endangers a child, spam or scams. Anyone can report a post, comment or profile and block a person, and moderators aim to act on reports within 24 hours, or 12 for serious ones (at weekends and on public holidays it can take longer). The rules are shown in the app, and our [child safety standards](/safety/child-safety) say how we deal with child safety.

## What the app enforces

### Joining

- Joining takes the one "Agree and join" button, directly under the statement that the person is 18 or older and agrees to the rules (since 2 Dec 2026; there were two boxes to tick before). The app sends the confirmation and the rules version it shows; the server refuses a join without the confirmation, or with another version than the one in force.
- The 18+ answer is a **self-declaration**. We store the time it was given. We do not store a date of birth. We do not check a document.
- Juniors (under 16) have no sign-in. A guardian manages their profile. A junior profile cannot join.
- The accepted rules version is stored with its time. When the version changes, everyone must agree again before they can use the feed.

### Text filter

- Text is screened before it is saved. The word lists cover English and Vietnamese, with or without accents, and letter-for-number spellings (`packages/core/src/social/screen.ts`, `word-lists.ts`).
- Clearly abusive text is refused. Borderline text in a post or comment is saved as "held": only the author sees it. Borderline text in a display name or bio is refused.
- **Held text.** Only its author sees held text, so nobody else can report it; no moderator page lists it, and no moderator action makes it visible (restore works on hidden content only). So held text stays seen by its author only, for good. The rules and the app's own lines under it (`state_held`, `compose_held`) say exactly that; a test fails if a held line promises a moderator's check.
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
- From 18 of its 24 hours (75%), a club's open report is also listed on Luvallplay's moderators' page, when the deadlines job emails them about it. It stays in the club's queue too; whichever side acts first closes it, and the other is then told it is closed.
- An ordinary report that passes its deadline moves to Luvallplay's moderators.
- The hours are deadlines in the code and a goal in what we publish: no guaranteed cover at weekends and on public holidays.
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
- A suspension blocks the person even if they delete the account and sign up again with the same email address or verified phone number (we keep keyed fingerprints of both, not the values). This needs the setting `CONTACT_INDEX_KEYS`, a launch requirement; without it a suspension holds for the one account only.
- The suspended person sees `suspended_body` above. They are not told the reason.

### Appeals

- **There is no appeal process in the app.** The rules tell everyone to email the safety contact (safety@luvallplay.com) within 14 days of a decision they think is wrong. The suspended person is told to email it "if you think this is a mistake".
- The mailbox is read by the child-safety lead and the backup, who are Luvallplay's moderators. No time is promised for an answer, and no written reason.
- A moderator can restore hidden content or lift a suspension, including on a closed report. Closed reports stay listed for 30 days for this (`HANDLED_DAYS`), well past the 14 days the rules give to ask (`APPEAL_DAYS`), so an appeal sent on the last day can still be acted on when it is read. Removed content can't be restored, and a club switch-off can't be lifted in the app.
- Lifting a suspension from the page records the reason code `lifted`. The code also accepts a reason code `appeal_upheld` (`apps/web/lib/moderation/suspensions.ts`), but no page uses it yet. Nothing else about appeals is built.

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

1. Are the ten rules and the four paragraphs after them enough as binding terms for user content? Should they sit inside the app's terms of use, or link from them? (The draft app terms, `apps/site/content/legal/drafts/terms.en.md`, describe the club feed and link to the standards page.)
2. Rule 3 says "we report child sexual abuse material to the authorities", as the public standards page does. It is done by hand, by the child-safety lead. Can we promise that in every country we operate in?
3. The rules, the standards page and the terms publish 24 and 12 hour response times. **Done on our side (owner, 1 Dec 2026):** they are worded as a goal, "we aim to act … within 12 hours … within 24 hours", with "at weekends and on public holidays it can take longer", because nobody guarantees weekend cover. Is that wording enough to keep them from being read as a binding promise, while still meeting Apple's "timely responses" (guideline 1.2)?
4. Rule 6 says "Never post photos of children." Is that right for a sports club app where junior teams exist? Is the consent wording enough?
5. Does the Vietnamese version need to be the governing text for Vietnamese players? Does it need legal review in Vietnam?

**Age**

6. Instead of a ticked box, joining is now a statement directly above one button. English: "By joining, you confirm you're 18 or older and agree to the community rules." and the button "Agree and join". Vietnamese: "Khi tham gia, bạn xác nhận mình từ 18 tuổi trở lên và đồng ý với quy tắc cộng đồng." and the button "Đồng ý và tham gia". Is that wording, with the button, enough as the age confirmation and as acceptance of the rules in New Zealand and in Vietnam, or do we need separate ticked boxes again? Do we need any age check beyond it?
7. Does Vietnam ask for an age label of its own (Decree 147/2024)?

**Enforcement and appeals**

8. Do we need a formal appeal process? If so, what must it include (timing, who decides, a written reason)? Today the rules offer an email within 14 days of the decision, with no promised time for the answer. Is a 14-day limit to ask acceptable?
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

19. The app's privacy policy is drafted (`apps/site/content/legal/drafts/privacy.en.md`, not published; it waits for the owner and you). What must it say about Social: reports being confidential, what is kept after deletion and why, the image check and its provider (Google Cloud Vision)?

## Who to send answers to

The owner. Lane S updates the rules, the child-safety process and the data-safety sheet to match.
