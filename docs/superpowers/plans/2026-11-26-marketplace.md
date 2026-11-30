# Marketplace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A sport-gear marketplace inside the players' app. Players and clubs list items, buyers ask questions in public, a buyer commits, and the seller confirms. Only then do those two people get a button that opens their own email to each other. No messaging and no payments on the platform. Built as a hidden module.

**Architecture:** A global module `marketplace` (`scope: "global"`, `availability: "hidden"`), usable when at least one of the player's clubs has it on and the player has accepted the marketplace rules (18+). Listing rules (banned items, limits, the commitment state machine) are pure code in `@luvallplay/core/marketplace`. Data lives in `apps/web/lib/marketplace`. Reports, blocks and the review queues are the shared `apps/web/lib/moderation` from the Social plan (Task 2), which this plan **depends on**. Listing photos go through the existing upload and image check. Club listings carry a "Club" badge. Taking payment for them waits on Stripe Connect (audit H5) and isn't in this plan.

**Tech Stack:** as the Social plan: Next.js 16 route handlers, Postgres via `Db`, `@luvallplay/api`, `apps/app` (React, TanStack), `node:test`, journeys.

**Spec:** `docs/plans/luvallplay-build-plan.md` §8 item 4 (Marketplace) and decision G; §4.3; §6.7 (per sport); `./2026-11-26-social-marketplace-security-index.md`; `./2026-11-26-social.md` Task 2 (moderation tables and library).

## Global Constraints

- **The Social plan's code-review facts and rules apply here unchanged:**
  - role `luvallplay_app`; admin pages under `app/admin/(console)/`; app journeys in `apps/app/tests/e2e/app.mjs`
  - the `Result` type in `lib/moderation/result.ts`
  - the migration PR checklist (`PLATFORM_TABLES`, grants, `DO $$` revokes, `production.sql`, data-guard expectations)
  - other lanes' files changed in `[lane X]` PRs
  - contract `generate` and `snapshot`
  - the `moderation` module (Marketplace `requires: ["moderation"]`)
  - the pilot-list switch (`MARKET_PILOT_TENANTS`, `MARKET_AVAILABILITY` outside production)
  - the photo `purpose` and account-scoped upload from Social Task 4
- **Club listings use `seller_club_id`**, not `tenant_id`: these are platform tables (`tests/tenant-id.test.ts`).
- **Deferred, stated for the owner:** verified shops, promoted items and adverts (build plan §8 item 4), and payment for club listings (waits on Stripe Connect, audit H5).

- Hidden until gate Z passes (including Vietnam's E-commerce Law checks for VN). `404 module_off` without access. Nothing in the app shows the Marketplace without it. "Hidden" works as in the Social plan: on only for clubs in `MARKET_PILOT_TENANTS` (the review demo club first), checked through `marketRoute` before parsing and rate limiting, with a contract test over every `market.*` endpoint.
- **People are shown by a marketplace display name** (`market_members.display_name`, the social one when the person has one) and a public id. Never by real name, `players.id` or email, until the contact step.
- **No contact details in listing text.** Titles, descriptions, questions **and answers** run through `screenText` and a contact pattern check: email addresses, phone numbers (7+ digits in a run, allowing spaces and dashes), URLs, `@handles`, and the words whatsapp, zalo, messenger, telegram, viber, signal. A hit is `not_allowed` ("Keep contact details out of the listing; the contact button appears once a sale is agreed").
- **Terms can't change under a buyer.** Every change to price, title, description, condition or photos bumps `terms_version`. A buyer commits to a version, and a seller can only confirm a buyer whose version is current.
- **Moderation wins over the seller.** A listing a moderator hid or removed can't be renewed, edited, marked sold, confirmed or contacted by its seller. `removed_by_moderation` is final.
- **Suspensions** use the Social plan's `player_suspensions` (scope `market` or `all`), so a marketplace-only person can be suspended too, and re-registering doesn't clear it.
- **The contact step shares a login email.** The buyer agrees to it on the commit screen ("If the seller accepts, they'll get your email address, and you'll get theirs"), and the time is stored. A buyer can commit to a listing once, ever, and hold at most 10 open commitments.
- Writes use `failClosed` shared rate limits and `withPlayerLock` for caps (encryption plan, Task 8). Cross-club reads use the Social plan's `SECURITY DEFINER` function pattern (`market_clubs_of(player_id)`), and database tests also run under `TENANT_SCOPE=enforce` with two clubs.
- **Adults only:** an 18+ confirmation and the marketplace rules (version `"2026-12"`) are accepted once, before the first listing, question or commitment.
- **No messaging on the platform.** Questions and answers are public on the listing. The contact button appears only for the seller and the buyer the seller confirmed. It returns a `mailto:` link, and every reveal is logged.
- **Player listings are unverified:** no payment through the platform, and every player listing shows the notice "Luvallplay doesn't check sellers or items. Meet in a public place and check the item before you pay." in both languages. Club listings (created in Admin by an owner or admin) show a "Club" badge.
- Limits: title 3–80 characters, description ≤2,000, 1–6 photos, price `0` (shown as "Free") to `10,000,000` minor units in the club's currency, at most 20 active listings per player, a question ≤300, an answer ≤600, 20 questions a day per player.
- Listings expire after **30 days**. A seller can renew up to 3 times. Sold and expired listings disappear from browse within a day (daily cron).
- Categories: `racquets`, `shoes`, `clothing`, `bags`, `balls_shuttles`, `strings_grips`, `training`, `other`. Every listing has a `sport` from its seller's club's sports. Conditions: `new`, `like_new`, `good`, `fair`.
- Location is a town or city only, never an address.
- Banned: weapons, drugs and prescription medicine, alcohol, tobacco and vapes, animals, counterfeit goods, adult content, personal data, gift cards and vouchers, tickets above face value. The rule list is data in `packages/core/src/marketplace/banned.ts`, reviewed by the owner and counsel at the gate.
- Blocks from the Social plan apply here: neither person sees the other's listings or questions, and neither can commit to the other's listing.
- Everything in English and Vietnamese (namespace `market`). UI follows the index's design rules. Migration additive, numbered at merge, rehearsed.

## Review Focus

1. **Two buyers commit at the same moment and the seller taps confirm on both.** Exactly one is confirmed; the other is declined; the listing is `committed`. Task 3 test with two concurrent transactions.
2. **The seller edits the price or description after a buyer has committed.** Blocked (`409 committed`) until the seller releases the buyer. The buyer must never be confirmed on terms they didn't see. Task 2 test.
3. **The contact endpoint called by anyone else** (a third player, a declined buyer, a blocked person, the seller after deleting their account) returns `404 not_found` and logs nothing. Task 3 test.
4. **A price typed as "1.234,50" or "$1,234.50"** in the app gives the same minor units (parsed with the club's country pack, `@luvallplay/core/money`) or a clear `price_invalid`. Task 1 test.
5. **A listing whose photo is still `needs_review`** isn't shown in browse until the photo is approved; its seller sees "Waiting for a photo check". Task 2 test.
6. **The seller changes the price after a buyer taps "I want to buy" but before confirming.** The pending buyer is withdrawn and told why, and confirming a stale commitment gives `409 terms_changed`. Task 3 test.
7. **A listing title containing `&cc=`, `%0d%0a` or `?body=`** can't inject anything into the contact step, because the API returns `{ email, subject }` as JSON and the app builds the `mailto:` with `encodeURIComponent`. Task 3 test.

---

### Task 1: The rules, as pure code

**Files:**
- Create: `packages/core/src/marketplace/index.ts`, `rules.ts`, `banned.ts`, `commitments.ts`
- Modify: `packages/core/package.json` (export `"./marketplace"`)
- Test: `apps/web/tests/market-rules.test.ts`

**Interfaces:**
- Consumes: `screenText`, `cleanText` from `@luvallplay/core/social` (Social Task 1); `@luvallplay/core/money`.
- Produces:
  - `MARKET_LIMITS = { title: [3, 80], description: 2000, photos: [1, 6], priceMax: 10_000_000, activePerSeller: 20, question: 300, answer: 600, questionsPerDay: 20, days: 30, renewals: 3 } as const`, `MARKET_RULES_VERSION = "2026-12"`, `CATEGORIES`, `CONDITIONS`
  - `checkListing(input: ListingInput, ctx: { currency: string; sports: readonly string[] }): { ok: true; value: CleanListing } | { ok: false; errors: ListingError[] }` with `ListingError` one of `title_required | title_too_long | description_too_long | price_invalid | category_invalid | condition_invalid | sport_invalid | photos_required | too_many_photos | banned_item | not_allowed`
  - `parsePrice(raw: string, currency: string, locale: "en" | "vi"): number | null` (minor units)
  - `type CommitState = "requested" | "confirmed" | "declined" | "withdrawn" | "released"` and `nextCommitState(current: CommitState, event: "confirm" | "decline" | "withdraw" | "release"): CommitState | null` (`null` = not allowed)

- [ ] **Step 1: Failing tests:** each `ListingError`; a banned word in title or description gives `banned_item` (with diacritics folded, e.g. "thuốc lá điện tử" and "thuoc la dien tu"); Review Focus 4; every allowed and refused transition of `nextCommitState` (e.g. `requested + confirm → confirmed`, `declined + confirm → null`, `confirmed + release → released`).
- [ ] **Step 2: Run** `pnpm --filter web exec node --import ./tests/register.mjs --test tests/market-rules.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** **Step 4: Run.** Expected: PASS, plus `pnpm --filter "./packages/*" typecheck`.
- [ ] **Step 5: Commit** `feat(market): listing rules, banned items and the commitment states as pure code`

### Task 2: Tables and listings

**Files:**
- Create: `packages/db/migrations/00NN_marketplace.sql`, entries in `packages/db/schema.ts` and `meta/_journal.json`
- Create: `apps/web/lib/marketplace/members.ts`, `listings.ts`, `browse.ts`
- Test: `apps/web/tests/market-listings.test.ts` (database test)
- Docs: `docs/rehearsals/2026-12-marketplace.md`

**Tables** (platform-wide, per region):
- `market_members (player_id PK, adult_confirmed_at NOT NULL, rules_version NOT NULL, created_at)`
- `market_listings (id bigserial, seller_player_id NOT NULL, seller_club_id NULL → tenants /* set = club listing */, sport, category, condition, title, description, search_text /* folded title + description */, price_minor CHECK (price_minor BETWEEN 0 AND 10000000), currency CHAR(3), city, status CHECK IN ('active','committed','sold','expired','removed') DEFAULT 'active', renewals SMALLINT DEFAULT 0 CHECK (renewals <= 3), expires_at NOT NULL, created_at, updated_at)`, indexes `(status, created_at DESC, id DESC)`, `(seller_player_id, status)`, `(sport, category, status)`
- `market_listing_photos (listing_id → market_listings ON DELETE CASCADE, position SMALLINT CHECK 1..6, photo_id → the existing photos table, PK both)`
- `market_questions (id, listing_id ON DELETE CASCADE, asker_id, body, answer, answered_at, state CHECK IN ('visible','held','hidden','removed'), created_at)`
- `market_commitments (id, listing_id ON DELETE CASCADE, buyer_id, state CHECK IN (…five…), created_at, updated_at)`, partial unique `(listing_id) WHERE state = 'confirmed'`, partial unique `(listing_id, buyer_id) WHERE state = 'requested'`
- `market_contact_reveals (id, listing_id, viewer_id, created_at)` (append-only; app role can't update or delete)

**Interfaces:**
- Consumes: Task 1; `blockedEitherWay`, `notBlockedSql` (Social Task 2); the existing photo upload and `moderateImage`.
- Produces:
  - `joinMarket(db, playerId, input: { adultConfirmed: true; rulesVersion: string }): Promise<Result<void, "adult_required" | "rules_outdated">>`, `marketAccess(db, playerId): Promise<{ ok: true; clubIds: number[]; member: boolean } | { ok: false; code: "module_off" | "suspended" }>` (a Social suspension also applies here)
  - `createListing(db, sellerId, input: ListingInput & { clubId: number; photoIds: number[] }): Promise<Result<Listing, ListingError | "not_member" | "too_many_active" | "photo_not_found">>`
  - `updateListing(db, sellerId, id, patch)` → `Result<Listing, ListingError | "not_found" | "committed">`; `renewListing(...)` → `"renewals_used" | "not_found"`; `markSold`, `removeListing`
  - `browse(db, viewerId, q: { sport?: string; category?: Category; text?: string; city?: string; before?: string; beforeId?: number }): Promise<{ listings: ListingCard[]; next: Cursor | null }>`: only `active`, not expired, every photo approved, no blocked sellers, no suspended sellers; text search on `search_text ILIKE` of the folded words
  - `getListing(db, viewerId, id): Promise<Result<ListingDetail, "not_found">>`: the seller also sees their own non-active listings
  - `expireListings(db, now: Date): Promise<number>` (for the cron)
  - `type ListingCard = { id; title; priceMinor; currency; city; sport; category; condition; photoUrl; club: { name: string } | null /* club listing badge */; createdAt }`

**Also (security review):**
- Columns: `market_listings` also gets `terms_version INT NOT NULL DEFAULT 1`, `hidden_at timestamptz`, `removed_by_moderation BOOLEAN NOT NULL DEFAULT false`; `market_members` gets `display_name` and `public_id`; `market_commitments` gets `terms_version`, `email_share_consented_at NOT NULL`, and a `UNIQUE (listing_id, buyer_id)` (one commitment per buyer per listing, ever) in place of the partial one.
- `city` is a cleaned string of 2–40 letters, spaces, hyphens and apostrophes: no digits, so no street addresses.
- `browse` text search escapes `%`, `_` and `\` before `ILIKE`, and the migration adds `CREATE EXTENSION IF NOT EXISTS pg_trgm` with a trigram index on `search_text` (rehearse on the Neon branch: Neon supports `pg_trgm`).
- `createListing` on the player endpoint **never** sets `seller_club_id`; the body schema has no field for it. Only the Admin path (Task 6) sets it, from the session's club after an owner or admin check. The `PATCH` body schema is `.strict()` with only `title`, `description`, `priceMinor`, `category`, `condition`, `sport`, `city`, `photoIds`.
- Photos: the same ownership and approval check as Social (`player_photos.player_id = seller`, `approved`, not deleted), re-checked on every browse and detail read, with `purpose = 'market'` so they never reach the Gallery.
- `updateListing` bumps `terms_version` on any term change and sets every `requested` commitment to `withdrawn`, with an in-app notice to each buyer. `renewListing`, `updateListing`, `markSold` and `removeListing` refuse with `not_found` while `hidden_at` is set or `removed_by_moderation` is true.
- `browse` and `getListing` also exclude hidden listings, sellers with `players.deleted_at`, and suspended sellers.
- Tests add: a player `POST` with a club id stores `seller_club_id IS NULL`; a `PATCH` with `status` or `sellerTenantId` gives `400`; renewing a moderator-removed listing is refused; a hidden listing stays hidden after the seller edits it; a title with an email, a phone number or "zalo me" gives `not_allowed`; 25 parallel `createListing` calls leave at most 20 active; a search for `%` matches only a literal `%`.

**Also (code review):**
- Photos: `photo_id integer REFERENCES player_photos(id)`.
- Migration: `REVOKE UPDATE, DELETE ON market_contact_reveals FROM luvallplay_app` inside a `DO $$` block.

- [ ] **Step 1: Failing tests:** Review Focus 2 and 5; the 21st active listing → `too_many_active`; a renewal after three → `renewals_used`; `expireListings` moves past-date listings to `expired` and is idempotent; browse never shows a blocked person's listing; a club listing needs the creator to be that club's owner or admin (via `packages/auth`).
- [ ] **Step 2: Run** (fail). **Step 3: Implement.** **Step 4: Run** `pnpm --filter web test` and `db:drift` (pass).
- [ ] **Step 5: Rehearse** the migration on a Neon branch; write the note.
- [ ] **Step 6: Commit** `feat(market): listings, browsing and expiry (migration, library, tests)`

### Task 3: Public questions, commitments and the contact button

**Files:**
- Create: `apps/web/lib/marketplace/questions.ts`, `commitments.ts`, `contact.ts`
- Test: `apps/web/tests/market-deals.test.ts`

**Interfaces:**
- Produces:
  - `ask(db, askerId, listingId, body)` → `Result<Question, "not_found" | "own_listing" | "not_allowed" | "too_long" | "rate_limited">` (held when screening says `hold`); `answer(db, sellerId, questionId, body)`; `listQuestions(db, viewerId, listingId)`
  - `commit(db, buyerId, listingId)` → `Result<Commitment, "not_found" | "own_listing" | "not_active" | "already">`; `withdraw(db, buyerId, commitmentId)`
  - `confirmBuyer(db, sellerId, commitmentId)` → `Result<void, "not_found" | "taken">`: one transaction with `SELECT … FOR UPDATE` on the listing; sets this one `confirmed`, the other `requested` ones `declined`, and the listing `committed`; the partial unique index is the backstop
  - `releaseBuyer(db, sellerId, listingId)` (back to `active`), `declineBuyer(...)`
  - `contactFor(db, viewerId, listingId): Promise<Result<{ mailto: string; name: string }, "not_found">>`: only the seller or the confirmed buyer; builds `mailto:<other person's email>?subject=<"About your listing: " + title, URL-encoded>`; inserts a `market_contact_reveals` row on success only
- Notifications: an in-app inbox item for "someone wants to buy", "the seller confirmed you" and "your question was answered" (through the existing inbox, `lib/message-notify.ts`). Push waits for a new push kind and isn't in this plan.

**Also (security review):**
- One gate, `loadVisibleListing(db, viewerId, id)`, used first by `ask`, `listQuestions`, `commit` and `contactFor`. Answers are screened like questions.
- `commit` takes `{ termsVersion, consentToShareEmail: true }`. It refuses `terms_changed` if the version isn't current, `already` for a second commitment to the same listing ever, and `too_many_open` above 10.
- `confirmBuyer`, under the listing's `FOR UPDATE` lock, re-checks `status = 'active'`, `expires_at > now()`, not hidden, not removed by moderation, the commitment's `terms_version` equal to the listing's, and the buyer neither suspended nor deleted. Otherwise `taken`, `terms_changed` or `not_found`.
- `contactFor` is **POST** `…/{id}/contact`. It needs the commitment `confirmed`, the listing not hidden or removed by moderation, and the other person neither suspended nor deleted. It returns `{ email: string; subject: string; name: string }`; the app builds the `mailto:` link. The reveal row records the viewer, the other person and the listing.
- Notifications: a new in-app-only notification type (`lib/marketplace/notices.ts`, its own table `market_notices (id, player_id, kind, listing_id, created_at, read_at)`), with ids and listing titles only and no email. It is **not** `lib/message-notify.ts`, which emails message bodies and the sender's email to club admins. No notice is made for a `held` question.
- Tests add: Review Focus 6 and 7; for each of `confirmBuyer`, `declineBuyer`, `withdraw`, `answer` and `releaseBuyer`, the wrong person gets `not_found`; a confirm that races `markSold` or the expiry job loses; contact for a listing a moderator then hid gives `not_found`; no call to `sendAdminAlertEmail` or `sendPlayerNoticeEmail` is made for any marketplace event.

**Also (code review):**
- `fileReport`'s target lookup (`lib/moderation/reports.ts`) is extended to `listing` and `question`, through `loadVisibleListing`. Until then, reports on them return `not_found`.
- The in-app notices get an endpoint: `market.notices` GET `/market/notices`, and PUT `/market/notices/{id}/read`.

- [ ] **Step 1: Failing tests:** Review Focus 1 (two `confirmBuyer` calls on separate connections, `Promise.all`; exactly one `ok`) and 3; asking on your own listing → `own_listing`; a commitment to a `committed` listing → `not_active`; releasing puts the listing back in browse; a reveal row is written per successful call and none on refusal.
- [ ] **Step 2–4:** Run, implement, run.
- [ ] **Step 5: Commit** `feat(market): public questions, committing to buy and the contact button for the two people only`

### Task 4: The API, the module and the cron

**Files:**
- Create: `packages/api/src/endpoints/market.ts`, `packages/api/src/schemas/market.ts`; wire into `contract.ts`/`schemas.ts`; regenerate the generated files
- Create: route handlers under `apps/web/app/api/v1/app/market/**`; `apps/web/lib/marketplace/app-market.ts`; `apps/web/app/api/cron/market-expire/route.ts` (uses the existing `lib/cron.ts` guard)
- Modify: `packages/modules/src/registry.ts`:

```ts
export const marketplace = defineModule({
  id: "marketplace", scope: "global", group: "global", requires: ["moderation"], payments: "none", plan: "free", availability: "hidden",
  name: { en: "Marketplace", vi: "Chợ đồ thể thao" },
  admin: { nav: [{ group: "Club", href: "/admin/marketplace", label: "Club listings", order: 60 }] },
  crons: [{ id: "market-expire", schedule: "0 15 * * *", path: "/api/cron/market-expire" }],
  liveActivity: "active listings and buyers waiting for a reply",
});
```

- Test: API journeys API31–API36

**Endpoints** (`auth: "session"`, `scope: "account"`; built with `marketRoute`, so access is checked before parsing and rate limiting; every write sets `rateLimit.failClosed`):

| Id | Method and path | Rate limit |
|---|---|---|
| `market.me` / `market.join` | GET / POST `/market/me` | 60/min, 5/10 min |
| `market.browse` | GET `/market/listings?sport&category&text&city&before&beforeId` | 60/min |
| `market.listing` / `market.create` / `market.update` / `market.renew` / `market.sold` / `market.remove` | GET / POST / PATCH `/market/listings/{id}`, POST `…/{id}/renew`, POST `…/{id}/sold`, DELETE `…/{id}` | 60/min, 10/hour create |
| `market.mine` | GET `/market/mine` (listings and their commitments) | 60/min |
| `market.questions` / `market.ask` / `market.answer` | GET / POST `/market/listings/{id}/questions`, PUT `/market/questions/{id}/answer` | 60/min, 20/day ask |
| `market.commit` / `market.withdraw` / `market.confirm` / `market.decline` / `market.release` | POST `…/{id}/commitments`, DELETE `/market/commitments/{id}`, POST `/market/commitments/{id}/confirm`, POST `…/decline`, POST `/market/listings/{id}/release` | 20/10 min |
| `market.contact` | POST `/market/listings/{id}/contact` (JSON `{ email, subject, name }`, `Cache-Control: no-store`) | 20/hour |

Reports and blocks use the Social plan's `moderation.*` endpoints (target types `listing`, `question`).

**Also (code review):**
- Split into two PRs: **4a** the module entry, `routes.ts` owners and the cron; **4b** the endpoints.
- **Routes:** `["/admin/marketplace", "marketplace"]` and `["/api/cron/market-expire", "marketplace"]` in `routes.ts`, plus a `CRON_JOBS` entry in `lib/cron.ts` and a `vercel.json` cron (`[lane T]`). The cron route checks `cronAuthorized` from `lib/cron.ts`.
- **`modules.test.ts`** gets the same kind of edits as Social Task 3 (global scope, hidden modules filtered).
- `marketRoute` is the `access` option on `appRoute` from Social Task 5.
- API36 is replaced by CI's `compat` check.

- [ ] **Step 1: Failing journeys:** API31 join and list; API32 another player browses, asks, and the seller answers; API33 commit, confirm, and only those two get `contact`; API34 a third player gets 404 on `contact`; API35 module off gives 404 `module_off` everywhere; API36 an old app still works (compat snapshot).
- [ ] **Step 2–4:** Run `pnpm --filter web e2e`, implement, run.
- [ ] **Step 5: Commit** `feat(market): the marketplace endpoints, the module entry and the daily expiry`

### Task 5: Deleting an account and downloading your data

**Files:**
- Create: `apps/web/lib/marketplace/data-rights.ts`
- Modify: `apps/web/lib/app-account.ts` (`deleteAccount` calls `forgetMarket(player.id)`), `apps/web/lib/player-export.ts` (`collectPlayerData` adds `marketplace`)
- Test: `apps/web/tests/market-rights.test.ts`

**Interfaces:**
- Produces: `forgetMarket(db, playerId)` (one transaction, called **before** `deletePlayerAccount` and allowed to throw, like `forgetSocial`): player listings and their photos, questions, commitments, notices and the membership row are **deleted**, not just marked, and photo blobs are deleted; questions **others** asked on their listings go with the listings; reveal rows keep ids only; `player_suspensions` stays. `exportMarket(db, playerId)`
- Club listings created by a person who then deletes their account stay: they're the club's. `seller_player_id` moves to the club's first owner.

**Also (code review):** both deletion paths, `lib/app-account.ts:79` and `app/api/profile/delete/route.ts:24-29`, call `forgetMarket` before `deletePlayerAccount`.

- [ ] **Step 1: Failing tests:** after `forgetMarket` nothing in browse or questions names them; a buyer who'd been confirmed on their listing sees the listing as removed; a club listing stays and moves to an owner; the export has their listings and questions.
- [ ] **Step 2–4:** Run, implement, run.
- [ ] **Step 5: Commit** `feat(market): deleting an account removes its listings and questions; the data download includes them`

### Task 6: Admin: club listings and the review queue

**Files:**
- Create: `apps/web/app/admin/(console)/marketplace/page.tsx` (a club's owners and admins create, edit, renew and remove the club's listings; see commitments; reveal contact like a seller)
- Modify: `apps/web/lib/moderation/queue.ts` (Social Task 7): `listing` and `question` targets show a preview and link; actions hide or remove a listing. ``prohibited_item` and `scam` reports on a listing go first in the queue (see the rule below); a moderator's hide sets `hidden_at`, and remove sets `removed_by_moderation`
- Test: `apps/web/tests/market-admin.test.ts`; journey APP68 (a club admin lists an item; a player sees the Club badge, commits; the admin confirms and gets the contact button)

- **Changed after review:** a report never hides a listing by itself (that would let a rival hide anyone's listing with one report). A `prohibited_item` or `scam` report on a listing moves to the top of the queue with a 12-hour deadline. The listing is hidden automatically only when **three different** people with marketplace access report it within 24 hours, and a moderator then confirms or restores it.
**Also (code review):** the page is `apps/web/app/admin/(console)/marketplace/page.tsx`. There's no `packages/auth` change (owners and admins already pass `adminPathAllowed`). Writes use `requireFreshAdminActor` and `recordAdminAction`. The automatic hide on three reports lives in `fileReport`, not in `queue.ts`.

- [ ] **Step 1: Failing tests:** another club's admin can't edit this club's listing; one `prohibited_item` report doesn't hide the listing but puts it first in the queue, and three from different people hide it; restoring brings it back; the audit log names the listing id, never its words.
- [ ] **Step 2–4:** Run, implement, run.
- [ ] **Step 5: Commit** `feat(market): club listings in Admin and listings in the review queue`

### Task 7: The app screens and the store pack

Before starting: reuse the `ui-consistency:finding-patterns` checklist from Social Task 8, and look again at `screens/shop` (the club shop's existing cards and prices).

**Files:**
- **Placement (owner, 30 Nov 2026): on Home, next to the club shop; not a tab.** The reasons are the Social plan's (Task 8): five tabs is the limit, and Discover doesn't exist. Home already sells the club's own gear (`ShopSection`), so players' listings sit right below it.
- Create: `apps/app/src/screens/market/MarketPreview.tsx`, the Home card. Its heading is "From players": the 4 newest listings for the player's sports as `ListingCard`s in a row, then two buttons, "Browse the market" (to `/market`) and "Sell something" (to `/market/new`). It renders nothing without Marketplace access, like `ShopSection`. If the player has access but hasn't joined, it shows one sentence and a "Join" button. With no listings yet, it shows "Nothing listed near you yet" and "Sell something". Loading uses its own skeleton. An error is `LoadError compact`.
- Modify: `apps/app/src/screens/Home.tsx` (`ClubHome`: `MarketPreview` right after `ShopSection`), `apps/app/src/screens/me/Home.tsx` (`AllClubsHome`: the same), `apps/app/src/lib/nav.ts` (`isHomePath` and `titleKeyForPath` know `/market`), the profile page (a "My listings" link to `/market/mine`).
- Create: `apps/app/src/screens/market/Browse.tsx`, `ListingCard.tsx`, `ListingDetail.tsx`, `ListingForm.tsx`, `MyListings.tsx`, `JoinMarket.tsx`, `data.ts`
- Reuse: `components/ReportSheet.tsx`, `components/OverflowMenu.tsx` (Social Task 8), the photo picker (Android Photo Picker, iOS PHPicker, as Profile uses)
- Modify: `apps/app/src/router.tsx` (lazy routes `/market`, `/market/new`, `/market/mine`, `/market/$id`, under the shell like `/inbox`), `packages/i18n` (namespace `market`), the review demo seed (a few believable listings: "Yonex Astrox 88D, 4U, restrung in October", "Court shoes, size 42, worn twice"), `docs/plans/store/marketplace-review-notes.md`, the privacy and Data safety answers (listings and photos as user content; email shared with a confirmed trade partner, at the user's action)
- Test: journeys APP69–APP72

**What each screen shows:**
- **Browse:** a two-column grid of photo cards on phones and more columns on tablets, filters for sport and category as a horizontal row, and search. Price first, then title, then town. Empty state: "Nothing listed for {sport} near you yet", with a "List something" button.
- **ListingDetail:** photos, price, condition, the Club badge or the trade-at-your-own-risk notice, then questions and answers, then one primary action that changes with state ("I want to buy" → "Waiting for the seller" → "Contact seller").
- **ListingForm:** photos first, then title, price (with the currency shown), category, condition and description. It saves a draft locally if the app closes.

- **Also (security review):** the commit screen shows the email-sharing sentence above the button, and the button sends `consentToShareEmail: true`. The listing form says "No phone numbers, emails or links. Buyers ask questions here".
**Also (code review):**
- Split into two PRs: **7a** the screens and journeys; **7b** the review notes, demo listings and privacy lines (created as in Social Task 9).
- **i18n:** `packages/i18n/src/market.ts`, exported as `"./market"`, imported from a screen-local `words.ts`.
- **Journeys** go in `apps/app/tests/e2e/app.mjs`. APP72's deep link lands on Home.

- [ ] **Step 1: Failing journeys:** APP69 join and list with two photos; APP70 browse, filter, ask; APP71 commit, the seller confirms, and "Contact seller" opens a `mailto:` link; APP72 module off: no Marketplace entry and deep links show not-found.
- [ ] **Step 2–4:** Run, implement, run.
- [ ] **Step 5: Verify the look** as in Social Task 8 Step 5 (`ui-consistency:verifying`, screenshots on phone and tablet, light and dark, English and Vietnamese, `ui-design-review:review`, `vectorlab-ux-skills:anti-slop`). Fix every finding marked important.
- [ ] **Step 6: Commit** `feat(app): the Marketplace from Home, next to the club shop, with review notes and demo listings`

---

**After all tasks:** the full CI list. Then dispatch `backend-design:security-reviewer` on the diff (IDOR on listing, commitment and contact ids; races in confirm; the contact endpoint leaking emails) and fix what it confirms. Log each merged task in lane S's delivery log.

## Build notes

What the build really made, where it differs from the text above. Later tasks follow these.

**Task 1**
- **Files.** Besides `index.ts`, `rules.ts`, `banned.ts` and `commitments.ts`, the contact check is its own file, `contact.ts`. All four are re-exported from `@luvallplay/core/marketplace`.
- **Also exported for later tasks:** `LISTING_STATUSES`, `Category`/`Condition`/`ListingStatus` and `isCategory`/`isCondition`; `bannedItem(text): BannedKind | null` and `BANNED_KINDS`; `contactDetail(text): "email" | "phone" | "url" | "handle" | "app" | null`; `checkMarketText(raw, "question" | "answer")` → `{ ok, text, held } | { ok: false, code: "required" | "too_long" | "not_allowed" }` (Task 3's `ask` and `answer`); `cleanCity(raw): string | null` (Task 2's 2–40 letters, spaces, hyphens, apostrophes); `COMMIT_EVENTS`, `isFinalCommitState`; and the `terms_version` rules: `TERM_FIELDS`, `termsChanged(before, patch)`, `nextTermsVersion`, `isCurrentTerms`.
- **`ListingInput`** has every field `unknown` and optional (it is a request body): `title`, `description`, `priceMinor`, `category`, `condition`, `sport`, `photoIds`. `checkListing` returns every error at once, in form order. `CleanListing` adds `currency` and `searchText` (title and description through `foldForSearch`: the `search_text` column). City is not part of `checkListing`; Task 2 calls `cleanCity`.
- **Decided here:** a title under 3 characters is `title_required` (the plan's list has no "too short"). The description keeps paragraphs: each line is cleaned as `cleanText` cleans, and blank lines collapse to one. Photo ids must be positive whole numbers (anything else is `photos_required`); one given twice counts once, in the seller's order. An unknown currency is `price_invalid`.
- **The word screen on listings.** A listing has no `held` state, so in a title or description what Social's screen would **hold** is refused as `not_allowed`, the same as what it rejects. When the text already names a banned item, the word screen's verdict isn't added (it holds "gift card" too); contact details still add `not_allowed`. Questions and answers come back `held: true` instead, for Task 3 to save as `held`. Banned words are checked on listings only, not on questions.
- **Banned words** go through `screenText` with each kind as a `reject` list, so they fold case, look-alike digits ("v4pe") and diacritics as Social does. A Vietnamese entry typed without its marks is a `hold` from the screen, and **any** non-`ok` counts as banned. That's why `banned.ts` leaves out entries whose plain spelling is everyday Vietnamese ("hàng giả" is also "hàng giá rẻ"; "chó con", "vé xem", "súng" and "kệ" are left out too), and English words that are also gear ("gun": massage gun; "prescription": sports glasses; "passport": a holder). **Tickets are refused outright:** the code can't see a face value. The owner and counsel review the file at the gate.
- **The contact check, beyond the plan's list:** emails also as "name (at) site (dot) com"; links by scheme, `www.`, or a known ending (`.com`, `.vn`, `.nz`, `.me`, …, so `t.me/x` and `zalo.me/x`); the app words also include facebook, fb, instagram, insta, wechat, kakaotalk, gmail, hotmail, "phone number" and Vietnamese "sđt" / "số điện thoại". "A messenger bag" (and "túi messenger") is not the app. Phone digits may be joined by spaces, dashes, **dots and brackets** (Vietnamese numbers are often written 0912.345.678); full-width and other scripts' digits count, and `O`/`l`/`I` inside a word of digits are read as `0`/`1` ("O912").
- **Phone runs that aren't refused** (otherwise prices and sizes would be): an amount grouped in thousands with `.` or spaces up to 8 digits (the price limit), or a range of two; years ("2024-2025"); a `dd.mm.yyyy` date; groups of at most two digits not starting with `0` (sizes "40 41 42 43"); exactly two groups of at most four digits ("9900 - 2023"); one or two digits glued to a letter before the run ("G5 1.000.000"). A run starting with `0` or `+` is always a phone. **Missed:** a number with no `0` or `+` that fits one of those shapes ("912 345 678" reads as an amount), digits spelled as words, letters spaced apart. **Refused though innocent:** an unbroken 7+ digit number such as an order number.
- **`parsePrice`**: a symbol or code of the club's currency may stand before or after (`NZ$`, `$`, `₫`, `đ`, `vnd`, …; another currency's symbol is `null`). With both `,` and `.`, the last is the decimal point. A lone mark before one or two digits is the decimal point; before three, it groups thousands when it is the language's grouping mark (`,` in `en`, `.` in `vi`) or the currency has no decimals (dong); otherwise `null`. Groups must be threes. No "150k" or "1tr2" shorthand. The 10,000,000 limit is `checkListing`'s. The currency codes are built from `currency.toLowerCase()`, not typed, so `tests/money-scan.test.ts` stays green.
- **Decided here: a confirmed buyer can withdraw** (`confirmed + withdraw → withdrawn`); the seller's way out is `release`, not `decline`. Task 3 puts the listing back to `active` on either. Nothing repeats (`confirmed + confirm → null`), and `declined`, `withdrawn`, `released` are final.
- **Terms:** a change to title, description, price, condition or the photo list (a new order counts: the first photo is the cover) changes the terms; category, sport and town don't.

**Task 2** (tables, joining and access, listings, browsing, expiry; migration **`0028_marketplace`**, rehearsed locally on Postgres 16, `docs/rehearsals/2026-12-marketplace.md`; expectations `2026-12-marketplace(.production).json`)
- **Files.** `lib/marketplace/members.ts` (`marketAccess`, `joinMarket`), `listings.ts` (`createListing`, `createClubListing`, `updateListing`, `renewListing`, `markSold`, `removeListing`, `expireListings`, `LISTING_PATCH_FIELDS`), `browse.ts` (`browse`, `getListing`, `sellerView`, `isListingId`); `tests/market-listings.test.ts`. Each lib declares `Db` as Social's do; the write paths take `LockDb` (`Db & connect()`, the app's `sql`) and must not run inside another `withPlayerLock`.
- **Not here: the module entry and the switch.** The plan puts `marketplace` in `registry.ts` in Task 4 (4a). The switch already exists: Social Task 3 gave `hiddenModuleOn`/`pilotModuleOn` the `marketplace` case (`MARKET_PILOT_TENANTS`; `MARKET_AVAILABILITY` only where provably not production). `marketAccess` uses it; tests open the Marketplace by passing `MARKET_AVAILABILITY` in `env`.
- **Tables, beyond the plan's list.** `market_listings.club_id` (NOT NULL): the club a listing was made from (its currency and sports, and the club its photos are filed under); `seller_club_id` is set only for a club's own listing and then equals `club_id` (a check). `currency` is `text` with `^[A-Z]{3}$` (as `plans.currency`), not `CHAR(3)`. `city` may be empty, and the database refuses digits in it. `market_listing_photos`: primary key `(listing_id, position)`, `UNIQUE (photo_id)` (one photo, one listing), `photo_id` → `player_photos` `RESTRICT`. `market_questions` checks that `answer` and `answered_at` come together. `market_contact_reveals` has `other_id` (the person whose email was given; Task 3's security note), a `GENERATED ALWAYS` id, **no foreign keys** (the ids outlive the listing and the accounts, Task 5), and the app's role may only `SELECT` and `INSERT (listing_id, viewer_id, other_id)`. Extra indexes: a club's own listings, the expiry job's, a buyer's commitments, an asker's questions of the day. Lengths are checked with `char_length`, as Social's are.
- **A second cross-club function, `market_photo_states(listing_ids)`** (`SECURITY DEFINER`, the app's role only), beside `market_clubs_of(player_id)`. Under `TENANT_SCOPE=enforce` the app's role sees one club's `player_photos`, so without it a listing from another club could never pass "every photo approved" and would vanish from browse for a member of both clubs. It answers only for photos a listing points at: `approved` with its file, `waiting` (needs review or pending) with its file, or `gone`, judged against the listing (the seller's own `market` photo, filed under the listing's club, not deleted). **Under `enforce` a listing can still only be made for the deployment's club**: the photo check on writing reads `player_photos` on the connection, as registering a photo does (Social Task 4's limit).
- **`pg_trgm`.** The migration runs `CREATE EXTENSION IF NOT EXISTS pg_trgm` for the search index. `tests/schema-drift.test.ts` (Postgres 18, CI) now creates it on the database it builds from `schema.ts` (a Drizzle schema can't declare an extension), beside `app_tenant_id()`. The rehearsal's "still to do" asks for the extension to be checked on the copy of production.
- **Whose market.** Someone sees a listing only when it was listed from one of **their** Marketplace clubs (`marketAccess().clubIds`: the club's row and this deployment's switch). A member of two clubs sees both; nobody sees a club they're not in. Decided here, as the plan doesn't say; widening it later is one condition in `browse.ts`. A player's listing also leaves everyone's sight when its seller is no longer an active member of that club with the Marketplace on (`market_clubs_of(seller)`), like a Social author with no club left.
- **Signatures that differ from the plan.**
  - `marketAccess(db, playerId, env?)` → `{ ok, clubIds, member, rulesCurrent }` (`rulesCurrent` false sends a person back through joining), as `socialAccess` does; a market-only or `all` suspension → `suspended`; Social's alone doesn't.
  - `joinMarket(db, playerId, { adultConfirmed, rulesVersion, displayName? }, { env?, newId? })` → `Result<MarketMember = { publicId, displayName, joinedAt }, "module_off" | "suspended" | "adult_required" | "rules_outdated" | "name_required" | "name_too_long" | "not_allowed">`. **The name:** the one given, else the person's social display name, else `name_required`; cleaned like Social's, and anything the word screen doesn't pass or any contact detail is `not_allowed`. **The public id is the Marketplace's own** (fresh, not the social one). Joining again keeps the membership (name, id, the 18+ time) and records the current rules; the name isn't asked again.
  - `createListing(db, sellerId, input & { clubId, photoIds, city? }, { env? })` → `Result<Listing, ListingError | "not_member" | "city_invalid" | "too_many_active" | "photo_not_found">`. `not_member` covers no Marketplace (no club, suspended), not joined, joined under old rules, and a club that isn't one of theirs (as Social's `createPost`). Then `checkListing`'s **first** error (form order), the town (`cleanCity`; none is allowed), the cap, the photos. Unknown fields (`sellerClubId`, `status`, …) are never read: the test sends them and finds `seller_club_id` NULL.
  - `createClubListing(db, actorId, clubId, input, { env? })` (for Task 6): `forbidden` unless `club_roles` makes the actor that club's `owner` or `admin` (`isClubAdmin` from `@luvallplay/auth`, `platformAdmin: false`) and the club has the Marketplace (its row, active, and the switch). The photos are the actor's own, filed under the club; the cap of 20 is the club's (lock `market.club-listings` on the club id). No `market_members` row is needed: the club sells. Club listings are **not** reachable through the player functions below (`seller_club_id IS NULL` in each); Task 6 adds the club's edit/renew/remove.
  - `updateListing(db, sellerId, id, patch, { env? })` adds `invalid` (a patch with anything outside `LISTING_PATCH_FIELDS`, or not an object: nothing changes; the API's `.strict()` schema is Task 4's), `city_invalid` and `photo_not_found`. `renewListing` adds `too_many_active` (an expired listing coming back counts). `markSold`/`removeListing(db, sellerId, id, { env? })` → `Result<null, "not_found">`. `getListing(db, viewerId, id, { env? })`; `browse(db, viewerId, q, { env?, limit? })` (1–50, default 20).
  - `Listing` (what the write paths return) is the seller's `ListingDetail`. `ListingDetail` = `ListingCard` + `description`, `photos: { position, url, state }[]`, `termsVersion`, `expiresAt`, `seller: { publicId, displayName } | null` (null for a club's listing), `unverified` (a player's listing: the notice), `mine`, `own: { status, renewals, hidden, photoCheck: "approved" | "waiting" | "refused" } | null` (the seller only). Nothing carries an account id, a real name or an email (tested).
- **Decided here.**
  - **The cap counts live listings:** `committed`, or `active` with its date to come (an active one past its date counts no more, before the job runs). Behind `withPlayerLock(…, "market.listings")`. 25 at once: the lock's queue takes 20 waiting per person and turns the rest away ("gave up waiting"; nothing written), and the cap holds whatever the count.
  - **Editing:** an `active` or `expired` listing; `sold`/`removed` are `not_found`. While `committed`, **any** edit is `committed`, not only a change of terms (the plan's Review Focus 2 wording). A terms change withdraws every `requested` commitment in the same transaction; **the buyers' notice is Task 3's** (`market_notices`). The whole edit is checked by `checkListing` on the merged listing; photos are checked only when the list changes; a change of photos lets go of the old ones.
  - **Ending a listing declines waiting buyers:** `markSold` (from `active` or `committed`), `removeListing` (from anything but `removed`) and the expiry job set `requested` commitments to `declined`, in the same statement. A `confirmed` one is left for Task 3 (contact needs the listing anyway).
  - **Expiry is for `active` listings only;** a `committed` one is left to its seller (sell, or release then expire). Browse hides a listing the moment its date passes, so the job's lateness shows nowhere but the cap's count and the seller's own view.
  - **The seller sees their own listing in every state but a moderator's removal** (as a Social author never sees a removed post); a hidden one shows `own.hidden: true`. Everyone else, a moderator-hidden, expired, waiting-photo or out-of-club listing answers `not_found`, the same as a missing or malformed id. **Task 3's `loadVisibleListing` should be built on `browse.ts`'s `visibleSql`/`ownSql`** (export them then), adding the confirmed buyer's view of a `committed` listing.
- **For Task 5 (`forgetMarket`):** `market_listing_photos.photo_id` is `RESTRICT`, and `forgetSocial` (already in both delete paths) calls `deleteSocialPhotos`, which removes `market` photo rows too. So **`forgetMarket` must run before `forgetSocial`** and delete the listings first; until Task 5 is wired, deleting the account of someone with a listing would fail (none can exist: no endpoint, Marketplace hidden).
- **Tests first:** `tests/market-listings.test.ts` was written and run red (no modules), then green. Five changes were then made to the code one at a time and undone (no photo check in browse, no block filter, editing while committed, no club check on create, no lock on the cap): each failed.
- **Checks (30 Nov, local Postgres 16):** packages typecheck clean (10 packages); web typecheck clean; eslint 0 warnings; `api compat` compatible (85 endpoints, unchanged: no endpoint here); `web test` 1578 tests, 1568 pass, 0 fail, 10 cancelled (schema drift, Postgres 18); `tests/market-listings.test.ts` 37 of 37. Not run: the drift suite and `db:drift` (Postgres 18), e2e (no endpoint yet).

**Task 1, after review** (`ba1335c`)
- Phone digits may be joined by up to six of any non-alphanumeric characters, line breaks included, so a number split across title and description is refused. Combining marks and invisible fillers are ignored.
- These are not phones:
  - a price of up to 8 digits with a currency mark (`2500000đ`, `1500000 dong`, `$1500000`);
  - an unbroken round amount ending in `000`;
  - lists of grouped amounts;
  - dates or date ranges.
- Contact checks also catch "x at y dot com", "x@gmail", `x,com`, spaced shortener links, `ig:` handles, "z a l o", "zalo123", "2alo", "za lo", "Vi ber", "Phây búc" and "tiktok". Not caught, on purpose: bare "example dot com" ("a dot com era") and `ig` without a colon.
- `BANNED_EXCEPTIONS` forgives only its phrases ("replica jersey", "wine red", "pistol grip", …); "replica racquet" is still counterfeit.
- **Task 3 changes listing status only through `listingAfterCommitEvent`:** confirm needs `active`, and withdraw or release reactivates only from `committed`, never from `sold`.
- `termsChanged` compares the title and description after cleaning (`cleanDescription` is exported from `rules.ts`).

**Task 3** (questions, commitments, the contact button, notices; migration **`0029_market_notices`**, rehearsed locally on Postgres 16, a new section in `docs/rehearsals/2026-12-marketplace.md`; expectations `2026-12-market-notices(.production).json`)
- **Files.** `lib/marketplace/visible.ts` (`loadVisibleListing`, the one gate; registers `listing` as a report target), `questions.ts` (`ask`, `answer`, `listQuestions`, `questionVisibleSql`; registers `question`), `commitments.ts` (`commit`, `withdraw`, `confirmBuyer`, `declineBuyer`, `releaseBuyer`, `listCommitments`), `contact.ts` (`contactFor`, `contactSubject`), `notices.ts` (`addNotice`, `listNotices`, `markNoticeRead`); `tests/market-deals.test.ts`. `lib/social/app-social.ts` imports `visible.ts` and `questions.ts`, so `moderation.report` now takes `listing` and `question` targets. Core gains `contactMailto(email, subject)` (each part `encodeURIComponent`ed) for the app.
- **0029: `market_notices (id, player_id, kind, listing_id, created_at, read_at)`**, kinds `wants_to_buy` (to the seller), `confirmed` (to the buyer), `answered` (to the asker), `terms_changed` (Task 2's withdrawn buyers: `updateListing` now withdraws and writes their notices in one statement). Ids and a kind only; the title is read from the listing when listed and left out while a moderator has hidden or removed it. Not `lib/message-notify.ts`; nothing is emailed (tested on the captured outbox and on the imports). No notice for a held question, a decline, or a new question to the seller (Task 4's `market.mine` can show unanswered ones). The `market.notices` endpoints are Task 4's.
- **Who can open a listing (changed in `browse.ts`).** `visibleSql` (browse: active only) is now `baseSql` plus status; a new `seenSql` lets anyone who'd see it in browse also open a `committed` listing (shown `reserved: true`), and its confirmed buyer a `sold` one. `getListing` uses it, and `ListingDetail` gains `reserved` and `commitment` (the viewer's own, as buyer). `visibleSql`, `seenSql`, `ownSql`, `COLUMNS`, `FROM` are exported. This is what gives "a commitment to a committed listing → `not_active`" rather than `not_found`.
- **Signatures and codes beyond the plan.** `ask` adds `not_member` and `required`; `answer` → `required | too_long | not_allowed | not_found | already_answered` (once per question). `commit(db, buyerId, listingId, { termsVersion, consentToShareEmail }, { env })` adds `not_member`, `consent_required` (not exactly `true`), `terms_changed`, `too_many_open`. `confirmBuyer` → `not_found | taken | terms_changed`. `contactFor` returns `{ email, subject, name }` (not a `mailto:`), as the security note says.
- **Decided here.**
  - An answer has no state of its own, so an answer the word screen would **hold** is refused `not_allowed`, as listing text is. Questions are allowed on `active` and `committed` listings. A seller's block with the asker takes the question off the listing for everyone, as Social does with comments.
  - **Races.** Every write locks the listing's row first (`FOR UPDATE`), then the commitments: the order `updateListing`, `markSold`, `removeListing` and the expiry job already use. Confirm, decline and release also take the seller's `market.listings` lock (the edits' lock); commit and withdraw take the buyer's `market.commitments` lock (the cap of 10). Confirm re-checks under the lock: own player listing, not hidden or removed; the buyer live, not suspended, in no block with the seller (`not_found`); terms current (`terms_changed`, checked before the state, so Review Focus 6's withdrawn commitment says so); requested, `active`, date to come (`taken`). The status changes only through `listingAfterCommitEvent`. Mutation checks: without the date check a listing past its date (job not yet run) could be confirmed, and the test fails; without the listing's `FOR UPDATE` the tests still pass, because the commitment's row lock and the seller's advisory lock also serialise these races, so the row lock is defence in depth.
  - **A buyer can always withdraw their own open commitment**, even on a hidden listing; the seller can't confirm, decline or release on one (`not_found`). A confirmed buyer withdrawing from a `sold` listing leaves it `sold`.
  - **Contact:** the listing must pass the gate and be `committed` or `sold` (so the two can still reach each other after the sale), not hidden or removed; the other person live, not suspended, in no block either way. The reveal row is written in the same statement that reads the email. Subjects: the buyer gets "About your listing: …", the seller "About my listing: …". The buyer of a **club** listing gets the listing creator's login email and the club's name; the seller side of a club listing is Task 6's.
  - **Reports:** `loadVisibleListing({ report: true })` ignores the reporter's own suspension and a block made after the listing (or question) was written; the report is filed in the listing's club. A hidden listing can't be reported.
- **Tests first:** `tests/market-deals.test.ts` was run red (the modules missing), then green. Mutations run and undone: contact without the `confirmed` join, commit without the terms check, confirm without the date check, questions without the suspension filter, the gate opened: each failed the suite.
- `tests/market-listings.test.ts`'s table list now includes `market_notices`.
- **Checks (30 Nov, local Postgres 16):** packages typecheck clean; web typecheck clean; eslint 0 warnings; `api compat` compatible (85 endpoints, unchanged: no endpoint here); `web test` 1610 tests, 1600 pass, 0 fail, 10 cancelled (schema drift, Postgres 18); `tests/market-deals.test.ts` 32 of 32, `tests/market-listings.test.ts` 37 of 37. Not run: the drift suite and `db:drift` (Postgres 18), e2e (no endpoint yet).

**Task 2, after review** (migration **`0030_market_after_review`**, shared with Task 3's fixes; rehearsed locally on Postgres 16, a new section in `docs/rehearsals/2026-12-marketplace.md`; expectations `2026-12-market-after-review(.production).json`)
- **Search text never breaks the table's check.** `stripDiacritics` (`packages/core/src/text-fold.ts`, shared with Social's screen, VietQR matching and people search) now recomposes (`NFC`) after removing the Latin marks, so Hangul, kana and other letters that `NFD` splits come back whole, as typed and as `sqlFold` (which starts from `NFC`) sees them. Vietnamese and Latin folding is unchanged (the existing tests, and `tests/country-pack.test.ts`'s Postgres comparison, now with Hangul and kana too). `searchTextOf(title, description)` (`rules.ts`) also cuts the folded text at `SEARCH_TEXT_MAX` = 4,200 code points, on a whole code point, as belt and braces: after cleaning, folding can't make text longer, but a missed case would only lose the tail from search.
- **A database check is never a 500.** `createListing`, `createClubListing` and `updateListing` map Postgres `23514` (check_violation) to `invalid`, with nothing written (tested by adding a stricter check for the test). Task 4 maps `invalid` to `400 invalid`.
- **Search input:** only the first 100 characters (`SEARCH_INPUT_MAX`) are read, at most 8 words, and words under 3 characters (`SEARCH_WORD_MIN`) are left out ("size 42" searches "size"). Text with only short words gives an empty page, not every listing and not a scan. Known cost: a two-letter Vietnamese word alone ("áo") finds nothing; Task 7's empty state should suggest a longer word.
- **`market_photo_states(listing_ids, viewer_id)`** replaces 0028's: no `photo_id`; only listings the viewer may see (own player listing in any state but a moderator's removal; a club listing to that club's current owners and admins; otherwise not hidden, one of the viewer's Marketplace clubs, and `active`, `committed`, or `sold` to them as confirmed buyer); a waiting file only to the seller. `browse.ts` passes the viewer everywhere (`sellerView(db, id, sellerId)`); each caller keeps its own filter.
- **Grants.** DELETE stays on `market_members`, `market_listings`, `market_questions`, `market_commitments` (and `market_notices`): Task 5's `forgetMarket` deletes each in the app's role. 0028's comment "every right by default" was wrong: 0007's default privileges give the four rights `SELECT, INSERT, UPDATE, DELETE` (not `TRUNCATE`, `REFERENCES`, `TRIGGER`) on tables the migrating role creates; 0030's header says so, and `tests/market-listings.test.ts` checks it.
- **Tests added:** a seller suspended with scope `all` leaves browse, a Social-only suspension doesn't; `renewListing` of an expired listing at 20 live is `too_many_active` (and works once one is sold); a 2,000-syllable Korean listing is saved, edited and found; long mixed scripts; the 100-character and short-word rules; `market_photo_states` for each kind of viewer under `enforce` with two clubs.
- **Decided for Task 6: a club's listing is the club's** (built now in `browse.ts`'s `baseSql`, as it was one condition). It is hidden only by the club's own state (the club's Marketplace off or the club not active, so not in the viewer's clubs), by moderation (`hidden_at`, `removed_by_moderation`), or by its photos. The personal account of the admin who created it doesn't matter: their suspension, a viewer's block of them, their deletion, or their leaving or being demoted leave it in place (tested). There is no "block a club" today; if one is added, it goes in this condition. Task 6 must therefore: act on a club listing for anyone who is the club's owner or admin **now** (re-checked on every write, not `seller_player_id`); refuse a suspended admin; make `market_photo_states`'s club branch the only source of waiting files for admins (it is); and, because the photos are still the creating admin's `player_photos` rows, either move them with `seller_player_id` when Task 5 hands a deleted creator's club listings to the first owner, or file club photos under a club-owned row. Task 6 should also refuse to create a club listing until the club has a contact address (`tenants.terms.contact_email`; see Task 3 after review).

**Task 3, after review** (same migration `0030`)
- **The cap of 10 open commitments** counts `requested` or `confirmed` commitments only while their listing is `active` or `committed`: a sold, removed or expired listing ends the deal, so ten finished purchases leave room for an eleventh (tested). No new state was added.
- **A club's listing reveals the club, never an admin.** Its buyer's contact button gives the club's contact address (`tenants.terms.contact_email`, the address the club's emails already use, validated as `parseClubConfig` does) and the club's name; without one, `not_found` and nothing logged. The reveal row names the club (`market_contact_reveals.other_club_id`, `other_id` NULL; a check makes exactly one set). `wants_to_buy` notices for a club listing go to the club's **current** owners and admins (`market_club_admins`, `SECURITY DEFINER` as `club_roles` is one club's under `enforce`), never to the creator by right: a demoted admin gets nothing more (tested). The club's side (an admin confirming, then writing to the buyer) is Task 6's; it should give the buyer's email to the admin acting, re-checked as an owner or admin at that moment, and log that admin as the viewer.
- **`answer`** puts every condition on the listing (the seller's own player listing, not hidden, not removed by a moderator) in the statement itself, taking the listing's row `FOR SHARE` first: a moderator's hide holding the row makes the answer wait and then find nothing (tested with a held hide racing an answer and a confirm). The separate "hidden?" read is gone.
- **Answers are reported on their own.** New report target `answer` (core `TARGET_TYPES`, `reportTargetType` in `@luvallplay/api`, the two 0024 checks widened in 0030; contract regenerated and snapshotted): named by its question's id, only once answered, its author the seller, its content the answer. A `question` report now carries the question's body only, against its asker. Task 6's queue shows and acts on `answer` (removing the answer, not the question).
- **The other person must still be in the listing's club** (`market_clubs_of`): `confirmBuyer` refuses a buyer who left (`not_found`), and `contactFor` gives neither side's email once the other has left (tested).
- **Notices** show the listing's title only while the listing is not hidden or removed, and, for a player's listing, the person and the seller are in no block and the seller is still in the club. The seller's own notices keep their own title. The notice itself stays (it says only that something happened).
- **`market_notices`**: the app's role may now update `read_at` only (0030). **For Task 5:** `forgetMarket` must delete the person's `market_notices` rows (`player_id` is `ON DELETE RESTRICT`), as well as the notices others have about the person's listings (those go with the listings, `ON DELETE CASCADE`).
- **Tests added:** contact after the confirmed buyer withdraws, after a release, and on a listing the seller removed while committed (each `not_found` both ways); a moderator's hide racing a confirm and an answer; questions and answers with contact details written around the check ("(at) … (dot) com", "z a l o 0912.345.678", "O912…", `ig:`, spaced digits, `t.me/`).
- **Tests first** for both entries: each new test was run red (the old function, cap, gate or fold), then green.
- **Checks (30 Nov, local Postgres 16):** packages typecheck clean (10 packages); web typecheck clean; eslint 0 warnings; `api compat` compatible (85 released endpoints; `moderation.report`'s target enum gains `answer`, snapshot regenerated); `web test` 1632 tests, 1622 pass, 0 fail, 10 cancelled (schema drift, Postgres 18); `tests/market-listings.test.ts` 44 of 44, `tests/market-deals.test.ts` 46 of 46, `market-rules` and `social-rules` 62 of 62. Not run: the drift suite and `db:drift` (Postgres 18), e2e (no endpoint yet).

**Task 4** (the API, the module and the daily job; no migration; two commits as the plan's 4a and 4b)
- **4a, the module (`[lane T]`).** `marketplace` in `packages/modules/src/registry.ts` as the plan writes it (global, hidden, `requires: ["moderation"]`, job `market-expire` at `0 15 * * *`), **without `admin.nav`**: `tests/modules.test.ts` requires a declared admin page to exist, and a placeholder isn't allowed (Social Task 3's precedent for Moderation). Task 6 adds the "Club listings" item and the `["/admin/marketplace", "marketplace"]` owner with the page. `routes.ts` owns `/api/cron/market-expire`; `CRON_JOBS` and `vercel.json` have the job; the handler (`app/api/cron/market-expire/route.ts`) checks `cronAuthorized` and runs `expireListings` (`{ ok, expired }`). A job of its own rather than folded into `moderation-deadlines`: the plan names it, it is daily, and it belongs to the Marketplace (the proxy answers 404 for it wherever the Marketplace is off for the deployment's club, as for every module's job). The website's `marketplace` line is now backed by the module (`availability-sync.ts`, still "soon"). `modules.test.ts`: the global modules are three, the Marketplace is refused by the ordinary switch and needs Moderation ("Marketplace needs Moderation"), its job and owner; `cron.test.ts`: the Marketplace off stops only `market-expire`. The switch was already there (Social Task 3's `[lane J]`: `MARKET_PILOT_TENANTS`, `MARKET_AVAILABILITY` only where provably not production).
- **4b, the endpoints** (`packages/api/src/endpoints/market.ts`, `schemas/market.ts`; contract regenerated and snapshotted: 130 endpoints). Beyond the plan's table: `market.notices` (GET `/market/notices`) and `market.noticeRead` (PUT `/market/notices/{id}/read`), Task 3's code-review note; and `market.photoUpload` / `market.photoAdd` (POST `/market/clubs/{clubId}/photos/upload`, `…/photos`), Social's two with `purpose: "market"` (the club in the path must be one of `marketAccess().clubIds`, else `403 not_member`). Without them no listing could get a photo from the app.
- **Access** is appRoute's `access` option, as Social's: `marketGate` (`404 module_off`; `403 suspended` for a `market` or `all` suspension) and `marketMeGate` (lets a suspended person through: `market.me` answers `access: "suspended"`, `member: null`, `clubs: []`), in `lib/marketplace/app-market.ts`. **`moderationGate` now asks the Marketplace too** (Social or the Marketplace, a suspension in either still allowed), so reports on `listing`, `question` and `answer` (already registered by Task 3's `visible.ts` and `questions.ts`, which `app-social.ts` imports) work for someone with the Marketplace and no Social. Not changed: `moderation.block` names a **Social** public id (`loadVisibleProfile`), so someone with the Marketplace only can't block yet; a block by marketplace public id is for Task 7 (the listing page's menu) to ask for.
- **`market.me`** answers `{ access, member, rulesVersion, rulesCurrent, clubs: [{ id, slug, name, currency, sports }], limits, categories, conditions }`: the form's currency and sports come from the club. **`market.mine`** (`lib/marketplace/mine.ts`, `ownListings` in `browse.ts`): the seller's own player listings, newest first, at most 100, all but those they removed themselves, each with `commitments` (Task 3's `listCommitments`, asked only for `active`/`committed` listings not hidden, so at most 20) and `unanswered` (visible questions without an answer, from people in no block with them). A buyer's own commitments aren't listed here: `market.listing` carries the viewer's `commitment`, and notices point at the listing.
- **Status codes, decided here:** the listing's own problems, `city_invalid`, `invalid`, `consent_required`, `own_listing` and the text refusals 400; `not_member` 403; `not_found`, `photo_not_found` 404; `too_many_active`, `committed`, `renewals_used`, `rules_outdated`, `already_answered`, `not_active`, `terms_changed`, `already`, `too_many_open`, `taken` 409; `rate_limited` (the 20 questions a day) 429. Made: `market.create`, `market.ask`, `market.commit` 201; joining 200. A cursor needs both halves (`400 bad_request`). `market.update`'s body is `.partial().strict()` over `LISTING_PATCH_FIELDS`, so `status`, `sellerTenantId` or anything else is the wrapper's `400 bad_request`; `market.create`'s body has no club-listing field (zod drops `sellerClubId`; tested end to end: `seller_club_id` NULL). Prices are `z.number()` so `checkListing` says `price_invalid`. Category, condition and notice kinds are strings in the answers (documented values), so adding one later isn't a breaking change.
- **Rate limits** as the plan's table, with three read budgets of 120/min (`market.me`, `market.browse`, `market.notices`: asked on page loads, Home's card included, as `social.me` and `moderation.blocks` needed after CI's 429s); `market.ask` 20 a day; writes `failClosed` (`tests/shared-rate-limit.test.ts` now expects it of `market.*` writes, `[lane H]`). **Shared counts** (`marketKey` in `app-market.ts`, like Social's `pairKey`): the buyer's `commit`/`withdraw`, and the seller's `confirm`/`decline`/`release`, each group under its first id. `market.contact` answers `{ email, subject, name }` with the wrapper's `Cache-Control: no-store`.
- **Tests** (`tests/market-api.test.ts`, written and run red before the code): every `market.*` id through its real route file with the deployment's switch off, the club's row off, a pilot list naming another club, and for someone in no club: every body, a bad path and a bad query get `404 module_off` and nothing is counted; `moderation.*` closed too while Social is off; with access on, past the check; a suspended person `403` everywhere but `market.me`; joining; listings (codes, strict PATCH, renewals, sold leaves browse, removed leaves `mine`); questions, answers and notices; commit, confirm and contact for the two only (third person, declined and blocked alike, no reveal row); reports on all three targets with the Marketplace alone; the two shared counts; the job (401 without the secret, expires and declines, again 0). Mutation: `moderationGate` without the Marketplace fails three tests.
- **e2e.** `scripts/e2e/env.mjs` sets `MARKET_AVAILABILITY=available` and writes club 1's `marketplace` row with Social's and Moderation's (after `verify.mjs`). S2's generated journey treats `marketplace` as switchable by its row here. **API28** now switches the Marketplace off with Social: either opens reporting and blocking. New journeys **API33** (join, list; never a club's listing; strict PATCH; `mine`), **API34** (another member browses and asks, the seller answers, the in-app notice, no email), **API35** (commit, confirm, contact for the two only, `no-store`, a third person answers as a missing id and logs nothing, `not_active` for them), **API36** (the Marketplace off: every `market.*` endpoint `404 module_off`, listings kept), **API37** (joining past 5 in 10 minutes → 429). The harness has no photo store, so the journeys write the approved listing photo straight into `player_photos`, as the upload and the image check would leave it. Every new path is in `SESSION_ENDPOINTS` (API4's 401 checks).
- **Checks (30 Nov, local Postgres 16):** packages typecheck clean (10 packages); web typecheck clean; eslint 0 warnings; `api compat` compatible (85 released endpoints; 23 new `market.*`; snapshot 130 endpoints); `web test` 1648 tests, 1638 pass, 0 fail, 10 cancelled (schema drift, Postgres 18); `tests/market-api.test.ts` 14 of 14; `web build` clean; `web e2e` 66 of 66 (API28, API33–API37 and both S2 journeys included). Not run: the drift suite and `db:drift` (Postgres 18; no migration here).
