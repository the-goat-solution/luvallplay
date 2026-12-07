// The public NZ badminton club list (GET /api/public/nz-clubs, no sign-in; lib/public-nz-clubs.ts), read by the website's
// directory page. The privacy rules are the point: only listed, active, public-or-request, NZ, badminton clubs, and
// only name, city, https logo, slug, sport and country; never a count, a person, an id, a position or the club's theme.
//
// Pure parts and the route's headers run anywhere; the part that reads clubs from a real Postgres needs
// DATA_GUARD_TEST_URL (CI sets DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently). Made-up clubs only.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import pg from "pg";
import { ENDPOINTS } from "@luvallplay/api/contract";
import { migrate } from "../scripts/db/migrate.mjs";
import { PUBLIC_NZ_CLUB_KEYS, PUBLIC_NZ_MAX_CLUBS, publicNzClubs, toPublicNzClub } from "../lib/public-nz-clubs.ts";
import type { DirectoryClub, DirectoryPage } from "../lib/app-club-directory.ts";
import { routeOwner } from "@luvallplay/modules";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `public_nz_clubs_${process.pid}`;
const ROUTE = new URL("../app/api/public/nz-clubs/route.ts", import.meta.url).pathname;

const theme = {} as DirectoryClub["theme"];
const dir = (over: Partial<DirectoryClub> & { slug: string }): DirectoryClub => ({ name: over.slug, logoUrl: null, sports: ["badminton"], city: "Napier", memberCount: 40, latitude: -39.5, longitude: 176.9, country: "NZ", theme, ...over });

describe("what a club in the answer holds", () => {
  test("only the allow-listed fields: no count, position, theme or id", () => {
    const c = toPublicNzClub(dir({ slug: "aroha", name: " Aroha Badminton ", logoUrl: "https://cdn.example.test/a.png" }))!;
    assert.deepEqual(Object.keys(c).sort(), [...PUBLIC_NZ_CLUB_KEYS]);
    assert.deepEqual(c, { name: "Aroha Badminton", city: "Napier", logoUrl: "https://cdn.example.test/a.png", slug: "aroha", sport: "badminton", country: "NZ" });
    const text = JSON.stringify(c);
    for (const leaked of ["memberCount", "latitude", "longitude", "theme", "-39.5", "40"]) assert.ok(!text.includes(leaked), leaked);
  });

  test("not NZ, not badminton, an odd slug or a logo that is not https: left out or blanked", () => {
    assert.equal(toPublicNzClub(dir({ slug: "x", country: "AU" })), null);
    assert.equal(toPublicNzClub(dir({ slug: "x", country: null })), null);
    assert.equal(toPublicNzClub(dir({ slug: "x", sports: ["squash"] })), null);
    assert.equal(toPublicNzClub(dir({ slug: "x", sports: [] })), null);
    assert.equal(toPublicNzClub(dir({ slug: "Bad Slug/../" })), null);
    assert.equal(toPublicNzClub(dir({ slug: "x", name: "  " })), null);
    assert.equal(toPublicNzClub(dir({ slug: "x", logoUrl: "http://cdn.example.test/a.png" }))!.logoUrl, null);
    assert.equal(toPublicNzClub(dir({ slug: "x", logoUrl: "/uploads/a.png" }))!.logoUrl, null);
    assert.equal(toPublicNzClub(dir({ slug: "x", sports: ["Badminton", "squash"] }))!.slug, "x");
  });
});

describe("reading the directory", () => {
  test("pages through the directory, keeps NZ badminton only, drops repeats, and stops at the bound", async () => {
    const pages: DirectoryPage[] = [
      { clubs: [dir({ slug: "a" }), dir({ slug: "au", country: "AU" }), dir({ slug: "sq", sports: ["squash"] })], nextCursor: "p2" },
      { clubs: [dir({ slug: "a" }), dir({ slug: "b" })], nextCursor: null },
    ];
    const asked: unknown[] = [];
    const r = await publicNzClubs(async (i) => (asked.push(i), pages[asked.length - 1] ?? null));
    assert.deepEqual(r.clubs.map((c) => c.slug), ["a", "b"]);
    assert.deepEqual(asked, [{ q: "nz", limit: 30 }, { q: "nz", limit: 30, cursor: "p2" }]);

    let calls = 0;
    const endless = await publicNzClubs(async () => (calls++, { clubs: Array.from({ length: 30 }, (_, i) => dir({ slug: `c${calls}-${i}` })), nextCursor: "more" }));
    assert.equal(calls, 4, "never more than four pages");
    assert.equal(endless.clubs.length, 100);
    assert.ok(endless.clubs.length <= PUBLIC_NZ_MAX_CLUBS);
    assert.deepEqual(await publicNzClubs(async () => null), { clubs: [] });
  });
});

describe("the route", () => {
  test("it is GET and OPTIONS only, outside the app API's contract, and owned by core so no module can switch it off", async () => {
    const mod = (await import(ROUTE)) as Record<string, unknown>;
    assert.deepEqual(Object.keys(mod).filter((k) => /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(k)).sort(), ["GET", "OPTIONS"]);
    assert.ok(!Object.values(ENDPOINTS).some((e) => String(e.path).includes("nz-clubs")), "not part of packages/api's contract");
    assert.equal(routeOwner("/api/public/nz-clubs"), "core");
  });

  test("OPTIONS answers the browser's check, GET without a database is a 503 that is never cached", async () => {
    const { GET, OPTIONS } = (await import(ROUTE)) as { GET: (r: Request) => Promise<Response>; OPTIONS: () => Promise<Response> };
    const pre = await OPTIONS();
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get("access-control-allow-origin"), "*");
    assert.equal(pre.headers.get("access-control-allow-methods"), "GET, OPTIONS");
    const saved = process.env.POSTGRES_URL;
    delete process.env.POSTGRES_URL;
    try {
      const r = await GET(new Request("http://localhost/api/public/nz-clubs?x=<script>", { headers: { "x-forwarded-for": "198.51.100.1" } }));
      assert.equal(r.status, 503);
      assert.equal(r.headers.get("cache-control"), "no-store");
      const body = await r.text();
      assert.equal(body, '{"error":"unavailable"}', "nothing of the query comes back");
    } finally {
      if (saved !== undefined) process.env.POSTGRES_URL = saved;
    }
  });

  test("a caller over the limit gets 429 (60 a minute for one address)", async () => {
    const { GET } = (await import(ROUTE)) as { GET: (r: Request) => Promise<Response> };
    const saved = process.env.POSTGRES_URL;
    delete process.env.POSTGRES_URL;
    try {
      const ask = () => GET(new Request("http://localhost/api/public/nz-clubs", { headers: { "x-forwarded-for": "198.51.100.77" } }));
      for (let i = 0; i < 60; i++) assert.equal((await ask()).status, 503);
      const r = await ask();
      assert.equal(r.status, 429);
      assert.equal(r.headers.get("cache-control"), "no-store");
      assert.equal(r.headers.get("retry-after"), "60");
    } finally {
      if (saved !== undefined) process.env.POSTGRES_URL = saved;
    }
  });
});

describe("GET /api/public/nz-clubs over a real database", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let GET: (request: Request) => Promise<Response>;
  let n = 0;

  async function club(slug: string, name: string, over: { country?: string; sports?: string[]; status?: string; privacy?: string; theme?: unknown } = {}) {
    const t = over.theme ?? { directory: { listed: true, city: "Napier", logoUrl: "https://cdn.example.test/l.png", latitude: -39.5, longitude: 176.9 } };
    const id = (await admin.query(`INSERT INTO tenants (slug, name, status, country, region, timezone, currency, sports, theme, privacy) VALUES ($1, $2, $3, $4, 'nz', 'Pacific/Auckland', 'NZD', $5::text[], $6::jsonb, $7) RETURNING id`, [slug, name, over.status ?? "active", over.country ?? "NZ", over.sports ?? ["badminton"], JSON.stringify(t), over.privacy ?? "public"])).rows[0].id as number;
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) SELECT $1, id, 'member', 'active' FROM users LIMIT 9`, [id]).catch(() => undefined);
    return id;
  }
  const call = async () => {
    const r = await GET(new Request("http://localhost/api/public/nz-clubs", { headers: { "x-forwarded-for": `203.0.113.${++n}` } }));
    return { status: r.status, headers: r.headers, text: await r.text() };
  };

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
    await admin.query(fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8"));
    await club("kiwi-shuttles", "Kiwi Shuttles");
    await club("request-club", "Request Club", { privacy: "request" });
    await club("auckland-smash", "Auckland Smash", { theme: { logoUrl: "/uploads/own.png", directory: { listed: true } } });
    // Left out, each for one reason.
    await club("private-club", "Private Club", { privacy: "private" });
    await club("unlisted-club", "Unlisted Club", { theme: {} });
    await club("listed-false", "Listed False", { theme: { directory: { listed: false, city: "Napier" } } });
    await club("closed-club", "Closed Club", { status: "closed" });
    await club("sydney-shuttles", "Sydney Shuttles", { country: "AU" });
    await club("kiwi-squash", "Kiwi Squash", { sports: ["squash"] });
    await club("nz-named-au", "NZ Named But Australian", { country: "AU" });
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV", "RATE_LIMIT_STORE"]) delete process.env[k];
    database = await import("../lib/database.ts");
    GET = ((await import(ROUTE)) as { GET: typeof GET }).GET;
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

  test("only listed, active, non-private NZ badminton clubs, by name, without signing in", async () => {
    const r = await call();
    assert.equal(r.status, 200);
    const json = JSON.parse(r.text) as { clubs: Record<string, unknown>[] };
    assert.deepEqual(Object.keys(json), ["clubs"]);
    assert.deepEqual(json.clubs.map((c) => c.slug), ["auckland-smash", "kiwi-shuttles", "request-club"]);
    for (const c of json.clubs) assert.deepEqual(Object.keys(c).sort(), [...PUBLIC_NZ_CLUB_KEYS]);
    assert.deepEqual(json.clubs[1], { name: "Kiwi Shuttles", city: "Napier", logoUrl: "https://cdn.example.test/l.png", slug: "kiwi-shuttles", sport: "badminton", country: "NZ" });
    assert.deepEqual([json.clubs[0].city, json.clubs[0].logoUrl], [null, null], "a club with no city or https logo has none, and a path is not a public logo");
  });

  test("nothing private is in the text: no count, position, id, theme, or an excluded club", async () => {
    const { text } = await call();
    for (const leaked of ["memberCount", "latitude", "longitude", "theme", "-39.5", "176.9", "\"id\"", "tenant", "Private Club", "Unlisted Club", "Listed False", "Closed Club", "Sydney", "Squash", "/uploads/"]) assert.ok(!text.includes(leaked), leaked);
    assert.ok(text.length < 20_000, "bounded");
  });

  test("caching: public for the edge, an error never", async () => {
    const r = await call();
    assert.match(r.headers.get("cache-control") ?? "", /^public, .*s-maxage=600/);
    assert.equal(r.headers.get("access-control-allow-origin"), "*");
    assert.equal(r.headers.get("set-cookie"), null);
    assert.match(r.headers.get("content-type") ?? "", /application\/json/);
  });
});
