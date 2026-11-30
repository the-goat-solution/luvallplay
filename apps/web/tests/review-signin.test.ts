// The App Store / Play review sign-in code (build plan §4.3, Apple 2.1).
//
// One review address signs in with a fixed code. Production holds only the
// address and the SHA-256 of the code (REVIEW_SIGNIN_EMAIL,
// REVIEW_SIGNIN_CODE_SHA256), never the code. One test per rule:
// - off unless both settings are set and well formed;
// - the code works only for that address (case and spaces ignored);
// - the code goes through the normal attempt counting and limits;
// - no email is sent to the review address;
// - the review account never holds an admin or owner role.
//
// The database part needs Postgres (DATA_GUARD_TEST_URL); CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import pg from "pg";
import { isReviewAccountEmail, reviewCodeMatches, reviewSignIn } from "../lib/review-signin.ts";
import { capturedOutbox, clearCapturedOutbox } from "../lib/side-effects.ts";
import { migrate } from "../scripts/db/migrate.mjs";

// A test-only code; production's is chosen by hand and never committed (docs/plans/store/review-signin.md).
const CODE = "424242";
const HASH = crypto.createHash("sha256").update(CODE).digest("hex");
const EMAIL = "app.review@luvallplay.test";
const ON = { REVIEW_SIGNIN_EMAIL: EMAIL, REVIEW_SIGNIN_CODE_SHA256: HASH };

// ---------------------------------------------------------------------------
// Settings and the comparison (no database)
// ---------------------------------------------------------------------------

test("off unless both settings are set", () => {
  assert.equal(reviewSignIn({}), null);
  assert.equal(reviewSignIn({ REVIEW_SIGNIN_EMAIL: EMAIL }), null, "email alone");
  assert.equal(reviewSignIn({ REVIEW_SIGNIN_CODE_SHA256: HASH }), null, "hash alone");
  assert.equal(reviewSignIn({ REVIEW_SIGNIN_EMAIL: " ", REVIEW_SIGNIN_CODE_SHA256: HASH }), null, "blank email");
  assert.equal(reviewCodeMatches(EMAIL, CODE, { REVIEW_SIGNIN_EMAIL: EMAIL }), false);
  assert.equal(isReviewAccountEmail(EMAIL, {}), false);
  assert.ok(reviewSignIn(ON));
});

test("off when a setting is malformed", () => {
  for (const bad of [CODE, HASH.slice(0, 63), `${HASH}0`, `${HASH.slice(0, 63)}g`, `sha256:${HASH}`]) {
    assert.equal(reviewSignIn({ ...ON, REVIEW_SIGNIN_CODE_SHA256: bad }), null, `hash ${bad.length} chars`);
  }
  for (const bad of ["review", "review@", "@luvallplay.test", "a b@luvallplay.test"]) {
    assert.equal(reviewSignIn({ ...ON, REVIEW_SIGNIN_EMAIL: bad }), null, `email ${bad}`);
  }
  // Upper-case hex and surrounding spaces are still a well-formed hash.
  assert.ok(reviewSignIn({ ...ON, REVIEW_SIGNIN_CODE_SHA256: ` ${HASH.toUpperCase()} ` }));
});

test("the code is accepted for the review address, case and spaces ignored", () => {
  assert.equal(reviewCodeMatches(EMAIL, CODE, ON), true);
  assert.equal(reviewCodeMatches("  App.Review@LuvallPlay.TEST ", CODE, ON), true);
  assert.equal(reviewCodeMatches(EMAIL, CODE, { ...ON, REVIEW_SIGNIN_EMAIL: ` ${EMAIL.toUpperCase()} ` }), true);
  assert.equal(isReviewAccountEmail(" APP.review@luvallplay.test", ON), true);
});

test("a wrong code is refused", () => {
  assert.equal(reviewCodeMatches(EMAIL, "424243", ON), false);
  assert.equal(reviewCodeMatches(EMAIL, "", ON), false);
  assert.equal(reviewCodeMatches(EMAIL, HASH, ON), false, "the hash itself isn't the code");
});

test("the code is refused for any other address", () => {
  assert.equal(reviewCodeMatches("someone@luvallplay.test", CODE, ON), false);
  assert.equal(reviewCodeMatches(`${EMAIL}.evil`, CODE, ON), false);
  assert.equal(isReviewAccountEmail("someone@luvallplay.test", ON), false);
  assert.equal(isReviewAccountEmail(null, ON), false);
});

test("compared in constant time on equal-length buffers", () => {
  const calls: [Buffer, Buffer][] = [];
  const real = crypto.timingSafeEqual;
  (crypto as { timingSafeEqual: typeof real }).timingSafeEqual = (a, b) => {
    calls.push([Buffer.from(a as Uint8Array), Buffer.from(b as Uint8Array)]);
    return real(a, b);
  };
  try {
    reviewCodeMatches(EMAIL, "000000", ON);
    reviewCodeMatches(EMAIL, CODE, ON);
  } finally {
    (crypto as { timingSafeEqual: typeof real }).timingSafeEqual = real;
  }
  assert.equal(calls.length, 2);
  for (const [a, b] of calls) assert.ok(a.length === 32 && b.length === 32);
});

// ---------------------------------------------------------------------------
// No email for the review address
// ---------------------------------------------------------------------------

describe("code email", () => {
  const saved = { ...process.env };
  beforeEach(() => {
    clearCapturedOutbox();
    Object.assign(process.env, ON, { VERCEL_ENV: "preview", RESEND_API_KEY: "re_test_key", EMAIL_FROM: "Club <club@example.com>" });
  });
  afterEach(() => {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  });

  test("requesting a code for the review address sends no email; others still get one", async () => {
    const { sendLoginCodeEmail } = await import("../lib/player-email.ts");
    await sendLoginCodeEmail({ to: " App.Review@luvallplay.test", code: "123456", linkUrl: null, lang: "en" });
    assert.equal(capturedOutbox().length, 0);
    await sendLoginCodeEmail({ to: "player@luvallplay.test", code: "123456", linkUrl: null, lang: "en" });
    assert.equal(capturedOutbox().length, 1);
  });
});

// ---------------------------------------------------------------------------
// Database: the real sign-in path and the role guard
// ---------------------------------------------------------------------------

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `review_signin_${process.pid}`;

describe("review sign-in on Postgres", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  let db: { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }> };
  let auth: typeof import("../lib/player-auth.ts");
  let roles: typeof import("../lib/admin-roles.ts");
  let database: typeof import("../lib/database.ts");
  const keys = ["DATABASE_DRIVER", "POSTGRES_URL", "PLAYER_SESSION_SECRET", "REVIEW_SIGNIN_EMAIL", "REVIEW_SIGNIN_CODE_SHA256"] as const;
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const urlFor = (name: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${name}`;
    return u.toString();
  };
  const issue = async (email: string) => {
    const r = await auth.issueEmailCode(email, "203.0.113.9");
    assert.ok(r.ok, "a code is issued");
    return r.issued.code;
  };
  const attempts = async (email: string) => (await c.query(`SELECT COALESCE(SUM(attempts), 0)::int AS n FROM auth_codes WHERE email = $1`, [email])).rows[0].n as number;
  const reset = (email: string) => c.query(`DELETE FROM auth_codes WHERE email = $1`, [email]);
  const player = async (email: string) => Number((await c.query(`INSERT INTO players (email, first_name, last_name) VALUES ($1, 'R', 'P') RETURNING id`, [email])).rows[0].id);
  const owner = { kind: "player" as const, playerId: 0, access: { role: "owner" as const, platformAdmin: true } };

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
    db = { query: (text, params) => c.query(text, params as unknown[]) };
    Object.assign(process.env, ON, { DATABASE_DRIVER: "postgres", POSTGRES_URL: urlFor(NAME), PLAYER_SESSION_SECRET: "review-signin-test-secret" });
    database = await import("../lib/database.ts");
    auth = await import("../lib/player-auth.ts");
    roles = await import("../lib/admin-roles.ts");
  });
  after(async () => {
    await database?.closeDatabase();
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    await c?.end();
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.end();
  });

  test("the review code signs the review address in, once, as an attempt on its code", async () => {
    await reset(EMAIL);
    await issue(" App.Review@luvallplay.test ");
    const r = await auth.verifyEmailCode("APP.REVIEW@luvallplay.test", CODE);
    assert.deepEqual(r, { ok: true, email: EMAIL });
    assert.equal(await attempts(EMAIL), 1, "counted like any typed code");
    // Single use, like an emailed code: the next sign-in asks for a new code first.
    assert.equal((await auth.verifyEmailCode(EMAIL, CODE)).ok, false);
  });

  test("the emailed code still works for the review address (normal flow unchanged)", async () => {
    await reset(EMAIL);
    const emailed = await issue(EMAIL);
    if (emailed !== CODE) assert.deepEqual(await auth.verifyEmailCode(EMAIL, emailed), { ok: true, email: EMAIL });
  });

  test("the review code doesn't sign in any other address", async () => {
    const other = "someone.else@luvallplay.test";
    const emailed = await issue(other);
    if (emailed !== CODE) {
      const r = await auth.verifyEmailCode(other, CODE);
      assert.deepEqual(r, { ok: false, reason: "invalid" });
    }
  });

  test("off: without the settings the review code is just a wrong code", async () => {
    await reset(EMAIL);
    const emailed = await issue(EMAIL);
    delete process.env.REVIEW_SIGNIN_CODE_SHA256;
    try {
      if (emailed !== CODE) assert.deepEqual(await auth.verifyEmailCode(EMAIL, CODE), { ok: false, reason: "invalid" });
    } finally {
      process.env.REVIEW_SIGNIN_CODE_SHA256 = HASH;
    }
  });

  test("normal limits apply: after 5 wrong tries the review code is refused too", async () => {
    await reset(EMAIL);
    await issue(EMAIL);
    for (let i = 0; i < 5; i++) assert.equal((await auth.verifyEmailCode(EMAIL, "000001")).ok, false);
    assert.deepEqual(await auth.verifyEmailCode(EMAIL, CODE), { ok: false, reason: "too_many_attempts" });
    assert.equal(await attempts(EMAIL), 5, "the refused try wasn't compared");
    // And the per-email request limit still holds (3 codes per 15 minutes).
    await issue(EMAIL);
    await issue(EMAIL);
    assert.deepEqual(await auth.issueEmailCode(EMAIL, "203.0.113.9"), { ok: false, reason: "too_many" });
  });

  test("ROLE GUARD · the review account never gets admin or owner", async () => {
    const id = await player(EMAIL);
    // Granting is refused, by email or by id, club role or platform.
    for (const role of ["owner", "admin", "coach"]) {
      await assert.rejects(roles.setRoleByEmail(db, owner, { email: " App.Review@luvallplay.test", role }), (e: unknown) => e instanceof roles.RoleError && e.code === "review_account");
      await assert.rejects(roles.setRoleForPlayer(db, owner, id, role as "owner"), (e: unknown) => e instanceof roles.RoleError && e.code === "review_account");
    }
    await assert.rejects(roles.setPlatformAdmin(db, owner, id, true), (e: unknown) => e instanceof roles.RoleError && e.code === "review_account");
    assert.equal((await c.query(`SELECT count(*)::int AS n FROM club_roles WHERE player_id = $1`, [id])).rows[0].n, 0);
    assert.equal((await c.query(`SELECT count(*)::int AS n FROM admin_invites WHERE email = $1`, [EMAIL])).rows[0].n, 0, "no invite either");

    // Rows written behind the app's back (or before the settings were set) still give no access.
    await c.query(`INSERT INTO club_roles (tenant_id, player_id, role) SELECT id, $1, 'owner' FROM tenants WHERE slug = 'three-wolves'`, [id]);
    await c.query(`INSERT INTO platform_admins (player_id) VALUES ($1)`, [id]);
    assert.deepEqual(await roles.getAccess(db, id, EMAIL), { role: null, platformAdmin: false });
    assert.deepEqual(await roles.getAccess(db, id), { role: null, platformAdmin: false }, "even without the email passed in");
    // With the feature off, the account is an ordinary one again.
    delete process.env.REVIEW_SIGNIN_EMAIL;
    try {
      assert.deepEqual(await roles.getAccess(db, id, EMAIL), { role: "owner", platformAdmin: true });
    } finally {
      process.env.REVIEW_SIGNIN_EMAIL = EMAIL;
    }
  });

  test("ROLE GUARD · a pending invite for the review address is never applied", async () => {
    const email = "app.review2@luvallplay.test";
    const id = await player(email);
    await c.query(`INSERT INTO admin_invites (tenant_id, email, role) SELECT id, $1, 'admin' FROM tenants WHERE slug = 'three-wolves'`, [email]);
    process.env.REVIEW_SIGNIN_EMAIL = email;
    try {
      assert.deepEqual(await roles.getAccess(db, id, email), { role: null, platformAdmin: false });
      const inv = await c.query(`SELECT accepted_at FROM admin_invites WHERE email = $1`, [email]);
      assert.equal(inv.rows[0].accepted_at, null, "invite left unapplied");
    } finally {
      process.env.REVIEW_SIGNIN_EMAIL = EMAIL;
    }
  });
});
