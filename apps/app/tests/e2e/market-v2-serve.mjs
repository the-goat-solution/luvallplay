// The harness for Marketplace v2's screens, left running (docs/design/marketplace-v2-ui): a production build of
// apps/web on a fresh local Postgres, the app's production build on its own origin, Community joined (so profiles
// open) and the Marketplace seeded through the real API (tests/e2e/market-seed.mjs: listings with 1 to 10 photos,
// every mix of delivery options, and four trades: both rated, one side rated, awaiting the buyer, disputed).
// It writes what a browser script needs (addresses, a session token per person, the ids) as JSON to the file named
// by MARKET_V2_STATE, and stays up until it is stopped. tests/e2e/market-v2-flows.mjs and market-v2-shots.mjs use it.
//
//   (cd ../web && E2E_BUILD=1 pnpm build)
//   E2E_PG_URL=… E2E_PORT=… E2E_WS_PORT=… E2E_SHOTS_PORT=… VITE_NAV_V2=1 MARKET_V2_STATE=/tmp/state.json node tests/e2e/market-v2-serve.mjs
//
// Synthetic people only; email is captured.
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { seedMarket } from "./market-seed.mjs";
import { caller, seedBase, seedExtra, seedPeople } from "./restructure-seed.mjs";

const APP_DIR = path.resolve(import.meta.dirname, "..", "..");
const WEB_DIR = path.resolve(APP_DIR, "..", "web");
const PORT = Number(process.env.E2E_SHOTS_PORT ?? 4177);
const APP = `http://localhost:${PORT}`;
const OUT = "dist-shots";
const STATE = process.env.MARKET_V2_STATE ?? path.join(APP_DIR, OUT + "-state.json");
const pg = createRequire(path.join(WEB_DIR, "package.json"))("pg");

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
const stop = async () => {
  await db.end().catch(() => {});
  try { process.kill(-preview.pid, "SIGTERM"); } catch {}
  env.stop();
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

try {
  const build = spawnSync("npx", ["vite", "build", "--outDir", OUT, "--emptyOutDir"], { cwd: APP_DIR, encoding: "utf8", env: { ...process.env, VITE_API_BASE: env.base } });
  if (build.status !== 0) throw new Error(`app build failed:\n${build.stdout}\n${build.stderr}`);
  preview = spawn("npx", ["vite", "preview", "--outDir", OUT, "--port", String(PORT), "--strictPort"], { cwd: APP_DIR, stdio: "ignore", detached: true });
  for (let i = 0; ; i++) {
    try { if ((await fetch(APP)).ok) break; } catch {}
    if (i > 80) throw new Error("the app's preview server did not start");
    await new Promise((r) => setTimeout(r, 250));
  }
  const call = caller(api);
  const first = await seedPeople(db, { PEOPLE, JOIN_CLUB_SQL });
  await seedBase(db, call, first, { PEOPLE });
  // Community as the restructure's screens have it (posts with photos, kudos, comments; two of Mia's own).
  const community = await seedExtra(db, call, first, "community");
  const seeded = await seedMarket({ db, api, PEOPLE, JOIN_CLUB_SQL });
  const social = {};
  for (const who of ["member", "coach", "player", "owner"]) social[who] = (await call("GET", "/social/me", seeded.tokens[who].token)).profile?.publicId ?? null;
  const ids = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.id]));
  writeFileSync(STATE, JSON.stringify({ app: APP, api, base: env.base, dbUrl: env.dbUrl, tokens: seeded.tokens, members: seeded.members, listings: ids(seeded.listings), trades: ids(seeded.trades), social, posts: { mine: community.post, nets: community.nets } }, null, 2));
  console.log(`ready: ${APP} (state in ${STATE})`);
  await new Promise(() => {});
} catch (e) {
  console.error(e);
  await stop();
}
