// Monthly restore drill (W11 task 11.5): proves the newest backup restores.
//
//   node scripts/db/restore-drill.mjs                          dry run: say what would happen
//   node scripts/db/restore-drill.mjs --apply --identity FILE  run it
//
// Newest backup -> decrypted with the owner's private key FILE -> restored into
// a temporary Neon branch (restore-drill-<date>) -> scripts/tenants/verify.mjs
// and the data guard run against it -> branch deleted, whatever happened ->
// a record in docs/rehearsals/.
//
// The private key is never in CI or in the environment: the owner runs this
// by hand once a month, from their own machine, passing the key file path
// with --identity. (The nightly job can encrypt but cannot decrypt.)
//
// Env: NEON_API_KEY, NEON_PROJECT_ID, BLOB_READ_WRITE_TOKEN; optional
// NEON_DATABASE_NAME (default neondb), NEON_ROLE_NAME (default neondb_owner),
// TENANT_SLUG (for verify.mjs).

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PREFIX, backupDate } from "./backup.mjs";

const API = "https://console.neon.tech/api/v2";
const WEB = fileURLToPath(new URL("../..", import.meta.url));
const ROOT = path.resolve(WEB, "../..");

export const drillBranchName = (date) => `restore-drill-${date.toISOString().slice(0, 10)}`;

export function newestBackup(blobs) {
  let best = null;
  for (const b of blobs) {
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
    async download(blob) {
      const { get } = await import("@vercel/blob");
      const res = await get(blob.url, { access: "private" });
      if (!res || res.statusCode !== 200) throw new Error("Backup file could not be downloaded.");
      const bytes = Buffer.from(await new Response(res.stream).arrayBuffer());
      ctx.dir = fs.mkdtempSync(path.join(os.tmpdir(), "restore-drill-"));
      ctx.file = path.join(ctx.dir, "backup.dump.age");
      fs.writeFileSync(ctx.file, bytes, { mode: 0o600 });
    },
    async restore(branch, identity) {
      const plain = path.join(ctx.dir, "backup.dump");
      await exec("age", ["-d", "-i", identity, "-o", plain, ctx.file]);
      await exec("pg_restore", ["--no-owner", "--no-privileges", "--exit-on-error", `--dbname=${branch.url}`, plain]);
    },
    async verify(branch) {
      const e = { ...process.env, POSTGRES_URL: branch.url, DATA_GUARD_URL: branch.url, DB_DRIVER: "" };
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

  const ctx = {};
  const steps = deps.steps ?? defaultSteps(env, ctx);
  let branch = null;
  const result = { date: now.toISOString().slice(0, 10), backup: backup.pathname, branch: name, passed: false, notes: [], error: "" };
  try {
    branch = await steps.createBranch(name);
    await steps.download(backup);
    await steps.restore(branch, identity);
    const v = await steps.verify(branch);
    result.notes = v.notes ?? [];
    result.passed = v.ok !== false;
  } catch (err) {
    result.error = String(err.message).slice(0, 300);
  } finally {
    if (branch) {
      try {
        await steps.deleteBranch(branch);
      } catch (err) {
        result.passed = false;
        result.error += ` Branch ${name} was NOT deleted (${err.message}): delete it by hand.`;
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
