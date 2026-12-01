// Neon Free plan upkeep (W11 tasks 11.1 and 11.2).
//
//   node scripts/neon/branches.mjs            dry run: list what would go
//   node scripts/neon/branches.mjs --apply    delete it
//   node scripts/neon/branches.mjs --usage    report storage; exit 1 at 80% of the Free quota
//
// Deletes only branches named rehearsal-*, restore-*, copy-* or ci-* that are
// older than 7 days. Never `main`, the primary/default branch, `tw-test` or any
// name containing "keep" (isProtected runs first, and again before each call).
//
// Env: NEON_API_KEY, NEON_PROJECT_ID; for the table list in --usage, optionally
// USAGE_DATABASE_URL (a read-only connection string). No key is stored here.

import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const API = "https://console.neon.tech/api/v2";
const DAY = 86_400_000;
export const MAX_AGE_DAYS = 7;
export const HOUSEKEEPING_PATTERN = /^(rehearsal|restore|copy|ci)-/;
export const FREE_QUOTA_BYTES = 512 * 1024 * 1024; // Neon Free: 0.5 GB per project
export const USAGE_FAIL_PERCENT = 80;

/** Branches the clean-up must never touch. */
export function isProtected(branch) {
  const name = String(branch?.name ?? "").toLowerCase();
  return Boolean(branch?.primary) || Boolean(branch?.default) || name === "main" || name === "tw-test" || name.includes("keep");
}

/** The branches to delete: housekeeping names, not protected, older than 7 days. */
export function selectStale(branches, now = Date.now()) {
  return branches.filter((b) => {
    if (isProtected(b)) return false;
    if (!HOUSEKEEPING_PATTERN.test(String(b.name ?? ""))) return false;
    const created = Date.parse(b.created_at ?? "");
    if (!Number.isFinite(created)) return false;
    return now - created > MAX_AGE_DAYS * DAY;
  });
}

export function usageVerdict(bytes, quota = FREE_QUOTA_BYTES) {
  const percent = Math.round((bytes / quota) * 1000) / 10;
  return { bytes, quota, percent, fail: bytes >= (quota * USAGE_FAIL_PERCENT) / 100 };
}

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MiB`;

async function api(fetchImpl, key, method, path) {
  const res = await fetchImpl(`${API}${path}`, { method, headers: { Authorization: `Bearer ${key}`, Accept: "application/json" } });
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}`);
  return res.json();
}

async function defaultTableSizes(env) {
  const url = env.USAGE_DATABASE_URL;
  if (!url) return null;
  const require = createRequire(fileURLToPath(new URL("../../apps/web/package.json", import.meta.url)));
  const pg = require("pg");
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    const { rows } = await c.query(
      `SELECT format('%I.%I', n.nspname, c.relname) AS name, pg_total_relation_size(c.oid)::bigint AS bytes
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind = 'r' AND n.nspname NOT IN ('pg_catalog', 'information_schema')
        ORDER BY 2 DESC LIMIT 10;`,
    );
    return rows.map((r) => ({ name: r.name, bytes: Number(r.bytes) }));
  } finally {
    await c.end();
  }
}

/** Returns the exit code: 0 ok, 1 a failure the owner should hear about, 2 misconfigured. */
export async function run(argv, env, { fetchImpl = fetch, now = Date.now(), out = console.log, tableSizes } = {}) {
  const apply = argv.includes("--apply");
  const usage = argv.includes("--usage");
  const key = env.NEON_API_KEY;
  const project = env.NEON_PROJECT_ID;
  if (!key || !project) {
    out("NEON_API_KEY and NEON_PROJECT_ID are required.");
    return 2;
  }
  const pid = encodeURIComponent(project);

  if (usage) {
    const { project: p } = await api(fetchImpl, key, "GET", `/projects/${pid}`);
    const v = usageVerdict(Number(p?.synthetic_storage_size ?? 0));
    out(`## Neon storage`);
    out(`${mb(v.bytes)} of ${mb(v.quota)} (${v.percent}%). Fails at ${USAGE_FAIL_PERCENT}%.`);
    const tables = await (tableSizes ?? (() => defaultTableSizes(env)))();
    if (tables) {
      out(`\nBiggest tables:`);
      for (const t of [...tables].sort((a, b) => b.bytes - a.bytes).slice(0, 10)) out(`- ${t.name}: ${mb(t.bytes)}`);
    } else {
      out(`\n(Table sizes skipped: no USAGE_DATABASE_URL.)`);
    }
    if (v.fail) out(`\nFAIL: storage is at or over ${USAGE_FAIL_PERCENT}% of the Free quota.`);
    return v.fail ? 1 : 0;
  }

  const { branches } = await api(fetchImpl, key, "GET", `/projects/${pid}/branches`);
  const stale = selectStale(branches ?? [], now);
  out(`## Neon branches (${apply ? "apply" : "dry run"})`);
  out(`${(branches ?? []).length} branches; ${stale.length} older than ${MAX_AGE_DAYS} days and matching rehearsal-*, restore-*, copy-*, ci-*.`);
  for (const b of stale) out(`- ${b.name} (${b.created_at})`);
  if (!apply) {
    out(stale.length ? `\nDry run: nothing deleted. Re-run with --apply.` : `\nDry run: nothing to delete.`);
    return 0;
  }
  let failed = 0;
  for (const b of stale) {
    if (isProtected(b)) continue; // belt and braces
    try {
      await api(fetchImpl, key, "DELETE", `/projects/${pid}/branches/${encodeURIComponent(b.id)}`);
      out(`deleted ${b.name}`);
    } catch (err) {
      failed++;
      out(`FAILED ${b.name}: ${err.message}`);
    }
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await run(process.argv.slice(2), process.env).catch((err) => {
    console.error(err.message);
    return 1;
  });
}
