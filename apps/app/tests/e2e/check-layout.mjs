// Screenshots of Home for the makeover (docs/design/home-makeover.md): the
// same harness as the journeys (tests/e2e/app.mjs: a production build of
// apps/web on a fresh local Postgres, the app's production build on its own
// origin), with believable data seeded: Mia's play days, three conversations,
// a club shop with three products and a cash reservation, and Social on with
// a few posts. One club (Three Wolves) and two clubs (Three Wolves plus the
// synthetic Harbour Smash, in its own colours, answered in the browser as the
// journeys do).
//
//   (cd ../web && E2E_BUILD=1 pnpm build) && node tests/e2e/home-shots.mjs <folder>
//
// <folder> is relative to the repository root (default
// docs/design/home-makeover/after). 16 images: phone 390×844 and tablet
// 1024×1366, light and dark, English and Vietnamese, one club and several,
// the full page at deviceScaleFactor 1 (the window made as tall as the page). Synthetic people only; email is captured.
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { seedExtra, storePhotos } from "./restructure-seed.mjs";

const APP_DIR = path.resolve(import.meta.dirname, "..", "..");
const ROOT = path.resolve(APP_DIR, "..", "..");
const WEB_DIR = path.resolve(APP_DIR, "..", "web");
const PORT = Number(process.env.E2E_SHOTS_PORT ?? 4175);
const APP = `http://localhost:${PORT}`;
const OUT = "dist-shots";
const DIR = path.resolve(ROOT, process.argv[2] ?? "docs/design/home-makeover/after");

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = createRequire(path.join(WEB_DIR, "package.json"))("pg");

const ALL_SIZES = { phone: { width: 390, height: 844 }, tablet: { width: 1024, height: 1366 }, iphone: { width: 393, height: 852 }, small: { width: 320, height: 640 }, phone375: { width: 375, height: 812 }, medium: { width: 700, height: 900 }, expanded: { width: 860, height: 1000 }, large: { width: 1280, height: 800 }, wide: { width: 1600, height: 900 } };
// Which sizes and languages (default: phone and tablet, English and Vietnamese):
//   node tests/e2e/home-shots.mjs <folder> iphone,small   and   SHOTS_LANGS=en
const SIZES = Object.fromEntries((process.argv[3] ?? "phone,tablet").split(",").map((k) => [k, ALL_SIZES[k]]));
const LANGS = (process.env.SHOTS_LANGS ?? "en,vi").split(",");
const ME_READY = '[data-screen="nav_home"][data-state="ready"]';

// Product photos: flat drawings (no real club's artwork), as data: URLs the page's CSP allows.
const svg = (bg, body) => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="${bg}"/>${body}</svg>`).toString("base64")}`;
const TEE = (c) => svg("#eef1f4", `<path d="M70 40 L40 60 L52 86 L64 80 L64 160 L136 160 L136 80 L148 86 L160 60 L130 40 Q100 58 70 40 Z" fill="${c}"/>`);
const HOODIE = (c) => svg("#f1efec", `<path d="M76 38 Q100 20 124 38 L158 64 L148 150 L134 146 L134 168 L66 168 L66 146 L52 150 L42 64 Z" fill="${c}"/><path d="M84 40 Q100 64 116 40" fill="none" stroke="#ffffff" stroke-width="5"/><rect x="82" y="118" width="36" height="20" rx="4" fill="#ffffff" opacity=".25"/>`);
const TUBE = (c) => svg("#eef2ee", `<rect x="80" y="26" width="40" height="150" rx="10" fill="${c}"/><rect x="80" y="70" width="40" height="38" fill="#ffffff" opacity=".85"/><circle cx="100" cy="26" r="16" fill="#ffffff" stroke="${c}" stroke-width="5"/>`);

const CORS = (origin) => ({ "access-control-allow-origin": origin, "access-control-allow-credentials": "true", "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, POST, OPTIONS", vary: "Origin" });

function nzDate(offsetDays) {
  return new Date(Date.now() + offsetDays * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Pacific/Auckland" });
}
function weekday(day, from) {
  for (let i = from; i < from + 14; i++) if (new Date(`${nzDate(i)}T12:00:00Z`).getUTCDay() === day) return nzDate(i);
  throw new Error("no weekday");
}
const tuesdayIn = (weeks) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + ((2 - d.getUTCDay() + 7) % 7 || 7) + 7 * weeks);
  return d.toISOString().slice(0, 10);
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
    tokens[who] = { id, token };
  }
  const call = async (method, p, token, body) => {
    const r = await fetch(`${api}${p}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${JSON.stringify(json)}`);
    return json;
  };

  // Five weeks of Fridays (hers) and Wednesdays (casual spots), as the club runs them.
  for (const from of [15, 22, 29]) {
    for (const [day, start] of [[5, "19:00"], [3, "19:30"]]) {
      await db.query(
        `INSERT INTO sessions (date, max_spots, google_event_id, event_start_time, event_end_time, event_location)
         VALUES ($1::date, 16, 'e2e-' || $1::text, ($1::text || ' ' || $2::text || ':00 Pacific/Auckland')::timestamptz, ($1::text || ' ' || $2::text || ':00 Pacific/Auckland')::timestamptz + INTERVAL '2 hours', 'Pioneer Stadium')
         ON CONFLICT (tenant_id, date) DO NOTHING`,
        [weekday(day, from), start],
      );
    }
  }
  await db.query(`UPDATE day_signup_settings SET paused = FALSE`);
  await db.query(`UPDATE memberships SET period_end = period_end + 28 WHERE email = $1`, [PEOPLE.member.email]);

  // Two more conversations with the club (one read).
  for (const [subject, body, unread, hoursAgo] of [
    ["Court change on Friday", "We're on courts 5–8 this Friday while the hall resurfaces 1–4.", true, 3],
    ["Shuttles for the season", "Thanks, I'll bring the new tube of AS-30s on Wednesday.", false, 50],
  ]) {
    const t = await db.query(`INSERT INTO message_threads (player_id, subject, started_by, unread_for_player, last_message_at) VALUES ($1, $2, 'admin', $3, NOW() - make_interval(hours => $4)) RETURNING id`, [tokens.member.id, subject, unread, hoursAgo]);
    await db.query(`INSERT INTO messages (thread_id, sender, body, created_at) VALUES ($1, 'admin', $2, NOW() - make_interval(hours => $3))`, [t.rows[0].id, body, hoursAgo]);
  }

  // The shop: the club jersey (stocked), a hoodie, a tube of shuttles; cash at a play day allowed.
  for (const m of ["shop", "payments-to-check"]) await db.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, $1, TRUE) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = TRUE`, [m]);
  await db.query(`UPDATE shop_products SET images = $1::jsonb, price_cents = 3500 WHERE kind = 'jersey'`, [JSON.stringify([TEE("#184467"), TEE("#c9572c")])]);
  await db.query(`UPDATE shop_variants SET stock = 6 WHERE product_id IN (SELECT id FROM shop_products WHERE kind = 'jersey')`);
  const hoodie = (await db.query(`INSERT INTO shop_products (slug, name_en, name_vi, desc_en, desc_vi, price_cents, images, has_fit, has_sizes, sort) VALUES ('club-hoodie', 'Club hoodie', 'Áo hoodie CLB', 'Heavy cotton, navy, the crest on the chest.', 'Cotton dày, màu xanh navy, logo CLB trước ngực.', 6000, $1::jsonb, FALSE, TRUE, 1) RETURNING id`, [JSON.stringify([HOODIE("#1f3550")])])).rows[0].id;
  for (const size of ["S", "M", "L", "XL"]) await db.query(`INSERT INTO shop_variants (product_id, fit, size, stock) VALUES ($1, 'unisex', $2, 4)`, [hoodie, size]);
  const tube = (await db.query(`INSERT INTO shop_products (slug, name_en, name_vi, desc_en, desc_vi, price_cents, images, has_fit, has_sizes, sort) VALUES ('yonex-as30-tube', 'Yonex AS-30 shuttles, tube of 12', 'Cầu Yonex AS-30, ống 12 quả', 'Feather, speed 77. The club plays these on Fridays.', 'Cầu lông vũ, tốc độ 77. CLB dùng loại này vào thứ Sáu.', 3800, $1::jsonb, FALSE, FALSE, 2) RETURNING id`, [JSON.stringify([TUBE("#2d6a3e")])])).rows[0].id;
  await db.query(`INSERT INTO shop_variants (product_id, fit, size, stock) VALUES ($1, 'unisex', 'one', 20)`, [tube]);
  // Mia has reserved the club jersey, to pay cash on Friday.
  const jerseyM = (await db.query(`SELECT v.id FROM shop_variants v JOIN shop_products p ON p.id = v.product_id WHERE p.kind = 'jersey' AND v.fit = 'women' AND v.size = 'M'`)).rows[0].id;
  await call("POST", "/clubs/three-wolves/shop/orders", tokens.member.token, { variantId: jerseyM, method: "cash" });

  // Social: Mia, Cora, Pete and Olivia have joined; three posts in the club's space.
  const names = { member: "Mia M.", coach: "Cora C.", player: "Pete P.", owner: "Olivia O." };
  for (const [who, name] of Object.entries(names)) await call("POST", "/social/me", tokens[who].token, { displayName: name, visibility: "club", adultConfirmed: true, rulesVersion: "2026-12" });
  const clubId = (await call("GET", "/social/me", tokens.member.token)).clubs[0].id;
  for (const [who, body] of [
    ["owner", "New nets go up on Friday. Thanks to everyone who stayed to pack down last week."],
    ["player", "Anyone keen for doubles before Wednesday's session? I'm there from 7."],
    ["coach", "Footwork drill from Friday: split step on the server's swing, not after it. Try it this week."],
  ]) {
    await call("POST", "/social/posts", tokens[who].token, { clubId, body });
    await new Promise((r) => setTimeout(r, 1100));
  }

  // CHECK_SEED=restructure: the app restructure's data too (posts with photos, kudos and comments; listings of every
  // kind, Mia's own among them: tests/e2e/restructure-seed.mjs), for its screens. A route may then be written
  // name=path, with {me} and {other} for the two profiles' ids: my-profile=community/people/{me}
  const ids = process.env.CHECK_SEED === "restructure" ? await seedExtra(db, call, tokens) : null;
  // CHECK_NAV=v2 (or legacy): the navigation, whatever the build's own.
  const NAV = process.env.CHECK_NAV ?? "";

  // ── Shots ───────────────────────────────────────────────────────────────
  browser = await chromium.launch();
  mkdirSync(DIR, { recursive: true });
  const base = await (await fetch(`${api}/clubs/three-wolves/config`)).json();
  const harbour = {
    ...base,
    club: { ...base.club, slug: "harbour-smash", name: "Harbour Smash", currency: "AUD", country: "AU" },
    modules: base.modules.filter((m) => m !== "arena"),
    theme: { ...base.theme, scheme: "test", artSet: "luvallplay", logoUrl: null, light: { ...base.theme.light, primary: "#7a1f3d", "on-primary": "#ffffff" }, dark: { ...base.theme.dark, primary: "#b0486a" } },
    terms: { ...base.terms, visionName: "Smash Cam", localized: {} },
  };
  const harbourDays = [0, 1, 2].map((w) => ({ date: tuesdayIn(w), startTime: `${tuesdayIn(w)}T05:30:00Z`, endTime: `${tuesdayIn(w)}T07:30:00Z`, location: "Harbour Hall", included: false, booked: false, absent: false, paused: false, closed: false, bookable: true, spots: 6 - w }));
  const harbourThread = { id: 1, subject: "New courts on Tuesdays", preview: "From next week we have two more courts.", unread: true, lastMessageAt: new Date(Date.now() - 3600_000).toISOString() };
  const harbourShop = {
    products: [
      { id: 9001, slug: "smash-tee", kind: "merch", nameEn: "Harbour Smash tee", nameVi: "Áo Harbour Smash", descEn: "", descVi: "", priceCents: 3200, images: [TEE("#7a1f3d")], hasFit: false, hasSizes: true, sizeChartMen: null, sizeChartWomen: null, variants: [{ id: 9101, fit: "unisex", size: "M", available: 5 }], available: 5 },
      { id: 9002, slug: "grip-pack", kind: "merch", nameEn: "Towel grip, 3 pack", nameVi: "Cuốn cán khăn, 3 cuộn", descEn: "", descVi: "", priceCents: 1500, images: [TUBE("#7a1f3d")], hasFit: false, hasSizes: false, sizeChartMen: null, sizeChartWomen: null, variants: [{ id: 9102, fit: "unisex", size: "one", available: 12 }], available: 12 },
    ],
    orders: [],
    cash: false,
  };

  async function secondClub(context) {
    const cors = CORS(APP);
    const json = (body) => ({ status: 200, headers: { ...cors, "content-type": "application/json", "cache-control": "no-store" }, body: JSON.stringify(body) });
    const serve = (url, body) => context.route(url, (route) => (route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers: cors }) : route.fulfill(json(body))));
    await context.route(`${api}/clubs`, async (route) => {
      if (route.request().method() === "OPTIONS") return route.fallback();
      const response = await route.fetch();
      const body = await response.json();
      body.clubs.push({ ...body.clubs[0], slug: "harbour-smash", name: "Harbour Smash", role: "member", canOpenAdmin: false });
      return route.fulfill({ response, json: body });
    });
    await serve(`${api}/clubs/harbour-smash/config`, harbour);
    await context.route(`${api}/clubs/harbour-smash/me`, async (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const mine = await (await fetch(`${api}/clubs/three-wolves/me`, { headers: { authorization: route.request().headers().authorization } })).json();
      return route.fulfill(json({ ...mine, membership: null, join: { monthly: 4000, quarterly: 11000, days: ["tuesday"] }, calendar: harbourDays, inbox: { unread: 1, latest: [harbourThread] }, welcome: false }));
    });
    await serve(`${api}/clubs/harbour-smash/shop`, harbourShop);
    await serve(`${api}/clubs/harbour-smash/me/photos`, { photos: [], uploadMode: null, perDay: 20 });
  }

  // A post with a photo (the store is stood in for: a drawing served from an https address, as the store's are).
  async function withFeedPhoto(context) {
    await context.route("https://photos.e2e.test/**", (route) => route.fulfill({ status: 200, headers: { "content-type": "image/svg+xml" }, body: Buffer.from(TEE("#184467").split(",")[1], "base64") }));
    await context.route(new RegExp(`^${api}/social/feed`), async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      const body = await response.json();
      if (body.posts?.[1]) Object.assign(body.posts[1], { kind: "photo", photoUrl: "https://photos.e2e.test/nets.svg", photoWidth: 200, photoHeight: 200, kudos: 4, comments: 2 });
      if (body.posts?.[0]) Object.assign(body.posts[0], { kudos: 7, comments: 1 });
      return route.fulfill({ response, json: body });
    });
  }

  const ROUTES = (process.env.SHOTS_ROUTES ?? "home,settings,shop,inbox,membership,calendar,community,leaderboard,arena,ratings,open-matches,polls,profile").split(",");
  const LANGS4 = (process.env.CHECK_LANGS ?? "en,vi,zh,mi").split(",");
  const SCHEMES = (process.env.SHOTS_SCHEMES ?? "light,dark").split(",");
  const findings = new Map(); // signature -> { count, where: Set }
  const note = (sig, where, extra) => {
    const f = findings.get(sig) ?? { count: 0, where: new Set(), extra };
    f.count++;
    if (f.where.size < 6) f.where.add(where);
    findings.set(sig, f);
  };
  let combos = 0;
  mkdirSync(DIR, { recursive: true });
  for (const [device, viewport] of Object.entries(SIZES)) {
    for (const colorScheme of SCHEMES) {
      for (const lang of LANGS4) {
        // Dark is checked in English and Vietnamese only (its colours do not depend on the words).
        if (colorScheme === "dark" && !["en", "vi"].includes(lang)) continue;
        const context = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 1, serviceWorkers: "block", locale: lang === "vi" ? "vi-VN" : lang === "zh" ? "zh-CN" : "en-NZ", timezoneId: "Pacific/Auckland" });
        await context.addInitScript(([t, l, nav]) => {
          if (!sessionStorage.getItem("e2e-seeded")) {
            localStorage.setItem("lp.token", t);
            localStorage.setItem("lp.lang", l);
            if (nav) localStorage.setItem("luvallplay.navV2", nav === "v2" ? "1" : "0");
            sessionStorage.setItem("e2e-seeded", "1");
          }
        }, [tokens.member.token, lang, NAV]);
        if (ids) await storePhotos(context);
        else await withFeedPhoto(context);
        const page = await context.newPage();
        let where = "";
        page.on("pageerror", (e) => note(`PAGE ERROR: ${String(e).slice(0, 160)}`, where));
        page.on("console", (m) => {
          if (m.type() !== "error") return;
          const text = m.text();
          if (/Failed to load resource/.test(text) && /(404|403)/.test(text)) return note(`HTTP error in console: ${text.slice(0, 100)}`, where);
          note(`CONSOLE ERROR: ${text.slice(0, 160)}`, where);
        });
        page.on("response", (r) => { if (r.status() >= 500) note(`HTTP ${r.status()} ${new URL(r.url()).pathname}`, where); });
        for (const route of ROUTES) {
          const [name, address = name] = route.split("=");
          where = `${name} @${device} ${colorScheme} ${lang}`;
          combos++;
          await page.goto(`${APP}/${address.replace("{me}", ids?.me ?? "").replace("{other}", ids?.other ?? "")}`);
          await page.waitForSelector("[data-screen]", { timeout: 15_000 }).catch(() => note("screen never appeared ([data-screen])", where));
          await page.waitForLoadState("networkidle").catch(() => {});
          await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 8_000 }).catch(() => {});
          await page.waitForTimeout(500);
          const problems = await page.evaluate(() => {
            const out = [];
            const vw = document.documentElement.clientWidth;
            const sel = (el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}`;
            if (document.documentElement.scrollWidth > vw + 1) out.push(["PAGE scrolls sideways", `${document.documentElement.scrollWidth} > ${vw}`]);
            const main = document.querySelector(".shell-main");
            if (main && main.scrollWidth > main.clientWidth + 1) {
              const edge = main.getBoundingClientRect().right;
              const wide = [...main.querySelectorAll("*")].filter((e) => { if (!(e.getBoundingClientRect().right > edge + 1 && getComputedStyle(e).position !== "fixed" && e.getBoundingClientRect().width > 0)) return false; for (let p = e.parentElement; p && p !== main; p = p.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return false; return true; }).slice(0, 4).map((e) => `${sel(e)} →${Math.round(e.getBoundingClientRect().right - edge)}px past, inside ${(() => { const c = []; for (let p = e.parentElement; p && p !== main && c.length < 4; p = p.parentElement) c.push(sel(p)); return c.join(" < "); })()}`);
              const hide = [];
              for (const e of main.querySelectorAll("*")) { const old = e.style.display; e.style.display = "none"; const gone = main.scrollWidth <= main.clientWidth + 1; e.style.display = old; if (gone) hide.push(`${sel(e)} (removing it fixes the scroll)`); }
              hide.splice(0, Math.max(0, hide.length - 3));
              out.push(["CONTENT scrolls sideways (.shell-main)", `${main.scrollWidth} > ${main.clientWidth}; ${hide.join(", ") || "culprits: " + wide.join(", ")}`]);
            }
            const scope = main ?? document.body;
            for (const el of scope.querySelectorAll("*")) {
              const cs = getComputedStyle(el);
              if (cs.display === "none" || cs.visibility === "hidden" || cs.position === "fixed") continue;
              const r = el.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) continue;
              // Inside a box that scrolls or clips on its own (a carousel, a cropped drawing): not a leak.
              let clipped = false;
              for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
                const o = getComputedStyle(p);
                if (/(auto|scroll|hidden|clip)/.test(o.overflowX) || o.position === "fixed" || p.hasAttribute("aria-hidden")) { clipped = true; break; }
              }
              if (!clipped && (r.right > vw + 1 || r.left < -1) && !el.closest("svg, .court-art, [aria-hidden='true']")) out.push(["element outside the screen", `${sel(el)} ${Math.round(r.left)}→${Math.round(r.right)} of ${vw}`]);
              // Words cut off: a control or heading whose text is wider than its box and clipped, with no ellipsis.
              if (/^(BUTTON|A|H1|H2|LABEL)$/.test(el.tagName) && !el.classList.contains("page-title") && !el.classList.contains("visually-hidden") && el.scrollWidth > el.clientWidth + 2 && /(hidden|clip)/.test(cs.overflowX) && cs.textOverflow !== "ellipsis") out.push(["text cut off", `${sel(el)} "${(el.textContent || "").trim().slice(0, 30)}"`]);
              // A section that should be flat but still wears a box (or a box that lost its padding).
              if (el.classList.contains("card") && !el.closest(".stage")) {
                const boxed = cs.boxShadow !== "none" || (parseFloat(cs.borderLeftWidth) > 0 && cs.borderLeftColor !== "rgba(0, 0, 0, 0)");
                const padL = parseFloat(cs.paddingLeft);
                if (boxed && padL < 8) out.push(["boxed card without padding", sel(el)]);
                if (!boxed && padL > 8 && cs.backgroundColor !== "rgba(0, 0, 0, 0)") out.push(["flat card with a fill and padding", sel(el)]);
              }
              // Text touching the edge of a coloured block it sits in (a pop that lost its padding).
              if ((el.classList.contains("hero") || el.classList.contains("card-pop")) && parseFloat(cs.paddingLeft) < 8) out.push(["highlight block without padding", sel(el)]);
            }
            return out;
          });
          let flagged = false;
          for (const [kind, detail] of problems) { note(`${kind}: ${detail.replace(/ \d+→\d+ of \d+/, "")}`, where, detail); flagged = true; }
          if (flagged && process.env.CHECK_SHOTS !== "0") {
            const f = path.join(DIR, `${name}-${device}-${colorScheme}-${lang}.png`);
            await page.screenshot({ path: f }).catch(() => {});
          }
        }
        await context.close();
      }
    }
  }
  console.log(`\nchecked ${combos} screens`);
  const rows = [...findings.entries()].sort((a, b) => b[1].count - a[1].count);
  if (!rows.length) console.log("NO PROBLEMS FOUND");
  for (const [sig, f] of rows) console.log(`\n[${f.count}x] ${sig}\n    e.g. ${[...f.where].join(" | ")}${f.extra ? `\n    detail: ${f.extra}` : ""}`);
} finally {
  await browser?.close();
  await db.end();
  try {
    process.kill(-preview.pid, "SIGTERM");
  } catch {}
  env.stop();
}
