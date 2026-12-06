// The pairs ladder's HOLIDAY PAUSE and SEASON RESET (module `polls`, migration 0067):
// the store (lib/ladder/store.ts), the notices (lib/ladder/notify.ts) and the
// `ladder.pause` endpoint (days 0 ends a pause) through their real route files
// and the real wrapper, on a real Postgres. Made-up people only (the golden seed).
// The rules themselves (the pure functions) are tested in ladder.test.ts.
//
// The proofs: a pair pauses for up to 21 days, twice in a rolling 12 months (counted
// by the two players, so a new pair of the same two does not reset it); while paused
// nobody can challenge it and it cannot challenge; pausing cancels its pending
// challenges (only after the person confirms; the other pair is told why; nobody moves,
// no points) and is refused while a challenge is accepted; the place is kept; the
// sweep ignores a paused pair and ends a pause that ran out; an early end or a run-out
// pause leaves 3 days in which nobody can challenge the pair; everyone sees the pause.
// The season ends only when asked: the final table is saved, points go to zero, places
// are kept, everyone on the ladder is told once, a second tap on a stale page is
// refused, and what is won afterwards counts again.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets DATA_GUARD_REQUIRE_DB=1.
import { describe, before, after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import { migrate } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `ladder_ps_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;
const DAY = 86_400_000;

test("the pause endpoint is a signed-in POST of the polls module, with a route file", () => {
  for (const id of ["ladder.pause"]) {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    assert.ok(e, id);
    assert.deepEqual([e.auth, e.scope, e.module, e.method], ["session", "club", "polls", "POST"], id);
    assert.ok(existsSync(routeFile(e)), `${id}: no route file`);
  }
});

describe("the ladder's pause and season on Postgres", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let store: typeof import("../lib/ladder/store.ts");
  let notify: typeof import("../lib/ladder/notify.ts");
  type Event = import("../lib/ladder/store.ts").LadderEvent;
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const [OLIVIA, ADAM, MIA, PETE, P5, P6, P9, P10, P11, P12, P13, P8, TAMA] = [1, 2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 8, 7];
  const PLAYERS = [OLIVIA, ADAM, MIA, PETE, P5, P6, P9, P10, P11, P12, P13, P8, TAMA];
  const tokens = new Map<number, string>();
  const said = (r: { status: number; json: unknown }) => `${r.status} ${JSON.stringify(r.json)}`;
  const sql = () => database.sql as unknown as import("../lib/ladder/store.ts").Pool & import("../lib/ladder/store.ts").Db;
  const NOW = new Date();
  const later = (days: number) => new Date(NOW.getTime() + days * DAY);

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function call(id: string, playerId: number, o: { id?: number; body?: unknown } = {}) {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    const mod = (await import(routeFile(e))) as Record<string, Handler>;
    const params: Record<string, string> = { club: "three-wolves", ...(e.path.includes("{id}") ? { id: String(o.id) } : {}) };
    const p = e.path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(params[k]));
    const headers: Record<string, string> = { authorization: `Bearer ${tokens.get(playerId)}` };
    const init: RequestInit = { method: e.method, headers };
    if (e.method === "POST") {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(o.body ?? {});
    }
    const r = await mod[e.method](new Request(`http://localhost/api/v1/app${p}`, init), { params: Promise.resolve(params) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: r.status, json: (await r.json()) as Record<string, any> };
  }
  const resetLimits = () => admin.query(`DELETE FROM rate_limits`);
  const view = (playerId: number, now = new Date()) => store.loadLadder(sql(), 1, { playerId, admin: false }, now);
  const row = async (table: string, id: number) => (await admin.query(`SELECT * FROM ${table} WHERE id = $1`, [id])).rows[0];
  const position = async (pairId: number) => Number((await admin.query(`SELECT position FROM ladder_pairs WHERE id = $1`, [pairId])).rows[0].position);
  async function makePair(a: number, b: number) {
    const made = await store.proposePair(sql(), 1, a, { partnerId: b });
    assert.ok(made.ok, JSON.stringify(made));
    assert.ok((await store.answerPair(sql(), 1, b, made.value.pairId, true)).ok);
    return made.value.pairId;
  }
  async function validatedResult(openMatchId: number, a: number[], b: number[], winner: "a" | "b") {
    const made = (
      await admin.query(
        `INSERT INTO match_results (tenant_id, open_match_id, sport, discipline, rules, games, games_a, games_b, winner, played_on, status, confirmation_required, validated_by, validated_at, entered_by)
         VALUES (1, $1, 'badminton', 'doubles', '{"sport":"badminton"}', $2, $3, $4, $5, CURRENT_DATE, 'validated', FALSE, 'rules', now(), $6) RETURNING id`,
        [openMatchId, JSON.stringify([winner === "a" ? [21, 15] : [15, 21]]), winner === "a" ? 1 : 0, winner === "a" ? 0 : 1, winner, a[0]],
      )
    ).rows[0];
    for (const p of a) await admin.query(`INSERT INTO match_result_players (tenant_id, result_id, player_id, side) VALUES (1, $1, $2, 'a')`, [made.id, p]);
    for (const p of b) await admin.query(`INSERT INTO match_result_players (tenant_id, result_id, player_id, side) VALUES (1, $1, $2, 'b')`, [made.id, p]);
    return Number(made.id);
  }
  async function toldAll(events: Event[]) {
    const sent: { to: number; kind: string; type: string | undefined; push: boolean | undefined; title: string; body: string }[] = [];
    for (const e of events) await notify.tellAboutLadder(sql(), { ...e, clubId: 1, clubSlug: "three-wolves" }, { notify: async (to, i) => void sent.push({ to, kind: i.kind, type: i.type, push: i.push, title: i.title, body: i.body }), clubName: () => "Three Wolves" });
    return sent.sort((a, b) => a.to - b.to);
  }
  const ok = <T extends { ok: boolean }>(r: T) => {
    assert.ok(r.ok, JSON.stringify(r));
    return r as Extract<T, { ok: true }>;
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
    await admin.query(SEED);
    for (const id of PLAYERS) {
      const token = `ladderps-${process.pid}-${id}`;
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
    store = await import("../lib/ladder/store.ts");
    notify = await import("../lib/ladder/notify.ts");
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

  // Five pairs: A (Mia, Pete) 1st, B (5, 6) 2nd, C (9, 10) 3rd, D (11, 12) 4th, E (13, 8) 5th.
  let A = 0, B = 0, C = 0, D = 0, E = 0;
  test("setup: five pairs on the ladder", async () => {
    A = await makePair(MIA, PETE);
    B = await makePair(P5, P6);
    C = await makePair(P9, P10);
    D = await makePair(P11, P12);
    E = await makePair(P13, P8);
    assert.deepEqual(await Promise.all([A, B, C, D, E].map(position)), [1, 2, 3, 4, 5]);
  });

  test("a pair pauses through the API: everyone sees the badge and the return date, the place is kept, the partner is told", async () => {
    await resetLimits();
    const before = await call("ladder.get", MIA);
    assert.deepEqual(before.json.me.pause, { maxDays: 21, left: 2, nextAt: null, pending: 0, blocked: null });
    // A person outside the pair cannot pause it; the length is 1 to 21 days.
    assert.equal(said(await call("ladder.pause", P5, { id: A, body: { days: 5 } })), '403 {"error":"forbidden"}');
    assert.equal((await call("ladder.pause", MIA, { id: A, body: { days: 22 } })).status, 400);
    assert.equal((await call("ladder.pause", MIA, { id: A, body: { days: -1 } })).status, 400);
    const r = await call("ladder.pause", MIA, { id: A, body: { days: 5 } });
    assert.equal(r.status, 200, said(r));
    assert.ok(r.json.me.pair.pausedUntil, "the pair says it is paused");
    const until = new Date(r.json.me.pair.pausedUntil).getTime();
    assert.ok(Math.abs(until - (Date.now() + 5 * DAY)) < 60_000, "five days from now");
    assert.equal(r.json.me.pause.blocked, "already_paused");
    assert.equal(r.json.me.pause.left, 1);
    assert.equal(r.json.rules.pauseMaxDays, 21);
    // Everyone in the club sees the badge; the place is kept.
    const other = await call("ladder.get", P5);
    const a = other.json.pairs.find((p: { id: number }) => p.id === A);
    assert.equal(a.pausedUntil, r.json.me.pair.pausedUntil);
    assert.equal(a.position, 1);
    assert.equal(a.canChallenge, false, "nobody can challenge a paused pair");
    assert.equal(other.json.pairs.find((p: { id: number }) => p.id === B).pausedUntil, null);
    // Starting twice is refused; the pair's partner can end it, the stranger cannot.
    assert.equal(said(await call("ladder.pause", PETE, { id: A, body: { days: 3 } })), '409 {"error":"already_paused"}');
    assert.equal(said(await call("ladder.pause", P5, { id: A, body: { days: 0 } })), '403 {"error":"forbidden"}');
    // The partner is told; the person who did it is not.
    const sent = await toldAll([{ type: "pairPaused", pairId: A, actorId: MIA, until: new Date(until).toISOString() }]);
    assert.deepEqual(sent.map((s) => [s.to, s.type, s.push]), [[PETE, "ladderPair", false]]);
    assert.match(sent[0].title, /paused your ladder pair until/);
  });

  test("while paused: the pair cannot challenge, nobody can challenge it, and neither is a way round the rule", async () => {
    // A is first, so a challenge from B reaches it by the ladder's rule: only the pause stops it.
    assert.equal(said(await call("ladder.challengeCreate", P5, { body: { defenderPairId: A } })), '409 {"error":"defender_paused"}');
    const b = await view(P5);
    assert.equal(b.pairs.find((p) => p.id === A)!.canChallenge, false);
    // The paused pair itself cannot challenge (A is first so nobody is above: test with B paused below).
    const b2 = await store.startPause(sql(), 1, P5, B, { days: 2 }, NOW);
    assert.ok(b2.ok, JSON.stringify(b2));
    const out = await store.issueChallenge(sql(), 1, P5, A, NOW);
    assert.equal(!out.ok && out.code, "paused", "a paused pair cannot challenge");
    const outBoard = await view(P5);
    assert.ok(outBoard.pairs.every((p) => !p.canChallenge), "no Challenge button while paused");
    assert.ok((await store.endPause(sql(), 1, P5, B, NOW)).ok);
    await admin.query(`UPDATE ladder_pairs SET protected_until = NULL WHERE id = $1`, [B]);
  });

  test("ending early: the pair is back at once, the partner is told, and nobody can challenge it for 3 days (it can challenge at once)", async () => {
    const t0 = later(1);
    const ended = await store.endPause(sql(), 1, PETE, A, t0);
    assert.ok(ended.ok && ended.value.changed, JSON.stringify(ended));
    const open = await row("ladder_pauses", Number((await admin.query(`SELECT id FROM ladder_pauses WHERE pair_id = $1 ORDER BY id DESC LIMIT 1`, [A])).rows[0].id));
    assert.equal(new Date(open.ended_at).toISOString(), t0.toISOString());
    assert.equal(Number(open.ended_by), PETE);
    const pair = await row("ladder_pairs", A);
    assert.equal(pair.paused_until, null);
    assert.equal(new Date(pair.protected_until).getTime(), t0.getTime() + 3 * DAY);
    // Ending again changes nothing.
    const twice = await store.endPause(sql(), 1, PETE, A, t0);
    assert.ok(twice.ok && twice.value.changed === false);
    const sent = await toldAll(ended.value.events);
    assert.deepEqual(sent.map((s) => s.to), [MIA], "the partner, not the person who ended it");
    assert.match(sent[0].body, /3 days/);
    // Inside the 3 days nobody can challenge A; after them, they can.
    const inGrace = await store.issueChallenge(sql(), 1, P5, A, later(2));
    assert.equal(!inGrace.ok && inGrace.code, "defender_resting");
    const board = await view(P5, later(2));
    assert.equal(board.pairs.find((p) => p.id === A)!.protectedUntil, pair.protected_until === null ? null : new Date(pair.protected_until).toISOString());
    assert.equal(board.pairs.find((p) => p.id === A)!.canChallenge, false);
    const after = await view(P5, later(4.01));
    assert.equal(after.pairs.find((p) => p.id === A)!.canChallenge, true);
    assert.equal(after.pairs.find((p) => p.id === A)!.protectedUntil, null);
  });

  test("twice in 12 months, counted by the two players: a third pause is refused, a new pair of the same two does not reset it, and it frees up after a year", async () => {
    // One pause was started (A, above). A second is allowed; a third in the same year is not.
    const t1 = later(10);
    ok(await store.startPause(sql(), 1, MIA, A, { days: 21 }, t1));
    ok(await store.endPause(sql(), 1, MIA, A, later(11)));
    const third = await store.startPause(sql(), 1, MIA, A, { days: 3 }, later(12));
    assert.equal(!third.ok && third.code, "limit");
    const info = (await view(MIA, later(12))).me!.pause!;
    assert.deepEqual([info.left, info.blocked], [0, "limit"]);
    assert.ok(info.nextAt && new Date(info.nextAt).getTime() > later(300).getTime(), "it says when the next one can start");
    // The same two players as a new pair: the count follows the players.
    assert.ok((await store.leavePair(sql(), 1, { playerId: MIA, admin: false }, A)).ok);
    const A2 = await makePair(MIA, PETE);
    const again = await store.startPause(sql(), 1, MIA, A2, { days: 3 }, later(13));
    assert.equal(!again.ok && again.code, "limit", "a new pair of the same two players does not reset the count");
    // A year after the first pause started, one is free again (rolling window).
    const inAYear = new Date(NOW.getTime() + 366 * DAY);
    const free = await store.startPause(sql(), 1, MIA, A2, { days: 3 }, inAYear);
    assert.ok(free.ok, JSON.stringify(free));
    assert.ok((await store.endPause(sql(), 1, MIA, A2, inAYear)).ok);
    A = A2;
    await admin.query(`UPDATE ladder_pairs SET protected_until = NULL WHERE id = $1`, [A]);
    await admin.query(`DELETE FROM ladder_pauses WHERE pair_id IN (SELECT id FROM ladder_pairs WHERE player_a = $1 AND player_b = $2)`, [MIA, PETE]).catch(() => undefined);
  });

  test("a pending challenge is cancelled by pausing, but only once the person confirms; the other pair is told why; nobody moves, no points", async () => {
    // D (4th) challenges C (3rd). C pauses.
    const places = await Promise.all([C, D].map(position));
    const made = ok(await store.issueChallenge(sql(), 1, P11, C, NOW));
    const cid = made.value.challengeId;
    // The form tells the person first: 1 pending challenge would be cancelled.
    assert.equal((await view(P9)).me!.pause!.pending, 1);
    const unconfirmed = await call("ladder.pause", P9, { id: C, body: { days: 7 } });
    assert.equal(said(unconfirmed), '409 {"error":"confirm_cancel"}');
    assert.equal((await row("ladder_challenges", cid)).status, "pending", "nothing changed without the confirmation");
    assert.equal((await row("ladder_pairs", C)).paused_until, null);
    const confirmed = await call("ladder.pause", P9, { id: C, body: { days: 7, confirmCancel: true } });
    assert.equal(confirmed.status, 200, said(confirmed));
    const ch = await row("ladder_challenges", cid);
    assert.deepEqual([ch.status, ch.swapped, ch.bonus, ch.winner_pair_id, ch.forfeit], ["cancelled", false, 0, null, false]);
    assert.ok(ch.settled_at, "it is closed");
    assert.deepEqual(await Promise.all([C, D].map(position)), places, "nobody moves");
    assert.equal((await row("ladder_pauses", Number((await admin.query(`SELECT max(id) AS id FROM ladder_pauses WHERE pair_id = $1`, [C])).rows[0].id))).cancelled_challenges, 1);
    // Who is told: D (the other pair) with the reason; C's partner of the pause itself; the person who paused nobody.
    const events = [
      { type: "pairPaused", pairId: C, actorId: P9, until: new Date(confirmed.json.me.pair.pausedUntil).toISOString() },
      { type: "challengeCancelled", challengeId: cid, actorId: P9, why: "paused", pausedPairId: C },
    ] as Event[];
    const sent = await toldAll(events);
    assert.deepEqual(sent.map((s) => s.to), [P10, P11, P12], "the paused pair's partner and the OTHER pair; not the person who paused");
    const toD = sent.filter((s) => s.to === P11 || s.to === P12);
    assert.ok(toD.every((s) => s.type === "ladderChallenge" && s.push === false && /on a holiday pause/.test(s.title)));
    assert.match(toD[0].body, /Nobody moves and nobody gets points/);
    assert.match(toD[0].body, /paused their ladder place until/);
    // D is free again and can challenge another pair right away.
    const next = await store.issueChallenge(sql(), 1, P11, B, NOW);
    assert.ok(next.ok, JSON.stringify(next));
    assert.ok((await store.cancelChallenge(sql(), 1, { playerId: ADAM, admin: true }, next.value.challengeId)).ok);
    assert.ok((await store.endPause(sql(), 1, P9, C, NOW)).ok);
    await admin.query(`UPDATE ladder_pairs SET protected_until = NULL WHERE id = $1`, [C]);
  });

  test("a pair in an accepted challenge cannot pause until it ends", async () => {
    const made = ok(await store.issueChallenge(sql(), 1, P13, D, NOW));
    assert.ok((await store.answerChallenge(sql(), 1, P11, made.value.challengeId, true, NOW)).ok);
    for (const [who, pair] of [[P13, E], [P11, D]] as const) {
      const r = await store.startPause(sql(), 1, who, pair, { days: 5, confirmCancel: true }, NOW);
      assert.equal(!r.ok && r.code, "has_accepted");
    }
    assert.equal((await view(P13)).me!.pause!.blocked, "has_accepted");
    assert.ok((await store.cancelChallenge(sql(), 1, { playerId: ADAM, admin: true }, made.value.challengeId)).ok);
    assert.equal((await view(P13)).me!.pause!.blocked, null);
  });

  test("the nightly sweep ignores a paused pair, ends a pause that ran out, tells the pair and tidies the record; a second run does nothing", async () => {
    // A challenge row that would lapse (its answer date has passed) but whose defender is paused: the sweep leaves it.
    const made = ok(await store.issueChallenge(sql(), 1, P13, D, new Date(NOW.getTime() - 9 * DAY)));
    const cid = made.value.challengeId;
    await admin.query(`UPDATE ladder_pairs SET paused_until = $2, protected_until = $3 WHERE id = $1`, [D, later(5).toISOString(), later(8).toISOString()]);
    await admin.query(`INSERT INTO ladder_pauses (tenant_id, pair_id, started_by, started_at, until_at) VALUES (1, $1, $2, $3, $4)`, [D, P11, NOW.toISOString(), later(5).toISOString()]);
    const swept = await store.sweepLadder(sql(), 1, NOW);
    assert.deepEqual(swept.events.filter((e) => e.type === "challengeLapsed"), [], "a paused pair's challenge does not lapse");
    assert.equal((await row("ladder_challenges", cid)).status, "pending");
    // (That challenge only exists by hand: pausing cancels pending ones. Close it so it does not lapse, and move places, once the pause is over.)
    await admin.query(`UPDATE ladder_challenges SET status = 'cancelled', settled_at = now() WHERE id = $1`, [cid]);
    // The pause runs out: back on the clock; the sweep closes the record and tells both players once.
    const night = later(5.5);
    const swept2 = await store.sweepLadder(sql(), 1, night);
    const ended = swept2.events.filter((e) => e.type === "pauseEnded");
    assert.deepEqual(ended, [{ type: "pauseEnded", pairId: D, actorId: 0, early: false }]);
    assert.equal((await row("ladder_pairs", D)).paused_until, null);
    const rec = (await admin.query(`SELECT ended_at, ended_by, until_at FROM ladder_pauses WHERE pair_id = $1 ORDER BY id DESC LIMIT 1`, [D])).rows[0];
    assert.equal(new Date(rec.ended_at).getTime(), new Date(rec.until_at).getTime(), "it ended on its date");
    assert.equal(rec.ended_by, null);
    const sent = await toldAll(ended);
    assert.deepEqual(sent.map((s) => s.to), [P11, P12], "both players, the system's notice");
    assert.match(sent[0].title, /pause is over/);
    assert.equal((await store.sweepLadder(sql(), 1, night)).events.filter((e) => e.type === "pauseEnded").length, 0, "a second run does nothing");
    await admin.query(`UPDATE ladder_pairs SET protected_until = NULL WHERE id = $1`, [D]);
  });

  test("a pause is judged by the clock: after its end the pair is back and (in its grace) unchallengeable, even before the nightly job runs", async () => {
    const t = new Date(NOW.getTime() + 400 * DAY);
    const started = ok(await store.startPause(sql(), 1, P13, E, { days: 2 }, t));
    void started;
    const mid = await view(P5, new Date(t.getTime() + DAY));
    assert.notEqual(mid.pairs.find((p) => p.id === E)!.pausedUntil, null);
    const lapsed = await view(P5, new Date(t.getTime() + 2 * DAY + 1000));
    const e = lapsed.pairs.find((p) => p.id === E)!;
    assert.equal(e.pausedUntil, null, "the date has passed");
    assert.notEqual(e.protectedUntil, null, "still in its 3 days of grace");
    assert.equal((await view(P13, new Date(t.getTime() + 2 * DAY + 1000))).me!.pause!.blocked, null, "it may pause again (limits apart)");
    await admin.query(`UPDATE ladder_pairs SET paused_until = NULL, protected_until = NULL WHERE id = $1`, [E]);
    await admin.query(`UPDATE ladder_pauses SET ended_at = started_at WHERE pair_id = $1 AND ended_at IS NULL`, [E]);
  });

  test("a paused pair that leaves the ladder closes its pause record", async () => {
    const t = later(500);
    ok(await store.startPause(sql(), 1, P5, B, { days: 4 }, t));
    assert.ok((await store.leavePair(sql(), 1, { playerId: P5, admin: false }, B)).ok);
    const left = await row("ladder_pairs", B);
    assert.deepEqual([left.status, left.paused_until, left.protected_until], ["retired", null, null]);
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM ladder_pauses WHERE pair_id = $1 AND ended_at IS NULL`, [B])).rows[0].n, 0);
    B = await makePair(P5, P6);
  });

  // ── The season ──────────────────────────────────────────────────────────────
  /** A played win for `challengerPlayers` over the pair above (adds ladder points). */
  async function playedWin(challenger: [number, number], defender: [number, number], defenderPair: number) {
    const made = ok(await store.issueChallenge(sql(), 1, challenger[0], defenderPair, later(900)));
    assert.ok((await store.answerChallenge(sql(), 1, defender[0], made.value.challengeId, true, later(900))).ok);
    const ch = await row("ladder_challenges", made.value.challengeId);
    const result = await validatedResult(ch.open_match_id, challenger, defender, "a");
    assert.equal((await store.settleAfterResult(sql(), 1, result)).changed, true);
    return made.value.challengeId;
  }
  const standings = async (viewerId = OLIVIA) => (await view(viewerId)).pairs.map((p) => ({ id: p.id, position: p.position, points: p.points, wins: p.wins }));

  test("points come from played wins; the season is ended only on request, with a final table saved and places kept", async () => {
    // Make sure nobody is paused or resting (earlier tests), then play two challenges the challenger wins.
    await admin.query(`UPDATE ladder_pairs SET paused_until = NULL, protected_until = NULL`);
    const order = (await admin.query(`SELECT id, player_a, player_b, position FROM ladder_pairs WHERE status = 'active' ORDER BY position`)).rows;
    const [p1, p2, p3] = order;
    // The 3rd pair beats the 2nd (swap), then the new 2nd... keep it simple: 3rd beats 2nd; 2nd (now) beats 1st.
    await playedWin([Number(p3.player_a), Number(p3.player_b)], [Number(p2.player_a), Number(p2.player_b)], Number(p2.id));
    const before = await standings();
    const winner = before.find((p) => p.id === Number(p3.id))!;
    assert.deepEqual([winner.position, winner.points], [2, 10], "the 3rd pair took 2nd place and 10 points");
    // Nothing ended the season by itself (the nightly sweep ran above, repeatedly).
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM ladder_seasons`)).rows[0].n, 0);
    assert.equal((await view(OLIVIA)).lastSeason, null);

    // The admin ends the season (from a page that showed no earlier season).
    const ended = await store.endSeason(sql(), 1, ADAM, null);
    assert.ok(ended.ok, JSON.stringify(ended));
    const seasonId = ended.value.seasonId;
    assert.deepEqual(ended.value.events, [{ type: "seasonEnded", seasonId, actorId: 0 }]);
    // The final table: each active pair's position and points at that moment.
    const saved = (await admin.query(`SELECT pair_id, position, points FROM ladder_season_results WHERE season_id = $1 ORDER BY position`, [seasonId])).rows;
    assert.deepEqual(
      saved.map((r) => [Number(r.pair_id), r.position, r.points]),
      before.map((p) => [p.id, p.position, p.points]),
    );
    // Points are zero for everyone; places are kept; the record of wins is not rewritten.
    const after = await standings();
    assert.deepEqual(after.map((p) => [p.id, p.position, p.points]), before.map((p) => [p.id, p.position, 0]));
    assert.equal(after.find((p) => p.id === Number(p3.id))!.wins, 1, "wins and losses are the pair's record: only points reset");
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM ladder_challenges WHERE status = 'played' AND bonus = 10`)).rows[0].n, 1, "no challenge was changed or deleted");
    void p1;
  });

  test("everyone on the final table is told once where they finished; the admin who ended it is told too if they play", async () => {
    const season = Number((await admin.query(`SELECT max(id) AS id FROM ladder_seasons`)).rows[0].id);
    const sent = await toldAll([{ type: "seasonEnded", seasonId: season, actorId: 0 }]);
    const lines = (await admin.query(`SELECT r.position, r.points, lp.player_a, lp.player_b FROM ladder_season_results r JOIN ladder_pairs lp ON lp.id = r.pair_id WHERE r.season_id = $1`, [season])).rows;
    assert.equal(sent.length, lines.length * 2, "both players of every pair");
    assert.ok(sent.every((s) => s.kind === "result" && s.type === "ladderResult" && s.push === false));
    for (const l of lines) {
      const mine = sent.filter((s) => [Number(l.player_a), Number(l.player_b)].includes(s.to));
      assert.equal(mine.length, 2);
      assert.equal(mine[0].title, `The season ended: you finished #${l.position} with ${l.points} ${l.points === 1 ? "point" : "points"}`);
      assert.match(mine[0].body, /Points are back to zero; places are kept/);
    }
  });

  test("a stale page or a second tap cannot end the season again; an empty ladder has nothing to save; the final table shows to players read-only", async () => {
    const last = Number((await admin.query(`SELECT max(id) AS id FROM ladder_seasons`)).rows[0].id);
    const stale = await store.endSeason(sql(), 1, ADAM, null);
    assert.equal(!stale.ok && stale.code, "stale", "the page was made before the season ended");
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM ladder_seasons`)).rows[0].n, 1);
    // Two taps at once on the same page: one season, not two.
    const both = await Promise.all([store.endSeason(sql(), 1, ADAM, last), store.endSeason(sql(), 1, OLIVIA, last)]);
    assert.equal(both.filter((r) => r.ok).length, 1);
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM ladder_seasons`)).rows[0].n, 2);
    // A player reads the last season through the API: positions, points, names by the polls rule, no ids.
    const got = await call("ladder.get", P5);
    assert.equal(got.status, 200, said(got));
    const ls = got.json.lastSeason;
    assert.ok(ls && ls.lines.length === 5 && new Date(ls.endedAt).getTime() > 0);
    assert.deepEqual(Object.keys(ls.lines[0]).sort(), ["mine", "name", "players", "points", "position"], "no pair or player ids");
    assert.deepEqual(ls.lines.map((l: { position: number }) => l.position), [1, 2, 3, 4, 5]);
    assert.equal(ls.lines.filter((l: { mine: boolean }) => l.mine).length, 1, "the player's own pair is marked");
    assert.equal(ls.lines.every((l: { points: number }) => l.points === 0), true, "the latest season was ended just after the first: all zero");
    // The first season is still there for the admin.
    const seasons = await store.loadSeasons(sql(), 1, { playerId: ADAM, admin: true }, 5);
    assert.equal(seasons.length, 2);
    assert.ok(seasons[1].lines.some((l) => l.points === 10));
    assert.ok(seasons[1].lines.every((l) => l.players.every((p) => p.name !== null)), "an admin sees every name");
    // Nothing on the ladder: nothing to save.
    await admin.query(`UPDATE ladder_pairs SET status = 'retired', position = NULL, retired_at = now() WHERE status = 'active'`);
    const none = await store.endSeason(sql(), 1, ADAM, last + 1);
    assert.equal(!none.ok && none.code, "empty");
  });

  test("the suggested end date defaults to 1 December, can be changed, and nothing runs on it", async () => {
    assert.deepEqual(await store.seasonEndSetting(sql(), 1), { month: 12, day: 1 });
    assert.equal(await store.saveSeasonEndSetting(sql(), 1, ADAM, 2, 30), false, "30 February is not a day");
    assert.equal(await store.saveSeasonEndSetting(sql(), 1, ADAM, 3, 31), true);
    assert.deepEqual(await store.seasonEndSetting(sql(), 1), { month: 3, day: 31 });
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM ladder_seasons`)).rows[0].n, 2, "saving a date ends nothing");
  });
});
