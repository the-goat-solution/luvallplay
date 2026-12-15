// End-to-end journeys for the players' app against the real API (a local
// production build of apps/web with a fresh local Postgres) and a production
// build of the app served on its own origin, so CORS and the page's
// Content-Security-Policy are the real ones.
//
//   (cd ../web && E2E_BUILD=1 npm run build) && pnpm --filter app e2e
//
// Covers the Phase 4 gate's club theming rows (decision AM): Luvallplay's
// look before sign-in, the club's after, an invite link applies the club's
// look first, switching clubs changes it at once; plus modules, the window
// classes, languages, sign-out and axe. Synthetic people only; email is
// captured, never sent.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const APP_DIR = path.resolve(import.meta.dirname, "..", "..");
const WEB_DIR = path.resolve(APP_DIR, "..", "web");
const APP_PORT = Number(process.env.E2E_APP_PORT ?? 4173);
const APP = `http://localhost:${APP_PORT}`;
const OUT = "dist-e2e";

// Playwright is preinstalled globally (resolved through NODE_PATH, which only require() uses).
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const pg = createRequire(path.join(WEB_DIR, "package.json"))("pg");

const COURT_GREEN = "#0e6b4f";
const NAVY = "#184467";
const NAVY_DARK_MODE = "#1e5a8a";
// 382: half of iPhone Duo's inner display in Split View; 466: its outer display's width (on a phone-height window here).
const WIDTHS = [320, 375, 382, 466, 600, 840, 1200];
const NAV_AT = { 320: "bar", 375: "bar", 382: "bar", 466: "bar", 600: "rail", 840: "rail", 1200: "sidebar" };
const PHONE = { width: 375, height: 812 };
const STORE = { ios: "https://apps.apple.com/app/luvallplay/id0000000000", android: "https://play.google.com/store/apps/details?id=com.luvallplay.app" };

let env;
let PEOPLE;
let JOIN_CLUB_SQL;
let preview;
let browser;
let db;
let api;

before(async () => {
  // The API allows this origin, exactly as APP_ORIGINS will in production.
  process.env.APP_ORIGINS = APP;
  // The players' app address (cutover B2 and B4): the website hands members over to this app, and player emails link here.
  process.env.PLAYER_APP_URL = APP;
  // Juniors is hidden platform-wide (Phase 3b ships dark). The test server offers it, as a preview would;
  // it stays off for the club until a journey switches it on (the Family journeys).
  process.env.JUNIORS_AVAILABILITY = "available";
  // A throwaway key so a made-up child's medical note can be encrypted in these journeys.
  process.env.JUNIORS_KEKS = `e2e:${Buffer.alloc(32, 7).toString("base64")}`;
  // Luvallplay's published safety contact (Social): Settings shows it to people with Social (APP65).
  process.env.SAFETY_CONTACT_EMAIL = "safety@e2e.test";
  process.chdir(WEB_DIR); // the environment script runs the web app's own scripts
  const e2e = await import(path.join(WEB_DIR, "scripts/e2e/env.mjs"));
  PEOPLE = e2e.PEOPLE;
  JOIN_CLUB_SQL = e2e.JOIN_CLUB_SQL;
  env = await e2e.startEnv({ log: () => {} });
  api = `${env.base}/api/v1/app`;

  // Store links as if the store apps were live, so "Get the app" can be seen (APP49); computers never get it.
  // VITE_E2E: /vision/track?demo=1 (the tracker's demo sandbox) is honoured only in this build, a test build or dev.
  const build = spawnSync("npx", ["vite", "build", "--outDir", OUT, "--emptyOutDir"], { cwd: APP_DIR, encoding: "utf8", env: { ...process.env, VITE_API_BASE: env.base, VITE_APP_STORE_URL: STORE.ios, VITE_PLAY_STORE_URL: STORE.android, VITE_E2E: "1" } });
  assert.equal(build.status, 0, `app build failed:\n${build.stdout}\n${build.stderr}`);
  preview = spawn("npx", ["vite", "preview", "--outDir", OUT, "--port", String(APP_PORT), "--strictPort"], { cwd: APP_DIR, stdio: "ignore", detached: true });
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(APP)).ok) break;
    } catch {}
    if (i > 80) throw new Error("the app's preview server did not start");
    await new Promise((r) => setTimeout(r, 250));
  }
  browser = await chromium.launch();
  db = new pg.Client({ connectionString: env.dbUrl });
  await db.connect();
  // The Marketplace is a hidden module: the harness writes club 1's row on (for the web journeys), and here
  // it starts off, as for every club outside the pilot list, so Home is what most people see. The
  // Marketplace's own journeys (APP71–APP75) switch it on and back off.
  await db.query(`UPDATE tenant_modules SET enabled = FALSE WHERE tenant_id = 1 AND module_id = 'marketplace'`);
});

after(async () => {
  await db?.end();
  await browser?.close();
  try {
    process.kill(-preview.pid, "SIGTERM");
  } catch {}
  env?.stop();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function outboxCode(email) {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${env.base}/api/dev/outbox?to=${encodeURIComponent(email.trim().toLowerCase())}`);
    const { mail } = await r.json();
    const last = mail[mail.length - 1];
    const m = last && `${last.subject} ${last.text} ${last.html}`.match(/\b(\d{6})\b/);
    if (m) return m[1];
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error(`no code emailed to ${email}`);
}

/** A session made the way the server stores one (only the token's SHA-256), so sign-in rate limits stay on. */
async function sessionToken(email) {
  const { rows } = await db.query(`SELECT id FROM players WHERE email = $1 AND deleted_at IS NULL`, [email]);
  // An account made straight in the database is in no club yet.
  await db.query(JOIN_CLUB_SQL, [rows[0].id]);
  const token = randomBytes(32).toString("base64url");
  await db.query(`INSERT INTO player_sessions (player_id, token_hash, user_agent, expires_at) VALUES ($1, $2, 'e2e-app', NOW() + INTERVAL '90 days')`, [rows[0].id, createHash("sha256").update(token).digest("hex")]);
  return token;
}

/** A browser context already signed in as `email` (the token is in the app's storage before it starts). */
async function signedIn(email, options = {}) {
  const token = await sessionToken(email);
  // The app's service worker is blocked unless a journey is about it: a page
  // it controls can bypass context.route, so the stand-ins (Stripe, the
  // photo store, failing calls) would be skipped.
  const context = await browser.newContext({ viewport: PHONE, serviceWorkers: "block", ...options });
  await context.addInitScript((t) => {
    if (!sessionStorage.getItem("e2e-seeded")) {
      localStorage.setItem("lp.token", t);
      sessionStorage.setItem("e2e-seeded", "1");
    }
  }, token);
  return { context, token };
}

/** With E2E_SHOTS: the page as it is now, 393×852, in light and in dark (name-light.png, name-dark.png). */
async function shots(page, name, target = page, size = { width: 393, height: 852 }) {
  const dir = process.env.E2E_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const was = page.viewportSize();
  await page.setViewportSize(size);
  for (const scheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(250);
    await target.screenshot({ path: `${dir}/${name}-${scheme}.png` });
  }
  await page.emulateMedia({ colorScheme: null });
  if (was) await page.setViewportSize(was);
}

const look = (page) =>
  page.evaluate(() => ({
    primary: getComputedStyle(document.documentElement).getPropertyValue("--primary").trim().toLowerCase(),
    look: document.documentElement.dataset.look,
    mode: document.documentElement.getAttribute("data-theme"),
    lang: document.documentElement.lang,
  }));

const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));

const tabLabels = (page) => page.locator(".shell-nav .tab span").allTextContents();

/**
 * Home's Play calendar opens inside the status block (screens/me/NextUp.tsx): closed until the person opens it with its
 * button ("Play calendar", aria-expanded), and kept open on this device after that. `name`: the button's words (another language).
 */
async function openCalendar(page, name = "Play calendar") {
  const toggle = page.locator(".next-block").getByRole("button", { name, exact: true });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  await page.locator(".next-cal .cal-card").waitFor();
}

/** Home's Play calendar in its List view (the next five play days); the choice is kept on this device. */
async function listView(page) {
  await openCalendar(page);
  const list = page.getByRole("region", { name: "Play calendar" }).getByRole("group", { name: "Calendar view" }).getByRole("button", { name: "List", exact: true });
  if ((await list.getAttribute("aria-pressed")) !== "true") await list.click();
  await page.locator(".cal-card .cal-rows").waitFor();
}

/** The full calendar (Home's "Show all (n)"): every play day of the five weeks, by month, as rows. */
const CALENDAR_READY = '[data-screen="calendar"][data-state="ready"]';
async function allDays(page) {
  await openCalendar(page);
  await page.getByRole("region", { name: "Play calendar" }).getByRole("link", { name: /^Show all \(\d+\)/ }).click();
  await page.waitForSelector(CALENDAR_READY);
}

/** A calendar row's ⋮: the day's actions, in a sheet. */
async function dayActions(row) {
  await row.getByRole("button", { name: /^Actions for / }).click();
  const sheet = row.page().getByRole("dialog", { name: /^Actions for / });
  await sheet.waitFor();
  return sheet;
}

/** The Me screen with its data (not the loading skeleton). */
const ME_READY = '[data-screen="nav_home"][data-state="ready"]';
/** The club shop page (/shop) with the clubs' configs known. */
const SHOP_READY = '[data-screen="shop"][data-state="ready"]';
/** My profile with the membership loaded (the pill says what it is). */
const PROFILE_READY = '[data-screen="nav_profile"] .profile-head .pill';

/** How far anything scrolls sideways: the page, or the shell and its content, which hold the page's scroll (styles/app.css). */
const sideways = (page) =>
  page.evaluate(() =>
    Math.max(
      document.documentElement.scrollWidth - window.innerWidth,
      ...[".shell", ".shell-main"].map((sel) => {
        const el = document.querySelector(sel);
        return el ? el.scrollWidth - el.clientWidth : 0;
      }),
    ),
  );

/** A whole-page screenshot: only the shell's content scrolls, so the window is made as tall as the content first. */
async function wholePage(page, options) {
  const extra = await page.evaluate(() =>
    Math.max(0, ...[".shell", ".shell-main"].map((sel) => {
      const el = document.querySelector(sel);
      return el ? el.scrollHeight - el.clientHeight : 0;
    })),
  );
  const viewport = page.viewportSize();
  if (extra > 0) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height + extra });
    await page.waitForTimeout(150);
  }
  await page.screenshot({ ...options, fullPage: true });
  if (extra > 0) await page.setViewportSize(viewport);
}

/** Console errors and failed requests, so a CSP or CORS refusal fails the journey. */
function watch(page) {
  const problems = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(String(e)));
  return problems;
}

const CORS = { "access-control-allow-origin": APP, "access-control-allow-credentials": "true", "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, POST, OPTIONS", vary: "Origin" };

/** Answers `url` with JSON as the API would, preflight included. */
async function serveJson(context, url, makeBody) {
  await context.route(url, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" }, body: JSON.stringify(await makeBody()) });
  });
}

const realConfig = async () => (await fetch(`${api}/clubs/three-wolves/config`)).json();

/** A synthetic second club for one browser context: listed beside Three Wolves, with its own look and no Arena. */
// Harbour Smash's play days: Tuesdays with casual spots, two weeks out, and a conversation.
const tuesdayIn = (weeks) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + ((2 - d.getUTCDay() + 7) % 7 || 7) + 7 * weeks);
  return d.toISOString().slice(0, 10);
};
const HARBOUR_DAYS = [0, 1].map((w) => ({ date: tuesdayIn(w), startTime: `${tuesdayIn(w)}T05:30:00Z`, endTime: `${tuesdayIn(w)}T07:30:00Z`, location: "Harbour Hall", included: false, booked: false, absent: false, paused: false, closed: false, bookable: true, spots: 6 - w }));
const HARBOUR_THREAD = { id: 1, subject: "New courts on Tuesdays", preview: "From next week we have two more courts.", unread: true, lastMessageAt: new Date().toISOString() };

async function withSecondClub(context) {
  const base = await realConfig();
  const second = {
    ...base,
    club: { ...base.club, slug: "harbour-smash", name: "Harbour Smash", currency: "AUD", country: "AU" },
    modules: base.modules.filter((m) => m !== "arena"),
    theme: { ...base.theme, scheme: "test", artSet: "luvallplay", logoUrl: null, light: { ...base.theme.light, primary: "#7a1f3d", "on-primary": "#ffffff" }, dark: { ...base.theme.dark, primary: "#b0486a" } },
    terms: { ...base.terms, visionName: "Smash Cam", localized: {} },
  };
  await context.route(`${api}/clubs`, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const response = await route.fetch();
    const json = await response.json();
    json.clubs.push({ ...json.clubs[0], slug: "harbour-smash", name: "Harbour Smash", role: "member", canOpenAdmin: false });
    return route.fulfill({ response, json });
  });
  await serveJson(context, `${api}/clubs/harbour-smash/config`, async () => second);
  // Its Me: the same person, no membership there yet.
  await context.route(`${api}/clubs/harbour-smash/me`, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const auth = route.request().headers().authorization;
    const mine = await (await fetch(`${api}/clubs/three-wolves/me`, { headers: { authorization: auth } })).json();
    const body = { ...mine, membership: null, join: { monthly: 4000, quarterly: 11000, days: ["tuesday"] }, calendar: HARBOUR_DAYS, inbox: { unread: 1, latest: [HARBOUR_THREAD] }, welcome: false };
    return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" }, body: JSON.stringify(body) });
  });
  await serveJson(context, `${api}/clubs/harbour-smash/messages`, async () => ({ threads: [{ ...HARBOUR_THREAD, status: "open", lastSender: "admin" }] }));
  await serveJson(context, `${api}/clubs/harbour-smash/messages/1`, async () => ({ thread: { id: 1, subject: HARBOUR_THREAD.subject, status: "open", messages: [{ id: 1, sender: "admin", body: HARBOUR_THREAD.preview, createdAt: HARBOUR_THREAD.lastMessageAt }] } }));
  // Its Player and Vision: the same person's, as Three Wolves answers them (the shapes are what matter here).
  const mirror = async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = route.request().url().replace("/clubs/harbour-smash/", "/clubs/three-wolves/");
    const answer = await fetch(url, { headers: { authorization: route.request().headers().authorization } });
    return route.fulfill({ status: answer.status, headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" }, body: await answer.text() });
  };
  await context.route(`${api}/clubs/harbour-smash/me/stats`, mirror);
  await context.route(new RegExp(`^${api.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/clubs/harbour-smash/vision(\\?.*)?$`), mirror);
  // Its shop: open, nothing in it yet.
  await serveJson(context, `${api}/clubs/harbour-smash/shop`, async () => ({ products: [], orders: [], cash: false }));
  await serveJson(context, `${api}/clubs/harbour-smash/me/photos`, async () => ({ photos: [], uploadMode: null, perDay: 20 }));
}

// ---------------------------------------------------------------------------
// Journeys
// ---------------------------------------------------------------------------

describe("APP · the Luvallplay frame and the club's look (decision AM)", () => {
  test("APP1 · sign in by email code: Luvallplay's look before, the club's after; sign out returns to Luvallplay", async () => {
    const context = await browser.newContext({ viewport: PHONE, serviceWorkers: "block" });
    const page = await context.newPage();
    const problems = watch(page);
    await page.goto(APP);
    await page.waitForURL(`${APP}/signin`);
    await page.waitForSelector("text=Luvallplay");
    assert.deepEqual(await look(page), { primary: COURT_GREEN, look: "luvallplay", mode: "light", lang: "en" });
    assert.equal(await page.title(), "Sign in · Luvallplay");

    await fetch(`${env.base}/api/dev/outbox`, { method: "DELETE" });
    await page.getByLabel("Email").fill("  Mia.Member@E2E.test ");
    await page.getByRole("button", { name: "Send my code" }).click();
    await page.waitForSelector("text=Check your email");
    assert.equal((await look(page)).primary, COURT_GREEN, "the code step is still Luvallplay's");
    await page.getByLabel("6-digit code").fill(await outboxCode(PEOPLE.member.email));
    await page.getByRole("button", { name: "Sign in" }).click();

    await page.waitForURL(`${APP}/home`);
    await page.waitForSelector(".shell");
    await page.waitForFunction((navy) => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim().toLowerCase() === navy, NAVY);
    assert.deepEqual(await look(page), { primary: NAVY, look: "club", mode: "light", lang: "en" });
    assert.equal(await page.locator(".club-name").textContent(), "Three Wolves Badminton Club");
    assert.equal(await page.title(), "Home · Three Wolves Badminton Club · Luvallplay");
    assert.equal(await page.locator('meta[name="theme-color"]').getAttribute("content"), NAVY);
    await page.waitForSelector(ME_READY);
    // The club's own word for Vision is on the tab; the frame's mark stays.
    assert.deepEqual(await tabLabels(page), ["Home", "Player", "Arena", "Leaderboard", "Wolf Vision"]);
    assert.match(await page.locator(".shell-foot").textContent(), /on Luvallplay/);
    // Whose font (owner, 2 Dec 2026): the club's face only on what belongs to the club (its name here); the frame stays Luvallplay's.
    const fonts = await page.evaluate(() => ({
      club: getComputedStyle(document.documentElement).getPropertyValue("--club-font-display"),
      frame: getComputedStyle(document.documentElement).getPropertyValue("--font-display"),
      name: getComputedStyle(document.querySelector(".club-name")).fontFamily,
    }));
    assert.match(fonts.club, /Copperplate/);
    assert.match(fonts.name, /Copperplate/);
    assert.match(fonts.frame, /Barlow Condensed/);
    // One club: no switcher. A plain member: no Club admin button.
    assert.equal(await page.getByRole("button", { name: "Switch club" }).count(), 0);

    // The session is the real one, and it survives a reload.
    const token = await page.evaluate(() => localStorage.getItem("lp.token"));
    assert.equal((await fetch(`${api}/auth/session`, { headers: { Authorization: `Bearer ${token}` } })).status, 200);
    await page.reload();
    await page.waitForSelector(ME_READY);
    assert.equal((await look(page)).primary, NAVY);

    await page.getByRole("link", { name: "My profile" }).click();
    await page.waitForURL(`${APP}/profile`);
    await page.waitForSelector("text=Signed in as mia.member@e2e.test");
    assert.equal(await page.getByRole("button", { name: "Club admin" }).count(), 0);
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await page.waitForURL(`${APP}/signin`);
    await page.waitForFunction((green) => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim().toLowerCase() === green, COURT_GREEN);
    assert.deepEqual(await look(page), { primary: COURT_GREEN, look: "luvallplay", mode: "light", lang: "en" });
    assert.equal(await page.evaluate(() => localStorage.getItem("lp.token")), null);
    assert.equal((await fetch(`${api}/auth/session`, { headers: { Authorization: `Bearer ${token}` } })).status, 401, "the session ended on the server too");
    // Signed out means signed out: the app's screens send you to sign-in, which then opens the screen asked for (cutover B3).
    await page.goto(`${APP}/settings`);
    await page.waitForURL(`${APP}/signin?next=%2Fsettings`);
    assert.deepEqual(problems, [], "no console errors (CSP, CORS) on the way");
    await context.close();
  });

  test("APP2 · a wrong code and a bad email say so, in words, and nobody is signed in", async () => {
    const context = await browser.newContext({ viewport: PHONE, serviceWorkers: "block" });
    const page = await context.newPage();
    await page.goto(`${APP}/signin`);
    await page.getByLabel("Email").fill("not-an-email");
    await page.getByRole("button", { name: "Send my code" }).click();
    await page.waitForSelector("text=That doesn't look like an email address.");
    await page.getByLabel("Email").fill(PEOPLE.hidden.email);
    await page.getByRole("button", { name: "Send my code" }).click();
    await page.getByLabel("6-digit code").fill("000000");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForSelector("text=That code isn't right, or it has expired.");
    assert.equal(await page.evaluate(() => localStorage.getItem("lp.token")), null);
    assert.equal(new URL(page.url()).pathname, "/signin");
    await context.close();
  });

  test("APP2b · Send a new code: after a pause, said when sent, and the new code signs in", async () => {
    const context = await browser.newContext({ viewport: PHONE, serviceWorkers: "block" });
    // Its two code requests come from an address of their own, so they don't
    // use up the ten per address per 15 minutes the other journeys share.
    await context.route(`${api}/auth/email/start`, (route) =>
      route.request().method() === "OPTIONS" ? route.fallback() : route.continue({ headers: { ...route.request().headers(), "x-forwarded-for": "203.0.113.9" } }),
    );
    const page = await context.newPage();
    await page.clock.install();
    await page.goto(`${APP}/signin`);
    await fetch(`${env.base}/api/dev/outbox`, { method: "DELETE" });
    await page.getByLabel("Email").fill(PEOPLE.coach.email);
    await page.getByRole("button", { name: "Send my code" }).click();
    await page.waitForSelector("text=Check your email");
    const first = await outboxCode(PEOPLE.coach.email);
    // Not straight away: the email may just be slow.
    assert.equal(await page.getByRole("button", { name: /Send a new code \(\d+s\)/ }).isDisabled(), true);
    await page.clock.fastForward(31_000);
    await fetch(`${env.base}/api/dev/outbox`, { method: "DELETE" });
    await page.getByRole("button", { name: "Send a new code", exact: true }).click();
    await page.getByRole("status").filter({ hasText: `A new code is on its way to ${PEOPLE.coach.email}` }).waitFor();
    const second = await outboxCode(PEOPLE.coach.email);
    assert.notEqual(second, first);
    await page.getByLabel("6-digit code").fill(second);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${APP}/home`);
    await context.close();
  });

  test("APP3 · a club's invite link applies the club's look before sign-in, then opens that club", async () => {
    const context = await browser.newContext({ viewport: PHONE, serviceWorkers: "block" });
    const page = await context.newPage();
    const problems = watch(page);
    await page.goto(`${APP}/c/three-wolves`);
    await page.waitForSelector("text=Sign in to open Three Wolves Badminton Club in the app.");
    assert.deepEqual(await look(page), { primary: NAVY, look: "club", mode: "light", lang: "en" });
    assert.equal(await page.locator("h1").textContent(), "Three Wolves Badminton Club");
    assert.match(await page.locator("footer").textContent(), /on Luvallplay/);
    assert.equal(await page.evaluate(() => localStorage.getItem("lp.token")), null, "nobody is signed in yet");

    await fetch(`${env.base}/api/dev/outbox`, { method: "DELETE" });
    await page.getByLabel("Email").fill(PEOPLE.player.email);
    await page.getByRole("button", { name: "Send my code" }).click();
    await page.waitForSelector("text=Check your email");
    assert.equal((await look(page)).primary, NAVY, "the club's look stays through sign-in");
    await page.getByLabel("6-digit code").fill(await outboxCode(PEOPLE.player.email));
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(`${APP}/home`);
    await page.waitForSelector(ME_READY);
    assert.equal(await page.evaluate(() => localStorage.getItem("lp.club")), "three-wolves");
    assert.equal((await look(page)).primary, NAVY);
    assert.deepEqual(problems, []);

    // Already signed in: the link goes straight to the club.
    await page.goto(`${APP}/c/three-wolves`);
    await page.waitForURL(`${APP}/home`);
    await context.close();
  });

  test("APP3 · an invite link to a club that doesn't exist (or a malformed one) keeps Luvallplay's look and still offers sign-in", async () => {
    const context = await browser.newContext({ viewport: PHONE, serviceWorkers: "block" });
    const page = await context.newPage();
    for (const slug of ["no-such-club", "Not%20A%20Slug"]) {
      await page.goto(`${APP}/c/${slug}`);
      await page.waitForSelector("text=We can't find that club.");
      assert.deepEqual(await look(page), { primary: COURT_GREEN, look: "luvallplay", mode: "light", lang: "en" });
      assert.equal(await page.getByLabel("Email").count(), 1);
    }
    await context.close();
  });

  test("APP4 · several clubs: Home brings them together in Luvallplay's look, each item tagged with its club; the filter narrows it and is kept", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    await withSecondClub(context);
    const page = await context.newPage();
    const problems = watch(page);
    await page.goto(`${APP}/me`);
    await page.waitForSelector(`${ME_READY}[data-home="clubs"]`);
    assert.deepEqual(await look(page), { primary: COURT_GREEN, look: "luvallplay", mode: "light", lang: "en" }, "Home is Luvallplay's, not one club's");
    assert.equal(await page.locator(".shell-head .club-name").textContent(), "Luvallplay");
    assert.equal(await page.getByRole("button", { name: "Switch club" }).count(), 0, "no switching on Home");

    const filter = page.getByRole("group", { name: "Show" });
    const names = (buttons) => buttons.evaluateAll((els) => els.map((b) => (b.querySelector(".club-tag-name") ?? b).textContent.trim()));
    assert.deepEqual(await names(filter.getByRole("button")), ["All clubs", "Three Wolves Badminton Club", "Harbour Smash"]);
    // Next up is the earliest day across clubs, with its club.
    const next = page.locator(".next-up");
    assert.match(await next.textContent(), /Three Wolves Badminton Club/);
    // The way in at the club she isn't a member of; memberships themselves are in My profile.
    assert.equal(await page.locator(".membership").count(), 0);
    assert.match(await page.locator(".join").textContent(), /Harbour Smash/);
    // One calendar, opened inside the status card: both clubs' days. In the week strip each club's dots are in its own colour.
    await openCalendar(page);
    const harbourDay = page.locator(`.cal-day[data-date="${HARBOUR_DAYS[0].date}"]`);
    assert.equal(await harbourDay.locator(".cal-dot-open").evaluate((el) => el.style.getPropertyValue("--club")), "#7a1f3d", "Harbour's dot, in Harbour's colour");
    assert.match(await harbourDay.getAttribute("aria-label"), /1 session, 6 spots left$/);
    // The full calendar: each row its club's, the Harbour days bookable there, in its money.
    await allDays(page);
    const days = page.locator(".cal-row");
    const clubOfRow = await days.evaluateAll((rows) => rows.map((r) => r.querySelector(".club-tag-name")?.textContent));
    assert.ok(clubOfRow.includes("Harbour Smash") && clubOfRow.includes("Three Wolves Badminton Club"), JSON.stringify(clubOfRow));
    assert.match(await days.filter({ hasText: "Harbour Smash" }).first().locator(".cal-chip").textContent(), /^6 spots left · \$10/, "Harbour's price, in its money");
    const sheet = await dayActions(days.filter({ hasText: "Harbour Smash" }).first());
    assert.equal(await sheet.getByRole("button", { name: /^Book · \$10/ }).count(), 1);
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await page.goBack();
    await page.waitForSelector(ME_READY);
    // Messages from both: the messages icon in the top bar counts both (Home has no Messages card, and no shortcuts).
    assert.equal(await page.locator(".top-actions .badge").textContent(), "2", "the messages icon counts both clubs");
    assert.equal(await page.locator(".quick-links").count(), 0, "no shortcuts on Home");
    assert.equal(await page.locator(".threads").count(), 0, "no Messages card on Home");
    assert.equal(await page.locator('[id]').evaluateAll((els) => { const ids = els.map((e) => e.id); return ids.length - new Set(ids).size; }), 0, "no id twice on the page");

    // Narrowed to one club: only its things; kept after a reload.
    await filter.getByRole("button", { name: "Harbour Smash" }).click();
    await filter.getByRole("button", { name: "Three Wolves Badminton Club" }).click();
    assert.equal(await page.locator(".join").count(), 0, "narrowed to Three Wolves: no way in to Harbour");
    await filter.getByRole("button", { name: "Harbour Smash" }).click();
    assert.equal(await page.locator(".join").count(), 1);
    await listView(page);
    assert.deepEqual([...new Set(await page.locator(".cal-row .club-tag-name").allTextContents())], ["Harbour Smash"]);
    await page.reload();
    await page.waitForSelector(ME_READY);
    assert.equal(await filter.getByRole("button", { name: "Harbour Smash" }).getAttribute("aria-pressed"), "true");
    await filter.getByRole("button", { name: "All clubs" }).click();
    assert.equal(await page.locator(".next-block").getByRole("button", { name: "Play calendar" }).getAttribute("aria-expanded"), "true", "the calendar left open, kept on this device");
    assert.ok((await page.locator(".cal-row").count()) > 2, "the List view, kept on this device");

    // My profile: one card per club, each tagged; the pill counts the memberships.
    await page.locator(".top-actions .head-avatar").click();
    await page.waitForSelector(PROFILE_READY);
    assert.equal(await page.locator(".profile-head .pill").textContent(), "Member at 1 of 2 clubs");
    assert.match(await page.locator(".membership").textContent(), /Three Wolves Badminton Club/);
    assert.match(await page.locator(".join").textContent(), /Harbour Smash/);
    assert.deepEqual((await look(page)).look, "luvallplay");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("APP4b · several clubs: a club's space wears its look and is picked in the top bar; a club without the space isn't offered; back on Home it's Luvallplay's at once", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    await withSecondClub(context);
    const page = await context.newPage();
    const problems = watch(page);
    await page.goto(`${APP}/vision`);
    await page.waitForSelector('[data-screen="nav_vision"]');
    assert.equal((await look(page)).primary, NAVY);
    // Every club's tabs, each in the words of the club it opens.
    assert.deepEqual(await tabLabels(page), ["Home", "Player", "Arena", "Leaderboard", "Wolf Vision"]);

    const picker = page.getByRole("button", { name: /Three Wolves Badminton Club, Switch club/ });
    await picker.click();
    assert.deepEqual(await page.locator(".switcher-item .switcher-name").allTextContents(), ["Three Wolves Badminton Club", "Harbour Smash"]);
    await page.getByRole("button", { name: "Harbour Smash" }).click();
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim().toLowerCase() === "#7a1f3d");
    assert.equal(await page.locator(".shell-head .club-name").textContent(), "Harbour Smash");
    assert.equal(await page.locator(".shell-head .club-logo").count(), 0, "nothing of the last club's logo lingers");
    assert.deepEqual(await tabLabels(page), ["Home", "Player", "Arena", "Leaderboard", "Smash Cam"]);
    await page.waitForURL(`${APP}/vision`);

    // Harbour has no Arena: the Arena shows the club that has one, with nothing to pick.
    await page.locator(".shell-nav").getByRole("link", { name: "Arena" }).click();
    await page.waitForSelector('[data-screen="nav_arena"]');
    assert.equal((await look(page)).primary, NAVY);
    assert.equal(await page.getByRole("button", { name: /Switch club/ }).count(), 0);

    // Player: the last club picked (Harbour) is kept.
    await page.locator(".shell-nav").getByRole("link", { name: "Player" }).click();
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim().toLowerCase() === "#7a1f3d");

    const started = Date.now();
    await page.locator(".shell-nav").getByRole("link", { name: "Home" }).click();
    await page.waitForFunction((green) => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim().toLowerCase() === green, COURT_GREEN);
    assert.ok(Date.now() - started < 1500, "the look changes at once");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("APP4c · several clubs: one inbox for all of them; a conversation is its club's; a new message starts with the club", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    await withSecondClub(context);
    const page = await context.newPage();
    const problems = watch(page);
    await page.goto(`${APP}/inbox`);
    const list = page.locator(".inbox-list");
    await list.getByText("New courts on Tuesdays").waitFor();
    await list.getByText("Welcome to Fridays").waitFor();
    await list.getByRole("link", { name: /New courts on Tuesdays/ }).click();
    await page.waitForURL(/\/inbox\/1\?club=harbour-smash$/);
    const detail = page.locator(".inbox-detail");
    await detail.getByText("From next week we have two more courts.").waitFor();
    assert.match(await detail.locator(".message-who").first().textContent(), /^Harbour Smash/, "the club's own name on its messages");
    assert.match(await detail.textContent(), /Harbour Smash/);

    await page.goto(`${APP}/inbox/new`);
    const pick = page.locator(".pick-club");
    await pick.waitFor();
    assert.deepEqual(await pick.locator(".club-tag-name").allTextContents(), ["Three Wolves Badminton Club", "Harbour Smash"]);
    await pick.getByRole("link", { name: /Harbour Smash/ }).click();
    await page.waitForURL(/\/inbox\/new\?club=harbour-smash$/);
    assert.equal(await page.locator(".compose-to .club-tag-name").textContent(), "Harbour Smash");
    assert.match(await page.locator(".compose-to").textContent(), /^Write to/);
    assert.equal(await page.getByLabel("Subject").count(), 1);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("APP5b · Vision is for badminton clubs: a club that plays another sport has no Vision tab and no Vision screen, whatever it switched on", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    const base = await realConfig();
    assert.ok(base.modules.includes("vision") && base.club.sports.includes("badminton"), "Three Wolves plays badminton and has Vision on");
    await serveJson(context, `${api}/clubs/three-wolves/config`, async () => ({ ...base, club: { ...base.club, sports: ["tennis"] } }));
    const page = await context.newPage();
    await page.goto(`${APP}/home`);
    await page.waitForSelector(ME_READY);
    assert.deepEqual(await tabLabels(page), ["Home", "Player", "Arena", "Leaderboard"]);
    await page.goto(`${APP}/vision`);
    await page.waitForURL(`${APP}/home`);
    await context.close();
  });

  test("APP5 · a module the club has off: its tab and its screen are gone; the others stay", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    const base = await realConfig();
    await serveJson(context, `${api}/clubs/three-wolves/config`, async () => ({ ...base, modules: base.modules.filter((m) => m !== "vision") }));
    const page = await context.newPage();
    await page.goto(`${APP}/me`);
    await page.waitForSelector(ME_READY);
    assert.deepEqual(await tabLabels(page), ["Home", "Player", "Arena", "Leaderboard"]);
    await page.goto(`${APP}/vision`);
    await page.waitForURL(`${APP}/home`);
    await page.goto(`${APP}/arena`);
    await page.waitForSelector('[data-screen="nav_arena"]');
    await context.close();
  });

  test("APP6 · a token the server no longer accepts returns the app to sign-in", async () => {
    const { context, token } = await signedIn(PEOPLE.coach.email);
    const page = await context.newPage();
    await page.goto(`${APP}/me`);
    await page.waitForSelector(ME_READY);
    await db.query(`DELETE FROM player_sessions WHERE token_hash = $1`, [createHash("sha256").update(token).digest("hex")]);
    await page.reload();
    await page.waitForURL(`${APP}/signin`);
    assert.equal(await page.evaluate(() => localStorage.getItem("lp.token")), null);
    assert.equal((await look(page)).primary, COURT_GREEN);
    await context.close();
  });
});

describe("APP · Me (the home tab)", () => {
  const meFor = async (token) => (await fetch(`${api}/clubs/three-wolves/me`, { headers: { authorization: `Bearer ${token}` } })).json();
  // Formatted by the page's own browser, so the expected text uses the same date wording.
  const dayKey = (page, d) => page.evaluate((key) => new Date(`${key}T00:00:00Z`).toLocaleDateString("en-NZ", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }), d);
  // The Play calendar opens on the club's next play day, hers or not (src/screens/me/calendar.ts firstPlayDay). The
  // seed's Wednesday comes before her Friday except on a Wednesday or Thursday, so a journey about her day chooses it.
  const chooseDay = async (page, date) => {
    await openCalendar(page);
    await page.locator(`.cal-day[data-date="${date}"]`).click();
  };

  test("APP16 · a member's Me: header, next up, membership card, calendar and inbox, from the same data as the website", async () => {
    const { context, token } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const problems = watch(page);
    await page.goto(`${APP}/me`);
    await page.waitForSelector(ME_READY);
    const data = await meFor(token);
    // The greeting (no picture on Home: it's in the top bar), and the messages icon with the unread count.
    assert.match(await page.locator(".greeting h1").textContent(), /^Good (morning|afternoon|evening), Mia$/);
    assert.equal(await page.locator("[data-screen=nav_home] .avatar").count(), 0);
    assert.equal(await page.locator(".top-actions .head-icon").getAttribute("aria-label"), `Messages, ${data.inbox.unread} unread`);
    assert.equal(await page.locator(".top-actions .head-avatar").getAttribute("href"), "/profile");
    // Next up: her first Friday, included in her membership.
    const next = data.calendar.find((d) => !d.paused && (d.booked || d.included));
    const nextCard = page.getByRole("region", { name: "Next up" });
    assert.equal(await nextCard.locator(".next-date").textContent(), await dayKey(page, next.date));
    assert.match(await nextCard.textContent(), /Pioneer Stadium/);
    assert.match(await nextCard.textContent(), /Included/);
    assert.equal(await page.locator(".membership").count(), 0, "the membership is in My profile");
    assert.equal(await page.locator(".join").count(), 0, "no join card for a member");
    // The Play calendar is inside the status card, closed while there is a next play day (its button says so);
    // opened, it shows its week strip at the club's next play day (APP16b goes through it).
    const toggle = nextCard.getByRole("button", { name: "Play calendar", exact: true });
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    assert.equal(await page.getByRole("region", { name: "Play calendar" }).count(), 0, "closed: not on the page");
    await openCalendar(page);
    const calendar = page.getByRole("region", { name: "Play calendar" });
    assert.equal(await toggle.getAttribute("aria-controls"), await page.locator(".next-cal").getAttribute("id"));
    assert.equal(await calendar.getByRole("button", { name: "Week", exact: true }).getAttribute("aria-pressed"), "true");
    assert.equal(await calendar.locator('.cal-day[aria-pressed="true"]').getAttribute("data-date"), data.calendar[0].date);
    assert.equal(await calendar.getByRole("link", { name: `Show all (${data.calendar.length})` }).getAttribute("href"), "/calendar");
    // The status card (Home's one block) shows her standing as a member in one line: days left, and when it renews.
    assert.equal(await page.locator("[data-screen=nav_home] .hero").count(), 1, "one block: the status card");
    assert.equal(await nextCard.locator(".next-standing").textContent(), `${data.membership.daysLeft} ${data.membership.daysLeft === 1 ? "day" : "days"} left · Renews ${await dayKey(page, data.membership.periodEnd)}`);
    // Messages: no card and no shortcut on Home; the icon in the top bar (with the unread count) opens the inbox.
    assert.equal(await page.locator(".threads").count(), 0);
    assert.equal(await page.getByRole("region", { name: "Messages" }).count(), 0);
    assert.equal(await page.locator(".quick-links").count(), 0, "no shortcuts on Home");
    assert.equal(await page.locator(".top-actions .head-icon").getAttribute("href"), "/inbox");
    assert.equal(await page.locator(".welcome").count(), 0);
    // My profile (her picture in the top bar): name, the membership pill, and the membership: plan and day, status, days left, Manage.
    await page.locator(".top-actions .head-avatar").click();
    await page.waitForSelector(PROFILE_READY);
    assert.equal(await page.locator(".profile-head h1").textContent(), "Mia Member");
    assert.equal(await page.locator(".profile-head .pill").textContent(), `Active · renews ${await dayKey(page, data.membership.periodEnd)}`);
    const card = page.locator(".membership");
    assert.equal(await card.getByRole("heading").textContent(), "Monthly\u00a0· Fridays", "the plan and its day kept together (a no-break space)");
    assert.equal(await card.locator(".status").textContent(), "Active");
    assert.equal(await card.locator(".stat-value").textContent(), String(data.membership.daysLeft));
    const manage = card.getByRole("link", { name: /Manage membership/ });
    assert.equal(await manage.getAttribute("href"), "/membership");
    assert.equal(await page.locator(".join").count(), 0, "no join card for a member");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("APP16b · the Play calendar: a week strip (today filled, the day chosen ringed, a dot per session, arrows and the side chevrons move) or the next five as rows, kept on this device; a row opens the day's page, its ⋮ the day's actions; Show all lists every day", async () => {
    const { context, token } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const problems = watch(page);
    const data = await meFor(token);
    const next = data.calendar.find((d) => !d.paused && (d.booked || d.included));
    const plus = (key, n) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const absentRow = async () => (await db.query(`SELECT 1 FROM player_absences WHERE session_date = $1 AND email = $2`, [next.date, PEOPLE.member.email])).rowCount;
    try {
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      await openCalendar(page);
      const calendar = page.getByRole("region", { name: "Play calendar" });
      // Week: today is the filled one; the club's next play day is chosen. Hers, chosen: its button says all of it.
      assert.equal(await calendar.locator('.cal-day[aria-current="date"]').count(), 1);
      const chosen = calendar.locator('.cal-day[aria-pressed="true"]');
      assert.equal(await chosen.getAttribute("data-date"), data.calendar[0].date);
      await chooseDay(page, next.date);
      assert.equal(await chosen.getAttribute("data-date"), next.date);
      assert.match(await chosen.getAttribute("aria-label"), /, 1 session, Included$/);
      assert.equal(await chosen.locator(".cal-dot:not(.cal-dot-open)").count(), 1, "a filled dot: she's going");
      assert.equal(await calendar.locator(".cal-panel .cal-row-included").count(), 1, "the day's session under the strip");
      // One stop for the whole strip; the arrows move the choice and the focus, and what's under it follows.
      assert.equal(await calendar.locator('.cal-day[tabindex="0"]').count(), 1);
      await chosen.focus();
      await page.keyboard.press("ArrowDown");
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-date")), plus(next.date, 7));
      assert.equal(await calendar.locator('.cal-day[aria-pressed="true"]').getAttribute("data-date"), plus(next.date, 7));
      await page.keyboard.press("ArrowRight");
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-date")), plus(next.date, 8));
      await calendar.getByText("No play on this day.").waitFor();
      await calendar.getByRole("button", { name: "Today", exact: true }).click();
      assert.equal(await calendar.locator('.cal-day[aria-pressed="true"]').getAttribute("aria-current"), "date");
      // The chevrons each side of the strip: 44pt, a week on and back; at the first week "Previous week" is greyed, still focusable.
      const prevWeek = calendar.getByRole("button", { name: "Previous week" });
      const nextWeek = calendar.getByRole("button", { name: "Next week" });
      const page_ = (n) => page.waitForFunction((want) => { const el = document.querySelector(".cal-strip"); return Math.round(el.scrollLeft / el.clientWidth) === want; }, n);
      assert.equal(await prevWeek.getAttribute("aria-disabled"), "true");
      // Slim, so the days keep their width; 44pt tall, and the tap area reaches outward into the screen's side gutter (the card is flat: 8px), over no day and never past the screen's edge.
      for (const [chevron, out] of [[prevWeek, -1], [nextWeek, 1]]) {
        const b = await chevron.boundingBox();
        assert.ok(b.height >= 44 && b.width <= 28, JSON.stringify(b));
        const edge = out < 0 ? b.x - 7 : b.x + b.width + 7;
        assert.ok(edge > 0 && edge < (page.viewportSize()?.width ?? 0), "inside the screen");
        const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest(".cal-step")?.getAttribute("aria-label") ?? null, [edge, b.y + b.height / 2]);
        assert.equal(hit, await chevron.getAttribute("aria-label"), "44pt to touch, outward");
      }
      const dayBox = await calendar.locator(".cal-day").first().boundingBox();
      assert.ok(dayBox.height >= 44, "a day is 44pt tall at least");
      // The chevron follows the week once the page has rendered it (not the instant the scroll lands): wait for it, don't read it at once.
      const prevDisabled = (want) => page.waitForFunction((w) => (document.querySelector(".cal-step-prev")?.getAttribute("aria-disabled") ?? null) === w, want);
      await nextWeek.click();
      await page_(1);
      await prevDisabled(null);
      assert.equal(await prevWeek.getAttribute("aria-disabled"), null);
      await prevWeek.click();
      await page_(0);
      await prevDisabled("true");
      assert.equal(await prevWeek.getAttribute("aria-disabled"), "true");
      await prevWeek.focus();
      assert.equal(await prevWeek.evaluate((el) => el === document.activeElement), true);

      // List: the next five, kept on this device.
      await listView(page);
      const rows = calendar.locator(".cal-row");
      assert.equal(await rows.count(), Math.min(5, data.calendar.length));
      await page.reload();
      await page.waitForSelector(ME_READY);
      assert.equal(await calendar.getByRole("button", { name: "List", exact: true }).getAttribute("aria-pressed"), "true");
      // Her day's ⋮: only what fits it (no Book on a day her membership covers).
      const hers = rows.filter({ has: page.locator(".cal-chip-included") }).first();
      let sheet = await dayActions(hers);
      assert.deepEqual(await sheet.locator(".pick-row strong").allTextContents(), ["Can't make it", "Directions", "Add to calendar"]);
      await sheet.getByRole("button", { name: "Can't make it" }).click();
      await calendar.getByRole("status").filter({ hasText: "Thanks for letting us know" }).waitFor();
      await page.waitForFunction(() => document.activeElement?.classList.contains("cal-more"), null, { timeout: 5000 });
      const absent = calendar.locator(".cal-row-absent");
      assert.equal(await absent.locator(".cal-chip").textContent(), "Can't make it");
      for (let i = 0; i < 20 && (await absentRow()) === 0; i++) await page.waitForTimeout(150);
      assert.equal(await absentRow(), 1, "saved on the server");
      sheet = await dayActions(absent);
      await sheet.getByRole("button", { name: /^I can come after all/ }).click();
      await calendar.locator(".cal-row-absent").waitFor({ state: "detached" });
      for (let i = 0; i < 20 && (await absentRow()) === 1; i++) await page.waitForTimeout(150);
      assert.equal(await absentRow(), 0);
      // Directions: the maps sheet, as from Next up.
      sheet = await dayActions(hers);
      await sheet.getByRole("button", { name: "Directions" }).click();
      await page.getByRole("dialog", { name: "Open the place in a maps app" }).waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "detached" });

      // The row opens the day's own page: the club, when, where, where she stands, the spots, the price; its actions as buttons.
      await hers.getByRole("link").click();
      await page.waitForURL(`${APP}/day/${next.date}?club=three-wolves`);
      await page.waitForSelector('[data-screen="day"][data-state="ready"]');
      await page.waitForFunction(() => document.title.startsWith("Play day · "));
      const card = page.locator(".day-card");
      assert.match(await card.textContent(), /Three Wolves Badminton Club/);
      assert.match(await card.textContent(), /Pioneer Stadium/);
      assert.equal(await card.locator(".cal-chip").textContent(), "Included");
      await card.getByRole("button", { name: "Can't make it" }).waitFor();
      await card.getByRole("button", { name: "Directions" }).waitFor();
      assert.equal(await card.getByRole("button", { name: /^Book/ }).count(), 0);
      await page.getByRole("link", { name: "Back to Home" }).click();
      await page.waitForSelector(ME_READY);

      // Show all: every play day, by month, her days marked as hers.
      await allDays(page);
      assert.equal(await page.locator(".cal-row").count(), data.calendar.length);
      assert.equal(await page.locator(".cal-row-included").count(), data.calendar.filter((d) => d.included && !d.absent).length);
      assert.ok((await page.locator('[data-screen="calendar"] section.card').count()) >= 1);
      // A day that isn't on her calendar says so.
      await page.goto(`${APP}/day/2001-01-05`);
      await page.waitForSelector('[data-screen="day"][data-state="missing"]');
      await page.getByText("This play day isn't on your calendar.").waitFor();
      assert.deepEqual(problems, []);
    } finally {
      await db.query(`DELETE FROM player_absences WHERE session_date = $1 AND email = $2`, [next.date, PEOPLE.member.email]);
      await context.close();
    }
  });

  test("APP17 · Can't make it: the day flips at once, is saved, survives a reload, and undoes", async () => {
    const { context, token } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    await page.goto(`${APP}/me`);
    await page.waitForSelector(ME_READY);
    const next = (await meFor(token)).calendar.find((d) => !d.paused && (d.booked || d.included));
    const absentRow = async () => (await db.query(`SELECT 1 FROM player_absences WHERE session_date = $1 AND email = $2`, [next.date, PEOPLE.member.email])).rowCount;
    const nextCard = page.getByRole("region", { name: "Next up" });
    try {
      await nextCard.getByRole("button", { name: "Can't make it" }).click();
      await nextCard.getByRole("button", { name: "I can come after all" }).waitFor();
      assert.equal(await nextCard.getByRole("button", { name: "I can come after all" }).getAttribute("aria-pressed"), "true");
      await nextCard.getByText("You said you can't come").waitFor();
      for (let i = 0; i < 20 && (await absentRow()) === 0; i++) await page.waitForTimeout(150);
      assert.equal(await absentRow(), 1, "saved on the server");
      // The calendar agrees: the day's row (under the strip, the day chosen) says so, and its dot is hollow now.
      await chooseDay(page, next.date);
      const row = page.locator(".cal-card .cal-row-absent");
      assert.equal(await row.count(), 1);
      assert.equal(await row.locator(".cal-chip").textContent(), "Can't make it");
      assert.equal(await page.locator(`.cal-day[data-date="${next.date}"] .cal-dot-open`).count(), 1);
      await page.reload();
      await page.waitForSelector(ME_READY);
      await nextCard.getByRole("button", { name: "I can come after all" }).click();
      await nextCard.getByRole("button", { name: "Can't make it" }).waitFor();
      for (let i = 0; i < 20 && (await absentRow()) === 1; i++) await page.waitForTimeout(150);
      assert.equal(await absentRow(), 0);
    } finally {
      await db.query(`DELETE FROM player_absences WHERE session_date = $1 AND email = $2`, [next.date, PEOPLE.member.email]);
    }
    await context.close();
  });

  test("APP17 · Can't make it the server can't take waits and shows; one the club refuses is put back and said", async () => {
    const { context, token } = await signedIn(PEOPLE.member.email);
    const next = (await meFor(token)).calendar.find((d) => !d.paused && (d.booked || d.included));
    let answer = { status: 500, body: '{"error":"failed"}' };
    let calls = 0;
    await context.route(`${api}/clubs/three-wolves/me/absence`, (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      calls++;
      return route.fulfill({ status: answer.status, headers: { ...CORS, "content-type": answer.type ?? "application/json" }, body: answer.body });
    });
    const page = await context.newPage();
    await page.goto(`${APP}/me`);
    await page.waitForSelector(ME_READY);
    const nextCard = page.getByRole("region", { name: "Next up" });
    const calendar = page.getByRole("region", { name: "Play calendar" });

    // The server is down: the choice stays on screen (also over a fresh Me) and waits on this device.
    await chooseDay(page, next.date);
    await nextCard.getByRole("button", { name: "Can't make it" }).click();
    await nextCard.getByRole("button", { name: "I can come after all" }).waitFor();
    await nextCard.getByRole("status").filter({ hasText: "Saved on this device" }).waitFor();
    assert.equal(await calendar.locator(".cal-row-absent").count(), 1);
    await calendar.locator(".cal-row-absent").getByText("Saved on this device").waitFor();
    assert.match(await page.evaluate(() => localStorage.getItem("lp.queue")), /"absent":true/);
    await page.reload();
    await page.waitForSelector(ME_READY);
    await nextCard.getByRole("button", { name: "I can come after all" }).waitFor();
    await chooseDay(page, next.date);

    // A Wi-Fi sign-in page answering "200" in the API's place: still waiting, nothing dropped.
    answer = { status: 200, type: "text/html", body: "<html>Sign in to Wi-Fi</html>" };
    const before = calls;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForTimeout(500);
    assert.ok(calls > before, "tried again");
    assert.match(await page.evaluate(() => localStorage.getItem("lp.queue")), /"absent":true/);
    assert.equal(await calendar.getByRole("alert").count(), 0);

    // The club says no for good: the day goes back, and the person is told (until they close it).
    answer = { status: 409, body: '{"error":"too_late"}' };
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await calendar.getByRole("alert").filter({ hasText: "couldn't be saved" }).waitFor();
    await nextCard.getByRole("button", { name: "Can't make it" }).waitFor();
    assert.equal(await calendar.locator(".cal-row-absent").count(), 0);
    assert.equal(await calendar.locator(".cal-row-included").count(), 1, "her day is hers again");
    assert.equal(await page.evaluate(() => localStorage.getItem("lp.queue")), null);
    await calendar.getByRole("alert").getByRole("button", { name: "Close" }).click();
    assert.equal(await calendar.getByRole("alert").count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem("lp.dropped")), null);
    await context.close();
  });

  test("APP17b · a new screen takes the focus and names itself in the title; a screen that fails says so", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    await page.goto(`${APP}/home`);
    await page.waitForSelector(ME_READY);
    assert.equal(await page.title(), "Home · Three Wolves Badminton Club · Luvallplay");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Player" }).click();
    await page.waitForURL(`${APP}/player`);
    await page.waitForFunction(() => document.title.startsWith("Player · "));
    assert.equal(await page.evaluate(() => document.activeElement?.id), "main", "focus is on the new screen's content");

    // A screen whose code can't be fetched (a broken deploy): one reload is tried, then the error screen, with a way on.
    await context.route(/\/assets\/Leaderboard-[^/]+\.js$/, (route) => route.abort());
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Leaderboard" }).click();
    const crash = page.getByTestId("crash");
    await crash.getByRole("heading", { name: "Something went wrong" }).waitFor();
    await crash.getByRole("button", { name: "Reload the app" }).waitFor();
    await context.unroute(/\/assets\/Leaderboard-[^/]+\.js$/);
    await crash.getByRole("button", { name: "Try again" }).click();
    await page.waitForSelector('[data-screen="nav_leaderboard"]');
    await context.close();
  });

  test("APP18 · not a member: the way in on the status card, in the club's money (the plans on /membership); the welcome, and Done keeps it away", async () => {
    const { context, token } = await signedIn(PEOPLE.player.email);
    const { rows } = await db.query(`SELECT id, welcome_card_dismissed_at FROM players WHERE email = $1`, [PEOPLE.player.email]);
    const page = await context.newPage();
    try {
      await page.goto(`${APP}/me`);
      await page.waitForSelector(ME_READY);
      assert.equal(await page.locator(".membership").count(), 0);
      const nextCard = page.getByRole("region", { name: "Next up" });
      const join = nextCard.locator(".join");
      assert.match(await join.textContent(), /Membership from \$33(\.00)?\s*\/ 4 weeks · Fridays/);
      assert.equal(await join.getByRole("link", { name: "Join" }).getAttribute("href"), "/membership");
      assert.equal(await page.locator(".plan").count(), 0, "the plans themselves are on /membership");
      assert.match(await nextCard.textContent(), /Nothing booked yet/);
      // The welcome is a notice under the greeting (no second hero), with no emoji.
      assert.match(await page.locator(".welcome h2").textContent(), /^Welcome, Pete!$/);
      assert.equal(await page.locator(".welcome.hero, .hero.welcome").count(), 0);
      await page.locator(".welcome").getByRole("button", { name: "Done" }).click();
      await page.locator(".welcome").waitFor({ state: "detached" });
      for (let i = 0; i < 20; i++) {
        if ((await db.query(`SELECT welcome_card_dismissed_at FROM players WHERE id = $1`, [rows[0].id])).rows[0].welcome_card_dismissed_at) break;
        await page.waitForTimeout(150);
      }
      await page.reload();
      await page.waitForSelector(ME_READY);
      assert.equal(await page.locator(".welcome").count(), 0, "still gone after a reload");
      // Every day with casual spots says so, with the price in the club's money, and its ⋮ offers Book.
      await allDays(page);
      const casual = (await (await fetch(`${api}/clubs/three-wolves/me`, { headers: { Authorization: `Bearer ${token}` } })).json()).calendar.filter((d) => !d.included && !d.booked && d.bookable && !d.paused && !d.closed && d.spots > 0);
      const open = page.locator(".cal-row-open");
      assert.equal(await open.count(), casual.length, "every day with casual spots");
      for (const chip of await open.locator(".cal-chip").allTextContents()) assert.match(chip, /^\d+ spots left · \$10(\.00)?$/);
      if (casual.length) {
        const sheet = await dayActions(open.first());
        await sheet.getByRole("button", { name: /^Book · \$10/ }).waitFor();
        await page.keyboard.press("Escape");
      }
    } finally {
      await db.query(`UPDATE players SET welcome_card_dismissed_at = $2 WHERE id = $1`, [rows[0].id, rows[0].welcome_card_dismissed_at]);
      await context.close();
    }
  });

  test("APP19 · Memberships switched off: no membership card and no join card; the calendar stays", async () => {
    await db.query(`UPDATE tenant_modules SET enabled = FALSE WHERE tenant_id = 1 AND module_id = 'memberships'`);
    try {
      for (const email of [PEOPLE.member.email, PEOPLE.player.email]) {
        const { context } = await signedIn(email);
        const page = await context.newPage();
        await page.goto(`${APP}/me`);
        await page.waitForSelector(ME_READY);
        assert.equal(await page.locator(".membership, .join").count(), 0, email);
        await openCalendar(page);
        assert.ok((await page.locator(".cal-card .cal-dot").count()) >= 1, "the calendar's play days");
        await context.close();
      }
    } finally {
      await db.query(`UPDATE tenant_modules SET enabled = TRUE WHERE tenant_id = 1 AND module_id = 'memberships'`);
    }
  });

  test("APP20 · Me in Vietnamese: the club's days and dates in Vietnamese", async () => {
    const { context } = await signedIn(PEOPLE.member.email, { locale: "vi-VN" });
    await context.addInitScript(() => localStorage.setItem("lp.lang", "vi"));
    const page = await context.newPage();
    await page.goto(`${APP}/me`);
    await page.waitForSelector(ME_READY);
    await page.getByRole("heading", { name: "Sắp tới" }).waitFor();
    // The Play calendar's button in the status card, then the calendar it opens (named for screen readers).
    await openCalendar(page, "Lịch chơi");
    await page.getByRole("region", { name: "Lịch chơi" }).getByRole("heading", { name: "Lịch chơi" }).waitFor();
    // A play day in the strip, said in Vietnamese.
    assert.match(await page.locator(".cal-day[aria-pressed='true']").getAttribute("aria-label"), /^(Thứ|Chủ nhật)/i);
    assert.match(await page.locator(".greeting h1").textContent(), /^Chào buổi (sáng|chiều|tối), Mia$/);
    await page.goto(`${APP}/profile`);
    await page.waitForSelector(PROFILE_READY);
    assert.equal(await page.locator(".membership").getByRole("heading").textContent(), "Hàng tháng\u00a0· Thứ Sáu");
    assert.match(await page.locator(".profile-head .pill").textContent(), /^Hoạt động · gia hạn /);
    await context.close();
  });

  test("APP21 · Me can't load: a plain message and Try again, which then works", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    let fail = true;
    await context.route(`${api}/clubs/three-wolves/me`, (route) =>
      fail && route.request().method() === "GET"
        ? route.fulfill({ status: 503, headers: { ...CORS, "content-type": "application/json" }, body: '{"error":"unavailable"}' })
        : route.fallback(),
    );
    const page = await context.newPage();
    await page.goto(`${APP}/me`);
    await page.waitForSelector('[data-screen="nav_home"][data-state="error"]', { timeout: 15_000 });
    fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await page.waitForSelector(ME_READY);
    await context.close();
  });
});

describe("APP · the inbox", () => {
  const threadId = async () => (await db.query(`SELECT t.id FROM message_threads t JOIN players p ON p.id = t.player_id WHERE p.email = $1 AND t.subject = 'Welcome to Fridays'`, [PEOPLE.member.email])).rows[0].id;
  const restore = async (id) => {
    await db.query(`DELETE FROM messages WHERE thread_id = $1 AND sender = 'player'`, [id]);
    await db.query(`UPDATE message_threads SET unread_for_player = TRUE, status = 'open' WHERE id = $1`, [id]);
  };

  test("APP23 · from Me to a conversation and back: read, reply, and the bell catches up (phone)", async () => {
    const id = await threadId();
    const { context } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const problems = watch(page);
    try {
      await page.goto(`${APP}/me`);
      await page.waitForSelector(ME_READY);
      // Home has no list of messages: the messages icon in the top bar opens the inbox, and the unread conversation opens from there.
      await page.locator(".top-actions").getByRole("link", { name: /^Messages, \d+ unread$/ }).click();
      await page.waitForURL(`${APP}/inbox`);
      await page.locator(".thread.unread a").first().click();
      await page.waitForURL(`${APP}/inbox/${id}`);
      await page.getByRole("heading", { name: "Welcome to Fridays", level: 2 }).waitFor();
      // The club's message, signed with the club's name; on a phone the list steps aside.
      assert.match(await page.locator(".message-admin").textContent(), /Three Wolves Badminton Club.*See you at Pioneer on Friday!/s);
      assert.equal(await page.locator(".inbox-list").isVisible(), false);
      await page.waitForFunction(() => document.activeElement?.tagName === "H2", null, { timeout: 5000 });
      // Reply.
      await page.getByPlaceholder("Write a message…").fill("Thanks, see you there");
      await page.getByRole("button", { name: "Send" }).click();
      await page.locator(".message-player", { hasText: "Thanks, see you there" }).waitFor();
      assert.equal(await page.getByPlaceholder("Write a message…").inputValue(), "", "the box empties once sent");
      const saved = await db.query(`SELECT body FROM messages WHERE thread_id = $1 AND sender = 'player'`, [id]);
      assert.deepEqual(saved.rows.map((r) => r.body), ["Thanks, see you there"]);
      // Back to the list: read now, and the bell has nothing unread.
      await page.locator(".shell-head").getByRole("link", { name: "Back to Messages" }).click();
      await page.waitForURL(`${APP}/inbox`);
      assert.equal(await page.locator(".thread.unread").count(), 0);
      assert.match(await page.locator(".thread-preview").first().textContent(), /^You: Thanks, see you there/);
      await page.locator(".shell-head").getByRole("link", { name: "Back to Home" }).click();
      await page.waitForSelector(ME_READY);
      await page.waitForFunction(() => document.querySelector(".top-actions .head-icon")?.getAttribute("aria-label") === "Messages");
      assert.deepEqual(problems, []);
    } finally {
      await restore(id);
      await context.close();
    }
  });

  test("APP24 · a new message: written, sent, opened; the club's admins are emailed", async () => {
    const { context } = await signedIn(PEOPLE.player.email, { viewport: { width: 900, height: 900 } });
    const page = await context.newPage();
    const peteId = (await db.query(`SELECT id FROM players WHERE email = $1`, [PEOPLE.player.email])).rows[0].id;
    try {
      await page.goto(`${APP}/inbox`);
      await page.getByText("No messages yet.").waitFor();
      // Wide: the list and the other pane side by side.
      assert.ok(await page.locator(".inbox-list").isVisible());
      assert.match(await page.locator(".inbox-detail").textContent(), /Choose a conversation/);
      await page.getByRole("link", { name: "New message" }).click();
      await page.getByLabel("Subject").fill("Jersey size");
      await page.getByLabel("Message", { exact: true }).fill("Do you have XL?");
      await fetch(`${env.base}/api/dev/outbox`, { method: "DELETE" });
      await page.getByRole("button", { name: "Send" }).click();
      await page.waitForURL(/\/inbox\/\d+$/);
      await page.getByRole("heading", { name: "Jersey size", level: 2 }).waitFor();
      await page.locator(".message-player", { hasText: "Do you have XL?" }).waitFor();
      await page.locator(".thread-link", { hasText: "Jersey size" }).waitFor();
      assert.match(await page.locator(".thread-link[aria-current]").textContent(), /Jersey size/, "the open conversation is marked in the list");
      const row = (await db.query(`SELECT subject, started_by FROM message_threads WHERE player_id = $1`, [peteId])).rows;
      assert.deepEqual(row, [{ subject: "Jersey size", started_by: "player" }]);
      const mail = (await (await fetch(`${env.base}/api/dev/outbox`)).json()).mail;
      assert.ok(mail.some((m) => /Jersey size/.test(m.subject)), "the admins hear about it");
    } finally {
      await db.query(`DELETE FROM messages WHERE thread_id IN (SELECT id FROM message_threads WHERE player_id = $1)`, [peteId]);
      await db.query(`DELETE FROM message_threads WHERE player_id = $1`, [peteId]);
      await context.close();
    }
  });

  test("APP25 · a refused send keeps what was written and says why; a conversation that isn't yours isn't there", async () => {
    const id = await threadId();
    const { context } = await signedIn(PEOPLE.member.email);
    await context.route(`${api}/clubs/three-wolves/messages/${id}`, (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 429, headers: { ...CORS, "content-type": "application/json" }, body: '{"error":"rate_limited"}' })
        : route.fallback(),
    );
    const page = await context.newPage();
    try {
      await page.goto(`${APP}/inbox/${id}`);
      await page.getByPlaceholder("Write a message…").fill("Hello again");
      await page.getByRole("button", { name: "Send" }).click();
      await page.getByRole("alert").filter({ hasText: "You've sent a lot of messages" }).waitFor();
      assert.equal(await page.getByPlaceholder("Write a message…").inputValue(), "Hello again");
      // Pete's conversations aren't Mia's: an id that isn't hers shows nothing of it.
      await page.goto(`${APP}/inbox/999999`);
      await page.getByText("That conversation isn't here.").waitFor();
      await page.goto(`${APP}/inbox/not-a-number`);
      await page.getByText("That conversation isn't here.").waitFor();
    } finally {
      await restore(id);
      await context.close();
    }
  });
});

describe("APP · screenshots", () => {
  // For people to look at, not compared pixel by pixel (fonts differ between
  // machines): CI uploads them as the "app-screens" artifact on every run.
  test("APP22 · every screen at the five window widths (and dark on a phone), Me for a member and a newcomer", { skip: !process.env.E2E_SHOTS }, async () => {
    const dir = process.env.E2E_SHOTS;
    mkdirSync(dir, { recursive: true });
    for (const [who, email] of [["member", PEOPLE.member.email], ["newcomer", PEOPLE.player.email]]) {
      for (const colorScheme of ["light", "dark"]) {
        for (const width of [375, 900]) {
          const { context } = await signedIn(email, { colorScheme, viewport: { width, height: width < 600 ? 812 : 1000 }, deviceScaleFactor: 2 });
          const page = await context.newPage();
          await page.goto(`${APP}/me`);
          await page.waitForSelector(ME_READY);
          await page.waitForTimeout(200);
          await wholePage(page, { path: `${dir}/me-${who}-${colorScheme}-${width}.png` });
          await context.close();
        }
      }
    }
    // The inbox: a conversation on a phone, and list beside it on a tablet.
    const id = (await db.query(`SELECT t.id FROM message_threads t JOIN players p ON p.id = t.player_id WHERE p.email = $1`, [PEOPLE.member.email])).rows[0].id;
    for (const width of [375, 900]) {
      const { context } = await signedIn(PEOPLE.member.email, { viewport: { width, height: width < 600 ? 812 : 1000 }, deviceScaleFactor: 2 });
      const page = await context.newPage();
      await page.goto(`${APP}/inbox/${id}`);
      await page.locator(".message").first().waitFor();
      await page.screenshot({ path: `${dir}/inbox-${width}.png` });
      await context.close();
    }
    await db.query(`UPDATE message_threads SET unread_for_player = TRUE WHERE id = $1`, [id]);
    // Every other screen at each window class's width, and dark on a phone.
    const screens = [
      ["/player", '[data-screen="nav_player"][data-state="ready"]'],
      ["/arena", '[data-screen="nav_arena"][data-state="ready"]'],
      ["/leaderboard", '[data-screen="nav_leaderboard"][data-state="ready"]'],
      ["/membership", '[data-screen="membership"][data-state="ready"]'],
      ["/vision", '[data-screen="nav_vision"][data-state="ready"]'],
      ["/vision/track", '[data-testid="mode-camera"]'],
      ["/vision/label", '[data-screen="vision-label"]'],
      ["/settings", '[data-screen="nav_settings"] #details-title, [data-screen="nav_settings"] form'],
    ];
    for (const [width, colorScheme] of [...WIDTHS.map((w) => [w, "light"]), [375, "dark"]]) {
      const { context } = await signedIn(PEOPLE.member.email, { viewport: { width, height: width < 600 ? 812 : 1000 }, deviceScaleFactor: 2, colorScheme });
      const page = await context.newPage();
      for (const [route, ready] of screens) {
        await page.goto(`${APP}${route}`);
        await page.waitForSelector(ready);
        await page.waitForTimeout(250);
        await wholePage(page, { path: `${dir}/${route.slice(1).replace(/\//g, "-")}-${width}${colorScheme === "dark" ? "-dark" : ""}.png` });
      }
      await context.close();
    }
  });
});

describe("APP · settings", () => {
  test("APP7 · language: Vietnamese changes the labels and the page's language, and is remembered", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    await page.goto(`${APP}/settings`);
    await page.waitForSelector("text=Signed in as");
    await page.getByLabel("Tiếng Việt").check();
    await page.waitForSelector("text=Cài đặt");
    assert.equal((await look(page)).lang, "vi");
    // Settings is a page of its own (no tab bar): the tabs, in Vietnamese and in the club's words, are on Home.
    await page.goto(`${APP}/home`);
    await page.waitForSelector(".shell-nav");
    assert.deepEqual(await tabLabels(page), ["Trang chủ", "Người chơi", "Đấu trường", "Xếp hạng", "Wolf Vision"]);
    await page.goto(`${APP}/settings`);
    await page.waitForSelector("text=Cài đặt");
    // Settings is the person's own screen: Luvallplay's look, so no "on Luvallplay" footer under a club's.
    assert.equal(await page.locator(".shell-foot").count(), 0);
    assert.equal((await look(page)).look, "luvallplay");
    await page.reload();
    await page.waitForSelector("text=Cài đặt");
    await page.getByLabel("English").check();
    await page.waitForSelector("text=Settings");
    assert.equal((await look(page)).lang, "en");
    await context.close();
  });

  test("APP7 · a Vietnamese device starts in Vietnamese on the sign-in screen", async () => {
    const context = await browser.newContext({ viewport: PHONE, serviceWorkers: "block", locale: "vi-VN" });
    const page = await context.newPage();
    await page.goto(`${APP}/signin`);
    await page.waitForSelector("text=Đăng nhập");
    assert.equal((await look(page)).lang, "vi");
    await context.close();
  });

  test("APP8 · appearance: dark is the club's dark theme on the club's pages (Luvallplay's own on the person's), follows the device by default, and is remembered", async () => {
    const { context } = await signedIn(PEOPLE.member.email, { colorScheme: "dark" });
    const page = await context.newPage();
    await page.goto(`${APP}/settings`);
    await page.waitForSelector("text=Signed in as");
    // Settings is the person's own screen: Luvallplay's look, in the device's mode.
    assert.deepEqual(pick(await look(page), ["look", "mode", "lang"]), { look: "luvallplay", mode: "dark", lang: "en" }, "the device is dark");
    await page.getByLabel("Light").check();
    await page.waitForFunction(() => document.documentElement.getAttribute("data-theme") === "light");
    await page.reload();
    await page.waitForSelector("text=Signed in as");
    assert.equal((await look(page)).mode, "light");
    // The club's pages wear the club's colours, light.
    await page.goto(`${APP}/home`);
    await page.waitForFunction((navy) => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim().toLowerCase() === navy, NAVY);
    assert.equal((await look(page)).look, "club");
    await page.goto(`${APP}/settings`);
    await page.waitForSelector("text=Signed in as");
    await page.getByLabel("Dark").check();
    await page.waitForFunction(() => document.documentElement.getAttribute("data-theme") === "dark");
    await page.goto(`${APP}/home`);
    await page.waitForFunction((navy) => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim().toLowerCase() === navy, NAVY_DARK_MODE);
    await context.close();
  });

  test("APP9 · Club admin: opens the club's admin signed in; an old sign-in confirms by emailed code first; never shown to a member", async () => {
    const owner = await signedIn(PEOPLE.owner.email);
    const page = await owner.context.newPage();
    const hash = createHash("sha256").update(owner.token).digest("hex");
    try {
      await page.goto(`${APP}/settings`);
      await page.getByRole("button", { name: "Club admin" }).click();
      await page.waitForURL(`${env.base}/admin`);

      // Signed in more than 12 hours ago: Settings asks for a fresh code, then opens admin.
      await db.query(`UPDATE player_sessions SET created_at = NOW() - INTERVAL '13 hours' WHERE token_hash = $1`, [hash]);
      await page.goto(`${APP}/settings`);
      await page.getByRole("button", { name: "Club admin" }).click();
      await page.getByText("confirm it's you first").waitFor();
      await fetch(`${env.base}/api/dev/outbox`, { method: "DELETE" });
      await page.getByRole("button", { name: "Email me a code" }).click();
      await page.getByLabel("6-digit code").fill("000000");
      const code = await outboxCode(PEOPLE.owner.email);
      if (code !== "000000") {
        await page.getByRole("button", { name: "Confirm and open" }).click();
        await page.getByRole("alert").filter({ hasText: "isn't right" }).waitFor();
      }
      await page.getByLabel("6-digit code").fill(code);
      await page.getByRole("button", { name: "Confirm and open" }).click();
      await page.waitForURL(`${env.base}/admin`);
      assert.equal((await fetch(`${api}/auth/session`, { headers: { Authorization: `Bearer ${owner.token}` } })).status, 200, "the older session wasn't ended either");
    } finally {
      await owner.context.close();
    }

    const member = await signedIn(PEOPLE.member.email);
    const mp = await member.context.newPage();
    await mp.goto(`${APP}/settings`);
    await mp.waitForSelector("text=Signed in as");
    assert.equal(await mp.getByRole("button", { name: "Club admin" }).count(), 0);
    await member.context.close();
  });

  test("APP9b · sign out everywhere ends every session of the person", async () => {
    const owner = await signedIn(PEOPLE.owner.email);
    const page = await owner.context.newPage();
    await page.goto(`${APP}/settings`);
    const other = await sessionToken(PEOPLE.owner.email);
    await page.getByRole("button", { name: "Sign out everywhere" }).click();
    await page.waitForURL(`${APP}/signin`);
    assert.equal((await fetch(`${api}/auth/session`, { headers: { Authorization: `Bearer ${owner.token}` } })).status, 401);
    assert.equal((await fetch(`${api}/auth/session`, { headers: { Authorization: `Bearer ${other}` } })).status, 401);
    await owner.context.close();
  });
});

describe("APP · settings: the account", () => {
  const playerRow = async (email) =>
    (await db.query(`SELECT id, first_name, last_name, display_name, lang, leaderboard_visible, avatar_url FROM players WHERE email = $1`, [email])).rows[0];
  // A tiny real picture (2×2 PNG), for the file picker.
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64");

  test("APP26 · your details: names saved to the account, shown on Me; the email and phone are shown, not edited here", async () => {
    const before = await playerRow(PEOPLE.player.email);
    const { context } = await signedIn(PEOPLE.player.email);
    const page = await context.newPage();
    const problems = watch(page);
    try {
      await page.goto(`${APP}/settings`);
      const form = page.locator("form", { has: page.getByRole("heading", { name: "Your details" }) });
      await form.waitFor();
      assert.equal(await page.getByLabel("First name").inputValue(), before.first_name);
      assert.equal(await form.getByRole("button", { name: "Save" }).isDisabled(), true, "nothing to save yet");
      assert.match(await form.locator(".facts").textContent(), new RegExp(PEOPLE.player.email.replace(".", "\\.")));
      await page.getByLabel("First name").fill("Peter");
      await page.getByLabel("Last name").fill("Player-Smith");
      await page.getByLabel("Display name").fill("Pistol Pete");
      await form.getByRole("button", { name: "Save" }).click();
      await form.getByRole("status").filter({ hasText: "Saved" }).waitFor();
      const after = await playerRow(PEOPLE.player.email);
      assert.deepEqual([after.first_name, after.last_name, after.display_name], ["Peter", "Player-Smith", "Pistol Pete"]);
      // Home and My profile follow at once (no reload).
      await page.locator(".shell-head").getByRole("link", { name: "Back to Home" }).click();
      await page.waitForSelector(ME_READY);
      assert.match(await page.locator(".greeting h1").textContent(), /, Peter$/);
      await page.goto(`${APP}/profile`);
      await page.waitForSelector(".profile-head h1");
      await page.waitForFunction(() => document.querySelector(".profile-head h1")?.textContent === "Peter Player-Smith");
      // Clearing the display name goes back to the default.
      await page.goto(`${APP}/settings`);
      await page.getByLabel("Display name").fill("");
      await form.getByRole("button", { name: "Save" }).click();
      await form.getByRole("status").filter({ hasText: "Saved" }).waitFor();
      assert.equal((await playerRow(PEOPLE.player.email)).display_name, null);
      assert.deepEqual(problems, []);
    } finally {
      await db.query(`UPDATE players SET first_name = $2, last_name = $3, display_name = $4 WHERE id = $1`, [before.id, before.first_name, before.last_name, before.display_name]);
      await context.close();
    }
  });

  test("APP27 · language is kept on the account; the leaderboard switch moves at once and is saved", async () => {
    const before = await playerRow(PEOPLE.member.email);
    const { context } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const waitFor = async (check) => {
      for (let i = 0; i < 40; i++) {
        if (check(await playerRow(PEOPLE.member.email))) return;
        await new Promise((r) => setTimeout(r, 150));
      }
      assert.fail("the account did not change");
    };
    try {
      await page.goto(`${APP}/settings`);
      await page.getByLabel("Tiếng Việt").check();
      await waitFor((r) => r.lang === "vi");
      await page.getByLabel("English").check();
      await waitFor((r) => r.lang === "en");
      const toggle = page.getByLabel("Show me on the leaderboard");
      assert.equal(await toggle.isChecked(), before.leaderboard_visible);
      await toggle.setChecked(!before.leaderboard_visible);
      await waitFor((r) => r.leaderboard_visible === !before.leaderboard_visible);
      await page.reload();
      assert.equal(await page.getByLabel("Show me on the leaderboard").isChecked(), !before.leaderboard_visible);
      // Refused: the switch goes back and says so.
      await context.route(`${api}/account/privacy`, (route) =>
        route.request().method() === "POST" ? route.fulfill({ status: 500, headers: { ...CORS, "content-type": "application/json" }, body: '{"error":"server_error"}' }) : route.fallback(),
      );
      await page.getByLabel("Show me on the leaderboard").setChecked(before.leaderboard_visible);
      await page.getByRole("alert").waitFor();
      assert.equal(await page.getByLabel("Show me on the leaderboard").isChecked(), !before.leaderboard_visible);
    } finally {
      await db.query(`UPDATE players SET lang = $2, leaderboard_visible = $3 WHERE id = $1`, [before.id, before.lang, before.leaderboard_visible]);
      await context.close();
    }
  });

  test("APP28 · photo: shrunk to a square in the browser and sent; no storage says so plainly; a photo can be removed", async () => {
    const before = await playerRow(PEOPLE.member.email);
    const { context } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const photo = page.locator("section.card", { has: page.getByRole("heading", { name: "Profile picture" }) });
    try {
      await page.goto(`${APP}/settings`);
      // This local server has no picture storage: the real answer.
      await photo.locator('input[type="file"]').setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
      await photo.getByRole("alert").filter({ hasText: "switched on yet" }).waitFor();
      // With storage: what the app sends is a small square picture.
      let sent;
      await context.route(`${api}/account/photo`, async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        sent = route.request().postDataJSON().image;
        await route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ ok: true, url: null }) });
      });
      await photo.locator('input[type="file"]').setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
      await photo.getByRole("status").filter({ hasText: "looking sharp" }).waitFor();
      assert.match(sent, /^data:image\/(webp|jpeg);base64,/);
      const size = await page.evaluate((src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok([i.naturalWidth, i.naturalHeight]); i.src = src; }), sent);
      assert.deepEqual(size, [2, 2], "never enlarged; already square");
      await context.unroute(`${api}/account/photo`);
      // A photo on the account: shown, and Remove takes it off.
      await db.query(`UPDATE players SET avatar_url = $2 WHERE id = $1`, [before.id, `data:image/png;base64,${PNG.toString("base64")}`]);
      await page.reload();
      await photo.locator(".avatar img").waitFor();
      await photo.getByRole("button", { name: "Remove" }).click();
      await photo.getByRole("status").filter({ hasText: "Picture removed" }).waitFor();
      assert.equal((await playerRow(PEOPLE.member.email)).avatar_url, null);
      await photo.locator(".avatar img").waitFor({ state: "detached" });
    } finally {
      await db.query(`UPDATE players SET avatar_url = $2 WHERE id = $1`, [before.id, before.avatar_url]);
      await context.close();
    }
  });

  test("APP30 · deleting the account: two taps (ask, then yes), back to sign-in; the club's only owner is told to hand over first", async () => {
    const owner = await signedIn(PEOPLE.owner.email);
    const op = await owner.context.newPage();
    await op.goto(`${APP}/settings`);
    await op.getByRole("button", { name: "Delete my account" }).click();
    await op.getByText("Delete your account? You'll be signed out everywhere.").waitFor();
    assert.equal(await op.getByRole("button", { name: "Delete my account", exact: true }).count(), 0, "the first button gives way to the question");
    await op.getByRole("button", { name: "Yes, delete my account" }).click();
    await op.getByRole("alert").filter({ hasText: "only owner" }).waitFor();
    await owner.context.close();

    const email = `app.delete.${Date.now()}@e2e.test`;
    const id = (await db.query(`INSERT INTO players (email, first_name, last_name, claimed_at) VALUES ($1, 'Dee', 'Leted', NOW()) RETURNING id`, [email])).rows[0].id;
    const { context, token } = await signedIn(email);
    const page = await context.newPage();
    await page.goto(`${APP}/settings`);
    await page.getByRole("button", { name: "Delete my account" }).click();
    await page.getByRole("button", { name: "Cancel" }).last().click();
    assert.equal(await page.getByRole("button", { name: "Yes, delete my account" }).count(), 0, "Cancel closes it");
    assert.equal((await db.query(`SELECT deleted_at FROM players WHERE id = $1`, [id])).rows[0].deleted_at, null, "one tap deletes nothing");
    await page.getByRole("button", { name: "Delete my account", exact: true }).click();
    await page.getByRole("button", { name: "Yes, delete my account" }).click();
    await page.waitForURL(`${APP}/signin`);
    assert.equal((await fetch(`${api}/auth/session`, { headers: { Authorization: `Bearer ${token}` } })).status, 401);
    assert.ok((await db.query(`SELECT deleted_at FROM players WHERE id = $1`, [id])).rows[0].deleted_at);
    await context.close();
  });

  // Connected apps is hidden from My profile for now (screens/Settings.tsx): the journey waits for it to come back.
  test.skip("APP31 · connected apps: a key made, shown once, disconnected; a webhook refused, added and removed", async () => {
    const { context } = await signedIn(PEOPLE.player.email, { viewport: { width: 900, height: 1000 } });
    const page = await context.newPage();
    const peteId = (await db.query(`SELECT id FROM players WHERE email = $1`, [PEOPLE.player.email])).rows[0].id;
    try {
      await page.goto(`${APP}/settings`);
      await page.getByText(/^Access keys \(\d+\)$/).click();
      await page.getByLabel("App name").fill("Habit tracker");
      await page.getByLabel("Read my upcoming play days (calendar feed)").check();
      await page.getByRole("button", { name: "Create key" }).click();
      const shown = page.getByRole("status").filter({ hasText: "won't be shown again" });
      await shown.waitFor();
      const key = await shown.locator("code").textContent();
      assert.match(key, /^tw_/);
      const row = (await db.query(`SELECT scopes FROM api_tokens WHERE player_id = $1 AND name = 'Habit tracker' AND revoked_at IS NULL`, [peteId])).rows[0];
      assert.deepEqual(row.scopes.sort(), ["read:attendance", "read:calendar", "read:stats"]);
      // Two taps: the question first (Cancel keeps it), then Disconnect.
      await page.getByRole("button", { name: "Disconnect: Habit tracker" }).click();
      const asking = page.getByRole("group", { name: "Disconnect: Habit tracker" });
      await asking.getByRole("button", { name: "Cancel" }).click();
      await page.getByRole("button", { name: "Disconnect: Habit tracker" }).click();
      await asking.getByRole("button", { name: "Disconnect" }).click();
      await asking.waitFor({ state: "detached" });
      await page.getByRole("button", { name: "Disconnect: Habit tracker" }).waitFor({ state: "detached" });
      assert.equal((await db.query(`SELECT 1 FROM api_tokens WHERE player_id = $1 AND revoked_at IS NULL`, [peteId])).rowCount, 0);

      await page.getByText(/^Webhooks \(\d+\)$/).click();
      await page.getByPlaceholder("https://").fill("https://localhost/hook");
      await page.getByRole("button", { name: "Add webhook" }).click();
      await page.getByRole("alert").filter({ hasText: "public https://" }).waitFor();
      await page.getByPlaceholder("https://").fill("https://hooks.example.com/tw");
      await page.getByRole("button", { name: "Add webhook" }).click();
      await page.getByRole("status").filter({ hasText: "Signing secret" }).waitFor();
      // Two taps: the question first (Cancel keeps it), then Disconnect.
      await page.getByRole("button", { name: "Disconnect: https://hooks.example.com/tw" }).click();
      const askingHook = page.getByRole("group", { name: "Disconnect: https://hooks.example.com/tw" });
      await askingHook.getByRole("button", { name: "Cancel" }).click();
      await page.getByRole("button", { name: "Disconnect: https://hooks.example.com/tw" }).click();
      await askingHook.getByRole("button", { name: "Disconnect" }).click();
      await askingHook.waitFor({ state: "detached" });
      await page.getByRole("button", { name: "Disconnect: https://hooks.example.com/tw" }).waitFor({ state: "detached" });
      assert.equal((await db.query(`SELECT 1 FROM webhook_endpoints WHERE player_id = $1`, [peteId])).rowCount, 0);
    } finally {
      await db.query(`DELETE FROM api_tokens WHERE player_id = $1`, [peteId]);
      await db.query(`DELETE FROM webhook_endpoints WHERE player_id = $1`, [peteId]);
      await context.close();
    }
  });

  test("APP32 · a brand-new account is asked its name after the code; skipping leaves a reminder that leads back", async () => {
    const signUp = async (email) => {
      const context = await browser.newContext({ viewport: PHONE, serviceWorkers: "block" });
      const page = await context.newPage();
      await page.goto(`${APP}/signin`);
      await page.getByLabel("Email").fill(email);
      await page.getByRole("button", { name: "Send my code" }).click();
      await page.waitForSelector("text=Check your email");
      await page.getByLabel("6-digit code").fill(await outboxCode(email));
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.waitForURL(`${APP}/welcome`);
      return { context, page };
    };
    const stamp = Date.now();
    const first = `new.one.${stamp}@e2e.test`;
    const second = `new.two.${stamp}@e2e.test`;
    try {
      const a = await signUp(first);
      await a.page.getByRole("heading", { name: "What's your name?" }).waitFor();
      await a.page.getByLabel("First name").fill("Nina");
      await a.page.getByLabel("Last name").fill("New");
      await a.page.getByRole("button", { name: "Continue" }).click();
      // Then how they play (item 1.1): a few taps, saved, and on to Home. Skip is covered below.
      await a.page.getByRole("heading", { name: "How you play" }).waitFor();
      assert.equal(await a.page.getByRole("button", { name: "Save" }).isDisabled(), true, "nothing chosen yet: Save waits, Skip does not");
      await a.page.getByRole("button", { name: "Improver" }).click();
      await a.page.getByRole("button", { name: "Left" }).click();
      await a.page.getByRole("button", { name: "Doubles" }).click();
      await a.page.getByRole("button", { name: "Save" }).click();
      await a.page.waitForURL(`${APP}/home`);
      await a.page.waitForSelector(ME_READY);
      assert.deepEqual((await db.query(`SELECT sport, level, side, style, discipline FROM player_sport_profiles WHERE player_id = (SELECT id FROM players WHERE email = $1)`, [first])).rows, [{ sport: "badminton", level: "improver", side: "left", style: null, discipline: "doubles" }]);
      await a.page.goto(`${APP}/profile`);
      const card = a.page.locator('[data-section="playing"]');
      await card.getByText("Improver").waitFor();
      assert.match(await card.textContent(), /Left/);
      assert.match(await card.textContent(), /Doubles/);
      assert.equal(await a.page.getByText("Add your name so your club knows who you are.").count(), 0);
      assert.deepEqual((await db.query(`SELECT first_name, last_name FROM players WHERE email = $1`, [first])).rows[0], { first_name: "Nina", last_name: "New" });
      await a.context.close();

      const b = await signUp(second);
      await b.page.getByRole("link", { name: "Not now" }).click();
      await b.page.waitForURL(`${APP}/home`);
      await b.page.getByRole("link", { name: "Add my name" }).click();
      await b.page.waitForURL(`${APP}/welcome`);
      await b.page.getByLabel("First name").fill("Ned");
      await b.page.getByRole("button", { name: "Continue" }).click();
      // Skipping how they play never blocks them: Home, and nothing is stored.
      await b.page.getByRole("button", { name: "Skip for now" }).click();
      await b.page.waitForURL(`${APP}/home`);
      assert.equal((await db.query(`SELECT 1 FROM player_sport_profiles WHERE player_id = (SELECT id FROM players WHERE email = $1)`, [second])).rowCount, 0);
      assert.equal(await b.page.getByRole("link", { name: "Add my name" }).count(), 0);
      await b.context.close();
    } finally {
      await db.query(`DELETE FROM player_sessions WHERE player_id IN (SELECT id FROM players WHERE email = ANY($1))`, [[first, second]]);
    }
  });

  test("APP29 · download my data: a JSON file with the account in it", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    try {
      await page.goto(`${APP}/settings`);
      const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download my data" }).click()]);
      assert.equal(download.suggestedFilename(), "my-club-data.json");
      const text = readFileSync(await download.path(), "utf8");
      assert.match(text, new RegExp(PEOPLE.member.email.replace(".", "\\.")));
      JSON.parse(text);
    } finally {
      await context.close();
    }
  });
});

describe("APP · the Arena", () => {
  const act = async (token, body) => {
    const r = await fetch(`${api}/clubs/three-wolves/arena`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await r.json();
    if (!r.ok) throw new Error(`${body.action}: ${r.status} ${json.error}`);
    return json;
  };
  const pairUp = async (a, b) => {
    const { code } = await act(a, { action: "pair_code" });
    await act(b, { action: "pair_enter", code: code.code });
    await act(a, { action: "pair_respond", accept: true });
  };
  const ARENA_READY = '[data-screen="nav_arena"][data-state="ready"]';

  test("APP33 · pairing by code in the app, a challenge put up and taken down, and an invite link that pairs whoever opens it", async () => {
    const mia = await signedIn(PEOPLE.member.email);
    const pete = await signedIn(PEOPLE.player.email);
    const cora = await signedIn(PEOPLE.coach.email);
    const mp = await mia.context.newPage();
    const pp = await pete.context.newPage();
    const problems = watch(mp);
    try {
      await mp.goto(`${APP}/arena`);
      await mp.waitForSelector(ARENA_READY);
      await mp.getByRole("heading", { name: "Team up" }).waitFor();
      await mp.getByRole("button", { name: "Other ways to pair" }).click();
      await mp.getByRole("button", { name: "Show my code" }).click();
      const digits = (await mp.locator(".code-tiles").getAttribute("aria-label")).replace(/\s/g, "");
      assert.match(digits, /^\d{5}$/);
      assert.match(await mp.getByRole("timer").textContent(), /New code in \d:\d\d/);

      await pp.goto(`${APP}/arena`);
      await pp.getByRole("button", { name: "Other ways to pair" }).click();
      await pp.getByRole("button", { name: "Enter their code" }).click();
      await pp.getByLabel("Partner's 5-digit code").fill("12");
      assert.equal(await pp.getByRole("button", { name: "Team up" }).isDisabled(), true);
      await pp.getByLabel("Partner's 5-digit code").fill(digits);
      await pp.getByRole("button", { name: "Team up" }).click();
      await pp.getByText("Waiting for Mia").waitFor();

      // Mia's board catches up by itself (it refreshes every few seconds).
      await mp.getByRole("heading", { name: /wants to team up with you/ }).waitFor({ timeout: 15000 });
      await mp.getByRole("button", { name: "Accept" }).click();
      await mp.getByRole("button", { name: "Throw down a challenge" }).waitFor();
      await mp.getByRole("button", { name: "Choose days or add a note" }).click();
      await mp.getByLabel("7 days").check();
      await mp.getByLabel("A note for challengers (optional)").fill("Fridays at Pioneer");
      await mp.getByRole("button", { name: "Put us up" }).click();
      await mp.getByText("You're up for a challenge").waitFor();
      // Cora (no partner) sees it, and why she can't take it yet.
      const cp = await cora.context.newPage();
      await cp.goto(`${APP}/arena`);
      const card = cp.locator(".fight", { hasText: "Fridays at Pioneer" });
      await card.waitFor();
      assert.match(await card.textContent(), /Team up first/);
      // Exactly the days chosen, at any hour: it closes at the end of the club's day, 7 to 8 days away, and whole days are counted.
      assert.match(await card.textContent(), /open 7 days/);
      await mp.getByRole("button", { name: "Take it down" }).click();
      await mp.getByRole("button", { name: "Throw down a challenge" }).waitFor();

      // An invite link (what the QR holds) pairs Cora with Olivia as soon as she opens it.
      const olivia = await sessionToken(PEOPLE.owner.email);
      const invite = await act(olivia, { action: "pair_invite" });
      await cp.goto(`${APP}/arena?join=${invite.code.code}`);
      await cp.getByText("You're a pair!").waitFor();
      assert.equal(new URL(cp.url()).search, "", "the code leaves the address bar");
      await cp.getByRole("heading", { name: /Olivia/ }).waitFor();
      assert.deepEqual(problems, []);
    } finally {
      for (const who of [mia.token, cora.token]) await act(who, { action: "pair_leave" }).catch(() => {});
      await mia.context.close();
      await pete.context.close();
      await cora.context.close();
    }
  });

  test("APP34 · a whole game: accepted (the versus splash), checked in, the score entered and confirmed, then the after-game card (with \"Shared to Community\" for someone in the club feed)", async () => {
    const mia = await signedIn(PEOPLE.member.email, { viewport: { width: 1000, height: 1000 } });
    const pete = await sessionToken(PEOPLE.player.email);
    const cora = await signedIn(PEOPLE.coach.email);
    const adam = await sessionToken(PEOPLE.admin.email);
    try {
      // Mia is in the club feed (the harness has Social on for Three Wolves): her game is posted there, and the card says so.
      const social = async (method, body) => (await fetch(`${api}/social/me`, { method, headers: { Authorization: `Bearer ${mia.token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body && JSON.stringify(body) })).json();
      if (!(await social("GET")).profile) await social("POST", { displayName: "Smash Queen", visibility: "club", adultConfirmed: true, rulesVersion: "2026-12" });
      await pairUp(mia.token, pete);
      await pairUp(cora.token, adam);
      const posted = await act(mia.token, { action: "post", days: 3, note: "" });
      const id = posted.state.mine.find((c) => c.status === "open").id;
      await act(cora.token, { action: "accept", id });

      const mp = await mia.context.newPage();
      await mp.goto(`${APP}/arena`);
      // The versus splash: both pairs, VS, and "Later" puts it off to a pill.
      const splash = mp.getByRole("dialog", { name: "Challenge accepted!" });
      await splash.waitFor();
      assert.match(await splash.textContent(), /threw it down[\s\S]*took it on/);
      if (process.env.E2E_SHOTS) await mp.screenshot({ path: `${process.env.E2E_SHOTS}/app-arena-versus.png` });
      // Nothing sits over its two buttons: the shell's top bar and tabs step aside while it shows (on the iPhone app the
      // system's own bars are hidden the same way), and both "Later" and "Let's go" are on the screen.
      assert.equal(await mp.locator(".shell").getAttribute("data-focus"), "on");
      for (const name of [/Minimize/, "Let's go"]) {
        const box = await splash.getByRole("button", { name }).boundingBox();
        const vp = mp.viewportSize();
        assert.ok(box && box.y >= 0 && box.y + box.height <= vp.height, `${name} is inside the screen`);
      }
      await splash.getByRole("button", { name: /Minimize/ }).click();
      await mp.getByText("Your match is on").waitFor();
      assert.equal(await mp.locator(".shell").getAttribute("data-focus"), null);
      // On the other tabs too: a pill back to the Arena.
      await mp.locator(".shell-nav").getByRole("link", { name: "Home" }).click();
      await mp.waitForSelector(ME_READY);
      await mp.getByTestId("match-pill").click();
      await mp.waitForURL(`${APP}/arena`);
      await mp.getByRole("button", { name: "Open", exact: true }).click();
      await splash.getByRole("button", { name: "Let's go" }).click();
      await splash.waitFor({ state: "detached" });
      await mp.reload();
      await mp.waitForSelector('[data-screen="nav_arena"][data-state="ready"]');
      assert.equal(await splash.count(), 0, "seen: not shown again");
      const mine = mp.locator(`#challenge-${id}`);
      await mine.getByText("Agree a time and place").waitFor();
      await mine.getByRole("button", { name: "We're here" }).click();
      await mine.getByText("Game on!").waitFor();
      // Tracking the game: free during the trial, as on the website.
      await mine.getByRole("link", { name: /FREE NOW/ }).waitFor();
      // The game takes its time (the score opens a few minutes after check-in).
      await db.query(`UPDATE arena_challenges SET checked_in_at = NOW() - INTERVAL '40 minutes' WHERE id = $1`, [id]);

      await mine.getByRole("button", { name: "Final score" }).click();
      const dialog = mp.getByRole("dialog", { name: "Final score" });
      await dialog.waitFor();
      const send = dialog.getByRole("button", { name: /^Send to/ });
      await dialog.getByRole("textbox").nth(1).fill("21");
      assert.equal(await send.isDisabled(), true, "21–21 isn't a final score");
      await dialog.getByRole("textbox").nth(1).fill("15");
      await dialog.getByText("✓ Valid score").waitFor();
      await send.click();
      await dialog.waitFor({ state: "detached" });
      await mine.getByText(/Waiting for .* to confirm 21–15/).waitFor();

      const cp = await cora.context.newPage();
      await cp.goto(`${APP}/arena`);
      const theirs = cp.locator(`#challenge-${id}`);
      await theirs.getByText(/entered 15–21\. Is that right\?|entered 21–15\. Is that right\?/).waitFor();
      await theirs.getByRole("button", { name: "Confirm" }).click();

      // Mia's after-game card: the win, the points, and what next.
      const after = mp.getByRole("dialog", { name: "Victory!" });
      await after.waitFor({ timeout: 15000 });
      assert.match(await after.textContent(), /\+\d+ WP/);
      assert.equal(await after.getByRole("link", { name: "Shared to Community" }).getAttribute("href"), "/community");
      // And it is: her side's match post, in the club feed (posted after the answer, so asked a few times).
      let shared = false;
      for (let i = 0; i < 20 && !shared; i++) {
        const posts = (await (await fetch(`${api}/social/feed`, { headers: { Authorization: `Bearer ${mia.token}` } })).json()).posts;
        shared = posts.some((p) => p.kind === "match" && p.mine && p.match?.score === "21-15");
        if (!shared) await new Promise((r) => setTimeout(r, 250));
      }
      assert.ok(shared, "the match post is in her feed");
      const done = after.getByRole("button", { name: "Done" });
      assert.equal(await done.isDisabled(), true);
      await after.getByLabel("Split up").check();
      await done.click();
      await after.waitFor({ state: "detached" });
      await mp.getByRole("heading", { name: "Team up" }).waitFor();
      const row = (await db.query(`SELECT status, score_posting, score_accepting FROM arena_challenges WHERE id = $1`, [id])).rows[0];
      assert.deepEqual(row, { status: "completed", score_posting: 21, score_accepting: 15 });
    } finally {
      for (const who of [mia.token, cora.token]) await act(who, { action: "pair_leave" }).catch(() => {});
      await mia.context.close();
      await cora.context.close();
    }
  });

  test("APP44 · the ladder's pictures on the Player tab, the Leaderboard and the Arena; a played game's tracked stats from the feed; a player's card that offers a singles challenge", async () => {
    const mia = await signedIn(PEOPLE.member.email, { viewport: { width: 1000, height: 1000 } });
    const pete = await sessionToken(PEOPLE.player.email);
    const cora = await sessionToken(PEOPLE.coach.email);
    const adam = await sessionToken(PEOPLE.admin.email);
    const page = await mia.context.newPage();
    const problems = watch(page);
    try {
      await pairUp(mia.token, pete);
      await pairUp(cora, adam);
      const posted = await act(mia.token, { action: "post", days: 3, note: "" });
      const id = posted.state.mine.find((c) => c.status === "open").id;
      await act(cora, { action: "accept", id });
      await act(mia.token, { action: "checkin_now", id });
      // Tracked stats, saved as the tracker does, then the game finished.
      const setup = await (await fetch(`${api}/clubs/three-wolves/vision/challenges/${id}`, { headers: { Authorization: `Bearer ${mia.token}` } })).json();
      const players = setup.setup.teams.flatMap((t) => t.players.map((p, k) => ({ playerId: p.id, hits: 10 + k, distance: 120.5, topSpeed: 6.2 })));
      const saved = await fetch(`${api}/clubs/three-wolves/vision/stats`, {
        method: "POST",
        headers: { Authorization: `Bearer ${mia.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: id, mode: "live", duration: 900, rallies: 31, longestRally: 17, avgRallyShots: 6, fastestShotKmh: 212, players }),
      });
      assert.equal(saved.status, 200);
      await db.query(`UPDATE arena_challenges SET checked_in_at = NOW() - INTERVAL '40 minutes' WHERE id = $1`, [id]);
      await act(mia.token, { action: "score", id, posting: 21, accepting: 12 });
      await act(cora, { action: "confirm", id });
      await act(mia.token, { action: "rank_seen" }); // a rank-up from this game isn't what this journey is about

      // The feed's Stats chip opens the game's numbers.
      await page.goto(`${APP}/arena`);
      await page.waitForSelector('[data-screen="nav_arena"][data-state="ready"]');
      const after = page.getByRole("dialog", { name: "Victory!" });
      await after.waitFor({ timeout: 15000 });
      await after.getByLabel("Split up").check();
      await after.getByRole("button", { name: "Done" }).click();
      await after.waitFor({ state: "detached" });
      await page.locator(".feed").getByRole("button", { name: /Stats/ }).first().click();
      const stats = page.getByTestId("match-stats");
      await stats.waitFor();
      assert.match(await stats.textContent(), /31[\s\S]*17[\s\S]*212/);
      assert.equal(await stats.locator("tbody tr").count(), 4);
      assert.match(await stats.textContent(), /120\.5 m[\s\S]*6\.2 m\/s/);
      await page.keyboard.press("Escape");

      // The Player tab: the rank's picture, the kit bag's and the ladder's.
      await page.goto(`${APP}/player`);
      await page.waitForSelector('[data-screen="nav_player"][data-state="ready"]');
      const hero = page.locator(".rank-hero > svg[role=img]");
      assert.equal(await hero.getAttribute("width"), "92");
      assert.ok((await hero.getAttribute("aria-label")).length > 2);
      assert.ok((await page.locator(".kit-item svg[role=img]").count()) >= 4);
      assert.ok((await page.locator(".achievements svg[role=img]").count()) > 0);
      assert.ok((await page.locator(".ladder svg[role=img]").count()) > 3);

      // The Leaderboard: a badge on every face; a card offers a singles challenge to that player (asked to confirm first).
      await page.goto(`${APP}/leaderboard`);
      await page.waitForSelector('[data-screen="nav_leaderboard"][data-state="ready"]');
      const rows = await page.locator(".board-row").count();
      assert.equal(await page.locator(".board-row .board-face-rank[role=img]").count(), rows);
      await act(mia.token, { action: "pair_leave" });
      await act(cora, { action: "pair_leave" });
      const coraRow = page.locator(".board-row").filter({ hasText: "Cora" }).first();
      if (await coraRow.count()) {
        await coraRow.getByRole("button").click();
        const card = page.getByRole("dialog");
        await card.locator("svg[role=img]").first().waitFor();
        await card.getByRole("button", { name: "Challenge 1v1" }).click();
        await card.getByRole("heading", { name: "Send a singles challenge?" }).waitFor();
        await card.getByRole("button", { name: "Back" }).click();
        await card.getByRole("button", { name: "Challenge 1v1" }).waitFor();
      }
      assert.deepEqual(problems.filter((p) => !/Failed to load resource/i.test(p)), []);
    } finally {
      for (const who of [mia.token, cora]) await act(who, { action: "pair_leave" }).catch(() => {});
      await mia.context.close();
    }
  });

  test("APP80 · the Arena's \"Just happened\": All or Mine (only the games you played in, with Won or Lost, and your own rank-ups), kept on the device; someone with no games gets a line and a way to the open challenges", async () => {
    const mia = await signedIn(PEOPLE.member.email);
    const pete = await sessionToken(PEOPLE.player.email);
    const cora = await sessionToken(PEOPLE.coach.email);
    const adam = await sessionToken(PEOPLE.admin.email);
    const olivia = await sessionToken(PEOPLE.owner.email);
    const otto = await sessionToken(PEOPLE.owner2.email);
    const hana = await signedIn(PEOPLE.hidden.email);
    const everyone = [mia.token, pete, cora, adam, olivia, otto];
    const play = async ([a1, a2], [b1, b2], id0) => {
      await pairUp(a1, a2);
      await pairUp(b1, b2);
      const id = (await act(a1, { action: "post", days: 3, note: "" })).state.mine.find((c) => c.status === "open").id;
      await act(b1, { action: "accept", id });
      await act(a1, { action: "checkin_now", id });
      await db.query(`UPDATE arena_challenges SET checked_in_at = NOW() - INTERVAL '40 minutes' WHERE id = $1`, [id]);
      await act(a1, { action: "score", id, posting: 21, accepting: 12 });
      await act(b1, { action: "confirm", id });
      for (const who of [a1, a2, b1, b2]) {
        await act(who, { action: "after", id, keep: false, again: false }).catch(() => {});
        await act(who, { action: "rank_seen" }).catch(() => {});
      }
      return id;
    };
    const page = await mia.context.newPage();
    const problems = watch(page);
    try {
      // Mia and Pete beat Cora and Adam; then Cora and Adam, split from Mia's game, lose to the owners: Mia isn't in the second.
      await play([mia.token, pete], [cora, adam]);
      await play([olivia, otto], [cora, adam]);
      // Earlier journeys left games too: the counts are the board's own, and Mia's list is the shorter one.
      const board = await (await fetch(`${api}/clubs/three-wolves/arena`, { headers: { Authorization: `Bearer ${mia.token}` } })).json();
      const allCount = board.feed.filter((f) => f.kind === "result").length;
      const mineCount = board.myFeed.filter((f) => f.kind === "result").length;
      assert.ok(mineCount >= 1 && mineCount < allCount, `${mineCount} of ${allCount}`);

      await page.goto(`${APP}/arena`);
      await page.waitForSelector(ARENA_READY);
      const feed = page.locator(".feed-card");
      const filter = feed.getByRole("group", { name: "Show" });
      const results = feed.locator(".feed-row:not(.feed-rankup)");
      assert.equal(await filter.getByRole("button", { name: "All" }).getAttribute("aria-pressed"), "true");
      assert.equal(await results.count(), allCount);
      // Mine: the one game Mia played, marked Won, none of the owners' game.
      await filter.getByRole("button", { name: "Mine" }).click();
      assert.equal(await filter.getByRole("button", { name: "Mine" }).getAttribute("aria-pressed"), "true");
      assert.equal(await results.count(), mineCount);
      assert.match(await results.first().textContent(), /Mia.*beat.*21–12.*Won/);
      await feed.scrollIntoViewIfNeeded();
      await shots(page, "arena-mine");
      await shots(page, "arena-mine-320", page, { width: 320, height: 640 });
      assert.doesNotMatch(await feed.textContent(), /Olivia/);
      // Kept on this device.
      await page.reload();
      await page.waitForSelector(ARENA_READY);
      assert.equal(await filter.getByRole("button", { name: "Mine" }).getAttribute("aria-pressed"), "true");
      assert.equal(await results.count(), mineCount);
      await filter.getByRole("button", { name: "All" }).click();
      assert.equal(await results.count(), allCount);
      await page.reload();
      await page.waitForSelector(ARENA_READY);
      assert.equal(await filter.getByRole("button", { name: "All" }).getAttribute("aria-pressed"), "true");

      // Someone who hasn't played: a line, and a button to the open challenges.
      const hp = await hana.context.newPage();
      await hp.goto(`${APP}/arena`);
      await hp.waitForSelector(ARENA_READY);
      const hFeed = hp.locator(".feed-card");
      assert.equal(await hFeed.locator(".feed-row:not(.feed-rankup)").count(), allCount);
      await hFeed.getByRole("button", { name: "Mine" }).click();
      await hFeed.getByText("You haven't played an Arena match yet").waitFor();
      await hFeed.scrollIntoViewIfNeeded();
      await shots(hp, "arena-mine-empty");
      assert.equal(await hFeed.locator(".feed-row").count(), 0);
      await hFeed.getByRole("button", { name: "See open challenges" }).click();
      assert.equal(await hp.evaluate(() => document.activeElement?.id), "open-title");
      // In Vietnamese.
      await hp.evaluate(() => localStorage.setItem("lp.lang", "vi"));
      await hp.reload();
      await hp.waitForSelector(ARENA_READY);
      await hp.locator(".feed-card").getByText("Bạn chưa chơi trận Đấu Trường nào").waitFor();
      assert.deepEqual(problems.filter((p) => !/Failed to load resource/i.test(p)), []);
    } finally {
      for (const who of everyone) await act(who, { action: "pair_leave" }).catch(() => {});
      await hana.context.close();
      await mia.context.close();
    }
  });
});

describe("APP · the Leaderboard", () => {
  const READY = '[data-screen="nav_leaderboard"][data-state="ready"]';

  test("APP35 · the Leaderboard: the board as the API has it, periods and sources, a player's card that offers a singles challenge (confirmed first)", async () => {
    const { context, token } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const problems = watch(page);
    try {
      const board = await (await fetch(`${api}/clubs/three-wolves/leaderboard`, { headers: { Authorization: `Bearer ${token}` } })).json();
      await page.goto(`${APP}/leaderboard`);
      await page.waitForSelector(READY);
      await page.getByRole("heading", { name: "Leaderboard", level: 1 }).waitFor();
      assert.equal(await page.locator(".board:not(.board-pinned) .board-row").count(), Math.min(50, board.rows.length));
      if (board.rows.length) assert.match(await page.locator(".board-row").first().textContent(), new RegExp(board.rows[0].name));

      await page.getByRole("button", { name: "Month", exact: true }).click();
      await page.getByRole("heading", { level: 2, name: new RegExp(String(new Date().getFullYear())) }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Month", exact: true }).getAttribute("aria-pressed"), "true");
      await page.getByRole("button", { name: "Previous" }).click();
      await page.waitForFunction(() => document.querySelector('[aria-label="Next"]') && !document.querySelector('[aria-label="Next"]').disabled);
      await page.getByRole("button", { name: "Play days" }).click();
      await page.waitForFunction(() => document.querySelector(".chip-button[aria-pressed='true']")?.textContent === "Play days");

      await page.getByRole("button", { name: "All time" }).click();
      await page.getByRole("button", { name: "All points" }).click();
      const other = board.rows.find((r) => r.playerId !== board.me.id);
      if (other) {
        await page.locator(".board-row", { hasText: other.name }).first().getByRole("button").click();
        const card = page.getByRole("dialog", { name: other.name });
        await card.getByText("Recent form").waitFor();
        // Singles from here (doubles stay on the Arena's board): a confirmation first, and Back sends nothing.
        const singles = card.getByRole("button", { name: "Challenge 1v1" });
        await singles.waitFor();
        if (await singles.isEnabled()) {
          await singles.click();
          await card.getByRole("heading", { name: "Send a singles challenge?" }).waitFor();
          await card.getByRole("button", { name: "Back" }).click();
          await singles.waitFor();
        }
      }
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });
});

describe("APP · the Player tab", () => {
  test("APP36 · Player: the rank card, kit bag and achievements, play stats as the API has them, the 26 weeks, history and the ladder; no rank without the Arena", async () => {
    const { context, token } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const problems = watch(page);
    try {
      const stats = await (await fetch(`${api}/clubs/three-wolves/me/stats`, { headers: { Authorization: `Bearer ${token}` } })).json();
      await page.goto(`${APP}/player`);
      await page.waitForSelector('[data-screen="nav_player"][data-state="ready"]');
      await page.getByRole("heading", { name: "Wolf Points", level: 2 }).waitFor();
      await page.getByRole("heading", { name: "Kit bag" }).waitFor();
      await page.getByRole("heading", { name: "Achievements" }).waitFor();
      const allTime = page.locator("[aria-labelledby=days-title] .stat", { hasText: "All time" });
      assert.equal(await allTime.locator("dd").textContent(), String(stats.attended.lifetime));
      assert.match(await page.locator(".stat-feature dd").textContent(), new RegExp(`${stats.streak.current}$`));
      await page.getByRole("img", { name: "Last 26 weeks" }).waitFor();
      assert.equal(await page.locator("[aria-labelledby=history-title] ul li").count(), Math.min(40, new Set([...stats.attendedDates, ...stats.rrHistory.map((r) => r.date)]).size));
      await page.getByRole("heading", { name: "The ladder" }).waitFor();
      assert.equal(await page.locator(".ladder [aria-current]").count(), 1, "your tier is marked");
      // A kit item says what it takes.
      await page.locator(".kit button").nth(1).click();
      assert.match(await page.locator("#kit-title ~ p").textContent(), /\d+ WP$/);
      assert.deepEqual(problems, []);

      await db.query(`UPDATE tenant_modules SET enabled = FALSE WHERE tenant_id = 1 AND module_id = 'arena'`);
      try {
        const p2 = await context.newPage();
        await p2.goto(`${APP}/player`);
        await p2.waitForSelector('[data-screen="nav_player"][data-state="ready"]');
        // The saved copy of the club's settings shows first; the fresh one takes the Arena away.
        await p2.getByRole("heading", { name: "Kit bag" }).waitFor({ state: "detached" });
        assert.equal(await p2.getByRole("heading", { name: "Kit bag" }).count(), 0);
        assert.equal(await p2.getByRole("heading", { name: "The ladder" }).count(), 0);
        assert.equal(await p2.getByRole("link", { name: /See the leaderboard/ }).count(), 0);
      } finally {
        await db.query(`UPDATE tenant_modules SET enabled = TRUE WHERE tenant_id = 1 AND module_id = 'arena'`);
      }
    } finally {
      await context.close();
    }
  });
});

/** A test product (a tee: men's M with 2 in stock, women's S sold out), and the modules the shop needs; undo() puts everything back. */
async function seedShop(db, { cash = true } = {}) {
  const before = (await db.query(`SELECT module_id, enabled FROM tenant_modules WHERE tenant_id = 1 AND module_id IN ('shop', 'payments-to-check')`)).rows;
  const set = (id, on) => db.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, $1, $2) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = $2`, [id, on]);
  await set("shop", true);
  await set("payments-to-check", cash);
  const slug = `e2e-tee-${Date.now()}`;
  const product = (await db.query(`INSERT INTO shop_products (slug, name_en, name_vi, desc_en, price_cents, has_fit, has_sizes, sort) VALUES ($1, 'E2E Tee', 'Áo E2E', 'A test shirt.', 4500, TRUE, TRUE, -1) RETURNING id`, [slug])).rows[0].id;
  const men = (await db.query(`INSERT INTO shop_variants (product_id, fit, size, stock) VALUES ($1, 'men', 'M', 2) RETURNING id`, [product])).rows[0].id;
  const women = (await db.query(`INSERT INTO shop_variants (product_id, fit, size, stock) VALUES ($1, 'women', 'S', 0) RETURNING id`, [product])).rows[0].id;
  return {
    product, men, women, set,
    async undo() {
      const orders = (await db.query(`SELECT DISTINCT order_id FROM shop_order_items WHERE variant_id IN ($1, $2)`, [men, women])).rows.map((r) => r.order_id);
      await db.query(`DELETE FROM shop_order_items WHERE order_id = ANY($1)`, [orders]);
      await db.query(`DELETE FROM shop_orders WHERE id = ANY($1)`, [orders]);
      await db.query(`DELETE FROM shop_stock_log WHERE variant_id IN ($1, $2)`, [men, women]);
      await db.query(`DELETE FROM shop_variants WHERE product_id = $1`, [product]);
      await db.query(`DELETE FROM shop_products WHERE id = $1`, [product]);
      for (const m of ["shop", "payments-to-check"]) {
        const was = before.find((r) => r.module_id === m);
        if (was) await set(m, was.enabled);
        else await db.query(`DELETE FROM tenant_modules WHERE tenant_id = 1 AND module_id = $1`, [m]);
      }
    },
  };
}

// Stripe's script, stood in for: the card fields mount, and paying succeeds.
const FAKE_STRIPE = `window.Stripe = function () {
  return {
    elements: function () {
      return { create: function () {
        var ready = null;
        return {
          on: function (e, cb) { if (e === "ready") ready = cb; },
          mount: function (el) { var d = document.createElement("div"); d.className = "fake-card-fields"; d.textContent = "4242 4242 4242 4242"; el.appendChild(d); setTimeout(function () { ready && ready(); }, 20); },
          destroy: function () {}
        };
      } };
    },
    confirmPayment: function () { window.__paid = (window.__paid || 0) + 1; return Promise.resolve({ paymentIntent: { id: "pi_test", status: "succeeded" } }); },
    confirmSetup: function () { return Promise.resolve({ setupIntent: { id: "seti_test", status: "succeeded" } }); }
  };
};`;

/** Stripe for one browser context: the club's key in its config, and Stripe's script stood in for. */
async function withStripe(context) {
  const base = await realConfig();
  await serveJson(context, `${api}/clubs/three-wolves/config`, () => ({ ...base, club: { ...base.club, stripeKey: "pk_test_e2e" } }));
  await context.route("https://js.stripe.com/v3/", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: FAKE_STRIPE }));
}

describe("APP · the club shop", () => {

  // Home's shop strip was taken away when Home was streamlined (docs/design/app-restructure): the shop is one of the
  // club's own pages, reached from My profile's "Club pages".
  test("APP37 · the shop: My profile's Club pages open it on /shop (Home has no shop strip); fits and sizes with stock, a cash reservation and its cancelling, and paying by card through Stripe's form", async () => {
    const shop = await seedShop(db);
    const { context } = await signedIn(PEOPLE.player.email);
    const page = await context.newPage();
    const problems = watch(page);
    try {
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      // Home: no shop on it, and no way into it from there; the full shop is its own page.
      assert.equal(await page.getByRole("region", { name: "Club shop" }).count(), 0, "no shop strip on Home");
      assert.equal(await page.locator("[data-screen=nav_home] a[href^='/shop']").count(), 0);
      assert.equal(await page.locator("article.product").count(), 0, "the full shop is its own page");
      // My profile (the picture in the top bar) → Club pages → Club shop.
      await page.locator(".top-actions .head-avatar").click();
      await page.waitForSelector(PROFILE_READY);
      const entry = page.getByRole("region", { name: "Club pages" }).getByRole("link", { name: "Club shop" });
      assert.equal(await entry.getAttribute("href"), "/shop");
      await entry.click();
      await page.waitForURL(`${APP}/shop`);
      await page.waitForSelector(SHOP_READY);
      // Opened from My profile, so Back says so (it used to say Home).
      assert.equal(await page.locator(".shell-head").getByRole("link", { name: "Back to My profile" }).count(), 1);
      // Each product keeps its own anchor on the page (/shop#product-…).
      await page.locator(`article.product[aria-labelledby="product-${shop.product}"]`).waitFor();
      assert.equal(await page.title(), "Club shop · Three Wolves Badminton Club · Luvallplay");
      const tee = page.locator("article.product", { hasText: "E2E Tee" });
      await tee.waitFor();
      assert.match(await tee.textContent(), /\$45(\.00)?/);
      const pay = tee.getByRole("button", { name: /Choose a size|Pay by card/ });
      assert.equal(await pay.isDisabled(), true);
      await tee.getByRole("button", { name: "Women's", exact: true }).click();
      assert.equal(await tee.getByRole("button", { name: /S · Sold out/ }).isDisabled(), true);
      await tee.getByRole("button", { name: "Men's", exact: true }).click();
      await tee.getByRole("button", { name: /M · 2 left/ }).click();

      await tee.getByRole("button", { name: "Reserve & pay cash at a play day" }).click();
      await tee.getByRole("status").filter({ hasText: /Reserved! Bring \$45(\.00)? cash/ }).waitFor();
      const orders = page.locator(".card", { has: page.getByRole("heading", { name: "Your orders" }) });
      await orders.getByText(/Reserved: bring \$45(\.00)? cash by/).waitFor();
      await orders.getByRole("button", { name: "Cancel reservation" }).click();
      await orders.waitFor({ state: "detached" });
      assert.equal((await db.query(`SELECT reserved FROM shop_variants WHERE id = $1`, [shop.men])).rows[0].reserved, 0);

      // By card: the club's Stripe key, Stripe's form, the payment, then the order shows as paid.
      await withStripe(context);
      const order = { id: 999001, status: "pending_payment", method: "card", totalCents: 4500, holdExpiresAt: null, paidAt: null, collectedAt: null, createdAt: new Date().toISOString(), items: [{ label: "E2E Tee · Men's M", qty: 1, unitPriceCents: 4500 }] };
      await context.route(`${api}/clubs/three-wolves/shop/orders`, (route) =>
        route.request().method() === "POST" ? route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ order, clientSecret: "pi_test_secret_e2e", playDay: null }) }) : route.fallback(),
      );
      let confirmed = false;
      await context.route(`${api}/clubs/three-wolves/shop/orders/999001/confirm`, (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        confirmed = true;
        return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ order: { ...order, status: "paid", paidAt: new Date().toISOString() } }) });
      });
      // The club's config changed (it has a Stripe key now). The screens saved on
      // this device hold a copy under a minute old, which the app rightly keeps
      // using for that minute; drop it, as if the minute had passed.
      // Dropped as the page starts again, not before: a save that was already
      // on its way (they're written a moment after a change) would put it back.
      await page.addInitScript(() => localStorage.removeItem("lp.cache"));
      await page.reload();
      await page.waitForSelector(SHOP_READY);
      await tee.getByRole("button", { name: /M · 2 left/ }).click();
      await tee.getByRole("button", { name: /^Pay by card · \$45(\.00)?$/ }).click();
      const dialog = page.getByRole("dialog", { name: "Pay by card" });
      await dialog.locator(".fake-card-fields").waitFor();
      await dialog.getByRole("button", { name: /^Pay by card · \$45(\.00)?$/ }).click();
      await tee.getByRole("status").filter({ hasText: "Paid! Collect it at your next play day." }).waitFor();
      assert.equal(confirmed, true);
      assert.equal(await page.evaluate(() => window.__paid), 1);
      assert.deepEqual(problems, []);
    } finally {
      await shop.undo();
      await context.close();
    }
  });
});

describe("APP · Home, streamlined (docs/design/app-restructure; the look: docs/design/home-makeover.md)", () => {
  // Home was two areas ("Your club" with the play days, the club feed and the shop strip; "Across Luvallplay"). The
  // owner streamlined it: a greeting, one status card (the Play calendar opens inside it), then the highlights:
  // Community highlights (the five newest posts that involve me, with More) and Marketplace highlights (only when
  // something is listed). The shop strip and the Membership / Club shop / Polls buttons are gone from Home: the club's
  // own pages are reached from My profile's "Club pages".
  test("APP67 · Home: one status card, then Community highlights (only with Social; the five newest posts that involve me, newest first, and More) and no Marketplace highlights while nothing is listed; no shop strip and no club page buttons (the shop sells as before from My profile's Club pages); with several clubs a club's things wear its colours (the status card, its calendar rows), the page Luvallplay's", async () => {
    const shop = await seedShop(db);
    const { context, token } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const problems = watch(page);
    const mia = (await db.query(`SELECT id FROM players WHERE email = $1`, [PEOPLE.member.email])).rows[0].id;
    const olivia = (await db.query(`SELECT id FROM players WHERE email = $1`, [PEOPLE.owner.email])).rows[0].id;
    const hadProfile = async (id) => (await db.query(`SELECT 1 FROM social_profiles WHERE player_id = $1`, [id])).rowCount > 0;
    // An earlier journey (APP34) leaves Mia in Community; this one starts from "not joined yet", so it takes her out and
    // puts her back as it found her.
    const miaBefore = (await db.query(`SELECT * FROM social_profiles WHERE player_id = $1`, [mia])).rows[0];
    if (miaBefore) await db.query(`DELETE FROM social_profiles WHERE player_id = $1`, [mia]);
    await db.query(`DELETE FROM social_posts WHERE author_id = $1`, [mia]);
    const miaHad = false;
    const oliviaHad = await hadProfile(olivia);
    const stamp = Date.now().toString(36);
    try {
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      assert.equal(await page.locator("[data-screen=nav_home] .hero").count(), 1, "one block: the status card");
      // The club's own pages aren't on Home: no shop strip, no Membership / Club shop / Polls buttons, no shortcuts.
      assert.equal(await page.getByRole("region", { name: "Club shop" }).count(), 0, "no shop strip");
      assert.equal(await page.locator("[data-screen=nav_home] a[href^='/shop'], [data-screen=nav_home] a[href^='/polls'], [data-screen=nav_home] a[href^='/membership']").count(), 0, "no club page buttons");
      assert.equal(await page.locator(".quick-links, .home-area-club, .home-area-across").count(), 0);
      assert.equal(await page.getByText("Across Luvallplay").count(), 0);
      // No Marketplace for the club (it starts off here): no Marketplace highlights, no "coming soon".
      assert.equal(await page.getByRole("region", { name: "Marketplace highlights" }).count(), 0);
      // Community highlights, under the status card: not in Community yet, so one sentence and Join.
      const highlights = page.getByRole("region", { name: "Community highlights" });
      await highlights.getByRole("link", { name: "Join" }).waitFor();
      assert.equal(await highlights.getByRole("link", { name: /^More/ }).count(), 0, "More only once joined");
      const order = await page.locator(".home-lead, .home-highlights > section").evaluateAll((els) => els.map((el) => el.className.split(" ").find((c) => ["home-lead", "feed-preview"].includes(c))));
      assert.deepEqual(order, ["home-lead", "feed-preview"], "the status card first, then the highlights");

      // In Community, with posts: hers, one that tags her, and one that doesn't involve her (not on her Home).
      const join = await fetch(`${api}/social/me`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ displayName: "Smash Queen", visibility: "club", adultConfirmed: true, rulesVersion: "2026-12" }) });
      assert.equal(join.status, 200, await join.text());
      const miaPublic = (await db.query(`SELECT public_id FROM social_profiles WHERE player_id = $1`, [mia])).rows[0].public_id;
      await db.query(`INSERT INTO social_profiles (player_id, public_id, display_name, visibility, adult_confirmed_at, rules_version) VALUES ($1, 'OliviaOwnr67', 'Olivia O.', 'club', now(), '2026-12') ON CONFLICT (player_id) DO NOTHING`, [olivia]);
      // Joined, nothing involves her yet: the section says that (and not the old "no games shared in your club").
      await page.addInitScript(() => localStorage.removeItem("lp.cache"));
      await page.reload();
      await page.waitForSelector(ME_READY);
      await highlights.getByText("Nothing involving you yet").waitFor();
      assert.equal(await highlights.getByText("No games shared").count(), 0);
      // Oldest first: six of hers (the oldest won't fit in five), then Olivia's that tags her, then Olivia's own (the newest of all).
      const words = (n) => `Highlight ${n} ${stamp}`;
      for (let i = 1; i <= 6; i++) await db.query(`INSERT INTO social_posts (author_id, club_id, kind, body, created_at) VALUES ($1, 1, 'text', $2, now() - make_interval(mins => $3))`, [mia, words(i), 20 - i]);
      const tagged = (await db.query(`INSERT INTO social_posts (author_id, club_id, kind, body, created_at) VALUES ($1, 1, 'text', $2, now() - interval '2 minutes') RETURNING id`, [olivia, `${words("tag")} with @{${miaPublic}}`])).rows[0].id;
      await db.query(`INSERT INTO social_tags (post_id, tagged_id) VALUES ($1, $2)`, [tagged, mia]);
      await db.query(`INSERT INTO social_posts (author_id, club_id, kind, body, created_at) VALUES ($1, 1, 'text', $2, now() - interval '1 minute')`, [olivia, words("other")]);
      await page.addInitScript(() => localStorage.removeItem("lp.cache"));
      await page.reload();
      await page.waitForSelector(ME_READY);
      await highlights.locator(".feed-posts:not([aria-hidden])").waitFor();
      const bodies = (await highlights.locator(".feed-post-body").allTextContents()).map((t) => t.trim());
      assert.equal(bodies.length, 5, JSON.stringify(bodies));
      assert.match(bodies[0], new RegExp(`^${words("tag")} with @`), "the post that tags her, the newest that involves her, first");
      assert.deepEqual(bodies.slice(1), [words(6), words(5), words(4), words(3)], "then hers, newest first; the sixth doesn't fit");
      assert.ok(!bodies.some((b) => b.includes(words("other"))), "a post that doesn't involve her isn't on her Home");
      const more = highlights.getByRole("link", { name: /^More/ });
      assert.equal(await more.getAttribute("href"), "/community");
      assert.equal(await highlights.getByRole("link", { name: "Join" }).count(), 0);
      // An entry opens its post.
      await highlights.locator(".feed-post", { hasText: words(6) }).click();
      await page.waitForURL(/\/community\/posts\/\d+$/);
      await page.goBack();
      await page.waitForSelector(ME_READY);

      // The shop sells as before, reached from My profile's Club pages: a cash reservation, then cancelled.
      await page.locator(".top-actions .head-avatar").click();
      await page.waitForSelector(PROFILE_READY);
      await page.getByRole("region", { name: "Club pages" }).getByRole("link", { name: "Club shop" }).click();
      await page.waitForURL(`${APP}/shop`);
      await page.waitForSelector(SHOP_READY);
      const tee = page.locator("article.product", { hasText: "E2E Tee" });
      await tee.getByRole("button", { name: "Men's", exact: true }).click();
      await tee.getByRole("button", { name: /M · 2 left/ }).click();
      await tee.getByRole("button", { name: "Reserve & pay cash at a play day" }).click();
      await tee.getByRole("status").filter({ hasText: /Reserved! Bring \$45(\.00)? cash/ }).waitFor();
      await page.getByRole("button", { name: "Cancel reservation" }).click();
      await page.getByRole("heading", { name: "Your orders" }).waitFor({ state: "detached" });

      // Social off for the club: no Community highlights, and no Social request.
      await db.query(`UPDATE tenant_modules SET enabled = FALSE WHERE tenant_id = 1 AND module_id = 'social'`);
      const asked = [];
      page.on("request", (r) => {
        if (/\/api\/v1\/app\/social\//.test(r.url())) asked.push(r.url());
      });
      await page.addInitScript(() => localStorage.removeItem("lp.cache"));
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      await page.locator(".next-block").waitFor();
      await page.waitForLoadState("networkidle");
      assert.equal(await page.getByRole("region", { name: "Community highlights" }).count(), 0);
      assert.deepEqual(asked, []);
      assert.deepEqual(problems, []);
    } finally {
      await db.query(`UPDATE tenant_modules SET enabled = TRUE WHERE tenant_id = 1 AND module_id = 'social'`);
      await db.query(`DELETE FROM social_posts WHERE body LIKE $1`, [`Highlight % ${stamp}%`]);
      if (!miaHad) await db.query(`DELETE FROM social_profiles WHERE player_id = $1`, [mia]);
      if (!oliviaHad) await db.query(`DELETE FROM social_profiles WHERE player_id = $1`, [olivia]);
      await shop.undo();
      await context.close();
    }

    // Several clubs: Home in Luvallplay's look; narrowed to one, that club's things on it wear its colours (its play days
    // in the calendar; its next day on the status card when there is one). A club's own things wear its look with the
    // new navigation (components/club-look.ts; the store app's), turned on here on this device as its tests do (lib/nav-flag.ts).
    const two = await signedIn(PEOPLE.member.email);
    await withSecondClub(two.context);
    await two.context.addInitScript(() => localStorage.setItem("luvallplay.navV2", "1"));
    const p2 = await two.context.newPage();
    try {
      await p2.goto(`${APP}/home`);
      await p2.waitForSelector(`${ME_READY}[data-home="clubs"]`);
      const primaries = (sel) => p2.locator(sel).evaluateAll((els) => [...new Set(els.map((el) => getComputedStyle(el).getPropertyValue("--primary").trim().toLowerCase()))]);
      // All clubs: her next day is Three Wolves', and the status card wears its colours.
      assert.match(await p2.locator(".next-up").textContent(), /Three Wolves Badminton Club/);
      const twoPrimary = (await primaries(".next-block"))[0];
      assert.notEqual(twoPrimary, COURT_GREEN, "Three Wolves' colours, not Luvallplay's");
      await p2.getByRole("group", { name: "Show" }).getByRole("button", { name: "Harbour Smash" }).click();
      // Harbour Smash: nothing booked there (its way in instead), the calendar open on its days, each in its colours.
      await p2.locator(".next-up .join").waitFor();
      await listView(p2);
      assert.deepEqual([...new Set(await p2.locator(".cal-row .club-tag-name").allTextContents())], ["Harbour Smash"]);
      assert.deepEqual(await primaries(".cal-row"), ["#7a1f3d"], "Harbour's rows in Harbour's colour");
      assert.equal((await look(p2)).primary, COURT_GREEN, "the page itself stays Luvallplay's");
      await p2.getByRole("group", { name: "Show" }).getByRole("button", { name: "All clubs" }).click();
      await openCalendar(p2);
      await p2.locator(".cal-row").first().waitFor();
      assert.deepEqual((await primaries(".cal-row")).sort(), [twoPrimary, "#7a1f3d"].sort(), "all clubs: each row its own club's");
    } finally {
      await two.context.close();
    }
  });
});

describe("APP · membership and casual booking", () => {
  const json = (body, status = 200) => ({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
  const MEM = '[data-screen="membership"][data-state="ready"]';

  test("APP38 · a member manages their membership in the app: billing, an upgrade, and turning auto-renew off through the four steps", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    await serveJson(context, `${api}/clubs/three-wolves/membership/billing`, () => ({
      card: { brand: "visa", last4: "4242", expMonth: 4, expYear: 2029 },
      nextCharge: { date: "2026-12-18", amountCents: 4000 },
      pendingChange: null,
      receipts: [{ date: "2026-11-20", amountCents: 4000, description: "Monthly membership", url: null, refunded: false }],
    }));
    const sent = [];
    await context.route(`${api}/clubs/three-wolves/membership`, (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const body = route.request().postDataJSON();
      sent.push(body);
      return route.fulfill(json(body.action === "change" ? { ok: true, from: "2026-12-18" } : { ok: true, endsOn: "2026-12-18" }));
    });
    const page = await context.newPage();
    const problems = watch(page);
    try {
      await page.goto(`${APP}/profile`);
      await page.waitForSelector(PROFILE_READY);
      await page.getByRole("link", { name: "Manage membership" }).click();
      await page.waitForURL(`${APP}/membership`);
      await page.waitForSelector(MEM);
      await page.getByText("VISA •••• 4242 · 04/29").waitFor();
      await page.getByText("Receipts (1)").waitFor();
      assert.equal(await page.getByRole("button", { name: "Update card" }).count(), 1);

      // Change plan: the plans, then the upgrade's own confirmation.
      await page.getByRole("button", { name: "Change plan" }).click();
      await page.getByRole("dialog", { name: "Change plan" }).getByRole("button", { name: "Continue" }).click();
      await page.getByRole("dialog").getByRole("button", { name: /^Upgrade from/ }).click();
      await page.getByRole("status").filter({ hasText: "You'll switch to Quarterly on" }).waitFor();
      assert.deepEqual(sent.at(-1), { action: "change", plan: "quarterly", day: "friday" });

      await page.getByRole("button", { name: "Cancel membership" }).click();
      const leave = page.getByRole("dialog", { name: "Turn off auto-renew" });
      await leave.getByText("Step 1 of 4").waitFor();
      await leave.getByRole("button", { name: "Continue" }).click();
      await leave.getByRole("button", { name: "No thanks, continue" }).click();
      const next = leave.getByRole("button", { name: "Continue" });
      assert.equal(await next.isDisabled(), true, "a reason first");
      await leave.getByLabel("Not enough time / schedule changed").check();
      await next.click();
      await leave.getByRole("button", { name: "Turn off auto-renew" }).click();
      await leave.getByRole("status").filter({ hasText: "Your membership ends on" }).waitFor();
      assert.deepEqual(sent.at(-1), { action: "cancel", reason: "time" });
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });

  test("APP39 · joining in the app (plan, billing, Stripe) and booking a casual spot from Me's calendar", async () => {
    const { context } = await signedIn(PEOPLE.player.email);
    await withStripe(context);
    let joined;
    await context.route(`${api}/clubs/three-wolves/membership/join`, (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      joined = route.request().postDataJSON();
      return route.fulfill(json({ clientSecret: "pi_join_secret_e2e", periodStart: "2026-12-04" }));
    });
    let booked;
    await context.route(`${api}/clubs/three-wolves/me/book`, (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      booked = route.request().postDataJSON();
      return route.fulfill(json({ clientSecret: "pi_book_secret_e2e", periodStart: null }));
    });
    const page = await context.newPage();
    const problems = watch(page);
    try {
      await page.goto(`${APP}/me`);
      await page.waitForSelector(ME_READY);
      // A casual spot on Pete's calendar (the List view's next five): its ⋮, Book, the card form, then the calendar says so.
      await listView(page);
      const open = page.locator(".cal-card .cal-row-open").first();
      const date = await open.getByRole("link").getAttribute("href");
      const sheet = await dayActions(open);
      await sheet.getByRole("button", { name: /^Book · / }).click();
      const dialog = page.getByRole("dialog", { name: "Book a casual session" });
      await dialog.locator(".fake-card-fields").waitFor();
      await dialog.getByRole("button", { name: /^Pay / }).click();
      await page.getByRole("region", { name: "Play calendar" }).getByRole("status").filter({ hasText: "You're booked for" }).waitFor();
      assert.equal(`/day/${booked.date}?club=three-wolves`, date, "the day of the row");
      await page.getByRole("dialog").waitFor({ state: "detached" });

      await page.getByRole("region", { name: "Next up" }).getByRole("link", { name: "Join" }).click();
      await page.waitForURL(`${APP}/membership`);
      await page.getByRole("heading", { name: "Become a member" }).waitFor();
      await page.getByRole("button", { name: /^Monthly/ }).click();
      await page.getByLabel(/^Pay once/).check();
      await page.getByRole("button", { name: /^Continue to payment · / }).click();
      await page.locator(".fake-card-fields").waitFor();
      await page.getByRole("button", { name: /^Pay / }).click();
      await page.getByRole("status").filter({ hasText: "Your membership starts" }).waitFor();
      assert.equal(joined.plan, "monthly");
      assert.equal(joined.recurring, false);
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });
});

describe("APP · Family (Phase 3b: a guardian's children; journey J1, the guardian's part)", () => {
  const FAMILY = '[data-screen="family"][data-state="ready"]';
  const auth = (token) => ({ headers: { authorization: `Bearer ${token}` } });
  const juniorsOn = () =>
    db.query(
      `INSERT INTO tenant_modules (tenant_id, module_id, enabled, enabled_at, settings) VALUES
         (1, 'forms-waivers', TRUE, now(), '{}'::jsonb),
         (1, 'juniors', TRUE, now(), '{"safeguarding":{"version":"2026-11","byPlayerId":1,"at":"2026-11-26T00:00:00.000Z"}}'::jsonb)
       ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = TRUE, settings = EXCLUDED.settings`,
    );
  const juniorsOff = async () => {
    await db.query(`UPDATE sessions s SET booked_spots = GREATEST(0, s.booked_spots - (SELECT count(*) FROM junior_bookings b WHERE b.session_date = s.date AND b.status IN ('pending', 'confirmed')))`);
    await db.query(`DELETE FROM junior_bookings`);
    await db.query(`TRUNCATE junior_safety_checks`);
    await db.query(`TRUNCATE junior_deletion_requests, junior_payment_records`);
    await db.query(`DELETE FROM form_signatures`);
    await db.query(`DELETE FROM club_forms`);
    await db.query(`DELETE FROM junior_medical_notes`);
    await db.query(`DELETE FROM junior_emergency_contacts`);
    await db.query(`DELETE FROM guardianships`);
    await db.query(`DELETE FROM junior_profiles`);
    await db.query(`DELETE FROM tenant_modules WHERE module_id IN ('juniors', 'forms-waivers')`);
  };

  test("APP52 · Juniors off (as every club is today): no Family row, the endpoints answer 404, and the address says it is off", async () => {
    await juniorsOff();
    const { context, token } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    try {
      assert.ok(!(await realConfig()).modules.includes("juniors"));
      const r = await fetch(`${api}/clubs/three-wolves/family`, auth(token));
      assert.equal(r.status, 404);
      assert.equal((await r.json()).error, "module_off");
      const add = await fetch(`${api}/clubs/three-wolves/family`, { method: "POST", headers: { ...auth(token).headers, "content-type": "application/json" }, body: JSON.stringify({ name: "Test Child", birthYear: 2016, guardianConfirmed: true }) });
      assert.equal(add.status, 404);
      await page.goto(`${APP}/profile`);
      await page.waitForSelector(PROFILE_READY);
      assert.equal(await page.locator('[data-entry="family"]').count(), 0);
      await page.goto(`${APP}/family`);
      await page.waitForSelector('[data-screen="family"][data-state="off"]');
      assert.equal(await page.locator('[data-action="family-add"]').count(), 0);
      // A row written by hand without an owner's acknowledgement is still off (Juniors fails closed).
      await db.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled, enabled_at) VALUES (1, 'forms-waivers', TRUE, now()), (1, 'juniors', TRUE, now())`);
      assert.equal((await fetch(`${api}/clubs/three-wolves/family`, auth(token))).status, 404);
    } finally {
      await juniorsOff();
      await context.close();
    }
  });

  test("APP53 · a guardian adds a child, switches one consent on, and corrects the name; another person sees none of it; no account is made for the child", async () => {
    await juniorsOn();
    const accountsBefore = (await db.query(`SELECT count(*)::int AS n FROM players`)).rows[0].n;
    const { context, token } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const problems = watch(page);
    try {
      await page.goto(`${APP}/profile`);
      await page.waitForSelector(PROFILE_READY);
      await page.locator('[data-entry="family"]').click();
      await page.waitForURL(`${APP}/family`);
      await page.waitForSelector(FAMILY);
      await page.getByText("You haven't added a child yet.").waitFor();

      await page.locator('[data-action="family-add"]').click();
      const form = page.locator('[data-form="family-add"]');
      // Refused in turn: no name, a name that is an email address, no confirmation.
      await form.getByRole("button", { name: "Save" }).click();
      await form.getByRole("alert").filter({ hasText: "Enter the child's name." }).waitFor();
      await form.getByLabel("Child's name").fill("kid@example.test");
      await form.getByLabel("Year of birth").selectOption("2016");
      await form.getByRole("button", { name: "Save" }).click();
      await form.getByRole("alert").filter({ hasText: "confirm you are this child's parent or guardian" }).waitFor();
      await form.getByLabel(/I am this child's parent or legal guardian/).check();
      await form.getByRole("button", { name: "Save" }).click();
      await form.getByRole("alert").filter({ hasText: "no email address, phone number or link" }).waitFor();
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM junior_profiles`)).rows[0].n, 0);

      await form.getByLabel("Child's name").fill("Tama Testchild");
      await form.getByRole("button", { name: "Save" }).click();
      await page.getByRole("status").filter({ hasText: "Tama Testchild was added." }).waitFor();
      const card = page.locator("[data-child]");
      await card.getByRole("heading", { name: "Tama Testchild" }).waitFor();
      await card.getByText("Born 2016").waitFor();
      // Everything optional starts off.
      for (const item of ["leaderboard", "photos", "vision"]) assert.equal(await card.locator(`[data-consent="${item}"]`).isChecked(), false, item);

      const saved = page.waitForResponse((r) => r.url().endsWith("/consent") && r.request().method() === "PUT");
      await card.locator('[data-consent="photos"]').check();
      assert.equal((await saved).status(), 200);
      await page.reload();
      await page.waitForSelector(FAMILY);
      assert.equal(await page.locator('[data-child] [data-consent="photos"]').isChecked(), true);
      assert.equal(await page.locator('[data-child] [data-consent="vision"]').isChecked(), false);

      await page.locator("[data-child]").getByRole("button", { name: "Edit details" }).click();
      const edit = page.locator('[data-form="family-edit"]');
      await edit.getByLabel("Child's name").fill("Tama T Testchild");
      await edit.getByRole("button", { name: "Save" }).click();
      await page.locator("[data-child]").getByRole("heading", { name: "Tama T Testchild" }).waitFor();

      // The database: one profile in this club with a name and a year, one guardianship, and no new account.
      const rows = (await db.query(`SELECT j.name, j.birth_year, j.tenant_id, g.consent_scope FROM junior_profiles j JOIN guardianships g ON g.junior_profile_id = j.id`)).rows;
      assert.equal(rows.length, 1);
      assert.deepEqual([rows[0].name, rows[0].birth_year, rows[0].tenant_id], ["Tama T Testchild", 2016, 1]);
      assert.equal(rows[0].consent_scope.items.photos.granted, true);
      assert.equal(rows[0].consent_scope.items.leaderboard.granted, false);
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM players`)).rows[0].n, accountsBefore, "a child gets no account");

      // Another signed-in person: an empty family, and this child can't be read or changed by its id.
      const childId = (await db.query(`SELECT id FROM junior_profiles`)).rows[0].id;
      const other = await sessionToken(PEOPLE.player.email);
      assert.deepEqual((await (await fetch(`${api}/clubs/three-wolves/family`, auth(other))).json()).children, []);
      const tamper = await fetch(`${api}/clubs/three-wolves/family/${childId}/consent`, { method: "PUT", headers: { ...auth(other).headers, "content-type": "application/json" }, body: JSON.stringify({ vision: true }) });
      assert.equal(tamper.status, 404);
      const rename = await fetch(`${api}/clubs/three-wolves/family/${childId}`, { method: "PATCH", headers: { ...auth(other).headers, "content-type": "application/json" }, body: JSON.stringify({ name: "Renamed" }) });
      assert.equal(rename.status, 404);
      // Signed out: nothing at all.
      assert.equal((await fetch(`${api}/clubs/three-wolves/family`)).status, 401);
      // The guardian's own list is as they left it.
      const mine = (await (await fetch(`${api}/clubs/three-wolves/family`, auth(token))).json()).children;
      assert.deepEqual([mine.length, mine[0].name, mine[0].consent], [1, "Tama T Testchild", { leaderboard: false, photos: true, vision: false }]);
      // The one refusal this journey asked for (the email address as a name) and nothing else: no CORS or CSP trouble.
      assert.deepEqual(problems, ["Failed to load resource: the server responded with a status of 400 (Bad Request)"]);
    } finally {
      await juniorsOff();
      await context.close();
    }
  });

  test("APP54 · a guardian books a play day for their child and cancels it; the place is counted and given back; at a club that charges they pay by card and nothing is booked unpaid", async () => {
    await juniorsOn();
    const mode = (await db.query(`SELECT payment_mode FROM tenants WHERE id = 1`)).rows[0].payment_mode;
    await db.query(`UPDATE tenants SET payment_mode = 'free' WHERE id = 1`);
    const { context, token } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const problems = watch(page);
    const json = { ...auth(token).headers, "content-type": "application/json" };
    const extra = [];
    try {
      const added = await fetch(`${api}/clubs/three-wolves/family`, { method: "POST", headers: json, body: JSON.stringify({ name: "Tama Testchild", birthYear: 2016, guardianConfirmed: true }) });
      assert.equal(added.status, 200, await added.clone().text());
      const childId = (await db.query(`SELECT id FROM junior_profiles`)).rows[0].id;

      await page.goto(`${APP}/family`);
      await page.waitForSelector(FAMILY);
      const days = page.locator(`[data-bookings="${childId}"] [data-day]`);
      await days.first().waitFor();
      const open = page.locator(`[data-bookings="${childId}"] [data-day]`).filter({ has: page.getByRole("button", { name: "Book a place" }) }).first();
      const date = await open.getAttribute("data-day");
      const row = page.locator(`[data-bookings="${childId}"] [data-day="${date}"]`);
      const spots = async () => (await db.query(`SELECT booked_spots FROM sessions WHERE date = $1`, [date])).rows[0].booked_spots;
      const before = await spots();

      const answered = page.waitForResponse((r) => r.url().endsWith(`/family/${childId}/bookings`) && r.request().method() === "POST");
      await row.getByRole("button", { name: "Book a place" }).click();
      const answer = await answered;
      assert.equal(answer.status(), 200, await answer.text());
      await row.getByRole("button", { name: "Cancel booking" }).waitFor();
      assert.equal(await row.getAttribute("data-booked"), "yes");
      assert.equal(await spots(), before + 1, "the child's place is counted");
      const booked = (await db.query(`SELECT status FROM junior_bookings WHERE junior_profile_id = $1 AND session_date = $2`, [childId, date])).rows;
      assert.equal(booked.length, 1);
      assert.equal(booked[0].status, "confirmed");

      // Booking the same day again changes nothing; another person can't book or cancel for this child.
      const again = await fetch(`${api}/clubs/three-wolves/family/${childId}/bookings`, { method: "POST", headers: json, body: JSON.stringify({ date }) });
      assert.equal(again.status, 200);
      assert.equal(await spots(), before + 1);
      const other = { ...auth(await sessionToken(PEOPLE.player.email)).headers, "content-type": "application/json" };
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/bookings`, { method: "POST", headers: other, body: JSON.stringify({ date }) })).status, 404);
      const bookingId = (await (await fetch(`${api}/clubs/three-wolves/family/bookings`, auth(token))).json()).bookings[0].id;
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/bookings/${bookingId}/cancel`, { method: "POST", headers: other, body: "{}" })).status, 404);
      assert.deepEqual((await (await fetch(`${api}/clubs/three-wolves/family/bookings`, { headers: other })).json()).bookings, []);

      await row.getByRole("button", { name: "Cancel booking" }).click();
      await row.getByRole("button", { name: "Book a place" }).waitFor();
      assert.equal(await spots(), before, "the place is given back");

      // A club that charges: nothing is booked unpaid. The guardian pays by card; the place appears once the payment succeeds.
      await db.query(`UPDATE tenants SET payment_mode = 'online' WHERE id = 1`);
      const unpaid = await fetch(`${api}/clubs/three-wolves/family/${childId}/bookings`, { method: "POST", headers: json, body: JSON.stringify({ date }) });
      assert.deepEqual([unpaid.status, (await unpaid.json()).error], [409, "payment_needed"]);
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/bookings/pay`, { method: "POST", headers: other, body: JSON.stringify({ date }) })).status, 404, "only the child's guardian can start a payment");
      assert.equal(await spots(), before);
      const paying = await signedIn(PEOPLE.member.email);
      extra.push(paying.context);
      await withStripe(paying.context);
      let asked;
      await paying.context.route(`${api}/clubs/three-wolves/family/${childId}/bookings/pay`, (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        asked = route.request().postDataJSON();
        return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ clientSecret: "pi_junior_secret_e2e", amountMinor: 1000, currency: "NZD" }) });
      });
      const payPage = await paying.context.newPage();
      const payProblems = watch(payPage);
      await payPage.goto(`${APP}/family`);
      await payPage.waitForSelector(FAMILY);
      const payRow = payPage.locator(`[data-bookings="${childId}"] [data-day="${date}"]`);
      await payRow.getByRole("button", { name: /^Book and pay / }).click();
      const dialog = payPage.getByRole("dialog", { name: "Book a place" });
      await dialog.locator(".fake-card-fields").waitFor();
      await dialog.getByRole("button", { name: /^Pay / }).click();
      await payPage.getByRole("status").filter({ hasText: "Payment received." }).waitFor();
      assert.deepEqual(asked, { date });
      assert.deepEqual(payProblems, []);
      assert.equal(await spots(), before, "the app books nothing itself: the payment provider's report does");

      // The paid booking as the payment's report writes it (tests/juniors-payments.test.ts): shown as paid, with no cancel in the app.
      await db.query(`INSERT INTO junior_bookings (tenant_id, junior_profile_id, session_date, booked_by_user_id, payment_intent_id, amount_minor, currency, status) SELECT 1, $1, $2, g.guardian_user_id, 'pi_junior_e2e', 1000, 'NZD', 'confirmed' FROM guardianships g WHERE g.junior_profile_id = $1`, [childId, date]);
      await db.query(`UPDATE sessions SET booked_spots = booked_spots + 1 WHERE date = $1`, [date]);
      await page.reload();
      await page.waitForSelector(FAMILY);
      await row.getByText("Booked and paid. To cancel, contact the club.").waitFor();
      assert.equal(await row.getByRole("button").count(), 0);
      const paidId = (await db.query(`SELECT id FROM junior_bookings WHERE payment_intent_id = 'pi_junior_e2e'`)).rows[0].id;
      const refused = await fetch(`${api}/clubs/three-wolves/family/bookings/${paidId}/cancel`, { method: "POST", headers: json, body: "{}" });
      assert.deepEqual([refused.status, (await refused.json()).error], [409, "paid_booking"]);
      assert.equal(await spots(), before + 1);
      assert.deepEqual(problems, []);
    } finally {
      for (const c of extra) await c.close();
      await db.query(`UPDATE tenants SET payment_mode = $1 WHERE id = 1`, [mode]);
      await juniorsOff();
      await context.close();
    }
  });

  test("APP55 · a guardian records who to call and a medical note for their child; the note is stored encrypted; nobody else can read or change either", async () => {
    await juniorsOn();
    const { context, token } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const problems = watch(page);
    const json = { ...auth(token).headers, "content-type": "application/json" };
    const NOTE = "Asthma: blue inhaler in the bag.";
    try {
      const added = await fetch(`${api}/clubs/three-wolves/family`, { method: "POST", headers: json, body: JSON.stringify({ name: "Tama Testchild", birthYear: 2016, guardianConfirmed: true }) });
      assert.equal(added.status, 200);
      const childId = (await db.query(`SELECT id FROM junior_profiles`)).rows[0].id;

      await page.goto(`${APP}/family`);
      await page.waitForSelector(FAMILY);
      const care = page.locator(`[data-care="${childId}"]`);
      // Closed until asked for: no contact or note is fetched with the card.
      assert.equal(await care.locator("form").count(), 0);
      await care.getByRole("button", { name: "Show" }).click();
      const contacts = care.locator('[data-form="care-contacts"]');
      await contacts.waitFor();

      // A contact without a phone number is refused; with one it is saved.
      await contacts.getByRole("button", { name: "Add a contact" }).click();
      await contacts.getByLabel("Name").fill("Nan Guardian");
      await contacts.getByRole("button", { name: "Save contacts" }).click();
      await contacts.getByRole("alert").filter({ hasText: "Enter a phone number for each contact." }).waitFor();
      await contacts.getByLabel("Phone").fill("021 555 0101");
      await contacts.getByLabel("Relationship (optional)").fill("Grandmother");
      await contacts.getByRole("button", { name: "Save contacts" }).click();
      await contacts.getByRole("status").filter({ hasText: "Contacts saved." }).waitFor();
      assert.deepEqual((await db.query(`SELECT position, name, phone, relationship FROM junior_emergency_contacts`)).rows, [{ position: 1, name: "Nan Guardian", phone: "021 555 0101", relationship: "Grandmother" }]);

      const notes = care.locator('[data-form="care-notes"]');
      await notes.getByLabel("Medical notes").fill(NOTE);
      await notes.getByRole("button", { name: "Save notes" }).click();
      await notes.getByRole("status").filter({ hasText: "Notes saved." }).waitFor();
      const sealed = (await db.query(`SELECT sealed FROM junior_medical_notes WHERE junior_profile_id = $1`, [childId])).rows[0].sealed;
      assert.match(sealed, /^v1\.e2e\./);
      assert.ok(!sealed.includes("Asthma") && !sealed.includes("inhaler"), "the database holds no readable note");

      // Back later: both are there for the guardian.
      await page.reload();
      await page.waitForSelector(FAMILY);
      await page.locator(`[data-care="${childId}"]`).getByRole("button", { name: "Show" }).click();
      assert.equal(await page.locator(`[data-care="${childId}"] [data-form="care-notes"]`).getByLabel("Medical notes").inputValue(), NOTE);
      assert.equal(await page.locator(`[data-care="${childId}"] [data-contact="1"]`).getByLabel("Name").inputValue(), "Nan Guardian");

      // Another signed-in person: can't read or change either. Signed out: nothing.
      const other = { ...auth(await sessionToken(PEOPLE.player.email)).headers, "content-type": "application/json" };
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/care`, { headers: other })).status, 404);
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/care/contacts`, { method: "PUT", headers: other, body: JSON.stringify({ contacts: [] }) })).status, 404);
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/care/medical-notes`, { method: "PUT", headers: other, body: JSON.stringify({ notes: "changed" }) })).status, 404);
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/care`)).status, 401);
      const mine = await (await fetch(`${api}/clubs/three-wolves/family/${childId}/care`, auth(token))).json();
      assert.deepEqual([mine.contacts.length, mine.medicalNotes, mine.medicalNotesAvailable], [1, NOTE, true]);
      // The one refusal this journey asked for (the contact with no phone number) and nothing else.
      assert.deepEqual(problems, ["Failed to load resource: the server responded with a status of 400 (Bad Request)"]);
    } finally {
      await juniorsOff();
      await context.close();
    }
  });

  test("APP56 · a guardian reads the club's waiver and signs it for their child by typing their name; new wording asks again; nobody else can sign for the child", async () => {
    await juniorsOn();
    const { context, token } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const problems = watch(page);
    const json = { ...auth(token).headers, "content-type": "application/json" };
    const publish = async (version, body) =>
      (await db.query(`INSERT INTO club_forms (tenant_id, slug, version, kind, title, body, published_by_user_id) VALUES (1, 'junior-waiver', $1, 'waiver', 'Junior waiver', $2, 1) RETURNING id`, [version, body])).rows[0].id;
    try {
      const added = await fetch(`${api}/clubs/three-wolves/family`, { method: "POST", headers: json, body: JSON.stringify({ name: "Tama Testchild", birthYear: 2016, guardianConfirmed: true }) });
      assert.equal(added.status, 200);
      const childId = (await db.query(`SELECT id FROM junior_profiles`)).rows[0].id;

      // A club that asks for nothing shows no forms part.
      await page.goto(`${APP}/family`);
      await page.waitForSelector(FAMILY);
      await page.locator(`[data-care="${childId}"]`).waitFor();
      assert.equal(await page.locator(`[data-forms="${childId}"]`).count(), 0);

      const v1 = await publish(1, "I accept the risks of playing badminton for my child.\n\nI will collect my child on time.");
      await page.reload();
      await page.waitForSelector(FAMILY);
      const part = page.locator(`[data-forms="${childId}"]`);
      await part.locator("[data-forms-status]").filter({ hasText: "1 to sign" }).waitFor();
      await part.getByRole("button", { name: "Read and sign" }).click();
      const dialog = page.getByRole("dialog", { name: "Junior waiver" });
      await dialog.getByText("I will collect my child on time.").waitFor();
      // No name, no signature.
      await dialog.getByRole("button", { name: "Sign" }).click();
      await dialog.getByRole("alert").waitFor();
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM form_signatures`)).rows[0].n, 0);
      await dialog.getByLabel("Type your full name to sign").fill("Mia Guardian");
      await dialog.getByRole("button", { name: "Sign" }).click();
      await part.locator("[data-forms-status]").filter({ hasText: "All signed" }).waitFor();
      await part.getByText(/^Signed by Mia Guardian on /).waitFor();
      const rows = (await db.query(`SELECT form_id, junior_profile_id, signed_name FROM form_signatures`)).rows;
      assert.deepEqual(rows, [{ form_id: v1, junior_profile_id: childId, signed_name: "Mia Guardian" }]);

      // Another signed-in person can't see or sign for this child; signed out, nothing.
      const other = { ...auth(await sessionToken(PEOPLE.player.email)).headers, "content-type": "application/json" };
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/forms`, { headers: other })).status, 404);
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/forms/${v1}/sign`, { method: "POST", headers: other, body: JSON.stringify({ name: "Someone Else" }) })).status, 404);
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/forms`)).status, 401);

      // The club rewords the form: asked again, and the old version can no longer be signed.
      const v2 = await publish(2, "New wording.");
      const old = await fetch(`${api}/clubs/three-wolves/family/${childId}/forms/${v1}/sign`, { method: "POST", headers: json, body: JSON.stringify({ name: "Mia Guardian" }) });
      assert.deepEqual([old.status, (await old.json()).error], [409, "not_current"]);
      await page.reload();
      await page.waitForSelector(FAMILY);
      await page.locator(`[data-forms="${childId}"] [data-forms-status]`).filter({ hasText: "1 to sign" }).waitFor();
      const mine = (await (await fetch(`${api}/clubs/three-wolves/family/${childId}/forms`, auth(token))).json()).forms;
      assert.deepEqual(mine.map((f) => [f.id, f.version, f.signedAt]), [[v2, 2, null]]);
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM form_signatures`)).rows[0].n, 1, "the first signature is kept as a record");
      assert.deepEqual(problems, []);
    } finally {
      await juniorsOff();
      await context.close();
    }
  });

  test("APP57 · a guardian downloads everything the club holds about their child, then asks the club to delete it; nothing goes until an owner confirms, then everything does; nobody else can do either", async () => {
    await juniorsOn();
    const mode = (await db.query(`SELECT payment_mode FROM tenants WHERE id = 1`)).rows[0].payment_mode;
    await db.query(`UPDATE tenants SET payment_mode = 'free' WHERE id = 1`);
    const { context, token } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const problems = watch(page);
    const json = { ...auth(token).headers, "content-type": "application/json" };
    const extra = [];
    const put = (path, body) => fetch(`${api}/clubs/three-wolves/family/${path}`, { method: "PUT", headers: json, body: JSON.stringify(body) });
    try {
      const added = await fetch(`${api}/clubs/three-wolves/family`, { method: "POST", headers: json, body: JSON.stringify({ name: "Tama Testchild", birthYear: 2016, guardianConfirmed: true }) });
      assert.equal(added.status, 200);
      const childId = (await db.query(`SELECT id FROM junior_profiles`)).rows[0].id;
      assert.equal((await put(`${childId}/care/contacts`, { contacts: [{ name: "Nan Guardian", phone: "021 555 0101" }] })).status, 200);
      assert.equal((await put(`${childId}/care/medical-notes`, { notes: "Asthma: blue inhaler." })).status, 200);
      const formId = (await db.query(`INSERT INTO club_forms (tenant_id, slug, version, kind, title, body, published_by_user_id) VALUES (1, 'junior-waiver', 1, 'waiver', 'Junior waiver', 'Words.', 1) RETURNING id`)).rows[0].id;
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/forms/${formId}/sign`, { method: "POST", headers: json, body: JSON.stringify({ name: "Mia Guardian" }) })).status, 200);
      const date = (await (await fetch(`${api}/clubs/three-wolves/family/bookings`, auth(token))).json()).days.find((d) => d.spotsLeft > 0).date;
      const booked = await (await fetch(`${api}/clubs/three-wolves/family/${childId}/bookings`, { method: "POST", headers: json, body: JSON.stringify({ date }) })).json();

      // The export, as the endpoint gives it: everything, the note in plain words.
      const all = await (await fetch(`${api}/clubs/three-wolves/family/${childId}/export`, auth(token))).json();
      assert.deepEqual([all.child.name, all.child.birthYear, all.emergencyContacts.length, all.medicalNotes.notes, all.forms.length, all.bookings.length], ["Tama Testchild", 2016, 1, "Asthma: blue inhaler.", 1, 1]);
      // Nobody else: another signed-in person gets 404 for both; signed out, 401.
      const other = { ...auth(await sessionToken(PEOPLE.player.email)).headers, "content-type": "application/json" };
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/export`, { headers: other })).status, 404);
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/delete-request`, { method: "POST", headers: other, body: JSON.stringify({ confirm: true }) })).status, 404);
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/delete-request/cancel`, { method: "POST", headers: other, body: "{}" })).status, 404);
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/export`)).status, 401);
      const unconfirmed = await fetch(`${api}/clubs/three-wolves/family/${childId}/delete-request`, { method: "POST", headers: json, body: JSON.stringify({ confirm: false }) });
      assert.deepEqual([unconfirmed.status, (await unconfirmed.json()).error], [400, "confirm_required"]);

      await page.goto(`${APP}/family`);
      await page.waitForSelector(FAMILY);
      const rights = page.locator(`[data-rights="${childId}"]`);
      // The download: a file with the child's information.
      const download = page.waitForEvent("download");
      await rights.getByRole("button", { name: "Download" }).click();
      const file = await download;
      assert.equal(file.suggestedFilename(), "child-information.json");
      const saved = JSON.parse(await (await import("node:fs/promises")).readFile(await file.path(), "utf8"));
      assert.deepEqual([saved.child.name, saved.medicalNotes.notes], ["Tama Testchild", "Asthma: blue inhaler."]);

      // Asking while a coming place is held is refused, and nothing is removed.
      await rights.getByRole("button", { name: "Ask to delete" }).click();
      const dialog = page.getByRole("dialog", { name: "Delete Tama Testchild's information?" });
      await dialog.getByRole("button", { name: "Ask the club to delete" }).click();
      await rights.getByRole("alert").filter({ hasText: "Cancel this child's coming play days first." }).waitFor();
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM junior_deletion_requests`)).rows[0].n, 0);
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/bookings/${booked.booking.id}/cancel`, { method: "POST", headers: json, body: "{}" })).status, 200);

      // Changing your mind in the dialog asks for nothing.
      await rights.getByRole("button", { name: "Ask to delete" }).click();
      await dialog.getByRole("button", { name: "Keep" }).click();
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM junior_deletion_requests`)).rows[0].n, 0);

      // Asking: the club is emailed, the card says it is waiting, and NOTHING is removed yet.
      await fetch(`${env.base}/api/dev/outbox`, { method: "DELETE" });
      await rights.getByRole("button", { name: "Ask to delete" }).click();
      await dialog.getByRole("button", { name: "Ask the club to delete" }).click();
      await page.getByRole("status").filter({ hasText: "The club has been asked to delete Tama Testchild's information." }).waitFor();
      await rights.getByText(/It is waiting for the club to confirm\./).waitFor();
      const left = async () => (await db.query(`SELECT (SELECT count(*) FROM junior_profiles)::int AS profiles, (SELECT count(*) FROM junior_medical_notes)::int AS notes, (SELECT count(*) FROM junior_emergency_contacts)::int AS contacts, (SELECT count(*) FROM form_signatures)::int AS signatures, (SELECT count(*) FROM junior_bookings)::int AS bookings, (SELECT count(*) FROM guardianships)::int AS guardianships`)).rows[0];
      assert.deepEqual(await left(), { profiles: 1, notes: 1, contacts: 1, signatures: 1, bookings: 1, guardianships: 1 });
      const mailTo = async (email) => (await (await fetch(`${env.base}/api/dev/outbox?to=${encodeURIComponent(email.toLowerCase())}`)).json()).mail;
      const toOwner = await mailTo(PEOPLE.owner.email);
      assert.ok(toOwner.some((m) => /asked to delete a child's information/.test(m.subject)), JSON.stringify(toOwner.map((m) => m.subject)));
      assert.ok(!toOwner.some((m) => `${m.subject} ${m.text}`.includes("Tama")), "no child's name in the email");
      // The older "delete now" endpoint deletes nothing.
      const old = await fetch(`${api}/clubs/three-wolves/family/${childId}/delete`, { method: "POST", headers: json, body: JSON.stringify({ confirm: true }) });
      assert.deepEqual([old.status, (await old.json()).error], [409, "ask_the_club"]);

      // Withdrawn, then asked again.
      await rights.getByRole("button", { name: "Withdraw the request" }).click();
      await rights.getByRole("button", { name: "Ask to delete" }).waitFor();
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM junior_deletion_requests WHERE status = 'pending'`)).rows[0].n, 0);
      await rights.getByRole("button", { name: "Ask to delete" }).click();
      await dialog.getByRole("button", { name: "Ask the club to delete" }).click();
      await rights.getByText(/It is waiting for the club to confirm\./).waitFor();

      // The club: an owner confirms in the admin, and then everything is gone.
      const owner = await signedIn(PEOPLE.owner.email);
      extra.push(owner.context);
      const admin = await owner.context.newPage();
      await admin.goto(`${APP}/settings`);
      await admin.getByRole("button", { name: "Club admin" }).click();
      await admin.waitForURL(`${env.base}/admin`);
      await admin.goto(`${env.base}/admin/juniors`);
      const request = admin.locator("#deletion-requests tr, #deletion-requests [role=row]").filter({ hasText: "Tama Testchild" });
      await request.getByText(`${PEOPLE.member.first} ${PEOPLE.member.last}`).waitFor();
      admin.once("dialog", (d) => d.accept());
      await request.getByRole("button", { name: "Confirm and delete" }).click();
      await admin.getByText("The child's information has been deleted.").first().waitFor();
      assert.equal(await admin.locator("#deletion-requests").count(), 0);

      assert.deepEqual(await left(), { profiles: 0, notes: 0, contacts: 0, signatures: 0, bookings: 0, guardianships: 0 });
      const kept = (await db.query(`SELECT status, junior_profile_id FROM junior_deletion_requests ORDER BY id`)).rows;
      assert.deepEqual(kept, [{ status: "cancelled", junior_profile_id: null }, { status: "confirmed", junior_profile_id: null }], "the requests survive, pointing at no child");
      // The audit row holds the request's id and nothing about the child.
      const logged = (await db.query(`SELECT target, meta::text AS meta FROM admin_audit_log WHERE action = 'juniors.deletion.confirm'`)).rows;
      assert.equal(logged.length, 1);
      assert.ok(/^request:\d+$/.test(logged[0].target) && !logged[0].meta.includes("Tama") && !logged[0].meta.includes(String(childId).padStart(9, "x")), JSON.stringify(logged));
      // The guardian is told by email, without the child's name, and their app shows no child.
      const toGuardian = await mailTo(PEOPLE.member.email);
      assert.ok(toGuardian.some((m) => /your child's information has been deleted/.test(m.subject)), JSON.stringify(toGuardian.map((m) => m.subject)));
      assert.ok(!toGuardian.some((m) => `${m.subject} ${m.text}`.includes("Tama")));
      await page.reload();
      await page.waitForSelector(FAMILY);
      await page.getByText("You haven't added a child yet.").waitFor();
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/export`, auth(token))).status, 404);
      // The one refusal this journey asked for (asking while a place was held) and nothing else.
      assert.deepEqual(problems, ["Failed to load resource: the server responded with a status of 409 (Conflict)"]);
    } finally {
      await db.query(`UPDATE tenants SET payment_mode = $1 WHERE id = 1`, [mode]);
      for (const c of extra) await c.close();
      await juniorsOff();
      await context.close();
    }
  });

  test("APP58 · the club's side: Admin → Juniors isn't there while Juniors is off; on, an owner records a safety check, sees it as valid, and withdraws it", async () => {
    await juniorsOff();
    const owner = await signedIn(PEOPLE.owner.email);
    const page = await owner.context.newPage();
    const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    try {
      await page.goto(`${APP}/settings`);
      await page.getByRole("button", { name: "Club admin" }).click();
      await page.waitForURL(`${env.base}/admin`);
      // The menu is a drawer on a phone (hidden, so out of the accessibility tree, until opened): open it before looking.
      const openMenu = async () => {
        await page.locator('button[aria-controls="admin-sidebar"]').click();
        await page.locator("#admin-sidebar").waitFor({ state: "visible" });
      };
      // Off: no menu entry, and the page isn't served. The menu is open and has its other entries, so "none" means something.
      await openMenu();
      assert.ok((await page.locator("#admin-sidebar").getByRole("link").count()) > 3, "the open menu lists the club's pages");
      assert.equal(await page.locator("#admin-sidebar").getByRole("link", { name: "Juniors", exact: true }).count(), 0);
      assert.equal((await page.goto(`${env.base}/admin/juniors`)).status(), 404);

      await juniorsOn();
      await page.goto(`${env.base}/admin`);
      // On: the (opened) menu has it.
      await openMenu();
      assert.equal(await page.locator("#admin-sidebar").getByRole("link", { name: "Juniors", exact: true }).getAttribute("href"), "/admin/juniors");
      assert.equal((await page.goto(`${env.base}/admin/juniors`)).status(), 200);
      await page.getByRole("heading", { name: "Safety checks" }).waitFor();
      await page.getByText(/no current safety check\./).waitFor();
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM junior_safety_checks`)).rows[0].n, 0);

      // Dates the wrong way round are refused and nothing is written.
      const ownerId = (await db.query(`SELECT id FROM players WHERE lower(email) = lower($1)`, [PEOPLE.owner.email])).rows[0].id;
      const form = page.locator("#record form");
      const fill = async (doneOn, expiresOn) => {
        await form.getByLabel("Person").selectOption(String(ownerId));
        await form.getByLabel("Kind of check").selectOption("police-vet");
        await form.getByLabel("Done on").evaluate((el, v) => { el.removeAttribute("max"); el.value = v; }, doneOn);
        await form.getByLabel("Expires on").evaluate((el, v) => { el.removeAttribute("min"); el.value = v; }, expiresOn);
        await form.getByLabel(/Your reference/).fill("Folder B");
        await form.getByRole("button", { name: "Record the check" }).click();
      };
      await fill(day(-1), day(365 * 4));
      await page.getByText("Check the dates").first().waitFor();
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM junior_safety_checks`)).rows[0].n, 0);

      await fill(day(-1), day(365));
      await page.getByText("Safety check recorded.").first().waitFor();
      const row = (await db.query(`SELECT user_id, kind, reference, recorded_by_user_id, revoked_at FROM junior_safety_checks`)).rows;
      assert.deepEqual(row, [{ user_id: ownerId, kind: "police-vet", reference: "Folder B", recorded_by_user_id: ownerId, revoked_at: null }]);
      const mine = page.locator("#safety-checks tr, #safety-checks [role=row]").filter({ hasText: "Police vet" });
      await mine.getByText("valid", { exact: true }).waitFor();
      // The audit log says who and what kind, never the club's reference.
      const logged = (await db.query(`SELECT action, meta::text AS meta FROM admin_audit_log WHERE action LIKE 'juniors.safety_check.%' ORDER BY id`)).rows;
      assert.ok(logged.some((l) => l.action === "juniors.safety_check.record"), JSON.stringify(logged));
      assert.ok(!logged.some((l) => l.meta.includes("Folder B")), "the reference isn't logged");

      page.once("dialog", (d) => d.accept());
      await mine.getByRole("button", { name: "Withdraw" }).click();
      await page.getByText("Safety check withdrawn.").first().waitFor();
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM junior_safety_checks WHERE revoked_at IS NOT NULL`)).rows[0].n, 1);
      await page.locator("#safety-checks").getByText("withdrawn", { exact: true }).waitFor();
    } finally {
      await juniorsOff();
      await owner.context.close();
    }
  });

  test("APP59 · the junior roster: closed without a safety check; with one, the day's children, their guardian and who to call, marking who came; the medical note opens for an owner and is logged, never for an admin", async () => {
    await juniorsOn();
    const mode = (await db.query(`SELECT payment_mode FROM tenants WHERE id = 1`)).rows[0].payment_mode;
    await db.query(`UPDATE tenants SET payment_mode = 'free' WHERE id = 1`);
    const guardian = await sessionToken(PEOPLE.member.email);
    const json = { ...auth(guardian).headers, "content-type": "application/json" };
    const owner = await signedIn(PEOPLE.owner.email);
    const admin = await signedIn(PEOPLE.admin.email);
    const page = await owner.context.newPage();
    const idOf = async (email) => (await db.query(`SELECT id FROM players WHERE lower(email) = lower($1)`, [email])).rows[0].id;
    const check = async (email) => db.query(`INSERT INTO junior_safety_checks (tenant_id, user_id, kind, checked_on, expires_on, recorded_by_user_id) VALUES (1, $1, 'police-vet', CURRENT_DATE - 30, CURRENT_DATE + 300, $1)`, [await idOf(email)]);
    const NOTE = "Asthma: blue inhaler in the bag.";
    try {
      // A guardian's made-up child with a contact, a note and a place on a play day.
      assert.equal((await fetch(`${api}/clubs/three-wolves/family`, { method: "POST", headers: json, body: JSON.stringify({ name: "Tama Testchild", birthYear: 2016, guardianConfirmed: true }) })).status, 200);
      const childId = (await db.query(`SELECT id FROM junior_profiles`)).rows[0].id;
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/care/contacts`, { method: "PUT", headers: json, body: JSON.stringify({ contacts: [{ name: "Nan Guardian", phone: "021 555 0101", relationship: "Grandmother" }] }) })).status, 200);
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/care/medical-notes`, { method: "PUT", headers: json, body: JSON.stringify({ notes: NOTE }) })).status, 200);
      const date = (await (await fetch(`${api}/clubs/three-wolves/family/bookings`, auth(guardian))).json()).days.find((d) => d.spotsLeft > 0).date;
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/bookings`, { method: "POST", headers: json, body: JSON.stringify({ date }) })).status, 200);

      await page.goto(`${APP}/settings`);
      await page.getByRole("button", { name: "Club admin" }).click();
      await page.waitForURL(`${env.base}/admin`);
      // No safety check: the roster is closed even to an owner, and so is the note.
      await page.goto(`${env.base}/admin/juniors`);
      await page.locator("#roster").getByText("You need a current safety check").waitFor();
      assert.equal(await page.getByText("Tama Testchild").count(), 0);

      await check(PEOPLE.owner.email);
      await page.goto(`${env.base}/admin/juniors`);
      const row = page.locator("#roster tr, #roster [role=row]").filter({ hasText: "Tama Testchild" });
      await row.getByText("Tama Testchild (born 2016)").waitFor();
      await row.getByText(new RegExp(PEOPLE.member.email)).waitFor();
      await row.getByText("Nan Guardian (Grandmother): 021 555 0101").waitFor();
      assert.equal(await page.getByText("Asthma").count(), 0, "the roster doesn't show the note");

      await row.getByRole("button", { name: "Mark as here" }).click();
      await page.getByText("Marked as here.").first().waitFor();
      assert.deepEqual((await db.query(`SELECT source, removed FROM junior_attendance WHERE junior_profile_id = $1`, [childId])).rows, [{ source: "admin", removed: false }]);
      await page.locator("#roster").getByRole("button", { name: "Here ✓ (undo)" }).waitFor();

      // The medical note: one child at a time, and every view is logged without its words.
      await page.locator("#roster").getByRole("link", { name: /^Read/ }).click();
      await page.waitForURL(`${env.base}/admin/juniors/child/${childId}/medical`);
      assert.equal(await page.locator("[data-medical-note]").textContent(), NOTE);
      const logged = (await db.query(`SELECT action, target, meta::text AS meta FROM admin_audit_log WHERE action LIKE 'juniors.%' ORDER BY id`)).rows;
      assert.ok(logged.some((l) => l.action === "juniors.medical_note.read" && l.target === String(childId)), JSON.stringify(logged));
      assert.ok(logged.some((l) => l.action === "juniors.attendance"));
      assert.ok(!logged.some((l) => l.meta.includes("Asthma") || l.meta.includes("Tama")), "no note and no name in the log");

      // An admin with a check sees the roster and is told a note exists, but can't open it.
      await check(PEOPLE.admin.email);
      const adminPage = await admin.context.newPage();
      await adminPage.goto(`${APP}/settings`);
      await adminPage.getByRole("button", { name: "Club admin" }).click();
      await adminPage.waitForURL(`${env.base}/admin`);
      await adminPage.goto(`${env.base}/admin/juniors`);
      await adminPage.locator("#roster").getByText("Tama Testchild (born 2016)").waitFor();
      assert.equal(await adminPage.locator("#roster").getByRole("link", { name: /^Read/ }).count(), 0);
      // Asking for the note's address directly: the "not found" screen (the page streams, so the status alone doesn't say), no note, and a logged refusal.
      await adminPage.goto(`${env.base}/admin/juniors/child/${childId}/medical`);
      await adminPage.waitForLoadState("networkidle");
      assert.equal(await adminPage.locator("[data-medical-note]").count(), 0);
      assert.equal(await adminPage.getByText("Asthma").count(), 0);
      assert.equal(await adminPage.getByText("Medical note: Tama Testchild").count(), 0, "not even the child's name");
      const refused = (await db.query(`SELECT count(*)::int AS n FROM admin_audit_log WHERE action = 'juniors.medical_note.read.refused'`)).rows[0].n;
      assert.equal(refused, 1, "the refused attempt is logged too");
    } finally {
      await db.query(`DELETE FROM junior_attendance`);
      await db.query(`UPDATE tenants SET payment_mode = $1 WHERE id = 1`, [mode]);
      await juniorsOff();
      await owner.context.close();
      await admin.context.close();
    }
  });

  test("APP60 · an owner publishes a waiver in the admin; the guardian is asked to sign it in the app; the admin sees the signature; new wording asks again; retiring stops asking", async () => {
    await juniorsOn();
    const guardian = await sessionToken(PEOPLE.member.email);
    const json = { ...auth(guardian).headers, "content-type": "application/json" };
    const owner = await signedIn(PEOPLE.owner.email);
    const page = await owner.context.newPage();
    const mine = async () => (await (await fetch(`${api}/clubs/three-wolves/family/${childId}/forms`, auth(guardian))).json()).forms;
    let childId = 0;
    try {
      assert.equal((await fetch(`${api}/clubs/three-wolves/family`, { method: "POST", headers: json, body: JSON.stringify({ name: "Tama Testchild", birthYear: 2016, guardianConfirmed: true }) })).status, 200);
      childId = (await db.query(`SELECT id FROM junior_profiles`)).rows[0].id;
      assert.deepEqual(await mine(), []);

      await page.goto(`${APP}/settings`);
      await page.getByRole("button", { name: "Club admin" }).click();
      await page.waitForURL(`${env.base}/admin`);
      await page.goto(`${env.base}/admin/juniors`);
      await page.getByRole("link", { name: "Forms and waivers guardians sign" }).click();
      await page.waitForURL(`${env.base}/admin/juniors/forms`);
      await page.getByText("The club isn't asking guardians to sign anything yet.").waitFor();

      const form = page.locator("#publish form");
      const publish = async (slug, title, body) => {
        await form.getByLabel(/^Short name/).evaluate((el, v) => { el.removeAttribute("pattern"); el.value = v; }, slug);
        await form.getByLabel("Title").fill(title);
        await form.getByLabel("The form's words").fill(body);
        await form.getByRole("button", { name: "Publish" }).click();
      };
      // A short name with spaces is refused and nothing is written.
      await publish("Junior Waiver", "Junior waiver", "Words.");
      await page.getByText("The short name can only have").first().waitFor();
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM club_forms`)).rows[0].n, 0);

      await publish("junior-waiver", "Junior waiver", "I accept the risks of playing badminton for my child.");
      await page.getByText("Form published.").first().waitFor();
      const row = page.locator("#current tr, #current [role=row]").filter({ hasText: "junior-waiver" });
      await row.getByText("0 signatures").waitFor();

      // The guardian is asked, and signs.
      const asked = await mine();
      assert.deepEqual(asked.map((f) => [f.slug, f.version, f.signedAt]), [["junior-waiver", 1, null]]);
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/forms/${asked[0].id}/sign`, { method: "POST", headers: json, body: JSON.stringify({ name: "Mia Member" }) })).status, 200);
      await page.reload();
      await row.getByText("1 signature", { exact: true }).waitFor();

      // New wording: version 2, nobody has signed it yet, and the guardian is asked again.
      await publish("junior-waiver", "Junior waiver", "New wording.");
      await page.getByText("Version 2 published.").first().waitFor();
      await row.getByText("0 signatures").waitFor();
      assert.deepEqual((await mine()).map((f) => [f.version, f.signedAt]), [[2, null]]);
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM form_signatures`)).rows[0].n, 1, "the first signature is kept");

      // Retired: no longer asked for.
      page.once("dialog", (d) => d.accept());
      await row.getByRole("button", { name: "Retire" }).click();
      await page.getByText("Form retired.").first().waitFor();
      await page.getByText("The club isn't asking guardians to sign anything yet.").waitFor();
      assert.deepEqual(await mine(), []);
      // The log names the form, not its words.
      const logged = (await db.query(`SELECT action, target, meta::text AS meta FROM admin_audit_log WHERE action LIKE 'juniors.form.%' ORDER BY id`)).rows;
      assert.deepEqual(logged.filter((l) => !l.action.endsWith(".refused")).map((l) => [l.action, l.target]), [["juniors.form.publish", "junior-waiver"], ["juniors.form.publish", "junior-waiver"], ["juniors.form.retire", "junior-waiver"]]);
      assert.ok(!logged.some((l) => l.meta.includes("accept the risks")));
    } finally {
      await juniorsOff();
      await owner.context.close();
    }
  });

  test("APP61 · a coach in Admin → Juniors: no roster without a safety check; with one, the roster and a child's medical note, but never other people's safety-check status or the form to record one", async () => {
    await juniorsOn();
    const mode = (await db.query(`SELECT payment_mode FROM tenants WHERE id = 1`)).rows[0].payment_mode;
    await db.query(`UPDATE tenants SET payment_mode = 'free' WHERE id = 1`);
    const guardian = await sessionToken(PEOPLE.member.email);
    const json = { ...auth(guardian).headers, "content-type": "application/json" };
    const coach = await signedIn(PEOPLE.coach.email);
    const page = await coach.context.newPage();
    const coachId = (await db.query(`SELECT id FROM players WHERE lower(email) = lower($1)`, [PEOPLE.coach.email])).rows[0].id;
    try {
      assert.equal((await db.query(`SELECT role FROM club_roles WHERE player_id = $1`, [coachId])).rows[0]?.role, "coach");
      assert.equal((await fetch(`${api}/clubs/three-wolves/family`, { method: "POST", headers: json, body: JSON.stringify({ name: "Tama Testchild", birthYear: 2016, guardianConfirmed: true }) })).status, 200);
      const childId = (await db.query(`SELECT id FROM junior_profiles`)).rows[0].id;
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/care/medical-notes`, { method: "PUT", headers: json, body: JSON.stringify({ notes: "Asthma: blue inhaler." }) })).status, 200);
      const date = (await (await fetch(`${api}/clubs/three-wolves/family/bookings`, auth(guardian))).json()).days.find((d) => d.spotsLeft > 0).date;
      assert.equal((await fetch(`${api}/clubs/three-wolves/family/${childId}/bookings`, { method: "POST", headers: json, body: JSON.stringify({ date }) })).status, 200);

      await page.goto(`${APP}/settings`);
      await page.getByRole("button", { name: "Club admin" }).click();
      await page.waitForURL(/\/admin/);
      // No safety check: the page opens, the roster doesn't.
      await page.goto(`${env.base}/admin/juniors`);
      await page.locator("#roster").getByText("You need a current safety check").waitFor();
      assert.equal(await page.getByText("Tama Testchild").count(), 0);
      const noStaffTable = async () => {
        assert.equal(await page.locator("#safety-checks").count(), 0, "no safety-check table for a coach");
        assert.equal(await page.locator("#record").count(), 0, "no form to record a check");
        assert.equal(await page.getByText(PEOPLE.owner.first, { exact: false }).count(), 0, "no other staff member's name");
      };
      await noStaffTable();

      await db.query(`INSERT INTO junior_safety_checks (tenant_id, user_id, kind, checked_on, expires_on, recorded_by_user_id) VALUES (1, $1, 'police-vet', CURRENT_DATE - 30, CURRENT_DATE + 300, $1)`, [coachId]);
      await page.goto(`${env.base}/admin/juniors`);
      await page.locator("#roster").getByText("Tama Testchild (born 2016)").waitFor();
      await noStaffTable();
      // The note, for a coach with a valid check, logged.
      await page.locator("#roster").getByRole("link", { name: /^Read/ }).click();
      await page.waitForURL(`${env.base}/admin/juniors/child/${childId}/medical`);
      assert.equal(await page.locator("[data-medical-note]").textContent(), "Asthma: blue inhaler.");
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM admin_audit_log WHERE action = 'juniors.medical_note.read' AND actor_player_id = $1`, [coachId])).rows[0].n, 1);
      // Marking who came is recorded as the coach's.
      await page.goto(`${env.base}/admin/juniors`);
      await page.locator("#roster").getByRole("button", { name: "Mark as here" }).click();
      await page.getByText("Marked as here.").first().waitFor();
      assert.deepEqual((await db.query(`SELECT source, recorded_by_user_id FROM junior_attendance WHERE junior_profile_id = $1`, [childId])).rows, [{ source: "coach", recorded_by_user_id: coachId }]);
      // Nothing else opened up: the members page is still not a coach's.
      await page.goto(`${env.base}/admin/members`);
      assert.ok(!new URL(page.url()).pathname.startsWith("/admin/members") || (await page.getByRole("heading", { name: "Members" }).count()) === 0, "a coach still can't open Members");
    } finally {
      await db.query(`DELETE FROM junior_attendance`);
      await db.query(`UPDATE tenants SET payment_mode = $1 WHERE id = 1`, [mode]);
      await juniorsOff();
      await coach.context.close();
    }
  });
});

describe("APP · Vision", () => {
  test("APP40 · the Vision tab: the free trial with its dates and prices, the tracker in the app, a challenge that isn't there; the labelling tool marks hits by key and saves them", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const problems = watch(page);
    const miaId = (await db.query(`SELECT id FROM players WHERE email = $1`, [PEOPLE.member.email])).rows[0].id;
    try {
      await page.goto(`${APP}/vision`);
      await page.waitForSelector('[data-screen="nav_vision"][data-state="ready"]');
      await page.getByRole("heading", { name: /is free until 28 February 2027/ }).waitFor();
      assert.match(await page.locator(".trial").textContent(), /days left of the free trial|Last day of the free trial/);
      assert.match(await page.locator(".trial").textContent(), /From 1 March 2027: \$5(\.00)? a live match, \$2(\.00)? a video\./);
      const camera = page.getByRole("link", { name: /^Phone camera/ });
      assert.equal(await camera.getAttribute("href"), "/vision/track");
      assert.equal(await camera.getAttribute("target"), null);

      await page.goto(`${APP}/vision?challenge=999999`);
      await page.getByText("This challenge could not be found.").waitFor();
      assert.equal(await page.getByRole("link", { name: /^Analyse a video/ }).getAttribute("href"), "/vision/track?challenge=999999");
      problems.length = 0; // the 404 for the missing challenge is expected

      await page.getByRole("link", { name: "Open the labelling tool" }).click();
      await page.waitForURL(`${APP}/vision/label`);
      await page.getByTestId("label-file").setInputFiles({ name: "club-night.mp4", mimeType: "video/mp4", buffer: Buffer.from("not really a video") });
      await page.getByRole("button", { name: "1 · Near left" }).waitFor();
      await page.locator("body").click({ position: { x: 5, y: 5 } });
      await page.keyboard.press("1");
      await page.keyboard.press("r");
      await page.keyboard.press("4");
      await page.getByRole("button", { name: "3 · Far left" }).click();
      assert.match(await page.getByTestId("label-summary").textContent(), /3 hits in 2 rallies · rally 2/);
      await page.keyboard.press("Backspace");
      assert.match(await page.getByTestId("label-summary").textContent(), /2 hits in 2 rallies/);
      await page.getByRole("button", { name: "Save to the labelling set" }).click();
      await page.getByRole("status").filter({ hasText: "Saved 2 hits to the labelling set" }).waitFor();
      const row = (await db.query(`SELECT id, video_name, hits FROM wv_labels WHERE player_id = $1 ORDER BY id DESC LIMIT 1`, [miaId])).rows[0];
      assert.equal(row.video_name, "club-night.mp4");
      assert.deepEqual(row.hits.map((h) => [h.player, h.rally]), [[0, 0], [3, 1]]);
      await db.query(`DELETE FROM wv_labels WHERE id = $1`, [row.id]);
      assert.deepEqual(problems.filter((p) => !/MEDIA_ERR|media|video|Failed to load resource/i.test(p)), []);
    } finally {
      await context.close();
    }
  });

  test("APP41b · the microphone denied: the live tracker carries on with video only, says where to turn the microphone on, and the page is not blank", async () => {
    // A phone (the live camera is offered on phones only: packages/vision isPhone), as the APP-DUO journeys open one.
    const { context } = await signedIn(PEOPLE.member.email, {
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      hasTouch: true,
      isMobile: true,
    });
    // The camera is a drawn canvas; the microphone says no, as a phone does when its setting is off.
    await context.addInitScript(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 360;
      const g = canvas.getContext("2d");
      setInterval(() => {
        g.fillStyle = "#1b5e3a";
        g.fillRect(0, 0, 640, 360);
      }, 40);
      const video = canvas.captureStream(25);
      const md = navigator.mediaDevices;
      md.getUserMedia = async (c) => {
        if (c?.audio) throw Object.assign(new Error("Permission denied"), { name: "NotAllowedError" });
        return video;
      };
      md.enumerateDevices = async () => [{ kind: "videoinput", deviceId: "cam", label: "Back camera", groupId: "g", toJSON() {} }];
      // The court the player marked last time, so the screen can go straight to tracking.
      localStorage.setItem(
        "tw-match-analyzer-court-v3",
        JSON.stringify({
          taps: [
            { court: { x: 0, y: 0 }, image: { x: 80, y: 330 } },
            { court: { x: 6.1, y: 0 }, image: { x: 560, y: 330 } },
            { court: { x: 6.1, y: 13.4 }, image: { x: 430, y: 110 } },
            { court: { x: 0, y: 13.4 }, image: { x: 210, y: 110 } },
          ],
          w: 640,
          h: 360,
          lens: "wide",
        }),
      );
    });
    const page = await context.newPage();
    const problems = watch(page);
    try {
      await page.goto(`${APP}/vision/track`);
      await page.getByTestId("mode-camera").click();
      // The set-up step (lens, sound, positions) comes first; Continue opens the camera.
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await page.getByRole("button", { name: "Use last court" }).click();
      await page.getByRole("button", { name: "Start tracking" }).click();
      const note = page.getByTestId("mic-note");
      await note.waitFor();
      assert.match(await note.textContent(), /Microphone is off, so hits are judged from the video alone\. .*turn on the microphone for Luvallplay in Settings/);
      assert.ok(await page.getByTestId("stage").isVisible(), "the stage is still there, not a blank page");
      assert.deepEqual(problems.filter((p) => !/NotAllowedError|Permission denied|Failed to load resource|MEDIA_ERR|mediapipe|wasm|model/i.test(p)), []);
    } finally {
      await context.close();
    }
  });

  test("APP41c · the camera denied: a plain 'turn it on in Settings' screen with Try again and a video instead, not a blank stage or a dead Continue", async () => {
    // A phone, as in APP41b: the live camera is offered on phones only (packages/vision isPhone).
    const { context } = await signedIn(PEOPLE.member.email, {
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      hasTouch: true,
      isMobile: true,
    });
    await context.addInitScript(() => {
      const md = navigator.mediaDevices;
      md.getUserMedia = async () => {
        throw Object.assign(new Error("Permission denied"), { name: "NotAllowedError" });
      };
      md.enumerateDevices = async () => [];
    });
    const page = await context.newPage();
    const problems = watch(page);
    try {
      await page.goto(`${APP}/vision/track`);
      await page.getByTestId("mode-camera").click();
      // Listing the cameras is refused already, so the card shows at once, before any Continue.
      const card = page.getByTestId("camera-problem");
      await card.waitFor();
      assert.equal(await card.getAttribute("data-problem"), "denied");
      assert.match(await card.textContent(), /The camera is off/);
      assert.match(await card.textContent(), /(turn on Camera|Allow the camera for this site)/);
      assert.equal(await page.getByRole("button", { name: "Continue" }).count(), 0, "no Continue that can only fail again");
      assert.ok(await page.getByTestId("camera-retry").isVisible());
      assert.ok(await page.getByTestId("camera-use-video").isVisible());
      assert.deepEqual(problems.filter((p) => !/NotAllowedError|Permission denied|Failed to load resource|MEDIA_ERR|mediapipe|wasm|model/i.test(p)), []);
    } finally {
      await context.close();
    }
  });

  test("APP41 · the tracker in the app: the club's words and language, its calls on the club's API, full screen during a session, a challenge that isn't there", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const problems = watch(page);
    const calls = [];
    page.on("request", (r) => r.url().includes("/api/") && calls.push(`${r.method()} ${new URL(r.url()).pathname}`));
    try {
      await page.goto(`${APP}/vision`);
      await page.waitForSelector('[data-screen="nav_vision"][data-state="ready"]');
      await page.getByRole("link", { name: /^Phone camera/ }).click();
      await page.waitForURL(`${APP}/vision/track`);
      await page.getByTestId("mode-camera").waitFor();
      const banner = await page.getByTestId("trial-banner").textContent();
      assert.match(banner, /Wolf Vision is free until 28 February 2027/);
      // The prices come from the club's API, in its money; no club's words of their own.
      await page.getByTestId("trial-banner").filter({ hasText: "From 1 March 2027: $5 a live match, $2 a video." }).waitFor();
      assert.doesNotMatch(await page.locator("body").innerText(), /NZ\$|\{(player|players|Player|Pair|priceLive|priceUpload)\}/);
      assert.ok(await page.locator(".shell-nav").isVisible(), "the tabs stay until a session starts");

      // Its language switch is the app's.
      await page.getByRole("button", { name: "VI", exact: true }).click();
      await page.getByTestId("trial-banner").filter({ hasText: "miễn phí đến hết 28 tháng 2 năm 2027" }).waitFor();
      assert.equal(await page.evaluate(() => localStorage.getItem("lp.lang")), "vi");
      await page.getByRole("button", { name: "EN", exact: true }).click();
      await page.getByTestId("trial-banner").filter({ hasText: "is free until" }).waitFor();

      // A session takes the whole screen; leaving gives the tabs back.
      await page.goto(`${APP}/vision/track?demo=1`);
      await page.getByTestId("stage").waitFor();
      await page.waitForSelector('.shell[data-focus="on"]');
      assert.equal(await page.locator(".shell-nav").isVisible(), false);
      await page.getByTestId("wv-exit").click();
      // Asks first only while tracking is running.
      if (await page.getByTestId("exit-modal").isVisible()) await page.getByTestId("exit-confirm").click();
      await page.waitForSelector(".shell:not([data-focus])");

      await page.goto(`${APP}/vision/track?challenge=999999`);
      await page.getByText("This challenge could not be found.").waitFor();
      assert.ok(calls.some((c) => /^GET \/api\/v1\/app\/clubs\/[^/]+\/vision\/challenges\/999999$/.test(c)), calls.join("\n"));
      assert.deepEqual(calls.filter((c) => /\/api\/(arena|wolf-vision)\//.test(c)), [], "only the app API");
      assert.deepEqual(problems.filter((p) => !/404|MEDIA_ERR|media|video|Failed to load resource/i.test(p)), []);
    } finally {
      await context.close();
    }
  });
});

describe("APP · every screen's states (build plan §7: loading, empty, error, offline)", () => {
  test("APP46 · each screen whose data can't load says so, with Try again, and comes back when it works", async () => {
    const { context } = await signedIn(PEOPLE.member.email, { viewport: { width: 1000, height: 900 } });
    const page = await context.newPage();
    const club = `${api}/clubs/three-wolves`;
    // Screen → the call it can't do without (a glob), and what shows once it works.
    const cases = [
      ["/me", `${club}/me`, ME_READY],
      ["/arena", `${club}/arena`, '[data-screen="nav_arena"][data-state="ready"]'],
      ["/leaderboard", `${club}/leaderboard*`, '[data-screen="nav_leaderboard"][data-state="ready"]'],
      ["/player", `${club}/me/stats`, '[data-screen="nav_player"][data-state="ready"]'],
      ["/vision", `${club}/vision`, '[data-screen="nav_vision"][data-state="ready"]'],
      ["/membership", `${club}/membership`, '[data-screen="membership"][data-state="ready"]'],
      ["/inbox", `${club}/messages`, ".thread-link, .inbox-empty, [data-screen='inbox']"],
      // A conversation (here one that isn't there, once it can be asked for).
      ["/inbox/999999", `${club}/messages/*`, "text=That conversation isn't here."],
      ["/settings", `${api}/account/profile`, "#details-title, [data-screen='nav_settings'] form"],
      // The shop (its own page: Home has no shop strip any more), and My photos' card on My profile.
      ["/shop", `${club}/shop`, "[data-screen='shop'] article.product, [data-screen='shop'] p.muted[role='status']"],
      ["/profile", `${club}/me/photos`, '[data-testid="my-photos"]'],
    ];
    const failing = { status: 500, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ error: "failed" }) };
    try {
      for (const [route, url, ready] of cases) {
        const handler = (r) => (r.request().method() === "OPTIONS" ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill(failing));
        await context.route(url, handler);
        await page.goto(`${APP}${route}`);
        const error = page.getByTestId("load-error");
        await error.waitFor({ timeout: 20000 }).catch((e) => {
          throw new Error(`${route} with ${url} failing shows no error: ${e.message.split("\n")[0]}`);
        });
        assert.equal(await error.getAttribute("role"), "alert", route);
        assert.match(await error.textContent(), /couldn't load this/, `${route} (${url})`);
        await context.unroute(url, handler);
        await error.getByRole("button", { name: "Try again" }).click();
        await page.waitForSelector(ready);
        await error.waitFor({ state: "detached" });
      }
    } finally {
      await context.close();
    }
  });
});

describe("APP · performance on a mid-range phone (build plan §4.4)", () => {
  // CPU four times slower and a slow 4G connection (150 ms, ~1.6 Mbit/s).
  // The limits leave room for slower CI machines; they catch regressions,
  // not milliseconds. The numbers are printed on every run.
  const LIMITS = { firstStart: 9000, savedStart: 4000, tab: 4500 };
  test("APP47 · first start, a start from the saved screens, and switching tabs stay within their limits", async () => {
    const { context } = await signedIn(PEOPLE.member.email, { serviceWorkers: "allow" });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
    const timed = async (go, ready) => {
      const t0 = Date.now();
      await go();
      await page.waitForSelector(ready, { timeout: 30000 });
      return Date.now() - t0;
    };
    try {
      const firstStart = await timed(() => page.goto(`${APP}/me`), ME_READY);
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.waitForFunction(() => (localStorage.getItem("lp.cache") ?? "").includes('"me"'));
      const savedStart = await timed(() => page.reload(), ME_READY);
      const tabs = {};
      for (const [label, ready] of [
        ["Leaderboard", '[data-screen="nav_leaderboard"][data-state="ready"]'],
        ["Player", '[data-screen="nav_player"][data-state="ready"]'],
        ["Arena", '[data-screen="nav_arena"][data-state="ready"]'],
        ["Me", ME_READY],
      ]) {
        tabs[label] = await timed(() => page.locator(".shell-nav").getByRole("link", { name: label }).click(), ready);
      }
      console.log(`APP47 timings (ms): first start ${firstStart}, saved start ${savedStart}, tabs ${JSON.stringify(tabs)}`);
      assert.ok(firstStart < LIMITS.firstStart, `first start ${firstStart} ms`);
      assert.ok(savedStart < LIMITS.savedStart, `start from the saved screens ${savedStart} ms`);
      for (const [label, ms] of Object.entries(tabs)) assert.ok(ms < LIMITS.tab, `${label} ${ms} ms`);
    } finally {
      await context.close();
    }
  });
});

describe("APP · fonts", () => {
  test("APP48 · Luvallplay's own fonts before sign-in, the club's fonts from its website after", async () => {
    const loaded = (page, family) => page.evaluate(async (f) => {
      await document.fonts.ready;
      return [...document.fonts].filter((x) => x.family.replace(/["']/g, "") === f && x.status === "loaded").length;
    }, family);
    const anon = await browser.newContext({ viewport: PHONE, serviceWorkers: "block" });
    const page = await anon.newPage();
    const problems = watch(page);
    await page.goto(`${APP}/signin`);
    await page.getByRole("button").first().waitFor();
    assert.ok((await loaded(page, "Be Vietnam Pro")) > 0, "Be Vietnam Pro");
    assert.ok((await loaded(page, "Barlow Condensed")) > 0, "Barlow Condensed");
    await anon.close();

    const { context } = await signedIn(PEOPLE.member.email);
    const club = await context.newPage();
    const clubProblems = watch(club);
    await club.goto(`${APP}/me`);
    await club.waitForSelector(ME_READY);
    const faces = await club.evaluate(() => [...document.fonts].map((f) => f.family.replace(/["']/g, "")));
    assert.ok(faces.includes("Copperplate") && faces.includes("Montserrat"), faces.join(", "));
    assert.ok((await loaded(club, "Montserrat")) > 0, "Montserrat, from the club's website");
    assert.ok((await loaded(club, "Copperplate")) > 0, "Copperplate, from the club's website");
    // The website lets the app read them (fonts need it across origins).
    const r = await fetch(`${env.base}/fonts/UTM-Copperplate.ttf`, { headers: { Origin: APP } });
    assert.equal(r.headers.get("access-control-allow-origin"), "*");
    assert.deepEqual([...problems, ...clubProblems], []);
    await context.close();
  });
});

describe("APP · My photos", () => {
  test("APP45 · My photos on Me: not set up without a photo store; with one, photos are prepared on the device, go straight to the store and are registered with the caption and consent", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const problems = watch(page);
    const miaId = (await db.query(`SELECT id FROM players WHERE email = $1`, [PEOPLE.member.email])).rows[0].id;
    try {
      // The real API: no photo store in this environment.
      await page.goto(`${APP}/profile`);
      await page.getByTestId("my-photos").getByText("Photo sharing isn't set up yet.").waitFor();

      // A store connected (stood in for): the upload handshake, the store's upload API, and registering.
      const base = `${env.base}/api/v1/app/clubs/three-wolves/me/photos`;
      const added = [];
      const handshakes = [];
      const stored = [];
      const cors = { ...CORS, "access-control-allow-methods": "GET, POST, DELETE, OPTIONS" };
      await context.route(base, async (route) => {
        const r = route.request();
        if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        if (r.method() === "POST") {
          added.push(r.postDataJSON());
          return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ ok: true, id: 70 + added.length, status: "needs_review" }) });
        }
        return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ photos: [], uploadMode: "token", perDay: 20 }) });
      });
      await context.route(`${base}/upload`, async (route) => {
        const r = route.request();
        if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        handshakes.push({ body: r.postDataJSON(), auth: r.headers()["authorization"] });
        return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ type: "blob.generate-client-token", clientToken: "vercel_blob_client_e2estore_dGVzdA" }) });
      });
      await context.route("https://vercel.com/api/blob/**", async (route) => {
        const r = route.request();
        const open = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "PUT, POST, OPTIONS", "access-control-expose-headers": "*" };
        if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: open });
        const pathname = new URL(r.url()).searchParams.get("pathname");
        stored.push(pathname);
        const url = `https://e2estore.public.blob.vercel-storage.com/${pathname}`;
        return route.fulfill({ status: 200, headers: { ...open, "content-type": "application/json" }, body: JSON.stringify({ url, downloadUrl: `${url}?download=1`, pathname, contentType: "image/webp", contentDisposition: "inline" }) });
      });
      await page.reload();
      await page.waitForSelector('[data-testid="my-photos"]');
      const card = page.getByTestId("my-photos");
      // With the club feed on, photos are posted there and adding to the Gallery is behind its own button.
      const addToGallery = card.getByRole("button", { name: "Add to the Gallery" });
      if (await addToGallery.count()) await addToGallery.click();
      await card.getByRole("button", { name: "Choose photos" }).waitFor();
      const png = Buffer.from(
        await page.evaluate(() => {
          const c = document.createElement("canvas");
          c.width = c.height = 64;
          const x = c.getContext("2d");
          x.fillStyle = "#3a6";
          x.fillRect(0, 0, 64, 64);
          return c.toDataURL("image/png").split(",")[1];
        }),
        "base64",
      );
      await page.getByTestId("photo-library").setInputFiles([
        { name: "net.png", mimeType: "image/png", buffer: png },
        { name: "rally.png", mimeType: "image/png", buffer: png },
      ]);
      await card.getByText("2 photo(s) selected").waitFor();
      await card.getByLabel("Caption (optional)").fill("Club night");
      const share = card.getByRole("button", { name: "Share 2 photo(s)" });
      assert.equal(await share.isDisabled(), true, "not without the consent line");
      await card.getByRole("checkbox").check();
      await share.click();
      await page.waitForFunction(() => document.querySelectorAll(".photo-jobs li .photo-wait").length === 2 && [...document.querySelectorAll(".photo-jobs li span")].every((s) => s.textContent === "Under review"));

      assert.equal(added.length, 2);
      for (const a of added) {
        assert.deepEqual([a.consent, a.caption, a.width, a.height], [true, "Club night", 64, 64]);
        for (const k of ["originalUrl", "displayUrl", "thumbUrl"]) assert.match(a[k], new RegExp(`^https://e2estore\\.public\\.blob\\.vercel-storage\\.com/photos/${miaId}/`));
      }
      assert.equal(handshakes.length, 6, "three files a photo: original, display copy, thumbnail");
      assert.ok(handshakes.every((h) => /^Bearer /.test(h.auth ?? "")), "the handshake carries the session");
      assert.ok(handshakes.every((h) => h.body.payload.pathname.startsWith(`photos/${miaId}/`)));
      assert.deepEqual(stored.map((p) => p.replace(/^.*-(original|display|thumb)\..*$/, "$1")).sort(), ["display", "display", "original", "original", "thumb", "thumb"]);
      assert.deepEqual(problems.filter((p) => !/Failed to load resource/i.test(p)), []);
    } finally {
      await context.close();
    }
  });
});

describe("APP · offline and installing (build plan §4.1)", () => {
  const meFor = async (token) => (await fetch(`${env.base}/api/v1/app/clubs/three-wolves/me`, { headers: { authorization: `Bearer ${token}` } })).json();

  test("APP42 · offline: the app and Me open from this device, Can't make it waits on it and is sent when the connection is back", async () => {
    const { context, token } = await signedIn(PEOPLE.member.email, { serviceWorkers: "allow" });
    const page = await context.newPage();
    const problems = watch(page);
    const next = (await meFor(token)).calendar.find((d) => !d.paused && d.included && !d.booked && !d.absent);
    const absentRow = async () => (await db.query(`SELECT 1 FROM player_absences WHERE session_date = $1 AND email = $2`, [next.date, PEOPLE.member.email])).rowCount;
    const nextCard = page.getByRole("region", { name: "Next up" });
    try {
      await page.goto(`${APP}/me`);
      await page.waitForSelector(ME_READY);
      // The service worker takes over, and Me is saved on the device.
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.reload();
      await page.waitForSelector(ME_READY);
      assert.equal(await page.evaluate(() => !!navigator.serviceWorker.controller), true);
      await page.waitForFunction(() => (localStorage.getItem("lp.cache") ?? "").includes('"me"'));
      // The saved screens never hold the session token (audit H9), and say which build wrote them.
      const saved = await page.evaluate(() => localStorage.getItem("lp.cache"));
      assert.equal(saved.includes(token), false);
      assert.ok(JSON.parse(saved).build);

      await context.setOffline(true);
      await page.reload();
      await page.waitForSelector(ME_READY);
      await page.getByRole("status").filter({ hasText: "You're offline: this is what was saved on this device." }).waitFor();

      await nextCard.getByRole("button", { name: "Can't make it" }).click();
      await nextCard.getByRole("button", { name: "I can come after all" }).waitFor();
      await nextCard.getByRole("status").filter({ hasText: "Saved on this device" }).waitFor();
      assert.equal(await absentRow(), 0, "not sent yet");
      assert.match(await page.evaluate(() => localStorage.getItem("lp.queue")), new RegExp(next.date));

      // Still waiting after a restart without a connection.
      await page.waitForTimeout(1500); // the saved copy is written a moment after a change
      await page.reload();
      await page.waitForSelector(ME_READY);
      await nextCard.getByRole("button", { name: "I can come after all" }).waitFor();

      // Back online: sent, and Me shows the club's own answer.
      await context.setOffline(false);
      await page.waitForFunction(() => localStorage.getItem("lp.queue") === null);
      for (let i = 0; i < 50 && !(await absentRow()); i++) await new Promise((r) => setTimeout(r, 100));
      assert.equal(await absentRow(), 1);
      await nextCard.getByRole("button", { name: "I can come after all" }).waitFor();
      assert.deepEqual(problems.filter((p) => !/Failed to load resource|ERR_INTERNET_DISCONNECTED|net::/i.test(p)), []);
    } finally {
      await context.setOffline(false);
      await db.query(`DELETE FROM player_absences WHERE session_date = $1 AND email = $2`, [next.date, PEOPLE.member.email]);
      await context.close();
    }
  });

  test("APP43 · installing: a manifest with icons, the service worker served fresh, and the Install card (the browser's prompt, or the steps on an iPhone)", async () => {
    const html = await (await fetch(`${APP}/me`)).text();
    assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest"/);
    assert.match(html, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png"/);
    const manifest = await (await fetch(`${APP}/manifest.webmanifest`)).json();
    assert.deepEqual([manifest.name, manifest.display, manifest.start_url], ["Luvallplay", "standalone", "/me"]);
    for (const icon of manifest.icons.filter((i) => i.type === "image/png")) {
      const r = await fetch(`${APP}${icon.src}`);
      assert.equal(r.headers.get("content-type"), "image/png", icon.src);
      const png = Buffer.from(await r.arrayBuffer());
      const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
      assert.equal(`${w}x${h}`, icon.sizes, icon.src);
    }
    for (const purpose of ["any", "maskable", "monochrome"]) assert.ok(manifest.icons.some((i) => i.purpose === purpose && i.sizes === "512x512"), purpose);
    assert.match(html, /<link rel="icon" href="\/favicon\.ico"/);
    assert.equal((await fetch(`${APP}/favicon.ico`)).status, 200);
    const sw = await (await fetch(`${APP}/sw.js`)).text();
    const assets = JSON.parse(sw.match(/const ASSETS = (\[.*?\]);/)[1]);
    assert.ok(assets.some((a) => /\/assets\/Home-.*\.js$/.test(a)) && assets.some((a) => /\/assets\/index-.*\.js$/.test(a)), "the screens are kept on the device");
    assert.equal(assets.some((a) => a.startsWith("/mediapipe/") || a.startsWith("/api/")), false);
    for (const icon of manifest.icons) assert.ok(assets.includes(icon.src), `${icon.src} is kept on the device`);

    const { context } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    try {
      await page.goto(`${APP}/settings`);
      await page.waitForSelector('[data-screen="nav_settings"]');
      assert.equal(await page.locator("[data-install]").count(), 0, "nothing to offer when the browser offers nothing");
      // The browser offers its prompt.
      await page.evaluate(() => {
        const e = new Event("beforeinstallprompt");
        e.prompt = async () => { window.__prompted = true; };
        e.userChoice = Promise.resolve({ outcome: "accepted" });
        window.dispatchEvent(e);
      });
      await page.getByRole("button", { name: "Install" }).click();
      await page.getByText("Installed: open it from your home screen.").waitFor();
      assert.equal(await page.evaluate(() => window.__prompted), true);
    } finally {
      await context.close();
    }
    const iphone = await signedIn(PEOPLE.member.email, { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" });
    const p2 = await iphone.context.newPage();
    try {
      await p2.goto(`${APP}/settings`);
      await p2.getByText("On an iPhone or iPad: tap Share, then Add to Home Screen.").waitFor();
    } finally {
      await iphone.context.close();
    }
  });
});

describe("APP · layout (build plan §4.4)", () => {
  const overflow = sideways;

  test("APP10 · five widths: no sideways scroll, and the right navigation for each window class", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    for (const route of ["/me", "/inbox", "/player", "/arena", "/leaderboard", "/vision", "/vision/track", "/vision/label", "/membership", "/settings"]) {
      await page.goto(`${APP}${route}`);
      await page.waitForSelector(route === "/vision/track" ? '[data-testid="mode-camera"]' : route === "/vision/label" ? '[data-screen="vision-label"]' : route === "/me" ? ME_READY : route === "/inbox" ? ".thread-link" : route === "/arena" ? '[data-screen="nav_arena"][data-state="ready"]' : route === "/leaderboard" ? '[data-screen="nav_leaderboard"][data-state="ready"]' : route === "/player" ? '[data-screen="nav_player"][data-state="ready"]' : route === "/membership" ? '[data-screen="membership"][data-state="ready"]' : route === "/vision" ? '[data-screen="nav_vision"][data-state="ready"]' : route === "/settings" ? '[data-screen="nav_profile"]' : ".shell-nav .tab");
      for (const width of WIDTHS) {
        const height = width < 600 ? 812 : 900;
        await page.setViewportSize({ width, height });
        await page.waitForFunction((kind) => document.querySelector(".shell")?.getAttribute("data-nav") === kind, NAV_AT[width]);
        assert.ok((await overflow(page)) <= 1, `${route} at ${width}px scrolls sideways`);
        // Messages, My profile and the pages under them open as a page of their own: on a phone no tab bar, only Back
        // and the page's name; on a wider window the rail or the sidebar stays, so the page doesn't jump sideways.
        const ownPage = /^\/(inbox|settings|membership)$/.test(route) && NAV_AT[width] === "bar";
        const nav = ownPage ? null : await page.locator(".shell-nav").boundingBox();
        const main = await page.locator(".shell-main").boundingBox();
        if (ownPage) {
          assert.equal(await page.locator(".shell-nav").count(), 0, `${route} at ${width}px has no tab bar`);
          assert.equal(await page.locator(".shell-head .head-title").count(), 1, `${route} at ${width}px has its name in the top bar`);
        }
        else if (NAV_AT[width] === "bar") {
          assert.ok(Math.abs(nav.width - width) <= 1 && Math.abs(nav.y + nav.height - height) <= 1, `${width}: a bar across the bottom`);
        } else if (NAV_AT[width] === "rail") {
          assert.ok(nav.x === 0 && nav.width <= 100 && nav.height > nav.width * 3 && main.x >= nav.width - 1, `${width}: a rail down the side (${JSON.stringify(nav)})`);
        } else {
          assert.ok(nav.x === 0 && nav.width >= 200 && main.x >= nav.width - 1, `${width}: a sidebar (${JSON.stringify(nav)})`);
        }
        // Touch targets: every tab and every control is at least 44px tall (measured once the blocks have slid into place).
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
        // A control drawn slimmer (Home's "Can't make it" in the compact status card) reaches 44px with a ::before laid
        // over it, outward (from inside its border): what counts is the height that takes a tap, checked just inside each end.
        const small = await page.evaluate(() =>
          [...document.querySelectorAll(".tab, .head-icon, .icon-button, .button, .choice, .field input, .thread-link, .back")]
            .map((el) => {
              const r = el.getBoundingClientRect();
              const s = getComputedStyle(el);
              const b = getComputedStyle(el, "::before");
              const out = (inset, border) => Math.max(0, -(parseFloat(inset) || 0) - parseFloat(border));
              const [up, down] = b.content !== "none" && b.position === "absolute" && s.position !== "static" ? [out(b.top, s.borderTopWidth), out(b.bottom, s.borderBottomWidth)] : [0, 0];
              const x = r.left + r.width / 2;
              const takes = (y) => el.contains(document.elementFromPoint(x, y));
              const reach = r.height > 0 && (up || down) && takes(r.top - up + 0.5) && takes(r.bottom + down - 0.5) ? up + down : 0;
              return { what: el.textContent?.trim().slice(0, 30), h: r.height + reach };
            })
            .filter((x) => x.h > 0 && x.h < 43.99),
        );
        assert.deepEqual(small, [], `${route} at ${width}px has small touch targets`);
        // Every tab's label is shown in full ("Leaderboard" is the longest).
        const cut = await page.evaluate(() => [...document.querySelectorAll(".shell-nav .tab span")].filter((el) => el.scrollWidth > el.clientWidth + 0.5).map((el) => el.textContent));
        assert.deepEqual(cut, [], `${route} at ${width}px cuts tab labels off`);
      }
    }
    // Wide screens put settings groups side by side (a container query on the screen, not the window).
    await page.setViewportSize({ width: 1200, height: 900 });
    const cards = await page.locator(".panes > *").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().x)));
    assert.ok(new Set(cards).size >= 2, "two or more columns at 1200px");
    await page.setViewportSize({ width: 375, height: 812 });
    const stacked = await page.locator(".panes > *").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().x)));
    assert.equal(new Set(stacked).size, 1, "one column on a phone");
    await context.close();
  });

  // The owner, on iPhone Duo's inner display upright and sideways: "the nav bar moves with scrolling".
  // TestFlight build 13 (30 Nov 2026) stayed on the splash: with a saved session and start-up calls
  // that fail at the network, every remount refetched the clubs and put them back to "pending", so
  // the splash waited for ever. It now says it couldn't open (lib/startup.ts), with Try again and
  // Sign out, and Try again works once the server answers.
  test("APP-STARTUP · a server that can't be reached never leaves the app on the splash: Try again, and Sign out to sign-in", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    try {
      const unreachable = (route) => route.abort("connectionrefused");
      const apiCalls = new RegExp(`^${api.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/(auth/session|clubs)`);
      await context.route(apiCalls, unreachable);
      const t0 = Date.now();
      await page.goto(`${APP}/home`);
      const error = page.getByTestId("startup-error");
      await error.waitFor({ timeout: 20_000 });
      assert.ok(Date.now() - t0 < 20_000, "the error comes within the start-up limit");
      assert.equal(await page.locator(".splash:not(.startup-error)").count(), 0, "no splash left behind it");
      assert.equal(await error.getAttribute("role"), "alert");
      // Try again while still unreachable: the splash, then the error again (not stuck).
      await error.getByRole("button", { name: "Try again" }).click();
      await error.waitFor({ timeout: 20_000 });
      // The server answers again: Try again opens Home.
      await context.unroute(apiCalls, unreachable);
      await error.getByRole("button", { name: "Try again" }).click();
      await page.waitForSelector(ME_READY, { timeout: 20_000 });
      // Now something is saved: unreachable again, the saved Home opens (offline), not the error.
      await page.waitForTimeout(1500); // the offline copy is saved 800 ms after a change (lib/offline.ts)
      await context.route(apiCalls, unreachable);
      await page.reload();
      await page.waitForSelector(".shell", { timeout: 20_000 });
      await page.waitForTimeout(4000);
      assert.equal(await page.getByTestId("startup-error").count(), 0, "a saved copy stands in");
      assert.ok(await page.locator(".shell").isVisible(), "the app's shell, from the saved copy");
    } finally {
      await context.close();
    }
    // Nothing saved and a session the app can't use: Sign out always leads back to sign-in.
    const fresh = await signedIn(PEOPLE.member.email);
    const page2 = await fresh.context.newPage();
    try {
      await fresh.context.route(new RegExp(`^${api.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/(auth/session|clubs)`), (route) => route.abort("connectionrefused"));
      await page2.goto(`${APP}/home`);
      const error = page2.getByTestId("startup-error");
      await error.waitFor({ timeout: 20_000 });
      await error.getByRole("button", { name: "Sign out" }).click();
      await page2.waitForURL(/\/signin/, { timeout: 10_000 });
      assert.equal(await page2.evaluate(() => localStorage.getItem("lp.token")), null, "the token is gone");
    } finally {
      await fresh.context.close();
    }
  });

  // The whole page scrolled, so the bar and rail were in the page's own scroll: on iOS its rubber band
  // carries sticky things (the top bar, the rail) with it, and with the fold (the rail's height: 100%
  // of the page) the rail scrolled away outright. The shell is now the window's height and only the
  // content scrolls; the bar, rail or sidebar is outside that scroll.
  test("APP-NAV-FIXED · the tab bar, rail or sidebar stays put while only the content scrolls (phone, iPad, iPhone Duo inner and outer, both ways up)", async () => {
    const FOLD_VARS = { "--seg-0-left": "0px", "--seg-0-right": "463px", "--seg-0-width": "463px", "--seg-1-left": "487px", "--seg-1-right": "951px", "--seg-1-width": "464px" };
    const SIZES = [
      { name: "phone", viewport: { width: 390, height: 844 }, nav: "bar" },
      { name: "iPad upright", viewport: { width: 820, height: 1180 }, nav: "rail" },
      { name: "iPad sideways", viewport: { width: 1180, height: 820 }, nav: "rail" },
      { name: "iPad Pro sideways", viewport: { width: 1366, height: 1024 }, nav: "sidebar" },
      // Held sideways, either Duo display has the side bar on the trailing edge (as upright on the outer display).
      { name: "iPhone Duo inner, sideways", viewport: { width: 951, height: 669 }, nav: "side" },
      { name: "iPhone Duo inner, upright", viewport: { width: 669, height: 951 }, nav: "rail" },
      // As the iOS shell's fold plugin reports it (lib/native/fold.ts): data-fold and the segments on <html>.
      { name: "iPhone Duo inner, opened like a book", viewport: { width: 951, height: 669 }, nav: "rail", fold: FOLD_VARS },
      { name: "iPhone Duo outer", viewport: { width: 466, height: 678 }, nav: "side" },
      { name: "iPhone Duo outer, sideways", viewport: { width: 678, height: 466 }, nav: "side" },
      { name: "a larger fold, upright", viewport: { width: 1024, height: 1280 }, nav: "rail" },
      { name: "a larger fold, sideways", viewport: { width: 1280, height: 1024 }, nav: "sidebar" },
    ];
    const shots = process.env.E2E_NAV_SHOTS;
    const problems = [];
    for (const s of SIZES) {
      const { context } = await signedIn(PEOPLE.member.email, { viewport: s.viewport, screen: s.viewport });
      const page = await context.newPage();
      try {
        await page.goto(`${APP}/home`);
        await page.waitForSelector(ME_READY);
        if (s.fold) {
          await page.evaluate((vars) => {
            for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(k, v);
            document.documentElement.setAttribute("data-fold", "vertical");
          }, s.fold);
        }
        assert.equal(await page.locator(".shell").getAttribute("data-nav"), s.nav, s.name);
        // A long page whatever the club has on Home today.
        await page.evaluate(() => {
          const filler = document.createElement("div");
          filler.style.height = "3000px";
          filler.setAttribute("aria-hidden", "true");
          document.querySelector(".screen").append(filler);
        });
        const side = s.nav === "side";
        const measure = () =>
          page.evaluate((side) => {
            const box = (sel) => {
              const b = document.querySelector(sel)?.getBoundingClientRect();
              return b ? [b.x, b.y, b.width, b.height].map((n) => Math.round(n * 10) / 10).join(",") : null;
            };
            return {
              nav: box(".shell-nav"),
              tab: box(".shell-nav .tab"),
              // On the outer display the head scrolls with the page by design; its bell and picture float.
              // On a screen too short for both capsules (under 600px tall) they sit in the head's row and scroll with it.
              fixed: side ? (innerHeight > 600 ? box(".top-actions") : null) : box(".shell-head"),
              content: document.querySelector(".screen").getBoundingClientRect().y,
            };
          }, side);
        const where = (step) => `${s.name} (${s.viewport.width}×${s.viewport.height}, ${s.nav}): ${step}`;
        const start = await measure();
        if (shots) await page.screenshot({ path: path.join(shots, `${s.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${s.viewport.width}x${s.viewport.height}-top.png`) });
        const same = (now, step) => {
          for (const k of ["nav", "tab", "fixed"]) if (now[k] !== start[k]) problems.push(where(`${step}: ${k} moved from ${start[k]} to ${now[k]}`));
        };
        // 1. A wheel (a finger's scroll) over the content.
        const main = await page.locator(".shell-main").boundingBox();
        await page.mouse.move(main.x + main.width / 2, Math.min(main.y + main.height, s.viewport.height) / 2 + 40);
        await page.mouse.wheel(0, 900);
        await page.waitForTimeout(400);
        const wheeled = await measure();
        if (start.content - wheeled.content < 100) problems.push(where(`the wheel didn't scroll the content (${start.content} → ${wheeled.content})`));
        same(wheeled, "after the wheel");
        // 2. To the very end, however the page scrolls (the window, or an element of the shell).
        await page.evaluate(() => {
          window.scrollTo(0, 1e6);
          for (let el = document.querySelector(".screen"); el; el = el.parentElement) el.scrollTop = 1e6;
        });
        await page.waitForTimeout(200);
        const end = await measure();
        if (wheeled.content - end.content < 100) problems.push(where(`scrolling to the end didn't move the content (${wheeled.content} → ${end.content})`));
        same(end, "at the end");
        if (shots) await page.screenshot({ path: path.join(shots, `${s.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${s.viewport.width}x${s.viewport.height}-end.png`) });
        // 3. Past the end and back past the top (what an overscroll can do in a browser).
        await page.mouse.wheel(0, 4000);
        await page.waitForTimeout(200);
        same(await measure(), "past the end");
        await page.mouse.wheel(0, -20000);
        await page.waitForTimeout(400);
        const back = await measure();
        same(back, "back at the top");
        if (Math.abs(back.content - start.content) > 1) problems.push(where(`back at the top, the content is at ${back.content}, not ${start.content}`));
        // 4. iOS's rubber band, which a desktop browser can't show: it moves everything in the page's own
        // scroll (and the content of a scrolling element). So the page itself mustn't scroll, the content
        // must scroll in an element, and the bar must be outside that element, or fixed in one that
        // doesn't bounce.
        const shape = await page.evaluate(() => {
          const nav = document.querySelector(".shell-nav");
          let scroller = null;
          for (let el = document.querySelector(".screen").parentElement; el && el !== document.body; el = el.parentElement) {
            if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1) {
              scroller = el;
              break;
            }
          }
          const doc = document.scrollingElement;
          return {
            pageScrolls: doc.scrollHeight - doc.clientHeight,
            scroller: scroller ? `${scroller.tagName.toLowerCase()}.${[...scroller.classList].join(".")}` : null,
            navInside: !!scroller?.contains(nav),
            navFixed: getComputedStyle(nav).position === "fixed",
            bounces: scroller ? getComputedStyle(scroller).overscrollBehaviorY !== "none" : null,
            rootBounces: getComputedStyle(document.documentElement).overscrollBehaviorY !== "none",
          };
        });
        if (shape.pageScrolls > 1) problems.push(where(`the page itself scrolls (by ${shape.pageScrolls}px), so iOS's rubber band moves the bar`));
        if (!shape.scroller) problems.push(where("no element of the shell scrolls the content"));
        else if (shape.navInside && !(shape.navFixed && !shape.bounces)) problems.push(where(`the bar is inside the scroller (${shape.scroller}) and moves with its bounce`));
        if (shape.rootBounces) problems.push(where("the page itself can still bounce (overscroll-behavior on <html>)"));
      } finally {
        await context.close();
      }
    }
    assert.deepEqual(problems, []);
  });

  test("APP10 · sign-in and an invite link at five widths: no sideways scroll", async () => {
    const context = await browser.newContext({ viewport: PHONE, serviceWorkers: "block" });
    const page = await context.newPage();
    for (const route of ["/signin", "/c/three-wolves"]) {
      await page.goto(`${APP}${route}`);
      await page.getByLabel("Email").waitFor();
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 812 });
        assert.ok((await overflow(page)) <= 1, `${route} at ${width}px scrolls sideways`);
      }
    }
    await context.close();
  });

  test("APP11 · text at 200%: still no sideways scroll on a phone, and nothing is cut off", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    for (const route of ["/me", "/inbox", "/player", "/arena", "/leaderboard", "/vision", "/vision/track", "/vision/label", "/membership", "/settings"]) {
      await page.goto(`${APP}${route}`);
      await page.waitForSelector(route === "/vision/track" ? '[data-testid="mode-camera"]' : route === "/vision/label" ? '[data-screen="vision-label"]' : route === "/me" ? ME_READY : route === "/inbox" ? ".thread-link" : route === "/arena" ? '[data-screen="nav_arena"][data-state="ready"]' : route === "/leaderboard" ? '[data-screen="nav_leaderboard"][data-state="ready"]' : route === "/player" ? '[data-screen="nav_player"][data-state="ready"]' : route === "/membership" ? '[data-screen="membership"][data-state="ready"]' : route === "/vision" ? '[data-screen="nav_vision"][data-state="ready"]' : route === "/settings" ? '[data-screen="nav_profile"]' : ".shell-nav .tab");
      const before = await page.locator("h1").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      const afterSize = await page.locator("h1").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      assert.ok(Math.abs(afterSize - before * 2) < 0.5, "type follows the text size setting");
      for (const width of [320, 375]) {
        await page.setViewportSize({ width, height: 812 });
        const wide = await page.evaluate(() =>
          [...document.querySelectorAll("body *")]
            // The bottom bar is fixed: it can't make the page scroll, so it isn't listed.
            .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1 && !el.closest(".visually-hidden, .shell-nav"))
            .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join(".")} (${Math.round(el.getBoundingClientRect().right)}px)`)
            .slice(0, 8),
        );
        assert.ok((await overflow(page)) <= 1, `${route} at ${width}px and 200% scrolls sideways: ${wide.join(", ")}`);
      }
      await page.setViewportSize(PHONE);
    }
    await context.close();
  });

  test("APP12 · reduced motion: nothing animates", async () => {
    const context = await browser.newContext({ viewport: PHONE, serviceWorkers: "block", reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto(`${APP}/signin`);
    await page.getByLabel("Email").waitFor();
    const moving = await page.evaluate(() => [...document.querySelectorAll("*")].filter((el) => getComputedStyle(el).animationName !== "none").length);
    assert.equal(moving, 0);
    await context.close();
    // The stage's screens too: no entrances, no podium rising, no confetti drawn, nothing counting up.
    const { context: signedInCtx } = await signedIn(PEOPLE.member.email, { reducedMotion: "reduce" });
    const stage = await signedInCtx.newPage();
    for (const [route, ready] of [["/arena", '[data-screen="nav_arena"][data-state="ready"]'], ["/leaderboard", '[data-screen="nav_leaderboard"][data-state="ready"]'], ["/vision", '[data-screen="nav_vision"][data-state="ready"]']]) {
      await stage.goto(`${APP}${route}`);
      await stage.waitForSelector(ready);
      const still = await stage.evaluate(() => ({
        moving: [...document.querySelectorAll("*")].filter((el) => getComputedStyle(el).animationName !== "none").map((el) => el.className).slice(0, 3),
        confetti: document.querySelectorAll(".confetti").length,
      }));
      assert.deepEqual(still, { moving: [], confetti: 0 }, route);
    }
    await signedInCtx.close();
  });
});

describe("APP · accessibility and the page's rules", () => {
  test("APP13 · axe: no violations on sign-in, an invite link, Me and Settings, light and dark", async () => {
    const problems = [];
    for (const colorScheme of ["light", "dark"]) {
      // axe is injected by the test, which the page's own CSP would (rightly) refuse.
      const { context } = await signedIn(PEOPLE.admin.email, { colorScheme, bypassCSP: true });
      const anon = await browser.newContext({ viewport: PHONE, serviceWorkers: "block", colorScheme, bypassCSP: true });
      for (const [ctx, route, ready] of [[anon, "/signin", "form"], [anon, "/c/three-wolves", "form"], [context, "/me", ME_READY], [context, "/inbox", ".inbox-list .button"], [context, "/inbox/new", "form textarea"], [context, "/settings", "text=Signed in as"], [context, "/welcome", "#welcome-title"], [context, "/vision", '[data-screen="nav_vision"][data-state="ready"]'], [context, "/vision/label", '[data-testid="label-file"]'], [context, "/membership", '[data-screen="membership"][data-state="ready"]'], [context, "/calendar", '[data-screen="calendar"][data-state="ready"]'], [context, "/arena", '[data-screen="nav_arena"][data-state="ready"]'], [context, "/leaderboard", '[data-screen="nav_leaderboard"][data-state="ready"]']]) {
        const page = await ctx.newPage();
        await page.goto(`${APP}${route}`);
        await page.waitForSelector(ready);
        // The stage's entrances (cards rising in, the podium) settle before axe reads the colours.
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
        await page.addScriptTag({ content: axeSource });
        const result = await page.evaluate(() => window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] }));
        for (const v of result.violations) problems.push(`${route} (${colorScheme}): ${v.id} [${v.impact}] ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`);
        await page.close();
      }
      await context.close();
      await anon.close();
    }
    assert.deepEqual(problems, []);
  });

  test("APP13b · axe with several clubs: Home, its filter narrowed, the inbox, a new message's club, a club's space with its picker open; light and dark", async () => {
    const problems = [];
    for (const colorScheme of ["light", "dark"]) {
      const { context } = await signedIn(PEOPLE.member.email, { colorScheme, bypassCSP: true });
      await withSecondClub(context);
      for (const [route, ready, act] of [
        ["/me", `${ME_READY}[data-home="clubs"]`, null],
        ["/me", `${ME_READY}[data-home="clubs"]`, (p) => p.getByRole("group", { name: "Show" }).getByRole("button", { name: "Harbour Smash" }).click()],
        ["/inbox", ".inbox-list .thread", null],
        ["/inbox/new", ".pick-club", null],
        ["/vision", '[data-screen="nav_vision"][data-state="ready"]', (p) => p.getByRole("button", { name: /Switch club/ }).click()],
      ]) {
        const page = await context.newPage();
        await page.goto(`${APP}${route}`);
        await page.waitForSelector(ready);
        if (act) await act(page);
        // Measure the settled page: a colour mid-transition (a chip turning to its pressed colour) isn't what anyone reads.
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
        await page.addScriptTag({ content: axeSource });
        const result = await page.evaluate(() => window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] }));
        for (const v of result.violations) problems.push(`${route}${act ? "+" : ""} (${colorScheme}): ${v.id} [${v.impact}] ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`);
        await page.close();
      }
      await context.close();
    }
    assert.deepEqual(problems, []);
  });

  test("APP49 · Get the app: on a phone's browser every fifth open, in Luvallplay's look, the phone's own store; Not now closes it; never on a computer", async () => {
    const opensAt = (n) => (ctx) => ctx.addInitScript((v) => { if (!sessionStorage.getItem("e2e-opens")) { localStorage.setItem("lp.opens", v); sessionStorage.setItem("e2e-opens", "1"); } }, String(n));
    const sheet = (page) => page.getByRole("dialog", { name: "Luvallplay is better in the app" });

    // An iPhone, its fifth open: the App Store, in Luvallplay's green whatever the club's look.
    const iphone = await signedIn(PEOPLE.member.email, { ...devices["iPhone 13"], bypassCSP: true });
    await opensAt(4)(iphone.context);
    const page = await iphone.context.newPage();
    const problems = watch(page);
    await page.goto(`${APP}/home`);
    await page.waitForSelector(ME_READY);
    await sheet(page).waitFor();
    assert.equal((await look(page)).primary, NAVY, "the page stays the club's");
    assert.equal(await sheet(page).evaluate((d) => getComputedStyle(d).getPropertyValue("--primary").trim().toLowerCase()), COURT_GREEN);
    const get = sheet(page).getByRole("link", { name: "Get it on the App Store" });
    assert.equal(await get.getAttribute("href"), STORE.ios);
    await page.addScriptTag({ content: axeSource });
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
    const axe = await page.evaluate(() => window.axe.run(document.querySelector("dialog.get-app"), { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }));
    assert.deepEqual(axe.violations.map((v) => v.id), []);
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/app-get-the-app.png` });
    await sheet(page).getByRole("button", { name: "Not now" }).click();
    await sheet(page).waitFor({ state: "detached" });
    // The sixth open: nothing.
    await page.reload();
    await page.waitForSelector(ME_READY);
    await page.waitForTimeout(1800);
    assert.equal(await sheet(page).count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem("lp.opens")), "6");
    assert.deepEqual(problems, []);
    await iphone.context.close();

    // An Android phone: Google Play.
    const pixel = await signedIn(PEOPLE.member.email, { ...devices["Pixel 7"] });
    await opensAt(9)(pixel.context);
    const p2 = await pixel.context.newPage();
    await p2.goto(`${APP}/home`);
    await sheet(p2).getByRole("link", { name: "Get it on Google Play" }).waitFor();
    assert.equal(await sheet(p2).getByRole("link", { name: "Get it on Google Play" }).getAttribute("href"), STORE.android);
    await pixel.context.close();

    // A computer, its fifth open: never.
    const desk = await signedIn(PEOPLE.member.email, { viewport: { width: 1280, height: 900 } });
    await opensAt(4)(desk.context);
    const p3 = await desk.context.newPage();
    await p3.goto(`${APP}/home`);
    await p3.waitForSelector(ME_READY);
    await p3.waitForTimeout(1800);
    assert.equal(await sheet(p3).count(), 0);
    await desk.context.close();
  });

  test("APP50 · in no club yet: Home says so and points to the club finder, no club tabs, a club's space goes Home; My profile still opens; Skip to content first", async () => {
    const { context } = await signedIn(PEOPLE.member.email, { bypassCSP: true });
    await context.route(`${api}/clubs`, (route) => (route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ clubs: [] }) })));
    const page = await context.newPage();
    const problems = watch(page);
    await page.goto(`${APP}/home`);
    await page.waitForSelector('[data-screen="nav_home"][data-state="empty"]');
    await page.getByRole("heading", { name: "You're not in a club yet" }).waitFor();
    assert.equal(await page.getByRole("link", { name: /Find a club near you/ }).getAttribute("href"), "https://luvallplay.com/en/find-a-club");
    assert.equal(await page.locator(".shell-nav").count(), 0, "no club tabs");
    assert.equal(await page.locator(".skeleton").count(), 0, "no endless loading");
    await page.goto(`${APP}/player`);
    await page.waitForURL(`${APP}/home`);
    // (A fresh load: Home's code, and its calendar card's, come again before it is drawn.)
    await page.waitForSelector('[data-screen="nav_home"][data-state="empty"]');
    // The keyboard's first stop: Skip to content, which lands on the screen.
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Skip to content");
    await page.addScriptTag({ content: axeSource });
    const axe = await page.evaluate(() => window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] }));
    assert.deepEqual(axe.violations.map((v) => v.id), []);
    await page.locator(".top-actions .head-avatar").click();
    await page.waitForSelector("text=Signed in as mia.member@e2e.test");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("APP51 · a payment that didn't go through shows on Home, with the way to fix it; a healthy membership shows nothing there", async () => {
    const { context } = await signedIn(PEOPLE.member.email, { bypassCSP: true });
    let page = await context.newPage();
    await page.goto(`${APP}/home`);
    await page.waitForSelector(ME_READY);
    assert.equal(await page.locator(".alert").count(), 0, "an active membership that renews: nothing to do");
    await context.close();
    // A payment that didn't go through, from a fresh start (a reload would open Me from the copy just saved on the device).
    const failed = await signedIn(PEOPLE.member.email, { bypassCSP: true });
    await failed.context.route(`${api}/clubs/three-wolves/me`, async (route) => {
      if (route.request().method() === "OPTIONS") return route.fallback();
      const response = await route.fetch();
      const json = await response.json();
      return route.fulfill({ response, json: { ...json, membership: { ...json.membership, status: "past_due" } } });
    });
    page = await failed.context.newPage();
    await page.goto(`${APP}/home`);
    await page.waitForSelector(ME_READY);
    const alert = page.getByRole("alert").filter({ hasText: "Your last payment didn't go through" });
    await alert.waitFor();
    assert.equal(await alert.getByRole("link", { name: "Fix payment" }).getAttribute("href"), "/membership");
    await page.addScriptTag({ content: axeSource });
    const axe = await page.evaluate(() => window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }));
    assert.deepEqual(axe.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), []);
    await failed.context.close();
  });

  test("APP14 · the built page carries a strict Content-Security-Policy that names only the API host, Stripe's, reCAPTCHA's, the tracker's models, the photo store and the club map's tiles", async () => {
    const html = await (await fetch(`${APP}/signin`)).text();
    const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1] ?? "";
    assert.match(csp, /default-src 'self'/);
    // Stripe's published hosts, for the card form (loaded only on a payment step);
    // WebAssembly (the tracker's runtime) may compile, but no script may eval.
    // Google's reCAPTCHA (its script, frame and answers), which Google requires before it texts a sign-in code.
    assert.match(csp, /script-src 'self' 'wasm-unsafe-eval' https:\/\/js\.stripe\.com https:\/\/www\.google\.com\/recaptcha\/ https:\/\/www\.gstatic\.com\/recaptcha\/(;|$)/);
    // Frames: also the API hosts, whose /app-check/recaptcha page solves the iPhone app's text-message check (lib/recaptcha.ts).
    assert.match(csp, new RegExp(`frame-src https://js\\.stripe\\.com https://hooks\\.stripe\\.com https://www\\.google\\.com/recaptcha/ https://recaptcha\\.google\\.com/recaptcha/ ${env.base.replace(/[.:/]/g, "\\$&")} https://api\\.luvallplay\\.com(;|$)`));
    assert.match(csp, /style-src 'self'(;|$)/);
    // Videos chosen on the device only (the tracker and the labelling tool).
    assert.match(csp, /media-src 'self' blob:(;|$)/);
    assert.match(csp, new RegExp(`connect-src 'self' ${env.base.replace(/[.:/]/g, "\\$&")} https://api\\.luvallplay\\.com https://api\\.stripe\\.com https://www\\.google\\.com/recaptcha/ https://storage\\.googleapis\\.com https://vercel\\.com/api/blob/ https://\\*\\.public\\.blob\\.vercel-storage\\.com https://tiles\\.openfreemap\\.org(;|$)`));
    assert.match(csp, /worker-src 'self' blob:(;|$)/);
    // Fonts: the app's own, and a club's from its website (the API host).
    assert.match(csp, new RegExp(`font-src 'self' https: ${env.base.replace(/[.:/]/g, "\\$&")} https://api\\.luvallplay\\.com(;|$)`));
    // The one wildcard is the photo store's own host (its name carries the store's id).
    assert.doesNotMatch(csp.replace("https://*.public.blob.vercel-storage.com", ""), /unsafe-inline|'unsafe-eval'|\*/);
    // Images from any https host (club logos, photos in Blob storage); nothing else is widened.
    assert.match(csp, /img-src 'self' data: blob: https: /);
    assert.doesNotMatch(csp.match(/connect-src[^;]*/)[0], /https:(\s|$)/);
    assert.doesNotMatch(html, /<script(?![^>]+src=)[^>]*>/);
    // And it bites: a request to any other host is refused by the page itself.
    const context = await browser.newContext({ viewport: PHONE, serviceWorkers: "block" });
    const page = await context.newPage();
    await page.goto(`${APP}/signin`);
    const refused = await page.evaluate(() => fetch("https://example.com/").then(() => false, () => true));
    assert.equal(refused, true);
    await context.close();
  });

  test("APP15 · screens are separate chunks: My profile's code arrives only when My profile is opened", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const scripts = [];
    page.on("response", (r) => {
      if (r.url().endsWith(".js")) scripts.push(path.basename(new URL(r.url()).pathname));
    });
    await page.goto(`${APP}/me`);
    await page.waitForSelector(ME_READY);
    assert.ok(scripts.some((s) => s.startsWith("Home-")), `Home's chunk loaded (${scripts.join(", ")})`);
    assert.ok(!scripts.some((s) => s.startsWith("Profile-")), "My profile isn't loaded on Home");
    await page.getByRole("link", { name: "My profile" }).click();
    await page.waitForSelector("text=Signed in as");
    assert.ok(scripts.some((s) => s.startsWith("Profile-")));
    await context.close();
  });
});

// iPhone Duo (Apple's foldable): Apple's guidelines ask for one layout that
// resizes, the same controls in every pose, bars at the side on the short
// outer display, and nothing on the fold. Safari 27.1 offers the fold to web
// pages only behind feature flags (Device Posture and Viewport Segments), so
// the fold is emulated here in Chromium (DevTools' display features); the
// sizes are the displays' in points (outer about 466 × 678, inner 951 × 669
// opened like a book). The outer display has the side bar on its trailing
// edge, icons only, as Apple's apps do there; Split View keeps the bottom bar;
// the inner display held upright has the rail, as any window 600px+, and held sideways (like the outer
// one sideways) the same side bar as the outer display. A last check on a real device is still worth doing.
describe("APP · iPhone Duo", () => {
  const FOLD = 24;
  const POSES = [
    // The outer display: the side bar (icons only, trailing edge). Split View, a compact window narrower than its screen: the bottom bar.
    { name: "outer display", viewport: { width: 466, height: 678 }, nav: "side" },
    // Held sideways, either display keeps the tabs on the trailing edge (flush with the system's status), as upright; a book keeps its own layout.
    { name: "outer display, sideways", viewport: { width: 678, height: 466 }, nav: "side" },
    { name: "inner display", viewport: { width: 951, height: 669 }, nav: "side" },
    { name: "inner display, upright", viewport: { width: 669, height: 951 }, nav: "rail" },
    { name: "Split View, half the inner display", viewport: { width: 382, height: 669 }, screen: { width: 951, height: 669 }, nav: "bar" },
    { name: "folded like a book", viewport: { width: 951, height: 669 }, nav: "rail", fold: { orientation: "vertical", offset: 463, maskLength: FOLD } },
    { name: "set down like a laptop", viewport: { width: 669, height: 951 }, nav: "rail", fold: { orientation: "horizontal", offset: 463, maskLength: FOLD } },
  ];
  const ROUTES = [
    ["/arena", '[data-screen="nav_arena"][data-state="ready"]'],
    ["/leaderboard", '[data-screen="nav_leaderboard"][data-state="ready"]'],
    ["/vision", '[data-screen="nav_vision"][data-state="ready"]'],
    ["/vision/track?demo=1", '[data-screen="vision_track"] canvas'],
  ];

  /** Emulates the pose's fold (or none). Playwright's own screenshots would drop it, so this journey takes none. */
  async function pose(context, page, p) {
    if (!p.fold) return;
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setDeviceMetricsOverride", { ...p.viewport, deviceScaleFactor: 1, mobile: true, displayFeature: p.fold });
    await cdp.send("Emulation.setDisplayFeaturesOverride", { features: [p.fold] });
    await cdp.send("Emulation.setDevicePostureOverride", { posture: { type: "folded" } }).catch(() => {});
  }

  test("APP-DUO-SIDE · the outer display, as Apple's apps and Instagram: the logo heading the page, the tabs in a capsule at the bottom right with the messages and picture in one just above it (the whole top of the edge left to the system's status, which grows); a held tab shows its name", async () => {
    // Two outer displays: no insets reported (as a browser), and iPhone Duo's own as iOS reports it
    // (458 × 667pt, the status in an 83pt column on the right, the home indicator below):
    // the capsules sit in that column, centred under the status, as Apple's apps and Instagram.
    const DEVICES = [
      { name: "no insets", size: { width: 466, height: 678 }, insets: null },
      { name: "iPhone Duo", size: { width: 458, height: 667 }, insets: { top: 0, right: 83, bottom: 21, left: 0 } },
    ];
    let OUTER = DEVICES[0].size;
    let INSETS = null;
    const withInsets = async (context, page) => {
      if (!INSETS) return;
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: INSETS });
    };
    const shots = process.env.E2E_SHOTS;
    const box = (page, sel) => page.locator(sel).first().boundingBox();
    const check = async (page, where) => {
      const problems = [];
      assert.equal(await page.locator(".shell").getAttribute("data-nav"), "side", where);
      // No top bar: the head is the page's own, with the club's logo at the top left.
      const head = await page.evaluate(() => getComputedStyle(document.querySelector(".shell-head")).backgroundColor);
      if (!/rgba\(0, 0, 0, 0\)|transparent/.test(head)) problems.push(`${where}: the head has a bar (${head})`);
      const logo = await box(page, ".shell-head .club-logo, .shell-head .mark, .shell-head svg");
      if (!logo || logo.x > 40 || logo.y > 80) problems.push(`${where}: no logo at the top left (${JSON.stringify(logo)})`);
      // The two capsules on the trailing edge: actions below the status corner, tabs at the bottom, apart.
      const actions = await box(page, ".top-actions");
      const tabs = await box(page, ".shell-nav");
      if (OUTER.width - (actions.x + actions.width) > 24 || OUTER.width - (tabs.x + tabs.width) > 24) problems.push(`${where}: a capsule isn't on the right edge`);
      // The system's status capsule grows (a live activity: about 210pt tall) and the page isn't told: nothing of the app sits where it grows.
      if (actions.y < 240) problems.push(`${where}: the messages and picture are where the status grows (top ${actions.y})`);
      if (OUTER.height - (tabs.y + tabs.height) > 32) problems.push(`${where}: the tabs aren't at the bottom (${JSON.stringify(tabs)})`);
      if (actions.y + actions.height > tabs.y - 8) problems.push(`${where}: the capsules touch`);
      if (tabs.width > 72 || actions.width > 72) problems.push(`${where}: a capsule is too wide`);
      if (INSETS) {
        // In the status column, centred under the status; the page stops at the column's edge.
        const centre = OUTER.width - INSETS.right / 2;
        for (const [what, b] of [["the bell and picture", actions], ["the tabs", tabs]]) {
          if (Math.abs(b.x + b.width / 2 - centre) > 3) problems.push(`${where}: ${what} not centred in the status column (${b.x + b.width / 2} vs ${centre})`);
        }
        const main = await box(page, ".shell-main");
        const pad = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".shell-main")).paddingRight));
        if (Math.abs(main.x + main.width - pad - (OUTER.width - INSETS.right)) > 1) problems.push(`${where}: the page doesn't stop at the status column (${main.x + main.width - pad})`);
      }
      // Nothing of the page under the capsules' column; no sideways scroll.
      const left = Math.min(actions.x, tabs.x);
      // (What a sideways strip scrolls out of sight, the Play calendar's next weeks, is clipped by the strip: not there.)
      const under = await page.evaluate((l) => [...document.querySelectorAll(".shell-main .card, .shell-main button, .shell-main a, .shell-main h1")].filter((el) => { const r = el.getBoundingClientRect(); const strip = el.parentElement?.closest(".cal-strip, .strip"); const hidden = strip && r.left >= strip.getBoundingClientRect().right - 1; return !hidden && r.width > 0 && r.height > 0 && r.right > l - 2; }).map((el) => el.textContent.trim().slice(0, 20)), left);
      if (under.length) problems.push(`${where}: under the capsules: ${under.slice(0, 3).join(" | ")}`);
      if ((await sideways(page)) > 1) problems.push(`${where}: scrolls sideways`);
      // Over the floodlit stage the capsule wears the stage's own (the club's dark) colours.
      const colours = await page.evaluate(() => {
        const stage = document.querySelector(".stage");
        const nav = document.querySelector(".shell-nav");
        return stage ? { stage: getComputedStyle(stage).getPropertyValue("--primary").trim(), nav: getComputedStyle(nav).getPropertyValue("--primary").trim() } : null;
      });
      if (colours && colours.stage !== colours.nav) problems.push(`${where}: the tabs' colour ${colours.nav} isn't the stage's ${colours.stage}`);
      return problems;
    };
    const problems = [];
    for (const device of DEVICES) {
    OUTER = device.size;
    INSETS = device.insets;
    for (const scheme of ["light", "dark"]) {
      const { context } = await signedIn(PEOPLE.member.email, { viewport: OUTER, screen: OUTER, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme: scheme });
      const page = await context.newPage();
      await withInsets(context, page);
      const errors = watch(page);
      try {
        for (const [route, ready] of [["/home", ME_READY], ["/arena", '[data-screen="nav_arena"][data-state="ready"]'], ["/leaderboard", '[data-screen="nav_leaderboard"][data-state="ready"]'], ["/vision", '[data-screen="nav_vision"][data-state="ready"]'], ["/profile", PROFILE_READY], ["/inbox", ".thread-link, .inbox-empty, [data-screen='inbox']"]]) {
          await page.goto(`${APP}${route}`);
          await page.waitForSelector(ready);
          await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
          if (/^\/(profile|inbox)$/.test(route)) {
            // A page the top buttons opened: the capsules step aside, leaving the page's own Back.
            const where = `${route} (${device.name}, ${scheme})`;
            if ((await page.locator(".top-actions").count()) + (await page.locator(".shell-nav").count()) > 0) problems.push(`${where}: the capsules should step aside`);
            if ((await page.locator(".shell-head .head-back").count()) !== 1) problems.push(`${where}: no Back`);
          } else problems.push(...(await check(page, `${route} (${device.name}, ${scheme})`)));
          if (shots) await page.screenshot({ path: path.join(shots, `duo-outer-${device.insets ? "device" : "plain"}-${scheme}${route.replace(/\//g, "-")}.png`) });
        }
        if (scheme === "light") {
          // Every tab a 44pt target, icons only, its name still there for screen readers; the current one filled.
          await page.goto(`${APP}/home`);
          await page.waitForSelector(ME_READY);
          const tabs = page.locator(".shell-nav .tab");
          for (let i = 0; i < (await tabs.count()); i++) {
            const b = await tabs.nth(i).boundingBox();
            if (b.width < 44 || b.height < 44) problems.push(`tab ${i}: ${b.width} × ${b.height}`);
            if ((await tabs.nth(i).locator(".tab-label").boundingBox()).width > 1) problems.push(`tab ${i}: shows its label`);
            if (!(await tabs.nth(i).locator(".tab-label").textContent()).trim()) problems.push(`tab ${i}: no name for screen readers`);
          }
          const current = await page.locator('.shell-nav .tab[aria-current="page"]').evaluate((el) => getComputedStyle(el).backgroundColor);
          if (/rgba\(0, 0, 0, 0\)/.test(current)) problems.push("the current tab isn't filled");
          // Hold Leaderboard: its name beside it, to the left; lifting hides it; a tap opens it.
          const lb = page.locator(".shell-nav .tab", { hasText: "Leaderboard" });
          await lb.dispatchEvent("pointerdown", { pointerType: "touch", isPrimary: true });
          await page.waitForTimeout(700);
          const peek = lb.locator(".tab-peek");
          if (!(await peek.isVisible())) problems.push("a held tab shows no name");
          else {
            const pb = await peek.boundingBox();
            const nb = await box(page, ".shell-nav");
            if (pb.x + pb.width > nb.x || pb.x < 0) problems.push(`the name isn't beside the capsule: ${JSON.stringify(pb)}`);
            if (shots) await page.screenshot({ path: path.join(shots, `duo-outer-${device.insets ? "device" : "plain"}-light-held.png`) });
          }
          await lb.dispatchEvent("pointerup", { pointerType: "touch", isPrimary: true });
          if (await peek.isVisible()) problems.push("the name stays after lifting");
          await lb.tap();
          await page.waitForURL(`${APP}/leaderboard`);
          // Large text: the capsules keep their size and place; the page still fits.
          await page.goto(`${APP}/home`);
          await page.waitForSelector(ME_READY);
          await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
          problems.push(...(await check(page, "/home at 200% text")));
        }
        problems.push(...errors.map((e) => `${device.name}, ${scheme}: ${e}`));
      } finally {
        await context.close();
      }
    }
    }
    OUTER = DEVICES[0].size;
    INSETS = null;
    // A near-square screen too short for both capsules: the bell and the picture stay in the head's row, the tabs at the bottom right.
    const SQUARE = { width: 466, height: 560 };
    const sq = await signedIn(PEOPLE.member.email, { viewport: SQUARE, screen: SQUARE, hasTouch: true, isMobile: true });
    const sp = await sq.context.newPage();
    try {
      await sp.goto(`${APP}/home`);
      await sp.waitForSelector(ME_READY);
      assert.equal(await sp.locator(".shell").getAttribute("data-nav"), "side");
      const actions = await box(sp, ".top-actions");
      const tabs = await box(sp, ".shell-nav");
      if (actions.y > 80) problems.push(`near-square: the bell and picture should be in the head (${actions.y})`);
      if (actions.y + actions.height > tabs.y) problems.push("near-square: overlap");
    } finally {
      await sq.context.close();
    }
    assert.deepEqual(problems, []);
  });

  test("APP-DUO · each pose: no sideways scroll, the tabs where Apple puts bars, 44px targets, nothing on the fold, a dialog on one half, and axe", async () => {
    const problems = [];
    for (const p of POSES) {
      const { context } = await signedIn(PEOPLE.member.email, { viewport: p.viewport, screen: p.screen ?? p.viewport, bypassCSP: true });
      const page = await context.newPage();
      await pose(context, page, p);
      for (const [route, ready] of ROUTES) {
        await page.goto(`${APP}${route}`);
        await page.waitForSelector(ready);
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
        const where = `${route} (${p.name})`;
        const seen = await page.evaluate(() => ({
          book: matchMedia("(horizontal-viewport-segments: 2)").matches,
          laptop: matchMedia("(vertical-viewport-segments: 2)").matches,
          nav: document.querySelector(".shell")?.getAttribute("data-nav"),
        }));
        seen.sideways = await sideways(page);
        if (p.fold) assert.ok(p.fold.orientation === "vertical" ? seen.book : seen.laptop, `${where}: the emulated fold is seen`);
        if (seen.sideways > 1) problems.push(`${where}: scrolls sideways by ${seen.sideways}px`);
        if (!route.startsWith("/vision/track") && seen.nav !== p.nav) problems.push(`${where}: tabs as a ${seen.nav}, not a ${p.nav}`);
        const small = await page.evaluate(() =>
          [...document.querySelectorAll(".tab, .head-icon, .icon-button, .button, .choice, .field input, .slab")]
            .map((el) => ({ what: el.textContent?.trim().slice(0, 30), h: el.getBoundingClientRect().height }))
            .filter((x) => x.h > 0 && x.h < 44),
        );
        if (small.length) problems.push(`${where}: small targets ${JSON.stringify(small.slice(0, 3))}`);
        if (p.fold?.orientation === "vertical") {
          // Opened like a book: no control and no card sits across the fold.
          const across = await page.evaluate(({ from, to }) =>
            [...document.querySelectorAll(".shell-main a, .shell-main button, .shell-main input, .shell-main .card, .shell-main .board-row")]
              .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.left < to && r.right > from; })
              .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join(".")} "${el.textContent?.trim().slice(0, 24)}"`)
              .slice(0, 5), { from: p.fold.offset, to: p.fold.offset + FOLD });
          if (across.length) problems.push(`${where}: across the fold: ${across.join(", ")}`);
        }
        if (p.fold?.orientation === "horizontal" && route.startsWith("/vision/track")) {
          // Set down like a laptop: the picture stays on the upper half.
          const pic = await page.locator('[data-screen="vision_track"] canvas').first().boundingBox();
          if (pic && pic.y + pic.height > p.fold.offset + 1) problems.push(`${where}: the picture reaches below the fold (${Math.round(pic.y + pic.height)}px)`);
        }
        if (!route.startsWith("/vision/track")) {
          await page.addScriptTag({ content: axeSource });
          const result = await page.evaluate(() => window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }));
          for (const v of result.violations) problems.push(`${where}: axe ${v.id} ${v.nodes.map((n) => n.target.join(" ")).slice(0, 2).join(" | ")}`);
        }
      }
      if (p.fold?.orientation === "vertical") {
        // A player's card opens on one half, beside the list.
        await page.goto(`${APP}/leaderboard`);
        await page.waitForSelector('[data-screen="nav_leaderboard"][data-state="ready"]');
        const row = page.locator(".board-row .board-button").first();
        if (await row.count()) {
          await row.click();
          const card = await page.locator("dialog[open]").boundingBox();
          if (card && card.x < p.fold.offset + FOLD && card.x + card.width > p.fold.offset) problems.push(`player card (${p.name}): across the fold ${JSON.stringify(card)}`);
        }
      }
      await context.close();
    }
    assert.deepEqual(problems, []);
  });

  test("APP-DUO-SEAT · the inner display held sideways, whole or shared: the bar on the trailing edge (the leading edge in the leading half), the book's first screen free of it, Home on both halves", async () => {
    // The shell reports where the window sits (lib/native/status.ts sets <html data-seat>); here the page is told the same way.
    const SEATS = [
      { name: "whole, flat", seat: "inner-land-full", viewport: { width: 951, height: 669 }, edge: "end" },
      { name: "the leading half (Split View)", seat: "inner-land-start", viewport: { width: 475, height: 669 }, edge: "start" },
      { name: "the trailing half (Split View)", seat: "inner-land-end", viewport: { width: 475, height: 669 }, edge: "end" },
      { name: "opened like a book", seat: "inner-land-full", viewport: { width: 951, height: 669 }, edge: "end", fold: { orientation: "vertical", offset: 463, maskLength: FOLD } },
    ];
    const problems = [];
    for (const p of SEATS) {
      const { context } = await signedIn(PEOPLE.member.email, { viewport: p.viewport, screen: p.viewport, bypassCSP: true });
      const page = await context.newPage();
      await pose(context, page, p);
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      await page.evaluate((s) => document.documentElement.setAttribute("data-seat", s), p.seat);
      await page.waitForFunction((edge) => document.querySelector(".shell")?.getAttribute("data-nav") === "side" && document.querySelector(".shell")?.getAttribute("data-edge") === edge, p.edge);
      await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
      const where = p.name;
      const nav = await page.locator(".shell-nav").boundingBox();
      const width = p.viewport.width;
      if (p.edge === "start" ? nav.x > 24 : width - (nav.x + nav.width) > 24) problems.push(`${where}: the bar isn't on the ${p.edge} edge (${JSON.stringify(nav)})`);
      const main = await page.locator(".shell-main .screen").boundingBox();
      if (p.edge === "start" ? main.x < nav.x + nav.width : main.x + main.width > nav.x + 1) problems.push(`${where}: the page runs under the bar (${JSON.stringify(main)} vs ${JSON.stringify(nav)})`);
      if ((await sideways(page)) > 1) problems.push(`${where}: scrolls sideways`);
      if (p.fold) {
        // Nothing across the hinge; the status card on the first screen, the days on the second. Only what shows
        // counts: a week scrolled out of the Play calendar's strip is clipped away, but still has a place on the page.
        const across = await page.evaluate(({ from, to }) => {
          const crosses = (el) => {
            const r = el.getBoundingClientRect();
            let { left, right } = r;
            for (let box = el.parentElement; box; box = box.parentElement) {
              if (getComputedStyle(box).overflowX === "visible") continue;
              const b = box.getBoundingClientRect();
              left = Math.max(left, b.left);
              right = Math.min(right, b.right);
            }
            return r.width > 0 && r.height > 0 && right > left && left < to && right > from;
          };
          return [...document.querySelectorAll(".shell-main .card, .shell-main a, .shell-main button")].filter(crosses).map((el) => el.textContent?.trim().slice(0, 20)).slice(0, 4);
        }, { from: p.fold.offset, to: p.fold.offset + FOLD });
        if (across.length) problems.push(`${where}: across the hinge: ${across.join(" | ")}`);
        const status = await page.locator(".next-up").boundingBox();
        const days = await page.locator(".home-area").boundingBox();
        if (status.x + status.width > p.fold.offset || days.x < p.fold.offset + FOLD) problems.push(`${where}: Home isn't on both halves (${JSON.stringify(status)} / ${JSON.stringify(days)})`);
      }
      await context.close();
    }
    assert.deepEqual(problems, []);
  });
});

// The cutover's fixes (phase-4-cutover.md §3): B3 the screen asked for, B2 the
// handover from the website, and the small gaps (the Arena tab's count, the
// Leaderboard's board in the address, the club's website, the shop's photos
// and size guide).
describe("APP · the cutover's fixes", () => {
  test("CUT1 · B3: a screen opened signed out opens after the code", async () => {
    const context = await browser.newContext({ viewport: PHONE, serviceWorkers: "block" });
    const page = await context.newPage();
    const problems = watch(page);
    try {
      await page.goto(`${APP}/inbox`);
      await page.waitForURL(`${APP}/signin?next=%2Finbox`);
      // Someone who hasn't just asked for a code in another journey (the per-email limits stay on).
      await page.getByLabel("Email").fill(PEOPLE.admin.email);
      await page.getByRole("button", { name: "Send my code" }).click();
      await page.getByLabel(/code/i).first().fill(await outboxCode(PEOPLE.admin.email));
      await page.getByRole("button", { name: /Sign in|Verify/ }).click();
      await page.waitForURL(`${APP}/inbox`);
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });

  test("CUT2 · B2: signed in on the website, the app opens signed in at the screen asked for; the token works once", async () => {
    const webToken = await sessionToken(PEOPLE.member.email);
    const context = await browser.newContext({ viewport: PHONE, serviceWorkers: "block" });
    await context.addCookies([{ name: "tw_player", value: webToken, url: env.base }]);
    const page = await context.newPage();
    const problems = watch(page);
    try {
      const hops = [];
      page.on("framenavigated", (f) => f === page.mainFrame() && hops.push(f.url()));
      await page.goto(`${env.base}/app-handover?to=${encodeURIComponent("/leaderboard")}`);
      await page.waitForURL(`${APP}/leaderboard`);
      await page.waitForSelector('[data-screen="nav_leaderboard"][data-state="ready"]');
      const handoverHop = hops.find((u) => u.startsWith(`${APP}/handover`));
      assert.ok(handoverHop, `through the app's /handover: ${hops.join(" → ")}`);
      assert.equal(new URL(handoverHop).search, "", "the token is never in the query string");
      const token = new URL(handoverHop).hash.match(/t=([^&]+)/)[1];
      assert.equal(await page.evaluate(() => location.hash), "", "and leaves the address");
      assert.ok(await page.evaluate(() => localStorage.getItem("lp.token")), "the app has its own session");

      // The same link again, in a fresh app: refused, so the app's sign-in, keeping the screen.
      const again = await browser.newContext({ viewport: PHONE, serviceWorkers: "block" });
      const p2 = await again.newPage();
      await p2.goto(`${APP}/handover#t=${token}&to=%2Fleaderboard`);
      await p2.waitForURL(`${APP}/signin?next=%2Fleaderboard`);
      await again.close();
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });

  test("CUT3 · the Arena tab's red count: a team-up request to answer", async () => {
    const act = async (token, body) => {
      const r = await fetch(`${api}/clubs/three-wolves/arena`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await r.json();
      if (!r.ok) throw new Error(`${body.action}: ${r.status} ${json.error}`);
      return json;
    };
    const cora = await signedIn(PEOPLE.coach.email);
    const pete = await signedIn(PEOPLE.player.email);
    for (const t of [cora.token, pete.token]) await act(t, { action: "pair_leave" }).catch(() => {});
    const page = await cora.context.newPage();
    const problems = watch(page);
    try {
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      const arenaTab = page.locator(".shell-nav .tab", { hasText: "Arena" });
      assert.equal(await arenaTab.locator(".tab-badge").count(), 0, "nothing waiting yet");
      const { code } = await act(cora.token, { action: "pair_code" });
      await act(pete.token, { action: "pair_enter", code: code.code });
      await page.reload();
      await page.waitForSelector(ME_READY);
      await arenaTab.locator(".tab-badge").waitFor({ timeout: 15000 });
      assert.equal((await arenaTab.locator(".tab-badge").textContent()).trim(), "1");
      assert.match(await arenaTab.textContent(), /1 waiting for you/, "named for screen readers");
      assert.deepEqual(problems, []);
    } finally {
      await act(pete.token, { action: "pair_cancel" }).catch(() => {});
      await cora.context.close();
      await pete.context.close();
    }
  });

  test("CUT4 · the Leaderboard's board is in the address: kept on reload, Back steps back", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    const page = await context.newPage();
    const problems = watch(page);
    const READY = '[data-screen="nav_leaderboard"][data-state="ready"]';
    try {
      await page.goto(`${APP}/leaderboard`);
      await page.waitForSelector(READY);
      await page.getByRole("button", { name: "Quarter", exact: true }).click();
      await page.waitForURL(/\/leaderboard\?period=quarter$/);
      await page.locator(".chip-button", { hasText: "Play days" }).click();
      await page.waitForURL(/period=quarter/);
      await page.waitForURL(/source=play/);
      await page.reload();
      await page.waitForSelector(READY);
      assert.equal(await page.getByRole("button", { name: "Quarter", exact: true }).getAttribute("aria-pressed"), "true");
      await page.waitForFunction(() => document.querySelector(".chip-button[aria-pressed='true']")?.textContent === "Play days");
      await page.goBack();
      await page.goBack();
      await page.waitForURL(`${APP}/leaderboard`);
      assert.equal(await page.getByRole("button", { name: "All time" }).getAttribute("aria-pressed"), "true");
      await page.goto(`${APP}/leaderboard?period=decade&source=secret`);
      await page.waitForSelector(READY);
      assert.equal(await page.getByRole("button", { name: "All time" }).getAttribute("aria-pressed"), "true", "an unknown board is the default");
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });

  test("CUT5 · My profile: no club website block (it is on the club's own page)", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    const base = await realConfig();
    await serveJson(context, `${api}/clubs/three-wolves/config`, () => ({ ...base, club: { ...base.club, webUrl: "https://club.example" } }));
    const page = await context.newPage();
    try {
      await page.goto(`${APP}/profile`);
      await page.waitForSelector(PROFILE_READY);
      assert.equal(await page.locator('[data-entry="website"]').count(), 0);
    } finally {
      await context.close();
    }
  });

  test("CUT6 · the shop: a photo full screen (‹ › and Escape), and the size guide for the fit chosen", async () => {
    const shop = await seedShop(db);
    await db.query(`UPDATE shop_products SET images = $2, size_chart_men = $3 WHERE id = $1`, [shop.product, JSON.stringify(["https://img.example/tee-1.png", "https://img.example/tee-2.png"]), "https://img.example/chart-men.png"]);
    const { context } = await signedIn(PEOPLE.player.email);
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
    await context.route("https://img.example/**", (route) => route.fulfill({ status: 200, contentType: "image/png", body: png }));
    const page = await context.newPage();
    const problems = watch(page);
    try {
      await page.goto(`${APP}/shop`);
      await page.waitForSelector(SHOP_READY);
      const tee = page.locator("article.product", { hasText: "E2E Tee" });
      await tee.waitFor();
      const opener = tee.getByRole("button", { name: "View photo 2 larger" });
      await opener.click();
      const viewer = page.locator("dialog.photo-viewer[open]");
      await viewer.waitFor();
      assert.match(await viewer.locator(".viewer-count").textContent(), /2 \/ 2/);
      await viewer.getByRole("button", { name: "Next photo" }).click();
      await page.waitForFunction(() => document.querySelector(".viewer-count")?.textContent?.includes("1 / 2"));
      const box = await viewer.boundingBox();
      assert.ok(box.width >= PHONE.width - 1 && box.height >= PHONE.height - 1, `full screen: ${JSON.stringify(box)}`);
      await page.keyboard.press("Escape");
      await viewer.waitFor({ state: "detached" });
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "View photo 2 larger", "focus back on the photo");

      await tee.getByRole("button", { name: "Size guide" }).click();
      const guide = page.getByRole("dialog", { name: "Size guide" });
      await guide.waitFor();
      assert.equal(await guide.locator("img.size-chart").getAttribute("src"), "https://img.example/chart-men.png");
      await guide.getByRole("button", { name: "Close" }).click();
      await tee.getByRole("button", { name: "Women's", exact: true }).click();
      await tee.getByRole("button", { name: "Size guide" }).click();
      await page.getByRole("dialog", { name: "Size guide" }).getByText("Size guide coming soon").waitFor();
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
      await shop.undo();
    }
  });

  test("APP79 · the shop's photos: the window takes each photo's own shape (never over 70% of the screen); a tap opens it full screen, where double-tap, the zoom button and + / - zoom, a pull down closes, and the viewer loads only then", async () => {
    const shop = await seedShop(db);
    await db.query(`UPDATE shop_products SET images = $2 WHERE id = $1`, [shop.product, JSON.stringify(["https://img.example/wide.svg", "https://img.example/tall.svg", "https://img.example/missing.svg"])]);
    const { context } = await signedIn(PEOPLE.player.email);
    const svg = (w, h, fill) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${fill}"/></svg>`;
    await context.route("https://img.example/**", (route) =>
      route.request().url().endsWith("missing.svg") ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ status: 200, contentType: "image/svg+xml", headers: { "access-control-allow-origin": "*" }, body: route.request().url().endsWith("wide.svg") ? svg(400, 200, "#2a7") : svg(200, 800, "#a72") }),
    );
    const page = await context.newPage();
    const problems = watch(page);
    const requested = [];
    page.on("request", (r) => requested.push(r.url()));
    try {
      await page.goto(`${APP}/shop`);
      await page.waitForSelector(SHOP_READY);
      const tee = page.locator("article.product", { hasText: "E2E Tee" });
      const strip = tee.locator(".product-photos");
      await strip.waitFor();
      // The first photo is twice as wide as it is tall: so is its window (not a square with the sides cut off).
      await page.waitForFunction(() => {
        const el = document.querySelector(".product-photos");
        return el && Math.abs(el.getBoundingClientRect().width / el.getBoundingClientRect().height - 2) < 0.05;
      });
      assert.equal(await tee.locator(".product-photo img").first().evaluate((i) => getComputedStyle(i).objectFit), "contain");
      assert.equal(await tee.locator(".photo-count").textContent(), "1 / 3");
      await tee.scrollIntoViewIfNeeded();
      await shots(page, "shop-photo-wide");
      await shots(page, "shop-photo-wide-320", page, { width: 320, height: 640 });
      await shots(page, "shop-photo-wide-ipad", page, { width: 820, height: 1000 });
      // The window keeps the first photo's shape for the whole carousel: a tall second photo sits inside it, so swiping never moves the page.
      const first = await strip.boundingBox();
      assert.ok(first.height <= PHONE.height * 0.7 + 1, `capped: ${first.height}`);
      await strip.evaluate((el) => el.scrollTo({ left: el.clientWidth }));
      await page.waitForFunction(() => document.querySelector(".photo-count")?.textContent === "2 / 3");
      const tall = await strip.boundingBox();
      assert.ok(Math.abs(tall.height - first.height) < 1, `same height: ${tall.height} vs ${first.height}`);
      await shots(page, "shop-photo-tall");
      // A photo that won't load: a plain box with its name, not the broken-image icon.
      await strip.evaluate((el) => el.scrollTo({ left: 2 * el.clientWidth }));
      await page.waitForFunction(() => document.querySelector(".photo-count")?.textContent === "3 / 3");
      await tee.locator(".photo-missing").waitFor();
      assert.equal(await tee.locator(".photo-missing").getAttribute("aria-label"), "E2E Tee — Photo 3: Photo unavailable");
      await strip.evaluate((el) => el.scrollTo({ left: 0 }));
      await page.waitForFunction(() => document.querySelector(".photo-count")?.textContent === "1 / 3");

      // The viewer's code comes only when a photo is opened.
      assert.equal(requested.some((u) => /PhotoViewer/.test(u)), false, "not loaded with the shop");
      const opener = tee.getByRole("button", { name: "View photo 1 larger" });
      assert.ok(await opener.locator(".photo-expand").count(), "an expand mark on the photo");
      await opener.click();
      const viewer = page.locator("dialog.photo-viewer[open]");
      await viewer.waitFor();
      assert.equal(requested.some((u) => /PhotoViewer/.test(u)), true);
      assert.equal(await viewer.getAttribute("aria-label"), "E2E Tee — Photo 1");
      // The scale the photo is drawn at (the browser writes it rounded: 1.66667).
      const scaleIs = (n) => page.waitForFunction((n) => { const m = /scale\(([\d.]+)\)/.exec(document.querySelector(".viewer-slide img").style.transform); return !!m && Math.abs(Number(m[1]) - n) < 0.001; }, n);
      const img = viewer.locator(".viewer-slide").first().locator("img");
      await scaleIs(1);
      // Double-tap zooms in about the tap, and again zooms out.
      await img.dblclick();
      await page.waitForFunction(() => document.querySelector(".viewer-slide img").style.transform.includes("scale(2.5)"));
      assert.equal(await viewer.getByRole("button", { name: "Zoom out" }).count(), 1);
      await img.dblclick();
      await page.waitForFunction(() => document.querySelector(".viewer-slide img").style.transform.includes("scale(1)"));
      // The zoom button and the keys do it without a gesture: the button in and back out; + and − a step (×1.5) at a
      // time, 0 back to fit (as on a desktop's photo viewers).
      await viewer.getByRole("button", { name: "Zoom in" }).click();
      await scaleIs(2.5);
      await page.keyboard.press("-");
      await scaleIs(2.5 / 1.5);
      await page.keyboard.press("0");
      await scaleIs(1);
      await page.keyboard.press("+");
      await scaleIs(1.5);
      await page.keyboard.press("+");
      await scaleIs(1.5 * 1.5);
      await shots(page, "shop-viewer-zoomed");
      await viewer.getByRole("button", { name: "Zoom out" }).click();
      await shots(page, "shop-viewer");
      // Zoomed, then on to the next photo: back to fit, and the zoom button and keys start from fit again.
      await viewer.getByRole("button", { name: "Zoom in" }).click();
      await scaleIs(2.5);
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(() => document.querySelector(".viewer-count")?.textContent?.includes("2 / 3"));
      await viewer.getByRole("button", { name: "Zoom in" }).waitFor();
      await page.keyboard.press("ArrowLeft");
      await page.waitForFunction(() => document.querySelector(".viewer-count")?.textContent?.includes("1 / 3"));
      await scaleIs(1);
      await viewer.getByRole("button", { name: "Zoom in" }).click();
      await scaleIs(2.5);
      await viewer.getByRole("button", { name: "Zoom out" }).click();
      await scaleIs(1);
      // Arrow keys move between the photos.
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(() => document.querySelector(".viewer-count")?.textContent?.includes("2 / 3"));
      await page.keyboard.press("ArrowLeft");
      await page.waitForFunction(() => document.querySelector(".viewer-count")?.textContent?.includes("1 / 3"));
      // A pull down closes it, and focus goes back to the photo that opened it.
      const box = await img.boundingBox();
      const x = box.x + box.width / 2;
      await page.mouse.move(x, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(x, box.y + box.height / 2 + 60, { steps: 4 });
      await page.mouse.move(x, box.y + box.height / 2 + 220, { steps: 6 });
      await page.mouse.up();
      await viewer.waitFor({ state: "detached" });
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "View photo 1 larger");
      // A short pull springs back; the ✕ closes.
      await opener.click();
      await viewer.waitFor();
      const b2 = await viewer.locator(".viewer-slide").first().locator("img").boundingBox();
      await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2);
      await page.mouse.down();
      await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2 + 40, { steps: 4 });
      await page.mouse.up();
      assert.equal(await viewer.count(), 1);
      await viewer.getByRole("button", { name: "Close" }).click();
      await viewer.waitFor({ state: "detached" });
      assert.deepEqual(problems.filter((p) => !/Failed to load resource/i.test(p)), []);
    } finally {
      await context.close();
      await shop.undo();
    }
  });
});

describe("APP · Sign in with Apple (build plan §4.8, step 12)", () => {
  /**
   * A stand-in for the iOS (or Android) store app's shell: what Capacitor puts
   * on the page, with a SignInWithApple plugin that answers as `answer` says
   * and records what it was asked.
   */
  async function storeApp(context, platform, answer) {
    await context.addInitScript(
      ({ platform, answer }) => {
        window.__appleAsked = [];
        const plugins = {};
        if (answer) {
          plugins.SignInWithApple = {
            authorize: async (options) => {
              window.__appleAsked.push(options);
              if (answer === "cancel") throw Object.assign(new Error("Closed by the person."), { code: "canceled" });
              if (answer === "fail") throw Object.assign(new Error("Sign in with Apple didn't finish."), { code: "failed" });
              return { identityToken: "eyJhbGciOiJSUzI1NiIsImtpZCI6IngifQ.e30.c2lnbmF0dXJl", authorizationCode: "c0de", givenName: "Mia", familyName: "Tran" };
            },
          };
        }
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => platform, Plugins: plugins };
      },
      { platform, answer },
    );
  }
  /** Counts the app's calls to auth.methods; `apple` set: answers it as a server set up for Apple would. */
  async function methods(context, apple) {
    const seen = { calls: 0 };
    await context.route(`${api}/auth/methods`, async (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      seen.calls++;
      if (apple === undefined) return route.fallback();
      return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" }, body: JSON.stringify({ apple }) });
    });
    return seen;
  }
  const emailReady = (page) => page.getByRole("button", { name: "Send my code" }).waitFor();

  test("APP-APPLE1 · only the iOS store app, and only when the server is set up: a browser and Android never show it; this server isn't set up, so no button", async () => {
    for (const [name, platform, apple] of [["a browser", null, true], ["the Android app", "android", true], ["the iOS app without the plugin", "ios-no-plugin", true], ["the iOS app, server not set up", "ios", undefined]]) {
      const context = await browser.newContext({ viewport: PHONE, serviceWorkers: "block" });
      if (platform === "ios-no-plugin") await storeApp(context, "ios", null);
      else if (platform) await storeApp(context, platform, "cancel");
      const seen = await methods(context, apple);
      const page = await context.newPage();
      const problems = watch(page);
      await page.goto(`${APP}/signin`);
      await emailReady(page);
      // Every sign-in screen asks once (whether text sign-in is on: the phone's reCAPTCHA key), the iOS app's Apple button
      // with it (the same answer, asked once).
      for (let i = 0; i < 50 && seen.calls === 0; i++) await page.waitForTimeout(100);
      await page.waitForTimeout(300);
      assert.equal(await page.locator('[data-signin="apple"]').count(), 0, name);
      assert.equal(seen.calls, 1, `${name}: asks the server once`);
      assert.deepEqual(problems, [], name);
      await context.close();
    }
  });

  test("APP-APPLE2 · the button as Apple asks: above the email, as tall, as wide and as round as Send my code; black on light, white on dark, Apple's logo and the system font; in Vietnamese Apple's own words", async () => {
    const dir = process.env.E2E_SHOTS;
    if (dir) mkdirSync(dir, { recursive: true });
    for (const [colorScheme, locale, viewport, wide] of [["light", "en-NZ", PHONE], ["dark", "en-NZ", PHONE], ["light", "vi-VN", PHONE], ["light", "en-NZ", { width: 320, height: 568 }], ["dark", "en-NZ", { width: 466, height: 678 }], ["light", "vi-VN", { width: 320, height: 568 }, "wide font"]]) {
      const context = await browser.newContext({ viewport, colorScheme, locale, serviceWorkers: "block", deviceScaleFactor: dir ? 2 : 1 });
      await storeApp(context, "ios", "cancel");
      await methods(context, true);
      const page = await context.newPage();
      const problems = watch(page);
      // A system font wider than Apple's (as on a Linux machine): the title still fits on one line.
      // Added to the app's own stylesheet (the page's CSP allows no inline style).
      if (wide) {
        await context.route(/\/assets\/index-[^/]+\.css$/, async (route) => {
          const response = await route.fetch();
          return route.fulfill({ response, body: `${await response.text()}\n.button-apple { font-family: "DejaVu Sans", sans-serif !important; }` });
        });
      }
      await page.goto(`${APP}/signin`);
      const apple = page.locator('[data-signin="apple"]');
      await apple.waitFor();
      const label = locale === "vi-VN" ? "Đăng nhập bằng Apple" : "Sign in with Apple";
      assert.equal((await apple.innerText()).trim(), label);
      const email = page.locator('form button[type="submit"]');
      const [a, e] = [await apple.boundingBox(), await email.boundingBox()];
      assert.ok(a.y < e.y, "above the email sign-in, so nobody scrolls to find it");
      assert.equal(Math.round(a.height), Math.round(e.height), "as tall");
      assert.equal(Math.round(a.width), Math.round(e.width), "as wide");
      assert.ok(a.height >= 44, "Apple's minimum height");
      assert.ok(a.y + a.height <= viewport.height, `on screen without scrolling at ${viewport.width}×${viewport.height}`);
      const style = await apple.evaluate((el) => {
        const s = getComputedStyle(el);
        return { bg: s.backgroundColor, fg: s.color, radius: s.borderTopLeftRadius, font: s.fontFamily, size: parseFloat(s.fontSize), height: el.getBoundingClientRect().height };
      });
      const emailRadius = await email.evaluate((el) => getComputedStyle(el).borderTopLeftRadius);
      assert.equal(style.radius, emailRadius, "the same corners");
      assert.deepEqual([style.bg, style.fg], colorScheme === "dark" ? ["rgb(255, 255, 255)", "rgb(0, 0, 0)"] : ["rgb(0, 0, 0)", "rgb(255, 255, 255)"], colorScheme);
      if (!wide) assert.match(style.font, /^-apple-system, system-ui/);
      // Apple's title is about 43% of the height; where it doesn't fit (a narrow phone, a wide font) it gets smaller, never wraps.
      assert.ok(style.size / style.height <= 0.45 && style.size / style.height >= 0.25, `the title's size for the height (${style.size}/${style.height})`);
      assert.ok(await apple.locator("span").evaluate((el) => el.scrollWidth <= el.clientWidth + 1), "the title fits on one line, whole");
      assert.equal(await apple.locator("svg path").count(), 1, "Apple's logo");
      assert.equal(await apple.locator("svg").getAttribute("aria-hidden"), "true", "the name says it, the logo is decoration");
      if (dir) await page.screenshot({ path: `${dir}/signin-apple-${colorScheme}-${locale}-${viewport.width}${wide ? "-wide" : ""}.png`, fullPage: true });
      assert.deepEqual(problems, []);
      await context.close();
    }
  });

  test("APP-APPLE3 · closing Apple's sheet says nothing; a failure and a server that isn't set up say so calmly, and the email sign-in still works", async () => {
    for (const answer of ["cancel", "fail", "token"]) {
      const context = await browser.newContext({ viewport: PHONE, serviceWorkers: "block" });
      await storeApp(context, "ios", answer);
      await methods(context, true);
      const page = await context.newPage();
      await page.goto(`${APP}/signin`);
      const apple = page.locator('[data-signin="apple"]');
      await apple.click();
      const asked = await page.evaluate(() => window.__appleAsked);
      assert.equal(asked.length, 1);
      assert.match(asked[0].nonce, /^[0-9a-f]{64}$/, "Apple is given the nonce's SHA-256");
      if (answer === "cancel") {
        await page.waitForFunction(() => !document.querySelector('[data-signin="apple"]').disabled);
        assert.equal(await page.locator(".notice-error").count(), 0, "a cancel isn't an error");
      } else {
        // "token": the real server is asked, and isn't set up for Apple: it says so (404 not_available).
        const words = answer === "fail" ? "Sign in with Apple didn't work this time" : "Sign in with Apple isn't available right now";
        await page.locator(".notice-error", { hasText: words }).waitFor();
        assert.equal(await apple.isEnabled(), true, "can try again");
      }
      assert.equal(await page.evaluate(() => localStorage.getItem("lp.token")), null, "nobody signed in");
      await page.getByLabel("Email").fill(PEOPLE.member.email);
      assert.equal(await page.getByRole("button", { name: "Send my code" }).isEnabled(), true, "the email sign-in is untouched");
      await context.close();
    }
  });
});

// ---------------------------------------------------------------------------
// Social (Social plan, Task 8): the club feed's pages, reporting, blocking
// and moderation, from the app. The harness switches Social on for Three
// Wolves (apps/web/scripts/e2e/env.mjs); APP66 switches it off.
// ---------------------------------------------------------------------------

describe("APP · the club feed (Social)", () => {
  const RULES = "2026-12";
  const idOf = async (email) => (await db.query(`SELECT id FROM players WHERE email = $1 AND deleted_at IS NULL`, [email])).rows[0].id;
  const call = async (method, p, token, body) => {
    const r = await fetch(`${api}${p}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
  /** Joins Social as `name` through the API (what the Join screen sends). */
  const joinAs = async (token, name) => {
    const now = (await call("GET", "/social/me", token)).json;
    if (now.profile?.displayName === name && now.rulesCurrent) return now.profile;
    const r = await call("POST", "/social/me", token, { displayName: name, visibility: "club", adultConfirmed: true, rulesVersion: RULES });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json.profile;
  };
  const postAs = async (token, body) => {
    const clubId = (await call("GET", "/social/me", token)).json.clubs[0].id;
    const r = await call("POST", "/social/posts", token, { clubId, body });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return r.json.post;
  };
  const FEED_READY = '[data-screen="nav_community"][data-state="ready"]';
  const postCard = (page, words) => page.locator("article.social-post", { hasText: words });

  test("APP63 · joining in one step: from the feed's address to Join; the name to start with, the rules in short, and one button that says what it agrees to; the full rules over the screen end with the same button", async () => {
    await db.query(`DELETE FROM social_profiles WHERE player_id = $1`, [await idOf(PEOPLE.coach.email)]);
    const { context } = await signedIn(PEOPLE.coach.email);
    try {
      const page = await context.newPage();
      const problems = watch(page);
      await page.goto(`${APP}/community`);
      await page.waitForURL(`${APP}/community/join`);
      await page.getByRole("heading", { name: "Join Community" }).waitFor();
      assert.equal(await page.title(), "Community · Luvallplay");
      const name = page.getByLabel("Display name");
      assert.equal(await name.inputValue(), "Cora C.", "first name and last initial to start with");
      await page.getByText("Others see this name on your posts and comments. Up to 40 characters.").waitFor();
      assert.equal(await page.getByRole("checkbox").count(), 0, "no boxes to tick");
      assert.equal(await page.getByRole("radio").count(), 0, "who sees the posts starts as club members, changed later in the profile");
      const short = page.getByRole("region", { name: "The community rules, in short" });
      assert.equal(await short.getByRole("listitem").count(), 10, "the ten rules by their titles");
      await short.getByText("Be a good sport").waitFor();
      await page.getByText("By joining, you confirm you're 18 or older and agree to the community rules.").waitFor();
      const go = page.getByRole("button", { name: "Agree and join" });
      assert.equal(await go.count(), 1, "one button");

      // No name: said under the name, which takes the focus; nobody joined.
      await name.fill("  ");
      await go.click();
      await page.getByText("Choose a display name.").waitFor();
      assert.equal(await name.getAttribute("aria-invalid"), "true");
      assert.equal(await name.evaluate((el) => el === document.activeElement), true, "focus on the name");
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM social_profiles WHERE player_id = $1`, [await idOf(PEOPLE.coach.email)])).rows[0].n, 0, "nobody joined yet");
      assert.equal(await page.getByRole("alert").filter({ hasText: "Choose a display name." }).count(), 1, "said, not only shown");

      // Done (Enter) in the name only checks it and puts the keyboard away: agreeing takes the labelled button.
      await name.fill("Cora on court");
      assert.equal(await name.getAttribute("enterkeyhint"), "done");
      await name.press("Enter");
      await page.waitForFunction(() => document.activeElement?.tagName !== "INPUT");
      await page.waitForTimeout(300);
      assert.equal(page.url(), `${APP}/community/join`, "Enter didn't join");
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM social_profiles WHERE player_id = $1`, [await idOf(PEOPLE.coach.email)])).rows[0].n, 0, "nobody joined");

      // Newer rules on the server than this app shows: what's on the screen isn't what's in force, so the app says to update.
      const joinUrl = `${api}/social/me`;
      await page.route(joinUrl, (route) => {
        const method = route.request().method();
        if (method === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
        if (method !== "POST") return route.fallback();
        return route.fulfill({ status: 409, headers: { ...CORS, "content-type": "application/json" }, body: '{"error":"rules_outdated"}' });
      });
      await go.click();
      await page.getByRole("alert").filter({ hasText: "The community rules have changed since this version of the app. Update the app to read the new rules and agree to them." }).waitFor();
      await page.unrouteAll({ behavior: "ignoreErrors" });

      // The full rules over the screen: their version and date, the ten of them; "Agree and join" there joins, no second step.
      await page.getByRole("button", { name: "Read the community rules" }).click();
      const rules = page.getByRole("dialog", { name: "Community rules" });
      await rules.getByText(/^Version 2026-12, in force from .*2026$/).waitFor();
      assert.equal(await rules.locator("ol > li").count(), 10);
      await rules.getByText("By joining, you confirm you're 18 or older and agree to the community rules.").waitFor();
      const agreeThere = rules.getByRole("button", { name: "Agree and join" });
      assert.equal(await agreeThere.evaluate((b) => document.getElementById(b.getAttribute("aria-describedby"))?.textContent), "By joining, you confirm you're 18 or older and agree to the community rules.", "the statement is the button's description");
      await shots(page, "join-rules");
      await agreeThere.click();
      await page.waitForURL(`${APP}/community`);
      await page.waitForSelector(FEED_READY);
      await page.getByRole("heading", { name: "Community", level: 1 }).waitFor();
      const row = (await db.query(`SELECT display_name, visibility, rules_version, adult_confirmed_at IS NOT NULL AS adult FROM social_profiles WHERE player_id = $1`, [await idOf(PEOPLE.coach.email)])).rows[0];
      assert.deepEqual(row, { display_name: "Cora on court", visibility: "club", rules_version: RULES, adult: true });
      // Joined: Join sends them to the feed; the rules page is a page of its own too.
      await page.goto(`${APP}/community/join`);
      await page.waitForURL(`${APP}/community`);
      await page.goto(`${APP}/community/rules`);
      await page.getByRole("heading", { name: "Community rules", level: 1 }).waitFor();

      // Joined under older rules: the same screen to agree again, the name kept and not asked…
      const coach = await idOf(PEOPLE.coach.email);
      await db.query(`UPDATE social_profiles SET rules_version = '2026-01' WHERE player_id = $1`, [coach]);
      await page.goto(`${APP}/home`);
      await page.goto(`${APP}/community`);
      await page.waitForURL(`${APP}/community/join`);
      await page.getByText("The community rules have changed since you joined.", { exact: false }).waitFor();
      assert.equal(await page.getByLabel("Display name").count(), 0, "the name is kept");
      await page.getByText("By continuing, you confirm you're 18 or older and agree to the community rules as they are now.").waitFor();
      await page.getByRole("button", { name: "Agree and continue" }).click();
      await page.waitForURL(`${APP}/community`);
      assert.equal((await db.query(`SELECT rules_version FROM social_profiles WHERE player_id = $1`, [coach])).rows[0].rules_version, RULES);
      // …unless the stored name no longer passes today's check (words added to the list since): the server says so, and
      // the name is there to be fixed, then saved.
      await db.query(`UPDATE social_profiles SET rules_version = '2026-01', display_name = 'kys' WHERE player_id = $1`, [coach]);
      await page.goto(`${APP}/home`);
      await page.goto(`${APP}/community`);
      await page.waitForURL(`${APP}/community/join`);
      await page.getByRole("button", { name: "Agree and continue" }).click();
      await page.getByRole("alert").filter({ hasText: "Some of those words aren't allowed here. Check the community rules." }).waitFor();
      const again = page.getByLabel("Display name");
      assert.equal(await again.inputValue(), "kys");
      await page.waitForFunction(() => document.activeElement?.tagName === "INPUT");
      await again.fill("Cora again");
      await page.getByRole("button", { name: "Agree and continue" }).click();
      await page.waitForURL(`${APP}/community`);
      // The fixed name is saved just after the agreement (the feed may already be open by then).
      let saved;
      for (let i = 0; i < 40 && saved?.display_name !== "Cora again"; i++) {
        saved = (await db.query(`SELECT display_name, rules_version FROM social_profiles WHERE player_id = $1`, [coach])).rows[0];
        if (saved?.display_name !== "Cora again") await new Promise((r) => setTimeout(r, 250));
      }
      assert.deepEqual(saved, { display_name: "Cora again", rules_version: RULES });
      assert.deepEqual(problems.filter((p) => !/Failed to load resource/i.test(p)), []);
    } finally {
      await context.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
    }
  });

  // iOS lays the keyboard over the page instead of shortening it (the shell is the window's height and only its content
  // scrolls), so a button at the end of the form used to stay under the keyboard: here the keyboard is stood in for as
  // iOS reports it (the visual viewport shortens while a field has the focus, the layout doesn't).
  test("APP63K · joining with the keyboard up: after the name is changed, the name stays in view and Agree and join is just above the keyboard and joins in one tap, on an iPhone, at 320 wide (two heights) and on iPhone Duo's outer display", async () => {
    const POSES = [
      { name: "iphone", viewport: { width: 393, height: 852 }, keyboard: 336 },
      { name: "320", viewport: { width: 320, height: 568 }, keyboard: 260 },
      { name: "320-tall", viewport: { width: 320, height: 693 }, keyboard: 260 },
      { name: "duo-outer", viewport: { width: 466, height: 678 }, keyboard: 300 },
    ];
    // Otto, not Cora: four joins here and APP63's would pass the join limit (5 in 10 minutes for a person).
    const otto = await idOf(PEOPLE.owner2.email);
    for (const pose of POSES) {
      await db.query(`DELETE FROM social_profiles WHERE player_id = $1`, [otto]);
      const { context } = await signedIn(PEOPLE.owner2.email, { viewport: pose.viewport, hasTouch: true, isMobile: true });
      await context.addInitScript((keyboard) => {
        const events = new EventTarget();
        let up = false;
        const view = {
          get width() { return document.documentElement.clientWidth; },
          get height() { return document.documentElement.clientHeight - (up ? keyboard : 0); },
          offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1,
          addEventListener: (...a) => events.addEventListener(...a),
          removeEventListener: (...a) => events.removeEventListener(...a),
        };
        Object.defineProperty(window, "visualViewport", { value: view, configurable: true });
        const typing = () => !!document.activeElement?.matches?.("input:not([type=checkbox]):not([type=radio]), textarea");
        const sync = () => { if (typing() !== up) { up = !up; events.dispatchEvent(new Event("resize")); } };
        document.addEventListener("focusin", sync);
        document.addEventListener("focusout", () => setTimeout(sync));
      }, pose.keyboard);
      try {
        const page = await context.newPage();
        const problems = watch(page);
        await page.goto(`${APP}/community/join`);
        await page.getByRole("heading", { name: "Join Community" }).waitFor();
        if (pose.name === "duo-outer") assert.equal(await page.locator(".shell").getAttribute("data-nav"), "side");
        await shots(page, `join-${pose.name}`, page, pose.viewport);
        // At rest the bar stands just above the tab bar (or the window's bottom edge where there is none).
        const floor = await page.evaluate(() => {
          const r = document.querySelector(".shell-nav")?.getBoundingClientRect();
          return r && r.top > innerHeight / 2 && r.width > innerWidth / 2 ? r.top : innerHeight;
        });
        const rest = await page.locator(".social-join-foot").boundingBox();
        assert.ok(rest.y + rest.height <= floor && rest.y + rest.height >= floor - 40, `on the tab bar: ${rest.y + rest.height} for ${floor}`);
        const name = page.getByLabel("Display name");
        await name.tap();
        await name.fill(`Otto ${pose.name}`);
        await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue("--keyboard-inset").trim() !== "" && getComputedStyle(document.documentElement).getPropertyValue("--keyboard-inset").trim() !== "0px");
        await page.waitForTimeout(100);
        // The button is whole and on top, above the keyboard's top edge, without scrolling.
        const go = page.getByRole("button", { name: "Agree and join" });
        const box = await go.boundingBox();
        const visible = pose.viewport.height - pose.keyboard;
        assert.ok(box && box.y >= 0 && box.y + box.height <= visible && box.y + box.height >= visible - 40, `just above the keyboard (${JSON.stringify(box)}, keyboard from ${visible})`);
        const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.textContent, [box.x + box.width / 2, box.y + box.height / 2]);
        assert.equal(hit, "Agree and join", "nothing over it");
        // The name being typed stays in view, above the risen bar.
        const field = await name.boundingBox();
        const bar = await page.locator(".social-join-foot").boundingBox();
        assert.ok(field.y >= 0 && field.y + field.height <= bar.y, `the name above the bar (${field.y + field.height} vs ${bar.y})`);
        assert.equal(await name.evaluate((el) => el === document.activeElement), true, "still typing in it");
        // Everything above the bar can still be scrolled clear of it and of the keyboard: at the end of the scroll, the rules link too.
        const link = page.getByRole("button", { name: "Read the community rules" });
        await page.evaluate(() => document.querySelectorAll(".shell, .shell-main").forEach((el) => el.scrollTo({ top: el.scrollHeight })));
        await page.waitForTimeout(100);
        const foot = await page.locator(".social-join-foot").boundingBox();
        const linkBox = await link.boundingBox();
        assert.ok(linkBox.y + linkBox.height <= foot.y, "the rules link scrolls out from under the bar");
        if (pose.name === "iphone") {
          // What it looks like, the keyboard drawn in where it would be.
          await page.evaluate((k) => {
            const kb = document.createElement("div");
            kb.id = "e2e-keyboard";
            kb.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:${k}px;background:#c9ccd3;z-index:99`;
            document.body.append(kb);
          }, pose.keyboard);
          await go.scrollIntoViewIfNeeded();
          await shots(page, "join-keyboard", page, pose.viewport);
          await page.evaluate(() => document.getElementById("e2e-keyboard")?.remove());
        }
        const at = await go.boundingBox();
        await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
        await page.waitForURL(`${APP}/community`);
        await page.waitForSelector(FEED_READY);
        assert.equal((await db.query(`SELECT display_name FROM social_profiles WHERE player_id = $1`, [otto])).rows[0]?.display_name, `Otto ${pose.name}`, "joined in one step, with the name as changed");
        assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue("--keyboard-inset")), "", "the keyboard's room goes with the screen");
        assert.deepEqual(problems, []);
      } finally {
        await context.close();
      }
    }
  });

  test("APP63P · a post's photo: at its own shape, never cropped, its room kept before it loads and capped on a phone; a tap opens it full screen in the shop's viewer (loaded only then), in the feed and on the post's page; Home's thumbnail opens the post", async () => {
    const { context, token } = await signedIn(PEOPLE.member.email);
    await joinAs(token, "Smash Queen");
    const mia = await idOf(PEOPLE.member.email);
    const clubId = (await call("GET", "/social/me", token)).json.clubs[0].id;
    const url = `https://img.example/feed-${Date.now().toString(36)}.svg`;
    const words = `Club night, the whole court ${Date.now().toString(36)}`;
    // A tall photo (2:3) from the photo store, approved, on a post of Mia's.
    const photo = (await db.query(`INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes) VALUES (1, $1, 'social', 'approved', $2, $2, $2, 600, 900, 1000) RETURNING id`, [mia, url])).rows[0].id;
    const post = (await db.query(`INSERT INTO social_posts (author_id, club_id, kind, body, photo_id, state) VALUES ($1, $2, 'photo', $3, $4, 'visible') RETURNING id`, [mia, clubId, words, photo])).rows[0].id;
    // The photo arrives late, so the room it keeps before it loads can be measured.
    let release;
    const late = new Promise((r) => (release = r));
    await context.route("https://img.example/**", async (route) => {
      await late;
      return route.fulfill({ status: 200, contentType: "image/svg+xml", headers: { "access-control-allow-origin": "*" }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900"><rect width="600" height="900" fill="#2a7"/><rect y="860" width="600" height="40" fill="#a72"/></svg>` });
    });
    const page = await context.newPage();
    const problems = watch(page);
    const requested = [];
    page.on("request", (r) => requested.push(r.url()));
    try {
      await page.goto(`${APP}/community`);
      await page.waitForSelector(FEED_READY);
      const card = postCard(page, words);
      const opener = card.getByRole("button", { name: "Open Smash Queen's photo full screen" });
      await opener.scrollIntoViewIfNeeded();
      const before = await opener.boundingBox();
      release();
      await page.waitForFunction((u) => [...document.querySelectorAll(".social-photo")].some((i) => i.src === u && i.complete && i.naturalWidth > 0), url);
      const after = await opener.boundingBox();
      assert.ok(Math.abs(before.height - after.height) < 1 && Math.abs(before.width - after.width) < 1, `no shift when it loads: ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
      assert.ok(Math.abs(after.width / after.height - 600 / 900) < 0.01, `its own shape: ${after.width} × ${after.height}`);
      assert.ok(after.height <= Math.min(PHONE.height * 0.7, 512) + 1, `capped on a phone: ${after.height}`);
      const img = card.locator(".social-photo");
      const shown = await img.boundingBox();
      assert.ok(Math.abs(shown.height - after.height) < 1 && Math.abs(shown.width - after.width) < 1, "the whole photo, nothing cut off");
      assert.ok(await opener.locator(".photo-expand").count(), "the shop's expand mark");
      await card.scrollIntoViewIfNeeded();
      await shots(page, "feed-photo", card);

      // Full screen: the viewer's code only now; Escape closes and focus goes back to the photo.
      assert.equal(requested.some((u) => /PhotoViewer/.test(u)), false, "not loaded with the feed");
      await opener.click();
      const viewer = page.locator("dialog.photo-viewer[open]");
      await viewer.waitFor();
      assert.equal(requested.some((u) => /PhotoViewer/.test(u)), true);
      assert.equal(await viewer.getAttribute("aria-label"), "Photo by Smash Queen");
      await viewer.getByRole("button", { name: "Zoom in" }).click();
      await page.waitForFunction(() => document.querySelector(".viewer-slide img").style.transform.includes("scale(2.5)"));
      await viewer.getByRole("button", { name: "Zoom out" }).click();
      await shots(page, "feed-photo-viewer");
      await page.keyboard.press("Escape");
      await viewer.waitFor({ state: "detached" });
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Open Smash Queen's photo full screen");

      // The post's own page: the same.
      await page.goto(`${APP}/community/posts/${post}`);
      await page.waitForSelector(FEED_READY);
      await page.getByRole("button", { name: "Open Smash Queen's photo full screen" }).click();
      await viewer.waitFor();
      await viewer.getByRole("button", { name: "Close" }).click();
      await viewer.waitFor({ state: "detached" });

      // Home's card: the thumbnail is part of the post's entry, and opens the post.
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      const entry = page.locator(".feed-preview .feed-post", { hasText: words });
      await entry.locator(".feed-thumb").click();
      await page.waitForURL(`${APP}/community/posts/${post}`);
      await page.getByRole("button", { name: "Open Smash Queen's photo full screen" }).waitFor();
      assert.deepEqual(problems.filter((p) => !/Failed to load resource/i.test(p)), []);
    } finally {
      await db.query(`DELETE FROM social_posts WHERE id = $1`, [post]);
      await db.query(`DELETE FROM player_photos WHERE id = $1`, [photo]);
      await context.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
    }
  });

  test("APP64 · posting: a length counted as the server counts it; write a post, open it on its own page, comment and delete the comment, kudos (counted on the server), delete it", async () => {
    const { context, token } = await signedIn(PEOPLE.member.email);
    try {
      await joinAs(token, "Smash Queen");
      const page = await context.newPage();
      const problems = watch(page);
      await page.goto(`${APP}/community`);
      await page.waitForSelector(FEED_READY);
      const box = page.getByLabel("Share something");
      const post = page.getByRole("button", { name: "Post", exact: true });
      // 501 shuttlecocks are 501 characters (not 1,002 UTF-16 units): one too many, and Post waits.
      await box.fill("🏸".repeat(501));
      await page.getByText("1 too many").waitFor();
      assert.equal(await post.isDisabled(), true);
      await box.fill("🏸".repeat(500));
      await page.getByText("0 left").waitFor();
      assert.equal(await post.isEnabled(), true, "500 of them fit");

      const words = `Friday's doubles went to three games ${Date.now()}`;
      await box.fill(words);
      await post.click();
      const card = postCard(page, words);
      await card.waitFor();
      await card.getByRole("link", { name: "Smash Queen" }).waitFor();
      const id = Number((await card.getAttribute("id")).replace("post-", ""));
      assert.equal((await db.query(`SELECT state FROM social_posts WHERE id = $1`, [id])).rows[0].state, "visible");

      // Kudos refused (the server down for a moment): shown at once, then put back, and said.
      const kudos = card.getByRole("button", { name: /^Give kudos/ });
      const kudosUrl = `${api}/social/posts/${id}/kudos`;
      await page.route(kudosUrl, (route) => (route.request().method() === "PUT" ? route.fulfill({ status: 503, headers: { ...CORS, "content-type": "application/json" }, body: '{"error":"unavailable"}' }) : route.fallback()));
      await kudos.click();
      await card.getByRole("alert").filter({ hasText: "Your kudos didn't go through. Try again." }).waitFor();
      assert.equal(await kudos.getAttribute("aria-pressed"), "false", "put back");
      assert.equal((await kudos.textContent()).trim(), "0");
      await page.unroute(kudosUrl);

      // Kudos: pressed, counted, and kept on the server.
      await kudos.click();
      await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute("aria-pressed") === "true", `#post-${id} .social-kudos`);
      await page.waitForFunction((sel) => document.querySelector(sel)?.textContent?.trim() === "1", `#post-${id} .social-kudos`);
      const kudosRows = async () => (await db.query(`SELECT count(*)::int AS n FROM social_kudos WHERE post_id = $1 AND player_id = $2`, [id, await idOf(PEOPLE.member.email)])).rows[0].n;
      for (let i = 0; i < 20 && (await kudosRows()) !== 1; i++) await page.waitForTimeout(100);
      assert.equal(await kudosRows(), 1, "the server counts it");
      assert.equal((await call("GET", `/social/posts/${id}`, token)).json.post.kudos, 1);

      // "See your post": its own page, comments open. A comment, then deleting it.
      await page.getByRole("status").getByRole("link", { name: "See your post" }).click();
      await page.waitForURL(`${APP}/community/posts/${id}`);
      await page.waitForSelector(FEED_READY);
      assert.equal(await page.title(), "Community · Luvallplay");
      const single = postCard(page, words);
      await single.getByText("No comments yet. Be the first to say well played.").waitFor();
      await single.getByLabel("Add a comment").fill("Good games, all of you");
      await single.getByRole("button", { name: "Send" }).click();
      const comment = single.locator(".social-comment", { hasText: "Good games, all of you" });
      await comment.waitFor();
      await single.getByRole("button", { name: "1 comment" }).waitFor();
      const commentRow = async () => (await db.query(`SELECT state FROM social_comments WHERE post_id = $1 AND body = 'Good games, all of you'`, [id])).rows[0]?.state;
      assert.equal(await commentRow(), "visible");
      await comment.getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
      await comment.waitFor({ state: "detached" });
      await single.getByRole("button", { name: "Comment", exact: true }).waitFor();
      assert.equal(await commentRow(), "removed");

      // Back in the feed: delete the post.
      await page.locator(".shell-head").getByRole("link", { name: "Back to Community" }).click();
      await page.waitForSelector(FEED_READY);
      await card.getByRole("button", { name: "More actions" }).click();
      assert.equal(await page.getByRole("menuitem", { name: "Report" }).count(), 0, "nobody reports their own post");
      await page.getByRole("menuitem", { name: "Delete" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
      await card.waitFor({ state: "detached" });
      await page.getByRole("status").filter({ hasText: "Deleted." }).waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Community", "focus goes to the page's heading, not the page");
      assert.equal((await db.query(`SELECT state FROM social_posts WHERE id = $1`, [id])).rows[0]?.state ?? "gone", "removed");
      await page.reload();
      await page.waitForSelector(FEED_READY);
      assert.equal(await postCard(page, words).count(), 0, "still gone after a reload");
      // Its page now reads as any missing post's.
      await page.goto(`${APP}/community/posts/${id}`);
      await page.getByRole("heading", { name: "This post isn't available." }).waitFor();
      // The browser logs the refused kudos (503) and the deleted post's 404: those are the answers.
      problems.splice(0, problems.length, ...problems.filter((p) => !/status of (404|503)/.test(p)));
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });

  test("APP65 · reporting a post takes two taps (twice is done, not an error); blocking its author takes their posts out of the feed and focus to the heading; Settings lists them when asked, with the safety contact; blocking from a profile says so there", async () => {
    const mia = await signedIn(PEOPLE.member.email);
    const pete = await signedIn(PEOPLE.player.email);
    try {
      const miaProfile = await joinAs(mia.token, "Smash Queen");
      await joinAs(pete.token, "Pete the Smash");
      const words = `Selling my old racket, message me ${Date.now()}`;
      const older = `Who's up for Tuesday? ${Date.now()}`;
      await postAs(mia.token, older);
      const post = await postAs(mia.token, words);

      const page = await pete.context.newPage();
      const problems = watch(page);
      await page.goto(`${APP}/community`);
      await page.waitForSelector(FEED_READY);
      const card = postCard(page, words);
      await card.waitFor();
      await card.getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: "Report" }).click();
      const sheet = page.getByRole("dialog", { name: "Report this post" });
      // Tap one: the reason. Tap two: send (the details are optional).
      await sheet.getByRole("button", { name: "Spam or advertising" }).click();
      await sheet.getByRole("button", { name: "Send report" }).click();
      await sheet.getByRole("status").filter({ hasText: "Thanks. We aim to have a moderator look at it within 24 hours." }).waitFor();
      const reports = async () => (await db.query(`SELECT reason, queue, details_sealed FROM content_reports WHERE target_type = 'post' AND target_id = $1 AND reporter_id = $2`, [post.id, await idOf(PEOPLE.player.email)])).rows;
      assert.deepEqual(await reports(), [{ reason: "spam", queue: "club", details_sealed: null }]);

      // The same report again (a second thought, a double tap): taken as done, still one report.
      await sheet.getByRole("button", { name: "Close" }).click();
      await card.getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: "Report" }).click();
      await sheet.getByRole("button", { name: "Spam or advertising" }).click();
      await sheet.getByRole("button", { name: "Send report" }).click();
      await sheet.getByRole("status").filter({ hasText: "Thanks. We aim to have a moderator look at it within 24 hours." }).waitFor();
      assert.equal(await sheet.getByRole("alert").count(), 0, "no error");
      assert.equal((await reports()).length, 1);

      // Then block her, from the same sheet: said plainly first.
      await sheet.getByRole("button", { name: "Block Smash Queen too" }).click();
      const confirm = page.getByRole("dialog", { name: "Block Smash Queen?" });
      await confirm.getByText(/They aren't told/).waitFor();
      await confirm.getByRole("button", { name: "Block", exact: true }).click();
      await page.getByRole("status").filter({ hasText: "Smash Queen is blocked." }).waitFor();
      await card.waitFor({ state: "detached" });
      await page.waitForFunction(() => document.activeElement?.tagName === "H1" && document.activeElement.textContent === "Community");
      assert.equal(await postCard(page, older).count(), 0, "every post of hers left the feed");
      await page.reload();
      await page.waitForSelector(FEED_READY);
      assert.equal(await postCard(page, words).count() + (await postCard(page, older).count()), 0, "and stays out");
      const feed = (await call("GET", "/social/feed", pete.token)).json.posts;
      assert.ok(!feed.some((p) => p.author.publicId === miaProfile.publicId), "the server agrees");
      assert.deepEqual(problems, []);
      // Her page reads as nobody's (the browser logs its 404, which is the answer).
      await page.goto(`${APP}/community/people/${miaProfile.publicId}`);
      await page.getByText("This profile isn't available.").waitFor();
      problems.length = 0;

      // Settings: the person blocked (asked for only when opened), Unblock, and where to report a safety concern.
      const askedBlocks = [];
      page.on("request", (r) => {
        if (/\/moderation\/blocks$/.test(r.url()) && r.method() === "GET") askedBlocks.push(r.url());
      });
      await page.goto(`${APP}/profile`);
      const blocked = page.locator("section.card", { has: page.getByRole("heading", { name: "Blocked people" }) });
      const show = blocked.getByRole("button", { name: "Show the people you blocked" });
      await show.waitFor();
      assert.equal(await show.getAttribute("aria-expanded"), "false");
      await page.waitForTimeout(300);
      assert.deepEqual(askedBlocks, [], "the list isn't asked for until it is opened");
      await show.click();
      assert.equal(await blocked.getByRole("button", { name: "Hide the list" }).getAttribute("aria-expanded"), "true");
      await blocked.getByText("Smash Queen").waitFor();
      assert.equal(askedBlocks.length, 1);
      const safety = page.locator("section.card", { has: page.getByRole("heading", { name: "Report a safety concern" }) });
      assert.equal(await safety.getByRole("link", { name: "Email safety@e2e.test" }).getAttribute("href"), "mailto:safety@e2e.test");
      await blocked.getByRole("button", { name: "Unblock" }).click();
      await blocked.getByRole("status").filter({ hasText: "Smash Queen is unblocked." }).waitFor();
      await blocked.getByText("You haven't blocked anyone.").waitFor();
      assert.ok((await call("GET", "/social/feed", pete.token)).json.posts.some((p) => p.id === post.id), "her posts are back for him");
      assert.deepEqual(problems, []);

      // Blocking from her page: the page says so as its heading (focus there), not "isn't available".
      await page.goto(`${APP}/community/people/${miaProfile.publicId}`);
      await page.waitForSelector(FEED_READY);
      await page.locator(".social-profile").getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: "Block Smash Queen" }).click();
      await page.getByRole("dialog", { name: "Block Smash Queen?" }).getByRole("button", { name: "Block", exact: true }).click();
      const done = page.getByRole("heading", { name: "You blocked Smash Queen.", level: 1 });
      await done.waitFor();
      await page.waitForFunction(() => document.activeElement?.textContent === "You blocked Smash Queen.");
      assert.equal(await page.getByText("This profile isn't available.").count(), 0);
      assert.equal((await call("DELETE", `/moderation/blocks/${miaProfile.publicId}`, pete.token)).status, 200);
    } finally {
      await mia.context.close();
      await pete.context.close();
    }
  });

  test("APP62 · a report from the app waits in Admin → Moderation; Hide takes the post out of the feed, and the action is logged", async () => {
    const mia = await signedIn(PEOPLE.member.email);
    const pete = await signedIn(PEOPLE.player.email);
    const owner = await signedIn(PEOPLE.owner.email, { viewport: { width: 1200, height: 900 } });
    try {
      await joinAs(mia.token, "Smash Queen");
      await joinAs(pete.token, "Pete the Smash");
      const words = `Cheap shuttles, DM me ${Date.now()}`;
      const post = await postAs(mia.token, words);

      const page = await pete.context.newPage();
      await page.goto(`${APP}/community`);
      await page.waitForSelector(FEED_READY);
      const card = postCard(page, words);
      await card.getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: "Report" }).click();
      const sheet = page.getByRole("dialog", { name: "Report this post" });
      await sheet.getByRole("button", { name: "Spam or advertising" }).click();
      await sheet.getByLabel("Anything the moderator should know? (optional)").fill("Selling in the club feed");
      await sheet.getByRole("button", { name: "Send report" }).click();
      await sheet.getByRole("status").waitFor();
      await sheet.getByRole("button", { name: "Close" }).click();
      const reportId = Number((await db.query(`SELECT id FROM content_reports WHERE target_type = 'post' AND target_id = $1 AND status = 'open'`, [post.id])).rows[0].id);

      // The club's owner, on the website's admin (a fresh session, so no code screen).
      await owner.context.addCookies([{ name: "tw_player", value: owner.token, url: env.base }]);
      const admin = await owner.context.newPage();
      admin.on("dialog", (d) => d.accept());
      assert.equal((await admin.goto(`${env.base}/admin/moderation`)).status(), 200);
      const row = admin.locator("tr", { hasText: words });
      await row.waitFor();
      assert.match(await row.innerText(), /Spam/);
      assert.ok((await row.innerHTML()).includes("Selling in the club feed"), "the reporter's words, for the moderator");
      await row.getByRole("button", { name: "Hide" }).click();
      await admin.getByText("Hidden from every feed.").waitFor();

      await page.reload();
      await page.waitForSelector(FEED_READY);
      assert.equal(await postCard(page, words).count(), 0, "the post left the reporter's feed");
      assert.equal((await db.query(`SELECT state FROM social_posts WHERE id = $1`, [post.id])).rows[0].state, "hidden");
      const ownerId = await idOf(PEOPLE.owner.email);
      const logged = (await db.query(`SELECT actor_id, target_type, target_id::int AS target_id, action FROM moderation_actions WHERE report_id = $1`, [reportId])).rows;
      assert.deepEqual(logged, [{ actor_id: ownerId, target_type: "post", target_id: post.id, action: "hide" }]);
      assert.equal((await db.query(`SELECT status FROM content_reports WHERE id = $1`, [reportId])).rows[0].status, "actioned");

      // The author still sees her own post, and why.
      const hers = await mia.context.newPage();
      await hers.goto(`${APP}/community`);
      await hers.waitForSelector(FEED_READY);
      await postCard(hers, words).getByText("A moderator hid this. Only you can see it.").waitFor();
    } finally {
      await mia.context.close();
      await pete.context.close();
      await owner.context.close();
    }
  });

  test("APP66 · Social off for the club: no Community highlights on Home, only the safety contact in Settings, no Social after a game, none of its code downloaded, no Social request, and its addresses land on Home", async () => {
    const { context, token } = await signedIn(PEOPLE.member.email);
    await joinAs(token, "Smash Queen");
    await db.query(`UPDATE tenant_modules SET enabled = FALSE WHERE tenant_id = 1 AND module_id = 'social'`);
    try {
      const page = await context.newPage();
      const problems = watch(page);
      const asked = [];
      const code = [];
      page.on("request", (r) => {
        if (/\/api\/v1\/app\/(social|moderation)\//.test(r.url())) asked.push(r.url());
        // Social's own chunks (the card, the Arena's line, the pages): nobody without Social downloads them. Settings' part is
        // not among them: it holds "Report a safety concern", which every member has (below).
        if (/\/assets\/(FeedPreview|SharedToFeed|SocialProfile|PostPage|JoinSocial|Feed|PostCard)-[\w-]+\.js$/.test(r.url())) code.push(r.url());
      });
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      // Home's highlights hold Community's (APP67 shows them with Social on): here they aren't there at all. Social off
      // is known from the club's config, so once Home is drawn (its Next up block) the highlights have decided.
      await page.locator(".home-lead").waitFor();
      await page.waitForLoadState("networkidle");
      assert.equal(await page.locator("section.feed-preview").count(), 0, "no Community highlights");
      assert.equal(await page.getByRole("heading", { name: "Community highlights" }).count(), 0, "not even their heading");
      assert.equal(await page.locator('a[href^="/community"]').count(), 0, "no way into the club feed on Home");
      await page.goto(`${APP}/profile`);
      await page.waitForSelector("text=Signed in as");
      // The published way to raise a safety concern is there for every member (Arena notes, pair names and photos exist
      // in every club); Blocked people is Social's and the Marketplace's.
      await page.getByRole("heading", { name: "Report a safety concern" }).waitFor();
      assert.equal(await page.getByRole("heading", { name: "Blocked people" }).count(), 0, "Blocked people");
      await page.goto(`${APP}/arena`);
      await page.waitForSelector('[data-screen="nav_arena"][data-state="ready"]');
      // Home, Settings and the Arena fetched none of Social's code (its addresses below load their own page's chunk, then go Home).
      assert.deepEqual(code, [], "nor downloads Social's code");
      for (const p of ["/community", "/community/join", "/community/rules", "/community/people/AAAAAAAAAAAA"]) {
        await page.goto(`${APP}${p}`);
        await page.waitForURL(`${APP}/home`);
        await page.waitForSelector(ME_READY);
      }
      assert.deepEqual(asked, [], "the app never asks a Social endpoint");
      assert.equal((await call("GET", "/social/me", token)).status, 404, "and the server answers module_off");
      assert.deepEqual(problems, []);
    } finally {
      await db.query(`UPDATE tenant_modules SET enabled = TRUE WHERE tenant_id = 1 AND module_id = 'social'`);
      await context.close();
    }
  });

  test("APP68 · one post on its own page: Home's Community highlights (a post that tags me) open it with its comments; out of sight it reads as missing. Editing your profile: problems said under their field, then saved", async () => {
    const mia = await signedIn(PEOPLE.member.email);
    const pete = await signedIn(PEOPLE.player.email);
    try {
      const profile = await joinAs(mia.token, "Smash Queen");
      await joinAs(pete.token, "Pete the Smash");
      const words = `Net drills on Thursday ${Date.now()}`;
      // Home highlights the posts that involve the person: Pete's tags Mia.
      const post = await postAs(pete.token, `${words} with @{${profile.publicId}}`);

      const page = await mia.context.newPage();
      const problems = watch(page);
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      const card = page.getByTestId("feed-preview");
      const line = card.getByRole("link", { name: new RegExp(words) });
      assert.equal(await line.getAttribute("href"), `/community/posts/${post.id}`);
      // Who wrote it (the tag read as her name), its kudos and comments, and More: the whole of Community.
      assert.match(await line.getAttribute("class"), /feed-post/);
      assert.match(await line.textContent(), /Pete the Smash · just now/);
      assert.match(await line.textContent(), /with @Smash Queen/);
      await line.getByText("0 kudos").waitFor({ state: "attached" });
      assert.equal(await card.getByRole("link", { name: /^More/ }).getAttribute("href"), "/community");
      await line.click();
      await page.waitForURL(`${APP}/community/posts/${post.id}`);
      await page.waitForSelector(FEED_READY);
      const single = postCard(page, words);
      await single.getByText("No comments yet. Be the first to say well played.").waitFor();
      assert.equal(await single.getByRole("button", { name: "Comment", exact: true }).getAttribute("aria-expanded"), "true", "its comments are open");

      // Hidden by a moderator: the same page as an id nobody has, and as a malformed one.
      await db.query(`UPDATE social_posts SET state = 'hidden' WHERE id = $1`, [post.id]);
      for (const p of [`/community/posts/${post.id}`, "/community/posts/2147483000", "/community/posts/abc"]) {
        await page.goto(`${APP}${p}`);
        await page.getByRole("heading", { name: "This post isn't available.", level: 1 }).waitFor();
        // (The page's own link: the top bar's Back says the same.)
        await page.locator("main").getByRole("link", { name: "Back to Community" }).waitFor();
      }
      problems.splice(0, problems.length, ...problems.filter((p) => !/status of 404/.test(p)));

      // Her own page: Edit profile. An empty name and a bio past 160 characters are each said where they are.
      await page.goto(`${APP}/community/people/${profile.publicId}`);
      await page.waitForSelector(FEED_READY);
      await page.getByRole("button", { name: "Edit profile" }).click();
      const form = page.locator("form.social-edit");
      await form.getByLabel("Display name").fill("   ");
      await form.getByLabel("About you (optional)").fill("ä".repeat(161));
      await form.getByText("1 too many").waitFor();
      await form.getByRole("button", { name: "Save" }).click();
      const name = form.getByLabel("Display name");
      await page.waitForFunction(() => document.activeElement?.getAttribute("aria-invalid") === "true");
      assert.equal(await name.getAttribute("aria-invalid"), "true");
      assert.match(await name.evaluate((el) => [...el.getAttribute("aria-describedby").split(" ")].map((id) => document.getElementById(id)?.textContent).join(" | ")), /Choose a display name\./);
      assert.equal(await form.getByLabel("About you (optional)").getAttribute("aria-invalid"), "true");
      await form.getByText("That's too long.").waitFor();
      assert.equal((await db.query(`SELECT display_name FROM social_profiles WHERE public_id = $1`, [profile.publicId])).rows[0].display_name, "Smash Queen", "nothing sent");

      await name.fill("Smash Queen");
      await form.getByLabel("About you (optional)").fill("Lefty. Likes the net.");
      await form.getByLabel("Everyone in Luvallplay").check();
      await form.getByRole("button", { name: "Save" }).click();
      await page.getByRole("status").filter({ hasText: "Saved." }).waitFor();
      await page.getByText("Lefty. Likes the net.").waitFor();
      await page.getByText("Who sees your posts: Everyone in Luvallplay").waitFor();
      const row = (await db.query(`SELECT display_name, bio, visibility FROM social_profiles WHERE public_id = $1`, [profile.publicId])).rows[0];
      assert.deepEqual(row, { display_name: "Smash Queen", bio: "Lefty. Likes the net.", visibility: "everyone" });
      assert.deepEqual(problems, []);
    } finally {
      await call("PATCH", "/social/me", mia.token, { bio: null, visibility: "club" });
      await mia.context.close();
      await pete.context.close();
    }
  });

  test("APP69 · suspended while the feed is open: the next read says so, with the way to Settings; and a club whose config can't be read gives Try again, not a skeleton for ever", async () => {
    const mia = await signedIn(PEOPLE.member.email);
    const miaId = await idOf(PEOPLE.member.email);
    try {
      await joinAs(mia.token, "Smash Queen");
      const page = await mia.context.newPage();
      await page.goto(`${APP}/community`);
      await page.waitForSelector(FEED_READY);
      await db.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'social', 'e2e')`, [miaId]);
      await page.getByRole("button", { name: "Refresh" }).click();
      await page.waitForSelector('[data-screen="nav_community"][data-state="suspended"]');
      await page.getByRole("heading", { name: "Your Community access is paused" }).waitFor();
      const body = await page.locator('[data-state="suspended"] p').first().textContent();
      assert.doesNotMatch(body, /still report/, "it doesn't promise what the closed pages can't do");
      assert.match(body, /safety@e2e\.test/);
      await page.getByRole("link", { name: "Blocked people and safety, in Settings" }).click();
      await page.waitForURL(`${APP}/profile#blocked-people`);
      await page.getByRole("heading", { name: "Blocked people" }).waitFor();
      await page.getByRole("heading", { name: "Report a safety concern" }).waitFor();
    } finally {
      await db.query(`INSERT INTO player_suspensions (player_id, action, scope, reason_code) VALUES ($1, 'unsuspend', 'social', 'e2e')`, [miaId]);
      await mia.context.close();
    }

    // Two clubs, and the one with Social can't be read (the other has no Social): a deep link to the
    // feed says so with Try again (with one club the shell itself waits for the club), then the feed.
    const again = await signedIn(PEOPLE.member.email);
    try {
      await withSecondClub(again.context);
      const base = await realConfig();
      await serveJson(again.context, `${api}/clubs/harbour-smash/config`, async () => ({ ...base, club: { ...base.club, slug: "harbour-smash", name: "Harbour Smash" }, modules: base.modules.filter((m) => m !== "social" && m !== "moderation") }));
      let fail = true;
      await again.context.route(`${api}/clubs/three-wolves/config`, (route) => (fail && route.request().method() !== "OPTIONS" ? route.fulfill({ status: 503, headers: { ...CORS, "content-type": "application/json" }, body: '{"error":"unavailable"}' }) : route.fallback()));
      const page = await again.context.newPage();
      await page.goto(`${APP}/community`);
      const retry = page.locator('[data-screen="nav_community"][data-state="error"]').getByRole("button", { name: "Try again" });
      await retry.waitFor({ timeout: 20000 });
      fail = false;
      await retry.click();
      await page.waitForSelector(FEED_READY);
    } finally {
      await again.context.close();
    }
  });

  test("APP70 · the store review demo: the seed's demo account signs in by email code, finds Community on Home, joins, sees the seeded posts and match results, reports a post and blocks its author", async () => {
    // The seed, run as an operator runs it (scripts/db/seed-review-demo.mjs): on a copy only, so the copy marker first.
    const seedEnv = { ...process.env, POSTGRES_URL: env.dbUrl, PRODUCTION_DATABASE_HOSTS: "ep-shiny-rain-a76n3kg6.ap-southeast-2.aws.neon.tech", SOCIAL_PILOT_TENANTS: "" };
    for (const k of ["VERCEL_ENV", "TENANT_SCOPE", "APP_DATABASE_URL"]) delete seedEnv[k];
    const runSeed = (...args) => {
      const r = spawnSync(process.execPath, ["--no-warnings", "--import", "./tests/register.mjs", "scripts/db/seed-review-demo.mjs", ...args], { cwd: WEB_DIR, encoding: "utf8", env: seedEnv });
      assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
      return r.stdout;
    };
    const DEMO = "app.reviewer@review.example";
    await db.query(`INSERT INTO player_settings (key, value) VALUES ('database_copy', 'e2e harness, APP70') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
    const context = await browser.newContext({ viewport: PHONE, serviceWorkers: "block" });
    let review;
    try {
      const out = runSeed("--apply");
      const clubId = (await db.query(`SELECT id FROM tenants WHERE slug = 'review-demo'`)).rows[0].id;
      assert.match(out, new RegExp(`SOCIAL_PILOT_TENANTS=${clubId}\\b`), "the setting the review deployment needs");
      // The review deployment: the same build and database, serving the demo club (a deployment answers for its own
      // club only), with Social on for it through the pilot list. The app's API calls go there.
      const { startSecondServer } = await import(path.join(WEB_DIR, "scripts/e2e/env.mjs"));
      review = await startSecondServer(env.serverEnv, { TENANT_SLUG: "review-demo", CLUB_SETTINGS_SOURCE: "database", SOCIAL_PILOT_TENANTS: String(clubId) });
      await context.route(new RegExp(`^${env.base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/api/v1/app/`), async (route) => {
        const response = await route.fetch({ url: route.request().url().replace(env.base, review.base) });
        return route.fulfill({ response });
      });

      // Signing in as the review notes say: the address, then the code from the email.
      const page = await context.newPage();
      const problems = watch(page);
      await page.goto(`${APP}/signin`);
      await page.getByLabel("Email").fill(DEMO);
      await page.getByRole("button", { name: "Send my code" }).click();
      await page.waitForSelector("text=Check your email");
      let code;
      for (let i = 0; i < 40 && !code; i++) {
        const { mail } = await (await fetch(`${review.base}/api/dev/outbox?to=${encodeURIComponent(DEMO)}`)).json();
        code = mail.at(-1) && `${mail.at(-1).subject} ${mail.at(-1).text}`.match(/\b(\d{6})\b/)?.[1];
        if (!code) await new Promise((r) => setTimeout(r, 250));
      }
      assert.ok(code, "the code was emailed (captured, never sent)");
      await page.getByLabel("6-digit code").fill(code);
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.waitForURL(`${APP}/home`);
      await page.waitForSelector(ME_READY);

      // Home → Community highlights: not joined yet, so one sentence and Join.
      const card = page.locator(".home-highlights section.feed-preview");
      await card.getByRole("heading", { name: "Community highlights" }).waitFor();
      await card.getByText("Share your games with your club, and with players in other clubs when you choose.").waitFor();
      await card.getByRole("link", { name: "Join" }).click();
      await page.waitForURL(`${APP}/community/join`);
      assert.equal(await page.getByLabel("Display name").inputValue(), "App R.");
      // One step: the name as it is, and "Agree and join".
      await page.getByRole("button", { name: "Agree and join" }).click();
      await page.waitForURL(`${APP}/community`);
      await page.waitForSelector(FEED_READY);

      // The seeded feed: the members' posts, a match result with its score, comments and kudos.
      const water = "Left a blue water bottle at the hall on Tuesday. Has anyone seen it?";
      await postCard(page, water).waitFor();
      await postCard(page, "Anyone keen for doubles drills before club night on Thursday?").waitFor();
      await postCard(page, "21–15").first().waitFor();
      assert.ok((await page.locator("article.social-post").count()) >= 6, "a feed with something in it");
      await page.getByRole("button", { name: /^\d+ comments?$/ }).first().waitFor();

      // Report: the ⋯ menu on a post, the sheet with its reasons, sent.
      const card2 = postCard(page, water);
      await card2.getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: "Report" }).click();
      const sheet = page.getByRole("dialog", { name: "Report this post" });
      await sheet.getByRole("button", { name: "Spam or advertising" }).click();
      await sheet.getByRole("button", { name: "Send report" }).click();
      await sheet.getByRole("status").filter({ hasText: "Thanks. We aim to have a moderator look at it within 24 hours." }).waitFor();
      const demoId = (await db.query(`SELECT id FROM players WHERE email = $1 AND deleted_at IS NULL`, [DEMO])).rows[0].id;
      const reports = (await db.query(`SELECT reason, queue, club_id FROM content_reports WHERE reporter_id = $1`, [demoId])).rows;
      assert.deepEqual(reports, [{ reason: "spam", queue: "club", club_id: clubId }], "in the demo club's own queue");

      // Block: from the same sheet; every post of hers leaves the feed.
      await sheet.getByRole("button", { name: "Block Aroha K too" }).click();
      await page.getByRole("dialog", { name: "Block Aroha K?" }).getByRole("button", { name: "Block", exact: true }).click();
      await page.getByRole("status").filter({ hasText: "Aroha K is blocked." }).waitFor();
      await card2.waitFor({ state: "detached" });
      const blocks = (await db.query(`SELECT count(*)::int AS n FROM user_blocks b JOIN players p ON p.id = b.blocked_id WHERE b.blocker_id = $1 AND p.email = 'aroha.king@review.example'`, [demoId])).rows[0].n;
      assert.equal(blocks, 1);
      assert.deepEqual(problems, []);
    } finally {
      await context.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
      review?.stop();
      // The seed takes away everything, what the reviewer did with it too.
      runSeed("--remove", "--apply");
      await db.query(`DELETE FROM player_settings WHERE key = 'database_copy'`);
    }
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM players WHERE email LIKE '%@review.example'`)).rows[0].n, 0);
  });

  // ── Community across clubs (migration 0038) ─────────────────────────────
  /**
   * A second club with Community on, Hanoi Smash, and Linh in it only, with a profile for her club: one post shared
   * with everyone and one for her club. Written straight to the database (a member of another club can't be made
   * through this club's API). Returns the two posts' words and a way to take it all away.
   */
  async function hanoiClub() {
    const stamp = Date.now();
    const club = (
      await db.query(
        `INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
         SELECT 'hanoi-smash', 'Hanoi Smash', status, 'VN', 'han', 'Asia/Ho_Chi_Minh', 'VND', languages, sports, payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants WHERE slug = 'three-wolves'
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;
    await db.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES ($1, 'social', TRUE), ($1, 'moderation', TRUE) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = TRUE`, [club]);
    const linh = (await db.query(`INSERT INTO players (email, first_name, last_name) VALUES ('linh.hanoi@e2e.test', 'Linh', 'Hanoi') ON CONFLICT (email) DO UPDATE SET deleted_at = NULL RETURNING id`)).rows[0].id;
    await db.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active') ON CONFLICT (tenant_id, user_id) DO UPDATE SET status = 'active'`, [club, linh]);
    await db.query(
      `INSERT INTO social_profiles (player_id, public_id, display_name, visibility, adult_confirmed_at, rules_version) VALUES ($1, 'HanoiLinh001', 'Linh from Hanoi', 'club', now(), '2026-12')
       ON CONFLICT (player_id) DO UPDATE SET display_name = EXCLUDED.display_name, visibility = 'club'`,
      [linh],
    );
    const shared = `Hello from Hanoi Smash, see you on court ${stamp}`;
    const clubOnly = `Hanoi members only: Friday's courts ${stamp}`;
    await db.query(`INSERT INTO social_posts (author_id, club_id, kind, body, visibility, created_at) VALUES ($1, $2, 'text', $3, 'everyone', clock_timestamp()), ($1, $2, 'text', $4, 'club', clock_timestamp() - interval '1 second')`, [linh, club, shared, clubOnly]);
    const remove = async () => {
      await db.query(`DELETE FROM social_posts WHERE author_id = $1`, [linh]);
      await db.query(`UPDATE tenant_modules SET enabled = FALSE WHERE tenant_id = $1`, [club]);
    };
    return { club, linh, shared, clubOnly, remove };
  }

  test("APP86 · Community: the composer asks who can see the post (My club unless chosen, every time); Everyone is saved as such, shows a globe, and stays the author's to delete", async () => {
    const { context, token } = await signedIn(PEOPLE.member.email);
    try {
      await joinAs(token, "Smash Queen");
      const page = await context.newPage();
      const problems = watch(page);
      await page.goto(`${APP}/community`);
      await page.waitForSelector(FEED_READY);
      await page.getByRole("heading", { name: "Community", level: 1 }).waitFor();
      const composer = page.locator("form.social-composer");
      const who = composer.getByRole("group", { name: "Who can see" });
      const mine = who.getByRole("button", { name: "My club" });
      const all = who.getByRole("button", { name: "Everyone" });
      // My club to start with, said in words: the club's members.
      assert.equal(await mine.getAttribute("aria-pressed"), "true");
      assert.equal(await all.getAttribute("aria-pressed"), "false");
      await composer.getByText("Members of Three Wolves Badminton Club.").waitFor();

      // Everyone: the words change, and the post goes out for everyone.
      const words = `Open courts this Saturday, all clubs welcome ${Date.now()}`;
      await composer.getByLabel("Share something").fill(words);
      await all.click();
      assert.equal(await all.getAttribute("aria-pressed"), "true");
      await composer.getByText("Everyone on Luvallplay who has joined Community.").waitFor();
      await shots(page, "community-composer-everyone");
      await composer.getByRole("button", { name: "Post", exact: true }).click();
      const card = postCard(page, words);
      await card.waitFor();
      const id = Number((await card.getAttribute("id")).replace("post-", ""));
      assert.deepEqual((await db.query(`SELECT visibility, state FROM social_posts WHERE id = $1`, [id])).rows[0], { visibility: "everyone", state: "visible" });
      await card.getByRole("img", { name: "Shared with everyone on Luvallplay" }).waitFor();
      // The choice goes back to My club after posting: the next post is for the club unless chosen again.
      assert.equal(await mine.getAttribute("aria-pressed"), "true");
      const plain = `Just for us: bring a can of shuttles ${Date.now()}`;
      await composer.getByLabel("Share something").fill(plain);
      await composer.getByRole("button", { name: "Post", exact: true }).click();
      const plainCard = postCard(page, plain);
      await plainCard.waitFor();
      const plainId = Number((await plainCard.getAttribute("id")).replace("post-", ""));
      assert.equal((await db.query(`SELECT visibility FROM social_posts WHERE id = $1`, [plainId])).rows[0].visibility, "club");
      assert.equal(await plainCard.getByRole("img", { name: "Shared with everyone on Luvallplay" }).count(), 0, "no globe on a post for the club");
      // A reload starts at My club again: never remembered.
      await page.reload();
      await page.waitForSelector(FEED_READY);
      assert.equal(await page.locator("form.social-composer").getByRole("group", { name: "Who can see" }).getByRole("button", { name: "My club" }).getAttribute("aria-pressed"), "true");

      // Still the author's own: deleting the post shared with everyone works as for any other.
      for (const [postId, text] of [[id, words], [plainId, plain]]) {
        const c = postCard(page, text);
        await c.getByRole("button", { name: "More actions" }).click();
        await page.getByRole("menuitem", { name: "Delete" }).click();
        await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
        await c.waitFor({ state: "detached" });
        assert.equal((await db.query(`SELECT state FROM social_posts WHERE id = $1`, [postId])).rows[0].state, "removed");
      }
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });

  test("APP87 · Community: All (the default) shows another club's post shared with everyone, never its club-only one; My club hides it; the choice is kept on the device and Home's highlights follow it; a comment from here reaches its author", async () => {
    const hanoi = await hanoiClub();
    const { context, token } = await signedIn(PEOPLE.member.email);
    try {
      const profile = await joinAs(token, "Smash Queen");
      // Home highlights only posts that involve the person, so Linh's post for everyone tags Mia: the words' token and
      // the tag row, as the server stores a tag (written here: tagging needs a club the two share, and Linh is in Hanoi
      // Smash only, which the profile checks below rely on).
      const sharedPost = (await db.query(`UPDATE social_posts SET body = body || $2 WHERE author_id = $1 AND body = $3 RETURNING id`, [hanoi.linh, ` @{${profile.publicId}}`, hanoi.shared])).rows[0].id;
      await db.query(`INSERT INTO social_tags (post_id, tagged_id) VALUES ($1, $2)`, [sharedPost, await idOf(PEOPLE.member.email)]);
      const page = await context.newPage();
      const problems = watch(page);
      await page.goto(`${APP}/community`);
      await page.waitForSelector(FEED_READY);
      const filter = page.getByRole("group", { name: "Show posts from" });
      const all = filter.getByRole("button", { name: "All" });
      const mine = filter.getByRole("button", { name: "My club" });
      assert.equal(await all.getAttribute("aria-pressed"), "true", "All to start with");

      // All: Linh's post for everyone, with her club's name and a globe; her name without a link (her profile is for her club).
      const card = postCard(page, hanoi.shared);
      await card.waitFor();
      await card.getByText("Hanoi Smash", { exact: false }).first().waitFor();
      await card.getByRole("img", { name: "Shared with everyone on Luvallplay" }).waitFor();
      await card.getByText("Linh from Hanoi").waitFor();
      assert.equal(await card.getByRole("link", { name: "Linh from Hanoi" }).count(), 0, "no way to a profile that isn't there for her");
      assert.equal(await postCard(page, hanoi.clubOnly).count(), 0, "her club's own post never crosses");
      await card.scrollIntoViewIfNeeded();
      await shots(page, "community-global-post", card, { width: 393, height: 852 });

      // A comment and kudos from Three Wolves: Linh sees both on her post.
      await card.getByRole("button", { name: /^Give kudos/ }).click();
      await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute("aria-pressed") === "true", `${await card.evaluate((el) => `#${el.id}`)} .social-kudos`);
      await card.getByRole("button", { name: "Comment", exact: true }).click();
      await card.getByText("Comments on this post are seen by everyone on Luvallplay who has joined Community.").waitFor();
      await card.getByLabel("Add a comment").fill("Greetings from Three Wolves");
      await card.getByRole("button", { name: "Send" }).click();
      await card.locator(".social-comment", { hasText: "Greetings from Three Wolves" }).waitFor();
      const postId = Number((await card.getAttribute("id")).replace("post-", ""));
      assert.deepEqual(
        (await db.query(`SELECT (SELECT count(*)::int FROM social_kudos WHERE post_id = $1) AS kudos, (SELECT count(*)::int FROM social_comments WHERE post_id = $1 AND state = 'visible') AS comments`, [postId])).rows[0],
        { kudos: 1, comments: 1 },
      );

      // My club: only Three Wolves' posts; the choice stays after a reload.
      await mine.click();
      assert.equal(await mine.getAttribute("aria-pressed"), "true");
      await card.waitFor({ state: "detached" });
      await page.evaluate(() => document.querySelector(".social-scope")?.scrollIntoView({ block: "start" }));
      await shots(page, "community-feed-my-club");
      await page.reload();
      await page.waitForSelector(FEED_READY);
      assert.equal(await page.getByRole("group", { name: "Show posts from" }).getByRole("button", { name: "My club" }).getAttribute("aria-pressed"), "true", "kept on this device");
      assert.equal(await postCard(page, hanoi.shared).count(), 0);

      // Home's Community highlights follow it: My club, nothing from Hanoi (though it tags her); All, Linh's post, named
      // by its club.
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      const homeCard = page.locator(".home-highlights section.feed-preview");
      await homeCard.getByRole("heading", { name: "Community highlights" }).waitFor();
      await homeCard.locator(".feed-posts, p.muted").first().waitFor();
      assert.equal(await homeCard.getByText(hanoi.shared).count(), 0, "My club: not on Home either");
      await page.goto(`${APP}/community`);
      await page.waitForSelector(FEED_READY);
      await page.getByRole("group", { name: "Show posts from" }).getByRole("button", { name: "All" }).click();
      await postCard(page, hanoi.shared).waitFor();
      await page.evaluate(() => document.querySelector(".social-scope")?.scrollIntoView({ block: "start" }));
      await shots(page, "community-feed-all");
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      const entry = page.locator(".home-highlights section.feed-preview").locator(".feed-post", { hasText: hanoi.shared });
      await entry.waitFor();
      await entry.locator(".feed-post-club", { hasText: "Hanoi Smash" }).waitFor();
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
      await hanoi.remove();
    }
  });
});

describe("APP · report and block outside Social (store launch U7, Apple 1.2)", () => {
  const act = async (token, body) => {
    const r = await fetch(`${api}/clubs/three-wolves/arena`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await r.json();
    if (!r.ok) throw new Error(`${body.action}: ${r.status} ${json.error}`);
    return json;
  };
  const pairUp = async (a, b) => {
    const { code } = await act(a, { action: "pair_code" });
    await act(b, { action: "pair_enter", code: code.code });
    await act(a, { action: "pair_respond", accept: true });
  };
  const ARENA_READY = '[data-screen="nav_arena"][data-state="ready"]';
  /** Cora and Adam put a challenge up with these words as its note; its id. */
  const challengeWith = async (cora, adam, note) => {
    await pairUp(cora, adam);
    const posted = await act(cora, { action: "post", days: 3, note });
    return posted.state.mine.find((c) => c.status === "open").id;
  };

  test("APP-R1 · reporting an Arena note takes two taps from its card's ···; it waits in Admin → Moderation, and Hide takes the note off the board", async () => {
    const mia = await signedIn(PEOPLE.member.email);
    const cora = await sessionToken(PEOPLE.coach.email);
    const adam = await sessionToken(PEOPLE.admin.email);
    const owner = await signedIn(PEOPLE.owner.email, { viewport: { width: 1200, height: 900 } });
    let id = 0;
    try {
      const words = `Losers buy the shuttles ${Date.now()}`;
      id = await challengeWith(cora, adam, words);

      const page = await mia.context.newPage();
      const problems = watch(page);
      await page.goto(`${APP}/arena`);
      await page.waitForSelector(ARENA_READY);
      const card = page.locator(`#challenge-${id}`);
      await card.getByText(words).waitFor();
      await card.getByRole("button", { name: "More actions" }).click();
      // Their note and their players; nothing of Mia's own.
      const items = await page.getByRole("menuitem").allTextContents();
      assert.ok(items.includes("Report this note"), items.join(" | "));
      assert.ok(items.some((x) => /^Block Cora/.test(x)) && items.some((x) => /^Block Adam/.test(x)), items.join(" | "));
      await page.getByRole("menuitem", { name: "Report this note" }).click();
      const sheet = page.getByRole("dialog", { name: "Report this note" });
      await sheet.getByRole("button", { name: "Bullying or harassment" }).click();
      await sheet.getByLabel("Anything the moderator should know? (optional)").fill("Mean to beginners");
      await sheet.getByRole("button", { name: "Send report" }).click();
      await sheet.getByRole("status").waitFor();
      await sheet.getByRole("button", { name: "Close" }).click();
      const report = (await db.query(`SELECT id, queue, club_id FROM content_reports WHERE target_type = 'arena_note' AND target_id = $1 AND status = 'open'`, [id])).rows[0];
      assert.ok(report, "the report was taken");
      assert.equal(report.queue, "club", "Moderation is on for the club here: its own queue");

      // The club's owner, on the website's admin (a fresh session, so no code screen).
      await owner.context.addCookies([{ name: "tw_player", value: owner.token, url: env.base }]);
      const admin = await owner.context.newPage();
      admin.on("dialog", (d) => d.accept());
      assert.equal((await admin.goto(`${env.base}/admin/moderation`)).status(), 200);
      const row = admin.locator("tr", { hasText: words });
      await row.waitFor();
      assert.match(await row.innerText(), /Arena note/);
      assert.ok((await row.innerHTML()).includes("Mean to beginners"), "the reporter's words, for the moderator");
      assert.equal(await row.getByRole("button", { name: "Switch off in this club" }).count(), 0, "Social's switch-off isn't offered for an Arena note");
      await row.getByRole("button", { name: "Hide" }).click();
      await admin.getByText("Hidden from every feed.").waitFor();
      assert.equal((await db.query(`SELECT note FROM arena_challenges WHERE id = $1`, [id])).rows[0].note, null);
      assert.deepEqual(
        (await db.query(`SELECT target_type, target_id::int AS target_id, action FROM moderation_actions WHERE report_id = $1`, [report.id])).rows,
        [{ target_type: "arena_note", target_id: id, action: "hide" }],
      );

      // The board the app polls (every 5 s) is the Arena's world, cached for up to 3 s: the note goes at its next read.
      await page.reload();
      await page.waitForSelector(ARENA_READY);
      await page.locator(`#challenge-${id}`).getByText(words).waitFor({ state: "detached", timeout: 15_000 });
      await page.locator(`#challenge-${id}`).waitFor();
      assert.deepEqual(problems, []);
    } finally {
      if (id) await act(cora, { action: "cancel", id }).catch(() => {});
      await mia.context.close();
      await owner.context.close();
    }
  });

  test("APP-R2 · blocking a player from an Arena card hides their pair's note and name from you alone; their card offers Unblock, Settings lists them, and Unblock brings them back", async () => {
    const mia = await signedIn(PEOPLE.member.email);
    const pete = await sessionToken(PEOPLE.player.email);
    const cora = await sessionToken(PEOPLE.coach.email);
    const adam = await sessionToken(PEOPLE.admin.email);
    let id = 0;
    try {
      const words = `Bring your A game ${Date.now()}`;
      id = await challengeWith(cora, adam, words);
      const coraId = (await db.query(`SELECT id FROM players WHERE email = $1`, [PEOPLE.coach.email])).rows[0].id;

      const page = await mia.context.newPage();
      const problems = watch(page);
      await page.goto(`${APP}/arena`);
      await page.waitForSelector(ARENA_READY);
      const card = page.locator(`#challenge-${id}`);
      await card.getByText(words).waitFor();
      await card.getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: /^Block Cora/ }).click();
      const confirm = page.getByRole("dialog", { name: /^Block Cora/ });
      await confirm.getByText("They aren't told.", { exact: false }).waitFor();
      await confirm.getByRole("button", { name: "Block", exact: true }).click();
      await page.getByRole("status").filter({ hasText: /^Cora .* is blocked\.$/ }).waitFor();
      await card.getByText(words).waitFor({ state: "detached" });
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM player_blocks WHERE blocked_id = $1`, [coraId])).rows[0].n, 1);
      // Only from Mia: Pete still sees it.
      const state = await (await fetch(`${api}/clubs/three-wolves/arena`, { headers: { Authorization: `Bearer ${pete}` } })).json();
      assert.equal(state.open.find((c) => c.id === id).note, words);

      // Her card says so (and offers Unblock, when she is on the board to open it).
      const card2 = await (await fetch(`${api}/clubs/three-wolves/players/${coraId}`, { headers: { Authorization: `Bearer ${mia.token}` } })).json();
      assert.equal(card2.card.blocked, true);
      await page.goto(`${APP}/leaderboard`);
      await page.waitForSelector('[data-screen="nav_leaderboard"][data-state="ready"]');
      const rowOf = page.locator(".board-row", { hasText: card2.card.name }).first();
      if (await rowOf.count()) {
        await rowOf.getByRole("button").click();
        const dialog = page.getByRole("dialog", { name: card2.card.name });
        await dialog.getByRole("button", { name: "More actions" }).click();
        await page.getByRole("menuitem", { name: `Unblock ${card2.card.name}` }).waitFor();
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
      }
      // Settings lists her, whoever can't be found on the board, and lifts it.
      await page.goto(`${APP}/profile`);
      const blockedCard = page.locator("#club-blocks");
      await blockedCard.getByRole("heading", { name: /^Players you blocked in / }).waitFor();
      await blockedCard.getByText(card2.card.name).waitFor();
      await blockedCard.getByRole("button", { name: `Unblock ${card2.card.name}` }).click();
      await blockedCard.getByRole("status").filter({ hasText: `${card2.card.name} is unblocked.` }).waitFor();
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM player_blocks WHERE blocked_id = $1`, [coraId])).rows[0].n, 0);
      await page.goto(`${APP}/arena`);
      await page.waitForSelector(ARENA_READY);
      await page.locator(`#challenge-${id}`).getByText(words).waitFor();
      assert.deepEqual(problems, []);
    } finally {
      if (id) await act(cora, { action: "cancel", id }).catch(() => {});
      await db.query(`DELETE FROM player_blocks`);
      await mia.context.close();
    }
  });
});

// ---------------------------------------------------------------------------
// The Marketplace (Marketplace plan, Task 7a). It starts off for club 1 here
// (see before()); each journey switches it on and back off. The harness has
// no photo store: APP71 stands in for the store's handshake and upload API
// (as APP41 does for My photos) and for market.photoAdd, which writes the
// approved photo row the upload and the image check would leave (as the web
// journeys API33–API38 do); the other journeys write their listings' photo
// rows straight into player_photos. Pictures from the store are served a
// small PNG, so the tiles show one.
// ---------------------------------------------------------------------------

describe("APP · the Marketplace", () => {
  const RULES = "2026-12-10";
  const STORE = "https://e2estore.public.blob.vercel-storage.com";
  const idOf = async (email) => (await db.query(`SELECT id FROM players WHERE email = $1 AND deleted_at IS NULL`, [email])).rows[0].id;
  const call = async (method, p, token, body) => {
    const r = await fetch(`${api}${p}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => ({})), headers: r.headers };
  };
  const marketOn = (on) => db.query(`UPDATE tenant_modules SET enabled = $1 WHERE tenant_id = 1 AND module_id = 'marketplace'`, [on]);
  /** Nothing of these people's Marketplace left from an earlier journey (or run). */
  const resetMarket = async (emails) => {
    const ids = (await db.query(`SELECT id FROM players WHERE email = ANY($1)`, [emails])).rows.map((r) => r.id);
    const listings = (await db.query(`SELECT id FROM market_listings WHERE seller_player_id = ANY($1)`, [ids])).rows.map((r) => r.id);
    await db.query(`DELETE FROM market_notices WHERE player_id = ANY($1) OR listing_id = ANY($2)`, [ids, listings]);
    await db.query(`DELETE FROM market_commitments WHERE buyer_id = ANY($1) OR listing_id = ANY($2)`, [ids, listings]);
    await db.query(`DELETE FROM market_questions WHERE asker_id = ANY($1) OR listing_id = ANY($2)`, [ids, listings]);
    await db.query(`DELETE FROM market_listings WHERE id = ANY($1)`, [listings]);
    await db.query(`DELETE FROM player_photos WHERE player_id = ANY($1) AND purpose = 'market'`, [ids]);
    await db.query(`DELETE FROM market_members WHERE player_id = ANY($1)`, [ids]);
    await db.query(`DELETE FROM user_blocks WHERE blocker_id = ANY($1) OR blocked_id = ANY($1)`, [ids]);
  };
  const joinAs = async (token, name) => {
    const r = await call("POST", "/market/me", token, { adultConfirmed: true, rulesVersion: RULES, displayName: name });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json.member;
  };
  let photos = 0;
  /** An approved listing photo of this person's in club 1, as the upload and the image check leave it. */
  const photoRow = async (email) => {
    const url = `${STORE}/market-photos/${await idOf(email)}/${Date.now()}-${++photos}.webp`;
    return (await db.query(`INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes) SELECT 1, id, 'market', 'approved', $1, $1, $1, 800, 800, 1000 FROM players WHERE email = $2 RETURNING id`, [url, email])).rows[0].id;
  };
  const listAs = async (token, email, body = {}) => {
    const r = await call("POST", "/market/listings", token, { clubId: 1, title: "Yonex Astrox 88D, 4U, restrung in October", description: "Light scuffs on the frame. Grip replaced last month.", priceMinor: 15000, category: "racquets", condition: "good", sport: "badminton", city: "Hamilton", photoIds: [await photoRow(email)], ...body });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return r.json.listing;
  };
  /** The store's pictures, as a small green square (the page's own CSP is untouched: it allows https images). */
  const servePictures = async (context) => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGNgaGBgYGBgYGAAAAkqAQGnxfoVAAAAAElFTkSuQmCC", "base64");
    await context.route(`${STORE}/**`, (route) => route.fulfill({ status: 200, headers: { "content-type": "image/png", "access-control-allow-origin": "*" }, body: png }));
  };
  const READY = '[data-screen="nav_market"][data-state="ready"]';
  const marketRequests = (page) => {
    const asked = [];
    page.on("request", (r) => {
      if (/\/api\/v1\/app\/market\//.test(r.url())) asked.push(`${r.method()} ${new URL(r.url()).pathname}`);
    });
    return asked;
  };

  test("APP71 · from Home's Marketplace highlights to Community's Marketplace tab, Sell something asks to join first (18+ and the rules can't be skipped), then list with two photos: uploaded to the store and checked, the draft kept through a reload, a phone number refused under the title", async () => {
    await resetMarket([PEOPLE.member.email, PEOPLE.player.email]);
    await marketOn(true);
    const { context } = await signedIn(PEOPLE.member.email);
    const miaId = await idOf(PEOPLE.member.email);
    try {
      // Home's Marketplace highlights show only when something is listed: Pete has a racquet for sale.
      const peteToken = await sessionToken(PEOPLE.player.email);
      await joinAs(peteToken, "Pete Buys");
      const petes = await listAs(peteToken, PEOPLE.player.email, { title: "Li-Ning shuttle tube, unopened", category: "balls_shuttles", condition: "new", priceMinor: 3000 });
      // A store connected (stood in for): market.me says how to upload, the handshake, the store's upload API, and registering.
      const handshakes = [];
      const added = [];
      // What the image check answers next, and whether the store's upload hangs (a stalled upload, stopped by hand).
      let checkSays = "approved";
      let stall = false;
      const cors = { ...CORS, "access-control-allow-methods": "GET, POST, DELETE, OPTIONS" };
      await context.route(`${api}/market/me`, async (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        const response = await route.fetch();
        const json = await response.json();
        return route.fulfill({ response, json: { ...json, uploadMode: "token" } });
      });
      await context.route(`${api}/market/clubs/1/photos/upload`, async (route) => {
        const r = route.request();
        if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        handshakes.push({ body: r.postDataJSON(), auth: r.headers()["authorization"] });
        return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ type: "blob.generate-client-token", clientToken: "vercel_blob_client_e2estore_dGVzdA" }) });
      });
      await context.route("https://vercel.com/api/blob/**", async (route) => {
        const r = route.request();
        const open = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "PUT, POST, OPTIONS", "access-control-expose-headers": "*" };
        if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: open });
        if (stall) return; // never answered: the page's Stop (or its time limit) ends it
        const pathname = new URL(r.url()).searchParams.get("pathname");
        const url = `${STORE}/${pathname}`;
        return route.fulfill({ status: 200, headers: { ...open, "content-type": "application/json" }, body: JSON.stringify({ url, downloadUrl: `${url}?download=1`, pathname, contentType: "image/webp", contentDisposition: "inline" }) });
      });
      await context.route(`${api}/market/clubs/1/photos`, async (route) => {
        const r = route.request();
        if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        const body = r.postDataJSON();
        if (checkSays === "down") return route.fulfill({ status: 503, headers: { ...cors, "content-type": "application/json" }, body: '{"error":"unavailable"}' });
        if (checkSays !== "approved") return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ id: 990000 + added.length, status: checkSays }) });
        added.push(body);
        const id = (await db.query(`INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes) VALUES (1, $1, 'market', 'approved', $2, $2, $2, $3, $4, $5) RETURNING id`, [miaId, body.url, body.width, body.height, body.bytes])).rows[0].id;
        return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ id, status: "approved" }) });
      });
      await servePictures(context);

      const page = await context.newPage();
      const problems = watch(page);
      // The old navigation has no Community tab: My profile's Club pages always lead to the Marketplace (Home's highlights show only when something is listed).
      await page.goto(`${APP}/profile`);
      await page.waitForSelector(PROFILE_READY);
      assert.equal(await page.getByRole("region", { name: "Club pages" }).locator('[data-entry="market"]').getAttribute("href"), "/market");
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      // Home's Marketplace highlights, the last of Home's highlights: Pete's listing, readable before joining.
      const card = page.getByRole("region", { name: "Marketplace highlights" });
      await card.getByRole("heading", { name: "Marketplace highlights" }).waitFor();
      await card.locator(`a[data-listing="${petes.id}"]`).waitFor();
      assert.equal(await page.evaluate(() => document.querySelector(".home-highlights > :last-child")?.getAttribute("data-testid")), "market-preview", "after Community's");
      // A page that needs a member, opened before joining: Join, keeping the page asked for (it once kept /market/join itself).
      await page.goto(`${APP}/market/mine`);
      await page.getByRole("heading", { name: "Join the Marketplace" }).waitFor();
      await page.waitForTimeout(300);
      assert.equal(page.url(), `${APP}/market/join?next=%2Fmarket%2Fmine`);
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      // Show all: the whole Marketplace, Community's Marketplace tab; selling there starts with joining.
      await card.getByRole("link", { name: "Show all" }).click();
      await page.waitForURL(`${APP}/market`);
      await page.waitForSelector(READY);
      assert.equal(await page.getByRole("tablist", { name: "Community" }).getByRole("tab", { name: "Marketplace" }).getAttribute("aria-selected"), "true");
      await page.locator(`.market-grid a[data-listing="${petes.id}"]`).waitFor();
      await page.locator(".market-head").getByRole("link", { name: "Sell something" }).click();
      await page.waitForURL(`${APP}/market/join?next=%2Fmarket%2Fnew`);
      await page.getByRole("heading", { name: "Join the Marketplace" }).waitFor();
      assert.equal(await page.title(), "Marketplace · Three Wolves Badminton Club · Luvallplay");
      await page.getByLabel("Your name on the Marketplace").fill("Racquet Rae");
      await page.getByRole("button", { name: "Join", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "Tick the box to confirm you're 18 or older." }).waitFor();
      await page.getByLabel("I'm 18 or older.").check();
      await page.getByRole("button", { name: "Join", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "Tick the box to agree to the Marketplace rules." }).waitFor();
      // The rules open without leaving the form, and agreeing there ticks the box.
      await page.getByRole("button", { name: "Read the Marketplace rules" }).click();
      const rules = page.getByRole("dialog", { name: "Marketplace rules" });
      await rules.getByRole("heading", { name: "Contact details stay out" }).waitFor();
      await rules.getByRole("button", { name: "I agree to the Marketplace rules." }).click();
      assert.equal(await page.getByLabel("I agree to the Marketplace rules.").isChecked(), true);
      assert.equal(await page.getByLabel("Your name on the Marketplace").inputValue(), "Racquet Rae", "the form kept what was typed");
      await page.getByRole("button", { name: "Join", exact: true }).click();
      // Joined: on to what was asked for, Sell something.
      await page.waitForURL(`${APP}/market/new`);
      const member = (await db.query(`SELECT display_name, rules_version FROM market_members WHERE player_id = $1`, [miaId])).rows[0];
      assert.deepEqual([member.display_name, member.rules_version], ["Racquet Rae", RULES]);

      // Sell something: the rules line first, photos first.
      await page.getByTestId("form-rules").filter({ hasText: "No phone numbers, emails or links. Buyers ask questions here." }).waitFor();
      const picture = Buffer.from(
        await page.evaluate(() => {
          const c = document.createElement("canvas");
          c.width = 120;
          c.height = 90;
          const x = c.getContext("2d");
          x.fillStyle = "#284";
          x.fillRect(0, 0, 120, 90);
          return c.toDataURL("image/png").split(",")[1];
        }),
        "base64",
      );
      await page.getByTestId("market-photo-library").setInputFiles([
        { name: "racquet-front.png", mimeType: "image/png", buffer: picture },
        { name: "racquet-grip.png", mimeType: "image/png", buffer: picture },
      ]);
      await page.waitForFunction(() => document.querySelectorAll('.market-form-photo[data-state="approved"]').length === 2);
      assert.equal(handshakes.length, 2, "one file a photo");
      assert.ok(handshakes.every((h) => /^Bearer /.test(h.auth ?? "") && h.body.payload.pathname.startsWith(`market-photos/${miaId}/`)), "into the person's own folder, with the session");
      assert.deepEqual(added.map((a) => [a.width, a.height]), [[120, 90], [120, 90]]);
      await page.getByText("Cover", { exact: true }).waitFor();

      await page.getByLabel("Title").fill("Call me on 021 555 0100");
      await page.getByLabel("Price (NZD)").fill("150");
      await page.getByLabel("Category").selectOption("racquets");
      await page.getByLabel("Condition").selectOption("good");
      await page.getByLabel("Town or city").fill("Hamilton");
      await page.getByLabel("Description").fill("Restrung in October. Light scuffs on the frame.");
      // Kept on the phone: a reload (or the app closing) loses nothing, photos included.
      await page.waitForTimeout(300);
      await page.reload();
      await page.getByLabel("Title").waitFor();
      assert.equal(await page.getByLabel("Title").inputValue(), "Call me on 021 555 0100");
      assert.equal(await page.locator('.market-form-photo[data-state="approved"]').count(), 2);
      // A photo the check holds back says so; one it refuses can't be used (and isn't sent); both can be taken off.
      const one = (name) => [{ name, mimeType: "image/png", buffer: picture }];
      checkSays = "needs_review";
      await page.getByTestId("market-photo-library").setInputFiles(one("racquet-box.png"));
      await page.locator(".market-form-photo").nth(2).getByText("Waiting for a photo check").waitFor();
      await page.getByRole("button", { name: "Remove photo 3" }).click();
      checkSays = "rejected";
      await page.getByTestId("market-photo-library").setInputFiles(one("racquet-other.png"));
      await page.locator(".market-form-photo").nth(2).getByText("Can't be used").waitFor();
      await page.getByRole("button", { name: "Remove photo 3" }).click();
      // A stalled upload doesn't lock the form: the rest still works, Stop ends it, and Try again sends the same file.
      checkSays = "approved";
      stall = true;
      await page.getByTestId("market-photo-library").setInputFiles(one("racquet-strings.png"));
      await page.locator('.market-form-photo[data-state="uploading"]').waitFor();
      assert.equal(await page.getByLabel("Title").isEditable(), true);
      assert.equal(await page.getByRole("button", { name: "Choose photos" }).isEnabled(), true);
      await page.getByRole("button", { name: "Stop uploading photo 3" }).click();
      assert.equal(await page.locator(".market-form-photo").count(), 2, "stopped and taken off");
      // One that fails (the check can't be reached) keeps its file: Try again sends it again.
      stall = false;
      checkSays = "down";
      await page.getByTestId("market-photo-library").setInputFiles(one("racquet-strings.png"));
      await page.locator(".market-form-photo").nth(2).getByText("Didn't upload").waitFor();
      checkSays = "approved";
      await page.getByRole("button", { name: "Try photo 3 again" }).click();
      await page.waitForFunction(() => document.querySelectorAll('.market-form-photo[data-state="approved"]').length === 3);
      await page.getByRole("button", { name: "Remove photo 3" }).click();
      added.pop();
      await page.getByRole("button", { name: "List it" }).click();
      // The server's refusal, under the title it belongs to.
      const titleHint = page.getByLabel("Title");
      await page.getByRole("alert").filter({ hasText: "Keep contact details out of the listing" }).waitFor();
      assert.equal(await titleHint.getAttribute("aria-invalid"), "true");
      await titleHint.fill("Yonex Astrox 88D, 4U, restrung in October");
      await page.getByRole("button", { name: "List it" }).click();
      await page.waitForURL(/\/market\/\d+$/);
      await page.waitForSelector(READY);
      await page.getByRole("heading", { name: "Yonex Astrox 88D, 4U, restrung in October" }).waitFor();
      await page.getByText("$150", { exact: true }).first().waitFor();
      await page.getByTestId("market-own").getByText("For sale").waitFor();
      const id = Number(page.url().split("/").pop());
      const row = (await db.query(`SELECT seller_club_id, price_minor, city FROM market_listings WHERE id = $1`, [id])).rows[0];
      assert.deepEqual([row.seller_club_id, row.price_minor, row.city], [null, 15000, "Hamilton"]);
      const order = (await db.query(`SELECT p.display_url FROM market_listing_photos lp JOIN player_photos p ON p.id = lp.photo_id WHERE lp.listing_id = $1 ORDER BY lp.position`, [id])).rows.map((r) => r.display_url);
      assert.deepEqual(order, added.map((a) => a.url), "two photos, in the order chosen");
      assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("lp.market.draft."))), [], "the draft is gone once listed");

      // Home's card now shows it.
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      await page.getByTestId("market-preview").locator(`a[data-listing="${id}"]`).waitFor();
      assert.deepEqual(problems.filter((p) => !/Failed to load resource/i.test(p)), []);
    } finally {
      await marketOn(false);
      await context.close();
    }
  });

  test("APP72 · browse, filter and search; open a listing (the unverified-seller notice, the seller's Marketplace name); ask in public (contact details refused); the seller answers; the asker is told; report a listing in two taps", async () => {
    await resetMarket([PEOPLE.member.email, PEOPLE.player.email]);
    await marketOn(true);
    const mia = await signedIn(PEOPLE.member.email);
    const pete = await signedIn(PEOPLE.player.email);
    try {
      await joinAs(mia.token, "Racquet Rae");
      await joinAs(pete.token, "Pete Buys");
      const racquet = await listAs(mia.token, PEOPLE.member.email);
      const shoes = await listAs(mia.token, PEOPLE.member.email, { title: "Court shoes, size 42, worn twice", category: "shoes", condition: "like_new", priceMinor: 4000, description: "Too small for me." });
      await servePictures(pete.context);
      const page = await pete.context.newPage();
      const problems = watch(page);
      await page.goto(`${APP}/market`);
      await page.waitForSelector(READY);
      const tile = (l) => page.locator(`.market-grid a[data-listing="${l.id}"]`);
      await tile(racquet).waitFor();
      await tile(shoes).waitFor();
      // Price first, then title, then town; then the seller in short: their rating as a seller, and the ways to get it.
      assert.deepEqual((await tile(racquet).innerText()).split("\n").map((s) => s.trim()).filter(Boolean), ["$150", racquet.title, "Hamilton", "No ratings yet", "How you get it: Pick-up, Public meet-up"]);

      // Filters: a category with nothing in it says so, naming it, and offers one button; the address keeps them.
      await page.getByRole("group", { name: "Category" }).getByRole("button", { name: "Bags" }).click();
      await page.getByTestId("market-empty").getByRole("heading", { name: "Nothing listed in Bags near you yet" }).waitFor();
      await page.getByTestId("market-empty").getByRole("link", { name: "Sell something" }).waitFor();
      assert.match(page.url(), /category=bags/);
      await page.getByRole("group", { name: "Category" }).getByRole("button", { name: "Racquets" }).click();
      await tile(racquet).waitFor();
      assert.equal(await tile(shoes).count(), 0);
      await page.getByRole("group", { name: "Category" }).getByRole("button", { name: "Everything" }).click();
      // One search field: Enter searches at once (typing alone does after a pause).
      await page.getByLabel("Search listings").fill("size 42");
      await page.getByLabel("Search listings").press("Enter");
      await tile(shoes).waitFor();
      await tile(racquet).waitFor({ state: "detached" });
      await page.getByLabel("Search listings").fill("áo");
      await page.getByLabel("Search listings").press("Enter");
      await page.getByTestId("market-empty").getByText("Words of three letters or more.").waitFor();

      // The listing: the notice, the seller by their Marketplace name only.
      await page.goto(`${APP}/market/${racquet.id}`);
      await page.waitForSelector(READY);
      await page.getByTestId("market-unverified").filter({ hasText: "Luvallplay doesn't check sellers or items. Meet in a public place and check the item before you pay." }).waitFor();
      await page.getByText("Sold by Racquet Rae").waitFor();
      assert.equal(await page.getByText(PEOPLE.member.email).count(), 0);
      assert.equal(await page.getByText("Mia Member").count(), 0);

      // Asking in public.
      const ask = page.getByLabel("Ask the seller");
      await ask.fill("Message me on zalo please");
      await page.getByRole("button", { name: "Ask", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "Keep contact details out of the listing" }).waitFor();
      await ask.fill("Is the grip original?");
      await page.getByRole("button", { name: "Ask", exact: true }).click();
      await page.getByRole("status").filter({ hasText: "Asked. The answer will show here." }).waitFor();
      const q = page.locator(".market-q", { hasText: "Is the grip original?" });
      await q.getByText("Pete Buys asked").waitFor();

      // The seller answers on her own listing's page.
      const sellerPage = await mia.context.newPage();
      await sellerPage.goto(`${APP}/market/${racquet.id}`);
      await sellerPage.waitForSelector(READY);
      const theirs = sellerPage.locator(".market-q", { hasText: "Is the grip original?" });
      await theirs.getByLabel("Your answer").fill("Yes, the original Yonex grip.");
      await theirs.getByRole("button", { name: "Answer", exact: true }).click();
      await theirs.getByText("Yes, the original Yonex grip.").waitFor();

      // The asker sees it, and My listings says so.
      await page.reload();
      await page.waitForSelector(READY);
      await q.getByText("Yes, the original Yonex grip.").waitFor();
      await page.goto(`${APP}/market/mine`);
      await page.getByRole("link", { name: `Your question about ${racquet.title} has an answer` }).waitFor();

      // Report the listing: the menu, a reason, send.
      await page.goto(`${APP}/market/${shoes.id}`);
      await page.waitForSelector(READY);
      await page.locator(".market-detail-head").getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: "Report listing" }).click();
      const sheet = page.getByRole("dialog", { name: "Report this listing" });
      await sheet.getByRole("button", { name: "Selling something that isn't allowed" }).click();
      await sheet.getByRole("button", { name: "Send report" }).click();
      await sheet.getByRole("status").waitFor();
      const report = (await db.query(`SELECT reason FROM content_reports WHERE target_type = 'listing' AND target_id = $1`, [String(shoes.id)])).rows;
      assert.deepEqual(report.map((r) => r.reason), ["prohibited_item"]);
      await sheet.getByRole("button", { name: "Close" }).click();
      assert.deepEqual(problems.filter((p) => !/Failed to load resource/i.test(p)), []);
    } finally {
      await db.query(`DELETE FROM content_reports WHERE target_type IN ('listing', 'question', 'answer')`);
      await marketOn(false);
      await mia.context.close();
      await pete.context.close();
    }
  });

  test("APP73 · \"I want to buy\" says the email sentence first and sends consent; the seller accepts in My listings; \"Contact seller\" gives a mailto: link to the seller, and the seller's \"Contact buyer\" one to the buyer; blocking from the menu by Marketplace id", async () => {
    await resetMarket([PEOPLE.member.email, PEOPLE.player.email, PEOPLE.coach.email]);
    await marketOn(true);
    const mia = await signedIn(PEOPLE.member.email);
    const pete = await signedIn(PEOPLE.player.email);
    const cora = await signedIn(PEOPLE.coach.email);
    try {
      await joinAs(mia.token, "Racquet Rae");
      await joinAs(pete.token, "Pete Buys");
      const sellerOf = await joinAs(cora.token, "Cora Sells");
      const listing = await listAs(mia.token, PEOPLE.member.email, { title: "Yonex bag & a tube of shuttles", category: "bags", priceMinor: 6000 });
      const page = await pete.context.newPage();
      const problems = watch(page);
      await page.goto(`${APP}/market/${listing.id}`);
      await page.waitForSelector(READY);
      await page.getByRole("button", { name: "I want to buy" }).click();
      const dialog = page.getByRole("dialog", { name: `Ask to buy ${listing.title}?` });
      await dialog.getByTestId("commit-email").filter({ hasText: "If the seller accepts, they'll get your email address, and you'll get theirs." }).waitFor();
      const sent = page.waitForRequest((r) => r.url().endsWith(`/market/listings/${listing.id}/commitments`) && r.method() === "POST");
      await dialog.getByRole("button", { name: "Send my request" }).click();
      assert.deepEqual((await sent).postDataJSON(), { termsVersion: listing.termsVersion, consentToShareEmail: true });
      await page.getByText("Waiting for the seller").waitFor();
      const commitment = (await db.query(`SELECT state, email_share_consented_at IS NOT NULL AS consent FROM market_commitments WHERE listing_id = $1`, [listing.id])).rows[0];
      assert.deepEqual(commitment, { state: "requested", consent: true });

      // The seller accepts in My listings.
      const sellerPage = await mia.context.newPage();
      await sellerPage.goto(`${APP}/market/mine`);
      await sellerPage.waitForSelector(READY);
      const card = sellerPage.locator(`article[data-listing="${listing.id}"]`);
      const buyer = card.locator(".market-buyer", { hasText: "Pete Buys" });
      await buyer.getByText("Wants to buy").waitFor();
      await buyer.getByRole("button", { name: "Accept" }).click();
      await sellerPage.getByRole("dialog").getByRole("button", { name: "Accept" }).click();
      await sellerPage.getByRole("status").filter({ hasText: "Buyer accepted. You can now write to each other." }).waitFor();
      await card.getByText("Reserved").waitFor();

      // The buyer: Contact seller, a mailto: built in the app (each part encoded).
      await page.reload();
      await page.waitForSelector(READY);
      await page.getByRole("button", { name: "Contact seller" }).click();
      const write = page.getByTestId("market-contact").getByRole("link", { name: "Write to Racquet Rae" });
      await write.waitFor();
      assert.equal(await write.getAttribute("href"), `mailto:${PEOPLE.member.email}?subject=${encodeURIComponent(`About your listing: ${listing.title}`)}`);
      assert.ok(!(await write.getAttribute("href")).includes("&"), "a title's & can't add a field");

      // The seller: Contact buyer from the listing.
      await sellerPage.goto(`${APP}/market/${listing.id}`);
      await sellerPage.waitForSelector(READY);
      await sellerPage.getByTestId("market-own").getByRole("button", { name: "Contact buyer" }).click();
      const toBuyer = sellerPage.getByTestId("market-contact").getByRole("link", { name: "Write to Pete Buys" });
      await toBuyer.waitFor();
      assert.match(await toBuyer.getAttribute("href"), new RegExp(`^mailto:${PEOPLE.player.email.replace(".", "\\.")}\\?subject=About%20my%20listing`));
      const reveals = (await db.query(`SELECT count(*)::int AS n FROM market_contact_reveals WHERE listing_id = $1`, [listing.id])).rows[0].n;
      assert.equal(reveals, 2, "every reveal is logged");

      // Blocking from a listing's menu, by the seller's Marketplace id (Pete has Social too, but Cora is blocked as a Marketplace member).
      const coras = await listAs(cora.token, PEOPLE.coach.email, { title: "Wilson tennis balls, 3 tubes", category: "balls_shuttles", priceMinor: 1500 });
      await page.goto(`${APP}/market/${coras.id}`);
      await page.waitForSelector(READY);
      await page.locator(".market-detail-head").getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: "Block Cora Sells" }).click();
      const blockSent = page.waitForRequest((r) => /\/moderation\/blocks\/[^/]+$/.test(r.url()) && r.method() === "PUT");
      await page.getByRole("dialog", { name: "Block Cora Sells?" }).getByRole("button", { name: "Block", exact: true }).click();
      assert.equal(decodeURIComponent((await blockSent).url().split("/").pop()), sellerOf.publicId, "blocked by her Marketplace id");
      await page.getByRole("heading", { name: "You blocked Cora Sells." }).waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), "You blocked Cora Sells.", "focus on what happened");
      const blocked = (await db.query(`SELECT count(*)::int AS n FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2`, [await idOf(PEOPLE.player.email), await idOf(PEOPLE.coach.email)])).rows[0].n;
      assert.equal(blocked, 1);
      assert.equal(sellerOf.publicId.length > 0, true);
      await page.goto(`${APP}/market`);
      await page.waitForSelector(READY);
      assert.equal(await page.locator(`a[data-listing="${coras.id}"]`).count(), 0, "her listings leave browse");

      // Marketplace only (Social off for the club): My profile still has Blocked people, by her Marketplace name, with Unblock;
      // Luvallplay's safety contact (from market.me); and the Marketplace rules to read again.
      await db.query(`UPDATE tenant_modules SET enabled = FALSE WHERE tenant_id = 1 AND module_id = 'social'`);
      await page.goto(`${APP}/profile`);
      const blockedCard = page.locator("section.card", { has: page.getByRole("heading", { name: "Blocked people" }) });
      await blockedCard.getByRole("button", { name: "Show the people you blocked" }).click();
      await blockedCard.getByText("Cora Sells").waitFor();
      const safety = page.locator("section.card", { has: page.getByRole("heading", { name: "Report a safety concern" }) });
      assert.equal(await safety.getByRole("link", { name: "Email safety@e2e.test" }).getAttribute("href"), "mailto:safety@e2e.test");
      await blockedCard.getByRole("button", { name: "Unblock" }).click();
      await blockedCard.getByRole("status").filter({ hasText: "Cora Sells is unblocked." }).waitFor();
      await blockedCard.getByText("You haven't blocked anyone. To block someone, open the menu on their listing or question.").waitFor();
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM user_blocks WHERE blocker_id = $1`, [await idOf(PEOPLE.player.email)])).rows[0].n, 0);
      await page.getByTestId("settings-market-rules").click();
      await page.waitForURL(`${APP}/market/rules`);
      await page.getByTestId("market-rules").getByRole("heading", { name: "Contact details stay out" }).waitFor();
      await page.goto(`${APP}/market`);
      await page.waitForSelector(READY);
      await page.locator(`a[data-listing="${coras.id}"]`).waitFor();

      // An accepted buyer may still change their mind: asked once, then the listing is for sale again.
      await page.goto(`${APP}/market/${listing.id}`);
      await page.waitForSelector(READY);
      await page.getByRole("button", { name: "I don't want it any more" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Take back my request" }).click();
      await page.getByRole("status").filter({ hasText: "Request taken back." }).waitFor();
      assert.equal((await db.query(`SELECT status FROM market_listings WHERE id = $1`, [listing.id])).rows[0].status, "active");
      assert.deepEqual(problems.filter((p) => !/Failed to load resource/i.test(p)), []);
    } finally {
      await db.query(`UPDATE tenant_modules SET enabled = TRUE WHERE tenant_id = 1 AND module_id = 'social'`);
      await db.query(`DELETE FROM user_blocks WHERE blocker_id = $1`, [await idOf(PEOPLE.player.email)]);
      await marketOn(false);
      await mia.context.close();
      await pete.context.close();
      await cora.context.close();
    }
  });

  test("APP74 · the Marketplace off for the club: no \"From players\", no Across Luvallplay, no My listings, none of its code downloaded, no Marketplace request, and every /market address lands on Home", async () => {
    await marketOn(false);
    const { context, token } = await signedIn(PEOPLE.member.email);
    try {
      const page = await context.newPage();
      const problems = watch(page);
      const asked = marketRequests(page);
      const code = [];
      page.on("request", (r) => {
        if (/\/assets\/(MarketPreview|Page|Browse|ListingDetail|ListingForm|EditListing|MarketRules|MyListings|JoinMarket|Entry|ListingCard)-[\w-]+\.js$/.test(r.url())) code.push(r.url());
      });
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      await page.locator(".home-area").first().waitFor();
      assert.equal(await page.getByText("Across Luvallplay").count(), 0);
      assert.equal(await page.getByText("From players").count(), 0);
      assert.equal(await page.locator('a[href^="/market"]').count(), 0);
      await page.goto(`${APP}/profile`);
      await page.waitForSelector("text=Signed in as");
      assert.equal(await page.getByText("My listings").count(), 0);
      assert.deepEqual(code, [], "Home and My profile fetch none of it, not even the small Page chunk");
      for (const path of ["/market", "/market/new", "/market/mine", "/market/join", "/market/42", "/market/rules", "/market/42?edit=1"]) {
        await page.goto(`${APP}${path}`);
        await page.waitForURL(`${APP}/home`);
        await page.waitForSelector(ME_READY);
      }
      assert.deepEqual(asked, [], "no Marketplace request");
      assert.deepEqual(code.filter((u) => !/\/Page-/.test(u)), [], "none of the Marketplace's screens downloaded");
      // The server agrees.
      assert.deepEqual(await call("GET", "/market/me", token).then((r) => [r.status, r.json]), [404, { error: "module_off" }]);
      assert.deepEqual(problems.filter((p) => !/Failed to load resource/i.test(p)), []);
    } finally {
      await context.close();
    }
  });

  test("APP75 · a club's own listing in the app (the app side of the plan's APP68, API38's web side): the Club badge and no unverified notice; commit; the owner accepts in Admin; \"Contact the club\" gives the club's address", async () => {
    await resetMarket([PEOPLE.owner.email, PEOPLE.player.email]);
    await marketOn(true);
    const owner = await signedIn(PEOPLE.owner.email, { viewport: { width: 1200, height: 900 } });
    const pete = await signedIn(PEOPLE.player.email);
    const terms = (await db.query(`SELECT terms FROM tenants WHERE id = 1`)).rows[0].terms;
    await db.query(`UPDATE tenants SET terms = terms || '{"contact_email": "club.desk@e2e.test"}'::jsonb WHERE id = 1`);
    try {
      const clubName = (await db.query(`SELECT name FROM tenants WHERE id = 1`)).rows[0].name;
      const photoId = await photoRow(PEOPLE.owner.email);
      // No run of digits in the title: seven or more read as a phone number.
      const title = `Club shuttles, a tube of twelve (${randomBytes(3).toString("hex").replace(/\d/g, "x")})`;
      // The owner lists it in Admin → Club listings (a fresh session: no code screen).
      await owner.context.addCookies([{ name: "tw_player", value: owner.token, url: env.base }]);
      const admin = await owner.context.newPage();
      admin.on("dialog", (d) => d.accept());
      assert.equal((await admin.goto(`${env.base}/admin/marketplace`)).status(), 200);
      await admin.locator("nav a[href='/admin/marketplace']").first().waitFor();
      await admin.waitForLoadState("networkidle");
      await admin.locator("#new > summary").click();
      const form = admin.locator("#new form");
      await form.locator(`input[name=photo][value="${photoId}"]`).check();
      await form.locator("input[name=title]").fill(title);
      await form.locator("input[name=price]").fill("25");
      await form.locator("select[name=category]").selectOption("balls_shuttles");
      await form.locator("select[name=condition]").selectOption("new");
      await form.locator("input[name=city]").fill("Hamilton");
      await form.locator("textarea[name=description]").fill("Unused, from the club's own stock.");
      await form.getByRole("button", { name: "List it" }).click();
      await admin.getByText("Listed.", { exact: true }).waitFor();
      const id = (await db.query(`SELECT id::int AS id FROM market_listings WHERE title = $1`, [title])).rows[0].id;

      // The member: the Club badge on the tile and the page, the club named, no unverified notice; commits.
      await joinAs(pete.token, "Pete Buys");
      await servePictures(pete.context);
      const page = await pete.context.newPage();
      const problems = watch(page);
      // Home's Marketplace highlights (Home has no club shop now) show the club's listing too, with its Club badge;
      // Show all opens the Marketplace.
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      const highlight = page.getByTestId("market-preview").locator(`a[data-listing="${id}"]`);
      await highlight.locator(".market-club-badge", { hasText: "Club" }).waitFor();
      await page.getByTestId("market-preview").getByRole("link", { name: "Show all" }).click();
      await page.waitForURL(`${APP}/market`);
      await page.waitForSelector(READY);
      const tile = page.locator(`.market-grid a[data-listing="${id}"]`);
      await tile.locator(".market-club-badge", { hasText: "Club" }).waitFor();
      await tile.click();
      await page.waitForSelector(READY);
      await page.getByText(`Sold by ${clubName}`).waitFor();
      await page.getByText("Listed by the club. You pay the club directly; nothing goes through Luvallplay.").waitFor();
      assert.equal(await page.getByTestId("market-unverified").count(), 0, "no unverified-seller notice on a club's listing");
      assert.equal(await page.getByRole("menuitem", { name: /^Block/ }).count(), 0);
      assert.equal(await page.locator(".market-detail .market-club-badge").count(), 1, "the Club badge once");
      // Nobody answers a club's listing in public yet: questions go to the club's inbox (the server refuses them too).
      assert.equal(await page.getByTestId("club-questions").getByRole("link", { name: "Write to the club" }).getAttribute("href"), "/inbox/new");
      assert.equal((await call("POST", `/market/listings/${id}/questions`, pete.token, { body: "Are these the 77 speed?" })).json.error, "club_listing");
      await page.getByRole("button", { name: "I want to buy" }).click();
      // A club's listing: the buyer's email goes to the club's owners and admins, and they get the club's address.
      await page.getByRole("dialog").getByTestId("commit-email").filter({ hasText: "If the club accepts, its owners and admins get your email address, and you get the club's contact address." }).waitFor();
      await page.getByRole("dialog").getByRole("button", { name: "Send my request" }).click();
      await page.getByText("Waiting for the seller").waitFor();

      // The owner accepts in Admin.
      await admin.goto(`${env.base}/admin/marketplace`);
      await admin.waitForLoadState("networkidle");
      const row = admin.locator("tr", { hasText: title });
      await row.getByText("Pete Buys").waitFor();
      await row.getByRole("button", { name: "Confirm" }).click();
      await admin.getByText("Buyer confirmed. They can now write to the club.").waitFor();

      // The member's contact button gives the club's address and name, never a person's.
      await page.reload();
      await page.waitForSelector(READY);
      await page.getByRole("button", { name: "Contact the club" }).click();
      const write = page.getByTestId("market-contact").getByRole("link", { name: `Write to ${clubName}` });
      await write.waitFor();
      assert.match(await write.getAttribute("href"), /^mailto:club\.desk@e2e\.test\?subject=About%20your%20listing%3A%20Club%20shuttles/);
      assert.equal(await page.getByText(PEOPLE.owner.email).count(), 0, "never the lister's own email");
      assert.deepEqual(problems.filter((p) => !/Failed to load resource/i.test(p)), []);
    } finally {
      await db.query(`UPDATE tenants SET terms = $1::jsonb WHERE id = 1`, [JSON.stringify(terms)]);
      await marketOn(false);
      await owner.context.close();
      await pete.context.close();
    }
  });

  test("APP76 · editing a listing in the app: the form filled from it, a photo moved to the cover and the price changed make new terms (a waiting buyer is told); a town alone doesn't; a listing with an accepted buyer says why it can't be changed", async () => {
    await resetMarket([PEOPLE.member.email, PEOPLE.player.email]);
    await marketOn(true);
    const mia = await signedIn(PEOPLE.member.email);
    const pete = await signedIn(PEOPLE.player.email);
    try {
      await joinAs(mia.token, "Racquet Rae");
      await joinAs(pete.token, "Pete Buys");
      const [first, second] = [await photoRow(PEOPLE.member.email), await photoRow(PEOPLE.member.email)];
      const listing = await listAs(mia.token, PEOPLE.member.email, { title: "Victor Thruster K, 3U", photoIds: [first, second] });
      assert.deepEqual(listing.photos.map((p) => p.id), [first, second], "the seller gets each photo's id");
      const asked = await call("POST", `/market/listings/${listing.id}/commitments`, pete.token, { termsVersion: 1, consentToShareEmail: true });
      assert.equal(asked.status, 201, JSON.stringify(asked.json));
      assert.equal((await call("GET", `/market/listings/${listing.id}`, pete.token)).json.listing.photos.some((p) => "id" in p), false, "a buyer never does");
      await servePictures(mia.context);
      const page = await mia.context.newPage();
      const problems = watch(page);
      await page.goto(`${APP}/market/${listing.id}`);
      await page.waitForSelector(READY);
      await page.getByTestId("market-edit").click();
      await page.waitForURL(`${APP}/market/${listing.id}?edit=1`);
      await page.getByRole("heading", { name: "Edit listing" }).waitFor();
      await page.getByTestId("form-edit-terms").waitFor();
      assert.equal(await page.getByLabel("Title").inputValue(), "Victor Thruster K, 3U");
      assert.equal(await page.getByLabel("Price (NZD)").inputValue(), "150");
      assert.equal(await page.locator(".market-form-photo").count(), 2);
      // The second photo becomes the cover; the price goes down.
      await page.getByRole("button", { name: "Move photo 2 earlier" }).click();
      assert.deepEqual(await page.locator(".market-form-photo").evaluateAll((els) => els.map((e) => Number(e.dataset.photo))), [second, first]);
      await page.getByLabel("Price (NZD)").fill("140");
      const saved = page.waitForRequest((r) => r.url().endsWith(`/market/listings/${listing.id}`) && r.method() === "PATCH");
      await page.getByRole("button", { name: "Save" }).click();
      assert.deepEqual((await saved).postDataJSON(), { priceMinor: 14000, photoIds: [second, first] }, "only what changed");
      await page.waitForURL(`${APP}/market/${listing.id}`);
      await page.waitForSelector(READY);
      await page.getByText("$140", { exact: true }).first().waitFor();
      const row = async () => (await db.query(`SELECT price_minor, terms_version, city FROM market_listings WHERE id = $1`, [listing.id])).rows[0];
      assert.deepEqual(await row(), { price_minor: 14000, terms_version: 2, city: "Hamilton" });
      const order = (await db.query(`SELECT photo_id FROM market_listing_photos WHERE listing_id = $1 ORDER BY position`, [listing.id])).rows.map((r) => r.photo_id);
      assert.deepEqual(order, [second, first]);
      assert.equal((await db.query(`SELECT state FROM market_commitments WHERE listing_id = $1`, [listing.id])).rows[0].state, "withdrawn", "the waiting buyer's request is taken back");
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM market_notices WHERE player_id = $1 AND kind = 'terms_changed'`, [await idOf(PEOPLE.player.email)])).rows[0].n, 1);

      // The town alone: no new terms. From My listings' Edit.
      await page.goto(`${APP}/market/mine`);
      await page.waitForSelector(READY);
      await page.locator(`article[data-listing="${listing.id}"]`).getByRole("link", { name: "Edit" }).click();
      await page.getByLabel("Town or city").fill("Cambridge");
      await page.getByRole("button", { name: "Save" }).click();
      await page.waitForURL(`${APP}/market/${listing.id}`);
      await page.waitForSelector(READY);
      assert.deepEqual(await row(), { price_minor: 14000, terms_version: 2, city: "Cambridge" });

      // A buyer accepted: the listing can't be changed, and the page says why where Edit was.
      const other = await signedIn(PEOPLE.coach.email);
      try {
        await resetMarket([PEOPLE.coach.email]);
        await joinAs(other.token, "Cora Buys");
        const c = await call("POST", `/market/listings/${listing.id}/commitments`, other.token, { termsVersion: 2, consentToShareEmail: true });
        assert.equal((await call("POST", `/market/commitments/${c.json.commitment.id}/confirm`, mia.token)).status, 200);
      } finally {
        await other.context.close();
      }
      await page.reload();
      await page.waitForSelector(READY);
      await page.getByTestId("market-own").getByTestId("edit-locked").filter({ hasText: "You accepted a buyer, so this listing can't be changed now." }).waitFor();
      assert.equal(await page.getByTestId("market-edit").count(), 0);
      await page.goto(`${APP}/market/${listing.id}?edit=1`);
      await page.getByTestId("edit-locked").waitFor();
      assert.equal(await page.getByLabel("Title").count(), 0, "no form");
      assert.equal((await call("PATCH", `/market/listings/${listing.id}`, mia.token, { city: "Te Awamutu" })).json.error, "committed", "the server agrees");
      assert.deepEqual(problems.filter((p) => !/Failed to load resource/i.test(p)), []);
    } finally {
      await resetMarket([PEOPLE.coach.email]);
      await marketOn(false);
      await mia.context.close();
      await pete.context.close();
    }
  });

  test("APP77 · a person a moderator paused on the Marketplace: no \"From players\" on Home, every Marketplace page says it is paused (with the way Home); once lifted, it is all back", async () => {
    await resetMarket([PEOPLE.coach.email, PEOPLE.admin.email]);
    await marketOn(true);
    const cora = await signedIn(PEOPLE.coach.email);
    const pete = await signedIn(PEOPLE.admin.email);
    const peteId = await idOf(PEOPLE.admin.email);
    try {
      await joinAs(cora.token, "Racquet Rae");
      await joinAs(pete.token, "Pete Buys");
      const listing = await listAs(cora.token, PEOPLE.coach.email, { title: "Yonex shuttles, a tube" });
      await db.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'market', 'e2e')`, [peteId]);
      const page = await pete.context.newPage();
      const problems = watch(page);
      const asked = page.waitForResponse((r) => r.url().endsWith("/market/me"));
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      assert.equal((await (await asked).json()).access, "suspended");
      await page.waitForTimeout(300);
      assert.equal(await page.getByTestId("market-preview").count(), 0);
      assert.equal(await page.getByText("Across Luvallplay").count(), 0, "no area at all");
      for (const path of ["/market", `/market/${listing.id}`, "/market/new", "/market/mine"]) {
        await page.goto(`${APP}${path}`);
        await page.locator('[data-screen="nav_market"][data-state="suspended"]').getByRole("heading", { name: "Your Marketplace access is paused" }).waitFor();
      }
      await page.getByRole("link", { name: "Home" }).last().click();
      await page.waitForSelector(ME_READY);
      // Lifted: Home's card and the listing are back.
      await db.query(`INSERT INTO player_suspensions (player_id, action, scope, reason_code) VALUES ($1, 'unsuspend', 'market', 'e2e')`, [peteId]);
      await page.goto(`${APP}/market/${listing.id}`);
      await page.waitForSelector(READY);
      await page.getByRole("button", { name: "I want to buy" }).waitFor();
      assert.deepEqual(problems.filter((p) => !/Failed to load resource|403/i.test(p)), []);
    } finally {
      await db.query(`DELETE FROM player_suspensions WHERE player_id = $1`, [peteId]);
      await marketOn(false);
      await cora.context.close();
      await pete.context.close();
    }
  });
});

// ---------------------------------------------------------------------------
// One club, gated as production gates it (the owner's request of 1 Dec 2026:
// Social and the Marketplace with only one club). The harness opens hidden
// modules with the availability words; production ignores them, so this
// journey runs a second server with the words BLANK and switches the club's
// rows with the production workflow's own statements (apps/web/scripts/db/
// ops.mjs). Only the pilot lists then open the two modules, for the one club.
// ---------------------------------------------------------------------------

describe("APP · one club, the production switch", () => {
  test("APP78 · one club: the workflow's rows alone show nothing; with the pilot lists set to the club, a member finds Community highlights (the committee's post, which tags them) and Marketplace highlights (a member's listing) on Home", async () => {
    const { runOperation } = await import(path.join(WEB_DIR, "scripts/db/ops.mjs"));
    const ops = (operation) => runOperation({ operation, apply: true, confirm: operation, client: db, out() {} });
    const before = (await db.query(`SELECT module_id, enabled FROM tenant_modules WHERE tenant_id = 1 AND module_id IN ('social', 'marketplace', 'moderation')`)).rows;
    const { startSecondServer } = await import(path.join(WEB_DIR, "scripts/e2e/env.mjs"));
    const quiet = { SOCIAL_AVAILABILITY: "", MARKET_AVAILABILITY: "" };
    const servers = [];
    const mia = await signedIn(PEOPLE.member.email);
    const miaToken = mia.token;
    const olivia = await sessionToken(PEOPLE.owner.email);
    const pete = await sessionToken(PEOPLE.player.email);
    const stamp = Date.now();
    // A tag in letters: a run of digits in a listing reads as a phone number and is refused (contact details).
    const tag = stamp.toString(36).replace(/[0-9]/g, "").slice(-6);
    const words = `Club night moves to Sunday at six this week (${tag})`;
    const title = `Court shoes, size 42, worn twice (${tag})`;
    let to = env.base;
    await mia.context.route(new RegExp(`^${env.base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/api/v1/app/`), async (route) => {
      const response = await route.fetch({ url: route.request().url().replace(env.base, to) });
      return route.fulfill({ response });
    });
    const call = async (method, p, token, body) => {
      const r = await fetch(`${to}/api/v1/app${p}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, json: await r.json().catch(() => ({})) };
    };
    try {
      await ops("social-on");
      await ops("market-on");
      // The rows are on; the deployment's lists are empty and its availability words blank: nothing shows.
      // (Ports after the harness's own server's, so two runs on one machine don't meet.)
      const dark = await startSecondServer(env.serverEnv, { ...quiet, SOCIAL_PILOT_TENANTS: "", MARKET_PILOT_TENANTS: "" });
      servers.push(dark);
      to = dark.base;
      const page = await mia.context.newPage();
      const problems = watch(page);
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      await page.waitForLoadState("networkidle");
      assert.equal(await page.locator("section.feed-preview").count(), 0, "no Community highlights");
      assert.equal(await page.getByTestId("market-preview").count(), 0, "no Marketplace highlights");
      for (const p of ["/social/me", "/market/me"]) assert.equal((await call("GET", p, olivia)).status, 404, p);
      dark.stop();

      // The lists name the one club: both open, for it alone.
      const lit = await startSecondServer(env.serverEnv, { ...quiet, SOCIAL_PILOT_TENANTS: "1", MARKET_PILOT_TENANTS: "1" });
      servers.push(lit);
      to = lit.base;
      const profiles = [];
      for (const [token, name] of [[olivia, "Olivia (committee)"], [miaToken, "Mia M"]]) {
        const now = (await call("GET", "/social/me", token)).json;
        if (!now.profile || !now.rulesCurrent) assert.equal((await call("POST", "/social/me", token, { displayName: name, visibility: "club", adultConfirmed: true, rulesVersion: now.rulesVersion })).status, 200);
        profiles.push((await call("GET", "/social/me", token)).json.profile);
      }
      // Home highlights the posts that involve the person: the committee's tags Mia.
      const posted = await call("POST", "/social/posts", olivia, { clubId: 1, body: `${words} @{${profiles[1].publicId}}` });
      assert.equal(posted.status, 201, JSON.stringify(posted.json));
      for (const [token, name] of [[pete, "Pete P"], [miaToken, "Mia M"]]) {
        const m = (await call("GET", "/market/me", token)).json;
        if (!m.member || !m.rulesCurrent) assert.equal((await call("POST", "/market/me", token, { adultConfirmed: true, rulesVersion: m.rulesVersion, displayName: name })).status, 200);
      }
      const url = `https://e2estore.public.blob.vercel-storage.com/market-photos/one-club-${stamp}.webp`;
      const photo = (await db.query(`INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes) SELECT 1, id, 'market', 'approved', $1, $1, $1, 800, 800, 1000 FROM players WHERE email = $2 RETURNING id`, [url, PEOPLE.player.email])).rows[0].id;
      const listed = await call("POST", "/market/listings", pete, { clubId: 1, title, priceMinor: 4000, category: "shoes", condition: "like_new", sport: "badminton", city: "Hamilton", photoIds: [photo] });
      assert.equal(listed.status, 201, JSON.stringify(listed.json));

      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      await page.locator("section.feed-preview").getByRole("heading", { name: "Community highlights" }).waitFor();
      await page.locator("section.feed-preview").getByText(words).waitFor();
      const market = page.getByTestId("market-preview");
      await market.getByRole("heading", { name: "Marketplace highlights" }).waitFor();
      await market.getByText(title).waitFor();
      // The committee's post in the Club feed, and the member's listing in Browse.
      await page.goto(`${APP}/community`);
      await page.waitForSelector('[data-screen="nav_community"][data-state="ready"]');
      await page.getByText(words).waitFor();
      await page.goto(`${APP}/market`);
      await page.waitForSelector('[data-screen="nav_market"][data-state="ready"]');
      await page.getByText(title).first().waitFor();
      // The second servers name their own address in the club's look (fonts, logo), which the app's CSP (built for
      // the first server's port) doesn't list: a harness artifact, as production has one API host. Anything else is a problem.
      const second = new RegExp(`^Loading the (font|image) '(${servers.map((s) => s.base).join("|")})/[^']+' violates the following Content Security Policy`);
      assert.deepEqual(problems.filter((p) => !/Failed to load resource/i.test(p) && !second.test(p)), []);
    } finally {
      for (const s of servers) s.stop();
      // The Arena poll can still be on its way through the forwarding stub: let it go quietly.
      await mia.context.unrouteAll({ behavior: "ignoreErrors" });
      await mia.context.close();
      await db.query(`DELETE FROM social_posts WHERE body = $1`, [words]);
      const gone = (await db.query(`SELECT id FROM market_listings WHERE title = $1`, [title])).rows.map((r) => r.id);
      await db.query(`DELETE FROM market_notices WHERE listing_id = ANY($1)`, [gone]);
      await db.query(`DELETE FROM market_listing_photos WHERE listing_id = ANY($1)`, [gone]);
      await db.query(`DELETE FROM market_listings WHERE id = ANY($1)`, [gone]);
      // The club's rows as they were before this journey.
      for (const r of before) await db.query(`UPDATE tenant_modules SET enabled = $2 WHERE tenant_id = 1 AND module_id = $1`, [r.module_id, r.enabled]);
      if (!before.some((r) => r.module_id === "marketplace")) await db.query(`UPDATE tenant_modules SET enabled = FALSE WHERE tenant_id = 1 AND module_id = 'marketplace'`);
    }
  });
});

// ---------------------------------------------------------------------------
// Achievements: a badge opens to its story (what it is, how it's earned, the
// day, how far on), and an earned one is shared as a 1080 × 1350 JPEG, to the
// club feed or to other apps (a download where the browser can't share files).
// ---------------------------------------------------------------------------

describe("APP · achievements", () => {
  const SHOTS = path.resolve(APP_DIR, "..", "..", ".scratch");
  const call = async (method, p, token, body) => {
    const r = await fetch(`${api}${p}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
  /** The Player tab with these badges earned and this progress (the person has none of their own in the test club). */
  const withBadges = async (context) => {
    await context.route(`${api}/clubs/three-wolves/arena`, async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      const json = await response.json();
      if (json.me) {
        json.me.achievements = { "first-blood": "2026-11-02" };
        json.me.progress = { "hot-streak": { have: 3, need: 5 }, "social-wolf": { have: 4, need: 10 } };
      }
      return route.fulfill({ response, json });
    });
  };
  /** The shared picture as the sheet shows it (the page's CSP keeps it from reading a blob's bytes: the download below does). */
  const pictureOf = (page) => page.evaluate(() => {
    const img = document.querySelector(".share-picture .share-rank-preview img");
    return { blob: img.src.startsWith("blob:"), width: img.naturalWidth, height: img.naturalHeight };
  });
  /** A JPEG's size, read from its first start-of-frame marker; null when the bytes aren't a JPEG. */
  const jpegSize = (bytes) => {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    for (let i = 2; i < bytes.length - 9; ) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8] };
      i += 2 + ((bytes[i + 2] << 8) | bytes[i + 3]);
    }
    return null;
  };

  /**
   * Social joined (as `name` if not yet), photo uploads on, and the photo store stood in for: its handshake, the store's
   * upload API, and registering (a photo row of `email`'s that waits for a moderator, as the image check would leave it
   * without the store). Mia unless said. Returns what was stored and the registered photo's id (once a picture went up).
   */
  const withPhotoStore = async (context, token, { name = "Mia M", email = PEOPLE.member.email } = {}) => {
    const now = (await call("GET", "/social/me", token)).json;
    if (!now.profile || !now.rulesCurrent) assert.equal((await call("POST", "/social/me", token, { displayName: name, visibility: "club", adultConfirmed: true, rulesVersion: now.rulesVersion })).status, 200);
    const clubId = (await call("GET", "/social/me", token)).json.clubs[0].id;
    // The photo store is stood in for (as in the photos journey): the handshake and the store's upload API.
    const cors = { ...CORS, "access-control-allow-methods": "GET, POST, DELETE, OPTIONS" };
    const stored = [];
    // No photo store is connected in this environment: its handshake and the store itself are stood in for, and Social says uploads are on.
    await context.route(`${api}/social/me`, async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      return route.fulfill({ response, json: { ...(await response.json()), photoUpload: "token" } });
    });
    // Registering is stood in for too (the image check needs the store): a photo row that is waiting for a moderator.
    const ownerId = (await db.query(`SELECT id FROM players WHERE email = $1`, [email])).rows[0].id;
    const posted = { registered: 0 };
    await context.route(`${api}/social/clubs/${clubId}/photos`, async (route) => {
      const r = route.request();
      if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const { url, width, height, bytes } = r.postDataJSON();
      posted.registered = (await db.query(`INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes) VALUES (1, $1, 'social', 'needs_review', $2, $2, $2, $3, $4, $5) RETURNING id`, [ownerId, url, width, height, bytes])).rows[0].id;
      return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ ok: true, id: posted.registered, status: "needs_review" }) });
    });
    await context.route(`${api}/social/clubs/${clubId}/photos/upload`, async (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ type: "blob.generate-client-token", clientToken: "vercel_blob_client_e2estore_dGVzdA" }) });
    });
    await context.route("https://vercel.com/api/blob/**", async (route) => {
      const r = route.request();
      const open = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "PUT, POST, OPTIONS", "access-control-expose-headers": "*" };
      if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: open });
      const pathname = new URL(r.url()).searchParams.get("pathname");
      stored.push(pathname);
      const url = `https://e2estore.public.blob.vercel-storage.com/${pathname}`;
      return route.fulfill({ status: 200, headers: { ...open, "content-type": "application/json" }, body: JSON.stringify({ url, downloadUrl: `${url}?download=1`, pathname, contentType: "image/webp", contentDisposition: "inline" }) });
    });
    return { stored, posted };
  };

  test("ACH1 · a badge opens: locked says how far on, earned says the day; Escape closes it and focus returns to the badge", async () => {
    const { context } = await signedIn(PEOPLE.member.email);
    await withBadges(context);
    const page = await context.newPage();
    const problems = watch(page);
    try {
      await page.goto(`${APP}/player`);
      await page.waitForSelector('[data-screen="nav_player"][data-state="ready"]');
      const tile = page.getByRole("button", { name: /Hot Streak/ });
      await tile.click();
      const sheet = page.getByRole("dialog", { name: "Hot Streak" });
      await sheet.waitFor();
      await sheet.getByText("Not yet earned").waitFor();
      await sheet.getByText("Five challenge wins in a row", { exact: false }).first().waitFor();
      await sheet.getByText("3 of 5 wins in a row").waitFor();
      assert.equal(await sheet.locator("progress").getAttribute("value"), "3");
      assert.equal(await sheet.getByRole("button", { name: "Share" }).count(), 0, "nothing to share until it's earned");
      await page.keyboard.press("Escape");
      await sheet.waitFor({ state: "detached" });
      assert.equal(await page.evaluate(() => document.activeElement?.textContent?.includes("Hot Streak")), true, "focus is back on the badge");

      await page.getByRole("button", { name: /First Blood/ }).click();
      const earned = page.getByRole("dialog", { name: "First Blood" });
      await earned.getByText("Earned on 2 Nov 2026").waitFor();
      await earned.getByText("Win your first challenge").waitFor();
      assert.equal(await earned.locator("progress").count(), 0);
      await earned.getByRole("button", { name: "Share" }).waitFor();
      await earned.getByRole("button", { name: "Close" }).last().click();
      await earned.waitFor({ state: "detached" });
      assert.deepEqual(problems, []);
    } finally {
      // The Arena poll can still be on its way through a stub: let it go quietly.
      await context.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
    }
  });

  test("ACH2 · Share on an earned badge, Social on and joined: the picture is a 1080 × 1350 JPEG; Post to the club feed sends it with the caption the person edited", async () => {
    const { context, token } = await signedIn(PEOPLE.member.email);
    await withBadges(context);
    const { stored, posted } = await withPhotoStore(context, token);
    const page = await context.newPage();
    const problems = watch(page);
    const caption = `Unlocked First Blood 🏸 (${Date.now().toString(36)})`;
    try {
      await page.goto(`${APP}/player`);
      await page.waitForSelector('[data-screen="nav_player"][data-state="ready"]');
      await page.getByRole("button", { name: /First Blood/ }).click();
      const sheet = page.getByRole("dialog", { name: "First Blood" });
      await sheet.getByRole("button", { name: "Share" }).click();
      const share = page.getByRole("dialog", { name: "Share this achievement" });
      await share.locator(".share-rank-preview img").waitFor();
      const pic = await pictureOf(page);
      assert.deepEqual(pic, { blob: true, width: 1080, height: 1350 });
      await share.getByRole("img", { name: /^The card for First Blood, earned by .* on 2 Nov 2026\.$/ }).waitFor();
      const box = share.getByLabel("Caption");
      assert.equal(await box.inputValue(), "Unlocked First Blood 🏸", "the caption starts filled in");
      await share.getByRole("button", { name: /^(Share image…|Download image)$/ }).waitFor();
      await box.fill(caption);
      await share.getByRole("button", { name: "Post to Community" }).click();
      await share.getByRole("status").getByText(/^(Posted to your club feed\.|Sent\. A moderator looks at the picture before it shows\.)$/).waitFor({ timeout: 15000 });
      const row = (await db.query(`SELECT kind, photo_id, state FROM social_posts WHERE body = $1`, [caption])).rows[0];
      assert.equal(row?.kind, "photo");
      assert.equal(Number(row.photo_id), posted.registered, "the picture is the post's photo");
      assert.equal(row.state, "held", "waiting for a moderator, and the sheet said so");
      await share.getByRole("status").getByText("Sent. A moderator looks at the picture before it shows.").waitFor();
      assert.ok(stored.some((p) => p.startsWith("social-photos/")), "uploaded into the person's social folder");
      assert.deepEqual(problems.filter((p) => !/Failed to load resource/i.test(p)), []);
    } finally {
      await db.query(`DELETE FROM social_posts WHERE body = $1`, [caption]);
      if (posted.registered) await db.query(`DELETE FROM player_photos WHERE id = $1`, [posted.registered]);
      // The Arena poll can still be on its way through a stub: let it go quietly.
      await context.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
    }
  });

  test("ACH3 · Social off for the club: no Post to the club feed; a browser that can't share files downloads the JPEG; in Vietnamese; at 320 wide nothing scrolls sideways", async () => {
    const { context } = await signedIn(PEOPLE.member.email, { viewport: { width: 320, height: 640 } });
    await withBadges(context);
    await context.addInitScript(() => {
      localStorage.setItem("lp.lang", "vi");
      Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
      Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true });
    });
    await db.query(`UPDATE tenant_modules SET enabled = FALSE WHERE tenant_id = 1 AND module_id = 'social'`);
    try {
      const page = await context.newPage();
      const problems = watch(page);
      await page.goto(`${APP}/player`);
      await page.waitForSelector('[data-screen="nav_player"][data-state="ready"]');
      await page.getByRole("button", { name: /Trận Đầu/ }).click();
      const sheet = page.getByRole("dialog", { name: "Trận Đầu" });
      await sheet.getByText(/^Đạt ngày .*2026$/).waitFor();
      await sheet.getByText("Thắng thách đấu đầu tiên").first().waitFor();
      assert.equal(await sideways(page), 0);
      await sheet.getByRole("button", { name: "Chia sẻ" }).click();
      const share = page.getByRole("dialog", { name: "Chia sẻ thành tích này" });
      await share.locator(".share-rank-preview img").waitFor();
      assert.equal(await share.getByRole("button", { name: "Đăng lên bảng tin câu lạc bộ" }).count(), 0, "Social is off: no feed to post to");
      assert.equal(await share.getByLabel("Chú thích").count(), 0);
      assert.deepEqual(await pictureOf(page), { blob: true, width: 1080, height: 1350 });
      assert.equal(await sideways(page), 0);
      const [download] = await Promise.all([page.waitForEvent("download"), share.getByRole("button", { name: "Tải ảnh xuống" }).click()]);
      assert.match(download.suggestedFilename(), /^tran-dau-achievement\.jpg$/);
      const { readFile } = await import("node:fs/promises");
      const bytes = await readFile(await download.path());
      assert.deepEqual(jpegSize(bytes), { width: 1080, height: 1350 }, "the download is a 1080 × 1350 JPEG");
      // Back to the badge, then Escape closes.
      await share.getByRole("button", { name: "Quay lại huy hiệu" }).click();
      await sheet.getByRole("heading", { name: "Trận Đầu" }).waitFor();
      await page.keyboard.press("Escape");
      await sheet.waitFor({ state: "detached" });
      assert.deepEqual(problems, []);
    } finally {
      await db.query(`UPDATE tenant_modules SET enabled = TRUE WHERE tenant_id = 1 AND module_id = 'social'`);
      // The Arena poll can still be on its way through a stub: let it go quietly.
      await context.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
    }
  });

  test("ACH5 · Share on the rank card: the achievement's sheet, the same options in the same order; the caption starts as the rank and the club, is the person's to change, and is what's posted", async () => {
    // A person of its own: posting is limited per person (POST /social/posts: 10 in 10 minutes, packages/api
    // endpoints/social.ts), and by this journey Mia has posted that often in Community's journeys, so in a full run her
    // post here was refused as rate_limited ("That's the most for now").
    await db.query(`INSERT INTO players (email, first_name, last_name, claimed_at, welcome_card_dismissed_at) VALUES ('ash.sharer@e2e.test', 'Ash', 'Sharer', NOW(), NOW()) ON CONFLICT (email) DO UPDATE SET deleted_at = NULL`);
    const { context, token } = await signedIn("ash.sharer@e2e.test");
    const { stored, posted } = await withPhotoStore(context, token, { name: "Ash S", email: "ash.sharer@e2e.test" });
    const page = await context.newPage();
    const problems = watch(page);
    const caption = `New rank, same racket (${Date.now().toString(36)})`;
    try {
      await page.goto(`${APP}/player`);
      await page.waitForSelector('[data-screen="nav_player"][data-state="ready"]');
      await page.locator(".rank-card").getByRole("button", { name: "Share" }).click();
      const share = page.getByRole("dialog", { name: "Share your rank" });
      await share.locator(".share-rank-preview img").waitFor();
      await share.getByRole("img", { name: /^Your rank card: / }).waitFor();
      const box = share.getByLabel("Caption");
      assert.match(await box.inputValue(), /^.+ at .+\.$/, "the caption starts as the rank and the club");
      await share.getByText("Shown with the picture in Community.").waitFor();
      // Title, picture, caption, then Post, Share image (or Download), and Close: as an achievement's.
      const order = await share.evaluate((d) => [...d.querySelectorAll("h2, figure, textarea, button")].map((e) => (e.tagName === "BUTTON" ? e.textContent.trim() : e.tagName.toLowerCase())));
      assert.deepEqual(order.map((x) => x.replace(/^(Share image…|Download image)$/, "Share image")), ["h2", "figure", "textarea", "Post to Community", "Share image", "Close"]);
      await box.fill(caption);
      await shots(page, "rank-share-caption");
      // A refusal says what the server said (as the composer does), and a try after it posts the picture already up.
      const postsUrl = `${api}/social/posts`;
      await page.route(postsUrl, (route) => {
        const method = route.request().method();
        if (method === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
        return route.fulfill({ status: 400, headers: { ...CORS, "content-type": "application/json" }, body: '{"error":"not_allowed"}' });
      });
      await share.getByRole("button", { name: "Post to Community" }).click();
      await share.getByRole("status").getByText("Some of those words aren't allowed here. Check the community rules.").waitFor({ timeout: 15000 });
      const once = stored.length;
      assert.ok(once > 0 && stored.every((p) => p.startsWith("social-photos/")), "the picture went up once, into the person's social folder");
      await page.unroute(postsUrl);
      await share.getByRole("button", { name: "Post to Community" }).click();
      await share.getByRole("status").getByText("Sent. A moderator looks at the picture before it shows.").waitFor({ timeout: 15000 });
      const row = (await db.query(`SELECT kind, photo_id, state FROM social_posts WHERE body = $1`, [caption])).rows[0];
      assert.equal(row?.kind, "photo", "posted with the caption the person wrote");
      assert.equal(Number(row.photo_id), posted.registered, "the rank card is the post's photo");
      assert.equal(row.state, "held", "waiting for a moderator, and the sheet said so");
      assert.equal(await share.getByLabel("Caption").count(), 0, "posted: no caption to send again");
      assert.equal(stored.length, once, "the retry posted the picture already up, without uploading it again");
      assert.deepEqual(problems.filter((p) => !/Failed to load resource/i.test(p)), []);
    } finally {
      await db.query(`DELETE FROM social_posts WHERE body = $1`, [caption]);
      if (posted.registered) await db.query(`DELETE FROM player_photos WHERE id = $1`, [posted.registered]);
      // The Arena poll can still be on its way through a stub: let it go quietly.
      await context.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
      // Ash leaves the club again, so the journeys after this one see the club's people as they were.
      await db.query(`DELETE FROM club_members WHERE user_id = (SELECT id FROM players WHERE email = 'ash.sharer@e2e.test')`);
    }
  });

  // Pictures for the pull request (E2E_SHOTS=1): the sheet locked, earned and sharing, light and dark, at 393 × 852; and the card itself.
  test("ACH4 · screenshots of the sheet and the card", { skip: !process.env.E2E_SHOTS }, async () => {
    const { mkdir, writeFile } = await import("node:fs/promises");
    await mkdir(SHOTS, { recursive: true });
    for (const colorScheme of ["light", "dark"]) {
      const { context } = await signedIn(PEOPLE.member.email, { viewport: { width: 393, height: 852 }, colorScheme, deviceScaleFactor: 2 });
      await withBadges(context);
      await context.addInitScript(() => {
        Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
        Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true });
      });
      const page = await context.newPage();
      try {
        await page.goto(`${APP}/player`);
        await page.waitForSelector('[data-screen="nav_player"][data-state="ready"]');
        await page.getByRole("heading", { name: "Achievements" }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOTS}/achievements-grid-${colorScheme}.png` });
        await page.getByRole("button", { name: /Hot Streak/ }).click();
        await page.getByRole("dialog", { name: "Hot Streak" }).getByText("3 of 5 wins in a row").waitFor();
        await page.waitForTimeout(500);
        await page.screenshot({ path: `${SHOTS}/achievement-sheet-locked-${colorScheme}.png` });
        await page.keyboard.press("Escape");
        await page.getByRole("button", { name: /First Blood/ }).click();
        const sheet = page.getByRole("dialog", { name: "First Blood" });
        await sheet.getByText("Earned on 2 Nov 2026").waitFor();
        await page.waitForTimeout(500);
        await page.screenshot({ path: `${SHOTS}/achievement-sheet-earned-${colorScheme}.png` });
        await sheet.getByRole("button", { name: "Share" }).click();
        const share = page.getByRole("dialog", { name: "Share this achievement" });
        await share.locator(".share-rank-preview img").waitFor();
        await page.waitForTimeout(500);
        await page.screenshot({ path: `${SHOTS}/achievement-share-${colorScheme}.png` });
        if (colorScheme === "light") {
          const [download] = await Promise.all([page.waitForEvent("download"), share.getByRole("button", { name: "Download image" }).click()]);
          await writeFile(`${SHOTS}/achievement-card.jpg`, await (await import("node:fs/promises")).readFile(await download.path()));
        }
      } finally {
        // The Arena poll can still be on its way through a stub: let it go quietly.
        await context.unrouteAll({ behavior: "ignoreErrors" });
        await context.close();
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Loading skeletons (docs/design/loading-states.md) and going back to Home
// ---------------------------------------------------------------------------

describe("APP · loading skeletons and going back to Home", () => {
  const IPHONE = { width: 393, height: 852 };
  /** Holds `url`'s answers (not its preflight) until the returned function is called. */
  async function holdBack(context, url) {
    let release;
    const gate = new Promise((done) => (release = done));
    await context.route(url, async (route) => {
      if (route.request().method() !== "OPTIONS") await gate;
      return route.fallback();
    });
    return release;
  }
  /** The tops of a Player screen's blocks (skeleton or page): its heading and the first column's first two (the third's place
   *  depends on how many achievements the person has: no skeleton can know). */
  const playerTops = (page) =>
    page.evaluate(() => {
      const main = document.querySelector(".shell-main");
      const top = (el) => Math.round(el.getBoundingClientRect().top - main.getBoundingClientRect().top);
      const screen = document.querySelector('[data-screen="nav_player"]');
      return [screen.querySelector("h1"), ...[...screen.querySelectorAll(".me-grid > .stack:first-child > *")].slice(0, 2)].map(top);
    });

  test("APP81 · a slow page shows its own skeleton after a moment (the page's blocks where its will be, said once), then the page takes its place; with reduced motion the blocks are still", async () => {
    for (const reducedMotion of ["no-preference", "reduce"]) {
      const { context } = await signedIn(PEOPLE.member.email, { viewport: IPHONE, reducedMotion });
      const page = await context.newPage();
      const problems = watch(page);
      try {
        // Home first (the shell is up and has fetched the skeletons' chunk), the Player tab's code fetched as a finger
        // or pointer comes to it, then the tab, its stats held back.
        await page.goto(`${APP}/home`);
        await page.waitForSelector(ME_READY);
        await page.locator(".shell-nav").getByRole("link", { name: "Player" }).hover();
        await page.waitForLoadState("networkidle");
        const release = await holdBack(context, `${api}/clubs/three-wolves/me/stats`);
        await page.locator(".shell-nav").getByRole("link", { name: "Player" }).click();
        const skeleton = page.locator('[data-screen="nav_player"][data-state="loading"]');
        await skeleton.waitFor({ state: "attached" });
        // Its first moment: the room kept, nothing seen, nothing said (a quick answer would show nothing at all).
        const blocks = skeleton.locator(".sk-part");
        assert.equal(await blocks.getAttribute("data-wait"), "");
        assert.equal(await skeleton.locator("[role=status]").textContent(), "");
        await page.waitForFunction(() => !document.querySelector(".sk .sk-part[data-wait]"));
        assert.equal(await blocks.getAttribute("aria-busy"), "true");
        assert.equal(await skeleton.locator("[role=status]").textContent(), "Loading…", "one polite announcement");
        assert.equal(await blocks.getAttribute("aria-hidden"), "true", "the blocks aren't read out");
        assert.equal(await skeleton.locator("[role=status]").evaluate((el) => el.closest("[aria-hidden], [aria-busy]")), null, "the status is outside the hidden, busy blocks");
        const moving = await page.evaluate(() => [...document.querySelectorAll(".sk .skeleton")].filter((b) => getComputedStyle(b, "::after").animationName !== "none").length);
        if (reducedMotion === "reduce") assert.equal(moving, 0, "still blocks with reduced motion");
        else assert.ok(moving > 0, "a light passes over the blocks");
        const skeletonTops = await playerTops(page);
        release();
        await page.waitForSelector('[data-screen="nav_player"][data-state="ready"]');
        const pageTops = await playerTops(page);
        console.log(`APP81 (${reducedMotion}) Player block tops: skeleton ${skeletonTops.join(", ")} / page ${pageTops.join(", ")}`);
        assert.equal(pageTops.length, skeletonTops.length);
        pageTops.forEach((y, i) => assert.ok(Math.abs(y - skeletonTops[i]) <= 4, `block ${i}: skeleton at ${skeletonTops[i]}, page at ${y}`));
        assert.deepEqual(problems, []);
      } finally {
        await context.close();
      }
    }
  });

  test("APP82 · a quick answer shows no skeleton at all: the page simply appears (the skeleton waits unseen, then goes)", async () => {
    const { context } = await signedIn(PEOPLE.member.email, { viewport: IPHONE });
    const page = await context.newPage();
    try {
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      // Every frame: was a skeleton (a page's, or a part's) ever visible?
      await page.evaluate(() => {
        window.__seen = 0;
        const look = () => {
          if (document.querySelector(".sk-part:not([data-wait])")) window.__seen++;
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
      await context.route(`${api}/clubs/three-wolves/me/stats`, async (route) => {
        if (route.request().method() !== "OPTIONS") await new Promise((done) => setTimeout(done, 120));
        return route.fallback();
      });
      await page.locator(".shell-nav").getByRole("link", { name: "Player" }).click();
      await page.waitForSelector('[data-screen="nav_player"][data-state="ready"]');
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => window.__seen), 0, "no frame with a skeleton");
    } finally {
      await context.close();
    }
  });

  /**
   * Records every frame for `ms` from a click on `selector` (where it is: a locator's click would scroll to it first): what of the page move is running (lib/page-move.ts: the view
   * transition's pictures, or the shell's own CSS move on the screen), and, once Home is there, its scroll and where its
   * blocks are laid out (the CSS move's own translate taken off: a picture may move, the layout may not).
   */
  async function recordFrames(page, selector, ms = 1000) {
    await page.evaluate(([selector, ms]) => {
      window.__frames = [];
      const t0 = performance.now();
      const rec = () => {
        const main = document.querySelector(".shell-main");
        const screen = document.querySelector(".shell-main > .screen");
        const shift = screen ? parseFloat(getComputedStyle(screen).translate) || 0 : 0;
        const anims = document.getAnimations().filter((a) => a.playState === "running");
        const home = location.pathname === "/home" && document.querySelector(".home-lead");
        window.__frames.push({
          path: location.pathname,
          // "::view-transition-new(root) move-up", "screen enter-back": the move, by its pictures' or the screen's animation.
          move: anims.filter((a) => a.effect?.pseudoElement?.includes("(root)") || a.effect?.target === screen).map((a) => `${a.effect.pseudoElement ?? "screen"} ${a.animationName}`).sort(),
          scroll: home ? main.scrollTop : null,
          blocks: home ? [...document.querySelectorAll(".home-lead > *, .home-area > *")].map((b) => { const r = b.getBoundingClientRect(); return `${Math.round(r.left - shift)}:${Math.round(r.top)}`; }) : null,
          sliding: home ? [...document.querySelectorAll(".home-lead > *, .home-area, .home-area > *")].some((b) => b.getAnimations().some((a) => a.playState === "running")) : false,
        });
        if (performance.now() - t0 < ms) requestAnimationFrame(rec);
      };
      requestAnimationFrame(rec);
      document.querySelector(selector).click();
    }, [selector, ms]);
    await page.waitForTimeout(ms + 500);
    return page.evaluate(() => window.__frames);
  }
  // How each kind of browser moves: with view transitions (Chromium, Android's WebView, iOS 18+), without them (iOS 15 to 17:
  // the shell's CSS move), and with reduced motion (nothing: no view transition at all).
  const MOVES = {
    "view transition": { forward: ["::view-transition-new(root) enter-forward", "::view-transition-old(root) move-behind"], back: ["::view-transition-new(root) move-up", "::view-transition-old(root) move-off"] },
    "no view transition": { forward: ["screen enter-forward"], back: ["screen enter-back"] },
    "reduced motion": { forward: [], back: [] },
  };

  // Home's shop shortcut is gone (the shop is reached from My profile now): the second page of its own that Home opens
  // is the full calendar, from the Play calendar's "Show all" (the calendar opened inside the status card, which also
  // gives Home the length to be left scrolled down).
  test("APP83 · back to Home from a page of its own (Messages, the full calendar): it moves as a pushed page does, in reverse, yet Home is where it was left, laid out once, from the first frame (a slow phone)", async () => {
    for (const [kind, want] of Object.entries(MOVES)) {
      const { context } = await signedIn(PEOPLE.member.email, { viewport: IPHONE, hasTouch: true, isMobile: true, reducedMotion: kind === "reduced motion" ? "reduce" : "no-preference" });
      if (kind === "no view transition") await context.addInitScript(() => delete Document.prototype.startViewTransition);
      const page = await context.newPage();
      const problems = watch(page);
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      try {
        await page.goto(`${APP}/home`);
        await page.waitForSelector(ME_READY);
        await page.waitForLoadState("networkidle");
        await openCalendar(page);
        await page.waitForLoadState("networkidle");
        await page.waitForTimeout(1200);
        for (const [via, to] of [[".top-actions a[href='/inbox']", "/inbox"], [".next-cal .cal-foot a[href='/calendar']", "/calendar"]]) {
          const where = `${kind}, ${to}`;
          await page.evaluate(() => (document.querySelector(".shell-main").scrollTop = 600));
          await page.waitForTimeout(300);
          const left = await page.evaluate(() => ({ scroll: document.querySelector(".shell-main").scrollTop, blocks: [...document.querySelectorAll(".home-lead > *, .home-area > *")].map((b) => { const r = b.getBoundingClientRect(); return `${Math.round(r.left)}:${Math.round(r.top)}`; }) }));
          assert.ok(left.scroll > 100, `${where}: Home left scrolled down (${left.scroll} px)`);
          const forward = await recordFrames(page, via, 700);
          await page.waitForURL(`**${to}`);
          const forwardMoves = [...new Set(forward.flatMap((f) => f.move))].sort();
          assert.deepEqual(forwardMoves.filter((m) => !m.includes("-ua-")), want.forward, `${where}: forward moves as ${want.forward.join(" + ") || "nothing"}`);
          // Back with the top bar's Back; every frame for a second is recorded.
          const frames = (await recordFrames(page, ".head-back")).filter((f) => f.scroll !== null);
          assert.ok(frames.length > 5, `${where}: Home's frames after Back: ${frames.length}`);
          console.log(`APP83 ${where}: left at ${left.scroll} px, back at ${frames[0].scroll} px; first frame's blocks ${frames[0].blocks.join(",")} (left ${left.blocks.join(",")}); moving ${frames.filter((f) => f.move.length).length} of ${frames.length} frames`);
          const backMoves = [...new Set(frames.flatMap((f) => f.move))].sort();
          assert.deepEqual(backMoves.filter((m) => !m.includes("-ua-")), want.back, `${where}: Back moves as ${want.back.join(" + ") || "nothing"} (the same move reversed)`);
          if (kind === "reduced motion") assert.deepEqual(backMoves, [], `${where}: nothing moves, not even a view transition's cross-fade`);
          else assert.ok(frames.filter((f) => f.move.length).length >= 3, `${where}: Back is seen moving (${frames.filter((f) => f.move.length).length} frames)`);
          // The top bar's Back is gone with the page it was on: the focus is on Home's content, as after any link.
          assert.equal(await page.evaluate(() => document.activeElement?.id), "main", `${where}: the focus after Back`);
          for (const [i, f] of frames.entries()) {
            assert.equal(f.scroll, left.scroll, `${where}, frame ${i}: scrolled to ${f.scroll}, left at ${left.scroll}`);
            assert.deepEqual(f.blocks, left.blocks, `${where}, frame ${i}: Home's blocks laid out where they were left`);
            assert.equal(f.sliding, false, `${where}, frame ${i}: no block slides in on a return`);
          }
        }
        assert.deepEqual(problems, []);
      } finally {
        await context.close();
      }
    }
  });

  test("APP83b · Back mid-move: a frame differs from the last (it moves), and with E2E_SHOTS a filmstrip of it in .scratch", async () => {
    const SHOTS = process.env.E2E_SHOTS ? path.resolve(APP_DIR, "..", "..", ".scratch") : null;
    if (SHOTS) mkdirSync(SHOTS, { recursive: true });
    for (const kind of ["view transition", "no view transition"]) {
      const { context } = await signedIn(PEOPLE.member.email, { viewport: IPHONE, hasTouch: true, isMobile: true, deviceScaleFactor: SHOTS ? 2 : 1 });
      if (kind === "no view transition") await context.addInitScript(() => delete Document.prototype.startViewTransition);
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      try {
        await page.goto(`${APP}/home`);
        await page.waitForSelector(ME_READY);
        await page.waitForLoadState("networkidle");
        // The Play calendar open inside the status card: Home long enough to be left scrolled down (streamlined, it is short).
        await openCalendar(page);
        await page.evaluate(() => (document.querySelector(".shell-main").scrollTop = 600));
        // (The router notes a scroll from its scroll event, a frame later.)
        await page.waitForTimeout(300);
        const left = await page.evaluate(() => document.querySelector(".shell-main").scrollTop);
        assert.ok(left > 100, `${kind}: Home left scrolled down (${left} px)`);
        await page.evaluate(() => document.querySelector(".top-actions a[href='/inbox']").click());
        await page.waitForURL("**/inbox");
        await page.waitForTimeout(800);
        // A twelfth of the speed, so the frames can be taken while it moves.
        await cdp.send("Animation.enable");
        await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 / 12 });
        await page.evaluate(() => document.querySelector(".head-back").click());
        const film = [];
        for (let i = 0; i < 5; i++) {
          await page.waitForTimeout(i === 0 ? 120 : 650);
          film.push(await page.screenshot(SHOTS ? { path: `${SHOTS}/back-filmstrip-${kind === "view transition" ? "vt" : "css"}-${i}.png` } : {}));
        }
        await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 });
        await page.waitForTimeout(600);
        const still = await page.screenshot();
        assert.ok(!film[0].equals(still) && !film[1].equals(still), `${kind}: the first frames after Back differ from where it ends`);
        assert.equal(await page.evaluate(() => document.querySelector(".shell-main").scrollTop), left, `${kind}: where it was left`);
      } finally {
        await context.close();
      }
    }
  });

  test("APP83c · a tab tapped from a page of its own (iPad's rail stays there) is no move back: nothing slides, with or without view transitions", async () => {
    for (const kind of ["view transition", "no view transition"]) {
      const { context } = await signedIn(PEOPLE.member.email, { viewport: { width: 820, height: 1180 } });
      if (kind === "no view transition") await context.addInitScript(() => delete Document.prototype.startViewTransition);
      const page = await context.newPage();
      try {
        await page.goto(`${APP}/profile`);
        await page.waitForSelector(PROFILE_READY);
        assert.equal(await page.locator(".shell").getAttribute("data-nav"), "rail");
        await page.waitForTimeout(500);
        const frames = await recordFrames(page, ".shell-nav a[href='/home']", 800);
        assert.equal(frames.at(-1).path, "/home");
        assert.deepEqual([...new Set(frames.flatMap((f) => f.move))], [], `${kind}: no page move for a tab`);
      } finally {
        await context.close();
      }
    }
  });

  test("APP83d · Home's Play calendar card (its own chunk, fetched with Home's) is there with Home's first frame; the place kept for it while its code comes is the card's height", async () => {
    const { context } = await signedIn(PEOPLE.member.email, { viewport: IPHONE });
    await context.addInitScript(() => {
      window.__calSkeleton = 0;
      const look = () => {
        if (document.querySelector(".cal-skeleton")) window.__calSkeleton++;
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    const page = await context.newPage();
    try {
      // The calendar opens inside the status card: opened, its code is already here (fetched with Home's).
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      await openCalendar(page);
      assert.equal(await page.evaluate(() => window.__calSkeleton), 0, "opened: no frame without the card");
      // Left open (kept on this device), Home starts with it: there with Home's first frame.
      await page.reload();
      await page.waitForSelector(ME_READY);
      await page.locator(".cal-card").waitFor();
      assert.equal(await page.evaluate(() => window.__calSkeleton), 0, "no frame without the card");
      for (const view of ["Week", "List"]) {
        const button = page.getByRole("region", { name: "Play calendar" }).getByRole("button", { name: view, exact: true });
        if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
        await page.waitForTimeout(300);
        const [card, kept] = await page.evaluate((view) => {
          const card = document.querySelector(".cal-card");
          const kept = Object.assign(document.createElement("div"), { className: "card skeleton cal-skeleton" });
          kept.dataset.view = view.toLowerCase();
          card.after(kept);
          const sizes = [card.getBoundingClientRect().height, kept.getBoundingClientRect().height];
          kept.remove();
          return sizes.map(Math.round);
        }, view);
        console.log(`APP83d ${view}: the card ${card} px, its place while it loads ${kept} px`);
        assert.ok(Math.abs(card - kept) <= 24, `the ${view} card ${card} px, the place kept ${kept} px`);
      }
    } finally {
      await context.close();
    }
  });
});

describe("APP · loading: a page without a skeleton, and a club switch", () => {
  test("APP84 · the tracker's code on its way: Vision stays on screen until the tracker is there (never a blank page)", async () => {
    const { context } = await signedIn(PEOPLE.member.email, { viewport: { width: 393, height: 852 } });
    const page = await context.newPage();
    try {
      await page.goto(`${APP}/vision`);
      await page.waitForSelector('[data-screen="nav_vision"][data-state="ready"]');
      // The tracker's chunk held back 1.5 s (a pointer resting on the link would fetch it early: the tap is a plain click).
      await context.route(/\/assets\/VisionTrack-[^/]*\.js$/, async (route) => {
        await new Promise((done) => setTimeout(done, 1500));
        return route.fallback();
      });
      await page.evaluate(() => {
        window.__frames = [];
        const t0 = performance.now();
        const rec = () => {
          const vision = document.querySelector('[data-screen="nav_vision"]');
          const tracker = document.querySelector('[data-screen="vision_track"]');
          window.__frames.push({ t: Math.round(performance.now() - t0), vision: !!vision?.checkVisibility(), tracker: !!tracker });
          if (!tracker && performance.now() - t0 < 6000) requestAnimationFrame(rec);
        };
        requestAnimationFrame(rec);
        document.querySelector('.shell-main a[href^="/vision/track"]').click();
      });
      await page.waitForSelector('[data-screen="vision_track"]', { state: "attached", timeout: 15000 });
      const frames = await page.evaluate(() => window.__frames);
      const blank = frames.filter((f) => !f.vision && !f.tracker);
      console.log(`APP84: ${frames.length} frames until the tracker (${frames.at(-1).t} ms), ${blank.length} without Vision or the tracker`);
      assert.ok(frames.at(-1).t >= 1000, "the chunk was held back");
      assert.deepEqual(blank, [], "Vision stays up while the tracker's code comes");
    } finally {
      await context.close();
    }
  });

  test("APP85 · switching to a club whose screens aren't saved on this device: the page's skeleton in place, never the app's mark over the page", async () => {
    const { context } = await signedIn(PEOPLE.member.email, { viewport: { width: 393, height: 852 } });
    await withSecondClub(context);
    const page = await context.newPage();
    const problems = watch(page);
    try {
      await page.goto(`${APP}/player`);
      await page.waitForSelector('[data-screen="nav_player"][data-state="ready"]');
      let release;
      const gate = new Promise((done) => (release = done));
      await context.route(`${api}/clubs/harbour-smash/me/stats`, async (route) => {
        if (route.request().method() !== "OPTIONS") await gate;
        return route.fallback();
      });
      await page.evaluate(() => {
        window.__marks = 0;
        window.__skeleton = 0;
        const look = () => {
          if (document.querySelector(".shell-main .splash")) window.__marks++;
          if (document.querySelector('.sk[data-screen="nav_player"] .sk-part:not([data-wait])')) window.__skeleton++;
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
      await page.getByRole("button", { name: /Three Wolves Badminton Club, Switch club/ }).click();
      await page.getByRole("button", { name: "Harbour Smash" }).click();
      await page.waitForFunction(() => window.__skeleton > 0, null, { timeout: 5000 });
      release();
      await page.waitForSelector('[data-screen="nav_player"][data-state="ready"]');
      assert.equal(await page.locator(".shell-head .club-name").textContent(), "Harbour Smash");
      assert.equal(await page.evaluate(() => window.__marks), 0, "no frame with the app's mark in the page");
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });
});

// ---------------------------------------------------------------------------
// Sheets and dialogs on iPhone Duo's outer display (styles/app.css .dialog, .dialog.sheet: --dialog-*). The store app
// shows the system's tab bar and top buttons as capsules in a column on the trailing edge, and that column is the
// page's right safe area; the web's side layout keeps its own capsules there (--side-column). Every sheet, dialog and
// the photo viewer's controls keep out of it, as the page does; elsewhere (a phone, iPad) they are where they were.
// ---------------------------------------------------------------------------

describe("APP · sheets and dialogs clear of iPhone Duo's capsules", () => {
  const SHOTS = process.env.E2E_SHOTS ? path.resolve(APP_DIR, "..", "..", ".scratch") : null;
  const DUO_INSETS = { top: 0, right: 83, bottom: 21, left: 0 };
  /**
   * iPhone Duo's store app on the outer display: Capacitor with the shell's Nav and Status plugins, answering as the shell
   * does there (lib/native/nav.ts, status.ts). The bars are the system's, so they aren't drawn here: their room is the
   * safe area (set with CDP). `window.__nav(event)` sends a tap on them; a change of the bars reports a new room.
   */
  async function duoStoreApp(context, insets = DUO_INSETS) {
    await context.addInitScript((insets) => {
      const listeners = {};
      let report = { available: true, insets: { top: insets.top, bottom: insets.bottom, leading: insets.left, trailing: insets.right }, barTop: 0 };
      const on = (event, fn) => ((listeners[event] ??= []).push(fn), { remove: async () => void (listeners[event] = listeners[event].filter((f) => f !== fn)) });
      window.__nav = (event, data) => (listeners[event] ?? []).forEach((fn) => fn(data));
      let focus = null;
      window.Capacitor = {
        isNativePlatform: () => true,
        getPlatform: () => "ios",
        Plugins: {
          Nav: {
            get: async () => report,
            set: async (state) => {
              // The system's bars step aside (a page of its own) or come back a moment later, and report their new room.
              if (focus !== null && focus !== state.focus) setTimeout(() => window.__nav("navChange", (report = { ...report, barTop: state.focus ? 44 : 0 })), 80);
              focus = state.focus;
              return report;
            },
            addListener: on,
          },
          Status: { get: async () => ({ width: innerWidth, height: innerHeight, frame: { x: innerWidth - insets.right, y: 0, width: insets.right, height: 165 } }), addListener: on },
        },
      };
    }, insets);
  }
  const POSES = [
    { name: "Duo outer, store app", viewport: { width: 458, height: 667 }, insets: DUO_INSETS, store: true, duo: true },
    { name: "Duo outer, web side layout", viewport: { width: 466, height: 678 }, insets: null, duo: true },
    { name: "Duo outer, web side layout with iOS's insets", viewport: { width: 458, height: 667 }, insets: DUO_INSETS, duo: true },
    { name: "iPhone", viewport: { width: 393, height: 852 } },
    { name: "small phone", viewport: { width: 320, height: 568 } },
    { name: "iPad", viewport: { width: 820, height: 1180 } },
  ];
  async function open(pose) {
    const { context } = await signedIn(PEOPLE.member.email, { viewport: pose.viewport, screen: pose.viewport, hasTouch: true, isMobile: true, deviceScaleFactor: SHOTS ? 2 : 1 });
    if (pose.store) await duoStoreApp(context, pose.insets);
    const page = await context.newPage();
    if (pose.insets) await (await context.newCDPSession(page)).send("Emulation.setSafeAreaInsetsOverride", { insets: pose.insets });
    return { context, page };
  }
  /** Where the page's own content stops on the right (the column the capsules have is beyond it). */
  const pageEdge = (page) => page.evaluate(() => { const m = document.querySelector(".shell-main"); return m.getBoundingClientRect().right - parseFloat(getComputedStyle(m).paddingRight); });

  test("APP-DUO-SHEETS · the achievement sheet and its sharing, Home's ⋮ sheet, a player's card and the photo viewer's controls: never under the capsules on the outer display; on a phone a sheet still spans the width from the bottom edge, on iPad a dialog is centred", async () => {
    const shop = await seedShop(db);
    await db.query(`UPDATE shop_products SET images = $2 WHERE id = $1`, [shop.product, JSON.stringify(["https://img.example/tee-1.png", "https://img.example/tee-2.png"])]);
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
    const problems = [];
    try {
      for (const pose of POSES) {
        const { context, page } = await open(pose);
        const errors = watch(page);
        try {
          await context.route("https://img.example/**", (route) => route.fulfill({ status: 200, contentType: "image/png", body: png }));
          await context.route(`${api}/clubs/three-wolves/arena`, async (route) => {
            if (route.request().method() !== "GET") return route.fallback();
            const response = await route.fetch();
            const json = await response.json();
            if (json.me) json.me.achievements = { "first-blood": "2026-11-02" };
            return route.fulfill({ response, json });
          });
          const { width: W, height: H } = pose.viewport;
          const shot = async (name) => SHOTS && pose.duo && (await page.screenshot({ path: `${SHOTS}/duo-sheets-${pose.store ? "store" : pose.insets ? "side-insets" : "side"}-${name}.png` }));
          /** A sheet or dialog: inside the window, and clear of the column (the Duo), else a phone's sheet across the bottom or iPad's centred dialog. */
          const check = async (what, locator, kind) => {
            // Where it comes to rest (a sheet slides up as it opens).
            await locator.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished.catch(() => {}))));
            const b = await locator.boundingBox();
            const where = `${pose.name}: ${what}`;
            if (!b) return problems.push(`${where}: not shown`);
            const right = b.x + b.width;
            if (b.x < -1 || right > W + 1 || b.y < -1 || b.y + b.height > H + 1) problems.push(`${where}: outside the window ${JSON.stringify(b)}`);
            if (pose.duo) {
              const edge = await pageEdge(page);
              if (right > edge + 1) problems.push(`${where}: under the capsules' column (right ${Math.round(right)}, the page stops at ${Math.round(edge)})`);
            } else if (kind === "sheet" && W < 600) {
              if (b.x > 1 || right < W - 1 || b.y + b.height < H - 1) problems.push(`${where}: not a sheet across the bottom ${JSON.stringify(b)}`);
            } else if (Math.abs(b.x + b.width / 2 - W / 2) > 2) problems.push(`${where}: not centred ${JSON.stringify(b)}`);
          };

          // Home's ⋮ on a play day (in the Play calendar, opened inside the status card): its actions, in a sheet.
          await page.goto(`${APP}/home`);
          await page.waitForSelector(ME_READY);
          await openCalendar(page);
          await page.getByRole("button", { name: /^Actions for / }).first().click();
          const actions = page.getByRole("dialog", { name: /^Actions for / });
          await check("Home's ⋮ sheet", actions, "sheet");
          await shot("home-actions");
          await page.keyboard.press("Escape");
          await actions.waitFor({ state: "detached" });

          // An achievement, then sharing it (the same sheet).
          await page.goto(`${APP}/player`);
          await page.waitForSelector('[data-screen="nav_player"][data-state="ready"]');
          await page.getByRole("button", { name: /First Blood/ }).click();
          const sheet = page.getByRole("dialog", { name: "First Blood" });
          await sheet.getByText("Earned on 2 Nov 2026").waitFor();
          await check("the achievement sheet", sheet, "sheet");
          const share = await sheet.getByRole("button", { name: "Share" }).boundingBox();
          if (pose.duo && share.x + share.width > (await pageEdge(page)) + 1) problems.push(`${pose.name}: the achievement's Share is under the capsules`);
          await shot("achievement");
          await sheet.getByRole("button", { name: "Share" }).click();
          const sharing = page.getByRole("dialog", { name: "Share this achievement" });
          await sharing.waitFor();
          await check("sharing an achievement", sharing, "sheet");
          await shot("achievement-share");
          await page.keyboard.press("Escape");
          await sharing.waitFor({ state: "detached" });

          // A player's card on the Leaderboard: a dialog.
          await page.goto(`${APP}/leaderboard`);
          await page.waitForSelector('[data-screen="nav_leaderboard"][data-state="ready"]');
          const row = page.locator(".board-row .board-button").first();
          if (await row.count()) {
            await row.click();
            await check("a player's card", page.locator("dialog[open]"), "dialog");
            await shot("player-card");
            await page.keyboard.press("Escape");
          }

          // The shop's photo viewer: full screen by design, its controls clear of the column.
          await page.goto(`${APP}/shop`);
          await page.waitForSelector(SHOP_READY);
          await page.locator("article.product", { hasText: "E2E Tee" }).getByRole("button", { name: "View photo 1 larger" }).click();
          const viewer = page.locator("dialog.photo-viewer[open]");
          await viewer.waitFor();
          await page.waitForTimeout(400);
          const vb = await viewer.boundingBox();
          if (vb.width < W - 1 || vb.height < H - 1) problems.push(`${pose.name}: the photo viewer isn't full screen ${JSON.stringify(vb)}`);
          const edge = pose.duo ? await pageEdge(page) : W;
          for (const sel of [".viewer-close", ".viewer-zoom", ".viewer-prev", ".viewer-next"]) {
            const c = await viewer.locator(sel).boundingBox();
            if (!c || c.x < 0 || c.x + c.width > edge + 1 || c.y < 0 || c.y + c.height > H) problems.push(`${pose.name}: the viewer's ${sel} at ${JSON.stringify(c)} (the page stops at ${Math.round(edge)})`);
          }
          const count = await viewer.locator(".viewer-count").evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().right; });
          if (count > edge + 1) problems.push(`${pose.name}: the photo count is under the capsules`);
          await shot("photo-viewer");
          await page.keyboard.press("Escape");

          problems.push(...errors.filter((e) => !/status of (404|503)|Failed to load resource/.test(e)).map((e) => `${pose.name}: ${e}`));
        } finally {
          await context.unrouteAll({ behavior: "ignoreErrors" });
          await context.close();
        }
      }
    } finally {
      await shop.undo();
    }
    assert.deepEqual(problems, []);
  });

  test("APP-DUO-BACK · the store app on the outer display: the system's Back moves the page back as the top bar's does, the page you leave stays on screen while the system's bars come back (never a blank frame), and Home is where it was left", async () => {
    const { context, page } = await open(POSES[0]);
    const errors = watch(page);
    try {
      await page.goto(`${APP}/home`);
      await page.waitForSelector(ME_READY);
      await page.waitForLoadState("networkidle");
      assert.equal(await page.locator(".shell[data-native-nav]").count(), 1, "the system's bars are the shell's");
      // A page of its own from Home (its shop shortcut is gone): the full calendar, from the Play calendar's "Show all".
      await openCalendar(page);
      await page.evaluate(() => (document.querySelector(".shell-main").scrollTop = 400));
      await page.waitForTimeout(300);
      const left = await page.evaluate(() => ({ scroll: document.querySelector(".shell-main").scrollTop, blocks: [...document.querySelectorAll(".home-lead > *, .home-area > *")].map((b) => Math.round(b.getBoundingClientRect().top)) }));
      assert.ok(left.scroll > 100, `Home left scrolled down (${left.scroll} px)`);
      await page.evaluate(() => document.querySelector(".next-cal .cal-foot a[href='/calendar']").click());
      await page.waitForURL("**/calendar");
      await page.waitForSelector(CALENDAR_READY);
      await page.waitForTimeout(600);
      await page.evaluate(() => {
        window.__frames = [];
        const t0 = performance.now();
        const rec = () => {
          const screen = document.querySelector(".shell-main > .screen");
          // Home drawn (the address changes a frame before the page does).
          const home = location.pathname === "/home" && document.querySelector(".home-lead");
          window.__frames.push({
            path: location.pathname,
            hidden: !!document.querySelector(".shell[data-settling]") || !screen || getComputedStyle(screen).opacity === "0",
            move: document.getAnimations().filter((a) => a.playState === "running" && a.effect?.pseudoElement?.includes("(root)")).map((a) => a.animationName).filter((n) => !n.startsWith("-ua-")).sort(),
            scroll: home ? document.querySelector(".shell-main").scrollTop : null,
            blocks: home ? [...document.querySelectorAll(".home-lead > *, .home-area > *")].map((b) => Math.round(b.getBoundingClientRect().top)) : null,
          });
          if (performance.now() - t0 < 1200) requestAnimationFrame(rec);
        };
        requestAnimationFrame(rec);
        window.__nav("backTapped");
      });
      await page.waitForTimeout(1700);
      const frames = await page.evaluate(() => window.__frames);
      const moved = frames.filter((f) => f.move.length);
      assert.ok(moved.length >= 3, `the system's Back moves the page (${moved.length} frames)`);
      assert.deepEqual([...new Set(moved.map((f) => f.move.join("+")))], ["move-off+move-up"], "the same move as the top bar's Back");
      assert.deepEqual(frames.filter((f) => f.hidden).map((f) => f.path), [], "no frame without a page");
      const home = frames.filter((f) => f.scroll !== null);
      assert.ok(home.length > 5, `Home's frames: ${home.length}`);
      for (const f of home) {
        assert.equal(f.scroll, left.scroll, `Home scrolled to ${f.scroll}, left at ${left.scroll} (${home.map((x) => x.scroll).join(",")})`);
        assert.deepEqual(f.blocks, left.blocks, "Home's blocks where they were left");
      }
      // A sheet open: the system's Back closes it first (as Escape and Android's back button do), and stays on the page.
      await allDays(page);
      await page.getByRole("button", { name: /^Actions for / }).first().click();
      const sheet = page.getByRole("dialog", { name: /^Actions for / });
      await sheet.waitFor();
      await page.evaluate(() => window.__nav("backTapped"));
      await sheet.waitFor({ state: "detached" });
      await page.waitForTimeout(400);
      assert.equal(new URL(page.url()).pathname, "/calendar", "Back closed the sheet, nothing more");
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
});
