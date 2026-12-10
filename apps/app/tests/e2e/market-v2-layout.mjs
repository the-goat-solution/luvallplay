// The layout sweep (check-layout.mjs's questions: layout-problems.mjs) over Marketplace v2's screens, which need
// seeded sales and a different person per screen, so it runs against the harness that is already up
// (market-v2-serve.mjs) rather than check-layout's own. Every size, light in four languages and dark in English and
// Vietnamese, the new navigation (CHECK_NAV=legacy for the old one). It also checks what the sweep can't see from a
// page alone: that an open dialog (the viewer, the rating form) is inside the window and on top.
//
//   MARKET_V2_STATE=/tmp/state.json node tests/e2e/market-v2-layout.mjs [sizes] [out dir for flagged screens]
import { mkdirSync } from "node:fs";
import path from "node:path";
import { layoutProblems } from "./layout-problems.mjs";
import { SIZES, chromium, contextAs, settle, state } from "./market-v2-lib.mjs";

const L = state.listings;
const sizes = (process.argv[2] ?? Object.keys(SIZES).join(",")).split(",");
const OUT = process.argv[3] ?? null;
const LANGS = (process.env.CHECK_LANGS ?? "en,vi,zh,mi").split(",");
const SCHEMES = (process.env.SHOTS_SCHEMES ?? "light,dark").split(",");
const NAV = process.env.CHECK_NAV === "legacy" ? "legacy" : "v2";
if (OUT) mkdirSync(OUT, { recursive: true });

// name: [who, address, what to do before looking: a dialog to open, or ("page") more of the page to show]
const ROUTES = {
  browse: ["member", "/market"],
  search: ["member", "/market?q=yonex%20hamilton%20under%20200"],
  "search-empty": ["member", "/market?q=carbon%20kayak%20under%205&category=shoes"],
  seller: ["member", `/market?seller=${state.members.coach}`, async (p) => { await p.locator('[data-testid="seller-ratings-toggle"]').click(); await p.waitForSelector('[data-testid="ratings-list"][data-state="ready"]', { timeout: 8000 }); }, "page"],
  listing: ["member", `/market/${L.bundle}`],
  viewer: ["member", `/market/${L.bundle}`, async (p) => { await p.locator(".market-photo-slide").first().click(); await p.waitForSelector("dialog.photo-viewer[open]"); }],
  "trade-confirm": ["player", `/market/${L.soldTube}`],
  "trade-awaiting": ["member", `/market/${L.soldTube}`],
  "trade-rate": ["coach", `/market/${L.soldShirt}`],
  "rate-form": ["coach", `/market/${L.soldShirt}`, async (p) => { await p.locator('[data-testid="trade-rate"]').click(); await p.waitForSelector('[data-testid="rate-form"]'); await p.locator('[data-testid="rate-send"]').click(); }],
  "trade-blind": ["player", `/market/${L.soldShirt}`],
  "trade-done": ["member", `/market/${L.soldRacquet}`],
  "trade-disputed": ["player", `/market/${L.soldBag}`],
  "dispute-ask": ["player", `/market/${L.soldTube}`, async (p) => { await p.locator('[data-testid="trade-dispute"]').click(); await p.waitForSelector("dialog[open]"); }],
  form: ["coach", "/market/new"],
  mine: ["member", "/market/mine"],
  "me-listings": ["member", "/me?tab=listings"],
  "profile-other": ["member", `/community/people/${state.social.coach}?tab=listings`],
  "profile-mine": ["member", `/community/people/${state.social.member}?tab=listings`],
  home: ["member", "/"],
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
      for (const [name, [who, address, steps, after]] of Object.entries(ROUTES)) {
        if (ONLY.length && !ONLY.includes(name)) continue;
        const where = `${name} @${size} ${scheme} ${lang}`;
        contexts[who] ??= await contextAs(browser, who, { size, scheme, lang, nav: NAV });
        const page = await contexts[who].newPage();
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
          for (const [kind, detail] of problems) note(`${kind}: ${detail.replace(/ \d+→\d+ of \d+/, "")}`, where, detail);
          if (problems.length && OUT) await page.screenshot({ path: path.join(OUT, `${name}-${size}-${scheme}-${lang}.png`) }).catch(() => {});
        } catch (e) {
          note(`could not be checked: ${String(e).slice(0, 140)}`, where);
        }
        await page.close();
      }
      for (const c of Object.values(contexts)) await c.close();
    }
  }
  console.log(`${size}: done`);
}
await browser.close();
console.log(`\nchecked ${combos} screens (${NAV} navigation)`);
const rows = [...findings.entries()].sort((a, b) => b[1].count - a[1].count);
if (!rows.length) console.log("NO PROBLEMS FOUND");
for (const [sig, f] of rows) console.log(`\n[${f.count}x] ${sig}\n    e.g. ${[...f.where].join(" | ")}${f.extra ? `\n    detail: ${f.extra}` : ""}`);
process.exit(rows.length ? 1 : 0);
