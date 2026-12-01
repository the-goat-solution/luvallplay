// The build's id (build-id.ts, used by vite.config.ts): the same inputs give
// the same id, so the first-screen size the budget measures doesn't move with
// the clock; and two releases still never share one, so what an older build
// saved on the device is dropped (src/lib/offline.ts).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { QueryClient } from "@tanstack/react-query";
import { buildId } from "../build-id.ts";
import { ownerOf, restoreCache, saveCache } from "../src/lib/offline.ts";
import { memoryStorage } from "../src/lib/storage.ts";

const SHA = "0123456789abcdef0123456789abcdef01234567";

test("a commit gives the same id every time, whatever the time", () => {
  assert.equal(buildId({ VERCEL_GIT_COMMIT_SHA: SHA }, 1), buildId({ VERCEL_GIT_COMMIT_SHA: SHA }, 999_999_999_999));
  assert.equal(buildId({ VERCEL_GIT_COMMIT_SHA: SHA }, 1), SHA.slice(0, 12));
  assert.equal(buildId({ GITHUB_SHA: SHA }, 1), SHA.slice(0, 12));
  assert.equal(buildId({ VERCEL_GIT_COMMIT_SHA: SHA, GITHUB_SHA: "f".repeat(40) }, 1), SHA.slice(0, 12), "Vercel's commit first");
});

test("BUILD_ID pins it (the performance budget builds with BUILD_ID=budget)", () => {
  assert.equal(buildId({ BUILD_ID: "budget", VERCEL_GIT_COMMIT_SHA: SHA, GITHUB_SHA: SHA }, 1), "budget");
  assert.equal(buildId({ BUILD_ID: "  ", GITHUB_SHA: SHA }, 1), SHA.slice(0, 12), "blank doesn't count");
});

test("with no commit it is the build's time, as before: every local build is its own", () => {
  assert.equal(buildId({}, 1000), `t${(1000).toString(36)}`);
  assert.notEqual(buildId({}, 1000), buildId({}, 2000));
  assert.equal(buildId({ VERCEL_GIT_COMMIT_SHA: "", GITHUB_SHA: "" }, 1000), `t${(1000).toString(36)}`);
});

test("two releases never share an id, so a new release discards what the old one saved", async () => {
  const a = buildId({ VERCEL_GIT_COMMIT_SHA: SHA }, 1);
  const b = buildId({ VERCEL_GIT_COMMIT_SHA: `f${SHA.slice(1)}` }, 1);
  assert.notEqual(a, b);
  const storage = memoryStorage();
  const token = "tw_0123456789abcdef0123456789abcdef";
  const client = new QueryClient();
  const stop = saveCache(client, storage, () => token, 5, a);
  client.setQueryData(["me", "club", ownerOf(token)], { hello: 1 });
  await new Promise((r) => setTimeout(r, 20));
  stop();
  assert.equal(restoreCache(new QueryClient(), storage, token, Date.now(), a), true, "the same build reads it back");
  assert.equal(restoreCache(new QueryClient(), storage, token, Date.now(), b), false, "the next release doesn't");
});

test("the config uses it, and CI builds for the budget with a pinned id", () => {
  const config = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
  assert.match(config, /__APP_BUILD__: JSON\.stringify\(buildId\(process\.env\)\)/);
  const ci = readFileSync(new URL("../../../.github/workflows/ci.yml", import.meta.url), "utf8");
  assert.match(ci, /- name: Build\n\s+env:\n(?:\s+#.*\n)?\s+BUILD_ID: budget\n\s+run: pnpm --filter app build\n\s+- name: Performance budget/);
  const budget = readFileSync(new URL("../scripts/check-budget.mjs", import.meta.url), "utf8");
  assert.match(budget, /BUILD_ID=budget/, "the budget script says how its build is pinned");
});
