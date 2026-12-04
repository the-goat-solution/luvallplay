# December 2026 fixes: screenshots

Taken by `apps/app/tests/e2e/fix-shots.mjs`. The run uses the journeys' harness: a production build of apps/web on a
fresh local Postgres, and the app's production build served from its own origin. The new navigation is on (the
device's `luvallplay.navV2` = `1`). Shots are on a phone, 390×844 at 2×, except 05 and 06, which use a 768×1024
tablet. Every person in them is synthetic, and email is captured, never sent.

```
(cd apps/web && E2E_BUILD=1 pnpm build)
cd apps/app && E2E_PG_URL=postgres://postgres:postgres@127.0.0.1:55432 node tests/e2e/fix-shots.mjs
```

Seeded data:
- Ten players on the ladder, from their play days over the last five months. Mia Member is 5th of 10 (Wooden Racket + Shoes + Jersey). Kai and Cora are above her; Pete and Nia are below.
- Mia has a picture, 9 approved photos in different shapes, 58 play days, an Iron Wolf achievement and a recurring monthly membership.
- Mia has sent Pete a singles challenge, and Kai has asked Pete to team up.
- Pete has asked to join and pay in cash.
- Cora has a one-time membership that ends in 3 days.
- The club has a cover picture and a saved "Where".

Stand-ins (the sandbox has no internet, and some features only run in production):
- **Phone sign-in** only runs in production (`lib/sms.ts`). The browser's copy of `GET /auth/methods` gets a dummy reCAPTCHA site key, so the Phone choice shows. Google's script is not loaded.
- **Club website:** the config's `webUrl` is the server's own `http://localhost` address. The header's button only shows for https, so the browser's copy of the config says `https://three-wolves.example/`.
- **Address lookup:** `GEOCODER_URL` points at a small fake Nominatim that the script starts. It returns three Christchurch places.
- **Map tiles** (OpenFreeMap) can't be reached, so the map box shows "The map couldn't load".
- **Pictures** (the cover, the avatar and the photos) are SVG drawings served from `https://photos.e2e.test`.
- **Photo uploads:** there is no blob store, so Me's photo card says "Photo sharing isn't set up yet." above the strip.

| File | What it shows |
|---|---|
| 01-signin-email.png | Sign-in with the Email / Phone segmented switch, Email chosen |
| 02-signin-phone.png | Sign-in, Phone chosen: the mobile number step (+64, Text me a code) |
| 03-modal-open.png | A modal open on Me (the Iron Wolf achievement card, a bottom sheet on the phone) |
| 04-modal-tapped-outside.png | The same screen after one tap outside the card: the card is closed and Me hasn't moved |
| 05-modal-open-before-nav.png | Tablet, 768 wide: the same card open, centred, with the navigation rail visible |
| 06-modal-nav-tapped.png | After one tap on Clubs in the rail: the card closed and Clubs opened |
| 07-me-top.png | Me: the header with the avatar and its pencil button |
| 08-me-avatar-menu.png | The pencil's menu open: Change picture / Remove |
| 09-me-kitbag.png | The rank card's counts and the compact kit bag strip (6 of 35, +26, Earned) |
| 10-me-achievements.png | The achievements grid, every tile with its +WP badge (1 of 10 earned, +8 WP) |
| 11-me-history-ladder.png | History: the latest 5 play days with View all |
| 12-me-ladder.png | The ladder: two tiers above, the "You" tier, two below |
| 12b-me-photos-strip.png | My photos: the strip with View all (9) |
| 13-me-full.png | The whole of Me, one long screenshot: no club website block |
| 14-history-page.png | The History page (from View all), by month |
| 15-photos-page.png | The Photos page: masonry, each photo in its own shape |
| 16-photo-fullscreen.png | A photo open full screen (2 / 9, zoom, previous / next) |
| 17-club-header.png | The club page: full-width cover, crest, name, sport and the round website button |
| 18-poll-new.png | New poll on a phone: nothing runs past the right edge (the script checks this) |
| 18b-poll-new-full.png | The whole New poll form |
| 19-post-a-match.png | The Post a match sheet: the whole form and its buttons fit without scrolling |
| 20-joining-admin.png | Membership tab as the owner: joining options can be edited (who can join, Save, invite link) |
| 21-joining-member.png | Membership tab as a member: "How people join" is read-only, then Where |
| 22-where-admin.png | Where as the owner: the saved address with Change / Remove |
| 23-where-admin-lookup.png | Where as the owner: typing an address shows the lookup's matches |
| 24-where-member.png | Where as a member: the address, the map box and Open in maps |
| 25-membership-tab-full.png | The whole Membership tab as a member: no website block at the bottom |
| 26-membership-card.png | Mia's membership card: Change plan and Cancel membership |
| 27-membership-plan-picker.png | Change plan: the plan picker (Monthly current, Quarterly best value) |
| 28-join-card-or-cash.png | Joining with no membership yet: How you'll pay, Card or Cash at the club (Cash chosen) |
| 29-renew-card.png | A one-time membership about to end: Turn on auto-renew, Renew, Change plan |
| 30-renew-card-or-cash.png | Renew your membership: the plan, then Card or Cash at the club |
| 31-cash-pending.png | Pete's pending cash request ("Pending — pay cash to the club", Withdraw request) |
| 32-cash-admin-app.png | The owner's app: the cash card (titled "Cash to confirm") with Pete, Cash received / Reject |
| 33-admin-console-cash.png | Admin console, Members page: the "Cash to collect" section (Confirm cash received / Reject) |
| 34-leaderboard.png | Leaderboard: categories in a segmented control, Filters, "Next: Steel Racket" |
| 35-leaderboard-tiers.png | Leaderboard scrolled: a tier line (icon, name, "from N WP") where each rank tier starts |
| 36-rank-modal.png | Kai's rank card inside its frame: "Challenge to a singles game (1v1)" and "Team up" at the foot |
| 37-singles-confirm.png | The singles confirmation: You vs Kai, Singles (1v1), the stakes, a note, Send challenge |
| 38-arena-receiver.png | Pete's Arena, Your challenges: Mia's singles challenge with Accept / Not now |
| 38b-arena-receiver-top.png | Top of Pete's Arena: Kai's team-up request (Accept / Not now) |
| 38c-profile-singles-incoming.png | Pete on Mia's profile: her challenge waiting, with Accept / Not now |
| 39-teamup-received.png | Pete on Kai's profile: "Kai Kerr asked to team up with you" (Accept / Not now) |
| 40-teamup-pending.png | Kai on Pete's profile: "Team-up request sent: waiting for Pete Player", Cancel request |
| 41-inbox-notices.png | Pete's Inbox, Notifications: "Kai K. wants to team up" and "Mia M. challenged you to a singles game (1v1)" |
| 42-social-profile.png | Another player's profile (Nia's): Challenge to a singles game (1v1) and Team up |

No dark or Vietnamese versions were taken.
