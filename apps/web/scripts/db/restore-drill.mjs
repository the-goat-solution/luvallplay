// Monthly restore drill (W11 task 11.5): proves the newest backup restores.
//
//   node scripts/db/restore-drill.mjs                          dry run: say what would happen
//   node scripts/db/restore-drill.mjs --apply --identity FILE  run it
//
// Newest backup -> decrypted with the owner's private key FILE -> restored into
// an EMPTY database, restore_drill, created on a temporary Neon branch
// (restore-drill-<date>) -> the restored row counts must equal the counts file
// stored beside the backup (taken in the dump's own snapshot) -> then
// scripts/tenants/verify.mjs and the data guard run against it -> branch deleted,
// whatever happened -> a record in docs/rehearsals/.
//
// Why not restore into the branch's own database: a Neon branch is a copy of
// production, schema and data. Restoring over it fails on "already exists",
// and without that failure the checks would pass on production's copy while an
// empty or corrupt backup went unnoticed. The counts file is what only the
// backup can prove.
//
// The private key is never in CI or in the environment: the owner runs this
// by hand once a month, from their own machine, passing the key file path
// with --identity. (The nightly job can encrypt but cannot decrypt.)
//
// Env: NEON_API_KEY, NEON_PROJECT_ID, BLOB_READ_WRITE_TOKEN; optional
// NEON_DATABASE_NAME (default neondb), NEON_ROLE_NAME (default neondb_owner),
// TENANT_SLUG (for verify.mjs).

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PREFIX, backupDate, countsName, pooledUrlProblem } from "./backup.mjs";

const require = createRequire(import.meta.url);
const pg = require("pg");
const API = "https://console.neon.tech/api/v2";
// Same counting statement as backup.mjs, so the two sides agree on what a table is.
const COUNTS_SQL = `SELECT format('%I.%I', n.nspname, c.relname) AS name,
       (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]::text::bigint AS n
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE c.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg\\_%'
 ORDER BY 1;`;
const WEB = fileURLToPath(new URL("../..", import.meta.url));
const ROOT = path.resolve(WEB, "../..");

export const drillBranchName = (date) => `restore-drill-${date.toISOString().slice(0, 10)}`;

/** The URL of the drill's own, empty database on the same branch server. */
export function drillDatabaseUrl(branchUrl) {
  const u = new URL(branchUrl);
  u.pathname = "/restore_drill";
  return u.toString();
}

/** Restored counts against the backup's: every table, exactly. An empty or all-zero expectation proves nothing and fails. */
export function compareCounts(expected, actual) {
  const problems = [];
  const names = Object.keys(expected ?? {});
  if (names.length === 0) problems.push("the backup's counts file lists no tables");
  else if (names.every((n) => Number(expected[n]) === 0)) problems.push("the backup's counts file shows no rows at all");
  for (const n of names) {
    if (!(n in (actual ?? {}))) problems.push(`${n}: missing from the restored database (backup had ${expected[n]} rows)`);
    else if (Number(actual[n]) !== Number(expected[n])) problems.push(`${n}: restored ${actual[n]} rows, backup had ${expected[n]}`);
  }
  return { ok: problems.length === 0, problems };
}

export function newestBackup(blobs) {
  let best = null;
  for (const b of blobs) {
    if (!/\.dump\.age$/.test(b.pathname ?? "")) continue;
    const t = backupDate(b.pathname);
    if (t !== null && (!best || t > best.t)) best = { t, b };
  }
  return best ? best.b : null;
}

function exec(cmd, args, { env = process.env, input, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, cwd, stdio: [input ? "pipe" : "ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} exited ${code}: ${err.trim().slice(0, 300)}`))));
    if (input) child.stdin.end(input);
  });
}

async function neon(key, method, p, body) {
  const res = await fetch(`${API}${p}`, { method, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error(`${method} ${p} -> ${res.status}`);
  return res.json();
}

function defaultSteps(env, ctx) {
  const pid = encodeURIComponent(env.NEON_PROJECT_ID ?? "");
  return {
    async createBranch(name) {
      const r = await neon(env.NEON_API_KEY, "POST", `/projects/${pid}/branches`, { branch: { name }, endpoints: [{ type: "read_write" }] });
      const q = new URLSearchParams({ branch_id: r.branch.id, database_name: env.NEON_DATABASE_NAME ?? "neondb", role_name: env.NEON_ROLE_NAME ?? "neondb_owner" });
      const c = await neon(env.NEON_API_KEY, "GET", `/projects/${pid}/connection_uri?${q}`);
      return { id: r.branch.id, url: c.uri };
    },
    async download(blob, all) {
      const { get } = await import("@vercel/blob");
      const fetchBytes = async (b) => {
        const res = await get(b.url, { access: "private" });
        if (!res || res.statusCode !== 200) throw new Error(`${b.pathname} could not be downloaded.`);
        return Buffer.from(await new Response(res.stream).arrayBuffer());
      };
      const countsBlob = all.find((b) => b.pathname === countsName(new Date(backupDate(blob.pathname))));
      if (!countsBlob) throw new Error("No counts file beside the backup: it cannot be checked.");
      ctx.dir = fs.mkdtempSync(path.join(os.tmpdir(), "restore-drill-"));
      ctx.file = path.join(ctx.dir, "backup.dump.age");
      fs.writeFileSync(ctx.file, await fetchBytes(blob), { mode: 0o600 });
      const countsFile = path.join(ctx.dir, "counts.json.age");
      fs.writeFileSync(countsFile, await fetchBytes(countsBlob), { mode: 0o600 });
      const expected = JSON.parse(await exec("age", ["-d", "-i", ctx.identity, countsFile]));
      return { expected };
    },
    async restore(branch) {
      // An EMPTY database of its own: the branch's default database is a copy of production.
      const admin = new pg.Client({ connectionString: branch.url });
      await admin.connect();
      try {
        await admin.query("CREATE DATABASE restore_drill");
      } finally {
        await admin.end();
      }
      const target = drillDatabaseUrl(branch.url);
      const plain = path.join(ctx.dir, "backup.dump");
      await exec("age", ["-d", "-i", ctx.identity, "-o", plain, ctx.file]);
      await exec("pg_restore", ["--no-owner", "--no-privileges", "--exit-on-error", `--dbname=${target}`, plain]);
      return { url: target };
    },
    async restoredCounts(restored) {
      const c = new pg.Client({ connectionString: restored.url });
      await c.connect();
      try {
        const counts = {};
        for (const r of (await c.query(COUNTS_SQL)).rows) counts[r.name] = Number(r.n);
        return counts;
      } finally {
        await c.end();
      }
    },
    async verify(restored) {
      const e = { ...process.env, POSTGRES_URL: restored.url, DATA_GUARD_URL: restored.url, DB_DRIVER: "" };
      delete e.APP_DATABASE_URL;
      const notes = [];
      notes.push((await exec("node", ["--import", "./tests/register.mjs", "scripts/tenants/verify.mjs", "--other-clubs-ok"], { env: e, cwd: WEB })).trim());
      const snap = path.join(ctx.dir, "guard.json");
      await exec("node", ["scripts/data-guard/cli.ts", "snapshot", "--out", snap, "--label", "restore drill"], { env: e, cwd: WEB });
      notes.push((await exec("node", ["scripts/data-guard/cli.ts", "check", snap], { env: e, cwd: WEB })).trim());
      return { ok: true, notes };
    },
    async deleteBranch(branch) {
      await neon(env.NEON_API_KEY, "DELETE", `/projects/${pid}/branches/${encodeURIComponent(branch.id)}`);
    },
    // The decrypted dump and counts. Its own step: it runs whether or not the branch could be deleted.
    async cleanup() {
      if (ctx.dir) fs.rmSync(ctx.dir, { recursive: true, force: true });
    },
    async writeRecord(r) {
      const month = r.date.slice(0, 7);
      const file = path.join(ROOT, "docs/rehearsals", `${month}-restore-drill.md`);
      fs.writeFileSync(
        file,
        [
          `# Restore drill, ${r.date}`,
          "",
          `Result: **${r.passed ? "passed" : "FAILED"}**`,
          `Backup: \`${r.backup}\``,
          `Temporary branch: \`${r.branch}\` (deleted)`,
          "",
          ...(r.notes.length ? ["```", ...r.notes, "```", ""] : []),
          ...(r.error ? [`Error: ${r.error}`, ""] : []),
        ].join("\n"),
      );
      return file;
    },
  };
}

async function defaultBlob() {
  const { list } = await import("@vercel/blob");
  return { list: (o) => list(o) };
}

/** 0 passed, 1 failed, 2 not set up. */
export async function run(argv, env, deps = {}) {
  const out = deps.out ?? console.log;
  const now = new Date(deps.now ?? Date.now());
  const apply = argv.includes("--apply");
  const i = argv.indexOf("--identity");
  const identity = i >= 0 ? argv[i + 1] : null;
  if (!env.NEON_API_KEY || !env.NEON_PROJECT_ID) return out("NEON_API_KEY and NEON_PROJECT_ID are required."), 2;

  const blob = deps.blob ?? (await defaultBlob());
  const { blobs } = await blob.list({ prefix: PREFIX });
  const backup = newestBackup(blobs);
  const name = drillBranchName(now);
  out(`## Restore drill (${apply ? "apply" : "dry run"})`);
  if (!backup) return out("No backup found to restore."), 1;
  out(`Newest backup: ${backup.pathname}. Temporary branch: ${name}.`);
  if (!apply) {
    out("Dry run: nothing created. Re-run with --apply --identity <your private key file>.");
    return 0;
  }
  if (!identity) return out("--identity <file> is required: the owner's private age key file (never an environment variable)."), 2;

  const ctx = { identity };
  const steps = deps.steps ?? defaultSteps(env, ctx);
  let branch = null;
  const result = { date: now.toISOString().slice(0, 10), backup: backup.pathname, branch: name, passed: false, notes: [], error: "" };
  try {
    branch = await steps.createBranch(name);
    const pooled = pooledUrlProblem(branch.url);
    if (pooled) throw new Error(`The temporary branch's address: ${pooled}`);
    const { expected } = await steps.download(backup, blobs);
    const restored = await steps.restore(branch, identity);
    const cmp = compareCounts(expected, await steps.restoredCounts(restored));
    result.notes = [`row counts: ${cmp.ok ? `all ${Object.keys(expected).length} tables match the backup` : "MISMATCH"}`, ...cmp.problems];
    if (!cmp.ok) throw new Error(`restored data does not match the backup: ${cmp.problems.slice(0, 3).join("; ")}`);
    const v = await steps.verify(restored);
    result.notes.push(...(v.notes ?? []));
    result.passed = v.ok !== false;
  } catch (err) {
    result.error = String(err.message).slice(0, 300);
  } finally {
    try {
      if (branch) {
        try {
          await steps.deleteBranch(branch);
        } catch (err) {
          result.passed = false;
          result.error += ` Branch ${name} was NOT deleted (${err.message}): delete it by hand.`;
        }
      }
    } finally {
      // The decrypted dump never stays behind, whatever happened to the branch.
      try {
        await steps.cleanup?.();
      } catch (err) {
        result.passed = false;
        result.error += ` The temporary files were NOT removed (${err.message}): remove the restore-drill-* folder in the temp directory by hand.`;
      }
    }
    await steps.writeRecord(result);
  }
  out(result.passed ? "Restore drill passed." : `Restore drill FAILED: ${result.error}`);
  return result.passed ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await run(process.argv.slice(2), process.env).catch((err) => {
    console.error(err.message);
    return 1;
  });
}
