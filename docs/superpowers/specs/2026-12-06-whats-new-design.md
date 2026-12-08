# What's new on luvallplay.com: design

Date: 2026-12-06. Status: approved by the owner in conversation (option 1, with the guardrails below).

## Intent
luvallplay.com (`apps/site`) should always show what Luvallplay has just shipped and what is coming, without anyone editing it by hand. A scheduled task runs every 2 days, scans development, updates the site, and publishes it.

## Goals
- One typed list of "what's new" entries, each with English, Vietnamese and Chinese text, a status (`new` or `soon`), a date, an optional link, and a `highlight` flag.
- Every surface reads that one list: the ticker under the nav, a "What's new" strip under the hero, highlighted cards (Features section and Availability page), a full `/whats-new` page, and a "New" chip on its nav link.
- A scheduled task (every 2 days) updates the list from merged PRs, release notes and plan docs, then publishes.
- Great UX: checked at phone and desktop widths with the UX review skills, per the owner's standing rule.

## Non-goals and anti-goals
- No chat or direct messaging, as a feature or a plan item (owner decision, 5 Dec 2026).
- No edits to prices, legal text or any page other than the what's-new list.
- Not Sanity-driven; the three-wolves club site (`apps/web`) is out of scope.
- A wrong or premature public claim is a failure even if the pipeline works.

## Constraints
- The ticker already exists (`components/Shell.tsx`, `content.home.ticker`, text in Sanity with a repo fallback in `content/site-content.ts`). Sanity overrides the seed, so ticker items must come from the new list, not from `content.home.ticker.items`; only its label and link label stay in content.
- Three languages everywhere; Chinese is "partial" on this site (`lib/zh.ts`), so the Chinese text is required in the list but pages stay SEO-safe.
- Vercel deploys main; `claude/**` branches do not deploy. Auto-merge to main therefore means live.

## Approaches
1. **Repo file (chosen).** `apps/site/content/whats-new.ts`. Versioned, tested, revertable; about a minute of build before it is live.
2. Sanity documents. Instant, but no tests or git history and needs Sanity write access in the cloud task. Rejected: riskiest with no human review.

## Design
- **Data:** `content/whats-new.ts` exports `WHATS_NEW: Entry[]`, newest first. Entry: `key`, `status` (`new` | `soon`), `date` (ISO), `highlight`, `title`/`line` as `{en, vi, zh}`, optional `href`. `new` entries age out of the ticker after 30 days but stay on the page.
- **Surfaces:** ticker (all entries, `new` first, max 8); hero-adjacent strip (up to 3 highlights); Features/Availability cards get a `New` / `Coming soon` chip and highlight style; `/[lang]/whats-new` lists everything grouped New / Coming soon; `New` chip on the nav link; the page is added to the sitemap.
- **Tests:** every entry has all three languages; `key`s are unique; `soon` entries have no past date; no entry mentions chat or messaging; ticker and strip render from the list.
- **Scheduled task (every 2 days):** runs in a fresh cloud session on this repo. Reads merged PRs since the last run, `docs/release-notes`, `docs/plans`. Edits only `content/whats-new.ts` (and its tests if the schema changes), runs `pnpm --filter site lint typecheck test`, opens a PR and merges it only when CI is green, then reports a summary. On any failure it stops and reports.
- **Guardrails:** touches only the list; `soon` entries only from plan items with a target date, in marketing-safe wording, excluding internal, security and pricing items; `new` only once the PR is merged on main; never add chat.

## Left to the builder
Visual styling within the existing design system (tokens, chips, glass header); exact strip layout; copy for the first batch of entries (seeded from the last ~15 merged PRs and the build sheet).
