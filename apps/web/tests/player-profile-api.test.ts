// A player's playing profile over HTTP (build sheet item 1.1; migration 0045): GET and PUT /account/playing through
// the real route file and wrapper, on a real Postgres. Made-up people only (the golden seed): 1 Olivia, 2 Adam,
// 3 Mia. Private to the person, every answer optional, strict on input, and in "Download my data".
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import * as S from "@luvallplay/api/schemas";
import { PROFILE_DISCIPLINES, PROFILE_LEVELS, PROFILE_SIDES, PROFILE_SPORTS, PROFILE_STYLES } from "@luvallplay/core/player-profile";
import { migrate } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `player_profile_api_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const ROUTE = new URL("../app/api/v1/app/account/playing/route.ts", import.meta.url).pathname;

test("the two endpoints are signed-in account endpoints on one route file", () => {
  const e = ENDPOINTS as Record<string, Endpoint>;
  assert.deepEqual([e["account.playing"].method, e["account.savePlaying"].method], ["GET", "PUT"]);
  for (const id of ["account.playing", "account.savePlaying"]) {
    assert.equal(e[id].auth, "session", id);
    assert.equal(e[id].scope, "account", id);
    assert.equal(e[id].path, "/account/playing", id);
  }
  assert.ok(existsSync(ROUTE));
});

test("the API's word lists are core's (so the app, the server and the database agree)", () => {
  assert.deepEqual(S.profileLevel.options, [...PROFILE_LEVELS]);
  assert.deepEqual(S.profileSide.options, [...PROFILE_SIDES]);
  assert.deepEqual(S.profileStyle.options, [...PROFILE_STYLES]);
  assert.deepEqual(S.profileDiscipline.options, [...PROFILE_DISCIPLINES]);
  assert.deepEqual(S.profileSport.options, [...PROFILE_SPORTS]);
});

test("the request schema refuses unknown words, unknown fields and a missing sport", () => {
  const ok = S.playingProfileRequest.safeParse({ sport: "badminton", level: "beginner" });
  assert.ok(ok.success);
  for (const bad of [
    {},
    { sport: "chess" },
    { sport: "badminton", level: "pro" },
    { sport: "badminton", side: "LEFT" },
    { sport: "badminton", style: "net" },
    { sport: "badminton", discipline: "triples" },
    { sport: "badminton", level: 1 },
    { sport: "badminton", level: "beginner", rating: 2500 },
    { sport: "badminton", player_id: 2 },
    "badminton",
    null,
    [],
  ]) assert.equal(S.playingProfileRequest.safeParse(bad).success, false, JSON.stringify(bad));
});

type Json = Record<string, unknown> & { error?: string; field?: string; profiles?: Record<string, unknown>[] };

describe("the playing profile over HTTP", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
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
  const MIA = 3;
  const tokens = new Map<number, string>();

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function call(method: "GET" | "PUT", playerId: number, body?: unknown) {
    await admin.query(`DELETE FROM rate_limits`);
    const mod = (await import(ROUTE)) as Record<string, Handler>;
    const r = await mod[method](
      new Request("http://localhost/api/v1/app/account/playing", {
        method,
        headers: { authorization: `Bearer ${tokens.get(playerId)}`, "content-type": "application/json" },
        ...(method === "PUT" ? { body: typeof body === "string" ? body : JSON.stringify(body ?? {}) } : {}),
      }),
      { params: Promise.resolve({}) },
    );
    return { status: r.status, json: (await r.json()) as Json };
  }
  async function signIn(id: number) {
    const token = `player-profile-${process.pid}-${id}`;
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
    for (const id of [OLIVIA, MIA]) await signIn(id);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.RATE_LIMIT_STORE = "database";
    process.env.TENANT_SLUG = "three-wolves";
    process.env.MODULES_CACHE_MS = "0";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV"]) delete process.env[k];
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

  test("a new person has no profile, and asking needs a sign-in", async () => {
    assert.deepEqual((await call("GET", MIA)).json, { profiles: [] });
    const mod = (await import(ROUTE)) as Record<string, Handler>;
    const r = await mod.GET(new Request("http://localhost/api/v1/app/account/playing"), { params: Promise.resolve({}) });
    assert.equal(r.status, 401);
  });

  test("saving all four answers, then reading them back; saving again replaces them", async () => {
    const full = { sport: "badminton", level: "advanced", side: "left", style: "attacking", discipline: "mixed" };
    const saved1 = await call("PUT", MIA, full);
    assert.equal(saved1.status, 200, JSON.stringify(saved1.json));
    assert.deepEqual(saved1.json.profiles, [{ ...full, sideChoice: full.side }]);
    assert.deepEqual((await call("GET", MIA)).json.profiles, [{ ...full, sideChoice: full.side }]);
    // Edit: one answer changes, one is cleared by leaving it out.
    const edited = await call("PUT", MIA, { sport: "badminton", level: "competitive", side: "either", style: null });
    assert.deepEqual(edited.json.profiles, [{ sport: "badminton", level: "competitive", side: "either", sideChoice: "either", style: null, discipline: null }]);
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM player_sport_profiles WHERE player_id = $1`, [MIA])).rows[0].n, 1);
  });

  test("skipping: one answer alone is saved; no answer at all leaves no row", async () => {
    const one = await call("PUT", MIA, { sport: "pickleball", level: "beginner" });
    assert.equal(one.status, 200);
    assert.deepEqual(one.json.profiles?.find((p) => p.sport === "pickleball"), { sport: "pickleball", level: "beginner", side: null, sideChoice: null, style: null, discipline: null });
    const none = await call("PUT", MIA, { sport: "pickleball" });
    assert.equal(none.status, 200);
    assert.equal(none.json.profiles?.some((p) => p.sport === "pickleball"), false);
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM player_sport_profiles WHERE player_id = $1 AND sport = 'pickleball'`, [MIA])).rows[0].n, 0);
  });

  test("bad input is a 400 with a code, and nothing is written", async () => {
    const before = (await admin.query(`SELECT count(*)::int AS n FROM player_sport_profiles`)).rows[0].n;
    for (const body of [
      { sport: "badminton", level: "pro" },
      { sport: "chess", level: "beginner" },
      { level: "beginner" },
      { sport: "badminton", side: "middle" },
      { sport: "badminton", style: ["attacking"] },
      { sport: "badminton", discipline: "triples" },
      { sport: "badminton", level: "beginner", player_id: OLIVIA },
      "{",
      "[]",
      "null",
    ]) {
      const r = await call("PUT", MIA, body);
      assert.equal(r.status, 400, `${JSON.stringify(body)} → ${r.status} ${JSON.stringify(r.json)}`);
      assert.equal(typeof r.json.error, "string");
    }
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM player_sport_profiles`)).rows[0].n, before);
  });

  test("private: a person reads and writes only their own rows, whatever the body says", async () => {
    await call("PUT", OLIVIA, { sport: "badminton", level: "beginner", discipline: "singles" });
    const mia = (await call("GET", MIA)).json.profiles;
    assert.ok(mia?.every((p) => p.level !== "beginner" || p.sport !== "badminton"), "Olivia's answers are not in Mia's list");
    const olivia = (await call("GET", OLIVIA)).json.profiles;
    assert.deepEqual(olivia, [{ sport: "badminton", level: "beginner", side: null, sideChoice: null, style: null, discipline: "singles" }]);
    // The id in the body is refused (strict), so it can never name someone else's row.
    assert.equal((await call("PUT", MIA, { sport: "badminton", level: "advanced", player_id: OLIVIA })).status, 400);
    assert.equal((await call("GET", OLIVIA)).json.profiles?.[0]?.level, "beginner");
  });

  test("the database refuses a made-up word or sport, whatever wrote it", async () => {
    for (const [col, value] of [["level", "pro"], ["side", "middle"], ["style", "Attacking"], ["discipline", "triples"]]) {
      await assert.rejects(admin.query(`INSERT INTO player_sport_profiles (player_id, sport, ${col}) VALUES ($1, 'tennis', $2)`, [OLIVIA, value]), { code: "23514" }, col);
    }
    await assert.rejects(admin.query(`INSERT INTO player_sport_profiles (player_id, sport) VALUES ($1, 'Not A Sport')`, [OLIVIA]), { code: "23514" });
    await assert.rejects(admin.query(`INSERT INTO player_sport_profiles (player_id, sport) VALUES (999999, 'tennis')`), { code: "23503" });
  });

  test("it is in \"Download my data\" for that person only", async () => {
    await call("PUT", MIA, { sport: "badminton", level: "advanced", side: "right" });
    const { collectPlayerData } = await import("../lib/player-export.ts");
    const { getPlayerById } = await import("../lib/player-db.ts");
    const data = (await collectPlayerData((await getPlayerById(MIA))!)) as { playing: { sport: string; level: string | null; side: string | null }[] };
    assert.deepEqual(data.playing.map((p) => [p.sport, p.level, p.side]), [["badminton", "advanced", "right"]]);
  });

  test("deleting the account removes it", async () => {
    await call("PUT", OLIVIA, { sport: "tennis", level: "improver" });
    const { forgetAccountData } = await import("../lib/account-data.ts");
    const { runAsClub } = await import("../lib/tenant-context.ts");
    await forgetAccountData(database.sql as never, { id: OLIVIA, email: "olivia@golden.test" }, { asClub: runAsClub as never, deleteFiles: async () => {} });
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM player_sport_profiles WHERE player_id = $1`, [OLIVIA])).rows[0].n, 0);
  });
});
