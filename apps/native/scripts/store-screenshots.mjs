// Store screenshots and the Play feature graphic, generated.
//
// Builds the players' app (apps/app) once, serves it with `vite preview`,
// answers its API from the made-up demo club in store-demo-api.mjs (every
// answer is checked against the API contract first), takes each screen at the
// size the stores ask for, and sets it under a caption in a device frame.
// Nothing here talks to a server, a store or a real club's data.
//
//   pnpm --filter native store:screenshots                       everything, en and vi
//   pnpm --filter native store:screenshots -- --only ios --lang en --screen home
//   pnpm --filter native store:screenshots -- --out /some/folder
//
// Options (all optional):
//   --out <dir>       where to write (default docs/store/screenshots, which is git-ignored)
//   --only <store>    ios | android | feature (the feature graphic is Play's)
//   --size <id>       one size id, e.g. iphone-6.9, ipad-13, phone, tablet-7, tablet-10
//   --lang <code>     en | vi (default both)
//   --screen <id>     home | arena | leaderboard | vision | membership | feed (default all)
//   --now <iso>       pretend it is this moment (default: today, 09:30 in the club's time zone)
//   --port <n>        the preview server's port (default 4178)
//   --keep-build      reuse the last build in the temp folder instead of building again
//
// Output: <out>/ios|android/<lang>/<size>/<NN>-<screen>.png and
// <out>/android/<lang>/feature-graphic.png. Captions: docs/store/screenshot-captions.<lang>.json.
//
// The PNGs are NOT committed (docs/store/screenshots/ is git-ignored): the app's
// screens are still changing, so the final set is captured right before
// submission, from the release build's code, by running this once.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { contractValidator } from "../../../packages/api/src/validate.ts";
import { threeWolvesTheme } from "../../../packages/ui/src/three-wolves.ts";
import { APP_DIR, FEATURE_GRAPHIC, LANGS, ROOT, SCREENS, SIZES, featureGraphicHtml, frameGeometry, loadCaptions, posterHtml } from "./store-assets.mjs";
import { CLUB, atClubTime, dayKey, demoApi } from "./store-demo-api.mjs";

const { values: opts } = parseArgs({
  options: {
    out: { type: "string" },
    only: { type: "string" },
    size: { type: "string" },
    lang: { type: "string" },
    screen: { type: "string" },
    now: { type: "string" },
    port: { type: "string" },
    "keep-build": { type: "boolean" },
  },
});

const PORT = Number(opts.port ?? 4178);
const APP = `http://localhost:${PORT}`;
const API = `${APP}/api/v1/app`;
const OUT = path.resolve(opts.out ?? path.join(ROOT, "docs", "store", "screenshots"));
const BUILD = path.join(tmpdir(), "luvallplay-store-shots-build");
const langs = opts.lang ? [opts.lang] : LANGS;
for (const l of langs) if (!LANGS.includes(l)) throw new Error(`--lang must be one of ${LANGS.join(", ")}`);
const screens = opts.screen ? SCREENS.filter((s) => s.id === opts.screen) : SCREENS;
if (!screens.length) throw new Error(`--screen must be one of ${SCREENS.map((s) => s.id).join(", ")}`);
const stores = opts.only ? [opts.only] : ["ios", "android", "feature"];
for (const s of stores) if (!["ios", "android", "feature"].includes(s)) throw new Error("--only must be ios, android or feature");

// Playwright is installed globally here (NODE_PATH only serves require()).
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const nowMs = opts.now ? Date.parse(opts.now) : Date.parse(atClubTime(dayKey(Date.now()), "09:30"));
if (Number.isNaN(nowMs)) throw new Error("--now is not a date");

// -- build and serve the app -----------------------------------------------------

function buildApp() {
  if (opts["keep-build"] && existsSync(path.join(BUILD, "index.html"))) return;
  console.log("Building the app…");
  // The API is on the page's own origin (VITE_API_BASE empty), which page.route answers.
  const r = spawnSync("npx", ["vite", "build", "--outDir", BUILD, "--emptyOutDir"], { cwd: APP_DIR, encoding: "utf8", env: { ...process.env, VITE_API_BASE: "", VITE_NAV_V2: "1" } });
  if (r.status !== 0) throw new Error(`the app's build failed:\n${r.stdout}\n${r.stderr}`);
}

async function servePreview() {
  const child = spawn("npx", ["vite", "preview", "--outDir", BUILD, "--port", String(PORT), "--strictPort"], { cwd: APP_DIR, stdio: "ignore", detached: true });
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(APP)).ok) break;
    } catch {}
    if (i > 80) throw new Error("the app's preview server did not start");
    await new Promise((r) => setTimeout(r, 250));
  }
  return () => {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {}
  };
}

// -- the demo club's API ------------------------------------------------------------

const unanswered = new Set();

/** Answers every call the app makes to /api/v1/app from the demo, after checking it against the contract. */
async function routeApi(context, lang) {
  const answer = demoApi({ now: nowMs, lang, apiBase: API });
  await context.route(`${APP}/api/v1/app/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const rel = url.pathname.slice("/api/v1/app".length);
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204 });
    const hit = answer(req.method(), rel);
    if (!hit) {
      unanswered.add(`${req.method()} ${rel}`);
      return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "not_found" }) });
    }
    const [id, body] = hit;
    if (id === "clubs.config") body.theme = clubTheme();
    const problem = contractValidator(id, body);
    if (problem) throw new Error(`the demo's answer for ${id} breaks the API contract: ${problem}`);
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
}

function clubTheme() {
  return { scheme: null, artSet: "luvallplay", logoUrl: null, light: threeWolvesTheme("light"), dark: threeWolvesTheme("dark") };
}

// -- capturing -------------------------------------------------------------------------

/** One screen of the app at the size's layout width, as a PNG data URL. */
async function capture(browser, { size, platform, lang, screen }) {
  const g = frameGeometry(size);
  const context = await browser.newContext({
    viewport: { width: g.cssW, height: g.cssH },
    deviceScaleFactor: g.dpr,
    locale: lang === "vi" ? "vi-VN" : "en-NZ",
    timezoneId: CLUB.timezone,
    colorScheme: "light",
    reducedMotion: "reduce",
    serviceWorkers: "block",
    hasTouch: true,
  });
  try {
    // The store app's own look and rules: a native shell (no passes sold; Vision open).
    await context.addInitScript(
      ({ platform, lang }) => {
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => platform, Plugins: {} };
        localStorage.setItem("lp.token", "store-screenshots-demo-token");
        localStorage.setItem("lp.lang", lang);
      },
      { platform, lang },
    );
    await context.clock.setFixedTime(nowMs);
    await routeApi(context, lang);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${APP}${screen.path}`, { waitUntil: "networkidle" });
    try {
      await page.waitForSelector(screen.ready, { timeout: 15_000 });
    } catch {
      const html = await page.content();
      throw new Error(`${screen.id} (${lang}) did not finish loading.\nUnanswered calls: ${[...unanswered].join(", ") || "none"}\nPage errors: ${errors.join("; ") || "none"}\n${html.slice(0, 600)}`);
    }
    // Fonts and images settle, then stop (no cursor, caret, focus ring or half-finished animation).
    // The store pictures make no "free" promise: the trial card on the Vision screen is left out of the capture.
    await page.evaluate(() => document.querySelectorAll("section.trial").forEach((el) => el.remove()));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(250);
    const png = await page.screenshot({ type: "png", animations: "disabled", caret: "hide" });
    // Where the screen's cards are, as fractions of the capture: the picture lifts one off the phone.
    const cards = await page.evaluate(() => {
      const W = window.innerWidth;
      const H = window.innerHeight;
      return [...document.querySelectorAll(".card, .row-card, .leader-row, li")]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > W * 0.5 && r.height > H * 0.05 && r.top > H * 0.12 && r.bottom < H * 0.97)
        .map((r) => [r.left / W, r.top / H, r.right / W, r.bottom / H]);
    });
    if (process.env.DEBUG_CARDS) console.log(screen.id, lang, JSON.stringify(cards.map((c) => c.map((n) => +n.toFixed(2)))));
    return { url: `data:image/png;base64,${png.toString("base64")}`, cards };
  } finally {
    await context.close();
  }
}

async function render(browser, { html, width, height, file }) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  try {
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    mkdirSync(path.dirname(file), { recursive: true });
    await page.screenshot({ path: file, type: "png", clip: { x: 0, y: 0, width, height } });
  } finally {
    await page.close();
  }
}

async function main() {
  buildApp();
  const stop = await servePreview();
  const browser = await chromium.launch();
  const written = [];
  try {
    for (const lang of langs) {
      const captions = loadCaptions(lang);
      for (const platform of ["ios", "android"]) {
        if (!stores.includes(platform)) continue;
        for (const size of SIZES[platform]) {
          if (opts.size && opts.size !== size.id) continue;
          for (const screen of screens) {
            const caption = captions[screen.id];
            if (!caption) throw new Error(`no ${lang} caption for "${screen.id}" in docs/store/screenshot-captions.${lang}.json`);
            const { url: shot, cards } = await capture(browser, { size, platform, lang, screen });
            const n = String(SCREENS.indexOf(screen) + 1).padStart(2, "0");
            const file = path.join(OUT, platform, lang, size.id, `${n}-${screen.id}.png`);
            await render(browser, { html: posterHtml({ size, caption, lang, shot, cards, screen: screen.id, index: SCREENS.indexOf(screen) }), width: size.w, height: size.h, file });
            written.push(file);
            console.log(`${path.relative(ROOT, file)}  ${size.w}×${size.h}`);
          }
        }
      }
      if (stores.includes("feature") && !opts.screen && !opts.size) {
        const { headline, sub } = captions.featureGraphic;
        const file = path.join(OUT, "android", lang, "feature-graphic.png");
        const phone = SIZES.android.find((z) => z.id === "phone");
        const shots = [];
        for (const id of ["home", "arena", "leaderboard"]) shots.push((await capture(browser, { size: phone, platform: "android", lang, screen: SCREENS.find((x) => x.id === id) })).url);
        await render(browser, { html: featureGraphicHtml({ headline, sub, lang, shots }), width: FEATURE_GRAPHIC.w, height: FEATURE_GRAPHIC.h, file });
        written.push(file);
        console.log(`${path.relative(ROOT, file)}  ${FEATURE_GRAPHIC.w}×${FEATURE_GRAPHIC.h}`);
      }
    }
  } finally {
    await browser.close();
    stop();
  }
  if (unanswered.size) console.warn(`\nThe demo had no answer for: ${[...unanswered].join(", ")} (the app got a 404).`);
  console.log(`\n${written.length} pictures in ${path.relative(process.cwd(), OUT) || "."}`);
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
