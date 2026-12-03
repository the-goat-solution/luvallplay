export async function run({ step, context, settle, save, APP, api, tokens, base }) {
  // Brings `locator` to the top of the window (under the top bar), in whichever box scrolls.
  const toTop = async (page, locator, offset = 76) => {
    await locator.first().waitFor({ timeout: 15000 });
    await locator.first().evaluate((el, off) => {
      el.scrollIntoView({ block: "start" });
      let p = el.parentElement;
      while (p && !(p.scrollHeight > p.clientHeight && /(auto|scroll)/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
      (p ?? document.scrollingElement).scrollBy(0, -off);
    }, offset);
    await page.waitForTimeout(400);
  };
  const open = async (who, p, ready, opts) => {
    const c = await context(who, opts);
    await c.page.goto(`${APP}${p}`);
    if (ready) await c.page.waitForSelector(ready, { timeout: 20000 });
    await settle(c.page, 800);
    return c;
  };
  const dialog = (page) => page.locator("dialog[open]").last();
  const methods = (ctx) =>
    ctx.route(`${api}/auth/methods`, (route) =>
      route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({ status: 200, headers: { "content-type": "application/json", "access-control-allow-origin": APP, "access-control-allow-credentials": "true" }, body: JSON.stringify({ apple: false, recaptchaSiteKey: "e2e-dummy-site-key" }) }),
    );

  // ── 1 Sign-in ──
  await step("01-signin", async () => {
    const c = await context(null);
    await methods(c.ctx);
    await c.page.goto(`${APP}/signin`);
    await c.page.getByRole("button", { name: "Phone" }).waitFor({ timeout: 20000 });
    await settle(c.page, 600);
    await save(c.page, "01-signin-email", "Sign-in, email method chosen: the Email / Phone segmented switch at the top");
    await c.page.getByRole("button", { name: "Phone" }).click();
    await c.page.waitForTimeout(600);
    await save(c.page, "02-signin-phone", "Sign-in, phone method: the phone number entry step (Text me a code)");
    await c.ctx.close();
  });

  // ── 2 Modal dismissal (an achievement's card on Me: a centred modal with page around it) ──
  await step("03-modal", async () => {
    const c = await open("member", "/me", '[data-screen="nav_player"][data-state="ready"]');
    await toTop(c.page, c.page.locator(".rc-ach"));
    const tile = c.page.locator(".ach-tile").nth(8);
    const outsidePoint = async () => {
      const r = await dialog(c.page).evaluate((d) => d.getBoundingClientRect().toJSON());
      return r.y > 40 ? { x: 195, y: Math.round(r.y / 2) } : { x: 195, y: Math.round((r.y + r.height + 844) / 2) };
    };
    await tile.click();
    await dialog(c.page).waitFor();
    await c.page.waitForTimeout(700);
    await save(c.page, "03-modal-open", "A modal open (an achievement's card on Me), before tapping outside it");
    const pt = await outsidePoint();
    await c.page.mouse.click(pt.x, pt.y);
    await c.page.waitForTimeout(700);
    if (await c.page.locator("dialog[open]").count()) throw new Error("tap outside left the dialog open");
    await save(c.page, "04-modal-tapped-outside", "The same screen after one tap outside the card: the modal closed, Me stays where it was");
    await tile.click();
    await dialog(c.page).waitFor();
    await c.page.waitForTimeout(700);
    await save(c.page, "05-modal-open-before-nav", "The achievement's card open again, before tapping Clubs in the bottom bar");
    const nav = await c.page.locator(".shell-nav a", { hasText: "Clubs" }).first().boundingBox();
    await c.page.mouse.click(nav.x + nav.width / 2, nav.y + nav.height / 2);
    await c.page.waitForURL(/\/clubs/, { timeout: 10000 });
    await settle(c.page, 800);
    await save(c.page, "06-modal-nav-tapped", "After one tap on Clubs in the bottom bar with the modal open: the modal closed and Clubs opened");
    await c.ctx.close();
  });

  // ── 3 Me ──
  await step("07-me", async () => {
    const c = await open("member", "/me", '[data-screen="nav_player"][data-state="ready"]');
    await save(c.page, "07-me-top", "Me: the header with Mia's picture and the pencil button on it");
    await c.page.locator(".avatar-edit-button").first().click();
    await c.page.waitForTimeout(500);
    await save(c.page, "08-me-avatar-menu", "Me: the pencil's menu open (Change picture / Remove picture)");
    await c.page.keyboard.press("Escape");
    await c.page.mouse.click(300, 400);
    await toTop(c.page, c.page.locator(".rc-kit"), 330);
    await save(c.page, "09-me-kitbag", "Me: the rank card's play-day counts and the compact kit bag strip (6 of 35, +26)");
    await toTop(c.page, c.page.locator(".rc-ach"));
    await save(c.page, "10-me-achievements", "Me: achievements grid, each tile with its +WP badge");
    await toTop(c.page, c.page.locator('[aria-labelledby="history-title"]'));
    await save(c.page, "11-me-history-ladder", "Me: history showing the latest 5 with View all, then the ladder (2 tiers above, 2 below)");
    await toTop(c.page, c.page.locator('[aria-labelledby="ladder-title"]'));
    await save(c.page, "12-me-ladder", "Me: the ladder (2 tiers above / You / 2 below)");
    await toTop(c.page, c.page.locator(".photo-strip"), 330);
    await save(c.page, "12b-me-photos-strip", "Me: the My photos strip with View all (9)");
    await c.page.evaluate(() => document.querySelectorAll("*").forEach((e) => e.scrollTop && (e.scrollTop = 0)));
    await save(c.page, "13-me-full", "Me, the whole page (no club website block anywhere on it)", { fullPage: true });
    await c.ctx.close();
  });
  await step("14-history", async () => {
    const c = await open("member", "/c/three-wolves/history", '[data-screen="history"][data-state="ready"]');
    await save(c.page, "14-history-page", "History page (Me's View all): every play day, by month");
    await c.ctx.close();
  });
  await step("15-photos", async () => {
    const c = await open("member", "/c/three-wolves/photos", ".photo-masonry-open");
    await c.page.waitForTimeout(800);
    await save(c.page, "15-photos-page", "Photos page (Me's View all): masonry of photos in their own shapes");
    await c.page.locator(".photo-masonry-open").nth(1).click();
    await c.page.waitForTimeout(900);
    await save(c.page, "16-photo-fullscreen", "A photo opened full screen from the Photos page");
    await c.ctx.close();
  });

  // ── 4 Club page ──
  await step("17-club", async () => {
    const c = await open("member", "/c/three-wolves/play", ".club-head");
    await c.page.waitForTimeout(600);
    await save(c.page, "17-club-header", "Club page: full-width cover header with the crest, name, sport and the website icon button");
    await c.ctx.close();
  });
  await step("18-poll", async () => {
    const c = await open("owner", "/c/three-wolves/polls/new", "form");
    await save(c.page, "18-poll-new", "New poll page on a phone: nothing runs off the right edge");
    await c.ctx.close();
  });
  await step("19-match", async () => {
    const c = await open("member", "/c/three-wolves/open-matches", null);
    await c.page.getByRole("button", { name: "Post a match" }).first().click();
    await dialog(c.page).waitFor();
    await c.page.waitForTimeout(700);
    await save(c.page, "19-post-a-match", "Post a match sheet: the whole form and its buttons fit without scrolling");
    await c.ctx.close();
  });
  await step("20-joining", async () => {
    const a = await open("owner", "/c/three-wolves/about", '[data-screen="membership"]');
    await toTop(a.page, a.page.locator('[data-section="join-admin"], .join-admin, section:has(h2:text-matches("join", "i"))').last());
    await save(a.page, "20-joining-admin", "Membership tab as the club's owner: Joining options editable (level, invite link)");
    await a.ctx.close();
    const m = await open("member", "/c/three-wolves/about", '[data-screen="membership"]');
    await toTop(m.page, m.page.locator('[data-section="joining-info"]'));
    await save(m.page, "21-joining-member", "Membership tab as a member: Joining options read-only, then Where");
    await m.ctx.close();
  });
  await step("22-where", async () => {
    const a = await open("owner", "/c/three-wolves/about", '[data-screen="membership"]');
    const where = a.page.locator("section", { has: a.page.getByRole("heading", { name: /^Where/ }) }).last();
    await toTop(a.page, where);
    await save(a.page, "22-where-admin", "Where as the owner: the saved address with Change / Remove (map tiles can't load in the sandbox)");
    await where.getByRole("button", { name: /Change/ }).first().click();
    await a.page.locator('input[type="text"], input[type="search"]').last().fill("Pioneer Stadium");
    await a.page.waitForTimeout(2500);
    await save(a.page, "23-where-admin-lookup", "Where as the owner: address lookup with its matches (a local fake Nominatim)");
    await a.ctx.close();
    const m = await open("member", "/c/three-wolves/about", '[data-screen="membership"]');
    await toTop(m.page, m.page.locator("section", { has: m.page.getByRole("heading", { name: /^Where/ }) }).last());
    await save(m.page, "24-where-member", "Where as a member: the address, the map box and Open in maps (tiles blocked in the sandbox)");
    await m.page.evaluate(() => document.querySelectorAll("*").forEach((e) => e.scrollTop && (e.scrollTop = 0)));
    await save(m.page, "25-membership-tab-full", "Membership tab as a member, whole page: no club website block at the bottom", { fullPage: true });
    await m.ctx.close();
  });

  // ── 5 Membership ──
  await step("26-member", async () => {
    const c = await open("member", "/c/three-wolves/about", '[data-screen="membership"][data-state="ready"]');
    await save(c.page, "26-membership-card", "Mia's membership card with Change plan and Cancel membership");
    await c.page.getByRole("button", { name: "Change plan" }).first().click();
    await dialog(c.page).waitFor();
    await c.page.waitForTimeout(600);
    await save(c.page, "27-membership-plan-picker", "Change plan: the plan picker");
    await c.ctx.close();
  });
  await step("28-join", async () => {
    const c = await open("kai", "/c/three-wolves/about", '[data-screen="membership"][data-state="ready"]');
    const cash = c.page.locator('input[name="join-method"]').nth(1);
    await cash.check().catch(() => {});
    await c.page.waitForTimeout(400);
    await toTop(c.page, c.page.locator("legend", { hasText: /pay/i }), 560);
    await save(c.page, "28-join-card-or-cash", "Joining (no membership yet): pay by Card or Cash, Cash chosen");
    await c.ctx.close();
  });
  await step("29-renew", async () => {
    const c = await open("coach", "/c/three-wolves/about", '[data-screen="membership"][data-state="ready"]');
    await save(c.page, "29-renew-card", "A one-time membership ending soon: Renew, Turn on auto-renew, Change plan");
    const renew = c.page.getByRole("button", { name: /^Renew/ }).first();
    if (await renew.count()) {
      await renew.click();
      await c.page.waitForTimeout(800);
      await save(c.page, "30-renew-card-or-cash", "Renewing: pay by Card or Cash");
    }
    await c.ctx.close();
  });
  await step("31-pending", async () => {
    const c = await open("player", "/c/three-wolves/about", '[data-screen="membership"][data-state="ready"]');
    await save(c.page, "31-cash-pending", "Pete asked to join paying cash: the Pending state until the club confirms");
    await c.ctx.close();
  });
  await step("32-cashadmin", async () => {
    const c = await open("owner", "/c/three-wolves/about", '[data-screen="membership"][data-state="ready"]');
    await toTop(c.page, c.page.locator('[data-section="cash-admin"]'));
    await save(c.page, "32-cash-admin-app", "The owner's app: the Cash to collect card (Pete, with Cash received / Reject)");
    await c.ctx.close();
  });
  await step("33-console", async () => {
    const c = await context("owner", { cookie: true });
    await c.page.goto(`${base}/admin/members`);
    await settle(c.page, 800);
    const cash = c.page.locator("#cash");
    if (await cash.count()) await cash.first().scrollIntoViewIfNeeded();
    await c.page.waitForTimeout(400);
    await save(c.page, "33-admin-console-cash", "Admin console, Members page: the Cash to collect section");
    await c.ctx.close();
  });

  // ── 6 Challenges ──
  await step("34-board", async () => {
    const c = await open("member", "/leaderboard", '[data-screen="nav_leaderboard"][data-state="ready"]');
    await save(c.page, "34-leaderboard", "Leaderboard: the categories as a segmented control, rows with rank tiers");
    await toTop(c.page, c.page.locator(".board-button").first(), 160);
    await save(c.page, "35-leaderboard-tiers", "Leaderboard scrolled: a line where the list steps into each rank tier");
    await c.page.locator(".board-button", { hasText: "Kai" }).first().click();
    await dialog(c.page).waitFor();
    await c.page.waitForTimeout(700);
    await save(c.page, "36-rank-modal", "Kai's rank card: fits its frame, with Challenge to a singles game (1v1) and Team up at its foot");
    await dialog(c.page).getByRole("button", { name: /singles game/ }).first().click();
    await c.page.waitForTimeout(600);
    await save(c.page, "37-singles-confirm", "The singles challenge confirmation: you vs Kai, Singles · 1v1, the rules, a note, Send");
    await c.ctx.close();
  });
  await step("38-arena", async () => {
    const c = await open("player", "/arena", '[data-screen="nav_arena"][data-state="ready"]');
    const mine = c.page.getByRole("button", { name: "Mine" });
    if (await mine.count()) await mine.first().click();
    await c.page.waitForTimeout(500);
    const card = c.page.locator(".challenge-invite");
    if (await card.count()) await toTop(c.page, card, 140);
    await save(c.page, "38-arena-receiver", "Pete's Arena: Mia's singles challenge with Accept / Decline");
    await c.ctx.close();
  });
  await step("38b-arena", async () => {
    const c = await open("player", "/arena", '[data-screen="nav_arena"][data-state="ready"]');
    await save(c.page, "38b-arena-receiver-top", "Pete's Arena, top: Kai's team-up request (Accept / Not now) above his challenges");
    await c.ctx.close();
    const m = await open("player", `/community/people/${tokens.member.publicId}`, null);
    await m.page.waitForTimeout(800);
    await save(m.page, "38c-profile-singles-incoming", "Pete on Mia's profile: her singles challenge waiting, with Accept / Decline");
    await m.ctx.close();
  });
  await step("39-teamup", async () => {
    const c = await open("player", `/community/people/${tokens.kai.publicId}`, null);
    await c.page.waitForTimeout(800);
    await save(c.page, "39-teamup-received", "Pete on Kai's profile: Kai asked to team up (Accept / Decline)");
    await c.ctx.close();
    const k = await open("kai", `/community/people/${tokens.player.publicId}`, null);
    await k.page.waitForTimeout(800);
    await save(k.page, "40-teamup-pending", "Kai on Pete's profile: the team-up request pending, with Take it back");
    await k.ctx.close();
  });
  await step("41-inbox", async () => {
    const c = await open("player", "/inbox", null);
    const notices = c.page.getByRole("button", { name: "Notifications" });
    if (await notices.count()) await notices.first().click();
    await settle(c.page, 600);
    await save(c.page, "41-inbox-notices", "Pete's Inbox: the singles challenge and the team-up request notices");
    await c.ctx.close();
  });
  await step("42-profile", async () => {
    const c = await open("member", `/community/people/${tokens.nia.publicId}`, null);
    await c.page.waitForTimeout(800);
    await save(c.page, "42-social-profile", "Another player's (Nia's) profile with Challenge to a singles game (1v1) and Team up");
    await c.ctx.close();
  });
}
