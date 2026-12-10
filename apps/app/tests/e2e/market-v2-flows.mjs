// Marketplace v2's screens, driven in a real browser against the running harness (market-v2-serve.mjs), as a
// person would use them. Each step is a check; a failure is printed and the run goes on, and the exit code is the
// number that failed. It changes the seeded data (confirms a sale, rates, disputes, lists an item), so start the
// harness afresh before each run. FLOWS=search,photos,… runs some of them.
//
//   MARKET_V2_STATE=/tmp/state.json node tests/e2e/market-v2-flows.mjs
//
// The flows:
//   search    one field: a name, a town, a price; debounce; clear; empty and too-short states; filters kept; address
//   cards     a tile's rating, delivery icons and photo count
//   photos    the gallery (arrows, counter, thumbnails), the full-screen viewer with a mouse (wheel, + −, drag,
//             arrows, Escape, focus kept in and put back) and with touch (double-tap, pinch, pan), reduced motion
//   trade     premature rating blocked; the buyer confirms; rates (validation, contact details refused); blind until
//             the seller rates; both public; a rating reported; the summary on the seller's page
//   blind     one side rated: the other sees that, not what; the writer changes theirs within the day
//   dispute   accept a buyer and mark sold in My listings; the buyer says it didn't happen; nobody rates
//   form      ten photos (more are left out), make cover, move, remove; delivery options needed; listed; edit warns
//   profiles  another member's profile (ratings, listings tab), one's own (ratings, bought), Me's Listings tab
//   inbox     the four trade notices, each with its icon, each opening the listing
//   errors    a failed load offers Try again; a failed confirm says so and changes nothing; legacy navigation
import { call, chromium, connectDb, contextAs, open, png, settle, state } from "./market-v2-lib.mjs";

const ONLY = (process.env.FLOWS ?? "").split(",").filter(Boolean);
const results = [];
let flow = "";
const check = (name, ok, detail) => {
  results.push({ flow, name, ok: !!ok });
  console.log(`${ok ? "ok  " : "FAIL"} [${flow}] ${name}${ok ? "" : `  → ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};
const L = state.listings;
const browser = await chromium.launch();
const db = await connectDb();
const errors = [];
const watch = (page, tag) => {
  page.on("pageerror", (e) => errors.push(`${tag}: ${String(e).slice(0, 200)}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`${tag}: ${m.text().slice(0, 200)}`); });
};
const as = async (who, opts = {}) => {
  const context = await contextAs(browser, who, opts);
  const page = await context.newPage();
  watch(page, `${flow}/${who}`);
  return { context, page };
};
const text = (page, sel) => page.locator(sel).first().innerText().catch(() => "");
const run = async (name, fn) => {
  if (ONLY.length && !ONLY.includes(name)) return;
  flow = name;
  try {
    await fn();
  } catch (e) {
    check("ran to the end", false, String(e).slice(0, 400));
  }
};
const tiles = (page) => page.locator(".market-grid:not([aria-hidden]) .market-tile");
const searchBox = (page) => page.locator('[data-testid="market-search"] input');
const waitQuiet = async (page) => { await page.waitForTimeout(450); await settle(page); };
const scaleOf = (page) => page.evaluate(() => {
  const img = [...document.querySelectorAll(".photo-viewer .viewer-slide")].find((s) => s.getAttribute("aria-hidden") === "false")?.querySelector("img");
  const m = img && new DOMMatrixReadOnly(getComputedStyle(img).transform);
  return m ? { s: Math.round(m.a * 100) / 100, x: Math.round(m.e), y: Math.round(m.f) } : null;
});

await run("search", async () => {
  const { context, page } = await as("member");
  await open(page, "/market", '[data-screen="nav_market"][data-state="ready"] .market-tile');
  const all = await tiles(page).count();
  check("browse shows every listing for sale", all === 6, all);
  const box = searchBox(page);
  const box44 = await box.evaluate((el) => el.getBoundingClientRect().height);
  check("the field is 44px or taller", box44 >= 44, box44);
  let requests = 0;
  page.on("request", (r) => { if (/\/market\/listings\?/.test(r.url()) && /text=/.test(r.url())) requests++; });
  await box.pressSequentially("yonex", { delay: 40 });
  await waitQuiet(page);
  check("typing searches by itself, once per pause (debounced)", requests === 1, requests);
  check("the search is in the address", new URL(page.url()).searchParams.get("q") === "yonex", page.url());
  const said = await text(page, '[data-testid="market-search-said"]');
  check("what was searched is said back", /yonex/.test(said), said);
  check("the words found are marked in the titles", (await page.locator(".market-tile mark").count()) > 0);
  const found = await tiles(page).count();
  check("only matching listings stay", found > 0 && found < all, found);

  await box.fill("yonex hamilton under 200");
  await waitQuiet(page);
  const said2 = await text(page, '[data-testid="market-search-said"]');
  check("a name, a town and a price together: the price is said back in words", /200 or less/.test(said2), said2);
  check("…and finds Mia's racquet in Hamilton", (await page.locator(`.market-tile[data-listing="${L.racquet}"]`).count()) === 1);

  await box.fill("50-100");
  await waitQuiet(page);
  check("a price range alone", /50 to 100/.test(await text(page, '[data-testid="market-search-said"]')) && (await tiles(page).count()) >= 1, await text(page, '[data-testid="market-search-said"]'));
  await box.fill("$40");
  await waitQuiet(page);
  check("a price with a currency sign", (await page.locator(`.market-tile[data-listing="${L.shoes}"]`).count()) === 1, await tiles(page).count());
  await box.fill("da nang");
  await waitQuiet(page);
  check("a place, accents or not", (await page.locator(`.market-tile[data-listing="${L.bundle}"]`).count()) === 1 && (await tiles(page).count()) === 1);
  check("…marked in the town", /Đà Nẵng/.test(await text(page, ".market-place mark").catch(() => "")) || (await page.locator(".market-place mark").count()) > 0);

  // The clear button.
  const clear = page.locator('[data-testid="market-search-clear"]');
  const size = await clear.evaluate((el) => { const r = el.getBoundingClientRect(); return Math.min(r.width, r.height); });
  check("the clear button is 44px", size >= 44, size);
  await clear.click();
  await waitQuiet(page);
  check("clear empties the field, the address and the list comes back", (await box.inputValue()) === "" && !new URL(page.url()).searchParams.get("q") && (await tiles(page).count()) === all);
  check("…and the field keeps the focus", await box.evaluate((el) => el === document.activeElement));
  check("no clear button while the field is empty", (await clear.count()) === 0);

  // Nothing found: says what was searched, and offers the way out.
  await box.fill("zzzqqq under 5");
  await waitQuiet(page);
  const empty = await text(page, '[data-testid="market-empty"]');
  check("nothing found says what was searched, and how the price was read", /zzzqqq under 5/.test(empty) && /5 or less/.test(empty), empty);
  await page.locator('[data-testid="market-empty-clear"]').click();
  await waitQuiet(page);
  check("its Clear search brings the listings back", (await tiles(page).count()) === all);

  // Only short words: nothing can be searched, and it says why.
  await box.fill("áo");
  await waitQuiet(page);
  check("only short words: it says three letters or more", /three letters/.test(await text(page, '[data-testid="market-empty"]')), await text(page, '[data-testid="market-empty"]'));
  await box.fill("");
  await waitQuiet(page);

  // With a filter.
  await page.locator(".market-filter .chip-button", { hasText: "Shoes" }).click();
  await waitQuiet(page);
  await box.fill("yonex");
  await waitQuiet(page);
  const u = new URL(page.url());
  check("search keeps the category filter (both in the address)", u.searchParams.get("category") === "shoes" && u.searchParams.get("q") === "yonex", page.url());
  const withFilter = await text(page, '[data-testid="market-empty"]').catch(() => "");
  const n = await tiles(page).count();
  check("filtered search: results, or an empty state that offers all categories", n > 0 || /sport and category/.test(withFilter), withFilter);
  // A shared link, and a reload, keep the search.
  await page.reload();
  await page.waitForSelector('[data-testid="market-search"] input');
  await waitQuiet(page);
  check("a reload keeps the search in the field", (await searchBox(page).inputValue()) === "yonex");
  // Enter searches at once.
  await open(page, "/market", ".market-tile");
  requests = 0;
  await searchBox(page).fill("grips");
  await searchBox(page).press("Enter");
  await page.waitForTimeout(150);
  check("Enter searches at once", new URL(page.url()).searchParams.get("q") === "grips", page.url());
  await waitQuiet(page);
  check("…and only once", requests === 1, requests);
  check("a role=search form with a labelled field", (await page.locator('form[role="search"] label').count()) === 1 && !!(await searchBox(page).getAttribute("aria-describedby")));
  await context.close();
});

await run("cards", async () => {
  const { context, page } = await as("member", { lang: "vi" });
  await open(page, "/market", ".market-tile");
  const grips = page.locator(`.market-tile[data-listing="${L.grips}"]`);
  const line = await grips.locator(".rating-line").innerText();
  check("a rated seller's tile shows the average and the count (Vietnamese decimal)", /5,0/.test(line) && /\(1\)/.test(line), line);
  check("…read aloud in full", /người bán/.test(await grips.locator(".rating-line .visually-hidden").innerText()));
  check("an unrated seller's tile says no ratings yet, never 0", /Chưa có đánh giá/.test(await page.locator(`.market-tile[data-listing="${L.shoes}"] .rating-line`).innerText()));
  check("the ways to get it are icons with words for a screen reader", (await grips.locator(".delivery-icons svg").count()) === 1 && /Giao hàng/.test(await grips.locator(".delivery-icons .visually-hidden").innerText()));
  check("the bundle shows three ways and ten photos", (await page.locator(`.market-tile[data-listing="${L.bundle}"] .delivery-icons svg`).count()) === 3 && /10/.test(await page.locator(`.market-tile[data-listing="${L.bundle}"] .market-photo-count`).innerText()));
  const h = await grips.evaluate((el) => el.getBoundingClientRect().height);
  check("a tile is one link, taller than 44px", h >= 44 && (await grips.evaluate((el) => el.tagName)) === "A");
  await context.close();
});

await run("photos", async () => {
  // Desktop: mouse and keyboard.
  const { context, page } = await as("member", { size: "large" });
  await open(page, `/market/${L.bundle}`, '[data-testid="market-gallery"]');
  const count = () => page.locator('[data-testid="gallery-count"] [aria-hidden]').innerText();
  check("the gallery has ten photos and says 1 / 10", (await page.getAttribute('[data-testid="market-gallery"]', "data-photos")) === "10" && (await count()) === "1 / 10", await count());
  check("ten small pictures", (await page.locator(".market-thumb").count()) === 10);
  check("no Previous on the first photo", await page.locator(".market-gallery-prev").isDisabled());
  await page.locator(".market-gallery-next").click();
  await page.waitForTimeout(600);
  check("Next moves to 2 / 10", (await count()) === "2 / 10", await count());
  await page.locator(".market-thumb").nth(6).click();
  await page.waitForTimeout(700);
  check("a small picture jumps to 7 / 10 and is marked current", (await count()) === "7 / 10" && (await page.locator(".market-thumb").nth(6).getAttribute("aria-current")) === "true", await count());
  check("the photos use the full-size address with its size", await page.locator(".market-photo-slide img").first().evaluate((i) => i.getAttribute("width") === "1200" && /market-photos/.test(i.src)));
  // Full screen.
  await page.locator(".market-photo-slide").nth(6).click();
  await page.waitForSelector("dialog.photo-viewer[open]");
  await page.waitForTimeout(400);
  const viewerCount = () => page.locator('[data-testid="viewer-count"]').innerText();
  check("a tap opens the photo full screen on that photo", (await viewerCount()) === "7 / 10", await viewerCount());
  check("it is a modal dialog with a name", await page.evaluate(() => { const d = document.querySelector("dialog.photo-viewer"); return d.matches(":modal") && !!d.getAttribute("aria-label"); }));
  const box = await page.evaluate(() => { const r = document.querySelector("dialog.photo-viewer").getBoundingClientRect(); return [r.width, r.height, innerWidth, innerHeight]; });
  check("it fills the window", box[0] >= box[2] - 1 && box[1] >= box[3] - 1, box);
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(700);
  check("the right arrow goes to the next photo", (await viewerCount()) === "8 / 10", await viewerCount());
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(700);
  check("the left arrow goes back", (await viewerCount()) === "7 / 10", await viewerCount());
  check("the photo starts at fit", (await scaleOf(page))?.s === 1, await scaleOf(page));
  await page.keyboard.press("+");
  await page.waitForTimeout(350);
  const s1 = (await scaleOf(page)).s;
  await page.keyboard.press("+");
  await page.waitForTimeout(350);
  const s2 = (await scaleOf(page)).s;
  check("+ zooms in a step at a time", s1 > 1 && s2 > s1, [s1, s2]);
  await page.keyboard.press("-");
  await page.waitForTimeout(350);
  check("− zooms out a step", (await scaleOf(page)).s < s2);
  await page.keyboard.press("0");
  await page.waitForTimeout(350);
  check("0 goes back to fit", (await scaleOf(page)).s === 1);
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(350);
  const sw = (await scaleOf(page)).s;
  check("the mouse wheel zooms in", sw > 1.5, sw);
  const before = await scaleOf(page);
  await page.mouse.move(640, 400);
  await page.mouse.down();
  await page.mouse.move(540, 340, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const after = await scaleOf(page);
  check("a zoomed photo is dragged with the mouse", after.x < before.x && after.y < before.y, [before, after]);
  await page.mouse.wheel(0, 2000);
  await page.waitForTimeout(350);
  check("the wheel zooms back out to fit, no further", (await scaleOf(page)).s === 1, await scaleOf(page));
  await page.locator(".viewer-zoom").click();
  await page.waitForTimeout(350);
  check("the zoom button zooms in for those who can't pinch", (await scaleOf(page)).s > 1);
  await page.locator(".viewer-zoom").click();
  await page.waitForTimeout(350);
  // Focus stays in the dialog.
  const inside = [];
  for (let i = 0; i < 6; i++) { await page.keyboard.press("Tab"); inside.push(await page.evaluate(() => !!document.activeElement?.closest("dialog.photo-viewer"))); }
  check("Tab keeps the focus inside the viewer", inside.every(Boolean), inside);
  const targets = await page.evaluate(() => [...document.querySelectorAll("dialog.photo-viewer .icon-button")].map((b) => { const r = b.getBoundingClientRect(); return Math.min(r.width, r.height); }));
  check("its buttons are 44px", targets.length === 4 && targets.every((t) => t >= 44), targets);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  check("Escape closes it", (await page.locator("dialog.photo-viewer").count()) === 0);
  check("the focus goes back to the photo that opened it", await page.evaluate(() => document.activeElement?.classList.contains("market-photo-slide") && document.activeElement.getAttribute("data-photo") === "6"));
  // Wide and narrow windows.
  for (const [w, h] of [[1600, 900], [320, 640]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(300);
    await page.locator(".market-photo-slide").nth(await page.evaluate(() => Number(document.querySelector('[data-testid="gallery-count"] [aria-hidden]').textContent.split("/")[0]) - 1)).click();
    await page.waitForSelector("dialog.photo-viewer[open]");
    await page.waitForTimeout(400);
    const fit = await page.evaluate(() => {
      const d = document.querySelector("dialog.photo-viewer").getBoundingClientRect();
      const img = [...document.querySelectorAll(".photo-viewer .viewer-slide")].find((s) => s.getAttribute("aria-hidden") === "false").querySelector("img").getBoundingClientRect();
      const buttons = [...document.querySelectorAll("dialog.photo-viewer .icon-button")].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; });
      return { full: d.width >= innerWidth - 1 && d.height >= innerHeight - 1, inside: img.left >= -1 && img.right <= innerWidth + 1 && img.top >= -1 && img.bottom <= innerHeight + 1 && img.width > 100, buttons, sideways: document.documentElement.scrollWidth > innerWidth + 1 };
    });
    check(`at ${w}px the viewer fills the window, the photo is whole and the buttons are on screen`, fit.full && fit.inside && fit.buttons && !fit.sideways, fit);
    await page.locator(".viewer-close").click();
    await page.waitForTimeout(300);
  }
  await context.close();

  // A phone: touch.
  const phone = await as("member", { size: "phone", touch: true });
  const p = phone.page;
  await open(p, `/market/${L.bundle}`, '[data-testid="market-gallery"]');
  // A swipe on the gallery moves to the next photo (the strip scrolls and snaps).
  await p.locator(".market-photos").evaluate((el) => el.scrollTo({ left: el.clientWidth * 2 }));
  await p.waitForTimeout(600);
  check("swiping the gallery moves the counter", (await p.locator('[data-testid="gallery-count"] [aria-hidden]').innerText()) === "3 / 10");
  await p.locator(".market-photo-slide").nth(2).tap();
  await p.waitForSelector("dialog.photo-viewer[open]");
  await p.waitForTimeout(500);
  check("a tap opens the viewer on a phone, full screen (not a sheet)", await p.evaluate(() => { const r = document.querySelector("dialog.photo-viewer").getBoundingClientRect(); return r.top <= 0 && r.height >= innerHeight - 1 && r.width >= innerWidth - 1; }));
  const cdp = await phone.context.newCDPSession(p);
  const touch = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  // Double-tap.
  for (let i = 0; i < 2; i++) { await touch("touchStart", [[195, 420]]); await touch("touchEnd", []); await p.waitForTimeout(90); }
  await p.waitForTimeout(450);
  const dt = await scaleOf(p);
  check("a double-tap zooms in", dt?.s > 2, dt);
  // Pan while zoomed.
  await touch("touchStart", [[195, 420]]);
  for (let i = 1; i <= 6; i++) await touch("touchMove", [[195 - i * 12, 420 - i * 10]]);
  await touch("touchEnd", []);
  await p.waitForTimeout(350);
  const panned = await scaleOf(p);
  check("a zoomed photo pans with one finger", panned.s === dt.s && (panned.x !== dt.x || panned.y !== dt.y), [dt, panned]);
  check("…and the viewer stays on the same photo", (await p.locator('[data-testid="viewer-count"]').innerText()) === "3 / 10");
  for (let i = 0; i < 2; i++) { await touch("touchStart", [[195, 420]]); await touch("touchEnd", []); await p.waitForTimeout(90); }
  await p.waitForTimeout(450);
  check("a second double-tap goes back to fit", (await scaleOf(p)).s === 1, await scaleOf(p));
  // Pinch.
  await touch("touchStart", [[165, 420], [225, 420]]);
  for (let i = 1; i <= 8; i++) await touch("touchMove", [[165 - i * 10, 420], [225 + i * 10, 420]]);
  await p.waitForTimeout(100);
  const pinched = await scaleOf(p);
  await touch("touchEnd", []);
  await p.waitForTimeout(350);
  check("a pinch zooms in", pinched?.s > 1.8, pinched);
  await touch("touchStart", [[85, 420], [305, 420]]);
  for (let i = 1; i <= 8; i++) await touch("touchMove", [[85 + i * 12, 420], [305 - i * 12, 420]]);
  await touch("touchEnd", []);
  await p.waitForTimeout(450);
  check("a pinch in goes back to fit, never smaller", (await scaleOf(p)).s === 1, await scaleOf(p));
  await p.locator(".viewer-close").tap();
  await p.waitForTimeout(300);
  check("the close button closes it", (await p.locator("dialog.photo-viewer").count()) === 0);
  await phone.context.close();

  // Reduced motion: no smooth scrolling, no transitions on the photo.
  const calm = await as("member", { size: "phone", reducedMotion: true });
  await open(calm.page, `/market/${L.bundle}`, '[data-testid="market-gallery"]');
  await calm.page.locator(".market-gallery-next").click();
  await calm.page.waitForTimeout(80);
  check("with reduced motion the next photo is there at once", (await calm.page.locator(".market-photos").evaluate((el) => Math.round(el.scrollLeft / el.clientWidth))) === 1);
  await calm.page.locator(".market-photo-slide").nth(1).click();
  await calm.page.waitForSelector("dialog.photo-viewer[open]");
  check("…and the viewer's photo has no transition, the dialog no animation", await calm.page.evaluate(() => {
    const img = document.querySelector(".photo-viewer .viewer-slide img");
    const d = document.querySelector("dialog.photo-viewer");
    return parseFloat(getComputedStyle(img).transitionDuration) === 0 && getComputedStyle(d).animationName === "none";
  }));
  await calm.context.close();

  // One photo: no arrows, no counter, no thumbnails.
  const one = await as("member");
  await open(one.page, `/market/${L.grips}`, '[data-testid="market-gallery"]');
  check("a single photo has no arrows, counter or small pictures", (await one.page.locator(".market-gallery-nav, .market-thumb, [data-testid='gallery-count']").count()) === 0);
  check("the listing shows how the buyer gets it", /Delivery/.test(await text(one.page, '[data-testid="delivery-chips"]')) && (await one.page.locator(".delivery-chip").count()) === 1);
  check("…and the seller's rating, with the way to their listings and ratings", /5\.0/.test(await text(one.page, '[data-testid="market-seller"]')) && (await one.page.locator('[data-testid="market-seller-link"]').count()) === 1, await text(one.page, '[data-testid="market-seller"]'));
  check("a delivered item's safety notice says to pay on arrival", /never in advance/.test(await text(one.page, '[data-testid="market-unverified"]')));
  await one.context.close();
});

await run("trade", async () => {
  const tradeId = state.trades.awaiting;
  // Premature: the server refuses a rating before the buyer confirms, and the screen offers none.
  const early = await call("POST", `/market/trades/${tradeId}/rating`, "player", { stars: 5 });
  check("the server refuses a rating before the trade is complete (409 not_open)", early.status === 409 && early.json.error === "not_open", early);
  const earlySeller = await call("POST", `/market/trades/${tradeId}/rating`, "member", { stars: 5 });
  check("…from the seller too", earlySeller.status === 409, earlySeller);

  const seller = await as("member");
  await open(seller.page, `/market/${L.soldTube}`, '[data-testid="trade-panel"]');
  check("the seller sees they wait for the buyer, with no way to rate yet", (await seller.page.getAttribute('[data-testid="trade-panel"]', "data-step")) === "awaiting" && (await seller.page.locator('[data-testid="trade-rate"]').count()) === 0);
  check("…and the blind rule in plain words", /Ratings show once both of you have rated, or after 30 days\./.test(await text(seller.page, '[data-testid="trade-panel"]')), await text(seller.page, '[data-testid="trade-panel"]'));

  const buyer = await as("player");
  await open(buyer.page, `/market/${L.soldTube}`, '[data-testid="trade-panel"]');
  const panel = buyer.page.locator('[data-testid="trade-panel"]');
  check("the buyer is asked: Did you get it?", (await panel.getAttribute("data-step")) === "confirm" && /Did you get it\?/i.test(await panel.innerText()), await panel.innerText());
  check("no Rate button before confirming", (await buyer.page.locator('[data-testid="trade-rate"]').count()) === 0);
  check("the sale's block is the first thing on the page (the notification lands on it)", await buyer.page.evaluate(() => { const t = document.querySelector('[data-testid="trade-panel"]').getBoundingClientRect(); const g = document.querySelector('[data-testid="market-gallery"]').getBoundingClientRect(); return t.top < g.top && t.top < innerHeight; }));
  await buyer.page.locator('[data-testid="trade-confirm"]').click();
  await buyer.page.waitForSelector('[data-testid="trade-panel"][data-step="rate"]');
  check("Yes, I got it: the sale is complete and rating opens", /Rate Mia Member/.test(await panel.innerText()), await panel.innerText());
  check("…with a line that says so", /sale is complete/.test(await text(buyer.page, '[data-testid="trade-panel"] [role="status"]')));
  // The rating form.
  await buyer.page.locator('[data-testid="trade-rate"]').click();
  await buyer.page.waitForSelector('[data-testid="rate-form"]');
  const dialog = buyer.page.locator("dialog[open]");
  check("the rating form is a modal dialog with a name", await dialog.evaluate((d) => d.matches(":modal") && /Rate Mia Member/.test(d.getAttribute("aria-label"))));
  check("it says the blind rule", /once both of you have rated, or after 30 days/.test(await text(buyer.page, '[data-testid="rate-blind"]')));
  await buyer.page.locator('[data-testid="rate-send"]').click();
  check("no stars: it says to choose, as an alert under the stars", /Choose 1 to 5 stars/.test(await text(buyer.page, '[data-testid="rate-form"] [role="alert"]')) && (await buyer.page.locator(".stars-input").getAttribute("aria-invalid")) === "true");
  // Stars by keyboard: a radio group.
  await buyer.page.locator(".stars-input input").first().focus();
  await buyer.page.keyboard.press("ArrowRight");
  await buyer.page.keyboard.press("ArrowRight");
  await buyer.page.keyboard.press("ArrowRight");
  check("the stars are a radio group: arrow keys choose (4 stars)", (await buyer.page.locator(".stars-input input:checked").getAttribute("value")) === "4" && (await buyer.page.locator(".stars-input-star[data-on]").count()) === 4);
  const star = await buyer.page.locator(".stars-input-star").first().evaluate((el) => { const r = el.getBoundingClientRect(); return Math.min(r.width, r.height); });
  check("each star is a 44px target", star >= 44, star);
  const area = buyer.page.locator('[data-testid="rate-form"] textarea');
  await area.fill("Call me on 021 555 0199 next time");
  await buyer.page.locator('[data-testid="rate-send"]').click();
  await buyer.page.waitForSelector('[data-testid="rate-form"] [role="alert"]');
  check("a phone number in the comment is refused, said under the comment", /phone numbers/.test(await text(buyer.page, '[data-testid="rate-form"] [role="alert"]')), await text(buyer.page, '[data-testid="rate-form"] [role="alert"]'));
  await area.fill("x".repeat(305));
  check("a comment over 300 characters is counted and stops Send from sending", /5 too many/.test(await text(buyer.page, '[data-testid="rate-form"] .field-hint >> nth=1')), await text(buyer.page, '[data-testid="rate-form"] .field-hint >> nth=1'));
  await buyer.page.locator('[data-testid="rate-send"]').click();
  check("…with its own message", /longer than the limit/.test(await text(buyer.page, '[data-testid="rate-form"] [role="alert"]')));
  // Closing by mistake keeps what was typed.
  await area.fill("Sealed tube, as described.");
  await buyer.page.keyboard.press("Escape");
  await buyer.page.waitForTimeout(300);
  check("Escape closes the form and the focus returns to Rate", await buyer.page.evaluate(() => document.activeElement?.getAttribute("data-testid") === "trade-rate"));
  await buyer.page.locator('[data-testid="trade-rate"]').click();
  check("reopened, the stars and the comment are still there", (await buyer.page.locator(".stars-input input:checked").getAttribute("value")) === "4" && (await area.inputValue()) === "Sealed tube, as described.");
  await buyer.page.locator('[data-testid="rate-send"]').click();
  await buyer.page.waitForSelector('[data-testid="trade-panel"][data-step="rated"]');
  const rated = await panel.innerText();
  check("rated: the buyer sees their own rating and that it is not public yet (blind)", /You rated Mia Member/i.test(rated) && /Until then only you can see it/.test(rated) && (await buyer.page.locator('[data-testid="trade-their-rating"]').count()) === 0, rated);
  check("…and can change it for now", (await buyer.page.locator('[data-testid="trade-rate-edit"]').count()) === 1);
  const again = await call("POST", `/market/trades/${tradeId}/rating`, "player", { stars: 1, comment: "changed my mind" });
  check("a second, different rating is refused (409 already_rated)", again.status === 409 && again.json.error === "already_rated", again);
  // Not public yet.
  const before = await call("GET", `/market/members/${state.members.member}`, "coach");
  check("a one-sided rating is not in the public summary", before.json.ratings.asSeller.count === 0, before.json.ratings);

  // The seller: told they were rated, not how.
  await seller.page.reload();
  await seller.page.waitForSelector('[data-testid="trade-panel"][data-step="rate"]');
  const sp = seller.page.locator('[data-testid="trade-panel"]');
  check("the seller sees that the buyer rated, not what (blind)", /Pete Player has rated you\. Rate them to see it\./.test(await sp.innerText()) && !/Sealed tube/.test(await sp.innerText()) && (await seller.page.locator('[data-testid="trade-their-rating"]').count()) === 0, await sp.innerText());
  await seller.page.locator('[data-testid="trade-rate"]').click();
  await seller.page.locator(".stars-input-star").nth(4).click();
  await seller.page.locator('[data-testid="rate-form"] textarea').fill("Quick to confirm. Thanks Pete.");
  await seller.page.locator('[data-testid="rate-send"]').click();
  await seller.page.waitForSelector('[data-testid="trade-panel"][data-step="done"]');
  const done = await sp.innerText();
  check("both rated: the seller now reads the buyer's rating", /Sealed tube, as described\./.test(done) && /public now/.test(done), done);
  check("…and can't change theirs any more", (await seller.page.locator('[data-testid="trade-rate-edit"]').count()) === 0);
  // Report the other's rating.
  await seller.page.locator('[data-testid="trade-their-rating"] .overflow-menu button, [data-testid="trade-their-rating"] button[aria-haspopup]').first().click();
  await seller.page.getByRole("menuitem", { name: "Report rating" }).click();
  await seller.page.waitForSelector("dialog[open]");
  check("a rating can be reported: the report sheet opens", /Report this rating/.test(await text(seller.page, "dialog[open]")), await text(seller.page, "dialog[open]"));
  await seller.page.locator("dialog[open] label, dialog[open] button").filter({ hasText: /Harass/i }).first().click();
  await seller.page.locator("dialog[open] button", { hasText: /Send report/i }).click();
  await seller.page.waitForTimeout(900);
  const reports = (await db.query(`SELECT count(*)::int AS n FROM content_reports WHERE target_type = 'trade_rating'`).catch(() => ({ rows: [{ n: -1 }] }))).rows[0].n;
  check("…and is filed for the moderators", reports === 1, { reports, sheet: await text(seller.page, "dialog[open]") });
  await seller.page.keyboard.press("Escape");

  // The buyer's page now shows both.
  await buyer.page.reload();
  await buyer.page.waitForSelector('[data-testid="trade-panel"][data-step="done"]');
  check("the buyer now reads the seller's rating too", /Quick to confirm/.test(await panel.innerText()));

  // Public: on the seller's page in Browse, as a third member.
  const other = await as("coach");
  await open(other.page, `/market/${L.racquet}`, '[data-testid="market-seller"]');
  check("the listing's seller block now shows Mia's rating as a seller", /4\.0/.test(await text(other.page, '[data-testid="market-seller"]')), await text(other.page, '[data-testid="market-seller"]'));
  await other.page.locator('[data-testid="market-seller-link"]').click();
  await other.page.waitForSelector('[data-testid="seller-head"][data-state="ready"]');
  await settle(other.page);
  const head = await text(other.page, '[data-testid="seller-head"]');
  check("the seller's page: ratings as a seller and as a buyer, sales completed", /Mia Member's listings/i.test(head) && /As a seller/.test(head) && /As a buyer/.test(head) && /sales completed/.test(head), head);
  check("…with only her listings", (await tiles(other.page).count()) >= 1 && (await other.page.locator(`.market-tile[data-listing="${L.grips}"]`).count()) === 0);
  await other.page.locator('[data-testid="seller-ratings-toggle"]').click();
  await other.page.waitForSelector('[data-testid="ratings-list"][data-state="ready"]');
  const list = await text(other.page, '[data-testid="ratings-list"]');
  check("the ratings list: the comment, who wrote it (first name and initial), the role, no listing named", /Sealed tube, as described\./.test(list) && /Pete P\./.test(list) && /as the seller/.test(list) && !/RSL Classic/.test(list), list);
  await other.page.locator('[data-testid="ratings-list"] .chip-button', { hasText: "As a buyer" }).click();
  await other.page.waitForTimeout(600);
  await settle(other.page);
  check("filtered by role: what sellers said about her as a buyer", /Paid on the spot/.test(await text(other.page, '[data-testid="ratings-list"]')) && !/Sealed tube/.test(await text(other.page, '[data-testid="ratings-list"]')), await text(other.page, '[data-testid="ratings-list"]'));
  check("a third member can report a rating from the list", (await other.page.locator('[data-testid="ratings-list"] .rating-item button').count()) >= 1);
  await other.page.locator('[data-testid="seller-all"]').click();
  await waitQuiet(other.page);
  check("Show everyone's listings goes back to all of them", !new URL(other.page.url()).searchParams.get("seller") && (await tiles(other.page).count()) > 2);
  await open(other.page, "/market?seller=AAAAAAAAAAAA", '[data-testid="seller-head"]');
  check("a member who can't be seen: This profile isn't available, and the way back", /isn't available/.test(await text(other.page, '[data-testid="seller-head"]')) && (await other.page.locator('[data-testid="seller-all"]').count()) === 1);
  for (const x of [seller, buyer, other]) await x.context.close();
});

await run("blind", async () => {
  // Pete sold a shirt to Cora; only Pete rated.
  const cora = await as("coach");
  await open(cora.page, `/market/${L.soldShirt}`, '[data-testid="trade-panel"]');
  const t = await text(cora.page, '[data-testid="trade-panel"]');
  check("Cora is told Pete rated her, and can't see what he said", (await cora.page.getAttribute('[data-testid="trade-panel"]', "data-step")) === "rate" && /Pete Player has rated you/.test(t) && !/a little late/.test(t), t);
  const pete = await as("player");
  await open(pete.page, `/market/${L.soldShirt}`, '[data-testid="trade-panel"]');
  check("Pete sees his own rating, waiting for hers", (await pete.page.getAttribute('[data-testid="trade-panel"]', "data-step")) === "rated" && /a little late/.test(await text(pete.page, '[data-testid="trade-my-rating"]')));
  await pete.page.locator('[data-testid="trade-rate-edit"]').click();
  await pete.page.waitForSelector('[data-testid="rate-form"]');
  check("Change my rating opens the form with what he wrote", (await pete.page.locator(".stars-input input:checked").getAttribute("value")) === "4" && /a little late/.test(await pete.page.locator('[data-testid="rate-form"] textarea').inputValue()));
  await pete.page.locator(".stars-input-star").nth(4).click();
  await pete.page.locator('[data-testid="rate-form"] textarea').fill("Friendly and easy to deal with.");
  await pete.page.locator('[data-testid="rate-send"]').click();
  await pete.page.waitForSelector('[data-testid="trade-panel"] [role="status"]');
  await pete.page.waitForFunction(() => /easy to deal with/.test(document.querySelector('[data-testid="trade-my-rating"]')?.textContent ?? ""), null, { timeout: 8000 }).catch(() => {});
  check("the change is saved and shown", /Rating changed/.test(await text(pete.page, '[data-testid="trade-panel"] [role="status"]')) && /easy to deal with/.test(await text(pete.page, '[data-testid="trade-my-rating"]')));
  for (const x of [cora, pete]) await x.context.close();
});

await run("dispute", async () => {
  // Mia's racquet: Pete asked to buy. Mia accepts him and marks it sold, in My listings.
  const mia = await as("member");
  await open(mia.page, "/market/mine", `.market-mine-card[data-listing="${L.racquet}"]`);
  const card = mia.page.locator(`.market-mine-card[data-listing="${L.racquet}"]`);
  await card.getByRole("button", { name: "Accept" }).click();
  await mia.page.locator("dialog[open] .button-primary").click();
  await mia.page.waitForSelector(".toast-area .notice");
  await settle(mia.page);
  await card.getByRole("button", { name: "Mark sold" }).click();
  const ask = await text(mia.page, "dialog[open]");
  check("marking sold to an accepted buyer says what happens next (confirm, then rate each other)", /sold to Pete Player/.test(ask) && /rate each other/.test(ask), ask);
  await mia.page.locator("dialog[open] .button-primary").click();
  await mia.page.waitForFunction(() => /buyer is asked to confirm/.test(document.querySelector(".toast-area")?.textContent ?? ""));
  await settle(mia.page);
  check("the sold listing's card says where the sale stands", /Waiting for the buyer/.test(await text(mia.page, `.market-mine-card[data-listing="${L.racquet}"] [data-testid="trade-note"]`)), await text(mia.page, `.market-mine-card[data-listing="${L.racquet}"]`));

  const pete = await as("player");
  await open(pete.page, `/market/${L.racquet}`, '[data-testid="trade-panel"][data-step="confirm"]');
  await pete.page.locator('[data-testid="trade-dispute"]').click();
  await pete.page.waitForSelector("dialog[open]");
  const d = await text(pete.page, "dialog[open]");
  check("No, this didn't happen asks first, and says nobody can rate", /Neither of you can rate/.test(d), d);
  await pete.page.keyboard.press("Escape");
  await pete.page.waitForTimeout(250);
  check("Escape cancels it: nothing sent, the focus back on the button", (await pete.page.getAttribute('[data-testid="trade-panel"]', "data-step")) === "confirm" && await pete.page.evaluate(() => document.activeElement?.getAttribute("data-testid") === "trade-dispute"));
  await pete.page.locator('[data-testid="trade-dispute"]').click();
  await pete.page.locator('[data-testid="trade-dispute-send"]').click();
  await pete.page.waitForSelector('[data-testid="trade-panel"][data-step="disputed"]');
  const pt = await text(pete.page, '[data-testid="trade-panel"]');
  check("disputed: the buyer reads what they said, can still confirm, and has no Rate", /You said this sale didn't happen/i.test(pt) && (await pete.page.locator('[data-testid="trade-confirm-after"]').count()) === 1 && (await pete.page.locator('[data-testid="trade-rate"]').count()) === 0, pt);
  const refused = await call("POST", `/market/trades/${(await call("GET", `/market/listings/${L.racquet}`, "player")).json.listing.trade.id}/rating`, "member", { stars: 1 });
  check("the server refuses a rating on a disputed sale", refused.status === 409, refused);
  await mia.page.goto(`${state.app}/market/${L.racquet}`);
  await mia.page.waitForSelector('[data-testid="trade-panel"][data-step="disputed"]');
  const mt = await text(mia.page, '[data-testid="trade-panel"]');
  check("the seller reads that the buyer says it didn't happen, with no Rate", /Pete Player says the sale didn't happen/i.test(mt) && (await mia.page.locator('[data-testid="trade-rate"]').count()) === 0, mt);
  // The seeded dispute (Cora's bag) reads the same for its buyer.
  await open(pete.page, `/market/${L.soldBag}`, '[data-testid="trade-panel"][data-step="disputed"]');
  check("an older dispute reads the same", /didn't happen/i.test(await text(pete.page, '[data-testid="trade-panel"]')));
  for (const x of [mia, pete]) await x.context.close();
});

await run("form", async () => {
  const { context, page } = await as("coach", { store: db });
  await open(page, "/market/new", '[data-testid="form-rules"]');
  await page.evaluate(() => localStorage.removeItem(Object.keys(localStorage).find((k) => k.startsWith("market.draft")) ?? "x"));
  const legend = () => text(page, ".market-photos-field legend");
  check("the photos start at 0 of 10", /0 of 10/i.test(await legend()), await legend());
  check("pick-up and meet-up start ticked, delivery not", JSON.stringify(await page.locator(".check-row input").evaluateAll((els) => els.map((e) => e.checked))) === "[false,true,true]");
  // Twelve chosen: ten taken, and it says so.
  await page.locator('[data-testid="market-photo-library"]').setInputFiles(Array.from({ length: 12 }, (_, i) => png(i)));
  await page.waitForSelector('[data-testid="form-photos-progress"]', { timeout: 5000 }).catch(() => {});
  const progress = await text(page, '[data-testid="form-photos-progress"]');
  check("while they upload it says how many are on their way, and each shows its own progress", /Uploading \d+ photos?…/.test(progress) && (await page.locator(".market-photo-progress").count()) >= 1, progress);
  await page.waitForFunction(() => document.querySelectorAll('.market-form-photo[data-state="approved"]').length === 10, null, { timeout: 30_000 });
  check("ten photos are in; the two extra were left out, and it says so", /10 of 10/i.test(await legend()) && /10 at most/.test(await text(page, '[data-testid="form-photos-left-out"]')), await legend());
  check("the add buttons are off at ten", await page.getByRole("button", { name: "Choose photos" }).isDisabled());
  const ids = () => page.locator(".market-form-photo").evaluateAll((els) => els.map((e) => e.getAttribute("data-photo")));
  const first = await ids();
  check("the first photo is the cover", (await page.locator(".market-form-photo").first().locator(".market-club-badge").count()) === 1);
  await page.getByRole("button", { name: "Make photo 4 the cover" }).click();
  const second = await ids();
  check("Make cover moves a photo to the front, the rest keep their order", second[0] === first[3] && second[1] === first[0] && second[4] === first[4], [first, second]);
  await page.getByRole("button", { name: "Move photo 2 later" }).click();
  const third = await ids();
  check("a photo moves one place", third[2] === second[1] && third[1] === second[2], [second, third]);
  await page.getByRole("button", { name: "Remove photo 10" }).click();
  check("a photo is removed, and the count follows", (await page.locator(".market-form-photo").count()) === 9 && /9 of 10/i.test(await legend()));
  const tools = await page.locator(".market-form-photo").nth(1).locator("button").evaluateAll((els) => els.map((b) => { const r = b.getBoundingClientRect(); return Math.round(Math.min(r.width, r.height)); }));
  check("a photo's buttons are 44px", tools.every((n) => n >= 44), tools);
  // A failed upload: says so, and Try again.
  // (The store refuses it outright: its client tries again by itself after a dropped connection, for minutes.)
  let down = true;
  await context.route(/(vercel\.com\/api\/blob|\/\/blob\.vercel-storage\.com)/, (route) => (down && route.request().method() !== "OPTIONS" ? route.fulfill({ status: 400, headers: { "access-control-allow-origin": "*" }, json: { error: { code: "bad_request", message: "refused" } } }) : route.fallback()));
  await page.locator('[data-testid="market-photo-library"]').setInputFiles([png(99)]);
  await page.waitForSelector('.market-form-photo[data-state="failed"]', { timeout: 90_000 });
  down = false;
  check("a photo that didn't upload says so and offers Try again", /Didn't upload/.test(await text(page, '.market-form-photo[data-state="failed"]')) && (await page.getByRole("button", { name: /Try photo 10 again/ }).count()) === 1);
  await page.getByRole("button", { name: /Try photo 10 again/ }).click();
  await page.waitForFunction(() => document.querySelectorAll('.market-form-photo[data-state="approved"]').length === 10, null, { timeout: 20_000 });
  check("Try again uploads it", /10 of 10/i.test(await legend()));

  // Delivery: none ticked is refused, with a clear message at the field.
  await page.locator('[data-field="title"]').fill("Ashaway string reel, 200 m, half used");
  await page.locator('[data-field="price"]').fill("35");
  await page.locator('[data-field="category"]').selectOption("strings_grips");
  await page.locator('[data-field="condition"]').selectOption("good");
  for (const o of ["pickup", "meetup"]) await page.locator(`.check-row[data-delivery="${o}"] input`).uncheck();
  await page.getByRole("button", { name: "List it" }).or(page.locator('form .actions button[type="submit"]')).first().click();
  await page.waitForTimeout(300);
  const fieldset = page.locator(".market-delivery-field");
  check("no way to get it chosen: a clear message at the field, as an alert", /Choose at least one way the buyer can get the item\./.test(await fieldset.locator('[role="alert"]').innerText().catch(() => "")) && (await fieldset.getAttribute("aria-invalid")) === "true", await fieldset.innerText());
  check("…the focus is on its first box, in view", await page.evaluate(() => { const a = document.activeElement; const r = a?.getBoundingClientRect(); return !!a?.closest(".market-delivery-field") && r.top >= 0 && r.bottom <= innerHeight; }));
  check("nothing was listed", !/\/market\/\d+$/.test(page.url()));
  await page.locator('.check-row[data-delivery="delivery"]').click();
  check("ticking one clears the message (the whole row is the target)", (await fieldset.locator('[role="alert"]').count()) === 0 && await page.locator('.check-row[data-delivery="delivery"] input').isChecked());
  await page.locator('.check-row[data-delivery="meetup"] input').check();
  const row = await page.locator(".check-row").first().evaluate((el) => el.getBoundingClientRect().height);
  check("each option is a 44px target", row >= 44, row);
  await page.locator('form .actions button[type="submit"]').click();
  await page.waitForURL(/\/market\/\d+$/);
  await page.waitForSelector('[data-testid="market-gallery"]');
  const id = Number(page.url().split("/").pop());
  const made = (await call("GET", `/market/listings/${id}`, "coach")).json.listing;
  check("listed with ten photos in the chosen order and the two ways chosen", made.photos.length === 10 && JSON.stringify(made.deliveryOptions) === '["delivery","meetup"]', [made.photos.length, made.deliveryOptions]);
  check("the listing shows the two ways as chips", (await page.locator(".delivery-chip").count()) === 2 && /Delivery/.test(await text(page, '[data-testid="delivery-chips"]')) && /Public meet-up/.test(await text(page, '[data-testid="delivery-chips"]')));
  check("…and its ten photos", (await page.getAttribute('[data-testid="market-gallery"]', "data-photos")) === "10");

  // A buyer waits; then the seller takes a way away: the form warns, and the buyer's request is taken back.
  await call("POST", `/market/listings/${id}/commitments`, "member", { termsVersion: made.termsVersion, consentToShareEmail: true });
  await page.locator('[data-testid="market-edit"]').click();
  await page.waitForSelector('[data-testid="form-edit-terms"]');
  check("editing starts from the listing's ways", JSON.stringify(await page.locator(".check-row input").evaluateAll((els) => els.map((e) => e.checked))) === "[true,false,true]");
  await page.locator('.check-row[data-delivery="pickup"] input').check();
  check("adding a way warns of nothing", (await page.locator('[data-testid="form-delivery-terms"]').count()) === 0);
  await page.locator('.check-row[data-delivery="delivery"] input').uncheck();
  const warn = await text(page, '[data-testid="form-delivery-terms"]');
  check("taking a way away warns that waiting buyers must commit again", /taking away: Delivery/.test(warn) && /commit again/.test(warn), warn);
  await page.locator('form .actions button[type="submit"]').click();
  await page.waitForURL(/\/market\/\d+$/);
  const after = (await call("GET", `/market/listings/${id}`, "coach")).json.listing;
  check("saved: the ways changed and the terms are new", JSON.stringify(after.deliveryOptions) === '["pickup","meetup"]' && after.termsVersion > made.termsVersion, [after.deliveryOptions, after.termsVersion, made.termsVersion]);
  await context.close();
});

await run("profiles", async () => {
  const mia = await as("member");
  await open(mia.page, `/community/people/${state.social.coach}`, '[data-screen="nav_community"][data-state="ready"]');
  await mia.page.waitForSelector('[data-testid="member-summary"]');
  const sum = await text(mia.page, '[data-testid="member-summary"]');
  check("another member's profile shows their Marketplace ratings, as a seller and as a buyer", /As a seller/.test(sum) && /5\.0/.test(sum) && /As a buyer/.test(sum), sum);
  check("…and has a Listings tab", (await mia.page.getByRole("tab", { name: "Listings" }).count()) === 1);
  await mia.page.getByRole("tab", { name: "Listings" }).click();
  await mia.page.waitForSelector('[data-testid="member-market"][data-state="ready"]');
  await settle(mia.page);
  check("the tab is in the address", new URL(mia.page.url()).searchParams.get("tab") === "listings");
  check("Listings: what they have for sale", (await mia.page.locator('[data-testid="member-market"] .market-tile').count()) >= 2);
  const list = await text(mia.page, '[data-testid="ratings-list"]');
  check("…and what people said about them, with stars, comment, date and role", /Exactly as described/.test(list) && /Mia M\./.test(list) && /as the seller/.test(list) && /\d{4}|\d{1,2} \w+/.test(list), list);
  check("each rating has a report action", (await mia.page.locator('[data-testid="ratings-list"] .rating-item button').count()) >= 1);

  // One's own: ratings, listings, what was bought.
  await open(mia.page, `/community/people/${state.social.member}?tab=listings`, '[data-testid="mine-list"]');
  await mia.page.waitForSelector('[data-testid="my-ratings"]');
  await settle(mia.page);
  check("my own profile's Listings tab shows my ratings", /Your ratings/i.test(await text(mia.page, '[data-testid="my-ratings"]')) && /As a buyer/.test(await text(mia.page, '[data-testid="my-ratings"]')));
  check("…and what I bought, with where each stands", /Bought/i.test(await text(mia.page, '[data-testid="market-bought"]')) && (await mia.page.locator('[data-testid="market-bought"] .mine-row').count()) >= 1, await text(mia.page, '[data-testid="market-bought"]'));
  await open(mia.page, "/me?tab=listings", '[data-testid="mine-list"]');
  await mia.page.waitForSelector('[data-testid="my-ratings"]');
  check("Me's Listings tab shows the same", (await mia.page.locator('[data-testid="my-ratings"]').count()) === 1);
  await mia.page.locator('[data-testid="my-ratings-toggle"]').click().catch(() => {});
  await mia.page.waitForSelector('[data-testid="ratings-list"][data-state="ready"]').catch(() => {});
  check("Read the ratings opens what people said about me", (await mia.page.locator('[data-testid="ratings-list"] .rating-item').count()) >= 1);
  // Someone with no ratings.
  const adam = await as("admin");
  await open(adam.page, "/market/mine", '[data-screen="nav_market"][data-state="ready"]');
  await adam.page.waitForSelector('[data-testid="my-ratings"]');
  check("with no ratings yet it says so, and how ratings come about", /No ratings yet/.test(await text(adam.page, '[data-testid="my-ratings"]')) && /rate each other/.test(await text(adam.page, '[data-testid="my-ratings"]')), await text(adam.page, '[data-testid="my-ratings"]'));
  for (const x of [mia, adam]) await x.context.close();
});

await run("inbox", async () => {
  // A notice is a line in the Inbox's Notifications tab, written by the server (its words are English in every
  // language, as all notices are today: docs/NOTIFICATIONS.md) with the place it opens.
  const NOTICES = {
    tradeConfirm: { who: "player", title: "Did you get it?" },
    tradeRate: { who: "member", title: /Pete Player received/ },
    tradeRated: { who: "member", title: /Pete Player rated your trade/ },
    tradeDisputed: { who: "member", title: /Pete Player says the sale didn't happen/ },
  };
  for (const [type, n] of Object.entries(NOTICES)) {
    for (const lang of ["en", "vi"]) {
      const { context, page } = await as(n.who, { lang });
      await open(page, "/inbox", "nav.segmented button");
      // The Inbox opens on what is unread; the notices are its first half.
      await page.locator("nav.segmented button").first().click();
      await page.waitForSelector(".notice-feed");
      await settle(page);
      const row = page.locator(".notice-feed li").filter({ hasText: n.title }).first();
      const there = (await row.count()) > 0;
      const words = there ? await row.innerText() : "";
      check(`${type} is in ${n.who}'s notifications (${lang}): a title, what it is about, and a way in`, there && words.split("\n").filter(Boolean).length >= 3 && (await row.locator("button.row-link").count()) === 1, words);
      if (there && lang === "en") {
        const fits = await row.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth);
        check(`…it fits the phone's width`, fits);
        await row.locator("button.row-link").click();
        await page.waitForURL(/\/market\/\d+$/, { timeout: 8000 }).catch(() => {});
        await page.waitForSelector('[data-testid="trade-panel"]', { timeout: 8000 }).catch(() => {});
        check(`…and opens the listing, with the sale's block in view`, /\/market\/\d+$/.test(page.url()) && await page.evaluate(() => { const r = document.querySelector('[data-testid="trade-panel"]')?.getBoundingClientRect(); return !!r && r.top < innerHeight && r.bottom > 0; }), page.url());
      }
      await context.close();
    }
  }
});

await run("errors", async () => {
  const { context, page } = await as("member");
  // Browse can't load: Try again, and it works.
  let fail = true;
  await context.route(`${state.api}/market/listings?*`, (route) => (fail ? route.abort() : route.fallback()));
  await context.route(`${state.api}/market/listings`, (route) => (fail ? route.abort() : route.fallback()));
  await page.goto(`${state.app}/market`);
  await page.waitForSelector('[data-screen="nav_market"][data-state="error"]', { timeout: 30_000 });
  check("Browse that can't load says so and offers Try again; the search field stays", (await page.getByRole("button", { name: /Try again/i }).count()) === 1 && (await searchBox(page).count()) === 1);
  fail = false;
  await page.getByRole("button", { name: /Try again/i }).click();
  await page.waitForSelector(".market-tile");
  check("Try again loads it", (await tiles(page).count()) > 0);
  await context.close();

  // A confirm that can't be sent (offline): it says so, and the question is still there.
  const fresh = await call("POST", "/market/listings", "coach", { clubId: 1, sport: "badminton", city: "Hamilton", category: "other", condition: "good", title: "Skipping rope, leather", description: "", priceMinor: 500, deliveryOptions: ["meetup"], photoIds: [Number((await db.query(`INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes) VALUES (1, $1, 'market', 'approved', $2, $2, $2, 1200, 1200, 2000) RETURNING id`, [state.tokens.coach.id, `https://shots.public.blob.vercel-storage.com/market-photos/${state.tokens.coach.id}/grips-7001.svg`])).rows[0].id)] });
  const lid = fresh.json.listing.id;
  const c = await call("POST", `/market/listings/${lid}/commitments`, "admin", { termsVersion: fresh.json.listing.termsVersion, consentToShareEmail: true });
  await call("POST", `/market/commitments/${c.json.commitment?.id ?? c.json.id}/confirm`, "coach");
  const sold = await call("POST", `/market/listings/${lid}/sold`, "coach");
  check("(set up) a sale waiting for its buyer", sold.json.trade?.status === "awaiting_buyer", [c, sold]);
  const buyer = await as("admin");
  await open(buyer.page, `/market/${lid}`, '[data-testid="trade-panel"][data-step="confirm"]');
  await buyer.context.setOffline(true);
  await buyer.page.locator('[data-testid="trade-confirm"]').click();
  await buyer.page.waitForSelector('[data-testid="trade-panel"] [role="alert"]', { timeout: 20_000 });
  check("offline: the confirm says it went wrong and nothing changed; the question stays", /Nothing was changed/.test(await text(buyer.page, '[data-testid="trade-panel"] [role="alert"]')) && (await buyer.page.getAttribute('[data-testid="trade-panel"]', "data-step")) === "confirm" && await buyer.page.locator('[data-testid="trade-confirm"]').isEnabled());
  await buyer.context.setOffline(false);
  await buyer.page.locator('[data-testid="trade-confirm"]').click();
  await buyer.page.waitForSelector('[data-testid="trade-panel"][data-step="rate"]');
  check("back online, it goes through", true);
  // The rating form offline: the alert in the form, what was typed kept.
  await buyer.page.locator('[data-testid="trade-rate"]').click();
  await buyer.page.locator(".stars-input-star").nth(2).click();
  await buyer.context.setOffline(true);
  await buyer.page.locator('[data-testid="rate-send"]').click();
  await buyer.page.waitForSelector('[data-testid="rate-form"] [role="alert"]', { timeout: 20_000 });
  check("offline: the rating form says so and keeps the stars", (await buyer.page.locator(".stars-input input:checked").getAttribute("value")) === "3" && await buyer.page.locator('[data-testid="rate-send"]').isEnabled());
  await buyer.context.setOffline(false);
  await buyer.context.close();

  // The legacy navigation: the same screens, no crash.
  const old = await as("member", { nav: "legacy" });
  await open(old.page, "/market", ".market-tile");
  check("legacy navigation: Browse with its search field", (await searchBox(old.page).count()) === 1);
  await open(old.page, `/market/${L.bundle}`, '[data-testid="market-gallery"]');
  check("legacy navigation: a listing, with its own Back link", (await old.page.locator("a.back").count()) === 1 && (await old.page.locator(".delivery-chip").count()) === 3);
  await open(old.page, "/market/mine", '[data-screen="nav_market"][data-state="ready"]');
  check("legacy navigation: My listings with ratings", (await old.page.locator('[data-testid="my-ratings"]').count()) === 1);
  await old.context.close();
});

flow = "all";
check("no page errors or console errors in any flow", errors.length === 0, errors.slice(0, 8));
await db.end();
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed${failed.length ? `; failed:\n${failed.map((f) => `  [${f.flow}] ${f.name}`).join("\n")}` : ""}`);
process.exit(failed.length);
