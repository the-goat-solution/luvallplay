# C7 moderation and privacy review: security notes

Tags (C4, C5) and club covers (C3) are new ways for one person to reach another, and for a club's admin to put a picture
in front of every member and every other club. This is the security pass the build sheet asks for in C7
(`backend-design:security-discipline`: IDOR/BOLA, tenant leaks, junior exposure, mass assignment, enumeration, rate
limits, notification abuse, upload abuse, removed and blocked people). It covers the code, the database rules and the
tests. It changed no migration.

Code read: `apps/web/lib/social/tags.ts`, `mentions.ts`, `mentions-after.ts`, `tag-reports.ts`, `access.ts`, `visible.ts`,
`app-social.ts` (the app's tag, report and take-down endpoints), `apps/web/lib/moderation/cover-reports.ts`, `reports.ts`,
`queue.ts`, `moderator-remove.ts`, `apps/web/lib/club-cover.ts`, `apps/web/app/api/admin/club-cover/route.ts`,
`packages/core/src/club-cover.ts`, the app's readers of a cover (`lib/app-club-look.ts`, `app/api/v1/app/clubs/*`,
`lib/app-club-directory.ts`, `packages/ui/src/club-theme.ts`), and migrations 0023, 0029, 0048, 0049, 0055.
Tests: `apps/web/tests/c7-security.test.ts` (new), and the earlier `social-tags.test.ts`, `club-cover.test.ts`,
`moderation-community.test.ts`.

## Summary

| # | Finding | Severity | Outcome |
|---|---------|----------|---------|
| 1 | One writer could buzz one person with tag notices up to 50 times a day | Low | Fixed |
| 2 | A club whose slug is only digits could never have its cover reported | Low | Fixed |
| 3 | A cover's alt text kept direction overrides and zero-width marks | Low | Fixed |
| 4 | "Covers are public in the theme": is it true, and safe? | Info | Verified, documented. No code needed |
| 5 | A private club's cover is in its public club config; its report gate is stricter | Low | Accepted |
| 6 | Tag errors say a person "can't be tagged here" (comment, edit) | Low | Accepted |
| 7 | The "@" search limit is per server instance | Low | Accepted |
| 8 | `tenants` has no row-level security; a cover write depends on the caller | Low | Accepted |
| 9 | A club admin who is suspended from Social can still set a cover | Low | Accepted |
| 10 | Each new cover report emails the platform's moderators | Info | Accepted |
| 11 | A harasser can put a tag back with an edit after a moderator couldn't take it off | Low | Accepted |

Open findings: none. The accepted ones are decisions with a reason, listed again under "Residual risks".

## Findings

### 1. Tag notices: one person could be buzzed again and again (Low, fixed)

`mentionNotices` capped one writer at 50 notices a day in total (`MENTION_NOTICES_PER_DAY`), with no cap per receiver.
One account could therefore send the same person up to 50 pushes and Inbox messages a day with tags (the posts and
comments daily limits are the only other brake). The receiver's remedies, a block and taking the tag off, work at once, but
a notice already sent can't be taken back.

Fix (`lib/social/mentions.ts`): `MENTION_NOTICES_PER_PERSON_PER_DAY = 5`. A tag past it is still stored and shown (the
person can see it, remove it, and report it); only the extra notice is not sent, and its `notified_at` stays empty, as
with the daily cap. It is counted for the writer to that person over the last 24 hours. Test: `c7-security.test.ts` (the
sixth tag of one person tells only the others; another writer's tag of the same person still tells; a day later it opens
again). `social-tags.test.ts` was changed in one place: a case that tags the same person eight times now ages the earlier
notices first, so it tests blocks and bans and not the cap. `docs/NOTIFICATIONS.md` has the rule.

### 2. A digits-only club slug could not be reported (Low, fixed)

The app sends a report's target as text. `moderationReport` turned any text that looked like a row number into a number,
except for a profile. A club's cover is reported by the club's **slug** (`cover-reports.ts`, which refuses anything but
text), and a slug may be only digits ("2024": `SLUG_RE` and `slugify` allow it). That club's cover was always `not_found`
to a reporter, so a cover that broke the rules could not be reported through the app.

Fix: `reportTargetId` (`lib/moderation/reports.ts`) is the one place that decides it; a profile, a tag and a club's cover
stay text. Test: `c7-security.test.ts` (the pure rule, and a real club with slug `2024` in both database modes).

### 3. Alt text could carry direction overrides (Low, fixed)

`cleanCoverAlt` removed control characters and line separators only. A bidi override (U+202E and the other isolates and
embeddings), a zero-width space or a byte-order mark could make the alt text read as something else in the review queue,
where a moderator reads it next to the picture, and in a screen reader. Fix (`packages/core/src/club-cover.ts`): those
characters are removed. The joiners that emoji and some scripts need (U+200C, U+200D) stay, and Vietnamese is untouched.
Test: `c7-security.test.ts`.

### 4. "Cross-club access for cover images (SECURITY DEFINER like 0038)" (Info, verified)

C7 asked for a SECURITY DEFINER path so that another club's people can read a cover. It was not built, because the
reading of a cover does not cross clubs in the way 0038's reading of posts does. Checked, and now tested:

- **Where a cover lives.** The file is in the public store under an unguessable name (`cover-<random>.jpg`, the type from
  the file's own bytes). Its address and alt text are written into `tenants.theme` (`coverUrl`, `coverAlt`) by
  `lib/club-cover.ts`, and nowhere else. `tenants` is a platform-wide table, so a theme is readable from every club with no
  special function.
- **Who reads it, and how.** The club's config (`GET /clubs/{club}/config`, public, so an invite link can dress the app
  before sign-in), the club list (a person's own clubs) and the directory (listed clubs, never a private one) all send the
  theme through `appClubTheme`. Nothing else about the cover goes with it: not who set it, when, or the safety check's
  ratings (tested on the directory's answer).
- **Only one writer.** `club-cover.ts` is the only code that writes `coverUrl` or `coverAlt`. The club wizard's theme
  (`themeFor`) is built from a fixed set of fields. A bad value in the theme is not shown anyway: `resolveClubTheme`
  accepts an https address with no spaces or quotes, at most 500 characters, with alt text of 3 characters or more
  (tested with `javascript:`, `data:`, `http:`, a path and a quote).
- **What stays club-only.** `club_covers` (the rows: who uploaded, the check's ratings, rejected and held pictures) is
  under row-level security (0049), and the app's role can never delete a row. The only cross-club reads of it are the
  three SECURITY DEFINER functions of 0055 (`moderation_club_cover`, and `moderation_club_target` and
  `moderation_take_down` for a cover), which exist for filing and deciding a report. Tested under
  `TENANT_SCOPE=enforce`: a club's connection sees only its own cover row, can't insert or update another club's, and
  can't delete; each function runs as its owner with a fixed search path, is granted to the app's role only (not PUBLIC),
  answers nothing for a cover the theme no longer names or a club that isn't active, and the other two answer only for a
  cover someone has reported.

So "public in the theme" is true and safe: the picture and its words are presentation, like the logo and colours, and the
club chose to show them. The work C7 pointed at was done in 0055 for moderation, not for display.

### 5. A private club's cover is in its public config (Low, accepted)

`clubs.config` is public on purpose and does not look at a club's privacy, so a **private** club's look, cover included,
can be read by anyone who knows its slug (the invite link). The directory does not list a private club. The cover report's
gate (`cover-reports.ts`) is stricter than that: a private club's cover can be reported only by its active members.
The old comment in that file said a private club is "never shown to anyone else", which was not exact; it is corrected.

Accepted: a club's look has always been public config (name, logo, colours), and an invite needs it before sign-in. A
person who only has the invite link and sees a cover that breaks the rules can't report it through the app until they
join. The risk is small (a few people, a club that invited them) and the cover is in the platform's queue the moment any
member reports it.

### 6. Tag errors are one answer, but not no information (Low, accepted)

Every reason a person can't be tagged answers `tag_invalid`: blocked either way, suspended, banned, left, deleted, no
profile, no shared club, nobody. Nothing says which. Two cases still tell a writer something about people:

- A comment tagging someone is refused when that person can't see **the post**, which includes "they blocked (or are
  blocked by) the post's author". The writer learns that this person can't see this post, not why.
- Editing a post or comment that already tags someone is checked again; if that person has since blocked the writer, the
  edit is `tag_invalid` and the tag is drawn as "@someone".

Accepted. Both reveal one fact the writer could also learn by looking (the person no longer shows), and never which of
the reasons it is. Making an old tag exempt from the check would let a writer keep tagging someone who blocked them.

### 7. The "@" search limit is per server instance (Low, accepted)

`social.tagSearch` is a GET, so its 40 a minute is counted in the memory of the server instance that answers (the app's
GET limiter), not shared. A person who is signed in and has Social could walk the alphabet, 8 names at a time, across
instances. What they can reach is limited by the search itself: only people who share a Social club with them, only a
live account with a profile, never someone blocked, banned, suspended or a junior, and only the public id and display
name. That is what the club's people already see of each other. A shared limiter would add a database round trip to every
keystroke of the box. Accepted; if the club's size or abuse changes, set `shared: true` on the endpoint.

### 8. `tenants` has no row-level security (Low, accepted)

`club_covers` is isolated by club, but `tenants` (where the theme lives) is not. A cover is written by one route, which
never reads the club from the request: it takes the deployment's own club, and `mayEditCover` checks the person's role in
that club in SQL again. A bug in a caller could in principle write another club's theme. In that case the write to
`club_covers` happens first, and under `TENANT_SCOPE=enforce` the database refuses it (tested: a platform admin passing
another club's id gets `failed`, nothing is written, and the file already stored is taken back). Under `TENANT_SCOPE=off`
(the owner role, for scripts) only the library's own check stands. Accepted; no new migration, and the route is the
only caller.

### 9. A suspended club admin can still set the cover (Low, accepted)

A suspension from Social (or from everything) ends a person's Community and Marketplace, not their club role. The cover is
the club's look, set in the admin portal, so `mayEditCover` asks for the role only (an owner, an admin, or a platform
admin, on a live account). A person who is a member, a coach, a guardian, banned from the club's Social, suspended or
blocked is refused (tested). Accepted: if Luvallplay's moderators want an admin out they remove the role, and a cover that
breaks the rules is taken down through a report, which is the platform's alone.

### 10. Cover reports email the platform (Info, accepted)

A new cover report emails Luvallplay's moderators at once (a club's queue never holds a cover). One person can have one
open report per club cover, and the report endpoint is limited to 20 an hour, so the most a single account can send is
20 emails an hour, only for clubs whose cover they may see. Accepted: moderators want to know of a cover quickly, and the
limit is the same one every report has.

### 11. A tag taken off by an edit can come back (Low, accepted)

A tag that the writer takes out of the words (an "edit drop") is kept as taken off, and the tagged person may still report
it. If the writer later puts the same person back, the tag stands again, with the old claim, so the person is not told
twice. A moderator can't take off a tag that is already off, so a report made while it was off has nothing to act on; once
the tag is back on, the moderator can act on it. Accepted: the person keeps their own remedies (take it off, which stays
off whatever the words say; block; report), and the writer is still bound by the post's own rules.

## What was checked and found sound

- **IDOR and BOLA.** No tag id is ever sent or accepted. A tag is named by the post or comment it is in and the person
  asking (`DELETE .../tags/me`, `parseTagRef`), so only the tagged person can remove or report their own tag; anything else
  is `not_found`, the same as an id nobody has. Reports are loaded through the gate the reporter would view the target
  with. The moderator's take-down re-checks scope on the server (`moderatorScope`): a club admin only for their own club's
  posts and not for the club's own staff.
- **Mass assignment.** Nothing a person sends sets who is tagged: the tokens in the words are parsed on the server and
  every id is looked up again, at most 10, in the same transaction as the words. The cover route reads a file and alt
  text only; the club, the uploader and the status come from the server. Unknown fields in a report are dropped, and a cover's
  id is never accepted as its target (tested).
- **Tenancy.** `social_tags` is platform-wide like the posts it hangs on and is reached only through the profile gate
  (`profileVisibleSql`, `social_clubs_of`), so a tag never reaches a club's space the tagged person is not in (tested in
  `social-tags.test.ts`, both database modes).
- **Juniors.** A junior has no account, email, phone, sign-in, public id, photo or avatar: `junior_profiles` holds a name
  and a birth year, and its only links are the junior tables, guardianships and signed forms. Tags, profiles, posts,
  reports, covers and photos name an account (a foreign key to `players`; a Community profile also needs an adult's
  confirmation). So a junior can't be tagged, can't be found by the "@" search (the guardian's adult account is found, a
  junior's name is not), has no tag to show, and no notice names one. All of this is now tested explicitly (structure and
  behaviour), not only "by construction": `c7-security.test.ts`.
- **Enumeration.** See finding 6. The search needs the person to be allowed to tag them; "no such person", "blocked",
  "banned", "suspended", "left", "deleted" and "no shared club" are indistinguishable. A report on a tag, a cover or a post
  answers `not_found` for every case it refuses.
- **Rate limits.** Search 40 a minute; tag removal 60 per 10 minutes; reports 20 an hour; posts and comments have their
  daily limits and the tag limit of 10 per post; the cover upload is 10 an hour per admin and fails closed with the
  limiter down, and its removal 30 an hour; notices are capped per writer a day (50) and now per person a day (5).
- **Notification abuse.** A notice is worked out for the receiver from the database now: the words must be visible, the
  receiver must still have Social, be able to read them, not be blocked either way, suspended or banned, and not be the
  writer. Held, hidden and removed words tell nobody and are told when shown, once (`notified_at` is claimed before
  sending). The notice says only what the receiver could read, with names the receiver may see.
- **Cover upload, SSRF.** A cover is uploaded bytes, never an address: the server fetches nothing, so there is no SSRF.
  Order of checks, before anything reaches the public store: origin check, admin session, role in SQL, rate limit, the
  declared length before the body is read, the real type from the first bytes (PNG, JPEG, WebP; an SVG or a renamed
  script is refused), 3:1 and pixel limits, no animation, metadata (EXIF with GPS, XMP, text) removed, then SafeSearch
  failing closed (a check that can't run holds the picture out of sight). A rejected or unchecked picture never gets a file or
  an address (a database check: only an approved cover has an `https://` address, and only one approved cover per club).
  Every call is audited.
- **Removed, blocked, banned and suspended people.** Tags: tested for every reason in the profile gate, for search,
  tagging, reading and notices. Covers: the reporter's block, ban or suspension doesn't stop a report (reporting is never
  closed); only a cover's own uploader is refused. Take-downs clear the cover's address, remove the theme's entry only if
  it still names that picture, and delete the file after the commit.

## Residual risks

- Tag harassment is limited, not prevented: a person can be tagged in public words by someone who shares a club, up to 10
  at a time. The tagged person can take the tag off, block, report the tag, and report the words. Notices are capped.
- A cover is public config: its address, once known, can be fetched by anyone until the file is deleted (on replacement,
  removal and take-down, after the commit).
- The automatic picture check is SafeSearch only. A cover that passes but is still wrong for the club page is reported by
  anyone who sees it and decided by Luvallplay's moderators (not the club).
- A DB role with the owner's rights (`TENANT_SCOPE=off`, scripts) is not limited by row-level security: those scripts are
  the only place that matters.
- Not run here: the schema-drift test (it needs Postgres 18 like production; the tests ran on 16) and gitleaks (not
  installed). Neither is touched by this change: no migration was added.

Open findings: none.
