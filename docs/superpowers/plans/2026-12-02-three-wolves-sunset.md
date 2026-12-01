# Sunsetting the Three Wolves members' web pages: everyone into Luvallplay

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development (or superpowers:executing-plans). Each task in §9 is one subagent, one branch, one pull request, test first (superpowers:test-driven-development). Tasks that change what a member sees also run `ui-consistency:finding-patterns` first. Every stage switch in §5 is the owner's, never an agent's.

Lane P, 2 Dec 2026. Read from `main` at `8b4312d4`. Builds on `docs/plans/phase-4-cutover.md` (the 25 Nov parity check and cutover steps, "phase-4" below) and `docs/superpowers/plans/2026-12-01-store-launch.md` ("store plan"). Where this plan and phase-4 §4.2 differ, this plan wins; phase-4 stays the reference for the session facts (§5 there) and the full list of links (§6 there).

---

## For the owner, in plain English

**What changes.** Today a Three Wolves member does everything on threewolvesbadminton.org under "My profile". From launch, the same things are done in **Luvallplay**: the iPhone and Android app (once the stores approve it, expected mid-December), or app.luvallplay.com in any browser. The club's public website (news, schedule, sponsors, gallery, joining, booking a casual spot) stays exactly where it is, and so does **Admin** (threewolvesbadminton.org/admin). Only the members' pages move.

**Nothing is copied or lost.** The app and the website already read and write the same database, with the same accounts, memberships, payments and Stripe account. A member signs in to the app with the same email address and finds everything there. Moving is a matter of where people click, not of moving data.

**Nobody has to sign in twice if we can help it.** A member who is signed in on the website and taps "Open in the app" (or, later, any old link) arrives in the app already signed in. That machinery is built and tested; it is switched off until you turn it on.

**It happens in four small steps, each one a setting you change in Vercel and can change back in two minutes:**

1. **Invite** (the day the stores approve the app): the website shows "Open in the app" and store buttons; members get an email from the club. The old pages still work.
2. **Redirect** (about a week later, but not over Christmas: Tue 5 Jan 2027 if approval lands in the week of 14 Dec): "My profile" and every old members' link open the app instead.
3. **Links** (a week after that): the club's emails link straight to the app.
4. **Close, then remove** (a week after that, then two quiet weeks): the old pages' machinery stops taking changes, and is then deleted from the code. Old links keep working forever by forwarding to the app.

**What you decide** is in §10: the dates, whether we wait for the stores before step 1, and what to do about changing a phone number (the one everyday thing the app can't do yet). **What you do** is in §9.3: change two settings at each step, send two emails (drafts in §7, English and Vietnamese), and tell the committee.

**What could go wrong:** the stores are slow before Christmas (then step 1 waits, nothing else breaks); a member picks "Hide My Email" with Sign in with Apple and lands in an empty new account (the emails tell them not to, and a task adds a hint in the app); a member with an old phone can't install the app (app.luvallplay.com works in the same browsers the website needs today).

---

## 1. Goals and non-goals

**Goals**
- Every Three Wolves member uses Luvallplay (store app or app.luvallplay.com) for everything they did under `/profile`, by early February 2027.
- No member signs in again because of the move when they were already signed in on the website (the handover), and no member loses a link: every old members' address and every email already sent keeps working by forwarding to the same screen in the app.
- Each step can be undone by the owner alone, in minutes, without a code change.
- Two player UIs become one (decision AO): the website's `/profile` code is deleted.

**Non-goals**
- The public club website (`apps/web` home, news, schedule, sponsors, reviews, gallery, Sanity content) does not move or change, apart from "Get the app" pointers.
- Admin does not move in 1.0 (`www.threewolvesbadminton.org/admin`; `admin.luvallplay.com` is 1.1, store plan W7).
- The API does not move: the app keeps calling `https://www.threewolvesbadminton.org/api/v1/app/**` (`VITE_API_BASE`). Moving it needs a store build and is 1.1 work.
- No data migration. No new database table or column.
- The public join form and casual booking modal stay on the website (Ruling R7).
- Text-message sign-in and Vision passes inside the store apps are not part of this plan (owner's 25 Nov decision; store plan W9).

## 2. What exists today (facts this plan stands on)

| Piece | Where | State on `8b4312d4` |
|---|---|---|
| Members' pages | `apps/web/app/profile/{page,settings,player,arena,leaderboard,wolf-vision,wolf-vision/label}`, `components/profile/**`, `components/arena/**`, `components/leaderboard/**`, `components/match-analyzer/**`, `/api/profile/*`, `/api/arena*`, `/api/wolf-vision/*` | Live; cookie `tw_player` (host-only, 90 days from sign-in) |
| Players' app | `apps/app` (Vercel `luvallplay-app`, `app.luvallplay.com`), native shell `apps/native` (`com.luvallplay.app`) | Live on the web; store builds in review prep (store plan W1–W6) |
| Session handover website → app | `apps/web/app/app-handover/route.ts`, `lib/app-handover.ts`, `app/api/v1/app/auth/handover/route.ts`, app `screens/Handover.tsx`, `lib/handover.ts` | Built 28 Nov (B2), **off** until `PLAYER_APP_URL` is set |
| Sign-in keeps its target (`/signin?next=`) | app `router.tsx`, `lib/next-path.ts` | Built (B3) |
| Turnstile on app sign-in | app `components/Turnstile.tsx` | Built (B1); production key not set (OWNER-CHECKLIST A5 note) |
| Email links to the app | `lib/player-links.ts` (`playerLink`, `linksToApp`) used by `message-notify`, `membership-renewal`, `email.ts:415`, app sign-in email | Built (B4); **this branch gates it on stage 3** (§3) |
| Store buttons, Smart App Banner, email footer store links | `lib/store-links.ts`, `components/GetTheApp.tsx`, `app/page.tsx`, `app/login/page.tsx`, `app/profile/layout.tsx` | Built, hidden until `NEXT_PUBLIC_APP_STORE_URL` / `NEXT_PUBLIC_PLAY_STORE_URL` / `NEXT_PUBLIC_APPLE_APP_ID` are set |
| Universal / app links | `apps/native/ios/App/App/App.entitlements`, `AndroidManifest.xml`, `apps/app/public/.well-known/*` | Built; placeholders filled at release (`release:check`) |
| Push | `lib/push/*` (FCM), store apps only | Paths in pushes are already app paths (`/inbox/12`); nothing to switch |
| Stripe returns | app: `publicAppUrl()` (`apps/app/src/lib/native/public-url.ts`), API fallbacks `lib/app-membership.ts:125`, `lib/app-vision.ts:85`; website: `app/api/profile/membership/portal/route.ts`, `app/api/wolf-vision/pass/route.ts`, card `return_url`s in `components/profile/**` | App returns to the app; website returns to `/profile…` (handled by the stage-2 mapping) |
| Sanity | `apps/studio/schema.ts` | Holds only social links (Facebook, Google review); **no members' links**, nothing to change (R11) |
| Measurement | `player_events` (`app_handover_made`, `app_handover_used`, `apple_signin`, …), `push_devices` (store app with notifications on, by platform), `player_identities` (Apple), `player_sessions` (`user_agent` at creation, `last_seen_at` hourly) | No web analytics on either site; Vercel keeps request logs about an hour (`lib/shadow-log.ts` header) |

## 3. What this branch adds (step 1's enabling code)

One commit, `[lane P]`, nothing visible until the owner sets a value:

- `apps/web/lib/app-cutover.ts` (new, no imports, safe in client components):
  - `cutoverStage()`: reads `PLAYER_APP_URL` and the new `PLAYER_APP_STAGE` (§5). No address: 0. Address and no stage (or not 2/3/4): 1.
  - `appScreenFor(pathname, search)`: the phase-4 §6 path mapping as one tested function (website `/profile…` with its query → app screen; only values of the right shape carried over).
  - `handoverHref(screen)`: `/app-handover?to=<screen>`.
  - `playerAppUrl()` moved here from `lib/app-handover.ts` (re-exported there, so callers are unchanged).
- `apps/web/lib/player-links.ts`: emails switch to the app at **stage 3**, not as soon as `PLAYER_APP_URL` is set (R2, R3). Production has no `PLAYER_APP_URL` today (store plan W9 lists it as a pending owner switch), so nothing changes there.
- Tests: `apps/web/tests/app-cutover.test.ts` (new, 31 tests including bad shapes and the handover's own safe-path rule), `tests/player-links.test.ts` (stage rule added; the existing cases run at stage 3).

## 4. Parity: what members do on `/profile`, and where each thing goes

The 25 Nov check (phase-4 §2) found 48 features: 32 same, 5 app-only, 3 partial, 8 missing. Since then the Arena tab count, the shop size guide and photo viewer, the link back to the club site, the leaderboard in the address, `?next=`, the handover and Turnstile were built (28 Nov, lane N), pull-to-refresh exists (`apps/app/src/lib/pull*.ts`), and the app gained Social, Shop as its own page and Sign in with Apple. What is left:

| # | Gap or thing that stays | Today | Owner of the gap | When |
|---|---|---|---|---|
| G1 | Add or change your phone number; confirm it by text | Website only (`AccountSections.tsx` DetailsCard, PhoneCard). App shows it read-only (`screens/settings/Account.tsx`) | **Build in app** (M, T5.1). Until then: a member messages the club and an admin edits it (R12) | Before phase 4b if the owner wants it (D3) |
| G2 | First sign-in asks for a phone | Website `login/details`; app `/welcome` asks name only | **Build in app** with G1 | With G1 |
| G3 | Sign in by text message | Website only | **Drop for 1.0** (owner, 25 Nov; nobody needs it: every live account has an email, phase-4 B5) | 1.1 |
| G4 | One-tap "Sign in" button in the code email | Signs in **on the website** even for an app sign-in | **Drop** for app codes: already dropped at stage 3 (`linksToApp`); before that the button still works (it ends on `/profile`, which forwards from stage 2) | Stage 3 |
| G5 | Install guide and "App on home screen" count in Admin → Players | Website only (`InstallGuide.tsx`, `/api/profile/event`) | **Drop** the guide; **replace** the Admin column with "Store app" from `push_devices` (S, T1.6) | Phase 1 |
| G6 | Apple "Hide My Email" makes a new, empty account | App only | **Build in app** (S, T1.5): a hint on the new account's Welcome screen; and the emails warn (§7) | Before phase 1 |
| G7 | Connected apps (access keys, calendar, MCP) | Both; hidden in the **store** builds (store plan "1.0 scope") | **Keep on web app** (`app.luvallplay.com` shows it); tell the few users | — |
| G8 | Vision passes | Website and web app sell them; store apps don't (free until 31 Mar 2027) | **No gap** | — |
| K1 | Public club site, news, sponsors, reviews, gallery, Sanity | Website | **Keep on web** | — |
| K2 | Join a membership / book a casual spot without an account (`MembershipModal`, `BookingModal`, `/api/create-subscription`, `/api/create-payment-intent`, prefill via `/api/profile/me`, `/api/profile/details`) | Website | **Keep on web** (R7) | — |
| K3 | `/login`, `/api/auth/*` (admin sign-in, step-up, public forms) | Website | **Keep on web** (R8) | — |
| K4 | Admin, `/admin/handoff`, the app's "Club admin" button | Website | **Keep on web** | — |
| K5 | `/renew-membership?token=` (one-time membership reminders), `/api/profile/leaderboard-optout` (welcome email), `/casual-play`, `/mini-game` (venue screens) | Website | **Keep on web** | — |
| K6 | `/api/v1/app/**` (the app's API), Stripe webhook, `/api/mcp`, crons | Website deployment | **Keep on web** (R16) | — |

Nothing a member pays for or books is missing in the app.

## 5. Phases and dates

`A` = the day both store apps are approved and released (store plan: submit Fri 11 Dec, approval expected 15–18 Dec). Switches happen on a **Tuesday morning (NZ)**, a day with no play session (play days are Wednesday and Friday), so a problem shows before the next session (R5). **No switch from 24 Dec to 4 Jan** (R5): a phase that would land there moves to Tue 5 Jan 2027.

Each stage is one setting on the **web project** in Vercel (Production), then a redeploy:

| Stage | `PLAYER_APP_URL` | `PLAYER_APP_STAGE` |
|---|---|---|
| 0 (today) | unset | unset |
| 1 Invite | `https://app.luvallplay.com` | unset (or `1`) |
| 2 Redirect | same | `2` |
| 3 Links | same | `3` |
| 4 Closed | same | `4` |

Undo of any stage: set the previous value and redeploy (or Vercel → Deployments → the previous production deployment → Instant Rollback, which also restores its settings). Code-removal (4b) is undone by reverting its one pull request.

### Phase 0: build and rehearse (now → A−1; 2–17 Dec)

Nothing a member sees. Tasks T0.x and T1.x (§9) merged; rehearsal R-list below passes on a preview of the website pointed at a preview of the app; the TestFlight / Play closed test with Three Wolves members (store plan W6.4) doubles as the pilot.

Rehearsal (journeys in `apps/web/tests/e2e/journeys.mjs` plus a manual phone pass):
1. Signed in on the website, open every address in §6's mapping table → arrive signed in on that screen in the app.
2. Signed out on the website → the app's sign-in, then that screen.
3. Token used twice, token older than 60 s, already signed in to the app as someone else (the app session is kept), an admin (no fresh sign-in gained for step-up).
4. Card update from the website's old portal return (`/profile?card=updated`) → `/membership?card=updated`.
5. Vision pass bought on the website, returning to `/profile/wolf-vision?wv_paid=…&session_id=…` → the app's tracker confirms it.
6. On an iPhone and an Android phone **with the store app installed**: tap "Open in the app" on the website. Record whether the store app opens (universal link after a redirect) or the browser app does. Either is acceptable (R17); write down which.
7. Sign in with Apple with "Hide My Email" → the hint from T1.5 shows.
8. Old home-screen icon of the website (`/profile?source=homescreen`) → opens the app in a browser tab at stage 2.

### Phase 1: Invite (stage 1) — day A (or the first Tuesday after; any day is fine, it changes nothing for anyone who ignores it)

Gate: both store listings live (R6); store URLs set **the same day, not before** (a store link before approval is a dead page; see the note added to OWNER-CHECKLIST B2); rehearsal 1–8 passed; T0.2 measurement deployed; Sentry live (store plan W4).

What members see:
- On every `/profile` page, a banner: "Three Wolves is moving to the Luvallplay app" with **Open in the app** (the handover to the same screen) and store buttons (T1.1).
- Header: a second link **Get the app** next to "My profile" (T1.2).
- Home page "Get the app" strip, Smart App Banner on `/profile` and `/login` (already built; appear with the store settings).
- Email 1 (§7) to all members, from the club.
- New short address for posters and QR codes: `www.threewolvesbadminton.org/app` (T1.3, R10).

Undo: unset `PLAYER_APP_URL` (banners and header link go; `/app-handover` answers with `/profile` again).

### Phase 2: Redirect (stage 2) — A+7 at the earliest; **Tue 5 Jan 2027** if A is in the week of 14 Dec

Gate (R15): for the 7 days before, at least 60% of members active in the last 30 days have used the app (T0.3 report), or the owner says go anyway; no open crash or sign-in issue in Sentry; Email 2 sent 2–3 days before.

What changes: every `/profile…` address on the website forwards to `/app-handover?to=<screen>` (T2.1), so members signed in on the website arrive signed in; signed-out members get the app's code sign-in and then the same screen. Everything that already links to `/profile` (header, footer "Cancel membership", admin "My profile", `/challenges`, `/match-analyzer`, signed-in `/leaderboard`, `/cancel-membership/confirm`, the default after a website sign-in, Stripe returns, old emails, the installed website icon) follows automatically. The forward is a temporary redirect (R4). The freeze test (decision AO) starts failing pull requests that add files under the old pages (T2.2).

Undo: `PLAYER_APP_STAGE` back to `1`. The old pages are still in the code and work on the same data.

### Phase 3: Links (stage 3) — Phase 2 + 7 days (Tue 12 Jan 2027)

Gate: 7 days of stage 2 with handover failures only from expired links (T0.3 report: `app_handover_made` vs `app_handover_used`), no member message about a missing feature that isn't in §4.

What changes: player emails open the app directly (`lib/player-links.ts`, already built; T3.1 brings the emails phase-4 left on `/profile`); the app's sign-in email drops the website's one-tap button; the API's Stripe fallbacks return to the app (T3.2); the website's own buttons that pointed into `/profile` point at the app (T3.3).

Undo: `PLAYER_APP_STAGE` back to `2`. Emails already sent with app links keep working (the app is up regardless).

### Phase 4a: Close (stage 4) — Phase 3 + 7 days (Tue 19 Jan 2027)

What changes: the website's old members' API routes that only the old pages use answer `410 {"error":"moved_to_app"}` to any change (T4.1). This is the "read-only" step (R9): a forgotten open tab or an old installed copy can't change data through a frozen screen. Routes the public forms and emails use stay (K2, K5).

Undo: `PLAYER_APP_STAGE` back to `3`.

### Phase 4b: Remove — after two quiet weeks at stage 4 (Tue 2 Feb 2027)

"Quiet" (phase-4 §4.2 step 5): each day, no rise in sign-in codes sent or failed, handover failures only from expired links, no member message pointing to a missing feature, Sentry flat; weekly report to the owner. Then one pull request deletes the old pages and the routes only they used (T4.2–T4.4) and makes the forward unconditional (T4.5). Redirects stay forever (R18).

Undo: revert that pull request.

### If the stores are late

- Approved by Wed 23 Dec: Phase 1 that day; Phase 2 on Tue 5 Jan or 7 days after A, whichever is later.
- Not approved by 23 Dec: Phase 1 waits for approval (R6, owner can override: D1). Phases 2–4 keep their 7-day spacing after Phase 1.
- One store approved, the other not: Phase 1 goes with the approved store's button; the other platform is offered app.luvallplay.com ("add to home screen"), and gets its button when approved (one setting).

## 6. Sessions: how members stay signed in

Facts (phase-4 §5): the website's session is the `tw_player` cookie on `www.threewolvesbadminton.org` (host-only, httpOnly, 90 days from sign-in); the app's is a bearer token in `localStorage` (web) or secure storage (store app). Neither domain can read the other's.

- **Website → app, signed in:** `/app-handover?to=<screen>` makes a 60-second single-use token (stored hashed in `admin_handoffs` under its own label), and sends the browser to `https://app.luvallplay.com/handover#t=<token>&to=<screen>`. The app swaps it once (`auth.handover`) for its own session, which keeps the website session's sign-in time (so it never counts as a fresh sign-in for admin step-up). The website session stays: admin and the public forms still use it.
- **Already signed in to the app:** the token is ignored, the screen opens.
- **Signed out on the website, or cookie older than 90 days:** the app's code sign-in, then the same screen (`/signin?next=`).
- **Store app installed:** a link to `app.luvallplay.com` opens the store app when tapped in Mail or Messages (universal links / app links). After a server redirect from the website, iOS may keep it in Safari: then the member is signed in to the **browser** app, and signs in to the store app once with their email code (R17). Rehearsal step 6 records what happens.
- **Signing in on the website after stage 2:** `/login` stays (R8). A member who signs in there gets a website session, lands on `/profile`, and is forwarded into the app signed in. One code, both sessions.
- **Sign out:** "Sign out everywhere" in either place ends both, as today.

| Mapping (`appScreenFor`, `lib/app-cutover.ts`) | App screen |
|---|---|
| `/profile`, `?source=homescreen` | `/home` |
| `/profile?thread=<id>` / `?inbox=1` / `?card=updated` | `/inbox/<id>` / `/inbox` / `/membership?card=updated` |
| `/profile/membership` · `/profile/settings` · `/profile/player` | `/membership` · `/settings` · `/player` |
| `/profile/arena` (`?join=` / `?vs=` / `?tab=leaderboard` / `?tab=ranks`) | `/arena` (`?join=` / `?vs=`) / `/leaderboard` / `/player` |
| `/profile/leaderboard?source=&period=&key=` | `/leaderboard?source=&period=&key=` |
| `/profile/wolf-vision?challenge=&wv_paid=&session_id=&demo=1` | `/vision/track?…` (same values) |
| `/profile/wolf-vision/label` | `/vision/label` |
| anything else under `/profile` | `/home` |

`/profile#shop` (shop emails) can't be seen by the server and opens Home; T3.1 points those emails at `/shop` from stage 3.

## 7. Telling members

**Who sends:** the owner or the committee, from the club's usual address, to the member list (Admin → Members export, opted-in emails), plus a post in the club's Facebook group and chat. Vietnamese texts go to a native speaker first (`docs/i18n/vi-review-launch.md`, store plan W9).

### Email 1 — Phase 1 (day A)

**EN.** Subject: *Three Wolves is moving into the Luvallplay app*

> Hi {first name},
>
> Your Three Wolves membership, bookings, Arena, Wolf Vision and messages are now in **Luvallplay**, the club's new app. Same account, same email, nothing to pay or set up again.
>
> - iPhone or iPad: search "Luvallplay" in the App Store ({App Store link})
> - Android: search "Luvallplay" in Google Play ({Play link})
> - Any phone or computer: app.luvallplay.com
>
> Sign in with **this email address** and the 6-digit code we send you. If you choose "Sign in with Apple", pick **Share My Email**; "Hide My Email" makes a new, empty account that can't see your membership.
>
> Signed in on our website already? Tap **Open in the app** on My profile and you'll arrive signed in.
>
> Until {Phase 2 date}, My profile on threewolvesbadminton.org works as before. From {Phase 2 date} it opens the app. The club website, sign-ups and the schedule stay where they are.
>
> Questions: reply to this email, or ask any of us at the next session.
>
> The Three Wolves committee

**VI.** Tiêu đề: *Three Wolves chuyển sang ứng dụng Luvallplay*

> Chào {tên},
>
> Thẻ thành viên, lịch đặt chỗ, Arena, Wolf Vision và tin nhắn của bạn ở Three Wolves giờ đã có trong **Luvallplay**, ứng dụng mới của câu lạc bộ. Vẫn tài khoản cũ, vẫn email cũ, không phải trả tiền hay thiết lập lại gì.
>
> - iPhone hoặc iPad: tìm "Luvallplay" trên App Store ({link App Store})
> - Android: tìm "Luvallplay" trên Google Play ({link Play})
> - Điện thoại hoặc máy tính bất kỳ: app.luvallplay.com
>
> Hãy đăng nhập bằng **chính địa chỉ email này** và mã 6 số chúng tôi gửi cho bạn. Nếu chọn "Đăng nhập bằng Apple", hãy chọn **Chia sẻ email của tôi** (Share My Email); "Ẩn email của tôi" (Hide My Email) sẽ tạo một tài khoản mới, trống, không thấy được thẻ thành viên của bạn.
>
> Bạn đang đăng nhập trên trang web của câu lạc bộ? Bấm **Mở trong ứng dụng** ở mục Hồ sơ của tôi, bạn sẽ vào thẳng ứng dụng mà không cần đăng nhập lại.
>
> Đến ngày {ngày giai đoạn 2}, mục Hồ sơ của tôi trên threewolvesbadminton.org vẫn dùng được như cũ. Từ ngày {ngày giai đoạn 2}, mục này sẽ mở ứng dụng. Trang web câu lạc bộ, đăng ký và lịch chơi vẫn ở chỗ cũ.
>
> Có thắc mắc: hãy trả lời email này, hoặc hỏi chúng tôi ở buổi chơi tới.
>
> Ban điều hành Three Wolves

### Email 2 — 2–3 days before Phase 2

**EN.** Subject: *From {date}, My profile opens in the Luvallplay app*

> Hi {first name}, a short reminder: from {weekday, date}, "My profile" on threewolvesbadminton.org opens the Luvallplay app. Your membership and bookings are already there. Get it from the App Store or Google Play, or use app.luvallplay.com. If you added our website to your home screen, you can delete that icon and add the app instead. The Three Wolves committee

**VI.** Tiêu đề: *Từ {ngày}, mục Hồ sơ của tôi sẽ mở ứng dụng Luvallplay*

> Chào {tên}, xin nhắc lại: từ {thứ, ngày}, mục "Hồ sơ của tôi" trên threewolvesbadminton.org sẽ mở ứng dụng Luvallplay. Thẻ thành viên và lịch đặt chỗ của bạn đã có sẵn trong đó. Tải ứng dụng trên App Store hoặc Google Play, hoặc dùng app.luvallplay.com. Nếu bạn đã thêm trang web của chúng tôi vào màn hình chính, bạn có thể xoá biểu tượng đó và thêm ứng dụng thay thế. Ban điều hành Three Wolves

### In-site notices (T1.1, T1.2, T2.3; keys in `packages/i18n`, both languages)

| Where | EN | VI |
|---|---|---|
| `/profile` banner, title | Three Wolves is moving to the Luvallplay app | Three Wolves đang chuyển sang ứng dụng Luvallplay |
| banner, line | Everything here is in the app too. You stay signed in. | Mọi thứ ở đây đều có trong ứng dụng. Bạn vẫn được đăng nhập. |
| banner, button | Open in the app | Mở trong ứng dụng |
| header link (stage 1) | Get the app | Tải ứng dụng |
| header link (stage 2+, signed in) | Open the app | Mở ứng dụng |
| `/login`, line under the form (stage 2+) | Members: this opens the Luvallplay app after you sign in. | Thành viên: sau khi đăng nhập, trang này sẽ mở ứng dụng Luvallplay. |
| Admin "My profile" link (stage 2+) | Open the app | Mở ứng dụng |

### Committee brief (owner, one message before Phase 1)

Admin stays at threewolvesbadminton.org/admin, same sign-in. "My profile" will open the app from {Phase 2 date}; from the app, Settings → Club admin opens the admin signed in. At the next two sessions, help anyone who can't sign in (most common cause: a different email address, or Hide My Email). Posters and QR codes: use `threewolvesbadminton.org/app`.

## 8. Measuring who still uses the old pages

**Available today, no code** (read-only SQL, Neon console or a `check`-style workflow run):

```sql
-- Store app with notifications allowed, by platform
SELECT platform, count(DISTINCT player_id) FROM push_devices GROUP BY platform;
-- Sign in with Apple (iPhone store app)
SELECT count(DISTINCT player_id) FROM player_identities;
-- Handovers, from stage 1: made on the website vs used in the app
SELECT event, count(*) AS times, count(DISTINCT player_id) AS people
FROM player_events WHERE event LIKE 'app_handover_%' AND created_at > now() - interval '7 days' GROUP BY event;
-- Sessions seen in 7 days, by kind of browser (a rough guess from the user agent at sign-in)
SELECT CASE WHEN user_agent ~ '; wv\)' THEN 'android store app'
            WHEN user_agent ~ '(iPhone|iPad)' AND user_agent !~ 'Safari/' THEN 'ios store app'
            ELSE 'a browser (website or app.luvallplay.com)' END AS kind,
       count(DISTINCT player_id)
FROM player_sessions WHERE last_seen_at > now() - interval '7 days' GROUP BY 1;
```

Limits: the website and the browser app can't be told apart from sessions alone, and server logs last about an hour. Hence T0.2: one `player_events` row per member per day per place (`surface_seen` with detail `web_profile`, `app_web`, `app_ios`, `app_android`), and T0.3: a read-only `cutover-report` operation in **Production database operations** that prints, for the last 7 and 30 days, members active anywhere, members seen in the app, members seen only on the old pages, handovers made/used, store-app devices, and new Apple accounts with a relay email and no membership (G6). Claude runs it and sends the owner the weekly numbers. No third-party analytics (R14).

## 9. Task checklist

Sizes: **S** under half a day for one subagent, **M** a day, **L** two or more. Every task: test first, `apps/web` unit suite (`cd apps/web && env -u DATA_GUARD_TEST_URL node --import ./tests/register.mjs --test tests/*.test.ts`), typecheck, lint; app tasks also `pnpm --filter app test` and the e2e journey named. Website pages and sign-in are "ask the owner before merging" (phase-4 §5).

### 9.1 Phase 0 and 1 (before stage 1)

| ID | Size | Task | Files |
|---|---|---|---|
| T0.1 | S | **Done on this branch:** stage setting, path mapping, emails gated on stage 3 | `apps/web/lib/app-cutover.ts`, `lib/player-links.ts`, `lib/app-handover.ts`, `tests/app-cutover.test.ts`, `tests/player-links.test.ts` |
| T0.2 | M | Record `surface_seen` once per member per day per place: website `/profile` (in `app/profile/layout.tsx`, after the player is known) and app API calls (where the session is resolved in `lib/app-api.ts`; place from the `Origin`: `capacitor://localhost` → ios, `https://localhost` → android, the app's origin → web). One `INSERT … WHERE NOT EXISTS (same player, event, detail, today)` plus a per-instance memo; never throws; never blocks the request | `apps/web/lib/surface-seen.ts` (new), `app/profile/layout.tsx`, `lib/app-api.ts`, `tests/surface-seen.test.ts` (Postgres, like `app-handover.test.ts`) |
| T0.3 | S | Read-only `cutover-report` operation | `.github/workflows/db-production-ops.yml` (new choice), `apps/web/scripts/db/cutover-report.mjs` (new), test of the SQL against the test database |
| T0.4 | M | Rehearsal journeys 1–5, 7, 8 (§5 Phase 0) in CI against previews; step 6 by hand | `apps/web/tests/e2e/journeys.mjs`, `apps/app/tests/e2e/app.mjs` |
| T1.1 | M | Stage-1 banner on every `/profile` page: server passes `appBanner` (stage ≥ 1) from `app/profile/layout.tsx`; `ProfileShell` builds the link client-side with `handoverHref(appScreenFor(location.pathname, location.search))` (`#shop` → `/shop`), store buttons from `storeLinks()`. Dismissable for the day, never hidden for good | `components/profile/ProfileShell.tsx`, `app/profile/layout.tsx`, `packages/i18n` (profile namespace), test of the rendered link |
| T1.2 | S | Header and mobile menu: "Get the app" at stage 1, "Open the app" (signed in, `/app-handover?to=/home`) at stage ≥ 2. Stage and app address reach the client through `publicClub()` in `app/layout.tsx` (server-read, no new `NEXT_PUBLIC_` variable) | `components/Navigation.tsx`, `lib/club-public.ts`, `app/layout.tsx`, `lib/i18n` |
| T1.3 | S | `/app` short address for posters and QR codes: iPhone/iPad → App Store, Android → Play, otherwise (or no store link yet) → `app.luvallplay.com` (stage ≥ 1) or `/` (stage 0). 302, `no-store` | `apps/web/app/app/route.ts` (new), `tests/app-short-link.test.ts` |
| T1.4 | S | Owner checklist B2: set store URLs on release day only (done in this branch as a note); `release:check` reminder | `docs/store/OWNER-CHECKLIST.md` |
| T1.5 | S | Apple "Hide My Email" hint: when Apple sign-in **created** a new account whose email ends `@privaterelay.appleid.com`, the Welcome screen says "Already a member? Sign out and sign in with your club email" | `apps/web/lib/app-apple.ts` / `app/api/v1/app/auth/apple/route.ts` (return `created`), `packages/api` contract + snapshot, `apps/app/src/screens/Welcome.tsx`, `packages/i18n/app` |
| T1.6 | S | Admin → Players: replace "App on home screen" with "Store app" (has a `push_devices` row) and "Last seen in app" (T0.2) | `apps/web/app/admin/(console)/players/*`, `lib/admin-*` reader |

### 9.2 Phases 2–4

| ID | Size | Task | Files |
|---|---|---|---|
| T2.1 | S | Stage ≥ 2: `guardProfile` forwards every `/profile…` request to `handoverHref(appScreenFor(pathname, search))`, 307 for GET/HEAD, 303 otherwise, before the cookie check and the module check | `apps/web/proxy.ts`, `tests/profile-forward.test.ts` (new; stage 0/1 unchanged, 2 forwards, query mapped) |
| T2.2 | S | Freeze (decision AO): a test that fails when a file is added under `app/profile/**` or `components/profile/**` (list of today's files is the allow-list) | `apps/web/tests/profile-freeze.test.ts` (new) |
| T2.3 | S | Words at stage ≥ 2: `/login` line for members; Admin "My profile" → "Open the app" with `/app-handover?to=/home` | `app/login/page.tsx`, `components/admin/shell/AdminShell.tsx:139`, `app/admin/(console)/forbidden/page.tsx:21` |
| T3.1 | M | The emails phase-4 left on `/profile`: shop (`appPath: "/shop"`), auto-renew off (`appPath: "/membership"`), welcome ("Open my profile" → `playerLink("/signin", …)`), Vision share ("join" → `playerLink("/signin", …)`). Golden emails unchanged below stage 3 | `lib/shop-notify.ts:56,91,104`, `lib/membership-self-service.ts:335`, `lib/welcome-email-template.ts:23,82,261`, `lib/wolf-vision-email.ts:63,178`, `tests/player-links.test.ts` |
| T3.2 | S | Stripe fallbacks for an unknown origin: app address from stage 3 | `lib/app-membership.ts:125`, `lib/app-vision.ts:85`, tests |
| T3.3 | S | Website buttons into `/profile` (they work through T2.1; this saves the hop): leaderboard teaser, home "app features", footer "Cancel membership", booking "Create my account", join modal's `next` | `components/leaderboard/LeaderboardTeaser.tsx:51`, `components/AppFeatures.tsx:179`, `components/Footer.tsx:90`, `components/modals/BookingModal.tsx:304`, `components/modals/MembershipModal.tsx:307` |
| T4.1 | S | Stage 4: `/api/profile/*` except `me`, `details`, `leaderboard-optout`, and `/api/arena*`, `/api/wolf-vision/*` answer 410 `moved_to_app` to anything but GET (check callers first: today only the old pages and the public modals use them) | `apps/web/proxy.ts`, test |
| T4.2 | L | Delete the old pages: `app/profile/**`, `components/profile/**` except what `/login` imports (`LoginForm`, `LangToggle`, `AuthBrand`, `profile.module.css`, and their own imports), `components/arena/**`, `components/leaderboard/LeaderboardView.tsx`, `components/match-analyzer/**` if nothing public imports them, the API routes T4.1 closed, `lib/profile-badges.ts`, `lib/me-data.ts` (grep each) | many; one pull request |
| T4.3 | M | After T4.2: module map (`packages/modules/src/routes.ts:25-28`, `registry.ts`), `app/manifest.ts` (members' install shortcuts go), `next.config.ts` tracker headers, `revalidatePath("/profile…")` calls, `lib/redirects.ts` (`/match-analyzer` → app) | as listed |
| T4.4 | S | Make the forward unconditional (stage no longer read for it) and keep it forever | `apps/web/proxy.ts` |
| T5.1 | M | (If D3 says build) Add/change phone and confirm by text in the app, using the existing `auth.smsStart`/`smsVerify` (`purpose: phone_confirm`) | `apps/app/src/screens/settings/Account.tsx`, `/welcome`, contract |

### 9.3 Owner tasks

| When | Task |
|---|---|
| Now | Read §10 and answer D1–D5. Approve this plan (it changes nothing live) |
| Before A | Brief the committee (§7). Find printed posters, QR codes, the Facebook page's button, Google Business profile, chat pinned posts that point to `/profile` or `/login`; list them for Claude; new ones use `threewolvesbadminton.org/app` |
| Before A | Stripe → Settings → Customer portal: check the default "return" link isn't `/profile` (if it is, it still works through the forward; change it to `https://app.luvallplay.com/membership` after stage 3) |
| Day A | Vercel web project: store URLs and Apple app id (OWNER-CHECKLIST B2), `PLAYER_APP_URL=https://app.luvallplay.com`; redeploy. Send Email 1; post in the club's channels |
| Each Tuesday switch | Read Claude's report; say go or wait; set `PLAYER_APP_STAGE` to 2, 3, 4 in turn; redeploy. Email 2 before stage 2 |
| Phase 4b | Say go for the removal pull request after two quiet weeks |

## 10. Decisions for the owner

| # | Question | Default if you say nothing (Ruling) |
|---|---|---|
| D1 | Start Phase 1 before the stores approve, with app.luvallplay.com only? | No: wait for approval, one announcement (R6) |
| D2 | Dates: Phase 2 on Tue 5 Jan 2027, then weekly; removal Tue 2 Feb | As written (R5) |
| D3 | Changing a phone number: build it in the app before removal (T5.1, about a day), or admins do it on request for now? | Admins on request; build after 1.0 (R12) |
| D4 | Phase 2's go: 60% of recently active members already in the app, or your call? | 60% or your go (R15) |
| D5 | Who sends Emails 1 and 2, and from which address? | The owner, from the club's usual address |

## 11. Risks

| Risk | Effect | What we do |
|---|---|---|
| Store review slow before the holidays (Play's first review can take ~7 days; Apple slows at Christmas) | Phase 1 slips | Nothing else depends on it; dates slide (§5 "If the stores are late"); app.luvallplay.com is always there |
| iPhone users without the store app (old iOS, no Apple ID, won't install) | Can't use the store app | app.luvallplay.com in Safari, same features; Email 1 says so; banner shows it |
| Older browsers | Can't run the app | The app targets ES2022, about the same baseline as the website's Next 16 (Safari 16.4+, Chrome 111+), so nobody who can use `/profile` today is shut out. Sentry shows any startup failures |
| Apple "Hide My Email" | New empty account, "where's my membership?" | Email 1 warning, T1.5 hint, T0.3 counts them; an admin can see the relay address in Players |
| Universal link doesn't fire after the website's redirect (iOS) | Member signed in to the browser app, not the store app | Acceptable (R17); they sign in to the store app once by code; the banner also has store buttons |
| Club admins' habits (bookmarks to `/profile`, going to admin through My profile) | Confusion | Admin URL unchanged; committee brief; admin "My profile" relabelled (T2.3); the app's "Club admin" button |
| Old home-screen icon of the website | Opens a browser tab of the app | Email 2 tells members to replace it; the forward still works |
| Website cookie older than 90 days | No handover | Code sign-in once; same email as always |
| Sign-in codes not delivered (Resend) | Nobody can sign in to the app | OWNER-CHECKLIST A1 checks it; Setup check page; any failure → undo the stage |
| Turnstile switched on without the app's hostnames | App sign-in refused | OWNER-CHECKLIST A5; rehearsal on phones before any `TURNSTILE_SECRET_KEY` change |
| A payment's 3-D Secure redirect in flight at the stage-2 switch | Returns to the app's Home instead of the page | Payment still completes (webhook); switch on a non-play morning |
| Two sessions | Signing out in the app doesn't sign out the website | As today; "Sign out everywhere" ends both |

## 12. Rulings (made without the owner; each with its cost if wrong)

- **Ruling R1:** only the members' area moves; the public site, admin, `/login` and the API stay on `www.threewolvesbadminton.org`. — Cost if wrong: low; moving more later is additive.
- **Ruling R2:** a separate `PLAYER_APP_STAGE` setting, and emails switch at stage 3 rather than whenever `PLAYER_APP_URL` is set (changes the 28 Nov B4 behaviour, which was never switched on). — Cost if wrong: one more setting to explain; someone who sets only the address gets banners, not email links.
- **Ruling R3:** emails keep linking to `/profile` through stage 2, because the forward signs website-signed-in members into the app and a direct app link can't. — Cost if wrong: one extra hop per email click for a week.
- **Ruling R4:** the forward is always a temporary redirect (307/303), never 301/308, so browsers don't remember it and an undo works at once. — Cost if wrong: none measurable (the pages are `noindex`).
- **Ruling R5:** switches on Tuesday mornings, at least 7 days apart, never 24 Dec–4 Jan. — Cost if wrong: up to two weeks later than possible.
- **Ruling R6:** Phase 1 waits for store approval (one announcement, with store buttons). — Cost if wrong: members start a few days or weeks later; owner can override (D1).
- **Ruling R7:** the public join form and casual booking stay on the website and still end in the app (through the forward). — Cost if wrong: a second sign-up path to retire later.
- **Ruling R8:** `/login` stays as the website's sign-in; after stage 2 it ends in the app signed in, so no separate "sign in to the app" link is needed on the website. — Cost if wrong: one extra redirect.
- **Ruling R9:** no read-only copies of the old pages; "read-only" means the old API routes refuse changes for two weeks before the code is deleted. — Cost if wrong: a member with a stale tab sees an error instead of a frozen page, once.
- **Ruling R10:** printed QR codes and posters point to `www.threewolvesbadminton.org/app`, never to `app.luvallplay.com` or `/profile`. — Cost if wrong: one small route to maintain.
- **Ruling R11:** no Sanity change (no members' links live there). — Cost if wrong: none.
- **Ruling R12:** phone changes by admins on request until built in the app. — Cost if wrong: a few admin edits.
- **Ruling R13:** text-message sign-in stays out of 1.0 (the owner's 25 Nov decision). — Cost if wrong: none today (no member depends on it).
- **Ruling R14:** measure with our own once-a-day rows, no analytics vendor. — Cost if wrong: coarser numbers.
- **Ruling R15:** Phase 2 goes at 60% of recently active members already using the app, or on the owner's word. — Cost if wrong: either a week's wait or a few more "how do I sign in" questions.
- **Ruling R16:** the API host stays the club's website for 1.0. — Cost if wrong: none for members; 1.1 moves it with a store update.
- **Ruling R17:** the handover into the store app is best effort; landing in the browser app is acceptable. — Cost if wrong: one code sign-in per member in the store app.
- **Ruling R18:** the `/profile…` forward stays forever (emails already sent, bookmarks, installed icons). — Cost if wrong: a few lines of code kept.
