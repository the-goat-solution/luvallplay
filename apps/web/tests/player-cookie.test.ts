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
