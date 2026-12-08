// Nightly encrypted backup and the restore drill (W11 tasks 11.4, 11.5).
// pg_dump, age, Vercel Blob and the Neon API are all faked: nothing here
// reaches a service, and no key of any kind exists.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
// @ts-expect-error plain .mjs
import { backupName, countsName, selectExpired, run, RETENTION_DAYS } from "../scripts/db/backup.mjs";
// @ts-expect-error plain .mjs
import { run as drill, drillBranchName, newestBackup, compareCounts, drillDatabaseUrl } from "../scripts/db/restore-drill.mjs";

const NOW = Date.parse("2026-12-10T19:00:00Z");
const DAY = 86_400_000;
const nameAgo = (d: number) => backupName(new Date(NOW - d * DAY));

test("backups are named by UTC date, under one prefix", () => {
  assert.equal(backupName(new Date("2026-12-10T19:00:00Z")), "db-backups/2026-12-10.dump.age");
});

test("30 days are kept; older backups and only backups are selected for deletion", () => {
  assert.equal(RETENTION_DAYS, 30);
  const blobs = [nameAgo(0), nameAgo(29), nameAgo(30), nameAgo(31), nameAgo(90), "db-backups/notes.txt", "photos/2020-01-01.dump.age"].map((pathname) => ({ pathname, url: `https://x/${pathname}` }));
  blobs.push({ pathname: countsName(new Date(NOW - 35 * DAY)), url: "c" });
  const gone = selectExpired(blobs, NOW).map((b: { pathname: string }) => b.pathname);
  assert.deepEqual(gone.sort(), [nameAgo(31), nameAgo(90), countsName(new Date(NOW - 35 * DAY))].sort());
});

function fakes(over: Record<string, unknown> = {}) {
  const log: string[] = [];
  const deps = {
    now: NOW,
    out: (s: string) => log.push(s),
    inspect: async () => ({ bypassRls: true, readOnly: true, snapshot: "00000003-1", counts: { "public.players": 17, "public.sessions": 4 }, close: async () => { log.push("inspect closed"); } }),
    dump: async (url: string, snapshot: string) => {
      log.push(`dump ${url ? "url" : "none"} ${snapshot}`);
      return Buffer.from("PGDMP-fake");
    },
    encrypt: async (data: Buffer, recipient: string) => {
      log.push(`encrypt to ${recipient}`);
      return Buffer.concat([Buffer.from("age-encryption.org/v1\n"), data]);
    },
    blob: {
      puts: [] as { name: string; body: Buffer; access: string }[],
      dels: [] as string[],
      existing: [{ pathname: nameAgo(40), url: "https://blob/old" }, { pathname: countsName(new Date(NOW - 40 * DAY)), url: "https://blob/old-counts" }],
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
  assert.equal(deps.blob.puts.length, 2);
  // The counts taken in the same snapshot as the dump are stored beside it, also encrypted.
  const sidecar = deps.blob.puts[1];
  assert.equal(sidecar.name, "db-backups/2026-12-10.counts.json.age");
  assert.equal(sidecar.access, "private");
  assert.ok(sidecar.body.toString().startsWith("age-encryption.org/v1"));
  assert.ok(sidecar.body.toString().includes("public.players"), "fake cipher keeps plaintext: it is the counts JSON");
  assert.ok(log.includes("dump url 00000003-1"), "pg_dump runs in the snapshot the counts were taken in");
  assert.ok(log.includes("inspect closed"));
  const put = deps.blob.puts[0];
  assert.equal(put.name, "db-backups/2026-12-10.dump.age");
  assert.equal(put.access, "private");
  assert.ok(put.body.subarray(0, 21).toString().startsWith("age-encryption.org/v1"), "what is uploaded is the encrypted bytes");
  assert.ok(!put.body.toString().startsWith("PGDMP"));
  assert.deepEqual(deps.blob.dels.sort(), ["https://blob/old", "https://blob/old-counts"]);
  assert.ok(log.indexOf(log.find((l) => l.startsWith("encrypt"))!) < log.length);
});

test("a role that bypasses no row-level security is refused before anything is dumped", async () => {
  const { deps, log } = fakes({ inspect: async () => ({ bypassRls: false, readOnly: true, snapshot: "s", counts: {}, close: async () => {} }) });
  assert.equal(await run(["--apply"], env, deps), 2);
  assert.match(log.join("\n"), /BYPASSRLS/);
  assert.ok(!log.some((l) => l.startsWith("dump")));
  assert.equal(deps.blob.puts.length, 0);
});

test("a role that can write is refused too", async () => {
  const { deps, log } = fakes({ inspect: async () => ({ bypassRls: true, readOnly: false, snapshot: "s", counts: {}, close: async () => {} }) });
  assert.equal(await run(["--apply"], env, deps), 2);
  assert.match(log.join("\n"), /read-only/);
  assert.ok(!log.some((l) => l.startsWith("dump")));
});

test("the backup never asks pg_dump for --enable-row-security (it would dump only visible rows)", () => {
  const src = fs.readFileSync(path.resolve(import.meta.dirname, "../scripts/db/backup.mjs"), "utf8");
  assert.doesNotMatch(src, /enable-row-security/);
  assert.match(src, /rolbypassrls/);
  assert.match(src, /default_transaction_read_only/);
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

const drillEnv = { NEON_API_KEY: "k", NEON_PROJECT_ID: "p", BLOB_READ_WRITE_TOKEN: "t" };
const blobs = [{ pathname: nameAgo(1), url: "u" }, { pathname: countsName(new Date(NOW - DAY)), url: "uc" }];
const COUNTS = { "public.players": 17, "public.sessions": 4 };

test("the drill restores into a database of its own, not the branch's copy of production", () => {
  assert.equal(drillDatabaseUrl("postgres://u:p@ep-x.neon.tech/neondb?sslmode=require"), "postgres://u:p@ep-x.neon.tech/restore_drill?sslmode=require");
});

test("compareCounts: exact match passes; a missing table, a different count or an empty expectation fails", () => {
  assert.equal(compareCounts(COUNTS, { ...COUNTS }).ok, true);
  assert.equal(compareCounts(COUNTS, { "public.players": 17 }).ok, false);
  assert.equal(compareCounts(COUNTS, { ...COUNTS, "public.sessions": 3 }).ok, false);
  assert.equal(compareCounts({}, {}).ok, false, "a backup with no counts proves nothing");
  assert.equal(compareCounts({ a: 0, b: 0 }, { a: 0, b: 0 }).ok, false, "all-empty proves nothing");
  assert.match(compareCounts(COUNTS, { "public.players": 17, "public.sessions": 3 }).problems.join(" "), /public\.sessions/);
});

test("the drill is a dry run by default and creates nothing", async () => {
  const lines: string[] = [];
  const calls: string[] = [];
  const code = await drill([], drillEnv, {
    now: NOW,
    out: (s: string) => lines.push(s),
    blob: { async list() { return { blobs }; } },
    steps: new Proxy({}, { get: (_, k) => async () => { calls.push(String(k)); } }),
  });
  assert.equal(code, 0);
  assert.deepEqual(calls, []);
  assert.match(lines.join("\n"), /dry run/i);
  assert.match(lines.join("\n"), /restore-drill-2026-12-10/);
});

function drillSteps(over: Record<string, unknown> = {}) {
  const order: string[] = [];
  const steps = {
    createBranch: async () => { order.push("create"); return { id: "br-1", url: "postgres://tmp/neondb" }; },
    download: async () => { order.push("download"); return { expected: COUNTS }; },
    restore: async (b: { url: string }) => { order.push("restore"); return { url: drillDatabaseUrl(b.url) }; },
    restoredCounts: async () => { order.push("counts"); return { ...COUNTS }; },
    verify: async (r: { url: string }) => { order.push(`verify:${r.url}`); return { ok: true, notes: ["tables ok"] }; },
    deleteBranch: async () => { order.push("delete"); },
    writeRecord: async (r: { passed: boolean }) => { order.push(`record:${r.passed}`); },
    ...over,
  };
  return { order, steps };
}
const drillWith = (steps: unknown, list = blobs) =>
  drill(["--apply", "--identity", "/dev/null"], drillEnv, { now: NOW, out: () => {}, blob: { async list() { return { blobs: list }; } }, steps });

test("--apply: restore, compare counts, verify in the drill database, record, and always delete the branch", async () => {
  const ok = drillSteps();
  assert.equal(await drillWith(ok.steps), 0);
  assert.deepEqual(ok.order, ["create", "download", "restore", "counts", "verify:postgres://tmp/restore_drill", "delete", "record:true"]);

  for (const [label, over] of [
    ["restore breaks", { restore: async () => { throw new Error("pg_restore: corrupt archive"); } }],
    ["verify breaks", { verify: async () => { throw new Error("verify broke"); } }],
    ["verify reports a problem", { verify: async () => ({ ok: false, notes: ["x"] }) }],
  ] as const) {
    const t = drillSteps(over);
    assert.equal(await drillWith(t.steps), 1, label);
    assert.ok(t.order.includes("delete"), `branch deleted (${label})`);
    assert.ok(t.order.includes("record:false"), `record written (${label})`);
  }
});

test("an empty backup FAILS the drill (restored counts are nothing like the backup's)", async () => {
  const t = drillSteps({ restoredCounts: async () => ({}) });
  assert.equal(await drillWith(t.steps), 1);
  assert.ok(!t.order.some((o) => o.startsWith("verify")), "no check runs against nothing");
  assert.ok(t.order.includes("delete") && t.order.includes("record:false"));
  const t2 = drillSteps({ restoredCounts: async () => ({ "public.players": 0, "public.sessions": 0 }) });
  assert.equal(await drillWith(t2.steps), 1);
});

test("a backup whose counts file is empty, or that has none, FAILS the drill", async () => {
  const t = drillSteps({ download: async () => ({ expected: {} }), restoredCounts: async () => ({}) });
  assert.equal(await drillWith(t.steps), 1);
  const t2 = drillSteps({ download: async () => { throw new Error("no counts file beside the backup"); } });
  assert.equal(await drillWith(t2.steps), 1);
  assert.ok(t2.order.includes("delete"));
});

test("a partly restored backup (a table short of rows) FAILS the drill", async () => {
  const t = drillSteps({ restoredCounts: async () => ({ "public.players": 17, "public.sessions": 1 }) });
  assert.equal(await drillWith(t.steps), 1);
});

test("the drill's restore never goes into the branch's own database and has no way to pass on production's copy", () => {
  const src = fs.readFileSync(path.resolve(import.meta.dirname, "../scripts/db/restore-drill.mjs"), "utf8");
  assert.match(src, /CREATE DATABASE/);
  assert.match(src, /--exit-on-error/);
  assert.doesNotMatch(src, /--clean/);
});

test("the drill needs the owner's key file on the command line (never the environment)", async () => {
  const lines: string[] = [];
  const code = await drill(["--apply"], drillEnv, { now: NOW, out: (s: string) => lines.push(s), blob: { async list() { return { blobs }; } }, steps: {} });
  assert.equal(code, 2);
  assert.match(lines.join("\n"), /--identity/);
});

test("the drill needs a backup to exist", async () => {
  assert.equal(await drillWith({}, []), 1);
});

// U13: the decrypted dump must not outlive a failed branch delete, and a
// pooled connection (which can't hold a dump's snapshot) is refused plainly.
test("the decrypted temp directory is removed in its own step, even when the branch delete fails", async () => {
  const ok = drillSteps({ cleanup: async () => { /* recorded below */ } });
  const order = ok.order;
  ok.steps.cleanup = async () => { order.push("cleanup"); };
  assert.equal(await drillWith(ok.steps), 0);
  assert.deepEqual(order.slice(-3), ["delete", "cleanup", "record:true"]);

  const bad = drillSteps({ deleteBranch: async () => { throw new Error("neon 500"); } });
  bad.steps.cleanup = async () => { bad.order.push("cleanup"); };
  assert.equal(await drillWith(bad.steps), 1);
  assert.ok(bad.order.includes("cleanup"), "the plain dump is removed although the branch could not be deleted");
  assert.ok(bad.order.indexOf("cleanup") < bad.order.indexOf("record:false"));

  const early = drillSteps({ download: async () => { throw new Error("no counts file"); } });
  early.steps.cleanup = async () => { early.order.push("cleanup"); };
  assert.equal(await drillWith(early.steps), 1);
  assert.ok(early.order.includes("cleanup"), "and when the run failed half-way");

  const src = fs.readFileSync(path.resolve(import.meta.dirname, "../scripts/db/restore-drill.mjs"), "utf8");
  const deleteBranch = src.slice(src.indexOf("async deleteBranch"), src.indexOf("async cleanup"));
  assert.doesNotMatch(deleteBranch, /rmSync/, "deleteBranch only deletes the branch");
});

test("a pooled database address (-pooler) is refused with a plain message, by the backup and by the drill", async () => {
  const pooled = "postgres://ro:pw@ep-cool-123-pooler.ap-southeast-2.aws.neon.tech/db";
  const { deps, log } = fakes();
  assert.equal(await run(["--apply"], { ...env, BACKUP_DATABASE_URL: pooled }, deps), 2);
  assert.match(log.join("\n"), /pooled|-pooler/i);
  assert.ok(!log.join("\n").includes("pw"), "no password in the message");
  assert.equal(deps.blob.puts.length, 0);
  // A dry run says so too: it is a setting that can never work.
  const dry = fakes();
  assert.equal(await run([], { ...env, BACKUP_DATABASE_URL: pooled }, dry.deps), 2);
  // The direct address of the same endpoint is fine.
  const direct = fakes();
  assert.equal(await run(["--apply"], { ...env, BACKUP_DATABASE_URL: pooled.replace("-pooler", "") }, direct.deps), 0);

  const t = drillSteps({ createBranch: async () => { return { id: "br-1", url: pooled }; } });
  t.steps.cleanup = async () => { t.order.push("cleanup"); };
  assert.equal(await drillWith(t.steps), 1);
  assert.ok(!t.order.includes("download") && !t.order.includes("restore"), "nothing is restored through a pooler");
  assert.ok(t.order.includes("delete") && t.order.includes("cleanup"));
});
