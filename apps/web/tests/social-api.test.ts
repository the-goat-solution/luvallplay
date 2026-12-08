// Social plan, Task 5: the `social.*` and `moderation.*` endpoints of the
// players' app API, through their real route files and the real wrapper
// (lib/app-api.ts), on a real Postgres. Made-up people only.
//
// The contract test the plan asks for walks EVERY endpoint id with these
// prefixes (so a new one is covered the day it is added) and expects
// `404 module_off` when the person has no access, whatever is sent: the
// access check runs before the limiter and before the path, the query and
// the body are read. Then a few answers are checked end to end: the library's
// refusals as HTTP codes, and "can't see it" answering exactly as "nobody has
// that id".
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import { COMMUNITY_RULES_VERSION } from "@luvallplay/core/social";
import { migrate } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `social_api_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;

/** The endpoints Social's access check guards. */
const PREFIXES = ["social.", "moderation."];
const guarded = () => Object.entries(ENDPOINTS as Record<string, Endpoint>).filter(([id]) => PREFIXES.some((p) => id.startsWith(p)));
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;
/** A value of the right shape for each path parameter, so only access decides. */
const PARAM_VALUES: Record<string, string> = { id: "1", clubId: "1" };
const personId = "AbCdEf123456";

/** Writes that undo each other: one limit for the two (the plan gives each pair one). */
const PAIRS = [
  ["social.follow", "social.unfollow"],
  ["social.post", "social.deletePost"],
  ["social.comment", "social.deleteComment"],
  ["social.kudos", "social.unkudos"],
] as const;

test("each pair of writes that undo each other has the same limit on both, and its routes share one count", () => {
  for (const [a, b] of PAIRS) {
    const [ea, eb] = [a, b].map((id) => (ENDPOINTS as Record<string, Endpoint>)[id]);
    assert.deepEqual(ea.rateLimit, eb.rateLimit, `${a} / ${b}`);
    for (const e of [ea, eb]) assert.match(fs.readFileSync(routeFile(e), "utf8"), new RegExp(`rateKey: pairKey\\("${a.replace(".", "\\.")}"\\)`), `${a} / ${b}: ${routeFile(e)}`);
  }
});

test("Social's endpoints are signed-in account endpoints with no module of their own, every write's limit fails closed, and each has a route file", () => {
  const all = guarded();
  assert.ok(all.some(([id]) => id.startsWith("social.")), "there are social.* endpoints");
  for (const [id, e] of all) {
    assert.equal(e.auth, "session", id);
    assert.equal(e.scope, "account", id);
    assert.equal(e.module, undefined, `${id}: a module is only checked on club endpoints; Social's check is the route's access option`);
    if (e.method !== "GET") assert.equal(e.rateLimit.failClosed, true, `${id}: a write's limit must fail closed`);
    assert.ok(existsSync(routeFile(e)), `${id}: no route file at ${routeFile(e)}`);
    const src = fs.readFileSync(routeFile(e), "utf8");
    assert.match(src, /access: (socialGate|socialMeGate|moderationGate)\b/, `${id}: the route doesn't pass Social's access check`);
  }
});

describe("Social's endpoints over HTTP", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  // Golden seed accounts in Three Wolves (club 1): 3 Mia, 4 Pete, 5 Quinn.
  const MIA = 3;
  const PETE = 4;
  const QUINN = 5;
  const tokens = new Map<number, string>();
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function handlerFor(id: string): Promise<{ e: Endpoint; handle: Handler }> {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    const mod = (await import(routeFile(e))) as Record<string, Handler>;
    assert.equal(typeof mod[e.method], "function", `${id}: ${routeFile(e)} exports no ${e.method}`);
    return { e, handle: mod[e.method] };
  }
  /** Calls endpoint `id` as `playerId`. `params` fills the path; `raw` is the body as sent. */
  async function call(id: string, playerId: number, o: { params?: Record<string, string>; query?: string; body?: unknown; raw?: string } = {}) {
    const { e, handle } = await handlerFor(id);
    const params = o.params ?? Object.fromEntries([...e.path.matchAll(/\{(\w+)\}/g)].map(([, k]) => [k, PARAM_VALUES[k]]));
    const path = e.path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(params[k] ?? ""));
    const body = o.raw !== undefined ? o.raw : o.body !== undefined ? JSON.stringify(o.body) : e.method === "GET" ? undefined : "{}";
    const r = await handle(
      new Request(`http://localhost/api/v1/app${path}${o.query ? `?${o.query}` : ""}`, {
        method: e.method,
        headers: { authorization: `Bearer ${tokens.get(playerId)}`, "content-type": "application/json" },
        ...(e.method === "GET" ? {} : { body }),
      }),
      { params: Promise.resolve(params) },
    );
    return { status: r.status, json: (await r.json()) as Record<string, unknown> };
  }
  const said = (r: { status: number; json: unknown }) => `${r.status} ${JSON.stringify(r.json)}`;
  const counted = async (playerId: number) => Number((await rows(`SELECT count(*)::int AS n FROM rate_limits WHERE key_hash = ANY($1)`, [guarded().map(([id]) => sha(`app:${id}:p${playerId}`))]))[0].n);
  /** Social's switch for club 1; each test starts with no requests counted. */
  const setSocial = async (on: boolean) => {
    await admin.query(`DELETE FROM rate_limits`);
    await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'social', $1), (1, 'moderation', $1) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = $1`, [on]);
  };
  const join = (playerId: number, displayName: string) =>
    call("social.join", playerId, { body: { displayName, visibility: "club", adultConfirmed: true, rulesVersion: COMMUNITY_RULES_VERSION } });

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
    for (const id of [MIA, PETE, QUINN]) {
      const token = `social-api-${process.pid}-${id}`;
      tokens.set(id, token);
      await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
    }
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    // The shared store, so "nothing was counted" can be read from the table.
    process.env.RATE_LIMIT_STORE = "database";
    process.env.TENANT_SLUG = "three-wolves";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV", "SOCIAL_PILOT_TENANTS", "SOCIAL_AVAILABILITY", "MARKET_PILOT_TENANTS", "MARKET_AVAILABILITY", "MODERATION_KEKS"]) delete process.env[k];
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

  test("access off: every endpoint answers 404 module_off, whatever is sent, and nothing is counted", async () => {
    const bodies = ["{", '"not a body"', "[]", "{}", '{"displayName":5}'];
    const offs: [string, () => Promise<unknown>][] = [
      // The deployment doesn't open Social for any club (no pilot list, no availability word).
      ["the deployment's switch", async () => (delete process.env.SOCIAL_AVAILABILITY, setSocial(true))],
      // The deployment would, but the club's own switch is off.
      ["the club's switch", async () => ((process.env.SOCIAL_AVAILABILITY = "available"), setSocial(false))],
    ];
    for (const [why, off] of offs) {
      await off();
      for (const [id, e] of guarded()) {
        for (const raw of e.method === "GET" ? [undefined] : bodies) {
          assert.equal(said(await call(id, MIA, { raw })), '404 {"error":"module_off"}', `${why}: ${id} ${raw ?? ""}`);
        }
        // A path parameter that can't be valid, and a query that can't either: still the access answer.
        if (e.path.includes("{")) {
          const params = Object.fromEntries([...e.path.matchAll(/\{(\w+)\}/g)].map(([, k]) => [k, "../x"]));
          assert.equal(said(await call(id, MIA, { params, raw: "{" })), '404 {"error":"module_off"}', `${why}: ${id} with a bad path`);
        }
        if (e.query) assert.equal(said(await call(id, MIA, { query: "before=x&beforeId=-1" })), '404 {"error":"module_off"}', `${why}: ${id} with a bad query`);
      }
      // Far past the tightest write limit: never a 429, because nothing is counted.
      for (let i = 0; i < 8; i++) assert.equal((await call("social.join", MIA, { raw: "{" })).status, 404);
      assert.equal(await counted(MIA), 0, why);
    }
    // Someone in no club at all (an account that left): the same.
    process.env.SOCIAL_AVAILABILITY = "available";
    await setSocial(true);
    await admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1`, [QUINN]);
    try {
      for (const [id] of guarded()) assert.equal(said(await call(id, QUINN, { raw: "{" })), '404 {"error":"module_off"}', `no club: ${id}`);
    } finally {
      await admin.query(`UPDATE club_members SET status = 'active' WHERE user_id = $1`, [QUINN]);
    }
  });

  test("access on: the same calls get past the check (a bad body is now a 400, not module_off)", async () => {
    process.env.SOCIAL_AVAILABILITY = "available";
    await setSocial(true);
    for (const [id, e] of guarded()) {
      const r = await call(id, PETE, { raw: '"not a body"' });
      assert.notEqual(r.json.error, "module_off", id);
      if (e.body) assert.equal(said(r), '400 {"error":"bad_request"}', id);
      else assert.ok(r.status < 500, `${id}: ${said(r)}`);
    }
  });

  test("social.me: the person's access, profile, the rules' version and their clubs; joining and its refusals", async () => {
    process.env.SOCIAL_AVAILABILITY = "available";
    await setSocial(true);
    await admin.query(`DELETE FROM social_profiles WHERE player_id = $1`, [MIA]);
    const before = await call("social.me", MIA);
    assert.equal(before.status, 200);
    assert.deepEqual(
      { ...before.json, limits: undefined },
      { access: "on", profile: null, rulesVersion: COMMUNITY_RULES_VERSION, rulesCurrent: false, clubs: [{ id: 1, slug: "three-wolves", name: (await rows(`SELECT name FROM tenants WHERE id = 1`))[0].name }], limits: undefined, photoUpload: null },
    );
    const body = { displayName: "Smash Queen", visibility: "club", adultConfirmed: true, rulesVersion: COMMUNITY_RULES_VERSION };
    assert.equal(said(await call("social.join", MIA, { body: { ...body, adultConfirmed: false } })), '400 {"error":"adult_required"}');
    assert.equal(said(await call("social.join", MIA, { body: { ...body, rulesVersion: "2000-01" } })), '409 {"error":"rules_outdated"}');
    assert.equal(said(await call("social.join", MIA, { body: { ...body, displayName: "   " } })), '400 {"error":"name_required"}');
    assert.equal(said(await call("social.join", MIA, { body: { ...body, displayName: "x".repeat(41) } })), '400 {"error":"name_too_long"}');
    assert.equal(said(await call("social.updateProfile", MIA, { body: { bio: "hi" } })), '409 {"error":"not_joined"}');
    const joined = await call("social.join", MIA, { body });
    assert.equal(joined.status, 200);
    const profile = joined.json.profile as Record<string, unknown>;
    assert.deepEqual([profile.displayName, profile.visibility, profile.bio, profile.avatarUrl], ["Smash Queen", "club", null, null]);
    assert.match(String(profile.publicId), /^[0-9A-Za-z]{12}$/);
    const me = await call("social.me", MIA);
    assert.deepEqual([me.json.access, (me.json.profile as Record<string, unknown>).publicId, me.json.rulesCurrent], ["on", profile.publicId, true]);
    // The profile picture: the one the leaderboard shows (it passed the image check at upload), only while the person
    // shows on the leaderboard; never a non-https address.
    const seenAs = async () => ((await call("social.me", MIA)).json.profile as Record<string, unknown>).avatarUrl;
    await rows(`UPDATE players SET avatar_url = 'https://blob.test/avatars/mia.jpg', leaderboard_visible = TRUE WHERE id = $1 RETURNING id`, [MIA]);
    assert.equal(await seenAs(), "https://blob.test/avatars/mia.jpg");
    await rows(`UPDATE players SET leaderboard_visible = FALSE WHERE id = $1 RETURNING id`, [MIA]);
    assert.equal(await seenAs(), null);
    await rows(`UPDATE players SET avatar_url = 'http://insecure.test/a.jpg', leaderboard_visible = TRUE WHERE id = $1 RETURNING id`, [MIA]);
    assert.equal(await seenAs(), null);
    await rows(`UPDATE players SET avatar_url = NULL WHERE id = $1 RETURNING id`, [MIA]);
    const updated = await call("social.updateProfile", MIA, { body: { bio: "Fridays at Pioneer", visibility: "everyone" } });
    assert.deepEqual([updated.status, (updated.json.profile as Record<string, unknown>).bio, (updated.json.profile as Record<string, unknown>).visibility], [200, "Fridays at Pioneer", "everyone"]);
    // Nothing sent carries the account's id or real name.
    const text = JSON.stringify([me.json, updated.json]);
    assert.ok(!text.includes("Golden3") && !text.includes('"id":3') && !text.includes("mia.member"), text);
  });

  test("a suspended person: social.me says so, every other social endpoint is 403 suspended before anything is read", async () => {
    process.env.SOCIAL_AVAILABILITY = "available";
    await setSocial(true);
    await admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'social', 'spam')`, [QUINN]);
    try {
      const me = await call("social.me", QUINN);
      assert.deepEqual([me.status, me.json.access, me.json.profile, me.json.clubs], [200, "suspended", null, []]);
      for (const [id] of guarded()) {
        if (id === "social.me" || !id.startsWith("social.")) continue;
        assert.equal(said(await call(id, QUINN, { raw: "{" })), '403 {"error":"suspended"}', id);
      }
      // Reporting and blocking stay open to them.
      assert.deepEqual(await call("moderation.blocks", QUINN), { status: 200, json: { blocked: [] } });
      assert.equal(said(await call("moderation.report", QUINN, { body: { targetType: "post", targetId: 987654321, reason: "spam" } })), '404 {"error":"not_found"}');
    } finally {
      await admin.query(`DELETE FROM player_suspensions WHERE player_id = $1`, [QUINN]);
    }
  });

  test("posts, comments, kudos, follows and the feed answer with the library's results as HTTP codes", async () => {
    process.env.SOCIAL_AVAILABILITY = "available";
    await setSocial(true);
    await admin.query(`TRUNCATE social_post_photos, social_follows, user_blocks, social_tags, social_kudos, social_comments, social_posts, social_profiles`);
    const mia = String(((await join(MIA, "Smash Queen")).json.profile as Record<string, unknown>).publicId);
    const pete = String(((await join(PETE, "Pete the Smash")).json.profile as Record<string, unknown>).publicId);

    assert.equal(said(await call("social.post", MIA, { body: { clubId: 1, body: "  " } })), '400 {"error":"required"}');
    assert.equal(said(await call("social.post", MIA, { body: { clubId: 1, body: "x".repeat(501) } })), '400 {"error":"too_long"}');
    assert.equal(said(await call("social.post", MIA, { body: { clubId: 999, body: "Hello" } })), '403 {"error":"not_member"}');
    assert.equal(said(await call("social.post", MIA, { body: { clubId: 1, body: "Hello", photoId: 424242 } })), '404 {"error":"photo_not_found"}');
    assert.equal(said(await call("social.post", QUINN, { body: { clubId: 1, body: "Hello" } })), '409 {"error":"not_joined"}');
    const made = await call("social.post", MIA, { body: { clubId: 1, body: "Great games tonight" } });
    assert.equal(made.status, 201);
    const post = made.json.post as Record<string, unknown>;
    assert.deepEqual([post.kind, post.state], ["text", "visible"]);
    const postId = String(post.id);

    const feed = await call("social.feed", PETE);
    assert.deepEqual([feed.status, (feed.json.posts as Record<string, unknown>[]).map((p) => p.id)], [200, [post.id]]);
    assert.equal(said(await call("social.feed", PETE, { query: "before=2026-01-01T00:00:00Z" })), '400 {"error":"bad_request"}', "a cursor needs both halves");
    const paged = await call("social.feed", PETE, { query: `before=${encodeURIComponent("2000-01-01T00:00:00Z")}&beforeId=1` });
    assert.deepEqual([paged.status, paged.json.posts, paged.json.next], [200, [], null]);

    const comment = await call("social.comment", PETE, { params: { id: postId }, body: { body: "Well played" } });
    assert.equal(comment.status, 201);
    assert.equal(said(await call("social.comment", PETE, { params: { id: postId }, body: { body: "" } })), '400 {"error":"required"}');
    const comments = await call("social.comments", MIA, { params: { id: postId } });
    assert.deepEqual((comments.json.comments as Record<string, unknown>[]).map((c) => [c.body, (c.author as Record<string, unknown>).publicId, c.mine]), [["Well played", pete, false]]);
    assert.deepEqual((await call("social.kudos", PETE, { params: { id: postId } })).json, { kudos: 1, kudosByMe: true, myReaction: "kudos", reactions: { kudos: 1 } });
    assert.deepEqual((await call("social.kudos", PETE, { params: { id: postId } })).json, { kudos: 1, kudosByMe: true, myReaction: "kudos", reactions: { kudos: 1 } });
    assert.deepEqual((await call("social.unkudos", PETE, { params: { id: postId } })).json, { kudos: 0, kudosByMe: false, reactions: {} });
    // Reaction types (C8a): a type in the body gives or changes it; one the server doesn't know is refused.
    assert.deepEqual((await call("social.kudos", PETE, { params: { id: postId }, body: { reaction: "fire" } })).json, { kudos: 1, kudosByMe: true, myReaction: "fire", reactions: { fire: 1 } });
    assert.deepEqual((await call("social.kudos", PETE, { params: { id: postId }, body: { reaction: "brilliant" } })).json, { kudos: 1, kudosByMe: true, myReaction: "brilliant", reactions: { brilliant: 1 } });
    assert.deepEqual((await call("social.kudos", PETE, { params: { id: postId } })).json, { kudos: 1, kudosByMe: true, myReaction: "brilliant", reactions: { brilliant: 1 } }, "no body (an older app) keeps the type");
    assert.equal(said(await call("social.kudos", PETE, { params: { id: postId }, body: { reaction: "wave" } })), '400 {"error":"bad_request"}');
    const who = await call("social.kudosList", MIA, { params: { id: postId } });
    assert.deepEqual((who.json.people as Record<string, unknown>[]).map((p) => [p.publicId, p.reaction]), [[pete, "brilliant"]]);
    assert.deepEqual((await call("social.unkudos", PETE, { params: { id: postId } })).json, { kudos: 0, kudosByMe: false, reactions: {} });

    assert.equal(said(await call("social.follow", PETE, { params: { id: mia } })), '200 {"ok":true}');
    assert.equal(said(await call("social.follow", PETE, { params: { id: pete } })), '400 {"error":"self"}');
    const seen = await call("social.profile", PETE, { params: { id: mia } });
    assert.deepEqual([seen.json.profile && (seen.json.profile as Record<string, unknown>).followedByMe, (seen.json.profile as Record<string, unknown>).followers], [true, 1]);
    assert.equal(said(await call("social.unfollow", PETE, { params: { id: mia } })), '200 {"ok":true}');
    const theirPosts = await call("social.personPosts", PETE, { params: { id: mia } });
    assert.deepEqual((theirPosts.json.posts as Record<string, unknown>[]).map((p) => p.id), [post.id]);

    // Only the author deletes a post; a deleted one is gone like any missing one.
    assert.equal(said(await call("social.deletePost", PETE, { params: { id: postId } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("social.deleteComment", MIA, { params: { id: String(comment.json.comment && (comment.json.comment as Record<string, unknown>).id) } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("social.deleteComment", PETE, { params: { id: String((comment.json.comment as Record<string, unknown>).id) } })), '200 {"ok":true}');
    assert.equal(said(await call("social.deletePost", MIA, { params: { id: postId } })), '200 {"ok":true}');
    assert.equal(said(await call("social.comments", PETE, { params: { id: postId } })), '404 {"error":"not_found"}');
  });

  test("social.feed?club= narrows the feed to those clubs' spaces and never widens it", async () => {
    process.env.SOCIAL_AVAILABILITY = "available";
    await setSocial(true);
    await admin.query(`TRUNCATE social_post_photos, social_follows, user_blocks, social_tags, social_kudos, social_comments, social_posts, social_profiles`);
    const club2 = Number(
      (
        await rows(
          `INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
           SELECT 'hanoi-smash', 'Hanoi Smash', status, 'VN', 'han', 'Asia/Ho_Chi_Minh', 'VND', languages, sports, payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants WHERE slug = 'three-wolves'
           ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        )
      )[0].id,
    );
    await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES ($1, 'social', true), ($1, 'moderation', true) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true`, [club2]);
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active') ON CONFLICT (tenant_id, user_id) DO UPDATE SET status = 'active'`, [club2, QUINN]);
    await join(MIA, "Smash Queen");
    await join(PETE, "Pete the Smash");
    const quinn = String(((await join(QUINN, "Quinn Q")).json.profile as Record<string, unknown>).publicId);
    await call("social.updateProfile", QUINN, { body: { visibility: "everyone" } });
    const inClub1 = ((await call("social.post", MIA, { body: { clubId: 1, body: "Club 1 post" } })).json.post as Record<string, unknown>).id;
    const inClub2 = ((await call("social.post", QUINN, { body: { clubId: club2, body: "Club 2 post" } })).json.post as Record<string, unknown>).id;
    assert.equal(said(await call("social.follow", PETE, { params: { id: quinn } })), '200 {"ok":true}');
    const ids = async (query?: string) => {
      const r = await call("social.feed", PETE, query ? { query } : {});
      assert.equal(r.status, 200, `${query}: ${said(r)}`);
      return (r.json.posts as Record<string, unknown>[]).map((p) => p.id);
    };
    // The whole feed: Pete's club, and the person he follows in a club he isn't in.
    assert.deepEqual(await ids(), [inClub2, inClub1]);
    assert.deepEqual(await ids("club=three-wolves"), [inClub1]);
    // A club where Pete has no Social: empty, exactly as a club nobody has, never the posts he could otherwise see there.
    const elsewhere = await call("social.feed", PETE, { query: "club=hanoi-smash" });
    const nowhere = await call("social.feed", PETE, { query: "club=no-such-club" });
    assert.equal(said(elsewhere), '200 {"posts":[],"next":null}');
    assert.equal(said(elsewhere), said(nowhere));
    // Several clubs, comma-separated: only the ones open to him count.
    assert.deepEqual(await ids("club=hanoi-smash,three-wolves"), [inClub1]);
    // Quinn is in both clubs: narrowed to the second, he sees its post.
    const q = await call("social.feed", QUINN, { query: "club=hanoi-smash" });
    assert.deepEqual((q.json.posts as Record<string, unknown>[]).map((p) => p.id), [inClub2]);
    assert.equal(said(await call("social.feed", PETE, { query: "club=Not_A_Slug" })), '400 {"error":"bad_request"}');
  });

  test("Community: social.post takes who can see it (club unless said), social.feed?scope= filters to my clubs", async () => {
    process.env.SOCIAL_AVAILABILITY = "available";
    await setSocial(true);
    await admin.query(`TRUNCATE social_post_photos, social_follows, user_blocks, social_tags, social_kudos, social_comments, social_posts, social_profiles`);
    const club2 = Number((await rows(`SELECT id FROM tenants WHERE slug = 'hanoi-smash'`))[0].id);
    await admin.query(`UPDATE club_members SET status = 'active' WHERE tenant_id = $1 AND user_id = $2`, [club2, QUINN]);
    await admin.query(`DELETE FROM club_members WHERE tenant_id = 1 AND user_id = $1`, [QUINN]);
    try {
      await join(MIA, "Smash Queen");
      await join(PETE, "Pete the Smash");
      await join(QUINN, "Quinn Q");
      const made = (who: number, body: Record<string, unknown>) => call("social.post", who, { body });
      const plain = await made(MIA, { clubId: 1, body: "For Three Wolves" });
      assert.equal(plain.status, 201);
      assert.equal((plain.json.post as Record<string, unknown>).visibility, "club", "left out: for the club");
      const shared = await made(QUINN, { clubId: club2, body: "Hello from Hanoi", visibility: "everyone" });
      assert.equal(shared.status, 201, said(shared));
      assert.equal((shared.json.post as Record<string, unknown>).visibility, "everyone");
      const hanoiOnly = await made(QUINN, { clubId: club2, body: "Hanoi only", visibility: "club" });
      assert.equal(said(await made(QUINN, { clubId: club2, body: "x", visibility: "public" })), '400 {"error":"bad_request"}');
      const id = (r: { json: Record<string, unknown> }) => (r.json.post as Record<string, unknown>).id;
      const feedOf = async (who: number, query?: string) => {
        const r = await call("social.feed", who, query ? { query } : {});
        assert.equal(r.status, 200, `${query}: ${said(r)}`);
        return r.json.posts as Record<string, unknown>[];
      };
      // Pete, in Three Wolves only: everything (the default and "all") has Quinn's post for everyone, never the one for Hanoi.
      assert.deepEqual((await feedOf(PETE)).map((p) => p.id), [id(shared), id(plain)]);
      assert.deepEqual((await feedOf(PETE, "scope=all")).map((p) => p.id), [id(shared), id(plain)]);
      assert.deepEqual((await feedOf(PETE, "scope=club")).map((p) => p.id), [id(plain)]);
      assert.equal(said(await call("social.feed", PETE, { query: "scope=everyone" })), '400 {"error":"bad_request"}');
      const seen = (await feedOf(PETE))[0];
      assert.deepEqual([seen.visibility, seen.author], ["everyone", { publicId: (seen.author as Record<string, unknown>).publicId, displayName: "Quinn Q", avatarUrl: null, profile: false }]);
      assert.equal(said(await call("social.getPost", PETE, { params: { id: String(id(hanoiOnly)) } })), '404 {"error":"not_found"}');
      // He can react and comment on it from his club.
      assert.equal((await call("social.kudos", PETE, { params: { id: String(id(shared)) } })).status, 200);
      assert.equal((await call("social.comment", PETE, { params: { id: String(id(shared)) }, body: { body: "Well played" } })).status, 201);
      // Quinn sees the comment on his post.
      const onHis = (await feedOf(QUINN)).find((p) => p.id === id(shared))!;
      assert.deepEqual([onHis.kudos, onHis.comments, onHis.visibility], [1, 1, "everyone"]);
    } finally {
      await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES (1, $1, 'member', 'active') ON CONFLICT (tenant_id, user_id) DO UPDATE SET status = 'active'`, [QUINN]);
    }
  });

  test("whatever the person can't see answers exactly as an id nobody has", async () => {
    process.env.SOCIAL_AVAILABILITY = "available";
    await setSocial(true);
    await admin.query(`TRUNCATE social_post_photos, social_follows, user_blocks, social_tags, social_kudos, social_comments, social_posts, social_profiles`);
    const mia = String(((await join(MIA, "Smash Queen")).json.profile as Record<string, unknown>).publicId);
    await join(PETE, "Pete the Smash");
    const postId = String(((await call("social.post", MIA, { body: { clubId: 1, body: "Hello" } })).json.post as Record<string, unknown>).id);
    const held = String(((await call("social.post", MIA, { body: { clubId: 1, body: "Another" } })).json.post as Record<string, unknown>).id);
    await admin.query(`UPDATE social_posts SET state = 'held' WHERE id = $1`, [held]);
    await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [MIA, PETE]);
    const missing = { person: personId, post: "987654321" };
    const byPerson = ["social.profile", "social.personPosts", "social.follow"];
    const byPost = ["social.getPost", "social.comments", "social.comment", "social.kudos", "social.unkudos", "social.deletePost"];
    for (const id of byPerson) {
      const hidden = await call(id, PETE, { params: { id: mia }, body: {} });
      const nobody = await call(id, PETE, { params: { id: missing.person }, body: {} });
      const malformed = await call(id, PETE, { params: { id: "not-an-id" }, body: {} });
      assert.equal(said(hidden), '404 {"error":"not_found"}', `${id}: blocked`);
      assert.equal(said(hidden), said(nobody), id);
      assert.equal(said(hidden), said(malformed), id);
    }
    for (const id of byPost) {
      for (const target of [postId, held]) {
        const hidden = await call(id, PETE, { params: { id: target }, body: { body: "Nice" } });
        const nobody = await call(id, PETE, { params: { id: missing.post }, body: { body: "Nice" } });
        assert.equal(said(hidden), '404 {"error":"not_found"}', `${id}: post ${target}`);
        assert.equal(said(hidden), said(nobody), id);
      }
    }
    assert.equal(said(await call("social.deleteComment", PETE, { params: { id: missing.post } })), '404 {"error":"not_found"}');
    // Unfollowing answers the same whoever the id names.
    assert.equal(said(await call("social.unfollow", PETE, { params: { id: mia } })), said(await call("social.unfollow", PETE, { params: { id: missing.person } })));
  });
  test("reports: 201 for a report and for its repeat; refusals as codes; a target out of sight answers as a missing one", async () => {
    process.env.SOCIAL_AVAILABILITY = "available";
    await setSocial(true);
    await admin.query(`TRUNCATE content_reports, moderation_evidence, moderation_actions CASCADE`);
    await admin.query(`TRUNCATE social_post_photos, social_follows, user_blocks, social_tags, social_kudos, social_comments, social_posts, social_profiles`);
    const mia = String(((await join(MIA, "Smash Queen")).json.profile as Record<string, unknown>).publicId);
    await join(PETE, "Pete the Smash");
    const postId = Number(((await call("social.post", MIA, { body: { clubId: 1, body: "Hello" } })).json.post as Record<string, unknown>).id);
    const commentId = Number(((await call("social.comment", MIA, { params: { id: String(postId) }, body: { body: "Mine" } })).json.comment as Record<string, unknown>).id);
    const report = (playerId: number, body: Record<string, unknown>) => call("moderation.report", playerId, { body });

    assert.equal(said(await report(PETE, { targetType: "post", targetId: postId, reason: "spam", details: "Selling" })), '201 {"ok":true}');
    assert.equal(said(await report(PETE, { targetType: "post", targetId: String(postId), reason: "spam" })), '201 {"ok":true}', "a repeat (the id as text)");
    assert.equal(said(await report(PETE, { targetType: "comment", targetId: commentId, reason: "harassment" })), '201 {"ok":true}', "comments are report targets");
    assert.equal(said(await report(PETE, { targetType: "profile", targetId: mia, reason: "other" })), '201 {"ok":true}');
    assert.equal(Number((await rows(`SELECT count(*)::int AS n FROM content_reports`))[0].n), 3);
    assert.equal(said(await report(PETE, { targetType: "post", targetId: postId, reason: "boring" })), '400 {"error":"invalid_reason"}');
    assert.equal(said(await report(PETE, { targetType: "post", targetId: postId, reason: "spam", details: "x".repeat(1001) })), '400 {"error":"details_too_long"}');
    assert.equal(said(await report(PETE, { targetType: "nonsense", targetId: postId, reason: "spam" })), '400 {"error":"bad_request"}');
    // Out of sight (its author is suspended), missing, malformed, or a type with nothing behind it yet: one answer.
    // (A block alone doesn't hide a target from a report: see the next test.)
    await admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'social', 'spam')`, [MIA]);
    await join(QUINN, "Quinn Q");
    const answers = await Promise.all([
      report(QUINN, { targetType: "post", targetId: postId, reason: "spam" }),
      report(QUINN, { targetType: "post", targetId: 987654321, reason: "spam" }),
      report(QUINN, { targetType: "post", targetId: "12abc", reason: "spam" }),
      report(QUINN, { targetType: "comment", targetId: commentId, reason: "spam" }),
      report(QUINN, { targetType: "profile", targetId: mia, reason: "spam" }),
      report(QUINN, { targetType: "profile", targetId: personId, reason: "spam" }),
      report(QUINN, { targetType: "listing", targetId: 1, reason: "spam" }),
    ]).finally(() => admin.query(`DELETE FROM player_suspensions WHERE player_id = $1`, [MIA]));
    for (const a of answers) assert.equal(said(a), '404 {"error":"not_found"}');
  });

  test("reports through a block: either of the two can still report the other, and nothing else opens; any other reason still hides", async () => {
    process.env.SOCIAL_AVAILABILITY = "available";
    await setSocial(true);
    await admin.query(`TRUNCATE content_reports, moderation_evidence, moderation_actions CASCADE`);
    await admin.query(`TRUNCATE social_post_photos, social_follows, user_blocks, social_tags, social_kudos, social_comments, social_posts, social_profiles, player_suspensions`);
    // Mia is the harasser, Pete the person she harasses, Quinn someone else in the club.
    const mia = String(((await join(MIA, "Smash Queen")).json.profile as Record<string, unknown>).publicId);
    const pete = String(((await join(PETE, "Pete the Smash")).json.profile as Record<string, unknown>).publicId);
    await join(QUINN, "Quinn Q");
    const postOf = async (playerId: number, body: string) => Number(((await call("social.post", playerId, { body: { clubId: 1, body } })).json.post as Record<string, unknown>).id);
    const postId = await postOf(MIA, "Look at this");
    const commentId = Number(((await call("social.comment", MIA, { params: { id: String(postId) }, body: { body: "And this" } })).json.comment as Record<string, unknown>).id);
    const quinnsPost = await postOf(QUINN, "Quinn's");
    const onQuinns = Number(((await call("social.comment", MIA, { params: { id: String(quinnsPost) }, body: { body: "On Quinn's" } })).json.comment as Record<string, unknown>).id);
    const petesPost = await postOf(PETE, "Pete's");
    const held = await postOf(MIA, "Held one");
    const removed = await postOf(MIA, "Removed one");
    await admin.query(`UPDATE social_posts SET state = 'held' WHERE id = $1`, [held]);
    await admin.query(`UPDATE social_posts SET state = 'removed' WHERE id = $1`, [removed]);
    // Pete saw her post before she blocked him.
    assert.ok(((await call("social.feed", PETE)).json.posts as Record<string, unknown>[]).some((p) => p.id === postId));
    assert.equal(said(await call("moderation.block", MIA, { params: { id: pete } })), '200 {"ok":true}');
    const report = (playerId: number, targetType: string, targetId: unknown, reason = "harassment") => call("moderation.report", playerId, { body: { targetType, targetId, reason } });
    const missing = said(await report(PETE, "post", 987654321));
    assert.equal(missing, '404 {"error":"not_found"}');

    // Nothing but reporting opens: Pete still sees nothing of hers, and can't write to it.
    for (const [id, params] of [["social.profile", mia], ["social.personPosts", mia], ["social.follow", mia], ["social.comments", String(postId)], ["social.comment", String(postId)], ["social.kudos", String(postId)]] as const) {
      assert.equal(said(await call(id, PETE, { params: { id: params }, body: { body: "Hi" } })), missing, id);
    }
    assert.deepEqual(((await call("social.feed", PETE)).json.posts as Record<string, unknown>[]).map((p) => p.id), [petesPost, quinnsPost], "none of hers");
    assert.deepEqual(((await call("social.comments", PETE, { params: { id: String(quinnsPost) } })).json.comments as unknown[]).length, 0, "her comment on someone else's post stays hidden");

    // The one blocked can report the blocker: her profile, the post he saw, her comments.
    assert.equal(said(await report(PETE, "profile", mia)), '201 {"ok":true}');
    assert.equal(said(await report(PETE, "post", postId)), '201 {"ok":true}');
    assert.equal(said(await report(PETE, "comment", commentId)), '201 {"ok":true}');
    assert.equal(said(await report(PETE, "comment", onQuinns)), '201 {"ok":true}');
    // And the blocker can report the one she blocked.
    assert.equal(said(await report(MIA, "profile", pete)), '201 {"ok":true}');
    assert.equal(said(await report(MIA, "post", petesPost)), '201 {"ok":true}');
    assert.deepEqual(
      (await rows(`SELECT reporter_id, target_type, target_id FROM content_reports ORDER BY id`)).map((r) => [r.reporter_id, r.target_type, Number(r.target_id)]),
      [[PETE, "profile", MIA], [PETE, "post", postId], [PETE, "comment", commentId], [PETE, "comment", onQuinns], [MIA, "profile", PETE], [MIA, "post", petesPost]],
    );

    // Only what was there before the block: a post or a comment made after it answers exactly as a missing one,
    // so a blocked person can't use reporting to find out whether the other has posted since. Profiles stay reportable.
    const after = await postOf(MIA, "Posted after the block");
    const afterComment = Number(((await call("social.comment", MIA, { params: { id: String(quinnsPost) }, body: { body: "Commented after the block" } })).json.comment as Record<string, unknown>).id);
    const petesAfter = await postOf(PETE, "Pete's after the block");
    assert.equal(said(await report(PETE, "post", after)), missing, "her post after the block");
    assert.equal(said(await report(PETE, "comment", afterComment)), missing, "her comment after the block");
    assert.equal(said(await report(MIA, "post", petesAfter)), missing, "the other way round too");
    assert.equal(said(await report(PETE, "profile", mia, "spam")), '201 {"ok":true}', "her profile still can be");
    // Someone the block isn't between still can.
    assert.equal(said(await report(QUINN, "post", after, "spam")), '201 {"ok":true}');
    await admin.query(`DELETE FROM content_reports WHERE target_id = ANY($1::bigint[]) AND reason = 'spam'`, [[after, MIA]]);

    // Hidden for any other reason (with the block too): exactly as a missing one.
    assert.equal(said(await report(PETE, "post", held)), missing, "held");
    assert.equal(said(await report(PETE, "post", removed)), missing, "removed");
    await admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'social', 'spam')`, [MIA]);
    try {
      for (const [type, id] of [["post", postId], ["comment", commentId], ["profile", mia]] as const) assert.equal(said(await report(PETE, type, id, "spam")), missing, `${type}: author suspended`);
    } finally {
      await admin.query(`DELETE FROM player_suspensions WHERE player_id = $1`, [MIA]);
    }
    await call("social.updateProfile", PETE, { body: { visibility: "club" } });
    await admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1`, [PETE]);
    try {
      // Mia's own access stays; Pete's profile is now in no club of hers.
      assert.equal(said(await report(MIA, "profile", pete, "spam")), missing, "no shared club");
    } finally {
      await admin.query(`UPDATE club_members SET status = 'active' WHERE user_id = $1`, [PETE]);
    }
    await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [QUINN]);
    try {
      assert.equal(said(await report(PETE, "post", quinnsPost, "spam")), missing, "a deleted account");
    } finally {
      await admin.query(`UPDATE players SET deleted_at = NULL WHERE id = $1`, [QUINN]);
    }
  });

  test("a suspended person can still report a post and a comment they could see; what is hidden from them stays hidden", async () => {
    process.env.SOCIAL_AVAILABILITY = "available";
    await setSocial(true);
    await admin.query(`TRUNCATE content_reports, moderation_evidence, moderation_actions CASCADE`);
    await admin.query(`TRUNCATE social_post_photos, social_follows, user_blocks, social_tags, social_kudos, social_comments, social_posts, social_profiles, player_suspensions`);
    const mia = String(((await join(MIA, "Smash Queen")).json.profile as Record<string, unknown>).publicId);
    await join(QUINN, "Quinn Q");
    const postId = Number(((await call("social.post", MIA, { body: { clubId: 1, body: "Hello" } })).json.post as Record<string, unknown>).id);
    const held = Number(((await call("social.post", MIA, { body: { clubId: 1, body: "Held" } })).json.post as Record<string, unknown>).id);
    await admin.query(`UPDATE social_posts SET state = 'held' WHERE id = $1`, [held]);
    const commentId = Number(((await call("social.comment", MIA, { params: { id: String(postId) }, body: { body: "Mine" } })).json.comment as Record<string, unknown>).id);
    await admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'social', 'spam')`, [QUINN]);
    try {
      assert.equal(said(await call("social.comments", QUINN, { params: { id: String(postId) } })), '403 {"error":"suspended"}', "reading stays closed");
      const report = (targetType: string, targetId: unknown) => call("moderation.report", QUINN, { body: { targetType, targetId, reason: "harassment" } });
      assert.equal(said(await report("post", postId)), '201 {"ok":true}');
      assert.equal(said(await report("comment", commentId)), '201 {"ok":true}');
      assert.equal(said(await report("profile", mia)), '201 {"ok":true}');
      assert.equal(Number((await rows(`SELECT count(*)::int AS n FROM content_reports WHERE reporter_id = $1`, [QUINN]))[0].n), 3);
      assert.equal(said(await report("post", held)), said(await report("post", 987654321)), "a held post is still out of sight");
    } finally {
      await admin.query(`DELETE FROM player_suspensions WHERE player_id = $1`, [QUINN]);
    }
  });

  test("a pair of writes (follow/unfollow, post/delete, comment/delete, kudos/unkudos) shares one limit", async () => {
    process.env.SOCIAL_AVAILABILITY = "available";
    await setSocial(true);
    for (const [a, b] of PAIRS) {
      const { limit } = (ENDPOINTS as Record<string, Endpoint>)[a].rateLimit;
      // Half on each: a bad body or a missing id answers fast, and is counted all the same.
      for (let i = 0; i < limit; i++) assert.notEqual((await call(i % 2 ? b : a, PETE, { raw: "{" })).status, 429, `${a}/${b} call ${i + 1}`);
      assert.equal(said(await call(a, PETE, { raw: "{" })), '429 {"error":"rate_limited"}', a);
      assert.equal(said(await call(b, PETE, { raw: "{" })), '429 {"error":"rate_limited"}', b);
      // Somebody else's count is their own.
      assert.notEqual((await call(a, MIA, { raw: "{" })).status, 429, `${a}: another person`);
    }
    await admin.query(`DELETE FROM rate_limits`);
  });

  test("blocks: by public id, both ways, listed, lifted; an id nobody has answers as someone out of sight", async () => {
    process.env.SOCIAL_AVAILABILITY = "available";
    await setSocial(true);
    await admin.query(`TRUNCATE social_post_photos, social_follows, user_blocks, social_tags, social_kudos, social_comments, social_posts, social_profiles`);
    const mia = String(((await join(MIA, "Smash Queen")).json.profile as Record<string, unknown>).publicId);
    const pete = String(((await join(PETE, "Pete the Smash")).json.profile as Record<string, unknown>).publicId);
    await call("social.follow", MIA, { params: { id: pete } });
    assert.equal(said(await call("moderation.block", PETE, { params: { id: mia } })), '200 {"ok":true}');
    assert.equal(said(await call("moderation.block", PETE, { params: { id: mia } })), '200 {"ok":true}', "twice is once");
    assert.equal(Number((await rows(`SELECT count(*)::int AS n FROM social_follows`))[0].n), 0, "the follow went with the block");
    const list = await call("moderation.blocks", PETE);
    assert.deepEqual((list.json.blocked as Record<string, unknown>[]).map((b) => [b.publicId, b.displayName]), [[mia, "Smash Queen"]]);
    assert.equal(said(await call("social.profile", MIA, { params: { id: pete } })), '404 {"error":"not_found"}', "both ways");
    assert.equal(said(await call("moderation.block", PETE, { params: { id: personId } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("moderation.block", PETE, { params: { id: pete } })), '404 {"error":"not_found"}', "not yourself");
    assert.equal(said(await call("moderation.unblock", PETE, { params: { id: mia } })), '200 {"ok":true}');
    assert.equal(said(await call("moderation.unblock", PETE, { params: { id: personId } })), '200 {"ok":true}');
    assert.deepEqual((await call("moderation.blocks", PETE)).json, { blocked: [] });
    assert.equal((await call("social.profile", MIA, { params: { id: pete } })).status, 200);
  });
});
