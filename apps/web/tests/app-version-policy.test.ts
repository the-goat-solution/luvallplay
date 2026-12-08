import assert from "node:assert/strict";
import test from "node:test";
import { POLICY, versionPolicy, versionPolicyResponse } from "../lib/app-version-policy.ts";

test("without an override, the built-in policy applies and blocks nobody", () => {
  assert.deepEqual(versionPolicy(undefined), POLICY);
  assert.equal(POLICY.ios.minimum, null);
  assert.equal(POLICY.android.minimum, null);
});

test("an override replaces it, version by version", () => {
  const p = versionPolicy('{"ios":{"minimum":"2.1.2","latest":"2.1.3"},"android":{"minimum":null,"latest":null}}');
  assert.deepEqual(p.ios, { minimum: "2.1.2", latest: "2.1.3" });
  assert.deepEqual(p.android, { minimum: null, latest: null });
});

test("a malformed override or a bad version is ignored, never half-applied", () => {
  assert.deepEqual(versionPolicy("not json"), POLICY);
  assert.deepEqual(versionPolicy('{"ios":{"minimum":"2.1.2"}}'), POLICY);
  const p = versionPolicy('{"ios":{"minimum":"latest","latest":"2.1"},"android":{"minimum":"9.9.9","latest":null}}');
  assert.deepEqual(p.ios, { minimum: null, latest: null });
  assert.equal(p.android.minimum, "9.9.9");
});

test("the response adds each store's link, null while the app isn't live there", () => {
  const r = versionPolicyResponse(POLICY);
  assert.equal(r.ios.latest, "2.1.2");
  assert.ok(r.ios.storeUrl === null || r.ios.storeUrl.startsWith("https://"));
});
