// Screenshots of the club admin (W7 7.7): the shell (Today), the audit log, the 403 and 404 inside the shell,
// and the sign-in page, in English and Vietnamese, light, 1280x800.
//
//   E2E_PG_URL=postgres://… node apps/web/scripts/e2e/env.mjs      (prints the base URL, keeps running)
//   node docs/design/launch-polish/admin/shots.mjs <out-folder> [baseUrl] [dbUrl]
//
// People are the synthetic ones of apps/web/scripts/e2e/env.mjs; sessions are made straight in the database.
import { mkdirSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";

const WEB = path.resolve(import.meta.dirname, "..", "..", "..", "..", "apps", "web");
const require = createRequire(path.join(WEB, "package.json"));
const { chromium } = createRequire(import.meta.url)("playwright");
const pg = require("pg");

const OUT = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, "after"));
const BASE = process.argv[3] ?? "http://localhost:3100";
const DB = process.argv[4] ?? "postgres://postgres@localhost:5499/tw_e2e";
mkdirSync(OUT, { recursive: true });

const db = new pg.Client({ connectionString: DB });
await db.connect();
async function session(email, lang) {
  const { rows } = await db.query(`UPDATE players SET lang = $2 WHERE email = $1 RETURNING id`, [email, lang]);
  const token = randomBytes(32).toString("base64url");
  await db.query(`INSERT INTO player_sessions (player_id, token_hash, user_agent, expires_at) VALUES ($1, $2, 'shots', NOW() + INTERVAL '1 day')`, [rows[0].id, createHash("sha256").update(token).digest("hex")]);
  return token;
}

const browser = await chromium.launch();
for (const lang of ["en", "vi"]) {
  const owner = await session("olivia.owner@e2e.test", lang);
  const pete = await session("pete.player@e2e.test", lang);
  const shots = [
    ["today", owner, "/admin"],
    ["audit", owner, "/admin/audit"],
    ["forbidden", pete, "/admin/members"],
    ["not-found", owner, "/admin/no-such-page"],
    ["signin", null, "/login"],
  ];
  for (const [name, token, url] of shots) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, baseURL: BASE, colorScheme: "light" });
    if (token) await context.addCookies([{ name: "tw_player", value: token, url: BASE }]);
    if (!token) await context.addCookies([{ name: "tw_lang", value: lang, url: BASE }]);
    const page = await context.newPage();
    const res = await page.goto(url, { waitUntil: "networkidle" });
    console.log(lang, name, res?.status());
    await page.screenshot({ path: path.join(OUT, `${name}-${lang}.png`) });
    await context.close();
  }
}
await browser.close();
await db.end();
