# Component registry (apps/app)

Build standards (3-week build sheet, section D, "Components") say each reusable component is registered in the design system the day it is first built, and before it appears on a second screen: **rule of two**, a pattern used on two screens becomes a component. This file is that register for the app's club and Community components. Every entry was read from the code, not from the plan; paths are under `apps/app/src/`. Tokens are the semantic ones from `packages/ui` (`tokens.css`, `system.css`); local custom properties are noted as such. No previews exist yet (only this register); the code is the source of truth.

Add a row and a section here in the same change that builds a component or makes a second screen use it.

## Summary

| Component | File | Used on | Rule of two |
|---|---|---|---|
| Club header | `screens/club/ClubSpace.tsx` (`ClubHeader`, not exported) | club page; a copy of its markup on the club's Community page | **Met, not extracted**: second copy inline in `screens/social/ClubGroup.tsx` |
| Cover image | no component; `<img class="club-cover-image">` or `components/CourtArt.tsx`, rules in `screens/club/club-page.ts` | club page, club's Community page, Clubs list cards | **Met, not extracted**: three copies of the same markup |
| Club chip | `components/ClubTag.tsx` (`ClubBadge`, `ClubLogo`, `ClubTag`, `ScopeTag`, `SportMark`) | about 20 screens | Met, a component |
| Audience chooser | no component; inline in `screens/social/Composer.tsx` and `screens/social/ProfileEdit.tsx` | post composer, Community profile edit | **Met, not extracted**: two different controls for the same choice |
| Mention picker | `screens/social/TagBox.tsx` via `LazyTagBox.tsx` | post composer, comments, thread reply, edit box | Met, a component |
| Mention link | `screens/social/Tagged.tsx` | post body, comment body | Met, a component |
| Photo carousel | `screens/social/PhotoCarousel.tsx` | post card (more than one photo) | One component so far (the post card, shown in the feed and on a post's page) |
| Reaction picker | `screens/social/ReactionPicker.tsx` via `ReactButton.tsx` | post card | One component so far (the post card) |

## Club header

- File: `screens/club/ClubSpace.tsx`, function `ClubHeader`; styles `styles/club.css` (`.club-head`, `.club-cover`, `.club-id`, `.club-title`, `.club-sport`, `.club-web`, `.club-sections`, `.club-section`).
- Used: every page of a club (`/c/<club>`, its Play, Membership, Shop and Vision sections). `screens/social/ClubGroup.tsx` repeats the cover-and-name part inline (an `h1` for the name, a link to the club page and a report-cover button instead of the sections and website button).
- Props: `{ club: Club; config: ClubConfig; section: ClubSectionId }`.
- Tokens: `primary`, `primary-strong`, `on-primary-strong`, `on-primary-strong-muted`, `on-primary` (active section), `radius-lg`, `radius-pill`, `text-sm`, `shadow-active`, `font-display` (or the club's `club-font-display`); the page wears the club's look (`data-look-scope`).
- States: **empty**: no website, so the button is left out; no known sport, so the sport line is left out; no cover, so the court lines are drawn. **Loading**: the header is not drawn until the club and its config exist; the page shows `Bones page="calendar"` in its place. **Error**: `LoadError` with a retry replaces the content (no header).

## Cover image

- Where: `screens/club/ClubSpace.tsx` (header), `screens/social/ClubGroup.tsx` (header), `screens/club/Clubs.tsx` (`Highlight`, `.club-card-cover`). Data rules: `coverOf(config)` (https address only, from the club's theme or club record) and `coverAltOf(config)` (the admin's words, 140 characters at most) in `screens/club/club-page.ts`. Set only by a club admin in the admin portal; the app never uploads one.
- Props: none of its own; the three callers pass the same `cover` string or null and, on the two header copies, the alt text (the list cards use `alt=""`).
- Tokens: `primary`, `primary-strong` (ground and scrim), `on-primary-strong` (the court lines take `currentColor`), `radius-lg`.
- States: **empty**: `CourtArt` (the court-line motif) on the club's deep colour, never a stock photo. **Loading**: `loading="lazy" decoding="async"` inside a box with a fixed 3:1 ratio (12:5 on the narrow bleed layout), so nothing moves. **Error**: no handler on these images, so a picture that fails shows the ground colour under the scrim (the carousel and the post photo do handle failure; this does not).

## Club chip

- File: `components/ClubTag.tsx`; styles in `styles/app.css` (`.club-badge`, `.club-mark`, `.sport-mark`, `.club-tag`, `.club-tag-quiet`). `ClubBadge` is the round mark, `ClubLogo` the crest in the top bar, `ClubTag` the mark with the name, `ScopeTag` the tag of the club the part of the screen belongs to, `SportMark` the small sport icon on the mark.
- Used: Home, Me, Day, Inbox, Shell (top bar and club picker), Shop strip, Find clubs, Clubs, club page, Community (post header, club group), Home area and shortcuts, and the Me section cards (membership, calendar, photos, next up).
- Props: `ClubTag { club: Club; config: ClubConfig | null; quiet?: boolean }`, `ClubBadge { club; config; size?: "small" | "head"; sport?: boolean }`, `ClubLogo { config; size?: number }`, `ScopeTag { quiet?: boolean }`.
- Tokens: the club's own `--club` / `--on-club` (set from its theme; falls back to `primary` / `on-primary`), `ink`, `ink-muted`, `heading`, `surface-raised`, `primary-ink`, `shadow-1`, `text-sm`, `text-xs`, `font-text`, `font-display`.
- States: **empty**: no crest gives the initials on the club's colour; no known sport gives no sport mark; `ScopeTag` draws nothing when the person has one club. **Loading**: uses the look that came with the club list until its config arrives (`config?.theme ?? club.theme`). **Error**: none of its own (it fetches nothing).

## Audience chooser

- Where: `screens/social/Composer.tsx` (`<fieldset class="social-who">`: two toggle buttons, club or everyone, `aria-pressed`, a hint that changes with the choice) and `screens/social/ProfileEdit.tsx` (a fieldset of two radio cards with hints, `.choice-card`). Not a shared component: the same choice (club or everyone) is built twice with different controls.
- Props: none (local state `visibility`, `"club" | "everyone"`, in each screen).
- Tokens: `heading` (legend), the `.segmented` control (`primary`, `on-primary`, `shadow-active`) in the composer; `.choice-card` in the profile form.
- States: **empty**: not applicable (always two choices; the composer defaults to the club). **Loading**: the composer's fieldset is `disabled` while a post is on its way. **Error**: none of its own; a failed post shows its message in the composer.
- Rule of two is met: extract one control before a third screen needs it.

## Mention picker

- File: `screens/social/TagBox.tsx` (default export), loaded through `screens/social/LazyTagBox.tsx`; styles `styles/social-tags.css` (`.tag-box`, `.tag-list`, `.tag-option`, `.tag-none`).
- Used: new post (`Composer.tsx`), comment (`Comments.tsx`), thread reply (`Thread.tsx`), edit (`EditBox.tsx`).
- Props: `TagBoxProps { value; onChange; picks: readonly Picked[]; onPicks; scope: { clubId; visibility } | { postId }; id?; inputRef?; placeholder?; rows?; required?; aria-invalid?; aria-describedby? }`. At most `MAX_TAGS` (10) picks.
- Tokens: `surface-raised`, `card-border`, `radius-md`, `radius-sm`, `shadow-2`, `ink`, `heading`, `surface-sunken`.
- States: **empty**: no list until "@" and letters; no match shows "no one found" (`picker_none`, `.tag-none`). **Loading**: a 200 ms pause, then a search; "searching" is announced to screen readers; until the chunk arrives `LazyTagBox` shows a plain textarea. **Error**: the search does not retry, and on failure the list stays closed with no message (the box still works as plain text).

## Mention link

- File: `screens/social/Tagged.tsx`; styles in `styles/social.css` (`.social-tag`, `.social-tag-gone`).
- Used: a post's body (`PostCard.tsx`), a comment's body (`Thread.tsx`).
- Props: `{ body: string; tags?: readonly Tag[] }`. Draws each `@token` as the person's current name, linked to `/community/people/<id>`.
- Tokens: `heading`, `ink-muted` (for a tag that has gone).
- States: **empty**: no tags gives plain text; a token with no person behind it (they removed the tag, or this reader may not see them) is a plain "@someone", never a link and never the raw token. **Loading**: none (tags arrive with the post). **Error**: none.

## Photo carousel

- File: `screens/social/PhotoCarousel.tsx` (default export, its own chunk); styles `styles/post-carousel.css` plus `.photo-count`, `.photo-expand`, `.photo-missing` in `styles/app.css`. A tap opens the shared viewer (`components/PhotoViewer.tsx`).
- Used: `PostCard.tsx`, only when a post has more than one photo (one photo is `PostPhoto.tsx`).
- Props: `{ photos: { url: string; width?: number | null; height?: number | null }[]; author: string }`.
- Tokens: `focus`, `ink-muted`, `primary`, `radius-md`, `radius-pill`, `surface-sunken`, `text-sm`, `text-xs`; local `--photo-ratio` (the first photo's shape, kept between 4:5 and 16:9) and `--photo-cap`.
- States: **empty**: not mounted without at least two photos. **Loading**: `PostCard` shows a window of the same size (`.social-carousel-wait`, `aria-busy`) until the chunk is here; photos after the first load lazily. **Error**: a photo that fails to load becomes the plain "Photo unavailable" box in its own slot (`.photo-missing`, `role="img"`); previous and next are disabled at the ends.

## Reaction picker

- File: `screens/social/ReactionPicker.tsx` (default export, its own chunk), opened by `screens/social/ReactButton.tsx` from the arrow beside the reaction button or by holding the button; styles in `styles/social.css` (`.reaction-picker`, `.reaction-option`).
- Used: `PostCard.tsx` through `ReactButton`.
- Props: `{ id: string; mine: Reaction | null; onPick: (r: Reaction) => void; onClose: (refocus: boolean) => void }`.
- Tokens: `surface-raised`, `card-border`, `radius-md`, `radius-sm`, `shadow-2`, `ink`, `ink-muted`, `surface-sunken`, `text-xs`, `brand-heart` and `on-brand-heart` (the chosen reaction's disc).
- States: **empty**: not applicable (a fixed row of the reaction types, `REACTIONS`). **Loading**: `ReactButton` renders it in `Suspense` with no fallback, so the list appears when its chunk arrives on the first open; its main button is `aria-disabled` while a reaction is on its way (not `disabled`, to keep keyboard focus). **Error**: none inside the picker; a refused reaction is said by the post card (the `kudos` action `ReactButton` receives).
