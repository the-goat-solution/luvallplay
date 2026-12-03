# Notifications: how they work, and how to add one

Every notification a person gets goes through **one helper**, `notifyPlayer`
(`apps/web/lib/notify-player.ts`). It follows the person's own choices:

| Channel | Where the choice is | Default |
|---|---|---|
| Push on the phone | Settings → How you're notified → *Tell me about* (one switch per **kind**) | off, except Community (see below) |
| Messages in the app (Inbox → "Notifications") | Settings → *Messages in the app* | on |
| Email | Settings → *Email* (each call site sends its own email, and asks `notifyPlayer` whether to) | on |

Nothing is sent from a preview or test deployment. Setup keys: `docs/SETUP-push.md`.

## Kind and type

- **Kind** is what a person switches on or off: `challenge`, `result`, `message`,
  `reminder`, `roster`, `payment`, `social`. Few, and each is a promise.
- **Type** is what happened: `comment`, `kudos`, `follow`, … Many. Each type picks
  its icon and colour for the banner, and belongs to one kind.

Both live in `packages/core/src/notices.ts` (`PUSH_KINDS`, `NOTICE_TYPES`).
`apps/web/tests/notice-registry.test.ts` fails if a kind is missing from the
database CHECK, the API schema, the Settings screen or either language, or if a
type's icon doesn't exist.

## Adding a notification for a new feature (do this with the feature, not after)

Whenever a feature lets one person do something that **concerns another**
(being tagged or mentioned, a reply, an invitation accepted, a listing
question or offer, a poll opened or closed, a result confirmed, …), it must tell
that person. The checklist:

1. **Type**: add it to `NOTICE_TYPES` (`packages/core/src/notices.ts`) with the
   kind it belongs to, an icon from `apps/app/src/components/Icon.tsx` (draw one
   if none fits), and a tone (`primary`, `accent`, `heart`).
2. **Kind**: reuse one unless the person should be able to switch it off on its
   own. A new kind needs, in the same pull request: `PUSH_KINDS`; a migration
   that rewrites `push_prefs_category_check` (copy `0041_push_social_kind.sql`)
   plus `packages/db/schema.ts`, `docs/schema/production.sql` and a data-guard
   expectation; `pushKindSchema` and `pushKinds` in
   `packages/api/src/schemas/account.ts` (then `pnpm --filter @luvallplay/api snapshot`);
   the switch in `apps/app/src/screens/settings/Notifications.tsx` (including the
   "turn push on" list); `push_kind_<kind>` in both `app-en.ts` and `app-vi.ts`.
3. **Send it** from the feature, after the action has committed and after the
   response (`after()`), with `notifyPlayer(playerId, { kind, type, clubName,
   title, body, actor, path, group?, inapp? })`:
   - `title` is the banner's headline ("Linh mentioned you in a post"); `body`
     the words, kept short (it is read on a lock screen); `actor` is a display
     name, never an email or a real name that person didn't make public.
   - `path` is a screen inside the app. Make sure it opens for the receiver.
   - `group` makes later notices replace earlier ones ("kudos on post 7").
   - `inapp: false` keeps chatty notices out of the Inbox; `push: false` keeps a
     notice that needs no answer out of the phone's notifications (Inbox only).
4. **Privacy**: tell only someone who could *see* the thing. Reuse the feature's
   own visibility SQL for the **receiver** (see `apps/web/lib/social/notify.ts`:
   blocks, suspensions, bans, deleted accounts, held content). Never tell a person
   about their own action. Never put anything in a notice the receiver couldn't
   read in the app.
5. **Test it**: the notice for the receiver, and the cases that tell nobody.
6. **Foreground**: nothing to do. While the app is open the banner
   (`apps/app/src/components/NoticeBanner.tsx`) shows the same notice from the
   push's data, and a tap opens `path`.

## Community (Social) today

| Event | Who is told | Kind / type | Inbox |
|---|---|---|---|
| A visible comment on your post | the post's author | social / comment | yes |
| Kudos newly given on your post | the post's author ("Linh and 2 others…") | social / kudos | no |
| Someone follows you | the person followed | social / follow | yes |

The `social` kind is **on** for anyone with a phone registered until they switch
it off (every other kind is opt-in). Not yet built, and needing a notice when
they are: tags and mentions (`mention`), replies to a comment, a reported post
decision for the reporter, and a club announcement.

## Polls and lineups (module `polls`)

Sent by `apps/web/lib/polls/notify.ts`, from `lib/app-polls.ts` after the answer,
and only by the call that made the change (closing a closed poll, publishing a
published lineup, leaving twice: no event, so nobody is told twice). Nothing is
sent when the club's polls module is off. Never to the person who did it, to
someone blocked either way with them or suspended, or to anyone who is not an
active member with a live account (a junior has no account).

| Event | Who is told | Kind / type | Push | Inbox |
|---|---|---|---|---|
| A poll is opened | every active member | roster / poll | yes (needs an answer) | yes |
| A poll is closed by an admin | members who answered, with the best time | roster / pollClosed | no | yes |
| A lineup is published | people on it and on the waiting list, each with their place | roster / lineup | no | yes |
| A spot frees and you move up | the person who moves onto a court | roster / spotOpened | yes (needs a response) | yes |

A result posted is the Arena's own notice (`result` kind, `lib/arena-db.ts`); a
poll has no result of its own, so nothing is added. A poll that closes by its
time (not by an admin) tells nobody: nothing runs at that moment.

## Joining a club (build sheet item 1.2)

| Event | Who is told | Kind / type | Inbox |
|---|---|---|---|
| Someone asks to join a club | the club's owners and admins (not the asker, not anyone suspended or blocked either way) | roster / join_request | yes |
| An owner or admin approves or declines a request | the asker only (not the admin who decided, not if suspended) | roster / join_answer | yes |

Sent once each, after the response (`apps/web/lib/club-join/notify.ts`). They use the
`roster` kind, so a push goes only to those who switched roster notices on; the
Inbox has them unless the person turned that off. A request withdrawn, or an invite-link join, tells nobody.

## Not done yet

- Pictures in a banner: the sender accepts an `https` image (`image`), but no
  notice sends one (post photos aren't public URLs), and iOS shows it only with
  a notification service extension.
- Notices are in English, like the other server-sent notices; the app's own
  chrome is translated.
