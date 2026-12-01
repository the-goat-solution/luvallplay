// Phase 3 steps 10 and 11: running as the app's role for one club
// (lib/tenant-scope.ts), and the shadow reads that compare it with today's
// owner connection before anything is switched.

import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import pg from "pg";
import { CLUB_OWNED_TABLES } from "@luvallplay/db/tenancy";
import { migrate } from "../scripts/db/migrate.mjs";
import { scopeStatement, existingTables, isReadOnlyStatement, probeTenantIsolation, readScoped, scopeClient, scopePool, textOf, transactionVerb } from "../lib/tenant-scope.ts";
import { shadowHeartbeat } from "../lib/shadow-log.ts";

test("statements that open or close a transaction are recognised", () => {
  for (const t of ["BEGIN", "begin;", "  BEGIN ISOLATION LEVEL SERIALIZABLE", "START TRANSACTION", "start   transaction read only"]) assert.equal(transactionVerb(t), "begin", t);
  for (const t of ["COMMIT", "commit;", "END", "ROLLBACK", "rollback;", "ABORT"]) assert.equal(transactionVerb(t), "end", t);
  for (const t of ["ROLLBACK TO SAVEPOINT a", "rollback to a", "SAVEPOINT a", "SELECT 1", "UPDATE t SET commit = 1", "SELECT 'BEGIN'", ""]) assert.equal(transactionVerb(t), null, t);
  assert.equal(textOf(["SELECT 1", [1]]), "SELECT 1");
  assert.equal(textOf([{ text: "SELECT 2", values: [] }]), "SELECT 2");
  assert.equal(textOf([undefined]), "");
});

test("only statements that can't change anything are run a second time", () => {
  for (const t of ["SELECT 1", "  select * from bookings where email = $1", "WITH x AS (SELECT 1) SELECT * FROM x", "SELECT count(*) FROM sessions;"]) assert.equal(isReadOnlyStatement(t), true, t);
  for (const t of [
    "INSERT INTO t VALUES (1)", "UPDATE t SET a = 1", "DELETE FROM t",
    "WITH x AS (INSERT INTO t VALUES (1) RETURNING *) SELECT * FROM x",
    "WITH x AS (DELETE FROM t RETURNING *) SELECT * FROM x",
    "SELECT nextval('s')", "SELECT set_config('app.tenant_id', '2', false)", "SELECT pg_advisory_lock(1)", "SELECT pg_advisory_xact_lock(1)",
    "SELECT * FROM t FOR UPDATE", "SELECT * FROM t FOR NO KEY UPDATE", "SELECT 1; DROP TABLE t", "BEGIN", "",
    // A function that writes, called from a SELECT (migration 0029): a write, not a read to run twice.
    "SELECT moderation_take_down($1, $2, $3) AS done", "select  MODERATION_TAKE_DOWN (1, 'avatar', 2)",
  ]) assert.equal(isReadOnlyStatement(t), false, t);
  // Its reading neighbour is a read.
  assert.equal(isReadOnlyStatement("SELECT * FROM moderation_club_target($1, $2)"), true);
});

test("the scope statement names the role and one club, and takes nothing but a whole number", () => {
  assert.equal(scopeStatement(7), `SELECT set_config('role', 'luvallplay_app', true), set_config('app.tenant_id', '7', true)`);
  assert.equal(scopeStatement(null), `SELECT set_config('role', 'luvallplay_app', true)`);
  // The id is written into the text (it shares a message with BEGIN), so anything else is refused before a byte is sent.
  for (const bad of ["1", "1 OR 1=1", "1'; DROP TABLE players; --", 1.5, NaN, Infinity, -1, undefined, {}, [1]]) {
    assert.throws(() => scopeStatement(bad as never), /is not a club id/, String(bad));
  }
  assert.throws(() => scopeClient({ query: async () => ({}) }, "1; SELECT 1" as never), /is not a club id/);
});

test("round trips: a scoped statement costs three, a caller's transaction one extra (audit: five and two before)", async () => {
  const sent: string[] = [];
  const client = { query: async (...args: unknown[]) => (sent.push(textOf(args)), { rows: [] }) };
  const scoped = scopeClient(client, 3);
  await scoped.query("SELECT 1");
  assert.deepEqual(sent, [`BEGIN; ${scopeStatement(3)}`, "SELECT 1", "COMMIT"]);
  sent.length = 0;
  await scoped.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
  await scoped.query("SELECT 1");
  await scoped.query("SELECT 2");
  await scoped.query("COMMIT");
  assert.deepEqual(sent, ["BEGIN ISOLATION LEVEL SERIALIZABLE", scopeStatement(3), "SELECT 1", "SELECT 2", "COMMIT"]);
  sent.length = 0;
  const pool = { query: client.query, connect: async () => ({ ...client, release() {} }) };
  await readScoped(pool, 3, "SELECT 1");
  await readScoped(pool, null, "SELECT 2");
  assert.deepEqual(sent, [`BEGIN READ ONLY; ${scopeStatement(3)}`, "SELECT 1", "ROLLBACK", `BEGIN READ ONLY; ${scopeStatement(null)}`, "SELECT 2", "ROLLBACK"]);
});

test("a statement that fails, or a setup that fails, is rolled back and the error is the caller's", async () => {
  for (const failOn of ["SELECT boom", "BEGIN;"]) {
    const sent: string[] = [];
    const client = {
      query: async (...args: unknown[]) => {
        const t = textOf(args);
        sent.push(t.split(" ")[0]);
        if (t.startsWith(failOn)) throw new Error("failed");
        return { rows: [] };
      },
    };
    await assert.rejects(scopeClient(client, 1).query("SELECT boom"), /failed/);
    assert.equal(sent.at(-1), "ROLLBACK", failOn);
  }
});

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `tenant_scope_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");

describe("the scoped connection", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let pool: pg.Pool;
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  let club2 = 0;
  const who = `SELECT current_user AS role, current_setting('app.tenant_id', true) AS club`;
  const originalWarn = console.warn;

  before(async () => {
    assert.ok(BASE_URL, "DATA_GUARD_TEST_URL must be set (DATA_GUARD_REQUIRE_DB=1)");
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${NAME}`);
    await admin.end();
    pool = new pg.Pool({ connectionString: urlFor(NAME), max: 4 });
    const c = await pool.connect();
    await migrate(c, { log: () => {} });
    await c.query(SEED);
    club2 = (
      await c.query(
        `INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
         SELECT 'hanoi-smash', 'Hanoi Smash', status, 'VN', 'han', 'Asia/Ho_Chi_Minh', 'VND', languages, sports, payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants WHERE slug = 'three-wolves' RETURNING id`,
      )
    ).rows[0].id;
    await c.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES ($1, 'home', true)`, [club2]);
    c.release();
    console.warn = () => {};
  });
  after(async () => {
    console.warn = originalWarn;
    await pool?.end();
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.end();
  });
  beforeEach(async () => {
    await pool.query(`DELETE FROM admin_audit_log WHERE action LIKE 'shadow.%'`);
  });

  test("a statement on its own runs as the app's role for the club, and leaves nothing set behind", async () => {
    const scoped = scopePool(pool, async () => 1);
    assert.deepEqual((await scoped.query(who)).rows, [{ role: "luvallplay_app", club: "1" }]);
    assert.equal((await scoped.query(`SELECT count(*)::int AS n FROM tenant_modules`)).rows[0].n, (await pool.query(`SELECT count(*)::int AS n FROM tenant_modules WHERE tenant_id = 1`)).rows[0].n);
    assert.equal((await scopePool(pool, async () => club2).query(`SELECT count(*)::int AS n FROM tenant_modules`)).rows[0].n, 1);
    // Every pooled connection is back to the owner with no club named.
    for (let i = 0; i < 8; i++) {
      const r = (await pool.query(who)).rows[0];
      assert.notEqual(r.role, "luvallplay_app");
      assert.ok(r.club === null || r.club === "", `club left set: ${r.club}`);
    }
  });

  test("the caller's own transaction gets the role and the club after its BEGIN, until COMMIT or ROLLBACK", async () => {
    const scoped = scopePool(pool, async () => 1);
    const client = await scoped.connect();
    try {
      await client.query("BEGIN");
      assert.deepEqual((await client.query(who)).rows, [{ role: "luvallplay_app", club: "1" }]);
      await client.query(`INSERT INTO usage_counters (tenant_id, metric, period, quantity) VALUES (1, 'email.sent', '2026-11-01', 5)`);
      await client.query("SAVEPOINT a");
      await assert.rejects(client.query(`INSERT INTO usage_counters (tenant_id, metric, period, quantity) VALUES ($1, 'email.sent', '2026-11-01', 5)`, [club2]), /row-level security/);
      await client.query("ROLLBACK TO SAVEPOINT a");
      assert.deepEqual((await client.query(who)).rows, [{ role: "luvallplay_app", club: "1" }], "still scoped after a savepoint rollback");
      await client.query("COMMIT");
      // Outside a transaction each statement is scoped on its own.
      assert.deepEqual((await client.query(who)).rows, [{ role: "luvallplay_app", club: "1" }]);
      await client.query("BEGIN");
      await client.query(`UPDATE usage_counters SET quantity = 99`);
      await client.query("ROLLBACK");
      assert.equal((await client.query(`SELECT quantity::int AS q FROM usage_counters`)).rows[0].q, 5);
      // A failing statement outside a transaction doesn't leave one open.
      await assert.rejects(client.query(`SELECT * FROM no_such_table`), /does not exist/);
      assert.deepEqual((await client.query(`SELECT 1 AS ok`)).rows, [{ ok: 1 }]);
    } finally {
      client.release();
    }
    assert.equal((await pool.query(`SELECT quantity::int AS q FROM usage_counters WHERE tenant_id = 1`)).rows[0].q, 5, "the committed write is there");
    await pool.query(`DELETE FROM usage_counters`);
  });

  test("an error keeps its code, so callers that handle a duplicate or a missing table still do", async () => {
    const scoped = scopePool(pool, async () => 1);
    await scoped.query(`INSERT INTO usage_counters (tenant_id, metric, period, quantity) VALUES (1, 'sms.sent', '2026-11-01', 1)`);
    await assert.rejects(scoped.query(`INSERT INTO usage_counters (tenant_id, metric, period, quantity) VALUES (1, 'sms.sent', '2026-11-01', 1)`), (e: { code?: string }) => e.code === "23505");
    await assert.rejects(scoped.query(`SELECT * FROM no_such_table`), (e: { code?: string }) => e.code === "42P01");
    await pool.query(`DELETE FROM usage_counters`);
  });

  test("a scoped read can't write, and with no club named sees nothing", async () => {
    assert.ok((await readScoped(pool, 1, `SELECT * FROM tenant_modules`)).rows.length > 1);
    assert.equal((await readScoped(pool, null, `SELECT * FROM tenant_modules`)).rows.length, 0);
    await assert.rejects(readScoped(pool, 1, `UPDATE tenant_modules SET enabled = enabled`), /read-only transaction/);
    const one = scopeClient(await pool.connect(), 1);
    (one as unknown as pg.PoolClient).release();
  });

  test("the isolation probe is clean, and says exactly what is wrong when a policy is missing", async () => {
    assert.deepEqual(await probeTenantIsolation(pool, 1, CLUB_OWNED_TABLES), []);
    await pool.query(`DROP POLICY tenant_isolation ON tenant_modules`);
    await pool.query(`CREATE POLICY tenant_isolation ON tenant_modules FOR ALL USING (true)`);
    try {
      const differences = await probeTenantIsolation(pool, 1, CLUB_OWNED_TABLES);
      assert.equal(differences.length, 2);
      assert.match(differences[0], /^tenant_modules: the app's role sees \d+ rows, the club has \d+$/);
      assert.match(differences[1], /^tenant_modules: \d+ rows visible with no club named$/);
      // The daily heartbeat puts it on the durable record.
      const out = await shadowHeartbeat(pool, pool);
      assert.deepEqual(out.map((o) => [o.what, o.result]), [["settings", "clean"], ["routing", "clean"], ["tenant-reads", "differ"]]);
      const row = (await pool.query(`SELECT target, meta FROM admin_audit_log WHERE action = 'shadow.tenant-reads'`)).rows[0];
      assert.equal(row.target, "differ");
      assert.equal(row.meta.tables, CLUB_OWNED_TABLES.length);
    } finally {
      await pool.query(`DROP POLICY tenant_isolation ON tenant_modules`);
      await pool.query(`CREATE POLICY tenant_isolation ON tenant_modules FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())`);
    }
    const out = await shadowHeartbeat(pool, pool);
    assert.deepEqual(out.map((o) => [o.what, o.result]), [["settings", "clean"], ["routing", "clean"], ["tenant-reads", "clean"]]);
  });

  test("a club-owned table whose migration hasn't run: the probe names it, the heartbeat skips it and says so (audit C0)", async () => {
    const tables = [...CLUB_OWNED_TABLES, "not_migrated_yet"];
    assert.deepEqual(await existingTables(pool, tables), { present: [...CLUB_OWNED_TABLES], missing: ["not_migrated_yet"] });
    // verify.mjs, run after a migration, must not let a missing table pass.
    assert.deepEqual(await probeTenantIsolation(pool, 1, tables), ["not_migrated_yet: the table doesn't exist"]);
    // The heartbeat: the deployment is ahead of its database. Without the skip
    // one query over every table fails, and the whole check was "unavailable".
    await pool.query(`ALTER TABLE junior_attendance RENAME TO junior_attendance_later`);
    try {
      await pool.query(`DELETE FROM admin_audit_log WHERE action LIKE 'shadow.%'`);
      const out = await shadowHeartbeat(pool, pool);
      assert.deepEqual(out.map((o) => [o.what, o.result]), [["settings", "clean"], ["routing", "clean"], ["tenant-reads", "clean"]]);
      const row = (await pool.query(`SELECT target, meta FROM admin_audit_log WHERE action = 'shadow.tenant-reads'`)).rows[0];
      assert.deepEqual(row.meta.skipped, ["junior_attendance"]);
      assert.equal(row.meta.tables, CLUB_OWNED_TABLES.length - 1);
    } finally {
      await pool.query(`ALTER TABLE junior_attendance_later RENAME TO junior_attendance`);
    }
  });

  test("given a pool that already names the club, the probe's \"no club named\" half can't work: why the heartbeat takes the unscoped pool", async () => {
    // What the roster cron did under `enforce` (audit, Medium): a false alarm every day.
    const scoped = scopePool(pool, async () => 1);
    const viaScoped = await probeTenantIsolation(scoped, 1, ["tenant_modules"]);
    assert.equal(viaScoped.length, 1);
    assert.match(viaScoped[0], /^tenant_modules: \d+ rows visible with no club named$/);
    assert.deepEqual(await probeTenantIsolation(pool, 1, ["tenant_modules"]), []);
  });

  test("the probe from the app's own login: no owner to compare with, so it checks what the role can see", async () => {
    // A login like runbook §11.2's: no rights of its own, may only step down.
    await pool.query(`DROP ROLE IF EXISTS probe_login`);
    await pool.query(`CREATE ROLE probe_login LOGIN PASSWORD 'probe' NOINHERIT`);
    await pool.query(`GRANT luvallplay_app TO probe_login WITH INHERIT FALSE, SET TRUE`);
    const u = new URL(urlFor(NAME));
    u.username = "probe_login";
    u.password = "probe";
    const login = new pg.Pool({ connectionString: u.toString(), max: 3 });
    try {
      await assert.rejects(login.query(`SELECT count(*) FROM tenant_modules`), /permission denied/);
      await assert.rejects(probeTenantIsolation(login, 1, CLUB_OWNED_TABLES), /permission denied/, "the owner's half can't run on this login");
      assert.deepEqual(await probeTenantIsolation(login, 1, CLUB_OWNED_TABLES, { ownerReads: false }), []);
      // A policy that lets everything through is still caught from the inside.
      const club2 = (
        await pool.query(
          `INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
           SELECT 'probe-club', 'Probe Club', status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants WHERE slug = 'three-wolves' RETURNING id`,
        )
      ).rows[0].id;
      await pool.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES ($1, 'home', true)`, [club2]);
      await pool.query(`DROP POLICY tenant_isolation ON tenant_modules`);
      await pool.query(`CREATE POLICY tenant_isolation ON tenant_modules FOR ALL USING (true)`);
      try {
        const differences = await probeTenantIsolation(login, 1, CLUB_OWNED_TABLES, { ownerReads: false });
        assert.equal(differences.length, 2);
        assert.match(differences[0], /^tenant_modules: the app's role sees \d+ rows of another club$/);
        assert.match(differences[1], /^tenant_modules: \d+ rows visible with no club named$/);
        // The heartbeat writes its rows through `db` and probes through the login.
        await pool.query(`DELETE FROM admin_audit_log WHERE action LIKE 'shadow.%'`);
        const out = await shadowHeartbeat(pool, login, { ownerReads: false });
        assert.deepEqual(out.map((o) => [o.what, o.result]), [["settings", "clean"], ["routing", "clean"], ["tenant-reads", "differ"]]);
        assert.equal((await pool.query(`SELECT meta FROM admin_audit_log WHERE action = 'shadow.tenant-reads'`)).rows[0].meta.as, "app-login");
      } finally {
        await pool.query(`DROP POLICY tenant_isolation ON tenant_modules`);
        await pool.query(`CREATE POLICY tenant_isolation ON tenant_modules FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())`);
        await pool.query(`DELETE FROM tenant_modules WHERE tenant_id = $1`, [club2]);
        await pool.query(`DELETE FROM tenants WHERE id = $1`, [club2]);
      }
    } finally {
      await login.end();
      await pool.query(`DROP ROLE IF EXISTS probe_login`);
    }
  });
});

describe("the database client's modes (standard-Postgres driver)", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const DB = `tenant_scope_client_${process.pid}`;
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const env = { ...process.env };
  const originalWarn = console.warn;
  let database: typeof import("../lib/database.ts");
  let admin: pg.Client;
  const who = `SELECT current_user AS role, current_setting('app.tenant_id', true) AS club`;

  before(async () => {
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await root.query(`CREATE DATABASE ${DB}`);
    await root.end();
    admin = new pg.Client({ connectionString: urlFor(DB) });
    await admin.connect();
    await migrate(admin, { log: () => {} });
    await admin.query(SEED);
    process.env.POSTGRES_URL = urlFor(DB);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SHADOW_SAMPLE = "1";
    delete process.env.TENANT_SLUG;
    database = await import("../lib/database.ts?tenant-scope-test");
    console.warn = () => {};
  });
  after(async () => {
    console.warn = originalWarn;
    await database?.closeDatabase();
    process.env = env;
    await admin?.end();
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await root.end();
  });

  test("the mode: off by default, and anything unrecognised enforces", () => {
    for (const [v, mode] of [[undefined, "off"], ["off", "off"], ["shadow", "shadow"], ["enforce", "enforce"], ["ENFORCE", "enforce"], ["on", "enforce"], ["shadwo", "enforce"]] as const) {
      if (v === undefined) delete process.env.TENANT_SCOPE;
      else process.env.TENANT_SCOPE = v;
      assert.equal(database.tenantScopeMode(), mode, String(v));
    }
  });

  test("with the app's own login, every mode is enforce: that login can't read as the owner", () => {
    process.env.APP_DATABASE_URL = "postgres://luvallplay_web:x@db.example/app";
    try {
      for (const v of [undefined, "off", "shadow", "enforce"]) {
        if (v === undefined) delete process.env.TENANT_SCOPE;
        else process.env.TENANT_SCOPE = v;
        assert.equal(database.tenantScopeMode(), "enforce", String(v));
      }
    } finally {
      delete process.env.APP_DATABASE_URL;
    }
    assert.equal(database.appLogin(), null);
  });

  test("off: queries run as the connection's own role", async () => {
    process.env.TENANT_SCOPE = "off";
    const r = (await database.sql.query(who)).rows[0];
    assert.notEqual(r.role, "luvallplay_app");
  });

  test("enforce: the template, query(), connect() and the ORM all run as the app's role for the club", async () => {
    process.env.TENANT_SCOPE = "enforce";
    const want = [{ role: "luvallplay_app", club: "1" }];
    assert.deepEqual((await database.sql`SELECT current_user AS role, current_setting('app.tenant_id', true) AS club`).rows, want);
    assert.deepEqual((await database.sql.query(who)).rows, want);
    const client = await database.db.connect();
    try {
      await client.query("BEGIN");
      assert.deepEqual((await client.query(who)).rows, want);
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    const viaOrm = await database.orm().execute(who);
    assert.deepEqual(viaOrm.rows, want);
    const modules = await database.orm().select().from(database.schema.tenant_modules);
    assert.ok(modules.length > 5);
    assert.ok(modules.every((m) => m.tenant_id === 1));
    await database.orm().transaction(async (tx) => {
      assert.deepEqual((await tx.execute(who)).rows, want);
    });
  });

  test("shadow: reads still come from the owner, and a read the app's role would answer differently is recorded once", async () => {
    process.env.TENANT_SCOPE = "shadow";
    const shadowRows = async () => (await admin.query(`SELECT target, meta FROM admin_audit_log WHERE action = 'shadow.tenant-reads' ORDER BY id`)).rows;
    await admin.query(`DELETE FROM admin_audit_log WHERE action LIKE 'shadow.%'`);
    // Clean: the same answer both ways, nothing recorded.
    const r = await database.sql.query(`SELECT module_id FROM tenant_modules ORDER BY module_id`);
    assert.ok(r.rows.length > 5);
    await database.sql`SELECT count(*)::int AS n FROM bookings`;
    // The same rows in another order (no ORDER BY) aren't a difference.
    await database.sql.query(`SELECT module_id FROM tenant_modules`);
    await database.sql.query(`SELECT now(), random()`); // not deterministic: can't be compared, not reported
    await database.sql.query(`UPDATE tenant_modules SET enabled = enabled WHERE module_id = $1`, ["home"]); // a write is never run twice
    assert.deepEqual(await shadowRows(), []);
    // A row the app's role can't see (another club's): the difference is recorded, once.
    const club2 = (
      await admin.query(
        `INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
         SELECT 'hanoi-smash', 'Hanoi Smash', status, 'VN', 'han', 'Asia/Ho_Chi_Minh', 'VND', languages, sports, payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants WHERE slug = 'three-wolves' RETURNING id`,
      )
    ).rows[0].id;
    await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES ($1, 'home', true)`, [club2]);
    const leaky = `SELECT tenant_id, module_id FROM tenant_modules ORDER BY tenant_id, module_id`;
    const first = await database.sql.query(leaky);
    assert.ok(first.rows.some((x: { tenant_id: number }) => x.tenant_id === club2), "today's owner connection sees every club: exactly what the shadow read is for");
    await database.sql.query(leaky);
    const recorded = await shadowRows();
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0].target, "differ");
    assert.equal(recorded[0].meta.detail, "rows differ");
    assert.match(recorded[0].meta.statement, /^SELECT tenant_id, module_id FROM tenant_modules/);
    // A statement the app's role isn't allowed to run at all is recorded too.
    await database.sql.query(`SELECT count(*)::int AS n FROM pg_authid`);
    const withError = await shadowRows();
    assert.equal(withError.length, 2);
    assert.match(withError[1].meta.detail, /^error as the app's role: permission denied/);
    // Parameters are never written to the record.
    await database.sql.query(`SELECT tenant_id FROM tenant_modules WHERE module_id = $1 ORDER BY 1`, ["home"]);
    const last = (await shadowRows()).at(-1)!;
    assert.match(last.meta.statement, /\$1/);
    assert.doesNotMatch(JSON.stringify(last.meta), /"home"/);
  });

  test("shadow: Drizzle and connect() are compared too, and their statements still run once, as the owner (audit C0b)", async () => {
    process.env.TENANT_SCOPE = "shadow";
    const shadowRows = async () => (await admin.query(`SELECT target, meta FROM admin_audit_log WHERE action = 'shadow.tenant-reads' ORDER BY id`)).rows;
    await admin.query(`DELETE FROM admin_audit_log WHERE action LIKE 'shadow.%'`);
    await database.closeDatabase(); // forget what the last test already reported
    const club2 = (await admin.query(`SELECT id FROM tenants WHERE slug = 'hanoi-smash'`)).rows[0].id;

    // Drizzle: a repository read with no club condition sees both clubs as the owner.
    const viaOrm = await database.orm().select().from(database.schema.tenant_modules);
    assert.ok(viaOrm.some((m) => m.tenant_id === club2), "still answered by the owner");
    let recorded = await shadowRows();
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0].meta.detail, "rows differ");
    assert.match(recorded[0].meta.statement, /from "tenant_modules"/);
    // A clean Drizzle read records nothing; neither does a write, which runs once.
    await database.orm().select().from(database.schema.tenants);
    const before = (await admin.query(`SELECT count(*)::int AS n FROM usage_counters`)).rows[0].n;
    await database.orm().insert(database.schema.usage_counters).values({ tenant_id: 1, metric: "shadow.test", period: "2026-11-01", quantity: 1 });
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM usage_counters`)).rows[0].n, before + 1);
    assert.equal((await shadowRows()).length, 1);

    // Drizzle's transactions borrow a connection: its reads are compared as well.
    await database.orm().transaction(async (tx) => {
      const r = await tx.execute(`SELECT tenant_id, module_id FROM tenant_modules WHERE enabled ORDER BY 1, 2`);
      assert.ok(r.rows.length > 1);
      // (Not a read by the sampler's rule, so it isn't compared: the two roles would answer differently by design.)
      assert.notEqual((await tx.execute(`SELECT current_user AS role, pg_advisory_xact_lock(424242)`)).rows[0].role, "luvallplay_app");
    });
    recorded = await shadowRows();
    assert.equal(recorded.length, 2);
    assert.match(recorded[1].meta.statement, /WHERE enabled/);

    // sql.connect(): the transaction is the caller's, untouched; its reads are sampled.
    const client = await database.db.connect();
    try {
      await client.query("BEGIN");
      await client.query(`UPDATE usage_counters SET quantity = 7 WHERE metric = 'shadow.test'`);
      // Reads its own uncommitted write, as before.
      assert.equal((await client.query(`SELECT quantity::int AS q FROM usage_counters WHERE metric = $1`, ["shadow.test"])).rows[0].q, 7);
      const leaky = await client.query(`SELECT tenant_id FROM tenant_modules WHERE module_id = $1 ORDER BY 1`, ["home"]);
      assert.equal(leaky.rows.length, 2);
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
    assert.equal((await admin.query(`SELECT quantity::int AS q FROM usage_counters WHERE metric = 'shadow.test'`)).rows[0].q, 1, "the rollback is the caller's");
    recorded = await shadowRows();
    assert.equal(recorded.length, 3);
    assert.match(recorded[2].meta.statement, /WHERE module_id = \$1/);
    assert.doesNotMatch(JSON.stringify(recorded[2].meta), /"home"/);
    await admin.query(`DELETE FROM usage_counters WHERE metric = 'shadow.test'`);
  });

  test("shadow: a transaction never waits on the pool for its comparison (no deadlock when every connection is held)", async () => {
    process.env.TENANT_SCOPE = "shadow";
    process.env.PG_POOL_MAX = "2";
    await database.closeDatabase();
    await admin.query(`DELETE FROM admin_audit_log WHERE action LIKE 'shadow.%'`);
    const leaky = `SELECT tenant_id FROM tenant_modules WHERE module_id = 'home' ORDER BY 1`;
    try {
      const a = await database.db.connect();
      const b = await database.db.connect();
      try {
        // Both connections are held. Each read would need a third for its
        // comparison; waiting for one here would hang for ever.
        const done = await Promise.race([
          Promise.all([a.query(leaky), b.query(leaky)]).then(() => "answered"),
          new Promise((resolve) => setTimeout(() => resolve("hung"), 3000)),
        ]);
        assert.equal(done, "answered");
      } finally {
        a.release();
        b.release();
      }
      assert.equal((await admin.query(`SELECT count(*)::int AS n FROM admin_audit_log WHERE action = 'shadow.tenant-reads'`)).rows[0].n, 0, "skipped, not compared");
      // With a connection to spare, the same read is compared.
      const c = await database.db.connect();
      try {
        await c.query(leaky);
      } finally {
        c.release();
      }
      assert.equal((await admin.query(`SELECT count(*)::int AS n FROM admin_audit_log WHERE action = 'shadow.tenant-reads'`)).rows[0].n, 1);
    } finally {
      delete process.env.PG_POOL_MAX;
      await database.closeDatabase();
    }
  });
});
