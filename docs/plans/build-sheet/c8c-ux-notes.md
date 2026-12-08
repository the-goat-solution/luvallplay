# C8c link previews: UX notes

These notes cover what the card is, the states it shows, and what the owner's UX check (rendered at 375 px, in light
and dark) found and fixed. The code is in `apps/app/src/screens/social/LinkCard.tsx`, `Composer.tsx` (the link part),
`PostCard.tsx` and `styles/social-links.css`.

## The card

- A row inside the post card, under the post's words:
  - a globe mark on the sunken surface (no image; see c8c-security-notes.md);
  - the site name (small, muted, one line; hidden when it is the same as the title);
  - the title (bold heading colour, at most 2 lines, then "…");
  - the host (muted, one line, `www.` dropped) with an external-link icon.
- **The whole card is one link, at least 56 px tall.** It opens in a new tab with
  `rel="noopener noreferrer nofollow ugc"` and `referrerPolicy="no-referrer"`. In the store app it opens in the in-app
  browser, because `catchOutsideLinks` catches `target=_blank`. Only an https address ever becomes a link.
- **Accessible name:** "title, site, host, Opens in your browser", in that order. Before the fix the spans ran
  together into one word.
- Text uses `dir="auto"`, so Arabic and Hebrew titles read right to left. The host is always `dir="ltr"`.
- `overflow-wrap: anywhere` breaks long unbroken titles. The host and site name end in an ellipsis.

## Flow and states (composer)

| State | What shows |
|---|---|
| Typing | Nothing yet: the preview waits until the words have rested for 700 ms |
| Waiting | The card's shape with "Getting a preview of the link…" and the host (role=status, aria-busy), so nothing jumps when the preview arrives. The server gives up after 3 s |
| Ready | The card, with a 44×44 × button "Remove link preview" over its right edge |
| Removed | "The link will show as plain text." and a "Show preview" button (44 px) to undo |
| No preview | "No preview for this link. It stays in your post as text." |
| Failed / limited | "Couldn't get a preview just now. You can still post; the link stays as text." |

- Posting with the preview removed sends `linkPreview: false`. The post then never shows one for that link, even after
  later edits.
- On a posted card, its author's "···" menu has "Remove link preview". If that fails, an inline alert says so.
- A held or hidden post shows no card, and no card shows while the post is being edited.

## The walk (Playwright, built app, mocked API, 375×812)

Screenshots were taken in light, dark, Vietnamese dark and Chinese. Nine cards covered:

- a plain card;
- a very long title;
- no site name;
- Vietnamese;
- Chinese with an IDN host (中国.cn);
- Arabic (RTL);
- a Cyrillic homograph host (shown as `xn--…`);
- a long unbroken token with a long host;
- the author's own post.

The composer was walked through: ready, slow, failed, remove then post (the body was sent with `linkPreview: false`),
keep then post, remove then show again, and the owner menu.

**Results**
- No horizontal overflow at 375 px.
- Card heights were 66 or 92 px.
- The remove and "Show preview" targets are 44 px.
- The card's anchor attributes were checked.

## Found and fixed

1. **Accessible name ran together** ("Wolves NewsClub night results…news-test.org"). It now has an `aria-label` with
   the parts in reading order.
2. **In light mode the card had no edge.** `--card-border` is transparent in light, because cards lift with a shadow,
   so the card inside a post looked like loose text and didn't read as its own tap target. It now uses `--line` in both
   schemes.
3. **Repeated wording** in the removed state ("No preview will be shown for this link." next to "Show preview"). It now
   says what happens instead: "The link will show as plain text." (en, vi, zh).
4. **H9, the wrong reason.** A network error or rate limit said "No preview for this link". It now has its own message
   that says posting still works.

## UX skill passes

- **ui-ux-behaves:review**
  - H1: the waiting state is shown. H3: removal can be undone in the composer. H4: the card uses only tokens and
    existing button classes. H8: the copy that repeated itself was fixed. H9: the failure message was fixed.
  - H2, H5, H6, H7 and H10: no findings.
- **ui-ux-behaves:ui-ux-passive** (loading and status): the waiting card uses the same shape and is announced politely.
  A failure is quiet and doesn't block posting.
- **ui-consistency:verifying**
  - All tokens resolve in both themes, and the `icon-button` and `button-quiet` classes are reused.
  - No separate checker agent was available, so **the author checked their own work**.
- **ui-design-review:review**: covered by the rendered walk above (hierarchy, truncation, contrast in both schemes,
  touch targets). No separate pass beyond those findings.

## Left as is (low)

- **A removed preview can't be restored on a published post.** "Remove link preview" in the menu can't be undone from
  the menu. Editing the post's link fetches a new one.
- **The composer's preview card is a live link.** Tapping it opens the page while you are writing. Your words stay in
  the box.
- The "Show preview" button sits on the button's own padding, so it starts a little to the right of the line's text.
