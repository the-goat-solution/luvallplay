// Screenshots for the app restructure (docs/design/app-restructure): Home (streamlined), Community's two tabs, a
// person's profile, Me and My stats, on the journeys' harness with believable data (restructure-seed.mjs).
//
//   (cd ../web && E2E_BUILD=1 pnpm build) && node tests/e2e/restructure-shots.mjs <folder> [sizes]
//
// <folder> is relative to the repository root (default docs/design/app-restructure/after). [sizes]: phone,tablet by
// default; also small (320), wide (1600) and the rest of check-layout.mjs's. Each image is the full page, named
// <screen>-<size>-<scheme>-<lang>.png. Environment:
//   SHOTS_SCREENS  which screens (names below, comma separated; default all)
//   SHOTS_LANGS    en,vi by default        SHOTS_SCHEMES  light,dark by default
//   SHOTS_NAV      v2 (the store app's navigation, default) or legacy (the web's); legacy images are named legacy-…
//   SHOTS_SERVE=1  seed, print the addresses and tokens as JSON, and keep everything running (to drive by hand)
// Synthetic people only; email is captured.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { caller, seedBase, seedExtra, seedPeople, storePhotos } from "./restructure-seed.mjs";

const APP_DIR = path.resolve(import.meta.dirname, "..", "..");
const ROOT = path.resolve(APP_DIR, "..", "..");
const WEB_DIR = path.resolve(APP_DIR, "..", "web");
const PORT = Number(process.env.E2E_SHOTS_PORT ?? 4176);
const APP = `http://localhost:${PORT}`;
const OUT = "dist-shots";
const DIR = path.resolve(ROOT, process.argv[2] ?? "docs/design/app-restructure/after");

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = createRequire(path.join(WEB_DIR, "package.json"))("pg");

const ALL_SIZES = { phone: { width: 390, height: 844 }, tablet: { width: 1024, height: 1366 }, iphone: { width: 393, height: 852 }, small: { width: 320, height: 640 }, phone375: { width: 375, height: 812 }, medium: { width: 700, height: 900 }, expanded: { width: 860, height: 1000 }, large: { width: 1280, height: 800 }, wide: { width: 1600, height: 900 } };
const SIZES = Object.fromEntries((process.argv[3] ?? "phone,tablet").split(",").map((k) => [k, ALL_SIZES[k]]));
const LANGS = (process.env.SHOTS_LANGS ?? "en,vi").split(",");
const SCHEMES = (process.env.SHOTS_SCHEMES ?? "light,dark").split(",");
const NAV = process.env.SHOTS_NAV ?? "v2";
const CORS = (origin) => ({ "access-control-allow-origin": origin, "access-control-allow-credentials": "true", "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, POST, OPTIONS", vary: "Origin" });

process.env.APP_ORIGINS = APP;
process.env.PLAYER_APP_URL = APP;
process.chdir(WEB_DIR);
const e2e = await import(path.join(WEB_DIR, "scripts/e2e/env.mjs"));
const env = await e2e.startEnv({ log: () => {} });
const api = `${env.base}/api/v1/app`;
const db = new pg.Client({ connectionString: env.dbUrl });
await db.connect();
let preview;
let browser;

try {
  const build = spawnSync("npx", ["vite", "build", "--outDir", OUT, "--emptyOutDir"], { cwd: APP_DIR, encoding: "utf8", env: { ...process.env, VITE_API_BASE: env.base } });
  if (build.status !== 0) throw new Error(`app build failed:\n${build.stdout}\n${build.stderr}`);
  preview = spawn("npx", ["vite", "preview", "--outDir", OUT, "--port", String(PORT), "--strictPort"], { cwd: APP_DIR, stdio: "ignore", detached: true });
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(APP)).ok) break;
    } catch {}
    if (i > 80) throw new Error("the app's preview server did not start");
    await new Promise((r) => setTimeout(r, 250));
  }

  const call = caller(api);
  const tokens = await seedPeople(db, e2e);
  await seedBase(db, call, tokens, e2e);
  const ids = await seedExtra(db, call, tokens);

  // What a context's answers are changed to, for a state the seed doesn't have.
  const meWith = (change) => async (context) => {
    await context.route(`${api}/clubs/three-wolves/me`, async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      return route.fulfill({ response, json: change(await response.json()) });
    });
  };
  const base = await (await fetch(`${api}/clubs/three-wolves/config`)).json();
  const secondClub = async (context) => {
    const cors = CORS(APP);
    const json = (body) => ({ status: 200, headers: { ...cors, "content-type": "application/json", "cache-control": "no-store" }, body: JSON.stringify(body) });
    const serve = (url, body) => context.route(url, (route) => (route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: cors }) : route.fulfill(json(body))));
    const tuesdayIn = (weeks) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + ((2 - d.getUTCDay() + 7) % 7 || 7) + 7 * weeks); return d.toISOString().slice(0, 10); };
    await context.route(`${api}/clubs`, async (route) => {
      if (route.request().method() === "OPTIONS") return route.fallback();
      const response = await route.fetch();
      const body = await response.json();
      body.clubs.push({ ...body.clubs[0], slug: "harbour-smash", name: "Harbour Smash", role: "member", canOpenAdmin: false });
      return route.fulfill({ response, json: body });
    });
    await serve(`${api}/clubs/harbour-smash/config`, { ...base, club: { ...base.club, slug: "harbour-smash", name: "Harbour Smash", currency: "AUD", country: "AU" }, modules: base.modules.filter((m) => m !== "arena"), theme: { ...base.theme, scheme: "test", artSet: "luvallplay", logoUrl: null, light: { ...base.theme.light, primary: "#7a1f3d", "on-primary": "#ffffff" }, dark: { ...base.theme.dark, primary: "#b0486a" } }, terms: { ...base.terms, visionName: "Smash Cam", localized: {} } });
    await context.route(`${api}/clubs/harbour-smash/me`, async (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const mine = await (await fetch(`${api}/clubs/three-wolves/me`, { headers: { authorization: route.request().headers().authorization } })).json();
      const days = [0, 1, 2].map((w) => ({ date: tuesdayIn(w), startTime: `${tuesdayIn(w)}T05:30:00Z`, endTime: `${tuesdayIn(w)}T07:30:00Z`, location: "Harbour Hall", included: false, booked: false, absent: false, paused: false, closed: false, bookable: true, spots: 6 - w }));
      return route.fulfill(json({ ...mine, membership: null, join: { monthly: 4000, quarterly: 11000, days: ["tuesday"] }, calendar: days, inbox: { unread: 1, latest: [] }, welcome: false }));
    });
    await serve(`${api}/clubs/harbour-smash/shop`, { products: [], orders: [], cash: false });
    await serve(`${api}/clubs/harbour-smash/me/photos`, { photos: [], uploadMode: null, perDay: 20 });
    await serve(`${api}/clubs/harbour-smash/player/stats`, { error: "not_found" });
  };
  const noMarket = async (context) => {
    await context.route(new RegExp(`^${api}/market/listings(\\?|$)`), (route) => (route.request().method() === "GET" ? route.fulfill({ status: 200, headers: { ...CORS(APP), "content-type": "application/json" }, body: JSON.stringify({ listings: [], next: null }) }) : route.fallback()));
  };
  const click = (selector) => async (page) => { await page.locator(selector).first().click(); await page.waitForTimeout(500); };

  // name → the address, and what to change or do first. `as`: whose session (Mia's unless said).
  const SCREENS = {
    home: { path: "/home" },
    "home-calendar-open": { path: "/home", then: click(".next-cal-toggle") },
    "home-alert": { path: "/home", with: meWith((m) => ({ ...m, membership: m.membership && { ...m.membership, status: "past_due" } })) },
    "home-no-day": { path: "/home", with: meWith((m) => ({ ...m, calendar: [], membership: null, join: { monthly: 4800, quarterly: 13000, days: ["friday"] } })) },
    "home-welcome": { path: "/home", with: meWith((m) => ({ ...m, welcome: true })) },
    "home-no-market": { path: "/home", with: noMarket },
    "home-clubs": { path: "/home", with: secondClub },
    community: { path: "/community" },
    "community-marketplace": { path: "/market" },
    "community-marketplace-empty": { path: "/market", with: noMarket },
    "my-profile": { path: `/community/people/${ids.me}` },
    "my-profile-marketplace": { path: `/community/people/${ids.me}?tab=listings` },
    "profile-other": { path: `/community/people/${ids.other}` },
    me: { path: "/me" },
    "me-listings": { path: "/me?tab=listings" },
    "me-posts": { path: "/me?tab=posts" },
    "stats-clubs": { path: "/me/stats", with: secondClub },
    "me-clubs": { path: "/me", with: secondClub },
    stats: { path: "/me/stats" },
    calendar: { path: "/calendar" },
    "my-listings": { path: "/market/mine" },
    listing: { path: `/market/${ids.listing}`, as: "player" },
  };
  const names = (process.env.SHOTS_SCREENS ?? Object.keys(SCREENS).join(",")).split(",");

  const open = async (viewport, colorScheme, lang, screen) => {
    const context = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 1, serviceWorkers: "block", locale: lang === "vi" ? "vi-VN" : lang === "zh" ? "zh-CN" : "en-NZ", timezoneId: "Pacific/Auckland" });
    await storePhotos(context);
    await context.addInitScript(([t, l, nav]) => {
      if (!sessionStorage.getItem("e2e-seeded")) {
        localStorage.setItem("lp.token", t);
        localStorage.setItem("lp.lang", l);
        localStorage.setItem("luvallplay.navV2", nav === "v2" ? "1" : "0");
        sessionStorage.setItem("e2e-seeded", "1");
      }
    }, [tokens[screen.as ?? "member"].token, lang, NAV]);
    if (screen.with) await screen.with(context);
    return context;
  };

  if (process.env.SHOTS_SERVE) {
    const info = { app: APP, api, nav: NAV, tokens, ids, screens: Object.fromEntries(Object.entries(SCREENS).map(([k, v]) => [k, v.path])) };
    writeFileSync(process.env.SHOTS_SERVE === "1" ? path.join(APP_DIR, OUT, "serve.json") : process.env.SHOTS_SERVE, JSON.stringify(info, null, 2));
    console.log(JSON.stringify(info));
    await new Promise((resolve) => { process.on("SIGTERM", resolve); process.on("SIGINT", resolve); });
  } else {
    browser = await chromium.launch();
    mkdirSync(DIR, { recursive: true });
    for (const name of names) {
      const screen = SCREENS[name];
      if (!screen) throw new Error(`no screen named ${name}`);
      for (const [device, viewport] of Object.entries(SIZES)) {
        for (const colorScheme of SCHEMES) {
          for (const lang of LANGS) {
            const context = await open(viewport, colorScheme, lang, screen);
            const page = await context.newPage();
            page.on("pageerror", (e) => console.error(`${name}: ${String(e)}`));
            await page.goto(`${APP}${screen.path}`);
            await page.waitForSelector("[data-screen]", { timeout: 15_000 }).catch(() => console.error(`${name}: no screen`));
            await page.waitForLoadState("networkidle").catch(() => {});
            await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]') && [...document.images].every((i) => i.complete), null, { timeout: 10_000 }).catch(() => {});
            await page.waitForTimeout(700);
            if (screen.then) await screen.then(page).catch((e) => console.error(`${name}: ${e.message.split("\n")[0]}`));
            const height = await page.evaluate(() => window.innerHeight + Math.max(0, ...[".shell", ".shell-main"].map((sel) => { const el = document.querySelector(sel); return el ? el.scrollHeight - el.clientHeight : 0; })));
            await page.setViewportSize({ width: viewport.width, height: Math.min(Math.max(viewport.height, height), 6000) });
            await page.waitForTimeout(400);
            const file = path.join(DIR, `${NAV === "v2" ? "" : "legacy-"}${name}-${device}-${colorScheme}-${lang}.png`);
            await page.screenshot({ path: file, fullPage: true });
            console.log(`${path.relative(ROOT, file)} ${height}px`);
            await context.close();
          }
        }
      }
    }
  }
} finally {
  await browser?.close();
  await db.end();
  try {
    process.kill(-preview.pid, "SIGTERM");
  } catch {}
  env.stop();
}
