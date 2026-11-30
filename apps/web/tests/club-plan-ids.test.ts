// Migration 0021 (Track A step A2, the schema part): the schema no longer
// names Three Wolves' plans and day. Against a real Postgres built from the
// migrations. Made-up rows only.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `club_plan_ids_${process.pid}`;

describe("0021: any club's plan ids and days", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };

  before(async () => {
    assert.ok(BASE_URL, "DATA_GUARD_TEST_URL must be set (DATA_GUARD_REQUIRE_DB=1)");
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${NAME}`);
    await admin.end();
    c = new pg.Client({ connectionString: urlFor(NAME) });
    await c.connect();
    await migrate(c, { log: () => {} });
  });
  after(async () => {
    await c?.end();
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.end();
  });

  const plan = (id: string) => c.query(`INSERT INTO pricing_plans (plan_id, sort, tenant_id) VALUES ($1, 99, 1)`, [id]);

  test("Three Wolves' five plans are all still there, untouched", async () => {
    const { rows } = await c.query(`SELECT plan_id FROM pricing_plans WHERE tenant_id = 1 ORDER BY plan_id`);
    assert.deepEqual(rows.map((r) => r.plan_id), ["casual", "fridayMonthly", "fridayQuarterly", "wednesdayMonthly", "wednesdayQuarterly"]);
  });

  test("another club's plan ids are accepted; malformed ones still aren't", async () => {
    for (const id of ["tuesdayMonthly", "adult-term", "saturday2"]) await plan(id);
    for (const id of ["Monthly", "2-term", "adult term", "", "x;drop"]) {
      await assert.rejects(plan(id), /pricing_plans_plan_id_check|violates check constraint/, JSON.stringify(id));
    }
  });

  test("a membership has to say its day: there is no Friday by default", async () => {
    await assert.rejects(
      c.query(`INSERT INTO memberships (email, plan, status) VALUES ('nobody@plan.test', 'monthly', 'active')`),
      /null value in column "day"/,
    );
    await c.query(`INSERT INTO memberships (email, plan, status, day) VALUES ('tue@plan.test', 'monthly', 'active', 'tuesday')`);
    const { rows } = await c.query(`SELECT column_default FROM information_schema.columns WHERE table_name = 'memberships' AND column_name = 'day'`);
    assert.equal(rows[0].column_default, null);
  });
});
