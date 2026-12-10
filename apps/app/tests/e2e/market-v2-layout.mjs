// The layout sweep (check-layout.mjs's questions, and the words-that-can't-be-read ones: layout-problems.mjs) over
// the screens that need seeded data and a different person per screen: Marketplace v2's, and the app restructure's
// (Home in its variants, Community, the profiles, Me, My stats, Clubs, Compete, the inbox), with their dialogs and
// popups open. It runs against the harness that is already up (market-v2-serve.mjs) rather than check-layout's own.
// Every size, light in four languages and dark in English and Vietnamese, the new navigation (CHECK_NAV=legacy for
// the old one; the screens only the new one has are left out then). It also checks what can't be seen from a page
// alone: that an open dialog (the viewer, the rating form) is inside the window and on top.
//
//   MARKET_V2_STATE=/tmp/state.json node tests/e2e/market-v2-layout.mjs [sizes] [out dir for flagged screens]
//
// Environment: CHECK_LANGS (en,vi,zh,mi), SHOTS_SCHEMES (light,dark), SHOTS_ROUTES (names below, comma separated),
// CHECK_TEXT=0 leaves the words-that-can't-be-read questions out, CHECK_ALL_SHOTS=1 keeps a picture of every screen
// (not only the flagged ones) in the out dir. Exits 1 when anything was found.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { layoutProblems, textProblems } from "./layout-problems.mjs";
import { SIZES, chromium, connectDb, contextAs, png, scenes, settle, state } from "./market-v2-lib.mjs";

const L = state.listings;
const sizes = (process.argv[2] ?? Object.keys(SIZES).join(",")).split(",");
const OUT = process.argv[3] ?? null;
const LANGS = (process.env.CHECK_LANGS ?? "en,vi,zh,mi").split(",");
const SCHEMES = (process.env.SHOTS_SCHEMES ?? "light,dark").split(",");
const NAV = process.env.CHECK_NAV === "legacy" ? "legacy" : "v2";
const TEXT = process.env.CHECK_TEXT !== "0";
if (OUT) mkdirSync(OUT, { recursive: true });

const click = (selector) => async (p) => { await p.locator(selector).first().click(); await p.waitForTimeout(350); };
const popover = (selector) => async (p) => { await p.locator(selector).first().scrollIntoViewIfNeeded(); await p.locator(selector).first().click(); await p.waitForSelector("[popover]:popover-open", { timeout: 4000 }); };

// name: [who, address, what to do before looking, what to look at then, { scene, store, v2 }]
//   what to look at: "dialog" (default when there are steps: the open dialog), "page" (the page again, as it is now)
//   scene: a state the seed doesn't have (market-v2-lib.mjs's scenes); store: the photo store stood in for (the
//   form's photos); v2: only the new navigation has this screen.
const ROUTES = {
  // ── Home ──
  home: ["member", "/home"],
  "home-calendar": ["member", "/home", click(".next-cal-toggle"), "page"],
  "home-alert": ["member", "/home", null, null, { scene: "alert" }],
  "home-welcome": ["member", "/home", null, null, { scene: "welcome" }],
  "home-no-day": ["member", "/home", null, null, { scene: "noDay" }],
  "home-no-market": ["member", "/home", null, null, { scene: "noMarket" }],
  "home-clubs": ["member", "/home", null, null, { scene: "secondClub" }],
  // ── Community ──
  community: ["member", "/community", null, null, { v2: true }],
  "community-menu": ["member", "/community", popover(".shell-main .overflow-menu > button:visible"), "page", { v2: true }],
  "community-post": ["member", `/community/posts/${state.posts?.nets ?? 1}`],
  "community-rules": ["member", "/community/rules"],
  "profile-mine-posts": ["member", `/community/people/${state.social.member}`],
  "profile-other-posts": ["member", `/community/people/${state.social.coach}`],
  "profile-other": ["member", `/community/people/${state.social.coach}?tab=listings`],
  "profile-mine": ["member", `/community/people/${state.social.member}?tab=listings`],
  // ── Me ──
  me: ["member", "/me", null, null, { v2: true }],
  "me-tip": ["member", "/me", popover(".shell-main .info-tip-button:visible"), "page", { v2: true }],
  "stats-tip": ["member", "/me/stats", popover(".shell-main .info-tip-button:visible"), "page", { v2: true }],
  "me-posts": ["member", "/me?tab=posts", null, null, { v2: true }],
  "me-listings": ["member", "/me?tab=listings", null, null, { v2: true }],
  "me-clubs": ["member", "/me", null, null, { scene: "secondClub", v2: true }],
  stats: ["member", "/me/stats", null, null, { v2: true }],
  "stats-clubs": ["member", "/me/stats", null, null, { scene: "secondClub", v2: true }],
  calendar: ["member", "/calendar"],
  clubs: ["member", "/clubs", null, null, { v2: true }],
  "clubs-several": ["member", "/clubs", null, null, { scene: "secondClub", v2: true }],
  compete: ["member", "/compete", null, null, { v2: true }],
  leaderboard: ["member", "/leaderboard"],
  inbox: ["member", "/inbox"],
  "inbox-notices": ["member", "/inbox", click(".segmented button >> nth=0"), "page", { v2: true }],
  "inbox-seller": ["coach", "/inbox", click(".segmented button >> nth=0"), "page", { v2: true }],
  "inbox-buyer": ["player", "/inbox", click(".segmented button >> nth=0"), "page", { v2: true }],
  settings: ["member", "/settings"],
  // ── Marketplace ──
  browse: ["member", "/market"],
  "browse-filtered": ["member", "/market?category=racquets&sport=badminton"],
  search: ["member", "/market?q=yonex%20hamilton%20under%20200"],
  "search-empty": ["member", "/market?q=carbon%20kayak%20under%205&category=shoes"],
  seller: ["member", `/market?seller=${state.members.coach}`, async (p) => { await p.locator('[data-testid="seller-ratings-toggle"]').click(); await p.waitForSelector('[data-testid="ratings-list"][data-state="ready"]', { timeout: 8000 }); }, "page"],
  listing: ["member", `/market/${L.bundle}`],
  "listing-own": ["member", `/market/${L.racquet}`],
  "listing-menu": ["member", `/market/${L.bundle}`, popover(".shell-main .overflow-menu > button:visible"), "page"],
  viewer: ["member", `/market/${L.bundle}`, async (p) => { await p.locator(".market-photo-slide").first().click(); await p.waitForSelector("dialog.photo-viewer[open]"); }],
  "trade-confirm": ["player", `/market/${L.soldTube}`],
  "trade-awaiting": ["member", `/market/${L.soldTube}`],
  "trade-rate": ["coach", `/market/${L.soldShirt}`],
  "rate-form": ["coach", `/market/${L.soldShirt}`, async (p) => { await p.locator('[data-testid="trade-rate"]').click(); await p.waitForSelector('[data-testid="rate-form"]'); await p.locator('[data-testid="rate-send"]').click(); }],
  "trade-blind": ["player", `/market/${L.soldShirt}`],
  "trade-done": ["member", `/market/${L.soldRacquet}`],
  "trade-done-buyer": ["coach", `/market/${L.soldRacquet}`],
  "trade-disputed": ["player", `/market/${L.soldBag}`],
  "dispute-ask": ["player", `/market/${L.soldTube}`, async (p) => { await p.locator('[data-testid="trade-dispute"]').click(); await p.waitForSelector("dialog[open]"); }],
  form: ["coach", "/market/new"],
  "form-errors": ["coach", "/market/new", async (p) => { while (await p.locator(".check-row input:checked").count()) await p.locator(".check-row input:checked").first().uncheck({ force: true }); await p.locator('form button[type="submit"]').last().click(); }, "page"],
  "form-photos": ["coach", "/market/new", async (p) => { await p.locator('[data-testid="market-photo-library"]').setInputFiles(Array.from({ length: 10 }, (_, i) => png(i))); await p.waitForFunction(() => document.querySelectorAll('.market-form-photo[data-state="approved"]').length === 10, null, { timeout: 30_000 }); }, "page", { store: true }],
  edit: ["member", `/market/${L.racquet}?edit=1`],
  mine: ["member", "/market/mine"],
  "mine-seller": ["coach", "/market/mine"],
  join: ["owner", "/market/join"],
  rules: ["member", "/market/rules"],
};
const ONLY = (process.env.SHOTS_ROUTES ?? "").split(",").filter(Boolean);

/** An open dialog is the top layer: whole inside the window, its buttons too, and nothing of it scrolls sideways. */
const dialogProblems = () => {
  const d = document.querySelector("dialog[open]");
  if (!d) return [["dialog did not open", ""]];
  const out = [];
  const r = d.getBoundingClientRect();
  if (!d.matches(":modal")) out.push(["dialog is not modal (could sit under the page)", d.className]);
  if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push(["dialog outside the window", `${d.className} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.right)},${Math.round(r.bottom)} of ${innerWidth}x${innerHeight}`]);
  if (d.scrollWidth > d.clientWidth + 1) out.push(["dialog scrolls sideways", `${d.className} ${d.scrollWidth} > ${d.clientWidth}`]);
  for (const b of d.querySelectorAll("button, a, input, textarea")) {
    const br = b.getBoundingClientRect();
    if (br.width === 0) continue;
    if (br.left < r.left - 1 || br.right > r.right + 1) out.push(["control outside its dialog", `${b.className || b.tagName} in ${d.className}`]);
    if (b.tagName === "BUTTON" && Math.min(br.width, br.height) < 43.5 && !b.closest(".viewer-strip")) out.push(["dialog button under 44px", `${b.className} ${Math.round(br.width)}x${Math.round(br.height)}`]);
  }
  return out;
};

const db = await connectDb();
const browser = await chromium.launch();
const findings = new Map();
const note = (sig, where, extra) => {
  const f = findings.get(sig) ?? { count: 0, where: new Set(), extra };
  f.count++;
  if (f.where.size < 6) f.where.add(where);
  findings.set(sig, f);
};
let combos = 0;
for (const size of sizes) {
  for (const scheme of SCHEMES) {
    for (const lang of LANGS) {
      if (scheme === "dark" && !["en", "vi"].includes(lang)) continue;
      const contexts = {};
      for (const [name, [who, address, steps, after, extra = {}]] of Object.entries(ROUTES)) {
        if (ONLY.length && !ONLY.includes(name)) continue;
        if (extra.v2 && NAV !== "v2") continue;
        const where = `${name} @${size} ${scheme} ${lang}`;
        // A scene (or the photo store) changes what a context answers, so it has a context of its own.
        const own = extra.scene || extra.store ? await contextAs(browser, who, { size, scheme, lang, nav: NAV, store: extra.store ? db : null }) : null;
        if (extra.scene) await scenes[extra.scene](own);
        const context = own ?? (contexts[who] ??= await contextAs(browser, who, { size, scheme, lang, nav: NAV }));
        const page = await context.newPage();
        page.setDefaultTimeout(8000);
        page.on("pageerror", (e) => note(`PAGE ERROR: ${String(e).slice(0, 160)}`, where));
        page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) note(`CONSOLE ERROR: ${m.text().slice(0, 160)}`, where); });
        page.on("response", (r) => { if (r.status() >= 500) note(`HTTP ${r.status()} ${new URL(r.url()).pathname}`, where); });
        combos++;
        try {
          await page.goto(`${state.app}${address}`);
          await page.waitForSelector("[data-screen]", { timeout: 15_000 }).catch(() => note("screen never appeared ([data-screen])", where));
          await settle(page);
          let problems = await page.evaluate(layoutProblems);
          if (steps) {
            await steps(page);
            await page.waitForTimeout(450);
            problems = after === "page" ? await page.evaluate(layoutProblems) : problems.concat(await page.evaluate(dialogProblems));
          }
          if (TEXT) problems = problems.concat(await page.evaluate(textProblems));
          for (const [kind, detail] of problems) note(`${kind}: ${detail.replace(/ \d+→\d+ of \d+/, "").replace(/ by \d+px$/, "").replace(/ needs \d+px of \d+px$/, "").replace(/ -?\d+,-?\d+ -?\d+,-?\d+ of \d+x\d+$/, "")}`, where, detail);
          if (OUT && (problems.length || process.env.CHECK_ALL_SHOTS === "1")) {
            // The whole page (the window made as tall as what the shell holds); a dialog or a popup as the window shows it.
            if (!steps || after === "page") {
              const height = await page.evaluate(() => window.innerHeight + Math.max(0, ...[".shell", ".shell-main"].map((sel) => { const el = document.querySelector(sel); return el ? el.scrollHeight - el.clientHeight : 0; })));
              if (height > SIZES[size].height && !(await page.evaluate(() => !!document.querySelector("[popover]:popover-open")))) { await page.setViewportSize({ width: SIZES[size].width, height: Math.min(height, 6000) }); await page.waitForTimeout(300); }
            }
            await page.screenshot({ path: path.join(OUT, `${name}-${size}-${scheme}-${lang}.png`) }).catch(() => {});
          }
        } catch (e) {
          note(`could not be checked: ${String(e).slice(0, 140)}`, where);
        }
        await page.close();
        await own?.close();
      }
      for (const c of Object.values(contexts)) await c.close();
    }
  }
  console.log(`${size}: done`);
}
await browser.close();
await db.end();
console.log(`\nchecked ${combos} screens (${NAV} navigation)`);
const rows = [...findings.entries()].sort((a, b) => b[1].count - a[1].count);
if (!rows.length) console.log("NO PROBLEMS FOUND");
for (const [sig, f] of rows) console.log(`\n[${f.count}x] ${sig}\n    e.g. ${[...f.where].join(" | ")}${f.extra ? `\n    detail: ${f.extra}` : ""}`);
process.exit(rows.length ? 1 : 0);
