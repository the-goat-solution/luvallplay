# Community redesign: audit of what exists (3 Dec 2026)

Read-only audit. Paths are from the repo root.

## 1. Feed scope
- One feed, `/community` (`apps/app/src/screens/social/Feed.tsx`, query in `apps/web/lib/social/feed.ts`). It is not two feeds: a client filter `FeedScope` = `all` | `club` (`ScopeFilter`, kept on the device; Home's card follows it).
- `all` = posts in the viewer's Social clubs + own + followed authors (`social_follows`) + any post with `visibility='everyone'` from any club. `club` = only posts in the viewer's own clubs.
- `social_posts.visibility` ('club' default | 'everyone', migration 0038). `everyone` only for kinds `text` and `photo`; auto posts (`match`, `rank_up`) stay club. Author picks per post in `Composer.tsx`.
- Cross-club photo read: SECURITY DEFINER `social_everyone_post_photo()`. Visibility rule is one place: `postVisibleSql` (`lib/social/posts.ts`); profile gate `lib/social/visible.ts`.
- Social is a pilot module: `social_clubs_of()` + `SOCIAL_PILOT_TENANTS` (`lib/juniors/switch-rule.ts`). Registry `packages/modules/src/registry.ts` `social`: scope global, availability hidden, requires moderation.
- Navigation: not a tab. `TABS` in `apps/app/src/lib/nav.ts` = home, player, arena, leaderboard, vision. Community is reached from Home's card (`LazyFeedPreview`). Routes in `router.tsx`: `/community`, `/join`, `/rules`, `/people/$id`, `/posts/$id`. `Gate.tsx` sends non-members to Home.

## 2. Mentions / tags
- None. No mention table, no parsing, no social notification category. `push_prefs.category` CHECK = challenge, result, message, reminder, roster, payment (schema.ts ~709): comments and kudos send no push today.
- Needs: `social_mentions(post_id|comment_id, mentioned_id, created_at)`; token format in body (e.g. public id, never account id; bodies are 500 chars posts, 300 comments, CHECKs); user search endpoint; render in `PostCard.tsx` and `Comments.tsx`; push category `social` (migration on push_prefs CHECK) plus `notify-prefs`; i18n EN+VI.
- Who may be tagged: reuse `profileVisibleSql` (`visible.ts`): not blocked either way (`user_blocks` via `moderation/blocks.ts` `notBlockedSql`, and club `player_blocks`), not suspended, in a Social club, `club` profile only to people sharing a social club, not club-banned (`social_club_bans`).
- Junior rule: juniors have no account (`junior_profiles`, no sign-in); `social_profiles` needs `adult_confirmed_at` ("I am 18 or older"). So a junior can never have a social profile or be tagged. Keep it so; do not add junior tagging. `rating/boards.ts` also excludes juniors.

## 3. Club page
- No club profile page in the app. `Invite.tsx` (`/c/$club`) shows the club's look then sign-in; Home shows the club's mark and name. `useClubConfig`/club-config API gives modules and theme. Feed cards show only a `club {slug,name}` label.
- Branding: `tenants.theme` jsonb (+ `terms` jsonb, `custom_domain`); `packages/ui/src/club-theme.ts` resolves to `ResolvedClubTheme` {scheme, artSet, logoUrl, light/dark tokens, fonts}; logo scraped/imported by `brand.ts`. No cover/header image field anywhere, no club photo table, no `club_photos`.
- Photo path to reuse: `player_photos` (club table, `tenant_id`, RLS; `purpose` 'gallery' | 'social' | market; status pending/approved, `safesearch` jsonb, `reviewed_*`, `deleted_at`, `featured`). Device-side prep `apps/app/src/lib/image-prep.ts` (strips JPEG GPS via `@luvallplay/core/exif-gps`, 1600px display + 480px thumb, WebP); server `lib/social/photos.ts` (registers rows, zod: url, w/h <= 20000, bytes <= 100 MB; store via `lib/storage.ts` `publicStorage`; orphan sweep). A cover needs: `player_photos.purpose='club_cover'` (CHECK migration) or `theme.coverUrl`, an admin-only upload (`club_members.role` owner/admin), approval/SafeSearch, and a size limit tighter than 100 MB. Tighter limits not found in code.

## 4. Feed structure today
Already Facebook-like: composer on top (`Composer.tsx`, text + photo + visibility), `PostCard.tsx` (author, club, match/rank/text/photo kinds), kudos (one kind, `social_kudos`, optimistic), comments (`social_comments`, flat, 1-300 chars, `Comments.tsx`), keyset pagination 20/page with IntersectionObserver infinite scroll plus "older" button (`useLoadMore`), pull to refresh, skeletons, empty state, report/block dialogs, post page, profiles, follows.
Missing: multi-reaction types (only kudos), threaded replies (no `parent_id`), mentions, comment pagination/edit, post edit/delete by author (check), multiple photos per post (`photo_id` single), club header/page, feed as a tab, "My club" vs "Everyone" as separate destinations, notifications for social events, link previews.

## 5. Design-system constraints
- Tokens: semantic CSS vars in `packages/ui/src/tokens.css`/`system.css`, club theme overrides; no new colours (`styles/social.css` header says so). Check with `apps/web/tests/design-tokens.test.ts`; `docs/plans/build-sheet/d0.9-token-check.md` lists gaps (`on-rally-coral` has no CSS var).
- rally-coral = `--brand-heart`, used only on pressed kudos (`.social-kudos[aria-pressed]`): keep for social moments only.
- No emoji in product UI (build sheet voice rules, 3-week-build-sheet.md l.99); sentence case; icons via `components/Icon.tsx`.
- Strings: `packages/i18n/src/social.ts` (510 lines, typed: EN and VI both required), `moderation.ts`; `useSocialT` in `screens/social/words.ts`. A formal components registry was not found; shared bits live in `apps/app/src/components/`.

## Moderation
`apps/web/lib/moderation/*` (reports, queue, blocks, suspensions, deadlines cron `moderation-deadlines`), `social_club_bans`, `user_blocks`, post/comment `state` visible|held|hidden|removed (held = pre-moderation), reports on profile/post/comment, community rules versioned (`COMMUNITY_RULES_VERSION`). Photos need approval before showing.

## Reuse
Feed query + cursor, `postVisibleSql`, `profileVisibleSql`, `socialAccess`, kudos/comments libs, `PostCard`/`Composer`/`PostList`, image-prep + photos pipeline, moderation queue, `tenants.theme`/`logoUrl`, push plumbing (`push_prefs`, `notify-player.ts`).

## Gaps
Club page screen and cover field; tab or entry point; mentions (table, search, parse, notify); reaction types; reply threads; social push category; per-club feed destination.

## Risks
- Moderation: cover images and tags are new abuse surfaces (harassment via tags); mentions must respect blocks and bans, and honour held/hidden states (no notify for held content).
- Junior privacy: juniors are not accounts; keep them out of search, tags, and any "family" surfaces; never reveal a child's name in a club page.
- Notification volume: social has no push today; add a per-category opt-out, batch kudos/comments, and cap mentions per post.
- Cross-club RLS: `everyone` posts and photos need SECURITY DEFINER paths (0038); any club cover shown to non-members needs the same.
- Pilot gate: Social is hidden/pilot only; a tab must respect `SOCIAL_PILOT_TENANTS`.
