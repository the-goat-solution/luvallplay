// Reactions on a post (build sheet C8a), walked and photographed: the same harness as the journeys (tests/e2e/app.mjs:
// a production build of apps/web on a fresh local Postgres, the app's production build on its own origin). Pete posts,
// Cora, Olivia and Mia react to it in four types; Mia (375 px, light and dark, English, and once in Vietnamese) gives,
// changes and takes back a reaction on another post by tap, by the arrow, by holding the button and by keyboard, opens
// the list of who reacted and filters it, and sees a refused reaction put back. Checks touch targets (44 px), names
// for a screen reader, focus, no layout shift under the finger, reduced motion and axe (the page's CSP is bypassed so
// axe can be injected, as the journeys do).
//
//   (cd ../web && E2E_BUILD=1 pnpm build) && node tests/e2e/reaction-shots.mjs <folder>
//
// <folder> is relative to the repository root (default docs/plans/build-sheet/screens/c8a). Synthetic people only.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const APP_DIR = path.resolve(import.meta.dirname, "..", "..");
const ROOT = path.resolve(APP_DIR, "..", "..");
const WEB_DIR = path.resolve(APP_DIR, "..", "web");
const PORT = Number(process.env.E2E_SHOTS_PORT ?? 4176);
const APP = `http://localhost:${PORT}`;
const OUT = "dist-shots";
const DIR = path.resolve(ROOT, process.argv[2] ?? "docs/plans/build-sheet/screens/c8a");
const FEED_READY = '[data-screen="nav_community"][data-state="ready"]';

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const pg = createRequire(path.join(WEB_DIR, "package.json"))("pg");
const CORS = (origin) => ({ "access-control-allow-origin": origin, "access-control-allow-credentials": "true", "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, PUT, DELETE, OPTIONS", vary: "Origin" });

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
const findings = [];
const note = (s) => {
  findings.push(s);
  console.log(`  · ${s}`);
};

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
  const names = { member: "Mia M.", coach: "Cora C.", player: "Pete P.", owner: "Olivia O." };
  for (const [who, name] of Object.entries(names)) await call("POST", "/social/me", tokens[who].token, { displayName: name, visibility: "club", adultConfirmed: true, rulesVersion: "2026-12" });
  const clubId = (await call("GET", "/social/me", tokens.member.token)).clubs[0].id;
  const first = await call("POST", "/social/posts", tokens.player.token, { clubId, body: "Three games to 21 against the Harbour pair tonight. Lost the first, took the next two." });
  await new Promise((r) => setTimeout(r, 1100));
  const second = await call("POST", "/social/posts", tokens.coach.token, { clubId, body: "Footwork drill from Friday: split step on the server's swing, not after it. Try it this week." });
  const firstId = first.post?.id ?? first.id;
  const secondId = second.post?.id ?? second.id;
  // Cora: on fire; Olivia: well played; Mia: kudos (her own, so "You" leads the line).
  await call("PUT", `/social/posts/${firstId}/kudos`, tokens.coach.token, { reaction: "fire" });
  await call("PUT", `/social/posts/${firstId}/kudos`, tokens.owner.token, { reaction: "well_played" });
  await call("PUT", `/social/posts/${firstId}/kudos`, tokens.member.token, {});

  browser = await chromium.launch();
  mkdirSync(DIR, { recursive: true });
  const shots = [];
  const card = (page, id) => page.locator(`#post-${id}`);

  for (const [colorScheme, lang] of [["light", "en"], ["dark", "en"], ["light", "vi"]]) {
    const tag = `${colorScheme}-${lang}`;
    console.log(`375 px, ${tag}`);
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme, deviceScaleFactor: 1, serviceWorkers: "block", hasTouch: false, bypassCSP: true, locale: lang === "vi" ? "vi-VN" : "en-NZ", timezoneId: "Pacific/Auckland" });
    await context.addInitScript(([t, l]) => {
      if (!sessionStorage.getItem("e2e-seeded")) {
        localStorage.setItem("lp.token", t);
        localStorage.setItem("lp.lang", l);
        sessionStorage.setItem("e2e-seeded", "1");
      }
    }, [tokens.member.token, lang]);
    const page = await context.newPage();
    const problems = [];
    page.on("pageerror", (e) => problems.push(String(e)));
    page.on("console", (m) => m.type() === "error" && !/503|Failed to load resource/.test(m.text()) && problems.push(m.text()));
    await page.goto(`${APP}/community`);
    await page.waitForSelector(FEED_READY);
    await page.waitForLoadState("networkidle");
    const shot = async (name, locator) => {
      const file = path.join(DIR, `${tag}-${name}.png`);
      await (locator ?? page).screenshot({ path: file, ...(locator ? {} : { fullPage: false }) });
      shots.push(path.relative(ROOT, file));
    };
    const a = card(page, firstId);
    const b = card(page, secondId);
    await a.scrollIntoViewIfNeeded();
    await shot("1-feed", a);

    if (lang === "en") {
      // Touch targets and names.
      const main = b.locator(".social-react-main");
      const more = b.locator(".social-react-more");
      for (const [what, el] of [["reaction button", main], ["arrow", more], ["line under the post", a.locator(".social-kudos-line")]]) {
        const box = await el.boundingBox();
        assert.ok(box && box.height >= 44 && box.width >= 44, `${what}: ${JSON.stringify(box)}`);
      }
      assert.equal(await main.getAttribute("aria-label"), "Give kudos (0 kudos)");
      assert.equal(await more.getAttribute("aria-label"), "More reactions");
      assert.match(await a.locator(".social-kudos-line").getAttribute("aria-label"), /^See who reacted: You, /);

      // 1. A tap gives kudos. Where the button sits before and after: nothing moves under the finger.
      const y0 = (await main.boundingBox()).y;
      await main.click();
      await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute("aria-pressed") === "true", `#post-${secondId} .social-react-main`);
      await page.waitForTimeout(300);
      const y1 = (await main.boundingBox()).y;
      note(`a first reaction moved the button by ${Math.round(y1 - y0)} px`);
      assert.equal(Math.round(y1 - y0), 0, "the button the person just tapped stays where it was");
      assert.equal(await main.getAttribute("aria-label"), "Your reaction: Kudos (1 kudos)");

      // 2. The arrow opens the list; focus on the type given; arrows move; Enter changes it; focus back on the button.
      await more.click();
      const picker = b.locator(".reaction-picker");
      await picker.waitFor();
      await page.waitForTimeout(200);
      assert.equal(await more.getAttribute("aria-expanded"), "true");
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Kudos");
      await shot("2-picker");
      for (const option of await picker.locator("button").all()) {
        const box = await option.boundingBox();
        assert.ok(box.width >= 44 && box.height >= 44, `option ${await option.textContent()}: ${box.width}×${box.height}`);
      }
      const inView = await picker.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.left >= 0 && r.right <= window.innerWidth;
      });
      assert.ok(inView, "the list fits the 375 px screen");
      const axe = async (label) => {
        await page.addScriptTag({ content: axeSource });
        const r = await page.evaluate(async () => (await globalThis.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"] })).violations.map((v) => `${v.id}: ${v.nodes.length} (${v.nodes[0]?.target})`));
        note(`axe with ${label}: ${r.length ? r.join("; ") : "no violations"}`);
        return r;
      };
      await axe("the list open");
      await page.keyboard.press("ArrowRight");
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Well played");
      await page.keyboard.press("Enter");
      await picker.waitFor({ state: "detached" });
      await page.waitForFunction((sel) => /Well played/.test(document.querySelector(sel)?.getAttribute("aria-label") ?? ""), `#post-${secondId} .social-react-main`);
      assert.equal(await main.getAttribute("aria-label"), "Your reaction: Well played (1 reaction)");
      assert.equal(await page.evaluate(() => document.activeElement?.classList.contains("social-react-main")), true, "focus is back on the button");
      await page.waitForTimeout(300);
      await shot("3-changed", b);

      // 3. Escape closes the list and puts focus back on the arrow.
      await more.click();
      await picker.waitFor();
      await page.keyboard.press("Escape");
      await picker.waitFor({ state: "detached" });
      assert.equal(await page.evaluate(() => document.activeElement?.classList.contains("social-react-more")), true, "Escape: focus back on the arrow");

      // 4. Holding the button opens the list too; a tap on a type changes to it.
      const mb = await main.boundingBox();
      await page.mouse.move(mb.x + mb.width / 2, mb.y + mb.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(650);
      await page.mouse.up();
      await picker.waitFor();
      assert.equal(await main.getAttribute("aria-pressed"), "true", "holding did not take the reaction back");
      await picker.getByRole("button", { name: "Funny" }).click();
      await page.waitForFunction((sel) => /Funny/.test(document.querySelector(sel)?.getAttribute("aria-label") ?? ""), `#post-${secondId} .social-react-main`);
      // The server: one row, the type changed, the author (Cora) told once.
      const row = async () => (await db.query(`SELECT reaction FROM social_kudos WHERE post_id = $1 AND player_id = $2`, [secondId, tokens.member.id])).rows;
      for (let i = 0; i < 20 && (await row())[0]?.reaction !== "funny"; i++) await page.waitForTimeout(100);
      assert.deepEqual(await row(), [{ reaction: "funny" }]);

      // 5. A tap takes it back, whatever the type.
      await main.click();
      await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute("aria-pressed") === "false", `#post-${secondId} .social-react-main`);
      for (let i = 0; i < 20 && (await row()).length; i++) await page.waitForTimeout(100);
      assert.deepEqual(await row(), []);

      // 6. Refused (the server down for a moment): shown at once, put back, and said.
      const url = `${api}/social/posts/${secondId}/kudos`;
      await page.route(url, (route) => (route.request().method() === "PUT" ? route.fulfill({ status: 503, headers: { ...CORS(APP), "content-type": "application/json" }, body: '{"error":"unavailable"}' }) : route.fallback()));
      await more.click();
      await picker.getByRole("button", { name: "Brilliant" }).click();
      await b.getByRole("alert").filter({ hasText: "Your reaction didn't go through. Try again." }).waitFor({ timeout: 8000 }).catch(async (e) => { await page.screenshot({ path: path.join(DIR, "debug.png") }); console.log(await b.innerText(), await main.getAttribute("aria-label")); throw e; });
      assert.equal(await main.getAttribute("aria-pressed"), "false", "put back");
      await shot("4-refused", b);
      await page.unroute(url);

      // 7. The list of who reacted, with each person's type, and the filters by type.
      await a.locator(".social-kudos-line").click();
      const sheet = page.getByRole("dialog");
      await sheet.locator(".kudos-people li").first().waitFor();
      await page.waitForTimeout(400);
      await shot("5-list");
      for (const chip of await sheet.locator(".reaction-filter").all()) {
        const box = await chip.boundingBox();
        assert.ok(box.height >= 44 && box.width >= 44, `filter ${await chip.textContent()}: ${box.width}×${box.height}`);
      }
      assert.deepEqual(await sheet.locator(".kudos-person-reaction svg").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label"))), ["Kudos", "Well played", "On fire"]);
      await axe("the list of who reacted open");
      await sheet.getByRole("button", { name: "On fire: 1" }).click();
      assert.equal(await sheet.locator(".kudos-people li").count(), 1);
      await page.waitForTimeout(400);
      assert.equal(await sheet.getByRole("button", { name: "On fire: 1" }).getAttribute("aria-pressed"), "true");
      await shot("6-filtered");
      await page.keyboard.press("Escape");

      // 8. Reduced motion: the list appears without moving.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await more.click();
      assert.equal(await picker.evaluate((el) => getComputedStyle(el).animationName), "none");
      await page.keyboard.press("Escape");
      await page.emulateMedia({ reducedMotion: "no-preference" });
    } else {
      await b.locator(".social-react-more").click();
      await b.locator(".reaction-picker").waitFor();
      await page.waitForTimeout(200);
      await shot("2-picker");
      const words = await b.locator(".reaction-option-word").evaluateAll((els) => els.map((e) => [e.textContent, e.getBoundingClientRect().height]));
      note(`Vietnamese words in the list: ${words.map(([w, h]) => `${w} (${Math.round(h)} px)`).join(", ")}`);
      await page.keyboard.press("Escape");
      await a.locator(".social-kudos-line").click();
      await page.getByRole("dialog").locator(".kudos-people li").first().waitFor();
      await page.waitForTimeout(400);
      await shot("5-list");
    }
    if (problems.length) note(`${tag}: page problems: ${problems.join(" | ")}`);
    await context.close();
  }
  console.log(shots.join("\n"));
  console.log(`\nFindings:\n- ${findings.join("\n- ")}`);
} finally {
  await browser?.close();
  await db.end();
  try {
    process.kill(-preview.pid, "SIGTERM");
  } catch {}
  env.stop();
}
