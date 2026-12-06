# C8(b) post photo carousel: what was tested in the app, and what was fixed

Up to 6 photos per post. Six is the market listing cap, the dots stay countable on a 375 px screen, a phone uploads
them in well under a minute, and two full posts still fit in the 20 photos a person may add a day.

## How it was tested

- **Where:** the players' app dev server (`apps/app`, Vite) at 375 × 812, light and dark, in Playwright's Chromium
  with touch on. The API was mocked in the browser: session, club, `social.me` with `limits.photos: 6`, the feed, the
  photo store's upload, `social.photoAdd` and `social.post`. Drawings stood in for photos. The server side of C8
  has its own tests against Postgres 16 (`apps/web/tests/social-post-photos*.test.ts`).
- **Also looked at:** 320 px (small phone) and 1024 px.
- **The walk:** 89 checks, all passing at the end. The script and screenshots were kept out of the repository.

| Flow | What was checked |
|---|---|
| Compose with 1 photo | No First badge and no order buttons. Sent as `photoId` only. |
| Compose with 3 photos | First badge. Move later and earlier. The move is said aloud ("Photo 1 is now photo 2."). Focus stays with the photo that moved, and goes to the other move button at an end. Remove, with focus going to the next photo. Sent as `photoIds` in the order shown, with `photoId` equal to the first. The new post shows a carousel. |
| Compose with 6 photos (7 picked) | Six added. "Only 6 more fit, so the rest weren't added." "Add photos" is off at six. |
| Upload failure | The failed photo says "Didn't upload" and has Try again, which works. Post says "Wait for the photos to finish, or remove the ones that didn't upload." and sends nothing. |
| Day's limit | The photo says "Today's limit" with one notice under the photos. No Try again. |
| Slow network | Each photo says "Uploading…" with a bar (a percentage once the store reports one) and a Stop. Post explains and waits. Stop removes that photo and the rest carry on. |
| Held photo, all waiting | Each says "Shows once checked". The post is held, and the composer's note and the post's notice say so. |
| Held photo, some waiting | The post shows the approved photos only (2 dots). The author sees "1 photo is still being checked", on the card and in the note after Post. |
| Older server (no `limits.photos`) | "Add a photo" / "Change photo", one file at a time, sent as `photoId`. |
| Carousel | "1 / 5", five dots, ‹ hidden at the start and › at the end. › moves on, and so does a touch swipe. End, Home and the arrow keys work, with focus going to the photo. Only the photo in view and ‹ › are tab stops. Region "Cora C.'s photos", each slide "Photo n of 5". A polite "Photo n of 5" is heard once per move, not for each photo slid past. A tap opens the shared viewer at that photo with all five, and Escape returns focus. A one-photo post is unchanged. |
| Layout shift | CLS 0.003 while the carousel chunk and photos load. The fallback is the same window plus the dots' row. |
| Reduced motion | Steps jump with no slide, and the dots don't animate. |

## Review skills run

- `ui-ux-behaves:review`
- `ui-ux-behaves:ui-ux-form`
- `ui-design-review:review`
- `ui-consistency:verifying`

No separate agent was available for `ui-consistency:verifying`, so the author compared their own work with the market
ListingForm photos and the shop ProductPhotos. Read that check with this in mind.

### Fixed

1. **Focus lost at the end of a move.** After moving a photo to either end, focus fell to Remove. It now goes to the
   other move button.
2. **Swipe or key presses read wrong mid-slide.** During a smooth slide the count and the live region passed through
   every photo, and a quick second key press used a passing value. The carousel now keeps the photo it is heading for
   until it arrives. A finger on the strip takes over.
3. **Previews were too big.** Two to a row at 375 px made six photos two screens tall. They are now three to a row.
4. **The × covered too much of a small preview.** It is drawn as a smaller circle on a 44 px target.
5. **"Uploading… 0%".** The percentage now shows only once there is one.
6. **The daily-limit message didn't fit a small preview.** It was a long sentence under the tile. The tile now says
   "Today's limit", with the full sentence once below the photos.
7. **Order buttons wrapped on a failed photo.** Try again plus two move buttons didn't fit. Only uploaded photos can
   be moved now, since a failed one must be retried or removed first.
8. **Retry was an icon only.** It is now the app's "Try again" text button, named "Try photo n again" for screen
   readers.
9. **Rows of tools didn't line up.** A state line sat above the tools on some previews only. Tools now come before
   the state line.
10. **The waiting photo wasn't mentioned after Post.** The note after posting now says it, not only the card.
11. **"Wait for the photos…" stayed after the wait was over.** It now goes once every photo is in.
12. **The carousel count wasn't where the shop puts it.** It sat at the top. It is now bottom-left, like the shop's
    product photos.

### Kept as is, on purpose or for later

- **Post stays pressable while photos upload.** Pressing it says why it waits, rather than greying it out silently.
- **No warning on leaving the composer.** Leaving with typed words or photos doesn't ask first. That was already the
  case for words. Uploads in progress stop when the composer goes away.
- **An unreachable photo store keeps saying "Uploading…".** The store library retries for up to 90 s before
  "Didn't upload" shows. Stop is there the whole time.
- **Queued photos say "Uploading…" too.** Photos go up one after another, so a later photo shows "Uploading…" and
  the moving bar while it waits its turn.
- **The carousel isn't shared.** The shop, the market and the post card now each have their own scroll-snap carousel.
  That makes three, and a shared component would be worth it. It wasn't done here because it would change the shop
  and market screens.
