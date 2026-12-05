# Chinese (Simplified) in the app (build plan phases Z1-Z6)

> **EVERY CHINESE STRING IN THIS DOCUMENT AND IN THE APP IS A FIRST DRAFT.**
> It was written by an AI assistant, not a fluent speaker. A fluent Mandarin speaker (ideally also a Chinese-speaking club member) must review all of it, and `docs/i18n/zh-glossary.md`, before Chinese is promoted to players (phase Z6). Until then the tone (你 not 您, friendly and short), the sport words and the choice of 等级分 for "rating" are guesses.

## December 2026 review (model review, not Z6)

`docs/i18n/zh-review-2026-12.md` is the memo. In short: one term per concept across the app, the admin and the website (竞技场, 候补名单, 天梯, 休闲 / 联谊赛, 段位, 球衣, 羽毛球; see the glossary's "Settled" table), checked by a new script, `pnpm --filter @luvallplay/i18n zh:glossary` (`--where`, `--length`, `--strict`); Simplified stays the shipped script (census evidence in the memo); 你 throughout; dates written like `Intl` zh-CN and NZ$ for hand-written amounts; the pairs ladder (`zh-ns-e.ts`) and the kudos list translated; the website's five form pages complete (35 of 39 pages); a gated draft of the delete-account page. Not changed: `ZH_COMPLETE`, `ZH_SITE_REQUIRED`, `ZH_LEGAL_APPROVED`. What each flip still needs: the memo, section 7. Everything is still a first draft for a fluent reviewer.

## Where this stands: phase Z1 (foundation) is done

Chinese, Simplified script (language code `zh`, `<html lang="zh-Hans">`, shown as **简体中文**) is a real language end to end in the plumbing: the picker, the account, the words, the dates, the fonts, the lazy loading, the tests. Only a small slice is translated. **It is partial on purpose**: any string without a Chinese version shows in English, one string at a time, so a screen can be half Chinese and half English and nothing is ever blank. Z2-Z4 translate the rest (see "What remains").

Chinese is going to be a **full** language (English, Vietnamese and Chinese all complete), unlike te reo Māori, which stays optional. During the rollout it is typed like te reo Māori:

| | English, Vietnamese | Chinese (now) | Te reo Māori |
|---|---|---|---|
| In `LANGS` (`packages/i18n/src/format.ts`) | yes | **no** (`ACCOUNT_LANGS` has it) | no |
| Dictionary type | `Messages<K>` (a missing key is a type error) | `PartialMessages<K>` | `PartialMessages<K>` |
| Missing key at runtime | n/a | reads English | reads English |
| Where | everywhere | the players' app only (for now) | the players' app only |
| Saved to the account | yes | **yes** | no (this device only) |

Keeping `zh` out of `LANGS`/`Lang` is what lets the admin (`apps/web`, `AdminLang`) and the website (`apps/site`, its own `LANGS` in `lib/types.ts`) keep treating it as unsupported and read English, with no edits to either: a hundred `Record<Lang, …>` dictionaries would otherwise all demand Chinese at once.

### The one switch: `ZH_COMPLETE`

`packages/i18n/src/format.ts` exports `ZH_COMPLETE = false`. When Z2-Z4 have translated every namespace (including the admin's and the website's), change that one line to `true`. `apps/app/tests/zh-chinese.test.ts` then stops skipping "every zh key exists in every namespace (required once ZH_COMPLETE)", and that test fails for any key still missing, exactly like the Vietnamese ones. (The type-level half of "required", `zh` in `LANGS` and `Messages` instead of `PartialMessages`, is in "What remains": it is the final step.) Until then the test prints the coverage table.

### The progress report

```
pnpm --filter @luvallplay/i18n zh:coverage          # table per namespace
pnpm --filter @luvallplay/i18n zh:coverage --json
```

(`packages/i18n/scripts/zh-coverage.ts`; the same numbers are printed by `apps/app/tests/zh-chinese.test.ts`.) At the end of Z1, zh keys / English keys:

| Namespace | zh | English |
|---|---|---|
| `app` | 173 | 786 (22.0%) |
| `signinPhone` | 4 | 17 (23.5%) |
| `admin` | 0 | 1741 |
| `profile` | 0 | 464 |
| `market` | 0 | 303 |
| `arena` | 0 | 247 |
| `site` | 0 | 241 |
| `onboarding` | 0 | 241 |
| `social` | 0 | 225 |
| `rotation` | 0 | 143 |
| `juniors` | 0 | 121 |
| `jersey` | 0 | 100 |
| `openMatches` | 0 | 90 |
| `matchResults` | 0 | 85 |
| `ratings` | 0 | 83 |
| `moderation` | 0 | 80 |
| `clubPage` | 0 | 76 |
| `clubJoin` | 0 | 69 |
| `lineup` | 0 | 61 |
| `playerProfile` | 0 | 51 |
| `membershipCash` | 0 | 43 |
| `compete` | 0 | 23 |
| `socialThreads` | 0 | 21 |
| `recap` | 0 | 17 |
| `socialSafety` | 0 | 16 |
| `socialTags` | 0 | 13 |
| `signinApple` | 0 | 7 |
| `moderationCommunity` | 0 | 4 |
| `juniorsEntry` | 0 | 2 |
| **Total** | **177** | **5370 (3.3%)** |

## How a person gets it

- Settings, "Language and appearance", has **简体中文** (written in its own language, like "Te reo Māori", in every language). It sits between Tiếng Việt and Te reo Māori.
- The choice is kept **on the device** (`lang` preference) **and saved to the account** (`account.language`, request `lang: "zh"`), so a Chinese speaker's choice follows them to another phone. The account's language is read back from a new field, `uiLang`, in the session and profile answers.
- Why a new field: apps already released only know `lang: "en" | "vi"` in answers, and the API contract test (`apps/web/tests/api-contract.test.ts`) rightly refuses a new value there. So `lang` (what the server writes in) still reads `en` for a Chinese account, and `uiLang` carries `zh`. Requests may send `zh` (accepting more is not a breaking change). `packages/api/contract.snapshot.json` was refreshed for it. **No database change:** `players.lang` is plain text with no check constraint (`packages/db/schema.ts`; no migration, no `docs/schema` change).
- It is **chosen or the account's, never guessed**: a device whose language is Chinese does not switch the app by itself (a half-Chinese app would surprise people, and Simplified vs Traditional is an open question).
- `<html lang>` is `zh-Hans`; the picker's own label is `lang="zh-Hans"`.
- **Dates** use the `zh-CN` locale through `Intl` wherever the app has a locale-aware helper (`localeOf` in `apps/app/src/lib/format.ts`; screens pass `useUiLang()`, which is `zh`). **Money** is the club's currency in the club's format (as for Vietnamese: `formatMoney` takes a currency, not a language), and the club's own names for things (`useLang()` is `en` for Chinese) are English until a club gives Chinese ones.
- **Server-sent notices and emails are English-only for Chinese** (docs/NOTIFICATIONS.md). `lang` in the session is `en`, and `apps/web/lib/player-db.ts` maps any stored value other than `vi` to English (`serverLang` in `@luvallplay/i18n`), so a Chinese account gets the English email or notice: never a crash, never Vietnamese. Z5 asks the owner whether to translate them.

## How fallback works

1. The app's words: `apps/app/src/lib/messages.ts` keeps one dictionary per language. Chinese is its own lazily imported chunk (`apps/app/src/lib/zh-words.ts`, which holds `packages/i18n/src/app-zh.ts` and a link to the stylesheet). `translator()` looks up `loaded[lang][key] ?? en[key] ?? key`, so a missing Chinese key reads as English, with its `{placeholders}` filled. Until the chunk has arrived everything reads in English and the screens draw again when it lands.
2. A screen's own namespace (Compete, ratings, open matches, rotating partners, phone sign-in): `apps/app/src/lib/ns-text.ts` and `ns-words.ts`. Chinese's words for these are `packages/i18n/src/zh-namespaces.ts` (exported from `app-zh.ts`: **one** lazy chunk carries all of Chinese). A missing key reads as English (`nsText`).
3. Anything that is still `en | vi` by type (the club's own names, the club's `nameVi` fields, the lazy screens that read `dict[lang]` directly and that Z2 has not converted to `useNs`) gets `en` for a Chinese reader through `useLang()`, never Vietnamese.

## Fonts and layout

System fonts only, **no new web font download**: `apps/app/src/styles/zh.css`, linked when Chinese's words arrive, never in the first screen's stylesheet (the stylesheet budget has no room, and being a linked file it passes the page's `style-src 'self'`).

- Stack: Luvallplay's own faces first (they draw the Latin letters and digits), then `"PingFang SC"`, `"Hiragino Sans GB"`, `"Noto Sans CJK SC"`, `"Microsoft YaHei"`, `sans-serif`, for `--font-text` and `--font-display`. A club's own face keeps drawing its text and falls back to these for Chinese characters.
- No italics (`font-style: normal !important`) and no letter-spacing (`letter-spacing: normal !important`, except on inputs and the code field): the display type is condensed italic uppercase with tracking, none of which Chinese has.
- Line breaks: `word-break: normal` (a line may break between any two characters), `line-break: strict` (punctuation may not start a line), `overflow-wrap: anywhere` on buttons, chips, pills and choices. Headings get `line-height: 1.35` (the display face's 1.1 crops CJK glyphs). `font-synthesis: none`: no faked bold.
- **Not yet checked at 375 px with real Chinese screens** (only the slice exists): Z2's layout check.

## Never in the first screen

The first screen's JavaScript budget (`apps/app/scripts/check-budget.mjs`, 162.5 KB) is unchanged. Chinese is reached only through `import("./zh-words.ts")` in `messages.ts` and `ns-text.ts`; `apps/app/tests/zh-chinese.test.ts` checks that, that the chunk has no nested `import()` or stylesheet import (either costs the first screen a preload entry), and that the stylesheet has no `@font-face`, `url(` or `@import`. Measured with `BUILD_ID=budget pnpm build` then `pnpm budget`: first-screen JS 162.0 KB (was 162.49), CSS 17.7 KB (unchanged), fonts 129.5 KB (unchanged); Chinese's words are one lazy chunk of about 2.7 KB gzipped plus a 1 KB stylesheet. The Chinese plumbing cost the first screen about 0.06 KB; merging three tiny first-screen modules into the existing `shell` chunk (`nav-flag`, `sport`, `top-dialog` in `SHELL_MODULES`, `apps/app/vite.config.ts`) saved about 0.5 KB of chunk overhead, so the first screen ended smaller. The budget limit itself was **not** changed.

## What is covered (Z1)

| Area | Namespace / keys |
|---|---|
| Common buttons and errors | `app`: `loading`, `retry`, `offline`, `error_generic`, `crash_title`, `cancel`, `close`, `saved`, `processing`, `refreshing`, `skip_to_content` |
| Sign-in and welcome (email code flow, welcome, "add your name") | `app`: `signin_*` (not the Terms/Privacy line), `welcome_*`, `needs_details*`, `name_step_*`, `handover_signing_in`, `noclub_*`; `signinPhone`: the method labels and the number field |
| Tab bar, top bar, screen titles | `app`: `nav_*` (not `nav_arena`, `nav_vision`, `nav_leaderboard`, `nav_profile`, `nav_label`), `club_play`, `club_shop`, `top_*`, `clubs_find`, `*_title` for Membership, Settings, Messages, Announcements, Player |
| Home and Me | `app`: `greet_*`, `me_*`, `home_*` basics, `msg_*` basics |
| Play: calendar and a play day | `app`: `cal_*`, `day_*`, `days_*`, `polls_yes/maybe/no/saved` |
| Points board and Player basics | `app`: `lb_*`, `pl_*` basics |
| Settings: language and appearance, account basics | `app`: `settings_look`, `settings_language`, `settings_theme*`, `settings_signed_in_as`, `settings_sign_out`, `about_privacy`, `about_support`, `acc_*` basics. The picker's own label "简体中文" is written in the component, not in a dictionary |
| Dates | zh-CN through `Intl` on Home's greeting, the Me tab, the club pages, the points and ratings screens, Player and its history, the shop, Social and the marketplace (everything that calls `localeOf`) |

## Website (Z4a)

Z4a is the **plumbing** of the public website (`apps/site`, its Sanity schema in `apps/site-studio`): Chinese is a third site language, partial on purpose, with English per string and SEO safety. A small slice is translated (the nav, footer, language switcher words, the home hero and the 404) as proof. The bulk of the content is Z4b. First drafts, like everything else here.

### What exists

- **`LANGS = ["en", "vi", "zh"]`** in `apps/site/lib/types.ts`. Every page is also under `/zh/...` (the `[lang]` segment), including the 404. `<html lang="zh-Hans">`, `hreflang="zh-Hans"`, `og:locale zh_CN`, dates in `zh-CN`. `htmlLang(lang)` gives the tag.
- **Optional `zh` next to `en` and `vi`:** `L = { en; vi; zh?: string }` and `LBlocks = { en; vi; zh?: PtBlock[] }`, so every existing document stays valid. **Read every `L` with `pick(l, lang)`** (`lib/types.ts`): Chinese returns `l.zh` when it has something and **English** otherwise, never Vietnamese. Never write `l[lang]` (it type-checks for `zh` and shows a blank).
- **Interface words** (`lib/messages.ts`): Chinese lives in **`lib/messages.zh.ts`**, a deep partial of the English shape (`PartialMessages`). `messages.zh` is that file laid over the English one, so a missing key, a missing item of a list and a missing function all read English. Lists must keep the English length (a list of another length is ignored).
- **Sanity** (`apps/site-studio/schema.ts`): every English/Vietnamese pair (`locale` objects and `localeBlocks`) has an optional **简体中文 (optional)** field. No validation, so an editor can add Chinese string by string. No migration is needed (Sanity documents are schemaless); the seed script passes `zh` through. `content/generated/seed.json` is **generated and git-ignored** (`pnpm --filter site gen`, which `dev`, `build`, `test` and `typecheck` run), so there is nothing to regenerate or commit.
- **The language switcher** (`Shell.tsx`): English, Tiếng Việt and 简体中文, each in its own name, the current one underlined. On a wide screen it sits at the right of the ticker bar (the nav has no room for three names); in the mobile menu and the footer it is a row of links.
- **Fonts:** system CJK stack only (PingFang SC, Hiragino Sans GB, Noto Sans CJK SC, Microsoft YaHei), a few lines at the end of `app/globals.css` (`html:lang(zh-Hans)`, the same rules as `apps/app/src/styles/zh.css`, plus smaller headings). No web font, no new weight. The social-preview image (`opengraph-image`) has no Chinese glyphs in its faces, so the Chinese card carries the English words.
- **Never chosen for a visitor:** `proxy.ts` detects only English and Vietnamese from `Accept-Language` and the `.vn` host, exactly as before; a `zh-CN` browser lands on `/en`. Chinese is reached by a link, the switcher, or the saved `lang=zh` cookie (the switcher's own choice, like Vietnamese).
- **The form database:** `site_submissions.locale` now allows `zh` (`scripts/schema.sql` widens the old check once, idempotently, on the next deploy). Confirmation emails for a `zh` submission are English (messages fall back).

### How to add Chinese to a content file (Z4b)

One obvious place per file:

| File | Add Chinese by |
|---|---|
| `content/site-content.ts`, `content/availability.ts` | the **third argument of `l(en, vi, zh)`** (`l("Find a club", "Tìm câu lạc bộ", "找俱乐部")`) |
| `content/faq.json` | a `"zh"` key next to `"en"` and `"vi"` in `q` and `a` |
| `content/help/<slug>.zh.md`, `content/legal/<slug>.zh.md` | a third markdown file next to the `.en.md` and `.vi.md`, **same front matter, same headings, lists and links** (the build reads it when it exists) |
| `lib/messages.zh.ts` | the key, in the same place as in `lib/messages.ts` |
| `lib/seo-guides.ts` | `GUIDES.zh` (the same shape as `en`; `guideText()` falls back to the whole English guide until then) |
| Sanity | the new 简体中文 fields |

Rules: glossary terms (`docs/i18n/zh-glossary.md`, add new ones under "Z4a additions"), 你 not 您, brand names untranslated, never 狼 (a test rejects it), full-width punctuation. Run `pnpm --filter site zh:coverage` to see what is left; `pnpm --filter site test` (Gate R, `tests/completeness.test.ts`) checks what you wrote.

### SEO safety: when a /zh page may be seen by search engines

**`zhComplete(content, path)`** (`lib/zh.ts`) is the one function. A page is complete when **every L/LBlocks it renders has a non-empty `zh`, and every interface message it reads has Chinese**, including the Shell that frames every page (the ticker and the nav/footer words). `pageSpec()` in the same file lists, per page, which documents and message sections it renders: **when a page starts rendering something new, add it there**, or the page could count as complete while still showing English. It is deliberately generous (a page needs a little more Chinese than strictly necessary rather than less). Three places read it, and nothing else decides:

1. **Page metadata** (`lib/meta.ts`, `robotsFor`): an incomplete `/zh` page is `noindex,follow`; a complete one is indexed like English and Vietnamese. If **search indexing is off** (Site settings, or not the production deployment) every page in every language is still `noindex,nofollow`, as before.
2. **hreflang** (`alternateLangs`): `en`, `vi` and `x-default` (= English) always; **`zh-Hans` only for a complete page**, on every language's version of that page. An incomplete page is never offered as an alternate. Its own canonical is itself.
3. **`sitemap.xml`** (`lib/sitemap.ts`): `/zh/...` URLs only for complete pages (and only those pages name `zh-Hans` in their alternates). **While no page is complete, Chinese is invisible to search engines but reachable by link.** The home page's JSON-LD `inLanguage` follows the same rule.

Tests: `tests/zh.test.ts` (the fallback, the three rules above with a synthetic complete page, the legal rule, the proxy).

**Legal pages** (terms, privacy, child-safety standards, delete-account): the English text controls. For `zh` they show the **English with a short banner in Chinese** (`legal.zhNotice`) whatever Chinese exists for them, and are never "complete", so they stay `noindex` and out of the sitemap. **To flip: set `ZH_LEGAL_APPROVED = true` in `apps/site/lib/zh-flags.ts`** once a lawyer or native reviewer has approved the Chinese. It is read in `lib/messages.ts` (`LEGAL_REVIEW_SECTIONS`: the `del` messages), `components/Pages.tsx` (`legalTextLang`) and `lib/zh.ts`. Also review before translating: the consent wording of the forms (`form.consentReply`, `form.consentUpdates`) is stored with each submission, and `confirmWordFor` in `lib/delete-account.ts` (the word typed to delete an account; English until the delete-account page is translated).

### Gate R for three languages

`tests/completeness.test.ts`: English and Vietnamese are required exactly as before. Where a `zh` exists it must be non-empty, different from the English (unless in `SAME_OK`), the same block structure (style, list type) and the same links, the same `{{placeholders}}`, and not contain 狼. The e2e gate (`tests/e2e/site.e2e.mjs`) crawls all three languages (links, anchors, twins, `<html lang>`, og:locale, noindex, one h1, axe, no sideways scroll), checks that `zh-Hans` hreflang appears only where the sitemap lists the Chinese page, that a Chinese browser is not redirected to Chinese, and the switcher.

### The coverage report and the one switch

```
pnpm --filter site zh:coverage            # per document type, per messages section, per page; which pages are complete
pnpm --filter site zh:coverage --json
pnpm --filter site zh:coverage --missing  # every missing string
```

**`ZH_SITE_REQUIRED`** (`apps/site/lib/zh-flags.ts`, one line, `false` today). Set it to `true` when everything is translated: `tests/completeness.test.ts` then fails for any missing Chinese string in any document or message. At the end of Z4a: 26 of 552 document strings and 48 of 355 interface strings have Chinese (the nav, footer, switcher, the 404, the home hero and the header ticker); 0 of 39 pages are complete.

### Not done in Z4a

Everything not listed above: the rest of the home page, `For clubs`, `Pricing` and the other pages, the FAQ, the 14 help articles, the three legal texts, the three SEO guides, `What you can do` and the club setup kit, Sanity content (the editors add it), SEO titles and descriptions, and the Open Graph card. The website's profile page (in `apps/web`) still offers English and Vietnamese only.

## What is NOT covered (falls back to English, or stays as is)

- **All of the rest of `app`** (613 keys): shop, payments and membership management, photos and Gallery, Social/Community, family and juniors, the arena and Wolf Vision, the marketplace, connected apps and the API, the long help and legal text, notification settings.
- **Every per-screen namespace except the phone method labels**: `compete`, `ratings`, `openMatches`, `rotation` (slots exist in `zh-namespaces.ts`, empty), and the other namespaces in the table above.
- **The Terms and Privacy line on sign-in, the community rules, account deletion and data export wording.** These need a person who can stand behind them: show the English as the controlling text until then (build plan, risks).
- **The admin** (`apps/web`, `AdminLang`, `admin.ts`, 1741 keys): Z3. It reads English for Chinese.
- **The public website** (`apps/site`): the plumbing exists since Z4a (see "Website (Z4a)"); most of its content is not yet translated (Z4b). Its own `LANGS` is `en | vi | zh`. The website's profile page language picker (`apps/web`) is not changed and still offers English and Vietnamese: **a Chinese account that saves that website form is reset to English**, because the form writes `en` or `vi`. Z3/Z4 should add Chinese there or leave the language out of that form.
- **The arena's own date formatting** (`screens/arena/Board.tsx` takes a plain `lang` prop), the `Turnstile` captcha widget's language, the family screens' three hand-rolled `Intl` calls (`vi-VN` or `en-NZ`): English until Z2 converts them.
- **Server-sent notices and emails**: English only, by design (Z5 decides).
- **Brand and club names**: never translated.

## Open questions for the owner

1. **Traditional script.** Decided (Dec 2026): Simplified only for now. The 2023 Census counts about 145,000 China-born residents against about 13,300 Hong Kong-born and 10,900 Taiwan-born, and about 107,000 Mandarin and 54,000 Cantonese speakers. A Traditional version would be a separate, partial `zh-Hant` language with its own regional wording (羽球, 訊息, 影片, 帳號, 登入…), never an automatic conversion; the memo (section 3) lists what it needs. Revisit if a club asks.
2. **等级分 or 评分 for "rating"**, **会员 vs 会籍**: see the glossary. Each is one line to change. **你 or 您**: 你 everywhere in the interface (Dec 2026, memo section 4).
3. **Whether a Chinese-language device should start in Chinese.** Today it does not (it must be chosen, or on the account); once Chinese is complete and the script question is settled, `pickLang` can follow the device like it does for Vietnamese.
4. **Z5, server text.** Keep emails and notices English for Chinese readers (today), or translate by the recipient's language (`serverLang` in `@luvallplay/i18n` is the one place that maps an account's language to the language the server writes in). Recommendation (memo, section 8): translate push notices first and emails later, both after Z6; admin and payment emails stay English for now.

## What remains

- **Z2, the players' app: DONE as a first draft (Dec 2026).** All 786 `app` keys (except the sign-in Terms/Privacy lines, left English until reviewed) and every per-screen namespace but `admin` and `site` are translated (`app-zh.ts`, `zh-ns-b.ts`, `zh-ns-c.ts`, `zh-ns-d.ts`, gathered in `zh-namespaces.ts`). Still open from Z2: the 375 px layout check on a device; `sportName()` and the Arena's rank names/dates still read English (their helpers are en/vi only); `profile`, `onboarding`, `jersey`, `moderation*` are translated but are read by the admin/website, so they show only after Z3/Z4; legal, consent, payment and refund keys (listed in the header of `zh-ns-d.ts`) need a native or lawyer review. Original brief: translate the other 613 `app` keys and the per-screen namespaces. For each namespace add a `PartialMessages` to `zh-namespaces.ts` (keep the slot name equal to the exported name: the coverage script finds it) and make sure its screen reads it through `useNs`. Convert the screens that still read `dict[lang]` with `lang: "en" | "vi"` directly to `useNs`, so a Chinese reader sees Chinese there instead of English. Pass `useUiLang()` to the arena's and the family screens' date helpers. Layout check at 375 px (no clipping, no bad line breaks in buttons and chips). Add every new term to the glossary.
- **Z3, the admin:** `admin.ts` (1741 keys) in Chinese, then add `zh` to `AdminLang` and to the website profile page's language picker.
- **Z4a, the website's plumbing: DONE as a first draft (Dec 2026)**: `/zh` routes, hreflang `zh-Hans` and the sitemap only for complete pages, Sanity Chinese fields, Gate R for three languages, the coverage report, the legal banner, and the nav/footer/home hero/404 in Chinese. See "Website (Z4a)".
- **Z4b, the website's content:** the rest of the home page, the pages, FAQ, 14 help articles, SEO titles and descriptions, the three guides, `What you can do`, the club setup kit; then the legal text after review (`ZH_LEGAL_APPROVED`); then `ZH_SITE_REQUIRED = true`. Follow "How to add Chinese to a content file".
- **The final step (after Z4):** set `ZH_COMPLETE = true`; add `"zh"` to `LANGS` and make `Lang` include it (this is the step that makes every `Record<Lang, …>` dictionary require Chinese); change `PartialMessages` to `Messages` for the Chinese dictionaries; fold `accountLangSchema` into `langSchema` only with an API version bump (old apps would otherwise meet `zh` in `lang`); make `serverLang` return `zh` only once emails and notices are translated (Z5).
- **Pairs ladder and kudos list (Dec 2026): DONE as a first draft** (`zh-ns-e.ts`, the kudos keys in `zh-ns-c.ts`). The admin's ladder page still reads English/Vietnamese words: it calls `lt(lang, …)` with the admin's `lang`; give it the account's text language (`adminTextLang()`) to show the `a_*` Chinese.
- **Still missing for `ZH_COMPLETE`** (Dec 2026): the club website namespace `site` (241 keys), `arena.wv_live` (needs a `{visionName}` placeholder in English first), and the sign-in agreement line (`signin_terms*`, legal). The website needs only the three legal `.zh.md` files before `ZH_SITE_REQUIRED` can flip.
- **Z6, review:** a fluent Mandarin speaker signs off the glossary and the review table below.

## How to review (for the speaker)

1. Read the glossary first (`docs/i18n/zh-glossary.md`), then the table below. The English is the source; the Chinese is what the app shows.
2. Write **OK** in the last column, or the wording you would use and why.
3. Keep anything in curly brackets exactly as it is (`{name}`, `{n}`, `{date}`, `{email}`, `{price}`). You may move it within the sentence.
4. Tell us about tone (你 or 您), sport and club words a Chinese club would actually say, and Simplified vs Traditional.
5. Send the table back or reply on the pull request with the row numbers. Corrections go straight into `app-zh.ts` and `zh-namespaces.ts`; the tests keep the placeholders honest.

## Where the files are

- `packages/i18n/src/app-zh.ts`: the app's Chinese (partial), and re-exports `zhNs`.
- `packages/i18n/src/zh-namespaces.ts`: the per-screen namespaces (only the phone sign-in labels so far).
- `packages/i18n/src/format.ts`: `ACCOUNT_LANGS`, `AccountLang`, `serverLang`, `ZH_COMPLETE`.
- `packages/i18n/scripts/zh-coverage.ts`: the coverage report.
- `packages/api/src/schemas/common.ts`, `account.ts`, `auth.ts`: `accountLangSchema`, `uiLang`.
- `apps/web/lib/player-db.ts` (`accountLang`), `apps/web/app/api/v1/app/auth/session/route.ts`, `account/profile/route.ts`.
- `apps/app/src/lib/messages.ts`, `ns-text.ts`, `ns-words.ts`, `zh-words.ts`, `store.ts`, `format.ts`, `hooks.tsx`, `Frame.tsx`, `screens/Settings.tsx`, `styles/zh.css`.
- Tests: `apps/app/tests/zh-chinese.test.ts` (placeholders, no empty strings, fallbacks, the picker, the lazy chunk, the stylesheet), `apps/web/tests/zh-account.test.ts` (the account language, English server text), `apps/app/tests/te-reo-maori.test.ts` (unchanged except that it uses the shared loader's renamed `loadNs` and `nsReady`).

## Review table

All keys below are in the app today. Strings are first drafts.

### `app` (173 of 786 keys)

| # | Key | English | Chinese (first draft) | OK / suggestion |
|---|---|---|---|---|
| 1 | `loading` | Loading… | 加载中… | |
| 2 | `retry` | Try again | 重试 | |
| 3 | `offline` | You're offline. Check your connection and try again. | 你已离线。请检查网络连接后重试。 | |
| 4 | `error_generic` | Something went wrong. Please try again. | 出了点问题，请重试。 | |
| 5 | `crash_title` | Something went wrong | 出了点问题 | |
| 6 | `cancel` | Cancel | 取消 | |
| 7 | `close` | Close | 关闭 | |
| 8 | `saved` | Saved | 已保存 | |
| 9 | `processing` | Processing… | 处理中… | |
| 10 | `refreshing` | Refreshing… | 刷新中… | |
| 11 | `skip_to_content` | Skip to content | 跳到正文 | |
| 12 | `signin_title` | Sign in | 登录 | |
| 13 | `signin_lead` | Enter your email and we'll send you a 6-digit code. | 输入你的邮箱，我们会发送一个 6 位验证码给你。 | |
| 14 | `signin_email` | Email | 邮箱 | |
| 15 | `signin_send` | Send my code | 发送验证码 | |
| 16 | `signin_sending` | Sending… | 发送中… | |
| 17 | `handover_signing_in` | Signing you in… | 正在登录… | |
| 18 | `signin_code_title` | Check your email | 请查收邮件 | |
| 19 | `signin_code_lead` | We sent a 6-digit code to {email}. | 我们已向 {email} 发送了 6 位验证码。 | |
| 20 | `signin_code` | 6-digit code | 6 位验证码 | |
| 21 | `signin_verify` | Sign in | 登录 | |
| 22 | `signin_verifying` | Signing in… | 登录中… | |
| 23 | `signin_change_email` | Use a different email | 换一个邮箱 | |
| 24 | `signin_resend` | Send a new code | 重新发送验证码 | |
| 25 | `signin_resend_wait` | Send a new code ({s}s) | 重新发送验证码（{s} 秒） | |
| 26 | `signin_resent` | A new code is on its way to {email}. The earlier one no longer works. | 新的验证码已发送至 {email}，之前的验证码已失效。 | |
| 27 | `signin_err_invalid_email` | That doesn't look like an email address. | 这不是有效的邮箱地址。 | |
| 28 | `signin_err_too_many` | Too many tries. Please wait a few minutes. | 尝试次数过多，请几分钟后再试。 | |
| 29 | `signin_err_code` | That code isn't right, or it has expired. | 验证码不正确或已过期。 | |
| 30 | `signin_err_send` | We couldn't send the email. Please try again. | 邮件发送失败，请重试。 | |
| 31 | `welcome_title` | Welcome, {name}! | 欢迎你，{name}！ | |
| 32 | `welcome_title_anon` | Welcome! | 欢迎！ | |
| 33 | `welcome_dismiss` | Done | 完成 | |
| 34 | `needs_details` | Add your name so your club knows who you are. | 请填写你的姓名，让俱乐部知道你是谁。 | |
| 35 | `needs_details_link` | Add my name | 填写我的姓名 | |
| 36 | `name_step_title` | What's your name? | 你叫什么名字？ | |
| 37 | `name_step_lead` | So your club knows who you are. You can change it later in Settings. | 让俱乐部知道你是谁。之后可以在“设置”中修改。 | |
| 38 | `name_step_save` | Continue | 继续 | |
| 39 | `noclub_title` | You're not in a club yet | 你还没有加入俱乐部 | |
| 40 | `noclub_find` | Find a club near you | 查找附近的俱乐部 | |
| 41 | `nav_home` | Home | 首页 | |
| 42 | `nav_me` | Me | 我的 | |
| 43 | `nav_clubs` | Clubs | 俱乐部 | |
| 44 | `nav_compete` | Challenges | 挑战 | |
| 45 | `nav_player` | Player | 球员 | |
| 46 | `nav_settings` | Settings | 设置 | |
| 47 | `nav_family` | Family | 家庭 | |
| 48 | `nav_community` | Community | 社区 | |
| 49 | `nav_market` | Marketplace | 市场 | |
| 50 | `nav_back` | Back | 返回 | |
| 51 | `nav_back_to` | Back to {page} | 返回{page} | |
| 52 | `club_play` | Play | 打球 | |
| 53 | `club_shop` | Shop | 商店 | |
| 54 | `top_search` | Search | 搜索 | |
| 55 | `top_notifications` | Notifications | 通知 | |
| 56 | `clubs_find` | Find a club | 查找俱乐部 | |
| 57 | `me_membership` | Membership | 会员 | |
| 58 | `mem_title` | Membership | 会员 | |
| 59 | `profile_memberships` | Memberships | 会员 | |
| 60 | `profile_settings` | Settings | 设置 | |
| 61 | `settings_title` | Settings | 设置 | |
| 62 | `msg_title` | Messages | 消息 | |
| 63 | `ann_title` | Announcements | 公告 | |
| 64 | `pl_title` | Player | 球员 | |
| 65 | `greet_morning` | Good morning, {name} | 早上好，{name} | |
| 66 | `greet_afternoon` | Good afternoon, {name} | 下午好，{name} | |
| 67 | `greet_evening` | Good evening, {name} | 晚上好，{name} | |
| 68 | `greet_morning_anon` | Good morning | 早上好 | |
| 69 | `greet_afternoon_anon` | Good afternoon | 下午好 | |
| 70 | `greet_evening_anon` | Good evening | 晚上好 | |
| 71 | `me_hello` | Hi {name} | 你好，{name} | |
| 72 | `me_club` | Your club | 你的俱乐部 | |
| 73 | `home_your_club` | Your club | 你的俱乐部 | |
| 74 | `home_your_clubs` | Your clubs | 你的俱乐部 | |
| 75 | `home_all_clubs` | All clubs | 全部俱乐部 | |
| 76 | `home_filter` | Show | 显示 | |
| 77 | `home_see_all` | Show all | 显示全部 | |
| 78 | `home_cal_show_all` | Show all ({n}) | 显示全部（{n}） | |
| 79 | `home_cal_show_less` | Show less | 收起 | |
| 80 | `home_pill_clubs` | {n} clubs | {n} 个俱乐部 | |
| 81 | `home_pill_clubs_one` | 1 club | 1 个俱乐部 | |
| 82 | `home_join` | Join | 加入 | |
| 83 | `home_when_today` | Today | 今天 | |
| 84 | `home_when_tomorrow` | Tomorrow | 明天 | |
| 85 | `home_when_days` | In {n} days | {n} 天后 | |
| 86 | `me_next_up` | Next up | 下一场 | |
| 87 | `me_next_none` | Nothing booked yet. Pick a play day in the calendar below. | 还没有预订。请在下方的日历中选择打球日。 | |
| 88 | `me_manage` | Manage membership | 管理会员 | |
| 89 | `me_join` | Choose your plan | 选择你的方案 | |
| 90 | `mem_choose_plan` | Choose your plan | 选择你的方案 | |
| 91 | `msg_new` | New message | 新消息 | |
| 92 | `msg_send` | Send | 发送 | |
| 93 | `msg_sending` | Sending… | 发送中… | |
| 94 | `msg_empty` | No messages yet. | 还没有消息。 | |
| 95 | `compete_view` | Show | 显示 | |
| 96 | `compete_choose_club` | Choose a club | 选择俱乐部 | |
| 97 | `cal_title` | Play calendar | 打球日历 | |
| 98 | `cal_sub` | Upcoming play days. Book a casual spot, or let us know if you can't make your day. | 即将到来的打球日。预订一个临时名额，或告诉我们你来不了。 | |
| 99 | `cal_booked` | Booked | 已预订 | |
| 100 | `cal_book` | Book · {price} | 预订 · {price} | |
| 101 | `cal_full` | Full | 已满 | |
| 102 | `cal_closed` | Closed | 已关闭 | |
| 103 | `cal_not_open` | Opens later | 稍后开放 | |
| 104 | `cal_spots` | {n} spots left | 还剩 {n} 个名额 | |
| 105 | `cal_spots_one` | 1 spot left | 还剩 1 个名额 | |
| 106 | `cal_none` | No play days on the calendar yet. | 日历上还没有打球日。 | |
| 107 | `cal_cant_make_it` | Can't make it | 来不了 | |
| 108 | `cal_undo_absence` | I can come after all | 我又能来了 | |
| 109 | `cal_absent` | You said you can't come | 你说你来不了 | |
| 110 | `cal_absence_saved` | Thanks for letting us know: your spot is free for someone else that day. | 谢谢你告知：那天你的名额会留给其他人。 | |
| 111 | `cal_view_week` | Week | 周 | |
| 112 | `cal_view_list` | List | 列表 | |
| 113 | `cal_prev_week` | Previous week | 上一周 | |
| 114 | `cal_next_week` | Next week | 下一周 | |
| 115 | `cal_day_none` | No play on this day. | 这天没有打球。 | |
| 116 | `cal_legend_going` | You're going | 你会去 | |
| 117 | `cal_legend_open` | Play day | 打球日 | |
| 118 | `cal_book_title` | Book a casual session | 预订临时场次 | |
| 119 | `cal_booked_done` | You're booked for {date}. See you on court! | 你已预订 {date}。球场见！ | |
| 120 | `cal_my_bookings` | Your bookings | 你的预订 | |
| 121 | `next_calendar` | Add to calendar | 添加到日历 | |
| 122 | `day_title` | Play day | 打球日 | |
| 123 | `day_where` | Where | 地点 | |
| 124 | `day_you` | You | 你 | |
| 125 | `day_spots` | Spots left | 剩余名额 | |
| 126 | `mem_day` | Day | 日期 | |
| 127 | `days_monday` | Mondays | 每周一 | |
| 128 | `days_tuesday` | Tuesdays | 每周二 | |
| 129 | `days_wednesday` | Wednesdays | 每周三 | |
| 130 | `days_thursday` | Thursdays | 每周四 | |
| 131 | `days_friday` | Fridays | 每周五 | |
| 132 | `days_saturday` | Saturdays | 每周六 | |
| 133 | `days_sunday` | Sundays | 每周日 | |
| 134 | `polls_yes` | Yes | 是 | |
| 135 | `polls_maybe` | Maybe | 也许 | |
| 136 | `polls_no` | No | 否 | |
| 137 | `polls_saved` | Saved | 已保存 | |
| 138 | `lb_all` | All points | 全部积分 | |
| 139 | `lb_period` | Period | 时段 | |
| 140 | `lb_attendance` | Play days | 打球日 | |
| 141 | `lb_month` | Month | 本月 | |
| 142 | `lb_quarter` | Quarter | 本季度 | |
| 143 | `lb_lifetime` | All time | 历史总计 | |
| 144 | `lb_days` | {n} days | {n} 天 | |
| 145 | `lb_day` | 1 day | 1 天 | |
| 146 | `lb_ch` | Challenges | 挑战 | |
| 147 | `lb_empty` | No results for this period yet. | 这个时段还没有结果。 | |
| 148 | `lb_you` | You | 你 | |
| 149 | `pl_play_days` | Play days | 打球日 | |
| 150 | `pl_this_month` | This month | 本月 | |
| 151 | `pl_this_quarter` | This quarter | 本季度 | |
| 152 | `pl_this_year` | This year | 今年 | |
| 153 | `pl_lifetime` | All time | 历史总计 | |
| 154 | `pl_history_title` | History | 历史记录 | |
| 155 | `settings_look` | Language and appearance | 语言与外观 | |
| 156 | `settings_language` | Language | 语言 | |
| 157 | `settings_theme` | Appearance | 外观 | |
| 158 | `settings_theme_system` | Auto | 自动 | |
| 159 | `settings_theme_light` | Light | 浅色 | |
| 160 | `settings_theme_dark` | Dark | 深色 | |
| 161 | `settings_signed_in_as` | Signed in as {email} | 当前登录账号：{email} | |
| 162 | `settings_sign_out` | Sign out | 退出登录 | |
| 163 | `about_privacy` | Privacy policy | 隐私政策 | |
| 164 | `about_support` | Support | 支持 | |
| 165 | `acc_details` | Your details | 你的资料 | |
| 166 | `acc_first_name` | First name | 名 | |
| 167 | `acc_last_name` | Last name | 姓 | |
| 168 | `acc_display_name` | Display name | 显示名称 | |
| 169 | `acc_email` | Email | 邮箱 | |
| 170 | `acc_save` | Save | 保存 | |
| 171 | `acc_saving` | Saving… | 保存中… | |
| 172 | `acc_saved` | Saved | 已保存 | |
| 173 | `acc_privacy` | Privacy | 隐私 | |

### `signinPhone` (4 of 17 keys)

| # | Key | English | Chinese (first draft) | OK / suggestion |
|---|---|---|---|---|
| 1 | `signin_method_label` | Sign in with | 登录方式 | |
| 2 | `signin_method_email` | Email | 邮箱 | |
| 3 | `signin_method_phone` | Phone | 手机 | |
| 4 | `signin_phone` | Mobile number | 手机号码 | |
