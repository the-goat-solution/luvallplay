# Marketplace trade ratings: design

"Ratings" elsewhere in this repo are badminton SKILL ratings. Everything here is a TRADE rating
(seller and buyer reputation): tables `market_trades`, `market_trade_ratings`, code `tradeRating`,
`lib/marketplace/trades.ts` and `trade-ratings.ts`, report target `trade_rating`.

## What Facebook Marketplace does, and what we take from it

Facebook offers a rating only after the seller marks the item sold **to a named buyer**; only those
two can rate; the buyer is asked to confirm the purchase; one rating each; both get prompts; reviews
show on the public profile; a review can be reported. We keep all of that and add two things Facebook
is weak on: ratings are **blind** (as Airbnb's), and a trade must be **complete** before anyone rates.

## The trade, on top of the existing state machine

Nothing existing changes: listing `active → committed → sold`, commitments
`requested → confirmed`, `markSold`, `release`, the contact step.

A **trade** is created by `markSold`, and only when the listing was `committed`, that is, the seller
had confirmed one buyer (`market_commitments.state = 'confirmed'`). One trade per listing, ever.

```
markSold (listing committed, a confirmed buyer)
        │
        ▼
  awaiting_buyer ──buyer: "I received it"──────────────► completed ── ratings open 30 days
        │  ├─ 7 days with no answer (auto) ────────────► completed
        │  ├─ buyer: "I didn't get it" ──► disputed ──buyer changes their mind (30 days from sale)──► completed
        │  └─ seller releases / buyer withdraws ──► cancelled
```

| State | Meaning | Ratings |
|---|---|---|
| `awaiting_buyer` | Seller said "sold to this buyer". The buyer is asked to confirm. | closed |
| `completed` | Buyer confirmed (`completed_by = buyer`) or 7 days passed with no dispute (`auto`). | open until `completed_at + 30 days` |
| `disputed` | Buyer says the sale didn't happen. | closed. The buyer is pointed to Report (existing queue). |
| `cancelled` | The seller released the buyer, or the buyer withdrew, before completion; or an account in it was deleted. | closed, final |

The 7-day auto-completion is computed when read (`confirm_by <= now()`), so it never waits for a job;
the daily cron (`market-expire`) writes it down and sends the "rate your trade" notices.

## Who can rate, and when

- Only the trade's seller and buyer. Who is rated is read from the trade, never from the request.
- Only while the trade is `completed` and `now < rating_closes_at` (30 days).
- Once each: the key is `(trade_id, rater_role)`. A repeat with the same stars and words answers the
  same rating (a retry is safe); a different one is `409 already_rated`.
- 1 to 5 stars, an optional comment of at most 300 characters. The comment goes through the listings'
  screens: no phone, email, link, handle or chat-app name, no banned item, no word the screen refuses
  or would hold (`not_allowed`).
- **Blind.** A rating is published (`published_at`) when both have rated, or when the window closes.
  Until then only its writer sees it; the other side learns only *that* they were rated.
- **Edit.** The writer may change it for 24 hours, and only while it is still unpublished. Once the
  other side's rating can be seen, it is frozen: nobody can answer a bad rating by rewriting theirs.
- The rater must have the Marketplace now (not suspended, joined under the current rules).

## Edge cases

| Case | What happens |
|---|---|
| Seller marks sold with no confirmed buyer (sold elsewhere) | No trade, no ratings. |
| Seller marks sold to a buyer who never got it | Buyer taps "I didn't get it": `disputed`, nobody rates. A false "sold" earns nothing. |
| Buyer never answers | Auto-complete after 7 days; both may rate for 30 days. The buyer was told (push + Inbox) and can still dispute before then. |
| Seller releases, or buyer withdraws, after "sold" but before completion | Trade `cancelled`. After completion a release changes nothing: a rating can't be dodged. |
| Rating window passes | `409 not_open`. One-sided ratings are published by the cron. |
| A block between the two, before or after the trade | Rating is still allowed (blocking must not erase a bad rating). No notice crosses a block, and each never sees the other's name or words in lists. |
| Rater suspended | `403 suspended` (the gate). The window keeps running. |
| Rated person suspended | Still rateable; their profile is hidden while suspended. |
| Account deleted (either side) | Ratings **about** them are deleted. Ratings they **wrote** keep their stars, anonymised: `rater_id` NULL, the comment deleted, shown as "a former member". The other person's reputation is theirs and must not change because someone left; the stars alone, with no name and no words, are no longer the leaver's personal data. An unfinished trade is `cancelled`. |
| Listing removed by a moderator, or hidden | No new ratings (`not_open`): moderation wins. Published ratings stay; the listing's title is no longer shown with them. |
| Seller removes their own sold listing | The trade and its ratings stand. |
| Duplicate calls, double taps | Confirm, dispute and rate take the trade's row lock; the unique key is the backstop. |
| Two submits at once | Serialised by the trade's row lock: both saved, both published together. |
| Self-rating | Impossible: seller ≠ buyer (table check), and the person rated comes from the trade. |
| Retaliation | Blind publication, edits frozen at publication, one rating each, reports. |
| A club's own listing | No trade and no ratings in this version: the seller is a club, not a member with a public profile. |

## Public

Published, visible ratings are public to anyone with the Marketplace who can see the member:
average, count and 1-to-5 distribution, **as seller and as buyer separately**, and the recent
comments with the rater shown as first name + initial. On a listing: the seller's summary.

## Reports and moderation

`trade_rating` is a report target (existing `moderation.report`), filed against the rater, in the
listing's club. A moderator hides (out of the summary and lists), restores or removes it from the
existing review queue. Nothing is hidden by reports alone.

## Notifications (docs/NOTIFICATIONS.md)

All through `notifyPlayer`, kind `social`, after the action committed, each claimed once
(`UPDATE … WHERE …_at IS NULL`). Never to the actor, a deleted or suspended account, or across a block.

| Event | Who | Type | Push |
|---|---|---|---|
| Seller marks sold to you | buyer | `tradeConfirm` | yes (needs an answer) |
| Trade complete: rate it | the other side (both, when automatic) | `tradeRate` | yes |
| You were rated | the person rated | `tradeRated` | yes |
| Buyer says they didn't get it | seller | `tradeDisputed` | no (Inbox) |

No new push kind: a "Marketplace" switch in Settings would show the hidden module to everyone.
When the Marketplace leaves its pilot, give it its own kind.
