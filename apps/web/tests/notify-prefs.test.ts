// How a person is notified besides push: email and in-app messages (lib/notify-prefs.ts,
// migration notify_channels). Both are on until changed; only the person's own row is touched.
// Against a real Postgres.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";
import { getNotifyChannels, setNotifyChannels } from "../lib/notify-prefs.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `notify_channels_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");

describe("notify channels", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  // Seed accounts: 3 Mia, 4 Pete.
  const MIA = 3;
  const PETE = 4;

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
    await c.query(SEED);
  });
  after(async () => {
    await c?.end();
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.end();
  });
  beforeEach(async () => {
    await c.query(`DELETE FROM notify_channels`);
  });

  test("with nothing chosen both are on (email stays as it was)", async () => {
    assert.deepEqual(await getNotifyChannels(c, MIA), { email: true, inapp: true });
  });

  test("a change touches only the channel named, and only that person", async () => {
    assert.deepEqual(await setNotifyChannels(c, MIA, { email: false }), { ok: true, channels: { email: false, inapp: true } });
    assert.deepEqual(await setNotifyChannels(c, MIA, { inapp: false }), { ok: true, channels: { email: false, inapp: false } });
    assert.deepEqual(await setNotifyChannels(c, MIA, { email: true }), { ok: true, channels: { email: true, inapp: false } });
    assert.deepEqual(await getNotifyChannels(c, PETE), { email: true, inapp: true });
    assert.deepEqual(await setNotifyChannels(c, PETE, { inapp: false, email: false }), { ok: true, channels: { email: false, inapp: false } });
    assert.deepEqual(await getNotifyChannels(c, MIA), { email: true, inapp: false });
  });

  test("nothing, unknown names and non-booleans are refused and change nothing", async () => {
    for (const bad of [{}, { sms: true }, { email: "no" }, { email: null }, { email: false, extra: true }, { inapp: 0 }]) {
      assert.deepEqual(await setNotifyChannels(c, MIA, bad), { ok: false, code: "invalid" }, JSON.stringify(bad));
    }
    assert.equal((await c.query(`SELECT count(*)::int AS n FROM notify_channels`)).rows[0].n, 0);
  });
});
