// Rotating-partner nights (build sheet item 2.3, module `round-robin`): the
// store (lib/rotation/store.ts), the notices (lib/rotation/notify.ts) and the
// `rotation.*` endpoints of the players' app API through their real route files
// and the real wrapper (lib/app-api.ts), on a real Postgres. Made-up people only
// (the golden seed): 1 Olivia (owner), 2 Adam (admin), 3 Mia, 4 Pete, 5, 6,
// 7 Tama (hidden from the leaderboard), 9, 10 (members), and 99 who is in no club.
//
// The proofs: an 8-player, 2-court night is planned with 7 rounds and no partner
// repeated, all stored; a draft is invisible to players; rounds start one at a
// time and only when the last is done; a score must add up; the table is computed
// from the stored scores and follows a correction; "my next match" is the person's
// own; names follow the polls rule; a round start and the finish tell the right
// people once; and nothing a night does touches a rating.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets DATA_GUARD_REQUIRE_DB=1,
// so it can't be skipped silently.
import { describe, before, after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import pg from "pg";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import { migrate } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `rotation_api_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;
const mine = () => Object.entries(ENDPOINTS as Record<string, Endpoint>).filter(([id]) => id.startsWith("rotation."));

test("the rotation endpoints are signed-in, read-only club endpoints of the round-robin module, each with a route file", () => {
  const all = mine();
  assert.deepEqual(all.map(([id]) => id).sort(), ["rotation.get", "rotation.list"]);
  for (const [id, e] of all) {
    assert.equal(e.auth, "session", id);
    assert.equal(e.scope, "club", id);
    assert.equal(e.module, "round-robin", id);
    assert.equal(e.method, "GET", `${id}: an admin runs a night, a player only reads it`);
    assert.ok(existsSync(routeFile(e)), `${id}: no route file at ${routeFile(e)}`);
  }
});

test("a night never touches a rating: no rating code reads or writes the rotation tables", () => {
  const roots = [new URL("../lib/ratings", import.meta.url).pathname, new URL("../../../packages/core/src", import.meta.url).pathname];
  const offenders: string[] = [];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const f of readdirSync(dir)) {
      const full = path.join(dir, f);
      if (statSync(full).isDirectory()) {
        if (f === "rotation") continue; // the rotation rules themselves
        walk(full);
      } else if (/rating/i.test(full) && /\.(ts|mjs)$/.test(f) && /rotation_/.test(readFileSync(full, "utf8"))) offenders.push(full);
    }
  };
  roots.forEach(walk);
  assert.deepEqual(offenders, []);
  // And the other way round: the store names no rating table.
  const store = readFileSync(new URL("../lib/rotation/store.ts", import.meta.url), "utf8") + readFileSync(new URL("../lib/rotation/notify.ts", import.meta.url), "utf8");
  assert.ok(!/rating_matches|rating_history|match_results|\bratings\b/.test(store.replace(/^\/\/.*$/gm, "")), "the rotation store reads and writes no rating or result table");
});

describe("rotating-partner nights on Postgres", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let store: typeof import("../lib/rotation/store.ts");
  let notify: typeof import("../lib/rotation/notify.ts");
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const [OLIVIA, ADAM, MIA, PETE, P5, P6, TAMA, P9, P10, STRANGER] = [1, 2, 3, 4, 5, 6, 7, 9, 10, 99];
  const EIGHT = [ADAM, MIA, PETE, P5, P6, TAMA, P9, P10];
  const tokens = new Map<number, string>();
  const said = (r: { status: number; json: unknown }) => `${r.status} ${JSON.stringify(r.json)}`;
  const TODAY = new Date().toISOString().slice(0, 10);
  const RATING_TABLES = ["match_results", "match_result_players", "rating_matches", "rating_history", "ratings"];
  const ratingCounts: Record<string, number> = {};

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function call(id: string, playerId: number, o: { id?: number } = {}) {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    const mod = (await import(routeFile(e))) as Record<string, Handler>;
    const params: Record<string, string> = { club: "three-wolves", ...(e.path.includes("{id}") ? { id: String(o.id) } : {}) };
    const p = e.path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(params[k]));
    const r = await mod[e.method](new Request(`http://localhost/api/v1/app${p}`, { method: e.method, headers: { authorization: `Bearer ${tokens.get(playerId)}` } }), { params: Promise.resolve(params) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: r.status, json: (await r.json()) as Record<string, any> };
  }
  const resetLimits = () => admin.query(`DELETE FROM rate_limits`);
  const sql = () => database.sql as unknown as import("../lib/rotation/store.ts").Pool & import("../lib/rotation/store.ts").Db;
  const plan = (over: Record<string, unknown> = {}) => store.saveDraft(sql(), 1, OLIVIA, { title: "Friday social", playedOn: TODAY, courts: 2, pointsPerMatch: 24, players: EIGHT, ...over });
  /** Scores every match of a round, side a winning 15 to 9 (or `a`/`b`). */
  async function scoreRound(id: number, round: number, a = 15, b = 9) {
    const matches = (await admin.query(`SELECT m.court_no FROM rotation_matches m JOIN rotation_rounds r ON r.id = m.round_id WHERE r.event_id = $1 AND r.round_no = $2 ORDER BY m.court_no`, [id, round])).rows;
    let last: Awaited<ReturnType<typeof store.scoreMatch>> | null = null;
    for (const m of matches) last = await store.scoreMatch(sql(), 1, id, { round, court: Number(m.court_no), scoreA: a, scoreB: b, scoredBy: OLIVIA });
    return last!;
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
    await admin.query(`INSERT INTO players (id, email, first_name, last_name, lang) VALUES ($1, 'stranger@example.com', 'Sam', 'Stranger', 'en')`, [STRANGER]);
    for (const id of [OLIVIA, ADAM, MIA, PETE, P5, P6, TAMA, P9, P10, STRANGER]) {
      const token = `rotation-${process.pid}-${id}`;
      tokens.set(id, token);
      await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
    }
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.RATE_LIMIT_STORE = "database";
    process.env.TENANT_SLUG = "three-wolves";
    process.env.MODULES_CACHE_MS = "0";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV"]) delete process.env[k];
    for (const table of RATING_TABLES) ratingCounts[table] = (await admin.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
    await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'round-robin', TRUE) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = TRUE`);
    database = await import("../lib/database.ts");
    store = await import("../lib/rotation/store.ts");
    notify = await import("../lib/rotation/notify.ts");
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

  test("module off: every endpoint is 404 module_off", async () => {
    await admin.query(`UPDATE tenant_modules SET enabled = FALSE WHERE tenant_id = 1 AND module_id = 'round-robin'`);
    try {
      for (const [id] of mine()) assert.equal(said(await call(id, OLIVIA, { id: 1 })), '404 {"error":"module_off"}', id);
    } finally {
      await admin.query(`UPDATE tenant_modules SET enabled = TRUE WHERE tenant_id = 1 AND module_id = 'round-robin'`);
    }
  });

  test("only active members read a night: a person in no club is refused", async () => {
    assert.equal(said(await call("rotation.list", STRANGER)), '403 {"error":"not_member"}');
    assert.equal(said(await call("rotation.get", STRANGER, { id: 1 })), '403 {"error":"not_member"}');
  });

  let night = 0;
  test("an 8-player, 2-court night is planned as 7 rounds with no partner repeated, all stored", async () => {
    const made = await plan();
    assert.ok(made.ok, JSON.stringify(made));
    night = made.value.id;
    assert.equal(made.value.stats.partnerRepeats, 0, "no partner repeated");
    assert.equal(made.value.stats.rounds, 7);
    const c = (await admin.query(
      `SELECT (SELECT count(*)::int FROM rotation_rounds WHERE event_id = $1) AS rounds,
              (SELECT count(*)::int FROM rotation_matches m JOIN rotation_rounds r ON r.id = m.round_id WHERE r.event_id = $1) AS matches,
              (SELECT count(*)::int FROM rotation_match_players p JOIN rotation_rounds r ON r.id = p.round_id WHERE r.event_id = $1) AS sides,
              (SELECT count(*)::int FROM rotation_byes b JOIN rotation_rounds r ON r.id = b.round_id WHERE r.event_id = $1) AS byes,
              (SELECT count(*)::int FROM rotation_event_players WHERE event_id = $1) AS players,
              (SELECT status FROM rotation_events WHERE id = $1) AS status`,
      [night],
    )).rows[0];
    assert.deepEqual(c, { rounds: 7, matches: 14, sides: 56, byes: 0, players: 8, status: "draft" });
    // Straight from the stored rows: no two people partner twice.
    const pairs = (await admin.query(
      `SELECT least(a.player_id, b.player_id) AS x, greatest(a.player_id, b.player_id) AS y, count(*)::int AS n
         FROM rotation_match_players a JOIN rotation_match_players b ON a.match_id = b.match_id AND a.side = b.side AND a.player_id < b.player_id
        GROUP BY 1, 2 HAVING count(*) > 1`,
    )).rows;
    assert.deepEqual(pairs, []);
  });

  test("setting up: the rules refuse, and a refusal saves nothing", async () => {
    const before = (await admin.query(`SELECT count(*)::int AS n FROM rotation_events`)).rows[0].n;
    const code = async (over: Record<string, unknown>) => {
      const r = await plan(over);
      return r.ok ? "ok" : r.code;
    };
    assert.equal(await code({ title: "  " }), "title_required");
    assert.equal(await code({ players: [ADAM, MIA, PETE] }), "players_invalid");
    assert.equal(await code({ players: [ADAM, MIA, PETE, PETE] }), "players_duplicate");
    assert.equal(await code({ players: [ADAM, MIA, PETE, STRANGER] }), "not_members");
    assert.equal(await code({ courts: 0 }), "courts_invalid");
    assert.equal(await code({ pointsPerMatch: 2 }), "points_invalid");
    assert.equal(await code({ rounds: 99 }), "rounds_invalid");
    assert.equal(await code({ playedOn: "2026-02-31" }), "date_invalid");
    assert.equal(await code({ format: "king-of-the-court" }), "format_unsupported");
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM rotation_events`)).rows[0].n, before);
  });

  test("a draft is the admin's: players see no night and the draft is 404 for them", async () => {
    assert.deepEqual((await call("rotation.list", MIA)).json, { events: [] });
    assert.equal(said(await call("rotation.get", MIA, { id: night })), '404 {"error":"not_found"}');
    assert.equal(said(await call("rotation.get", MIA, { id: 99999 })), '404 {"error":"not_found"}');
    assert.equal((await store.getForAdmin(sql(), 1, night, OLIVIA))?.status, "draft");
  });

  test("planning a draft again replaces its plan; a score can't be entered before a round starts", async () => {
    const again = await plan({ id: night, title: "Friday social (again)", players: [ADAM, MIA, PETE, P5, P6, TAMA, P9, 1] });
    assert.ok(again.ok, JSON.stringify(again));
    assert.equal(again.value.id, night);
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM rotation_rounds WHERE event_id = $1`, [night])).rows[0].n, 7, "the old rounds are gone, the new ones are there");
    assert.equal((await admin.query(`SELECT title FROM rotation_events WHERE id = $1`, [night])).rows[0].title, "Friday social (again)");
    const early = await store.scoreMatch(sql(), 1, night, { round: 1, court: 1, scoreA: 12, scoreB: 12, scoredBy: OLIVIA });
    assert.deepEqual(early.ok ? "ok" : early.code, "not_live");
    // Back to the first eight.
    assert.ok((await plan({ id: night })).ok);
  });

  test("starting: round 1 goes live with the night, a second start is refused, and the plan is then fixed", async () => {
    const started = await store.startRound(sql(), 1, night);
    assert.deepEqual(started.ok && started.value, { round: 1, first: true });
    assert.equal((await admin.query(`SELECT status FROM rotation_events WHERE id = $1`, [night])).rows[0].status, "live");
    const second = await store.startRound(sql(), 1, night);
    assert.deepEqual(second.ok ? "ok" : second.code, "round_open");
    const replan = await plan({ id: night });
    assert.deepEqual(replan.ok ? "ok" : replan.code, "not_draft");
    const cancel = await store.cancelDraft(sql(), 1, night);
    assert.deepEqual(cancel.ok ? "ok" : cancel.code, "not_draft");
    // Two admins tapping at once start the round once.
    const [x, y] = await Promise.all([store.finishEvent(sql(), 1, night), store.finishEvent(sql(), 1, night)]);
    assert.deepEqual([x.ok ? "ok" : x.code, y.ok ? "ok" : y.code], ["round_open", "round_open"], "a half-played round can't be finished over");
  });

  test("the app shows the started night: only started rounds, my next match, names, and no ids", async () => {
    const list = await call("rotation.list", MIA);
    assert.equal(list.status, 200);
    assert.deepEqual(list.json.events.map((e: { id: number; status: string; mine: boolean; roundsStarted: number; players: number }) => [e.id, e.status, e.mine, e.roundsStarted, e.players]), [[night, "live", true, 1, 8]]);
    const asMia = await call("rotation.get", MIA, { id: night });
    assert.equal(asMia.status, 200, JSON.stringify(asMia.json));
    const ev = asMia.json.event;
    assert.equal(ev.rounds.length, 1, "rounds not started are never listed");
    assert.equal(ev.rounds[0].status, "live");
    assert.ok(ev.me.next, "Mia plays round 1");
    assert.equal(ev.me.next.round, 1);
    assert.equal(ev.me.next.opponents.length, 2);
    assert.equal(ev.me.next.partner.you, false);
    assert.equal(ev.me.sittingOut, false);
    assert.equal(ev.me.rank, null, "nothing is scored yet");
    // The same match from the wire: she is in exactly one match of the round, on the side her partner is on.
    const hers = ev.rounds[0].matches.filter((m: { mine: boolean }) => m.mine);
    assert.equal(hers.length, 1);
    for (const s of ev.standings) assert.deepEqual(Object.keys(s.person).sort(), ["name", "you"], "a person on the wire is a name and 'you', never an id");
    for (const m of ev.rounds[0].matches) for (const p of [...m.a, ...m.b]) assert.deepEqual(Object.keys(p).sort(), ["name", "you"]);
    // A member who isn't playing sees the night but has no "me", and the hidden player is nameless to them.
    const asOlivia = (await call("rotation.get", OLIVIA, { id: night })).json.event;
    assert.equal(asOlivia.me, null);
    assert.equal(asOlivia.mine, false);
    assert.ok(asOlivia.standings.every((s: { person: { name: string | null } }) => s.person.name), "an admin sees every name");
    const asPete = (await call("rotation.get", PETE, { id: night })).json.event;
    assert.ok(asPete.standings.every((s: { person: { name: string | null } }) => s.person.name), "those on the night see each other, hidden or not");
    assert.equal(ev.standings.find((s: { person: { you: boolean } }) => s.person.you).person.name !== null, true, "you see your own name");
    // A member who isn't on the night and isn't an admin: the hidden player is "a player" to them (the polls rule).
    const outsider = await store.getForApp(sql(), 1, night, { playerId: OLIVIA, admin: false });
    assert.equal(outsider?.standings.filter((s) => s.person.name === null).length, 1, "only Tama is hidden from someone who isn't on the night");
  });

  test("scoring: it must add up, the round is done when every match has a score, and the table follows", async () => {
    await resetLimits();
    const bad = async (round: number, court: number, a: unknown, b: unknown) => {
      const r = await store.scoreMatch(sql(), 1, night, { round, court, scoreA: a, scoreB: b, scoredBy: OLIVIA });
      return r.ok ? "ok" : r.code;
    };
    assert.equal(await bad(1, 1, 10, 10), "total_mismatch");
    assert.equal(await bad(1, 1, -1, 25), "score_invalid");
    assert.equal(await bad(1, 1, 12.5, 11.5), "score_invalid");
    assert.equal(await bad(1, 1, "12", "12"), "score_invalid");
    assert.equal(await bad(1, 9, 12, 12), "not_found", "no such court");
    assert.equal(await bad(2, 1, 12, 12), "round_not_live", "round 2 has not started");
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM rotation_matches WHERE score_a IS NOT NULL`)).rows[0].n, 0, "a refusal saves nothing");

    const first = await store.scoreMatch(sql(), 1, night, { round: 1, court: 1, scoreA: 15, scoreB: 9, scoredBy: OLIVIA });
    assert.deepEqual(first.ok && first.value, { roundDone: false });
    const second = await store.scoreMatch(sql(), 1, night, { round: 1, court: 2, scoreA: 20, scoreB: 4, scoredBy: OLIVIA });
    assert.deepEqual(second.ok && second.value, { roundDone: true });
    assert.equal((await admin.query(`SELECT status FROM rotation_rounds WHERE event_id = $1 AND round_no = 1`, [night])).rows[0].status, "done");

    const ev = (await call("rotation.get", MIA, { id: night })).json.event;
    const rows = ev.standings as { rank: number; played: number; wins: number; pointsFor: number; pointsAgainst: number; diff: number }[];
    assert.equal(rows.length, 8);
    assert.deepEqual(rows.map((r) => r.pointsFor), [20, 20, 15, 15, 9, 9, 4, 4], "best points first");
    assert.deepEqual(rows.map((r) => r.rank), [1, 1, 3, 3, 5, 5, 7, 7], "level players share a rank");
    assert.ok(rows.every((r) => r.played === 1));
    assert.equal(rows[0].diff, 16);
    assert.deepEqual(rows.map((r) => r.wins), [1, 1, 1, 1, 0, 0, 0, 0]);
    assert.equal(ev.me.next, null, "her match is scored");
    assert.ok(ev.me.rank !== null);
    // The sum of points scored is the sum of points conceded, and each match gave out 2 x its points.
    assert.equal(rows.reduce((n, r) => n + r.pointsFor, 0), rows.reduce((n, r) => n + r.pointsAgainst, 0));

    // A correction corrects the table.
    const fixed = await store.scoreMatch(sql(), 1, night, { round: 1, court: 2, scoreA: 14, scoreB: 10, scoredBy: OLIVIA });
    assert.deepEqual(fixed.ok && fixed.value, { roundDone: false }, "the round was already done: not 'done' a second time");
    const after = (await call("rotation.get", MIA, { id: night })).json.event.standings as { pointsFor: number }[];
    assert.deepEqual(after.map((r) => r.pointsFor), [15, 15, 14, 14, 10, 10, 9, 9], "the table follows the corrected score");
    const scoredBy = (await admin.query(`SELECT DISTINCT scored_by FROM rotation_matches WHERE score_a IS NOT NULL`)).rows;
    assert.deepEqual(scoredBy, [{ scored_by: OLIVIA }]);
  });

  test("rounds start in order and only after the last is done; the night finishes once", async () => {
    for (let r = 2; r <= 7; r++) {
      const s = await store.startRound(sql(), 1, night);
      assert.deepEqual(s.ok && s.value, { round: r, first: false });
      if (r === 2) {
        const early = await store.finishEvent(sql(), 1, night);
        assert.deepEqual(early.ok ? "ok" : early.code, "round_open");
        const again = await store.startRound(sql(), 1, night);
        assert.deepEqual(again.ok ? "ok" : again.code, "round_open");
      }
      assert.ok((await scoreRound(night, r, r % 2 ? 13 : 11, r % 2 ? 11 : 13)).ok);
    }
    const none = await store.startRound(sql(), 1, night);
    assert.deepEqual(none.ok ? "ok" : none.code, "no_more_rounds");
    const finished = await store.finishEvent(sql(), 1, night);
    assert.deepEqual(finished.ok && finished.value, { changed: true });
    const twice = await store.finishEvent(sql(), 1, night);
    assert.deepEqual(twice.ok && twice.value, { changed: false }, "finishing a finished night changes nothing");
    const late = await store.scoreMatch(sql(), 1, night, { round: 1, court: 1, scoreA: 12, scoreB: 12, scoredBy: OLIVIA });
    assert.deepEqual(late.ok ? "ok" : late.code, "not_live", "a finished night's scores are fixed");
    const ev = (await call("rotation.get", MIA, { id: night })).json.event;
    assert.equal(ev.status, "finished");
    assert.equal(ev.rounds.length, 7);
    assert.ok(ev.standings.every((s: { played: number }) => s.played === 7), "every player played every round");
    assert.equal(ev.me.next, null);
    assert.deepEqual((await call("rotation.list", MIA)).json.events.map((e: { status: string }) => e.status), ["finished"]);
  });

  test("a night never moves a rating or makes a game result", async () => {
    for (const table of RATING_TABLES) assert.equal((await admin.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n, ratingCounts[table], table);
  });

  test("odd counts and more players than court places: byes are shared and told as sit-outs", async () => {
    const nine = [ADAM, MIA, PETE, P5, P6, TAMA, P9, P10, 1];
    const made = await plan({ title: "Nine", players: nine, courts: 2 });
    assert.ok(made.ok, JSON.stringify(made));
    const id = made.value.id;
    assert.equal(made.value.stats.rounds, 9);
    assert.equal(made.value.stats.partnerRepeats, 0);
    assert.equal(made.value.stats.byesMin, 1);
    assert.equal(made.value.stats.byesMax, 1, "every player sits out exactly once");
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM rotation_byes b JOIN rotation_rounds r ON r.id = b.round_id WHERE r.event_id = $1`, [id])).rows[0].n, 9);
    assert.ok((await store.startRound(sql(), 1, id)).ok);
    const sent: { to: number; type: string | undefined; push: boolean | undefined; title: string; body: string }[] = [];
    const told = await notify.tellAboutRotation(
      sql(),
      // The one who starts the round is never one of the nine (here: a person outside the club).
      { type: "roundStarted", clubId: 1, clubSlug: "three-wolves", eventId: id, round: 1, actorId: STRANGER },
      { notify: async (to, input) => void sent.push({ to, type: input.type, push: input.push, title: input.title, body: input.body }), clubName: () => "Three Wolves" },
    );
    assert.equal(told, 9, "all nine are told");
    assert.equal(new Set(sent.map((s) => s.to)).size, 9, "everyone once");
    const resting = sent.filter((s) => s.title.includes("sit this one out"));
    assert.equal(resting.length, 1, "one player of nine sits round 1 out");
    assert.equal(resting[0].push, false, "a sit-out is Inbox only");
    const playing = sent.filter((s) => !s.title.includes("sit this one out"));
    assert.equal(playing.length, 8);
    for (const p of playing) {
      assert.match(p.title, /^Round 1: court [12]$/);
      assert.match(p.body, /You play with .+ against .+ and .+\./);
      assert.equal(p.type, "rotationRound");
      assert.notEqual(p.push, false, "a court is a push");
    }
    // The module off tells nobody.
    assert.equal(await notify.tellAboutRotation(sql(), { type: "roundStarted", clubId: 1, clubSlug: "three-wolves", eventId: id, round: 1, actorId: STRANGER }, { notify: async () => {}, moduleOn: async () => false }), 0);
  });

  test("Mexicano: round 1 is drawn when the night is saved, round 2 is made from round 1's table when it starts, and is told like any round", async () => {
    await resetLimits();
    const made = await plan({ title: "Mexicano", format: "mexicano", rounds: 3, seed: 5 });
    assert.ok(made.ok, JSON.stringify(made));
    const id = made.value.id;
    const count = async (round: number) => (await admin.query(`SELECT count(*)::int AS n FROM rotation_matches m JOIN rotation_rounds r ON r.id = m.round_id WHERE r.event_id = $1 AND r.round_no = $2`, [id, round])).rows[0].n;
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM rotation_rounds WHERE event_id = $1`, [id])).rows[0].n, 3, "the planned rounds exist");
    assert.deepEqual([await count(1), await count(2), await count(3)], [2, 0, 0], "only round 1 is drawn");
    assert.equal((await store.getForAdmin(sql(), 1, id, OLIVIA))?.format, "mexicano");
    // Same seed, same draw.
    const twin = await plan({ title: "Mexicano twin", format: "mexicano", rounds: 3, seed: 5 });
    assert.ok(twin.ok);
    const draw = async (event: number) => (await admin.query(`SELECT m.court_no, p.side, array_agg(p.player_id ORDER BY p.player_id) AS who FROM rotation_match_players p JOIN rotation_matches m ON m.id = p.match_id JOIN rotation_rounds r ON r.id = m.round_id WHERE r.event_id = $1 AND r.round_no = 1 GROUP BY 1, 2 ORDER BY 1, 2`, [event])).rows;
    assert.deepEqual(await draw(twin.value.id), await draw(id));
    // A player sees nothing of rounds not started: not even an empty one.
    assert.ok((await store.startRound(sql(), 1, id)).ok);
    assert.equal((await call("rotation.get", MIA, { id })).json.event.rounds.length, 1);
    // Round 2 can't start before round 1 is done.
    assert.deepEqual((await store.startRound(sql(), 1, id)).ok, false);
    // Court 1 side a wins big, court 2 side a loses: scores set the table.
    assert.ok((await store.scoreMatch(sql(), 1, id, { round: 1, court: 1, scoreA: 20, scoreB: 4, scoredBy: OLIVIA })).ok);
    assert.ok((await store.scoreMatch(sql(), 1, id, { round: 1, court: 2, scoreA: 9, scoreB: 15, scoredBy: OLIVIA })).ok);
    const table = (await store.getForAdmin(sql(), 1, id, OLIVIA))!.standings.map((s) => s.person.id);
    const second = await store.startRound(sql(), 1, id);
    assert.deepEqual(second.ok && second.value, { round: 2, first: false });
    const r2 = (await admin.query(`SELECT m.court_no, p.player_id FROM rotation_match_players p JOIN rotation_matches m ON m.id = p.match_id JOIN rotation_rounds r ON r.id = m.round_id WHERE r.event_id = $1 AND r.round_no = 2 ORDER BY 1, 2`, [id])).rows;
    // Round 2: the top four of the table are on court 1, the next four on court 2.
    assert.deepEqual(new Set(r2.filter((r) => r.court_no === 1).map((r) => r.player_id)), new Set(table.slice(0, 4)));
    assert.deepEqual(new Set(r2.filter((r) => r.court_no === 2).map((r) => r.player_id)), new Set(table.slice(4)));
    // Told like any round, from the stored plan, even though it was made a moment ago.
    const sent: { to: number; type: string | undefined; title: string }[] = [];
    const told = await notify.tellAboutRotation(sql(), { type: "roundStarted", clubId: 1, clubSlug: "three-wolves", eventId: id, round: 2, actorId: STRANGER }, { notify: async (to, input) => void sent.push({ to, type: input.type, title: input.title }), clubName: () => "Three Wolves" });
    assert.equal(told, 8);
    assert.ok(sent.every((x) => x.type === "rotationRound" && /^Round 2: court [12]$/.test(x.title)));
    // The app shows round 2 now, with the same shape as ever.
    assert.equal((await call("rotation.get", MIA, { id })).json.event.rounds.length, 2);
    // Two admins tapping at once cannot make the same round twice.
    assert.ok((await scoreRound(id, 2)).ok);
    const [x, y] = await Promise.all([store.startRound(sql(), 1, id), store.startRound(sql(), 1, id)]);
    assert.deepEqual([x.ok, y.ok].sort(), [false, true]);
    assert.equal(await count(3), 2);
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM rotation_match_players p JOIN rotation_rounds r ON r.id = p.round_id WHERE r.event_id = $1 AND r.round_no = 3`, [id])).rows[0].n, 8);
    // Past the planned rounds only "add a round" goes on, and only for Mexicano.
    assert.ok((await scoreRound(id, 3)).ok);
    assert.deepEqual((await store.startRound(sql(), 1, id)).ok, false, "no round left");
    const extra = await store.startRound(sql(), 1, id, { extend: true });
    assert.deepEqual(extra.ok && extra.value, { round: 4, first: false });
    assert.equal((await admin.query(`SELECT rounds_planned FROM rotation_events WHERE id = $1`, [id])).rows[0].rounds_planned, 4);
    assert.ok((await scoreRound(id, 4)).ok);
    assert.ok((await store.finishEvent(sql(), 1, id)).ok);
    // An Americano night can't be extended.
    const am = await plan({ title: "Fixed", rounds: 1 });
    assert.ok(am.ok && (await store.startRound(sql(), 1, am.value.id)).ok);
    assert.ok((await scoreRound(am.value.id, 1)).ok);
    assert.deepEqual((await store.startRound(sql(), 1, am.value.id, { extend: true })).ok, false);
    // Still no rating or game result.
    for (const table of RATING_TABLES) assert.equal((await admin.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n, ratingCounts[table], table);
  });

  test("Mexicano with a sit-out: nine players, one court of four at a time (courts 2), the sit-out rotates", async () => {
    const nine = [ADAM, MIA, PETE, P5, P6, TAMA, P9, P10, 1];
    const made = await plan({ title: "Mexicano nine", format: "mexicano", players: nine, courts: 2, rounds: 3, seed: 11 });
    assert.ok(made.ok, JSON.stringify(made));
    const id = made.value.id;
    for (let r = 1; r <= 3; r++) {
      assert.ok((await store.startRound(sql(), 1, id)).ok);
      assert.ok((await scoreRound(id, r, 12 + r, 12 - r)).ok);
    }
    const byes = (await admin.query(`SELECT b.player_id FROM rotation_byes b JOIN rotation_rounds r ON r.id = b.round_id WHERE r.event_id = $1 ORDER BY r.round_no`, [id])).rows.map((x) => x.player_id);
    assert.equal(byes.length, 3);
    assert.equal(new Set(byes).size, 3, "nobody sits out twice in three rounds of nine");
  });

  test("King of the Court: round 1 drawn at saving, later rounds made from who won, winners up and losers down, told with their move, the table by court reached", async () => {
    await resetLimits();
    const made = await plan({ title: "King night", format: "king_of_court", rounds: 3, seed: 7 });
    assert.ok(made.ok, JSON.stringify(made));
    const id = made.value.id;
    assert.equal((await admin.query(`SELECT format FROM rotation_events WHERE id = $1`, [id])).rows[0].format, "king_of_court", "the format check allows it (migration 0059)");
    const courtOf = async (round: number) => {
      const rows = (await admin.query(`SELECT m.court_no, p.player_id, p.side FROM rotation_match_players p JOIN rotation_matches m ON m.id = p.match_id JOIN rotation_rounds r ON r.id = m.round_id WHERE r.event_id = $1 AND r.round_no = $2 ORDER BY 1, 2`, [id, round])).rows;
      return { rows, on: (c: number) => rows.filter((r) => r.court_no === c).map((r) => Number(r.player_id)).sort((a, b) => a - b) };
    };
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM rotation_matches m JOIN rotation_rounds r ON r.id = m.round_id WHERE r.event_id = $1 AND r.round_no > 1`, [id])).rows[0].n, 0, "only round 1 is drawn");
    assert.ok((await store.startRound(sql(), 1, id)).ok);
    const r1 = await courtOf(1);
    const side = (c: number, sd: string) => r1.rows.filter((r) => r.court_no === c && r.side === sd).map((r) => Number(r.player_id));
    // The app reads it: `kind` says King of the Court, `format` stays a value older apps know, and nobody has a court reached yet.
    const first = (await call("rotation.get", MIA, { id })).json.event;
    assert.equal(first.kind, "king_of_court");
    assert.equal(first.format, "americano");
    assert.ok(first.standings.every((x: { court: number | null }) => x.court === null));
    assert.equal(first.me?.next?.move ?? null, null, "no move in round 1");
    // Side a wins on court 1, side b wins on court 2.
    assert.ok((await store.scoreMatch(sql(), 1, id, { round: 1, court: 1, scoreA: 15, scoreB: 9, scoredBy: OLIVIA })).ok);
    assert.ok((await store.scoreMatch(sql(), 1, id, { round: 1, court: 2, scoreA: 9, scoreB: 15, scoredBy: OLIVIA })).ok);
    const winners = [...side(1, "a"), ...side(2, "b")].sort((a, b) => a - b);
    const losers = [...side(1, "b"), ...side(2, "a")].sort((a, b) => a - b);
    // The table is by court reached: the winners (court 1) ahead of the losers (court 2).
    const table = (await store.getForAdmin(sql(), 1, id, OLIVIA))!.standings;
    assert.deepEqual(table.slice(0, 4).map((x) => x.court), [1, 1, 1, 1]);
    assert.deepEqual(table.slice(4).map((x) => x.court), [2, 2, 2, 2]);
    assert.deepEqual(table.slice(0, 4).map((x) => x.person.id).sort((a, b) => a - b), winners);
    const second = await store.startRound(sql(), 1, id);
    assert.deepEqual(second.ok && second.value, { round: 2, first: false });
    const r2 = await courtOf(2);
    assert.deepEqual(r2.on(1), winners, "winners of both courts are on the King court");
    assert.deepEqual(r2.on(2), losers, "losers of both courts are on court 2");
    // Fresh partners: nobody partners who they partnered in round 1.
    const key = (xs: number[]) => xs.slice().sort((a, b) => a - b).join("+");
    const was = new Set([key(side(1, "a")), key(side(1, "b")), key(side(2, "a")), key(side(2, "b"))]);
    for (const c of [1, 2]) for (const sd of ["a", "b"]) assert.ok(!was.has(key(r2.rows.filter((r) => r.court_no === c && r.side === sd).map((r) => Number(r.player_id)))), `court ${c} side ${sd} repeats a partner`);
    // Told with how they got there.
    const sent: { to: number; title: string; body: string; type: string | undefined }[] = [];
    const told = await notify.tellAboutRotation(sql(), { type: "roundStarted", clubId: 1, clubSlug: "three-wolves", eventId: id, round: 2, actorId: STRANGER }, { notify: async (to, input) => void sent.push({ to, title: input.title, body: input.body, type: input.type }), clubName: () => "Three Wolves" });
    assert.equal(told, 8);
    assert.ok(sent.every((x) => x.type === "rotationRound"));
    const say = (p: number) => sent.find((x) => x.to === p)!;
    const topStay = side(1, "a")[0];
    const climbed = side(2, "b")[0];
    const dropped = side(1, "b")[0];
    const bottomStay = side(2, "a")[0];
    assert.equal(say(topStay).title, "Round 2: court 1 (King court)");
    assert.match(say(topStay).body, /You stay on the King court\./);
    assert.match(say(climbed).body, /You moved up from court 2\./);
    assert.equal(say(dropped).title, "Round 2: court 2");
    assert.match(say(dropped).body, /You moved down from court 1\./);
    assert.match(say(bottomStay).body, /You stay on court 2\./);
    // The app says the same: a court, how they got there, and the table by court.
    const tops = (await call("rotation.get", topStay, { id })).json.event;
    assert.equal(tops.me.next.court, 1);
    assert.equal(tops.me.next.move, "stay");
    assert.equal((await call("rotation.get", climbed, { id })).json.event.me.next.move, "up");
    assert.equal((await call("rotation.get", dropped, { id })).json.event.me.next.move, "down");
    assert.equal(tops.standings[0].court, 1);
    // A later round has been made from round 1: its winner can not be flipped, its points can still be corrected.
    assert.deepEqual(await store.scoreMatch(sql(), 1, id, { round: 1, court: 1, scoreA: 9, scoreB: 15, scoredBy: OLIVIA }).then((r) => !r.ok && r.code), "result_locked");
    assert.ok((await store.scoreMatch(sql(), 1, id, { round: 1, court: 1, scoreA: 18, scoreB: 6, scoredBy: OLIVIA })).ok);
    // Round 2 is scored, round 3 made, and past the planned rounds "add a round" keeps the night going.
    assert.ok((await scoreRound(id, 2)).ok);
    assert.ok((await store.startRound(sql(), 1, id)).ok);
    assert.ok((await scoreRound(id, 3)).ok);
    assert.deepEqual((await store.startRound(sql(), 1, id)).ok, false, "no round left");
    const extra = await store.startRound(sql(), 1, id, { extend: true });
    assert.deepEqual(extra.ok && extra.value, { round: 4, first: false });
    assert.ok((await scoreRound(id, 4)).ok);
    assert.ok((await store.finishEvent(sql(), 1, id)).ok);
    // The finish notice names the court reached.
    sent.length = 0;
    await notify.tellAboutRotation(sql(), { type: "finished", clubId: 1, clubSlug: "three-wolves", eventId: id, actorId: STRANGER }, { notify: async (to, input) => void sent.push({ to, title: input.title, body: input.body, type: input.type }), clubName: () => "Three Wolves" });
    assert.equal(sent.length, 8);
    assert.ok(sent.every((x) => x.type === "rotationFinished" && /You finished \d+(st|nd|rd|th) on (the King court|court \d+) with \d+ points\./.test(x.body)), JSON.stringify(sent.map((x) => x.body)));
    // Still no rating or game result.
    for (const table of RATING_TABLES) assert.equal((await admin.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n, ratingCounts[table], table);
  });

  test("King of the Court with more players than places: nine players, two courts, the bye rotates and is recorded", async () => {
    const nine = [ADAM, MIA, PETE, P5, P6, TAMA, P9, P10, 1];
    const made = await plan({ title: "King nine", format: "king_of_court", players: nine, courts: 2, rounds: 3, seed: 11 });
    assert.ok(made.ok, JSON.stringify(made));
    const id = made.value.id;
    for (let r = 1; r <= 3; r++) {
      assert.ok((await store.startRound(sql(), 1, id)).ok);
      assert.ok((await scoreRound(id, r, 12 + r, 12 - r)).ok);
    }
    const byes = (await admin.query(`SELECT b.player_id FROM rotation_byes b JOIN rotation_rounds r ON r.id = b.round_id WHERE r.event_id = $1 ORDER BY r.round_no`, [id])).rows.map((x) => x.player_id);
    assert.equal(byes.length, 3);
    assert.equal(new Set(byes).size, 3, "nobody sits out twice in three rounds of nine");
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM rotation_matches m JOIN rotation_rounds r ON r.id = m.round_id WHERE r.event_id = $1`, [id])).rows[0].n, 6);
  });

  test("the finish notice: each player is told where they came out, once, and only for a finished night", async () => {
    const sent: { to: number; type: string | undefined; body: string }[] = [];
    const send = async (to: number, input: { type?: string; body: string }) => void sent.push({ to, type: input.type, body: input.body });
    const told = await notify.tellAboutRotation(sql(), { type: "finished", clubId: 1, clubSlug: "three-wolves", eventId: night, actorId: OLIVIA }, { notify: send, clubName: () => "Three Wolves" });
    assert.equal(told, 8);
    assert.deepEqual(new Set(sent.map((s) => s.to)), new Set(EIGHT));
    assert.ok(sent.every((s) => s.type === "rotationFinished" && /finished \d+(st|nd|rd|th) with \d+ points/.test(s.body)));
    // A night that isn't finished is never announced as over.
    sent.length = 0;
    const draft = await plan({ title: "Not yet" });
    assert.ok(draft.ok);
    assert.equal(await notify.tellAboutRotation(sql(), { type: "finished", clubId: 1, clubSlug: "three-wolves", eventId: draft.value.id, actorId: OLIVIA }, { notify: send }), 0);
    assert.equal(sent.length, 0);
  });

  test("someone blocked either way with the admin who starts a round is never told", async () => {
    const made = await plan({ title: "Blocks", players: EIGHT });
    assert.ok(made.ok);
    const id = made.value.id;
    assert.ok((await store.startRound(sql(), 1, id)).ok);
    await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [OLIVIA, MIA]);
    try {
      const sent: { to: number; body: string }[] = [];
      await notify.tellAboutRotation(sql(), { type: "roundStarted", clubId: 1, clubSlug: "three-wolves", eventId: id, round: 1, actorId: OLIVIA }, { notify: async (to, input) => void sent.push({ to, body: input.body }) });
      assert.ok(!sent.some((s) => s.to === MIA), "Olivia blocked Mia: Mia is not told by her");
      assert.equal(sent.length, 7);
    } finally {
      await admin.query(`DELETE FROM user_blocks WHERE blocker_id = $1`, [OLIVIA]);
    }
  });
});
