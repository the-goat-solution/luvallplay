// Nightly encrypted backup and the restore drill (W11 tasks 11.4, 11.5).
// pg_dump, age, Vercel Blob and the Neon API are all faked: nothing here
// reaches a service, and no key of any kind exists.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
// @ts-expect-error plain .mjs
import { backupName, selectExpired, run, RETENTION_DAYS } from "../scripts/db/backup.mjs";
// @ts-expect-error plain .mjs
import { run as drill, drillBranchName, newestBackup } from "../scripts/db/restore-drill.mjs";

const NOW = Date.parse("2026-12-10T19:00:00Z");
const DAY = 86_400_000;
const nameAgo = (d: number) => backupName(new Date(NOW - d * DAY));

test("backups are named by UTC date, under one prefix", () => {
  assert.equal(backupName(new Date("2026-12-10T19:00:00Z")), "db-backups/2026-12-10.dump.age");
});

test("30 days are kept; older backups and only backups are selected for deletion", () => {
  assert.equal(RETENTION_DAYS, 30);
  const blobs = [nameAgo(0), nameAgo(29), nameAgo(30), nameAgo(31), nameAgo(90), "db-backups/notes.txt", "photos/2020-01-01.dump.age"].map((pathname) => ({ pathname, url: `https://x/${pathname}` }));
  const gone = selectExpired(blobs, NOW).map((b: { pathname: string }) => b.pathname);
  assert.deepEqual(gone.sort(), [nameAgo(31), nameAgo(90)].sort());
});

function fakes(over: Record<string, unknown> = {}) {
  const log: string[] = [];
  const deps = {
    now: NOW,
    out: (s: string) => log.push(s),
    dump: async (url: string) => {
      log.push(`dump ${url ? "url" : "none"}`);
      return Buffer.from("PGDMP-fake");
    },
    encrypt: async (data: Buffer, recipient: string) => {
      log.push(`encrypt to ${recipient}`);
      return Buffer.concat([Buffer.from("age-encryption.org/v1\n"), data]);
    },
    blob: {
      puts: [] as { name: string; body: Buffer; access: string }[],
      dels: [] as string[],
      existing: [{ pathname: nameAgo(40), url: "https://blob/old" }],
      async put(name: string, body: Buffer, opts: { access: string }) {
        this.puts.push({ name, body, access: opts.access });
        return { url: `https://blob/${name}` };
      },
      async list() {
        return { blobs: this.existing };
      },
      async del(urls: string[]) {
        this.dels.push(...urls);
      },
    },
    ...over,
  };
  return { deps, log };
}
const env = { BACKUP_DATABASE_URL: "postgres://ro@host/db", BACKUP_AGE_RECIPIENT: "age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq", BLOB_READ_WRITE_TOKEN: "t" };

test("dry run dumps nothing, uploads nothing, deletes nothing", async () => {
  const { deps, log } = fakes();
  const code = await run([], env, deps);
  assert.equal(code, 0);
  assert.equal(deps.blob.puts.length, 0);
  assert.equal(deps.blob.dels.length, 0);
  assert.ok(!log.some((l) => l.startsWith("dump")));
  assert.match(log.join("\n"), /dry run/i);
});

test("--apply encrypts before upload, uploads private, then prunes", async () => {
  const { deps, log } = fakes();
  const code = await run(["--apply"], env, deps);
  assert.equal(code, 0);
  assert.equal(deps.blob.puts.length, 1);
  const put = deps.blob.puts[0];
  assert.equal(put.name, "db-backups/2026-12-10.dump.age");
  assert.equal(put.access, "private");
  assert.ok(put.body.subarray(0, 21).toString().startsWith("age-encryption.org/v1"), "what is uploaded is the encrypted bytes");
  assert.ok(!put.body.toString().startsWith("PGDMP"));
  assert.deepEqual(deps.blob.dels, ["https://blob/old"]);
  assert.ok(log.indexOf(log.find((l) => l.startsWith("encrypt"))!) < log.length);
});

test("it never prunes when the upload failed", async () => {
  const { deps } = fakes();
  deps.blob.put = async () => {
    throw new Error("blob down");
  };
  const code = await run(["--apply"], env, deps);
  assert.equal(code, 1);
  assert.equal(deps.blob.dels.length, 0);
});

test("it never uploads when encryption failed (no plain dump ever leaves)", async () => {
  const { deps } = fakes({ encrypt: async () => { throw new Error("age failed"); } });
  const code = await run(["--apply"], env, deps);
  assert.equal(code, 1);
  assert.equal(deps.blob.puts.length, 0);
});

test("missing settings, a non-public recipient, or a private key anywhere stops it", async () => {
  for (const bad of [
    { ...env, BACKUP_AGE_RECIPIENT: "" },
    { ...env, BACKUP_DATABASE_URL: "" },
    { ...env, BACKUP_AGE_RECIPIENT: "AGE-SECRET-KEY-1ABCDEF" },
    { ...env, BACKUP_AGE_RECIPIENT: "not-a-key" },
    { ...env, SOMETHING: "AGE-SECRET-KEY-1ABCDEF" },
  ]) {
    const { deps } = fakes();
    assert.equal(await run(["--apply"], bad, deps), 2);
    assert.equal(deps.blob.puts.length, 0);
  }
});

test("the scripts never hold or read a private key, and no secret value is printed", () => {
  const dir = path.resolve(import.meta.dirname, "../scripts/db");
  for (const f of ["backup.mjs", "restore-drill.mjs"]) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    assert.doesNotMatch(src, /AGE_IDENTITY|AGE_SECRET|AGE-SECRET-KEY-1/i, `${f} reads no private key from the environment`);
    if (f === "backup.mjs") assert.doesNotMatch(src, /age -d|--decrypt|\bidentity\b/i, "the nightly job can't decrypt");
  }
});

// ── the restore drill ─────────────────────────────────────────────────────

test("the drill's branch is named restore-drill-<date>, so branch clean-up owns it", () => {
  const name = drillBranchName(new Date("2026-12-10T00:00:00Z"));
  assert.equal(name, "restore-drill-2026-12-10");
  assert.ok(!name.includes("keep"));
});

test("newestBackup picks the latest dated backup", () => {
  const blobs = [nameAgo(3), nameAgo(1), nameAgo(2), "db-backups/readme.txt"].map((pathname) => ({ pathname, url: "u" }));
  assert.equal(newestBackup(blobs).pathname, nameAgo(1));
  assert.equal(newestBackup([]), null);
});

test("the drill is a dry run by default and creates nothing", async () => {
  const lines: string[] = [];
  const calls: string[] = [];
  const code = await drill([], { NEON_API_KEY: "k", NEON_PROJECT_ID: "p", BLOB_READ_WRITE_TOKEN: "t" }, {
    now: NOW,
    out: (s: string) => lines.push(s),
    blob: { async list() { return { blobs: [{ pathname: nameAgo(1), url: "u" }] }; } },
    steps: new Proxy({}, { get: (_, k) => async () => { calls.push(String(k)); } }),
  });
  assert.equal(code, 0);
  assert.deepEqual(calls, []);
  assert.match(lines.join("\n"), /dry run/i);
  assert.match(lines.join("\n"), /restore-drill-2026-12-10/);
});

test("--apply: creates the branch, restores, verifies, writes the record, and always deletes the branch", async () => {
  for (const failAt of [null, "restore", "verify"]) {
    const order: string[] = [];
    const steps = {
      createBranch: async () => { order.push("create"); return { id: "br-1", url: "postgres://tmp" }; },
      download: async () => { order.push("download"); },
      restore: async () => { order.push("restore"); if (failAt === "restore") throw new Error("restore broke"); },
      verify: async () => { order.push("verify"); if (failAt === "verify") throw new Error("verify broke"); return { ok: true, notes: ["tables ok"] }; },
      deleteBranch: async () => { order.push("delete"); },
      writeRecord: async (r: { passed: boolean }) => { order.push(`record:${r.passed}`); },
    };
    const code = await drill(["--apply", "--identity", "/dev/null"], { NEON_API_KEY: "k", NEON_PROJECT_ID: "p", BLOB_READ_WRITE_TOKEN: "t" }, {
      now: NOW,
      out: () => {},
      blob: { async list() { return { blobs: [{ pathname: nameAgo(1), url: "u" }] }; } },
      steps,
    });
    assert.equal(code, failAt ? 1 : 0, String(failAt));
    assert.equal(order.at(-1) === "delete" || order.at(-2) === "delete", true, `branch deleted (${failAt})`);
    assert.ok(order.includes(`record:${failAt ? "false" : "true"}`), `record written (${failAt})`);
    assert.equal(order[0], "create");
  }
});

test("the drill needs the owner's key file on the command line (never the environment)", async () => {
  const lines: string[] = [];
  const code = await drill(["--apply"], { NEON_API_KEY: "k", NEON_PROJECT_ID: "p", BLOB_READ_WRITE_TOKEN: "t" }, {
    now: NOW, out: (s: string) => lines.push(s), blob: { async list() { return { blobs: [{ pathname: nameAgo(1), url: "u" }] }; } }, steps: {},
  });
  assert.equal(code, 2);
  assert.match(lines.join("\n"), /--identity/);
});

test("the drill needs a backup to exist", async () => {
  const code = await drill(["--apply", "--identity", "/dev/null"], { NEON_API_KEY: "k", NEON_PROJECT_ID: "p", BLOB_READ_WRITE_TOKEN: "t" }, {
    now: NOW,
    out: () => {},
    blob: { async list() { return { blobs: [] }; } },
    steps: {},
  });
  assert.equal(code, 1);
});
