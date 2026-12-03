// The store review demo (scripts/db/seed-review-demo.mjs, Social plan Task 9):
// a made-up club with Social on, made-up members on @review.example and their
// posts, comments, kudos and match posts, and the account App Review signs in
// with. Against a real Postgres (DATA_GUARD_TEST_URL), in its own database.
// The script is run as a separate process, exactly as an operator runs it.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";
import { feed } from "../lib/social/feed.ts";
import { socialAccess } from "../lib/social/access.ts";
import { browse, getListing } from "../lib/marketplace/browse.ts";
import { listQuestions } from "../lib/marketplace/questions.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `review_demo_seed_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const SCRIPT = "scripts/db/seed-review-demo.mjs";
const PROD_HOST = "ep-shiny-rain-a76n3kg6.ap-southeast-2.aws.neon.tech";
const DEMO = "app.reviewer@review.example";
// Tables that queue or record outgoing messages, sign-ins and devices: the seed writes none of them.
const OUTBOX_TABLES = ["auth_codes", "sms_sends", "membership_reminders_sent", "webhook_deliveries", "push_devices", "push_prefs", "player_sessions", "admin_handoffs", "session_alert_state", "player_events"];

type Run = { status: number | null; out: string };
function run(args: string[], env: Record<string, string | undefined>): Run {
  const clean: Record<string, string | undefined> = { ...process.env };
  for (const k of ["VERCEL_ENV", "TENANT_SCOPE", "APP_DATABASE_URL", "DB_DRIVER", "PRODUCTION_DATABASE_HOSTS", "POSTGRES_URL", "DATABASE_URL_VAR", "SOCIAL_PILOT_TENANTS", "MARKET_PILOT_TENANTS"]) delete clean[k];
  const r = spawnSync(process.execPath, ["--no-warnings", "--import", "./tests/register.mjs", SCRIPT, ...args], { encoding: "utf8", env: { ...clean, ...env } });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}

describe("review demo: production refusal before any connection", () => {
  const url = `postgres://user:pw@${PROD_HOST}/neondb`;
  test("VERCEL_ENV=production, the known production host, and a copy that can't be proved are refused", () => {
    const a = run(["--apply"], { POSTGRES_URL: "postgres://postgres:postgres@localhost:5432/nowhere", PRODUCTION_DATABASE_HOSTS: PROD_HOST, VERCEL_ENV: "production" });
    assert.equal(a.status, 2, a.out);
    assert.match(a.out, /VERCEL_ENV=production/);
    const b = run([], { POSTGRES_URL: url });
    assert.equal(b.status, 2, b.out);
    assert.match(b.out, /production/i);
    const c = run([], { POSTGRES_URL: "postgres://postgres:postgres@localhost:5432/nowhere" });
    assert.equal(c.status, 2, c.out);
    assert.match(c.out, /PRODUCTION_DATABASE_HOSTS is not set/);
  });
  test("the step-11 flag alone is not enough", () => {
    for (const extra of [{}, { TENANT_SCOPE: "shadow", APP_DATABASE_URL: url }, { TENANT_SCOPE: "enforce" }]) {
      const r = run(["--apply", "--production-ok-step-11-live"], { POSTGRES_URL: url, PRODUCTION_DATABASE_HOSTS: PROD_HOST, ...extra });
      assert.equal(r.status, 2, `${JSON.stringify(extra)}: ${r.out}`);
    }
  });
  test("an unknown option, or a demo address that isn't one address, is refused before connecting", () => {
    assert.equal(run(["--bogus"], {}).status, 2);
    const r = run(["--demo-email", "not an address"], { POSTGRES_URL: "postgres://postgres:postgres@localhost:5432/nowhere", PRODUCTION_DATABASE_HOSTS: PROD_HOST });
    assert.equal(r.status, 2, r.out);
    assert.match(r.out, /--demo-email/);
  });
});

describe("review demo seed on a migrated database", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  let dbUrl = "";
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const rows = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows;
  const count = async (sql: string, params: unknown[] = []) => Number((await rows(sql, params))[0].count);
  const env = (extra: Record<string, string> = {}) => ({ POSTGRES_URL: dbUrl, PRODUCTION_DATABASE_HOSTS: PROD_HOST, ...extra });
  async function digest(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const { t } of await rows(`SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`)) {
      out[t] = (await rows(`SELECT md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${t}" x`))[0].h;
    }
    return out;
  }
  const changed = (a: Record<string, string>, b: Record<string, string>) => Object.keys(a).filter((k) => a[k] !== b[k]);
  let pristine: Record<string, string>;
  let clubId = 0;
  let demoId = 0;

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
  });
  after(async () => {
    await c?.end();
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.end();
  });

  test("a database with no copy marker is refused, and nothing is written", async () => {
    const d = await digest();
    const r = run(["--apply"], env());
    assert.equal(r.status, 2, r.out);
    assert.match(r.out, /copy marker/);
    assert.deepEqual(changed(d, await digest()), []);
  });

  test("a dry run (the default) prints the plan and writes nothing", async () => {
    await c.query(`INSERT INTO player_settings (key, value) VALUES ('database_copy', 'test copy for seed-review-demo')`);
    pristine = await digest();
    const r = run([], env());
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /DRY RUN/);
    assert.match(r.out, /social_posts\s+\d+/);
    // The Marketplace is hidden in the store build: the default plan has none of it and never names its switch.
    assert.doesNotMatch(r.out, /market_listings|MARKET_PILOT_TENANTS|Marketplace/);
    const withMarket = run(["--with-marketplace"], env());
    assert.equal(withMarket.status, 0, withMarket.out);
    assert.match(withMarket.out, /market_listings\s+\d+/);
    assert.match(withMarket.out, /MARKET_PILOT_TENANTS=/);
    assert.match(r.out, new RegExp(DEMO.replace(".", "\\.")));
    assert.deepEqual(changed(pristine, await digest()), []);
  });

  test("a demo address that already has an account is refused: the seed never takes over someone's account", async () => {
    const r = run(["--apply", "--demo-email", "Mia.Member@golden.test"], env());
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /already has an account/);
    assert.deepEqual(changed(pristine, await digest()), []);
  });

  test("--apply makes the club with Social on for it alone, the demo account, made-up members and their Social content, and sends nothing", async () => {
    const outbox = async () => {
      const n: number[] = [];
      for (const t of OUTBOX_TABLES) n.push(await count(`SELECT count(*) FROM ${t}`));
      return n;
    };
    const outboxBefore = await outbox();
    const modulesElsewhere = await rows(`SELECT tenant_id, module_id, enabled FROM tenant_modules ORDER BY 1, 2`);
    const r = run(["--apply"], env({ SOCIAL_PILOT_TENANTS: "" }));
    assert.equal(r.status, 0, r.out);
    const [club] = await rows(`SELECT * FROM tenants WHERE slug = 'review-demo'`);
    assert.ok(club, r.out);
    clubId = club.id;
    assert.match(club.terms.contact_email, /@review\.example$/);

    // Social and Moderation on for this club only; every other club's switches as they were.
    const on = await rows(`SELECT tenant_id, module_id FROM tenant_modules WHERE module_id IN ('social', 'moderation') AND enabled ORDER BY 1, 2`);
    assert.deepEqual(on.map((m) => `${m.tenant_id}/${m.module_id}`), [`${clubId}/moderation`, `${clubId}/social`]);
    assert.deepEqual(await rows(`SELECT tenant_id, module_id, enabled FROM tenant_modules WHERE tenant_id <> $1 ORDER BY 1, 2`, [clubId]), modulesElsewhere);
    assert.match(r.out, new RegExp(`SOCIAL_PILOT_TENANTS=${clubId}\\b`));

    // The demo account: a member of the demo club, with a membership, never signed in, not yet in Social.
    const [demo] = await rows(`SELECT * FROM players WHERE email = $1`, [DEMO]);
    assert.ok(demo, r.out);
    demoId = demo.id;
    assert.equal(demo.claimed_at, null);
    assert.equal(demo.phone, null);
    assert.deepEqual((await rows(`SELECT tenant_id, role, status FROM club_members WHERE user_id = $1`, [demoId])).map((m) => [m.tenant_id, m.role, m.status]), [[clubId, "member", "active"]]);
    assert.equal(await count(`SELECT count(*) FROM memberships WHERE tenant_id = $1 AND email = $2 AND status = 'active' AND period_end >= current_date`, [clubId, DEMO]), 1);
    assert.equal(await count(`SELECT count(*) FROM social_profiles WHERE player_id = $1`, [demoId]), 0, "the reviewer joins Social in the app (18+ and the rules)");

    // Made-up people only, on a domain nothing can be delivered to.
    const people = await rows(`SELECT p.* FROM club_members cm JOIN players p ON p.id = cm.user_id WHERE cm.tenant_id = $1`, [clubId]);
    assert.ok(people.length >= 7);
    assert.ok(people.every((p) => p.email.endsWith("@review.example")), people.map((p) => p.email).join(", "));

    // Social: profiles on the current rules, a match post pointing at a completed game here, text posts, a rank-up, comments, kudos.
    const profiles = await rows(`SELECT sp.* FROM social_profiles sp JOIN club_members cm ON cm.user_id = sp.player_id WHERE cm.tenant_id = $1`, [clubId]);
    assert.ok(profiles.length >= 6);
    assert.ok(profiles.every((p) => p.rules_version === "2026-12" && p.adult_confirmed_at));
    const posts = await rows(`SELECT * FROM social_posts WHERE club_id = $1`, [clubId]);
    assert.ok(posts.every((p) => p.state === "visible"));
    const kinds = new Set(posts.map((p) => p.kind));
    for (const k of ["match", "text", "rank_up"]) assert.ok(kinds.has(k), k);
    const games = new Set((await rows(`SELECT id FROM arena_challenges WHERE tenant_id = $1 AND status = 'completed'`, [clubId])).map((g) => String(g.id)));
    for (const p of posts.filter((x) => x.kind === "match")) assert.ok(games.has(p.ref_key.split(":")[1]), p.ref_key);
    assert.ok(await count(`SELECT count(*) FROM social_comments m JOIN social_posts s ON s.id = m.post_id WHERE s.club_id = $1`, [clubId]) >= 3);
    assert.ok(await count(`SELECT count(*) FROM social_kudos k JOIN social_posts s ON s.id = k.post_id WHERE s.club_id = $1`, [clubId]) >= 5);

    // Nothing queued, sent or signed in.
    assert.deepEqual(await outbox(), outboxBefore);

    // No Marketplace without --with-marketplace: its module row stays off, nothing is listed, and the output never
    // tells the owner to set MARKET_PILOT_TENANTS (that would put the hidden Marketplace live in the review build).
    assert.deepEqual(await rows(`SELECT enabled FROM tenant_modules WHERE tenant_id = $1 AND module_id = 'marketplace'`, [clubId]), [{ enabled: false }]);
    assert.equal(await count(`SELECT count(*) FROM market_listings`), 0);
    assert.equal(await count(`SELECT count(*) FROM market_members`), 0);
    assert.doesNotMatch(r.out, /MARKET_PILOT_TENANTS|Marketplace/);
    assert.match(r.out, new RegExp(`SOCIAL_PILOT_TENANTS=${clubId}\\b`));
  });

  test("in production, Social opens for the demo club only through SOCIAL_PILOT_TENANTS, and the reviewer then sees the seeded feed", async () => {
    const prod = (list: string) => ({ VERCEL_ENV: "production", SOCIAL_PILOT_TENANTS: list });
    assert.deepEqual(await socialAccess(c, demoId, prod("")), { ok: false, code: "module_off" }, "not on the list: no Social, whatever the club's row says");
    const access = await socialAccess(c, demoId, prod(String(clubId)));
    assert.equal(access.ok, true);
    assert.ok(access.ok && access.profile === null, "access, not joined yet");
    // As if the reviewer joined (the app's Join screen; journey APP70 does it through the app).
    await c.query(`INSERT INTO social_profiles (player_id, public_id, display_name, visibility, adult_confirmed_at, rules_version) VALUES ($1, 'ReviewerTest', 'App R.', 'club', now(), '2026-12')`, [demoId]);
    try {
      const page = await feed(c, demoId, null, 20, { env: prod(String(clubId)) });
      assert.ok(page.posts.length >= 6, `${page.posts.length} posts`);
      const match = page.posts.find((p) => p.kind === "match");
      assert.ok(match?.match?.score, "a match post with its score");
      assert.ok(match.match.opponents.length > 0, "naming the opponents, who have profiles");
      assert.ok(page.posts.some((p) => p.comments > 0) && page.posts.some((p) => p.kudos > 0));
    } finally {
      await c.query(`DELETE FROM social_profiles WHERE player_id = $1`, [demoId]);
    }
  });

  test("--with-marketplace adds the Marketplace: believable listings by the made-up members, a club listing with the Club badge, a public question and answer, and the switch printed", async () => {
    const r = run(["--apply", "--with-marketplace"], env({ MARKET_PILOT_TENANTS: "" }));
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, new RegExp(`MARKET_PILOT_TENANTS=${clubId}\\b`));
    assert.deepEqual(await rows(`SELECT enabled FROM tenant_modules WHERE tenant_id = $1 AND module_id = 'marketplace'`, [clubId]), [{ enabled: true }]);

    const listings = await rows(`SELECT l.*, p.email FROM market_listings l JOIN players p ON p.id = l.seller_player_id ORDER BY l.id`);
    assert.ok(listings.length >= 5, `${listings.length} listings`);
    assert.ok(listings.every((l) => l.club_id === clubId && l.status === "active" && l.currency === "NZD"));
    assert.ok(listings.every((l) => l.email.endsWith("@review.example") && l.seller_player_id !== demoId), "made-up sellers only, never the demo account");
    const titles = listings.map((l) => l.title);
    for (const t of ["Yonex Astrox 88D, 4U, restrung in October", "Court shoes, size 42, worn twice"]) assert.ok(titles.includes(t), t);
    assert.equal(listings.filter((l) => l.seller_club_id === clubId).length, 1, "one club listing");
    assert.ok(listings.every((l) => new Date(l.expires_at).getTime() > Date.now() + 14 * 86_400_000));
    assert.equal(await count(`SELECT count(*) FROM market_members WHERE player_id = $1`, [demoId]), 0, "the reviewer joins the Marketplace in the app");

    // As the reviewer sees it once joined (the app's Join screen; APP71 does it through the app).
    const prod = { VERCEL_ENV: "production", MARKET_PILOT_TENANTS: String(clubId) };
    assert.equal((await browse(c, demoId, {}, { env: { VERCEL_ENV: "production", MARKET_PILOT_TENANTS: "" } })).listings.length, 0, "not on the list: no Marketplace");
    await c.query(`INSERT INTO market_members (player_id, public_id, display_name, adult_confirmed_at, rules_version) VALUES ($1, 'ReviewerMkt1', 'App R', now(), '2026-12')`, [demoId]);
    try {
      const page = await browse(c, demoId, {}, { env: prod, limit: 50 });
      assert.equal(page.listings.length, listings.length, "every listing passes the app's own visibility rule (photos approved, sellers in the club)");
      const clubCard = page.listings.find((l) => l.club);
      assert.equal(clubCard?.club?.name, "Luvallplay Demo Club");
      const racquet = listings.find((l) => l.title.startsWith("Yonex Astrox"));
      const detail = await getListing(c, demoId, Number(racquet.id), { env: prod });
      assert.ok(detail.ok && detail.value.unverified && detail.value.seller?.displayName, "a player's listing: the seller's market name and the unverified notice");
      assert.ok(detail.ok && detail.value.photos.length >= 1 && detail.value.photos.every((p) => p.state === "approved"));
      const qs = await listQuestions(c, demoId, Number(racquet.id), { env: prod });
      assert.ok(qs.ok && qs.value.some((q) => q.answer), "a public question with its answer");
      const club = await getListing(c, demoId, Number(clubCard!.id), { env: prod });
      assert.ok(club.ok && club.value.seller === null && !club.value.unverified);
    } finally {
      await c.query(`DELETE FROM market_members WHERE player_id = $1`, [demoId]);
    }
  });

  test("a second --apply changes nothing at all", async () => {
    const d = await digest();
    const r = run(["--apply"], env());
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /already seeded/);
    assert.doesNotMatch(r.out, /MARKET_PILOT_TENANTS/, "without the flag the Marketplace's switch is never printed");
    assert.deepEqual(changed(d, await digest()), []);
    assert.equal(run(["--apply", "--with-marketplace"], env()).status, 0);
    assert.deepEqual(changed(d, await digest()), [], "nor does a second run with the flag");
  });

  test("--remove is a dry run by default; --remove --apply takes away exactly what the seed made, the reviewer's own posts and blocks too", async () => {
    // What a reviewer leaves behind: a profile, a post, a report and a block.
    await c.query(`INSERT INTO social_profiles (player_id, public_id, display_name, visibility, adult_confirmed_at, rules_version) VALUES ($1, 'ReviewerTest', 'App R.', 'club', now(), '2026-12')`, [demoId]);
    const [mine] = await rows(`INSERT INTO social_posts (author_id, club_id, kind, body, state) VALUES ($1, $2, 'text', 'Testing the feed', 'visible') RETURNING id`, [demoId, clubId]);
    const [theirs] = await rows(`SELECT id, author_id FROM social_posts WHERE club_id = $1 AND author_id <> $2 LIMIT 1`, [clubId, demoId]);
    await c.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [demoId, theirs.author_id]);
    await c.query(`INSERT INTO content_reports (reporter_id, target_type, target_id, reason, severity, queue, club_id, due_at) VALUES ($1, 'post', $2, 'spam', 'normal', 'club', $3, now() + interval '24 hours')`, [demoId, theirs.id, clubId]);
    assert.ok(mine.id);
    // And in the Marketplace: joined, asked, asked to buy, reported a listing, was given a contact, listed something.
    const [listing] = await rows(`SELECT id, seller_player_id FROM market_listings WHERE club_id = $1 AND seller_club_id IS NULL ORDER BY id LIMIT 1`, [clubId]);
    await c.query(`INSERT INTO market_members (player_id, public_id, display_name, adult_confirmed_at, rules_version) VALUES ($1, 'ReviewerMkt1', 'App R', now(), '2026-12')`, [demoId]);
    await c.query(`INSERT INTO market_questions (listing_id, asker_id, body) VALUES ($1, $2, 'Is this still available?')`, [listing.id, demoId]);
    await c.query(`INSERT INTO market_commitments (listing_id, buyer_id, terms_version, email_share_consented_at) VALUES ($1, $2, 1, now())`, [listing.id, demoId]);
    await c.query(`INSERT INTO market_notices (player_id, kind, listing_id) VALUES ($1, 'wants_to_buy', $2)`, [listing.seller_player_id, listing.id]);
    await c.query(`INSERT INTO market_contact_reveals (listing_id, viewer_id, other_id) VALUES ($1, $2, $3)`, [listing.id, demoId, listing.seller_player_id]);
    await c.query(`INSERT INTO content_reports (reporter_id, target_type, target_id, reason, severity, queue, club_id, due_at) VALUES ($1, 'listing', $2, 'prohibited_item', 'normal', 'club', $3, now() + interval '24 hours')`, [demoId, listing.id, clubId]);
    const [ph] = await rows(`INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes) VALUES ($1, $2, 'market', 'approved', 'https://store.test/market-photos/x.jpg', 'https://store.test/market-photos/x.jpg', 'https://store.test/market-photos/x.jpg', 10, 10, 10) RETURNING id`, [clubId, demoId]);
    const [own] = await rows(`INSERT INTO market_listings (seller_player_id, club_id, sport, category, condition, title, search_text, price_minor, currency, expires_at) VALUES ($1, $2, 'badminton', 'other', 'good', 'Reviewer test listing', 'reviewer test listing', 100, 'NZD', now() + interval '30 days') RETURNING id`, [demoId, clubId]);
    await c.query(`INSERT INTO market_listing_photos (listing_id, position, photo_id) VALUES ($1, 1, $2)`, [own.id, ph.id]);

    const d = await digest();
    const dry = run(["--remove"], env());
    assert.equal(dry.status, 0, dry.out);
    assert.match(dry.out, /DRY RUN/);
    assert.deepEqual(changed(d, await digest()), []);
    const r = run(["--remove", "--apply"], env());
    assert.equal(r.status, 0, r.out);
    // The moderation log is append-only (the app role can't delete it); no reviewer action wrote to it here.
    assert.deepEqual(changed(pristine, await digest()), [], "every table is back as it was before the seed");
    const again = run(["--remove", "--apply"], env());
    assert.equal(again.status, 0, again.out);
    assert.match(again.out, /nothing to remove/);
  });
});
