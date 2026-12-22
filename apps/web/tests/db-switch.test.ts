import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDatabaseSwitch } from "../lib/db-switch.ts";

test("database switch: uses the named connection", () => {
  const keep = { ...process.env };
  try {
    process.env.POSTGRES_URL = "postgres://u:p@old-pooler.us-east-1/db";
    process.env.SYD_POSTGRES_URL = "postgres://u:p@new-pooler.ap-southeast-2/db";
    process.env.SYD_POSTGRES_URL_NON_POOLING = "postgres://u:p@new.ap-southeast-2/db";
    delete process.env.DATABASE_URL_VAR;
    applyDatabaseSwitch();
    assert.equal(process.env.POSTGRES_URL, "postgres://u:p@old-pooler.us-east-1/db", "no switch without DATABASE_URL_VAR");
    process.env.DATABASE_URL_VAR = "SYD_POSTGRES_URL";
    applyDatabaseSwitch();
    applyDatabaseSwitch(); // idempotent
    assert.equal(process.env.POSTGRES_URL, "postgres://u:p@new-pooler.ap-southeast-2/db");
    assert.equal(process.env.POSTGRES_URL_NON_POOLING, "postgres://u:p@new.ap-southeast-2/db");
    process.env.DATABASE_URL_VAR = "MISSING_URL";
    process.env.POSTGRES_URL = "postgres://u:p@old-pooler.us-east-1/db";
    applyDatabaseSwitch();
    assert.equal(process.env.POSTGRES_URL, "postgres://u:p@old-pooler.us-east-1/db", "a missing target leaves the site where it is");
    // Works with no POSTGRES_URL at all (the old database's settings removed).
    delete process.env.POSTGRES_URL;
    delete process.env.POSTGRES_URL_NON_POOLING;
    process.env.DATABASE_URL_VAR = "SYD_POSTGRES_URL";
    applyDatabaseSwitch();
    assert.equal(process.env.POSTGRES_URL, "postgres://u:p@new-pooler.ap-southeast-2/db");
    assert.equal(process.env.POSTGRES_URL_NON_POOLING, "postgres://u:p@new.ap-southeast-2/db");
  } finally {
    process.env = keep;
  }
});

test("a production build with the unreachable-database marker switches the database off; nothing else does", async () => {
  const { guardUnreachableDatabase, UNREACHABLE_MARKER } = await import("../lib/db-switch.ts");
  const base = { VERCEL_ENV: "production", POSTGRES_URL: "postgres://x", APP_DATABASE_URL: "postgres://y", DATABASE_URL_VAR: "SYD_POSTGRES_URL", SYD_POSTGRES_URL: "postgres://z" };
  const present = (f: string) => f === UNREACHABLE_MARKER;
  // Marker present, production: every connection variable goes.
  const off: Record<string, string | undefined> = { ...base };
  assert.deepEqual(guardUnreachableDatabase(off, present), { switchedOff: true });
  assert.equal(off.POSTGRES_URL, undefined);
  assert.equal(off.APP_DATABASE_URL, undefined);
  assert.equal(off.SYD_POSTGRES_URL, undefined);
  assert.equal(off.BUILD_DATABASE_UNREACHABLE, "1");
  // No marker: untouched.
  const kept: Record<string, string | undefined> = { ...base };
  assert.deepEqual(guardUnreachableDatabase(kept, () => false), { switchedOff: false });
  assert.equal(kept.POSTGRES_URL, "postgres://x");
  // Not production (a preview or a local build): untouched even with a marker lying about.
  const preview: Record<string, string | undefined> = { ...base, VERCEL_ENV: "preview" };
  assert.deepEqual(guardUnreachableDatabase(preview, present), { switchedOff: false });
  assert.equal(preview.POSTGRES_URL, "postgres://x");
});
