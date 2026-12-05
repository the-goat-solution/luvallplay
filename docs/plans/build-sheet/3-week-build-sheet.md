# Luvallplay — 3-Week Build Sheet

**Source:** competitive review of luvall.app (padel app) plus Playtomic, Spond, Hello Club and AI-video apps, 3 Dec 2026.
**Version:** v4, updated Thu 3 Dec (v3 added build standards: research protocol, skill routing, structure and design-system guardrails; v4 adds the Community track: tagging, a global Community feed, and club pages with cover images, see "Community track" below). Starts today with a small, token-light "Day 0", then full days from Fri 4 Dec when your usage resets.
**Window:** Thu 3 Dec (partial) – Wed 23 Dec 2026 (NZDT). Weekly cutoffs are hard stops: at cutoff, ship what is done, cut what is not.
**Strategy in one line:** LuvALL has the play and compete layer but no video. Luvallplay builds the same loop for badminton and uses **Vision as the scorer**, so the data layer fills itself.

---

## 0. Cutoffs at a glance

| Week | Dates | Theme | Cutoff (10:30 pm NZDT) | Demo / exit test |
|------|-------|-------|--------------------|------------------|
| 1 | Thu 3 Dec (Day 0) – Thu 10 Dec | **Play loop**: groups, polls, lineups, scores | **Thu 10 Dec** | One real club night run end-to-end in the app |
| 2 | Fri 11 Dec – Thu 17 Dec | **Compete and rate**: ratings, ladder, rotating formats, recap, Vision spike | **Thu 17 Dec** | Ratings move after a validated match; Vision go/no-go decided |
| 3 | Fri 18 Dec – Wed 23 Dec | **Vision as scorer and go-to-market**: video to draft match, website pages, club onboarding | **Wed 23 Dec** | Upload a recording, confirm the draft, see ladder and recap update |

Week 3 ends a day early on purpose: Christmas Eve is Thu 24 Dec, and NZ clubs are likely quiet over the holidays (confirm with your clubs). Keep Thu 24 Dec free as buffer, not as planned work.

### Working rules
- Every item follows the **Build standards** below (research, skills, structure, design system). Every cutoff runs the **weekly consistency gate** (section E) before the exit test.
- Plan to **70–80% of capacity**. Each week has P0 (must ship), P1 (should ship) and Stretch. Cut Stretch first, then P1. Never cut the exit test.
- Sizes are in ideal working days (d). Week 1 has 5 full working days (Fri 4 – Thu 10 Dec) plus today's partial Day 0, Week 2 has 5, and Week 3 has 4 (Fri 18, Mon 21, Tue 22, Wed 23 Dec). The P0 load is roughly 9–10 d in each of Weeks 1 and 2, so this sheet **assumes about two people building in parallel** (for example, one on app and data, one on design, website and Vision). If you are working alone, treat P0 as the whole plan, move every P1 to Week 4+, and expect to stretch to about 5–6 weeks.
- Fill in the capacity table below before starting. If capacity is under 8 d/week, drop all P1 items from Weeks 1 and 2 and move them to a "Week 4+" list.
- Stack-agnostic: this sheet says *what* and *how you know it's done*, not which framework.

### Capacity (fill in)
| Person | Days available W1 | W2 | W3 | Notes |
|--------|------------------|----|----|-------|
| | | | | |
| **Total** | | | | Plan load to 70–80% |

---

## Build standards (read before every item)

Two things already exist and are the source of truth: the **Luvallplay brand design system** ([tokens, voice, logo rules](https://claude.ai/artifact/7do36zHNvLp3pFdNUC7euj)) and the **platform website design canvas** ([Luvallplay website](https://claude.ai/artifact/9ZN762cjvaZw7zzJzjzuM5)). The brand README also describes an existing app (sessions and sign-ups, memberships, challenges, rankings, club finder, social, marketplace, hand-drawn SVG icons). I could not see that codebase, so item 0 below is to find out what is already built before adding anything.

### A. Research protocol

Run before any item that depends on how something works or what others do. Time-box: 30 minutes for a small or medium item, 2 hours for Vision.

1. **Primary sources first.** Official laws of the sport for scoring rules (BWF Laws of Badminton), vendor help centres for how competitors work (for example Playtomic's level and reliability pages), platform documentation for PWA, push and video APIs. Blogs and app-store blurbs are last.
2. **Tools.** WebSearch in standard mode by default; extended mode for niche or very recent facts. Always fetch the page itself instead of trusting snippets. For JavaScript-rendered sites use a real browser, as was done for luvall.app.
3. **Skills.** `mattpocock-skills:research` for one question answered from primary sources; `anthropic-skills:deep-research` only for large multi-source questions (such as the Vision approach); `product-management:competitive-brief` when comparing products; `research-desk:decision-matrix` when choosing between named options.
4. **Log it.** Save each result as `docs/research/YYYY-MM-DD-topic.md`: question, sources with URL and date accessed, finding, confidence, decision, and what would change the decision.
5. **Verified versus claimed.** Mark vendor or competitor numbers as self-reported unless independently confirmed (LuvALL's "10k+ matches" is an example).
6. **Patterns, not assets.** Learn from competitors' features and flows; never copy their copy, layouts, icons or screenshots. Do not sign up to competitor apps with real club data.
7. **Stop rule.** Research ends in a decision. If the time-box runs out, take the reversible option, log it, and move on.

### B. Skill routing

Load the process skill first (it sets the approach), then the implementation skills. Note which skills you used in the commit or PR description. If a skill's advice conflicts with this sheet or the design system, the sheet and the design system win.

| When | Skill(s) |
|------|----------|
| Starting a large or unclear item | `superpowers:brainstorming`, then `agent-engineering:plan-change` |
| Pure logic: score rules, rating, rotation generator | `superpowers:test-driven-development` or `mattpocock-skills:tdd` |
| Naming, domain model, module boundaries | `mattpocock-skills:domain-modeling`, `mattpocock-skills:codebase-design` |
| Tables, migrations, queries | `backend-design:data-modeling-discipline`, `migration-safety`, `query-discipline` |
| Group roles, privacy levels, permissions | `backend-design:auth-and-authorization`, `security-discipline` |
| Notifications, confirm-once flows, Vision drafts | `backend-design:idempotency-and-side-effects`, `error-handling-as-design` |
| Any new or changed screen | `ui-consistency`: `finding-patterns` → `planning` → `implementing` → `verifying` (small change: `adjusting` → `implementing` → `verifying`) |
| Screen behaviour and states | `ui-ux-behaves:ui-ux` plus `-form`, `-table`, `-dialog`, `-passive`; `vectorlab-ux-skills:empty-states`, `errors`, `loaders`, `verbs`, `keyboard`, `reduced-motion`, `viewports` |
| Copy | `design-skills:ux-writing`, then `ui-ux-behaves:copy-check` |
| Website pages and guides | `website-design:landing-page`, `website-design:review-page`, `marketing:seo-audit` |
| Logo and brand use | `brand-studio:brand-review` |
| Accessibility | `ui-consistency:accessibility`, `design:accessibility-review` |
| Languages | `zizi-skills:i18n` |
| Bugs | `superpowers:systematic-debugging` |
| Before saying "done" | `superpowers:verification-before-completion`, `agent-engineering:verify-change`, `agent-engineering:review-change`, `ui-design-review:review` for screens |
| Ending a session | `zizi-skills:handoff` (this is the D0.7 resume note) |

### C. Structure guardrails

1. **Reuse before build (item 0).** For every item, first find what the existing app already has (sessions, sign-ups, challenges, rankings, membership). Extend it; do not build a parallel structure. Each PR states one line: *Reused: … New: …*.
2. **One glossary.** Use Luvallplay's own words (session, game, play day, court, team, members, challenge, ranking), not LuvALL's. Shared surfaces stay **sport-neutral**; sport words appear only where the club's sport is known. Proposed mapping, to confirm on D0.8: LuvALL "match" → game; "club night" → session; "challenge match" → challenge; "ladder" → ranking. **Decided for "ladder" (Dec 2026, item 2.8):** keep **"ladder"** ("Pairs ladder") in English, because it is the word racquet clubs use and it explains the rule; "ranking" would be a third word next to "leaderboard" (the list) and "rank" (Arena tiers), with "rating" for skill. Vietnamese: "bảng thách đấu" (not "bảng xếp hạng", the leaderboard); Chinese: 阶梯榜. See `docs/plans/pairs-ladder-rules.md`.
3. **Sport as configuration.** Scoring rules, formats and disciplines live in a per-sport ruleset (badminton first). Shared code and shared strings contain no badminton-specific logic or words.
4. **Module boundaries.** One module per concern with a small public interface: score rules, rating, format generators (rotation, Mexicano), polls and lineups, notifications, Vision adapter. Screens never compute ratings or validate scores themselves.
5. **Derived data is replayable.** Store validated results as immutable records and store rating history. A rating is always recomputable from results, so the algorithm can be tuned and replayed without losing data.
6. **Vision output is a draft.** It never becomes a validated result without human confirmation. Store its confidence and the source clip reference. The same upload produces the same draft (idempotent).
7. **Club theming.** Clubs bring their own colours and logo (Three Wolves keeps its navy and wolves), but only inside club spaces, through a small theme layer that overrides a few tokens. Platform surfaces always use Luvallplay tokens. If a club colour fails the contrast rules, fall back to the Luvallplay token.
8. **Permissions on the server.** Roles (member, group admin, platform) and group privacy levels are enforced on every query, not just hidden in the UI.
9. **Languages from the first commit.** The brand rules require every string in English and Vietnamese. Use a string table, no concatenated sentences, and formatters for dates and plurals. Write English that translates cleanly.
10. **Privacy and video.** Get consent before recording or storing footage, set a retention limit, and support deletion on request. Juniors play in clubs: take extra care and get parent or guardian consent. Check against the NZ Privacy Act 2020 (this is a checklist, not legal advice).
11. **Boring by default.** No new dependency without a one-line justification in the PR (`backend-design:boring-by-default`).
12. **Feature flags.** New features ship behind a flag, enabled per club, until the weekly gate passes.

### D. Design system guardrails (from the Luvallplay brand system)

The tokens file and brand README define the rules below. Do not invent alternatives; change them only in the design system.

| Area | Rule |
|------|------|
| **Tokens only** | No hex, px or font literals in screens or components. Use token names: `court-green`, `smash-lime`, `rally-coral`, `surface`, `surface-raised`, `ink`, `ink-muted`, `line`, `control-border`, `focus`, `danger`, and `space-1/2/4/6/10`, `radius-sm/lg/pill`. A grep for colour literals outside the tokens file must return nothing. |
| **Colour roles** | `court-green` is the primary action colour. `smash-lime` is an accent **fill only**, never text on light grounds, one use per screen. `rally-coral` is for social moments only (kudos, new follower, notification dots). `danger` always comes with a word or icon. Inputs use `control-border`. |
| **Type** | Barlow Condensed for headlines, scores, ranks and big numbers (tabular numerals); Be Vietnam Pro for everything people read. Style names: `display-xl`, `display`, `score`, `title`, `heading`, `body`, `small`, `label`. Never set long text in Barlow Condensed or scores in Be Vietnam Pro. |
| **Shape and surface** | Pills for primary buttons, chips and the active tab; `radius-lg` cards and sheets; `radius-sm` inputs. Flat surfaces separated by `line` dividers, not heavy shadows. |
| **Voice** | Warm, direct, a little playful; sentence case; no emoji in product UI; numerals ("3 courts", "21–19"); the tagline is always **"Love all, play."** |
| **Motion** | 150–250 ms for UI, a small bounce on rank-ups and score confirmations; with reduced motion, fade only. |
| **Accessibility** | Touch targets at least 44pt / 48dp; visible 2px focus ring with 2px offset; never rely on colour alone (the reliability badge needs a word or icon for low, medium and high); layouts work from 375 to 1280 px in light and dark themes. |
| **Logo and icons** | Use the supplied SVG files only; never redraw, recolour or add effects; keep clear space and minimum sizes. New icons are single-weight line icons (1.9px stroke at 24px, round caps) matching the existing set. |
| **Imagery** | Real community sport across several sports; no stock "athletes", no AI-generated people. |
| **Components** | The design system currently has tokens and brand rules but **no components**. Add each reusable component (README plus preview) the day it is first built, and before it appears on a second screen. Rule of two: a pattern used on two screens becomes a component. |
| **Stay distinct** | LuvALL also uses a dark theme with a green accent. Review marketing pages in the light theme first, lead with the heart-in-bloom mark and the court-line motif, and keep the Luvallplay name and tagline prominent. |

**Component inventory to build (and register) in order:**
- Week 1: button (primary, secondary, text), chip, card, form field, tab bar, list row, empty state, poll option, lineup card, notification item.
- Week 2: score display, rating badge and reliability badge, ranking row, format round card, recap card.
- Week 3: draft-match review card, video upload, highlight clip card, marketing hero and section.

### E. Weekly consistency gate (60 minutes, before every exit test)

- [ ] `ui-consistency:verifying` run on every page changed this week
- [ ] No colour, size or font literals outside the tokens file
- [ ] No sport-specific words in shared surfaces; glossary respected
- [ ] Contrast, focus ring, 375 px layout and reduced motion checked in light and dark
- [ ] Every new string exists in English and Vietnamese
- [ ] New components are registered in the design system
- [ ] Each PR states *Reused / New* and the skills used
- [ ] Weekly check-in template filled in

If a check fails, fix it before cutoff or cut the item.

---

## Day 0: today, Thu 3 Dec (partial day, token-light)

**Rule for today:** spend your remaining budget on work that is small, well-defined and does not depend on reading your whole codebase. Do **D0.8 first** (it changes D0.3), then the rest in order, and stop when the budget runs low. Each task ends in a saved file, so nothing is lost when you hit the limit.

| # | Item | Size | Cost | Done when | Unblocks |
|---|------|------|------|-----------|----------|
| D0.1 | **Pick the pilot club and night.** Choose a club night on Wed 9 or Thu 10 Dec (Three Wolves is the natural option). Tell the admin to expect a trial. | 10 min | none | Club and date written in the Decisions table below | Week 1 exit test |
| D0.2 | **Collect 3–5 real badminton recordings** for the Vision spike: phone footage from club nights, different courts and angles, singles and doubles if possible. Get consent from the people filmed first, and store the files somewhere private. | 0.25 d | none (human task) | Files saved and named by date and court; consent noted | Week 2 Vision spike (2.4), which can then start early |
| D0.3 | **Data model sketch** for player profile, group, membership, poll and votes, lineup, match and result. Plain tables or a diagram; no code yet. | 0.5 d | low | One-page sketch saved in the repo | Items 1.1–1.5 |
| D0.4 | **Badminton score validation rules** as a small pure function that takes a per-sport ruleset (badminton first), with a test table. Standard rule set: games to 21, rally scoring, two clear points, capped at 30 (30–29 wins), best of three games. Make target score and best-of configurable so club variants (such as games to 15) work. | 0.25 d | low | Function and tests pass on valid and invalid scores | Item 1.5 |
| D0.5 | **Vision spike test sheet**: a table of what to measure per recording (score correct, rally count, winner per rally, player identification) and the pass threshold for GO. | 0.25 d | low | Sheet saved | Item 2.4 |
| D0.6 | *(only if budget remains)* **Rating function spec**: Elo-style update with a reliability factor, plus a unit-test table of expected outcomes. Pure function, no UI. | 0.5 d | low | Spec and tests saved | Item 2.1 |
| D0.8 | **Reuse audit and glossary (do first).** List what the existing app already has for sessions, sign-ups, challenges, rankings and membership, and mark each Week 1–2 item *reuse*, *extend* or *new*. Confirm the glossary mapping in Build standards C2. | 0.25 d | low | One-page audit table and glossary saved | Every later item; D0.3 |
| D0.9 | **Tokens in the app.** Check that the app's styles match `tokens.json` in the Luvallplay brand design system (colours in both themes, type styles, spacing, radius). Fix any drift in one place. Run the colour-literal grep. | 0.25 d | low | App tokens match the design system; grep returns nothing | First screen on Fri 4 Dec |
| D0.7 | **Resume note**: three lines saying what is done, what is next, and any open question. | 5 min | none | Saved at the end of the session | Tomorrow's first prompt |

**Day 0 total:** about 2–2.5 d of work if you had the whole budget, which you won't today. Realistic target today: D0.8, D0.1, D0.2, D0.3, D0.4, D0.7. D0.1 and D0.2 cost no tokens at all. Anything not reached today moves to Fri 4 Dec before 1.1.

### Week 1 day plan (compressed by today's start)

| Day | Plan |
|-----|------|
| Thu 3 Dec | Day 0 above |
| Fri 4 Dec | Reset day. Finish any unreached Day 0 items (D0.8 and D0.9 first), then 1.1 profile onboarding and start 1.2 groups |
| Mon 7 Dec | Finish 1.2; build 1.3 availability polls |
| Tue 8 Dec | 1.4 lineup and waiting list; 1.5 score capture. **End-of-day check against the cut line** |
| Wed 9 Dec | 1.6 open matches, 1.7 notifications, bug fixes, dry-run the pilot with test data |
| Thu 10 Dec | Cutoff at 10:30 pm. Stop merging features before the pilot session starts (hotfixes only after that). If the pilot club night runs this evening, it must finish before cutoff; log the results that night or by Fri 11 Dec |

---

## Week 1: Play loop (cutoff Thu 10 Dec)

**Goal:** a group admin can organise a club night and record results without a group chat.

| # | Pri | Item | Size | Done when |
|---|-----|------|------|-----------|
| 1.1 | P0 | **Player profile onboarding**: level, preferred side, playing style, discipline (singles / doubles / mixed). Under 60 seconds. Data model from D0.3. | 1 d | New user completes it; the data is stored and visible on their profile |
| 1.2 | P0 | **Groups** with three privacy levels: public, request-to-join, private (invite only). Admin role. | 1.5 d | Admin creates a group, invites by link, approves a join request |
| 1.3 | P0 | **Availability polls**: admin posts date and time slots (2–4), members vote, admin sees overlap at a glance. | 2 d | A poll closes and shows who is available per slot |
| 1.4 | P0 | **Lineup builder with waiting list**: admin builds matches or courts from poll votes; late voters land on a waiting list automatically. | 2 d | Over-subscribed poll produces a lineup plus an ordered waiting list |
| 1.5 | P0 | **Score capture and validation**: enter sets quickly; reject impossible badminton scores; second-party confirmation optional. Wire in the D0.4 rules function. | 1 d | Invalid scores are blocked; a valid match is saved as "validated" |
| 1.6 | P1 | **Open matches**: a match with a free slot is published as open; one-tap join from a notification. | 1.5 d | Free slot appears as open; a joiner fills it |
| 1.7 | P1 | **Notifications**: poll opened, lineup published, slot freed, result posted. Keep push for things that need a response; everything else goes in-app. | 1 d | Each trigger fires once, to the right people |
| ~~1.8~~ | Removed | ~~Group chat with reactions and up to 3 pinned messages~~ **Removed from the plan by the owner (5 Dec 2026): there is no chat in this platform.** Do not build it or revive it as a later item. The Social feed and its comments stay as they are. | none | none |

**Planned load:** P0 = 7.5 d, P1 = 2.5 d, Stretch = 2 d (down from 9 d P0 because Day 0 pre-builds the data model and score rules).
**Exit test (Thu 10 Dec):** run a real club night (Three Wolves is the natural pilot) from poll to lineup to scores inside the app. Note every place the admin fell back to chat or paper. Those notes become Week 2 bug-fixes.

**Cut line:** if behind on Tue 8 Dec, drop 1.7 to in-app only (no push) and push 1.6 to Week 2.

---

## Week 2: Compete and rate (cutoff Thu 17 Dec)

**Goal:** every validated match changes something: a rating, a ladder position, a recap.

| # | Pri | Item | Size | Done when |
|---|-----|------|------|-----------|
| 2.1 | P0 | **Rating with reliability.** Elo-style rating per discipline (singles, doubles; mixed counts as doubles in v1). Reliability badge: low / medium / high, rising with the number of competitive matches. Only validated *competitive* matches move it. Starting rating comes from the onboarding level. | 3 d | Beating a higher-rated pair raises rating more than beating a lower one; a low-reliability player moves more than a high-reliability one |
| 2.2 | P0 | **Group leaderboard and player profile**: rating trend, reliability badge, partner and opponent records, recent form. | 2 d | Profile and leaderboard update within a minute of a validated match |
| 2.3 | P0 | **Rotating-partner social format** (Americano-style): admin sets players, courts, points per match; app generates a balanced rotation; live leaderboard. | 2.5 d | 8-player, 2-court night generates 7 rounds with no repeated partners (or the fewest possible) |
| 2.4 | P0 | **Vision spike (timeboxed to 2 d).** Take 3–5 real club recordings. Measure what Vision can reliably output today: score, rally count, who won each rally, player identification. Write a one-page go/no-go: *can Vision produce a draft match result a human would confirm in under 30 seconds?* | 2 d | One-page finding saved in this repo; decision recorded here: GO / PARTIAL / NO-GO |
| 2.5 | P1 | **Weekly recap auto-post**: Sunday post with results, top 3 movers, biggest climb, and next week's poll link. | 1.5 d | Recap generates from real data and posts to the group |
| 2.6 | P1 | **Mexicano format** (standings-based pairings) | 1.5 d | Round 2 pairings follow round 1 standings |
| 2.7 | Stretch | King of the Court format | 1.5 d | Defer to Week 4+ if not started by Mon 14 Dec |
| 2.8 | Stretch | Pairs ladder and challenge matches (challenge win = bonus points) | 2 d | Defer to Week 4+ |

**Planned load:** P0 = 9.5 d, P1 = 3 d, Stretch = 3.5 d.
**Exit test (Thu 17 Dec):** play one rotating night with real players. After the last score, ratings, leaderboard and recap all update with no manual step. Vision spike decision is written down.

**Cut line:** if behind on Tue 15 Dec, drop 2.6 and keep the recap (2.5). The recap is the retention hook; Mexicano is not.

**Design rules for ratings (decided up front so it doesn't get relitigated):**
- Show the reliability badge next to every rating and explain it in one sentence in the UI. Playtomic users complain about opaque rating changes, so make the "why did my rating move?" answer one tap away.
- Rating constants and reliability thresholds are proposals. Start simple, log every change, and tune after the first real matches.
- Do not add inactivity decay in v1. If added later, make it a per-group admin setting, off by default.

---

## Week 3: Vision as scorer and go-to-market (cutoff Wed 23 Dec)

**Goal:** the differentiator works in front of a real club, and the website explains it.

> **Gate:** Vision work depends on the Week 2 spike (2.4).
> - **GO:** build 3.1–3.3 as written.
> - **PARTIAL** (for example, Vision gets rally count and winner but not the score reliably): ship 3.1 with *manual score entry plus Vision highlights and rally stats attached to the match*. Skip 3.2's auto-draft.
> - **NO-GO:** replace 3.1–3.3 with "recording attached to match, no automation", and spend the freed days on 3.4–3.7.

| # | Pri | Item | Size | Done when |
|---|-----|------|------|-----------|
| 3.1 | P0 | **Upload recording to draft match**: user uploads a recording (camera-agnostic: phone or any camera), Vision processes it, and the app creates a *draft* match with players, score and result. | 3 d | Upload to draft appears without admin typing the score |
| 3.2 | P0 | **Human-confirm step**: draft shows score and key moments; a player or admin confirms or edits in under 30 seconds. Confirmed matches enter the normal validated flow (rating, ladder, recap). Never auto-publish an unconfirmed Vision result. | 1.5 d | Confirm triggers a rating update; reject discards the draft |
| 3.3 | P1 | **Vision output in the loop**: match page shows rally count and highlight clips; the weekly recap includes the highlight of the week. | 1.5 d | A recap contains a clip generated from a confirmed match |
| 3.4 | P0 | **Pre-signup "What you can do" page**: plain-language feature page (Play, Compete, Track, Belong) with a short admin playbook (Mon poll, midweek lineup, Sun recap). Use real screenshots, not mock numbers. | 1.5 d | Page is live and linked from the home page and sign-in |
| 3.5 | P1 | **Three SEO guides** for NZ badminton: how to run a rotating-partner night, how to organise a club league, how to run a social tournament. Include schema markup. | 2 d | Three pages published, each ending with "run this in Luvallplay" |
| 3.6 | P1 | **Club onboarding kit**: one-page setup checklist (profiles, first poll, first night) for the clubs you are setting up. | 1 d | A new club follows it unaided to its first poll |
| 3.7 | Stretch | Free NZ badminton club directory page (feeds the free-for-NZ-clubs offer) | 2 d | Defer to Week 4+ |
| 3.8 | Stretch | Add te reo Māori as a third language on key screens. English and Vietnamese are already required for every string by the brand rules, so they ship from Week 1. | 1.5 d | Defer to Week 4+ |

**Planned load (GO path):** P0 = 6 d, P1 = 4.5 d, Stretch = 3.5 d. Only 4 working days this week, so this load needs the two-person assumption above; with less capacity, cut 3.5 and 3.6 first.
**Exit test (Wed 23 Dec):** record or upload one real game, confirm the draft, and watch the leaderboard and recap update.

**Cut line:** if behind on Mon 21 Dec, cut 3.5 and 3.6 first. Do not cut 3.2 (human confirm) under any circumstances.

---

## Chinese (Mandarin) localization (added Sat 5 Dec, owner request): build next

**Goal:** Chinese is a full fourth language alongside English, Vietnamese and (partial) te reo Māori, across the players' app, the club admin and the public website. Default script: **Simplified Chinese (`zh`, `zh-Hans`)**. Traditional Chinese (`zh-Hant`) is a later decision; many NZ Chinese-speaking players read Traditional, so confirm with the owner before launch.

**Rule:** unlike te reo Māori, `zh` is a full language in the end: every key in every namespace must exist (the type enforces it, as for Vietnamese). **During Z1-Z4 it is partial, like te reo Māori:** `zh` dictionaries are `PartialMessages`, a missing key reads in English at runtime, and `pnpm --filter @luvallplay/i18n zh:coverage` reports the gaps per namespace. It becomes required in a final step after Z4 (set `ZH_COMPLETE = true` in `packages/i18n/src/format.ts`, then move `zh` into `LANGS` and the dictionaries to `Messages`), after which every item built ships its Chinese strings. Details: `docs/i18n/zh-chinese.md`, terms: `docs/i18n/zh-glossary.md`.

| # | Phase | What | Size | Done when |
|---|---|---|---|---|
| Z1 | Foundation | Add `zh` to the language type, `langSchema`, the account language field (the column is plain text, so no migration is expected), the app and admin pickers, `<html lang>`, number/date/money formatting for `zh`, and the completeness tests (zh present and different from English). CJK font stack with no new web font in the first-screen bundle; strings load lazily like Vietnamese. | 1.5 d | Choosing Chinese in Settings switches the shell (done: partial, English fallback key by key, coverage script, one-line switch to "required") |
| Z2 | App | All app namespaces (about 33 files, about 12,000 lines including Vietnamese) translated, shared terms agreed in one glossary (sport words, Wolf Points, rating, ladder, rotation). Layout check at 375 px (Chinese is shorter, but no clipping, no line-break bugs in buttons and chips). | 3 d | Whole app readable in Chinese, no English leaks except brand names |
| Z3 | Admin | The club admin's i18n layer already exists (`admin.ts`, `AdminLang`); add `zh` for every page and error. | 2 d | Admin fully switchable |
| Z4 | Website | `/zh` routes, hreflang (`zh-Hans`) and sitemap, Sanity content fields in Chinese (help, FAQ, legal drafts, guides), the What you can do page, the club setup kit and the three SEO guides. Gate R must still pass for every page in three languages. | 2.5 d | Every public page has a Chinese version; crawl test green (**Z4a done**, Dec 2026: the plumbing, SEO safety, Gate R and coverage report, and the nav/footer/hero/404 slice; **Z4b**: the content, see `docs/i18n/zh-chinese.md` "Website (Z4a)") |
| Z5 | Server text | Emails and notices are English-only by design (`docs/NOTIFICATIONS.md`). **Decision needed from the owner:** keep English, or translate by the recipient's language. Default: keep as is. | 1 d if yes | Decision recorded |
| Z6 | Review | A fluent Mandarin speaker (and ideally a Chinese-speaking club member) reviews glossary and screens before the language is promoted to players. All Chinese is a first draft until then. | owner | Review table signed off |

**Risks:** the first-screen JS budget has about 0.01 KB of headroom, so every Chinese string must load lazily; legal text in Chinese needs a lawyer or at least a native reviewer before it is shown as the Terms or Privacy Policy (show the English as the controlling text until then).

---

## Community track (added Thu 3 Dec): tagging, global feed, club pages

**Goal:** Community opens as one global feed, structured like a familiar social feed. A club has its own page, with a cover (header) image, where its club-only posts live. People can be tagged in posts and comments.

**Facts from the code** (full audit: `community-audit.md` in this folder). This is an extension of what exists, not a new build:
- One feed already exists at `/community`. It has a composer, post cards, kudos, flat comments, and keyset pages with infinite scroll. Today "everyone or my club" is only a client filter, and Community is reached from Home's card, not a tab.
- Posts already carry `visibility` (`club` or `everyone`, migration 0038). Photos already have an approval and SafeSearch pipeline (`player_photos`).
- Missing: mentions (table, search, rendering, notifications), a club page, a cover image field, any social push category, reply threads.
- Social is a **pilot module** (`social`, hidden, `SOCIAL_PILOT_TENANTS`). Everything below stays behind that gate until you lift it.

**How it is structured** (the user-facing model; words follow the glossary: "Community", "club page", "tag"):

| Place | Shows | Who sees it |
|-------|-------|-------------|
| **Community** (global feed) | Posts with audience "everyone", posts from people you follow, your own posts. Each post has a club chip that opens the club page. | Anyone with a social profile |
| **Club page** | Header with cover image, club logo and name, sport, member count, join or leave. Tabs: **Posts** (club-only posts first, then the club's public posts) and **About**. | Members see club-only posts. Non-members see the header, About, and the club's public posts. |
| **Composer** | Audience chooser: "My club" (default) or "Everyone". Tag people with "@". | Same rules as the post |

**Items**

| # | Pri | Item | Size | Done when |
|---|-----|------|------|-----------|
| N0 | P0 | **Navigation restructure** (details in the section below). Global bottom tabs under Luvallplay branding: Home, Community, Clubs, Compete, Me. Global top bar. Club features move inside the club page. The club goes in the URL (`/c/$club/...`). New in-app find-clubs. | 6 to 8 d | Every existing screen is reachable; a one-club player reaches their club page in one tap; switching tabs never changes the club |
| N1 | P1 | **Compete: Arena and Leaderboard merged, filters reworked** (details below). | 3 d | One scope control and one Filters sheet; your own row always visible; no filter hidden behind a default |
| C1 | P0 | **Community as a destination.** Replace the client "All / My club" filter with two real places: the global Community feed and the club page. Community is a **bottom tab** (decided), part of the new navigation (N0), and hidden while a club's Social is off. Each post card gets a club chip that opens the club page. | 1.5 d | Opening Community shows the global feed; tapping a chip opens that club's page; pilot-off clubs see no change |
| C2 | P0 | **Club page.** Header (cover, logo, name, sport, members, join or leave state), Posts and About tabs, club-only posts for members, empty and loading states. Club theme applies only inside this page (rule C7). Stays sport-neutral. | 2.5 d | A member sees club-only posts; a non-member sees only public ones; both work at 375 px, light and dark |
| C3 | P0 | **Club cover image.** Decided: a cover can **only be set by a club admin, through the admin portal** (`apps/web`; the players' app only displays it). The role check is on the server. No moderation queue; the upload still strips GPS, checks type and size (a limit tighter than the 100 MB photo limit) and runs automated SafeSearch. Reuse the `player_photos` pipeline with a new purpose `club_cover`, a fixed 3:1 crop with a safe area, alt text. No cover means a token-based fallback (court-line motif), never a stock photo. | 2 d | An admin sets the cover in the admin portal and it shows on the club page; an image that fails the checks never shows; the players' app has no way to set it |
| C4 | P0 | **Tag people in posts and comments.** Type "@" to search and pick; tags are stored by public id (never account id), rendered as links, capped at 10 per post. Decided: you can tag **people who share at least one Social club with you**. Rules reuse `profileVisibleSql`: not blocked either way, not suspended, not club-banned, in a Social club. A tagged person can remove their own tag. Juniors have no account and **can never be tagged**; keep it that way. Tags in held or hidden content notify nobody. | 3 d | Tag a member in a post and a comment; a blocked or banned user cannot be found or tagged; removing a tag works; held content does not notify |
| C5 | P0 | **Tag notifications.** New `social` push category (migration on the `push_prefs` CHECK), in-app inbox item, per-category opt-out. Batch kudos and comments; mentions are never batched away. A tag notification links to the post. Use the `rally-coral` notification dot (a social moment, allowed by the design rules). | 1 d | A tag arrives once, to the right person, and obeys the opt-out; blocked users get nothing |
| C6 | P1 | **Reply threads** (one level) and author **edit and delete** of own posts and comments. `parent_id` on comments. | 2 d | A reply nests under its comment; an author edits or removes their own post |
| C7 | P1 | **Moderation and privacy review.** Tags and covers are new abuse surfaces: report a tag, report a cover, covers in the moderation queue, junior checks, cross-club access for cover images (SECURITY DEFINER path like 0038), `backend-design:security-discipline` pass. | 1 d | Reports route to the existing queue; a security review has no open findings |
| C8 | Stretch | Several reaction types; a photo carousel (several photos per post); link previews. | 3 d | Defer |

**Planned load:** P0 = 16 to 18 d (N0 adds 6 to 8 d to the 10 d of C1 to C5), P1 = 6 d, Stretch = 3 d. This does not fit in Weeks 1 to 3, which are already full.

**Where it goes**
- **N0 is pulled forward (decided Thu 3 Dec):** the navigation restructure is built Thu 3 and Fri 4 Dec by parallel agents, so Week 1 is not touched, and goes out on the published app as soon as it is verified. It ships behind a flag (rule C12) and turns on for everyone after a test build passes. Cut line: if not done by Fri evening, ship tabs, the global top bar and the club in the URL, and move find-clubs and the Compete merge to next week. N1 (filters) follows.
- **Default for the rest:** a Week 4+ track, starting Mon 28 Dec, after the Christmas buffer. Order: N0 first (the navigation everything sits in), then C1 and C2 (structure), C3 (cover), C4 then C5 (tags), then N1, C6 and C7.
- **Pull-forward:** if the Vision spike (2.4) returns PARTIAL or NO-GO, the days freed in Week 3 go to **C1 to C3**, ahead of 3.5 to 3.7, because they make the product visibly better to a new club.
- Never ship C4 without C5's blocking and opt-out rules. Decided: Social goes live for clubs **as soon as it is ready**, because it keeps people using the app; "ready" means C7's security and moderation pass, not a date.

**Structural rules for this track** (they follow Build standards C and D)
- *Reused / New* for every PR. Extend `Feed.tsx`, `PostCard.tsx`, `Composer.tsx`, `lib/social/*`, and the photo pipeline; do not build a second feed or a second photo store.
- Visibility is decided in one place (`postVisibleSql`). Tags and covers go through it, never around it.
- The global Community feed is a **platform surface**: Luvallplay tokens only. The club page is a **club space**: the club theme overrides a few tokens, with the contrast fallback from C7.
- A cover with text on it needs a legible scrim, not a colour guess. No new colours, no emoji, no stock or AI-generated people.
- Every string in English and Vietnamese in `packages/i18n/src/social.ts` (the types already enforce it). "Tag" in the UI; `mention` stays an internal name.
- Components to register as they are first built (rule of two): club header, cover image, club chip, audience chooser, mention picker, mention link.
- Module boundary: tag parsing and eligibility are one pure module with its own tests; screens never decide who can be tagged.

### Navigation (N0, N1): global shell, club pages inside

Decided direction: the top bar and the bottom tabs are **global and Luvallplay-branded**; a club's own features live inside that club's page. Research and options: `navigation-advice.md` in this folder; what exists today: `nav-inventory.md`.

| Bottom tab | Holds |
|-----------|-------|
| **Home** | Your next play day across clubs, what needs a reply, quick actions |
| **Community** | The global feed, with a club chip on each post (the C1 destination) |
| **Clubs** | Your clubs and find-clubs. With one club it opens straight onto that club's page |
| **Compete** | Arena and Leaderboard merged, with a scope switch: My club, City, Country, World |
| **Me** | Your stats (today's Player tab), memberships across clubs, settings |

- **Top bar:** always Luvallplay-branded, also inside a club page: the mark, search (clubs and people), a notifications bell. Messages move under the bell. The avatar goes (Me is a tab).
- **Club page:** the club's cover, logo and theme apply inside the page only (rule C7). Sections sit at the top of the page, not in the bottom bar: Posts, Play (calendar, sign-up, polls, lineups, round robin), Shop, About (membership, rules, contact), and Vision where the club has it. A module a club does not have simply does not appear.
- **The club is in the URL** (`/c/$club/...`). This removes today's rough edges: tabs that show if *any* club has the module, a club that changes silently when you switch tabs, and two stored club choices (`club`, `homeClub`).
- **Guidance used:** three to five bottom destinations of equal weight ([Android](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns)); the fewest tabs that work and no overflow ([Apple](https://developer.apple.com/design/human-interface-guidelines/tab-bars.md)). Apple's live page could not be opened here: check its wording.
- **Compete filters (N1):** one scope control (only the scopes with data), one Filters button opening a sheet (period, points source, age band, sport) with a count badge and a one-line summary, your row always pinned, a "Jump to me" button, provisional players listed apart with the reliability badge. Global boards are opt-in, no juniors (as `rating/boards.ts` already requires), and need the rating storage of item 2.1 first; until then the scope switch shows Wolf Points for your own club.
- **Risks:** one extra tap for single-club players (answer: the Clubs tab opens onto the club page, and Home shows the next play day); deep links and push links must keep working while routes change; store builds hold some modules back (marketplace, juniors), so tabs must hide cleanly.

**Exit test:** a member of two clubs opens Community, sees a global feed, taps a club chip, lands on that club's page with its cover, posts a club-only post, tags a clubmate, and the clubmate gets exactly one notification; a blocked user is not offered in the picker.

**Cut line:** if behind, drop C6, then C7's non-security parts. Do not cut the block, ban and junior rules in C4, or the admin-only rule in C3.

## Decisions needed (owner: you)

| By | Decision | Why it blocks |
|----|----------|---------------|
| Thu 3 Dec (today) | Which club runs the Week 1 pilot night, and on what date (Wed 9 or Thu 10 Dec evening)? | Week 1 exit test needs a real session |
| Fri 4 Dec | Confirm the glossary mapping (D0.8) and which Week 1–2 items extend existing features instead of being new | Prevents parallel structures |
| Mon 7 Dec | Who writes and reviews the Vietnamese strings? | Brand rules require English and Vietnamese for every string |
| Thu 3 Dec (today) | Do the people in the recordings consent to their footage being used for Vision testing? | Week 2 Vision spike needs real footage |
| Thu 10 Dec | Pricing display: free under N members plus a setup fee. Pick N and the fee. | Needed for the website copy in 3.4 and the onboarding kit |
| Thu 17 Dec | Vision spike result: GO / PARTIAL / NO-GO | Decides the shape of Week 3 |
| Thu 17 Dec | How Luvallplay's name and domain stay clearly distinct from "LuvALL" (a padel app at luvall.app) | Avoid search, trademark and app-store confusion before going public |
| Decided Thu 3 Dec | Who can be tagged: people who share at least one Social club | Sets the search scope for C4 |
| Decided Thu 3 Dec | Club covers: set only by a club admin through the admin portal | Sets C3 (no player upload, no review queue) |
| Decided Thu 3 Dec | Community is a bottom tab; the tabs are consolidated (Arena and Leaderboard become Compete) | Sets N0 and N1 |
| Decided Thu 3 Dec | The Social pilot gate lifts as soon as Social is ready | Gates every item in the Community track; "ready" = C7 passes |
| Before N0 starts | Does Vision sit inside the club page (recommended), or keep its own tab? | Decides the fifth tab and where video stats live |
| Before N0 starts | Allow the research hosts (Material 3, Nielsen Norman Group, help centres) so the navigation research can be logged with primary sources, or accept the current partly unsourced note | The research protocol needs primary sources |

---

## Deliberately not building (and why)

- **Membership payments and invoicing.** Hello Club and Spond already cover NZ and UK clubs, and Badminton NZ has planned its own national platform. A simple dues ledger (track, don't process) is a possible Week 4+ item. Payment processing adds compliance work and sits outside your differentiator.
- **Court booking.** Same reason. Integrate or link out later.
- **Fake social proof.** No "10k+ matches" counters or demo dashboards presented as live data. Use real numbers once you have them.
- **Inactivity decay and challenge bonuses in v1.** They can feel punitive in casual clubs and aren't needed to prove the loop.

## Risks

| Risk | Impact | Mitigation |
|------|--------|------------|
| Vision can't reliably read badminton scores from phone footage | Week 3 differentiator slips | Week 2 spike with go/no-go; PARTIAL path ships stats and highlights with manual score |
| Clubs on holiday break from late December | Week 3 exit test lacks live players | Use recorded footage from earlier sessions; confirm club schedules this week |
| Ratings feel unfair or opaque | Players distrust the app | Reliability badge, one-tap "why did it move" explanation, log all changes |
| Capacity lower than assumed | Scope overrun | Fill in the capacity table; cut Stretch, then P1, per each week's cut line |
| Name confusion with LuvALL | Search and brand dilution | Decision row above; check before launching the guides in 3.5 |
| Tags used for harassment, or an offensive cover image | Harm to members, store review problems | Block, ban and junior rules in C4, cover review in C3 and C7, per-category opt-out in C5 |
| Community track does not fit before Christmas | Slips to January | Default start Mon 28 Dec; pull C1 to C3 forward only if Vision frees days |

## Definition of done (every item)
- [ ] Works on a phone-sized screen (375 px) in light and dark themes
- [ ] Tested with at least one real club session or recording
- [ ] Research logged (if the item needed any) and skills used noted in the PR
- [ ] *Reused / New* stated; no parallel structure for something the app already has
- [ ] Tokens only, no literals; sport-neutral wording on shared surfaces
- [ ] Every string in English and Vietnamese
- [ ] New components registered in the design system
- [ ] Empty, loading and error states handled
- [ ] No unconfirmed Vision output is ever shown as a final result
- [ ] Privacy: members can leave a group and delete their data; analytics cookies are opt-in

## Weekly check-in template (copy each cutoff)

```
Week N cutoff: [date]
Shipped:
Cut / moved to Week 4+:
Exit test result (pass / fail, what broke):
Capacity used vs planned:
Decisions made:
Next week's top risk:
```
