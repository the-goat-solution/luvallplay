// The session cookie (tw_player) and its sign-in hint are `Secure` everywhere
// except local development (store launch W3 task 3.6). Before, only
// NODE_ENV=production set it, so a server started any other way (NODE_ENV
// unset or "test", a deployment with a stray NODE_ENV) sent the session over
// plain http too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { playerCookieOptions } from "../lib/player-auth.ts";

function withEnv(env: { NODE_ENV?: string; VERCEL_ENV?: string }, fn: () => void) {
  const saved = { NODE_ENV: process.env.NODE_ENV, VERCEL_ENV: process.env.VERCEL_ENV };
  const set = (k: "NODE_ENV" | "VERCEL_ENV", v: string | undefined) => {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  };
  try {
    set("NODE_ENV", env.NODE_ENV);
    set("VERCEL_ENV", env.VERCEL_ENV);
    fn();
  } finally {
    set("NODE_ENV", saved.NODE_ENV);
    set("VERCEL_ENV", saved.VERCEL_ENV);
  }
}

test("the session cookie is Secure outside local development", () => {
  const secure: [string, { NODE_ENV?: string; VERCEL_ENV?: string }][] = [
    ["a production build", { NODE_ENV: "production" }],
    ["Vercel production", { NODE_ENV: "production", VERCEL_ENV: "production" }],
    ["a Vercel preview", { NODE_ENV: "production", VERCEL_ENV: "preview" }],
    ["NODE_ENV unset", {}],
    ["NODE_ENV=test", { NODE_ENV: "test" }],
    ["a misspelt NODE_ENV", { NODE_ENV: "prod" }],
    ["a deployment with a stray NODE_ENV=development", { NODE_ENV: "development", VERCEL_ENV: "production" }],
    ["a preview with a stray NODE_ENV=development", { NODE_ENV: "development", VERCEL_ENV: "preview" }],
  ];
  for (const [label, env] of secure) {
    withEnv(env, () => {
      assert.equal(playerCookieOptions().secure, true, label);
      assert.equal(playerCookieOptions(0).secure, true, `${label}: signing out too`);
    });
  }
});

test("local development (next dev, vercel dev) keeps the cookie usable on http://localhost", () => {
  withEnv({ NODE_ENV: "development" }, () => assert.equal(playerCookieOptions().secure, false, "next dev"));
  withEnv({ NODE_ENV: "development", VERCEL_ENV: "development" }, () => assert.equal(playerCookieOptions().secure, false, "vercel dev"));
});

test("the rest of the cookie is unchanged: httpOnly, SameSite=Lax, the whole site, 90 days", () => {
  withEnv({ NODE_ENV: "production" }, () => {
    assert.deepEqual(playerCookieOptions(), { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 90 * 24 * 60 * 60 });
  });
});

// U13: the HMAC key had a fixed, public fallback whenever NODE_ENV was not
// "production". It is now the same local-development test as the cookie.
test("the sign-in code key has a fallback only in local development", async () => {
  const { hmac } = await import("../lib/player-auth.ts");
  const saved = { NODE_ENV: process.env.NODE_ENV, VERCEL_ENV: process.env.VERCEL_ENV, secret: process.env.PLAYER_SESSION_SECRET };
  const restore = (k: string, v: string | undefined) => (v === undefined ? delete process.env[k] : (process.env[k] = v));
  try {
    delete process.env.PLAYER_SESSION_SECRET;
    const closed: { NODE_ENV?: string; VERCEL_ENV?: string }[] = [
      {},
      { NODE_ENV: "test" },
      { NODE_ENV: "production" },
      { NODE_ENV: "development", VERCEL_ENV: "preview" },
      { NODE_ENV: "development", VERCEL_ENV: "production" },
    ];
    for (const env of closed) {
      restore("NODE_ENV", env.NODE_ENV);
      restore("VERCEL_ENV", env.VERCEL_ENV);
      assert.throws(() => hmac("x"), /PLAYER_SESSION_SECRET is not configured/, JSON.stringify(env));
    }
    restore("NODE_ENV", "development");
    delete process.env.VERCEL_ENV;
    assert.match(hmac("x"), /^[0-9a-f]{64}$/, "local development still works without a secret");
    process.env.PLAYER_SESSION_SECRET = "set";
    restore("NODE_ENV", "production");
    assert.match(hmac("x"), /^[0-9a-f]{64}$/, "a set secret works anywhere");
  } finally {
    restore("NODE_ENV", saved.NODE_ENV);
    restore("VERCEL_ENV", saved.VERCEL_ENV);
    restore("PLAYER_SESSION_SECRET", saved.secret);
  }
});
