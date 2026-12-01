// Tests for the fixed production operations (ops.mjs). A mock client stands in
// for Postgres: nothing here reaches a database. Plain node --test, no packages.
import { test } from "node:test";
import { createHash, createHmac, pbkdf2Sync } from "node:crypto";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  CHECK_QUERIES,
  GateError,
  OPERATIONS,
  SOCIAL_OFF_SQL,
  SOCIAL_ON_SQL,
  SOCIAL_ROWS_SQL,
  backupConnectionString,
  backupRoleStatements,
  backupRoleStatementsForPrint,
  proofOk,
  scramVerifier,
  gate,
  runOperation,
  table,
} from "./ops.mjs";

const PW = "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6";
const PROD_URL = "postgresql://neondb_owner:prod-secret@ep-shiny-pooler.ap-southeast-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require";

/** A client that records every statement; `answers` maps a regex to rows (or a function) for matching SQL. */
// What a healthy production answers to the preflight questions, unless a test says otherwise.
const BASE_ANSWERS = [
  [/\(rolsuper OR rolbypassrls\) AS ok/, [{ ok: true }]],
  [/^SELECT id FROM tenants WHERE slug/, [{ id: 1 }]],
  [/AS can_grant_pg_read_all_data/, [{ role_name: "neondb_owner", rolsuper: false, rolcreaterole: true, rolbypassrls: true, can_grant_pg_read_all_data: true }]],
];

function mockClient(given = []) {
  const answers = [...given, ...BASE_ANSWERS];
  const log = [];
  const client = {
    log,
    async query(sql) {
      log.push(sql);
      for (const [re, answer] of answers) {
        if (re.test(sql)) {
          const a = typeof answer === "function" ? answer(sql, log) : answer;
          if (a instanceof Error) throw a;
          return Array.isArray(a) ? { rows: a, rowCount: a.length } : a;
        }
      }
      return { rows: [], rowCount: 0 };
    },
    async connect() {},
    async end() {},
  };
  return client;
}
const collect = () => {
  const lines = [];
  return { lines, out: (s = "") => lines.push(String(s)), text: () => lines.join("\n") };
};
const writes = (log) => log.filter((s) => /^(INSERT|UPDATE|CREATE|GRANT|ALTER|DROP|REVOKE)/.test(s.trim()));

test("gate: check always reads; others dry-run unless apply AND the exact confirm", () => {
  assert.equal(gate({ operation: "check", apply: true, confirm: "nope" }), "read");
  for (const op of ["social-on", "social-off", "backup-role"]) {
    assert.equal(gate({ operation: op }), "dry-run");
    assert.equal(gate({ operation: op, apply: false, confirm: op }), "dry-run");
    assert.equal(gate({ operation: op, apply: true, confirm: op }), "apply");
    for (const bad of ["", "social", `${op} `, op.toUpperCase(), "check"]) {
      assert.throws(() => gate({ operation: op, apply: true, confirm: bad }), GateError, `${op} / ${bad}`);
    }
  }
  assert.throws(() => gate({ operation: "drop-everything", apply: true, confirm: "drop-everything" }), GateError);
  assert.deepEqual(OPERATIONS, ["check", "social-on", "social-off", "backup-role"]);
});

test("a refused apply runs no statement at all", async () => {
  const client = mockClient();
  await assert.rejects(runOperation({ operation: "social-on", apply: true, confirm: "social-off", client, out() {} }), GateError);
  assert.equal(client.log.length, 0);
});

test("the SQL is exactly the reviewed text (runbook / social-switch page)", () => {
  assert.equal(
    SOCIAL_ON_SQL,
    [
      "INSERT INTO tenant_modules (tenant_id, module_id, enabled, enabled_at, updated_at)",
      "SELECT t.id, m, TRUE, now(), now()",
      "FROM tenants t, unnest(ARRAY['moderation', 'social']) AS m",
      "WHERE t.slug = 'three-wolves'",
      "ON CONFLICT (tenant_id, module_id)",
      "DO UPDATE SET enabled = TRUE, enabled_at = now(), updated_at = now()",
    ].join("\n"),
  );
  assert.equal(
    SOCIAL_OFF_SQL,
    [
      "UPDATE tenant_modules SET enabled = FALSE, updated_at = now()",
      "WHERE tenant_id = (SELECT id FROM tenants WHERE slug = 'three-wolves')",
      "  AND module_id IN ('social', 'moderation')",
    ].join("\n"),
  );
  const st = backupRoleStatements(PW, Buffer.alloc(16, 7));
  assert.equal(st[0], `CREATE ROLE backup_ro LOGIN BYPASSRLS PASSWORD '${scramVerifier(PW, Buffer.alloc(16, 7))}'`);
  assert.deepEqual(st.slice(1), [
    "GRANT pg_read_all_data TO backup_ro",
    "ALTER ROLE backup_ro SET default_transaction_read_only = on",
    "ALTER ROLE backup_ro CONNECTION LIMIT 3",
  ]);
  assert.ok(!st.join("\n").includes(PW), "the plain password is never in the SQL");
});

test("check: only SELECTs, inside a READ ONLY transaction that is rolled back, ignoring apply", async () => {
  const client = mockClient([[/rolname = current_user/, [{ role_name: "neondb_owner", rolsuper: false, rolbypassrls: true }]]]);
  const o = collect();
  await runOperation({ operation: "check", apply: true, confirm: "check", client, out: o.out });
  assert.equal(client.log[0], "BEGIN READ ONLY");
  assert.equal(client.log.at(-1), "ROLLBACK");
  assert.equal(client.log.length, CHECK_QUERIES.length + 2);
  for (const s of client.log.slice(1, -1)) assert.match(s, /^SELECT /);
  assert.equal(writes(client.log).length, 0);
  const text = o.text();
  for (const t of ["Tenants", "tenant_modules", "pricing_plans for three-wolves", "Connected role", "SECURITY DEFINER", "backup_ro does not exist"]) assert.ok(text.includes(t), t);
  assert.ok(!text.includes("WARNING"));
});

test("check: warns when the role cannot bypass row-level security, and prints the rows", async () => {
  const client = mockClient([
    [/FROM tenants ORDER/, [{ id: 1, slug: "three-wolves", name: "Three Wolves" }]],
    [/rolname = current_user/, [{ role_name: "x", rolsuper: false, rolbypassrls: false }]],
    [/FROM pricing_plans/, [{ plan_id: "adult", price_nzd: "120.00", has_stripe_price_id: true, stripe_price_id: "price_123" }]],
  ]);
  const o = collect();
  await runOperation({ operation: "check", client, out: o.out });
  assert.match(o.text(), /three-wolves {2}Three Wolves/);
  assert.match(o.text(), /adult +120\.00 +true +price_123/);
  assert.match(o.text(), /WARNING: the connected role is neither a superuser nor BYPASSRLS/);
});

test("check queries are scoped: pricing only for three-wolves, definer functions only in public", () => {
  const sql = CHECK_QUERIES.map((c) => c.sql).join("\n");
  assert.match(sql, /tenant_id = \(SELECT id FROM tenants WHERE slug = 'three-wolves'\)/);
  assert.match(sql, /n\.nspname = 'public' AND p\.prosecdef/);
  assert.match(sql, /rolname = 'backup_ro'/);
  assert.ok(CHECK_QUERIES.every((c) => !/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|GRANT)\b/i.test(c.sql.replace(/'[^']*'/g, "''"))));
});

for (const [operation, sql, wantEnabled] of [
  ["social-on", SOCIAL_ON_SQL, true],
  ["social-off", SOCIAL_OFF_SQL, false],
]) {
  test(`${operation}: a dry run prints the SQL and the rows, and changes nothing`, async () => {
    const client = mockClient([[/FROM tenant_modules tm/, [{ tenant_id: 1, slug: "three-wolves", module_id: "social", enabled: !wantEnabled }]]]);
    const o = collect();
    await runOperation({ operation, apply: false, client, out: o.out });
    assert.ok(o.text().includes(sql));
    assert.match(o.text(), /Dry run: nothing was changed/);
    assert.equal(writes(client.log).length, 0);
    assert.ok(!client.log.includes("COMMIT"));
    assert.equal(client.log.at(-1), "ROLLBACK");
  });

  test(`${operation}: apply runs the fixed SQL in one transaction, shows before and after, and commits`, async () => {
    let written = false;
    const rows = () => [
      { tenant_id: 1, slug: "three-wolves", module_id: "moderation", enabled: written ? wantEnabled : !wantEnabled },
      { tenant_id: 1, slug: "three-wolves", module_id: "social", enabled: written ? wantEnabled : !wantEnabled },
    ];
    const client = mockClient([
      [/^(INSERT|UPDATE)/, () => ((written = true), { rows: [], rowCount: 2 })],
      [/FROM tenant_modules tm/, () => rows()],
    ]);
    const o = collect();
    await runOperation({ operation, apply: true, confirm: operation, client, out: o.out });
    assert.equal(client.log[0], "BEGIN");
    assert.equal(client.log.at(-1), "COMMIT");
    assert.deepEqual(writes(client.log), [sql]);
    assert.match(o.text(), /Before:/);
    assert.match(o.text(), /After \(2 row\(s\) written\):/);
    assert.match(o.text(), /Done: /);
  });

  test(`${operation}: apply rolls back when the rows do not end up as expected`, async () => {
    const client = mockClient([
      [/^(INSERT|UPDATE)/, { rows: [], rowCount: 0 }],
      [/FROM tenant_modules tm/, [{ tenant_id: 1, slug: "three-wolves", module_id: "social", enabled: !wantEnabled }]],
    ]);
    await assert.rejects(runOperation({ operation, apply: true, confirm: operation, client, out() {} }), /rolled back/);
    assert.equal(client.log.at(-1), "ROLLBACK");
    assert.ok(!client.log.includes("COMMIT"));
  });
}

test("social-off with no rows at all is a success that says so, after the role and club checks", async () => {
  const client = mockClient();
  const o = collect();
  await runOperation({ operation: "social-off", apply: true, confirm: "social-off", client, out: o.out });
  assert.match(o.text(), /^0 rows: nothing was on$/m);
  assert.equal(client.log.at(-1), "COMMIT");
  assert.deepEqual(writes(client.log), []);
  const iRole = client.log.findIndex((x) => /rolsuper OR rolbypassrls/.test(x));
  const iTenant = client.log.findIndex((x) => /^SELECT id FROM tenants WHERE slug/.test(x));
  const iRows = client.log.findIndex((x) => /FROM tenant_modules tm/.test(x));
  assert.ok(iRole > 0 && iTenant > iRole && iRows > iTenant);
});

for (const operation of ["social-on", "social-off"]) {
  test(`${operation}: apply refuses (rolled back, no write) when the role cannot bypass RLS, or the club is missing`, async () => {
    for (const [answers, re] of [
      [[[/\(rolsuper OR rolbypassrls\) AS ok/, [{ ok: false }]]], /neither a superuser nor BYPASSRLS/],
      [[[/^SELECT id FROM tenants WHERE slug/, []]], /No tenant with slug 'three-wolves'/],
    ]) {
      const client = mockClient(answers);
      await assert.rejects(runOperation({ operation, apply: true, confirm: operation, client, out() {} }), re);
      assert.equal(client.log.at(-1), "ROLLBACK");
      assert.equal(writes(client.log).length, 0);
      assert.ok(!client.log.includes("COMMIT"));
    }
  });
}

test("a locked row stops the switch: social-on refuses a row locked off, social-off a row locked on", async () => {
  for (const [operation, locked] of [["social-on", "off"], ["social-off", "on"]]) {
    const client = mockClient([[/FROM tenant_modules tm/, [{ module_id: "social", enabled: operation === "social-off", locked }]]]);
    await assert.rejects(runOperation({ operation, apply: true, confirm: operation, client, out() {} }), new RegExp(`locked '${locked}'`));
    assert.equal(writes(client.log).length, 0);
    assert.equal(client.log.at(-1), "ROLLBACK");
  }
  assert.match(SOCIAL_ROWS_SQL, /tm\.locked/);
});

test("a failing ROLLBACK does not hide the original error", async () => {
  const client = mockClient([[/\(rolsuper OR rolbypassrls\) AS ok/, [{ ok: false }]], [/^ROLLBACK/, new Error("connection lost")]]);
  await assert.rejects(runOperation({ operation: "social-on", apply: true, confirm: "social-on", client, out() {} }), /neither a superuser nor BYPASSRLS/);
});

test("dry runs show the preflight: role and club", async () => {
  const o = collect();
  await runOperation({ operation: "social-on", client: mockClient(), out: o.out });
  assert.match(o.text(), /Preflight: the role is a superuser or BYPASSRLS: yes; the club 'three-wolves' exists: yes/);
  const bad = collect();
  await runOperation({ operation: "social-on", client: mockClient([[/^SELECT id FROM tenants WHERE slug/, []]]), out: bad.out });
  assert.match(bad.text(), /exists: NO \(apply would refuse\)/);
});

test("SCRAM verifier: format, deterministic for a salt, and re-derivable from the password", () => {
  const salt = Buffer.from("W22ZaJ0SNY7soEsUEjb6gQ==", "base64");
  const v = scramVerifier("pencil", salt);
  const m = /^SCRAM-SHA-256\$(\d+):([^$]+)\$([^:]+):(.+)$/.exec(v);
  assert.equal(m[1], "4096");
  assert.equal(m[2], "W22ZaJ0SNY7soEsUEjb6gQ==");
  // Server side of RFC 5802: a client that knows the password proves it by a ClientKey whose hash is StoredKey.
  const salted = pbkdf2Sync("pencil", salt, 4096, 32, "sha256");
  const clientKey = createHmac("sha256", salted).update("Client Key").digest();
  assert.equal(createHash("sha256").update(clientKey).digest("base64"), m[3]);
  assert.equal(createHmac("sha256", salted).update("Server Key").digest("base64"), m[4]);
  const wrong = pbkdf2Sync("pencil2", salt, 4096, 32, "sha256");
  assert.notEqual(createHash("sha256").update(createHmac("sha256", wrong).update("Client Key").digest()).digest("base64"), m[3]);
  assert.notEqual(scramVerifier(PW), scramVerifier(PW), "a fresh random salt each time");
  assert.match(scramVerifier(PW), /^SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]{24}\$[A-Za-z0-9+/=]{44}:[A-Za-z0-9+/=]{44}$/);
  assert.ok(!scramVerifier(PW).includes("'"));
});

test("proofOk needs BYPASSRLS, read only, and no CREATE in public or the database", () => {
  const good = { who: "backup_ro", bypassrls: true, read_only: "on", can_create_in_public: false, can_create_in_database: false };
  assert.equal(proofOk(good), true);
  for (const bad of [{ bypassrls: false }, { read_only: "off" }, { can_create_in_public: true }, { can_create_in_database: true }, { who: "x" }, { can_create_in_public: undefined }, { error: "x" }]) {
    assert.equal(proofOk({ ...good, ...bad }), false, JSON.stringify(bad));
  }
  assert.equal(proofOk(undefined), false);
});

test("backup-role dry run says whether the connected role can do it", async () => {
  const { env } = backupEnv();
  const o = collect();
  await runOperation({ operation: "backup-role", client: mockClient(), env, out: o.out });
  assert.match(o.text(), /Can neondb_owner do this\? superuser: false; CREATEROLE: true; BYPASSRLS: true; may grant pg_read_all_data: true\. Looks possible/);
  const no = collect();
  const weak = [[/AS can_grant_pg_read_all_data/, [{ role_name: "x", rolsuper: false, rolcreaterole: false, rolbypassrls: false, can_grant_pg_read_all_data: false }]]];
  await runOperation({ operation: "backup-role", client: mockClient(weak), env, out: no.out });
  assert.match(no.text(), /may be refused by Postgres/);
  assert.match(o.text(), /CONNECTION LIMIT 3/);
  assert.match(o.text(), /PASSWORD '<SCRAM-SHA-256 verifier/);
});

test("check warns about a backup_ro that can create objects", async () => {
  const client = mockClient([[/rolname = 'backup_ro'\s*$/m, [{ rolname: "backup_ro", rolbypassrls: true, default_read_only: true, can_create_in_public: true, can_create_in_database: false }]]]);
  const o = collect();
  await runOperation({ operation: "check", client, out: o.out });
  assert.match(o.text(), /WARNING: backup_ro can create objects/);
  assert.match(CHECK_QUERIES.map((c) => c.sql).join("\n"), /has_function_privilege\('backup_ro', p\.oid, 'EXECUTE'\)/);
  assert.match(CHECK_QUERIES.map((c) => c.sql).join("\n"), /has_schema_privilege\(r\.rolname, 'public', 'CREATE'\).*\n.*has_database_privilege\(r\.rolname, current_database\(\), 'CREATE'\)/);
});

test("backup connection string: backup_ro, production's direct host and database, no pooler, plain sslmode", () => {
  const u = new URL(backupConnectionString(PROD_URL, PW));
  assert.equal(u.username, "backup_ro");
  assert.equal(u.password, PW);
  assert.equal(u.hostname, "ep-shiny.ap-southeast-2.aws.neon.tech");
  assert.equal(u.pathname, "/neondb");
  assert.equal(u.search, "?sslmode=require");
  assert.ok(!u.toString().includes("prod-secret"));
  assert.throws(() => backupConnectionString("mysql://x/y", PW), /not a postgres/);
});

test("backup password: only 32 to 128 letters and digits (nothing that could break out of the SQL literal)", () => {
  for (const bad of ["", "short", "a".repeat(31), "a".repeat(129), `${"a".repeat(32)}'; DROP TABLE x; --`, `${"a".repeat(31)} `, `${"a".repeat(31)}$`]) {
    assert.throws(() => backupRoleStatements(bad), /32 to 128 letters and digits/, bad);
  }
  assert.ok(!backupRoleStatementsForPrint().join("\n").includes("xxxxxxxx"));
  assert.match(backupRoleStatementsForPrint()[0], /PASSWORD '<SCRAM-SHA-256 verifier/);
});

function backupEnv() {
  const dir = mkdtempSync(path.join(tmpdir(), "ops-"));
  return { file: path.join(dir, "url"), env: { POSTGRES_URL: PROD_URL, BACKUP_ROLE_PASSWORD: PW, BACKUP_URL_FILE: path.join(dir, "url") } };
}
const GOOD_PROOF = { who: "backup_ro", bypassrls: true, read_only: "on", can_create_in_public: false, can_create_in_database: false };
const goodLogin = () => ({ connect: async () => mockClient([[/current_user AS who/, [GOOD_PROOF]]]) });

test("backup-role dry run: SQL printed without the password, whether it exists is read, nothing written, no file", async () => {
  const { file, env } = backupEnv();
  const client = mockClient();
  const o = collect();
  await runOperation({ operation: "backup-role", apply: false, client, env, out: o.out });
  assert.match(o.text(), /CREATE ROLE backup_ro LOGIN BYPASSRLS PASSWORD '<SCRAM-SHA-256 verifier/);
  assert.match(o.text(), /backup_ro does not exist yet/);
  assert.ok(!o.text().includes(PW));
  assert.equal(writes(client.log).length, 0);
  assert.ok(!existsSync(file));
});

test("backup-role apply: creates the role in one transaction, proves the login, writes a private file; the password and url are never printed", async () => {
  const { file, env } = backupEnv();
  const client = mockClient();
  const o = collect();
  const connected = [];
  await runOperation({
    operation: "backup-role",
    apply: true,
    confirm: "backup-role",
    client,
    env,
    out: o.out,
    connect: async (url) => (connected.push(url), (await goodLogin().connect())),
  });
  const w = writes(client.log);
  assert.match(w[0], /^CREATE ROLE backup_ro LOGIN BYPASSRLS PASSWORD 'SCRAM-SHA-256\$4096:[^']+'$/);
  assert.deepEqual(w.slice(1), backupRoleStatements(PW).slice(1));
  assert.ok(client.log.includes("BEGIN") && client.log.at(-1) === "COMMIT");
  assert.equal(connected.length, 1);
  assert.equal(new URL(connected[0]).username, "backup_ro");
  const text = o.text();
  assert.ok(!text.includes(PW) && !text.includes("prod-secret") && !text.includes("postgresql://"));
  assert.match(text, /Login check: backup_ro logs in, BYPASSRLS = true, default_transaction_read_only = on/);
  assert.equal(readFileSync(file, "utf8"), connected[0]);
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test("backup-role apply refuses when backup_ro already exists, and changes nothing", async () => {
  const { file, env } = backupEnv();
  const client = mockClient([[/FROM pg_roles WHERE rolname = 'backup_ro'/, [{ "?column?": 1 }]]]);
  await assert.rejects(runOperation({ operation: "backup-role", apply: true, confirm: "backup-role", client, env, ...goodLogin(), out() {} }), /already exists/);
  assert.equal(writes(client.log).length, 0);
  assert.ok(!existsSync(file));
});

test("backup-role apply: a failed create is rolled back and the error does not carry the password", async () => {
  const { file, env } = backupEnv();
  const client = mockClient([[/^CREATE ROLE/, new Error(`syntax error near '${PW}'\nDETAIL: more`)]]);
  const o = collect();
  await assert.rejects(runOperation({ operation: "backup-role", apply: true, confirm: "backup-role", client, env, ...goodLogin(), out: o.out }), (err) => {
    assert.match(err.message, /rolled back/);
    assert.ok(!err.message.includes(PW));
    return true;
  });
  assert.equal(client.log.at(-1), "ROLLBACK");
  assert.ok(!existsSync(file));
});

test("backup-role apply: a login that is not BYPASSRLS and read-only removes the role again and writes no file", async () => {
  for (const proof of [{ ...GOOD_PROOF, bypassrls: false }, { ...GOOD_PROOF, read_only: "off" }, { ...GOOD_PROOF, can_create_in_public: true }, { ...GOOD_PROOF, can_create_in_database: true }]) {
    const { file, env } = backupEnv();
    const client = mockClient();
    const o = collect();
    await assert.rejects(
      runOperation({ operation: "backup-role", apply: true, confirm: "backup-role", client, env, connect: async () => mockClient([[/current_user AS who/, [proof]]]), out: o.out }),
      /removed again/,
    );
    assert.ok(client.log.includes("DROP ROLE backup_ro"));
    assert.ok(!existsSync(file));
    assert.ok(!o.text().includes(PW));
  }
});

test("backup-role apply: a login that cannot connect leaves nothing behind either (and the error hides the password)", async () => {
  const { file, env } = backupEnv();
  const client = mockClient();
  const o = collect();
  await assert.rejects(
    runOperation({ operation: "backup-role", apply: true, confirm: "backup-role", client, env, connect: async () => ({ connect: async () => { throw new Error(`password authentication failed for ${PW}`); }, end: async () => {} }), out: o.out }),
    /removed again/,
  );
  assert.ok(client.log.includes("DROP ROLE backup_ro"));
  assert.ok(!existsSync(file));
  assert.ok(!o.text().includes(PW));
});

test("table formats rows, nulls and dates, and the empty case", () => {
  assert.equal(table([], "none"), "none");
  const t = table([{ a: 1, b: null, c: new Date("2026-12-01T00:00:00Z") }, { a: 22, b: "x", c: "y" }]);
  assert.deepEqual(t.split("\n").map((l) => l.split(/\s{2,}/)), [["a", "b", "c"], ["-".repeat(2), "-".repeat(1), "-".repeat(24)], ["1", "2026-12-01T00:00:00.000Z"], ["22", "x", "y"]]);
});

test("scramVerifier matches RFC 7677's example (user/pencil, salt W22ZaJ0SNY7soEsUEjb6gQ==, 4096 iterations)", () => {
  const v = scramVerifier("pencil", Buffer.from("W22ZaJ0SNY7soEsUEjb6gQ==", "base64"), 4096);
  assert.equal(v, "SCRAM-SHA-256$4096:W22ZaJ0SNY7soEsUEjb6gQ==$WG5d8oPm3OtcPnkdi4Uo7BkeZkBFzpcXkuLmtbsT4qY=:wfPLwcE6nTWhTAmQ7tl2KeoiWGPlZqQxSrmfPwDl2dU=");
});
