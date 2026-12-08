// The production build stops while production is missing a migration the
// code needs (scripts/db/production-migration-guard.mjs). Code reached
// production before its migration twice (1 Dec and 4 Dec 2026).
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import pg from "pg";
import { guardVerdict } from "../scripts/db/production-migration-guard.mjs";
import { loadMigrations, migrate, plan } from "../scripts/db/migrate.mjs";

const prod = { VERCEL_ENV: "production" };
const two = [{ tag: "0070_a" }, { tag: "0071_b" }];

test("outside production it does nothing", () => {
  for (const VERCEL_ENV of ["preview", "development", undefined]) {
    assert.deepEqual(guardVerdict({ env: { VERCEL_ENV }, pending: two }), { exit: 0, message: null });
  }
});

test("pending migrations fail the production build, naming them and the fix", () => {
  const v = guardVerdict({ env: prod, pending: two });
  assert.equal(v.exit, 1);
  assert.match(v.message!, /missing 2 migrations this code needs: 0070_a, 0071_b/);
  assert.match(v.message!, /Run them on production first/);
  assert.match(v.message!, /ALLOW_PENDING_MIGRATIONS=1/);
});

test("nothing pending: the build goes on", () => {
  assert.equal(guardVerdict({ env: prod, pending: [] }).exit, 0);
});

test("ALLOW_PENDING_MIGRATIONS=1 turns the stop into a warning", () => {
  const v = guardVerdict({ env: { ...prod, ALLOW_PENDING_MIGRATIONS: "1" }, pending: two });
  assert.equal(v.exit, 0);
  assert.match(v.message!, /WARNING.*0070_a, 0071_b/);
});

test("a database it can't reach only warns: an outage doesn't block a fix", () => {
  const v = guardVerdict({ env: prod, error: "connect: ECONNREFUSED" });
  assert.equal(v.exit, 0);
  assert.match(v.message!, /WARNING: couldn't read/);
});

test("a changed or missing history stops the build (unless overridden)", () => {
  assert.equal(guardVerdict({ env: prod, historyProblem: "Migration 0012 was changed after it was applied" }).exit, 1);
  assert.equal(guardVerdict({ env: { ...prod, ALLOW_PENDING_MIGRATIONS: "1" }, historyProblem: "x" }).exit, 0);
});

test("the guard runs in prebuild, after the preview migrations", async () => {
  const { readFileSync } = await import("node:fs");
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.match(pkg.scripts.prebuild, /preview-migrate\.mjs && node scripts\/db\/production-migration-guard\.mjs/);
});

test("as a script outside production it exits 0 without touching a database", () => {
  execFileSync(process.execPath, ["scripts/db/production-migration-guard.mjs"], {
    cwd: new URL("..", import.meta.url),
    env: { PATH: process.env.PATH, VERCEL_ENV: "preview", POSTGRES_URL: "postgres://nobody@127.0.0.1:1/none" },
  });
});

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `migration_guard_${process.pid}`;

describe("against a real database", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => Object.assign(new URL(BASE_URL!), { pathname: `/${db}` }).toString();
  const run = () => {
    try {
      const out = execFileSync(process.execPath, ["scripts/db/production-migration-guard.mjs"], {
        cwd: new URL("..", import.meta.url),
        env: { PATH: process.env.PATH, VERCEL_ENV: "production", POSTGRES_URL: urlFor(NAME) },
        stdio: ["ignore", "pipe", "pipe"],
      });
      return { code: 0, out: out.toString() };
    } catch (err) {
      const e = err as { status: number; stderr: Buffer };
      return { code: e.status, out: e.stderr.toString() };
    }
  };
  let c: pg.Client;
  before(async () => {
    assert.ok(BASE_URL, "DATA_GUARD_TEST_URL must be set (DATA_GUARD_REQUIRE_DB=1)");
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${NAME}`);
    await admin.end();
    c = new pg.Client({ connectionString: urlFor(NAME) });
    await c.connect();
  });
  after(async () => {
    await c?.end();
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.end();
  });

  test("one migration behind: the build stops and names it; up to date: it goes on", async () => {
    const all = loadMigrations();
    const last = all[all.length - 1];
    await migrate(c, { log: () => {}, to: all[all.length - 2].tag });
    assert.equal((await plan(c)).pending.length, 1);
    const behind = run();
    assert.equal(behind.code, 1, behind.out);
    assert.match(behind.out, new RegExp(`missing a migration this code needs: ${last.tag}`));
    await migrate(c, { log: () => {} });
    const current = run();
    assert.equal(current.code, 0, current.out);
    assert.match(current.out, /has every migration/);
  });
});

if (!BASE_URL && REQUIRE_DB) {
  test("the migration guard database test is required in CI", () => assert.fail("DATA_GUARD_REQUIRE_DB=1 but DATA_GUARD_TEST_URL is not set"));
}
