// Score capture and validation (build sheet item 1.5, module `polls`): the
// `results.*` endpoints of the players' app API through their real route files
// and the real wrapper (lib/app-api.ts), on a real Postgres. Made-up people only
// (the golden seed): 1 Olivia (owner), 2 Adam (admin), 3 Mia, 4 Pete, 5, 6,
// 7 Tama, 9, 10 (members), and 99 who is in no club.
//
// The proofs: every class of impossible score is refused with the games named and
// nothing is saved; a valid match is saved as validated (and only a validated
// result counts towards ratings); a club that asks for the other side's word
// holds the result as entered until they confirm; a dispute leaves it
// unvalidated for an admin; the statuses only move the ways the rules say, a
// repeat changes nothing; players' sides are the game's own players; and every
// trigger tells the right people, once (the Inbox's "Notifications" thread is
// counted; the push flag is read from the notices).
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { describe, before, after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import { verifyMatchResult } from "@luvallplay/core/rating";
import { migrate } from "../scripts/db/migrate.mjs";
import { resultNotices } from "../lib/match-results/notify.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `match_results_api_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;
const mine = () => Object.entries(ENDPOINTS as Record<string, Endpoint>).filter(([id]) => id.startsWith("results."));

test("the results endpoints are signed-in club endpoints of the polls module, each with a route file; only the reading one is a GET", () => {
  const all = mine();
  assert.deepEqual(all.map(([id]) => id).sort(), ["results.confirm", "results.create", "results.dispute", "results.forMatch", "results.resolve", "results.withdraw"]);
  for (const [id, e] of all) {
    assert.equal(e.auth, "session", id);
    assert.equal(e.scope, "club", id);
    assert.equal(e.module, "polls", id);
    assert.ok(existsSync(routeFile(e)), `${id}: no route file at ${routeFile(e)}`);
    assert.equal(e.method === "GET", id === "results.forMatch", id);
  }
});

describe("recorded results over HTTP", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const [OLIVIA, ADAM, MIA, PETE, P5, P6, TAMA, P9, P10, STRANGER] = [1, 2, 3, 4, 5, 6, 7, 9, 10, 99];
  const tokens = new Map<number, string>();
  const said = (r: { status: number; json: unknown }) => `${r.status} ${JSON.stringify(r.json)}`;

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function call(id: string, playerId: number, o: { id?: number; body?: unknown } = {}) {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    const mod = (await import(routeFile(e))) as Record<string, Handler>;
    const params: Record<string, string> = { club: "three-wolves", ...(e.path.includes("{id}") ? { id: String(o.id) } : {}) };
    const path = e.path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(params[k]));
    const r = await mod[e.method](
      new Request(`http://localhost/api/v1/app${path}`, {
        method: e.method,
        headers: { authorization: `Bearer ${tokens.get(playerId)}`, "content-type": "application/json" },
        ...(e.method === "GET" ? {} : { body: JSON.stringify(o.body ?? {}) }),
      }),
      { params: Promise.resolve(params) },
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: r.status, json: (await r.json()) as Record<string, any> };
  }
  const resetLimits = () => admin.query(`DELETE FROM rate_limits`);
  /** A game that began `ago` ago (or begins `ahead` from now) with these players in it, the first being the poster. */
  async function game(ids: number[], when: { ago?: string; ahead?: string } = {}): Promise<number> {
    const startsAt = when.ahead ? `now() + interval '${when.ahead}'` : `now() - interval '${when.ago ?? "2 hours"}'`;
    const m = (await admin.query(`INSERT INTO open_matches (tenant_id, created_by, starts_at, slots, filled) VALUES (1, $1, ${startsAt}, $2, $2) RETURNING id`, [ids[0], ids.length])).rows[0];
    for (const p of ids) await admin.query(`INSERT INTO open_match_players (tenant_id, match_id, player_id) VALUES (1, $1, $2)`, [m.id, p]);
    return Number(m.id);
  }
  const setPolls = (settings: Record<string, unknown>) => admin.query(`UPDATE tenant_modules SET settings = $1::jsonb WHERE tenant_id = 1 AND module_id = 'polls'`, [JSON.stringify(settings)]);
  const enter = (who: number, matchId: number, games: [number, number][], extra: Record<string, unknown> = {}) => call("results.create", who, { id: matchId, body: { games, ...extra } });
  const rows = async (sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows;
  const resultCount = async () => Number((await admin.query(`SELECT count(*)::int AS n FROM match_results`)).rows[0].n);
  async function inboxes(): Promise<Map<number, string[]>> {
    const read = async () => (await admin.query(`SELECT t.player_id, m.body FROM messages m JOIN message_threads t ON t.id = m.thread_id WHERE t.subject IN ('Notifications', 'Thông báo') ORDER BY m.id`)).rows;
    let seen = await read();
    for (let stable = 0; stable < 3; ) {
      await new Promise((r) => setTimeout(r, 120));
      const next = await read();
      stable = next.length === seen.length ? stable + 1 : 0;
      seen = next;
    }
    const by = new Map<number, string[]>();
    for (const r of seen) by.set(Number(r.player_id), [...(by.get(Number(r.player_id)) ?? []), String(r.body)]);
    return by;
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
      const token = `match-results-${process.pid}-${id}`;
      tokens.set(id, token);
      await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
    }
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.RATE_LIMIT_STORE = "database";
    process.env.TENANT_SLUG = "three-wolves";
    process.env.MODULES_CACHE_MS = "0";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV", "POLLS_PILOT_TENANTS"]) delete process.env[k];
    process.env.POLLS_AVAILABILITY = "available";
    await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'polls', TRUE) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = TRUE`);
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

  test("module off: every endpoint is 404 module_off", async () => {
    await admin.query(`UPDATE tenant_modules SET enabled = FALSE WHERE tenant_id = 1 AND module_id = 'polls'`);
    try {
      for (const [id, e] of mine()) assert.equal(said(await call(id, OLIVIA, { id: 1, body: e.method === "GET" ? undefined : {} })), '404 {"error":"module_off"}', id);
    } finally {
      await admin.query(`UPDATE tenant_modules SET enabled = TRUE WHERE tenant_id = 1 AND module_id = 'polls'`);
    }
  });

  test("the club's sport and rules come with the entry: badminton 21, two clear, cap 30, best of three, with the usual variants to choose from", async () => {
    const g = await game([MIA, PETE]);
    const r = await call("results.forMatch", MIA, { id: g });
    assert.equal(r.status, 200, said(r));
    assert.equal(r.json.result, null);
    assert.equal(r.json.blocked, null);
    assert.deepEqual(r.json.entry.defaults, { target: 21, winBy: 2, cap: 30, bestOf: 3 });
    assert.equal(r.json.entry.sport, "badminton");
    assert.equal(r.json.entry.discipline, "singles");
    assert.equal(r.json.entry.confirmationRequired, false);
    assert.deepEqual(r.json.entry.choices, { targets: [{ target: 21, winBy: 2, cap: 30 }, { target: 15, winBy: 2, cap: 21 }], bestOf: [3, 1, 5] });
    assert.deepEqual(r.json.entry.players.map((p: { id: number }) => p.id), [PETE], "the others in the game, never yourself");
  });

  test("who can see a game's result or enter one: its players, and admins to look; a game that hasn't begun can't have one", async () => {
    const g = await game([MIA, PETE]);
    assert.equal(said(await call("results.forMatch", P5, { id: g })), '404 {"error":"not_found"}', "a member who isn't in the game");
    assert.equal(said(await call("results.forMatch", STRANGER, { id: g })), '403 {"error":"not_member"}');
    assert.equal(said(await call("results.forMatch", MIA, { id: 99999 })), '404 {"error":"not_found"}');
    const asAdmin = await call("results.forMatch", ADAM, { id: g });
    assert.deepEqual({ status: asAdmin.status, result: asAdmin.json.result, entry: asAdmin.json.entry, blocked: asAdmin.json.blocked }, { status: 200, result: null, entry: null, blocked: "not_in_game" });
    assert.equal(said(await enter(P5, g, [[21, 10], [21, 10]])), '403 {"error":"forbidden"}', "not in the game");
    assert.equal(said(await enter(ADAM, g, [[21, 10], [21, 10]])), '403 {"error":"forbidden"}', "an admin who didn't play");
    const later = await game([MIA, PETE], { ahead: "1 day" });
    assert.equal((await call("results.forMatch", MIA, { id: later })).json.blocked, "not_started");
    assert.equal(said(await enter(MIA, later, [[21, 10], [21, 10]])), '409 {"error":"not_started"}');
    await admin.query(`UPDATE open_matches SET cancelled_at = now() WHERE id = $1`, [g]);
    assert.equal((await call("results.forMatch", MIA, { id: g })).json.blocked, "cancelled");
    assert.equal(said(await enter(MIA, g, [[21, 10], [21, 10]])), '409 {"error":"cancelled"}');
    assert.equal(await resultCount(), 0);
  });

  test("every class of impossible score is refused with the games named, and nothing is saved", async () => {
    await resetLimits();
    const g = await game([MIA, PETE]);
    const refused = async (games: [number, number][], expect: string, extra: Record<string, unknown> = {}) => {
      await resetLimits();
      const r = await enter(MIA, g, games, extra);
      assert.equal(r.status, 400, said(r));
      assert.equal(r.json.error, "bad_score", said(r));
      assert.match(String(r.json.message), new RegExp(expect), `${JSON.stringify(games)} -> ${r.json.message}`);
    };
    await refused([[21, 20], [21, 10]], "game 1: need_two_clear");
    await refused([[21, 10], [22, 21]], "game 2: need_two_clear");
    await refused([[21, 21], [21, 10]], "game 1: tie");
    await refused([[25, 25], [21, 10]], "game 1: tie");
    await refused([[0, 0], [21, 10]], "game 1: tie");
    await refused([[25, 22], [21, 10]], "game 1: ended_earlier");
    await refused([[21, 10], [22, 19]], "game 2: ended_earlier");
    await refused([[30, 27], [21, 10]], "game 1: ended_earlier");
    await refused([[31, 29], [21, 10]], "game 1: over_cap");
    await refused([[20, 18], [21, 10]], "game 1: unfinished");
    await refused([[-1, 21], [21, 10]], "game 1: negative");
    await refused([[21.5, 10], [21, 10]], "game 1: not_whole");
    // Several wrong games are all named, in order.
    await refused([[21, 20], [21, 10], [22, 19]], "game 1: need_two_clear; game 3: ended_earlier");
    // The games together.
    await refused([[21, 10]], "too_few_games");
    await refused([[21, 10], [10, 21]], "too_few_games");
    await refused([[21, 10], [21, 10], [21, 10]], "too_many_games \\(game 3\\)");
    // The rules a person asks for are the club's to allow.
    await resetLimits();
    assert.equal((await enter(MIA, g, [[21, 10], [21, 10]], { target: 11 })).json.error, "rules_invalid");
    assert.equal((await enter(MIA, g, [[21, 10], [21, 10]], { bestOf: 7 })).json.error, "rules_invalid");
    // Shapes the contract refuses outright.
    assert.equal((await enter(MIA, g, [] as [number, number][])).status, 400);
    assert.equal((await enter(MIA, g, [[21, 1], [21, 1], [21, 1], [21, 1], [21, 1], [21, 1]])).status, 400);
    assert.equal((await enter(MIA, g, [[21, 10], [21, 10]], { surprise: true })).status, 400, "an unknown field is refused");
    assert.equal((await call("results.create", MIA, { id: g, body: { games: [[21, "ten"]] } })).status, 400);
    assert.equal(await resultCount(), 0, "no impossible score was saved");
  });

  let g1 = 0;
  let r1 = 0;
  test("a valid match is saved as validated: the games, the rules it was played to, who played on which side", async () => {
    await resetLimits();
    g1 = await game([MIA, PETE]);
    const made = await enter(MIA, g1, [[21, 15], [19, 21], [30, 29]]);
    assert.equal(made.status, 201, said(made));
    const r = made.json.result;
    r1 = r.id;
    assert.deepEqual({ status: r.status, validatedBy: r.validatedBy, winner: r.winner, gamesA: r.gamesA, gamesB: r.gamesB, discipline: r.discipline, sport: r.sport, confirmationRequired: r.confirmationRequired }, {
      status: "validated", validatedBy: "rules", winner: "a", gamesA: 2, gamesB: 1, discipline: "singles", sport: "badminton", confirmationRequired: false,
    });
    assert.deepEqual(r.games, [[21, 15], [19, 21], [30, 29]]);
    assert.deepEqual(r.rules, { target: 21, winBy: 2, cap: 30, bestOf: 3 });
    assert.deepEqual({ yourSide: r.yourSide, sideA: r.sideA.map((p: { you: boolean }) => p.you), sideB: r.sideB.map((p: { you: boolean }) => p.you) }, { yourSide: "a", sideA: [true], sideB: [false] });
    assert.match(r.playedOn, /^\d{4}-\d{2}-\d{2}$/);
    // What was stored.
    const [row] = await rows(`SELECT status, validated_by, confirmation_required, entered_by, winner, games_a, games_b, played_on::text AS played_on, validated_at IS NOT NULL AS stamped FROM match_results WHERE id = $1`, [r.id]);
    assert.deepEqual({ status: row.status, validated_by: row.validated_by, confirmation_required: row.confirmation_required, entered_by: row.entered_by, stamped: row.stamped }, { status: "validated", validated_by: "rules", confirmation_required: false, entered_by: MIA, stamped: true });
    assert.deepEqual(await rows(`SELECT player_id, side FROM match_result_players WHERE result_id = $1 ORDER BY side`, [r.id]), [{ player_id: MIA, side: "a" }, { player_id: PETE, side: "b" }]);
    // The other side sees it from their own side, with the entering person's name.
    const other = (await call("results.forMatch", PETE, { id: g1 })).json;
    assert.equal(other.entry, null, "a game with a result can't be entered again");
    assert.deepEqual({ yourSide: other.result.yourSide, canDispute: other.result.canDispute, canConfirm: other.result.canConfirm, canWithdraw: other.result.canWithdraw, canResolve: other.result.canResolve }, { yourSide: "b", canDispute: true, canConfirm: true, canWithdraw: false, canResolve: false });
    assert.ok(other.result.sideA[0].name && other.result.sideB[0].name);
    // An admin who didn't play sees it and can settle it; another member can't see it at all.
    const adminView = (await call("results.forMatch", ADAM, { id: g1 })).json.result;
    assert.deepEqual({ yourSide: adminView.yourSide, canResolve: adminView.canResolve, canDispute: adminView.canDispute }, { yourSide: null, canResolve: true, canDispute: false });
    assert.equal((await call("results.forMatch", P5, { id: g1 })).status, 404);
  });

  test("only one result per game: a second entry, by either side, is refused (409 exists)", async () => {
    assert.equal(said(await enter(MIA, g1, [[21, 10], [21, 10]])), '409 {"error":"exists"}');
    assert.equal(said(await enter(PETE, g1, [[21, 10], [21, 10]])), '409 {"error":"exists"}');
    assert.equal((await rows(`SELECT 1 FROM match_results WHERE open_match_id = $1`, [g1])).length, 1);
  });

  test("a validated result is the verified-match data rating persistence reads; other statuses, and the entering side's word alone, are left out", async () => {
    const [row] = await rows(`SELECT id, status, validated_by, sport, winner, played_on::text AS played_on FROM match_results WHERE id = $1`, [r1]);
    const sides = await rows(`SELECT player_id, side FROM match_result_players WHERE result_id = $1 ORDER BY player_id`, [r1]);
    const facts = { id: row.id, clubId: 1, status: row.status, validatedBy: row.validated_by, sideA: sides.filter((s) => s.side === "a").map((s) => s.player_id), sideB: sides.filter((s) => s.side === "b").map((s) => s.player_id), playedOn: row.played_on, winner: row.winner };
    // Validated by the rules alone: it moves no rating until the other side confirms it (2.1).
    assert.equal(row.validated_by, "rules");
    assert.equal(verifyMatchResult(facts, row.sport).excluded, "not_confirmed_by_opponent");
    assert.equal(verifyMatchResult({ ...facts, validatedBy: "confirmed" }, row.sport).match?.id, `result:1:${r1}`);
    for (const status of ["entered", "disputed", "void"]) assert.ok(verifyMatchResult({ ...facts, status, validatedBy: "confirmed" }, row.sport).excluded, status);
  });

  test("the other side disputes a result: it is unvalidated until an admin settles it; the entering side can't dispute or confirm its own", async () => {
    await resetLimits();
    const before = await inboxes();
    assert.equal(said(await call("results.dispute", MIA, { id: r1, body: {} })), '409 {"error":"wrong_side"}');
    assert.equal(said(await call("results.confirm", MIA, { id: r1 })), '409 {"error":"wrong_side"}');
    assert.equal(said(await call("results.dispute", P5, { id: r1, body: {} })), '404 {"error":"not_found"}', "someone who didn't play");
    assert.equal(said(await call("results.dispute", ADAM, { id: r1, body: {} })), '404 {"error":"not_found"}', "an admin who didn't play settles it, never disputes it");
    const d = await call("results.dispute", PETE, { id: r1, body: { note: "  It was 21-17 in the third  " } });
    assert.equal(d.status, 200, said(d));
    assert.deepEqual({ status: d.json.result.status, validatedBy: d.json.result.validatedBy, note: d.json.result.disputeNote, canDispute: d.json.result.canDispute, canConfirm: d.json.result.canConfirm }, { status: "disputed", validatedBy: null, note: "It was 21-17 in the third", canDispute: false, canConfirm: false });
    // A repeat changes nothing, and tells nobody again.
    assert.equal((await call("results.dispute", PETE, { id: r1, body: {} })).status, 200);
    assert.equal(said(await call("results.confirm", PETE, { id: r1 })), '409 {"error":"disputed"}');
    assert.equal(said(await call("results.withdraw", MIA, { id: r1 })), '409 {"error":"disputed"}');
    assert.equal(verifyMatchResult({ id: r1, clubId: 1, status: "disputed", validatedBy: null, sideA: [MIA], sideB: [PETE], playedOn: "2026-12-04", winner: "a" }, "badminton").excluded, "disputed");
    // Told once each: the entering side (Mia) and the club's admins (Olivia, Adam); never the one who disputed.
    const after = await inboxes();
    const gained = Object.fromEntries([...after].map(([id, b]) => [id, b.length - (before.get(id)?.length ?? 0)]).filter(([, n]) => n !== 0));
    assert.deepEqual(gained, { [MIA]: 1, [OLIVIA]: 1, [ADAM]: 1 });
    assert.match(after.get(MIA)!.at(-1)!, /says the score is wrong\n21–15, 19–21, 30–29 is on hold until a club admin settles it\.\n\/c\/three-wolves\/open-matches\/\d+$/);
  });

  test("an admin settles it: only admins; validated as typed (by admin) or voided; the players but not the admin are told, once", async () => {
    const before = await inboxes();
    assert.equal(said(await call("results.resolve", MIA, { id: r1, body: { outcome: "validate" } })), '403 {"error":"forbidden"}');
    assert.equal(said(await call("results.resolve", PETE, { id: r1, body: { outcome: "void" } })), '403 {"error":"forbidden"}');
    assert.equal((await call("results.resolve", ADAM, { id: r1, body: { outcome: "maybe" } })).status, 400);
    const v = await call("results.resolve", ADAM, { id: r1, body: { outcome: "validate" } });
    assert.equal(v.status, 200, said(v));
    assert.deepEqual({ status: v.json.result.status, validatedBy: v.json.result.validatedBy }, { status: "validated", validatedBy: "admin" });
    assert.equal((await call("results.resolve", ADAM, { id: r1, body: { outcome: "validate" } })).status, 200, "settling twice changes nothing");
    const after = await inboxes();
    const gained = Object.fromEntries([...after].map(([id, b]) => [id, b.length - (before.get(id)?.length ?? 0)]).filter(([, n]) => n !== 0));
    assert.deepEqual(gained, { [MIA]: 1, [PETE]: 1 });
    // Voiding it frees the game for a new entry.
    const voided = await call("results.resolve", OLIVIA, { id: r1, body: { outcome: "void" } });
    assert.equal(voided.json.result.status, "void");
    assert.equal(said(await call("results.resolve", ADAM, { id: r1, body: { outcome: "validate" } })), '409 {"error":"void"}');
    assert.equal(said(await call("results.confirm", PETE, { id: r1 })), '409 {"error":"void"}');
    const again = await enter(PETE, g1, [[21, 17], [21, 19]]);
    assert.equal(again.status, 201, said(again));
    assert.equal(again.json.result.yourSide, "a", "side a is always the side of whoever entered it");
    assert.deepEqual((await rows(`SELECT status FROM match_results WHERE open_match_id = $1 ORDER BY id`, [g1])).map((r) => r.status), ["void", "validated"]);
  });

  test("with the default (no confirmation asked) the other side is told by the Inbox only; their confirm is a record, not a gate", async () => {
    const g = await game([P5, P6]);
    const before = await inboxes();
    const made = await enter(P5, g, [[21, 17], [21, 19]]);
    assert.equal(made.json.result.status, "validated");
    const after = await inboxes();
    const gained = Object.fromEntries([...after].map(([id, b]) => [id, b.length - (before.get(id)?.length ?? 0)]).filter(([, n]) => n !== 0));
    assert.deepEqual(gained, { [P6]: 1 });
    assert.match(after.get(P6)!.at(-1)!, /entered the score\n17–21, 19–21 is saved\. If it's wrong, open the game and dispute it\./, "the receiver's own points come first");
    const c = await call("results.confirm", P6, { id: made.json.result.id });
    assert.equal(c.status, 200, said(c));
    assert.deepEqual({ status: c.json.result.status, confirmed: c.json.result.confirmed }, { status: "validated", confirmed: true });
    assert.equal((await call("results.confirm", P6, { id: made.json.result.id })).status, 200, "a second confirm changes nothing");
    const done = await inboxes();
    assert.equal(done.get(P5)!.length - (after.get(P5)?.length ?? 0), 1, "the entering side is told once, of the first confirm only");
  });

  test("a club that asks for the other side's word: entered, then validated only when they confirm; withdrawing; the notices", async () => {
    await resetLimits();
    await setPolls({ requireResultConfirmation: true });
    try {
      const g = await game([MIA, PETE]);
      const before = await inboxes();
      assert.equal((await call("results.forMatch", MIA, { id: g })).json.entry.confirmationRequired, true);
      const made = await enter(MIA, g, [[21, 10], [21, 12]]);
      assert.equal(made.status, 201, said(made));
      const id = made.json.result.id;
      assert.deepEqual({ status: made.json.result.status, validatedBy: made.json.result.validatedBy, confirmationRequired: made.json.result.confirmationRequired, canWithdraw: made.json.result.canWithdraw, canConfirm: made.json.result.canConfirm }, { status: "entered", validatedBy: null, confirmationRequired: true, canWithdraw: true, canConfirm: false });
      assert.equal(verifyMatchResult({ id, clubId: 1, status: "entered", validatedBy: null, sideA: [MIA], sideB: [PETE], playedOn: "2026-12-04", winner: "a" }, "badminton").excluded, "not_confirmed_by_opponent");
      const told = await inboxes();
      assert.deepEqual(Object.fromEntries([...told].map(([k, b]) => [k, b.length - (before.get(k)?.length ?? 0)]).filter(([, n]) => n !== 0)), { [PETE]: 1 }, "only the other side");
      assert.match(told.get(PETE)!.at(-1)!, /entered the score\n10–21, 12–21\. Is it right\? Confirm it, or say it's wrong\.\n\/c\/three-wolves\/open-matches\/\d+$/, "the receiver's own points come first");
      // The entering side can't confirm; the other side confirms.
      assert.equal(said(await call("results.confirm", MIA, { id })), '409 {"error":"wrong_side"}');
      const c = await call("results.confirm", PETE, { id });
      assert.deepEqual({ status: c.json.result.status, validatedBy: c.json.result.validatedBy }, { status: "validated", validatedBy: "confirmed" });
      assert.equal((await call("results.confirm", PETE, { id })).status, 200);
      assert.equal(said(await call("results.withdraw", MIA, { id })), '409 {"error":"already_validated"}');
      const done = await inboxes();
      assert.equal(done.get(MIA)!.length - (before.get(MIA)?.length ?? 0), 1, "the entering side was told once that it counts");
      assert.match(done.get(MIA)!.at(-1)!, /confirmed the score\n21–10, 21–12 counts\./);
      assert.equal(done.get(PETE)!.length, told.get(PETE)!.length, "the one who confirmed is never told of it");

      // A mistyped score is withdrawn before anyone confirms; the other side is told it is off, and a new one can be entered.
      const g2 = await game([P9, P10]);
      const wrong = await enter(P9, g2, [[21, 5], [21, 5]]);
      assert.equal(said(await call("results.withdraw", P10, { id: wrong.json.result.id })), '409 {"error":"wrong_side"}');
      const w = await call("results.withdraw", P9, { id: wrong.json.result.id });
      assert.equal(w.json.result.status, "void");
      assert.equal((await call("results.withdraw", P9, { id: wrong.json.result.id })).status, 409, "a void result can't be withdrawn again");
      const afterW = await inboxes();
      assert.match(afterW.get(P10)!.at(-1)!, /took the score back\n5–21, 5–21 is off\./);
      assert.equal(said(await call("results.confirm", P10, { id: wrong.json.result.id })), '409 {"error":"void"}');
      assert.equal((await enter(P9, g2, [[21, 15], [21, 17]])).status, 201);
    } finally {
      await setPolls({});
    }
  });

  test("the notices: a score to confirm is a push (a response is needed); everything else is the Inbox only", async () => {
    await setPolls({ requireResultConfirmation: true });
    try {
      const g = await game([MIA, PETE, P5, P6]);
      const made = await enter(MIA, g, [[21, 10], [21, 12]], { partnerId: P5 });
      assert.equal(made.status, 201, said(made));
      const sql = { query: (text: string, params?: unknown[]) => admin.query(text, params) };
      const ev = { clubId: 1, clubSlug: "three-wolves", resultId: made.json.result.id };
      const notes = await resultNotices(sql, { type: "entered", ...ev, actorId: MIA }, { clubName: () => "Club" });
      const by = Object.fromEntries(notes.map((n) => [n.to, n.input]));
      assert.deepEqual(Object.keys(by).map(Number).sort((a, b) => a - b), [PETE, P5, P6], "the opponents and the partner, never the one who entered it");
      for (const o of [PETE, P6]) assert.deepEqual({ type: by[o].type, kind: by[o].kind, push: by[o].push }, { type: "resultConfirm", kind: "result", push: undefined }, "the other side: a push, it needs an answer");
      assert.deepEqual({ type: by[P5].type, push: by[P5].push }, { type: "resultSaved", push: false }, "the partner: Inbox only");
      assert.ok(Object.values(by).every((n) => n.path === `/c/three-wolves/open-matches/${g}`));
      // Disputes go to admins as a push (an admin has to settle it) and to the entering side as Inbox.
      const dn = await resultNotices(sql, { type: "disputed", ...ev, actorId: PETE }, { clubName: () => "Club" });
      const d = Object.fromEntries(dn.map((n) => [n.to, n.input]));
      assert.deepEqual(Object.keys(d).map(Number).sort((a, b) => a - b), [OLIVIA, ADAM, MIA, P5].sort((a, b) => a - b));
      assert.equal(d[MIA].push, false);
      assert.equal(d[ADAM].push, undefined);
      // Someone blocked either way with the actor, or suspended, is not told.
      await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [P6, MIA]);
      await admin.query(`INSERT INTO player_suspensions (player_id, action, scope, reason_code, created_by) VALUES ($1, 'suspend', 'social', 'spam', $2)`, [PETE, OLIVIA]);
      try {
        const n2 = await resultNotices(sql, { type: "entered", ...ev, actorId: MIA }, { clubName: () => "Club" });
        assert.deepEqual(n2.map((n) => n.to).sort((a, b) => a - b), [P5]);
      } finally {
        await admin.query(`DELETE FROM user_blocks WHERE blocker_id = $1`, [P6]);
        await admin.query(`DELETE FROM player_suspensions WHERE player_id = $1`, [PETE]);
      }
      // A confirmation tells the entering side (and nobody else); someone who has left the club is not told.
      const n3 = await resultNotices(sql, { type: "confirmed", ...ev, actorId: PETE }, { clubName: () => "Club" });
      assert.deepEqual(n3.map((n) => n.to).sort((a, b) => a - b), [MIA, P5]);
      assert.ok(n3.every((n) => n.input.push === false));
      await admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1`, [P5]);
      try {
        const n4 = await resultNotices(sql, { type: "confirmed", ...ev, actorId: PETE }, { clubName: () => "Club" });
        assert.deepEqual(n4.map((n) => n.to), [MIA]);
      } finally {
        await admin.query(`UPDATE club_members SET status = 'active' WHERE user_id = $1`, [P5]);
      }
    } finally {
      await setPolls({});
    }
  });

  test("doubles: the person entering names their partner; the rest are the opponents; wrong partners and odd-sized games are refused", async () => {
    await resetLimits();
    const g = await game([MIA, PETE, P5, P6]);
    assert.equal((await call("results.forMatch", MIA, { id: g })).json.entry.discipline, "doubles");
    assert.equal(said(await enter(MIA, g, [[21, 10], [21, 10]])), '400 {"error":"partner_required"}');
    assert.equal(said(await enter(MIA, g, [[21, 10], [21, 10]], { partnerId: MIA })), '400 {"error":"partner_invalid"}');
    assert.equal(said(await enter(MIA, g, [[21, 10], [21, 10]], { partnerId: P9 })), '400 {"error":"partner_invalid"}');
    const ok = await enter(PETE, g, [[18, 21], [21, 19], [21, 17]], { partnerId: P6 });
    assert.equal(ok.status, 201, said(ok));
    assert.equal(ok.json.result.discipline, "doubles");
    assert.deepEqual(await rows(`SELECT player_id, side FROM match_result_players WHERE result_id = $1 ORDER BY side, player_id`, [ok.json.result.id]), [
      { player_id: PETE, side: "a" }, { player_id: P6, side: "a" }, { player_id: MIA, side: "b" }, { player_id: P5, side: "b" },
    ]);
    // Singles takes no partner; three or five in a game can't be one result.
    const s = await game([P9, P10]);
    assert.equal(said(await enter(P9, s, [[21, 10], [21, 10]], { partnerId: P10 })), '400 {"error":"partner_invalid"}');
    const odd = await game([TAMA, P9, P10]);
    assert.equal((await call("results.forMatch", TAMA, { id: odd })).json.blocked, "players_invalid");
    assert.equal(said(await enter(TAMA, odd, [[21, 10], [21, 10]])), '400 {"error":"players_invalid"}');
  });

  test("someone who has left the club can't be put on a result; nobody suspended can enter one", async () => {
    await resetLimits();
    const g = await game([P9, P10]);
    await admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1`, [P10]);
    try {
      assert.equal((await call("results.forMatch", P9, { id: g })).json.blocked, "players_invalid");
      assert.equal(said(await enter(P9, g, [[21, 10], [21, 10]])), '400 {"error":"players_invalid"}');
    } finally {
      await admin.query(`UPDATE club_members SET status = 'active' WHERE user_id = $1`, [P10]);
    }
    await admin.query(`INSERT INTO player_suspensions (player_id, action, scope, reason_code, created_by) VALUES ($1, 'suspend', 'social', 'spam', $2)`, [P9, OLIVIA]);
    try {
      assert.equal(said(await enter(P9, g, [[21, 10], [21, 10]])), '403 {"error":"suspended"}');
    } finally {
      await admin.query(`DELETE FROM player_suspensions WHERE player_id = $1`, [P9]);
    }
    assert.equal((await enter(P9, g, [[21, 10], [21, 10]])).status, 201);
  });

  test("the club's own rules: games to 15 by default, best of one; the sport's other usual rules can still be picked", async () => {
    await resetLimits();
    await setPolls({ scoring: { target: 15, cap: 21, bestOf: 1 } });
    try {
      const g = await game([TAMA, P10]);
      const e = (await call("results.forMatch", TAMA, { id: g })).json.entry;
      assert.deepEqual(e.defaults, { target: 15, winBy: 2, cap: 21, bestOf: 1 });
      assert.deepEqual(e.choices.targets.map((t: { target: number }) => t.target), [15, 21]);
      // To 15: 21-10 is not a score; 15-10 and 16-14 and 21-20 are.
      assert.match(String((await enter(TAMA, g, [[21, 10]])).json.message), /ended_earlier/);
      assert.match(String((await enter(TAMA, g, [[15, 14]])).json.message), /need_two_clear/);
      assert.match(String((await enter(TAMA, g, [[15, 10], [15, 10]])).json.message), /too_many_games/);
      const ok = await enter(TAMA, g, [[16, 14]]);
      assert.equal(ok.status, 201, said(ok));
      assert.deepEqual(ok.json.result.rules, { target: 15, winBy: 2, cap: 21, bestOf: 1 });
      // The same club still lets a person play to 21 when they say so, best of three.
      const g2 = await game([TAMA, P10]);
      const picked = await enter(TAMA, g2, [[21, 15], [15, 21], [22, 20]], { target: 21, bestOf: 3 });
      assert.equal(picked.status, 201, said(picked));
      assert.deepEqual(picked.json.result.rules, { target: 21, winBy: 2, cap: 30, bestOf: 3 });
      // Best of five.
      const g3 = await game([TAMA, P10]);
      assert.equal((await enter(TAMA, g3, [[21, 15], [21, 15], [21, 15]], { target: 21, bestOf: 5 })).status, 201);
    } finally {
      await setPolls({});
    }
  });

  test("a club with no sport that has a scoring pack can't record results (no_rules); a club's nonsense setting falls back to the sport's rules", async () => {
    await resetLimits();
    await setPolls({ scoring: { target: 21, cap: 10 } });
    const g = await game([MIA, PETE]);
    assert.deepEqual((await call("results.forMatch", MIA, { id: g })).json.entry.defaults, { target: 21, winBy: 2, cap: 30, bestOf: 3 });
    await setPolls({});
    const original = (await rows(`SELECT sports FROM tenants WHERE id = 1`))[0].sports as string[];
    await admin.query(`UPDATE tenants SET sports = ARRAY['curling']::text[] WHERE id = 1`);
    try {
      assert.equal((await call("results.forMatch", MIA, { id: g })).json.blocked, "no_rules");
      assert.equal(said(await enter(MIA, g, [[21, 10], [21, 10]])), '400 {"error":"no_rules"}');
    } finally {
      await admin.query(`UPDATE tenants SET sports = $1::text[] WHERE id = 1`, [original]);
    }
  });

  test("two people entering the same game at once: one result stands, the other is told it exists", async () => {
    await resetLimits();
    const g = await game([MIA, PETE]);
    const [a, b] = await Promise.all([enter(MIA, g, [[21, 10], [21, 12]]), enter(PETE, g, [[21, 8], [21, 9]])]);
    assert.deepEqual([a.status, b.status].sort(), [201, 409]);
    assert.equal((await rows(`SELECT 1 FROM match_results WHERE open_match_id = $1 AND status <> 'void'`, [g])).length, 1);
    assert.equal((await rows(`SELECT 1 FROM match_result_players mp JOIN match_results r ON r.id = mp.result_id WHERE r.open_match_id = $1`, [g])).length, 2, "the loser left no half-written players behind");
  });

  test("a confirm and a dispute at the same moment: exactly one wins, and the row says which", async () => {
    await resetLimits();
    await setPolls({ requireResultConfirmation: true });
    try {
      const g = await game([MIA, PETE]);
      const id = (await enter(MIA, g, [[21, 10], [21, 12]])).json.result.id;
      const [c, d] = await Promise.all([call("results.confirm", PETE, { id }), call("results.dispute", PETE, { id, body: {} })]);
      const [row] = await rows(`SELECT status, validated_by, confirmed_by, disputed_by FROM match_results WHERE id = $1`, [id]);
      // Whichever order they land in, the dispute stands: a confirm first lets a dispute follow (a validated result can
      // still be disputed), a dispute first refuses the confirm. Never a validated result that someone disputed.
      assert.deepEqual({ status: row.status, validated_by: row.validated_by, disputed_by: row.disputed_by, dispute: d.status }, { status: "disputed", validated_by: null, disputed_by: PETE, dispute: 200 });
      assert.ok([200, 409].includes(c.status), `confirm answered ${c.status}`);
    } finally {
      await setPolls({});
    }
  });

  test("the database refuses what the rules would: a status the table doesn't know, a validated result that says nothing of how, a third game won", async () => {
    const g = await game([MIA, PETE]);
    const insert = (over: Record<string, string>) => {
      const cols: Record<string, string> = { tenant_id: "1", open_match_id: String(g), sport: "'badminton'", discipline: "'singles'", rules: `'{}'::jsonb`, games: `'[[21,1],[21,1]]'::jsonb`, games_a: "2", games_b: "0", winner: "'a'", played_on: "current_date", status: "'entered'", confirmation_required: "false", entered_by: String(MIA), ...over };
      return admin.query(`INSERT INTO match_results (${Object.keys(cols).join(", ")}) VALUES (${Object.values(cols).join(", ")})`);
    };
    await assert.rejects(insert({ status: "'maybe'" }), /match_results_status_check/);
    await assert.rejects(insert({ status: "'validated'" }), /match_results_validated_check/);
    await assert.rejects(insert({ games_a: "4" }), /match_results_games_won_check/);
    await assert.rejects(insert({ games: `'[]'::jsonb` }), /match_results_games_check/);
    await assert.rejects(insert({ winner: "'draw'" }), /match_results_winner_check/);
    await assert.rejects(insert({ open_match_id: "999999" }), /match_results_match_in_club_fkey/);
  });
});
