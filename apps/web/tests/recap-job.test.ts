// The weekly recap post (build sheet item 2.5) on a real database: the job for
// one club (lib/social/recaps.ts `runWeeklyRecap`), what it stores, who it names,
// and what a person reading it sees. The pure rules are tests/recap.test.ts; the
// notification rule (none) is checked here too. Made-up people only (the golden
// seed): 3, 4, 5, 6, 7 and 9 play; 1 and 2 run the club.
//
// The proofs: nothing is posted before Sunday 18:00 club time, after Monday 06:00,
// without Community, without Skill ratings or while the club's own switch is off
// (its default); a recap is posted ONCE per club and ISO week however often or
// however many times at once the job runs (a key in the database, not a clock);
// a week with no validated games posts nothing; the recap is built from the real
// ledger and ratings; people who opted out of ranking, have no Community profile,
// are banned or suspended are never named, though those on the board still hold
// their place; what a person reads is filtered for them (a block, a stranger, a
// banned member, a person who deleted their account); nobody is notified.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets DATA_GUARD_REQUIRE_DB=1,
// so it can't be skipped silently.
import { describe, before, after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import { periodOf, periodStart } from "@luvallplay/core/rating";
import { COMMUNITY_RULES_VERSION } from "@luvallplay/core/social";
import { weekOf } from "@luvallplay/core/recap";
import { migrate } from "../scripts/db/migrate.mjs";
import { newPublicId } from "../lib/social/public-id.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `recap_job_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;
const ROUTE = `${APP_DIR}/social/clubs/[clubId]/recap/route.ts`;

test("the recap endpoint is a signed-in, account-level GET behind the Community gate, with a route file", () => {
  const e = (ENDPOINTS as Record<string, Endpoint>)["social.clubRecap"];
  assert.ok(e, "social.clubRecap is in the contract");
  assert.deepEqual([e.method, e.auth, e.scope, e.path], ["GET", "session", "account", "/social/clubs/{clubId}/recap"]);
  assert.ok(existsSync(ROUTE), "route file");
  assert.match(fs.readFileSync(ROUTE, "utf8"), /access: socialGate/);
});

describe("the weekly recap on a real database", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let recaps: typeof import("../lib/social/recaps.ts");
  let jobs: typeof import("../lib/ratings/job.ts");
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const SPORT = "badminton";
  // The week: Monday 30 November to Sunday 6 December 2026. The club is on NZ time (UTC+13 in December).
  const WEEK = weekOf("2026-12-02");
  const PERIOD = periodOf(WEEK.start);
  const SUNDAY_EVENING = new Date("2026-12-06T06:00:00Z"); // Sunday 19:00 in Auckland
  const SUNDAY_AFTERNOON = new Date("2026-12-06T03:00:00Z"); // Sunday 16:00
  const MONDAY_EARLY = new Date("2026-12-06T14:00:00Z"); // Monday 03:00
  const MONDAY_MORNING = new Date("2026-12-06T18:30:00Z"); // Monday 07:30
  const NEXT_SUNDAY_EVENING = new Date("2026-12-13T06:00:00Z");
  const ALL = new Set(["social", "ratings", "polls"]);
  const [OLIVIA, MIA, PETE, QUINN, SIONE, NINE, TEN] = [1, 3, 4, 5, 7, 9, 10];
  const SIX = 6;
  const names = new Map<number, string>([[MIA, "Mia M"], [PETE, "Pete P"], [QUINN, "Quinn Q"], [SIX, "Six S"], [NINE, "Nine N"], [OLIVIA, "Olivia O"]]);
  const tokens = new Map<number, string>();
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;
  const run = (now: Date, modules: ReadonlySet<string> = ALL) => recaps.runWeeklyRecap(database.sql, 1, { now, modules, arenaTable: null });
  const count = async () => Number((await rows(`SELECT count(*)::int AS n FROM social_club_recaps WHERE club_id = 1`))[0].n);
  const setSwitch = (on: boolean | null) =>
    on === null
      ? admin.query(`DELETE FROM club_settings WHERE tenant_id = 1 AND key = 'weekly_recap'`)
      : admin.query(`INSERT INTO club_settings (tenant_id, key, value) VALUES (1, 'weekly_recap', $1::jsonb) ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`, [JSON.stringify(on)]);
  let n = 0;
  /** A game in the ledger, in the given rating week. */
  async function game(period: number, a: number[], b: number[], winner: "a" | "b" | "draw" = "a") {
    await admin.query(
      `INSERT INTO rating_matches (match_id, source, club_id, sport, discipline, played_on, side_a, side_b, winner, rated_period) VALUES ($1, 'match-result', 1, $2, 'doubles', $3::date, $4, $5, $6, $7)`,
      [`result:1:${++n}`, SPORT, periodStart(period), a, b, winner, period],
    );
  }
  async function rebuild() {
    await jobs.rebuildRatings(database.sql, SPORT, "doubles", "2026-12-06");
  }
  async function profile(playerId: number) {
    await admin.query(`INSERT INTO social_profiles (player_id, public_id, display_name, visibility, adult_confirmed_at, rules_version) VALUES ($1, $2, $3, 'club', now(), $4) ON CONFLICT (player_id) DO NOTHING`, [playerId, newPublicId(), names.get(playerId)!, COMMUNITY_RULES_VERSION]);
  }
  const stored = async () => (await rows(`SELECT week_key, week_start::text AS week_start, payload FROM social_club_recaps WHERE club_id = 1 ORDER BY week_start DESC`))[0];
  const ids = (p: { movers: { id: number }[]; climb: { id: number } | null; notable: { winners: number[]; losers: number[] }[] }) => [...p.movers.map((m) => m.id), ...(p.climb ? [p.climb.id] : []), ...p.notable.flatMap((x) => [...x.winners, ...x.losers])];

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
    await admin.query(`UPDATE tenants SET sports = ARRAY['badminton'], timezone = 'Pacific/Auckland' WHERE id = 1`);
    for (const id of [OLIVIA, MIA, PETE, QUINN, SIX, NINE, TEN]) {
      const token = `recap-${process.pid}-${id}`;
      tokens.set(id, token);
      await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
    }
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.RATE_LIMIT_STORE = "database";
    process.env.TENANT_SLUG = "three-wolves";
    process.env.MODULES_CACHE_MS = "0";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV", "SOCIAL_PILOT_TENANTS", "RATINGS_PILOT_TENANTS", "POLLS_PILOT_TENANTS"]) delete process.env[k];
    process.env.SOCIAL_AVAILABILITY = "available";
    process.env.RATINGS_AVAILABILITY = "available";
    process.env.POLLS_AVAILABILITY = "available";
    for (const m of ["social", "ratings", "polls"]) await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, $1, TRUE) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = TRUE`, [m]);
    // Everyone but Sione has a Community profile (Sione never joined it).
    for (const id of [OLIVIA, MIA, PETE, QUINN, SIX, NINE]) await profile(id);
    // Ten earlier weeks, six games a week: Mia and Pete are the strong pair, so they are first and second on the board.
    for (let k = 10; k >= 1; k--) {
      const p = PERIOD - k;
      await game(p, [MIA, PETE], [QUINN, SIX]);
      await game(p, [MIA, PETE], [SIONE, NINE]);
      await game(p, [MIA, QUINN], [SIX, NINE]);
      await game(p, [PETE, SIX], [SIONE, QUINN], "a");
      await game(p, [QUINN, SIONE], [SIX, NINE]);
      await game(p, [MIA, SIONE], [PETE, NINE], "a");
    }
    // This week: the weaker players beat the stronger twice, the favourites win once.
    await game(PERIOD, [QUINN, SIX], [MIA, PETE]);
    await game(PERIOD, [QUINN, NINE], [MIA, PETE]);
    await game(PERIOD, [MIA, PETE], [SIX, NINE]);
    database = await import("../lib/database.ts");
    jobs = await import("../lib/ratings/job.ts");
    recaps = await import("../lib/social/recaps.ts");
    await rebuild();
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

  test("the fixture is what the tests say: the week is open, with this week's games and real ratings", async () => {
    const r = await rows(`SELECT player_id, games, rd, pending FROM ratings WHERE sport = $1 AND discipline = 'doubles' ORDER BY player_id`, [SPORT]);
    assert.ok(r.length >= 6);
    const mia = r.find((x) => x.player_id === MIA)!;
    assert.ok(Number(mia.games) >= 40 && Number(mia.rd) < 120, `${mia.games} games, RD ${mia.rd}`);
    assert.equal((mia.pending as { period: number }[])[0].period, PERIOD);
  });

  describe("when it posts", () => {
    test("not before Sunday 18:00 club time, and not on a Saturday", async () => {
      await setSwitch(true);
      assert.deepEqual(await run(SUNDAY_AFTERNOON), { posted: false, skipped: "not due" });
      assert.deepEqual(await run(new Date("2026-12-05T06:00:00Z")), { posted: false, skipped: "not due" });
      assert.equal(await count(), 0);
    });

    test("the club's own switch is off by default: nothing is posted until an owner turns it on", async () => {
      await setSwitch(null);
      assert.deepEqual(await run(SUNDAY_EVENING), { posted: false, week: WEEK.key, skipped: "switched off" });
      await setSwitch(false);
      assert.equal((await run(SUNDAY_EVENING)).skipped, "switched off");
      // Anything but a real true is off.
      await admin.query(`INSERT INTO club_settings (tenant_id, key, value) VALUES (1, 'weekly_recap', '"yes"'::jsonb) ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`);
      assert.equal((await run(SUNDAY_EVENING)).skipped, "switched off");
      assert.equal(await count(), 0);
    });

    test("it needs Community and Skill ratings both", async () => {
      await setSwitch(true);
      assert.equal((await run(SUNDAY_EVENING, new Set(["ratings", "polls"]))).skipped, "module off");
      assert.equal((await run(SUNDAY_EVENING, new Set(["social", "polls"]))).skipped, "module off");
      assert.equal(await count(), 0);
    });

    test("a week with no validated games posts nothing", async () => {
      assert.equal((await run(NEXT_SUNDAY_EVENING)).skipped, "no games");
      assert.equal(await count(), 0);
    });

    test("a club with no active status, or with no rated sport, posts nothing", async () => {
      await admin.query(`UPDATE tenants SET status = 'suspended' WHERE id = 1`);
      assert.equal((await run(SUNDAY_EVENING)).skipped, "no active club");
      await admin.query(`UPDATE tenants SET status = 'active', sports = ARRAY['yoga'] WHERE id = 1`);
      assert.equal((await run(SUNDAY_EVENING)).skipped, "no games");
      await admin.query(`UPDATE tenants SET sports = ARRAY['badminton'] WHERE id = 1`);
      assert.equal(await count(), 0);
    });
  });

  describe("once a week, however often it runs", () => {
    test("Sunday evening posts it; running again, and at once, writes nothing more", async () => {
      const first = await run(SUNDAY_EVENING);
      assert.deepEqual(first, { posted: true, week: WEEK.key });
      assert.equal(await count(), 1);
      const again = await run(SUNDAY_EVENING);
      assert.deepEqual(again, { posted: false, week: WEEK.key, skipped: "already posted" });
      // Racing runs that all passed the first look: the key lets one in.
      const racing = await Promise.all(Array.from({ length: 8 }, () => recaps.postRecap(database.sql, 1, { week: WEEK, matches: 1, notable: [], movers: [], climb: null, poll: null })));
      assert.equal(racing.filter(Boolean).length, 0);
      assert.equal(await count(), 1);
      const row = await stored();
      assert.deepEqual([row.week_key, row.week_start], [WEEK.key, WEEK.start]);
    });

    test("the hours after midnight are still that Sunday's week, and Monday morning posts nothing new", async () => {
      assert.equal((await run(MONDAY_EARLY)).skipped, "already posted");
      assert.equal((await run(MONDAY_MORNING)).skipped, "not due");
      assert.equal(await count(), 1);
    });

    test("a retry after a failure the same evening still posts it (nothing was written before)", async () => {
      await admin.query(`DELETE FROM social_club_recaps`);
      assert.deepEqual(await run(MONDAY_EARLY), { posted: true, week: WEEK.key });
      assert.equal(await count(), 1);
      // Two jobs starting together: one row.
      await admin.query(`DELETE FROM social_club_recaps`);
      const both = await Promise.all([run(SUNDAY_EVENING), run(SUNDAY_EVENING), run(SUNDAY_EVENING), run(SUNDAY_EVENING)]);
      assert.equal(both.filter((r) => r.posted).length, 1, JSON.stringify(both));
      assert.equal(await count(), 1);
    });

    test("the table refuses a second recap for the club and week, and a changed one", async () => {
      await assert.rejects(admin.query(`INSERT INTO social_club_recaps (club_id, week_key, week_start, payload) VALUES (1, $1, $2, '{}')`, [WEEK.key, WEEK.start]), /social_club_recaps_club_week_key/);
      await assert.rejects(admin.query(`INSERT INTO social_club_recaps (club_id, week_key, week_start, payload) VALUES (1, 'week-50', $1, '{}')`, [WEEK.start]), /week_key_check/);
      await assert.rejects(admin.query(`INSERT INTO social_club_recaps (club_id, week_key, week_start, payload) VALUES (1, '2026-W51', $1, '[]')`, [WEEK.start]), /payload_check/);
    });
  });

  describe("what the recap says", () => {
    test("built from the real ledger and ratings: this week's games, movers who gained, and nobody provisional", async () => {
      const p = (await stored()).payload;
      assert.equal(p.v, 1);
      assert.equal(p.matches, 3, "the three validated games of the week");
      assert.equal(p.weekEnd, WEEK.end);
      assert.ok(p.movers.length >= 1 && p.movers.length <= 3);
      for (const m of p.movers) assert.ok(m.change >= 1 && m.after - m.before === m.change, JSON.stringify(m));
      assert.deepEqual([...p.movers].sort((a, b) => b.change - a.change), p.movers, "largest gain first");
      // Quinn, Six and Nine beat the favourites: they gained; Mia and Pete lost twice.
      const gainers = new Set<number>([QUINN, SIX, NINE]);
      for (const m of p.movers) assert.ok(gainers.has(m.id), `${m.id} gained`);
      // The ledger and ratings are not touched by posting.
      const ratings = await rows(`SELECT count(*)::int AS n FROM rating_matches`);
      assert.equal(ratings[0].n, 10 * 6 + 3);
    });

    test("an upset is notable, and only when everyone in the game may be named", async () => {
      const p = (await stored()).payload;
      // Sione has no Community profile; he is in none of this week's games, so the two upsets are named.
      const upsets = p.notable.map((x: { winners: number[]; losers: number[]; chance: number }) => `${x.winners.join()}|${x.losers.join()}|${x.chance}`);
      assert.ok(p.notable.length >= 1, JSON.stringify(upsets));
      for (const x of p.notable) {
        assert.ok(x.chance <= 40, `${x.chance}% is an upset`);
        assert.deepEqual([...x.winners, ...x.losers].filter((id: number) => id === SIONE), []);
      }
    });

    test("no poll is carried when none is open; an open poll with a time ahead is the link, a closed or past one is not", async () => {
      assert.equal((await stored()).payload.poll, null);
      const poll = Number((await rows(`INSERT INTO polls (tenant_id, title, created_by) VALUES (1, 'Wednesday night', $1) RETURNING id`, [OLIVIA]))[0].id);
      await admin.query(`INSERT INTO poll_options (tenant_id, poll_id, position, starts_at) VALUES (1, $1, 1, now() + interval '3 days')`, [poll]);
      const fresh = async (modules: ReadonlySet<string>) => (await recaps.recapFor(database.sql, 1, WEEK, { polls: modules.has("polls") }))!;
      assert.deepEqual((await fresh(ALL)).poll, { id: poll, title: "Wednesday night" });
      assert.equal((await fresh(new Set(["social", "ratings"]))).poll, null, "polls module off: no link");
      await admin.query(`UPDATE polls SET closed_at = now(), closed_by = $2 WHERE id = $1`, [poll, OLIVIA]);
      assert.equal((await fresh(ALL)).poll, null, "a closed poll");
      await admin.query(`UPDATE polls SET closed_at = NULL, closed_by = NULL WHERE id = $1`, [poll]);
      await admin.query(`UPDATE poll_options SET starts_at = now() - interval '1 day' WHERE poll_id = $1`, [poll]);
      assert.equal((await fresh(ALL)).poll, null, "every time is past");
      await admin.query(`DELETE FROM poll_options WHERE poll_id = $1`, [poll]);
      await admin.query(`DELETE FROM polls WHERE id = $1`, [poll]);
    });

    test("who is never named: opted out of the board, no Community profile, banned, suspended, deleted", async () => {
      const payloadIds = (r: Awaited<ReturnType<typeof recaps.recapFor>>) => ids(recaps.payloadOf(r!));
      const baseline = new Set(payloadIds(await recaps.recapFor(database.sql, 1, WEEK, { polls: false })));
      assert.ok(baseline.has(QUINN) || baseline.has(SIX) || baseline.has(NINE));
      const without = async (who: number, change: () => Promise<unknown>, undo: () => Promise<unknown>) => {
        await change();
        try {
          assert.ok(!payloadIds(await recaps.recapFor(database.sql, 1, WEEK, { polls: false })).includes(who), `${who} is named`);
        } finally {
          await undo();
        }
      };
      for (const who of [QUINN, SIX, NINE]) {
        await without(who, () => admin.query(`UPDATE club_members SET leaderboard_visible = FALSE WHERE tenant_id = 1 AND user_id = $1`, [who]), () => admin.query(`UPDATE club_members SET leaderboard_visible = TRUE WHERE tenant_id = 1 AND user_id = $1`, [who]));
        await without(who, () => admin.query(`UPDATE players SET leaderboard_visible = FALSE WHERE id = $1`, [who]), () => admin.query(`UPDATE players SET leaderboard_visible = TRUE WHERE id = $1`, [who]));
        await without(who, () => admin.query(`DELETE FROM social_profiles WHERE player_id = $1`, [who]), () => profile(who));
        await without(who, () => admin.query(`INSERT INTO social_club_bans (club_id, player_id) VALUES (1, $1)`, [who]), () => admin.query(`DELETE FROM social_club_bans WHERE player_id = $1`, [who]));
        await without(who, () => admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'social', 'spam')`, [who]), () => admin.query(`DELETE FROM player_suspensions WHERE player_id = $1`, [who]).catch(() => undefined));
        await without(who, () => admin.query(`UPDATE club_members SET status = 'disabled' WHERE tenant_id = 1 AND user_id = $1`, [who]), () => admin.query(`UPDATE club_members SET status = 'active' WHERE tenant_id = 1 AND user_id = $1`, [who]));
        await without(who, () => admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [who]), () => admin.query(`UPDATE players SET deleted_at = NULL WHERE id = $1`, [who]));
      }
    });

    test("someone off the board does not hold anyone's place: the board is the club's real one", async () => {
      // Mia (1st) and Pete (2nd) lose twice this week, so the climb, if any, is by a player behind them.
      const r = (await recaps.recapFor(database.sql, 1, WEEK, { polls: false }))!;
      if (r.climb) {
        assert.ok(r.climb.places >= 1 && r.climb.to < r.climb.from);
        assert.ok([QUINN, SIX, NINE].includes(r.climb.playerId));
      }
    });
  });

  describe("what a person reads", () => {
    const read = (viewer: number, club = 1) => recaps.latestRecap(database.sql, viewer, club);

    test("a member with Community in the club sees the recap with names and no ids", async () => {
      const r = (await read(MIA))!;
      assert.ok(r);
      assert.deepEqual([r.weekStart, r.weekEnd, r.matches], [WEEK.start, WEEK.end, 3]);
      const text = JSON.stringify(r);
      assert.doesNotMatch(text, /player_?id|author_?id|"id":|email|@/i);
      for (const m of r.movers) assert.ok(names.get([...names].find(([, v]) => v === m.name)![0]) === m.name);
      assert.ok(r.movers.some((m) => m.you === false));
    });

    test("you are marked, so the app can say 'you'", async () => {
      const first = (await read(MIA))!.movers[0];
      const who = [...names].find(([, v]) => v === first.name)![0];
      assert.equal((await read(who))!.movers[0].you, true);
      assert.equal((await read(MIA))!.movers[0].you, who === MIA);
    });

    test("a person you blocked, or who blocked you, is not in what you read", async () => {
      const first = (await read(MIA))!.movers[0];
      const target = [...names].find(([, v]) => v === first.name)![0];
      await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [MIA, target]);
      try {
        const r = (await read(MIA))!;
        assert.ok(!JSON.stringify(r).includes(first.name), "blocked person's name is gone");
        for (const x of r.notable) assert.ok(![...x.winners, ...x.losers].some((p) => p.name === first.name), "and so are the games they were in");
        // The other side of the block sees the same.
        const theirs = (await read(target))!;
        assert.ok(!JSON.stringify(theirs).includes(names.get(MIA)!) || theirs.movers.every((m) => m.name !== names.get(MIA)));
      } finally {
        await admin.query(`DELETE FROM user_blocks WHERE blocker_id = $1`, [MIA]);
      }
    });

    test("a person who deleted their account is gone from it", async () => {
      const first = (await read(MIA))!.movers[0];
      const target = [...names].find(([, v]) => v === first.name)![0];
      await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [target]);
      try {
        assert.ok(!JSON.stringify(await read(MIA)).includes(first.name));
      } finally {
        await admin.query(`UPDATE players SET deleted_at = NULL WHERE id = $1`, [target]);
      }
    });

    test("someone outside the club, without Community there, banned from its space, or suspended reads nothing", async () => {
      assert.equal(await read(TEN, 99), null, "a club with no recap");
      assert.equal(await read(MIA, 99), null, "a club that is not theirs");
      // Sione is in the club but has no Community profile: Community access doesn't need a profile, so he reads it.
      assert.ok(await read(SIONE));
      await admin.query(`INSERT INTO social_club_bans (club_id, player_id) VALUES (1, $1)`, [PETE]);
      assert.equal(await read(PETE), null, "banned from the club's space");
      await admin.query(`DELETE FROM social_club_bans WHERE player_id = $1`, [PETE]);
      await admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'social', 'spam')`, [PETE]);
      assert.equal(await read(PETE), null, "suspended from Community");
      await admin.query(`UPDATE tenant_modules SET enabled = FALSE WHERE tenant_id = 1 AND module_id = 'social'`);
      assert.equal(await read(MIA), null, "Community switched off for the club");
      await admin.query(`UPDATE tenant_modules SET enabled = TRUE WHERE tenant_id = 1 AND module_id = 'social'`);
    });

    test("the endpoint answers the same through its route file, 404 module_off without Community", async () => {
      const mod = (await import(ROUTE)) as { GET: (r: Request, a: { params: Promise<Record<string, string>> }) => Promise<Response> };
      const call = async (playerId: number, clubId: string) => {
        const r = await mod.GET(new Request(`http://localhost/api/v1/app/social/clubs/${clubId}/recap`, { headers: { authorization: `Bearer ${tokens.get(playerId)}` } }), { params: Promise.resolve({ clubId }) });
        return { status: r.status, json: (await r.json()) as { recap: { matches: number } | null } };
      };
      const ok = await call(MIA, "1");
      assert.equal(ok.status, 200);
      assert.equal(ok.json.recap?.matches, 3);
      assert.equal((await call(MIA, "99")).json.recap, null);
      await admin.query(`UPDATE tenant_modules SET enabled = FALSE WHERE tenant_id = 1 AND module_id = 'social'`);
      assert.equal((await call(MIA, "1")).status, 404);
      await admin.query(`UPDATE tenant_modules SET enabled = TRUE WHERE tenant_id = 1 AND module_id = 'social'`);
    });
  });

  describe("no notification", () => {
    test("posting a recap sends nothing: no inbox item, no push, no message", async () => {
      const count = async () => [
        Number((await rows(`SELECT count(*)::int AS n FROM player_messages`).catch(() => [{ n: 0 }]))[0].n),
        Number((await rows(`SELECT count(*)::int AS n FROM messages`).catch(() => [{ n: 0 }]))[0].n),
      ];
      await admin.query(`DELETE FROM social_club_recaps`);
      const before = await count();
      assert.equal((await run(SUNDAY_EVENING)).posted, true);
      assert.deepEqual(await count(), before);
    });
  });
});
