// Sign in with Apple's linking rules (lib/apple-signin/identities.ts, table
// player_identities), against a real Postgres: the Apple id first, then only
// a verified email, never someone else's account, one Apple ID per account,
// the first-time name only where there is none, and everything forgotten
// (and revoked) when the account is deleted. Made-up people only.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";
import { fillNameFromApple, forgetAppleIdentities, identitiesReady, resetIdentitiesReady, resolveAppleAccount, saveRefreshToken, type AccountDeps } from "../lib/apple-signin/identities.ts";
import { openAppleToken, sealAppleToken } from "../lib/apple-signin/seal.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `apple_identities_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const ENV = { APPLE_TOKEN_KEKS: `a1:${randomBytes(32).toString("base64")}` };
const AUD = "com.luvallplay.app";

describe("Sign in with Apple: which account", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const rows = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows;
  const idOf = async (email: string) => (await rows(`SELECT id FROM players WHERE email = $1 AND deleted_at IS NULL`, [email]))[0]?.id as number | undefined;
  // As ensurePlayerForEmail: the existing account, or a new one (the real one also joins the club).
  const made: string[] = [];
  const deps: AccountDeps = {
    accountForEmail: async (email) => {
      const id = await idOf(email);
      if (id) return { id, created: false };
      made.push(email);
      const [row] = await rows(`INSERT INTO players (email, first_name, last_name, created_via) VALUES ($1, '', '', 'signup') RETURNING id`, [email]);
      return { id: row.id, created: true };
    },
  };
  const MIA = "mia.member@golden.test";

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
    await c.query(`DELETE FROM player_identities`);
    made.length = 0;
  });

  test("the table is there: Sign in with Apple can be on", async () => {
    resetIdentitiesReady();
    assert.equal(await identitiesReady(c), true);
  });

  test("a verified email that has an account: that account, and the Apple ID is linked to it", async () => {
    const r = await resolveAppleAccount(c, { sub: "apple.mia", email: MIA, aud: AUD }, deps);
    assert.deepEqual(r, { ok: true, playerId: await idOf(MIA), how: "linked" });
    assert.deepEqual(made, []);
    const [link] = await rows(`SELECT player_id, provider, subject, client_id, refresh_token_sealed FROM player_identities`);
    assert.deepEqual(link, { player_id: await idOf(MIA), provider: "apple", subject: "apple.mia", client_id: AUD, refresh_token_sealed: null });
  });

  test("next time the Apple ID decides, whatever email Apple sends now", async () => {
    await resolveAppleAccount(c, { sub: "apple.mia", email: MIA, aud: AUD }, deps);
    const again = await resolveAppleAccount(c, { sub: "apple.mia", email: "player4@golden.test", aud: AUD }, deps);
    assert.deepEqual(again, { ok: true, playerId: await idOf(MIA), how: "returning" }, "not Pete's account");
    const noEmail = await resolveAppleAccount(c, { sub: "apple.mia", email: null, aud: AUD }, deps);
    assert.deepEqual(noEmail, { ok: true, playerId: await idOf(MIA), how: "returning" });
  });

  test("no account with that email: a new one, with Apple's address, even a hidden relay one", async () => {
    const relay = "x7k2abc@privaterelay.appleid.com";
    const r = await resolveAppleAccount(c, { sub: "apple.new", email: relay, aud: AUD }, deps);
    assert.ok(r.ok && r.how === "new");
    assert.deepEqual(made, [relay]);
    assert.equal(r.ok && r.playerId, await idOf(relay));
  });

  test("no verified email and no link: refused, and no account made", async () => {
    const before = (await rows(`SELECT count(*)::int AS n FROM players`))[0].n;
    assert.deepEqual(await resolveAppleAccount(c, { sub: "apple.nobody", email: null, aud: AUD }, deps), { ok: false, code: "apple_no_email" });
    assert.equal((await rows(`SELECT count(*)::int AS n FROM players`))[0].n, before);
    assert.equal((await rows(`SELECT count(*)::int AS n FROM player_identities`))[0].n, 0);
  });

  test("one Apple ID per account: a second Apple ID with the same email is refused, the first stays", async () => {
    await resolveAppleAccount(c, { sub: "apple.mia", email: MIA, aud: AUD }, deps);
    assert.deepEqual(await resolveAppleAccount(c, { sub: "apple.other", email: MIA, aud: AUD }, deps), { ok: false, code: "apple_other_account" });
    assert.deepEqual((await rows(`SELECT subject FROM player_identities`)).map((r) => r.subject), ["apple.mia"]);
  });

  test("two sign-ins at the same moment (two connections) link once, and both get the account", async () => {
    const c2 = new pg.Client({ connectionString: urlFor(NAME) });
    await c2.connect();
    const both = await Promise.all([resolveAppleAccount(c, { sub: "apple.mia", email: MIA, aud: AUD }, deps), resolveAppleAccount(c2, { sub: "apple.mia", email: MIA, aud: AUD }, deps)]);
    await c2.end();
    assert.deepEqual(both.map((r) => r.ok && r.playerId), [await idOf(MIA), await idOf(MIA)]);
    assert.ok(both.every((r) => r.ok && r.playerId));
    assert.equal((await rows(`SELECT count(*)::int AS n FROM player_identities`))[0].n, 1);
  });

  test("a link to a deleted account is stale: it goes, and the Apple ID starts again", async () => {
    const r = await resolveAppleAccount(c, { sub: "apple.gone", email: "gone@golden.test", aud: AUD }, deps);
    assert.ok(r.ok);
    await c.query(`UPDATE players SET deleted_at = NOW(), email = 'deleted-' || id || '@deleted.invalid' WHERE id = $1`, [r.ok && r.playerId]);
    const again = await resolveAppleAccount(c, { sub: "apple.gone", email: "gone@golden.test", aud: AUD }, deps);
    assert.ok(again.ok && again.how === "new" && again.playerId !== (r.ok && r.playerId), "a fresh account, not the deleted one");
    assert.deepEqual((await rows(`SELECT player_id FROM player_identities WHERE subject = 'apple.gone'`)).map((x) => x.player_id), [again.ok && again.playerId]);
  });

  test("Apple's first-time name fills an empty name only; the person's own name always wins", async () => {
    const r = await resolveAppleAccount(c, { sub: "apple.named", email: "named@golden.test", aud: AUD }, deps);
    const id = r.ok ? r.playerId : 0;
    await fillNameFromApple(c, id, "  Ana  ", "Lee   Ng");
    assert.deepEqual((await rows(`SELECT first_name, last_name FROM players WHERE id = $1`, [id]))[0], { first_name: "Ana", last_name: "Lee Ng" });
    await fillNameFromApple(c, id, "Someone", "Else");
    assert.deepEqual((await rows(`SELECT first_name, last_name FROM players WHERE id = $1`, [id]))[0], { first_name: "Ana", last_name: "Lee Ng" }, "not overwritten");
    const mia = (await idOf(MIA))!;
    await fillNameFromApple(c, mia, "Not", "Mia");
    assert.equal((await rows(`SELECT first_name FROM players WHERE id = $1`, [mia]))[0].first_name, "Mia");
    await fillNameFromApple(c, id, null, undefined);
  });

  test("the refresh token is kept only sealed; the database refuses a plain one", async () => {
    await resolveAppleAccount(c, { sub: "apple.mia", email: MIA, aud: AUD }, deps);
    const mia = (await idOf(MIA))!;
    await saveRefreshToken(c, mia, "apple.mia", sealAppleToken({ playerId: mia, subject: "apple.mia" }, "r.secret-refresh", ENV));
    const [row] = await rows(`SELECT refresh_token_sealed FROM player_identities WHERE player_id = $1`, [mia]);
    assert.ok(!JSON.stringify(row).includes("secret-refresh"));
    assert.equal(openAppleToken({ playerId: mia, subject: "apple.mia" }, row.refresh_token_sealed, ENV), "r.secret-refresh");
    await assert.rejects(c.query(`UPDATE player_identities SET refresh_token_sealed = 'r.secret-refresh' WHERE player_id = $1`, [mia]), /player_identities_sealed_check/);
    await assert.rejects(c.query(`INSERT INTO player_identities (player_id, provider, subject, client_id) VALUES ($1, 'google', 'g1', 'x')`, [mia]), /player_identities_provider_check/);
  });

  test("deleting the account: each link is revoked with what was kept, then removed; a failed revoke doesn't stop it; nobody else's is touched", async () => {
    await resolveAppleAccount(c, { sub: "apple.mia", email: MIA, aud: AUD }, deps);
    await resolveAppleAccount(c, { sub: "apple.pete", email: "player4@golden.test", aud: AUD }, deps);
    const mia = (await idOf(MIA))!;
    await saveRefreshToken(c, mia, "apple.mia", "v1.a1.aaaa.bbbb");
    const revoked: unknown[] = [];
    assert.equal(await forgetAppleIdentities(c, mia, async (identity) => { revoked.push(identity); throw new Error("Apple is down"); }), 1);
    assert.deepEqual(revoked, [{ subject: "apple.mia", clientId: AUD, sealed: "v1.a1.aaaa.bbbb" }]);
    assert.deepEqual((await rows(`SELECT subject FROM player_identities`)).map((r) => r.subject), ["apple.pete"]);
    assert.equal(await forgetAppleIdentities(c, mia, async () => assert.fail("nothing left to revoke")), 0);
  });
});
