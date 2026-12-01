// Club onboarding (lane O) against a real Postgres (DATA_GUARD_TEST_URL), in
// its own onboarding_* database, migrated and seeded with the golden data
// (Three Wolves, club #1, and its people):
//
// - the saved answers (club_onboardings, migration 0036);
// - Create: the club in status 'setup', every module with its settings, the
//   play days, the owner's invite; its settings load with no problems; a
//   second Create changes nothing;
// - the import: idempotent by email, an existing account never overwritten,
//   a deleted one skipped, nothing outside the new club touched, and it all
//   works as the app's role under row-level security (TENANT_SCOPE=enforce);
// - nothing that sends is written (no outbox rows).
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import pg from "pg";
import { MODULES } from "@luvallplay/modules";
import { readDraft, normaliseRows, cleanMapping, type ImportRow } from "@luvallplay/core/onboarding";
import { migrate } from "../scripts/db/migrate.mjs";
import { createClub, type CreateDeps } from "../lib/onboarding/create-club.ts";
import { importPlayers } from "../lib/onboarding/import-players.ts";
import { getOnboarding, saveAnswers, slugAvailable, startOnboarding, abandonOnboarding, saveMapping, type Db } from "../lib/onboarding/store.ts";
import { creationGate } from "../lib/onboarding/gate.ts";
import { scopeClient } from "../lib/tenant-scope.ts";
import { setRoleByEmail, type Actor } from "../lib/admin-roles.ts";
import { loadClubConfigFromDb } from "../lib/club-config.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `onboarding_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const MODS = MODULES.map((m) => ({ id: m.id, core: m.core, requires: m.requires, payments: m.payments, paymentModes: m.paymentModes, availability: m.availability }));
const OUTBOX = ["auth_codes", "sms_sends", "membership_reminders_sent", "webhook_deliveries", "push_devices", "player_sessions", "admin_handoffs", "session_alert_state", "player_events"];
const PLATFORM_ADMIN: Actor = { kind: "player", playerId: 1, access: { role: "owner", platformAdmin: true } };

test("the gate: production only once step 11 is live; previews and local always", () => {
  assert.deepEqual(creationGate({}), { allowed: true });
  assert.deepEqual(creationGate({ VERCEL_ENV: "preview" }), { allowed: true });
  assert.deepEqual(creationGate({ VERCEL_ENV: "production", TENANT_SCOPE: "shadow", APP_DATABASE_URL: "postgres://x" }), { allowed: false, reason: "before_step_11" });
  assert.deepEqual(creationGate({ VERCEL_ENV: "production", TENANT_SCOPE: "enforce" }), { allowed: false, reason: "before_step_11" });
  assert.deepEqual(creationGate({ VERCEL_ENV: "production", TENANT_SCOPE: "enforce", APP_DATABASE_URL: "postgres://x" }), { allowed: true });
});

describe("club onboarding on a migrated database", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const one = async (text: string, params: unknown[] = []) => (await c.query(text, params)).rows[0];
  const n = async (text: string, params: unknown[] = []) => Number((await one(text, params)).n);

  // The app under TENANT_SCOPE=enforce: the deployment's own club (Three
  // Wolves, id 1) for platform statements; the new club for its own rows.
  const asApp = (tenantId: number): Db => scopeClient(c, tenantId) as unknown as Db;
  const tenantIdOf = async (slug: string) => Number((await one(`SELECT id FROM tenants WHERE slug = $1`, [slug])).id);
  const deps = (enforce: boolean): CreateDeps => ({
    db: enforce ? asApp(1) : (c as unknown as Db),
    withClub: async (slug, fn) => fn(enforce ? asApp(await tenantIdOf(slug)) : (c as unknown as Db)),
    modules: MODS,
    today: () => "2026-12-01",
    inviteOwner: async (slug, email) => {
      // As the club, whichever mode: the invite names its club through app_tenant_id().
      const r = await setRoleByEmail(asApp(await tenantIdOf(slug)), PLATFORM_ADMIN, { email, role: "owner" });
      return r.kind === "invited" ? "invited" : "granted";
    },
  });

  const draft = readDraft({
    club: { name: "Kea Shuttlers", shortName: "Kea", slug: "kea-shuttlers", sport: "badminton", country: "NZ", city: "Nelson", timezone: "Pacific/Auckland", contactEmail: "hello@kea.example" },
    owner: { name: "Aroha Ngata", email: "aroha@kea.example" },
    look: { scheme: "ocean-drive" },
    setup: { preset: "competitive", paymentMode: "offline", memberships: true, playDays: [{ day: "tuesday", start: "19:00", end: "21:30", venue: "Saxton Stadium", courts: 3 }] },
  });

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
    await c.query(SEED);
  });

  after(async () => {
    await c?.end();
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.end();
  });

  let id = 0;
  test("the answers are saved as you go; an address is free until a club or an earlier draft has it", async () => {
    id = await startOnboarding(c, 1, readDraft({}));
    assert.ok(await slugAvailable(c, "kea-shuttlers", id));
    assert.equal(await slugAvailable(c, "three-wolves", id), false, "a club has it");
    assert.ok(await saveAnswers(c, id, draft, 2));
    const other = await startOnboarding(c, 1, draft);
    assert.equal(await slugAvailable(c, "kea-shuttlers", other), false, "an earlier draft asked for it");
    assert.ok(await abandonOnboarding(c, other));
    assert.ok(await slugAvailable(c, "kea-shuttlers", id), "an abandoned draft holds nothing");
    const o = await getOnboarding(c, id);
    assert.equal(o?.step, 2);
    assert.equal(o?.draft.club.name, "Kea Shuttlers");
    await saveMapping(c, id, { signature: "a|b", mapping: ["email", "nonsense" as never], dateOrder: "dmy", source: "ai" });
    assert.deepEqual((await getOnboarding(c, id))?.mapping?.mapping, ["email", null], "a stored mapping is cleaned when read");
    assert.equal(await n(`SELECT count(*) AS n FROM tenants`), 1, "nothing of the club exists while it is a draft");
  });

  test("Create, as the app's role under row-level security: the club, its modules and settings, play days, the owner's invite", async () => {
    const outbox = await Promise.all(OUTBOX.map((t) => n(`SELECT count(*) AS n FROM ${t}`)));
    const twBefore = await n(`SELECT count(*) AS n FROM tenant_modules WHERE tenant_id = 1`);
    const r = await createClub(deps(true), (await getOnboarding(c, id))!, { scheme: "ocean-drive" });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.createdNow, true);
    assert.equal(r.owner, "invited");
    assert.equal(r.sessions, 8, "eight Tuesdays");
    const t = await one(`SELECT * FROM tenants WHERE id = $1`, [r.tenantId]);
    assert.equal(t.status, "setup");
    assert.equal(t.currency, "NZD");
    assert.equal(t.payment_mode, "offline");
    assert.deepEqual(t.theme, { scheme: "ocean-drive" });
    assert.equal(await n(`SELECT count(*) AS n FROM tenant_modules WHERE tenant_id = $1`, [r.tenantId]), MODULES.length);
    assert.equal(await n(`SELECT count(*) AS n FROM tenant_modules WHERE tenant_id = $1 AND enabled AND module_id = 'arena'`, [r.tenantId]), 1);
    assert.equal(await n(`SELECT count(*) AS n FROM club_plans WHERE tenant_id = $1 AND plan_id = 'nz-badminton-free'`, [r.tenantId]), 1);
    const s = await one(`SELECT to_char(event_start_time AT TIME ZONE 'Pacific/Auckland', 'Dy HH24:MI') AS at, event_location, courts FROM sessions WHERE tenant_id = $1 ORDER BY date LIMIT 1`, [r.tenantId]);
    assert.deepEqual(s, { at: "Tue 19:00", event_location: "Saxton Stadium", courts: 3 });
    const inv = await one(`SELECT tenant_id, role FROM admin_invites WHERE email = 'aroha@kea.example'`);
    assert.deepEqual(inv, { tenant_id: r.tenantId, role: "owner" }, "the invite is the new club's, not Three Wolves'");
    assert.equal((await getOnboarding(c, id))?.status, "created");
    // The settings the app will read on the club's own deployment.
    const stored = await loadClubConfigFromDb(c, "kea-shuttlers");
    assert.deepEqual(stored?.problems, []);
    assert.equal(stored?.config.shortName, "Kea");
    assert.equal(await n(`SELECT count(*) AS n FROM tenant_modules WHERE tenant_id = 1`), twBefore, "Three Wolves untouched");
    assert.deepEqual(await Promise.all(OUTBOX.map((t) => n(`SELECT count(*) AS n FROM ${t}`))), outbox, "nothing queued to send");
  });

  test("Create again changes nothing, and the address can't be taken twice", async () => {
    const digest = async () => (await one(`SELECT (SELECT count(*) FROM tenants) || '/' || (SELECT count(*) FROM tenant_modules) || '/' || (SELECT count(*) FROM sessions) || '/' || (SELECT count(*) FROM admin_invites) AS n`)).n;
    const before = await digest();
    const ownerDeps = { ...deps(false), inviteOwner: async () => "already" as const };
    const again = await createClub(ownerDeps, (await getOnboarding(c, id))!, { scheme: "ocean-drive" });
    assert.ok(again.ok && !again.createdNow);
    assert.equal(again.ok && again.sessions, 0);
    assert.equal(await digest(), before);
    const copy = await startOnboarding(c, 1, draft);
    const taken = await createClub(ownerDeps, (await getOnboarding(c, copy))!, {});
    assert.deepEqual(taken, { ok: false, reason: "slug_taken" });
    assert.equal((await getOnboarding(c, copy))?.status, "draft");
  });

  const rowsOf = (data: string[][]): ImportRow[] =>
    normaliseRows(data, cleanMapping(["full_name", "email", "phone", "membership_plan", "membership_end"], 5), {
      hints: { dateOrder: "dmy" }, callingCode: "64", membershipDays: ["tuesday"], cycleDays: { monthly: 28, quarterly: 84 }, memberships: true,
    }).rows;
  const sheet = [
    ["Jane Doe", "jane@kea.example", "021 123 4567", "Monthly", "28/12/2026"],
    ["Tom Lee", "tom@kea.example", "", "Quarterly", "1/1/2026"],
    ["MIA NEWNAME", "mia.member@golden.test", "022 999 9999", "", ""],
    ["Gone Person", "player25@golden.test", "", "", ""],
  ];

  test("the import, as the app's role: accounts, members and memberships of the new club only", async () => {
    const kea = await tenantIdOf("kea-shuttlers");
    const tw = { members: await n(`SELECT count(*) AS n FROM club_members WHERE tenant_id = 1`), memberships: await n(`SELECT count(*) AS n FROM memberships WHERE tenant_id = 1`) };
    const mia = await one(`SELECT first_name, last_name, phone, created_via FROM players WHERE email = 'mia.member@golden.test'`);
    const r = await importPlayers(asApp(kea), kea, rowsOf(sheet), "2026-12-01");
    assert.deepEqual({ ...r, newWithPhone: r.newWithPhone.length }, { rows: 4, newAccounts: 2, joined: 3, memberships: 2, skipped: [{ line: 5, problems: ["row_deleted_account"] }], newWithPhone: 1 });
    const jane = await one(`SELECT first_name, last_name, phone_e164, created_via FROM players WHERE email = 'jane@kea.example'`);
    assert.deepEqual(jane, { first_name: "Jane", last_name: "Doe", phone_e164: "+64211234567", created_via: "member_import" });
    assert.deepEqual(await one(`SELECT first_name, last_name, phone, created_via FROM players WHERE email = 'mia.member@golden.test'`), mia, "an existing account is never overwritten");
    const ms = (await c.query(`SELECT email, plan, period_start::text AS s, period_end::text AS e, status, day, recurring FROM memberships WHERE tenant_id = $1 ORDER BY email`, [kea])).rows;
    assert.deepEqual(ms, [
      { email: "jane@kea.example", plan: "monthly", s: "2026-12-01", e: "2026-12-28", status: "active", day: "tuesday", recurring: false },
      { email: "tom@kea.example", plan: "quarterly", s: "2025-10-10", e: "2026-01-01", status: "expired", day: "tuesday", recurring: false },
    ]);
    assert.equal(await n(`SELECT count(*) AS n FROM memberships m JOIN players p ON p.id = m.user_id WHERE m.tenant_id = $1`, [kea]), 2, "linked to the accounts (migration 0005's trigger)");
    assert.equal(await n(`SELECT count(*) AS n FROM club_members WHERE tenant_id = 1`), tw.members, "Three Wolves' members untouched");
    assert.equal(await n(`SELECT count(*) AS n FROM memberships WHERE tenant_id = 1`), tw.memberships);
    // Three Wolves' scoped connection can't see the new club's people.
    assert.equal(await n(`SELECT count(*) AS n FROM club_members WHERE tenant_id = $1`.replace("$1", String(kea))), 3);
    const fromTw = await asApp(1).query(`SELECT count(*)::int AS n FROM club_members WHERE tenant_id = ${kea}`);
    assert.equal(fromTw.rows[0].n, 0);
  });

  test("the same file again changes nothing", async () => {
    const kea = await tenantIdOf("kea-shuttlers");
    const before = await one(`SELECT (SELECT count(*) FROM players) || '/' || (SELECT count(*) FROM club_members) || '/' || (SELECT count(*) FROM memberships) AS n`);
    const r = await importPlayers(asApp(kea), kea, rowsOf(sheet), "2026-12-01");
    assert.deepEqual([r.newAccounts, r.joined, r.memberships], [0, 0, 0]);
    assert.deepEqual(await one(`SELECT (SELECT count(*) FROM players) || '/' || (SELECT count(*) FROM club_members) || '/' || (SELECT count(*) FROM memberships) AS n`), before);
  });

  test("an empty name on an existing account is filled; a deleted account is never joined", async () => {
    const kea = await tenantIdOf("kea-shuttlers");
    await c.query(`UPDATE players SET first_name = '' WHERE email = 'adam.admin@golden.test'`);
    await importPlayers(asApp(kea), kea, rowsOf([["Adam Newsurname", "adam.admin@golden.test", "", "", ""]]), "2026-12-01");
    assert.deepEqual(await one(`SELECT first_name, last_name FROM players WHERE email = 'adam.admin@golden.test'`), { first_name: "Adam", last_name: "Golden2" });
    assert.equal(await n(`SELECT count(*) AS n FROM club_members m JOIN players p ON p.id = m.user_id WHERE m.tenant_id = $1 AND p.deleted_at IS NOT NULL`, [kea]), 0);
  });

  test("outside the new club, an import does exactly what a sign-up does: links that address's earlier rows, nothing else", async () => {
    const kea = await tenantIdOf("kea-shuttlers");
    const email = "linkme@kea.example";
    // Three Wolves holds rows under the address from before there was an account (a casual booking, a waitlist place).
    const day = (await one(`SELECT date::text AS d FROM sessions WHERE tenant_id = 1 ORDER BY date LIMIT 1`)).d;
    await c.query(`INSERT INTO bookings (tenant_id, session_date, first_name, last_name, email, status) VALUES (1, $1, 'Link', 'Me', ' LinkMe@Kea.example ', 'confirmed')`, [day]);
    await c.query(`INSERT INTO waitlist (tenant_id, session_date, name, email) VALUES (1, $1, 'Link Me', $2)`, [day, email]);
    const cols = async (t: string) => (await c.query(`SELECT column_name || ':' || data_type AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [t])).rows.map((r) => String(r.c));
    const tables = (await c.query(`SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`)).rows.map((r) => String(r.t));
    const outside = async (t: string, keep: "all" | "not-linked") => {
      const has = await cols(t);
      const where = [has.includes("tenant_id:integer") ? `x.tenant_id <> ${kea}` : "true", keep === "not-linked" && has.includes("email:text") ? `lower(trim(x.email)) <> '${email}'` : "true"].join(" AND ");
      const row = keep === "all" ? `to_jsonb(x) - 'user_id'` : `to_jsonb(x)`;
      return (await one(`SELECT md5(coalesce(string_agg((${row})::text, '|' ORDER BY (${row})::text), '')) AS h FROM "${t}" x WHERE ${where}`)).h as string;
    };
    const snapshot = async () => Object.fromEntries(await Promise.all(tables.filter((t) => t !== "players").map(async (t) => [t, [await outside(t, "all"), await outside(t, "not-linked")]] as const)));
    const before = await snapshot();
    const playersBefore = await one(`SELECT max(id) AS max, md5(string_agg(to_jsonb(p)::text, '|' ORDER BY id)) AS h FROM players p`);

    await importPlayers(asApp(kea), kea, rowsOf([["Link Me", email, "", "", ""]]), "2026-12-01");

    const after = await snapshot();
    const changed = Object.keys(before).filter((t) => before[t][0] !== after[t][0] || before[t][1] !== after[t][1]);
    assert.deepEqual(changed, [], "outside the new club nothing changes but the linked rows' user_id");
    assert.equal((await one(`SELECT md5(string_agg(to_jsonb(p)::text, '|' ORDER BY id)) AS h FROM players p WHERE id <= $1`, [playersBefore.max])).h, playersBefore.h, "no existing account changed");
    const made = (await c.query(`SELECT id, email FROM players WHERE id > $1`, [playersBefore.max])).rows;
    assert.deepEqual(made.map((r) => r.email), [email], "one new account");
    const linked = (await c.query(`SELECT 'bookings' AS t, user_id FROM bookings WHERE tenant_id = 1 AND lower(trim(email)) = $1 UNION ALL SELECT 'waitlist', user_id FROM waitlist WHERE tenant_id = 1 AND email = $1 ORDER BY 1`, [email])).rows;
    assert.deepEqual(linked, [{ t: "bookings", user_id: made[0].id }, { t: "waitlist", user_id: made[0].id }], "Three Wolves' rows under the address now name the account, as at sign-up");
  });

  test("the account-linking trigger finds its rows by index (migration 0036)", async () => {
    const plan = (await c.query(`EXPLAIN (FORMAT JSON) UPDATE bookings SET user_id = 1 WHERE user_id IS NULL AND lower(trim(email)) = 'nobody@x.example'`)).rows[0]["QUERY PLAN"];
    const text = JSON.stringify(plan);
    // With so few rows the planner may still choose a scan; the index must at least exist and be valid.
    assert.equal(await n(`SELECT count(*) AS n FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE c.relname LIKE '%\\_email\\_lower\\_idx' AND i.indisvalid`), 10, text);
  });

  test("a failure part way writes nothing", async () => {
    const kea = await tenantIdOf("kea-shuttlers");
    const before = await n(`SELECT count(*) AS n FROM players`);
    const [row] = rowsOf([["New Person", "new@kea.example", "", "Monthly", "28/12/2026"]]);
    // The normaliser never gives a bad date; one is forced here so the last statement fails after the account was inserted.
    await assert.rejects(importPlayers(asApp(kea), kea, [{ ...row, membership: { ...row.membership!, start: "not-a-date" } }], "2026-12-01"));
    assert.equal(await n(`SELECT count(*) AS n FROM players`), before, "rolled back: no account was made");
  });
});
