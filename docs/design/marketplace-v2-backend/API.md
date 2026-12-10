# Marketplace v2: the API contract

For whoever builds the Marketplace's screens. Everything here is built, tested and on the branch; the typed client (`api.market.*` from `@luvallplay/api`) and the app's hooks (`apps/app/src/screens/market/data.ts`) already speak it. The zod schemas in `packages/api/src/schemas/market.ts` are the source of truth for types; this page says what the fields mean and when they change.

Why ratings work the way they do: [ratings-design.md](./ratings-design.md).

**Words.** "Ratings" elsewhere in this product are badminton skill ratings. Everything here is a **trade rating**: what a seller and a buyer say about each other after a sale. In code: `market_trade_ratings`, `tradeRate`, `trade_rating`.

## Contents

1. [What every endpoint shares](#1-what-every-endpoint-shares)
2. [Search: one field](#2-search-one-field)
3. [Delivery options](#3-delivery-options)
4. [Photos: up to ten](#4-photos-up-to-ten)
5. [The seller block](#5-the-seller-block)
6. [Trades](#6-trades)
7. [Trade ratings](#7-trade-ratings)
8. [Profiles](#8-profiles)
9. [From Community to the Marketplace](#9-from-community-to-the-marketplace)
10. [Notifications](#10-notifications)
11. [Reporting a rating](#11-reporting-a-rating)
12. [The app's hooks](#12-the-apps-hooks)
13. [How to seed](#13-how-to-seed)
14. [What changed for existing screens](#14-what-changed-for-existing-screens)

## 1. What every endpoint shares

Base path `/api/v1/app`. Signed in (`Authorization: Bearer <token>`). All Marketplace endpoints answer on the home API host (as today).

| Answer | When |
|---|---|
| `404 {"error":"module_off"}` | The person has no Marketplace (none of their clubs has it, the platform switch is off, under 18 flag, …). Every `market.*` endpoint, old and new: a contract test walks them all. |
| `403 {"error":"suspended"}` | A moderator paused the person's Marketplace access. |
| `403 {"error":"not_member"}` | Endpoints that need a Marketplace member (joined, 18+, current rules): rating and editing a rating. |
| `404 {"error":"not_found"}` | Nothing there **for this person**. Someone else's trade, a blocked member, a made-up id and a malformed id all answer exactly this. |
| `400 {"error":"bad_request"}` | The body or query doesn't fit the schema. |
| `429` | The shared limiter. |

New endpoints:

| Client | Method and path | For |
|---|---|---|
| `market.trades` | `GET /market/trades` | The person's sales and purchases between members |
| `market.trade` | `GET /market/trades/{id}` | One of them |
| `market.tradeConfirm` | `POST /market/trades/{id}/confirm` | Buyer: "I received it" |
| `market.tradeDispute` | `POST /market/trades/{id}/dispute` | Buyer: "this didn't happen" |
| `market.tradeRate` | `POST /market/trades/{id}/rating` | Rate the other person |
| `market.tradeRateEdit` | `PATCH /market/trades/{id}/rating` | Change one's own rating, while allowed |
| `market.member` | `GET /market/members/{publicId}` | Another member's public profile |
| `market.memberRatings` | `GET /market/members/{publicId}/ratings` | Their ratings, a page at a time |
| `market.profile` | `GET /market/profile` | "My profile" |

Changed endpoints (all additions; nothing was removed or renamed): `market.me`, `market.browse`, `market.listing`, `market.mine`, `market.create`, `market.update`, `market.sold`, `social.profile`, `moderation.report`.

`market.me` now carries the numbers a form needs, so no screen hard-codes them:

```json
{
  "limits": {
    "photos": [1, 10],
    "ratingComment": 300,
    "tradeConfirmDays": 7,
    "tradeRatingDays": 30,
    "ratingEditHours": 24,
    "search": 100,
    "…": "the limits that were there before"
  },
  "deliveryOptions": ["delivery", "pickup", "meetup"]
}
```

## 2. Search: one field

`GET /market/listings?text=…` (`market.browse`). One text field searches the item's name and description, the town, and the price, all together. The person types; the server works out what is what.

| Typed | Read as |
|---|---|
| `astrox` | The word, in the title, the description or the town |
| `đà nẵng`, `Da Nang`, `DA NANG` | The same search: accents and case don't matter |
| `50`, `$50` | A price of 50 (50.00 to 50.99) |
| `50-100`, `50 to 100` | From 50 to 100, both included |
| `under 100`, `<100`, `<=100`, `max 100`, `below 100` | 100 or less |
| `over 100`, `>100`, `min 100`, `above 100` | 100 or more |
| `yonex hamilton under 200` | All three at once: every word must match, and the price |
| `150k`, `1.5tr`, `2m` | 150,000 / 1,500,000 / 2,000,000 (Vietnamese and English shorthand) |
| `dưới 100`, `trên 100`, `50 đến 100` | The Vietnamese words for under, over, to |

Rules worth knowing:

- **Prices are in the listing's own currency, in whole units.** "under 100" finds a 99 NZD racquet and a 90 VND item alike; there is no conversion.
- **Words under three letters are left out** (the index can't serve them). If nothing typed can be searched ("áo"), nothing matches. `searchHasWords(q)` in `logic.ts` tells the screen, so it can say so.
- A number of three digits or more typed alone ("9900") matches by price **or** as a word in the listing ("Thruster K 9900").
- Only the first 100 characters are read (`limits.search`). At most 8 words.
- Filters still apply (`sport`, `category`, `seller`), blocked and suspended people's listings are still left out, and the pages are the same (`before` + `beforeId` from `next`).

The answer says what the server read, and each card says what matched:

```json
{
  "listings": [
    {
      "id": 9,
      "title": "Yonex Astrox 88D, 4U, restrung in October",
      "priceMinor": 15000,
      "currency": "NZD",
      "city": "Hamilton",
      "matched": ["title", "city", "price"],
      "…": "the rest of a card, section 5"
    }
  ],
  "next": null,
  "search": { "words": ["yonex", "hamilton"], "price": { "min": null, "max": 200 } }
}
```

- `search` is `null` when no text was sent. `search.price` is `null` when no price was asked for. Use it to show "Under 200" as a removable chip, or "Showing results for …".
- `matched` is any of `title`, `description`, `city`, `price`; left out when nothing was searched.
- Highlighting: `searchHighlights(text, search)` (from `logic.ts`) gives `[start, end)` pairs for a title or town, accents and case ignored. `matched: ["description"]` with no highlight in the title means "found in the description": say so on the card if you like.

**Debounce.** `useDebounced(text)` (300 ms, `SEARCH_DEBOUNCE_MS`) gives the value to pass to `useBrowse`; clearing the field takes effect at once. `useBrowse` keeps the previous results on screen while the next search loads, so the list doesn't flash empty.

## 3. Delivery options

How the buyer gets the item. Any of three, at least one, any combination:

| Value | Meaning |
|---|---|
| `delivery` | The seller sends or brings it |
| `pickup` | The buyer collects it |
| `meetup` | The two meet in a public place |

- **Create** (`market.create`): `deliveryOptions: ["delivery", "meetup"]`. Left out, it is `["pickup", "meetup"]` (so the app released before this change keeps working).
- **Update** (`market.update`): `deliveryOptions` replaces the list.
- **Read**: on every card and listing (`market.browse`, `market.listing`, `market.mine`, `market.profile`, `market.member`), always in the order `delivery`, `pickup`, `meetup`, whatever order was sent.
- Refusals: `400 {"error":"delivery_required"}` (empty list), `400 {"error":"delivery_invalid"}` (anything else, or a value that isn't one of the three). Words for both are in the `market` i18n namespace (`err_delivery_required`, `err_delivery_invalid`; labels `delivery_delivery`, `delivery_pickup`, `delivery_meetup`, `field_delivery`, `field_delivery_hint`) in en, vi and zh.
- Listings made before this change read as `["pickup", "meetup"]`: that is what a listing meant until now.

**When a change takes back a buyer's request.** A listing's `termsVersion` goes up when the seller changes what a buyer agreed to (title, description, price, condition, photos); waiting buyers are then asked to commit again. For delivery options the rule is: **taking an option away bumps it; adding one doesn't.** A buyer who asked while "delivery" was offered agreed to something that is no longer true once it is gone; a buyer who asked for pick-up loses nothing when delivery is added. `editChangesTerms` in `logic.ts` still lists the old fields only: add this rule there when you build the form's warning.

**The safety notice stays.** "Meet in a public place and check the item before you pay" is still shown on every listing, including delivery-only ones; reword for delivery if you wish (e.g. "pay on delivery, never in advance"), but don't remove it.

## 4. Photos: up to ten

- A listing takes **1 to 10** photos (`limits.photos`). The eleventh is `400 {"error":"too_many_photos"}`.
- **Order is the seller's**: `photoIds` in `market.create` and `market.update` is the order; **the first is the cover**. To reorder, send the same ids in the new order.
- A card has `cover: { url, width, height } | null` and `photoCount`. `photoUrl` (the old field) is still there with the same address.
- A listing has `photos[]`, each `{ position, url, width, height, state, id? }`:
  - `url` is the full-size display file (not a thumbnail); `width` and `height` are its pixel size, for laying out a full-screen viewer without a jump. They can be `null` for old photos: measure on load then.
  - `state`: `approved`, `waiting` (the image check hasn't passed it yet) or `gone`.
  - `id` is given only to the seller of their own listing: send it back in `photoIds` to keep the photo.
- **A listing with a photo that isn't approved is not in browse**, and is not shown to anyone but its seller. The seller sees it with `own.photoCheck: "waiting"` (or `"refused"`), and sees their own waiting photo's `url`; nobody else ever gets the address of a photo that isn't approved.
- Uploading is unchanged (`useListingPhotoUpload`): one photo at a time, then `photoIds`.

## 5. The seller block

Every card and every listing of a **player's** has `seller`. A **club's** listing has `seller: null` and `club: { name }` instead (show the Club badge).

On a card (browse, a profile's listings):

```json
"seller": { "publicId": "cRfISEpsGxOy", "displayName": "Cora Coach", "rating": { "average": 5, "count": 1 } }
```

On a listing (`market.listing`), the same plus the full summary and when they joined:

```json
"seller": {
  "publicId": "cRfISEpsGxOy",
  "displayName": "Cora Coach",
  "rating": { "average": 5, "count": 1 },
  "ratings": {
    "asSeller": { "count": 1, "average": 5, "distribution": [0, 0, 0, 0, 1] },
    "asBuyer": { "count": 0, "average": null, "distribution": [0, 0, 0, 0, 0] },
    "overall": { "count": 1, "average": 5, "distribution": [0, 0, 0, 0, 1] }
  },
  "joinedAt": "2026-12-10T03:21:13.298Z"
}
```

- `rating` on a card is their rating **as a seller** (what a buyer wants to know). `average` is `null` with no ratings: show "No ratings yet", never "0".
- `average` is rounded to one decimal. `distribution` is how many 1-star, 2-star … 5-star ratings, in that order.
- `publicId` is the member's Marketplace id (12 letters and digits). It opens their profile (section 8) and filters browse: `GET /market/listings?seller=<publicId>` gives that member's listings only, with every other filter and the search still working. An id nobody has gives an empty list, not an error.

## 6. Trades

A **trade** is one sale between two members. It is opened by the server, never by the app: when a seller marks a listing sold (`market.sold`) **and** had confirmed a buyer, the answer carries it:

```json
{ "ok": true, "trade": { "id": 3, "status": "awaiting_buyer", "role": "seller", "…": "below" } }
```

`trade` is `null` when there is nothing to rate: a listing marked sold with no confirmed buyer (sold elsewhere), and every club listing.

### States

```mermaid
stateDiagram-v2
    [*] --> awaiting_buyer: seller marks sold (a buyer was confirmed)
    awaiting_buyer --> completed: buyer confirms, or 7 days pass
    awaiting_buyer --> disputed: buyer says it didn't happen
    disputed --> completed: buyer confirms after all (within 30 days of the sale)
    awaiting_buyer --> cancelled: seller releases the buyer, or the buyer withdraws
    disputed --> cancelled: seller releases the buyer, or the buyer withdraws
    completed --> [*]: ratings open for 30 days
```

| Status | Meaning | Who can do what |
|---|---|---|
| `awaiting_buyer` | The seller says it's sold; the buyer hasn't answered | Buyer: confirm or dispute. Nobody rates yet. |
| `completed` | The buyer confirmed (`completedBy: "buyer"`), or 7 days passed with no answer (`"auto"`) | Both may rate until `ratingClosesAt` |
| `disputed` | The buyer says it didn't happen | Nobody rates. The buyer may still confirm for 30 days after the sale. |
| `cancelled` | Undone before it completed | Nothing. Shown only as history. |

There is no path out of `completed`: once a trade is complete, releasing the buyer doesn't undo it or its ratings.

### A trade, as one of its two people reads it

```json
{
  "trade": {
    "id": 3,
    "listing": { "id": 3, "title": "RSL Classic shuttles, tube of 12", "priceMinor": 3000, "currency": "NZD", "cover": { "url": "https://…/tube-4.svg", "width": 1200, "height": 1200 } },
    "role": "buyer",
    "other": { "publicId": "qarBjrJQ4nGQ", "displayName": "Mia Member" },
    "status": "awaiting_buyer",
    "soldAt": "2026-12-10T03:21:16.774Z",
    "confirmBy": "2026-12-17T03:21:16.774Z",
    "completedAt": null,
    "completedBy": null,
    "disputedAt": null,
    "ratingClosesAt": null,
    "canConfirm": true,
    "canDispute": true,
    "canRate": false,
    "myRating": null,
    "theirRated": false,
    "theirRating": null
  }
}
```

- `role` is the reader's own side. `other` is the other person; `null` when their account is gone, they are suspended, or the two have blocked each other (show "A former member" / no name, and no link).
- `listing` is `null` when the listing is gone or a moderator took it down.
- **Use `canConfirm`, `canDispute` and `canRate` to decide which buttons to show.** Don't work it out from `status` and dates: the server already has (window open, not rated yet, listing not taken down, other account still there).
- `confirmBy`: when it will count as received by itself. Good copy for the buyer: "Confirm by 17 Dec, or it counts as received."

### Where a screen gets trades

- `market.listing` → `listing.trade` (only for its seller and its buyer; `null` or absent for everyone else). **Notifications open `/market/<listingId>`**, so the listing screen is where "Did you get it?" and "Rate" must appear.
- `market.mine` and `market.profile` → each sold listing's `trade`.
- `market.trades` → all of the person's trades, newest first, as seller and as buyer (the buyer has no other list of what they bought).
- `market.trade` → one.

### Confirm and dispute

`POST /market/trades/{id}/confirm` and `POST /market/trades/{id}/dispute`, no body. Both answer `{ "trade": … }` as it is now.

| Answer | When |
|---|---|
| `200` | Done. Doing it again is also `200` with the same trade (safe to retry). |
| `403 forbidden` | The seller tried (only the buyer confirms or disputes) |
| `409 not_open` | Too late or not possible: already completed (dispute), cancelled, or a dispute older than 30 days (confirm) |
| `404 not_found` | Not this person's trade |

On `409`, refetch the trade and show what it is now; the hooks do this for you.

## 7. Trade ratings

Each side rates the other **once**: 1 to 5 stars and an optional comment of up to 300 characters (`limits.ratingComment`).

`POST /market/trades/{id}/rating` with `{ "stars": 5, "comment": "Exactly as described." }` (`comment` optional or `null`). Answers `{ "trade": … }`.

| Answer | When |
|---|---|
| `200` | Rated. Sending exactly the same again is `200` too (a retry after a lost answer). |
| `400 stars_invalid` | Not a whole number from 1 to 5 |
| `400 too_long` | Comment over 300 characters |
| `400 not_allowed` | The comment has a phone number, an email, a link or a chat app's name (the same rule as listings and questions) |
| `409 not_open` | **Too early or too late**: the trade isn't completed, the 30 days have passed, the listing was taken down by a moderator, or the other person's account is gone |
| `409 already_rated` | They rated already (with something different) |
| `403 not_member` | Not a current Marketplace member |
| `404 not_found` | Not their trade |

Who is rated is always the other person of the trade: the body can't name anyone.

### Blind until both have rated

Neither side sees the other's rating until **both have rated, or the 30 days end**. Until then:

```json
"myRating": { "id": 7, "stars": 4, "comment": "Friendly, a little late.", "createdAt": "…", "editedAt": null, "editableUntil": "2026-12-11T03:21:15.400Z", "published": false, "state": "visible" },
"theirRated": true,
"theirRating": null
```

- `theirRated: true` with `theirRating: null` means "they rated you; rate them to see it". That is the hook that gets the second rating.
- Once both have rated, `theirRating` is `{ id, stars, comment, createdAt }` and `myRating.published` is `true`. From then both count in the public summaries.
- A one-sided rating becomes public when the window closes (it reads as published from that moment; the daily job writes it down).
- `myRating.state: "hidden"` means a moderator hid it: tell its writer plainly ("A moderator hid this rating"). It counts nowhere.

### Editing

`PATCH /market/trades/{id}/rating` with `{ "stars": 4, "comment": null }` (both fields, `comment: null` clears it).

- Allowed until `myRating.editableUntil`: for 24 hours after writing it, and only while it is unpublished. `editableUntil: null` means it can't be changed: don't show Edit.
- `409 not_editable` after that; `404 not_found` when they haven't rated.
- There is no delete. A rating that breaks the rules is reported (section 11).

## 8. Profiles

### Another member: `GET /market/members/{publicId}`

```json
{
  "member": { "publicId": "cRfISEpsGxOy", "displayName": "Cora Coach", "joinedAt": "2026-12-10T03:21:13.298Z" },
  "mine": false,
  "ratings": {
    "asSeller": { "count": 1, "average": 5, "distribution": [0, 0, 0, 0, 1] },
    "asBuyer": { "count": 0, "average": null, "distribution": [0, 0, 0, 0, 0] },
    "overall": { "count": 1, "average": 5, "distribution": [0, 0, 0, 0, 1] }
  },
  "completedTrades": { "asSeller": 1, "asBuyer": 1 },
  "listings": [ { "id": 7, "title": "Racquet bag, holds 6", "…": "a card" } ],
  "next": null
}
```

- `listings` is the first page of their listings for sale, exactly as browse would show them to this viewer. More: `useBrowse({ seller: publicId })`, starting from `next`.
- `mine: true` when it is the viewer's own id (link to "My profile" instead).
- `completedTrades` can be higher than the rating counts: not everyone rates.
- **Who can be seen**: a member with a live account, not suspended, who shares at least one Marketplace club with the viewer, and with no block between the two. Anyone else is `404 not_found`, the same as an id nobody has. Show one "This profile isn't available" state for all of it.

### Their ratings: `GET /market/members/{publicId}/ratings`

Query: `as=seller` or `as=buyer` (the role **they** were in; leave out for all), and `before` + `beforeId` from `next` for the next page (both or neither: one alone is `400`). 20 a page, newest first.

```json
{
  "ratings": [
    { "id": 1, "stars": 5, "comment": "Exactly as described. Cora brought it to Friday's play day.", "as": "seller", "by": "Mia M.", "at": "2026-12-10T03:21:13.929Z" }
  ],
  "next": null
}
```

- `by` is the writer's first name and initial. It is `null` (and `comment` is `null`) when the writer has left, is suspended, or is in a block with the viewer: show "A former member" / "A member" and the stars only. The stars always count.
- Never shown: which listing it was, the price, or the writer's id.

### "My profile": `GET /market/profile`

One call for the signed-in person:

```json
{
  "member": { "publicId": "qarBjrJQ4nGQ", "displayName": "Mia Member", "joinedAt": "2026-12-10T03:21:13.232Z" },
  "ratings": { "asSeller": { "…": "" }, "asBuyer": { "count": 1, "average": 5, "distribution": [0, 0, 0, 0, 1] }, "overall": { "…": "" } },
  "completedTrades": { "asSeller": 0, "asBuyer": 1 },
  "listings": {
    "active": [ { "id": 9, "title": "Yonex Astrox 88D, 4U, restrung in October", "…": "a market.mine listing" } ],
    "committed": [],
    "sold": [ { "id": 3, "title": "RSL Classic shuttles, tube of 12", "trade": { "id": 3, "status": "awaiting_buyer", "…": "a trade" }, "…": "" } ],
    "expired": []
  },
  "counts": { "active": 1, "committed": 0, "sold": 1, "expired": 0 }
}
```

- Each listing is exactly a `market.mine` listing (with `commitments`, `unanswered`, `own`, `trade`), so the My listings row component works as it is.
- Groups: `active` (for sale), `committed` (a buyer is confirmed), `sold`, `expired`. Removed listings are in none.
- `member` is `null` for someone who has access but hasn't joined yet (send them to Join).
- What they **bought** isn't here: that is `market.trades` with `role: "buyer"`.

## 9. From Community to the Marketplace

`social.profile` (a Community person's page) now has `profile.marketPublicId`: that person's Marketplace id, or `null`.

- It is an id only when the viewer has the Marketplace themselves **and** could open that member's Marketplace profile (section 8's rules). Otherwise `null`: show no link.
- With it: link to their Marketplace profile (`market.member`) or straight to their listings (`/market?seller=<id>`; `marketSearch()` in `apps/app/src/lib/market-search.ts` already reads `seller` from the address).

## 10. Notifications

Each of these goes to the person's notifications (the bell) and, where they allow it, as a push. All open **`/market/<listingId>`**.

| Type (`NOTICE_TYPES`) | To | When | Says |
|---|---|---|---|
| `tradeConfirm` | Buyer | The seller marked it sold | "Did you get it?" |
| `tradeRate` | Seller (and the buyer too if it completed by itself) | The trade completed | "Rate how it went. You have 30 days." |
| `tradeRated` | The person rated | The other person rated | First rating: "X rated your trade. Rate X to see it." Second: "You have both rated. Tap to see what X said." |
| `tradeDisputed` | Seller | The buyer said it didn't happen | "X says the sale didn't happen." (bell only, no push) |

- Each is sent once per trade, whatever is retried.
- None is sent across a block, to or about a suspended person, to someone who lost the Marketplace, or about a listing a moderator took down.
- A `tradeRated` notice never says the stars or the comment.
- They are category `social` for the person's notification settings.

Nothing for the app to do but make `/market/<id>` show the right action (section 6).

## 11. Reporting a rating

`moderation.report` takes `targetType: "trade_rating"` with the rating's `id` (from `market.memberRatings` or `trade.theirRating.id`):

```json
{ "targetType": "trade_rating", "targetId": 1, "reason": "harassment", "details": null }
```

- `201` when filed. `404 not_found` when it isn't reportable by this person: not published, hidden already, their own, or about someone they share no Marketplace club with.
- A moderator (the club's, or the platform's) can hide, restore or remove it in Admin → Moderation. Hidden or removed, it leaves every summary and list at once.
- `useMarketActions().report` already accepts `trade_rating`.

## 12. The app's hooks

In `apps/app/src/screens/market/data.ts`. Data only: no screens were built.

| Hook | Gives |
|---|---|
| `useBrowse({ sport, category, q, seller })` | Pages of cards; `data.pages[0].search` is the echo |
| `useDebounced(value)` | The value once typing pauses |
| `useListing(id)` | A listing with `seller`, `photos`, `deliveryOptions`, `trade` |
| `useMine()` | The person's listings, each with `trade` |
| `useMyProfile()` | `market.profile` |
| `useMember(publicId)` | `market.member` |
| `useMemberRatings(publicId, as?)` | Infinite pages of ratings |
| `useTrades()`, `useTrade(id)` | The person's trades |
| `useMarketActions()` | Now also `tradeConfirm`, `tradeDispute`, `rate`, `rateEdit`; `sold` answers the trade; `report` takes `trade_rating` |

Types in `logic.ts`: `Trade`, `TradeRating`, `Seller`, `DeliveryOption`, `SearchEcho`, `MemberProfile`, `MemberRatings`, `PublicRating`, `MyProfile`. Helpers: `readSearch`, `searchHighlights`, `searchHasWords`, `marketSearch` (now with `seller`), `SEARCH_DEBOUNCE_MS`.

After any trade action the hooks refresh the trade, the listing, My listings, My profile and member profiles; a refusal refreshes too, because it means the screen was stale. Error codes come from `codeOf(err)`; the words are `err_<code>` in the `market` namespace (`err_stars_invalid`, `err_already_rated`, `err_not_open`, `err_not_editable`, `err_too_long`, `err_not_allowed`).

**Words still to write** (screens' own, in en, vi, zh, and mi where the app has it): everything a new screen says. Only the error words, the delivery labels and Admin's words were added here.

## 13. How to seed

`apps/app/tests/e2e/market-seed.mjs` makes, through the real API:

- Listings for sale with 1, 2, 5 and 10 photos, every mix of delivery options, towns including "Đà Nẵng", a free item, a question answered, a buyer waiting, and a club listing.
- Four trades: `completed` (both rated, public), `oneSided` (only the seller rated: the buyer sees `theirRated`), `awaiting` (the buyer must answer), `disputed`.
- Five signed-in people (`member` Mia, `coach` Cora, `player` Pete, `admin` Adam, and `owner` Olivia, who hasn't joined: the Join screen).

In a screenshot or journey script (the pattern of `market-shots.mjs`):

```js
import { seedMarket, serveMarketPhotos } from "./market-seed.mjs";
const seeded = await seedMarket({ db, api: `${env.base}/api/v1/app`, PEOPLE, JOIN_CLUB_SQL });
await serveMarketPhotos(context); // the photos are drawings served to the browser
// seeded.tokens.player.token → localStorage "lp.token"
// seeded.listings.bundle.id (10 photos), seeded.trades.awaiting.id, seeded.members.coach
```

By itself it starts the harness, seeds, checks the result through the API (14 checks) and prints the ids; `--keep` leaves it running and prints a token per person:

```bash
(cd apps/web && E2E_BUILD=1 pnpm build)
cd apps/app && E2E_PG_URL=postgres://postgres:postgres@localhost:<port> E2E_PORT=<port> E2E_WS_PORT=<port> node tests/e2e/market-seed.mjs --keep
```

For a browser on another origin, also set `APP_ORIGINS` and `PLAYER_APP_URL` to the app's address before starting it.

## 14. What changed for existing screens

Nothing breaks: every change is an added field. Worth doing when you touch them:

- **Listing form**: the photo cap comes from `me.limits.photos` already, so it is ten now. Add the delivery checkboxes (`me.deliveryOptions`); without them a new listing is pick-up + meet-up.
- **Cards**: `cover` (with size), `photoCount`, `seller`, `deliveryOptions`, `matched` are there to use.
- **Browse's empty state**: a search can now be a price alone; `searchHasWords` knows.
- **My listings / listing detail**: a sold listing may carry `trade`. Until a screen shows it, the buyer has no way to confirm, and the trade completes by itself after 7 days.
- **Admin → Club listings** already has the delivery checkboxes, ten photos and a read-only list of the club's published trade ratings.

Screenshots of the existing screens running on this API, and Admin's page: `docs/design/marketplace-v2-backend/shots/`.
