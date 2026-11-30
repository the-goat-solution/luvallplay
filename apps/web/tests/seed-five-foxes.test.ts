// The 5 Foxes test club (scripts/db/seed-five-foxes.mjs): a second club that
// looks real, for multi-club and Social testing on a COPY of production.
// Against a real Postgres (DATA_GUARD_TEST_URL), in its own foxes_* database.
// The script is run as a separate process, exactly as an operator runs it.
// Made-up people only: the two "owners" are golden-seed accounts.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `foxes_seed_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const SCRIPT = "scripts/db/seed-five-foxes.mjs";
const PROD_HOST = "ep-shiny-rain-a76n3kg6.ap-southeast-2.aws.neon.tech";
// Tables that queue or record outgoing messages, sign-ins and devices: the seed writes none of them.
const OUTBOX_TABLES = ["auth_codes", "sms_sends", "membership_reminders_sent", "webhook_deliveries", "push_devices", "push_prefs", "player_sessions", "admin_handoffs", "session_alert_state", "player_events"];

type Run = { status: number | null; out: string };
function run(args: string[], env: Record<string, string | undefined>): Run {
  const clean: Record<string, string | undefined> = { ...process.env };
  for (const k of ["VERCEL_ENV", "TENANT_SCOPE", "APP_DATABASE_URL", "DB_DRIVER", "PRODUCTION_DATABASE_HOSTS", "POSTGRES_URL", "DATABASE_URL_VAR", "SOCIAL_PILOT_TENANTS"]) delete clean[k];
  const r = spawnSync(process.execPath, ["--no-warnings", "--import", "./tests/register.mjs", SCRIPT, ...args], { encoding: "utf8", env: { ...clean, ...env } });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}

describe("production refusal before any connection", () => {
  const url = `postgres://user:pw@${PROD_HOST}/neondb`;
  test("VERCEL_ENV=production is refused, whatever else is set", () => {
    const r = run(["--apply"], { POSTGRES_URL: "postgres://postgres:postgres@localhost:5432/nowhere", PRODUCTION_DATABASE_HOSTS: PROD_HOST, VERCEL_ENV: "production" });
    assert.equal(r.status, 2, r.out);
    assert.match(r.out, /VERCEL_ENV=production/);
  });
  test("the known production host is refused even with PRODUCTION_DATABASE_HOSTS unset or naming something else", () => {
    for (const hosts of [undefined, "ep-other-branch-123.ap-southeast-2.aws.neon.tech"]) {
      const r = run([], { POSTGRES_URL: url.replace(PROD_HOST, PROD_HOST.replace("ep-shiny-rain-a76n3kg6", "ep-shiny-rain-a76n3kg6-pooler")), PRODUCTION_DATABASE_HOSTS: hosts });
      assert.equal(r.status, 2, r.out);
      assert.match(r.out, /production/i);
    }
  });
  test("without PRODUCTION_DATABASE_HOSTS the copy can't be proved, as for a preview", () => {
    const r = run([], { POSTGRES_URL: "postgres://postgres:postgres@localhost:5432/nowhere" });
    assert.equal(r.status, 2, r.out);
    assert.match(r.out, /PRODUCTION_DATABASE_HOSTS is not set/);
  });
  test("a host listed in PRODUCTION_DATABASE_HOSTS, or an APP_DATABASE_URL pointing there, is refused", () => {
    const a = run(["--apply"], { POSTGRES_URL: "postgres://postgres:postgres@localhost:5432/nowhere", PRODUCTION_DATABASE_HOSTS: "localhost" });
    assert.equal(a.status, 2, a.out);
    const b = run(["--apply"], { POSTGRES_URL: "postgres://postgres:postgres@localhost:5432/nowhere", PRODUCTION_DATABASE_HOSTS: PROD_HOST, APP_DATABASE_URL: url });
    assert.equal(b.status, 2, b.out);
  });
  test("the step-11 flag alone is not enough: TENANT_SCOPE=enforce and APP_DATABASE_URL are needed too", () => {
    for (const extra of [{}, { TENANT_SCOPE: "shadow", APP_DATABASE_URL: url }, { TENANT_SCOPE: "enforce" }]) {
      const r = run(["--apply", "--production-ok-step-11-live"], { POSTGRES_URL: url, PRODUCTION_DATABASE_HOSTS: PROD_HOST, ...extra });
      assert.equal(r.status, 2, `${JSON.stringify(extra)}: ${r.out}`);
    }
  });
});

describe("a URL whose host doesn't say where it connects is refused", () => {
  const prod = `ep-shiny-rain-a76n3kg6.ap-southeast-2.aws.neon.tech`;
  const copy = "ep-copy-branch-123.ap-southeast-2.aws.neon.tech";
  const base = { PRODUCTION_DATABASE_HOSTS: PROD_HOST };
  test("pg-connection-string's host and hostaddr, and Neon's endpoint option, are refused before any connection, even with step 11 live", () => {
    for (const url of [
      `postgres://user:pw@${copy}/neondb?host=${prod}`,
      `postgres://user:pw@${copy}/neondb?sslmode=require&HOST=${prod}`,
      `postgres://user:pw@${copy}/neondb?hostaddr=203.0.113.7`,
      `postgres://user:pw@${copy}/neondb?options=endpoint%3Dep-shiny-rain-a76n3kg6`,
      `postgres://user:${encodeURIComponent("endpoint=ep-shiny-rain-a76n3kg6;pw")}@${copy}/neondb`,
      `postgres://user:endpoint=ep-shiny-rain-a76n3kg6$pw@${copy}/neondb`,
      `postgres:///neondb`,
    ]) {
      for (const env of [{ ...base, POSTGRES_URL: url }, { ...base, POSTGRES_URL: `postgres://postgres:postgres@localhost:5432/nowhere`, APP_DATABASE_URL: url }]) {
        const r = run(["--apply", "--production-ok-step-11-live"], { ...env, TENANT_SCOPE: "enforce", APP_DATABASE_URL: env.APP_DATABASE_URL ?? `postgres://app:pw@${copy}/neondb` });
        assert.equal(r.status, 2, `${url}: ${r.out}`);
        assert.match(r.out, /Refusing: (POSTGRES_URL|APP_DATABASE_URL) (carries a "(host|hostaddr|options)" parameter|names a Neon endpoint in its password|names no host)/, url);
        assert.match(r.out, /Nothing was written/);
      }
    }
  });
  test("each is named as a reason, and a plain URL has none of them", async () => {
    const { connectionUrlProblems, productionReasons } = await import("../scripts/db/seed-five-foxes.mjs");
    assert.deepEqual(connectionUrlProblems("POSTGRES_URL", `postgres://user:pw@${copy}/neondb?sslmode=require&application_name=seed`), []);
    assert.deepEqual(connectionUrlProblems("POSTGRES_URL", undefined), []);
    assert.deepEqual(connectionUrlProblems("POSTGRES_URL", `postgres://user:pw@${copy}/neondb?host=${prod}&options=x`), [
      'POSTGRES_URL carries a "host" parameter, which can send the connection somewhere other than its host',
      'POSTGRES_URL carries a "options" parameter, which can send the connection somewhere other than its host',
    ]);
    assert.deepEqual(connectionUrlProblems("APP_DATABASE_URL", "not a url"), ["APP_DATABASE_URL can't be read as a URL"]);
    assert.ok(productionReasons({ ...base, POSTGRES_URL: `postgres://user:pw@${copy}/neondb?hostaddr=1.2.3.4` }).some((r: string) => r.includes('"hostaddr"')));
    assert.deepEqual(productionReasons({ ...base, POSTGRES_URL: `postgres://user:pw@${copy}/neondb?sslmode=require` }), []);
  });
});

describe("5 Foxes seed on a migrated database", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  let dbUrl = "";
  const OWNER_A = "olivia.owner@golden.test";
  const OWNER_B = "mia.member@golden.test";
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const rows = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows;
  const env = () => ({ POSTGRES_URL: dbUrl, PRODUCTION_DATABASE_HOSTS: PROD_HOST });
  const owners = ["--member-email", OWNER_A, "--member-email", OWNER_B.toUpperCase(), "--member-email", "nobody@golden.test"];
  // Every table's full contents, one hash each: "changes nothing" means every hash is the same.
  async function digest(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const { t } of await rows(`SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`)) {
      out[t] = (await rows(`SELECT md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${t}" x`))[0].h;
    }
    return out;
  }
  const changed = (a: Record<string, string>, b: Record<string, string>) => Object.keys(a).filter((k) => a[k] !== b[k]);
  let pristine: Record<string, string>;
  let ownerRows: string;
  let foxesId = 0;

  before(async () => {
    assert.ok(BASE_URL, "DATA_GUARD_TEST_URL must be set (DATA_GUARD_REQUIRE_DB=1)");
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${NAME}`);
    await admin.end();
    dbUrl = urlFor(NAME);
    c = new pg.Client({ connectionString: dbUrl });
    await c.connect();
    await migrate(c, { log: () => {} });
    await c.query(SEED);
    // Owner B already uses Social; owner A doesn't.
    await c.query(
      `INSERT INTO social_profiles (player_id, public_id, display_name, visibility, adult_confirmed_at, rules_version)
       SELECT id, 'OwnerBpublic', 'Mia G', 'club', now() - interval '3 days', '2026-12' FROM players WHERE email = $1`,
      [OWNER_B],
    );
  });
  after(async () => {
    await c?.end();
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.end();
  });

  const ownerSnapshot = async () =>
    JSON.stringify(
      await rows(
        `SELECT p::text AS player, (SELECT sp::text FROM social_profiles sp WHERE sp.player_id = p.id) AS profile,
                (SELECT string_agg(cm::text, '|' ORDER BY cm::text) FROM club_members cm JOIN tenants t ON t.id = cm.tenant_id WHERE cm.user_id = p.id AND t.slug = 'three-wolves') AS home_club
         FROM players p WHERE lower(email) IN ($1, $2) ORDER BY id`,
        [OWNER_A, OWNER_B],
      ),
    );

  test("a database with no copy marker is refused, and nothing is written", async () => {
    const d = await digest();
    const r = run(["--apply", ...owners], env());
    assert.equal(r.status, 2, r.out);
    assert.match(r.out, /copy marker/);
    assert.deepEqual(changed(d, await digest()), []);
  });

  test("a dry run (the default) prints the plan and writes nothing", async () => {
    await c.query(`INSERT INTO player_settings (key, value) VALUES ('database_copy', 'test copy for seed-five-foxes')`);
    pristine = await digest();
    ownerRows = await ownerSnapshot();
    const r = run([...owners, "--social-for", "three-wolves"], env());
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /DRY RUN/);
    assert.match(r.out, /players\s+25/);
    assert.match(r.out, /nobody@golden\.test: no account with this email, skipped/);
    assert.deepEqual(changed(pristine, await digest()), []);
  });

  test("production is allowed only with step 11 live AND the flag, with a warning (dry run here)", async () => {
    const live = { ...env(), PRODUCTION_DATABASE_HOSTS: "localhost", TENANT_SCOPE: "enforce", APP_DATABASE_URL: dbUrl };
    const refused = run([], live);
    assert.equal(refused.status, 2, refused.out);
    const allowed = run(["--production-ok-step-11-live"], live);
    assert.equal(allowed.status, 0, allowed.out);
    assert.match(allowed.out, /the owner must approve/i);
    assert.deepEqual(changed(pristine, await digest()), []);
  });

  test("--apply creates the club, 25 members on @foxes.example and the owners' memberships, and sends nothing", async () => {
    const outboxBefore = await Promise.all(OUTBOX_TABLES.map(async (t) => Number((await rows(`SELECT count(*) FROM ${t}`))[0].count)));
    const r = run(["--apply", ...owners, "--social-for", "three-wolves"], env());
    assert.equal(r.status, 0, r.out);
    const [club] = await rows(`SELECT * FROM tenants WHERE slug = 'five-foxes'`);
    assert.ok(club, r.out);
    foxesId = club.id;
    assert.equal(club.name, "5 Foxes Badminton Club");
    assert.equal(club.country, "NZ");
    assert.equal(club.theme.scheme, "sunset-smash");
    assert.match(club.terms.contact_email, /@foxes\.example$/);

    const people = await rows(`SELECT * FROM players WHERE email LIKE '%@foxes.example' ORDER BY id`);
    assert.equal(people.length, 25);
    for (const p of people) {
      assert.equal(p.phone, null);
      assert.equal(p.phone_e164, null);
      assert.equal(p.phone_sealed, null);
      assert.equal(p.claimed_at, null, "never signed in");
    }
    const members = await rows(`SELECT cm.*, p.email FROM club_members cm JOIN players p ON p.id = cm.user_id WHERE cm.tenant_id = $1`, [foxesId]);
    assert.equal(members.length, 27, "25 made-up members and the two owners");
    assert.equal(members.filter((m) => m.email.endsWith("@foxes.example")).length, 25);
    assert.deepEqual(members.filter((m) => !m.email.endsWith("@foxes.example")).map((m) => m.role), ["member", "member"]);
    assert.equal((await rows(`SELECT count(*) FROM club_roles WHERE tenant_id = $1 AND role = 'owner'`, [foxesId]))[0].count, "1");
    // The owners' accounts, their own club and their profiles are exactly as they were.
    assert.equal(await ownerSnapshot(), ownerRows);
    const ownerMemberships = await rows(`SELECT m.* FROM memberships m JOIN players p ON p.id = m.user_id WHERE m.tenant_id = $1 AND lower(p.email) IN ($2, $3)`, [foxesId, OWNER_A, OWNER_B]);
    assert.equal(ownerMemberships.length, 2);
    assert.ok(ownerMemberships.every((m) => m.status === "active" && m.stripe_subscription_id === null));
    assert.equal((await rows(`SELECT count(*) FROM social_profiles sp JOIN players p ON p.id = sp.player_id WHERE lower(p.email) = $1`, [OWNER_A]))[0].count, "0", "no profile made for an owner without one");

    // Memberships: most active, some lapsed or ending soon, a few casual players with none.
    const ms = await rows(`SELECT m.email, m.status, m.period_end::text AS e FROM memberships m WHERE m.tenant_id = $1 AND m.email LIKE '%@foxes.example'`, [foxesId]);
    const today = new Date().toISOString().slice(0, 10);
    assert.ok(ms.filter((m) => m.status === "active" && m.e >= today).length >= 18);
    assert.ok(ms.filter((m) => m.status === "active" && m.e <= new Date(Date.now() + 6 * 86_400_000).toISOString().slice(0, 10)).length >= 2, "some end this week");
    const current = new Set(ms.filter((m) => m.status === "active").map((m) => m.email));
    assert.ok(people.filter((p) => ms.some((m) => m.email === p.email) && !current.has(p.email)).length >= 2, "some lapsed");
    assert.ok(people.length - new Set(ms.map((m) => m.email)).size >= 3, "casual players have no membership");

    // Play days: past and coming, two evenings a week.
    const days = await rows(`SELECT date::text AS d, extract(dow FROM date)::int AS dow FROM sessions WHERE tenant_id = $1 ORDER BY date`, [foxesId]);
    assert.ok(days.filter((d) => d.d < new Date().toISOString().slice(0, 10)).length >= 10);
    assert.ok(days.filter((d) => d.d > new Date().toISOString().slice(0, 10)).length >= 12);
    assert.deepEqual([...new Set(days.map((d) => d.dow))].sort(), [2, 4]);

    // Arena: valid badminton scores, doubles, ranks stored for the players who played.
    const games = await rows(`SELECT * FROM arena_challenges WHERE tenant_id = $1 AND status = 'completed'`, [foxesId]);
    assert.ok(games.length >= 12);
    for (const g of games) {
      const [w, l] = [Math.max(g.score_posting, g.score_accepting), Math.min(g.score_posting, g.score_accepting)];
      assert.ok((w === 21 && l <= 19) || (w > 21 && w - l === 2), `${w}-${l}`);
      assert.ok(g.p1 && g.p2 && g.a1 && g.a2);
    }
    assert.ok(Number((await rows(`SELECT count(*) FROM arena_player_ranks WHERE tenant_id = $1 AND peak_index >= 2`, [foxesId]))[0].count) >= 3);

    // Social: profiles 18+ on the current rules, match posts that point at this club's completed games.
    const profiles = await rows(`SELECT sp.* FROM social_profiles sp JOIN players p ON p.id = sp.player_id WHERE p.email LIKE '%@foxes.example'`);
    assert.ok(profiles.length >= 18);
    assert.ok(profiles.every((p) => p.rules_version === "2026-12" && p.adult_confirmed_at));
    const matchPosts = await rows(`SELECT * FROM social_posts WHERE club_id = $1 AND kind = 'match'`, [foxesId]);
    assert.ok(matchPosts.length >= 6);
    const gameIds = new Set(games.map((g) => String(g.id)));
    for (const p of matchPosts) assert.ok(gameIds.has(p.ref_key.split(":")[1]), p.ref_key);
    assert.ok(Number((await rows(`SELECT count(*) FROM social_posts WHERE club_id = $1 AND kind = 'rank_up'`, [foxesId]))[0].count) >= 1);
    assert.ok(Number((await rows(`SELECT count(*) FROM social_kudos k JOIN social_posts s ON s.id = k.post_id WHERE s.club_id = $1`, [foxesId]))[0].count) >= 10);
    assert.ok(Number((await rows(`SELECT count(*) FROM social_follows f JOIN players p ON p.id = f.follower_id WHERE p.email LIKE '%@foxes.example'`))[0].count) >= 30);

    // Shop, inbox, modules.
    assert.equal((await rows(`SELECT count(*) FROM shop_products WHERE tenant_id = $1`, [foxesId]))[0].count, "3");
    assert.ok(Number((await rows(`SELECT count(*) FROM shop_orders WHERE tenant_id = $1`, [foxesId]))[0].count) >= 3);
    const threads = Number((await rows(`SELECT count(*) FROM message_threads WHERE tenant_id = $1`, [foxesId]))[0].count);
    assert.ok(threads >= 2 && threads <= 4);
    const mods = await rows(`SELECT t.slug, m.module_id FROM tenant_modules m JOIN tenants t ON t.id = m.tenant_id WHERE m.module_id IN ('social', 'moderation') AND m.enabled ORDER BY 1, 2`);
    assert.deepEqual(mods.map((m) => `${m.slug}/${m.module_id}`), ["five-foxes/moderation", "five-foxes/social", "three-wolves/moderation", "three-wolves/social"]);
    assert.match(r.out, new RegExp(`SOCIAL_PILOT_TENANTS=1,${foxesId}`));

    // Nothing queued, sent or signed in.
    const outboxAfter = await Promise.all(OUTBOX_TABLES.map(async (t) => Number((await rows(`SELECT count(*) FROM ${t}`))[0].count)));
    assert.deepEqual(outboxAfter, outboxBefore);
  });

  test("a second --apply changes nothing at all", async () => {
    const d = await digest();
    const r = run(["--apply", ...owners, "--social-for", "three-wolves"], env());
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /already seeded/);
    assert.deepEqual(changed(d, await digest()), []);
  });

  test("--remove is a dry run by default; --remove --apply takes away exactly what the seed made", async () => {
    const d = await digest();
    const dry = run(["--remove"], env());
    assert.equal(dry.status, 0, dry.out);
    assert.match(dry.out, /DRY RUN/);
    assert.deepEqual(changed(d, await digest()), []);
    const r = run(["--remove", "--apply"], env());
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(changed(pristine, await digest()), [], "every table is back as it was before the seed");
    assert.equal(await ownerSnapshot(), ownerRows);
    const again = run(["--remove", "--apply"], env());
    assert.equal(again.status, 0, again.out);
    assert.match(again.out, /nothing to remove/);
  });
});
