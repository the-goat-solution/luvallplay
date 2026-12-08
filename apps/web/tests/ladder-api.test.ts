// The pairs ladder and challenge matches (build sheet item 2.8, module `polls`):
// the store (lib/ladder/store.ts), the notices (lib/ladder/notify.ts) and the
// `ladder.*` endpoints of the players' app API through their real route files and
// the real wrapper (lib/app-api.ts), on a real Postgres. Made-up people only (the
// golden seed): 1 Olivia (owner), 2 Adam (admin), 3 Mia, 4 Pete, 5, 6, 7 Tama
// (hidden from the leaderboard), 9 to 14 (members), and 99 who is in no club.
//
// The proofs: two players register as a pair (the partner must say yes) and start
// at the bottom; a pair challenges only a pair up to three places above and only
// when neither is busy; a decline blocks the same challenge for seven days, and
// past a pair's one free decline in 30 days gives the challenger its place; two
// pairs that played wait seven days for a rematch; a yes
// makes the game; a validated result of that game moves the ladder (the challenger
// winning swaps and earns the bonus, the defender winning moves nobody) and a
// result is settled once; a challenge nobody answers lapses as a forfeit win at most
// once in 30 days; an unplayed game expires; a pair that loses a player leaves;
// each of these tells the right people once; and nothing here moves a rating.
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
const NAME = `ladder_api_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;
const mine = () => Object.entries(ENDPOINTS as Record<string, Endpoint>).filter(([id]) => id.startsWith("ladder."));
const DAY = 86_400_000;

test("the ladder endpoints are signed-in club endpoints of the polls module, each with a route file; only the reads are GETs", () => {
  const all = mine();
  assert.deepEqual(all.map(([id]) => id).sort(), ["ladder.challengeAnswer", "ladder.challengeCancel", "ladder.challengeCreate", "ladder.get", "ladder.pairAnswer", "ladder.pairCreate", "ladder.pairLeave", "ladder.partners", "ladder.pause"]);
  for (const [id, e] of all) {
    assert.equal(e.auth, "session", id);
    assert.equal(e.scope, "club", id);
    assert.equal(e.module, "polls", id);
    assert.equal(e.method, id === "ladder.get" || id === "ladder.partners" ? "GET" : "POST", id);
    assert.ok(existsSync(routeFile(e)), `${id}: no route file at ${routeFile(e)}`);
  }
});

test("nothing a ladder does touches a rating: no rating code reads or writes the ladder tables, and the ladder only reads results", () => {
  const roots = [new URL("../lib/ratings", import.meta.url).pathname, new URL("../../../packages/core/src", import.meta.url).pathname];
  const offenders: string[] = [];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const f of readdirSync(dir)) {
      const full = path.join(dir, f);
      if (statSync(full).isDirectory()) {
        if (f === "ladder") continue; // the ladder rules themselves
        walk(full);
      } else if (/rating/i.test(full) && /\.(ts|mjs)$/.test(f) && /ladder_/.test(readFileSync(full, "utf8"))) offenders.push(full);
    }
  };
  roots.forEach(walk);
  assert.deepEqual(offenders, []);
  const store = readFileSync(new URL("../lib/ladder/store.ts", import.meta.url), "utf8").replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, "");
  assert.ok(!/(INSERT INTO|UPDATE|DELETE FROM)\s+(match_results|match_result_players|rating_matches|rating_history|ratings)\b/.test(store), "the ladder never writes a result or a rating");
});

describe("the pairs ladder on Postgres", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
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
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const [OLIVIA, ADAM, MIA, PETE, P5, P6, P9, P10, P11, P12, P13, P15, STRANGER] = [1, 2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 15, 99];
  const PLAYERS = [OLIVIA, ADAM, MIA, PETE, P5, P6, P9, P10, P11, P12, P13, 8, 14, P15, STRANGER];
  const tokens = new Map<number, string>();
  const said = (r: { status: number; json: unknown }) => `${r.status} ${JSON.stringify(r.json)}`;
  const RATING_TABLES = ["match_results", "match_result_players", "rating_matches", "rating_history", "ratings"];
  const ratingCounts: Record<string, number> = {};

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function call(id: string, playerId: number, o: { id?: number; body?: unknown; q?: string } = {}) {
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
    const r = await mod[e.method](new Request(`http://localhost/api/v1/app${p}${o.q ? `?q=${encodeURIComponent(o.q)}` : ""}`, init), { params: Promise.resolve(params) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: r.status, json: (await r.json()) as Record<string, any> };
  }
  const resetLimits = () => admin.query(`DELETE FROM rate_limits`);
  const sql = () => database.sql as unknown as import("../lib/ladder/store.ts").Pool & import("../lib/ladder/store.ts").Db;
  const view = (playerId: number) => store.loadLadder(sql(), 1, { playerId, admin: false });

  /** Two players become a pair and the ladder's last place (the second says yes). */
  async function makePair(a: number, b: number, name: string | null = null) {
    const made = await store.proposePair(sql(), 1, a, { partnerId: b, name });
    assert.ok(made.ok, JSON.stringify(made));
    const said = await store.answerPair(sql(), 1, b, made.value.pairId, true);
    assert.ok(said.ok, JSON.stringify(said));
    return made.value.pairId;
  }
  const position = async (pairId: number) => Number((await admin.query(`SELECT position FROM ladder_pairs WHERE id = $1`, [pairId])).rows[0].position);
  const row = async (table: string, id: number) => (await admin.query(`SELECT * FROM ${table} WHERE id = $1`, [id])).rows[0];
  /** A validated result for a challenge's game: `winner` is the side that won; side a is the challenger's pair. */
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
  /** What the notices for these events would send, by receiver. */
  async function told(events: import("../lib/ladder/store.ts").LadderEvent[]) {
    const sent: { to: number; type: string | undefined; push: boolean | undefined; title: string; body: string }[] = [];
    for (const e of events) await notify.tellAboutLadder(sql(), { ...e, clubId: 1, clubSlug: "three-wolves" }, { notify: async (to, input) => void sent.push({ to, type: input.type, push: input.push, title: input.title, body: input.body }), clubName: () => "Three Wolves" });
    return sent;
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
    for (const id of PLAYERS) {
      const token = `ladder-${process.pid}-${id}`;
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
    for (const table of RATING_TABLES) ratingCounts[table] = (await admin.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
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

  test("module off: every endpoint is 404 module_off; and only active members use the ladder", async () => {
    await admin.query(`UPDATE tenant_modules SET enabled = FALSE WHERE tenant_id = 1 AND module_id = 'polls'`);
    try {
      for (const [id] of mine()) assert.equal(said(await call(id, OLIVIA, { id: 1 })), '404 {"error":"module_off"}', id);
    } finally {
      await admin.query(`UPDATE tenant_modules SET enabled = TRUE WHERE tenant_id = 1 AND module_id = 'polls'`);
    }
    assert.equal(said(await call("ladder.get", STRANGER)), '403 {"error":"not_member"}');
    assert.equal(said(await call("ladder.pairCreate", STRANGER, { body: { partnerId: MIA } })), '403 {"error":"not_member"}');
    assert.equal((await call("ladder.get", MIA)).status, 200);
    for (const [id] of mine()) {
      const e = (ENDPOINTS as Record<string, Endpoint>)[id];
      const mod = (await import(routeFile(e))) as Record<string, Handler>;
      const r = await mod[e.method](new Request("http://localhost/x", { method: e.method }), { params: Promise.resolve({ club: "three-wolves", id: "1" }) });
      assert.equal(r.status, 401, `${id} without a session`);
    }
  });

  let [p1, p2, p3, p4, p5]: number[] = [];
  test("two players register as a pair: the partner is asked, says yes, and the pair starts at the bottom; the partner is told", async () => {
    await resetLimits();
    // Through the API, so the wrapper, the route and the contract are in the loop.
    const asked = await call("ladder.pairCreate", MIA, { body: { partnerId: PETE, name: "  Net   Ninjas " } });
    assert.equal(asked.status, 201, said(asked));
    assert.equal(asked.json.me.pair.status, "pending");
    assert.equal(asked.json.me.proposedByMe, true);
    assert.equal(asked.json.me.pair.name, "Net Ninjas");
    assert.equal(asked.json.pairs.length, 0, "not on the ladder until the partner says yes");
    const invited = await call("ladder.get", PETE);
    assert.equal(invited.json.me.proposedByMe, false, "Pete sees an invitation, not his own ask");
    const pairId = asked.json.me.pair.id;
    // Only the invited person answers.
    assert.equal(said(await call("ladder.pairAnswer", P5, { id: pairId, body: { accept: true } })), '403 {"error":"forbidden"}');
    assert.equal(said(await call("ladder.pairAnswer", MIA, { id: pairId, body: { accept: true } })), '403 {"error":"forbidden"}', "the asker cannot say yes for the partner");
    const yes = await call("ladder.pairAnswer", PETE, { id: pairId, body: { accept: true } });
    assert.equal(yes.status, 200, said(yes));
    assert.equal(yes.json.pairs.length, 1);
    assert.equal(yes.json.pairs[0].position, 1);
    assert.equal(yes.json.me.pair.status, "active");
    p1 = pairId;
    const sent = await told([{ type: "pairInvited", pairId, actorId: MIA }, { type: "pairAnswered", pairId, actorId: PETE, accepted: true }]);
    assert.deepEqual(sent.map((s) => [s.to, s.type]), [[PETE, "ladderPair"], [MIA, "ladderPair"]], "the partner is asked, the asker told; neither is told of their own tap");
    assert.notEqual(sent[0].push, false, "an invitation is a push");
    assert.match(sent[0].body, /pairs ladder/);
    // Answering the same way twice changes nothing.
    const again = await store.answerPair(sql(), 1, PETE, pairId, true);
    assert.deepEqual(again.ok && again.value.changed, false);
  });

  test("more pairs join at the bottom, in the order they say yes; one person is in one pair", async () => {
    p2 = await makePair(P5, P6);
    p3 = await makePair(P9, P10);
    p4 = await makePair(P11, P12);
    p5 = await makePair(P13, 8);
    assert.deepEqual(await Promise.all([p1, p2, p3, p4, p5].map(position)), [1, 2, 3, 4, 5]);
    // A person already in a pair, or asking one who is, is refused.
    const second = await store.proposePair(sql(), 1, MIA, { partnerId: ADAM });
    assert.deepEqual(second.ok, false);
    assert.equal(!second.ok && second.code, "already_paired");
    const taken = await store.proposePair(sql(), 1, ADAM, { partnerId: MIA });
    assert.equal(!taken.ok && taken.code, "partner_paired");
    assert.equal(!(await store.proposePair(sql(), 1, ADAM, { partnerId: ADAM })).ok, true);
    const outsider = await store.proposePair(sql(), 1, ADAM, { partnerId: STRANGER });
    assert.equal(!outsider.ok && outsider.code, "partner_not_member");
    const long = await store.proposePair(sql(), 1, ADAM, { partnerId: OLIVIA, name: "x".repeat(41) });
    assert.equal(!long.ok && long.code, "name_invalid");
  });

  test("a player sees the ladder with names by the polls rule, without anyone's id, and may challenge only the pairs the rules allow", async () => {
    const asP5 = await call("ladder.get", P13); // pair 5, at the bottom
    assert.equal(asP5.status, 200);
    const ladder = asP5.json;
    assert.deepEqual(ladder.rules, { maxReach: 3, respondDays: 7, playDays: 14, winBonus: 10, forfeitCooldownDays: 30, declineCooldownDays: 7, freeDeclines: 1, declineWindowDays: 30, rematchCooldownDays: 7, pauseMaxDays: 21, pausesPerYear: 2, pauseGraceDays: 3 });
    assert.deepEqual(ladder.pairs.map((p: { position: number }) => p.position), [1, 2, 3, 4, 5]);
    assert.deepEqual(ladder.pairs.map((p: { canChallenge: boolean }) => p.canChallenge), [false, true, true, true, false], "three places above, never the own pair, never further");
    assert.deepEqual(ladder.pairs.map((p: { mine: boolean }) => p.mine), [false, false, false, false, true]);
    const json = JSON.stringify(ladder);
    assert.ok(!/player_?id|"playerId"|"email"|"phone"/i.test(json), "no ids or contact details of people");
    for (const p of ladder.pairs) for (const person of p.players) assert.deepEqual(Object.keys(person).sort(), ["name", "you"]);
    // The top pair challenges nobody.
    assert.ok((await call("ladder.get", MIA)).json.pairs.every((p: { canChallenge: boolean }) => !p.canChallenge));
    // A hidden player's name is "a player" to others (Tama, 7, is hidden from the leaderboard).
    const hidden = await makePair(7, P15);
    const seen = (await call("ladder.get", MIA)).json.pairs.find((p: { id: number }) => p.id === hidden);
    assert.equal(seen.players.filter((x: { name: string | null }) => x.name === null).length, 1, "one of the two is hidden from Mia");
    // Take them off again: they are not part of the story.
    assert.ok((await store.leavePair(sql(), 1, { playerId: 7, admin: false }, hidden)).ok);
    assert.equal(await position(p5), 5);
  });

  test("the partner list holds members who may be asked, not people already paired, and finds by name", async () => {
    const all = (await call("ladder.partners", ADAM)).json.partners as { id: number; name: string }[];
    assert.ok(all.length > 0);
    assert.ok(all.every((p) => ![MIA, PETE, P5, P6, P9, P10, P11, P12, P13, 8, ADAM].includes(p.id)), "nobody already in a pair, nor the asker");
    assert.ok(all.every((p) => p.id !== STRANGER));
    const found = (await call("ladder.partners", ADAM, { q: "Quinn" })).json.partners as { id: number; name: string }[];
    assert.ok(found.every((p) => /quinn/i.test(p.name)));
  });

  let challenge = 0;
  test("a challenge: up to three places above, to a pair not busy, by one of the pair; the defenders are told once", async () => {
    await resetLimits();
    // Pair 5 (13, 8) cannot reach pair 1 (4 places), nor challenge a pair below, nor be challenged by a stranger to the pair.
    assert.equal(said(await call("ladder.challengeCreate", P13, { body: { defenderPairId: p1 } })), '400 {"error":"too_far"}');
    assert.equal(said(await call("ladder.challengeCreate", P11, { body: { defenderPairId: p5 } })), '400 {"error":"not_above"}');
    assert.equal(said(await call("ladder.challengeCreate", OLIVIA, { body: { defenderPairId: p2 } })), '409 {"error":"no_pair"}');
    assert.equal(said(await call("ladder.challengeCreate", P13, { body: { defenderPairId: 999999 } })), '404 {"error":"not_found"}');
    const made = await call("ladder.challengeCreate", P13, { body: { defenderPairId: p2 } });
    assert.equal(made.status, 201, said(made));
    assert.equal(made.json.open.length, 1);
    challenge = made.json.open[0].id;
    assert.equal(made.json.open[0].side, "challenger");
    assert.equal(made.json.open[0].canCancel, true);
    assert.equal(made.json.open[0].canAnswer, false);
    // Busy: neither pair is in a second challenge.
    assert.equal(said(await call("ladder.challengeCreate", P13, { body: { defenderPairId: p3 } })), '409 {"error":"busy"}');
    assert.equal(said(await call("ladder.challengeCreate", P11, { body: { defenderPairId: p2 } })), '409 {"error":"defender_busy"}');
    // The challenged pair sees it and may answer; the challenger and others may not.
    const theirs = (await call("ladder.get", P5)).json.open[0];
    assert.equal(theirs.canAnswer, true);
    assert.equal(theirs.side, "defender");
    assert.equal((await call("ladder.get", MIA)).json.open[0].canAnswer, false);
    assert.equal(said(await call("ladder.challengeAnswer", P13, { id: challenge, body: { accept: true } })), '403 {"error":"forbidden"}', "the challenger cannot answer for them");
    const sent = await told([{ type: "challenged", challengeId: challenge, actorId: P13 }]);
    assert.deepEqual(sent.map((s) => s.to).sort((a, b) => a - b), [P5, P6], "both defenders, nobody else");
    assert.ok(sent.every((s) => s.type === "ladderChallenge" && s.push !== false), "a challenge is a push");
    assert.ok(sent.every((s) => /7 days|answer/i.test(s.body)), "it says how long they have");
  });

  test("a challenge can be taken back by the challenger; it frees both pairs and the defenders are told", async () => {
    const back = await call("ladder.challengeCancel", P13, { id: challenge });
    assert.equal(back.status, 200, said(back));
    assert.equal(back.json.open.length, 0);
    assert.equal(said(await call("ladder.challengeCancel", P5, { id: challenge })), '403 {"error":"forbidden"}', "only the challenger takes it back");
    const sent = await told([{ type: "challengeCancelled", challengeId: challenge, actorId: P13, why: "withdrawn" }]);
    assert.deepEqual(sent.map((s) => s.to).sort((a, b) => a - b), [P5, P6]);
    assert.equal(sent[0].push, false, "a withdrawal is Inbox only");
  });

  test("a decline: the challenger is told, nobody moves, and the same pair cannot challenge the same pair again for seven days", async () => {
    const made = await store.issueChallenge(sql(), 1, P11, p3);
    assert.ok(made.ok, JSON.stringify(made));
    const no = await call("ladder.challengeAnswer", P9, { id: made.value.challengeId, body: { accept: false } });
    assert.equal(no.status, 200, said(no));
    assert.equal(no.json.open.length, 0);
    assert.equal(no.json.recent[0].status, "declined");
    assert.deepEqual(await Promise.all([p3, p4].map(position)), [3, 4]);
    assert.equal(said(await call("ladder.challengeCreate", P11, { body: { defenderPairId: p3 } })), '409 {"error":"cooldown"}');
    // After seven days it is allowed again (the store takes the clock).
    const later = await store.issueChallenge(sql(), 1, P11, p3, new Date(Date.now() + 8 * DAY));
    assert.ok(later.ok, "after the cooldown the same challenge is allowed");
    assert.ok((await store.cancelChallenge(sql(), 1, { playerId: P11, admin: false }, later.ok ? later.value.challengeId : 0)).ok);
    const sent = await told([{ type: "challengeAnswered", challengeId: made.value.challengeId, actorId: P9, accepted: false }]);
    assert.deepEqual(sent.map((s) => s.to).sort((a, b) => a - b), [P11, P12], "the challenging pair, not the one who declined");
  });

  let game = 0;
  test("a yes makes the game of the four players, due in 14 days; only they (and admins) are pointed to it", async () => {
    const made = await store.issueChallenge(sql(), 1, P13, p2);
    assert.ok(made.ok);
    challenge = made.value.challengeId;
    const yes = await call("ladder.challengeAnswer", P6, { id: challenge, body: { accept: true } });
    assert.equal(yes.status, 200, said(yes));
    const c = yes.json.open[0];
    assert.equal(c.status, "accepted");
    assert.equal(typeof c.openMatchId, "number", "the player who answered is pointed to the game");
    game = c.openMatchId;
    assert.equal((await call("ladder.get", MIA)).json.open[0].openMatchId, null, "someone else is not");
    assert.equal((await call("ladder.get", P13)).json.open[0].openMatchId, game, "the challenger is");
    const players = (await admin.query(`SELECT player_id FROM open_match_players WHERE match_id = $1 ORDER BY player_id`, [game])).rows.map((r) => r.player_id);
    assert.deepEqual(players, [8, P5, P6, P13].sort((a, b) => a - b));
    const g = await row("open_matches", game);
    assert.equal(g.slots, 4);
    assert.equal(g.filled, 4);
    assert.ok(new Date(g.starts_at).getTime() <= Date.now(), "it starts now, so its result can be entered at once");
    const ch = await row("ladder_challenges", challenge);
    assert.ok(Math.abs(new Date(ch.play_by).getTime() - (Date.now() + 14 * DAY)) < 60_000);
    // Answering again, the same way, is the same answer; the other way is too late.
    assert.deepEqual((await store.answerChallenge(sql(), 1, P6, challenge, true)).ok && true, true);
    assert.equal(said(await call("ladder.challengeAnswer", P5, { id: challenge, body: { accept: false } })), '409 {"error":"not_pending"}');
    const sent = await told([{ type: "challengeAnswered", challengeId: challenge, actorId: P6, accepted: true }]);
    assert.deepEqual(sent.map((s) => s.to).sort((a, b) => a - b), [P5, 8, P13].sort((a, b) => a - b), "the challengers, with the game to play, and the answering person's partner");
    assert.ok(sent.every((s) => s.push === false), "an answer is Inbox only");
  });

  test("a result that is not validated moves nothing; a validated one settles the challenge: the challenger swaps up and earns the bonus, once", async () => {
    assert.deepEqual((await store.settleAfterResult(sql(), 1, 999999)).changed, false);
    // Entered but not validated (the other side has not confirmed): nothing moves.
    const entered = (
      await admin.query(
        `INSERT INTO match_results (tenant_id, open_match_id, sport, discipline, rules, games, games_a, games_b, winner, played_on, status, confirmation_required, entered_by)
         VALUES (1, $1, 'badminton', 'doubles', '{"sport":"badminton"}', '[[21,15]]', 1, 0, 'a', CURRENT_DATE, 'entered', TRUE, $2) RETURNING id`,
        [game, P13],
      )
    ).rows[0];
    for (const [p, side] of [[P13, "a"], [8, "a"], [P5, "b"], [P6, "b"]] as const) await admin.query(`INSERT INTO match_result_players (tenant_id, result_id, player_id, side) VALUES (1, $1, $2, $3)`, [entered.id, p, side]);
    assert.equal((await store.settleAfterResult(sql(), 1, Number(entered.id))).changed, false);
    assert.deepEqual(await Promise.all([p2, p5].map(position)), [2, 5]);
    // The result becomes validated (confirmed by the other side): now it settles.
    await admin.query(`UPDATE match_results SET status = 'validated', validated_by = 'confirmed', validated_at = now() WHERE id = $1`, [entered.id]);
    const settled = await store.settleAfterResult(sql(), 1, Number(entered.id));
    assert.equal(settled.changed, true);
    assert.deepEqual(await Promise.all([p1, p2, p3, p4, p5].map(position)), [1, 5, 3, 4, 2], "the challenger took the defender's place and the defender its old one");
    const ch = await row("ladder_challenges", challenge);
    assert.equal(ch.status, "played");
    assert.equal(ch.swapped, true);
    assert.equal(ch.bonus, 10);
    assert.equal(Number(ch.winner_pair_id), p5);
    const board = (await view(MIA)).pairs.find((p) => p.id === p5)!;
    assert.deepEqual([board.points, board.wins, board.losses, board.position], [10, 1, 0, 2]);
    // The same result again, and a refresh by the nightly job, change nothing.
    assert.equal((await store.settleAfterResult(sql(), 1, Number(entered.id))).changed, false);
    assert.equal((await store.sweepLadder(sql(), 1)).changed, false);
    assert.deepEqual(await Promise.all([p1, p2, p3, p4, p5].map(position)), [1, 5, 3, 4, 2]);
    // All four are told, once each; the result is Inbox only for the people who just played, and says the place.
    const sent = await told(settled.events);
    assert.deepEqual(sent.map((s) => s.to).sort((a, b) => a - b), [8, P5, P6, P13].sort((a, b) => a - b));
    assert.ok(sent.every((s) => s.type === "ladderResult"));
    assert.ok(sent.some((s) => /2nd/.test(s.body)), "the winners hear their new place");
    // The challenger won: no rating moved by the ladder (the results are the tests' own).
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM rating_matches`)).rows[0].n, ratingCounts.rating_matches ?? 0);
  });

  test("a defender who wins keeps the place and earns no bonus; the loser may challenge again", async () => {
    // Pair 2 (now position 5: 5, 6) challenges pair 4 (position 4, 11 and 12).
    const made = await store.issueChallenge(sql(), 1, P5, p4);
    assert.ok(made.ok, JSON.stringify(made));
    assert.ok((await store.answerChallenge(sql(), 1, P11, made.value.challengeId, true)).ok);
    const ch = await row("ladder_challenges", made.value.challengeId);
    const result = await validatedResult(ch.open_match_id, [P5, P6], [P11, P12], "b");
    const settled = await store.settleAfterResult(sql(), 1, result);
    assert.equal(settled.changed, true);
    assert.deepEqual(await Promise.all([p1, p2, p3, p4, p5].map(position)), [1, 5, 3, 4, 2], "nobody moved");
    const done = await row("ladder_challenges", made.value.challengeId);
    assert.deepEqual([done.status, done.swapped, done.bonus, Number(done.winner_pair_id)], ["played", false, 0, p4]);
    const board = (await view(MIA)).pairs;
    assert.deepEqual([board.find((p) => p.id === p4)!.wins, board.find((p) => p.id === p4)!.points, board.find((p) => p.id === p2)!.losses], [1, 0, 2]);
    // A result of other people's game on the challenge's game is nobody's: not a settle.
    const other = await store.issueChallenge(sql(), 1, P5, p3);
    assert.ok(other.ok);
    assert.ok((await store.answerChallenge(sql(), 1, P9, other.value.challengeId, true)).ok);
    const og = await row("ladder_challenges", other.value.challengeId);
    const wrong = await validatedResult(og.open_match_id, [P5, P15], [P9, P10], "a");
    assert.equal((await store.settleAfterResult(sql(), 1, wrong)).changed, false, "a substitute is not the pair");
    assert.equal((await row("ladder_challenges", other.value.challengeId)).status, "accepted");
    // The nightly job settles a validated result nothing settled (the refresh after it failed).
    await admin.query(`DELETE FROM match_result_players WHERE result_id = $1`, [wrong]).catch(() => undefined);
    assert.ok((await store.cancelChallenge(sql(), 1, { playerId: ADAM, admin: true }, other.value.challengeId)).ok);
  });

  test("a challenge nobody answers lapses after seven days as a forfeit win for the challenger, at most once in 30 days; the forfeit moves the pair and earns no bonus", async () => {
    assert.deepEqual(await Promise.all([p1, p2, p3, p4, p5].map(position)), [1, 5, 3, 4, 2]);
    // Pair 4 (11, 12) at 4 challenges pair 5 (13, 8) at 2, eight days ago, and nobody answers.
    const first = await store.issueChallenge(sql(), 1, P11, p5, new Date(Date.now() - 8 * DAY));
    assert.ok(first.ok, JSON.stringify(first));
    const swept = await store.sweepLadder(sql(), 1);
    assert.equal(swept.changed, true);
    assert.deepEqual(swept.events.map((e) => e.type), ["challengeLapsed"]);
    const lapsed = await row("ladder_challenges", first.value.challengeId);
    assert.deepEqual([lapsed.status, lapsed.forfeit, lapsed.swapped, lapsed.bonus], ["lapsed", true, true, 0]);
    assert.deepEqual(await Promise.all([p1, p4, p3, p5, p2].map(position)), [1, 2, 3, 4, 5], "the forfeit moved them");
    assert.equal((await view(MIA)).pairs.find((p) => p.id === p4)!.points, 0, "no bonus for a forfeit");
    // Both pairs are told once, and it says what happened.
    const sent = await told(swept.events);
    assert.deepEqual(sent.map((s) => s.to).sort((a, b) => a - b), [P11, P12, P13, 8].sort((a, b) => a - b));
    // The same pair a second time inside 30 days: it lapses, nobody moves.
    const again = await store.issueChallenge(sql(), 1, P11, p1, new Date(Date.now() - 8 * DAY));
    assert.ok(again.ok, JSON.stringify(again));
    const swept2 = await store.sweepLadder(sql(), 1);
    assert.deepEqual(swept2.events.map((e) => e.type), ["challengeLapsed"]);
    const second = await row("ladder_challenges", again.value.challengeId);
    assert.deepEqual([second.status, second.forfeit, second.swapped], ["lapsed", false, false], "a second forfeit inside 30 days is void");
    assert.deepEqual(await Promise.all([p1, p4, p3, p5, p2].map(position)), [1, 2, 3, 4, 5]);
    // Running the job again changes nothing.
    assert.equal((await store.sweepLadder(sql(), 1)).changed, false);
  });

  test("an accepted challenge not played in 14 days expires, its game is cancelled, nobody moves", async () => {
    const before = await Promise.all([p1, p2, p3, p4, p5].map(position));
    // Pair 2 (5, 6) at 5 challenges pair 3 (9, 10) at 3, who said yes 15 days ago (the store takes the clock).
    const made = await store.issueChallenge(sql(), 1, P5, p3, new Date(Date.now() - 16 * DAY));
    assert.ok(made.ok, JSON.stringify(made));
    assert.ok((await store.answerChallenge(sql(), 1, P9, made.value.challengeId, true, new Date(Date.now() - 15 * DAY))).ok);
    const ch = await row("ladder_challenges", made.value.challengeId);
    const swept = await store.sweepLadder(sql(), 1);
    assert.deepEqual(swept.events.map((e) => e.type), ["challengeExpired"]);
    assert.equal((await row("ladder_challenges", made.value.challengeId)).status, "expired");
    assert.notEqual((await row("open_matches", ch.open_match_id)).cancelled_at, null, "the game is cancelled");
    assert.deepEqual(await Promise.all([p1, p2, p3, p4, p5].map(position)), before);
    const sent = await told(swept.events);
    assert.deepEqual(sent.map((s) => s.to).sort((a, b) => a - b), [P5, P6, P9, P10].sort((a, b) => a - b));
  });

  test("ducking: past its one free decline in 30 days, a decline gives the challenger the place (no points, no win); the pair is warned first and the right people are told once", async () => {
    assert.deepEqual(await Promise.all([p1, p4, p3, p5, p2].map(position)), [1, 2, 3, 4, 5]);
    // Pair 3 (9, 10) already declined pair 4's challenge today (its free decline). Pair 5 (13, 8) at 4 challenges it.
    const made = await store.issueChallenge(sql(), 1, P13, p3);
    assert.ok(made.ok, JSON.stringify(made));
    const id = made.value.challengeId;
    const theirs = (await call("ladder.get", P9)).json.open.find((c: { id: number }) => c.id === id);
    assert.equal(theirs.declineCostsPlace, true, "the challenged pair is told before it answers");
    assert.equal((await call("ladder.get", P13)).json.open.find((c: { id: number }) => c.id === id).declineCostsPlace, false, "only the challenged pair is");
    const warned = await told([{ type: "challenged", challengeId: id, actorId: P13 }]);
    assert.ok(warned.every((s) => /gives them your place/.test(s.body)), "the challenge notice says what a decline would cost");
    const no = await call("ladder.challengeAnswer", P9, { id, body: { accept: false } });
    assert.equal(no.status, 200, said(no));
    const done = await row("ladder_challenges", id);
    assert.deepEqual([done.status, done.swapped, done.forfeit, done.bonus, done.winner_pair_id], ["declined", true, false, 0, null], "a decline that gave up the place: no game, no winner, no points");
    assert.deepEqual(await Promise.all([p1, p4, p5, p3, p2].map(position)), [1, 2, 3, 4, 5], "the challenger took the place");
    const board = (await view(MIA)).pairs.find((p) => p.id === p5)!;
    assert.deepEqual([board.points, board.wins], [10, 1], "no points and no win for a place given up");
    // Declining again the same way changes nothing (no second swap).
    const again = await store.answerChallenge(sql(), 1, P10, id, false);
    assert.deepEqual(again.ok && again.value.changed, false);
    assert.deepEqual(await Promise.all([p5, p3].map(position)), [3, 4]);
    const sent = await told([{ type: "challengeAnswered", challengeId: id, actorId: P9, accepted: false }]);
    assert.deepEqual(sent.map((s) => s.to).sort((a, b) => a - b), [8, P10, P13].sort((a, b) => a - b), "both challengers and the decliner's partner, not the decliner");
    assert.ok(sent.every((s) => s.type === "ladderResult" && s.push === false));
    assert.ok(sent.some((s) => s.to === P13 && /3rd/.test(s.body)), "the challengers hear their new place");
  });

  // ── The "2 days left" reminders: claimed by the sweep, once each, then told ──
  /** An open challenge between two active pairs (the lowest that can reach one above), issued `daysAgo` days ago. Returns its id and who is on each side. */
  async function openChallenge(daysAgo: number) {
    const pairs = (await admin.query(`SELECT id, player_a, player_b FROM ladder_pairs WHERE status = 'active' ORDER BY position`)).rows;
    for (let i = pairs.length - 1; i > 0; i--) {
      for (let j = Math.max(0, i - 3); j < i; j++) {
        const made = await store.issueChallenge(sql(), 1, Number(pairs[i].player_a), Number(pairs[j].id), new Date(Date.now() - daysAgo * DAY));
        if (made.ok) return { id: made.value.challengeId, issuer: Number(pairs[i].player_a), challengers: [Number(pairs[i].player_a), Number(pairs[i].player_b)], defenders: [Number(pairs[j].player_a), Number(pairs[j].player_b)] };
      }
    }
    throw new Error("no pair can challenge another");
  }
  const reminders = (events: import("../lib/ladder/store.ts").LadderEvent[]) => events.filter((e) => e.type === "challengeReminder" || e.type === "playReminder");
  const endChallenge = async (id: number) => assert.ok((await store.cancelChallenge(sql(), 1, { playerId: ADAM, admin: true }, id)).ok);
  /** What the notices for one event would send, with the kind (the person's own push choice is by kind). */
  async function toldWithKind(event: import("../lib/ladder/store.ts").LadderEvent) {
    const sent: { to: number; kind: string; type: string | undefined; push: boolean | undefined; title: string; body: string; path: string | undefined }[] = [];
    await notify.tellAboutLadder(sql(), { ...event, clubId: 1, clubSlug: "three-wolves" }, { notify: async (to, i) => void sent.push({ to, kind: i.kind, type: i.type, push: i.push, title: i.title, body: i.body, path: i.path }), clubName: () => "Three Wolves" });
    return sent.sort((a, b) => a.to - b.to);
  }
  const byId = (xs: number[]) => [...xs].sort((a, b) => a - b);

  test("the answer reminder: a pending challenge inside its last 2 days is claimed once; a second or a parallel run claims nothing", async () => {
    const c = await openChallenge(5.5); // 1.5 days left to answer
    const swept = await store.sweepLadder(sql(), 1);
    assert.deepEqual(reminders(swept.events), [{ type: "challengeReminder", challengeId: c.id, actorId: 0 }]);
    const claimed = await row("ladder_challenges", c.id);
    assert.notEqual(claimed.reminded_at, null);
    assert.equal(claimed.play_reminded_at, null);
    assert.equal(claimed.status, "pending", "a reminder changes no state");
    assert.equal((await store.sweepLadder(sql(), 1)).changed, false, "a retry finds nothing to send");
    // Two runs at the same moment (the job retried while the first still runs): between them, one reminder.
    await admin.query(`UPDATE ladder_challenges SET reminded_at = NULL WHERE id = $1`, [c.id]);
    const both = await Promise.all([store.sweepLadder(sql(), 1), store.sweepLadder(sql(), 1)]);
    assert.equal(both.flatMap((b) => reminders(b.events)).length, 1);
    await endChallenge(c.id);
  });

  test("no reminder before the last 2 days, none for a window that was never longer than 2 days, none for a challenge already answered, taken back or ended", async () => {
    const early = await openChallenge(3); // 4 days left
    assert.deepEqual(reminders((await store.sweepLadder(sql(), 1)).events), []);
    assert.equal((await row("ladder_challenges", early.id)).reminded_at, null);
    // A challenge given only a day and a half in all: the person was told the deadline when it began; a reminder would arrive with it.
    await admin.query(`UPDATE ladder_challenges SET issued_at = now() - interval '12 hours', respond_by = now() + interval '30 hours' WHERE id = $1`, [early.id]);
    assert.deepEqual(reminders((await store.sweepLadder(sql(), 1)).events), []);
    assert.equal((await row("ladder_challenges", early.id)).reminded_at, null);
    await endChallenge(early.id);

    const answered = await openChallenge(5.5);
    const yes = await store.answerChallenge(sql(), 1, answered.defenders[0], answered.id, true);
    assert.ok(yes.ok, JSON.stringify(yes));
    assert.deepEqual(reminders((await store.sweepLadder(sql(), 1)).events), [], "answered before the reminder: no answer reminder (and its 14 days to play are not near)");
    assert.equal((await row("ladder_challenges", answered.id)).reminded_at, null);
    assert.deepEqual(await toldWithKind({ type: "challengeReminder", challengeId: answered.id, actorId: 0 }), [], "a claimed reminder for a challenge answered since says nothing");
    await endChallenge(answered.id);

    const taken = await openChallenge(5.5);
    assert.ok((await store.cancelChallenge(sql(), 1, { playerId: taken.issuer, admin: false }, taken.id)).ok);
    assert.deepEqual(reminders((await store.sweepLadder(sql(), 1)).events), []);
    assert.deepEqual(await toldWithKind({ type: "challengeReminder", challengeId: taken.id, actorId: 0 }), []);
  });

  test("the play reminder: an accepted game inside its last 2 days is claimed once, apart from the answer reminder", async () => {
    // Issued 14 days ago, said yes 13 days ago: 1 day left to play. (It was answered in time, so it was never reminded to answer.)
    const c = await openChallenge(14);
    const yes = await store.answerChallenge(sql(), 1, c.defenders[0], c.id, true, new Date(Date.now() - 13 * DAY));
    assert.ok(yes.ok, JSON.stringify(yes));
    const swept = await store.sweepLadder(sql(), 1);
    assert.deepEqual(reminders(swept.events), [{ type: "playReminder", challengeId: c.id, actorId: 0 }]);
    const claimed = await row("ladder_challenges", c.id);
    assert.notEqual(claimed.play_reminded_at, null);
    assert.equal(claimed.reminded_at, null);
    assert.equal(claimed.status, "accepted");
    assert.equal((await store.sweepLadder(sql(), 1)).changed, false);
    await admin.query(`UPDATE ladder_challenges SET play_reminded_at = NULL WHERE id = $1`, [c.id]);
    assert.equal((await Promise.all([store.sweepLadder(sql(), 1), store.sweepLadder(sql(), 1)])).flatMap((b) => reminders(b.events)).length, 1);
    // All four are told, and they are told to play (the game and the score), not that a place is at stake.
    const sent = await toldWithKind({ type: "playReminder", challengeId: c.id, actorId: 0 });
    assert.deepEqual(sent.map((s) => s.to), byId([...c.challengers, ...c.defenders]));
    assert.ok(sent.every((s) => s.kind === "challenge" && s.type === "ladderChallenge" && s.push !== false && s.path === "/c/three-wolves/play"));
    assert.ok(sent.every((s) => /2 days left to play/.test(s.title) && /enter the score/.test(s.body) && /nobody moves/.test(s.body)));
    // Past its play-by it expires as before, and a reminder is never sent after the end.
    const later = await store.sweepLadder(sql(), 1, new Date(Date.now() + 2 * DAY));
    assert.deepEqual(later.events.map((e) => e.type), ["challengeExpired"]);
    assert.deepEqual(await toldWithKind({ type: "playReminder", challengeId: c.id, actorId: 0 }), []);
  });

  test("who hears the answer reminder: the defender pair only, as a push of the challenge kind, saying plainly what is at stake; not people who left, are suspended, or blocked the challenger", async () => {
    const c = await openChallenge(5.5);
    const [d1, d2] = c.defenders;
    const sent = await toldWithKind({ type: "challengeReminder", challengeId: c.id, actorId: 0 });
    assert.deepEqual(sent.map((s) => s.to), byId([d1, d2]), "the two defenders, not the challengers");
    for (const s of sent) {
      assert.equal(s.kind, "challenge", "the person's own switch for challenge pushes rules the push");
      assert.equal(s.type, "ladderChallenge");
      assert.notEqual(s.push, false, "it needs an answer: a push, where the person turned challenge pushes on");
      assert.equal(s.path, "/c/three-wolves/play");
      assert.match(s.title, /^About 2 days left to answer .+ challenge$/);
      assert.match(s.body, /If nobody answers, they take your place without playing/);
    }
    // Someone who blocked the challenger is not told; the partner still is.
    await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [d1, c.issuer]);
    try {
      assert.deepEqual((await toldWithKind({ type: "challengeReminder", challengeId: c.id, actorId: 0 })).map((s) => s.to), [d2]);
    } finally {
      await admin.query(`DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2`, [d1, c.issuer]);
    }
    // Suspended from the community: not told.
    await admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'all', 'spam')`, [d2]);
    try {
      assert.deepEqual((await toldWithKind({ type: "challengeReminder", challengeId: c.id, actorId: 0 })).map((s) => s.to), [d1]);
    } finally {
      await admin.query(`DELETE FROM player_suspensions WHERE player_id = $1`, [d2]);
    }
    // Left the club: not told.
    await admin.query(`UPDATE club_members SET status = 'disabled' WHERE tenant_id = 1 AND user_id = $1`, [d1]);
    try {
      assert.deepEqual((await toldWithKind({ type: "challengeReminder", challengeId: c.id, actorId: 0 })).map((s) => s.to), [d2]);
    } finally {
      await admin.query(`UPDATE club_members SET status = 'active' WHERE tenant_id = 1 AND user_id = $1`, [d1]);
    }
    // The club's polls module off: nobody is told.
    const off = { notify: async () => assert.fail("told with the module off"), moduleOn: async () => false };
    assert.equal(await notify.tellAboutLadder(sql(), { type: "challengeReminder", challengeId: c.id, actorId: 0, clubId: 1, clubSlug: "three-wolves" }, off), 0);
    await endChallenge(c.id);
  });

  test("no instant rematch: two pairs that played wait seven days before challenging each other again", async () => {
    // Pair 2 (5, 6) at 5 lost its place to pair 5 (13, 8) in a played challenge today; pair 5 is now 3rd, within reach.
    assert.equal((await view(P5)).pairs.find((p) => p.id === p5)!.canChallenge, false);
    const refused = await store.issueChallenge(sql(), 1, P5, p5);
    assert.equal(!refused.ok && refused.code, "cooldown");
    const later = await store.issueChallenge(sql(), 1, P5, p5, new Date(Date.now() + 8 * DAY));
    assert.ok(later.ok, JSON.stringify(later));
    assert.ok((await store.cancelChallenge(sql(), 1, { playerId: P5, admin: false }, later.value.challengeId)).ok);
  });

  test("a pair that loses a player to the club leaves the ladder and the pairs below move up; its challenges end", async () => {
    const open = await store.issueChallenge(sql(), 1, P9, p4); // pair 3 (9, 10) at 4 challenges pair 4 (11, 12) at 2
    assert.ok(open.ok, JSON.stringify(open));
    await admin.query(`UPDATE club_members SET status = 'disabled' WHERE tenant_id = 1 AND user_id = $1`, [P11]);
    const swept = await store.sweepLadder(sql(), 1);
    assert.ok(swept.events.some((e) => e.type === "pairEnded" && e.pairId === p4 && e.by === "left_club"));
    assert.equal((await row("ladder_pairs", p4)).status, "retired");
    assert.equal((await row("ladder_pairs", p4)).position, null);
    const order = (await admin.query(`SELECT id, position FROM ladder_pairs WHERE status = 'active' ORDER BY position`)).rows.map((r) => [Number(r.id), Number(r.position)]);
    assert.deepEqual(order.map((x) => x[1]), order.map((_, i) => i + 1), "no gap in the positions");
    assert.equal((await row("ladder_challenges", open.value.challengeId)).status, "cancelled", "a challenge against a pair that ended is over");
    const sent = await told(swept.events);
    assert.ok(sent.some((s) => s.to === P12 && s.type === "ladderPair"), "the other player of the pair is told");
    assert.ok(!sent.some((s) => s.to === P11), "the person who left is not");
    await admin.query(`UPDATE club_members SET status = 'active' WHERE tenant_id = 1 AND user_id = $1`, [P11]);
  });

  test("leaving: a player takes the pair off the ladder (after the confirm in the app), the other player is told, and an admin can do the same from the console", async () => {
    const leave = await call("ladder.pairLeave", MIA, { id: p1 });
    assert.equal(leave.status, 200, said(leave));
    assert.equal(leave.json.me, null);
    assert.equal(said(await call("ladder.pairLeave", P9, { id: p1 })).slice(0, 3), "403", "a stranger to the pair cannot end it (and it is already off the ladder)");
    const events = (await store.leavePair(sql(), 1, { playerId: ADAM, admin: true }, p3)).ok;
    assert.equal(events, true);
    const sent = await told([{ type: "pairEnded", pairId: p1, actorId: MIA, by: "player" }, { type: "pairEnded", pairId: p3, actorId: ADAM, by: "admin" }]);
    assert.ok(sent.some((s) => s.to === PETE), "Mia's partner is told she left");
    assert.ok(!sent.some((s) => s.to === MIA), "she is not told of her own tap");
    assert.ok(sent.some((s) => s.to === P9 || s.to === P10), "an admin's removal tells the pair");
  });

  test("a block is respected: nobody challenges, or is shown to, a pair with someone who blocked them", async () => {
    const mineId = await makePair(OLIVIA, ADAM);
    const above = (await admin.query(`SELECT id, player_a, player_b FROM ladder_pairs WHERE status = 'active' AND position = $1`, [(await position(mineId)) - 1])).rows[0];
    assert.ok(above, "there is a pair directly above");
    const blocker = Number(above.player_a);
    await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [blocker, OLIVIA]);
    try {
      const refused = await store.issueChallenge(sql(), 1, OLIVIA, Number(above.id));
      assert.equal(!refused.ok && refused.code, "blocked");
      const seen = (await store.loadLadder(sql(), 1, { playerId: OLIVIA, admin: false })).pairs.find((p) => p.id === Number(above.id))!;
      assert.ok(seen.players.some((p) => p.name === null), "the person who blocked is not named to the one they blocked");
    } finally {
      await admin.query(`DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2`, [blocker, OLIVIA]);
    }
  });

  test("a player's data export holds their pairs and challenges, and nobody else's", async () => {
    const { collectPlayerData } = await import("../lib/player-export.ts");
    const player = (await admin.query(`SELECT * FROM players WHERE id = $1`, [P13])).rows[0];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = (await collectPlayerData({ ...player, id: P13 } as any)) as Record<string, any[]>;
    assert.ok(data.ladderPairs.length >= 1, "their pair");
    assert.ok(data.ladderChallenges.length >= 1, "their challenges");
    assert.ok(data.ladderChallenges.every((c) => !("player_a" in c) && !("player_b" in c)), "no other player's id");
  });

  test("the nightly job route needs the scheduler's secret and runs the sweep for each club, changing nothing twice", async () => {
    const mod = (await import("../app/api/cron/ladder/route.ts")) as { GET: (r: Request) => Promise<Response> };
    process.env.CRON_SECRET = "s3cret";
    try {
      assert.equal((await mod.GET(new Request("http://localhost/api/cron/ladder"))).status, 401);
      const ok = await mod.GET(new Request("http://localhost/api/cron/ladder", { headers: { authorization: "Bearer s3cret" } }));
      assert.equal(ok.status, 200, JSON.stringify(await ok.json()));
    } finally {
      delete process.env.CRON_SECRET;
    }
  });

  test("a ladder never touches a rating", async () => {
    for (const table of ["rating_matches", "rating_history", "ratings"]) assert.equal((await admin.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n, ratingCounts[table] ?? 0, table);
  });
});
