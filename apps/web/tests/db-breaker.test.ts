// lib/db-breaker.ts and its use (the compute diet): a database that can't be
// had is asked again at most once a minute, and the players' app API says
// "temporarily unavailable" (503 + Retry-After) instead of passing off a
// fallback as the real answer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BREAKER_THRESHOLD, DatabaseUnavailableError, breakerFor, createBreaker, databaseFailedSince, failureKind, isUnavailableError, resetBreakers } from "../lib/db-breaker.ts";

const quota = Object.assign(new Error("Your account or project has exceeded the quota. Upgrade your plan to increase limits."), { code: "53000" });
const terminated = new Error("Connection terminated unexpectedly");
const wrapped = new Error("Failed query: select 1", { cause: quota });
const sqlError = Object.assign(new Error('duplicate key value violates unique constraint "x"'), { code: "23505" });

test("what counts as the database being unavailable", () => {
  assert.equal(failureKind(quota), "definitive");
  assert.equal(failureKind(wrapped), "definitive", "Drizzle's wrapper is looked through");
  assert.equal(failureKind(new Error('Server error (HTTP status 402): {"message":"Your account or project has exceeded the quota."}')), "definitive");
  assert.equal(failureKind(terminated), "connection");
  assert.equal(failureKind(Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:1"), { code: "ECONNREFUSED" })), "connection");
  assert.equal(failureKind(Object.assign(new Error("the database system is shutting down"), { code: "57P03" })), "connection");
  assert.equal(failureKind(sqlError), null);
  assert.equal(failureKind(new Error("column \"nope\" does not exist")), null);
  assert.equal(isUnavailableError(new DatabaseUnavailableError(5)), true);
  assert.equal(isUnavailableError(new Error("outer", { cause: new DatabaseUnavailableError(5) })), true);
  assert.equal(isUnavailableError(sqlError), false);
});

test("a definitive refusal opens the breaker at once, for the time set, then lets one try through", async () => {
  let now = 1_000;
  let calls = 0;
  const b = createBreaker({ now: () => now, openMs: () => 60_000 });
  await assert.rejects(b.run(async () => (calls++, Promise.reject(quota))), /quota/);
  assert.equal(b.isOpen(), true);
  // Refused here, without calling the database.
  const refused = await b.run(async () => (calls++, "never")).catch((e: unknown) => e);
  assert.ok(refused instanceof DatabaseUnavailableError);
  assert.equal(refused.retryAfterSeconds, 60);
  assert.equal(calls, 1);
  now += 30_000;
  assert.equal(((await b.run(async () => "x").catch((e: unknown) => e)) as DatabaseUnavailableError).retryAfterSeconds, 30);
  now += 30_001;
  assert.equal(await b.run(async () => (calls++, "back")), "back");
  assert.equal(calls, 2);
});

test("one dropped connection doesn't open it; three in a row do; an answer in between starts the count again", async () => {
  const b = createBreaker({ now: () => 0, openMs: () => 60_000 });
  const fail = () => b.run(() => Promise.reject(new Error("Connection terminated unexpectedly"))).catch(() => undefined);
  for (let i = 1; i < BREAKER_THRESHOLD; i++) await fail();
  assert.equal(b.isOpen(), false);
  await b.run(async () => "ok");
  for (let i = 1; i < BREAKER_THRESHOLD; i++) await fail();
  assert.equal(b.isOpen(), false);
  // An SQL error is an answer too: the database is there.
  await b.run(() => Promise.reject(sqlError)).catch(() => undefined);
  for (let i = 1; i < BREAKER_THRESHOLD; i++) await fail();
  assert.equal(b.isOpen(), false);
  await fail();
  assert.equal(b.isOpen(), true);
});

test("the same error seen by two guards (a scoped statement and its pool) counts once", async () => {
  const b = createBreaker({ now: () => 0, openMs: () => 60_000 });
  const err = new Error("Connection terminated unexpectedly");
  for (let i = 0; i < BREAKER_THRESHOLD; i++) b.noteFailure(err);
  assert.equal(b.isOpen(), false);
});

test("failedSince: a failure at or after the moment, or an open breaker", () => {
  let now = 100;
  const b = createBreaker({ now: () => now, openMs: () => 0 });
  assert.equal(b.failedSince(0), false);
  b.noteFailure(new Error("Connection terminated unexpectedly"));
  assert.equal(b.failedSince(100), true);
  now = 200;
  assert.equal(b.failedSince(150), false);
  b.noteFailure(sqlError);
  assert.equal(b.failedSince(150), false, "an SQL error is not 'unavailable'");
});

test("one breaker per connection string: a database that isn't there never blocks another", () => {
  resetBreakers();
  breakerFor("postgres://a").noteFailure(quota);
  assert.equal(breakerFor("postgres://a").isOpen(), true);
  assert.equal(breakerFor("postgres://b").isOpen(), false);
  assert.equal(databaseFailedSince(0), true);
  resetBreakers();
  assert.equal(databaseFailedSince(0), false);
});

test("the client: after three refused connections the fourth statement is refused at once, without a network call", async () => {
  const saved = { url: process.env.POSTGRES_URL, driver: process.env.DATABASE_DRIVER, app: process.env.APP_DATABASE_URL, scope: process.env.TENANT_SCOPE };
  process.env.POSTGRES_URL = "postgres://nobody:nothing@127.0.0.1:1/none";
  process.env.DATABASE_DRIVER = "postgres";
  delete process.env.APP_DATABASE_URL;
  process.env.TENANT_SCOPE = "off";
  const { sql, closeDatabase } = await import("../lib/database.ts");
  try {
    await closeDatabase();
    for (let i = 0; i < BREAKER_THRESHOLD; i++) await assert.rejects(sql.query("SELECT 1"), (e: unknown) => !(e instanceof DatabaseUnavailableError));
    const started = Date.now();
    const err = await sql.query("SELECT 1").catch((e: unknown) => e);
    assert.ok(err instanceof DatabaseUnavailableError, String(err));
    assert.ok(Date.now() - started < 50);
    await assert.rejects(sql.connect(), DatabaseUnavailableError);
    await assert.rejects(sql`SELECT ${1}`, DatabaseUnavailableError);
  } finally {
    await closeDatabase();
    for (const [k, v] of Object.entries({ POSTGRES_URL: saved.url, DATABASE_DRIVER: saved.driver, APP_DATABASE_URL: saved.app, TENANT_SCOPE: saved.scope })) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("the players' app API: the database unavailable is a 503 with Retry-After, never a fallback dressed as data", async () => {
  const saved = process.env.POSTGRES_URL;
  process.env.POSTGRES_URL = "postgres://nobody:nothing@127.0.0.1:1/api";
  resetBreakers();
  const { appRoute } = await import("../lib/app-api.ts");
  const req = () => new Request("https://club.example/api/v1/app/auth/app-versions");
  try {
    // A handler that throws the provider's refusal.
    const thrown = await appRoute("auth.appVersions", async () => Promise.reject(new Error("Failed query", { cause: quota }))).handle(req());
    assert.equal(thrown.status, 503);
    assert.deepEqual(await thrown.json(), { error: "unavailable" });
    assert.match(thrown.headers.get("Retry-After") ?? "", /^\d+$/);
    resetBreakers();
    // A handler that swallowed the failure and answered built-in values.
    const fellBack = await appRoute("auth.appVersions", async () => {
      breakerFor(process.env.POSTGRES_URL!).noteFailure(terminated);
      return { ios: { min: "1.0.0", latest: "1.0.0" }, android: { min: "1.0.0", latest: "1.0.0" } } as never;
    }).handle(req());
    assert.equal(fellBack.status, 503);
    assert.ok(Number(fellBack.headers.get("Retry-After")) >= 1);
    resetBreakers();
    // An ordinary failure is still a 500.
    const broken = await appRoute("auth.appVersions", async () => Promise.reject(new Error("bug"))).handle(req());
    assert.equal(broken.status, 500);
  } finally {
    resetBreakers();
    if (saved === undefined) delete process.env.POSTGRES_URL;
    else process.env.POSTGRES_URL = saved;
  }
});
