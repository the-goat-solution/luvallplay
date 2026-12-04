// Where the club plays (the club page's "Where"): the address lookup (lib/geocode.ts: Nominatim from our server, one
// request at a time, cached, our own User-Agent, switched off with the map), the place in the club's listing
// (lib/app-club-place.ts), the endpoints' shape, and over HTTP on a real Postgres: members read, only owners and
// admins write or look up, the server says so.
//
// The HTTP part needs Postgres (DATA_GUARD_TEST_URL's server); CI sets DATA_GUARD_REQUIRE_DB=1, so it can't be skipped
// silently. Made-up people only (the golden seed): 1 Olivia (owner, platform admin), 2 Adam (admin), 3 Mia (member).
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import { geocoderOn, makeGeocoder, normaliseWords, placesOf, searchUrl } from "../lib/geocode.ts";
import { placeOfTheme } from "../lib/app-club-place.ts";
import { migrate } from "../scripts/db/migrate.mjs";

const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;
const PLACE_IDS = ["clubs.place", "clubs.placeSearch", "clubs.placeSet"];

test("the place endpoints are signed-in club endpoints, each with a route file", () => {
  const all = Object.entries(ENDPOINTS as Record<string, Endpoint>).filter(([id]) => id.startsWith("clubs.place"));
  assert.deepEqual(all.map(([id]) => id).sort(), PLACE_IDS);
  for (const [id, e] of all) {
    assert.equal(e.auth, "session", id);
    assert.equal(e.scope, "club", id);
    assert.ok(existsSync(routeFile(e)), `${id}: no route file at ${routeFile(e)}`);
  }
  assert.equal((ENDPOINTS as Record<string, Endpoint>)["clubs.placeSearch"].rateLimit.shared, true, "the lookup's limit holds across server instances");
});

test("Nominatim's answer becomes places: named, on the globe, at most five, rounded", () => {
  const rows = [
    { display_name: "Hall, 1 Main St, Auckland", lat: "-36.8484597", lon: "174.7633315" },
    { display_name: "", lat: "1", lon: "1" },
    { display_name: "Nowhere", lat: "95", lon: "1" },
    { display_name: "Bad", lat: "x", lon: "1" },
    ...Array.from({ length: 8 }, (_, i) => ({ display_name: `P${i}`, lat: String(i), lon: String(i) })),
  ];
  const places = placesOf(rows);
  assert.equal(places.length, 5);
  assert.deepEqual(places[0], { address: "Hall, 1 Main St, Auckland", latitude: -36.84846, longitude: 174.763332 });
  assert.deepEqual(placesOf({ error: "x" }), []);
  assert.deepEqual(placesOf(null), []);
});

test("the request: the words, the club's country, the person's language, json", () => {
  const u = new URL(searchUrl("1 main st", { country: "NZ", lang: "vi" }));
  assert.equal(u.host, "nominatim.openstreetmap.org");
  assert.equal(u.searchParams.get("q"), "1 main st");
  assert.equal(u.searchParams.get("countrycodes"), "nz");
  assert.equal(u.searchParams.get("accept-language"), "vi");
  assert.equal(u.searchParams.get("format"), "jsonv2");
  assert.equal(u.searchParams.get("limit"), "5");
  assert.equal(new URL(searchUrl("x", { country: "nz; drop" })).searchParams.get("countrycodes"), null);
  assert.equal(normaliseWords("  1   Main  ST "), "1 main st");
});

test("the lookup: one at a time with a gap, cached, our User-Agent, off with the map", async () => {
  let clock = 0;
  const waits: number[] = [];
  const asked: { url: string; ua: string | null }[] = [];
  const g = makeGeocoder({
    env: {},
    now: () => clock,
    wait: async (ms) => {
      waits.push(ms);
      clock += ms;
    },
    fetch: async (url, init) => {
      asked.push({ url, ua: new Headers(init.headers).get("user-agent") });
      return new Response(JSON.stringify([{ display_name: `Hall for ${new URL(url).searchParams.get("q")}`, lat: "1", lon: "2" }]), { status: 200 });
    },
  });
  const [a, b] = await Promise.all([g.search("1 Main St", { country: "NZ" }), g.search("2 Main St", { country: "NZ" })]);
  assert.deepEqual(a, [{ address: "Hall for 1 main st", latitude: 1, longitude: 2 }]);
  assert.equal((b as { address: string }[])[0].address, "Hall for 2 main st");
  assert.equal(asked.length, 2);
  assert.ok(waits.some((w) => w >= 1000), "the second request waits about a second");
  assert.match(asked[0].ua ?? "", /^Luvallplay\//);
  // The same words again: from the cache, nothing sent.
  await g.search("  1 main   st", { country: "NZ" });
  assert.equal(asked.length, 2);
  // Too few letters: nothing sent.
  assert.deepEqual(await g.search("ab"), []);
  assert.equal(asked.length, 2);

  const failing = makeGeocoder({ env: {}, wait: async () => {}, fetch: async () => new Response("busy", { status: 429 }) });
  assert.equal(await failing.search("somewhere"), "unavailable");
  const off = makeGeocoder({ env: { VITE_MAP_OFF: "1" }, fetch: async () => assert.fail("never asked when off") });
  assert.equal(await off.search("somewhere"), "unavailable");
  assert.equal(geocoderOn({ PLACE_SEARCH_OFF: "1" }), false);
  assert.equal(geocoderOn({}), true);
});

test("the place in the club's listing: whole or nothing", () => {
  assert.deepEqual(placeOfTheme({ directory: { listed: true, address: " Hall ", latitude: 1.5, longitude: 2.5 } }), { address: "Hall", latitude: 1.5, longitude: 2.5 });
  assert.equal(placeOfTheme({ directory: { latitude: 1, longitude: 2 } }), null, "no address: no place");
  assert.equal(placeOfTheme({ directory: { address: "Hall", latitude: 91, longitude: 2 } }), null);
  assert.equal(placeOfTheme({ directory: { address: "Hall", latitude: "1", longitude: 2 } }), null);
  assert.equal(placeOfTheme(null), null);
  assert.equal(placeOfTheme({}), null);
});

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `club_place_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");

type Json = Record<string, unknown> & { error?: string; place?: { address: string; latitude: number; longitude: number } | null; canEdit?: boolean };

describe("the club's place over HTTP", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const OLIVIA = 1;
  const ADAM = 2;
  const MIA = 3;
  const tokens = new Map<number, string>();

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function call(id: string, playerId: number, o: { body?: unknown; query?: string } = {}) {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    const mod = (await import(routeFile(e))) as Record<string, Handler>;
    const params = { club: "three-wolves" };
    const path = e.path.replace("{club}", params.club);
    const hasBody = e.method !== "GET" && e.method !== "DELETE";
    const r = await mod[e.method](
      new Request(`http://localhost/api/v1/app${path}${o.query ?? ""}`, {
        method: e.method,
        headers: { authorization: `Bearer ${tokens.get(playerId)}`, "content-type": "application/json" },
        ...(hasBody ? { body: JSON.stringify(o.body ?? {}) } : {}),
      }),
      { params: Promise.resolve(params) },
    );
    return { status: r.status, json: (await r.json()) as Json };
  }
  async function signIn(id: number) {
    const token = `club-place-${process.pid}-${id}`;
    tokens.set(id, token);
    await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
  }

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
    for (const id of [OLIVIA, ADAM, MIA]) await signIn(id);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    process.env.MODULES_CACHE_MS = "0";
    process.env.PLACE_SEARCH_OFF = "1";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV", "RATE_LIMIT_STORE"]) delete process.env[k];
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

  test("no place yet: a member reads nothing and may not edit; an admin may", async () => {
    const mia = await call("clubs.place", MIA);
    assert.equal(mia.status, 200, JSON.stringify(mia.json));
    assert.deepEqual(mia.json, { place: null, canEdit: false });
    assert.deepEqual((await call("clubs.place", ADAM)).json, { place: null, canEdit: true });
  });

  test("only owners and admins set, clear or look up the place; the server says so", async () => {
    const place = { address: "Wolves Hall, 1 Main St", latitude: -36.85, longitude: 174.76 };
    const refused = await call("clubs.placeSet", MIA, { body: { place } });
    assert.equal(`${refused.status} ${refused.json.error}`, "403 forbidden");
    const looked = await call("clubs.placeSearch", MIA, { query: "?q=main%20street" });
    assert.equal(`${looked.status} ${looked.json.error}`, "403 forbidden");
    // An admin's lookup with the geocoder switched off: said, not faked.
    const off = await call("clubs.placeSearch", ADAM, { query: "?q=main%20street" });
    assert.equal(`${off.status} ${off.json.error}`, "503 unavailable");

    const set = await call("clubs.placeSet", ADAM, { body: { place } });
    assert.equal(set.status, 200, JSON.stringify(set.json));
    assert.deepEqual(set.json.place, place);
    // A member now reads it; the club's listing keeps what it had besides.
    assert.deepEqual((await call("clubs.place", MIA)).json, { place, canEdit: false });
    const theme = (await admin.query(`SELECT theme FROM tenants WHERE slug = 'three-wolves'`)).rows[0].theme;
    assert.equal(theme.directory.latitude, place.latitude);

    const cleared = await call("clubs.placeSet", OLIVIA, { body: { place: null } });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.json.place, null);
    assert.equal((await call("clubs.place", MIA)).json.place, null);
  });

  test("a place off the globe is refused before anything is written", async () => {
    const r = await call("clubs.placeSet", ADAM, { body: { place: { address: "x", latitude: 120, longitude: 0 } } });
    assert.equal(r.status, 400);
  });
});
