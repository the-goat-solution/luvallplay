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
import { browse } from "../lib/marketplace/browse.ts";
import { listQuestions } from "../lib/marketplace/questions.ts";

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
  for (const k of ["VERCEL_ENV", "TENANT_SCOPE", "APP_DATABASE_URL", "DB_DRIVER", "PRODUCTION_DATABASE_HOSTS", "POSTGRES_URL", "DATABASE_URL_VAR", "SOCIAL_PILOT_TENANTS", "MARKET_PILOT_TENANTS"]) delete clean[k];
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

describe("made-up people never go into a real club on production (security review L7)", () => {
  const url = `postgres://user:pw@${PROD_HOST}/neondb`;
  test("with step 11 live and the flag, --market-for is still refused before any connection: it makes made-up members in a club the script didn't create", () => {
    const live = { POSTGRES_URL: url, PRODUCTION_DATABASE_HOSTS: PROD_HOST, TENANT_SCOPE: "enforce", APP_DATABASE_URL: url };
    for (const args of [["--apply", "--production-ok-step-11-live", "--market-for", "three-wolves"], ["--production-ok-step-11-live", "--market-for", "some-club"]]) {
      const r = run(args, live);
      assert.equal(r.status, 2, r.out);
      assert.match(r.out, /--market-for/);
      assert.match(r.out, /Nothing was written/);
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
    const r = run([...owners, "--social-for", "three-wolves", "--market-for", "three-wolves"], env());
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /DRY RUN/);
    assert.match(r.out, /players\s+25/);
    assert.match(r.out, /market_listings\s+\d+/);
    assert.match(r.out, /three-wolves \(club 1\): would switch the Marketplace and Moderation on, with 3 made-up members and their 3 listings/);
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
    // Even then, never --market-for (security review L7): it would put made-up members into a real club.
    const fabricating = run(["--production-ok-step-11-live", "--market-for", "three-wolves"], live);
    assert.equal(fabricating.status, 2, fabricating.out);
    assert.match(fabricating.out, /--market-for/);
    assert.deepEqual(changed(pristine, await digest()), []);
  });

  test("--apply creates the club, 25 members on @foxes.example and the owners' memberships, and sends nothing", async () => {
    const outboxBefore = await Promise.all(OUTBOX_TABLES.map(async (t) => Number((await rows(`SELECT count(*) FROM ${t}`))[0].count)));
    const r = run(["--apply", ...owners, "--social-for", "three-wolves", "--market-for", "three-wolves"], env());
    assert.equal(r.status, 0, r.out);
    const [club] = await rows(`SELECT * FROM tenants WHERE slug = 'five-foxes'`);
    assert.ok(club, r.out);
    foxesId = club.id;
    assert.equal(club.name, "5 Foxes Badminton Club");
    assert.equal(club.country, "NZ");
    assert.equal(club.theme.scheme, "sunset-smash");
    assert.match(club.terms.contact_email, /@foxes\.example$/);

    const people = await rows(`SELECT * FROM players WHERE email LIKE '%@foxes.example' AND id IN (SELECT user_id FROM club_members WHERE tenant_id = $1) ORDER BY id`, [foxesId]);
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
    const mods = await rows(`SELECT t.slug, m.module_id FROM tenant_modules m JOIN tenants t ON t.id = m.tenant_id WHERE m.module_id IN ('social', 'moderation', 'marketplace') AND m.enabled ORDER BY 1, 2`);
    assert.deepEqual(mods.map((m) => `${m.slug}/${m.module_id}`), ["five-foxes/marketplace", "five-foxes/moderation", "five-foxes/social", "three-wolves/marketplace", "three-wolves/moderation", "three-wolves/social"]);
    assert.match(r.out, new RegExp(`SOCIAL_PILOT_TENANTS=1,${foxesId}`));
    assert.match(r.out, new RegExp(`MARKET_PILOT_TENANTS=1,${foxesId}\\b`));

    // Nothing queued, sent or signed in.
    const outboxAfter = await Promise.all(OUTBOX_TABLES.map(async (t) => Number((await rows(`SELECT count(*) FROM ${t}`))[0].count)));
    assert.deepEqual(outboxAfter, outboxBefore);
  });

  test("the Marketplace: 5 Foxes listings by made-up members, a club listing, questions, one open request; Three Wolves listings by made-up members only", async () => {
    const listings = await rows(
      `SELECT l.*, p.email AS seller_email, t.slug FROM market_listings l JOIN players p ON p.id = l.seller_player_id JOIN tenants t ON t.id = l.club_id ORDER BY l.id`,
    );
    const foxes = listings.filter((l) => l.club_id === foxesId);
    const wolves = listings.filter((l) => l.slug === "three-wolves");
    assert.equal(foxes.length + wolves.length, listings.length, "no listing anywhere else");
    // Every seller is made up, whichever club: no real account (the owners, Three Wolves' own people) sells anything.
    assert.ok(listings.every((l) => l.seller_email.endsWith("@foxes.example")), listings.map((l) => l.seller_email).join(", "));
    assert.ok(foxes.length >= 7, `${foxes.length} 5 Foxes listings`);
    assert.ok(wolves.length >= 2 && wolves.length <= 3, `${wolves.length} Three Wolves listings`);
    for (const cat of ["racquets", "shoes", "bags", "balls_shuttles", "strings_grips"]) assert.ok(foxes.some((l) => l.category === cat), cat);
    const towns = new Set(["Whanganui", "Marton", "Bulls", "Hāwera", "Waverley", "Raetihi", "Feilding"]);
    for (const l of foxes) assert.ok(towns.has(l.city), `${l.title}: ${l.city}`);
    for (const l of listings) {
      assert.equal(l.status, "active");
      assert.equal(l.currency, "NZD");
      assert.ok(new Date(l.expires_at).getTime() > Date.now() + 14 * 86_400_000, `${l.title} lasts a while yet`);
    }
    // One club listing (the Club badge): the club's contact is hello@foxes.example.
    const club = foxes.filter((l) => l.seller_club_id !== null);
    assert.equal(club.length, 1);
    assert.equal(club[0].seller_club_id, foxesId);
    assert.equal((await rows(`SELECT terms->>'contact_email' AS e FROM tenants WHERE id = $1`, [foxesId]))[0].e, "hello@foxes.example");
    assert.equal(wolves.filter((l) => l.seller_club_id !== null).length, 0);
    // Photos: rows only, each the seller's own approved listing photo filed under the listing's club.
    const photos = await rows(
      `SELECT lp.listing_id, ph.player_id, ph.tenant_id, ph.purpose, ph.status, l.seller_player_id, l.club_id
       FROM market_listing_photos lp JOIN player_photos ph ON ph.id = lp.photo_id JOIN market_listings l ON l.id = lp.listing_id`,
    );
    for (const l of listings) assert.ok(photos.some((p) => Number(p.listing_id) === Number(l.id)), `${l.title} has a photo`);
    assert.ok(photos.every((p) => p.player_id === p.seller_player_id && p.tenant_id === p.club_id && p.purpose === "market" && p.status === "approved"));
    // Questions with answers, and one open request between two made-up members.
    const qs = await rows(`SELECT q.*, l.club_id FROM market_questions q JOIN market_listings l ON l.id = q.listing_id`);
    assert.ok(qs.filter((q) => q.club_id === foxesId && q.answer).length >= 2);
    assert.ok(qs.every((q) => q.state === "visible"));
    const deals = await rows(`SELECT c.*, p.email FROM market_commitments c JOIN players p ON p.id = c.buyer_id`);
    assert.equal(deals.length, 1);
    assert.equal(deals[0].state, "requested");
    assert.match(deals[0].email, /@foxes\.example$/);
    // The made-up Three Wolves sellers: members of Three Wolves only, kept off its boards.
    const wolfSellers = await rows(
      `SELECT p.email, array_agg(t.slug ORDER BY t.slug) AS clubs, bool_and(cm.leaderboard_visible) AS shown FROM players p JOIN club_members cm ON cm.user_id = p.id JOIN tenants t ON t.id = cm.tenant_id
       WHERE p.id IN (SELECT seller_player_id FROM market_listings WHERE club_id = 1) GROUP BY p.email`,
    );
    assert.ok(wolfSellers.length >= 2);
    for (const s of wolfSellers) {
      assert.deepEqual(s.clubs, ["three-wolves"], s.email);
      assert.equal(s.shown, false, s.email);
    }
    // The owners added with --member-email have nothing in the Marketplace.
    assert.equal(Number((await rows(`SELECT count(*) FROM market_members mm JOIN players p ON p.id = mm.player_id WHERE lower(p.email) IN ($1, $2)`, [OWNER_A, OWNER_B]))[0].count), 0);

    // As the app reads it: an owner in both clubs sees both clubs' listings; the question and its answer show.
    const [ownerA] = await rows(`SELECT id FROM players WHERE email = $1`, [OWNER_A]);
    const prod = { VERCEL_ENV: "production", MARKET_PILOT_TENANTS: `1,${foxesId}` };
    const page = await browse(c, ownerA.id, {}, { env: prod, limit: 50 });
    assert.equal(page.listings.length, listings.length, "every seeded listing passes the app's own visibility rule");
    assert.ok(page.listings.some((l) => l.club?.name === "5 Foxes Badminton Club"));
    const asked = qs.find((q) => q.answer);
    const shown = await listQuestions(c, ownerA.id, Number(asked.listing_id), { env: prod });
    assert.ok(shown.ok && shown.value.some((q) => q.answer), "the answer shows");
    assert.equal((await browse(c, ownerA.id, {}, { env: { VERCEL_ENV: "production", MARKET_PILOT_TENANTS: "" } })).listings.length, 0, "nothing without the pilot list");
  });

  test("a club seeded before the Marketplace gets its listings on the next --apply, once", async () => {
    const before = await rows(`SELECT count(*)::int AS n FROM market_listings WHERE club_id = $1`, [foxesId]);
    // As an older seed left it: no market rows for 5 Foxes, and no "market" in the marker.
    await c.query(`DELETE FROM market_listings WHERE club_id = $1`, [foxesId]);
    await c.query(`DELETE FROM player_photos WHERE tenant_id = $1 AND purpose = 'market'`, [foxesId]);
    await c.query(`DELETE FROM market_members WHERE player_id IN (SELECT user_id FROM club_members WHERE tenant_id = $1)`, [foxesId]);
    await c.query(`UPDATE club_settings SET value = value - 'market' WHERE tenant_id = $1 AND key = 'seed.five-foxes'`, [foxesId]);
    const r = run(["--apply", ...owners, "--social-for", "three-wolves", "--market-for", "three-wolves"], env());
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /already seeded/);
    assert.deepEqual(await rows(`SELECT count(*)::int AS n FROM market_listings WHERE club_id = $1`, [foxesId]), before);
  });

  test("a second --apply changes nothing at all", async () => {
    const d = await digest();
    const r = run(["--apply", ...owners, "--social-for", "three-wolves", "--market-for", "three-wolves"], env());
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /already seeded/);
    assert.deepEqual(changed(d, await digest()), []);
  });

  test("--remove is a dry run by default; --remove --apply takes away exactly what the seed made, the Three Wolves listings and switches too", async () => {
    // What people on the copy leave behind: an owner joins, asks, asks to buy, reports a listing, and is given a contact.
    const [ownerA] = await rows(`SELECT id FROM players WHERE email = $1`, [OWNER_A]);
    const [wolfListing] = await rows(`SELECT id, seller_player_id FROM market_listings WHERE club_id = 1 ORDER BY id LIMIT 1`);
    await c.query(`INSERT INTO market_members (player_id, public_id, display_name, adult_confirmed_at, rules_version) VALUES ($1, 'OwnerApublic', 'Olivia O', now(), '2026-12')`, [ownerA.id]);
    await c.query(`INSERT INTO market_questions (listing_id, asker_id, body) VALUES ($1, $2, 'Still available?')`, [wolfListing.id, ownerA.id]);
    await c.query(`INSERT INTO market_commitments (listing_id, buyer_id, terms_version, email_share_consented_at) VALUES ($1, $2, 1, now())`, [wolfListing.id, ownerA.id]);
    await c.query(`INSERT INTO market_contact_reveals (listing_id, viewer_id, other_id) VALUES ($1, $2, $3)`, [wolfListing.id, ownerA.id, wolfListing.seller_player_id]);
    await c.query(`INSERT INTO content_reports (reporter_id, target_type, target_id, reason, severity, queue, club_id, due_at) VALUES ($1, 'listing', $2, 'scam', 'normal', 'club', 1, now() + interval '24 hours')`, [ownerA.id, wolfListing.id]);
    const d = await digest();
    const dry = run(["--remove"], env());
    assert.equal(dry.status, 0, dry.out);
    assert.match(dry.out, /DRY RUN/);
    assert.deepEqual(changed(d, await digest()), []);
    const r = run(["--remove", "--apply"], env());
    assert.equal(r.status, 0, r.out);
    // The owner's own Marketplace membership is theirs, as their social profile is: it stays, and is all that's left.
    assert.deepEqual(changed(pristine, await digest()), ["market_members"]);
    await c.query(`DELETE FROM market_members WHERE player_id = $1`, [ownerA.id]);
    assert.deepEqual(changed(pristine, await digest()), [], "every table is back as it was before the seed");
    assert.equal(await ownerSnapshot(), ownerRows);
    const again = run(["--remove", "--apply"], env());
    assert.equal(again.status, 0, again.out);
    assert.match(again.out, /nothing to remove/);
  });
});
