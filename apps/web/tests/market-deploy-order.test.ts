// The Marketplace's migrations (0031–0035) go to production BEFORE the code
// that reads them is deployed (docs/plans/phase-3-runbook.md 13.4b). This
// pins what holds on a database still at 0030, as production is until then:
// - the production workflow's market-on refuses ("Marketplace tables
//   missing: apply migrations 0031–0035 first") and writes nothing; its dry
//   run says so;
// - with the Marketplace off on the deployment, its access check (asked by
//   marketGate, market.me and moderationGate) answers module_off without
//   touching a market_* table, so it doesn't fail there;
// then, migrated to 0035: market-on goes through, and 0033's two target-type
// checks (added NOT VALID, then validated) are valid constraints.
// Needs Postgres (DATA_GUARD_TEST_URL's server); CI sets DATA_GUARD_REQUIRE_DB=1.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";
import { MARKET_TABLES_MISSING, runOperation } from "../scripts/db/ops.mjs";
import { marketAccess } from "../lib/marketplace/members.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `market_deploy_order_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");

describe("the Marketplace's migrations come before its code: a database at 0030", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  let admin: pg.Client;
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;

  before(async () => {
    assert.ok(BASE_URL, "DATA_GUARD_TEST_URL must be set (DATA_GUARD_REQUIRE_DB=1)");
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await root.query(`CREATE DATABASE ${NAME}`);
    await root.end();
    admin = new pg.Client({ connectionString: urlFor(NAME) });
    await admin.connect();
    await migrate(admin, { log: () => {}, to: "0030" });
    await admin.query(SEED);
  });
  after(async () => {
    await admin?.end();
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await root.end();
  });

  test("at 0030: market-on refuses with nothing written, and its dry run says why", async () => {
    assert.equal((await rows(`SELECT to_regclass('public.market_members') AS t`))[0].t, null, "the database is at 0030");
    const out: string[] = [];
    await runOperation({ operation: "market-on", client: admin, out: (s = "") => out.push(String(s)) });
    assert.match(out.join("\n"), /tables \(migrations 0031–0035\) are there: NO \(apply would refuse: Marketplace tables missing/);
    await assert.rejects(runOperation({ operation: "market-on", apply: true, confirm: "market-on", client: admin, out() {} }), (e: Error) => e.message.startsWith(MARKET_TABLES_MISSING));
    assert.deepEqual(await rows(`SELECT module_id FROM tenant_modules WHERE module_id IN ('marketplace', 'moderation')`), []);
    // Social's switch doesn't depend on them.
    await runOperation({ operation: "social-on", apply: true, confirm: "social-on", client: admin, out() {} });
    await runOperation({ operation: "social-off", apply: true, confirm: "social-off", client: admin, out() {} });
  });

  test("at 0030: with the Marketplace off, its access check reads no market_* table; switched on, it would", async () => {
    for (const env of [{ VERCEL_ENV: "production" }, { VERCEL_ENV: "production", MARKET_AVAILABILITY: "available" }, { NODE_ENV: "test" }]) {
      assert.deepEqual(await marketAccess(admin, 3, env), { ok: false, code: "module_off" }, JSON.stringify(env));
    }
    await assert.rejects(() => marketAccess(admin, 3, { VERCEL_ENV: "production", MARKET_PILOT_TENANTS: "1" }), /market_/);
  });

  test("migrated to 0035: market-on goes through, and 0033's two checks are valid", async () => {
    await migrate(admin, { log: () => {} });
    await runOperation({ operation: "market-on", apply: true, confirm: "market-on", client: admin, out() {} });
    assert.deepEqual(
      (await rows(`SELECT module_id, enabled FROM tenant_modules WHERE module_id IN ('marketplace', 'moderation') ORDER BY module_id`)).map((r) => [r.module_id, r.enabled]),
      [["marketplace", true], ["moderation", true]],
    );
    const checks = await rows(
      `SELECT conname, convalidated, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname IN ('content_reports_target_type_check', 'moderation_actions_target_type_check') ORDER BY conname`,
    );
    assert.deepEqual(checks.map((c) => [c.conname, c.convalidated]), [["content_reports_target_type_check", true], ["moderation_actions_target_type_check", true]]);
    for (const c of checks) for (const kind of ["answer", "arena_note", "pair_name", "avatar", "gallery_photo", "listing", "question"]) assert.ok(String(c.def).includes(`'${kind}'`), `${c.conname}: ${kind}`);
  });
});
