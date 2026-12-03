// Screenshots of the December fixes (docs/screenshots/2026-12-fixes/README.md lists each picture): the same harness
// as the journeys and tests/e2e/home-shots.mjs (a production build of apps/web on a fresh local Postgres, the app's
// production build on its own origin), with the new navigation on (lib/nav-flag.ts: the device's "luvallplay.navV2"),
// on a phone (390×844 at 2×). Seeded with synthetic people only: a ladder of ten players (play days over the last
// months), Mia's photos, history and avatar, the club's cover and Where, a cash ask, a singles challenge and a
// team-up request. Email is captured, never sent.
//
//   (cd ../web && E2E_BUILD=1 pnpm build) && E2E_PG_URL=postgres://postgres:postgres@127.0.0.1:55432 node tests/e2e/fix-shots.mjs [folder]
//
// <folder> is relative to the repository root (default docs/screenshots/2026-12-fixes).
// FIX_SHOTS_ONLY=<regex> takes only the shots whose file name matches.
// FIX_SHOTS_HOLD=1 boots and seeds, writes the state to dist-shots-fix/state.json and keeps running (Ctrl-C stops);
// FIX_SHOTS_ATTACH=1 then takes the shots against that running stack (no boot, no seed).
//
// Stand-ins (the sandbox has no internet, and some things exist only in production):
// - text-message sign-in is production-only (lib/sms.ts): the app's GET /auth/methods answer is given a dummy
//   reCAPTCHA site key in the browser so the Phone choice shows; Google's script is not loaded.
// - the club's website: the config's webUrl is the server's own address (http://localhost here, not https), so the
//   browser's copy of the config says https://three-wolves.example.
// - the address lookup (GEOCODER_URL) is a tiny fake Nominatim started here; map tiles (OpenFreeMap) are not reachable.
// - pictures (cover, avatar, photos) are drawings served from https://photos.e2e.test by the browser context.
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";

const APP_DIR = path.resolve(import.meta.dirname, "..", "..");
const ROOT = path.resolve(APP_DIR, "..", "..");
const WEB_DIR = path.resolve(APP_DIR, "..", "web");
const PORT = Number(process.env.E2E_SHOTS_PORT ?? 4176);
const GEO_PORT = Number(process.env.E2E_GEO_PORT ?? 4177);
const APP = `http://localhost:${PORT}`;
const OUT = "dist-shots-fix";
const STATE = path.join(APP_DIR, OUT + "-state.json");
const DIR = path.resolve(ROOT, process.argv[2] ?? "docs/screenshots/2026-12-fixes");
const ONLY = process.env.FIX_SHOTS_ONLY ? new RegExp(process.env.FIX_SHOTS_ONLY) : null;
const HOLD = process.env.FIX_SHOTS_HOLD === "1";
const ATTACH = process.env.FIX_SHOTS_ATTACH === "1";
const PHONE = { width: 390, height: 844 };
const PICS = "https://photos.e2e.test";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = createRequire(path.join(WEB_DIR, "package.json"))("pg");

// ── Drawings (no real club's artwork, no real person's photo) ─────────────────
const svgDoc = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`;
const COVER = svgDoc(1500, 500, `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d5a7a"/><stop offset="1" stop-color="#0e3550"/></linearGradient></defs><rect width="1500" height="500" fill="url(#g)"/><g stroke="#ffffff" stroke-opacity=".55" stroke-width="6" fill="none"><rect x="250" y="60" width="1000" height="380"/><line x1="750" y1="60" x2="750" y2="440"/><line x1="250" y1="110" x2="1250" y2="110"/><line x1="250" y1="390" x2="1250" y2="390"/><line x1="520" y1="60" x2="520" y2="440"/><line x1="980" y1="60" x2="980" y2="440"/></g><path d="M750 40 L750 460" stroke="#f4d35e" stroke-width="10"/><circle cx="1180" cy="140" r="26" fill="#f4f1ea"/><path d="M1180 166 L1160 230 L1200 230 Z" fill="#f4f1ea" opacity=".8"/>`);
const AVATAR = svgDoc(200, 200, `<rect width="200" height="200" fill="#e9c46a"/><circle cx="100" cy="80" r="42" fill="#7a4a2a"/><path d="M30 200 Q100 110 170 200 Z" fill="#2a9d8f"/>`);
const PHOTO_SHAPES = [
  [800, 600, "#2a9d8f"], [600, 800, "#e76f51"], [800, 800, "#264653"], [1200, 675, "#f4a261"], [600, 900, "#8ab17d"],
  [900, 600, "#5e548e"], [700, 1000, "#e9c46a"], [1000, 750, "#457b9d"], [800, 1000, "#bc4749"],
];
const PHOTO = (w, h, c, i) => svgDoc(w, h, `<rect width="${w}" height="${h}" fill="${c}"/><g fill="#ffffff" opacity=".85"><circle cx="${w * 0.3}" cy="${h * 0.35}" r="${Math.min(w, h) * 0.12}"/><path d="M0 ${h} L${w * 0.35} ${h * 0.55} L${w * 0.6} ${h * 0.78} L${w * 0.8} ${h * 0.6} L${w} ${h * 0.85} L${w} ${h} Z"/></g><text x="${w - 30}" y="${h - 30}" font-family="sans-serif" font-size="${Math.min(w, h) * 0.12}" fill="#ffffff" text-anchor="end">${i + 1}</text>`);

function nzDate(offsetDays) {
  return new Date(Date.now() + offsetDays * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Pacific/Auckland" });
}

// ── The fake Nominatim (GEOCODER_URL) ─────────────────────────────────────────
const PLACES = [
  { display_name: "Pioneer Stadium, 75 Lincoln Road, Spreydon, Christchurch 8024, New Zealand", lat: "-43.5450", lon: "172.6050" },
  { display_name: "Pioneer Recreation and Sport Centre, Lincoln Road, Christchurch, New Zealand", lat: "-43.5453", lon: "172.6041" },
  { display_name: "Pioneer Highway, Palmerston North, Manawatū-Whanganui, New Zealand", lat: "-40.3700", lon: "175.6000" },
];
function startGeocoder() {
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(PLACES));
  });
  return new Promise((resolve) => server.listen(GEO_PORT, "127.0.0.1", () => resolve(server)));
}

// ── Boot and seed ─────────────────────────────────────────────────────────────
// The ladder: [key, email, first, last, play days]. Mia sits mid-ladder: Kai and Cora above, Pete and Nia below.
const LADDER = [
  ["owner", null, null, null, 150],
  ["admin", null, null, null, 105],
  ["coach", null, null, null, 84],
  ["kai", "kai.kerr@e2e.test", "Kai", "Kerr", 70],
  ["member", null, null, null, 58],
  ["player", null, null, null, 46],
  ["nia", "nia.ngata@e2e.test", "Nia", "Ngata", 34],
  ["leo", "leo.lam@e2e.test", "Leo", "Lam", 21],
  ["ruby", "ruby.reid@e2e.test", "Ruby", "Reid", 12],
  ["sam", "sam.soto@e2e.test", "Sam", "Soto", 6],
];

async function boot() {
  process.env.APP_ORIGINS = APP;
  process.env.PLAYER_APP_URL = APP;
  // Polls and open matches are pilot modules (apps/web/lib/juniors/switch-rule.ts): this test server offers them.
  process.env.POLLS_AVAILABILITY = "available";
  process.env.GEOCODER_URL = `http://127.0.0.1:${GEO_PORT}/search`;
  process.chdir(WEB_DIR);
  const e2e = await import(path.join(WEB_DIR, "scripts/e2e/env.mjs"));
  const { PEOPLE, JOIN_CLUB_SQL } = e2e;
  const env = await e2e.startEnv({ log: () => {} });
  const api = `${env.base}/api/v1/app`;
  const db = new pg.Client({ connectionString: env.dbUrl });
  await db.connect();

  const build = spawnSync("npx", ["vite", "build", "--outDir", OUT, "--emptyOutDir"], { cwd: APP_DIR, encoding: "utf8", env: { ...process.env, VITE_API_BASE: env.base } });
  if (build.status !== 0) throw new Error(`app build failed:\n${build.stdout}\n${build.stderr}`);
  const preview = spawn("npx", ["vite", "preview", "--outDir", OUT, "--port", String(PORT), "--strictPort"], { cwd: APP_DIR, stdio: "ignore", detached: true });
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(APP)).ok) break;
    } catch {}
    if (i > 80) throw new Error("the app's preview server did not start");
    await new Promise((r) => setTimeout(r, 250));
  }

  const call = async (method, p, token, body) => {
    const r = await fetch(`${api}${p}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${JSON.stringify(json)}`);
    return json;
  };

  // People: the harness's, plus five more for the ladder. Everyone in the club, with a session.
  const people = {};
  for (const [key, email, first, last] of LADDER) {
    if (email) await db.query(`INSERT INTO players (email, first_name, last_name, leaderboard_visible, claimed_at, welcome_card_dismissed_at) VALUES ($1, $2, $3, TRUE, NOW(), NOW()) ON CONFLICT (email) DO NOTHING`, [email, first, last]);
    people[key] = { email: email ?? PEOPLE[key].email, first: first ?? PEOPLE[key].first, last: last ?? PEOPLE[key].last };
  }
  people.hidden = PEOPLE.hidden;
  const tokens = {};
  for (const [key, p] of Object.entries(people)) {
    const id = (await db.query(`SELECT id FROM players WHERE email = $1`, [p.email])).rows[0].id;
    await db.query(JOIN_CLUB_SQL, [id]);
    await db.query(`UPDATE players SET welcome_card_dismissed_at = NOW() WHERE id = $1`, [id]);
    const token = randomBytes(32).toString("base64url");
    await db.query(`INSERT INTO player_sessions (player_id, token_hash, user_agent, expires_at) VALUES ($1, $2, 'e2e-fix-shots', NOW() + INTERVAL '90 days')`, [id, createHash("sha256").update(token).digest("hex")]);
    tokens[key] = { id, token, email: p.email, name: `${p.first} ${p.last}` };
  }

  // Play days: a session every day for the last 150 days (past days only), and each player's attendance on their
  // most recent N of them (so everyone keeps their rank polished).
  const maxDays = Math.max(...LADDER.map((l) => l[4]));
  for (let i = 1; i <= maxDays; i++) {
    const d = nzDate(-i);
    await db.query(
      `INSERT INTO sessions (date, max_spots, google_event_id, event_start_time, event_end_time, event_location)
       VALUES ($1::date, 16, 'e2e-' || $1::text, ($1::text || ' 19:00:00 Pacific/Auckland')::timestamptz, ($1::text || ' 21:00:00 Pacific/Auckland')::timestamptz, 'Pioneer Stadium')
       ON CONFLICT (tenant_id, date) DO NOTHING`,
      [d],
    );
  }
  await db.query(`DELETE FROM attendance`);
  for (const [key, , , , n] of LADDER) {
    // Mostly every other day, so the history reads like a real one; the most recent days for those with many.
    const dates = [];
    for (let i = 1; dates.length < n && i <= maxDays; i += n > 75 ? 1 : 2) dates.push(nzDate(-i));
    for (let i = 2; dates.length < n && i <= maxDays; i += 2) dates.push(nzDate(-i));
    for (const d of dates) await db.query(`INSERT INTO attendance (session_date, email, source) VALUES ($1, $2, 'admin') ON CONFLICT DO NOTHING`, [d, people[key].email]);
  }
  for (let i = 1; i <= 10; i++) await db.query(`INSERT INTO attendance (session_date, email, source) VALUES ($1, $2, 'admin') ON CONFLICT DO NOTHING`, [nzDate(-2 * i), PEOPLE.hidden.email]);

  // Modules the shots need.
  for (const m of ["arena", "gallery", "memberships", "polls", "open-matches", "shop"]) {
    await db.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, $1, TRUE) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = TRUE`, [m]);
  }
  // The club's cover (C3), set as the admin portal sets it.
  await db.query(`UPDATE tenants SET theme = COALESCE(theme, '{}'::jsonb) || jsonb_build_object('coverUrl', $1::text, 'coverAlt', 'Courts at Pioneer Stadium'::text) WHERE id = 1`, [`${PICS}/cover.svg`]);
  // Mia's picture, and her photos (approved, in the Gallery), in several shapes.
  await db.query(`UPDATE players SET avatar_url = $2 WHERE id = $1`, [tokens.member.id, `${PICS}/avatar.svg`]);
  for (const [i, [w, h]] of PHOTO_SHAPES.entries()) {
    const url = `${PICS}/photo-${i}.svg`;
    await db.query(
      `INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes, consent_at, created_at)
       VALUES (1, $1, 'gallery', 'approved', $2, $2, $2, $3, $4, 1000, NOW(), NOW() - make_interval(days => $5))`,
      [tokens.member.id, url, w, h, i * 3],
    );
  }

  // Social profiles (the people's own pages, /community/people/<public id>).
  for (const key of ["member", "player", "kai", "nia", "coach", "owner", "admin"]) {
    await call("POST", "/social/me", tokens[key].token, { displayName: tokens[key].name, visibility: "club", adultConfirmed: true, rulesVersion: "2026-12" }).catch((e) => console.error(String(e)));
  }
  for (const key of Object.keys(tokens)) {
    const r = (await db.query(`SELECT public_id FROM social_profiles WHERE player_id = $1`, [tokens[key].id])).rows[0];
    tokens[key].publicId = r?.public_id ?? null;
  }

  // Where the club plays, saved by its owner (the member's view reads it).
  await call("PUT", "/clubs/three-wolves/place", tokens.owner.token, { place: { address: PLACES[0].display_name, latitude: Number(PLACES[0].lat), longitude: Number(PLACES[0].lon) } }).catch((e) => console.error(String(e)));

  // The Arena: Mia challenges Pete to a singles game; Kai asks Pete to team up.
  const act = (who, body) => call("POST", "/clubs/three-wolves/arena", tokens[who].token, body);
  await act("member", { action: "challenge_player", to: String(tokens.player.id), note: "Friday after the club night?" }).catch((e) => console.error(String(e)));
  await act("kai", { action: "pair_ask", to: String(tokens.player.id) }).catch((e) => console.error(String(e)));

  // Membership: Pete asks to join paying cash (pending until the club has it). Cora: a one-time membership ending soon (renew).
  await call("POST", "/clubs/three-wolves/membership/cash", tokens.player.token, { kind: "join", plan: "monthly", day: "friday" }).catch((e) => console.error(String(e)));
  await db.query(
    `INSERT INTO memberships (email, plan, first_name, last_name, period_start, period_end, status, day, recurring)
     VALUES ($1, 'monthly', 'Cora', 'Coach', CURRENT_DATE - 25, CURRENT_DATE + 3, 'active', 'friday', FALSE)`,
    [PEOPLE.coach.email],
  ).catch((e) => console.error(String(e)));

  // The notices are sent after the answer: give them a moment.
  await new Promise((r) => setTimeout(r, 1500));
  return { env, db, api, preview, tokens };
}

// ── Shots ─────────────────────────────────────────────────────────────────────
async function takeShots({ api, base, tokens, dbUrl }) {
  const db = new pg.Client({ connectionString: dbUrl });
  await db.connect();
  const browser = await chromium.launch();
  mkdirSync(DIR, { recursive: true });
  const made = [];
  const problems = [];

  async function context(who, { lang = "en", colorScheme = "light", cookie = false } = {}) {
    const ctx = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2, colorScheme, serviceWorkers: "block", locale: lang === "vi" ? "vi-VN" : "en-NZ", timezoneId: "Pacific/Auckland" });
    await ctx.addInitScript(([t, l]) => {
      localStorage.setItem("luvallplay.navV2", "1");
      if (!sessionStorage.getItem("e2e-seeded")) {
        if (t) localStorage.setItem("lp.token", t);
        localStorage.setItem("lp.lang", l);
        sessionStorage.setItem("e2e-seeded", "1");
      }
    }, [who ? tokens[who].token : null, lang]);
    if (cookie && who) await ctx.addCookies([{ name: "tw_player", value: tokens[who].token, url: base }]);
    // Pictures: the drawings above.
    await ctx.route(`${PICS}/**`, (route) => {
      const name = new URL(route.request().url()).pathname.slice(1);
      let body = null;
      if (name === "cover.svg") body = COVER;
      else if (name === "avatar.svg") body = AVATAR;
      else {
        const m = name.match(/^photo-(\d+)\.svg$/);
        if (m) {
          const [w, h, c] = PHOTO_SHAPES[Number(m[1])];
          body = PHOTO(w, h, c, Number(m[1]));
        }
      }
      return body ? route.fulfill({ status: 200, headers: { "content-type": "image/svg+xml", "access-control-allow-origin": "*" }, body }) : route.fulfill({ status: 404, body: "" });
    });
    // The club's website (an https address, as a real club's is).
    await ctx.route(new RegExp(`^${api}/clubs/three-wolves/config`), async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      const body = await response.json();
      body.club.webUrl = "https://three-wolves.example/";
      return route.fulfill({ response, json: body });
    });
    // Map tiles and Google's scripts can't be reached from the sandbox: answer at once instead of waiting.
    await ctx.route(/tiles\.openfreemap\.org|www\.google\.com\/recaptcha|www\.gstatic\.com/, (route) => route.abort());
    const page = await ctx.newPage();
    page.on("pageerror", (e) => problems.push(`${who}: ${String(e)}`));
    return { ctx, page };
  }

  async function settle(page, ms = 500) {
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForFunction(() => !document.querySelector('[aria-busy="true"], .skeleton'), null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(ms);
  }

  async function save(page, name, what, opts = {}) {
    const file = path.join(DIR, `${name}.png`);
    if (opts.fullPage) {
      // Only the shell's content scrolls (styles/app.css): grow the window by what it holds below.
      const height = await page.evaluate(() => window.innerHeight + Math.max(0, ...[".shell", ".shell-main", '[data-scroll-restoration-id="main"]'].map((sel) => { const el = document.querySelector(sel); return el ? el.scrollHeight - el.clientHeight : 0; })));
      await page.setViewportSize({ width: PHONE.width, height: Math.max(PHONE.height, height) });
      await page.waitForTimeout(400);
      await page.screenshot({ path: file, fullPage: true });
      await page.setViewportSize(PHONE);
    } else if (opts.locator) {
      await opts.locator.screenshot({ path: file });
    } else {
      await page.screenshot({ path: file });
    }
    made.push([`${name}.png`, what]);
    console.log(`${name}.png  ${what}`);
  }

  const want = (prefix) => !ONLY || ONLY.test(prefix);
  const step = async (prefix, fn) => {
    if (!want(prefix)) return;
    try {
      await fn();
    } catch (e) {
      problems.push(`${prefix}: ${e instanceof Error ? e.stack : String(e)}`);
      console.error(`FAILED ${prefix}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const shots = await import(path.join(import.meta.dirname, "fix-shots-steps.mjs"));
  await shots.run({ step, context, settle, save, APP, api, tokens, db, base, PHONE });

  await browser.close();
  await db.end();
  return { made, problems };
}

// ── Main ──────────────────────────────────────────────────────────────────────
let geo;
let booted;
try {
  if (ATTACH) {
    const state = JSON.parse(readFileSync(STATE, "utf8"));
    const r = await takeShots(state);
    if (r.problems.length) console.error(`\nProblems:\n${r.problems.join("\n")}`);
  } else {
    geo = await startGeocoder();
    booted = await boot();
    const state = { api: booted.api, base: booted.env.base, tokens: booted.tokens, dbUrl: booted.env.dbUrl };
    writeFileSync(STATE, JSON.stringify(state, null, 2));
    if (HOLD) {
      console.log(`stack up: app ${APP}, api ${booted.env.base}; state in ${STATE}. Ctrl-C to stop.`);
      await new Promise((resolve) => {
        process.on("SIGINT", resolve);
        process.on("SIGTERM", resolve);
      });
    } else {
      const r = await takeShots(state);
      if (r.problems.length) console.error(`\nProblems:\n${r.problems.join("\n")}`);
    }
  }
} finally {
  if (booted) {
    await booted.db.end().catch(() => {});
    try {
      process.kill(-booted.preview.pid, "SIGTERM");
    } catch {}
    booted.env.stop();
  }
  geo?.close();
}
