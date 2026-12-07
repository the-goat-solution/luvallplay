// The Google service account key, in every shape it gets pasted in (lib/google-key.ts).
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import { googleServiceAccount, keyShape, normalizePrivateKey } from "../lib/google-key.ts";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const EMAIL = "robot@example-project.iam.gserviceaccount.com";
const env = (key: string, email: string | undefined = EMAIL) => ({ GOOGLE_SERVICE_ACCOUNT_EMAIL: email, GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: key });

const SHAPES: [string, string][] = [
  ["as Google gives it", PEM],
  ["escaped line breaks (\\n)", PEM.replace(/\n/g, "\\n")],
  ["double-escaped (\\\\n)", PEM.replace(/\n/g, "\\\\n")],
  ["Windows line breaks", PEM.replace(/\n/g, "\r\n")],
  ["escaped Windows line breaks", PEM.replace(/\n/g, "\\r\\n")],
  ["in double quotes", `"${PEM.replace(/\n/g, "\\n")}"`],
  ["in single quotes", `'${PEM}'`],
  ["on one line, joined with spaces", PEM.trim().replace(/\n/g, " ")],
  ["with spaces and a blank line around it", `\n  ${PEM}  \n`],
];

for (const [name, value] of SHAPES) {
  test(`a key pasted ${name} is read`, () => {
    const got = googleServiceAccount(env(value));
    assert.ok(got.ok, got.ok ? "" : got.problem);
    if (got.ok) {
      assert.equal(got.email, EMAIL);
      const [first, ...rest] = got.key.trimEnd().split("\n");
      const last = rest.pop();
      assert.equal(first, `-----${"BEGIN"} PRIVATE KEY-----`);
      assert.equal(last, `-----${"END"} PRIVATE KEY-----`);
      for (const line of rest) assert.match(line, /^[A-Za-z0-9+/=]{1,64}$/);
      assert.ok(got.key.endsWith("\n"));
    }
  });
}

test("the whole service-account JSON pasted as the key: its key (and email, if unset) are used", () => {
  const json = JSON.stringify({ type: "service_account", client_email: EMAIL, private_key: PEM });
  const got = googleServiceAccount(env(json, undefined));
  assert.ok(got.ok);
  if (got.ok) assert.equal(got.email, EMAIL);
});

test("what isn't a key says what shape it has, and never any of its content", () => {
  // Made-up content, assembled here so no key-shaped text sits in the file.
  const secretish = ["NOT", "A", "REAL", "KEY", "abcdefghijklmnop"].join("");
  const [begin, end] = ["BEGIN", "END"].map((w) => `-----${w} PRIVATE KEY-----`);
  for (const value of [secretish, `${begin}\\n${secretish}\\n${end}`]) {
    const got = googleServiceAccount(env(value));
    assert.equal(got.ok, false);
    if (!got.ok) {
      assert.match(got.problem, /^GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY (isn't|can't be read as) a private key \(/);
      assert.ok(!got.problem.includes(secretish.slice(0, 10)), "no part of the value");
    }
  }
  assert.equal(googleServiceAccount(env("")).ok, false);
  assert.match(keyShape('"abc'), /starts with a quote/);
});

test("missing settings are named", () => {
  assert.deepEqual(googleServiceAccount({}), { ok: false, problem: "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY is not set." });
  const noEmail = googleServiceAccount({ GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: PEM });
  assert.deepEqual(noEmail, { ok: false, problem: "GOOGLE_SERVICE_ACCOUNT_EMAIL is not set." });
  assert.equal(normalizePrivateKey("nothing"), null);
});

test("every Google client reads the account through lib/google-key.ts, not the raw setting", async () => {
  const { readFileSync } = await import("node:fs");
  for (const file of ["lib/google-calendar.ts", "lib/photo-moderation.ts", "lib/setup-check.ts"]) {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(src, /GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY\?\.replace/, file);
    assert.match(src, /googleServiceAccount\(/, file);
  }
});
