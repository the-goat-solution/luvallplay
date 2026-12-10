// Screenshots of the Marketplace's screens (Marketplace plan, Task 7a) and of
// Home with "From players", for the design review in docs/design/marketplace/:
// the same harness as the journeys (tests/e2e/app.mjs: a production build of
// apps/web on a fresh local Postgres, the app's production build on its own
// origin), the Marketplace on for Three Wolves, with believable listings:
// players' gear with a question answered, a buyer waiting, and one of the
// club's own listings. Their photos are flat drawings served for the store's
// address in the browser (no real product's photos).
//
//   (cd ../web && E2E_BUILD=1 pnpm build) && node tests/e2e/market-shots.mjs [folder]
//
// [folder] is relative to the repository root (default docs/design/marketplace).
// Home, Browse and a listing at phone 390×844 and tablet 1024×1366; the form,
// My listings, Join and a club's listing at phone size; each in light and
// dark, English and Vietnamese: 40 images, the full page in a window as tall
// as it (deviceScaleFactor 1). Synthetic people only; email is captured.
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const APP_DIR = path.resolve(import.meta.dirname, "..", "..");
const ROOT = path.resolve(APP_DIR, "..", "..");
const WEB_DIR = path.resolve(APP_DIR, "..", "web");
const PORT = Number(process.env.E2E_SHOTS_PORT ?? 4176);
const APP = `http://localhost:${PORT}`;
const OUT = "dist-shots";
const DIR = path.resolve(ROOT, process.argv[2] ?? "docs/design/marketplace");
const STORE = "https://shots.public.blob.vercel-storage.com";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = createRequire(path.join(WEB_DIR, "package.json"))("pg");

const SIZES = { phone: { width: 390, height: 844 }, tablet: { width: 1024, height: 1366 } };

// The listings' photos: flat drawings on a light ground.
const svg = (bg, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="${bg}"/>${body}</svg>`;
const DRAWINGS = {
  racquet: svg("#e9eef2", `<ellipse cx="200" cy="130" rx="78" ry="100" fill="none" stroke="#1d3b57" stroke-width="14"/><path d="M200 230 L200 360" stroke="#1d3b57" stroke-width="16" stroke-linecap="round"/><rect x="186" y="300" width="28" height="70" rx="8" fill="#c9572c"/><path d="M140 90 L260 170 M140 170 L260 90 M130 130 L270 130 M200 40 L200 220" stroke="#1d3b57" stroke-width="3" opacity=".5"/>`),
  racquet2: svg("#eef0ea", `<ellipse cx="200" cy="130" rx="78" ry="100" fill="none" stroke="#3d5a2a" stroke-width="14"/><path d="M200 230 L200 360" stroke="#3d5a2a" stroke-width="16" stroke-linecap="round"/><rect x="186" y="300" width="28" height="70" rx="8" fill="#e8e2d0"/>`),
  shoes: svg("#f2efe9", `<path d="M60 250 Q70 180 140 190 L210 200 Q260 210 300 250 L340 262 Q356 270 350 290 L70 290 Q54 280 60 250 Z" fill="#ffffff" stroke="#2c3e50" stroke-width="8"/><path d="M70 290 L350 290" stroke="#c9572c" stroke-width="14"/><path d="M150 200 L170 240 M180 204 L196 244 M210 208 L222 246" stroke="#2c3e50" stroke-width="5"/>`),
  bag: svg("#edf1ef", `<rect x="70" y="150" width="260" height="170" rx="40" fill="#1f3550"/><path d="M130 150 Q130 90 200 90 Q270 90 270 150" fill="none" stroke="#1f3550" stroke-width="16"/><rect x="90" y="200" width="220" height="16" fill="#c9572c"/>`),
  tube: svg("#eef2ee", `<rect x="160" y="60" width="80" height="290" rx="20" fill="#2d6a3e"/><rect x="160" y="150" width="80" height="70" fill="#ffffff" opacity=".85"/><circle cx="200" cy="60" r="32" fill="#ffffff" stroke="#2d6a3e" stroke-width="8"/>`),
  grips: svg("#f3eef0", `<g transform="rotate(-20 200 200)"><rect x="90" y="120" width="220" height="44" rx="22" fill="#7a1f3d"/><rect x="90" y="180" width="220" height="44" rx="22" fill="#e9b949"/><rect x="90" y="240" width="220" height="44" rx="22" fill="#1d3b57"/></g>`),
  shirt: svg("#eef1f4", `<path d="M140 80 L80 120 L104 172 L128 160 L128 320 L272 320 L272 160 L296 172 L320 120 L260 80 Q200 116 140 80 Z" fill="#184467"/>`),
};

process.env.APP_ORIGINS = APP;
process.env.PLAYER_APP_URL = APP;
process.chdir(WEB_DIR);
const e2e = await import(path.join(WEB_DIR, "scripts/e2e/env.mjs"));
const { PEOPLE, JOIN_CLUB_SQL } = e2e;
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

  // ── Seed ────────────────────────────────────────────────────────────────
  const tokens = {};
  for (const who of ["member", "coach", "player", "owner"]) {
    const id = (await db.query(`SELECT id FROM players WHERE email = $1`, [PEOPLE[who].email])).rows[0].id;
    await db.query(JOIN_CLUB_SQL, [id]);
    const token = randomBytes(32).toString("base64url");
    await db.query(`INSERT INTO player_sessions (player_id, token_hash, user_agent, expires_at) VALUES ($1, $2, 'e2e-shots', NOW() + INTERVAL '90 days')`, [id, createHash("sha256").update(token).digest("hex")]);
    tokens[who] = { id, token, email: PEOPLE[who].email };
  }
  const call = async (method, p, token, body) => {
    const r = await fetch(`${api}${p}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${JSON.stringify(json)}`);
    return json;
  };
  await db.query(`UPDATE tenants SET terms = terms || '{"contact_email": "club.desk@e2e.test"}'::jsonb WHERE id = 1`);
  // An approved listing photo of this person's, as the upload and the image check leave it.
  let n = 0;
  const photo = async (who, drawing) => {
    const url = `${STORE}/market-photos/${tokens[who].id}/${drawing}-${++n}.svg`;
    return (await db.query(`INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes) VALUES (1, $1, 'market', 'approved', $2, $2, $2, 400, 400, 2000) RETURNING id`, [tokens[who].id, url])).rows[0].id;
  };
  for (const [who, name] of [["member", "Mia M."], ["coach", "Cora C."], ["player", "Pete P."]]) {
    await call("POST", "/market/me", tokens[who].token, { adultConfirmed: true, rulesVersion: "2026-12-10", displayName: name });
  }
  const list = async (who, drawings, body) =>
    (await call("POST", "/market/listings", tokens[who].token, { clubId: 1, sport: "badminton", city: "Hamilton", photoIds: await Promise.all(drawings.map((d) => photo(who, d))), ...body })).listing;
  const pause = () => new Promise((r) => setTimeout(r, 1100));
  await list("coach", ["grips"], { title: "Towel grips, 3 unopened", priceMinor: 1200, category: "strings_grips", condition: "new", description: "Bought too many. Still in the packet." });
  await pause();
  await list("player", ["shoes"], { title: "Court shoes, size 42, worn twice", priceMinor: 4000, category: "shoes", condition: "like_new", description: "Yonex Power Cushion 65Z. Too small for me, worn for two sessions on a wooden floor.", city: "Cambridge" });
  await pause();
  await list("coach", ["bag"], { title: "Racquet bag, holds 6", priceMinor: 0, category: "bags", condition: "fair", description: "Zip on the side pocket is stiff. Free to someone who'll use it." });
  await pause();
  const racquet = await list("member", ["racquet", "racquet2"], { title: "Yonex Astrox 88D, 4U, restrung in October", priceMinor: 15000, category: "racquets", condition: "good", description: "Restrung with BG66 at 25 lb in October.\n\nLight scuffs on the frame top; no cracks. Original grip under a new towel grip." });
  await pause();
  // A question answered on Mia's racquet, and Pete waiting to buy it.
  const q = (await call("POST", `/market/listings/${racquet.id}/questions`, tokens.player.token, { body: "Is the grip size G5? And would you post it to Cambridge?" })).question;
  await call("PUT", `/market/questions/${q.id}/answer`, tokens.member.token, { body: "Yes, G5. I'd rather meet at Friday's play day than post it." });
  await call("POST", `/market/listings/${racquet.id}/commitments`, tokens.player.token, { termsVersion: racquet.termsVersion, consentToShareEmail: true });
  // The club's own tube of shuttles (as Admin → Club listings leaves it).
  const clubPhoto = await photo("owner", "tube");
  const club = (await db.query(
    `INSERT INTO market_listings (seller_player_id, club_id, seller_club_id, sport, category, condition, title, description, search_text, price_minor, currency, city, expires_at)
     VALUES ($1, 1, 1, 'badminton', 'balls_shuttles', 'new', 'Yonex AS-30 shuttles, tube of 12', 'From the club''s own stock. Speed 77.', 'yonex as-30 shuttles tube of 12', 3800, 'NZD', 'Hamilton', now() + interval '30 days') RETURNING id`,
    [tokens.owner.id],
  )).rows[0].id;
  await db.query(`INSERT INTO market_listing_photos (listing_id, position, photo_id) VALUES ($1, 1, $2)`, [club, clubPhoto]);

  // ── Shots ───────────────────────────────────────────────────────────────
  browser = await chromium.launch();
  mkdirSync(DIR, { recursive: true });
  const screens = [
    { name: "home", path: "/home", ready: '[data-screen="nav_home"][data-state="ready"]', wait: '[data-testid="market-preview"] .market-tile', devices: ["phone", "tablet"] },
    { name: "browse", path: "/market", ready: '[data-screen="nav_market"][data-state="ready"] .market-tile', devices: ["phone", "tablet"] },
    { name: "listing", path: `/market/${racquet.id}`, ready: '[data-screen="nav_market"][data-state="ready"] .market-q', as: "player", devices: ["phone", "tablet"] },
    { name: "listing-club", path: `/market/${club}`, ready: '[data-screen="nav_market"][data-state="ready"] .market-action', as: "coach", devices: ["phone"] },
    { name: "sell", path: "/market/new", ready: '[data-testid="form-rules"]', devices: ["phone"] },
    { name: "my-listings", path: "/market/mine", ready: '[data-screen="nav_market"][data-state="ready"] .market-buyer', devices: ["phone"] },
    { name: "join", path: "/market/join", ready: ".market-join", as: "owner", devices: ["phone"] },
  ];
  for (const screen of screens) {
    for (const device of screen.devices) {
      const viewport = SIZES[device];
      for (const colorScheme of ["light", "dark"]) {
        for (const lang of ["en", "vi"]) {
          const context = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 1, serviceWorkers: "block", locale: lang === "vi" ? "vi-VN" : "en-NZ", timezoneId: "Pacific/Auckland" });
          await context.route(`${STORE}/**`, (route) => {
            const name = new URL(route.request().url()).pathname.split("/").pop().replace(/-\d+\.svg$/, "");
            return route.fulfill({ status: 200, headers: { "content-type": "image/svg+xml" }, body: DRAWINGS[name] ?? DRAWINGS.shirt });
          });
          // A photo store connected, as production has (the harness has none): the form shows its picker.
          await context.route(`${api}/market/me`, async (route) => {
            if (route.request().method() !== "GET") return route.fallback();
            const response = await route.fetch();
            return route.fulfill({ response, json: { ...(await response.json()), uploadMode: "token" } });
          });
          await context.addInitScript(([t, l]) => {
            if (!sessionStorage.getItem("e2e-seeded")) {
              localStorage.setItem("lp.token", t);
              localStorage.setItem("lp.lang", l);
              sessionStorage.setItem("e2e-seeded", "1");
            }
          }, [tokens[screen.as ?? "member"].token, lang]);
          const page = await context.newPage();
          await page.goto(`${APP}${screen.path}`);
          await page.waitForSelector(screen.ready);
          if (screen.wait) await page.waitForSelector(screen.wait);
          await page.waitForLoadState("networkidle");
          await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]') && [...document.images].every((i) => i.complete), null, { timeout: 10_000 }).catch(() => {});
          await page.waitForTimeout(500);
          const height = await page.evaluate(() => document.documentElement.scrollHeight);
          await page.setViewportSize({ width: viewport.width, height: Math.max(viewport.height, height) });
          await page.waitForTimeout(300);
          const file = path.join(DIR, `${screen.name}-${device}-${colorScheme}-${lang}.png`);
          await page.screenshot({ path: file, fullPage: true });
          console.log(path.relative(ROOT, file));
          await context.close();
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
