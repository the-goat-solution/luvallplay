# What's new task (every 2 days)

A scheduled Claude task refreshes `apps/site/content/whats-new.ts` (the list behind luvallplay.com's ticker, hero pill,
"What's new" strip and `/whats-new` page) and publishes it. Design: `docs/superpowers/specs/2026-12-06-whats-new-design.md`.
The owner chose **auto-merge** (6 Dec 2026): when every CI check passes, the task merges its own pull request, and Vercel
publishes main. To stop it, disable the scheduled task; to undo one run, revert its squash commit on main.

## The task's prompt

> Follow `docs/whats-new-task.md` in this repo exactly, from "Steps" to "Report".

## Hard rules (the guardrails)

1. Edit **only** `apps/site/content/whats-new.ts`. No other file, no prices, no legal text, no other page. If the
   schema in `apps/site/lib/whats-new.ts` seems to need a change, stop and report instead.
2. `status: "new"` only for something that is **merged on main AND usable by people today**. Merged is not enough. Before adding
   a `new` entry, check all of these and leave the item out (or word it as "pilot" / "in progress") if any fails:
   - its module is not `availability: "hidden"` in `packages/modules/src/registry.ts` (hidden = off for every club; the
     pairs ladder, weekly recap, Community and skill ratings were hidden on 6 Dec 2026);
   - the pull request text does not say "gated", "pilot", "switch", "behind a flag" or "nothing is applied to a database";
   - for a feature that ships only in a store build, that release is actually out (a release record or `docs/store` note
     saying it is live; a version bump or release notes alone do not prove it);
   - what the line claims is what was tested (for example, say "simulator" or "in testing" when the PR says so).
3. `status: "soon"` only for a plan item that has a **target date** (the build sheet in `docs/plans/build-sheet/`,
   the plan docs in `docs/plans/`), written in marketing-safe words. Never add internal work, security work, pricing,
   legal, migrations, tooling, or anything marked deferred or "not building".
4. **No chat or direct messaging, ever** (owner decision, 5 Dec 2026): not as a feature, not as a plan item. A test enforces it in English, Vietnamese and Chinese.
5. Match `apps/site/content/availability.ts` (a test fails a `new` entry whose `feature` is still `soon` there): a feature it calls `soon` must not be announced as plainly live. When in
   doubt, word it as "pilot" or "in progress", or leave it out.
6. Every entry has `en`, `vi` and `zh` for `title` and `line`. Use the glossaries in `docs/i18n/` (`zh-glossary.md`,
   the Vietnamese terms in the app copy). Never translate Luvallplay or Vision, never write 狼 or "Wolf" in a Chinese string.
7. A title is at most about 40 characters, a line at most about 110. Plain words a club member would use.
8. Never invent a feature, a number or a date. If you cannot find the source, leave it out.
9. If anything fails or is unclear, **do not merge**: leave the pull request open (or do not open one) and say why.

## Steps

1. `git fetch origin main && git checkout -B claude/whats-new-$(date +%F) origin/main`, then `pnpm install --frozen-lockfile`.
2. Read `apps/site/content/whats-new.ts`. Note `UPDATED` (the last run's date) and every entry's `key`.
3. Collect what changed since `UPDATED`:
   - merged pull requests: `gh api "repos/the-goat-solution/luvallplay/pulls?state=closed&base=main&sort=updated&direction=desc&per_page=100" --jq '.[] | select(.merged_at != null) | "\(.merged_at[0:10]) #\(.number) \(.title)"'` (page with `&page=N` if needed);
   - `git log --since=<UPDATED> --stat -- docs/release-notes docs/store docs/plans docs/i18n`;
   - the plan docs and `docs/plans/build-sheet/3-week-build-sheet.md` for items with target dates and any newly added plans.
4. Decide the edits:
   - add an entry for each user-visible shipped feature not yet in the list (rule 2, 5-8); group small related PRs into one entry;
   - flip a `soon` entry to `new` (date = merge date) once its work is merged; delete a `soon` entry whose plan was dropped;
   - add `soon` entries for newly planned items with target dates (rule 3);
   - set `highlight: true` on at most 3 entries that matter most to clubs or players (the best new ones, plus the next big `soon`);
   - optional `feature` = an availability key from `apps/site/content/availability.ts` when the entry announces that feature;
   - remove `new` entries older than 90 days;
   - set `UPDATED` to today (YYYY-MM-DD).
   If nothing qualifies, make no change: report "nothing new since <UPDATED>" and stop (no pull request).
5. Verify: `pnpm --filter site test && pnpm --filter site lint && pnpm --filter site typecheck`. All must pass.
6. Commit only `apps/site/content/whats-new.ts` with the message `content(site): what's new <date>`, push the branch, and open the pull request:
   `gh api -X POST repos/the-goat-solution/luvallplay/pulls -f title="What's new on luvallplay.com: <date>" -f head=<branch> -f base=main -f body="<the added, changed and removed entries, one line each, and the source PR for each>"`.
7. Wait for CI: poll `gh api "repos/the-goat-solution/luvallplay/commits/<head sha>/check-runs?per_page=100" --jq '[.check_runs[] | "\(.name): \(.status) \(.conclusion)"]'`
   (poll in a loop of at most 10 minutes per command; give up after 45 minutes in total). The required jobs are
   **"Types, lint, tests, build"** and **"Website (types, lint, tests, build, gate R)"**: both must be listed. An empty or
   short list means CI has not started: keep waiting, and if the two jobs never appear, do not merge.
8. Merge only if both required jobs are `completed` with conclusion `success` (`skipped` does not count for them) and every
   other check is `success`, `skipped` or `neutral`. Merge with
   `gh api -X PUT repos/the-goat-solution/luvallplay/pulls/<number>/merge -f merge_method=squash`.
   Otherwise leave the pull request open and report which check failed. If the merge is refused (for example, a branch rule asks for a review), leave the pull request open and say so.

## Report

End with: the entries added, changed and removed; the pull request link; merged or not (and why not); the live URL
`https://luvallplay.com/en/whats-new`.
