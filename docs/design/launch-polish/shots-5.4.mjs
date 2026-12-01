// Screenshots (and axe) of Membership, Shop and the card payment step (task 5.4).
// No backend: Vite's dev server of apps/app, the API answered with page.route stand-ins.
// Stripe: js.stripe.com/v3/ is answered with a small stand-in script (window.Stripe) whose
// Payment Element is a plain mock of the card form, because Stripe's real iframe does not render
// offline. So the card FIELDS in these shots are a mock; everything around them (the form, the
// button, the error and the recovery states) is the real CardPayment.tsx.
//
//   (cd apps/app && npx vite --port 5254 --strictPort) &
//   node docs/design/launch-polish/shots-5.4.mjs <out-folder> [scale] [baseUrl] [sizes e.g. iphone,ipad]
//
// 3 sizes x light/dark x en/vi x the screens below. Axe results go to <out-folder>/axe.json.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const APP_DIR = path.join(ROOT, "apps", "app");
const OUT = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, "5.4", "after"));
const SCALE = Number(process.argv[3] ?? 2);
const APP = process.argv[4] ?? "http://localhost:5254";
const ONLY = (process.argv[5] ?? "iphone,ipad,android").split(",");
const require = createRequire(path.join(APP_DIR, "package.json"));
const { chromium } = require("playwright");
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const { resolveClubTheme } = await import(require.resolve("@luvallplay/ui"));
const logo = readFileSync(path.join(ROOT, "apps/web/public/uploads/Three wolves logo transparent.svg"));

const SIZES = Object.fromEntries(Object.entries({ iphone: [393, 852], ipad: [1024, 1366], android: [412, 915] }).filter(([k]) => ONLY.includes(k)));
const config = {
  club: { slug: "three-wolves", name: "Three Wolves", country: "NZ", region: "Auckland", timezone: "Pacific/Auckland", currency: "NZD", currencyExponent: 2, languages: ["en", "vi"], paymentMode: "online", sports: ["pickleball"], webUrl: null, stripeKey: "pk_test_stub" },
  apiBase: "",
  modules: ["play-days", "memberships", "shop"],
  theme: resolveClubTheme(undefined, "three-wolves"),
  terms: { pointsName: "Points", visionName: "Vision", alphaName: "Alpha", silverName: "Silver", localized: {} },
  settings: { playDays: { bookingWindowDays: 14, bookingCutoffHour: 12 }, memberships: { days: ["friday", "wednesday"] }, donations: { minAmount: 100, maxAmount: 10000 } },
};
const player = { id: 1, email: "mia@example.com", firstName: "Mia", lastName: "Tran", displayName: "Mia T", lang: "en", avatarUrl: null, phoneVerified: true };
const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const prices = { monthly: 6000, quarterly: 16000 };
const base = { plan: "monthly", day: "friday", status: "active", periodStart: "2026-11-20", periodEnd: "2026-12-18", recurring: true, cancelAtPeriodEnd: false, method: "card", manageable: true, continuation: null, daysLeft: 17 };
const stateOf = (membership) => ({ membership, prices, days: ["friday", "wednesday"], pausedDays: [], streak: 4, monthRank: 12 });
const billing = {
  card: { brand: "visa", last4: "4242", expMonth: 8, expYear: 2029 },
  nextCharge: { date: "2026-12-18", amountCents: 6000 },
  pendingChange: null,
  receipts: [{ date: "2026-11-20", amountCents: 6000, description: "Monthly membership (Friday)", url: "https://example.com/r1", refunded: false }],
};
const order = (id, status, label, extra = {}) => ({ id, status, method: status === "reserved_cash" ? "cash" : "card", totalCents: 4500, holdExpiresAt: status === "reserved_cash" ? "2026-12-08T00:00:00Z" : null, paidAt: null, collectedAt: null, createdAt: "2026-12-01T00:00:00Z", items: [{ label, qty: 1, unitPriceCents: 4500 }], ...extra });
const variants = ["S", "M", "L", "XL"].flatMap((size, i) => ["men", "women"].map((fit, j) => ({ id: i * 2 + j + 1, fit, size, available: size === "XL" ? 0 : size === "L" ? 2 : 9 })));
const product = { id: 1, slug: "jersey", kind: "jersey", nameEn: "Club jersey", nameVi: "Áo đấu của CLB", descEn: "Breathable match jersey in club colours.", descVi: "Áo đấu thoáng khí, màu CLB.", priceCents: 4500, images: [], hasFit: true, hasSizes: true, sizeChartMen: null, sizeChartWomen: null, variants, available: 20 };
const cap = { id: 2, slug: "cap", kind: "cap", nameEn: "Club cap", nameVi: "Mũ CLB", descEn: "", descVi: "", priceCents: 2500, images: [], hasFit: false, hasSizes: false, sizeChartMen: null, sizeChartWomen: null, variants: [{ id: 99, fit: "unisex", size: "One size", available: 5 }], available: 5 };
const shop = { products: [product, cap], orders: [order(7, "reserved_cash", "Club cap"), order(6, "paid", "Club jersey (M)")], cash: true };

/** The Stripe stand-in. window.__pay: "ok" | "declined" | "network" decides what confirming does. */
const stripeStub = `
window.Stripe = function () {
  return {
    elements: function () {
      return { create: function () {
        var cbs = {}; var host = null;
        return {
          on: function (n, cb) { cbs[n] = cb; },
          mount: function (el) {
            host = el;
            el.innerHTML = '<div data-mock-stripe style="display:grid;gap:8px;font:16px system-ui">' +
              '<div style="border:1px solid #8884;border-radius:8px;padding:12px">Card number <span style="float:right;opacity:.6">1234 1234 1234 1234</span></div>' +
              '<div style="display:flex;gap:8px"><div style="flex:1;border:1px solid #8884;border-radius:8px;padding:12px;opacity:.6">MM / YY</div><div style="flex:1;border:1px solid #8884;border-radius:8px;padding:12px;opacity:.6">CVC</div></div></div>';
            setTimeout(function () { if (cbs.ready) cbs.ready(); }, 50);
          },
          destroy: function () { if (host) host.innerHTML = ''; }
        };
      }, submit: function () { return Promise.resolve({}); } };
    },
    confirmPayment: function () { return window.__confirm(); },
    confirmSetup: function () { return window.__confirm(); },
    retrievePaymentIntent: function () { return Promise.resolve({ paymentIntent: { id: "pi_stub_12345", status: "requires_payment_method" } }); },
    retrieveSetupIntent: function () { return Promise.resolve({ setupIntent: { id: "seti_stub_12345", status: "requires_payment_method" } }); }
  };
};
window.__confirm = function () {
  var m = window.__pay || "ok";
  if (m === "declined") return Promise.resolve({ error: { message: "Your card was declined. Try a different card." } });
  if (m === "network") return Promise.reject(new TypeError("Failed to fetch"));
  return Promise.resolve({ paymentIntent: { id: "pi_stub_12345", status: "succeeded" }, setupIntent: { id: "seti_stub_12345", status: "succeeded" } });
};`;

/** A scenario is what the API answers: { state, billing, shop, join, action, order, ... }; fn returns [status, body]. */
async function setup(context, sc) {
  await context.route("**/uploads/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: logo }));
  await context.route("https://js.stripe.com/**", (r) => (sc.stripeDown ? r.abort() : r.fulfill({ contentType: "text/javascript", body: stripeStub })));
  await context.route("**/api/v1/app/**", (r) => {
    const req = r.request();
    const u = new URL(req.url()).pathname.replace("/api/v1/app", "");
    const m = req.method();
    if (u.startsWith("/auth/session")) return json(r, { player, signedInAt: new Date().toISOString() });
    if (u === "/clubs") return json(r, { clubs: [{ slug: "three-wolves", name: "Three Wolves", apiBase: "", role: "member" }] });
    if (u.endsWith("/config")) return json(r, config);
    if (u.endsWith("/membership/billing")) return sc.billing ? json(r, ...sc.billing) : json(r, billing);
    if (u.endsWith("/membership/join")) return sc.join ? json(r, ...sc.join) : json(r, { clientSecret: "pi_secret_stub", periodStart: "2026-12-05" });
    if (u.endsWith("/membership/portal")) return json(r, { url: "https://example.com/portal" });
    if (u.endsWith("/membership") && m === "POST") return sc.action ? json(r, ...sc.action) : json(r, { ok: true, clientSecret: "pi_secret_stub", periodStart: "2026-12-18" });
    if (u.endsWith("/membership")) return sc.state ? json(r, ...sc.state) : json(r, stateOf(null));
    if (u.includes("/shop/orders/") && u.endsWith("/confirm")) return sc.confirm ? json(r, ...sc.confirm) : json(r, { order: order(8, "paid", "Club jersey (M)") });
    if (u.includes("/shop/orders/")) return json(r, { ok: true });
    if (u.endsWith("/shop/orders")) return sc.order ? json(r, ...sc.order) : json(r, { order: order(8, "pending_payment", "Club jersey (M)"), clientSecret: "pi_secret_stub", playDay: null });
    if (u.endsWith("/shop")) return sc.shop ? json(r, ...sc.shop) : json(r, shop);
    return json(r, {}, 404);
  });
}

const click = (sel) => async (p) => { await p.locator(sel).first().click(); };
const chain = (...fns) => async (p) => { for (const f of fns) await f(p); };
const settle = (ms = 500) => async (p) => { await p.waitForTimeout(ms); };
const pay = (mode) => (p) => p.evaluate((m) => { window.__pay = m; }, mode);
const submitCard = async (p) => { await p.locator(".card-payment button[type=submit]:not([disabled])").click(); };
const pickSize = async (p) => { await p.locator(".chip-button:not([disabled])").first().click(); };

const SCREENS = [
  // Membership
  { id: "mem-join", path: "/membership", ready: "#join-title", sc: {} },
  { id: "mem-join-pay", path: "/membership", ready: "#join-title", sc: {}, run: chain(click(".button-primary"), async (p) => { await p.locator(".card-payment [data-mock-stripe]").waitFor(); }, settle()) },
  { id: "mem-join-declined", path: "/membership", ready: "#join-title", sc: {}, run: chain(click(".button-primary"), async (p) => { await p.locator(".card-payment [data-mock-stripe]").waitFor(); }, pay("declined"), settle(200), submitCard, async (p) => { await p.locator(".card-payment .notice-error").waitFor(); }) },
  { id: "mem-join-offline", path: "/membership", ready: "#join-title", sc: {}, run: chain(click(".button-primary"), async (p) => { await p.locator(".card-payment [data-mock-stripe]").waitFor(); }, pay("network"), settle(200), submitCard, settle(700)) },
  { id: "mem-join-stripe-down", path: "/membership", ready: "#join-title", sc: { stripeDown: true }, run: chain(click(".button-primary"), settle(900)) },
  { id: "mem-join-full", path: "/membership", ready: "#join-title", sc: { join: [{ error: "sessions_full", code: "sessions_full" }, 409] }, run: chain(click(".button-primary"), settle(700)) },
  { id: "mem-manage", path: "/membership", ready: "#mem-title", sc: { state: [stateOf(base)] } },
  { id: "mem-manage-lapsed", path: "/membership", ready: "#mem-title", sc: { state: [stateOf({ ...base, status: "past_due", plan: "quarterly" })], billing: [{ ...billing, card: null, nextCharge: null }] } },
  { id: "mem-manage-once", path: "/membership", ready: "#mem-title", sc: { state: [stateOf({ ...base, recurring: false, method: "cash", manageable: false })], billing: [{ ...billing, card: null, nextCharge: null, receipts: [] }] } },
  { id: "mem-renew-pay", path: "/membership", ready: "#mem-title", sc: { state: [stateOf({ ...base, recurring: false, manageable: false })] }, run: chain(click(".actions .button:not(.button-primary)"), settle(300), click("dialog .button-primary"), async (p) => { await p.locator("dialog .card-payment [data-mock-stripe]").waitFor(); }, settle()) },
  { id: "mem-renew-nosecret", path: "/membership", ready: "#mem-title", sc: { state: [stateOf({ ...base, recurring: false, manageable: false })], action: [{ ok: true }] }, run: chain(click(".actions .button:not(.button-primary)"), settle(300), click("dialog .button-primary"), settle(700)) },
  { id: "mem-error", path: "/membership", ready: "[data-testid=load-error]", sc: { state: [{ error: "boom" }, 500] } },
  // Shop
  { id: "shop", path: "/shop", ready: ".product", sc: {} },
  { id: "shop-card", path: "/shop", ready: ".product", sc: {}, run: chain(pickSize, click(".actions .button-primary"), async (p) => { await p.locator("dialog .card-payment [data-mock-stripe]").waitFor(); }, settle()) },
  { id: "shop-card-declined", path: "/shop", ready: ".product", sc: {}, run: chain(pickSize, click(".actions .button-primary"), async (p) => { await p.locator("dialog .card-payment [data-mock-stripe]").waitFor(); }, pay("declined"), settle(200), submitCard, async (p) => { await p.locator("dialog .notice-error").waitFor(); }) },
  { id: "shop-card-offline", path: "/shop", ready: ".product", sc: {}, run: chain(pickSize, click(".actions .button-primary"), async (p) => { await p.locator("dialog .card-payment [data-mock-stripe]").waitFor(); }, pay("network"), settle(200), submitCard, settle(700)) },
  { id: "shop-cash", path: "/shop", ready: ".product", sc: { order: [{ order: order(9, "reserved_cash", "Club cap"), clientSecret: null, playDay: "2026-12-05" }] }, run: chain(pickSize, click(".actions .button:not(.button-primary)"), async (p) => { await p.locator(".product .notice").first().waitFor(); }, settle()) },
  { id: "shop-soldout", path: "/shop", ready: ".product", sc: { order: [{ error: "sold_out", code: "sold_out" }, 409] }, run: chain(pickSize, click(".actions .button-primary"), async (p) => { await p.locator(".product .notice-error").waitFor(); }, settle()) },
  { id: "shop-empty", path: "/shop", ready: '[data-screen="shop"][data-state=ready]', sc: { shop: [{ products: [], orders: [], cash: false }] }, run: settle(400) },
  { id: "shop-error", path: "/shop", ready: "[data-testid=load-error]", sc: { shop: [{ error: "boom" }, 500] } },
];

mkdirSync(OUT, { recursive: true });
const only = process.env.ONLY_SCREENS?.split(",");
const browser = await chromium.launch();
const axeReport = [];
const problems = [];
for (const [size, [width, height]] of Object.entries(SIZES)) {
  for (const mode of ["light", "dark"]) {
    for (const lang of ["en", "vi"]) {
      for (const s of SCREENS.filter((x) => !only || only.includes(x.id))) {
        const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: SCALE, colorScheme: mode, serviceWorkers: "block" });
        await context.addInitScript(([l, m]) => {
          localStorage.setItem("lp.lang", l);
          localStorage.setItem("lp.theme", m);
          localStorage.setItem("lp.token", "shot-token");
          localStorage.setItem("lp.club", "three-wolves");
        }, [lang, mode]);
        await setup(context, s.sc);
        const page = await context.newPage();
        const name = `${s.id}-${size}-${mode}-${lang}`;
        try {
          await page.goto(APP + s.path);
          await page.locator(s.ready).first().waitFor({ timeout: 15000 });
          await page.evaluate(() => document.fonts.ready);
          if (s.run) await s.run(page);
          await page.waitForTimeout(400);
          await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
          await page.evaluate(axeSource);
          const res = await page.evaluate(() => globalThis.axe.run(document, { resultTypes: ["violations"] }));
          axeReport.push({ name, violations: res.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, target: v.nodes[0]?.target })) });
        } catch (e) {
          problems.push(`${name}: ${String(e.message).split("\n")[0]}`);
          await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true }).catch(() => {});
        }
        await context.close();
      }
    }
  }
}
await browser.close();
writeFileSync(path.join(OUT, "axe.json"), JSON.stringify(axeReport, null, 1));
const bad = axeReport.flatMap((r) => r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${r.name}: ${v.id} (${v.impact})`));
console.log(`${axeReport.length} shots; serious/critical axe violations: ${bad.length}; scenario problems: ${problems.length}`);
console.log([...new Set(axeReport.flatMap((r) => r.violations.map((v) => `${v.id}/${v.impact}`)))].join(", "));
bad.slice(0, 20).forEach((b) => console.log(b));
problems.slice(0, 30).forEach((b) => console.log("PROBLEM " + b));
