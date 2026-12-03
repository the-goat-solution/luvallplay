// The app's own mobile number (the sunset plan's D3, parity gap G1):
// POST /api/v1/app/account/phone saves it as the website's details form does
// (/api/profile/details), against a real Postgres: a number that can be a
// mobile, or none; a changed number loses its confirmation; the same number
// keeps it; the sealed copy and its index follow (lib/pii/contact.ts); signed
// out and bad numbers are refused.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `app_phone_${process.pid}`;
const APP = "https://app.luvallplay.com";
const key = () => randomBytes(32).toString("base64");

describe("the app's mobile number", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  let database: typeof import("../lib/database.ts");
  let post: (request: Request) => Promise<Response>;
  let token: string;
  let id: number;
  const KEYS = ["DATABASE_DRIVER", "POSTGRES_URL", "VERCEL_ENV", "CONTACT_KEKS", "CONTACT_INDEX_KEYS"] as const;
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  let ip = 0;
  const save = (phone: unknown, bearer: string | null = token) =>
    post(
      new Request(`${APP}/api/v1/app/account/phone`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: APP, "x-forwarded-for": `198.51.100.${++ip % 250}`, ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
        body: JSON.stringify({ phone }),
      }),
    );
  // The endpoint allows 10 changes a minute per person: each test is a new person.
  let players: typeof import("../lib/player-db.ts");
  let auth: typeof import("../lib/player-auth.ts");
  let n = 0;
  beforeEach(async () => {
    const { player } = await players.ensurePlayerForEmail(`phone${++n}@example.test`, { via: "signup" });
    id = player.id;
    await c.query(`UPDATE players SET first_name = 'Hana' WHERE id = $1`, [id]);
    token = await auth.createPlayerSession(id, "app");
  });
  const row = async () =>
    (await c.query(`SELECT phone, phone_e164, phone_verified_at IS NOT NULL AS verified, phone_sealed IS NOT NULL AS sealed, phone_index FROM players WHERE id = $1`, [id])).rows[0];

  before(async () => {
    assert.ok(BASE_URL, "DATA_GUARD_TEST_URL must be set (DATA_GUARD_REQUIRE_DB=1)");
    const a = new pg.Client({ connectionString: urlFor("postgres") });
    await a.connect();
    await a.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await a.query(`CREATE DATABASE ${NAME}`);
    await a.end();
    c = new pg.Client({ connectionString: urlFor(NAME) });
    await c.connect();
    await migrate(c, { log: () => {} });
    process.env.DATABASE_DRIVER = "postgres";
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.CONTACT_KEKS = `c1:${key()}`;
    process.env.CONTACT_INDEX_KEYS = `i1:${key()}`;
    delete process.env.VERCEL_ENV;
    database = await import("../lib/database.ts");
    players = await import("../lib/player-db.ts");
    auth = await import("../lib/player-auth.ts");
    ({ POST: post } = await import("../app/api/v1/app/account/phone/route.ts"));
  });
  after(async () => {
    await database?.closeDatabase();
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    await c?.end();
    const a = new pg.Client({ connectionString: urlFor("postgres") });
    await a.connect();
    await a.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await a.end();
  });

  test("adds a number typed the local way; stored as typed, in E.164, sealed with its index, not confirmed", async () => {
    const res = await save(" 021 123 4567 ");
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, phone: "021 123 4567", phoneVerified: false });
    const r = await row();
    assert.equal(r.phone, "021 123 4567");
    assert.equal(r.phone_e164, "+64211234567");
    assert.equal(r.verified, false);
    assert.equal(r.sealed, true);
    assert.ok(r.phone_index);
  });

  test("the same number keeps its confirmation; a new one loses it and gets a new index", async () => {
    await save("021 123 4567");
    await c.query(`UPDATE players SET phone_verified_at = now() WHERE id = $1`, [id]);
    const before = await row();
    const same = await save("+64 21 123 4567");
    assert.equal((await same.json()).phoneVerified, true);
    assert.equal((await row()).verified, true);
    const changed = await save("022 555 0101");
    assert.deepEqual(await changed.json(), { ok: true, phone: "022 555 0101", phoneVerified: false });
    const r = await row();
    assert.equal(r.phone_e164, "+64225550101");
    assert.equal(r.verified, false);
    assert.notEqual(r.phone_index, before.phone_index);
  });

  test("empty or null removes the number", async () => {
    for (const phone of ["", null]) {
      await save("022 555 0101");
      const res = await save(phone);
      assert.deepEqual(await res.json(), { ok: true, phone: null, phoneVerified: false });
      const r = await row();
      assert.equal(r.phone, null);
      assert.equal(r.phone_e164, null);
      assert.equal(r.sealed, false);
    }
  });

  test("not a mobile number, too long, or the wrong shape: 400, nothing changed", async () => {
    await save("022 555 0101");
    for (const [phone, code] of [["12", "invalid_number"], ["abc", "invalid_number"], ["0".repeat(31), "bad_request"], [42, "bad_request"]] as const) {
      const res = await save(phone);
      assert.equal(res.status, 400, String(phone));
      assert.equal((await res.json()).error, code, String(phone));
    }
    assert.equal((await row()).phone_e164, "+64225550101");
  });

  test("signed out: 401", async () => {
    assert.equal((await save("021 123 4567", null)).status, 401);
    assert.equal((await save("021 123 4567", "not-a-session")).status, 401);
  });
});
