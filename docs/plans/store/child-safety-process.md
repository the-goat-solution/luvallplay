# When a child-safety report arrives: who does what (lane S)

The process behind the public standards page (`/safety/child-safety` on luvallplay.com) and the answer to "who reports to the authority, and how" (Social plan, Task 7). It covers a report filed with the reason **`child_safety`** on a post, a comment or a profile (later a listing or a question), and anything a moderator finds that belongs under it whatever reason was picked.

**This is an operating procedure, not legal advice.** Every line marked **counsel** must be confirmed in writing before Social is switched on for real players (gate Z, build plan §8). Where counsel's answer differs from this page, counsel's answer wins and this page is changed.

## Who

| Role | Who | Notes |
|---|---|---|
| **Child-safety lead** (the named moderator) | **Kim Pham** (owner decision, 1 Dec 2026) | A platform moderator: their sign-in email is in `PLATFORM_MODERATOR_EMAILS`. They read the safety mailbox, **safety@luvallplay.com** (`SAFETY_CONTACT_EMAIL`) |
| **Backup** | **The owner** (owner decision, 1 Dec 2026) | Covers the lead's leave and nights where they can. Nobody guarantees weekend or public-holiday cover (owner, 1 Dec 2026), so the 12 hours is a goal, not a guarantee. Reads safety@luvallplay.com too. Their sign-in email must be in `PLATFORM_MODERATOR_EMAILS` as well (store plan Task 10.1: check it holds both) |
| **Owner** | The company's owner | Told of every child-safety report the same day. Decides anything this page doesn't cover |
| **Club owners, admins and coaches** | **Nobody.** | A child-safety report never goes to a club and is never visible in a club's queue. The club is not told who was reported or who reported |

Only a platform moderator handles these reports. The code holds that line: a serious report can only be in the platform queue (a database check on `content_reports`), and its alert goes to `PLATFORM_MODERATOR_EMAILS` through its own sender, never to a club's alert list.

## The clock

- **Due within 12 hours** of the report (`REPORT_DUE_HOURS.serious`). The deadlines job emails the platform moderators at 75% of the time (9 hours). "Handled" means steps 1 to 4 below are done, not that the matter is closed.
- A second report about the same thing with the reason `child_safety` raises the open report to child safety; nothing is lost behind an earlier "spam".
- The response times are published: on the standards page (`/safety/child-safety`), in the in-app community rules, in the website terms and in the store notes. They are **a goal, not a guarantee** (owner, 1 Dec 2026): "We aim to act on serious reports, including anything about a child's safety, within 12 hours, and on other reports within 24 hours. At weekends and on public holidays it can take longer." **12 hours** for serious reports (child safety, sexual content, violence, self-harm, hate), **24 hours** for every other report. The numbers still set the code's deadlines and alerts.
- A club's report that is still open at 75% of its time (**18 of its 24 hours**) is listed on Luvallplay's page too, at the same moment the deadlines job emails the platform moderators about it. It stays in the club's queue as well; whichever side acts first closes it. Past its deadline it moves to Luvallplay's queue.
- Emails to safety@luvallplay.com have no clock in the app: the deadlines job only sees reports filed in the app. The standards page says who reads the mailbox but promises no time for an email. A child-safety concern that arrives by email is handled with these steps, as soon as it is read.

## What the system has already done

When the report was filed, in the same statement:

- A **sealed evidence copy** was written to `moderation_evidence`: the reported words as they were at that moment, and the author's account id. It is sealed with `MODERATION_KEKS`, bound to that report, and never stored in plain text.
- It **stays** when the content is edited or deleted, and when the author deletes their account.
- If `MODERATION_KEKS` isn't set, no copy can be kept: the report is still taken, and the System check page shows the key red. **A missing key is an incident: tell the owner at once.**
- Nothing was hidden and nobody was suspended. A report alone never does that; a moderator decides.

## Steps

**1. Suspend first, then look.** Before opening anything, suspend the reported account across all clubs: Admin → Club → **Moderation (all clubs)** (`/admin/platform/moderation`), the report's row, choose **30 days**, **Suspend from every club**. It can be made permanent later (suspend again with **For good**: a longer suspension is added, never shortened) or lifted (**Lift the suspension**, on the report's row under "Handled in the last 30 days"). The button needs a sign-in code from the last five minutes. The suspension closes Social and the Marketplace (scope `all`) and works even when the person has deleted their account: it uses the account id the sealed copy kept. This stops further contact while you work. The person is not told why. If the report is plainly mistaken (see step 5), lift the suspension the same day.

**2. Hide the content.** Use **Hide**, not Remove, until step 4 is done: hiding takes it out of every feed at once and keeps the row and any photo file where the authority may need them. (Confirmed in Task 7: **Remove** changes the post's state only and never deletes the stored photo file either, so a removed post's file is still there for the authority. The author deleting the post themselves does delete the file: decision 8.)

**3. Look at as little as needed.** A serious report's content is folded away until you choose to look (**Show the content**), and the sealed copy is folded under **The sealed copy kept when it was reported**; it is opened only on the platform page, for the moderator viewing it, and never in a log, an export or the audit log. Open the evidence copy only if the report's reason and the surrounding facts don't already tell you what to do. One person looks, once. See "Never" below.

**4. Report to the authority.** The child-safety lead makes the report, the same day, and writes down the reference number they are given.

| Where the people or the club are | Report to | Status |
|---|---|---|
| **New Zealand** | The Department of Internal Affairs' **Digital Child Exploitation Team** (the DIA's online report form for child sexual abuse material). If a child is in danger now, **111** (Police) first | The channel is the plan's. **Counsel**: what the company must report, how fast, and what it must keep and for how long |
| **Vietnam** | **To confirm with counsel.** The build plan names no channel. (The public standards page gives players the police number 113 and the national child protection line 111; that is advice to the public, not the company's reporting route) | Open. Also for counsel: what Decree 147/2024 and the child-protection rules ask of the platform |
| **United States, or because a store asks** | **To confirm with counsel:** whether a report to NCMEC's CyberTipline is required or expected of this company (the stores' child-safety policies refer to reporting to "relevant authorities") | Open |
| Anywhere else | Ask counsel before acting, the same day | |

Give the authority what it asks for, through the channel it gives. The sealed evidence copy and the stored file are handed over only to the authority, and only by the child-safety lead.

**5. Decide and record.** After the authority has been told (or has said no report is needed):

- Confirmed or likely: make the suspension **permanent** (scope "all"). The suspension carries keyed fingerprints of the person's email and phone, so deleting the account and signing up again stays suspended.
- Mistaken (for example an ordinary team photo of adults, reported under the wrong reason): lift the suspension, restore the content, dismiss the report with a short reason.
- Unclear: keep the suspension, ask the owner.

**6. Tell the reporter** only that the report was received and acted on. Never what was found, or what happened to the other person.

**7. Tell the owner** the same day: that a report came in, what was done, the authority's reference.

## Never

- **Never view, download, screenshot, copy or forward the material beyond what steps 3 and 4 need.** Not to a colleague, not to the owner, not to the club, not to yourself. Not into email, chat, a ticket, or this repository.
- **Never tell the reported person** that they were reported for this, that an authority was told, or who reported them. Don't warn them, question them or ask them to explain.
- **Never tell the club** or anyone in it.
- **Never delete** the evidence copy, the report, or the stored file while the matter is open. The app's own database role can't change or delete `moderation_evidence` or `moderation_actions`.
- **Never investigate** beyond this page (no searching for the child, no contacting families). That is the authority's work.
- **Never put the content, names or details in a log, an export, an audit row or an alert email.** Alerts carry a reason and a link only.

## The record

Every action above writes one row to **`moderation_actions`**: who acted (the moderator's account id), on what (type and id), which action (`hide`, `suspend`, `remove`, `restore`, `unsuspend`, `dismiss`), a short reason of at most 200 characters (the **Note for the log** box on the row), the report, and the time set by the database. Rows are append-only: the app's database role can insert and read them and can't update or delete them. The admin audit log gets one row too, naming only the report and the action (`moderation.suspend`, `report:<id>`): never the content, the reporter's words or the note.

In the reason, write codes, not content: for example `child_safety: suspended pending authority`, `child_safety: reported to DIA, ref <number>`, `child_safety: mistaken report, restored`.

Kept outside the app, by the child-safety lead, in the company's own restricted store (**owner decision: where**): the authority's reference number, the date and channel of the report, and any instruction the authority gave. **Counsel**: how long each of these, the evidence copy and the suspension record must be kept, and when they must be destroyed.

## When the reported person deletes their account

Deleting an account deletes the person's posts, comments and photos. It does **not** delete what a child-safety report needs:

- The sealed evidence copy, the report and the action log stay (the app can't delete them).
- **The photo of a reported post stays too, file and row.** The evidence copy holds the photo's address, not the picture, so the file is the evidence. The post is deleted; the photo's row in `player_photos` is kept, marked deleted (nothing in the app shows it) and marked with the report it is kept for (`caption` = `retained-evidence:report:<id>`). The account deletion logs the photo ids, nothing else. This holds for every child-safety report that has an evidence copy, open or closed.
- **Who deletes a kept file, and when: nobody yet.** Nothing in the app removes it. It is removed by hand, by the child-safety lead, after the authority has what it needs and the retention period has passed. **Retention period: ______ (counsel, decision 4).**
- **Open: the kept file's address still works.** The photo store is public: anyone who already has the file's address can still fetch it, although no page shows it. The proper fix is to move a kept file to a private store when it is kept, and delete the public one. **Not built.** Until it is, the lead removes the public file as soon as the authority has its copy, or sooner if the authority says to.
- **Not covered: a post the author deletes themselves** before deleting the account (or without deleting it). Deleting a post removes its photo's file at once, reported or not. That is the post-delete path's (decision 8 below, with Remove).
- Under `TENANT_SCOPE=enforce` a photo filed under another club isn't touched at all by the deletion, so it stays as well.

## What is built (30 Nov 2026, Social plan Task 7)

- **The platform review page** (`/admin/platform/moderation`, platform staff only): serious reports, reports about a club's owners and admins, and every club's report still open from 18 of its 24 hours (overdue ones included); hide, restore, remove, dismiss, suspend (7 days, 30 days, for good) and lift. The content folded, the sealed copy opened on request.
- **The emails** go to `PLATFORM_MODERATOR_EMAILS` only (never a club's alert list), with the report's number, reason, deadline and a link, never words: one when a serious report is filed, and the deadlines job's (every 30 minutes) at 75% of a deadline and when an overdue club report is moved to the platform. **`PLATFORM_MODERATOR_EMAILS` must be set before Social is on for any club**: with it empty nothing is sent and there is no fallback.
- **The players' app screens** (Social plan Task 8: the feed, Report and Block on every post, comment and profile, the community rules, the safety contact) are built and merged (#284), and go into the 1.0 store build.
- **Not built:** reporting to the authority is done by hand (step 4).

## Settings Social needs before it is on for any club

Every one must be green on the System check page, in production and on any review deployment:

| Setting | Why |
|---|---|
| `PLATFORM_MODERATOR_EMAILS` | Holds the lead's and the backup's sign-in emails. Empty: no alert is sent and there is no fallback |
| `SAFETY_CONTACT_EMAIL` | safety@luvallplay.com, shown in the app, the rules and the standards page |
| `MODERATION_KEKS` | Without it no sealed evidence copy can be kept |
| `CONTACT_INDEX_KEYS` | The keyed email and phone fingerprints that keep a suspension in force when the person deletes the account and signs up again with the same email address or phone number. Without it a suspension holds for that one account only. **The key that made existing rows, `index-1`, is never dropped from the list**: rows can't be re-indexed, so dropping it frees everyone suspended under it |

## Open decisions

| # | Decision | Whose |
|---|---|---|
| 1 | The child-safety lead and the backup, by name. **Decided 1 Dec 2026:** the lead is Kim Pham; the backup is the owner | Owner (gate Z) |
| 2 | The published response times. **Decided 1 Dec 2026:** the plan's, 12 hours for serious reports and 24 hours for the rest, published **as a goal** ("we aim to"), with "at weekends and on public holidays it can take longer". Published on `/safety/child-safety`, in the community rules, in the website terms and in the store notes | Owner (gate Z) |
| 3 | `SAFETY_CONTACT_EMAIL`: the address, and who reads it at weekends. **Decided 1 Dec 2026:** safety@luvallplay.com, set in Vercel; the lead reads it and the backup covers leave and nights. **No guaranteed weekend or public-holiday cover**: the published times were softened to a goal to match | Owner |
| 4 | New Zealand: the duties to report and to keep, and the retention periods | Counsel |
| 5 | Vietnam: the reporting channel and the platform's duties | Counsel |
| 6 | NCMEC CyberTipline: whether to register and report | Counsel |
| 7 | Where the authority's references are kept outside the app | Owner |
| 8 | Whether the author's own delete of a post keeps a photo's file while a child-safety report has evidence about it (account deletion does; a moderator's Remove does, decided in Task 7) | Lane S, Task 4 |
| 9 | How long a kept photo file is held, who deletes it, and moving kept files to a private store | Counsel and owner; lane S to build |
