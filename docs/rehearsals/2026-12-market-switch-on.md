# Switching the Marketplace on for Three Wolves, with one club (lane S)

**Date:** 1 Dec 2026. **Where:** this machine only (Postgres 16.15, Node 22, a headless browser). Nothing contacted Vercel, Neon, GitHub or any production system.

**Why this page.** The owner asked (1 Dec 2026): *"Enable Social and marketplace on luvallplay app even with only 1 club. The club should still be able to communicate through here."* This page is the Marketplace's counterpart of [`2026-12-social-switch-on.md`](./2026-12-social-switch-on.md): what the production workflow's new `market-on` and `market-off` do, what was checked with one club, and the owner's steps. **When** to do them is the store ruling in [`../plans/store/marketplace-review-notes.md`](../plans/store/marketplace-review-notes.md) ("Ruling"): not before the app version that is reviewed with the Marketplace in it.

## In plain English

**Nothing in the code needs a second club.** The club feed shows the posts of the person's own clubs with Social on, whoever they follow; the Marketplace shows the listings of their own clubs with the Marketplace on. With one club, that is the club's own feed and the club's own market. The "enough players" threshold (gate Z: 15 clubs, 500 weekly players) is a launch policy in the build plan, not a rule in the code; the owner's request above is the override for Three Wolves (build plan decision log, 1 Dec 2026).

**What did stop it:**

1. **The Marketplace wasn't in `main`.** It was built and reviewed on the branch `claude/marketplace-build` and never merged. It is merged on this branch, still hidden, with its five migrations renumbered `0031`–`0035` after `main`'s `0028`–`0030` (see [`2026-12-marketplace.md`](./2026-12-marketplace.md), top).
2. **The production workflow had no switch for it.** `market-on` and `market-off` are added to *Production database operations* (`.github/workflows/db-production-ops.yml`, `apps/web/scripts/db/ops.mjs`), the same as `social-on` / `social-off`: the club by slug only, the same preflight (the role bypasses row-level security, the club exists), the same lock check, a dry run unless apply is on and confirm repeats the operation's name, one transaction, the rows printed before and after, and a rollback if they don't read as promised.
3. **One club with both on would have lost its report desk.** Social and the Marketplace share the club's moderation (Admin → Moderation and its queue). `social-off` used to switch `moderation` off too, so with the Marketplace still on, the club's admins would have lost their queue and reports about listings would have gone to Luvallplay only. Now `social-off` leaves `moderation` on while the club's `marketplace` row is on, and `market-off` leaves it on while `social` is on. With both off, `moderation` goes off as before.

## What each operation writes

| Operation | Statement (club looked up by slug `three-wolves`) |
|---|---|
| `market-on` | `marketplace` and `moderation` rows on (inserted if missing) |
| `market-off` | `marketplace` off; `moderation` off unless the club's `social` row is on |
| `social-on` | `social` and `moderation` rows on (unchanged) |
| `social-off` | `social` off; `moderation` off unless the club's `marketplace` row is on |

The deployment's pilot lists are separate and are the owner's: `SOCIAL_PILOT_TENANTS` and `MARKET_PILOT_TENANTS` in Vercel, Production. Rows without the list open nothing; the list without the rows opens nothing.

## What was checked here

| Check | Result |
|---|---|
| The four statements against a real Postgres (both on; Social off; Marketplace off; all off; another club's rows untouched) | As the table above |
| `apps/web/scripts/db/ops.test.mjs` (dry run, apply, rollback, locks, preflight order, the shared-moderation rule both ways, the workflow's options in `scripts/neon/ops-workflows.test.mjs`) | 74 of 74, and 19 of 19 |
| `apps/web/tests/one-club.test.ts`: a database with **one** club, gated as production gates it (the availability words set and ignored), the rows switched by the workflow's own statements, then through the app's real routes: nothing opens before both steps; a mistyped list (slug, `01`, another id, `*`) opens nothing; the owner and members post, comment and read each other with no follows; a member who hasn't joined reads the club's posts and can't write; reports land in the club's queue (the one about the owner in Luvallplay's) and the owner's Hide takes the post out of sight; list, browse, ask, answer, commit, confirm, contact for the two people only; the club's own listing with its badge, its buyer given the club's built-in address; a scam report first in the club's queue, hidden by the owner; one module off keeps the desk for the other | 6 of 6 |
| App journey APP78 (`apps/app/tests/e2e/app.mjs`): a second server with the availability words blank; the rows switched by the workflow's statements; with the lists empty, Home shows no Club feed and no From players; with the lists set to the club, Home shows both, the committee's post in the Club feed and a member's listing in Browse | Passed, with APP62 to APP77 and APP-R1, APP-R2 (19 of 19) |
| The whole web suite after the merge (1,974 tests, 1,964 pass; the 10 schema-drift checks need Postgres 18 and didn't run here) | Passed |

**Not checked here:** production, Postgres 18, a copy of production with the renumbered migrations, real email, the photo store and the image check.

## The owner's steps (when the ruling allows)

Do them in this order. Each is reversible and deletes nothing.

1. **This branch is in `main`.** The workflow runs only from `main` (or the reviewed branch it names).
2. **The migrations `0031`–`0035` on production**, after a rehearsal on a Postgres 18 copy of production (`db-migrate-production.yml`; the rehearsal note's "Still to do").
3. **Find Three Wolves' id.** Actions → *Production database operations* → `check`. It is the `id` of `three-wolves` in "Tenants" (today 1; don't assume it).
4. **The rows.** Same workflow, operation `market-on`, apply **off** first (a dry run: read the preflight and the rows), then apply **on** with confirm `market-on`.
5. **The list.** Vercel → the production project → Environment Variables → Production: `MARKET_PILOT_TENANTS` = the id alone (e.g. `1`). Redeploy Production. Module switches are cached for up to a minute.
6. **Check it.** As a member: Home shows **From players** (Across Luvallplay); Join asks for 18+ and the rules; Sell something, Browse, a listing's ⋯ → Report. As the owner: Admin → **Club listings** and Admin → **Moderation** open.

**For one club to work fully, also check:**

- **The club's contact address.** A club's own listing gives its buyer the club's address, never an admin's own. A club's address is `tenants.terms.contact_email`; there is no Admin field for it, and Three Wolves has none stored. So Three Wolves, the built-in club, now uses its built-in address (`lib/constants.ts`, `CLUB_CONTACT_EMAIL`, the one its emails already use), as the club settings do (`lib/marketplace/club-contact.ts`). Before this, Admin → Club listings would have refused every Three Wolves listing ("Add the club's contact email first"). Check that address is the one the committee wants buyers to write to.
- **Gallery stays on.** Admin → **Photos** belongs to the Gallery module. Photos for posts and listings that the image check holds for a person (or every photo, if the image check is off) wait there for an admin. With Gallery off, a held listing never shows and a held post stays held.
- **Who sees the platform's queue.** Reports about the club's owners and admins, about the club's own listings, and every serious report go to `/admin/platform/moderation`, which only Luvallplay's platform admins open, and are emailed to `PLATFORM_MODERATOR_EMAILS`. With one club the owner is both; check that the owner is a platform admin and that the address list holds the people on the rota.
- `MODERATION_KEKS`, `CONTACT_INDEX_KEYS`, `SAFETY_CONTACT_EMAIL`, `PLATFORM_MODERATOR_EMAILS` are set and green on Admin → Setup check, as for Social.

**Social for Three Wolves** is the same with `social-on` and `SOCIAL_PILOT_TENANTS` (steps 3 to 6 of [`2026-12-social-switch-on.md`](./2026-12-social-switch-on.md); the workflow's `social-on` runs the SQL of its step 2).

## To undo

- Fastest, nothing touched: empty `MARKET_PILOT_TENANTS` in Vercel Production and redeploy.
- The rows too: the workflow's `market-off` (moderation stays on while Social is on).
- Listings, questions, requests and records are kept, out of sight, until the Marketplace is on again. To end one person's access, pause them from `/admin/platform/moderation`.
