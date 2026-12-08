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
  backupPasswordResetStatements,
  backupPasswordResetStatementsForPrint,
  GateError,
  MARKET_OFF_SQL,
  MARKET_ON_SQL,
  MARKET_ROWS_SQL,
  MARKET_TABLES_MISSING,
  MARKET_TABLES_SQL,
  OPERATIONS,
  DIRECTORY_LISTED_ON_SQL,
  POLLS_OFF_SQL,
  POLLS_ON_SQL,
  POLLS_ROWS_SQL,
  switchRowsOk,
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
  isNeonHost,
} from "./ops.mjs";

const PW = "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6";
const PROD_URL = "postgresql://neondb_owner:prod-secret@ep-shiny-pooler.ap-southeast-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require";

/** A client that records every statement; `answers` maps a regex to rows (or a function) for matching SQL. */
// What a healthy production answers to the preflight questions, unless a test says otherwise.
const BASE_ANSWERS = [
  [/\(rolsuper OR rolbypassrls\) AS ok/, [{ ok: true }]],
  [/^SELECT id FROM tenants WHERE slug/, [{ id: 1 }]],
  [/AS market_ready$/, [{ market_ready: true }]],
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
  for (const op of ["social-on", "social-off", "market-on", "market-off", "polls-on", "polls-off", "directory-listed-on", "backup-role", "backup-password-reset"]) {
    assert.equal(gate({ operation: op }), "dry-run");
    assert.equal(gate({ operation: op, apply: false, confirm: op }), "dry-run");
    assert.equal(gate({ operation: op, apply: true, confirm: op }), "apply");
    for (const bad of ["", "social", `${op} `, op.toUpperCase(), "check"]) {
      assert.throws(() => gate({ operation: op, apply: true, confirm: bad }), GateError, `${op} / ${bad}`);
    }
  }
  assert.throws(() => gate({ operation: "drop-everything", apply: true, confirm: "drop-everything" }), GateError);
  assert.deepEqual(OPERATIONS, ["check", "social-on", "social-off", "market-on", "market-off", "polls-on", "polls-off", "directory-listed-on", "backup-role", "backup-password-reset"]);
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
      "  AND (module_id = 'social'",
      "    OR (module_id = 'moderation' AND NOT EXISTS (",
      "      SELECT 1 FROM tenant_modules o WHERE o.tenant_id = tenant_modules.tenant_id AND o.module_id = 'marketplace' AND o.enabled)))",
    ].join("\n"),
  );
  // The Marketplace's switches: Social's, with 'marketplace' for 'social' (it requires moderation too).
  assert.equal(MARKET_ON_SQL, SOCIAL_ON_SQL.replace("ARRAY['moderation', 'social']", "ARRAY['marketplace', 'moderation']"));
  assert.equal(
    MARKET_OFF_SQL,
    [
      "UPDATE tenant_modules SET enabled = FALSE, updated_at = now()",
      "WHERE tenant_id = (SELECT id FROM tenants WHERE slug = 'three-wolves')",
      "  AND (module_id = 'marketplace'",
      "    OR (module_id = 'moderation' AND NOT EXISTS (",
      "      SELECT 1 FROM tenant_modules o WHERE o.tenant_id = tenant_modules.tenant_id AND o.module_id = 'social' AND o.enabled)))",
    ].join("\n"),
  );
  assert.match(MARKET_ROWS_SQL, /WHERE t\.slug = 'three-wolves' AND tm\.module_id IN \('marketplace', 'moderation', 'social'\)/);
  // Every switch names the club by slug only, and writes tenant_modules only.
  for (const sql of [SOCIAL_ON_SQL, SOCIAL_OFF_SQL, MARKET_ON_SQL, MARKET_OFF_SQL]) {
    assert.match(sql, /slug = 'three-wolves'/);
    assert.doesNotMatch(sql, /\b(DELETE|DROP|ALTER|GRANT|TRUNCATE)\b/);
    assert.deepEqual([...sql.matchAll(/^(?:INSERT INTO|UPDATE) (\w+)/gm)].map((m) => m[1]), ["tenant_modules"]);
  }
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

for (const [operation, sql, wantEnabled, module] of [
  ["social-on", SOCIAL_ON_SQL, true, "social"],
  ["social-off", SOCIAL_OFF_SQL, false, "social"],
  ["market-on", MARKET_ON_SQL, true, "marketplace"],
  ["market-off", MARKET_OFF_SQL, false, "marketplace"],
]) {
  test(`${operation}: a dry run prints the SQL and the rows, and changes nothing`, async () => {
    const client = mockClient([[/FROM tenant_modules tm/, [{ tenant_id: 1, slug: "three-wolves", module_id: module, enabled: !wantEnabled }]]]);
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
      { tenant_id: 1, slug: "three-wolves", module_id: module, enabled: written ? wantEnabled : !wantEnabled },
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
      [/FROM tenant_modules tm/, [{ tenant_id: 1, slug: "three-wolves", module_id: module, enabled: !wantEnabled }]],
    ]);
    await assert.rejects(runOperation({ operation, apply: true, confirm: operation, client, out() {} }), /rolled back/);
    assert.equal(client.log.at(-1), "ROLLBACK");
    assert.ok(!client.log.includes("COMMIT"));
  });

  test(`${operation}: apply rolls back when only the module's row ends up right and moderation doesn't`, async () => {
    let written = false;
    const client = mockClient([
      [/^(INSERT|UPDATE)/, () => ((written = true), { rows: [], rowCount: 1 })],
      [
        /FROM tenant_modules tm/,
        () => [
          { tenant_id: 1, slug: "three-wolves", module_id: "moderation", enabled: !wantEnabled },
          { tenant_id: 1, slug: "three-wolves", module_id: module, enabled: written ? wantEnabled : !wantEnabled },
        ],
      ],
    ]);
    await assert.rejects(runOperation({ operation, apply: true, confirm: operation, client, out() {} }), /rolled back/);
    assert.equal(client.log.at(-1), "ROLLBACK");
    assert.ok(!client.log.includes("COMMIT"));
  });
}

// One club with Social and the Marketplace both on: switching either off keeps the club's report desk (moderation) for the other.
const MARKETPLACE_ROW = /FROM tenant_modules m\nJOIN tenants t ON t\.id = m\.tenant_id\nWHERE t\.slug = 'three-wolves' AND m\.module_id = 'marketplace'$/;
for (const [operation, module, other] of [
  ["social-off", "social", "marketplace"],
  ["market-off", "marketplace", "social"],
]) {
  test(`${operation}: with ${other} on, ${module} goes off and moderation stays on; a lock 'on' on moderation then doesn't stop it`, async () => {
    let written = false;
    const rows = () => [
      ...(other === "social" ? [{ tenant_id: 1, slug: "three-wolves", module_id: "social", enabled: true }] : []),
      { tenant_id: 1, slug: "three-wolves", module_id: "moderation", enabled: true, locked: "on" },
      { tenant_id: 1, slug: "three-wolves", module_id: module, enabled: !written },
    ];
    const answers = [
      [/^(INSERT|UPDATE)/, () => ((written = true), { rows: [], rowCount: 1 })],
      [MARKETPLACE_ROW, [{ enabled: true }]],
      [/FROM tenant_modules tm/, () => rows()],
    ];
    const client = mockClient(answers);
    const o = collect();
    await runOperation({ operation, apply: true, confirm: operation, client, out: o.out });
    assert.equal(client.log.at(-1), "COMMIT");
    assert.match(o.text(), new RegExp(`moderation stays on: the club's ${other} row is on`));
    if (operation === "social-off") assert.ok(client.log.some((x) => MARKETPLACE_ROW.test(x)), "social-off reads the Marketplace's row");
    const dry = collect();
    written = false;
    await runOperation({ operation, client: mockClient(answers), out: dry.out });
    assert.match(dry.text(), /moderation would stay on/);
    assert.doesNotMatch(dry.text(), /NOTE: a row is locked/);
  });

  test(`${operation}: with ${other} on, apply refuses when moderation was turned off anyway`, async () => {
    let written = false;
    const client = mockClient([
      [/^(INSERT|UPDATE)/, () => ((written = true), { rows: [], rowCount: 2 })],
      [MARKETPLACE_ROW, [{ enabled: true }]],
      [
        /FROM tenant_modules tm/,
        () => [
          ...(other === "social" ? [{ tenant_id: 1, slug: "three-wolves", module_id: "social", enabled: true }] : []),
          { tenant_id: 1, slug: "three-wolves", module_id: "moderation", enabled: !written },
          { tenant_id: 1, slug: "three-wolves", module_id: module, enabled: !written },
        ],
      ],
    ]);
    await assert.rejects(runOperation({ operation, apply: true, confirm: operation, client, out() {} }), /moderation to stay on/);
    assert.equal(client.log.at(-1), "ROLLBACK");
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

for (const operation of ["social-on", "social-off", "market-on", "market-off", "polls-on", "polls-off"]) {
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

test("a locked row stops the switch: social-on and market-on refuse a row locked off, social-off and market-off a row locked on", async () => {
  for (const [operation, locked, module] of [
    ["social-on", "off", "social"],
    ["social-off", "on", "social"],
    ["market-on", "off", "marketplace"],
    ["market-off", "on", "marketplace"],
  ]) {
    const client = mockClient([[/FROM tenant_modules tm/, [{ module_id: module, enabled: operation.endsWith("-off"), locked }]]]);
    await assert.rejects(runOperation({ operation, apply: true, confirm: operation, client, out() {} }), new RegExp(`locked '${locked}'`));
    assert.equal(writes(client.log).length, 0);
    assert.equal(client.log.at(-1), "ROLLBACK");
  }
  assert.match(SOCIAL_ROWS_SQL, /tm\.locked/);
  assert.match(MARKET_ROWS_SQL, /tm\.locked/);
});

test("market-off with no rows at all is a success that says so, after the role and club checks", async () => {
  const client = mockClient();
  const o = collect();
  await runOperation({ operation: "market-off", apply: true, confirm: "market-off", client, out: o.out });
  assert.match(o.text(), /^0 rows: nothing was on$/m);
  assert.equal(client.log.at(-1), "COMMIT");
  assert.deepEqual(writes(client.log), []);
  assert.match(o.text(), /The Vercel MARKET_PILOT_TENANTS setting is separate/);
  const iRole = client.log.findIndex((x) => /rolsuper OR rolbypassrls/.test(x));
  const iTenant = client.log.findIndex((x) => /^SELECT id FROM tenants WHERE slug/.test(x));
  const iRows = client.log.findIndex((x) => /FROM tenant_modules tm/.test(x));
  assert.ok(iRole > 0 && iTenant > iRole && iRows > iTenant);
});

test("market-on refuses while the Marketplace's tables are missing (migrations 0031–0035 not applied): no write, and the dry run says so", async () => {
  const missing = [[/AS market_ready$/, [{ market_ready: false }]]];
  const client = mockClient(missing);
  await assert.rejects(runOperation({ operation: "market-on", apply: true, confirm: "market-on", client, out() {} }), (err) => err.message.startsWith(MARKET_TABLES_MISSING) && /rolled back, nothing changed/.test(err.message));
  assert.deepEqual(writes(client.log), []);
  assert.equal(client.log.at(-1), "ROLLBACK");
  assert.equal(MARKET_TABLES_MISSING, "Marketplace tables missing: apply migrations 0031–0035 first");
  const dry = collect();
  await runOperation({ operation: "market-on", client: mockClient(missing), out: dry.out });
  assert.match(dry.text(), /tables \(migrations 0031–0035\) are there: NO \(apply would refuse: Marketplace tables missing/);
  // The check is the schema's, read only: every table of 0031, 0032's notices, 0031's function and 0035's columns.
  for (const t of ["market_members", "market_listings", "market_listing_photos", "market_questions", "market_commitments", "market_contact_reveals", "market_notices"]) assert.ok(MARKET_TABLES_SQL.includes(`to_regclass('public.${t}')`), t);
  assert.match(MARKET_TABLES_SQL, /to_regprocedure\('public\.market_clubs_of\(integer\)'\)/);
  assert.match(MARKET_TABLES_SQL, /column_name = 'terms_changed_at'/);
  assert.match(MARKET_TABLES_SQL, /column_name = 'blocked_via'/);
  assert.doesNotMatch(MARKET_TABLES_SQL, /\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b/);
  // The other switches don't ask (Social's tables are older; market-off writes tenant_modules only).
  for (const operation of ["social-on", "social-off", "market-off"]) {
    const c = mockClient(missing);
    await runOperation({ operation, client: c, out() {} });
    assert.ok(!c.log.some((x) => /market_ready/.test(x)), operation);
  }
});

test("a dry run of market-on shows the preflight and the club's rows (Social's too)", async () => {
  const o = collect();
  await runOperation({
    operation: "market-on",
    client: mockClient([[/FROM tenant_modules tm/, [{ tenant_id: 1, slug: "three-wolves", module_id: "social", enabled: true }]]]),
    out: o.out,
  });
  assert.match(o.text(), /Preflight: the role is a superuser or BYPASSRLS: yes; the club 'three-wolves' exists: yes/);
  assert.match(o.text(), /three-wolves +social +true/);
  assert.ok(o.text().includes(MARKET_ON_SQL));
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
  assert.match(o.text(), /PASSWORD '<a random password made in the job/);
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
  assert.match(backupRoleStatementsForPrint()[0], /PASSWORD '<a random password made in the job/);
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
  assert.match(o.text(), /CREATE ROLE backup_ro LOGIN BYPASSRLS PASSWORD '<a random password made in the job/);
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
  // PROD_URL is a Neon host, and Neon takes only plain passwords: sent to the server, never printed.
  assert.equal(w[0], `CREATE ROLE backup_ro LOGIN BYPASSRLS PASSWORD '${PW}'`);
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

// ---- backup-password-reset
const NOW = [/FROM pg_roles b WHERE b\.rolname = 'backup_ro'/, [{ rolname: "backup_ro", rolcanlogin: true, rolbypassrls: true, rolsuper: false, connection_limit: -1, default_read_only: true, reads_all_data: true, can_create_in_public: false, can_create_in_database: false }]];
const FACTS = [/AS has_admin_on_backup_ro/, [{ role_name: "neondb_owner", rolsuper: false, rolcreaterole: true, has_admin_on_backup_ro: true, roles_with_admin_on_backup_ro: "neondb_owner" }]];
const CLEAN = { rolcanlogin: true, rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolreplication: false, rolbypassrls: true, member_of: ["pg_read_all_data"], non_select_table_grants: 0, non_select_column_grants: 0, non_usage_schema_grants: 0, owned_objects: 0, can_create_in_public: false, can_create_in_database: false };
const AUDIT = [/AS non_select_table_grants/, [CLEAN]];
const resetArgs =(extra = {}) => ({ operation: "backup-password-reset", apply: true, confirm: "backup-password-reset", ...extra });

test("backup-password-reset: the SQL is the password verifier, the connection limit and the read-only default, nothing else", () => {
  const st = backupPasswordResetStatements(PW, Buffer.alloc(16, 3));
  assert.equal(st[0], `ALTER ROLE backup_ro PASSWORD '${scramVerifier(PW, Buffer.alloc(16, 3))}'`);
  assert.deepEqual(st.slice(1), ["ALTER ROLE backup_ro CONNECTION LIMIT 3", "ALTER ROLE backup_ro SET default_transaction_read_only = on"]);
  assert.ok(!st.join("\n").includes(PW));
  assert.ok(!/BYPASSRLS|GRANT|REVOKE|DROP|CREATE/i.test(st.join("\n")));
  assert.match(backupPasswordResetStatementsForPrint()[0], /PASSWORD '<a random password made in the job/);
  assert.throws(() => backupPasswordResetStatements("short"), /32 to 128/);
});

test("backup-password-reset: refuses when backup_ro does not exist (dry run says so, apply throws), and changes nothing", async () => {
  const { env } = backupEnv();
  const dry = collect();
  await runOperation({ operation: "backup-password-reset", client: mockClient(), env, out: dry.out });
  assert.match(dry.text(), /backup_ro does not exist: there is nothing to reset/);
  const client = mockClient();
  await assert.rejects(runOperation({ ...resetArgs(), client, env, ...goodLogin(), out() {} }), /does not exist; refusing/);
  assert.equal(writes(client.log).length, 0);
  assert.ok(!existsSync(env.BACKUP_URL_FILE));
});

test("backup-password-reset: dry run shows the role's flags and who can alter it, and changes nothing", async () => {
  const { env } = backupEnv();
  const client = mockClient([AUDIT, NOW, FACTS]);
  const o = collect();
  await runOperation({ operation: "backup-password-reset", client, env, out: o.out });
  assert.match(o.text(), /rolcanlogin +rolbypassrls/);
  assert.match(o.text(), /connection_limit/);
  assert.match(o.text(), /Can neondb_owner alter it\? superuser: false; CREATEROLE: true; has ADMIN on backup_ro: true; roles with ADMIN on backup_ro: neondb_owner\. Looks possible/);
  assert.match(o.text(), /old password, if anyone has it, stops working immediately/);
  assert.match(o.text(), /Dry run: nothing was changed/);
  assert.equal(writes(client.log).length, 0);
  assert.ok(!client.log.includes("COMMIT"));
  const weak = collect();
  await runOperation({ operation: "backup-password-reset", env, out: weak.out, client: mockClient([NOW, [/AS has_admin_on_backup_ro/, [{ role_name: "x", rolsuper: false, rolcreaterole: true, has_admin_on_backup_ro: false, roles_with_admin_on_backup_ro: null }]]]) });
  assert.match(weak.text(), /Postgres may refuse/);
});

test("backup-password-reset: apply alters only the password, limit and default in one transaction, proves the login, writes a private file, never prints the password", async () => {
  const { file, env } = backupEnv();
  const client = mockClient([AUDIT, NOW, FACTS]);
  const o = collect();
  const connected = [];
  await runOperation({ ...resetArgs(), client, env, out: o.out, connect: async (url) => (connected.push(url), await goodLogin().connect()) });
  const w = writes(client.log);
  // PROD_URL is a Neon host, and Neon takes only plain passwords: sent to the server, never printed.
  assert.equal(w[0], `ALTER ROLE backup_ro PASSWORD '${PW}'`);
  assert.deepEqual(w.slice(1), ["ALTER ROLE backup_ro CONNECTION LIMIT 3", "ALTER ROLE backup_ro SET default_transaction_read_only = on"]);
  assert.equal(client.log.at(-1), "COMMIT");
  assert.ok(!client.log.some((x) => /DROP|GRANT|BYPASSRLS/.test(x)));
  assert.deepEqual(client.log.filter((x) => x.includes(PW)), [w[0]], "the password is only in the one ALTER sent to the server");
  assert.equal(new URL(connected[0]).username, "backup_ro");
  assert.ok(!o.text().includes(PW) && !o.text().includes("postgresql://"));
  assert.equal(readFileSync(file, "utf8"), connected[0]);
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test("backup-password-reset: a failed proof keeps the role (no DROP), writes no file, and says so", async () => {
  for (const proof of [{ ...GOOD_PROOF, bypassrls: false }, { ...GOOD_PROOF, read_only: "off" }, { ...GOOD_PROOF, can_create_in_public: true }, { ...GOOD_PROOF, can_create_in_database: true }, { error: `password authentication failed for ${PW}` }]) {
    const { file, env } = backupEnv();
    const client = mockClient([AUDIT, NOW, FACTS]);
    const o = collect();
    const connect = proof.error ? async () => ({ connect: async () => { throw new Error(proof.error); }, end: async () => {} }) : async () => mockClient([[/current_user AS who/, [proof]]]);
    await assert.rejects(runOperation({ ...resetArgs(), client, env, connect, out: o.out }), /no connection string was written/);
    assert.ok(!client.log.some((x) => /DROP/.test(x)), "the role existed before: never dropped");
    assert.ok(!existsSync(file));
    assert.match(o.text(), /backup_ro was NOT removed/);
    assert.ok(!o.text().includes(PW));
  }
});

test("backup-password-reset: a failed ALTER is rolled back, nothing is written, and the error hides the password", async () => {
  const { file, env } = backupEnv();
  const client = mockClient([AUDIT, NOW, FACTS, [/^ALTER ROLE backup_ro PASSWORD/, new Error(`permission denied ${PW}\nDETAIL`)]]);
  await assert.rejects(runOperation({ ...resetArgs(), client, env, ...goodLogin(), out() {} }), (err) => /rolled back/.test(err.message) && !err.message.includes(PW));
  assert.equal(client.log.at(-1), "ROLLBACK");
  assert.ok(!existsSync(file));
});

test("backup-password-reset: gating needs apply and the exact confirm; a wrong confirm runs no statement", async () => {
  const client = mockClient([AUDIT, NOW, FACTS]);
  await assert.rejects(runOperation({ ...resetArgs({ confirm: "backup-role" }), client, out() {} }), GateError);
  assert.equal(client.log.length, 0);
});

const DIRTY = [
  ["cannot log in", { rolcanlogin: false }, /cannot log in/],
  ["superuser", { rolsuper: true }, /SUPERUSER/],
  ["createrole", { rolcreaterole: true }, /CREATEROLE/],
  ["createdb", { rolcreatedb: true }, /CREATEDB/],
  ["replication", { rolreplication: true }, /REPLICATION/],
  ["no bypassrls", { rolbypassrls: false }, /does not have BYPASSRLS/],
  ["extra role (neon_superuser)", { member_of: ["neon_superuser", "pg_read_all_data"] }, /neon_superuser, pg_read_all_data\] instead of exactly/],
  ["no pg_read_all_data", { member_of: [] }, /member of \[nothing\]/],
  ["a different single role", { member_of: ["pg_monitor"] }, /\[pg_monitor\]/],
  ["table write grant", { non_select_table_grants: 2 }, /2 table privilege/],
  ["column write grant", { non_select_column_grants: 1 }, /1 column privilege/],
  ["schema CREATE grant", { non_usage_schema_grants: 1 }, /1 schema privilege/],
  ["owns objects", { owned_objects: 3 }, /owns 3 object/],
  ["create in public", { can_create_in_public: true }, /CREATE in schema public/],
  ["create in database", { can_create_in_database: true }, /CREATE in the database/],
];

for (const [label, change, re] of DIRTY) {
  test(`backup-password-reset: ${label} alone makes apply refuse with zero writes and a fix, and the dry run says so`, async () => {
    const dirty = [/AS non_select_table_grants/, [{ ...CLEAN, ...change }]];
    const { file, env } = backupEnv();
    const client = mockClient([dirty, NOW, FACTS]);
    await assert.rejects(runOperation({ ...resetArgs(), client, env, ...goodLogin(), out() {} }), (err) => re.test(err.message) && /Nothing was changed/.test(err.message) && /DROP ROLE backup_ro/.test(err.message) && /backup-role/.test(err.message));
    assert.equal(client.log.includes("BEGIN"), false);
    assert.equal(writes(client.log).length, 0);
    assert.ok(!existsSync(file));
    const o = collect();
    await runOperation({ operation: "backup-password-reset", client: mockClient([dirty, NOW, FACTS]), env, out: o.out });
    assert.match(o.text(), re);
    assert.match(o.text(), /NOT a clean backup login/);
    assert.match(o.text(), /Apply would refuse/);
  });
}

test("backup-password-reset: a clean role is reported as clean, and the audit also shows in check", async () => {
  const o = collect();
  await runOperation({ operation: "backup-password-reset", client: mockClient([AUDIT, NOW, FACTS]), env: backupEnv().env, out: o.out });
  assert.match(o.text(), /backup_ro is a clean read-only backup login/);
  assert.match(o.text(), /member_of/);
  const c = collect();
  await runOperation({ operation: "check", client: mockClient([AUDIT]), out: c.out });
  assert.match(c.text(), /== backup_ro privileges audit/);
  assert.match(c.text(), /backup_ro is a clean read-only backup login\./);
  const d = collect();
  await runOperation({ operation: "check", client: mockClient([[/AS non_select_table_grants/, [{ ...CLEAN, member_of: ["neon_superuser", "pg_read_all_data"] }]]]), out: d.out });
  assert.match(d.text(), /WARNING: backup_ro is not a clean read-only backup login: .*neon_superuser/);
  assert.match(CHECK_QUERIES.map((x) => x.sql).join("\n"), /aclexplode\(c\.relacl\)[\s\S]*aclexplode\(x\.attacl\)[\s\S]*aclexplode\(n\.nspacl\)/);
});

test("backup-password-reset: 'run again' only for a login error; a property failure names the property and points to check", async () => {
  const { env } = backupEnv();
  const loginError = collect();
  await assert.rejects(runOperation({ ...resetArgs(), client: mockClient([AUDIT, NOW, FACTS]), env, connect: async () => ({ connect: async () => { throw new Error("connection refused"); }, end: async () => {} }), out: loginError.out }), /run backup-password-reset again/);
  const prop = collect();
  await assert.rejects(
    runOperation({ ...resetArgs(), client: mockClient([AUDIT, NOW, FACTS]), env: backupEnv().env, connect: async () => mockClient([[/current_user AS who/, [{ ...GOOD_PROOF, can_create_in_public: true, read_only: "off" }]]]), out: prop.out }),
    (err) => /can CREATE in public; |default_transaction_read_only is not on/.test(err.message) && /Run check/.test(err.message) && !/run backup-password-reset again/.test(err.message),
  );
  assert.match(prop.text(), /Login check FAILED: default_transaction_read_only is not on; can CREATE in public/);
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

test("on Neon the password goes in plain form (Neon refuses verifiers), elsewhere as a SCRAM verifier; never printed", () => {
  assert.equal(isNeonHost("postgresql://u:p@ep-shiny-rain-a76n3kg6.ap-southeast-2.aws.neon.tech/neondb?sslmode=require"), true);
  assert.equal(isNeonHost("postgres://postgres:postgres@localhost:5432/x"), false);
  assert.equal(isNeonHost("not a url"), false);
  assert.equal(isNeonHost("postgres://u:p@evil.neon.tech.example.com/x"), false);
  const plain = backupPasswordResetStatements(PW, undefined, { plaintext: true });
  assert.equal(plain[0], `ALTER ROLE backup_ro PASSWORD '${PW}'`);
  const created = backupRoleStatements(PW, undefined, { plaintext: true });
  assert.equal(created[0], `CREATE ROLE backup_ro LOGIN BYPASSRLS PASSWORD '${PW}'`);
  assert.match(backupPasswordResetStatements(PW, Buffer.alloc(16, 3))[0], /PASSWORD 'SCRAM-SHA-256\$4096:/);
  for (const st of [...backupPasswordResetStatementsForPrint(), ...backupRoleStatementsForPrint()]) assert.ok(!st.includes(PW));
});

test("polls-on and polls-off touch the club's polls row only: no moderation, no other module", () => {
  for (const sql of [POLLS_ON_SQL, POLLS_OFF_SQL, POLLS_ROWS_SQL]) {
    assert.match(sql, /three-wolves/);
    assert.match(sql, /polls/);
    assert.doesNotMatch(sql, /moderation|social|marketplace/);
  }
  assert.match(POLLS_ON_SQL, /^INSERT INTO tenant_modules/);
  assert.match(POLLS_OFF_SQL, /^UPDATE tenant_modules SET enabled = FALSE/);
  assert.equal(switchRowsOk("polls-on", [{ module_id: "polls", enabled: true }], false), true);
  assert.equal(switchRowsOk("polls-on", [], false), false);
  assert.equal(switchRowsOk("polls-off", [{ module_id: "polls", enabled: false }], false), true);
  assert.equal(switchRowsOk("polls-off", [{ module_id: "polls", enabled: true }], false), false);
});

test("polls-off with no rows at all is a success that says so, and names POLLS_PILOT_TENANTS", async () => {
  const client = mockClient();
  const o = collect();
  await runOperation({ operation: "polls-off", apply: true, confirm: "polls-off", client, out: o.out });
  assert.match(o.text(), /^0 rows: nothing was on$/m);
  assert.equal(client.log.at(-1), "COMMIT");
  assert.deepEqual(writes(client.log), []);
  assert.match(o.text(), /The Vercel POLLS_PILOT_TENANTS setting is separate/);
});

test("directory-listed-on writes only theme.directory.listed, for the club, and never for a private club", async () => {
  assert.match(DIRECTORY_LISTED_ON_SQL, /three-wolves/);
  assert.match(DIRECTORY_LISTED_ON_SQL, /\{"listed": true\}/);
  assert.match(DIRECTORY_LISTED_ON_SQL, /<> 'private'/);
  const dry = mockClient([[/FROM tenants WHERE slug = 'three-wolves'/, [{ slug: "three-wolves", privacy: "public", listed: null }]]]);
  const o1 = collect();
  await runOperation({ operation: "directory-listed-on", client: dry, out: o1.out });
  assert.deepEqual(writes(dry.log), []);
  assert.match(o1.text(), /Dry run: nothing was changed/);
  let listed = null;
  const live = mockClient([[/^UPDATE tenants SET theme/, () => { listed = "true"; return { rows: [], rowCount: 1 }; }], [/FROM tenants WHERE slug = 'three-wolves'/, () => [{ slug: "three-wolves", privacy: "public", listed }]]]);
  const o2 = collect();
  await runOperation({ operation: "directory-listed-on", apply: true, confirm: "directory-listed-on", client: live, out: o2.out });
  assert.equal(live.log.at(-1), "COMMIT");
  assert.equal(writes(live.log).length, 1);
  const priv = mockClient([[/FROM tenants WHERE slug = 'three-wolves'/, [{ slug: "three-wolves", privacy: "private", listed: null }]]]);
  await assert.rejects(runOperation({ operation: "directory-listed-on", apply: true, confirm: "directory-listed-on", client: priv, out: collect().out }), /private/);
  assert.equal(priv.log.at(-1), "ROLLBACK");
  assert.deepEqual(writes(priv.log), []);
});
