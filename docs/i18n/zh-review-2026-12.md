# Chinese (Simplified) review memo, December 2026

**Who reviewed:** an AI assistant (Claude), acting as a careful bilingual reviewer because no fluent reviewer was available. **What that means:** this pass can certify consistency (one word per concept, the same word in the app, the admin and the website), mechanical correctness (placeholders, punctuation, script, dates, currency) and meaning against the English by back-translation. It **cannot** certify that the Chinese reads as a native New Zealand club member would write it, that the sport words are the ones Chinese-speaking players in NZ actually use, or that any legal text is legally right. **Everything stays a first draft until a fluent reviewer (phase Z6) and, for legal text, a lawyer have signed it off.** `ZH_LEGAL_APPROVED`, `ZH_SITE_REQUIRED` and `ZH_COMPLETE` were not changed.

## 1. What was checked, and how

| Check | How | Result |
|---|---|---|
| Glossary consistency | New script `pnpm --filter @luvallplay/i18n zh:glossary` (`packages/i18n/scripts/zh-glossary-audit.ts`): for each concept, every Chinese wording used in the 29 files that hold Chinese (app, admin, website messages, content, FAQ, help, guides), with counts per file; `--where` gives file and line | 9 concepts had competing wordings (below); all fixed; the script now reports 0 off-glossary hits |
| Style | The same script lints half-width punctuation next to Chinese, spaces between Chinese characters, spaces before full-width punctuation, dates not written like `Intl` zh-CN, bare `$` amounts | 25 dates and 9 amounts fixed; punctuation was already clean |
| Register 你 / 您 | Count | 1,147 你, 0 您 (kept 你, see 4) |
| Script (Simplified only) | The existing app test (no Traditional-only letters) plus the 羽球 check | 1 Taiwan/HK word (羽球) fixed |
| Truncation at 375 px | `zh:glossary --length`: short labels (English up to 24 letters) whose Chinese is over 20% wider and at least 8 Chinese characters wide (one Chinese character counted as two Latin letters). A static stand-in, not a rendered check | 29 flagged; the 6 that sit in tight places (counters, a chart legend, a chip, a size label, a moderation filter) shortened; the rest are admin (desktop) or two-line-safe sentences |
| Machine-style phrasing | Read the app's main words (`app-zh.ts`) end to end and the website's interface words, and grepped all files for typical translationese (进行, 被允许, 该, 对于, 一个…一个) | Few problems; the poll answers were stiff and inconsistent (是/也许/否 on the buttons, 可以/待定/不行 in the counts): now 可以 / 待定 / 不行 everywhere |
| Menu paths named in text | Every "A → B" path in Chinese compared with the Chinese menu labels | 4 wrong paths fixed (see 6) |
| Legal and legal-adjacent | Back-translation of every key flagged LEGAL (see 6) | 4 fixes; delete-account page drafted (gated) |
| Coverage | `zh:coverage` (both) | i18n namespaces 93.0% → 95.6% (pairs ladder and kudos list added); website 35 of 39 pages complete; the gaps left are listed in 7 |

## 2. Decisions: one term per concept

Web research (Stats NZ, Chinese sports and community sources) gave little direct evidence for club-level vocabulary; these decisions rest on general Mandarin usage, on what the app already used most, and on what a NZ Chinese club member would search for. Each is one line in the glossary for the reviewer to overturn.

| Concept | Before (competing wordings, count) | Decision | Why |
|---|---|---|---|
| Arena | 竞技场 24, Latin "Arena" 15, 擂台 4 | **竞技场** (first mention in the help article: 竞技场（Arena）) | It is the tab's name in the app (`nav_arena`), the word Chinese apps and games use for "Arena", and it reads as "the competitive area". 擂台 ("challenge stage") is vivid but was used only in the admin, and the admin's "个人资料 → 擂台" pointed at a tab that is called 竞技场: a real bug. Keeping English in the middle of Chinese sentences read as a leak. |
| Waitlist | 等位名单 69, 候补名单 13 | **候补名单** (move up = 递补) | 等位 is the restaurant word ("waiting for a table"). 候补 is the standard word for a waiting list (tickets, sign-ups, elections, sports draws such as Hong Kong LCSD's 候补中签), and it pairs with 递补, already used for "moved up". |
| Ladder | 阶梯榜 22, 天梯 1 (the pairs ladder's admin label 双人天梯) | **天梯** (the pairs ladder 双人天梯, ladder points 天梯积分) | 天梯 is the everyday Chinese word for a challenge ladder ranking (games and amateur sport), short enough for a tab, and already the new pairs ladder's label. 阶梯榜 is a coinage nobody searches for. The rank list ("The ladder" of rank tiers) is 段位一览, so 天梯 always means the challenge ladder. |
| Social play / session | 联谊场 / 联谊打球 13, 社交俱乐部 2, 休闲场 (rotation) 4 | **休闲** (休闲场, 休闲打球, 休闲俱乐部) | "Social" here means relaxed, non-competitive club play; 休闲 says that, and the rotating-partners screens already used it. 联谊 suggests a mixer between two organisations. |
| Social tournament (a one-off event) | 社交赛 6 | **联谊赛** (and 联谊活动 for a social event) | 联谊赛 is what Chinese community associations in NZ and Australia call a friendly tournament (羽毛球联谊赛), so it is also the search phrase; 社交赛 is not a Chinese idiom. |
| Tier | 段位 18, 等级 2 | **段位** | 等级 collides with 等级分 (rating). |
| Jersey | 球衣 23, 队服 2 | **球衣** | 队服 is a team's whole kit. |
| Badminton | 羽毛球 51, 羽球 1 | **羽毛球** | 羽球 is Taiwan/Hong Kong usage. |
| Rating | 等级分 42 | kept | Unchanged decision (Elo-type, as in chess and Go). |
| Kudos | 点赞 / 个赞 | kept; the new kudos list says "{a} 和另外 {n} 人" | |
| King of the Court | English name + 王者场 | kept | Format name, like Mexicano / Americano (both kept, 0 translations found). |
| Club / group | 俱乐部 (861) | kept; 社团 only for an incorporated society | |
| Singles, doubles, mixed, serve, racket, court | 单打, 双打, 混双, 发球, 球拍, 球场 | kept; 场地 allowed for hire, fees and venues (场地费) | No competing wordings found. |
| Poll answers | 是 / 也许 / 否 vs 可以 / 待定 / 不行 | **可以 / 待定 / 不行** | Answers to "which times work for you". |

Rank names (Plastic Shuttle … Diamond Racket) stay English: they come from `packages/core` (en/vi only). Translating them is one decision for the reviewer and a small code change in core.

## 3. Simplified or Traditional

**Decision: ship Simplified (`zh-Hans`) only, as built.** Evidence (2023 Census, via Stats NZ and Figure.NZ): Mandarin speakers about 107,000 and Cantonese about 54,000; by birthplace, China about 145,000, Hong Kong about 13,300, Taiwan about 10,900 (2018: 133,000 / 11,000 / 10,400). Most Mandarin speakers in NZ are recent migrants from mainland China, who read Simplified; Malaysian and Singaporean Chinese also learned Simplified. Traditional readers (Hong Kong, Taiwan, older Cantonese-speaking families) are real but about one in six or seven of the Chinese-born; many of them read Simplified, while the reverse is less true. Cantonese speakers mostly *read* standard written Chinese, so speaking Cantonese does not by itself mean Traditional. Limits: the census counts languages spoken and birthplaces, not scripts read, and one Christchurch badminton group that turned up in the search posts its notices in Traditional, so a single club can be the exception.

**What a Traditional follow-up (`zh-Hant`) would need**, if a club asks:
- A separate, also partial, language: code `zh-Hant`, `<html lang="zh-Hant">`, `hreflang="zh-Hant"` (only for complete pages, like `zh-Hans`), dates in `zh-TW` (or `zh-HK`), `og:locale zh_TW`, fonts `"PingFang TC"`, `"Noto Sans CJK TC"`, `"Microsoft JhengHei"`, its own coverage numbers, glossary column and reviewer.
- **Regional wording, not only script conversion.** Character conversion (OpenCC and similar) is a useful *starting draft* but must not ship automatically: the words differ (羽毛球 → 羽球 in Taiwan/HK, 信息 → 訊息, 视频 → 影片, 账号 → 帳號, 邮箱 → 電子郵件/信箱, 登录 → 登入, 应用 → 應用程式/App, 新西兰 → 紐西蘭 in Taiwan, 设置 → 設定), and Hong Kong and Taiwan differ from each other. Plan for a Taiwan-or-Hong-Kong reviewer per variant, or choose one (Taiwan usage is the safer single choice for NZ).
- No automatic switching from the device language until it is complete (the rule Chinese already follows).
- Cost: roughly the Z2-Z4 effort again for review, less for drafting (conversion plus a regional pass). Not recommended until a club asks.

## 4. Register: 你, not 您

Kept **你** everywhere, including the in-app consent, payment and account-deletion lines. Reasons: the product's voice is a friendly club (English "you", Vietnamese "bạn"); mainland consumer apps (WeChat, Keep, Xiaohongshu) use 你 in their interface; mixing 你 and 您 on one screen reads worse than either; it was already 1,147 to 0. **One exception to consider later:** mainland legal documents (privacy policies, terms) are conventionally written with 您. When the legal pages are translated, the translator may use 您 in those documents only; that is a separate document, not a screen, so it does not break the UI's register.

## 5. Formats

- Dates: always through `Intl` with `zh-CN` (`2027年3月31日`, no spaces). Dates written by hand in strings (copied from English facts such as a closing date) now follow the same form: 25 fixed. A count keeps the space (`6 位验证码`, `{n} 天`).
- Money: the club's currency through `formatMoney`. Amounts written by hand in Chinese now say **NZ$** (`NZ$15`), because a bare `$` reads as US dollars to a reader from China: 9 fixed in the jersey and Vision lines.
- Punctuation: full-width （，。：；！？）and “ ”; no space between Chinese and full-width punctuation; a space between Chinese and Latin words or digits. Clean.

## 6. Legal and legal-adjacent text

**What exists:** there is **no Chinese draft of the website's legal pages** (terms, privacy, child-safety standards): `content/legal/*.zh.md` do not exist, so the review the brief asked for could not be done on them. Those pages show English under the Chinese banner (`legal.zhNotice`, checked: "本页暂以英文显示，以英文版本为准。中文版本经审核后会补上。" says what the English says). **I did not draft them**: about 5,900 English words of controlling legal text should be translated by a professional legal translator and approved by a NZ lawyer (and the Vietnam clauses by someone who knows that law); a model draft would only add a text that looks finished and isn't.

**Back-translation check done on** every in-app key flagged LEGAL: account deletion (`acc_delete_*`), the email lock, leaderboard hiding and privacy (`lb_hidden_*`, `pl_hidden_note`, `acc_leaderboard_hint`), photo consent (`ph_consent`), connected-app scopes and the one-time key, the cancellation flow (`leave_*`), cash membership (`membershipCash`), shop refunds, juniors consent (`family_confirm`, `consent_*`) and the admin's "not legal advice" notes, plus the website's form consent lines and the legal banner. Meaning matched the English in all but these, now fixed:
1. `acc_delete_last_owner` (app and profile): named a menu path that does not exist in the Chinese admin (管理 → 成员 → 管理员); now 管理后台 → 人员 → 管理员.
2. `check_welcome` (onboarding): 成员 → 球员 → 人员 → 球员, the admin's real labels.
3. `play_rr_rounds_default` (admin): 管理 → 设置 → 管理后台 → 定价与设置.
4. `jr_not_legal_forms`: a doubled 请 ("请在…之前，请…"); `jr_not_legal_setup`: rewritten for clarity, with the Act's English name kept (Children's Act 2014) so it can be looked up; a Chinese title for the Act is not official.

**New, gated:** the delete-account page's messages (`del`, 48 strings) have a first draft in `apps/site/lib/messages.zh.ts`, using the app's own Chinese labels for the in-app steps. It is **not shown** while `ZH_LEGAL_APPROVED` is false. The confirm word stays `DELETE` (`confirmWordFor`); decide whether Chinese readers type `DELETE` or `删除` when flipping (the `confirmWordMatches` normalisation handles either).

**The form consent lines** (`form.consentUpdates`, `form.consentReply`) are now Chinese on the five form pages, because they were the only missing strings there. They are stored with each submission in the language shown (`lib/forms.ts`), as for Vietnamese. "I can ask to be removed" is rendered "我可以随时要求删除我的资料" (as the Vietnamese "xoá thông tin"), not "removed from the list": **a native reviewer should confirm this reading matches the privacy policy.**

**The sign-in "By continuing you agree to the Terms and the Privacy policy" line** (`signin_terms*`, 3 keys) stays English on purpose until the legal pages are translated (a Chinese link label to an English page is fine, but the agreement sentence should change with the documents).

**Residual legal risks:** (a) the in-app consent and deletion lines are faithful by back-translation but not lawyer-reviewed; (b) "法律规定" / "有义务保存" for payment records is a plain-language paraphrase of "as the law requires"; (c) photo consent ("照片中的人也同意") is as strong as the English, no stronger; (d) the Children's Act note is a pointer, not a translation of the law.

## 7. The flips: what each needs, and whether everything but the legal approval is met

**`ZH_SITE_REQUIRED` (website):** 35 of 39 pages are complete in Chinese. The 4 left are the legal pages: terms, privacy, child safety (9 document strings: the three `legal/*.zh.md` files do not exist) and delete-account (drafted, gated). **All non-legal website conditions are now met.** Flipping it before the legal files exist would fail `tests/completeness.test.ts` for those 9 strings, so it waits for the legal translation (it does not need the *approval*, only the files).

**`ZH_LEGAL_APPROVED`:** needs the three legal `.zh.md` files, a lawyer's (or at least a native reviewer's) approval of them and of the `del` draft, and a decision on the confirm word. Then `/privacy`, `/terms`, `/safety/child-safety` and `/delete-account` become complete and indexable.

**`ZH_COMPLETE` (packages/i18n):** **not all non-legal conditions are met.** Remaining gaps after this pass (`pnpm --filter @luvallplay/i18n zh:coverage`):
- `site` (241 keys): the club's own public website template in `apps/web` (home, schedule, membership, gallery). Not legal; the largest gap. Not translated in this pass.
- `arena.wv_live` (1 key, "WOLF VISION · LIVE"): cannot be translated under the "no Wolf, no 狼" test; needs a `{visionName}` placeholder in English first.
- `app.signin_terms`, `signin_terms_link`, `signin_privacy_link` (3 keys): legal, see 6.
- Not a coverage number but needed for a real Chinese admin: the admin's pairs-ladder page reads `lt(lang, …)` with the English/Vietnamese `lang`, so its new Chinese words (`ladder.a_*`) show only once that page uses the account's text language like `adminText()` does.
- Then the type-level step in `docs/i18n/zh-chinese.md` ("The final step"): `zh` into `LANGS`, `Messages` instead of `PartialMessages`, the API version bump for `lang`.

## 8. Z5: server emails and notices

**Recommendation: translate the player-facing notices first, emails second, and only after Z6 sign-off; keep admin and payment emails English for now.**
- Today `serverLang` maps a Chinese account to English (by design), so a Chinese reader gets English pushes and emails: never broken, never Vietnamese.
- Benefit is highest for **push notices** (short, frequent, read on the lock screen: challenge received, lineup published, moved off the waiting list, ladder results). They are short strings, cheap to translate, and the glossary now covers their words.
- **Emails** are longer, carry legal and payment wording (receipts, refunds, cancellations, juniors), and change with the English; translating them doubles the review cost for every later email change.
- Cost: one dictionary per notice type in `zh`, `serverLang` returning `zh` (a contract question: `lang` in answers is still `en | vi`, so keep the server's own language separate from the API's `lang`), tests like Vietnamese's, and a reviewer for each new notice. Roughly a day to build plus review time; the ongoing cost (every new notice needs Chinese) is the larger one.
- Do it after Z6, so the reviewer's corrections land once. Not built in this pass.

## 9. What still needs a person

- **A fluent Mandarin speaker (Z6), ideally one who plays at a NZ club:** confirm the nine decisions in 2 (especially 天梯, 候补名单, 休闲 / 联谊赛, 竞技场), the register, the poll answers, and read the screens on a phone at 375 px (the length check is static). Pay attention to the newest strings: the pairs ladder (`zh-ns-e.ts`) and the kudos list.
- **A legal translator and a NZ lawyer:** the three legal pages, the `del` draft, the consent lines and the sign-in agreement line.
- **The owner:** whether to translate the rank names, the `site` namespace priority, Traditional only if a club asks, and Z5.

## Sources

- Stats NZ, 2023 Census ethnicity infographic, People of Asian ethnicities living in Aotearoa New Zealand: https://www.stats.govt.nz/assets/2023-Census/2023-Census-ethnicity-infographics/People-of-Asian-ethnicities-living-in-Aotearoa-New-Zealand.pdf
- Figure.NZ, Languages spoken in New Zealand (2023 Census): https://figure.nz/chart/yYLyq5llJTCKpYlV
- Figure.NZ, People living in New Zealand who were born in Asia and the Middle East: https://figure.nz/chart/RZoOIHDfIbMcEykX
- RNZ, Large proportion of Chinese New Zealanders born overseas: https://www.rnz.co.nz/news/chinese/535223/large-proportion-of-chinese-new-zealanders-born-overseas
- Hong Kong LCSD badminton draw (候补 / 递补 usage): https://www.lcsd.gov.hk/en/ngames/2025/common/doc/athlete_list/mass/badminton.pdf
