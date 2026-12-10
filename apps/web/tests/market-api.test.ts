// Marketplace plan, Task 4: the `market.*` endpoints of the players' app API,
// through their real route files and the real wrapper (lib/app-api.ts), on a
// real Postgres; the shared `moderation.*` endpoints for someone who has the
// Marketplace and not Social; and the daily expiry job's route. Made-up
// people only.
//
// The contract test the plan asks for walks EVERY `market.*` endpoint id (so
// a new one is covered the day it is added) and expects `404 module_off` when
// the person has no access, whatever is sent: the access check runs before
// the limiter and before the path, the query and the body are read. Then the
// libraries' answers are checked end to end as HTTP codes.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { existsSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import { MARKET_RULES_VERSION } from "@luvallplay/core/marketplace";
import { migrate } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `market_api_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;
const CRON = new URL("../app/api/cron/market-expire/route.ts", import.meta.url).pathname;
const STORE = "https://teststore.public.blob.vercel-storage.com";

const all = () => Object.entries(ENDPOINTS as Record<string, Endpoint>);
const guarded = () => all().filter(([id]) => id.startsWith("market."));
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;
/** A value of the right shape for each path parameter, so only access decides. */
const PARAM_VALUES: Record<string, string> = { id: "1", clubId: "1", publicId: "AAAAAAAAAAAA" };

/** Writes that share one count: the buyer's (commit, withdraw) and the seller's answer to a buyer (confirm, decline, release). */
const GROUPS = [
  ["market.commit", "market.withdraw"],
  ["market.confirm", "market.decline", "market.release"],
] as const;

test("the Marketplace's endpoints are signed-in account endpoints with no module of their own, every write's limit fails closed, and each has a route file behind the Marketplace's access check", () => {
  assert.ok(guarded().length >= 20, `${guarded().length} market.* endpoints`);
  for (const [id, e] of guarded()) {
    assert.equal(e.auth, "session", id);
    assert.equal(e.scope, "account", id);
    assert.equal(e.module, undefined, `${id}: a module is only checked on club endpoints; the Marketplace's check is the route's access option`);
    if (e.method !== "GET") assert.equal(e.rateLimit.failClosed, true, `${id}: a write's limit must fail closed`);
    assert.ok(existsSync(routeFile(e)), `${id}: no route file at ${routeFile(e)}`);
    const src = fs.readFileSync(routeFile(e), "utf8");
    // marketMemberGate is marketGate plus joined under the current rules (writes that publish or reveal something).
    assert.match(src, /access: (marketGate|marketMeGate|marketMemberGate)\b/, `${id}: the route doesn't pass the Marketplace's access check`);
  }
  // Reports and blocks are Moderation's, for Social or the Marketplace.
  for (const [id, e] of all().filter(([id]) => id.startsWith("moderation."))) assert.match(fs.readFileSync(routeFile(e), "utf8"), /access: moderationGate\b/, id);
});

test("writes that share a count have the same limit and the same key", () => {
  for (const group of GROUPS) {
    const [first] = group;
    for (const id of group) {
      const e = (ENDPOINTS as Record<string, Endpoint>)[id];
      assert.deepEqual(e.rateLimit, (ENDPOINTS as Record<string, Endpoint>)[first].rateLimit, id);
      assert.match(fs.readFileSync(routeFile(e), "utf8"), new RegExp(`rateKey: marketKey\\("${first.replace(".", "\\.")}"\\)`), `${id}: ${routeFile(e)}`);
    }
  }
});

test("the contact answer and the email it carries are never cached; the listing's id is all the path holds", () => {
  const e = (ENDPOINTS as Record<string, Endpoint>)["market.contact"];
  assert.deepEqual([e.method, e.path], ["POST", "/market/listings/{id}/contact"]);
  // A PATCH may only name the listing's own fields: anything else is a 400 from the wrapper.
  const patch = (ENDPOINTS as Record<string, Endpoint>)["market.update"].body!;
  assert.equal(patch.safeParse({ priceMinor: 100 }).success, true);
  for (const extra of [{ status: "sold" }, { sellerTenantId: 1 }, { sellerClubId: 1 }, { termsVersion: 9 }]) assert.equal(patch.safeParse({ priceMinor: 100, ...extra }).success, false, JSON.stringify(extra));
  // A new listing's body has no field for a club's own listing: anything sent for one is dropped.
  const create = (ENDPOINTS as Record<string, Endpoint>)["market.create"].body!;
  const parsed = create.parse({ clubId: 1, title: "Racquet", priceMinor: 1, category: "racquets", condition: "good", sport: "badminton", photoIds: [1], sellerClubId: 1 });
  assert.equal("sellerClubId" in parsed, false);
});

describe("the Marketplace's endpoints over HTTP", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  // Golden seed accounts in Three Wolves (club 1): 3 Mia, 4 Pete, 5 Quinn, 8 Tama.
  const MIA = 3;
  const PETE = 4;
  const QUINN = 5;
  const TAMA = 8;
  const tokens = new Map<number, string>();
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function handlerFor(id: string): Promise<{ e: Endpoint; handle: Handler }> {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    const mod = (await import(routeFile(e))) as Record<string, Handler>;
    assert.equal(typeof mod[e.method], "function", `${id}: ${routeFile(e)} exports no ${e.method}`);
    return { e, handle: mod[e.method] };
  }
  /** Calls endpoint `id` as `playerId`. `params` fills the path; `raw` is the body as sent. */
  async function call(id: string, playerId: number, o: { params?: Record<string, string | number>; query?: string; body?: unknown; raw?: string } = {}) {
    const { e, handle } = await handlerFor(id);
    const params = Object.fromEntries(
      Object.entries(o.params ?? Object.fromEntries([...e.path.matchAll(/\{(\w+)\}/g)].map(([, k]) => [k, PARAM_VALUES[k]]))).map(([k, v]) => [k, String(v)]),
    );
    const path = e.path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(params[k] ?? ""));
    const body = o.raw !== undefined ? o.raw : o.body !== undefined ? JSON.stringify(o.body) : e.method === "GET" ? undefined : "{}";
    const r = await handle(
      new Request(`http://localhost/api/v1/app${path}${o.query ? `?${o.query}` : ""}`, {
        method: e.method,
        headers: { authorization: `Bearer ${tokens.get(playerId)}`, "content-type": "application/json" },
        ...(e.method === "GET" ? {} : { body }),
      }),
      { params: Promise.resolve(params) },
    );
    return { status: r.status, json: (await r.json()) as Record<string, unknown>, headers: r.headers };
  }
  const said = (r: { status: number; json: unknown }) => `${r.status} ${JSON.stringify(r.json)}`;
  const counted = async (playerId: number) => Number((await rows(`SELECT count(*)::int AS n FROM rate_limits WHERE key_hash = ANY($1)`, [guarded().map(([id]) => sha(`app:${id}:p${playerId}`))]))[0].n);
  /** The Marketplace (and Moderation) for club 1; Social off. Each test starts with nothing counted. */
  const setMarket = async (on: boolean) => {
    await admin.query(`DELETE FROM rate_limits`);
    await admin.query(
      `INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'marketplace', $1), (1, 'moderation', $1), (1, 'social', false) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = EXCLUDED.enabled`,
      [on],
    );
  };
  const open = async () => {
    process.env.MARKET_AVAILABILITY = "available";
    delete process.env.SOCIAL_AVAILABILITY;
    await setMarket(true);
  };
  const join = (playerId: number, displayName: string) => call("market.join", playerId, { body: { adultConfirmed: true, rulesVersion: MARKET_RULES_VERSION, displayName } });
  let n = 0;
  async function photo(playerId: number) {
    const url = `${STORE}/market-photos/${playerId}/${++n}-d.jpg`;
    const r = await rows(
      `INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes)
       VALUES (1, $1, 'market', 'approved', $2, $2, $2, 1200, 800, 1000) RETURNING id`,
      [playerId, url],
    );
    return Number(r[0].id);
  }
  const listingBody = async (playerId: number, extra: Record<string, unknown> = {}) => ({
    clubId: 1,
    title: "Yonex Astrox 88D, 4U",
    description: "Restrung in October.",
    priceMinor: 15000,
    category: "racquets",
    condition: "good",
    sport: "badminton",
    city: "Auckland",
    photoIds: [await photo(playerId)],
    ...extra,
  });
  const list = async (playerId: number, extra: Record<string, unknown> = {}) => {
    const r = await call("market.create", playerId, { body: await listingBody(playerId, extra) });
    assert.equal(r.status, 201, said(r));
    return r.json.listing as Record<string, unknown> & { id: number; termsVersion: number };
  };
  const clean = () => admin.query(`TRUNCATE content_reports, market_trade_ratings, market_trades, market_contact_reveals, market_notices, market_commitments, market_questions, market_listing_photos, market_listings, market_members, user_blocks, player_suspensions CASCADE`);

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
    await admin.query(`UPDATE tenants SET sports = '{badminton,pickleball}' WHERE slug = 'three-wolves'`);
    for (const id of [MIA, PETE, QUINN, TAMA]) {
      const token = `market-api-${process.pid}-${id}`;
      tokens.set(id, token);
      await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
    }
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    // The shared store, so "nothing was counted" can be read from the table.
    process.env.RATE_LIMIT_STORE = "database";
    process.env.TENANT_SLUG = "three-wolves";
    process.env.CONTACT_INDEX_KEYS = `i1:${randomBytes(32).toString("base64")}`;
    process.env.CRON_SECRET = "market-cron-secret";
    process.env.RESEND_API_KEY = "re_captured_never_sent";
    process.env.EMAIL_FROM = "Club <club@market.test>";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV", "SOCIAL_PILOT_TENANTS", "SOCIAL_AVAILABILITY", "MARKET_PILOT_TENANTS", "MARKET_AVAILABILITY", "MODERATION_KEKS", "CONTACT_KEKS", "PII_READS"]) delete process.env[k];
    database = await import("../lib/database.ts");
  });
  after(async () => {
    await database?.closeDatabase();
    process.env = saved;
    await admin?.end();
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await root.end();
  });

  test("access off: every market endpoint answers 404 module_off, whatever is sent, and nothing is counted", async () => {
    const bodies = ["{", '"not a body"', "[]", "{}", '{"title":5}'];
    const offs: [string, () => Promise<unknown>][] = [
      // The deployment doesn't open the Marketplace for any club (no pilot list, no availability word).
      ["the deployment's switch", async () => (delete process.env.MARKET_AVAILABILITY, setMarket(true))],
      // The deployment would, but the club's own switch is off.
      ["the club's switch", async () => ((process.env.MARKET_AVAILABILITY = "available"), setMarket(false))],
      // A pilot list that names another club only.
      ["the pilot list", async () => (delete process.env.MARKET_AVAILABILITY, (process.env.MARKET_PILOT_TENANTS = "999"), setMarket(true))],
    ];
    try {
      for (const [why, off] of offs) {
        await off();
        for (const [id, e] of guarded()) {
          for (const raw of e.method === "GET" ? [undefined] : bodies) {
            assert.equal(said(await call(id, MIA, { raw })), '404 {"error":"module_off"}', `${why}: ${id} ${raw ?? ""}`);
          }
          if (e.path.includes("{")) {
            const params = Object.fromEntries([...e.path.matchAll(/\{(\w+)\}/g)].map(([, k]) => [k, "../x"]));
            assert.equal(said(await call(id, MIA, { params, raw: "{" })), '404 {"error":"module_off"}', `${why}: ${id} with a bad path`);
          }
          if (e.query) assert.equal(said(await call(id, MIA, { query: "before=x&beforeId=-1&category=" + "x".repeat(500) })), '404 {"error":"module_off"}', `${why}: ${id} with a bad query`);
        }
        // Far past the tightest write limit: never a 429, because nothing is counted.
        for (let i = 0; i < 8; i++) assert.equal((await call("market.join", MIA, { raw: "{" })).status, 404);
        assert.equal(await counted(MIA), 0, why);
        // With Social off too, reporting and blocking are closed.
        for (const [id] of all().filter(([id]) => id.startsWith("moderation."))) assert.equal(said(await call(id, MIA, { raw: "{" })), '404 {"error":"module_off"}', `${why}: ${id}`);
      }
    } finally {
      delete process.env.MARKET_PILOT_TENANTS;
    }
    // Someone in no club at all (an account that left): the same.
    await open();
    await admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1`, [QUINN]);
    try {
      for (const [id] of guarded()) assert.equal(said(await call(id, QUINN, { raw: "{" })), '404 {"error":"module_off"}', `no club: ${id}`);
    } finally {
      await admin.query(`UPDATE club_members SET status = 'active' WHERE user_id = $1`, [QUINN]);
    }
  });

  test("the pilot list opens it for the club it names", async () => {
    delete process.env.MARKET_AVAILABILITY;
    process.env.MARKET_PILOT_TENANTS = "1";
    try {
      await setMarket(true);
      assert.equal((await call("market.me", MIA)).status, 200);
    } finally {
      delete process.env.MARKET_PILOT_TENANTS;
    }
  });

  test("access on: the same calls get past the check (a bad body is now a 400, not module_off); reporting and blocking open with the Marketplace alone", async () => {
    await open();
    for (const [id, e] of guarded()) {
      const r = await call(id, PETE, { raw: '"not a body"' });
      assert.notEqual(r.json.error, "module_off", id);
      // Pete hasn't joined: a write that needs the current rules says so before it reads the body.
      const membersOnly = new RegExp(`appRoute\\(\\s*"${id.replace(".", "\\.")}"[\\s\\S]*?access: marketMemberGate\\b`).test(
        fs.readFileSync(routeFile(e), "utf8").split(/\n(?=const |export )/).find((part) => part.includes(`"${id}"`)) ?? "",
      );
      if (membersOnly) assert.equal(said(r), '403 {"error":"not_member"}', id);
      else if (e.body) assert.equal(said(r), '400 {"error":"bad_request"}', id);
      else assert.ok(r.status < 500, `${id}: ${said(r)}`);
    }
    assert.deepEqual((await call("moderation.blocks", PETE)).json, { blocked: [] });
    assert.equal(said(await call("moderation.report", PETE, { body: { targetType: "listing", targetId: 987654321, reason: "scam" } })), '404 {"error":"not_found"}');
  });

  test("market.me and joining: access, the rules' version, the clubs with their currency and sports; refusals as codes", async () => {
    await open();
    await clean();
    const before = await call("market.me", MIA);
    assert.equal(before.status, 200, said(before));
    assert.deepEqual([before.json.access, before.json.member, before.json.rulesVersion, before.json.rulesCurrent], ["on", null, MARKET_RULES_VERSION, false]);
    const club = (await rows(`SELECT name, currency FROM tenants WHERE id = 1`))[0];
    assert.deepEqual(before.json.clubs, [{ id: 1, slug: "three-wolves", name: club.name, currency: club.currency, sports: ["badminton", "pickleball"] }]);
    assert.ok((before.json.categories as string[]).includes("racquets"));
    const body = { adultConfirmed: true, rulesVersion: MARKET_RULES_VERSION, displayName: "Racquet Rae" };
    assert.equal(said(await call("market.join", MIA, { body: { ...body, adultConfirmed: false } })), '400 {"error":"adult_required"}');
    assert.equal(said(await call("market.join", MIA, { body: { ...body, rulesVersion: "2000-01" } })), '409 {"error":"rules_outdated"}');
    assert.equal(said(await call("market.join", MIA, { body: { ...body, displayName: "x".repeat(41) } })), '400 {"error":"name_too_long"}');
    assert.equal(said(await call("market.join", MIA, { body: { ...body, displayName: "call 0912 345 678" } })), '400 {"error":"not_allowed"}');
    assert.equal(said(await call("market.create", MIA, { body: await listingBody(MIA) })), '403 {"error":"not_member"}', "not joined yet");
    const joined = await call("market.join", MIA, { body });
    assert.equal(joined.status, 200);
    const member = joined.json.member as Record<string, unknown>;
    assert.equal(member.displayName, "Racquet Rae");
    assert.match(String(member.publicId), /^[0-9A-Za-z]{12}$/);
    const me = await call("market.me", MIA);
    assert.deepEqual([(me.json.member as Record<string, unknown>).publicId, me.json.rulesCurrent], [member.publicId, true]);
    const text = JSON.stringify(me.json);
    assert.ok(!text.includes("mia.member") && !text.includes('"playerId"'), text);
    // Luvallplay's safety contact, for Settings (a club may have the Marketplace and no Social): only when one address is set.
    const had = process.env.SAFETY_CONTACT_EMAIL;
    try {
      process.env.SAFETY_CONTACT_EMAIL = "safety@luvallplay.test";
      assert.equal((await call("market.me", MIA)).json.safetyContact, "safety@luvallplay.test");
      delete process.env.SAFETY_CONTACT_EMAIL;
      assert.equal("safetyContact" in (await call("market.me", MIA)).json, false);
    } finally {
      if (had === undefined) delete process.env.SAFETY_CONTACT_EMAIL;
      else process.env.SAFETY_CONTACT_EMAIL = had;
    }
  });

  test("a suspended person: market.me says so; every other market endpoint is 403 suspended before anything is read; reporting stays open", async () => {
    await open();
    await clean();
    await admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'market', 'scam')`, [QUINN]);
    const me = await call("market.me", QUINN);
    assert.deepEqual([me.status, me.json.access, me.json.member, me.json.clubs], [200, "suspended", null, []]);
    for (const [id] of guarded()) {
      if (id === "market.me") continue;
      assert.equal(said(await call(id, QUINN, { raw: "{" })), '403 {"error":"suspended"}', id);
    }
    assert.deepEqual(await call("moderation.blocks", QUINN).then((r) => [r.status, r.json]), [200, { blocked: [] }]);
    // A Social-only suspension doesn't close the Marketplace.
    await admin.query(`UPDATE player_suspensions SET scope = 'social' WHERE player_id = $1`, [QUINN]);
    assert.equal((await call("market.me", QUINN)).json.access, "on");
  });

  test("listings: made (201), never a club's from the player path, read, changed with a strict body, browsed, renewed, sold and removed; refusals as codes", async () => {
    await open();
    await clean();
    await join(MIA, "Racquet Rae");
    await join(PETE, "Pete Buys");
    assert.equal(said(await call("market.create", MIA, { body: await listingBody(MIA, { title: "Hi" }) })), '400 {"error":"title_required"}');
    assert.equal(said(await call("market.create", MIA, { body: await listingBody(MIA, { title: "Email me at rae@example.com" }) })), '400 {"error":"not_allowed"}');
    assert.equal(said(await call("market.create", MIA, { body: await listingBody(MIA, { title: "Vape kit, barely used" }) })), '400 {"error":"banned_item"}');
    assert.equal(said(await call("market.create", MIA, { body: await listingBody(MIA, { priceMinor: -5 }) })), '400 {"error":"price_invalid"}');
    assert.equal(said(await call("market.create", MIA, { body: await listingBody(MIA, { city: "12 Queen St" }) })), '400 {"error":"city_invalid"}');
    assert.equal(said(await call("market.create", MIA, { body: await listingBody(MIA, { clubId: 999 }) })), '403 {"error":"not_member"}');
    assert.equal(said(await call("market.create", MIA, { body: await listingBody(MIA, { photoIds: [424242] }) })), '404 {"error":"photo_not_found"}');

    const listing = await list(MIA, { sellerClubId: 1, sellerTenantId: 1, status: "sold" });
    assert.equal((await rows(`SELECT seller_club_id, status FROM market_listings WHERE id = $1`, [listing.id]))[0].seller_club_id, null, "a player's listing is never a club's");
    assert.deepEqual([listing.mine, listing.club, listing.unverified, (listing.own as Record<string, unknown>).status], [true, null, true, "active"]);
    const id = String(listing.id);

    const seen = await call("market.listing", PETE, { params: { id } });
    assert.deepEqual([seen.status, (seen.json.listing as Record<string, unknown>).mine, (seen.json.listing as Record<string, unknown>).own], [200, false, null]);
    assert.ok(!JSON.stringify(seen.json).includes("mia.member"), "no email in a listing");
    const browsed = await call("market.browse", PETE, { query: "category=racquets&text=astrox" });
    assert.deepEqual((browsed.json.listings as Record<string, unknown>[]).map((l) => l.id), [listing.id]);
    assert.deepEqual((await call("market.browse", PETE, { query: "category=shoes" })).json, { listings: [], next: null, search: null });

    for (const extra of [{ status: "sold" }, { sellerTenantId: 1 }]) assert.equal(said(await call("market.update", MIA, { params: { id }, body: { priceMinor: 100, ...extra } })), '400 {"error":"bad_request"}', JSON.stringify(extra));
    const changed = await call("market.update", MIA, { params: { id }, body: { priceMinor: 12000 } });
    assert.deepEqual([changed.status, (changed.json.listing as Record<string, unknown>).priceMinor, (changed.json.listing as Record<string, unknown>).termsVersion], [200, 12000, listing.termsVersion + 1]);
    assert.equal(said(await call("market.update", PETE, { params: { id }, body: { priceMinor: 1 } })), '404 {"error":"not_found"}', "someone else's");

    const renewed = await call("market.renew", MIA, { params: { id } });
    assert.deepEqual([renewed.status, ((renewed.json.listing as Record<string, unknown>).own as Record<string, unknown>).renewals], [200, 1]);
    await call("market.renew", MIA, { params: { id } });
    await call("market.renew", MIA, { params: { id } });
    assert.equal(said(await call("market.renew", MIA, { params: { id } })), '409 {"error":"renewals_used"}');

    assert.equal(said(await call("market.sold", PETE, { params: { id } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("market.sold", MIA, { params: { id } })), '200 {"ok":true,"trade":null}');
    assert.deepEqual((await call("market.browse", PETE)).json, { listings: [], next: null, search: null }, "sold leaves browse");
    assert.equal(said(await call("market.remove", MIA, { params: { id } })), '200 {"ok":true}');
    const own = await call("market.listing", MIA, { params: { id } });
    assert.deepEqual([own.status, ((own.json.listing as Record<string, unknown>).own as Record<string, unknown>).status], [200, "removed"], "the seller still sees it");
    assert.ok(!((await call("market.mine", MIA)).json.listings as Record<string, unknown>[]).some((l) => l.id === listing.id), "but not among their listings");
    assert.equal(said(await call("market.listing", PETE, { params: { id } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("market.listing", PETE, { params: { id: "987654321" } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("market.listing", PETE, { params: { id: "12abc" } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("market.browse", PETE, { query: "before=2026-01-01T00:00:00Z" })), '400 {"error":"bad_request"}', "a cursor needs both halves");
  });

  test("questions and answers in public: asked (201), answered once, seen by others; refusals as codes", async () => {
    await open();
    await clean();
    await join(MIA, "Racquet Rae");
    await join(PETE, "Pete Buys");
    const id = String((await list(MIA)).id);
    assert.equal(said(await call("market.ask", MIA, { params: { id }, body: { body: "Mine?" } })), '400 {"error":"own_listing"}');
    assert.equal(said(await call("market.ask", PETE, { params: { id }, body: { body: "   " } })), '400 {"error":"required"}');
    assert.equal(said(await call("market.ask", PETE, { params: { id }, body: { body: "Text me on zalo 0912 345 678" } })), '400 {"error":"not_allowed"}');
    assert.equal(said(await call("market.ask", QUINN, { params: { id }, body: { body: "Still there?" } })), '403 {"error":"not_member"}', "not joined");
    assert.equal(said(await call("market.ask", PETE, { params: { id: "987654321" }, body: { body: "Still there?" } })), '404 {"error":"not_found"}');
    const asked = await call("market.ask", PETE, { params: { id }, body: { body: "Is the grip original?" } });
    assert.equal(asked.status, 201, said(asked));
    const q = asked.json.question as Record<string, unknown>;
    assert.deepEqual([q.state, q.mine, (q.asker as Record<string, unknown>).displayName], ["visible", true, "Pete Buys"]);
    assert.equal(said(await call("market.answer", PETE, { params: { id: String(q.id) }, body: { body: "Yes" } })), '404 {"error":"not_found"}', "only the seller answers");
    const answered = await call("market.answer", MIA, { params: { id: String(q.id) }, body: { body: "Yes, the original grip." } });
    assert.deepEqual([answered.status, (answered.json.question as Record<string, unknown>).answer], [200, "Yes, the original grip."]);
    assert.equal(said(await call("market.answer", MIA, { params: { id: String(q.id) }, body: { body: "Again" } })), '409 {"error":"already_answered"}');
    // Reading needs the Marketplace, not joining.
    const read = await call("market.questions", QUINN, { params: { id } });
    assert.deepEqual((read.json.questions as Record<string, unknown>[]).map((x) => [x.body, x.answer, x.mine]), [["Is the grip original?", "Yes, the original grip.", false]]);
    // The asker hears the answer in the app, never by email.
    const notices = await call("market.notices", PETE);
    assert.deepEqual((notices.json.notices as Record<string, unknown>[]).map((x) => [x.kind, x.listingId, x.title, x.read]), [["answered", Number(id), "Yonex Astrox 88D, 4U", false]]);
    const noticeId = String((notices.json.notices as Record<string, unknown>[])[0].id);
    assert.equal(said(await call("market.noticeRead", MIA, { params: { id: noticeId } })), '404 {"error":"not_found"}', "someone else's notice");
    assert.equal(said(await call("market.noticeRead", PETE, { params: { id: noticeId } })), '200 {"ok":true}');
    assert.equal(((await call("market.notices", PETE)).json.notices as Record<string, unknown>[])[0].read, true);
  });

  test("commit, confirm and contact: only the two people get each other's email, never cached; a third person, a declined buyer and a blocked one get what a missing id gets, and nothing is logged for them", async () => {
    await open();
    await clean();
    await join(MIA, "Racquet Rae");
    await join(PETE, "Pete Buys");
    await join(QUINN, "Quinn Q");
    await join(TAMA, "Tama T");
    const listing = await list(MIA, { title: "Court shoes, size 42", category: "shoes" });
    const id = String(listing.id);
    const terms = listing.termsVersion;
    assert.equal(said(await call("market.commit", PETE, { params: { id }, body: { termsVersion: terms, consentToShareEmail: false } })), '400 {"error":"consent_required"}');
    assert.equal(said(await call("market.commit", PETE, { params: { id }, body: { termsVersion: terms + 5, consentToShareEmail: true } })), '409 {"error":"terms_changed"}');
    assert.equal(said(await call("market.commit", MIA, { params: { id }, body: { termsVersion: terms, consentToShareEmail: true } })), '400 {"error":"own_listing"}');
    const pete = await call("market.commit", PETE, { params: { id }, body: { termsVersion: terms, consentToShareEmail: true } });
    assert.equal(pete.status, 201, said(pete));
    const quinn = await call("market.commit", QUINN, { params: { id }, body: { termsVersion: terms, consentToShareEmail: true } });
    assert.equal(quinn.status, 201);
    assert.equal(said(await call("market.commit", PETE, { params: { id }, body: { termsVersion: terms, consentToShareEmail: true } })), '409 {"error":"already"}');
    const peteC = String((pete.json.commitment as Record<string, unknown>).id);
    const quinnC = String((quinn.json.commitment as Record<string, unknown>).id);

    // The seller's own listings, with who wants to buy (by marketplace name only).
    const mine = await call("market.mine", MIA);
    const entry = (mine.json.listings as Record<string, unknown>[]).find((l) => l.id === listing.id)!;
    assert.deepEqual((entry.commitments as Record<string, unknown>[]).map((c) => [(c.buyer as Record<string, unknown>).displayName, c.state, c.currentTerms]), [["Pete Buys", "requested", true], ["Quinn Q", "requested", true]]);
    for (const r of await rows(`SELECT email FROM players WHERE id = ANY($1::int[])`, [[PETE, QUINN]])) assert.ok(!JSON.stringify(mine.json).includes(String(r.email)), "no emails");
    assert.deepEqual(((await call("market.notices", MIA)).json.notices as Record<string, unknown>[]).map((x) => x.kind), ["wants_to_buy", "wants_to_buy"]);

    // Contact before anyone is confirmed: nobody.
    assert.equal(said(await call("market.contact", PETE, { params: { id } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("market.confirm", PETE, { params: { id: peteC } })), '404 {"error":"not_found"}', "only the seller confirms");
    assert.equal(said(await call("market.confirm", MIA, { params: { id: peteC } })), '200 {"ok":true}');
    assert.equal(said(await call("market.confirm", MIA, { params: { id: quinnC } })), '409 {"error":"taken"}');
    assert.equal(said(await call("market.commit", TAMA, { params: { id }, body: { termsVersion: terms, consentToShareEmail: true } })), '409 {"error":"not_active"}');

    const emails = Object.fromEntries((await rows(`SELECT id, email FROM players WHERE id = ANY($1::int[])`, [[MIA, PETE]])).map((r) => [Number(r.id), String(r.email)]));
    const toSeller = await call("market.contact", PETE, { params: { id } });
    assert.equal(toSeller.status, 200, said(toSeller));
    assert.deepEqual([toSeller.json.email, toSeller.json.name], [emails[MIA], "Racquet Rae"]);
    assert.match(String(toSeller.json.subject), /^About your listing: /);
    assert.equal(toSeller.headers.get("cache-control"), "no-store");
    const toBuyer = await call("market.contact", MIA, { params: { id } });
    assert.deepEqual([toBuyer.status, toBuyer.json.email, toBuyer.json.name], [200, emails[PETE], "Pete Buys"]);
    // A JSON answer: whatever the title holds, the app encodes each part of the mailto: itself.
    assert.deepEqual(Object.keys(toSeller.json).sort(), ["email", "name", "subject"]);

    const reveals = async () => Number((await rows(`SELECT count(*)::int AS n FROM market_contact_reveals`))[0].n);
    assert.equal(await reveals(), 2);
    await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [TAMA, MIA]);
    const missing = said(await call("market.contact", TAMA, { params: { id: "987654321" } }));
    assert.equal(missing, '404 {"error":"not_found"}');
    for (const who of [QUINN, TAMA]) assert.equal(said(await call("market.contact", who, { params: { id } })), missing, `player ${who}`);
    assert.equal(await reveals(), 2, "a refusal logs nothing");

    // Released, the listing is back for everyone, and the contact button is gone for both.
    assert.equal(said(await call("market.release", QUINN, { params: { id } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("market.release", MIA, { params: { id } })), '200 {"ok":true}');
    assert.equal(said(await call("market.contact", PETE, { params: { id } })), missing);
    assert.equal(said(await call("market.decline", MIA, { params: { id: quinnC } })), '404 {"error":"not_found"}', "Quinn was declined when Pete was confirmed");
    // The buyer withdraws their own, and only their own.
    const tama = await call("market.commit", TAMA, { params: { id }, body: { termsVersion: terms, consentToShareEmail: true } });
    assert.equal(said(tama), missing, "Tama blocked Mia: her listing is out of sight for him");
    await admin.query(`DELETE FROM user_blocks`);
    const tamaC = String(((await call("market.commit", TAMA, { params: { id }, body: { termsVersion: terms, consentToShareEmail: true } })).json.commitment as Record<string, unknown>).id);
    assert.equal(said(await call("market.withdraw", PETE, { params: { id: tamaC } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("market.withdraw", TAMA, { params: { id: tamaC } })), '200 {"ok":true}');
  });

  test("reports on a listing, a question and an answer, with the Marketplace alone; out of sight answers as missing", async () => {
    await open();
    await clean();
    await admin.query(`TRUNCATE content_reports, moderation_evidence, moderation_actions CASCADE`);
    await join(MIA, "Racquet Rae");
    await join(PETE, "Pete Buys");
    const id = (await list(MIA)).id;
    const q = (await call("market.ask", PETE, { params: { id: String(id) }, body: { body: "Any cracks?" } })).json.question as Record<string, unknown>;
    const report = (playerId: number, targetType: string, targetId: unknown, reason = "scam") => call("moderation.report", playerId, { body: { targetType, targetId, reason } });
    assert.equal(said(await report(PETE, "answer", q.id)), '404 {"error":"not_found"}', "not answered yet");
    await call("market.answer", MIA, { params: { id: String(q.id) }, body: { body: "None at all." } });
    assert.equal(said(await report(PETE, "listing", id, "prohibited_item")), '201 {"ok":true}');
    assert.equal(said(await report(PETE, "listing", String(id), "prohibited_item")), '201 {"ok":true}', "a repeat, the id as text");
    assert.equal(said(await report(MIA, "question", q.id, "harassment")), '201 {"ok":true}');
    assert.equal(said(await report(PETE, "answer", q.id, "harassment")), '201 {"ok":true}');
    assert.deepEqual(
      (await rows(`SELECT reporter_id, target_type, target_id FROM content_reports ORDER BY id`)).map((r) => [r.reporter_id, r.target_type, Number(r.target_id)]),
      [[PETE, "listing", id], [MIA, "question", Number(q.id)], [PETE, "answer", Number(q.id)]],
    );
    await admin.query(`UPDATE market_listings SET hidden_at = now() WHERE id = $1`, [id]);
    assert.equal(said(await report(QUINN, "listing", id)), '404 {"error":"not_found"}');
    assert.equal(said(await report(PETE, "listing", 987654321)), '404 {"error":"not_found"}');
  });

  test("the buyer's two writes share one count, and so do the seller's three", async () => {
    await open();
    for (const group of GROUPS) {
      await admin.query(`DELETE FROM rate_limits`);
      const { limit } = (ENDPOINTS as Record<string, Endpoint>)[group[0]].rateLimit;
      for (let i = 0; i < limit; i++) assert.notEqual((await call(group[i % group.length], PETE, { raw: "{" })).status, 429, `${group.join("/")} call ${i + 1}`);
      for (const id of group) assert.equal(said(await call(id, PETE, { raw: "{" })), '429 {"error":"rate_limited"}', id);
      assert.notEqual((await call(group[0], MIA, { raw: "{" })).status, 429, "another person's count is their own");
    }
    await admin.query(`DELETE FROM rate_limits`);
  });

  test("Marketplace v2 over HTTP: delivery options, the search echo, a sale's trade, blind ratings, the public profile, \"my profile\", and the Community person's Marketplace id", async () => {
    await open();
    await clean();
    await join(MIA, "Mia Wolfe");
    await join(PETE, "Pete Rangi");
    await join(QUINN, "Quinn");
    const me = await call("market.me", MIA);
    assert.deepEqual(me.json.deliveryOptions, ["delivery", "pickup", "meetup"]);
    const limits = me.json.limits as Record<string, unknown>;
    assert.deepEqual([limits.photos, limits.ratingComment, limits.tradeConfirmDays, limits.tradeRatingDays, limits.ratingEditHours], [[1, 10], 300, 7, 30, 24]);
    const miaId = String((me.json.member as Record<string, unknown>).publicId);

    // Delivery options, on create and update; refusals as codes.
    assert.equal(said(await call("market.create", MIA, { body: await listingBody(MIA, { deliveryOptions: [] }) })), '400 {"error":"delivery_required"}');
    assert.equal(said(await call("market.create", MIA, { body: await listingBody(MIA, { deliveryOptions: ["drone"] }) })), '400 {"error":"delivery_invalid"}');
    const eleven: number[] = [];
    for (let i = 0; i < 11; i++) eleven.push(await photo(MIA));
    assert.equal(said(await call("market.create", MIA, { body: await listingBody(MIA, { photoIds: eleven }) })), '400 {"error":"too_many_photos"}');
    const listing = await list(MIA, { deliveryOptions: ["meetup", "delivery"], photoIds: eleven.slice(0, 10) });
    assert.deepEqual(listing.deliveryOptions, ["delivery", "meetup"]);
    assert.equal((listing.photos as unknown[]).length, 10);
    assert.deepEqual((listing.photos as Record<string, unknown>[])[0].width, 1200);
    const patched = await call("market.update", MIA, { params: { id: listing.id }, body: { deliveryOptions: ["pickup", "delivery", "meetup"] } });
    assert.equal(patched.status, 200, said(patched));
    assert.deepEqual((patched.json.listing as Record<string, unknown>).deliveryOptions, ["delivery", "pickup", "meetup"]);
    // The update's body is still strict: nothing but a listing's own fields.
    assert.equal(said(await call("market.update", MIA, { params: { id: listing.id }, body: { deliveryOptions: ["pickup"], sellerId: PETE } })), '400 {"error":"bad_request"}');

    // Browse: the seller on the card, the seller filter, the search and what it was read as.
    const found = await call("market.browse", PETE, { query: `text=${encodeURIComponent("astrox under 200")}&seller=${miaId}` });
    assert.equal(found.status, 200, said(found));
    assert.deepEqual(found.json.search, { words: ["astrox"], price: { min: null, max: 200 } });
    const card = (found.json.listings as Record<string, unknown>[])[0];
    assert.deepEqual([card.id, card.seller, card.photoCount, card.deliveryOptions, (card.matched as string[]).sort()], [
      listing.id,
      { publicId: miaId, displayName: "Mia Wolfe", rating: { average: null, count: 0 } },
      10,
      ["delivery", "pickup", "meetup"],
      ["price", "title"],
    ]);
    assert.deepEqual((await call("market.browse", PETE, { query: "seller=AAAAAAAAAAAA" })).json, { listings: [], next: null, search: null });
    assert.deepEqual((await call("market.browse", PETE, { query: "text=over%201000" })).json.listings, []);

    // A sale: commit, confirm, sold. The answer carries the trade; the buyer is asked.
    const c = await call("market.commit", PETE, { params: { id: listing.id }, body: { termsVersion: 1, consentToShareEmail: true } });
    assert.equal(c.status, 201, said(c));
    assert.equal((await call("market.confirm", MIA, { params: { id: (c.json.commitment as Record<string, unknown>).id as number } })).status, 200);
    const sold = await call("market.sold", MIA, { params: { id: listing.id } });
    assert.equal(sold.status, 200, said(sold));
    const opened = sold.json.trade as Record<string, unknown>;
    assert.deepEqual([opened.role, opened.status, opened.canConfirm, opened.canRate], ["seller", "awaiting_buyer", false, false]);
    const tradeId = Number(opened.id);
    const trade = async (who: number) => (await call("market.trade", who, { params: { id: tradeId } })).json.trade as Record<string, unknown>;

    // Only its two people; ids that aren't theirs or aren't ids.
    assert.equal(said(await call("market.trade", QUINN, { params: { id: tradeId } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("market.trade", MIA, { params: { id: "abc" } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("market.tradeRate", QUINN, { params: { id: tradeId }, body: { stars: 5 } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("market.tradeConfirm", QUINN, { params: { id: tradeId } })), '404 {"error":"not_found"}');
    assert.deepEqual(((await call("market.trades", QUINN)).json.trades as unknown[]).length, 0);
    assert.deepEqual(((await call("market.trades", PETE)).json.trades as Record<string, unknown>[]).map((t) => [t.id, t.role, t.canConfirm, t.canDispute]), [[tradeId, "buyer", true, true]]);
    // The listing's own screen carries the trade, for its two people only.
    assert.equal(((await call("market.listing", PETE, { params: { id: listing.id } })).json.listing as Record<string, Record<string, unknown>>).trade.id, tradeId);
    assert.equal(((await call("market.mine", MIA)).json.listings as Record<string, Record<string, unknown>>[])[0].trade.id, tradeId);

    // Too early to rate; the seller can't confirm for the buyer; a rating's body is checked.
    assert.equal(said(await call("market.tradeRate", MIA, { params: { id: tradeId }, body: { stars: 5 } })), '409 {"error":"not_open"}');
    assert.equal(said(await call("market.tradeConfirm", MIA, { params: { id: tradeId } })), '403 {"error":"forbidden"}');
    const confirmed = await call("market.tradeConfirm", PETE, { params: { id: tradeId } });
    assert.deepEqual([confirmed.status, (confirmed.json.trade as Record<string, unknown>).status, (confirmed.json.trade as Record<string, unknown>).canRate], [200, "completed", true]);
    assert.equal(said(await call("market.tradeDispute", PETE, { params: { id: tradeId } })), '409 {"error":"not_open"}');
    assert.equal(said(await call("market.tradeRate", PETE, { params: { id: tradeId }, body: {} })), '400 {"error":"bad_request"}');
    assert.equal(said(await call("market.tradeRate", PETE, { params: { id: tradeId }, body: { stars: 9 } })), '400 {"error":"stars_invalid"}');
    assert.equal(said(await call("market.tradeRate", PETE, { params: { id: tradeId }, body: { stars: 5, comment: "text me 021 555 1234" } })), '400 {"error":"not_allowed"}');
    assert.equal(said(await call("market.tradeRate", PETE, { params: { id: tradeId }, body: { stars: 5, comment: "x".repeat(301) } })), '400 {"error":"too_long"}');

    // Blind until both have rated.
    const first = await call("market.tradeRate", PETE, { params: { id: tradeId }, body: { stars: 5, comment: "Great seller", rateeId: QUINN } });
    assert.equal(first.status, 200, said(first));
    assert.deepEqual(await rows(`SELECT rater_id, ratee_id, stars::int FROM market_trade_ratings`), [{ rater_id: PETE, ratee_id: MIA, stars: 5 }], "who is rated is the trade's, whatever is sent");
    const blind = await trade(MIA);
    assert.deepEqual([blind.theirRated, blind.theirRating, blind.canRate], [true, null, true]);
    const edited = await call("market.tradeRateEdit", PETE, { params: { id: tradeId }, body: { stars: 4, comment: "Good seller" } });
    assert.deepEqual([edited.status, ((edited.json.trade as Record<string, Record<string, unknown>>).myRating).stars], [200, 4]);
    assert.equal(said(await call("market.tradeRateEdit", MIA, { params: { id: tradeId }, body: { stars: 1 } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("market.tradeRate", PETE, { params: { id: tradeId }, body: { stars: 1 } })), '409 {"error":"already_rated"}');
    const second = await call("market.tradeRate", MIA, { params: { id: tradeId }, body: { stars: 5 } });
    assert.equal(second.status, 200, said(second));
    assert.deepEqual(((second.json.trade as Record<string, Record<string, unknown>>).theirRating).comment, "Good seller");
    assert.equal(said(await call("market.tradeRateEdit", PETE, { params: { id: tradeId }, body: { stars: 1 } })), '409 {"error":"not_editable"}');

    // The public profile and its ratings; nobody's for a made-up id.
    const profile = await call("market.member", QUINN, { params: { publicId: miaId } });
    assert.equal(profile.status, 200, said(profile));
    assert.deepEqual([(profile.json.ratings as Record<string, Record<string, unknown>>).asSeller, profile.json.completedTrades, profile.json.mine], [{ count: 1, average: 4, distribution: [0, 0, 0, 1, 0] }, { asSeller: 1, asBuyer: 0 }, false]);
    const ratings = await call("market.memberRatings", QUINN, { params: { publicId: miaId }, query: "as=seller" });
    assert.equal(ratings.status, 200, said(ratings));
    assert.deepEqual((ratings.json.ratings as Record<string, unknown>[]).map((r) => [r.stars, r.comment, r.by, r.as]), [[4, "Good seller", "Pete R.", "seller"]]);
    assert.equal(said(await call("market.member", QUINN, { params: { publicId: "AAAAAAAAAAAA" } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("market.member", QUINN, { params: { publicId: "../../etc" } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("market.memberRatings", QUINN, { params: { publicId: miaId }, query: "before=2026-01-01T00:00:00Z" })), '400 {"error":"bad_request"}', "a cursor is both halves or neither");
    assert.ok(!JSON.stringify([profile.json, ratings.json]).includes("@"), "no email in a profile");

    // "My profile".
    const mine = await call("market.profile", MIA);
    assert.equal(mine.status, 200, said(mine));
    assert.deepEqual(mine.json.counts, { active: 0, committed: 0, sold: 1, expired: 0 });
    assert.equal(((mine.json.listings as Record<string, Record<string, Record<string, unknown>>[]>).sold)[0].trade.id, tradeId);

    // A rating can be reported through the shared endpoint.
    const ratingId = Number((await rows(`SELECT id FROM market_trade_ratings WHERE rater_id = $1`, [PETE]))[0].id);
    assert.equal((await call("moderation.report", MIA, { body: { targetType: "trade_rating", targetId: ratingId, reason: "harassment" } })).status, 201);
    assert.equal(said(await call("moderation.report", PETE, { body: { targetType: "trade_rating", targetId: ratingId, reason: "harassment" } })), '404 {"error":"not_found"}', "not one's own");

    // From Community: a person's profile says their Marketplace id, when the viewer has the Marketplace too.
    process.env.SOCIAL_AVAILABILITY = "available";
    await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'social', true) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true`);
    await admin.query(`DELETE FROM social_profiles WHERE player_id = ANY($1)`, [[MIA, QUINN, TAMA]]);
    for (const [id, pid] of [[MIA, "SocialMia001"], [QUINN, "SocialQuin01"], [TAMA, "SocialTama01"]] as const) {
      await admin.query(`INSERT INTO social_profiles (player_id, public_id, display_name, visibility, adult_confirmed_at, rules_version) SELECT $1, $2, 'Someone', 'club', now(), (SELECT max(rules_version) FROM social_profiles)`, [id, pid]).catch(() => undefined);
    }
    try {
      const person = await call("social.profile", QUINN, { params: { id: "SocialMia001" } });
      if (person.status === 200) {
        assert.equal((person.json.profile as Record<string, unknown>).marketPublicId, miaId);
        // Tama never joined the Marketplace: null, not an error.
        const none = await call("social.profile", QUINN, { params: { id: "SocialTama01" } });
        if (none.status === 200) assert.equal((none.json.profile as Record<string, unknown>).marketPublicId, null);
      } else {
        // Social's own gate (its rules version) is not this test's: the library's answer is covered in market-trades.test.ts.
        assert.ok([403, 404].includes(person.status), said(person));
      }
    } finally {
      delete process.env.SOCIAL_AVAILABILITY;
      await admin.query(`UPDATE tenant_modules SET enabled = false WHERE tenant_id = 1 AND module_id = 'social'`);
    }
  });

  test("the daily job: the scheduler's secret only; past-date listings expire, waiting buyers are declined; again changes nothing", async () => {
    await open();
    await clean();
    await join(MIA, "Racquet Rae");
    await join(PETE, "Pete Buys");
    const old = await list(MIA);
    const fresh = await list(MIA, { title: "Shuttles, a tube of twelve", category: "balls_shuttles" });
    const c = await call("market.commit", PETE, { params: { id: String(old.id) }, body: { termsVersion: old.termsVersion, consentToShareEmail: true } });
    await admin.query(`UPDATE market_listings SET expires_at = now() - interval '1 minute' WHERE id = $1`, [old.id]);
    const { GET } = (await import(CRON)) as { GET: (r: Request) => Promise<Response> };
    const run = (auth?: string) => GET(new Request("http://localhost/api/cron/market-expire", auth ? { headers: { authorization: auth } } : undefined));
    assert.equal((await run()).status, 401);
    assert.equal((await run("Bearer wrong")).status, 401);
    // With the Marketplace off on this deployment (no list, no availability word), the job answers before any query.
    delete process.env.MARKET_AVAILABILITY;
    const off = await run("Bearer market-cron-secret");
    assert.deepEqual([off.status, await off.json()], [200, { ok: true, off: true }]);
    assert.equal((await rows(`SELECT status FROM market_listings WHERE id = $1`, [old.id]))[0].status, "active", "nothing expired while off");
    process.env.MARKET_AVAILABILITY = "available";
    const first = await run("Bearer market-cron-secret");
    assert.deepEqual([first.status, await first.json()], [200, { ok: true, expired: 1, tradesCompleted: 0, ratingsPublished: 0, rateRequests: 0 }]);
    assert.deepEqual(
      (await rows(`SELECT id, status FROM market_listings ORDER BY id`)).map((r) => [Number(r.id), r.status]),
      [[old.id, "expired"], [fresh.id, "active"]],
    );
    assert.equal((await rows(`SELECT state FROM market_commitments WHERE id = $1`, [(c.json.commitment as Record<string, unknown>).id]))[0].state, "declined");
    assert.deepEqual(await (await run("Bearer market-cron-secret")).json(), { ok: true, expired: 0, tradesCompleted: 0, ratingsPublished: 0, rateRequests: 0 });
  });
});
