// Screenshots (and axe) of the first-impression screens (task 5.1): SignIn (email, code, error),
// an invite link, Welcome, Handover. No backend: Vite's dev server of apps/app, the API answered
// with page.route stand-ins.
//
//   (cd apps/app && npx vite --port 5199 --strictPort) &
//   node docs/design/launch-polish/shots.mjs <out-folder> [scale] [baseUrl]
//
// 3 sizes x light/dark x en/vi x 7 screens. Axe results go to <out-folder>/axe.json.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const APP_DIR = path.join(ROOT, "apps", "app");
const OUT = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, "5.1", "after"));
const SCALE = Number(process.argv[3] ?? 2);
const APP = process.argv[4] ?? "http://localhost:5199";
const require = createRequire(path.join(APP_DIR, "package.json"));
const { chromium } = require("playwright");
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const { resolveClubTheme } = await import(require.resolve("@luvallplay/ui"));
const logo = readFileSync(path.join(ROOT, "apps/web/public/uploads/Three wolves logo transparent.svg"));

const SIZES = { iphone: [393, 852], ipad: [1024, 1366], android: [412, 915] };
const config = {
  club: { slug: "three-wolves", name: "Three Wolves", country: "NZ", region: "Auckland", timezone: "Pacific/Auckland", currency: "NZD", currencyExponent: 2, languages: ["en", "vi"], paymentMode: "online", sports: ["pickleball"], webUrl: null, stripeKey: null },
  apiBase: "",
  modules: ["play-days"],
  theme: resolveClubTheme(undefined, "three-wolves"),
  terms: { pointsName: "Points", visionName: "Vision", alphaName: "Alpha", silverName: "Silver", localized: {} },
  settings: { playDays: { bookingWindowDays: 14, bookingCutoffHour: 12 }, memberships: { days: [] }, donations: { minAmount: 100, maxAmount: 10000 } },
};
const player = { id: 1, email: "mia@example.com", firstName: "", lastName: "", displayName: "", lang: "en", avatarUrl: null, phoneVerified: false };
const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function setup(context) {
  await context.route("**/uploads/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: logo }));
  await context.route("**/api/v1/app/**", (r) => {
    const u = new URL(r.request().url()).pathname.replace("/api/v1/app", "");
    if (u.startsWith("/auth/methods")) return json(r, { apple: false });
    if (u.startsWith("/auth/handover")) return new Promise(() => {}); // never answers: "Signing you in…" stays
    if (u.startsWith("/auth/email/start")) return json(r, { ok: true });
    if (u.startsWith("/auth/email/verify")) return json(r, { error: "invalid_code" }, 400);
    if (u.startsWith("/auth/session")) return json(r, { player, signedInAt: new Date().toISOString() });
    if (u === "/clubs") return json(r, { clubs: [{ slug: "three-wolves", name: "Three Wolves", apiBase: "", role: "member" }] });
    if (u.startsWith("/clubs/missing")) return json(r, { error: "not_found" }, 404);
    if (u.endsWith("/config")) return json(r, config);
    return json(r, {}, 404);
  });
}

const typeEmail = async (p) => {
  await p.locator("input[type=email]").fill("mia@example.com");
  await p.locator("form button[type=submit]").click();
  await p.locator(".code-input").waitFor();
};
const SCREENS = [
  { id: "signin-email", path: "/signin", ready: "form" },
  { id: "signin-code", path: "/signin", ready: "form", run: typeEmail },
  { id: "signin-error", path: "/signin", ready: "form", run: async (p) => { await typeEmail(p); await p.locator(".code-input").fill("123456"); await p.locator("form button[type=submit]").click(); await p.locator(".notice-error").waitFor(); } },
  { id: "invite", path: "/c/three-wolves", ready: "form" },
  { id: "invite-missing", path: "/c/missing-club", ready: "form" },
  { id: "welcome", path: "/welcome", ready: "#welcome-title", token: true },
  { id: "handover", path: "/handover#t=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE&to=%2Fhome", ready: '[data-screen="handover"]' },
];

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const axeReport = [];
for (const [size, [width, height]] of Object.entries(SIZES)) {
  for (const mode of ["light", "dark"]) {
    for (const lang of ["en", "vi"]) {
      for (const s of SCREENS) {
        const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: SCALE, colorScheme: mode, serviceWorkers: "block" });
        await context.addInitScript(([l, m, tok]) => {
          localStorage.setItem("lp.lang", l);
          localStorage.setItem("lp.theme", m);
          if (tok) { localStorage.setItem("lp.token", "shot-token"); localStorage.setItem("lp.club", "three-wolves"); localStorage.setItem("lp.needsDetails", "1"); }
        }, [lang, mode, !!s.token]);
        await setup(context);
        const page = await context.newPage();
        await page.goto(APP + s.path);
        await page.locator(s.ready).first().waitFor({ timeout: 15000 });
        await page.evaluate(() => document.fonts.ready);
        if (s.run) await s.run(page);
        await page.waitForTimeout(400);
        const name = `${s.id}-${size}-${mode}-${lang}`;
        await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
        await page.evaluate(axeSource);
        const res = await page.evaluate(() => globalThis.axe.run(document, { resultTypes: ["violations"] }));
        axeReport.push({ name, violations: res.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, target: v.nodes[0]?.target })) });
        await context.close();
      }
    }
  }
}
await browser.close();
writeFileSync(path.join(OUT, "axe.json"), JSON.stringify(axeReport, null, 1));
const bad = axeReport.flatMap((r) => r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${r.name}: ${v.id} (${v.impact})`));
console.log(`${axeReport.length} shots; serious/critical axe violations: ${bad.length}`);
console.log([...new Set(axeReport.flatMap((r) => r.violations.map((v) => `${v.id}/${v.impact}`)))].join(", "));
bad.slice(0, 20).forEach((b) => console.log(b));
