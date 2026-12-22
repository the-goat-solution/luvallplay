// Production builds only: stops the build while the production database is
// missing a migration this code needs. Runs from `prebuild`; read-only (it
// only reads the migration history).
//
// Why: production migrations are a deliberate step (test plan §4.4), never a
// build step. When code reached production before its migration, pages broke
// until the migration ran: notify_channels missing (1 Dec 2026) and
// "column format does not exist" on /profile (4 Dec 2026). The order is:
// run the migration on production first, then merge the code.
//
// - Not production (preview, local, CI) → nothing.
// - Migrations pending → the build fails, naming them.
// - The database can't be reached or read → a warning only: an outage
//   elsewhere must not stop a fix from shipping.
// - ALLOW_PENDING_MIGRATIONS=1 → a warning only (the owner's override, e.g.
//   code written to run before and after its migration).
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { UNREACHABLE_MARKER, applyDatabaseSwitch } from "../../lib/db-switch.ts";
import { dbClient } from "../db-client.mjs";
import { plan } from "./migrate.mjs";

/**
 * What the guard does, from what it found. `pending` is the migrations not
 * yet on the database (null when it couldn't be read, with `error`).
 * @returns {{ exit: 0 | 1, message: string | null }}
 */
export function guardVerdict({ env, pending, error, historyProblem }) {
  if (env.VERCEL_ENV !== "production") return { exit: 0, message: null };
  const override = env.ALLOW_PENDING_MIGRATIONS === "1";
  if (historyProblem) {
    return override
      ? { exit: 0, message: `[migration-guard] WARNING (ALLOW_PENDING_MIGRATIONS=1): ${historyProblem}` }
      : { exit: 1, message: `[migration-guard] ${historyProblem}` };
  }
  if (error) return { exit: 0, message: `[migration-guard] WARNING: couldn't read the production migration history (${error}); not checked.` };
  if (!pending || pending.length === 0) return { exit: 0, message: "[migration-guard] production database has every migration this build needs." };
  const names = pending.map((m) => m.tag).join(", ");
  if (override) return { exit: 0, message: `[migration-guard] WARNING (ALLOW_PENDING_MIGRATIONS=1): building with migrations not yet on production: ${names}` };
  return {
    exit: 1,
    message:
      `[migration-guard] production is missing ${pending.length === 1 ? "a migration" : `${pending.length} migrations`} this code needs: ${names}.\n` +
      "Run them on production first (pnpm --filter web db:migrate -- --production), then redeploy. " +
      "To ship anyway (code that works before and after them), set ALLOW_PENDING_MIGRATIONS=1 for this deploy.",
  };
}

async function main(env = process.env) {
  if (env.VERCEL_ENV !== "production") return 0;
  applyDatabaseSwitch();
  const url = env.POSTGRES_URL_NON_POOLING || env.POSTGRES_URL;
  let found;
  if (!url) {
    found = { error: "no database URL in this build" };
  } else {
    let c;
    try {
      c = await dbClient(url, "migration-guard");
      await c.connect();
    } catch (err) {
      found = { error: `connect: ${err.code ?? err.name ?? "error"}` };
    }
    if (c && !found) {
      try {
        const { pending } = await plan(c);
        found = { pending };
      } catch (err) {
        // plan() refuses a changed or missing history: a real problem, not an outage.
        found = /migration|history/i.test(err.message) ? { historyProblem: err.message } : { error: `read: ${err.code ?? err.name ?? "error"}` };
      } finally {
        await c.end().catch(() => {});
      }
    }
  }
  // Can't even connect (asleep for good, over its quota): the build runs with the database switched off
  // (lib/db-switch.ts guardUnreachableDatabase) instead of failing on its first read. Otherwise the marker goes.
  if (found.error?.startsWith("connect")) {
    writeFileSync(UNREACHABLE_MARKER, `${found.error}\n`);
    console.log("[migration-guard] the database can't be reached: this build runs with it switched off (built-in values; the site reads real data again once it is back).");
  } else if (existsSync(UNREACHABLE_MARKER)) {
    rmSync(UNREACHABLE_MARKER);
  }
  const verdict = guardVerdict({ env, ...found });
  if (verdict.message) (verdict.exit ? console.error : console.log)(verdict.message);
  return verdict.exit;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = await main();
}
