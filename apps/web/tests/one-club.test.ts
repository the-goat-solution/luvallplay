// Social and the Marketplace with ONE club: the owner's request of 1 Dec 2026
// ("Enable Social and marketplace on luvallplay app even with only 1 club.
// The club should still be able to communicate through here.").
//
// A database with exactly one club (the golden seed: Three Wolves), the
// deployment gated as production gates it (no VERCEL_ENV, NODE_ENV
// production: the SOCIAL_AVAILABILITY / MARKET_AVAILABILITY words are set to
// "available" and must be ignored; email stays captured), and the club's rows
// switched by the SAME statements the production workflow runs
// (scripts/db/ops.mjs: social-on, market-on, social-off, market-off). Then,
// through the app's real route files (lib/app-api.ts):
// - nothing opens before both of the owner's steps (rows and pilot list);
// - the club feed as the club's own channel: the owner and members post,
//   comment and see each other's posts; nothing needs a second club;
// - the Marketplace inside the one club: list, browse, ask, answer, commit,
//   confirm, contact (the two people only), and a club's own listing;
// - reports land in the club's queue for its admins (and those about the
//   owner in the platform's), and a hide there takes the thing out of sight;
// - switching one module off keeps moderation for the other.
// Made-up people only. Needs Postgres (DATA_GUARD_TEST_URL's server); CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import { COMMUNITY_RULES_VERSION } from "@luvallplay/core/social";
import { MARKET_RULES_VERSION } from "@luvallplay/core/marketplace";
import { migrate } from "../scripts/db/migrate.mjs";
import { runOperation } from "../scripts/db/ops.mjs";
import { act, clubQueue, platformQueue, type TxDb } from "../lib/moderation/queue.ts";
import { createClubListing, type LockDb } from "../lib/marketplace/listings.ts";
import { confirmClubBuyer } from "../lib/marketplace/commitments.ts";
import { BUILT_IN_CONTACT } from "../lib/marketplace/club-contact.ts";
import { enabledModules, resetClubModulesCache } from "../lib/club-modules.ts";
import { socialAccess } from "../lib/social/access.ts";
import { marketAccess } from "../lib/marketplace/members.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `one_club_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;
const STORE = "https://teststore.public.blob.vercel-storage.com";
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;

/** Production's gate without production's side effects: no VERCEL_ENV (email captured), a production build. */
const PRODUCTION_GATE = { NODE_ENV: "production", SOCIAL_AVAILABILITY: "available", MARKET_AVAILABILITY: "available" } as const;

// Before the database: with the Marketplace off on this deployment, its access check (what marketGate,
// market.me and moderationGate ask) answers module_off without reading any market_* table, so a deploy whose
// database lacks them (migrations 0031–0035) still answers the moderation endpoints for Social.
test("the Marketplace off on this deployment: marketAccess is module_off before any query, in production and outside it", async () => {
  const noDb = { query: async () => { throw new Error("no query may run while the Marketplace is off"); } };
  for (const env of [{ VERCEL_ENV: "production" }, { VERCEL_ENV: "production", MARKET_AVAILABILITY: "available", MARKET_PILOT_TENANTS: "" }, { NODE_ENV: "test" }, { NODE_ENV: "test", MARKET_PILOT_TENANTS: "three-wolves" }]) {
    assert.deepEqual(await marketAccess(noDb, 3, env), { ok: false, code: "module_off" }, JSON.stringify(env));
  }
  // On anywhere: it asks.
  await assert.rejects(() => marketAccess(noDb, 3, { VERCEL_ENV: "production", MARKET_PILOT_TENANTS: "1" }), /no query may run/);
});

describe("one club: Social and the Marketplace switched on for the only club, as production switches them", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let pool: pg.Pool;
  let database: typeof import("../lib/database.ts");
  let club = 0;
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  // Golden seed accounts, all in Three Wolves: 1 Olivia (owner), 2 Adam (admin), 3 Mia, 4 Pete, 5 Quinn.
  const OLIVIA = 1;
  const ADAM = 2;
  const MIA = 3;
  const PETE = 4;
  const QUINN = 5;
  const tokens = new Map<number, string>();
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function call(id: string, playerId: number | null, o: { params?: Record<string, string | number>; query?: string; body?: unknown } = {}) {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    const mod = (await import(routeFile(e))) as Record<string, Handler>;
    const params = Object.fromEntries(Object.entries(o.params ?? {}).map(([k, v]) => [k, String(v)]));
    const path = e.path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(params[k] ?? ""));
    const body = o.body !== undefined ? JSON.stringify(o.body) : e.method === "GET" ? undefined : "{}";
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (playerId !== null) headers.authorization = `Bearer ${tokens.get(playerId)}`;
    const r = await mod[e.method](new Request(`http://localhost/api/v1/app${path}${o.query ? `?${o.query}` : ""}`, { method: e.method, headers, ...(e.method === "GET" ? {} : { body }) }), {
      params: Promise.resolve(params),
    });
    return { status: r.status, json: (await r.json()) as Record<string, unknown> };
  }
  const said = (r: { status: number; json: unknown }) => `${r.status} ${JSON.stringify(r.json)}`;
  const ops = (operation: string) => runOperation({ operation, apply: true, confirm: operation, client: admin, out() {} });
  const moduleRows = async () =>
    Object.fromEntries((await rows(`SELECT module_id, enabled FROM tenant_modules WHERE tenant_id = $1 AND module_id IN ('social', 'marketplace', 'moderation')`, [club])).map((r) => [r.module_id, r.enabled]));
  const configModules = async () => {
    resetClubModulesCache();
    const r = await call("clubs.config", null, { params: { club: "three-wolves" } });
    assert.equal(r.status, 200, said(r));
    return (r.json.modules as string[]).filter((m) => ["social", "marketplace", "moderation"].includes(m));
  };
  let n = 0;
  async function marketPhoto(playerId: number) {
    const url = `${STORE}/market-photos/${playerId}/${++n}-d.jpg`;
    return Number(
      (
        await rows(
          `INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes)
           VALUES ($1, $2, 'market', 'approved', $3, $3, $3, 1200, 800, 1000) RETURNING id`,
          [club, playerId, url],
        )
      )[0].id,
    );
  }
  const owner = { playerId: OLIVIA, tenantId: 0, platform: false };

  before(async () => {
    assert.ok(BASE_URL, "DATA_GUARD_TEST_URL must be set (DATA_GUARD_REQUIRE_DB=1)");
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await root.query(`CREATE DATABASE ${NAME}`);
    await root.end();
    admin = new pg.Client({ connectionString: urlFor(NAME) });
    await admin.connect();
    await migrate(admin, { log: () => {} });
    await admin.query(SEED);
    // As on production: Three Wolves has no contact address of its own stored (its emails use the built-in one).
    await admin.query(`UPDATE tenants SET sports = '{badminton}', terms = coalesce(terms, '{}'::jsonb) - 'contact_email' WHERE slug = 'three-wolves'`);
    club = Number((await rows(`SELECT id FROM tenants WHERE slug = 'three-wolves'`))[0].id);
    owner.tenantId = club;
    for (const id of [OLIVIA, ADAM, MIA, PETE, QUINN]) {
      const token = `one-club-${process.pid}-${id}`;
      tokens.set(id, token);
      await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
    }
    pool = new pg.Pool({ connectionString: urlFor(NAME), max: 4 });
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    process.env.MODULES_CACHE_MS = "0";
    process.env.CONTACT_INDEX_KEYS = `i1:${randomBytes(32).toString("base64")}`;
    process.env.RESEND_API_KEY = "re_captured_never_sent";
    process.env.EMAIL_FROM = "Club <club@one-club.test>";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV", "SOCIAL_PILOT_TENANTS", "MARKET_PILOT_TENANTS", "MODERATION_KEKS", "CONTACT_KEKS", "PII_READS", "MODULE_ENFORCEMENT", "E2E_OUTBOX"]) delete process.env[k];
    Object.assign(process.env, PRODUCTION_GATE);
    database = await import("../lib/database.ts");
  });
  after(async () => {
    await database?.closeDatabase();
    await pool?.end();
    process.env = saved;
    await admin?.end();
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await root.end();
  });


  // A club's own logo and font files are fetched by the app from another origin: the address given must be the one
  // the app reached the API by (never the site's public one, which may redirect or ask for a sign-in).
  test("the club's logo and fonts are given at the address the request came to", async () => {
    resetClubModulesCache();
    const r = await call("clubs.config", null, { params: { club: "three-wolves" } });
    assert.equal(r.status, 200, said(r));
    const theme = r.json.theme as { logoUrl: string | null; fonts: { src: string }[] };
    assert.ok(theme.fonts.length > 0, said(r));
    for (const src of [theme.logoUrl!, ...theme.fonts.map((f) => f.src)]) assert.match(src, /^http:\/\/localhost\/(uploads|fonts)\//, src);
  });
  test("there is one club, and nothing opens until both of the owner's steps are done (the club's rows by the workflow, and the pilot lists)", async () => {
    assert.deepEqual((await rows(`SELECT slug FROM tenants`)).map((r) => r.slug), ["three-wolves"]);
    // Nothing switched: off, though this deployment's availability words say "available" (production ignores them).
    for (const id of ["social.me", "market.me"]) assert.equal(said(await call(id, MIA)), '404 {"error":"module_off"}', id);
    assert.deepEqual(await configModules(), []);

    // Step 1, the rows (the production workflow's statements): still off without the pilot lists.
    await ops("social-on");
    await ops("market-on");
    assert.deepEqual(await moduleRows(), { marketplace: true, moderation: true, social: true });
    for (const id of ["social.me", "market.me"]) assert.equal(said(await call(id, MIA)), '404 {"error":"module_off"}', `${id}: rows alone`);
    assert.deepEqual(await configModules(), []);

    // A typing mistake in the lists opens nothing: the slug, a padded number, another club's id.
    for (const wrong of ["three-wolves", `0${club}`, String(club + 1), "*"]) {
      assert.equal((await socialAccess(admin, MIA, { ...PRODUCTION_GATE, SOCIAL_PILOT_TENANTS: wrong })).ok, false, wrong);
      assert.equal((await marketAccess(admin, MIA, { ...PRODUCTION_GATE, MARKET_PILOT_TENANTS: wrong })).ok, false, wrong);
    }
    // ... and so does Vercel's production with the word "available" and no list.
    assert.equal((await socialAccess(admin, MIA, { VERCEL_ENV: "production", SOCIAL_AVAILABILITY: "available" })).ok, false);
    assert.equal((await marketAccess(admin, MIA, { VERCEL_ENV: "production", MARKET_AVAILABILITY: "available" })).ok, false);

    // Step 2, the lists: the club's id alone. Now both answer, for the one club.
    process.env.SOCIAL_PILOT_TENANTS = String(club);
    process.env.MARKET_PILOT_TENANTS = String(club);
    const social = await call("social.me", MIA);
    assert.equal(social.status, 200, said(social));
    const market = await call("market.me", MIA);
    assert.equal(market.status, 200, said(market));
    assert.deepEqual([market.json.access, market.json.member, (market.json.clubs as { slug: string }[]).map((c) => c.slug)], ["on", null, ["three-wolves"]]);
    assert.deepEqual(await configModules(), ["marketplace", "moderation", "social"]);
    assert.deepEqual([...(await enabledModules(admin))].filter((m) => ["social", "marketplace", "moderation"].includes(m)).sort(), ["marketplace", "moderation", "social"]);
  });

  test("the club feed is the club's own channel: the owner and the members post, comment and read each other, with no second club and no follows", async () => {
    const join = (id: number, displayName: string) =>
      call("social.join", id, { body: { displayName, visibility: "club", adultConfirmed: true, rulesVersion: COMMUNITY_RULES_VERSION } });
    for (const [id, name] of [[OLIVIA, "Olivia (committee)"], [ADAM, "Adam A"], [MIA, "Mia M"], [PETE, "Pete P"]] as const) {
      const r = await join(id, name);
      assert.equal(r.status, 200, `${name}: ${said(r)}`);
    }
    const notice = await call("social.post", OLIVIA, { body: { clubId: club, body: "Courts 3 and 4 are closed this Saturday. Club night moves to Sunday 6pm." } });
    assert.equal(notice.status, 201, said(notice));
    const noticeId = (notice.json.post as { id: number }).id;
    const mias = await call("social.post", MIA, { body: { clubId: club, body: "Anyone keen for doubles before club night?" } });
    assert.equal(mias.status, 201, said(mias));
    const miasId = (mias.json.post as { id: number }).id;

    // Pete follows nobody: the club's posts are in his feed because they are his club's.
    assert.equal(Number((await rows(`SELECT count(*)::int AS n FROM social_follows`))[0].n), 0);
    const feed = await call("social.feed", PETE);
    assert.equal(feed.status, 200, said(feed));
    const posts = feed.json.posts as { id: number; body: string; club: { slug: string }; author: { displayName: string } }[];
    assert.deepEqual(
      posts.map((p) => [p.author.displayName, p.club.slug]),
      [["Mia M", "three-wolves"], ["Olivia (committee)", "three-wolves"]],
    );
    // The club's filter (Home's Club feed card) gives the same.
    assert.deepEqual(((await call("social.feed", PETE, { query: "club=three-wolves" })).json.posts as { id: number }[]).map((p) => p.id), [miasId, noticeId]);

    // A conversation under the committee's post, seen by everyone in the club.
    assert.equal((await call("social.comment", PETE, { params: { id: noticeId }, body: { body: "Thanks, see you Sunday" } })).status, 201);
    assert.equal((await call("social.comment", OLIVIA, { params: { id: noticeId }, body: { body: "Bring a light, it gets dark at 8" } })).status, 201);
    const comments = await call("social.comments", MIA, { params: { id: noticeId } });
    assert.deepEqual((comments.json.comments as { body: string }[]).map((c) => c.body), ["Thanks, see you Sunday", "Bring a light, it gets dark at 8"]);
    assert.equal(((await call("social.getPost", MIA, { params: { id: noticeId } })).json.post as { comments: number }).comments, 2);
    assert.equal((await call("social.kudos", MIA, { params: { id: noticeId } })).status, 200);

    // Quinn is in the club and hasn't joined Social: he still reads the club's posts (an announcement reaches
    // every member with the app), and writes nothing until he joins (18+ and the rules).
    assert.deepEqual(((await call("social.feed", QUINN)).json.posts as { id: number }[]).map((p) => p.id), [miasId, noticeId]);
    assert.equal(said(await call("social.post", QUINN, { body: { clubId: club, body: "Hello" } })), '409 {"error":"not_joined"}');
    assert.equal(said(await call("social.comment", QUINN, { params: { id: noticeId }, body: { body: "Hello" } })), '409 {"error":"not_joined"}');
  });

  test("reports in the one club: a member's post goes to the club's queue and the owner hides it there; one about the owner goes to Luvallplay's", async () => {
    const pete = await call("social.post", PETE, { body: { clubId: club, body: "Selling my spare racquet, ask me" } });
    const peteId = (pete.json.post as { id: number }).id;
    const olivias = ((await call("social.feed", MIA)).json.posts as { id: number; author: { displayName: string } }[]).find((p) => p.author.displayName === "Olivia (committee)")!.id;
    assert.equal((await call("moderation.report", MIA, { body: { targetType: "post", targetId: peteId, reason: "spam" } })).status, 201);
    assert.equal((await call("moderation.report", PETE, { body: { targetType: "post", targetId: olivias, reason: "harassment" } })).status, 201);

    const queue = await clubQueue(admin, { tenantId: club, viewerId: OLIVIA });
    assert.deepEqual(queue.map((i) => [i.target.type, i.target.id, i.queue]), [["post", peteId, "club"]], "the club's admins see the member's post, not the report about their owner");
    const theirs = await platformQueue(admin, { viewerId: ADAM, platform: true });
    assert.ok(theirs.some((i) => i.target.type === "post" && i.target.id === olivias && i.queue === "platform"), "the report about the owner is Luvallplay's to decide");

    const done = await act(pool as unknown as TxDb, owner, queue[0].reportId, "hide");
    assert.deepEqual(done, { ok: true, value: { status: "actioned" } });
    const ids = ((await call("social.feed", MIA)).json.posts as { id: number }[]).map((p) => p.id);
    assert.ok(!ids.includes(peteId), "hidden from the club");
    assert.equal(Number((await rows(`SELECT count(*)::int AS n FROM moderation_actions WHERE target_type = 'post' AND target_id = $1 AND action = 'hide' AND club_id = $2`, [peteId, club]))[0].n), 1);
  });

  test("the Marketplace inside the one club: list, browse, ask, answer, commit, confirm, and only the two people get each other's email", async () => {
    const join = (id: number, displayName: string) => call("market.join", id, { body: { adultConfirmed: true, rulesVersion: MARKET_RULES_VERSION, displayName } });
    for (const [id, name] of [[MIA, "Racquet Rae"], [PETE, "Pete Buys"], [QUINN, "Quinn Q"]] as const) assert.equal((await join(id, name)).status, 200, name);
    const made = await call("market.create", MIA, {
      body: { clubId: club, title: "Yonex Astrox 88D, 4U", description: "Restrung in October.", priceMinor: 15000, category: "racquets", condition: "good", sport: "badminton", city: "Wellington", photoIds: [await marketPhoto(MIA)] },
    });
    assert.equal(made.status, 201, said(made));
    const listing = made.json.listing as { id: number; termsVersion: number };
    const id = String(listing.id);

    const browsed = await call("market.browse", PETE);
    assert.deepEqual((browsed.json.listings as { id: number; club: unknown }[]).map((l) => [l.id, l.club]), [[listing.id, null]]);
    const asked = await call("market.ask", PETE, { params: { id }, body: { body: "Is the grip original?" } });
    assert.equal(asked.status, 201, said(asked));
    const q = asked.json.question as { id: number };
    assert.equal((await call("market.answer", MIA, { params: { id: String(q.id) }, body: { body: "Yes, the original grip." } })).status, 200);
    assert.deepEqual(((await call("market.questions", QUINN, { params: { id } })).json.questions as { answer: string }[]).map((x) => x.answer), ["Yes, the original grip."]);

    const committed = await call("market.commit", PETE, { params: { id }, body: { termsVersion: listing.termsVersion, consentToShareEmail: true } });
    assert.equal(committed.status, 201, said(committed));
    assert.equal(said(await call("market.confirm", MIA, { params: { id: String((committed.json.commitment as { id: number }).id) } })), '200 {"ok":true}');
    const emails = Object.fromEntries((await rows(`SELECT id, email FROM players WHERE id = ANY($1::int[])`, [[MIA, PETE]])).map((r) => [Number(r.id), String(r.email)]));
    assert.equal((await call("market.contact", PETE, { params: { id } })).json.email, emails[MIA]);
    assert.equal((await call("market.contact", MIA, { params: { id } })).json.email, emails[PETE]);
    assert.equal(said(await call("market.contact", QUINN, { params: { id } })), '404 {"error":"not_found"}', "a third member of the same club");
  });

  test("the club sells its own kit in the one club (the Club badge, the club's contact address), and a scam report on a member's listing is first in the club's queue and the owner hides it", async () => {
    const lock = pool as unknown as LockDb;
    const shirt = await createClubListing(
      lock,
      OLIVIA,
      club,
      { title: "Club tee, size M", description: "Never worn.", priceMinor: 3000, category: "clothing", condition: "new", sport: "badminton", photoIds: [await marketPhoto(OLIVIA)], city: "Wellington" },
    );
    assert.ok(shirt.ok, JSON.stringify(shirt));
    const listings = (await call("market.browse", QUINN)).json.listings as { id: number; title: string; club: { name: string } | null }[];
    const tee = listings.find((l) => l.title === "Club tee, size M")!;
    assert.ok(tee.club, "the Club badge");
    const terms = ((await call("market.listing", QUINN, { params: { id: String(tee.id) } })).json.listing as { termsVersion: number }).termsVersion;
    const c = await call("market.commit", QUINN, { params: { id: String(tee.id) }, body: { termsVersion: terms, consentToShareEmail: true } });
    assert.equal(c.status, 201, said(c));
    // The owner accepts (Admin → Club listings); the buyer is given the club's address, the one its emails use, never the owner's own.
    assert.ok((await confirmClubBuyer(lock, OLIVIA, club, (c.json.commitment as { id: number }).id)).ok);
    const contact = await call("market.contact", QUINN, { params: { id: String(tee.id) } });
    assert.deepEqual([contact.status, contact.json.email, contact.json.name], [200, BUILT_IN_CONTACT.email, "Three Wolves Badminton Club"]);
    assert.notEqual(contact.json.email, String((await rows(`SELECT email FROM players WHERE id = $1`, [OLIVIA]))[0].email));

    // A member's listing reported as a scam: the club's queue, first, due in 12 hours.
    const mine = await call("market.create", PETE, {
      body: { clubId: club, title: "Court shoes, size 42", priceMinor: 4000, category: "shoes", condition: "like_new", sport: "badminton", city: "Wellington", photoIds: [await marketPhoto(PETE)] },
    });
    const shoes = (mine.json.listing as { id: number }).id;
    assert.equal((await call("moderation.report", QUINN, { body: { targetType: "listing", targetId: shoes, reason: "scam" } })).status, 201);
    const queue = await clubQueue(admin, { tenantId: club, viewerId: OLIVIA });
    assert.deepEqual([queue[0].target.type, queue[0].target.id, queue[0].urgent], ["listing", shoes, true]);
    assert.ok(Math.abs(new Date(queue[0].dueAt).getTime() - Date.now() - 12 * 3600_000) < 120_000);
    assert.deepEqual(await act(pool as unknown as TxDb, owner, queue[0].reportId, "hide"), { ok: true, value: { status: "actioned" } });
    assert.ok(!((await call("market.browse", MIA)).json.listings as { id: number }[]).some((l) => l.id === shoes), "hidden from the club");
  });

  test("switching one off keeps moderation (the club's report desk) for the other; switching both off closes everything again", async () => {
    await ops("social-off");
    assert.deepEqual(await moduleRows(), { marketplace: true, moderation: true, social: false });
    assert.equal(said(await call("social.me", MIA)), '404 {"error":"module_off"}');
    assert.equal((await call("market.me", MIA)).status, 200);
    assert.deepEqual(await configModules(), ["marketplace", "moderation"]);
    // The club's queue still takes the Marketplace's reports, and its admins still see them.
    const question = Number((await rows(`SELECT id FROM market_questions WHERE body = 'Is the grip original?'`))[0].id);
    assert.equal((await call("moderation.report", QUINN, { body: { targetType: "question", targetId: question, reason: "spam" } })).status, 201);
    assert.ok((await clubQueue(admin, { tenantId: club, viewerId: OLIVIA })).some((i) => i.target.type === "question" && i.target.id === question));

    await ops("social-on");
    await ops("market-off");
    assert.deepEqual(await moduleRows(), { marketplace: false, moderation: true, social: true });
    assert.equal(said(await call("market.me", MIA)), '404 {"error":"module_off"}');
    assert.deepEqual(await configModules(), ["moderation", "social"]);

    await ops("social-off");
    assert.deepEqual(await moduleRows(), { marketplace: false, moderation: false, social: false });
    assert.deepEqual(await configModules(), []);
    // The data stays (off hides, it doesn't delete).
    assert.ok(Number((await rows(`SELECT count(*)::int AS n FROM social_posts`))[0].n) >= 3);
    assert.ok(Number((await rows(`SELECT count(*)::int AS n FROM market_listings`))[0].n) >= 3);
  });
});
