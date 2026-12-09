// Wider skill-rating boards (build sheet N1, migration 0068): City, Country and World, opt-in, through the real route
// file and wrapper, the lib and the database function, on a real Postgres. Made-up people only.
//
// The proofs: nobody is on a wider board without opting in (and turning it off removes them at the very next read);
// turning it on needs the 18-or-over confirmation and nobody without one is ever listed (a junior has no account and
// no row); a viewer who hasn't opted in gets no wider board (403) and the function returns nothing for them; a deleted
// account, one suspended from Social, one who hides from boards, one blocked by or blocking the viewer, a club with
// ratings off, and a private club's members (no place) are never listed; a person is shown by a name and a handle
// only (never an account id, an email, a club); City and Country come from the club's directory data and country, a
// person in two clubs of one city counts once; places differ across clubs without leaking who plays where; "today" is
// the club's own day.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { describe, before, after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import { migrate } from "../scripts/db/migrate.mjs";
import { todayIn } from "../lib/ratings/global.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `rating_global_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;

test("todayIn is the club's own day, not UTC's", () => {
  const at = new Date("2026-12-06T12:30:00Z");
  assert.equal(at.toISOString().slice(0, 10), "2026-12-06");
  assert.equal(todayIn("Pacific/Auckland", at), "2026-12-07");
  assert.equal(todayIn("Pacific/Pago_Pago", new Date("2026-12-07T05:00:00Z")), "2026-12-06");
  assert.equal(todayIn("Not/AZone", at), "2026-12-06");
});

describe("wider rating boards on a real database", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let global: typeof import("../lib/ratings/global.ts");
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const tokens = new Map<number, string>();
  const SPORT = "badminton";
  // The clubs: 1 three-wolves (Auckland, NZ, listed; the deployment's), 2 Wellington (NZ, listed), 3 Sydney (AU, listed),
  // 4 a second Auckland club (listed), 5 an Auckland club that isn't listed, 6 a private Auckland club, 7 an Auckland
  // club with ratings off.
  const club: Record<string, number> = { wolves: 1 };
  const P = { V: 101, A: 102, B: 103, C: 104, N: 105, BLOCKED: 106, BLOCKER: 107, SUSP: 108, DEL: 109, HIDDEN: 110, NEW: 111, PRIV: 112, TWO: 113, UNLISTED: 114, OFF: 115, JUNIOR_GUARDIAN: 116, CLUBHID: 117, OLD: 118 };
  const handleOf = new Map<number, string>();

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function call(id: string, playerId: number, o: { body?: unknown; query?: Record<string, string> } = {}) {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    const mod = (await import(routeFile(e))) as Record<string, Handler>;
    const params: Record<string, string> = { club: "three-wolves" };
    const path = e.path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(params[k]));
    const qs = o.query ? `?${new URLSearchParams(o.query)}` : "";
    const r = await mod[e.method](
      new Request(`http://localhost/api/v1/app${path}${qs}`, {
        method: e.method,
        headers: { authorization: `Bearer ${tokens.get(playerId)}`, "content-type": "application/json" },
        ...(e.method === "GET" ? {} : { body: JSON.stringify(o.body ?? {}) }),
      }),
      { params: Promise.resolve(params) },
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: r.status, headers: r.headers, json: (await r.json()) as Record<string, any> };
  }
  const board = (who: number, scope: string, extra: Record<string, string> = {}) => call("ratings.board", who, { query: { discipline: "doubles", scope, ...extra } });
  const names = (r: { json: Record<string, any> }) => [...r.json.ranked, ...r.json.provisional].map((e: { name: string }) => e.name).sort(); // eslint-disable-line @typescript-eslint/no-explicit-any
  const rows = async (sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows;

  async function newClub(slug: string, o: { country: string; city?: string; listed?: boolean; privacy?: string; ratings?: boolean; tz?: string }) {
    const theme = o.city ? { directory: { listed: o.listed !== false, city: o.city } } : {};
    const id = (
      await admin.query(
        `INSERT INTO tenants (slug, name, country, region, timezone, currency, sports, theme, privacy) VALUES ($1, $2, $3, 'nz', $4, 'NZD', ARRAY['badminton'], $5::jsonb, $6) RETURNING id`,
        [slug, `Club ${slug}`, o.country, o.tz ?? "Pacific/Auckland", JSON.stringify(theme), o.privacy ?? "public"],
      )
    ).rows[0].id as number;
    await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES ($1, 'ratings', $2)`, [id, o.ratings !== false]);
    return id;
  }
  async function person(id: number, first: string, last: string, o: { clubs: number[]; rating?: number; games?: number; rd?: number; lastPlayedDaysAgo?: number; optedIn?: boolean; display?: string }) {
    await admin.query(`INSERT INTO players (id, email, first_name, last_name, display_name, lang) VALUES ($1, $2, $3, $4, $5, 'en')`, [id, `p${id}@example.test`, first, last, o.display ?? null]);
    for (const c of o.clubs) await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active') ON CONFLICT DO NOTHING`, [c, id]);
    const games = o.games ?? 20;
    await admin.query(
      `INSERT INTO ratings (player_id, sport, discipline, rating, rd, volatility, games, wins, losses, draws, last_played, seed_rating, seed_rd, seed_volatility, seed_source, algo_version)
       VALUES ($1, $2, 'doubles', $3, $4, 0.06, $5, $5, 0, 0, current_date - $6::int, 1500, 350, 0.06, 'default', 1)`,
      [id, SPORT, o.rating ?? 1500, o.rd ?? 60, games, o.lastPlayedDaysAgo ?? 3],
    );
    const token = `global-${process.pid}-${id}`;
    tokens.set(id, token);
    await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
    if (o.optedIn !== false) {
      const joined = await global.joinGlobalBoards(database.sql, id, true);
      assert.deepEqual(joined, { ok: true, changed: true });
      handleOf.set(id, (await rows(`SELECT handle FROM rating_global_profiles WHERE player_id = $1`, [id]))[0].handle);
    }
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
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.RATE_LIMIT_STORE = "database";
    process.env.TENANT_SLUG = "three-wolves";
    process.env.MODULES_CACHE_MS = "0";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV", "RATINGS_PILOT_TENANTS"]) delete process.env[k];
    process.env.RATINGS_AVAILABILITY = "available";
    await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'ratings', TRUE) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = TRUE`);
    await admin.query(`UPDATE tenants SET theme = $1::jsonb, country = 'NZ', timezone = 'Pacific/Auckland' WHERE id = 1`, [JSON.stringify({ directory: { listed: true, city: "Auckland" } })]);
    database = await import("../lib/database.ts");
    global = await import("../lib/ratings/global.ts");
    club.wellington = await newClub("wellington", { country: "NZ", city: "Wellington" });
    club.sydney = await newClub("sydney", { country: "AU", city: "Sydney" });
    club.akl2 = await newClub("auckland-two", { country: "NZ", city: "  auckland " });
    club.unlisted = await newClub("auckland-unlisted", { country: "NZ", city: "Auckland", listed: false });
    club.private = await newClub("auckland-private", { country: "NZ", city: "Auckland", privacy: "private" });
    club.off = await newClub("auckland-off", { country: "NZ", city: "Auckland", ratings: false });

    await person(P.V, "Vic", "Viewer", { clubs: [1], rating: 1500 });
    await person(P.A, "Ana", "Auckland", { clubs: [1], rating: 1600 });
    await person(P.B, "Ben", "Wellington", { clubs: [club.wellington], rating: 1580 });
    await person(P.C, "Cal", "Sydney", { clubs: [club.sydney], rating: 1560 });
    await person(P.N, "Nora", "NotOptedIn", { clubs: [1], rating: 1700, optedIn: false });
    await person(P.BLOCKED, "Bob", "BlockedByVic", { clubs: [1], rating: 1550 });
    await person(P.BLOCKER, "Bea", "BlocksVic", { clubs: [1], rating: 1540 });
    await person(P.SUSP, "Sue", "Suspended", { clubs: [1], rating: 1530 });
    await person(P.DEL, "Dan", "Deleted", { clubs: [1], rating: 1520 });
    await person(P.HIDDEN, "Hal", "HidesFromBoards", { clubs: [1], rating: 1510 });
    await person(P.NEW, "Nia", "NewPlayer", { clubs: [1], rating: 1490, games: 2, rd: 220 });
    await person(P.PRIV, "Pia", "PrivateClubOnly", { clubs: [club.private], rating: 1505 });
    await person(P.TWO, "Tom", "TwoClubs", { clubs: [1, club.akl2, club.wellington], rating: 1590 });
    await person(P.UNLISTED, "Una", "UnlistedClub", { clubs: [club.unlisted], rating: 1495 });
    await person(P.OFF, "Oli", "RatingsOffClub", { clubs: [club.off], rating: 1485 });
    await person(P.JUNIOR_GUARDIAN, "Gus", "Guardian", { clubs: [1], rating: 1475, optedIn: false });
    await person(P.CLUBHID, "Cat", "ClubHidden", { clubs: [1], rating: 1465 });
    await person(P.OLD, "Ola", "Old", { clubs: [1], rating: 1455, lastPlayedDaysAgo: 400 });

    await admin.query(`INSERT INTO player_blocks (tenant_id, blocker_id, blocked_id) VALUES (1, $1, $2), (1, $3, $1)`, [P.V, P.BLOCKED, P.BLOCKER]);
    await admin.query(`INSERT INTO player_suspensions (player_id, action, scope, reason_code) VALUES ($1, 'suspend', 'social', 'test')`, [P.SUSP]);
    await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [P.DEL]);
    await admin.query(`UPDATE players SET leaderboard_visible = FALSE WHERE id = $1`, [P.HIDDEN]);
    await admin.query(`UPDATE club_members SET leaderboard_visible = FALSE WHERE user_id = $1`, [P.CLUBHID]);
    // A junior has a profile in a club and no account: the guardian's account is an adult account with no opt-in.
    await admin.query(`INSERT INTO junior_profiles (tenant_id, guardian_user_id, name, birth_year) VALUES (1, $1, 'Junior Jess', 2014)`, [P.JUNIOR_GUARDIAN]);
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

  test("the board endpoint takes an optional scope and no new route; answers are never cached", async () => {
    const ids = Object.keys(ENDPOINTS).filter((id) => id.startsWith("ratings."));
    assert.deepEqual(ids.sort(), ["ratings.board", "ratings.history", "ratings.me", "ratings.player"]);
    const r = await board(P.V, "world");
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
  });

  test("opt-in: the database holds a handle, an adult confirmation and nothing else; the switch needs the confirmation", async () => {
    const r = (await rows(`SELECT * FROM rating_global_profiles WHERE player_id = $1`, [P.V]))[0];
    assert.deepEqual(Object.keys(r).sort(), ["adult_confirmed_at", "created_at", "handle", "player_id"]);
    assert.match(r.handle, /^[0-9A-Za-z]{12}$/);
    assert.ok(r.adult_confirmed_at);
    // no confirmation, no row (the lib, the endpoint and the table all say so)
    assert.deepEqual(await global.joinGlobalBoards(database.sql, P.N, undefined), { ok: false, code: "adult_required" });
    assert.deepEqual(await global.joinGlobalBoards(database.sql, P.N, "true"), { ok: false, code: "adult_required" });
    const refused = await call("account.privacy", P.N, { body: { globalBoards: true } });
    assert.equal(refused.status, 400);
    assert.equal(refused.json.error, "adult_required");
    await assert.rejects(admin.query(`INSERT INTO rating_global_profiles (player_id, handle) VALUES ($1, 'abcdefghijkl')`, [P.N]), /adult_confirmed_at/);
    await assert.rejects(admin.query(`INSERT INTO rating_global_profiles (player_id, handle, adult_confirmed_at) VALUES ($1, 'short', now())`, [P.N]), /handle_check/);
    assert.equal((await rows(`SELECT count(*)::int AS n FROM rating_global_profiles WHERE player_id = $1`, [P.N]))[0].n, 0);
    // turning on twice keeps the handle
    assert.deepEqual(await global.joinGlobalBoards(database.sql, P.V, true), { ok: true, changed: false });
    assert.equal((await rows(`SELECT handle FROM rating_global_profiles WHERE player_id = $1`, [P.V]))[0].handle, handleOf.get(P.V));
  });

  test("a viewer who has not opted in gets no wider board and the function returns nothing for them", async () => {
    const r = await board(P.N, "world");
    assert.equal(r.status, 403);
    assert.equal(r.json.error, "not_opted_in");
    assert.deepEqual(await global.wideRows(database.sql, P.N, SPORT, "doubles", null), []);
    assert.deepEqual(await global.wideRows(database.sql, 99999, SPORT, "doubles", null), []);
    // the club board answers as before, and says wider boards are off for them
    const club = await call("ratings.board", P.N, { query: { discipline: "doubles" } });
    assert.equal(club.status, 200);
    assert.deepEqual(club.json.global.optedIn, false);
    assert.deepEqual(club.json.global.scopes, []);
  });

  test("World lists only opted-in, live, visible, unblocked, unsuspended adults with a placed club: and the ones missing are named", async () => {
    const w = await board(P.V, "world");
    assert.equal(w.status, 200);
    assert.deepEqual(names(w), ["Ana A.", "Ben W.", "Cal S.", "Nia N.", "Tom T.", "Una U.", "Vic V."]);
    assert.deepEqual(w.json.ranked.map((e: { name: string }) => e.name), ["Ana A.", "Tom T.", "Ben W.", "Cal S.", "Vic V.", "Una U."]);
    // provisional listed apart, unranked, with the reliability word
    assert.deepEqual(w.json.provisional.map((e: { name: string; rank: number; reliability: string }) => [e.name, e.rank, e.reliability]), [["Nia N.", 0, "low"]]);
    // not here, each for its own reason
    // Every field but the random ones: a 12-letter handle or public id can spell "Sue" by chance (CI, 8 Dec 2026).
    const shown = JSON.stringify(w.json, (key, value) => (key === "handle" || key === "playerId" ? undefined : value));
    for (const gone of ["Nora", "Bob", "Bea", "Sue", "Dan", "Hal", "Pia", "Oli", "Gus", "Cat", "Ola", "Jess"]) {
      assert.ok(!shown.includes(gone), `${gone} must not be on the world board`);
    }
  });

  test("a person is shown by a name and a handle, never an account id, an email, a club or a number that counts", async () => {
    const w = await board(P.V, "world");
    // `global.place` is the viewer's own club's place (its public directory city), not a person's.
    const text = JSON.stringify({ ...w.json, global: undefined });
    for (const e of [...w.json.ranked, ...w.json.provisional]) {
      assert.equal(e.playerId, 0);
      assert.match(e.handle, /^[0-9A-Za-z]{12}$/);
      assert.deepEqual(Object.keys(e).sort(), ["games", "handle", "name", "playerId", "rank", "rating", "rd", "reliability", "you"]);
    }
    assert.ok(!/example\.test|@/.test(text), "no email");
    for (const id of Object.values(P)) assert.ok(!new RegExp(`"playerId":${id}\\b`).test(text), `account id ${id}`);
    for (const slug of ["wellington", "sydney", "auckland", "three-wolves"]) assert.ok(!text.toLowerCase().includes(`"${slug}`), `no club ${slug}`);
    // your own row is marked, and carries your own handle
    const mine = w.json.ranked.filter((e: { you: boolean }) => e.you);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].handle, handleOf.get(P.V));
    assert.equal(w.json.you.rating, 1500);
  });

  test("City and Country come from the club's directory city and country; a person in two clubs of the city counts once", async () => {
    const city = await board(P.V, "city");
    // Auckland: three-wolves and the second Auckland club (the city is matched by name, accents, case and spacing aside); the unlisted and the private club have no city
    assert.deepEqual(names(city), ["Ana A.", "Nia N.", "Tom T.", "Vic V."]);
    assert.equal(city.json.ranked.filter((e: { name: string }) => e.name === "Tom T.").length, 1);
    const country = await board(P.V, "country");
    assert.deepEqual(names(country), ["Ana A.", "Ben W.", "Nia N.", "Tom T.", "Una U.", "Vic V."]);
    assert.ok(!names(country).includes("Cal S."));
    // the viewer's own place and the scopes that have data
    assert.deepEqual(city.json.global.place, { city: "Auckland", country: "NZ" });
    assert.deepEqual(city.json.global.scopes, [{ scope: "city", count: 4 }, { scope: "country", count: 6 }, { scope: "world", count: 7 }]);
    const c = await call("ratings.board", P.V, { query: { discipline: "doubles" } });
    assert.equal(c.json.scope, "club");
    assert.deepEqual(c.json.global.scopes, city.json.global.scopes);
    // from the Wellington club's page the City board is Wellington's: Ben, and Tom (who plays there too)
    const here = await global.wideBoardFor(database.sql, club.wellington, P.V, SPORT, "doubles", "city");
    assert.deepEqual([...here!.ranked, ...here!.provisional].map((e) => e.name).sort(), ["Ben W.", "Tom T."]);
    // from Sydney: a City board of one person is not a board, and the scopes say so
    const syd = await global.globalState(database.sql, club.sydney, P.V, SPORT, "doubles");
    assert.deepEqual(syd.scopes.map((s) => s.scope), ["world"]);
    // a club whose city isn't listed has no City board at all
    const unl = await global.wideBoardFor(database.sql, club.unlisted, P.V, SPORT, "doubles", "city");
    assert.deepEqual([unl!.ranked.length, unl!.provisional.length], [0, 0]);
  });

  test("blocks hold both ways and for that viewer only; suspension, hiding and deletion hold for everyone", async () => {
    // Bob is blocked by Vic, Bea blocks Vic: neither is on Vic's boards, and Vic is on neither's
    const handleBob = (await rows(`SELECT handle FROM rating_global_profiles WHERE player_id = $1`, [P.BLOCKED]))[0].handle;
    try {
      const vic = await board(P.V, "world");
      assert.ok(!names(vic).includes("Bob B."), "Vic blocked Bob");
      assert.ok(!names(vic).includes("Bea B."), "Bea blocks Vic");
      const bob = await board(P.BLOCKED, "world");
      assert.ok(!names(bob).includes("Vic V."), "Bob can't see who blocked him");
      assert.ok(bob.json.ranked.some((e: { you: boolean }) => e.you), "and still sees himself");
      const ana = await board(P.A, "world");
      assert.ok(names(ana).includes("Bob B.") && names(ana).includes("Bea B."), "everyone else sees them");
      assert.ok(!JSON.stringify(vic.json).includes(handleBob));
    } finally {
      await admin.query(`DELETE FROM rating_global_profiles WHERE player_id IN ($1, $2)`, [P.BLOCKED, P.BLOCKER]);
    }
    // a suspension that was lifted lets the person back (Sue opted in, and is suspended from Social: she is on no board until it is lifted)
    assert.ok(!names(await board(P.V, "world")).includes("Sue S."));
    await admin.query(`INSERT INTO player_suspensions (player_id, action, scope, reason_code) VALUES ($1, 'unsuspend', 'all', 'appeal_upheld')`, [P.SUSP]);
    assert.ok(names(await board(P.V, "world")).includes("Sue S."));
    await admin.query(`DELETE FROM rating_global_profiles WHERE player_id = $1`, [P.SUSP]);
  });

  test("a rating that isn't tested for half a year is off the board, by the club's own day", async () => {
    const w = await board(P.V, "world");
    assert.ok(!names(w).includes("Ola O."));
    const place = await global.clubPlace(database.sql, 1);
    assert.equal(place!.today, todayIn("Pacific/Auckland"));
    assert.deepEqual(place!.place, { city: "Auckland", country: "NZ" });
  });

  test("a club that hides a person (club board off) or has ratings off places nobody", async () => {
    // All four opted in when they were made; each is placed (or not) by its club alone.
    try {
      const w = names(await board(P.V, "world"));
      assert.ok(!w.includes("Cat C.") && !w.includes("Oli R.") && !w.includes("Pia P."));
      // the unlisted club is placed on the Country and World boards, not on City
      assert.ok(w.includes("Una U."));
      assert.ok(!names(await board(P.V, "city")).includes("Una U."));
      assert.ok(names(await board(P.V, "country")).includes("Una U."));
    } finally {
      await admin.query(`DELETE FROM rating_global_profiles WHERE player_id IN ($1, $2, $3, $4)`, [P.CLUBHID, P.OFF, P.PRIV, P.UNLISTED]);
    }
  });

  test("juniors never appear: an account with no confirmation has no row, and a junior's profile is not an account", async () => {
    assert.deepEqual(await global.joinGlobalBoards(database.sql, P.JUNIOR_GUARDIAN, false), { ok: false, code: "adult_required" });
    const everything = JSON.stringify(await rows(`SELECT * FROM rating_global_rows($1, $2, 'doubles', NULL)`, [P.V, SPORT]));
    assert.ok(!everything.includes("Jess") && !everything.includes("Gus"));
    // the table can't hold a row without the confirmation, and the function reads only that table
    const def = (await rows(`SELECT pg_get_functiondef('rating_global_rows(integer,text,text,text)'::regprocedure) AS d`))[0].d as string;
    assert.match(def, /JOIN rating_global_profiles g/);
    assert.match(def, /SECURITY DEFINER/);
    assert.match(def, /search_path/);
  });

  test("opting out removes the person at the very next read, from every board, and clears their handle", async () => {
    const before = await board(P.A, "world");
    assert.ok(names(before).includes("Vic V."));
    const off = await call("account.privacy", P.V, { body: { globalBoards: false } });
    assert.equal(off.status, 200, JSON.stringify(off.json));
    for (const scope of ["city", "country", "world"]) {
      const a = await board(P.A, scope);
      assert.ok(!names(a).includes("Vic V."), `Vic is off the ${scope} board`);
      assert.ok(!JSON.stringify(a.json).includes(handleOf.get(P.V)!));
    }
    assert.equal((await board(P.V, "world")).status, 403, "and Vic sees no wider board any more");
    assert.equal((await rows(`SELECT count(*)::int AS n FROM rating_global_profiles WHERE player_id = $1`, [P.V]))[0].n, 0);
    // the club board of Vic's club still lists them (that is the club's own board, with its own switch)
    assert.ok((await call("ratings.board", P.A, { query: { discipline: "doubles" } })).json.ranked.some((e: { name: string }) => e.name === "Vic V."));
    // on again: a new handle (the old one can't be followed), turned on by the person's own request
    const on = await call("account.privacy", P.V, { body: { globalBoards: true, adultConfirmed: true } });
    assert.equal(on.status, 200, JSON.stringify(on.json));
    const again = (await rows(`SELECT handle FROM rating_global_profiles WHERE player_id = $1`, [P.V]))[0].handle;
    assert.notEqual(again, handleOf.get(P.V));
    assert.equal((await call("account.profile", P.V)).json.globalBoards, true);
  });

  test("the leaderboard switch and the wider boards switch are separate; the profile says where each stands", async () => {
    const off = await call("account.privacy", P.V, { body: { leaderboardVisible: false } });
    assert.equal(off.status, 200);
    const profile = (await call("account.profile", P.V)).json;
    assert.deepEqual([profile.leaderboardVisible, profile.globalBoards], [false, true]);
    // hiding from leaderboards hides from the wider boards too
    assert.ok(!names(await board(P.A, "world")).includes("Vic V."));
    await call("account.privacy", P.V, { body: { leaderboardVisible: true } });
    assert.ok(names(await board(P.A, "world")).includes("Vic V."));
    assert.equal((await call("account.privacy", P.V, { body: {} })).status, 400);
  });

  test("the count of wider boards is limited harder than the club's", async () => {
    let last = 200;
    for (let i = 0; i < 40 && last === 200; i++) last = (await board(P.A, "world")).status;
    assert.equal(last, 429);
    // the club board has its own, larger allowance and was never counted against the wide one
    assert.equal((await call("ratings.board", P.A, { query: { discipline: "doubles" } })).status, 200);
  });

  test("deleting an account takes the opt-in with it", async () => {
    const mod = await import("../lib/account-data.ts");
    assert.ok(mod, "the module loads");
    const src = fs.readFileSync(new URL("../lib/account-data.ts", import.meta.url), "utf8");
    assert.match(src, /"rating_global_profiles"/);
    const merge = fs.readFileSync(new URL("../lib/player-merge.ts", import.meta.url), "utf8");
    assert.match(merge, /rating_global_profiles/);
  });
});
