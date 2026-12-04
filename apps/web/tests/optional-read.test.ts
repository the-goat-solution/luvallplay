// A read from a table a database may not have (readIfTableExists): the Arena's
// live-score lookup read pv_arena_match_stats, which preview databases lacked
// until migration 0054, and the whole Arena state failed with it (42P01).
// Only "the table doesn't exist" reads as empty; every other error still throws.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readIfTableExists } from "../lib/moderation/optional-table.ts";

const pgError = (code: string, message: string) => Object.assign(new Error(message), { code });

test("a missing table reads as no rows, and is logged once per table", async () => {
  const warn = console.warn;
  const lines: string[] = [];
  console.warn = (...a: unknown[]) => void lines.push(a.join(" "));
  try {
    const missing = () => Promise.reject(pgError("42P01", 'relation "pv_t_once" does not exist'));
    assert.deepEqual(await readIfTableExists("pv_t_once", missing), { rows: [] });
    assert.deepEqual(await readIfTableExists("pv_t_once", missing), { rows: [] });
    assert.equal(lines.filter((l) => l.includes("pv_t_once")).length, 1);
  } finally {
    console.warn = warn;
  }
});

test("rows come through unchanged when the table is there", async () => {
  const rows = [{ challenge_id: 1, status: "final" }];
  assert.deepEqual(await readIfTableExists("t", async () => ({ rows })), { rows });
});

test("every other error is thrown as before", async () => {
  await assert.rejects(readIfTableExists("t", () => Promise.reject(pgError("42703", "column does not exist"))), { code: "42703" });
  await assert.rejects(readIfTableExists("t", () => Promise.reject(new Error("relation does not exist"))), /relation/, "words alone don't count");
  await assert.rejects(readIfTableExists("t", () => Promise.reject(pgError("57014", "canceling statement due to statement timeout"))), { code: "57014" });
});

test("the Arena's world reads match stats through readIfTableExists", () => {
  const src = readFileSync(new URL("../lib/arena-db.ts", import.meta.url), "utf8");
  assert.match(src, /readIfTableExists\(T\.matchStats, \(\) =>\s*sql\.query\(`SELECT challenge_id, status, live/);
});

test("migration 0054 creates the preview copy of arena_match_stats, idempotently", () => {
  const sqlText = readFileSync(new URL("../../../packages/db/migrations/0054_pv_arena_match_stats.sql", import.meta.url), "utf8");
  assert.match(sqlText, /CREATE TABLE IF NOT EXISTS pv_arena_match_stats \(/);
  assert.match(sqlText, /CONSTRAINT pv_arena_match_stats_pkey PRIMARY KEY \(challenge_id\)/);
  const create = sqlText.slice(sqlText.indexOf("CREATE TABLE"));
  assert.doesNotMatch(create, /tenant_id/, "the preview copies have no club column");
});
