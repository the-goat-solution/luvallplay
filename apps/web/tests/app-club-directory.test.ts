// The club directory (clubs.directory, GET /clubs/directory): the pure rules
// (member count, cursor, logo), the contract's shape, and, on a real Postgres,
// the endpoint through its real route file and wrapper: only listed clubs,
// accent-folded search, keyset pages, small clubs' counts hidden, nothing
// private in the answer. Made-up clubs and people only.
//
// The database part needs Postgres (DATA_GUARD_TEST_URL's server). CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import { directoryResponse, DIRECTORY_MAX_LIMIT } from "@luvallplay/api/schemas";
import { migrate } from "../scripts/db/migrate.mjs";
import { decodeDirectoryCursor, directoryLogo, directoryMemberCount, directoryPosition, encodeDirectoryCursor } from "../lib/app-club-directory.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `club_directory_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const ROUTE = new URL("../app/api/v1/app/clubs/directory/route.ts", import.meta.url).pathname;

describe("the directory's pure rules", () => {
  test("a member count is hidden under 5 and rounded down to a multiple of 5 above", () => {
    assert.deepEqual([0, 1, 4, 5, 9, 10, 14, 52].map(directoryMemberCount), [null, null, null, 5, 5, 10, 10, 50]);
    assert.equal(directoryMemberCount(Number.NaN), null);
  });

  test("a cursor round-trips, and anything else is refused", () => {
    assert.deepEqual(decodeDirectoryCursor(encodeDirectoryCursor("dien bien", 7)), { folded: "dien bien", id: 7 });
    for (const bad of ["", "x", "bnVsbA", Buffer.from("[1,2]").toString("base64url"), Buffer.from('["a",0]').toString("base64url"), Buffer.from('["a","1"]').toString("base64url"), Buffer.from('["a",1.5]').toString("base64url"), Buffer.from('{"a":1}').toString("base64url")]) {
      assert.equal(decodeDirectoryCursor(bad), null, bad);
    }
  });

  test("a logo is an https address and nothing else", () => {
    assert.equal(directoryLogo("https://cdn.example.test/a.png"), "https://cdn.example.test/a.png");
    for (const bad of ["/uploads/a.png", "http://x.test/a.png", "javascript:alert(1)", "https://x.test/a b", 'https://x.test/"', 5, null, undefined]) assert.equal(directoryLogo(bad), null, String(bad));
  });

  test("a position is two numbers on the globe, or neither", () => {
    assert.deepEqual(directoryPosition(-39.49, 176.91), { latitude: -39.49, longitude: 176.91 });
    assert.deepEqual(directoryPosition(0, 0), { latitude: 0, longitude: 0 });
    for (const [lat, lng] of [[91, 0], [0, 181], ["-39", 176], [-39, null], [undefined, undefined], [Number.NaN, 1]]) {
      assert.deepEqual(directoryPosition(lat, lng), { latitude: null, longitude: null }, `${String(lat)},${String(lng)}`);
    }
  });

  test("the endpoint is a signed-in account endpoint, limited like its siblings, with a capped limit and a route file", () => {
    const e = (ENDPOINTS as Record<string, Endpoint>)["clubs.directory"];
    assert.equal(e.method, "GET");
    assert.equal(e.auth, "session");
    assert.equal(e.scope, "account");
    assert.equal(e.path, "/clubs/directory");
    assert.ok(e.rateLimit.limit > 0 && e.rateLimit.windowMs > 0);
    assert.ok(fs.existsSync(ROUTE));
    assert.equal(e.query!.safeParse({ limit: String(DIRECTORY_MAX_LIMIT) }).success, true);
    for (const bad of [{ limit: "31" }, { limit: "0" }, { limit: "x" }, { q: "a".repeat(81) }, { cursor: "a".repeat(201) }]) assert.equal(e.query!.safeParse(bad).success, false, JSON.stringify(bad));
  });

  test("the answer's shape has no place for a person", () => {
    const names = JSON.stringify(Object.keys((directoryResponse.shape.clubs.element as unknown as { shape: object }).shape));
    // apiBase (Phase 3 step 11): where the club's API is, an address of ours, never a person's.
    assert.equal(names, '["slug","name","logoUrl","sports","city","memberCount","latitude","longitude","theme","country","apiBase"]');
  });
});

describe("GET /clubs/directory over HTTP", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const MIA = 3;
  const token = `club-directory-${process.pid}`;
  type Handler = (request: Request) => Promise<Response>;
  let GET: Handler;
  const call = async (query = "", headers: Record<string, string> = { authorization: `Bearer ${token}` }) => {
    const r = await GET(new Request(`http://localhost/api/v1/app/clubs/directory${query ? `?${query}` : ""}`, { headers }));
    return { status: r.status, json: (await r.json()) as { clubs: { slug: string; name: string; logoUrl: string | null; sports: string[]; city: string | null; memberCount: number | null; theme: Record<string, unknown> }[]; nextCursor: string | null } & { error?: string } };
  };
  const slugs = (r: { json: { clubs: { slug: string }[] } }) => r.json.clubs.map((c) => c.slug);

  /** A club with `theme`, `members` active members drawn from the seed's players. */
  async function club(slug: string, name: string, theme: unknown, members = 0, status = "active") {
    const id = (await admin.query(`INSERT INTO tenants (slug, name, status, country, region, timezone, currency, sports, theme) VALUES ($1, $2, $3, 'NZ', 'nz', 'Pacific/Auckland', 'NZD', ARRAY['badminton'], $4::jsonb) RETURNING id`, [slug, name, status, JSON.stringify(theme)])).rows[0].id as number;
    for (let u = 1; u <= members; u++) await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active')`, [id, u]);
    return id;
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
    await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [MIA, sha(token)]);
    // Listed: three clubs (one with accents, one tiny, one big), and a second page's worth.
    await club("dien-bien", "Điện Biên Badminton", { directory: { listed: true, city: "Hà Nội", logoUrl: "https://cdn.example.test/db.png", latitude: 21.03, longitude: 105.85 } }, 12);
    await club("tiny-club", "Tiny Club", { directory: { listed: true, city: "Napier" } }, 3);
    await club("aroha-hub", "Aroha Hub", { logoUrl: "/uploads/own.png", directory: { listed: true } }, 0);
    // Not listed: no flag, flag false, flag a string, closed club.
    await club("secret-club", "Secret Club", {}, 6);
    await club("off-club", "Off Club", { directory: { listed: false, city: "Napier" } }, 6);
    await club("string-club", "String Club", { directory: { listed: "true" } }, 6);
    await club("closed-club", "Closed Club", { directory: { listed: true } }, 0, "closed");
    for (let i = 0; i < 4; i++) await club(`page-${i}`, `Page ${String(i).padStart(2, "0")}`, { directory: { listed: true, city: "Napier" } }, 0);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV", "RATE_LIMIT_STORE"]) delete process.env[k];
    database = await import("../lib/database.ts");
    GET = ((await import(ROUTE)) as { GET: Handler }).GET;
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

  test("a signed-out caller gets 401, and a made-up token too", async () => {
    assert.deepEqual([(await call("", {})).status, (await call("", { authorization: "Bearer nope" })).status], [401, 401]);
  });

  test("only listed, active clubs are in it, sorted by name (accents folded), with no private fields", async () => {
    const r = await call();
    assert.equal(r.status, 200);
    assert.deepEqual(slugs(r), ["aroha-hub", "dien-bien", "page-0", "page-1", "page-2", "page-3", "tiny-club"]);
    assert.equal(r.json.nextCursor, null);
    for (const c of r.json.clubs) assert.deepEqual(Object.keys(c).sort(), ["apiBase", "city", "country", "latitude", "logoUrl", "longitude", "memberCount", "name", "slug", "sports", "theme"]);
    // One club per deployment (MULTI_CLUB off): no other club is said to be served here; the app asks its own host.
    for (const c of r.json.clubs) assert.equal(c.apiBase, null, c.slug);
    assert.doesNotThrow(() => directoryResponse.parse(r.json));
    const by = Object.fromEntries(r.json.clubs.map((c) => [c.slug, c]));
    // Each club's look comes with it, and only presentation: nothing else of its record.
    for (const c of r.json.clubs) assert.deepEqual(Object.keys(c.theme).sort(), ["artSet", "dark", "fonts", "light", "logoUrl", "scheme"]);
    const dienBien: Record<string, unknown> = { ...by["dien-bien"] };
    delete dienBien.theme;
    delete dienBien.apiBase;
    assert.deepEqual(dienBien, { slug: "dien-bien", name: "Điện Biên Badminton", logoUrl: "https://cdn.example.test/db.png", sports: ["badminton"], city: "Hà Nội", country: "NZ", memberCount: 10, latitude: 21.03, longitude: 105.85 });
    assert.equal(by["tiny-club"].memberCount, null, "3 members: hidden");
    assert.equal(by["aroha-hub"].memberCount, null, "no members: hidden");
    assert.equal(by["aroha-hub"].logoUrl, null, "a path is not a public logo");
    assert.equal(by["aroha-hub"].city, null);
  });

  test("q matches name or city, any case, with or without accents, and treats % and _ as letters", async () => {
    assert.deepEqual(slugs(await call("q=DIEN%20BIEN")), ["dien-bien"]);
    assert.deepEqual(slugs(await call("q=" + encodeURIComponent("điện"))), ["dien-bien"]);
    assert.deepEqual(slugs(await call("q=ha%20noi")), ["dien-bien"], "the city, folded");
    assert.deepEqual(slugs(await call("q=napier")), ["page-0", "page-1", "page-2", "page-3", "tiny-club"]);
    assert.deepEqual(slugs(await call("q=hub")), ["aroha-hub"], "contains, not only a prefix");
    assert.equal((await call("q=NZ")).json.clubs.length, 7, "a country code typed whole matches (these clubs are all NZ)");
    assert.deepEqual(slugs(await call("q=au")), [], "only the whole code, not a part");
    assert.deepEqual(slugs(await call("q=%25")), []);
    assert.deepEqual(slugs(await call("q=_")), []);
    assert.deepEqual(slugs(await call("q=secret")), [], "an unlisted club can't be found by name");
    assert.equal((await call("q=")).json.clubs.length, 7, "an empty q is no filter");
  });

  test("pages by a keyset cursor: no club twice or missed, limit capped, a bad cursor or limit is a 400", async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const r: Awaited<ReturnType<typeof call>> = await call(`limit=3${cursor ? `&cursor=${cursor}` : ""}`);
      assert.equal(r.status, 200);
      assert.ok(r.json.clubs.length <= 3);
      seen.push(...slugs(r));
      cursor = r.json.nextCursor;
      pages++;
    } while (cursor && pages < 10);
    assert.deepEqual(seen, ["aroha-hub", "dien-bien", "page-0", "page-1", "page-2", "page-3", "tiny-club"]);
    assert.equal(pages, 3);
    // A club listed between pages doesn't shift the next page (a keyset, not an offset).
    const first = await call("limit=2");
    await club("aaa-new", "Aaa New", { directory: { listed: true } });
    assert.deepEqual(slugs(await call(`limit=2&cursor=${first.json.nextCursor}`)), ["page-0", "page-1"]);
    assert.equal((await call("limit=31")).status, 400);
    assert.equal((await call("limit=0")).status, 400);
    assert.equal((await call("cursor=garbage")).status, 400);
    assert.equal((await call("limit=30")).status, 200);
  });

  test("a listed club with no members' rows to count shows null, never 0; a count appears only in steps of 5", async () => {
    const counts = (await call("limit=30")).json.clubs.map((c) => c.memberCount);
    for (const n of counts) assert.ok(n === null || (n >= 5 && n % 5 === 0), String(n));
  });
});
