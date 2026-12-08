// Daily data clean-up (W11 task 11.3). Each rule is one parameterised
// statement; the database tests run in CI on Postgres 18 (set
// DATA_GUARD_TEST_URL, as shadow-log.test.ts does).

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";
import { HOUSEKEEPING_RULES, runHousekeeping } from "../lib/housekeeping.ts";

const root = path.resolve(import.meta.dirname, "..");
const NOW = new Date("2026-12-10T12:00:00Z");
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

test("the rules are exactly the five the brief lists, U15's deleted-account absences and the cutover's where-used rows, one statement each", () => {
  assert.deepEqual(
    HOUSEKEEPING_RULES.map((r) => r.id),
    ["player_sessions", "auth_codes", "rate_limits", "stripe_events", "surface_seen", "shadow_log", "deleted_account_absences"],
  );
  for (const r of HOUSEKEEPING_RULES) {
    for (const text of [r.deleteSql, r.countSql]) {
      assert.equal(text.trim().replace(/;$/, "").includes(";"), false, `${r.id} is one statement`);
      assert.match(text, /\$1/, `${r.id} is parameterised`);
    }
    assert.match(r.deleteSql, /^\s*DELETE FROM (player_sessions|auth_codes|rate_limits|stripe_events|player_events|admin_audit_log|player_absences)\b/, r.id);
    assert.match(r.deleteSql, /\bWHERE\b/, `${r.id} has a WHERE`);
  }
  // The club-owned rule names its club; the platform rules don't have one.
  assert.deepEqual(HOUSEKEEPING_RULES.filter((r) => r.scope === "club").map((r) => r.id), ["shadow_log", "deleted_account_absences"]);
  assert.match(HOUSEKEEPING_RULES.find((r) => r.id === "deleted_account_absences")!.deleteSql, /tenant_id = \(SELECT id FROM tenants WHERE slug = \$\d\)/);
  assert.match(HOUSEKEEPING_RULES.find((r) => r.id === "shadow_log")!.deleteSql, /tenant_id = \(SELECT id FROM tenants WHERE slug = \$\d\)/);
});

test("the cron route fails closed on the scheduler's secret, applies only when told to, and is listed everywhere", () => {
  const source = fs.readFileSync(path.join(root, "app/api/cron/housekeeping/route.ts"), "utf8");
  assert.match(source, /cronAuthorized\(request\)/);
  assert.doesNotMatch(source, /process\.env\.CRON_SECRET/);
  assert.match(source, /HOUSEKEEPING_APPLY/);
  const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8")) as { crons: { path: string }[] };
  assert.ok(vercel.crons.some((c) => c.path === "/api/cron/housekeeping"));
});

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `housekeeping_${process.pid}`;

describe("housekeeping rules against a database", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const count = async (table: string) => Number((await c.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n);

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

    await c.query(`INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
                   SELECT 'club-b', 'Club B', status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants ORDER BY id LIMIT 1`).catch(async () => {
      await c.query(`INSERT INTO tenants (slug, name, timezone) VALUES ('club-b', 'Club B', 'Pacific/Auckland')`);
    });
    const { rows: [p] } = await c.query(`INSERT INTO players (email) VALUES ('hk@example.com') RETURNING id`);
    const hash = (s: string) => `${s}-${Math.random()}`;
    // player_sessions: expired (go), live (stay).
    for (const [d, keep] of [[ago(1), false], [ago(0.001), false], [new Date(NOW.getTime() + DAY).toISOString(), true]] as const) {
      await c.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, $3)`, [p.id, hash(keep ? "live" : "dead"), d]);
    }
    // auth_codes: expired >1d (go), used and old (go), used but today (stay: throttling window), live (stay), expired an hour ago (stay).
    const code = (created: string, expires: string, consumed: string | null) =>
      c.query(`INSERT INTO auth_codes (email, code_hash, link_token_hash, expires_at, consumed_at, created_at) VALUES ('hk@example.com', 'c', $1, $2, $3, $4)`, [hash("l"), expires, consumed, created]);
    await code(ago(3), ago(2), null);
    await code(ago(3), ago(2.9), ago(3));
    await code(ago(0.2), ago(0.1), ago(0.19));
    await code(ago(0.01), new Date(NOW.getTime() + 600_000).toISOString(), null);
    await code(ago(0.2), ago(0.04), null);
    // rate_limits: reset 3 days ago (go), 1 day ago (stay), future (stay).
    for (const [k, r] of [["a", ago(3)], ["b", ago(1)], ["c", new Date(NOW.getTime() + 600_000).toISOString()]]) {
      await c.query(`INSERT INTO rate_limits (key_hash, count, reset_at) VALUES ($1, 1, $2)`, [k, r]);
    }
    // stripe_events: 91 days (go), 89 days (stay).
    await c.query(`INSERT INTO stripe_events (event_id, type, processed_at) VALUES ('evt_old', 't', $1), ('evt_new', 't', $2)`, [ago(91), ago(89)]);
    // player_events: where-used rows 91 days (go), 89 days (stay); another event 400 days old (stays).
    await c.query(`INSERT INTO player_events (player_id, event, detail, created_at) VALUES ($1, 'surface_seen', 'app_ios', $2), ($1, 'surface_seen', 'web_profile', $3), ($1, 'app_handover_made', NULL, $4)`, [p.id, ago(91), ago(89), ago(400)]);
    // admin_audit_log, for each club: shadow rows 31d (go), 29d (stay); a real audit row 400d old (stays, always).
    for (const slug of ["three-wolves", "club-b"]) {
      const { rows } = await c.query(`SELECT id FROM tenants WHERE slug = $1`, [slug]);
      if (!rows[0]) continue;
      const t = rows[0].id;
      await c.query(`INSERT INTO admin_audit_log (actor_kind, action, target, tenant_id, at) VALUES
        ('system', 'shadow.settings', 'clean', $1, $2), ('system', 'shadow.routing', 'differ', $1, $3),
        ('system', 'member.removed', 'x', $1, $4), ('system', 'shadowy.thing', 'x', $1, $2)`, [t, ago(31), ago(29), ago(400)]);
    }
  });

  after(async () => {
    await c?.end();
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.end();
  });

  test("a dry run counts and deletes nothing", async () => {
    const before = [await count("player_sessions"), await count("auth_codes"), await count("rate_limits"), await count("stripe_events"), await count("admin_audit_log")];
    const out = await runHousekeeping(c, { apply: false, now: NOW, scope: "platform" });
    assert.deepEqual(Object.fromEntries(out.map((r) => [r.id, r.matched])), { player_sessions: 2, auth_codes: 2, rate_limits: 1, stripe_events: 1, surface_seen: 1 });
    assert.ok(out.every((r) => r.deleted === 0));
    const after = [await count("player_sessions"), await count("auth_codes"), await count("rate_limits"), await count("stripe_events"), await count("admin_audit_log")];
    assert.deepEqual(after, before);
  });

  test("platform rules delete only what the brief lists", async () => {
    const out = await runHousekeeping(c, { apply: true, now: NOW, scope: "platform" });
    assert.deepEqual(Object.fromEntries(out.map((r) => [r.id, r.deleted])), { player_sessions: 2, auth_codes: 2, rate_limits: 1, stripe_events: 1, surface_seen: 1 });
    assert.equal(await count("player_sessions"), 1);
    assert.equal(await count("auth_codes"), 3);
    assert.deepEqual((await c.query(`SELECT key_hash FROM rate_limits ORDER BY 1`)).rows.map((r) => r.key_hash), ["b", "c"]);
    assert.deepEqual((await c.query(`SELECT event_id FROM stripe_events`)).rows.map((r) => r.event_id), ["evt_new"]);
    assert.deepEqual((await c.query(`SELECT coalesce(detail, event) AS d FROM player_events ORDER BY id`)).rows.map((r) => r.d), ["web_profile", "app_handover_made"]);
    // Run again: nothing left to do.
    const again = await runHousekeeping(c, { apply: true, now: NOW, scope: "platform" });
    assert.ok(again.every((r) => r.deleted === 0));
  });

  test("the shadow-log rule deletes one club's old shadow rows and nothing of another club's", async () => {
    const total = await count("admin_audit_log");
    const out = await runHousekeeping(c, { apply: true, now: NOW, scope: "club", clubSlug: "club-b" });
    assert.deepEqual(out.map((r) => [r.id, r.deleted]), [["shadow_log", 1], ["deleted_account_absences", 0]]);
    assert.equal(await count("admin_audit_log"), total - 1);
    const { rows } = await c.query(
      `SELECT t.slug, a.action FROM admin_audit_log a JOIN tenants t ON t.id = a.tenant_id WHERE a.action IN ('shadow.settings', 'shadow.routing', 'member.removed', 'shadowy.thing') ORDER BY 1, 2`,
    );
    const b = rows.filter((r) => r.slug === "club-b").map((r) => r.action);
    assert.deepEqual(b, ["member.removed", "shadow.routing", "shadowy.thing"]);
    const other = rows.filter((r) => r.slug !== "club-b").map((r) => r.action);
    assert.ok(other.includes("shadow.settings"), "the other club's old shadow row is still there");
  });

  test("the club rule refuses to run without a club", async () => {
    await assert.rejects(runHousekeeping(c, { apply: true, now: NOW, scope: "club" }), /club/i);
  });
});
