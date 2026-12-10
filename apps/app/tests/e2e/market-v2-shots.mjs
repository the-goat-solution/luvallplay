// Screenshots of Marketplace v2's screens and states, from the running harness (market-v2-serve.mjs, freshly
// seeded: the pictures show the seeded sales as they stand). Into docs/design/marketplace-v2-ui/after/ as
// <screen>-<size>-<scheme>-<lang>.png: phone 390 and tablet 1024 in light and dark, English and Vietnamese; 320 and
// 1600 in light English. Compress afterwards (scripts in the report). SHOTS=browse,viewer takes some of them.
//
//   MARKET_V2_STATE=/tmp/state.json node tests/e2e/market-v2-shots.mjs
import { mkdirSync } from "node:fs";
import path from "node:path";
import { ROOT, SIZES, chromium, connectDb, contextAs, open, png, settle, state } from "./market-v2-lib.mjs";

const OUT = process.env.SHOTS_OUT ?? path.join(ROOT, "docs", "design", "marketplace-v2-ui", "after");
mkdirSync(OUT, { recursive: true });
const ONLY = (process.env.SHOTS ?? "").split(",").filter(Boolean);
const L = state.listings;
const db = await connectDb();
const browser = await chromium.launch();

const VARIANTS = [
  ...["phone", "tablet"].flatMap((size) => ["light", "dark"].flatMap((scheme) => ["en", "vi"].map((lang) => ({ size, scheme, lang })))),
  { size: "small", scheme: "light", lang: "en" },
  { size: "wide", scheme: "light", lang: "en" },
];
const NAME = { phone: "390", tablet: "1024", small: "320", wide: "1600" };

/** The whole page: the window grows to what the screen holds (the shell scrolls inside itself). */
async function whole(page, size) {
  const height = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.querySelector(".shell-main")?.scrollHeight ?? 0));
  await page.setViewportSize({ width: SIZES[size].width, height: Math.min(4200, Math.max(SIZES[size].height, height + 140)) });
  await page.waitForTimeout(350);
}
const tab = (page, n) => page.locator("nav.segmented button").nth(n).click();
const type = async (page, text) => {
  await page.locator('[data-testid="market-search"] input').fill(text);
  await page.waitForTimeout(500);
  await settle(page);
};

// name: [who, address, ready selector, steps before the picture, { window: keep the window's size (dialogs), store }]
const SCREENS = {
  browse: ["member", "/market", ".market-tile"],
  "search-results": ["member", "/market?q=yonex%20under%20200", '[data-testid="market-search-said"]'],
  "search-place": ["member", "/market", ".market-tile", (p) => type(p, "da nang")],
  "search-empty": ["member", "/market?q=carbon%20kayak%20under%205", '[data-testid="market-empty"]'],
  "search-short": ["member", "/market?q=%C3%A1o", '[data-testid="market-empty"]'],
  "listing-gallery": ["member", `/market/${L.bundle}`, '[data-testid="market-gallery"]'],
  "listing-one-photo": ["member", `/market/${L.grips}`, '[data-testid="market-gallery"]'],
  viewer: ["member", `/market/${L.bundle}`, '[data-testid="market-gallery"]', async (p) => {
    await p.locator(".market-thumb").nth(2).click();
    await p.waitForTimeout(600);
    await p.locator(".market-photo-slide").nth(2).click();
    await p.waitForSelector("dialog.photo-viewer[open]");
    await p.waitForTimeout(500);
  }, { window: true }],
  "viewer-zoomed": ["member", `/market/${L.bundle}`, '[data-testid="market-gallery"]', async (p) => {
    await p.locator(".market-photo-slide").first().click();
    await p.waitForSelector("dialog.photo-viewer[open]");
    await p.keyboard.press("+");
    await p.keyboard.press("+");
    await p.waitForTimeout(500);
  }, { window: true }],
  "trade-confirm": ["player", `/market/${L.soldTube}`, '[data-testid="trade-panel"]'],
  "trade-dispute-ask": ["player", `/market/${L.soldTube}`, '[data-testid="trade-panel"]', async (p) => {
    await p.locator('[data-testid="trade-dispute"]').click();
    await p.waitForSelector("dialog[open]");
    await p.waitForTimeout(400);
  }, { window: true }],
  "trade-awaiting-seller": ["member", `/market/${L.soldTube}`, '[data-testid="trade-panel"]'],
  "trade-rate": ["coach", `/market/${L.soldShirt}`, '[data-testid="trade-panel"]'],
  "rate-form": ["coach", `/market/${L.soldShirt}`, '[data-testid="trade-panel"]', async (p) => {
    await p.locator('[data-testid="trade-rate"]').click();
    await p.waitForSelector('[data-testid="rate-form"]');
    await p.locator(".stars-input-star").nth(3).click();
    await p.locator('[data-testid="rate-form"] textarea').fill("Shirt as described.");
    await p.waitForTimeout(400);
  }, { window: true }],
  "rate-form-error": ["coach", `/market/${L.soldShirt}`, '[data-testid="trade-panel"]', async (p) => {
    await p.locator('[data-testid="trade-rate"]').click();
    await p.waitForSelector('[data-testid="rate-form"]');
    await p.locator('[data-testid="rate-send"]').click();
    await p.waitForTimeout(400);
  }, { window: true }],
  "trade-rated-blind": ["player", `/market/${L.soldShirt}`, '[data-testid="trade-panel"]'],
  "trade-both-rated": ["member", `/market/${L.soldRacquet}`, '[data-testid="trade-panel"]'],
  "trade-disputed": ["player", `/market/${L.soldBag}`, '[data-testid="trade-panel"]'],
  "seller-page": ["member", `/market?seller=${state.members.coach}`, '[data-testid="seller-head"][data-state="ready"]', async (p) => {
    await p.locator('[data-testid="seller-ratings-toggle"]').click();
    await p.waitForSelector('[data-testid="ratings-list"][data-state="ready"]');
    await settle(p);
  }],
  "profile-other": ["member", `/community/people/${state.social.coach}?tab=listings`, '[data-testid="member-market"][data-state="ready"]'],
  "my-listings": ["member", "/market/mine", '[data-testid="my-ratings"]'],
  "me-listings": ["member", "/me?tab=listings", '[data-testid="my-ratings"]'],
  "form-new": ["coach", "/market/new", '[data-testid="form-rules"]', async (p) => {
    await p.locator('[data-testid="market-photo-library"]').setInputFiles(Array.from({ length: 4 }, (_, i) => png(i)));
    await p.waitForFunction(() => document.querySelectorAll('.market-form-photo[data-state="approved"]').length === 4, null, { timeout: 30_000 });
    await p.locator('[data-field="title"]').fill("Ashaway string reel, 200 m, half used");
    await p.locator('[data-field="price"]').fill("35");
    await settle(p);
  }, { store: true }],
  "form-delivery-needed": ["coach", "/market/new", '[data-testid="form-rules"]', async (p) => {
    await p.locator('[data-testid="market-photo-library"]').setInputFiles([png(7)]);
    await p.waitForFunction(() => document.querySelectorAll('.market-form-photo[data-state="approved"]').length === 1, null, { timeout: 30_000 });
    await p.locator('[data-field="title"]').fill("Ashaway string reel, 200 m, half used");
    await p.locator('[data-field="price"]').fill("35");
    await p.locator('[data-field="category"]').selectOption("strings_grips");
    await p.locator('[data-field="condition"]').selectOption("good");
    for (const o of ["pickup", "meetup"]) await p.locator(`.check-row[data-delivery="${o}"] input`).uncheck();
    await p.locator('form .actions button[type="submit"]').click();
    await p.waitForTimeout(500);
  }, { store: true }],
  "form-edit-warning": ["admin", `/market/${L.bundle}`, '[data-testid="market-edit"]', async (p) => {
    await p.locator('[data-testid="market-edit"]').click();
    await p.waitForSelector('[data-testid="form-edit-terms"]');
    await p.locator('.check-row[data-delivery="delivery"] input').uncheck();
    await p.waitForSelector('[data-testid="form-delivery-terms"]');
    await p.locator('[data-testid="form-delivery-terms"]').scrollIntoViewIfNeeded();
  }],
  "inbox-notices": ["player", "/inbox", "nav.segmented button", async (p) => {
    await tab(p, 0);
    await p.waitForSelector(".notice-feed");
    await settle(p);
  }],
};

let made = 0;
const problems = [];
for (const [name, [who, address, ready, steps, opts = {}]] of Object.entries(SCREENS)) {
  if (ONLY.length && !ONLY.includes(name)) continue;
  for (const v of VARIANTS) {
    const context = await contextAs(browser, who, { ...v, store: opts.store ? db : undefined });
    const page = await context.newPage();
    page.on("pageerror", (e) => problems.push(`${name} ${v.size} ${v.lang}: ${String(e).slice(0, 160)}`));
    try {
      if (opts.store) await page.addInitScript(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("market.draft")) localStorage.removeItem(k); });
      await open(page, address, ready);
      if (!opts.window) await whole(page, v.size);
      if (steps) await steps(page);
      if (!opts.window) await whole(page, v.size);
      await page.screenshot({ path: path.join(OUT, `${name}-${NAME[v.size]}-${v.scheme}-${v.lang}.png`) });
      made++;
    } catch (e) {
      problems.push(`${name} ${v.size} ${v.scheme} ${v.lang}: ${String(e).slice(0, 200)}`);
    }
    await context.close();
  }
  console.log(`${name}: done`);
}
await db.end();
await browser.close();
console.log(`${made} pictures in ${OUT}${problems.length ? `\nproblems:\n${problems.join("\n")}` : ""}`);
process.exit(problems.length ? 1 : 0);
