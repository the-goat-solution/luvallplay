# Te reo Māori in the app (build sheet item 3.8)

> **EVERY STRING IN THIS DOCUMENT AND IN THE APP'S TE REO MĀORI IS A FIRST DRAFT.**
> It was written by an AI assistant, not a fluent speaker. A fluent te reo Māori speaker must review all of it before launch, and until then the language should not be promoted to players. Words such as "kia ora", "nau mai" and "mōrena" are fine, but tikanga and context (how a club greets people, which terms for sport and membership a Māori community actually uses, tone and formality) need a native speaker's judgement, not just correct spelling.

## What it is

Te reo Māori (language code `mi`, shown as "Te reo Māori") is an **optional third language** in the players' app (`apps/app`). It is on the key screens only. It is **partial on purpose**: any string without a te reo Māori version shows in English, one string at a time, so a screen can be half Māori and half English and nothing is ever blank.

English and Vietnamese are unchanged: they are still required for every string (the brand rules, the type system and the existing completeness tests). Nothing in te reo Māori is required, and te reo Māori is never in `LANGS` (`packages/i18n/src/format.ts`).

## How a person gets it

- Settings, "Language and appearance", has a third choice, **Te reo Māori**. It is the same picker the profile shows (Settings is a section of My profile).
- The choice is kept **on the device** (the app's `lang` preference, `localStorage`), like English and Vietnamese. It is **not** saved to the account: the account's language (`players.lang`, the API's `langSchema`, the website, the club's emails) stays `en` or `vi`, so **no database migration and no API change** was needed.
- It is only ever chosen, never guessed: a device set to te reo Māori does not switch the app by itself, and an account cannot be `mi`.
- Dates, money, the club's own names for things, legal links and anything else that depends on a language use **English** for a te reo Māori reader (`useLang()` returns `en`); only the words come from te reo Māori (`useUiLang()` returns `mi`). The page's `lang` attribute is `mi`.
- **Server-sent notifications and emails stay English-only** (docs/NOTIFICATIONS.md). Nothing here is for them.
- The public website (`apps/site`) is **not** changed: its routing, sitemap and hreflang are `en`/`vi` only (`LANGS` in `apps/site/lib/types.ts`), and a third language there needs its own pages, not just strings. The website's profile page language picker (`apps/web`) is not changed either, because it writes the account's language.

## How fallback works

1. The app's words: `apps/app/src/lib/messages.ts` keeps one dictionary per language. English is built in. Vietnamese and te reo Māori are each a lazily imported file (`packages/i18n/src/app-vi.ts`, `app-mi.ts`). `translator()` looks up `loaded[lang][key] ?? en[key] ?? key`, so a missing te reo Māori key reads as the English one, with its `{placeholders}` filled. Until the file has arrived (slow connection) everything reads in English and the screens draw again when it lands.
2. A screen's own namespace (Compete, ratings, open matches, rotating partners, phone sign-in): `apps/app/src/lib/ns-text.ts` and `ns-words.ts`. English and Vietnamese come with the screen as before. Te reo Māori's version of these is `packages/i18n/src/mi-namespaces.ts`, exported from `app-mi.ts`, so **one** lazy chunk carries all of te reo Māori. A missing key reads as English (`nsText`).
3. Types: `PartialMessages<K>` (`packages/i18n/src/format.ts`) lets te reo Māori leave keys out. English and Vietnamese keep `Messages<K>`, where a missing key is a type error.

Te reo Māori is **never in the first screen's JavaScript**: the shell reaches it only through a dynamic `import()`, and a test checks that. (The first screen is at 162.49 KB of its 162.5 KB budget; see "Budget" below.)

## Rules for writing it

- Macrons are part of the spelling: ā ē ī ō ū (precomposed, never "a" for a long vowel, never an umlaut ä ë ï ö ü). A test rejects the wrong accents.
- Only words we are confident of. If unsure, **leave the key out**: English shows instead. Do not guess.
- Keep every `{placeholder}` exactly as in English (a test checks that every te reo Māori string has the same ones).
- Brand names are never translated: Luvallplay, Wolf Vision, Wolf Points. The club's own words come from its terms (`{pointsName}`, `{visionName}`, `{alphaName}`) as before.
- Prefer short, plain forms over clever ones. A reviewer should be able to say OK or change a word.

## What is covered

| Area | Where | Namespace / keys |
|---|---|---|
| Sign-in and welcome (email code flow, welcome, "add your name") | `SignIn`, name step, welcome card | `app`: `signin_*` (not the Terms/Privacy line), `welcome_*`, `needs_details*`, `name_step_*`, `handover_signing_in`, `noclub_*`; `signinPhone`: the sign-in method labels and the number field |
| Main tab bar and screen titles | tab bar, top bar, page titles | `app`: `nav_*` (not `nav_arena`, `nav_vision`, `nav_leaderboard`, `nav_profile`, `nav_label`), `club_play`, `club_shop`, `top_*`, `clubs_find`, `*_title` for Membership, Settings, Messages, Announcements, Player |
| Home | Home and the Me tab | `app`: `greet_*`, `me_*`, `home_*` (greetings, club names, shortcuts, "show all"), `msg_*` basics |
| Play: sessions, sign-up, RSVP | play calendar, a play day, booking a spot, "can't make it", open matches, the rotating-partner card | `app`: `cal_*`, `day_*`, `days_*`, `polls_yes/maybe/no/saved`; `openMatches` (list, join/leave/cancel, post form basics); `rotation` (your next match, rounds, courts) |
| Compete: board and ratings basics | Compete tab, filters sheet, the points board, skill ratings | `compete` (the Filters sheet and the board); `ratings` (title, doubles/singles, your rating, rank, games); `app`: `lb_*` and `pl_*` basics |
| Profile and Settings language picker | Settings | `app`: `settings_look`, `settings_language`, `settings_theme*`, `settings_signed_in_as`, `settings_sign_out`, `acc_*` basics, `acc_privacy`, `about_privacy`, `about_support`. The picker's own label "Te reo Māori" is written in the component (a language is named in itself, in every language), not in a dictionary |
| Common buttons and errors | everywhere | `app`: `loading`, `retry`, `offline`, `error_generic`, `crash_title`, `cancel`, `close`, `saved`, `processing`, `refreshing`, `skip_to_content` |

Counts (te reo Māori keys / English keys): `app` 174/786, `compete` 17/23, `ratings` 16/83, `openMatches` 30/90, `rotation` 12/143, `signinPhone` 4/17. The full list with English next to it is the review table at the end.

## What falls back to English on purpose

- **Everything not on a key screen**: the shop, payments and membership management, the photos and Gallery, Social/Community, the family and juniors screens, the arena and Wolf Vision, the marketplace, the admin tools, availability polls (except Yes/Maybe/No), connected apps and the API, the longer help and legal text.
- **Legal and consent text**: the Terms and Privacy line on sign-in (`signin_terms`, `signin_terms_link`, `signin_privacy_link`), the community rules, account deletion and data export wording. These should be translated by a person who can stand behind them.
- **Words we were not confident of**, left out so English shows. Reviewers: please suggest a term for each:
  - Leaderboard (`nav_leaderboard`, `lb_title`, `board_title`), Inbox (`me_inbox`), Marketplace listings, Round robin (`lb_rr`, `pl_rr_*`), Mexicano/Americano
  - "Directions" (`next_map`), "Paused" (`cal_paused`), "Included" (`cal_included`), "Sessions" (`cal_sessions`), "Skill rating" in sentences (`compete_pinned_rating`), "Reliability", "Win rate", "Streak"
  - Account (as in "your account"), Profile (`nav_profile`), the Notifications switches (`notify_*`, `push_*`)
  - The days used inside sentences (`mem_change_day_*` takes `{day}s`), plural and article agreement with `{name}`/`{n}` in longer sentences
- **Server-sent notices and emails**: English only (docs/NOTIFICATIONS.md).
- **Brand and club names**: not translated by design.

## Terms to check first (our best guesses)

| English | Used | Check |
|---|---|---|
| Sign in / Sign out | Takiuru / Takiputa | usual software terms; is there a friendlier everyday phrase? |
| Settings | Tautuhinga | |
| Home / Me | Kāinga / Ahau | "Ahau" as a tab name for "Me" |
| Club | karapu | transliteration; is there a term clubs use among themselves (rōpū, kapa)? |
| Player / play / play day | kaitākaro / tākaro / rā tākaro | |
| Membership / member | mematanga / mema | |
| Challenges | wero | |
| Points | piro | and how it sits next to the club's own `{pointsName}` |
| Skill rating | whakatauranga pūkenga | |
| Singles / Doubles | takitahi / takirua | |
| Book / booked (a spot) | tāpui / kua tāpuitia | |
| Calendar | maramataka | |
| Spots left | wāhi toe | |
| Court / Round | kōti / rauna | |
| Filters | tātari | |
| Greetings | mōrena, ahiahi pai (afternoon and evening), kia ora, nau mai | whether "ahiahi pai" is right for both |
| Light / Dark / Auto (appearance) | mārama / pōuri / aunoa | |
| Day names | Rāhina, Rātū, Rāapa, Rāpare, Rāmere, Rāhoroi, Rātapu | written with "Ngā" as a plural label |

## Where the files are

- `packages/i18n/src/app-mi.ts`: the app's te reo Māori (partial), and re-exports `miNs`.
- `packages/i18n/src/mi-namespaces.ts`: Compete, ratings, open matches, rotation and phone sign-in.
- `apps/app/src/lib/messages.ts`, `ns-text.ts`, `ns-words.ts`: loading and fallback. `Settings.tsx`: the picker.
- `apps/app/tests/te-reo-maori.test.ts`: every te reo Māori string has the same placeholders as English and a real English key, correct (precomposed) macrons, no brand names; missing keys fall back to English at runtime; English and Vietnamese are still the only complete languages; the account's language still cannot be `mi`; te reo Māori is only a dynamic import.

## Budget

`apps/app/scripts/check-budget.mjs` allows 162.5 KB of first-screen JavaScript. Choosing the language and loading it by dynamic import costs the first screen under 0.1 KB (the language picker, the lazy import branch and the stored choice); it measures 162.49 KB, so there is almost no headroom left. Any further growth of the first screen needs an owner decision on the budget, as before. The te reo Māori words themselves are in a separate lazy chunk and cost nothing until the language is chosen.

## How to review (for the speaker)

1. Read the table below. The English is the source; the te reo Māori is what the app shows.
2. Write **OK** in the last column, or the wording you would use and why.
3. Keep anything in curly brackets exactly as it is (`{name}`, `{n}`, `{date}`, `{email}`, `{price}`). You may move it within the sentence.
4. Tell us about tone, formality, and any term a Māori club or community would not use. Tell us which untranslated terms above you would like us to add.
5. Send the table back or reply on the pull request with the row numbers. Corrections go straight into `app-mi.ts` and `mi-namespaces.ts`; the tests keep the placeholders and macrons honest.

## Review table

All keys below are in the app today. Strings are first drafts.

### `app` (174 of 786 keys)

| # | Key | English | Te reo Māori (first draft) | OK / suggestion |
|---|---|---|---|---|
| 1 | `loading` | Loading… | E uta ana… | |
| 2 | `retry` | Try again | Whakamātau anō | |
| 3 | `offline` | You're offline. Check your connection and try again. | Kāore koe i te ipurangi. Tirohia tō hononga, ka whakamātau anō. | |
| 4 | `error_generic` | Something went wrong. Please try again. | I puta he. Tēnā koa, whakamātau anō. | |
| 5 | `crash_title` | Something went wrong | I puta he | |
| 6 | `cancel` | Cancel | Whakakore | |
| 7 | `close` | Close | Katia | |
| 8 | `saved` | Saved | Kua tiakina | |
| 9 | `processing` | Processing… | E tukatuka ana… | |
| 10 | `refreshing` | Refreshing… | E whakahou ana… | |
| 11 | `skip_to_content` | Skip to content | Peke ki te ihirangi | |
| 12 | `signin_title` | Sign in | Takiuru | |
| 13 | `signin_lead` | Enter your email and we'll send you a 6-digit code. | Whakauruhia tō īmēra, ā, ka tukuna atu e mātou he waehere 6 tau ki a koe. | |
| 14 | `signin_email` | Email | Īmēra | |
| 15 | `signin_send` | Send my code | Tukua taku waehere | |
| 16 | `signin_sending` | Sending… | E tuku ana… | |
| 17 | `handover_signing_in` | Signing you in… | E takiuru ana koe… | |
| 18 | `signin_code_title` | Check your email | Tirohia tō īmēra | |
| 19 | `signin_code_lead` | We sent a 6-digit code to {email}. | I tukuna atu e mātou he waehere 6 tau ki {email}. | |
| 20 | `signin_code` | 6-digit code | Waehere 6 tau | |
| 21 | `signin_verify` | Sign in | Takiuru | |
| 22 | `signin_verifying` | Signing in… | E takiuru ana… | |
| 23 | `signin_change_email` | Use a different email | Whakamahia tētahi atu īmēra | |
| 24 | `signin_resend` | Send a new code | Tukua he waehere hou | |
| 25 | `signin_resend_wait` | Send a new code ({s}s) | Tukua he waehere hou ({s}s) | |
| 26 | `signin_resent` | A new code is on its way to {email}. The earlier one no longer works. | Kua tukuna atu he waehere hou ki {email}. Kāore te waehere o mua e mahi ana. | |
| 27 | `signin_err_invalid_email` | That doesn't look like an email address. | Ehara tērā i te wāhitau īmēra tika. | |
| 28 | `signin_err_too_many` | Too many tries. Please wait a few minutes. | He maha rawa ngā whakamātau. Tēnā koa, tatari mō ētahi meneti. | |
| 29 | `signin_err_code` | That code isn't right, or it has expired. | Kāore taua waehere i te tika, kua pau rānei te wā. | |
| 30 | `signin_err_send` | We couldn't send the email. Please try again. | Kāore i taea te tuku i te īmēra. Tēnā koa, whakamātau anō. | |
| 31 | `welcome_title` | Welcome, {name}! | Nau mai, {name}! | |
| 32 | `welcome_title_anon` | Welcome! | Nau mai! | |
| 33 | `welcome_dismiss` | Done | Kua oti | |
| 34 | `needs_details` | Add your name so your club knows who you are. | Tāpirihia tō ingoa kia mōhio ai tō karapu ko wai koe. | |
| 35 | `needs_details_link` | Add my name | Tāpiri i taku ingoa | |
| 36 | `name_step_title` | What's your name? | Ko wai tō ingoa? | |
| 37 | `name_step_lead` | So your club knows who you are. You can change it later in Settings. | Kia mōhio ai tō karapu ko wai koe. Ka taea te whakarerekē i ngā Tautuhinga. | |
| 38 | `name_step_save` | Continue | Haere tonu | |
| 39 | `noclub_title` | You're not in a club yet | Kāore anō koe kia uru ki tētahi karapu | |
| 40 | `noclub_find` | Find a club near you | Rapua he karapu i tōu takiwā | |
| 41 | `nav_home` | Home | Kāinga | |
| 42 | `nav_me` | Me | Ahau | |
| 43 | `nav_clubs` | Clubs | Ngā karapu | |
| 44 | `nav_compete` | Challenges | Ngā wero | |
| 45 | `nav_player` | Player | Kaitākaro | |
| 46 | `nav_settings` | Settings | Tautuhinga | |
| 47 | `nav_family` | Family | Whānau | |
| 48 | `nav_community` | Community | Hapori | |
| 49 | `nav_market` | Marketplace | Mākete | |
| 50 | `nav_back` | Back | Hoki | |
| 51 | `nav_back_to` | Back to {page} | Hoki ki {page} | |
| 52 | `club_play` | Play | Tākaro | |
| 53 | `club_shop` | Shop | Toa | |
| 54 | `top_search` | Search | Rapu | |
| 55 | `top_notifications` | Notifications | Ngā whakamōhiotanga | |
| 56 | `clubs_find` | Find a club | Rapua he karapu | |
| 57 | `me_membership` | Membership | Mematanga | |
| 58 | `mem_title` | Membership | Mematanga | |
| 59 | `profile_memberships` | Memberships | Ngā mematanga | |
| 60 | `profile_settings` | Settings | Tautuhinga | |
| 61 | `settings_title` | Settings | Tautuhinga | |
| 62 | `msg_title` | Messages | Ngā karere | |
| 63 | `ann_title` | Announcements | Ngā pānui | |
| 64 | `pl_title` | Player | Kaitākaro | |
| 65 | `greet_morning` | Good morning, {name} | Mōrena, {name} | |
| 66 | `greet_afternoon` | Good afternoon, {name} | Ahiahi pai, {name} | |
| 67 | `greet_evening` | Good evening, {name} | Ahiahi pai, {name} | |
| 68 | `greet_morning_anon` | Good morning | Mōrena | |
| 69 | `greet_afternoon_anon` | Good afternoon | Ahiahi pai | |
| 70 | `greet_evening_anon` | Good evening | Ahiahi pai | |
| 71 | `me_hello` | Hi {name} | Kia ora, {name} | |
| 72 | `me_club` | Your club | Tō karapu | |
| 73 | `home_your_club` | Your club | Tō karapu | |
| 74 | `home_your_clubs` | Your clubs | Ō karapu | |
| 75 | `home_all_clubs` | All clubs | Ngā karapu katoa | |
| 76 | `home_filter` | Show | Whakaatu | |
| 77 | `home_see_all` | Show all | Whakaatu katoa | |
| 78 | `home_cal_show_all` | Show all ({n}) | Whakaatu katoa ({n}) | |
| 79 | `home_cal_show_less` | Show less | Whakaatu iti iho | |
| 80 | `home_pill_clubs` | {n} clubs | {n} karapu | |
| 81 | `home_pill_clubs_one` | 1 club | 1 karapu | |
| 82 | `home_join` | Join | Hono mai | |
| 83 | `home_when_today` | Today | Tēnei rā | |
| 84 | `home_when_tomorrow` | Tomorrow | Āpōpō | |
| 85 | `home_when_days` | In {n} days | I roto i {n} rā | |
| 86 | `me_next_up` | Next up | E whai ake nei | |
| 87 | `me_next_none` | Nothing booked yet. Pick a play day in the calendar below. | Kāore anō he mea kua tāpuitia. Kōwhiria tētahi rā tākaro i te maramataka. | |
| 88 | `me_manage` | Manage membership | Whakahaere i te mematanga | |
| 89 | `me_join` | Choose your plan | Kōwhiria tō mahere | |
| 90 | `mem_choose_plan` | Choose your plan | Kōwhiria tō mahere | |
| 91 | `msg_new` | New message | Karere hou | |
| 92 | `msg_send` | Send | Tukua | |
| 93 | `msg_sending` | Sending… | E tuku ana… | |
| 94 | `msg_empty` | No messages yet. | Kāore anō he karere. | |
| 95 | `compete_view` | Show | Whakaatu | |
| 96 | `compete_choose_club` | Choose a club | Kōwhiria he karapu | |
| 97 | `cal_title` | Play calendar | Maramataka tākaro | |
| 98 | `cal_sub` | Upcoming play days. Book a casual spot, or let us know if you can't make your day. | Ngā rā tākaro e haere ake nei. Tāpuihia tētahi wāhi, whakamōhio mai rānei mēnā kāore e taea e koe te haere. | |
| 99 | `cal_booked` | Booked | Kua tāpuitia | |
| 100 | `cal_book` | Book · {price} | Tāpui · {price} | |
| 101 | `cal_full` | Full | Kua kī | |
| 102 | `cal_closed` | Closed | Kua katia | |
| 103 | `cal_not_open` | Opens later | Ka tuwhera ā muri ake | |
| 104 | `cal_spots` | {n} spots left | {n} wāhi toe | |
| 105 | `cal_spots_one` | 1 spot left | 1 wāhi toe | |
| 106 | `cal_none` | No play days on the calendar yet. | Kāore anō he rā tākaro kei te maramataka. | |
| 107 | `cal_cant_make_it` | Can't make it | Kāore e taea e au te haere | |
| 108 | `cal_undo_absence` | I can come after all | Ka haere tonu au | |
| 109 | `cal_absent` | You said you can't come | I kī koe kāore koe e haere mai | |
| 110 | `cal_absence_saved` | Thanks for letting us know: your spot is free for someone else that day. | Ngā mihi mō tō whakamōhio mai: kua watea tō wāhi mō tētahi atu i taua rā. | |
| 111 | `cal_view_week` | Week | Wiki | |
| 112 | `cal_view_list` | List | Rārangi | |
| 113 | `cal_prev_week` | Previous week | Wiki o mua | |
| 114 | `cal_next_week` | Next week | Wiki e haere ake nei | |
| 115 | `cal_day_none` | No play on this day. | Kāore he tākaro i tēnei rā. | |
| 116 | `cal_legend_going` | You're going | Kei te haere koe | |
| 117 | `cal_legend_open` | Play day | Rā tākaro | |
| 118 | `cal_book_title` | Book a casual session | Tāpui i tētahi wāhi tākaro | |
| 119 | `cal_booked_done` | You're booked for {date}. See you on court! | Kua tāpuitia koe mō {date}. Ka kite i a koe i te kōti! | |
| 120 | `cal_my_bookings` | Your bookings | Ō tāpuitanga | |
| 121 | `next_calendar` | Add to calendar | Tāpiri ki te maramataka | |
| 122 | `day_title` | Play day | Rā tākaro | |
| 123 | `day_where` | Where | Wāhi | |
| 124 | `day_you` | You | Koe | |
| 125 | `day_spots` | Spots left | Ngā wāhi toe | |
| 126 | `mem_day` | Day | Rā | |
| 127 | `days_monday` | Mondays | Ngā Rāhina | |
| 128 | `days_tuesday` | Tuesdays | Ngā Rātū | |
| 129 | `days_wednesday` | Wednesdays | Ngā Rāapa | |
| 130 | `days_thursday` | Thursdays | Ngā Rāpare | |
| 131 | `days_friday` | Fridays | Ngā Rāmere | |
| 132 | `days_saturday` | Saturdays | Ngā Rāhoroi | |
| 133 | `days_sunday` | Sundays | Ngā Rātapu | |
| 134 | `polls_yes` | Yes | Āe | |
| 135 | `polls_maybe` | Maybe | Pea | |
| 136 | `polls_no` | No | Kāo | |
| 137 | `polls_saved` | Saved | Kua tiakina | |
| 138 | `lb_all` | All points | Ngā piro katoa | |
| 139 | `lb_period` | Period | Wā | |
| 140 | `lb_attendance` | Play days | Ngā rā tākaro | |
| 141 | `lb_month` | Month | Marama | |
| 142 | `lb_quarter` | Quarter | Hauwhā | |
| 143 | `lb_lifetime` | All time | Ngā wā katoa | |
| 144 | `lb_days` | {n} days | {n} rā | |
| 145 | `lb_day` | 1 day | 1 rā | |
| 146 | `lb_ch` | Challenges | Ngā wero | |
| 147 | `lb_empty` | No results for this period yet. | Kāore anō he hua mō tēnei wā. | |
| 148 | `lb_you` | You | Koe | |
| 149 | `pl_play_days` | Play days | Ngā rā tākaro | |
| 150 | `pl_this_month` | This month | Tēnei marama | |
| 151 | `pl_this_quarter` | This quarter | Tēnei hauwhā | |
| 152 | `pl_this_year` | This year | Tēnei tau | |
| 153 | `pl_lifetime` | All time | Ngā wā katoa | |
| 154 | `pl_history_title` | History | Hītori | |
| 155 | `settings_look` | Language and appearance | Reo me te āhua | |
| 156 | `settings_language` | Language | Reo | |
| 157 | `settings_theme` | Appearance | Āhua | |
| 158 | `settings_theme_system` | Auto | Aunoa | |
| 159 | `settings_theme_light` | Light | Mārama | |
| 160 | `settings_theme_dark` | Dark | Pōuri | |
| 161 | `settings_signed_in_as` | Signed in as {email} | Kua takiuru: {email} | |
| 162 | `settings_sign_out` | Sign out | Takiputa | |
| 163 | `about_privacy` | Privacy policy | Kaupapahere tūmataitinga | |
| 164 | `about_support` | Support | Tautoko | |
| 165 | `acc_details` | Your details | Ō taipitopito | |
| 166 | `acc_first_name` | First name | Ingoa tuatahi | |
| 167 | `acc_last_name` | Last name | Ingoa whānau | |
| 168 | `acc_display_name` | Display name | Ingoa whakaatu | |
| 169 | `acc_email` | Email | Īmēra | |
| 170 | `acc_save` | Save | Tiaki | |
| 171 | `acc_saving` | Saving… | E tiaki ana… | |
| 172 | `acc_saved` | Saved | Kua tiakina | |
| 173 | `acc_privacy` | Privacy | Tūmataitinga | |
| 174 | `notify_email` | Email | Īmēra | |

### `compete` (17 of 23 keys)

| # | Key | English | Te reo Māori (first draft) | OK / suggestion |
|---|---|---|---|---|
| 175 | `compete_filters` | Filters | Ngā tātari | |
| 176 | `compete_filters_applied` | Filters, {n} applied | Ngā tātari, {n} kua whakamahia | |
| 177 | `compete_show_results` | Show results | Whakaatu hua | |
| 178 | `compete_close` | Close | Katia | |
| 179 | `compete_clear` | Clear | Whakawātea | |
| 180 | `compete_clear_all` | Clear filters | Whakawātea i ngā tātari | |
| 181 | `compete_applied` | Applied filters | Ngā tātari kua whakamahia | |
| 182 | `compete_jump` | Jump to me | Peke ki ahau | |
| 183 | `compete_pinned` | Your row: rank {rank}, {points}. Jump to it. | Tō rārangi: tūranga {rank}, {points}. Peke ki reira. | |
| 184 | `compete_unranked` | You have no points here yet. | Kāore anō ō piro i konei. | |
| 185 | `compete_no_match` | No one has points for these filters yet. | Kāore anō he kaitākaro kei a rātou he piro mō ēnei tātari. | |
| 186 | `compete_count` | {n} players | {n} kaitākaro | |
| 187 | `compete_count_1` | 1 player | 1 kaitākaro | |
| 188 | `compete_show_all` | Show all {n} | Whakaatu katoa {n} | |
| 189 | `compete_by_points` | Points | Piro | |
| 190 | `compete_by_rating` | Skill rating | Whakatauranga pūkenga | |
| 191 | `compete_sport` | Sport | Hākinakina | |

### `ratings` (16 of 83 keys)

| # | Key | English | Te reo Māori (first draft) | OK / suggestion |
|---|---|---|---|---|
| 192 | `title` | Skill ratings | Ngā whakatauranga pūkenga | |
| 193 | `loading` | Loading ratings… | E uta ana i ngā whakatauranga… | |
| 194 | `see_all` | See ratings | Tirohia ngā whakatauranga | |
| 195 | `doubles` | Doubles | Takirua | |
| 196 | `singles` | Singles | Takitahi | |
| 197 | `empty_title` | No ratings yet | Kāore anō he whakatauranga | |
| 198 | `you` | You | Koe | |
| 199 | `rank_label` | Rank {rank} | Tūranga {rank} | |
| 200 | `games_n` | {n} games | {n} tākaro | |
| 201 | `games_one` | 1 game | 1 tākaro | |
| 202 | `games_label` | Games | Ngā tākaro | |
| 203 | `your_rating` | Your rating | Tō whakatauranga | |
| 204 | `unrated_title` | No rating yet | Kāore anō he whakatauranga | |
| 205 | `rating_label` | Rating | Whakatauranga | |
| 206 | `err_failed` | Couldn't load ratings. Check your connection and try again. | Kāore i taea te uta i ngā whakatauranga. Tirohia tō hononga, ka whakamātau anō. | |
| 207 | `back_to_board` | All ratings | Ngā whakatauranga katoa | |

### `openMatches` (30 of 90 keys)

| # | Key | English | Te reo Māori (first draft) | OK / suggestion |
|---|---|---|---|---|
| 208 | `title` | Open matches | Ngā tākaro tuwhera | |
| 209 | `see_all` | See all | Tirohia katoa | |
| 210 | `loading` | Loading open matches… | E uta ana… | |
| 211 | `empty_title` | No open matches right now | Kāore he tākaro tuwhera i tēnei wā | |
| 212 | `back_to_list` | All open matches | Ngā tākaro tuwhera katoa | |
| 213 | `slots_free_one` | 1 slot free | 1 wāhi watea | |
| 214 | `slots_free` | {n} slots free | {n} wāhi watea | |
| 215 | `state_full` | Full | Kua kī | |
| 216 | `state_started` | Started | Kua tīmata | |
| 217 | `state_cancelled` | Cancelled | Kua whakakorea | |
| 218 | `you` | you | koe | |
| 219 | `youre_in` | You're in | Kei roto koe | |
| 220 | `who_is_in` | Who is in | Ko wai kei roto | |
| 221 | `free_slot` | Free slot | Wāhi watea | |
| 222 | `discipline_singles` | Singles | Takitahi | |
| 223 | `discipline_doubles` | Doubles | Takirua | |
| 224 | `detail_title` | Open match | Tākaro tuwhera | |
| 225 | `join` | Join this match | Hono ki tēnei tākaro | |
| 226 | `joining` | Joining… | E hono ana… | |
| 227 | `leave` | Leave match | Wehe i te tākaro | |
| 228 | `leave_confirm` | Yes, leave | Āe, ka wehe | |
| 229 | `leaving` | Leaving… | E wehe ana… | |
| 230 | `cancel_match` | Cancel match | Whakakore i te tākaro | |
| 231 | `post` | Post a match | Tuku i tētahi tākaro | |
| 232 | `form_date` | Date | Rā | |
| 233 | `form_start` | Start time | Wā tīmata | |
| 234 | `form_submit` | Post match | Tuku i te tākaro | |
| 235 | `form_sending` | Posting… | E tuku ana… | |
| 236 | `form_cancel` | Close | Katia | |
| 237 | `err_failed` | That didn't work. Check your connection and try again. | Kāore i taea. Tirohia tō hononga, ka whakamātau anō. | |

### `rotation` (12 of 143 keys)

| # | Key | English | Te reo Māori (first draft) | OK / suggestion |
|---|---|---|---|---|
| 238 | `mine_title` | Your next match | Tō tākaro e whai ake nei | |
| 239 | `mine_court` | Court {n} | Kōti {n} | |
| 240 | `mine_round` | Round {n} | Rauna {n} | |
| 241 | `mine_partner` | With {name} | Me {name} | |
| 242 | `rounds_title` | Rounds | Ngā rauna | |
| 243 | `round_n` | Round {n} | Rauna {n} | |
| 244 | `round_live` | Playing now | E tākaro ana ināianei | |
| 245 | `round_done` | Done | Kua oti | |
| 246 | `status_finished` | Finished | Kua oti | |
| 247 | `court_n` | Court {n} | Kōti {n} | |
| 248 | `col_player` | Player | Kaitākaro | |
| 249 | `you` | you | koe | |

### `signinPhone` (4 of 17 keys)

| # | Key | English | Te reo Māori (first draft) | OK / suggestion |
|---|---|---|---|---|
| 250 | `signin_method_label` | Sign in with | Takiuru mā | |
| 251 | `signin_method_email` | Email | Īmēra | |
| 252 | `signin_method_phone` | Phone | Waea | |
| 253 | `signin_phone` | Mobile number | Nama waea pūkoro | |

