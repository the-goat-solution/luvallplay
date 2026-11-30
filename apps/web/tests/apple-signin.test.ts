// Sign in with Apple (build plan §4.8, Phase 5 step 12): the identity token
// is checked here, not trusted (signature, issuer, audience, expiry, age,
// nonce, single use), the settings fail closed, the client secret is a real
// ES256 JWT, and the refresh token is kept only sealed. Made-up keys and
// people only; nothing talks to Apple.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";
import { appleBase, appleConfig, APPLE_ISSUER } from "../lib/apple-signin/config.ts";
import { AppleTokenError, MAX_TOKEN_AGE_S, resetAppleKeys, sha256Hex, verifyAppleIdentityToken, type FetchLike } from "../lib/apple-signin/verify.ts";
import { appleClientSecret, exchangeAppleCode, revokeAppleToken } from "../lib/apple-signin/apple-api.ts";
import { AppleSealError, openAppleToken, sealAppleToken } from "../lib/apple-signin/seal.ts";
import { claimToken, forgetAppleIdentities, identitiesReady, resetIdentitiesReady } from "../lib/apple-signin/identities.ts";

const CLIENT = "com.luvallplay.app";
const BASE = "http://127.0.0.1:9";
const { privateKey: rsa, publicKey: rsaPub } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const { privateKey: otherRsa } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const JWK = { ...rsaPub.export({ format: "jwk" }), kid: "test-key-1", alg: "RS256", use: "sig" };
const { privateKey: ec } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const P8 = ec.export({ format: "pem", type: "pkcs8" }).toString();
const KEKS = `a1:${randomBytes(32).toString("base64")}`;
const ENV = { APPLE_SIGNIN_CLIENT_IDS: CLIENT, APPLE_TEAM_ID: "75XLUPLLJ9", APPLE_SIGNIN_KEY_ID: "ABCDEF1234", APPLE_SIGNIN_PRIVATE_KEY: P8, APPLE_TOKEN_KEKS: KEKS };

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
const NOW = 1_800_000_000_000;
const nowS = Math.floor(NOW / 1000);

function mint(claims: Record<string, unknown> = {}, header: Record<string, unknown> = {}, key = rsa): string {
  const h = b64({ alg: "RS256", kid: "test-key-1", ...header });
  const p = b64({ iss: APPLE_ISSUER, aud: CLIENT, iat: nowS - 5, exp: nowS + 600, sub: "001234.abcdef0123456789.1234", email: "mia@example.com", email_verified: "true", nonce: sha256Hex("n".repeat(43)), ...claims });
  return `${h}.${p}.${sign("RSA-SHA256", Buffer.from(`${h}.${p}`), key).toString("base64url")}`;
}

let keyFetches = 0;
const appleKeysFetch: FetchLike = async (url) => {
  assert.equal(url, `${BASE}/auth/keys`);
  keyFetches++;
  return { ok: true, status: 200, json: async () => ({ keys: [JWK] }) };
};
const check = (token: string, nonce = "n".repeat(43), extra: { now?: number; clientIds?: string[] } = {}) =>
  verifyAppleIdentityToken(token, nonce, { clientIds: extra.clientIds ?? [CLIENT], base: BASE, fetch: appleKeysFetch, now: extra.now ?? NOW });
const refused = async (promise: Promise<unknown>, reason: string) => {
  await assert.rejects(promise, (err: unknown) => err instanceof AppleTokenError && err.reason === reason, `expected ${reason}`);
};

describe("the identity token", () => {
  before(() => resetAppleKeys());

  test("a valid token gives Apple's id and the verified email", async () => {
    const id = await check(mint());
    assert.deepEqual(id, { sub: "001234.abcdef0123456789.1234", email: "mia@example.com", privateEmail: false, aud: CLIENT, exp: nowS + 600 });
  });

  test("expired, or older than 10 minutes, is refused", async () => {
    await refused(check(mint({ exp: nowS - 120 })), "expired");
    await refused(check(mint({ iat: nowS - MAX_TOKEN_AGE_S - 5, exp: nowS + 3600 })), "too_old");
    await refused(check(mint({ iat: nowS + 600 })), "too_old");
    await refused(check(mint({ exp: "soon" })), "expired");
  });

  test("a token for another app (aud) or from another issuer is refused", async () => {
    await refused(check(mint({ aud: "com.example.other" })), "audience");
    await refused(check(mint({ aud: undefined })), "audience");
    await refused(check(mint(), undefined, { clientIds: ["com.example.other"] }), "audience");
    await refused(check(mint({ iss: "https://appleid.apple.com.evil.example" })), "issuer");
    assert.equal((await check(mint({ aud: ["x", CLIENT] }))).aud, CLIENT, "a list that names us is fine");
  });

  test("the nonce must be the SHA-256 of the one the app made for this sign-in", async () => {
    await refused(check(mint(), "m".repeat(43)), "nonce");
    await refused(check(mint({ nonce: "n".repeat(43) })), "nonce"); // the raw value instead of its hash
    await refused(check(mint({ nonce: undefined })), "nonce");
    await refused(check(mint(), ""), "nonce");
  });

  test("the signature: Apple's key only, RS256 only", async () => {
    await refused(check(mint({}, {}, otherRsa)), "signature");
    const [h, p] = mint().split(".");
    await refused(check(`${h}.${b64({ ...JSON.parse(Buffer.from(p, "base64url").toString()), sub: "someone-else" })}.${mint().split(".")[2]}`), "signature");
    await refused(check(`${b64({ alg: "none", kid: "test-key-1" })}.${p}.`), "malformed");
    await refused(check(`${b64({ alg: "none", kid: "test-key-1" })}.${p}.AA`), "algorithm");
    await refused(check(`${b64({ alg: "HS256", kid: "test-key-1" })}.${p}.AA`), "algorithm");
    await refused(check("not a token"), "malformed");
    await refused(check(`${b64({ alg: "RS256" })}.${p}.AA`), "malformed");
  });

  test("a key we haven't seen is looked up again (once a minute), then refused", async () => {
    resetAppleKeys();
    keyFetches = 0;
    await check(mint());
    await check(mint());
    assert.equal(keyFetches, 1, "kept for an hour");
    await refused(check(mint({}, { kid: "rotated" })), "unknown_key");
    assert.equal(keyFetches, 1, "not again within a minute of the last fetch");
    const later = { now: NOW + 61_000 };
    await refused(check(mint({}, { kid: "rotated" }), undefined, later), "unknown_key");
    assert.equal(keyFetches, 2, "fetched again for a new key id");
    await refused(check(mint({}, { kid: "rotated" }), undefined, later), "unknown_key");
    assert.equal(keyFetches, 2, "not again within the minute");
    assert.ok(await check(mint(), undefined, later), "the known key still works");
  });

  test("an email Apple doesn't vouch for is dropped; a relay address is marked", async () => {
    assert.equal((await check(mint({ email_verified: false }))).email, null);
    assert.equal((await check(mint({ email_verified: "false" }))).email, null);
    assert.equal((await check(mint({ email_verified: undefined }))).email, null);
    assert.equal((await check(mint({ email: undefined }))).email, null);
    const relay = await check(mint({ email: "Abc123@PrivateRelay.AppleID.com", is_private_email: "true" }));
    assert.equal(relay.email, "abc123@privaterelay.appleid.com");
    assert.equal(relay.privateEmail, true);
    await refused(check(mint({ sub: "" })), "subject");
    await refused(check(mint({ sub: "has spaces" })), "subject");
  });
});

describe("the settings fail closed", () => {
  test("every setting is needed; a bad one turns it off", () => {
    assert.ok(appleConfig(ENV));
    for (const name of Object.keys(ENV)) assert.equal(appleConfig({ ...ENV, [name]: undefined }), null, `without ${name}`);
    assert.equal(appleConfig({ ...ENV, APPLE_TEAM_ID: "short" }), null);
    assert.equal(appleConfig({ ...ENV, APPLE_SIGNIN_PRIVATE_KEY: "not a key" }), null);
    assert.equal(appleConfig({ ...ENV, APPLE_SIGNIN_PRIVATE_KEY: rsa.export({ format: "pem", type: "pkcs8" }).toString() }), null, "an RSA key isn't Apple's kind");
    assert.equal(appleConfig({ ...ENV, APPLE_TOKEN_KEKS: "a1:short" }), null);
    assert.equal(appleConfig({ ...ENV, APPLE_SIGNIN_CLIENT_IDS: "bad id with spaces" }), null);
    assert.ok(appleConfig({ ...ENV, APPLE_SIGNIN_PRIVATE_KEY: P8.replace(/\n/g, "\\n") }), "a key pasted with \\n line breaks");
    assert.deepEqual(appleConfig({ ...ENV, APPLE_SIGNIN_CLIENT_IDS: `${CLIENT}, com.luvallplay.web` })?.clientIds, [CLIENT, "com.luvallplay.web"]);
  });

  test("Apple's address can be replaced only by a loopback one (tests)", () => {
    assert.equal(appleBase({}), "https://appleid.apple.com");
    assert.equal(appleBase({ APPLE_ID_BASE: "http://127.0.0.1:4555/" }), "http://127.0.0.1:4555");
    assert.equal(appleBase({ APPLE_ID_BASE: "http://localhost:4555" }), "http://localhost:4555");
    for (const bad of ["https://evil.example", "http://10.0.0.1:80", "http://127.0.0.1.evil.example", "nonsense"]) assert.equal(appleBase({ APPLE_ID_BASE: bad }), "https://appleid.apple.com", bad);
  });
});

describe("Apple's server calls", () => {
  const config = appleConfig({ ...ENV, APPLE_ID_BASE: BASE })!;

  test("the client secret is an ES256 JWT for our team, key and app, valid five minutes", () => {
    const secret = appleClientSecret(config, CLIENT, NOW);
    const [h, p, s] = secret.split(".");
    assert.deepEqual(JSON.parse(Buffer.from(h, "base64url").toString()), { alg: "ES256", kid: "ABCDEF1234", typ: "JWT" });
    assert.deepEqual(JSON.parse(Buffer.from(p, "base64url").toString()), { iss: "75XLUPLLJ9", iat: nowS, exp: nowS + 300, aud: APPLE_ISSUER, sub: CLIENT });
    assert.ok(verify("sha256", Buffer.from(`${h}.${p}`), { key: createPublicKey(ec), dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")));
  });

  test("the code is swapped for a refresh token; revoking sends it back; failures say no", async () => {
    const calls: { url: string; body: URLSearchParams }[] = [];
    const fake = (answer: { ok: boolean; status: number; json: unknown }): FetchLike => async (url, init) => {
      calls.push({ url, body: new URLSearchParams(String(init?.body)) });
      return { ok: answer.ok, status: answer.status, json: async () => answer.json };
    };
    assert.equal(await exchangeAppleCode(config, CLIENT, "c0de", fake({ ok: true, status: 200, json: { refresh_token: "r.123", id_token: "x" } })), "r.123");
    assert.equal(calls[0].url, `${BASE}/auth/token`);
    assert.equal(calls[0].body.get("grant_type"), "authorization_code");
    assert.equal(calls[0].body.get("code"), "c0de");
    assert.equal(calls[0].body.get("client_id"), CLIENT);
    assert.equal(calls[0].body.get("client_secret")?.split(".").length, 3);
    assert.equal(await exchangeAppleCode(config, CLIENT, "c0de", fake({ ok: false, status: 400, json: { error: "invalid_grant" } })), null);
    assert.equal(await revokeAppleToken(config, CLIENT, "r.123", fake({ ok: true, status: 200, json: {} })), true);
    assert.equal(calls[2].url, `${BASE}/auth/revoke`);
    assert.equal(calls[2].body.get("token"), "r.123");
    assert.equal(calls[2].body.get("token_type_hint"), "refresh_token");
    assert.equal(await revokeAppleToken(config, CLIENT, "r.123", fake({ ok: false, status: 400, json: {} })), false);
  });

  test("the refresh token is kept sealed, for one person and one Apple id", () => {
    const sealed = sealAppleToken({ playerId: 3, subject: "sub-1" }, "r.123", ENV);
    assert.match(sealed, /^v1\.a1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    assert.ok(!sealed.includes("r.123"));
    assert.equal(openAppleToken({ playerId: 3, subject: "sub-1" }, sealed, ENV), "r.123");
    assert.throws(() => openAppleToken({ playerId: 4, subject: "sub-1" }, sealed, ENV), AppleSealError);
    assert.throws(() => openAppleToken({ playerId: 3, subject: "sub-2" }, sealed, ENV), AppleSealError);
    assert.throws(() => sealAppleToken({ playerId: 3, subject: "sub-1" }, "r.123", {}), /APPLE_TOKEN_KEKS/);
  });
});

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";

describe("against a real Postgres", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const NAME = `apple_signin_${process.pid}`;
  let c: pg.Client;
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  before(async () => {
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

  test("a replayed identity token is refused: each one is used once, in the shared store", async () => {
    const token = mint();
    assert.equal(await claimToken(c, token), true);
    assert.equal(await claimToken(c, token), false, "the same token again");
    assert.equal(await claimToken(c, mint({ sub: "another" })), true);
    const [row] = (await c.query(`SELECT key_hash FROM rate_limits WHERE key_hash = $1`, [createHash("sha256").update(`apple-identity-token-once:${token}`).digest("hex")])).rows;
    assert.ok(row, "only the hash is stored");
  });

  test("a database that can't answer never lets a token through", async () => {
    const broken = { query: async () => { throw new Error("connection lost"); } };
    await assert.rejects(claimToken(broken, mint()), /connection lost/);
  });
});

test("before the player_identities table exists: off, and deleting an account looks for nothing else", async () => {
  const asked: string[] = [];
  const noTable = {
    query: async (text: string) => {
      asked.push(text);
      if (text.includes("to_regclass")) return { rows: [{ ok: false }] };
      throw new Error(`relation "player_identities" does not exist`);
    },
  };
  resetIdentitiesReady();
  assert.equal(await identitiesReady(noTable, NOW), false);
  let revoked = 0;
  assert.equal(await forgetAppleIdentities(noTable, 3, async () => { revoked++; }), 0);
  assert.equal(revoked, 0);
  assert.ok(asked.every((q) => q.includes("to_regclass")), "nothing but the check");
  // A "no" is asked again after a minute (the migration may have run since); a "yes" is kept.
  const yes = { query: async () => ({ rows: [{ ok: true }] }) };
  assert.equal(await identitiesReady(yes, NOW + 1000), false, "still the cached no");
  assert.equal(await identitiesReady(yes, NOW + 61_000), true);
  assert.equal(await identitiesReady(noTable, NOW + 200_000), true, "kept");
  resetIdentitiesReady();
});
