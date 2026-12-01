// Nightly encrypted backup (W11 task 11.4).
//
//   node scripts/db/backup.mjs            dry run: say what would happen
//   node scripts/db/backup.mjs --apply    pg_dump | age -r <public key> -> private Vercel Blob
//
// The dump is encrypted to the owner's PUBLIC key (BACKUP_AGE_RECIPIENT, an
// "age1..." string) before it leaves this process: no plain dump is ever
// uploaded or written to disk. The private key stays with the owner, offline;
// this script cannot decrypt anything and refuses to run if a private key is
// anywhere in its environment. Backups older than 30 days are deleted after a
// successful upload, and never when the upload failed.
//
// The role must be BYPASSRLS and read-only (runbook 13.5): row-level security
// is FORCED on the club tables, and pg_dump runs with row_security=off, so any
// other role would fail on the first club table. Never pass pg_dump the flag that turns row security on:
// it would silently dump only the rows the role can see. The check runs before
// the dump and the script refuses a role that is not both.
//
// Beside each dump goes an encrypted counts file: the row count of every table,
// taken in the SAME snapshot the dump reads (pg_export_snapshot + pg_dump
// --snapshot). The restore drill compares the restored database with it, so it
// proves the backup holds the data, not just that it loads. The snapshot needs
// a DIRECT connection string (not the pooler).
//
// Env: BACKUP_DATABASE_URL (a read-only role), BACKUP_AGE_RECIPIENT,
// BLOB_READ_WRITE_TOKEN (read by the Vercel Blob SDK).

import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";

export const PREFIX = "db-backups/";
export const RETENTION_DAYS = 30;
const DAY = 86_400_000;
// Built in two pieces so this file never contains the literal prefix of a private key.
const PRIVATE_KEY_PREFIX = "AGE-SEC" + "RET-KEY-";

export const backupName = (date) => `${PREFIX}${date.toISOString().slice(0, 10)}.dump.age`;
export const countsName = (date) => `${PREFIX}${date.toISOString().slice(0, 10)}.counts.json.age`;

/** Date of a backup from its name, or null for anything that isn't one. */
export function backupDate(pathname) {
  const m = /^db-backups\/(\d{4}-\d{2}-\d{2})\.(?:dump|counts\.json)\.age$/.exec(pathname ?? "");
  return m ? Date.parse(`${m[1]}T00:00:00Z`) : null;
}

/** Backups (dumps and their counts files) older than the retention period. Only files named like backups are ever returned. */
export function selectExpired(blobs, now = Date.now()) {
  const cutoff = now - RETENTION_DAYS * DAY;
  return blobs.filter((b) => {
    const t = backupDate(b.pathname);
    // A backup of day D is kept through day D + 30; the day-31 file goes.
    return t !== null && t + DAY <= cutoff;
  });
}

function collect(child, input) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let err = "";
    child.stdout.on("data", (d) => chunks.push(d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`${child.spawnfile} exited ${code}: ${err.trim().slice(0, 200)}`))));
    if (input) child.stdin.end(input);
  });
}

async function defaultDump(url, snapshot) {
  // Custom format is already compressed; --no-owner so a restore needs no matching roles.
  // Deliberately without the flag that turns row security on (see the top of this file).
  const args = ["--format=custom", "--no-owner", "--no-privileges", `--dbname=${url}`];
  if (snapshot) args.push(`--snapshot=${snapshot}`);
  return collect(spawn("pg_dump", args, { stdio: ["ignore", "pipe", "pipe"] }), null);
}

const COUNTS_SQL = `SELECT format('%I.%I', n.nspname, c.relname) AS name,
       (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]::text::bigint AS n
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE c.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg\\_%'
 ORDER BY 1;`;

/**
 * Opens one repeatable-read, read-only transaction, reads what the role may do,
 * counts every table and exports the snapshot for pg_dump. Hold it open until
 * the dump is done, then close().
 */
async function defaultInspect(url) {
  const { createRequire } = await import("node:module");
  const { fileURLToPath } = await import("node:url");
  const require = createRequire(fileURLToPath(new URL("../../package.json", import.meta.url)));
  const pg = require("pg");
  const c = new pg.Client({ connectionString: url, application_name: "db-backup" });
  await c.connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const role = (await c.query("SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user")).rows[0];
    const ro = (await c.query("SELECT current_setting('default_transaction_read_only') AS v")).rows[0];
    const snapshot = (await c.query("SELECT pg_export_snapshot() AS s")).rows[0].s;
    const counts = {};
    for (const r of (await c.query(COUNTS_SQL)).rows) counts[r.name] = Number(r.n);
    return {
      bypassRls: Boolean(role?.rolbypassrls),
      readOnly: ro?.v === "on",
      snapshot,
      counts,
      close: async () => {
        await c.query("ROLLBACK").catch(() => {});
        await c.end();
      },
    };
  } catch (err) {
    await c.end().catch(() => {});
    throw err;
  }
}

async function defaultEncrypt(data, recipient) {
  return collect(spawn("age", ["-r", recipient], { stdio: ["pipe", "pipe", "pipe"] }), data);
}

async function defaultBlob() {
  const { put, list, del } = await import("@vercel/blob");
  return {
    put: (name, body, opts) => put(name, body, { access: opts.access, addRandomSuffix: false, allowOverwrite: true, contentType: "application/octet-stream" }),
    list: (opts) => list(opts),
    del: (urls) => del(urls),
  };
}

/**
 * A plain message when `url` is Neon's pooled address (host has "-pooler"),
 * else null. The pooler can't keep a dump's snapshot between connections, so
 * a backup through it is not a consistent one. Never says the url.
 */
export function pooledUrlProblem(url) {
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    return null; // not a url we can read: the connection attempt says so
  }
  return host.includes("-pooler") ? "The database address is the pooled one (its host has \"-pooler\"). Use the direct connection string instead." : null;
}

/** Returns the exit code: 0 done, 1 failed, 2 not set up. */
export async function run(argv, env, deps = {}) {
  const out = deps.out ?? console.log;
  const now = deps.now ?? Date.now();
  const apply = argv.includes("--apply");

  const recipient = (env.BACKUP_AGE_RECIPIENT ?? "").trim();
  if (Object.values(env).some((v) => typeof v === "string" && v.includes(PRIVATE_KEY_PREFIX))) {
    out("A private age key is present in the environment. It must never be here. Stopping.");
    return 2;
  }
  if (!env.BACKUP_DATABASE_URL) return out("BACKUP_DATABASE_URL is not set."), 2;
  const pooled = pooledUrlProblem(env.BACKUP_DATABASE_URL);
  if (pooled) return out(`BACKUP_DATABASE_URL: ${pooled}`), 2;
  if (!/^age1[a-z0-9]+$/.test(recipient)) return out("BACKUP_AGE_RECIPIENT must be a public age key (age1...)."), 2;

  const name = backupName(new Date(now));
  out(`## Database backup (${apply ? "apply" : "dry run"})`);
  out(`Would write ${name}, encrypted to ${recipient.slice(0, 10)}..., keeping ${RETENTION_DAYS} days.`);
  if (!apply) {
    out("Dry run: nothing dumped, uploaded or deleted. Re-run with --apply.");
    return 0;
  }

  const blob = deps.blob ?? (await defaultBlob());
  let inspected;
  try {
    inspected = await (deps.inspect ?? defaultInspect)(env.BACKUP_DATABASE_URL);
  } catch (err) {
    out(`FAILED to connect: ${String(err.message).replaceAll(env.BACKUP_DATABASE_URL, "<database url>")}`);
    return 1;
  }
  try {
    if (!inspected.bypassRls) return out("The backup role must have BYPASSRLS: row-level security is forced on the club tables and pg_dump would fail on the first one. See runbook 13.5."), 2;
    if (!inspected.readOnly) return out("The backup role must be read-only (ALTER ROLE ... SET default_transaction_read_only = on). See runbook 13.5."), 2;
    const plain = await (deps.dump ?? defaultDump)(env.BACKUP_DATABASE_URL, inspected.snapshot);
    const encrypt = deps.encrypt ?? defaultEncrypt;
    const sealed = await encrypt(plain, recipient);
    const sealedCounts = await encrypt(Buffer.from(JSON.stringify(inspected.counts)), recipient);
    await blob.put(name, sealed, { access: "private" });
    await blob.put(countsName(new Date(now)), sealedCounts, { access: "private" });
    out(`uploaded ${name} (${sealed.length} bytes) and its counts for ${Object.keys(inspected.counts).length} tables`);
  } catch (err) {
    out(`FAILED: ${String(err.message).replaceAll(env.BACKUP_DATABASE_URL, "<database url>")}`);
    return 1;
  } finally {
    await inspected.close?.();
  }
  try {
    const { blobs } = await blob.list({ prefix: PREFIX });
    const old = selectExpired(blobs, now);
    if (old.length) await blob.del(old.map((b) => b.url));
    out(`pruned ${old.length} backup(s) older than ${RETENTION_DAYS} days`);
  } catch (err) {
    out(`Backup is stored, but pruning failed: ${err.message}`);
    return 1;
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await run(process.argv.slice(2), process.env).catch((err) => {
    console.error(err.message);
    return 1;
  });
}
