// Migrations that run outside a transaction (scripts/db/migrate.mjs, first
// line "-- migrate: no-transaction"; today 0036_club_onboardings, whose
// indexes are built CONCURRENTLY):
// - refused through a pooled ("-pooler") connection, before anything runs;
// - on Postgres, a failed index build leaves an INVALID index; the
//   migration's last statement then fails the run and it is not recorded;
//   with the index dropped, running it again finishes and records it.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { loadMigrations, migrate, poolerProblem } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `notx_${process.pid}`;
const TAG = "0036_club_onboardings";

test("a no-transaction migration is refused through a pooled connection, with a plain message", () => {
  const migrations = loadMigrations();
  const notx = migrations.filter((m: { noTransaction: boolean }) => m.noTransaction);
  assert.deepEqual(notx.map((m: { tag: string }) => m.tag), [TAG], "the one no-transaction migration today");
  const pooled = "postgres://u:p@ep-shiny-rain-a76n3kg6-pooler.ap-southeast-2.aws.neon.tech/neondb?sslmode=require";
  const direct = pooled.replace("-pooler", "");
  assert.match(poolerProblem(pooled, notx) ?? "", /0036_club_onboardings must run outside a transaction, which a pooled connection \(ep-shiny-rain-a76n3kg6-pooler\.[^)]+\) can't do: use the database's direct connection string/);
  assert.equal(poolerProblem(direct, notx), null);
  assert.equal(poolerProblem(pooled, migrations.filter((m: { noTransaction: boolean }) => !m.noTransaction)), null, "ordinary migrations may use the pooler");
  assert.equal(poolerProblem(undefined, notx), null, "a test client with no URL");
});

describe("0036 on Postgres when an index build failed", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const recorded = async () => {
    const hash = loadMigrations().find((m: { tag: string }) => m.tag === TAG).hash;
    return (await c.query(`SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations WHERE hash = $1`, [hash])).rows[0].n;
  };

  before(async () => {
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${NAME}`);
    await admin.end();
    c = new pg.Client({ connectionString: urlFor(NAME) });
    await c.connect();
    await migrate(c, { log: () => {}, to: "0035" });
  });
  after(async () => {
    await c?.end();
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.end();
  });

  test("migrate refuses it through a pooler before running anything", async () => {
    await assert.rejects(migrate(c, { log: () => {}, url: "postgres://u:p@ep-x-pooler.example.neon.tech/db" }), /must run outside a transaction, which a pooled connection/);
    assert.equal(await recorded(), 0);
    assert.equal((await c.query(`SELECT to_regclass('public.club_onboardings') AS t`)).rows[0].t, null, "nothing ran");
  });

  test("an INVALID index fails the run, which is not recorded; dropped, the next run finishes", async () => {
    // A concurrent build that fails (a unique index over duplicate addresses) leaves an INVALID index of the migration's name.
    await c.query(`INSERT INTO waitlist (session_date, name, email) VALUES (NULL, 'A', 'same@x.example'), (NULL, 'B', 'same@x.example')`);
    await assert.rejects(c.query(`CREATE UNIQUE INDEX CONCURRENTLY waitlist_email_lower_idx ON waitlist (lower(trim(email)))`));
    assert.equal((await c.query(`SELECT i.indisvalid FROM pg_index i JOIN pg_class x ON x.oid = i.indexrelid WHERE x.relname = 'waitlist_email_lower_idx'`)).rows[0].indisvalid, false);

    await assert.rejects(migrate(c, { log: () => {} }), /Migration 0036_club_onboardings failed part way and was not recorded[\s\S]*missing or INVALID: waitlist_email_lower_idx/);
    assert.equal(await recorded(), 0, "not recorded with an index invalid");
    // The statements before the check stay (outside a transaction): the table and the other nine indexes.
    assert.notEqual((await c.query(`SELECT to_regclass('public.club_onboardings') AS t`)).rows[0].t, null);
    assert.equal((await c.query(`SELECT count(*)::int AS n FROM pg_index i JOIN pg_class x ON x.oid = i.indexrelid WHERE x.relname LIKE '%\\_email\\_lower\\_idx' AND i.indisvalid`)).rows[0].n, 9);

    await c.query(`DROP INDEX CONCURRENTLY waitlist_email_lower_idx`);
    // To 0036 itself: the migrations after it are pending too.
    assert.deepEqual(await migrate(c, { log: () => {}, to: "0036" }), [TAG]);
    assert.equal(await recorded(), 1);
    assert.equal((await c.query(`SELECT count(*)::int AS n FROM pg_index i JOIN pg_class x ON x.oid = i.indexrelid WHERE x.relname LIKE '%\\_email\\_lower\\_idx' AND i.indisvalid`)).rows[0].n, 10);
  });
});
