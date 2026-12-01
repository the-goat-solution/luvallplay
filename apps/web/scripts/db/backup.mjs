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

/** Date of a backup from its name, or null for anything that isn't one. */
export function backupDate(pathname) {
  const m = /^db-backups\/(\d{4}-\d{2}-\d{2})\.dump\.age$/.exec(pathname ?? "");
  return m ? Date.parse(`${m[1]}T00:00:00Z`) : null;
}

/** Backups older than the retention period. Only files named like backups are ever returned. */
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

async function defaultDump(url) {
  // Custom format is already compressed; --no-owner so a restore needs no matching roles.
  return collect(spawn("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", `--dbname=${url}`], { stdio: ["ignore", "pipe", "pipe"] }), null);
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
  if (!/^age1[a-z0-9]+$/.test(recipient)) return out("BACKUP_AGE_RECIPIENT must be a public age key (age1...)."), 2;

  const name = backupName(new Date(now));
  out(`## Database backup (${apply ? "apply" : "dry run"})`);
  out(`Would write ${name}, encrypted to ${recipient.slice(0, 10)}..., keeping ${RETENTION_DAYS} days.`);
  if (!apply) {
    out("Dry run: nothing dumped, uploaded or deleted. Re-run with --apply.");
    return 0;
  }

  const blob = deps.blob ?? (await defaultBlob());
  try {
    const plain = await (deps.dump ?? defaultDump)(env.BACKUP_DATABASE_URL);
    const sealed = await (deps.encrypt ?? defaultEncrypt)(plain, recipient);
    await blob.put(name, sealed, { access: "private" });
    out(`uploaded ${name} (${sealed.length} bytes)`);
  } catch (err) {
    out(`FAILED: ${String(err.message).replaceAll(env.BACKUP_DATABASE_URL, "<database url>")}`);
    return 1;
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
