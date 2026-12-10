// The app restructure's flows, driven in a real browser (docs/design/app-restructure): Home's calendar opening inside
// Next up, Community's tabs by keyboard, the picture to the profile and its tabs, Me to My stats and back, and the
// person's own listings. Against the app the shots script serves:
//
//   SHOTS_SERVE=1 node tests/e2e/restructure-shots.mjs &     (writes dist-shots/serve.json and keeps running)
//   node tests/e2e/restructure-flows.mjs
//
// Prints one line per check (ok / FAIL) and exits 1 when any failed.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { storePhotos } from "./restructure-seed.mjs";

const APP_DIR = path.resolve(import.meta.dirname, "..", "..");
const info = JSON.parse(readFileSync(process.argv[2] ?? path.join(APP_DIR, "dist-shots", "serve.json"), "utf8"));
const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch();
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `  (${detail})` : ""}`);
};

async function session(viewport = { width: 390, height: 844 }, lang = "en") {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, serviceWorkers: "block", locale: "en-NZ", timezoneId: "Pacific/Auckland" });
  await storePhotos(context);
  await context.addInitScript(([t, l]) => {
    if (!sessionStorage.getItem("e2e-seeded")) {
      localStorage.setItem("lp.token", t);
      localStorage.setItem("lp.lang", l);
      localStorage.setItem("luvallplay.navV2", "1");
      sessionStorage.setItem("e2e-seeded", "1");
    }
  }, [info.tokens.member.token, lang]);
  const page = await context.newPage();
  page.on("pageerror", (e) => check(`no page error: ${String(e).slice(0, 120)}`, false));
  return { context, page };
}
const settle = async (page) => {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(350);
};
const at = (page) => new URL(page.url()).pathname + new URL(page.url()).search;
const box = async (page, sel) => page.locator(sel).first().boundingBox();
const lit = (page) => page.evaluate(() => document.querySelector('.shell-nav [aria-current="page"]')?.getAttribute("href") ?? null);

try {
  // ── Home: the calendar opens inside Next up ──
  {
    const { context, page } = await session();
    await page.goto(`${info.app}/home`);
    await page.waitForSelector('[data-screen="nav_home"][data-state="ready"]');
    await settle(page);
    const hero = await box(page, ".next-up");
    check("Home: Next up is compact", hero.height <= 230, `${Math.round(hero.height)}px tall`);
    const toggle = page.locator(".next-cal-toggle");
    check("Home: the calendar starts closed", (await toggle.getAttribute("aria-expanded")) === "false" && !(await page.locator(".next-cal").isVisible()));
    const t = await box(page, ".next-cal-toggle");
    check("Home: the calendar button is 44px tall", t.height >= 44, `${Math.round(t.height)}px`);
    const cant = await box(page, ".next-cant");
    check("Home: Can't make it has a 44px target (its own height and the 4px above and below)", cant.height + 8 >= 44, `${Math.round(cant.height)}px + 8`);
    await toggle.focus();
    await page.keyboard.press("Enter");
    await settle(page);
    check("Home: Enter opens it, and the button says so", (await toggle.getAttribute("aria-expanded")) === "true" && (await page.locator(".next-cal .cal-card").isVisible()));
    check("Home: the button names the region it opens", (await toggle.getAttribute("aria-controls")) === (await page.locator(".next-cal").getAttribute("id")));
    check("Home: the week and list switch is still there", (await page.locator(".next-cal .cal-views button").count()) === 2);
    check("Home: the focus stays on the button", await page.evaluate(() => document.activeElement?.classList.contains("next-cal-toggle")));
    await page.reload();
    await page.waitForSelector('[data-screen="nav_home"][data-state="ready"]');
    await settle(page);
    check("Home: open is remembered on the device", (await page.locator(".next-cal-toggle").getAttribute("aria-expanded")) === "true");
    await page.locator(".next-cal-toggle").click();
    check("Home: a tap closes it again", (await page.locator(".next-cal-toggle").getAttribute("aria-expanded")) === "false" && !(await page.locator(".next-cal").isVisible()));
    check("Home: no shortcut tiles, no club shop strip", (await page.locator(".quick-links, .shop-strip, .club-shortcuts").count()) === 0);
    {
      // The posts that involve this person, five at most (the seed gives Mia two of her own).
      const shown = await page.locator('[data-testid="feed-preview"] .feed-post').count();
      check("Home: Community highlights show the posts that involve me, five at most", shown >= 2 && shown <= 5, `${shown} shown`);
    }
    check("Home: Marketplace highlights show six listings at most", (await page.locator('[data-testid="market-preview"] .market-tile').count()) === 6);
    check("Home: the page does not scroll sideways", await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    await page.locator('[data-testid="market-preview"] .card-head a').click();
    await page.waitForURL("**/market");
    await settle(page);
    check("Home: Show all opens Community's Marketplace tab", (await page.locator('[role="tab"][aria-selected="true"]').getAttribute("id")) === "community-tab-marketplace" && (await lit(page)) === "/community");
    await context.close();
  }

  // ── Community: the tabs, by keyboard ──
  {
    const { context, page } = await session();
    await page.goto(`${info.app}/home`);
    await page.waitForSelector('[data-screen="nav_home"][data-state="ready"]');
    await page.locator('.shell-nav a[href="/community"]').click();
    await page.waitForSelector('[role="tablist"]');
    await settle(page);
    const depth = await page.evaluate(() => history.length);
    check("Community: a tablist of two tabs, Posts chosen", (await page.locator('[role="tablist"] [role="tab"]').count()) === 2 && (await page.locator('[role="tab"][aria-selected="true"]').getAttribute("id")) === "community-tab-posts");
    check("Community: the panel is named by its tab", (await page.locator('[role="tabpanel"]').getAttribute("aria-labelledby")) === "community-tab-posts");
    check("Community: only the chosen tab is a Tab stop", (await page.locator('[role="tab"][tabindex="0"]').count()) === 1);
    const tab = await box(page, '[role="tab"]');
    check("Community: a tab is 44px tall", tab.height >= 44, `${Math.round(tab.height)}px`);
    const me = await box(page, ".hub-me");
    const h1 = await box(page, ".hub-title h1");
    check("Community: the picture is a 44px target on the title's centre line", me.width >= 44 && me.height >= 44 && Math.abs(me.y + me.height / 2 - (h1.y + h1.height / 2)) <= 2, `${Math.round(me.width)}x${Math.round(me.height)}, centres ${Math.round(me.y + me.height / 2)} and ${Math.round(h1.y + h1.height / 2)}`);
    check("Community: the picture is named My profile", (await page.locator(".hub-me").getAttribute("aria-label")) === "My profile");
    await page.locator("#community-tab-posts").focus();
    await page.keyboard.press("ArrowRight");
    await page.waitForURL("**/market");
    await settle(page);
    check("Community: Right arrow moves to Marketplace, in the address", at(page) === "/market" && (await page.locator('[role="tab"][aria-selected="true"]').getAttribute("id")) === "community-tab-marketplace");
    check("Community: the focus stays on the tab", (await page.evaluate(() => document.activeElement?.id)) === "community-tab-marketplace");
    check("Community: the tab bar keeps Community lit", (await lit(page)) === "/community");
    check("Community: no Back on the Marketplace tab", (await page.locator(".head-back").count()) === 0);
    check("Community: the Marketplace keeps Sell something and My listings", (await page.locator('[role="tabpanel"] a[href="/market/new"]').count()) >= 1 && (await page.locator('[role="tabpanel"] a[href="/market/mine"]').count()) === 1);
    await page.keyboard.press("Home");
    await page.waitForURL("**/community");
    await settle(page);
    check("Community: Home key returns to Posts", at(page) === "/community" && (await page.evaluate(() => document.activeElement?.id)) === "community-tab-posts");
    await page.keyboard.press("End");
    await page.waitForURL("**/market");
    await settle(page);
    await page.keyboard.press("ArrowLeft");
    await page.waitForURL("**/community");
    await settle(page);
    check("Community: End and Left arrow work too", at(page) === "/community");
    check("Community: switching tabs adds no step to the history", (await page.evaluate(() => history.length)) === depth, `${await page.evaluate(() => history.length)} against ${depth}`);
    await page.reload();
    await page.waitForSelector('[role="tablist"]');
    check("Community: a reload stays on the tab", at(page) === "/community");

    // The picture → the profile → its tabs.
    await page.locator(".hub-me").click();
    await page.waitForURL("**/community/people/**");
    await settle(page);
    check("Profile: the picture opens the person's own profile", at(page) === `/community/people/${info.ids.me}`);
    check("Profile: tabs Posts and Listings", (await page.locator('[role="tablist"] [role="tab"]').allInnerTexts()).join("|") === "Posts|Listings");
    check("Profile: all of the person's posts", (await page.locator('[role="tabpanel"] .social-posts > *').count()) >= 2);
    await page.locator("#profile-tab-listings").click();
    await page.waitForURL("**tab=listings");
    await settle(page);
    check("Profile: Listings is in the address", at(page).endsWith("?tab=listings"));
    check("Profile: everything for sale now, then what is over", (await page.locator('[data-testid="mine-list"] section:has(.mine-list-head)').first().locator(".mine-row").count()) === 3 && (await page.locator(".mine-ended .mine-row").count()) === 2);
    await page.reload();
    await page.waitForSelector('[data-testid="mine-list"]');
    check("Profile: a reload stays on Listings", (await page.locator('[role="tab"][aria-selected="true"]').getAttribute("id")) === "profile-tab-listings");
    await page.locator(".head-back").click();
    await page.waitForURL("**/community");
    check("Profile: Back returns to Community", at(page) === "/community");

    // A deep link to My listings: Back leads to the Marketplace tab.
    await page.goto(`${info.app}/market/mine`);
    await page.waitForSelector('[data-screen="nav_market"][data-state="ready"]');
    check("My listings: the old address still opens it, under Community", (await lit(page)) === "/community");
    await page.locator(".head-back").click();
    await page.waitForURL("**/market");
    await settle(page);
    check("My listings: Back from a link from outside leads to the Marketplace tab", at(page) === "/market" && (await page.locator('[role="tab"][aria-selected="true"]').getAttribute("id")) === "community-tab-marketplace");
    await page.goto(`${info.app}/market/${info.ids.listing}`);
    await page.waitForSelector('[data-screen="nav_market"]');
    check("A listing's address still opens it", at(page) === `/market/${info.ids.listing}` && (await lit(page)) === "/community");
    await context.close();
  }

  // ── Me: My stats and back; the listings ──
  {
    const { context, page } = await session();
    await page.goto(`${info.app}/me`);
    await page.waitForSelector('[data-screen="nav_profile"]');
    await settle(page);
    check("Me: tabs Overview, Posts, Listings", (await page.locator('[role="tablist"] [role="tab"]').allInnerTexts()).join("|") === "Overview|Posts|Listings");
    check("Me: no stats on Me itself", (await page.locator('[data-screen="nav_player"]').count()) === 0);
    check("Me: Club pages lead to the club's membership and shop", (await page.locator('.club-pages a[href="/c/three-wolves/about"]').count()) === 1 && (await page.locator('.club-pages a[href="/c/three-wolves/shop"]').count()) === 1);
    await page.locator('[data-entry="stats"]').click();
    await page.waitForURL("**/me/stats");
    await page.waitForSelector('[data-screen="nav_player"][data-state="ready"]');
    check("Me: My stats opens its own page, Me still lit", at(page) === "/me/stats" && (await lit(page)) === "/me" && (await page.locator("h1").first().innerText()) === "My stats");
    await page.locator(".head-back").click();
    await page.waitForURL("**/me");
    check("Me: Back returns to Me", at(page) === "/me");
    await page.locator("#me-tab-overview").focus();
    await page.keyboard.press("ArrowRight");
    await page.waitForURL("**tab=posts");
    await settle(page);
    check("Me: Right arrow moves to Posts, the person's own", (await page.locator('[data-testid="my-posts"] .social-posts > *').count()) >= 2 && (await page.evaluate(() => document.activeElement?.id)) === "me-tab-posts");
    await page.keyboard.press("ArrowRight");
    await page.waitForURL("**tab=listings");
    await settle(page);
    const rows = page.locator('[data-testid="mine-list"] section:has(.mine-list-head)').first().locator(".mine-row");
    check("Me: Listings shows every current listing (active and reserved)", (await rows.count()) === 3 && (await page.locator('.mine-row[data-status="committed"]').count()) === 1);
    check("Me: each has a photo, a price and where it stands", (await rows.first().locator("img").count()) === 1 && (await rows.first().locator(".market-price").count()) === 1 && (await rows.first().locator(".status").count()) === 1);
    check("Me: a buyer waiting is said in words", (await page.locator(".mine-row-waiting").first().innerText()).includes("buyer"));
    const row = await box(page, ".mine-row");
    check("Me: a listing's row is 44px and more", row.height >= 44, `${Math.round(row.height)}px`);
    check("Me: the way to manage them", (await page.locator('[data-testid="mine-list-manage"]').getAttribute("href")) === "/market/mine");
    const first = await rows.first().getAttribute("data-listing");
    await rows.first().click();
    await page.waitForURL(`**/market/${first}`);
    check("Me: a row opens its listing", at(page) === `/market/${first}`);
    await page.locator(".head-back").click();
    await page.waitForURL("**tab=listings");
    check("Me: Back returns to the Listings tab", at(page) === "/me?tab=listings");
    for (const [from, to] of [["/player", "/me/stats"], ["/me#stats", "/me/stats"], ["/profile", "/me"]]) {
      await page.goto(`${info.app}${from}`);
      await page.waitForURL(`**${to}`);
      check(`Old address ${from} lands on ${to}`, at(page) === to);
    }
    await context.close();
  }
} finally {
  await browser.close();
}
console.log(failed ? `\n${failed} FAILED` : "\nALL FLOWS PASSED");
process.exit(failed ? 1 : 0);
