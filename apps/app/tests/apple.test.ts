// Sign in with Apple, the page's side (build plan §4.8, step 12): only the
// iOS store app has it; each sign-in gets its own nonce, Apple gets its
// SHA-256 and the server the value; closing Apple's sheet isn't an error.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { applePlugin, askApple, newNonce, sha256Hex, type ApplePlugin } from "../src/lib/native/apple.ts";

const g = globalThis as { Capacitor?: unknown };
const shell = (platform: string, plugins: Record<string, unknown>) => {
  g.Capacitor = { isNativePlatform: () => platform !== "web", getPlatform: () => platform, Plugins: plugins };
};
afterEach(() => {
  delete g.Capacitor;
});

test("only the iOS store app has the plugin: not a browser, not Android", () => {
  const fake = { authorize: async () => ({ identityToken: "x" }) };
  assert.equal(applePlugin(), undefined, "a browser");
  shell("android", { SignInWithApple: fake });
  assert.equal(applePlugin(), undefined, "Android, even if something registered the name");
  shell("ios", {});
  assert.equal(applePlugin(), undefined, "an iOS build without the plugin");
  shell("ios", { SignInWithApple: fake });
  assert.equal(applePlugin(), fake);
});

test("a nonce is 32 random bytes, base64url, new each time; Apple gets its SHA-256 in hex", async () => {
  const a = newNonce();
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, newNonce());
  assert.equal(await sha256Hex(a), createHash("sha256").update(a).digest("hex"));
});

test("a sign-in: Apple is asked with the hash, the server gets the nonce, Apple's code and the name", async () => {
  let asked = "";
  const apple: ApplePlugin = {
    authorize: async ({ nonce }) => {
      asked = nonce;
      return { identityToken: "id.token.here", authorizationCode: "c0de", givenName: " Mia ", familyName: "Tran" };
    },
  };
  const out = await askApple(apple);
  assert.ok(out.ok);
  assert.equal(asked, await sha256Hex(out.body.nonce));
  assert.deepEqual({ ...out.body, nonce: "" }, { identityToken: "id.token.here", authorizationCode: "c0de", nonce: "", givenName: "Mia", familyName: "Tran" });
});

test("later sign-ins have no name (Apple sends it once): null, not empty", async () => {
  const out = await askApple({ authorize: async () => ({ identityToken: "t" }) });
  assert.ok(out.ok);
  assert.equal(out.body.givenName, null);
  assert.equal(out.body.familyName, null);
  assert.equal(out.body.authorizationCode, null);
});

test("closing Apple's sheet is a cancel (nothing to say); anything else is a failure", async () => {
  const fails = (err: unknown): ApplePlugin => ({ authorize: async () => { throw err; } });
  assert.deepEqual(await askApple(fails({ code: "canceled", message: "Closed by the person." })), { ok: false, canceled: true });
  assert.deepEqual(await askApple(fails({ code: "failed" })), { ok: false, canceled: false });
  assert.deepEqual(await askApple(fails(new Error("boom"))), { ok: false, canceled: false });
  assert.deepEqual(await askApple({ authorize: async () => ({ identityToken: "" }) }), { ok: false, canceled: false });
  assert.deepEqual(await askApple(undefined), { ok: false, canceled: false });
});
