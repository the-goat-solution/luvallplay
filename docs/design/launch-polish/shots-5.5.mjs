// Screenshots (and axe) of the Vision screens (task 5.5): landing, tracker start, camera allowed
// and denied, court set-up, live tracking, video analysis, the updating and error states, labelling.
// No backend: Vite's dev server of apps/app, the API answered with page.route stand-ins; the camera
// is a drawn canvas (as APP41b does), the "store app" is a stub window.Capacitor.
//
//   (cd apps/app && npx vite --port 5255 --strictPort) &
//   node docs/design/launch-polish/shots-5.5.mjs <out-folder> [scale] [baseUrl] [sizes e.g. iphone,ipad]
//
// Axe results go to <out-folder>/axe.json. SHOT_VIDEO: a short webm for the video-analysis shots.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const APP_DIR = path.join(ROOT, "apps", "app");
const OUT = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, "5.5", "after"));
const SCALE = Number(process.argv[3] ?? 2);
const APP = process.argv[4] ?? "http://localhost:5255";
const ONLY = (process.argv[5] ?? "iphone,ipad,android").split(",");
const VIDEO = process.env.SHOT_VIDEO ?? "/tmp/claude-0/x/rally.webm";
const require = createRequire(path.join(APP_DIR, "package.json"));
const { chromium } = require("playwright");
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const { resolveClubTheme } = await import(require.resolve("@luvallplay/ui"));
const logo = readFileSync(path.join(ROOT, "apps/web/public/uploads/three-wolves-logo-transparent.svg"));

const SIZES = Object.fromEntries(Object.entries({ iphone: [393, 852], ipad: [1024, 1366], android: [412, 915] }).filter(([k]) => ONLY.includes(k)));
const UA = {
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  android: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36",
  ipad: undefined,
};
const config = {
  club: { slug: "three-wolves", name: "Three Wolves", country: "NZ", region: "Auckland", timezone: "Pacific/Auckland", currency: "NZD", currencyExponent: 2, languages: ["en", "vi"], paymentMode: "online", sports: ["badminton"], webUrl: null, stripeKey: "pk_test_stub" },
  apiBase: "",
  modules: ["play-days", "arena", "vision"],
  theme: resolveClubTheme(undefined, "three-wolves"),
  terms: { pointsName: "Points", visionName: "Vision", alphaName: "Alpha", silverName: "Silver", localized: {} },
  settings: { playDays: { bookingWindowDays: 14, bookingCutoffHour: 12 }, memberships: { days: ["friday", "wednesday"] }, donations: { minAmount: 100, maxAmount: 10000 } },
};
const player = { id: 1, email: "mia@example.com", firstName: "Mia", lastName: "Tran", displayName: "Mia T", lang: "en", avatarUrl: null, phoneVerified: true };
const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const status = { trial: true, trialEnds: "2027-03-01T00:00:00Z", pass: null, prices: { live: 500, upload: 200 }, testMode: false };

async function setup(context, sc) {
  await context.route("**/uploads/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: logo }));
  await context.route("**/api/v1/app/**", async (r) => {
    const req = r.request();
    const u = new URL(req.url()).pathname.replace("/api/v1/app", "");
    if (u.startsWith("/auth/session")) return json(r, { player, signedInAt: new Date().toISOString() });
    if (u === "/clubs") return json(r, { clubs: [{ slug: "three-wolves", name: "Three Wolves", apiBase: "", role: "member" }] });
    if (u.endsWith("/config")) return json(r, config);
    if (u.endsWith("/vision/model")) return json(r, { model: null });
    if (u.endsWith("/vision")) {
      if (sc.statusHang) return new Promise(() => {});
      return sc.status ? json(r, ...sc.status) : json(r, status);
    }
    return json(r, {}, 404);
  });
}

/** The camera is a drawn canvas; cam: "ok" (the microphone says no, as with APP41b) | "denied" (the camera says no). */
const cameraScript = ([cam, native, court]) => {
  if (native) window.Capacitor = { isNativePlatform: () => true, getPlatform: () => "ios", Plugins: {} };
  const md = navigator.mediaDevices;
  if (cam === "denied") {
    md.getUserMedia = async () => { throw Object.assign(new Error("Permission denied"), { name: "NotAllowedError" }); };
    md.enumerateDevices = async () => [];
  } else if (cam) {
    const canvas = document.createElement("canvas");
    canvas.width = 640; canvas.height = 360;
    const g = canvas.getContext("2d");
    setInterval(() => {
      g.fillStyle = "#1b5e3a"; g.fillRect(0, 0, 640, 360);
      g.strokeStyle = "#fff"; g.lineWidth = 3; g.strokeRect(80, 110, 480, 220); g.beginPath(); g.moveTo(320, 110); g.lineTo(320, 330); g.stroke();
    }, 40);
    const video = canvas.captureStream(25);
    md.getUserMedia = async (c) => {
      if (c?.audio) throw Object.assign(new Error("Permission denied"), { name: "NotAllowedError" });
      return video;
    };
    md.enumerateDevices = async () => [{ kind: "videoinput", deviceId: "cam", label: "Back camera", groupId: "g", toJSON() {} }];
  }
  if (court) {
    localStorage.setItem("tw-match-analyzer-court-v3", JSON.stringify({
      taps: [
        { court: { x: 0, y: 0 }, image: { x: 80, y: 330 } },
        { court: { x: 6.1, y: 0 }, image: { x: 560, y: 330 } },
        { court: { x: 6.1, y: 13.4 }, image: { x: 430, y: 110 } },
        { court: { x: 0, y: 13.4 }, image: { x: 210, y: 110 } },
      ], w: 640, h: 360, lens: "wide",
    }));
  }
};

const click = (sel) => async (p) => { await p.locator(sel).first().click(); };
const chain = (...fns) => async (p) => { for (const f of fns) await f(p); };
const settle = (ms = 500) => async (p) => { await p.waitForTimeout(ms); };
const btn = (name) => async (p) => { await p.getByRole("button", { name }).first().click(); };
const pickVideo = async (p) => { await p.getByTestId("video-file").setInputFiles(VIDEO); };
const cont = btn(/^(Continue|Tiếp tục)$/);
const lastCourt = btn(/Use last court|Dùng sân lần trước/);
const start = btn(/Start tracking|Bắt đầu theo dõi/);
const READY = '[data-screen="nav_vision"][data-state=ready]';

const SCREENS = [
  { id: "landing", path: "/vision", ready: READY, sc: {} },
  { id: "landing-last-day", path: "/vision", ready: READY, sc: { status: [{ ...status, trialEnds: new Date(Date.now() + 3600e3).toISOString() }] } },
  { id: "landing-store", path: "/vision", ready: READY, sc: { native: true } },
  { id: "landing-loading", path: "/vision", ready: '[data-screen="nav_vision"][data-state=loading]', sc: { statusHang: true } },
  { id: "landing-error", path: "/vision", ready: '[data-screen="nav_vision"][data-state=error]', sc: { status: [{ error: "boom" }, 500] } },
  { id: "track-start", path: "/vision/track", ready: "[data-testid=mode-camera]", sc: { cam: "ok" } },
  { id: "track-start-store", path: "/vision/track", ready: "[data-testid=mode-camera]", sc: { cam: "ok", native: true } },
  { id: "track-start-updating", path: "/vision/track", ready: "[data-testid=vision-updating]", sc: { cam: "ok", native: true, clock: "2027-05-01T00:00:00Z" } },
  { id: "track-camera-denied", path: "/vision/track", ready: "[data-testid=mode-camera]", sc: { cam: "denied" }, run: chain(click("[data-testid=mode-camera]"), settle(600)) },
  { id: "track-camera-denied-store", path: "/vision/track", ready: "[data-testid=mode-camera]", sc: { cam: "denied", native: true }, run: chain(click("[data-testid=mode-camera]"), settle(600)) },
  { id: "track-setup", path: "/vision/track", ready: "[data-testid=mode-camera]", sc: { cam: "ok" }, run: chain(click("[data-testid=mode-camera]"), settle(600)) },
  { id: "track-calibrate", path: "/vision/track", ready: "[data-testid=mode-camera]", sc: { cam: "ok" }, run: chain(click("[data-testid=mode-camera]"), settle(500), cont, settle(900)) },
  { id: "track-live", path: "/vision/track", ready: "[data-testid=mode-camera]", sc: { cam: "ok", court: true }, run: chain(click("[data-testid=mode-camera]"), settle(500), cont, settle(800), lastCourt, start, settle(2500)) },
  { id: "video-setup", path: "/vision/track", ready: "[data-testid=mode-video]", sc: { cam: "ok" }, run: chain(pickVideo, settle(1200)) },
  { id: "video-calibrate", path: "/vision/track", ready: "[data-testid=mode-video]", sc: { cam: "ok" }, run: chain(pickVideo, settle(1200), cont, settle(900)) },
  { id: "video-tracking", path: "/vision/track", ready: "[data-testid=mode-video]", sc: { cam: "ok", court: true }, run: chain(pickVideo, settle(1200), cont, settle(900), lastCourt, start, settle(2500)) },
  { id: "demo-track", path: "/vision/track?demo=1", ready: "[data-testid=stage]", sc: {}, run: settle(2500) },
  { id: "label", path: "/vision/label", ready: "[data-screen]", sc: {} },
];

mkdirSync(OUT, { recursive: true });
const only = process.env.ONLY_SCREENS?.split(",");
const browser = await chromium.launch();
const axeReport = [];
const problems = [];
for (const [size, [width, height]] of Object.entries(SIZES)) {
  for (const mode of (process.env.MODES ?? "light,dark").split(",")) {
    for (const lang of (process.env.LANGS ?? "en,vi").split(",")) {
      for (const s of SCREENS.filter((x) => !only || only.includes(x.id))) {
        const touch = size !== "ipad";
        const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: SCALE, colorScheme: mode, serviceWorkers: "block", userAgent: UA[size], hasTouch: touch, isMobile: touch });
        await context.addInitScript(([l, m]) => {
          localStorage.setItem("lp.lang", l);
          localStorage.setItem("lp.theme", m);
          localStorage.setItem("lp.token", "shot-token");
          localStorage.setItem("lp.club", "three-wolves");
        }, [lang, mode]);
        await context.addInitScript(cameraScript, [s.sc.cam ?? null, !!s.sc.native, !!s.sc.court]);
        await setup(context, s.sc);
        const page = await context.newPage();
        if (s.sc.clock) await page.clock.setFixedTime(new Date(s.sc.clock));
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
          problems.push(`${name}: ${page.url()} ${String(e.message).split("\n")[0]}`);
          await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true }).catch(() => {});
        }
        await context.close();
      }
    }
  }
}
await browser.close();
writeFileSync(path.join(OUT, `axe${process.env.AXE_SUFFIX ?? ""}.json`), JSON.stringify(axeReport, null, 1));
const bad = axeReport.flatMap((r) => r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${r.name}: ${v.id} (${v.impact})`));
console.log(`${axeReport.length} shots; serious/critical axe violations: ${bad.length}; scenario problems: ${problems.length}`);
console.log([...new Set(axeReport.flatMap((r) => r.violations.map((v) => `${v.id}/${v.impact}`)))].join(", "));
bad.slice(0, 20).forEach((b) => console.log(b));
problems.slice(0, 40).forEach((b) => console.log("PROBLEM " + b));
