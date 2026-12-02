// Store launch U7 (Apple guideline 1.2): report and block outside Social.
// The four new report targets (an Arena note, an Arena pair's name, a
// player's photo, a Gallery photo), each scoped to one club; blocks in one
// club (player_blocks, migration 0029) and what they hide; and the review
// queues showing and taking down the new kinds. Against a real Postgres,
// with two clubs, once as the database owner (TENANT_SCOPE=off) and once as
// the app's role for one club (TENANT_SCOPE=enforce). Made-up people only.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import { CLUB_TARGET_TYPES } from "@luvallplay/core/social";
import { loadMigrations, migrate } from "../scripts/db/migrate.mjs";
import { fileReport } from "../lib/moderation/reports.ts";
import { moderationSeal } from "../lib/moderation/seal.ts";
import { act, clubQueue, platformQueue } from "../lib/moderation/queue.ts";
import { blockInClub, hiddenFrom, hideInArena, hideOnBoard, hideOnCard, listClubBlocks, unblockInClub } from "../lib/moderation/club-content.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `report_targets_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const key = () => randomBytes(32).toString("base64");
const NOT_FOUND = { ok: false, code: "not_found" } as const;

// ── What a block hides (no database) ────────────────────────────────────────

describe("what a block hides", () => {
  const chip = (id: number) => ({ id, name: `P${id}`, initials: `P${id}`, rank: 0, seat: null, tarnishing: false });
  const pair = (id: number, a: number, b: number, name: string | null) => ({ id, name, players: [chip(a), chip(b)] as [ReturnType<typeof chip>, ReturnType<typeof chip>], avgRank: 0 });
  const challenge = (id: number, posting: ReturnType<typeof pair>, accepting: ReturnType<typeof pair> | null, note: string | null) => ({ id, posting, accepting, note, status: "open" });

  test("the Arena: a blocked player's pairs lose their name and their challenges their note; nobody else's change, names and ids stay", () => {
    const theirs = pair(1, 6, 7, "Smash Bros");
    const other = pair(2, 4, 5, "Fast Fours");
    const state = {
      me: { pair: pair(3, 3, 8, "Us") },
      crown: { pair: theirs, since: "x", defences: 1 },
      live: [challenge(10, other, theirs, "first to 21")],
      open: [challenge(11, theirs, null, "anyone?"), challenge(12, other, null, "come on")],
      mine: [challenge(13, other, theirs, null)],
      feed: [{ kind: "result", id: 9, winners: theirs, losers: other }, { kind: "rankup", player: chip(6), rank: 2 }],
    };
    const before = JSON.parse(JSON.stringify(state));
    const shown = hideInArena(state, new Set([7]));
    assert.deepEqual(state, before, "the shared board isn't changed in place (other viewers read the same copy)");
    assert.equal(shown.open[0].note, null, "their own challenge's note");
    assert.equal(shown.open[0].posting.name, null, "their pair's name");
    assert.equal(shown.open[1].note, "come on");
    assert.equal(shown.open[1].posting.name, "Fast Fours");
    assert.equal(shown.live[0].note, "first to 21", "a note the other pair wrote stays");
    assert.equal(shown.live[0].accepting!.name, null);
    assert.equal(shown.mine[0].accepting!.name, null);
    assert.equal(shown.crown!.pair.name, null);
    assert.equal((shown.feed[0] as { winners: { name: string | null } }).winners.name, null);
    assert.deepEqual(shown.open[0].posting.players.map((p) => [p.id, p.name]), [[6, "P6"], [7, "P7"]], "people are still named: a block hides what they wrote and their photo, not who they are");
    assert.equal(shown.me!.pair.name, "Us");
    assert.deepEqual(hideInArena(state, new Set()), state, "nobody blocked: the same board");
  });

  test("the Leaderboard and the player card: a blocked player's photo is gone; the rest stays", () => {
    const rows = [{ playerId: 6, avatarUrl: "https://blob.test/a6", name: "Rua" }, { playerId: 4, avatarUrl: "https://blob.test/a4", name: "Pete" }];
    assert.deepEqual(hideOnBoard(rows, new Set([6])), [{ playerId: 6, avatarUrl: null, name: "Rua" }, { playerId: 4, avatarUrl: "https://blob.test/a4", name: "Pete" }]);
    assert.equal(rows[0].avatarUrl, "https://blob.test/a6", "the cached board isn't changed in place");
    const card = { id: 6, avatarUrl: "https://blob.test/a6", name: "Rua" };
    const hidden = (here: number[], socialMine: number[] = [], socialTheirs: number[] = []) => ({ all: new Set([...here, ...socialMine, ...socialTheirs]), here: new Set(here), socialMine: new Set(socialMine) });
    assert.deepEqual(hideOnCard(card, hidden([6])), { id: 6, avatarUrl: null, name: "Rua", blocked: true, blockedInSocial: false });
    assert.deepEqual(hideOnCard(card, hidden([4])), { id: 6, avatarUrl: "https://blob.test/a6", name: "Rua", blocked: false, blockedInSocial: false });
    // Blocked in Social only: hidden here too, but lifted only in Social (the card says so, and offers no Unblock of its own).
    assert.deepEqual(hideOnCard(card, hidden([], [6])), { id: 6, avatarUrl: null, name: "Rua", blocked: false, blockedInSocial: true });
    // They blocked the viewer in Social (a Social block works both ways): hidden, and nothing to lift from here.
    assert.deepEqual(hideOnCard(card, hidden([], [], [6])), { id: 6, avatarUrl: null, name: "Rua", blocked: false, blockedInSocial: false });
  });
});

// ── Against a database ──────────────────────────────────────────────────────

describe("reports and blocks outside Social", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const env = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let club2 = 0;
  // Seed accounts in Three Wolves (club 1): 1 its owner, 2 an admin, 3 Mia, 4 Pete, 5 Quinn (Pete's partner in
  // "Fast Fours"), 6 Rua and 7 Sione (a pair; Rua posted its open challenge "anyone?"; Sione hides from the
  // leaderboard), 25 a deleted account.
  const OWNER = 1;
  const ADMIN = 2;
  const MIA = 3;
  const PETE = 4;
  const RUA = 6;
  const SIONE = 7;
  const DELETED = 25;
  // Hanoi Smash (club 2) only.
  let LINH = 0;
  let NAM = 0;
  // Ids found or made in before().
  let OPEN_NOTE = 0; // Rua's open challenge, "anyone?"
  let NO_NOTE = 0; // a challenge with no note
  let FAST_FOURS = 0; // Pete and Quinn's pair, named
  let UNNAMED = 0; // Rua and Sione's pair, no name
  let BOSSES = 0; // the admin's pair, named
  let HANOI_NOTE = 0;
  let HANOI_PAIR = 0;
  let PHOTO = 0; // an approved Gallery photo of Pete's
  let PENDING = 0; // a Gallery photo of Pete's still under review
  let SOCIAL_PHOTO = 0; // Pete's photo for a post
  let HANOI_PHOTO = 0;
  const KEYS = { MODERATION_KEKS: `m1:${key()}` };
  const seal = moderationSeal(KEYS);
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;
  const report = async (id: number) => (await rows(`SELECT * FROM content_reports WHERE id = $1`, [id]))[0];
  const value = <T,>(r: { ok: true; value: T } | { ok: false; code: string }): T => {
    assert.ok(r.ok, JSON.stringify(r));
    return r.value;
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
    club2 = (
      await admin.query(
        `INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
         SELECT 'hanoi-smash', 'Hanoi Smash', status, 'VN', 'han', 'Asia/Ho_Chi_Minh', 'VND', languages, sports, payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants WHERE slug = 'three-wolves' RETURNING id`,
      )
    ).rows[0].id;
    [LINH, NAM] = (
      await admin.query(`INSERT INTO players (email, first_name, last_name, avatar_url) VALUES ('linh@hanoi.test', 'Linh', 'Nguyen', 'https://blob.test/linh'), ('nam@hanoi.test', 'Nam', 'Tran', NULL) RETURNING id`)
    ).rows.map((r) => Number(r.id));
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active'), ($1, $3, 'member', 'active'), ($1, $4, 'member', 'active')`, [club2, LINH, NAM, SIONE]);
    await admin.query(`UPDATE players SET avatar_url = 'https://blob.test/av' || id WHERE id IN ($1, $2, $3, $4, $5)`, [MIA, PETE, RUA, SIONE, DELETED]);

    OPEN_NOTE = Number((await rows(`SELECT id FROM arena_challenges WHERE note = 'anyone?'`))[0].id);
    NO_NOTE = Number((await rows(`SELECT id FROM arena_challenges WHERE note IS NULL ORDER BY id LIMIT 1`))[0].id);
    FAST_FOURS = Number((await rows(`SELECT id FROM arena_pairs WHERE name = 'Fast Fours'`))[0].id);
    UNNAMED = Number((await rows(`SELECT id FROM arena_pairs WHERE player_low = $1 AND player_high = $2`, [RUA, SIONE]))[0].id);
    BOSSES = Number((await rows(`INSERT INTO arena_pairs (tenant_id, player_low, player_high, name) VALUES (1, $1, 12, 'Bosses') RETURNING id`, [ADMIN]))[0].id);
    HANOI_PAIR = Number((await rows(`INSERT INTO arena_pairs (tenant_id, player_low, player_high, name) VALUES ($1, $2, $3, 'Hà Nội Hai') RETURNING id`, [club2, LINH, NAM]))[0].id);
    HANOI_NOTE = Number(
      (
        await rows(
          `INSERT INTO arena_challenges (tenant_id, posting_pair, p1, p2, note, status, available_until, posted_by) VALUES ($1, $2, $3, $4, 'xin chào', 'open', now() + interval '3 days', $3) RETURNING id`,
          [club2, HANOI_PAIR, LINH, NAM],
        )
      )[0].id,
    );
    const photo = async (tenant: number, player: number, status: string, purpose = "gallery") =>
      Number(
        (
          await rows(
            `INSERT INTO player_photos (tenant_id, player_id, original_url, display_url, thumb_url, width, height, bytes, status, consent_at, caption, purpose)
             VALUES ($1, $2, $3, $3, $3, 10, 10, 10, $4, CASE WHEN $5 = 'gallery' THEN now() END, 'At the net', $5) RETURNING id`,
            [tenant, player, `https://blob.test/photo/${tenant}/${player}/${status}/${purpose}/${randomBytes(4).toString("hex")}`, status, purpose],
          )
        )[0].id,
      );
    PHOTO = await photo(1, PETE, "approved");
    PENDING = await photo(1, PETE, "pending");
    SOCIAL_PHOTO = await photo(1, PETE, "approved", "social");
    HANOI_PHOTO = await photo(club2, LINH, "approved");

    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    delete process.env.TENANT_SCOPE;
    delete process.env.APP_DATABASE_URL;
    delete process.env.CONTACT_KEKS;
    delete process.env.CONTACT_INDEX_KEYS;
    delete process.env.MODERATION_KEKS;
    delete process.env.PII_READS;
    // Social is off everywhere here: nothing below needs it.
    delete process.env.SOCIAL_AVAILABILITY;
    delete process.env.SOCIAL_PILOT_TENANTS;
    delete process.env.VERCEL_ENV;
    process.env.NODE_ENV = "test";
    database = await import("../lib/database.ts");
  });
  after(async () => {
    await database?.closeDatabase();
    process.env = env;
    await admin?.end();
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await root.end();
  });

  test("migration 0029: the four kinds in both checks, player_blocks a club's table behind row-level security, the two functions the app's alone", async () => {
    for (const type of CLUB_TARGET_TYPES) {
      const id = Number(
        (await rows(`INSERT INTO content_reports (reporter_id, target_type, target_id, club_id, reason, severity, queue, due_at) VALUES (NULL, $1, 1, 1, 'spam', 'normal', 'club', now()) RETURNING id`, [type]))[0].id,
      );
      await admin.query(`INSERT INTO moderation_actions (actor_id, target_type, target_id, action, report_id) VALUES ($1, $2, 1, 'dismiss', $3)`, [ADMIN, type, id]);
    }
    await assert.rejects(admin.query(`INSERT INTO content_reports (target_type, target_id, reason, severity, queue, due_at) VALUES ('club', 1, 'spam', 'normal', 'platform', now())`), /content_reports_target_type_check/);
    // child_safety is serious, and serious is the platform's: for the new kinds as for the old.
    await assert.rejects(
      admin.query(`INSERT INTO content_reports (target_type, target_id, club_id, reason, severity, queue, due_at) VALUES ('arena_note', 1, 1, 'child_safety', 'serious', 'club', now())`),
      /content_reports_serious_is_platform_check/,
    );
    await admin.query(`TRUNCATE moderation_evidence, moderation_actions, content_reports`);

    const [t] = await rows(
      `SELECT c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
              has_table_privilege('luvallplay_app', c.oid, 'SELECT') AS sel, has_table_privilege('luvallplay_app', c.oid, 'INSERT') AS ins,
              has_table_privilege('luvallplay_app', c.oid, 'UPDATE') AS upd, has_table_privilege('luvallplay_app', c.oid, 'DELETE') AS del,
              has_table_privilege('luvallplay_app', c.oid, 'TRUNCATE') AS trunc,
              (SELECT array_agg(polname::text) FROM pg_policy WHERE polrelid = c.oid) AS policies
       FROM pg_class c WHERE c.relname = 'player_blocks'`,
    );
    assert.deepEqual(t, { rls: true, forced: true, sel: true, ins: true, upd: false, del: true, trunc: false, policies: ["tenant_isolation"] });
    await assert.rejects(admin.query(`INSERT INTO player_blocks (tenant_id, blocker_id, blocked_id) VALUES (1, $1, $1)`, [MIA]), /player_blocks_not_self_check/);
    await assert.rejects(admin.query(`INSERT INTO player_blocks (tenant_id, blocker_id, blocked_id) VALUES (1, $1, 999999)`, [MIA]), /player_blocks_blocked_id_fkey/);

    const fns = await rows(
      `SELECT p.proname, p.prosecdef, p.proconfig::text AS config,
              has_function_privilege('luvallplay_app', p.oid, 'EXECUTE') AS app, has_function_privilege('public', p.oid, 'EXECUTE') AS anyone
       FROM pg_proc p WHERE p.proname IN ('moderation_club_target', 'moderation_take_down') ORDER BY 1`,
    );
    assert.deepEqual(fns, [
      { proname: "moderation_club_target", prosecdef: true, config: `{"search_path=public, pg_temp"}`, app: true, anyone: false },
      { proname: "moderation_take_down", prosecdef: true, config: `{"search_path=public, pg_temp"}`, app: true, anyone: false },
    ]);
    // Nothing reported: neither function answers or changes anything.
    assert.deepEqual(await rows(`SELECT * FROM moderation_club_target('arena_note', $1)`, [OPEN_NOTE]), []);
    const takeDown = async (reportId: number, type: string, id: number) => (await rows(`SELECT moderation_take_down($1, $2, $3) AS done`, [reportId, type, id]))[0].done;
    assert.equal(await takeDown(1, "arena_note", OPEN_NOTE), false);
    // The take-down names the report it acts on, and that report must be open and about exactly this target.
    const reported = Number(
      (await rows(`INSERT INTO content_reports (target_type, target_id, club_id, reason, severity, queue, due_at) VALUES ('arena_note', $1, 1, 'spam', 'normal', 'club', now()) RETURNING id`, [OPEN_NOTE]))[0].id,
    );
    const other = Number(
      (await rows(`INSERT INTO content_reports (target_type, target_id, club_id, reason, severity, queue, due_at) VALUES ('pair_name', $1, 1, 'spam', 'normal', 'club', now()) RETURNING id`, [FAST_FOURS]))[0].id,
    );
    assert.equal(await takeDown(other, "arena_note", OPEN_NOTE), false, "another target's report");
    assert.equal(await takeDown(reported, "pair_name", OPEN_NOTE), false, "the right id under another kind");
    assert.equal(await takeDown(reported, "arena_note", NO_NOTE), false, "the right kind, another id");
    await admin.query(`UPDATE content_reports SET status = 'dismissed', handled_at = now() WHERE id = $1`, [reported]);
    assert.equal(await takeDown(reported, "arena_note", OPEN_NOTE), false, "a closed report");
    assert.equal((await rows(`SELECT note FROM arena_challenges WHERE id = $1`, [OPEN_NOTE]))[0].note, "anyone?");
    await admin.query(`UPDATE content_reports SET status = 'open', handled_at = NULL WHERE id = $1`, [reported]);
    assert.equal(await takeDown(reported, "arena_note", OPEN_NOTE), true, "its own open report");
    assert.equal((await rows(`SELECT note FROM arena_challenges WHERE id = $1`, [OPEN_NOTE]))[0].note, null);
    await admin.query(`UPDATE arena_challenges SET note = 'anyone?' WHERE id = $1`, [OPEN_NOTE]);
    await admin.query(`TRUNCATE moderation_evidence, moderation_actions, content_reports`);
  });

  test("migration 0029 refuses to run as a role that row-level security binds (its functions would quietly see one club)", async () => {
    const guard = loadMigrations().find((m) => m.tag === "0029_club_content_reports")!.statements[0];
    assert.match(guard, /rolbypassrls/, "the first statement is the guard");
    // A plain role made inside the transaction, so the rollback takes it away again (roles are the whole server's).
    const plain = `u7_plain_owner_${process.pid}`;
    await admin.query("BEGIN");
    try {
      await admin.query(`CREATE ROLE ${plain} NOLOGIN`);
      await admin.query(`SET LOCAL ROLE ${plain}`);
      await assert.rejects(admin.query(guard), /0029 must run as a role with BYPASSRLS/);
    } finally {
      await admin.query("ROLLBACK");
    }
    assert.deepEqual(await rows(`SELECT rolname FROM pg_roles WHERE rolname LIKE 'u7_plain_owner%'`), [], "no test role left behind");
    // As this database's owner (a superuser here, BYPASSRLS on production): it passes.
    await admin.query(guard);
  });

  describe("the safety.* endpoints, through their route files and the real wrapper", () => {
    const sha = (s: string) => createHash("sha256").update(s).digest("hex");
    const tokens = new Map<number, string>();
    type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
    const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;
    async function call(id: string, playerId: number, o: { club?: string; id?: string; body?: unknown } = {}) {
      const e = (ENDPOINTS as Record<string, Endpoint>)[id];
      const mod = (await import(`${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`)) as Record<string, Handler>;
      const params: Record<string, string> = { club: o.club ?? "three-wolves", ...(o.id ? { id: o.id } : {}) };
      const path = e.path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(params[k] ?? ""));
      const r = await mod[e.method](
        new Request(`http://localhost/api/v1/app${path}`, {
          method: e.method,
          headers: { authorization: `Bearer ${tokens.get(playerId)}`, "content-type": "application/json" },
          ...(e.method === "GET" ? {} : { body: JSON.stringify(o.body ?? {}) }),
        }),
        { params: Promise.resolve(params) },
      );
      return `${r.status} ${JSON.stringify(await r.json())}`;
    }
    const moderationOn = (on: boolean) =>
      admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'moderation', $1) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = $1`, [on]);

    before(async () => {
      for (const id of [MIA, PETE, LINH]) {
        const token = `report-targets-${process.pid}-${id}`;
        tokens.set(id, token);
        await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
      }
      await database.closeDatabase();
      process.env.TENANT_SCOPE = "enforce";
      // Moderation is on for the club only where Social (or the Marketplace) may be: here, every club may.
      process.env.SOCIAL_AVAILABILITY = "available";
    });
    after(() => {
      delete process.env.SOCIAL_AVAILABILITY;
    });
    beforeEach(async () => {
      await admin.query(`TRUNCATE moderation_evidence, moderation_actions, content_reports, player_blocks, rate_limits`);
      await admin.query(`UPDATE arena_challenges SET note = 'anyone?' WHERE id = $1`, [OPEN_NOTE]);
    });

    test("a member reports each kind with no Social at all; the club's queue when its Moderation is on, the platform's when it isn't", async () => {
      await moderationOn(true);
      (await import("../lib/club-modules.ts")).resetClubModulesCache();
      const body = { targetType: "arena_note", targetId: OPEN_NOTE, reason: "harassment", details: "Rude" };
      assert.equal(await call("safety.report", MIA, { body }), '201 {"ok":true}');
      assert.equal(await call("safety.report", MIA, { body }), '201 {"ok":true}', "a repeat is the same report");
      for (const [targetType, targetId] of [["pair_name", FAST_FOURS], ["avatar", RUA], ["gallery_photo", PHOTO]] as const) {
        assert.equal(await call("safety.report", MIA, { body: { targetType, targetId, reason: "spam" } }), '201 {"ok":true}', targetType);
      }
      assert.deepEqual(await rows(`SELECT DISTINCT queue, club_id FROM content_reports WHERE target_type <> 'avatar'`), [{ queue: "club", club_id: 1 }]);
      // A player's photo is one picture in every club: only Luvallplay's moderators decide, even with the club's queue open.
      assert.deepEqual(await rows(`SELECT queue, severity, club_id FROM content_reports WHERE target_type = 'avatar'`), [{ queue: "platform", severity: "normal", club_id: 1 }]);
      await moderationOn(false);
      (await import("../lib/club-modules.ts")).resetClubModulesCache();
      // With the club's queue closed the report is the platform's, and its moderators are emailed though it isn't a
      // serious one: nobody at the club can see it. The email names its number and reason, never the words.
      const { capturedOutbox, clearCapturedOutbox } = await import("../lib/side-effects.ts");
      const mail = { RESEND_API_KEY: "re_test_captured", EMAIL_FROM: "Luvallplay <noreply@platform.test>", PLATFORM_MODERATOR_EMAILS: "mods@platform.test", VERCEL_ENV: undefined };
      const was = Object.fromEntries(Object.keys(mail).map((k) => [k, process.env[k]]));
      for (const [k, v] of Object.entries(mail)) if (v === undefined) delete process.env[k];
      else process.env[k] = v;
      try {
        clearCapturedOutbox();
        assert.equal(await call("safety.report", PETE, { body }), '201 {"ok":true}');
        const pete = (await rows(`SELECT id, queue FROM content_reports WHERE reporter_id = $1`, [PETE]))[0];
        assert.equal(pete.queue, "platform", "nobody would see it in the club's queue");
        const box = capturedOutbox();
        assert.equal(box.length, 1, "the platform's moderators are told at once");
        assert.deepEqual(box[0].to, ["mods@platform.test"]);
        const all = `${box[0].subject}\n${box[0].text}`;
        assert.ok(all.includes(`#${pete.id}`) && all.includes("harassment") && all.includes("/admin/platform/moderation"), all);
        assert.ok(!all.includes("Rude"), "never the reporter's words");
        assert.equal(await call("safety.report", PETE, { body }), '201 {"ok":true}');
        assert.equal(capturedOutbox().length, 1, "a repeat is not emailed again");
      } finally {
        for (const [k, v] of Object.entries(was)) if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    });

    test("scoped to the club: another club's content, someone outside it, another club's address, Social's kinds and bad numbers are refused", async () => {
      assert.equal(await call("safety.report", MIA, { body: { targetType: "arena_note", targetId: HANOI_NOTE, reason: "spam" } }), '404 {"error":"not_found"}');
      assert.equal(await call("safety.report", MIA, { body: { targetType: "gallery_photo", targetId: HANOI_PHOTO, reason: "spam" } }), '404 {"error":"not_found"}');
      assert.equal(await call("safety.report", LINH, { body: { targetType: "arena_note", targetId: OPEN_NOTE, reason: "spam" } }), '404 {"error":"not_found"}');
      assert.equal(await call("safety.report", LINH, { club: "hanoi-smash", body: { targetType: "arena_note", targetId: HANOI_NOTE, reason: "spam" } }), '404 {"error":"club_not_found"}', "one club per deployment");
      assert.equal(await call("safety.report", MIA, { body: { targetType: "post", targetId: 1, reason: "spam" } }), '400 {"error":"bad_request"}', "Social's kinds go through moderation.report");
      assert.equal(await call("safety.report", MIA, { body: { targetType: "arena_note", targetId: "3", reason: "spam" } }), '400 {"error":"bad_request"}');
      assert.equal(await call("safety.report", MIA, { body: { targetType: "arena_note", targetId: OPEN_NOTE, reason: "boring" } }), '400 {"error":"invalid_reason"}');
      assert.equal(await call("safety.report", MIA, { body: { targetType: "arena_note", targetId: OPEN_NOTE, reason: "spam", details: "x".repeat(1001) } }), '400 {"error":"details_too_long"}');
      assert.equal(Number((await rows(`SELECT count(*) AS n FROM content_reports`))[0].n), 0);
    });

    test("blocking: put on, listed, hidden from the Arena, the Leaderboard and the card, then lifted", async () => {
      await admin.query(`UPDATE players SET avatar_url = 'https://blob.test/av' || id WHERE id = $1`, [RUA]);
      assert.equal(await call("safety.block", MIA, { id: String(RUA) }), '200 {"ok":true}');
      assert.equal(await call("safety.block", MIA, { id: String(LINH) }), '404 {"error":"not_found"}', "not in the club");
      assert.equal(await call("safety.block", MIA, { id: "x" }), '404 {"error":"not_found"}');
      const list = JSON.parse((await call("safety.blocks", MIA)).slice(4));
      assert.deepEqual(list.blocked.map((b: { playerId: number; name: string }) => [b.playerId, b.name]), [[RUA, "Rua G."]]);

      const { arenaState } = await import("../lib/app-arena.ts");
      const { playerCard } = await import("../lib/app-leaderboard.ts");
      const state = await arenaState(MIA, 1);
      const open = state.open.find((c) => c.id === OPEN_NOTE)!;
      assert.equal(open.note, null, "Rua's note is hidden from Mia");
      assert.equal((await arenaState(PETE, 1)).open.find((c) => c.id === OPEN_NOTE)!.note, "anyone?", "and nobody else");
      // Mia can't see Sione's name on the board (he hides from it), but he is in the Arena with Rua: blockable, and named.
      assert.equal(await call("safety.block", MIA, { id: String(SIONE) }), '200 {"ok":true}');
      const card = (await playerCard(MIA, 1, RUA))!;
      assert.deepEqual([card.avatarUrl, card.blocked], [null, true]);
      assert.deepEqual([(await playerCard(PETE, 1, RUA))!.avatarUrl, (await playerCard(PETE, 1, RUA))!.blocked], [`https://blob.test/av${RUA}`, false]);
      // The Vision tab's player picker too: the blocked player is still listed by name, without their photo.
      const { visionPlayers } = await import("../lib/app-vision.ts");
      const picker = async (viewer: number) => (await visionPlayers({ id: viewer } as Parameters<typeof visionPlayers>[0], 1)).players.find((p) => p.id === RUA);
      assert.equal((await picker(MIA))?.avatarUrl, null, "hidden from the one who blocked");
      assert.ok((await picker(MIA))?.name, "still named");
      assert.equal((await picker(PETE))?.avatarUrl, `https://blob.test/av${RUA}`, "and nobody else");

      assert.equal(await call("safety.unblock", MIA, { id: String(RUA) }), '200 {"ok":true}');
      assert.equal(await call("safety.unblock", MIA, { id: String(RUA) }), '200 {"ok":true}', "again: the same");
      assert.equal(await call("safety.unblock", MIA, { id: String(SIONE) }), '200 {"ok":true}');
      assert.equal(await call("safety.blocks", MIA), '200 {"blocked":[]}');
      assert.equal((await arenaState(MIA, 1)).open.find((c) => c.id === OPEN_NOTE)!.note, "anyone?");
    });
  });

  for (const mode of ["off", "enforce"] as const) {
    describe(`TENANT_SCOPE=${mode}`, () => {
      let db: { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; connect: () => ReturnType<typeof database.sql.connect> };
      const file = (reporterId: number, targetType: (typeof CLUB_TARGET_TYPES)[number], targetId: unknown, more: { reason?: string; clubId?: number | null; clubQueue?: boolean; details?: string } = {}) =>
        fileReport(db, seal, { reporterId, targetType, targetId, reason: (more.reason ?? "spam") as "spam", details: more.details ?? null, clubId: more.clubId === undefined ? 1 : more.clubId, clubQueue: more.clubQueue });

      before(async () => {
        await database.closeDatabase();
        process.env.TENANT_SCOPE = mode;
        db = { query: (text, params) => database.sql.query(text, params), connect: () => database.sql.connect() };
      });
      beforeEach(async () => {
        await admin.query(`TRUNCATE moderation_evidence, moderation_actions, content_reports, player_blocks, user_blocks`);
        await admin.query(`UPDATE club_members SET status = 'active'`);
        await admin.query(`UPDATE arena_challenges SET note = 'anyone?' WHERE id = $1`, [OPEN_NOTE]);
        await admin.query(`UPDATE arena_pairs SET name = 'Fast Fours' WHERE id = $1`, [FAST_FOURS]);
        await admin.query(`UPDATE players SET avatar_url = 'https://blob.test/av' || id WHERE id IN ($1, $2, $3, $4, $5)`, [MIA, PETE, RUA, SIONE, DELETED]);
        await admin.query(`UPDATE player_photos SET status = 'approved' WHERE id IN ($1, $2)`, [PHOTO, HANOI_PHOTO]);
      });

      test("the connection is what the mode says", async () => {
        const who = (await db.query(`SELECT current_user AS role, row_security_active('player_blocks') AS scoped`)).rows[0];
        if (mode === "enforce") assert.deepEqual(who, { role: "luvallplay_app", scoped: true });
        else assert.equal(who.scoped, false);
      });

      test("an Arena note: reported by a member of its club, normal, in the club's queue, about the player who posted it", async () => {
        const { id } = value(await file(MIA, "arena_note", OPEN_NOTE, { details: "Rude to new players" }));
        const r = await report(id);
        assert.deepEqual(
          { type: r.target_type, target: Number(r.target_id), club: r.club_id, reason: r.reason, severity: r.severity, queue: r.queue, status: r.status, sealed: typeof r.details_sealed },
          { type: "arena_note", target: OPEN_NOTE, club: 1, reason: "spam", severity: "normal", queue: "club", status: "open", sealed: "string" },
        );
        // Its partner didn't write it and may report it; a repeat is the same report.
        value(await file(SIONE, "arena_note", OPEN_NOTE));
        assert.deepEqual(await file(MIA, "arena_note", OPEN_NOTE), { ok: false, code: "duplicate" });
        // A number only (the API's body says so): text is nobody's.
        assert.deepEqual(await file(PETE, "arena_note", String(OPEN_NOTE)), NOT_FOUND);
      });

      test("an Arena note: everything else is not_found, alike", async () => {
        assert.deepEqual(await file(RUA, "arena_note", OPEN_NOTE), NOT_FOUND, "its own author");
        assert.deepEqual(await file(LINH, "arena_note", OPEN_NOTE), NOT_FOUND, "someone not in the club");
        assert.deepEqual(await file(MIA, "arena_note", HANOI_NOTE), NOT_FOUND, "another club's note, asked about in this club");
        assert.deepEqual(await file(MIA, "arena_note", NO_NOTE), NOT_FOUND, "a challenge with no note");
        assert.deepEqual(await file(MIA, "arena_note", 999999), NOT_FOUND, "an id nobody has");
        assert.deepEqual(await file(MIA, "arena_note", "1 OR 1=1"), NOT_FOUND, "not an id");
        assert.deepEqual(await file(MIA, "arena_note", OPEN_NOTE, { clubId: null }), NOT_FOUND, "no club named");
        assert.deepEqual(await file(DELETED, "arena_note", OPEN_NOTE), NOT_FOUND, "a deleted account");
        await admin.query(`UPDATE club_members SET status = 'disabled' WHERE tenant_id = 1 AND user_id = $1`, [MIA]);
        assert.deepEqual(await file(MIA, "arena_note", OPEN_NOTE), NOT_FOUND, "a member switched off");
        assert.equal(Number((await rows(`SELECT count(*) AS n FROM content_reports`))[0].n), 0);
      });

      test("a pair's name: reported by anyone in the club but the pair; a pair with a club admin in it goes to the platform", async () => {
        const { id } = value(await file(MIA, "pair_name", FAST_FOURS));
        assert.deepEqual([(await report(id)).target_type, (await report(id)).queue, (await report(id)).club_id], ["pair_name", "club", 1]);
        assert.deepEqual(await file(PETE, "pair_name", FAST_FOURS), NOT_FOUND, "one of the pair");
        assert.deepEqual(await file(MIA, "pair_name", UNNAMED), NOT_FOUND, "a pair with no name");
        assert.deepEqual(await file(MIA, "pair_name", HANOI_PAIR), NOT_FOUND, "another club's pair");
        assert.deepEqual(await file(LINH, "pair_name", FAST_FOURS), NOT_FOUND, "someone not in the club");
        const bosses = value(await file(MIA, "pair_name", BOSSES));
        assert.equal((await report(bosses.id)).queue, "platform", "never left to a club whose admin may have named it");
      });

      test("a player's photo: reported by the account's id, in the club, always to Luvallplay's moderators; never your own, a hidden player's, a deleted one's or someone outside the club", async () => {
        // The photo is one picture in every club the player is in: a club's admin never decides it, even with its queue open.
        const { id } = value(await file(MIA, "avatar", RUA, { clubQueue: true }));
        const r = await report(id);
        assert.deepEqual([r.target_type, Number(r.target_id), r.queue, r.severity, r.club_id], ["avatar", RUA, "platform", "normal", 1]);
        assert.deepEqual(await clubQueue(db, { tenantId: 1, viewerId: ADMIN }, { seal }), [], "nothing in the club's queue");
        assert.deepEqual(await act(db, { playerId: ADMIN, tenantId: 1, platform: false }, id, "hide"), NOT_FOUND, "nor can its admin act on it");
        assert.equal((await rows(`SELECT avatar_url FROM players WHERE id = $1`, [RUA]))[0].avatar_url, `https://blob.test/av${RUA}`);
        assert.deepEqual(await file(MIA, "avatar", MIA), NOT_FOUND, "your own");
        assert.deepEqual(await file(MIA, "avatar", SIONE), NOT_FOUND, "someone who hides from the leaderboard (their card is not found too)");
        assert.deepEqual(await file(MIA, "avatar", DELETED), NOT_FOUND, "a deleted account");
        assert.deepEqual(await file(MIA, "avatar", LINH), NOT_FOUND, "someone in another club only");
        assert.deepEqual(await file(MIA, "avatar", 8), NOT_FOUND, "someone with no photo");
        const owner = value(await file(MIA, "avatar", PETE));
        assert.equal((await report(owner.id)).queue, "platform");
        await admin.query(`UPDATE players SET avatar_url = 'https://blob.test/owner' WHERE id = $1`, [OWNER]);
        const aboutOwner = value(await file(MIA, "avatar", OWNER));
        assert.equal((await report(aboutOwner.id)).queue, "platform", "about the club's owner");
      });

      test("a Gallery photo: an approved one of someone else's in the club; not one under review, one for a post, your own or another club's", async () => {
        const { id } = value(await file(MIA, "gallery_photo", PHOTO));
        assert.deepEqual([(await report(id)).target_type, Number((await report(id)).target_id)], ["gallery_photo", PHOTO]);
        assert.deepEqual(await file(MIA, "gallery_photo", PENDING), NOT_FOUND);
        assert.deepEqual(await file(MIA, "gallery_photo", SOCIAL_PHOTO), NOT_FOUND);
        assert.deepEqual(await file(PETE, "gallery_photo", PHOTO), NOT_FOUND);
        assert.deepEqual(await file(MIA, "gallery_photo", HANOI_PHOTO), NOT_FOUND);
        assert.deepEqual(await file(LINH, "gallery_photo", PHOTO), NOT_FOUND);
      });

      test("child safety, on every new kind: serious, only ever the platform's queue, due in 12 hours, and the content kept sealed with its author", async () => {
        const cases = [
          ["arena_note", OPEN_NOTE, RUA, "anyone?"],
          ["pair_name", FAST_FOURS, null, "Fast Fours"],
          ["avatar", RUA, RUA, `https://blob.test/av${RUA}`],
          ["gallery_photo", PHOTO, PETE, "At the net"],
        ] as const;
        for (const [type, target, author, words] of cases) {
          // Also when the club could handle it: never the club's.
          const { id } = value(await file(MIA, type, target, { reason: "child_safety", clubQueue: true }));
          const r = await report(id);
          assert.deepEqual([r.severity, r.queue, r.due_at.getTime() - r.created_at.getTime()], ["serious", "platform", 12 * 60 * 60 * 1000], type);
          const [ev] = await rows(`SELECT sealed, author_player_id FROM moderation_evidence WHERE report_id = $1`, [id]);
          assert.equal(ev.author_player_id, author, type);
          assert.ok(seal.openEvidence(id, ev.sealed).includes(words), type);
          assert.ok(!JSON.stringify(r).includes(words), "the report row holds no content");
        }
        // A normal report raised to child_safety moves to the platform too.
        const first = value(await file(PETE, "arena_note", OPEN_NOTE));
        assert.equal((await report(first.id)).queue, "club");
        assert.deepEqual(await file(PETE, "arena_note", OPEN_NOTE, { reason: "child_safety" }), { ok: false, code: "duplicate" });
        assert.deepEqual([(await report(first.id)).reason, (await report(first.id)).queue], ["child_safety", "platform"]);
      });

      test("a club whose own queue isn't open (Moderation off there) sends even an ordinary report to the platform", async () => {
        const { id } = value(await file(MIA, "arena_note", OPEN_NOTE, { clubQueue: false }));
        assert.deepEqual([(await report(id)).queue, (await report(id)).severity, (await report(id)).club_id], ["platform", "normal", 1]);
      });

      test("blocking in a club: only someone in it, never yourself; again is the same; listed by name, newest first; lifted", async () => {
        const block = (blockerId: number, blockedId: unknown, clubId = 1) => blockInClub(db, { clubId, blockerId, blockedId });
        assert.deepEqual(await block(MIA, RUA), { ok: true, value: null });
        assert.deepEqual(await block(MIA, RUA), { ok: true, value: null }, "again: the same answer");
        assert.deepEqual(await block(MIA, PETE), { ok: true, value: null });
        for (const [who, why] of [[MIA, "yourself"], [LINH, "someone in another club only"], [DELETED, "a deleted account"], [999999, "nobody"], ["4", "not a number"]] as const) {
          assert.deepEqual(await block(MIA, who), NOT_FOUND, why);
        }
        assert.deepEqual(await block(LINH, RUA), NOT_FOUND, "a blocker who isn't in the club");
        assert.deepEqual(await block(MIA, LINH, club2), NOT_FOUND, "another club, asked from this one");
        const stored = await rows(`SELECT tenant_id, blocker_id, blocked_id FROM player_blocks ORDER BY blocked_id`);
        assert.deepEqual(stored, [{ tenant_id: 1, blocker_id: MIA, blocked_id: PETE }, { tenant_id: 1, blocker_id: MIA, blocked_id: RUA }]);
        await admin.query(`TRUNCATE player_blocks`);
      });

      test("blocking can't be used to find people the blocker couldn't see: only a visible active member, or someone the Arena board shows them", async () => {
        const block = (blockedId: number) => blockInClub(db, { clubId: 1, blockerId: MIA, blockedId });
        // Seed: 14 and 21 hide from the leaderboard; 13 is a visible member. 11 (whose pair with 10 is still together)
        // and 13 have left. Added here: 16 has left with only a pair that ended; 17 has left with only an ended pair and
        // an expired challenge; 21 played one game long ago, now past the feed's 12 most recent results.
        await admin.query(`UPDATE club_members SET status = 'disabled' WHERE tenant_id = 1 AND user_id IN (13, 11, 16, 17)`);
        const added = { pairs: [] as number[], challenges: [] as number[] };
        const pair = async (a: number, b: number) => {
          const id = Number((await rows(`INSERT INTO arena_pairs (tenant_id, player_low, player_high, ended_at) VALUES (1, $1, $2, now() - interval '40 days') RETURNING id`, [a, b]))[0].id);
          added.pairs.push(id);
          return id;
        };
        const challenge = async (status: string, posting: number, players: [number, number], accepting: number | null, against: [number, number] | null, daysAgo: number) => {
          const id = Number(
            (
              await rows(
                `INSERT INTO arena_challenges (tenant_id, posting_pair, p1, p2, accepting_pair, a1, a2, status, available_until, posted_by, posted_at, completed_at)
                 VALUES (1, $1, $2, $3, $4, $5, $6, $7, now() - make_interval(days => $8), $2, now() - make_interval(days => $8 + 1),
                         CASE WHEN $7 = 'completed' THEN now() - make_interval(days => $8) END) RETURNING id`,
                [posting, players[0], players[1], accepting, against?.[0] ?? null, against?.[1] ?? null, status, daysAgo],
              )
            )[0].id,
          );
          added.challenges.push(id);
        };
        try {
          await pair(16, 18);
          const gone = await pair(17, 19);
          await challenge("expired", gone, [17, 19], null, null, 30);
          const old = await pair(20, 21);
          await challenge("completed", old, [20, 21], FAST_FOURS, [PETE, 5], 60);
          // Twelve games since: the old one is off the feed.
          for (let i = 0; i < 12; i++) await challenge("completed", FAST_FOURS, [PETE, 5], UNNAMED, [RUA, SIONE], 1);

          for (const [who, why] of [
            [14, "hides from the leaderboard, nothing on the board"],
            [21, "hides from the leaderboard; their only game is older than the feed"],
            [13, "a former member with nothing on the board"],
            [16, "a former member whose only pair ended"],
            [17, "a former member with an ended pair and an expired challenge"],
          ] as const) {
            assert.deepEqual(await block(who), NOT_FOUND, why);
          }
          assert.deepEqual(await block(SIONE), { ok: true, value: null }, "hides from the leaderboard, but his pair and its open challenge are on the board, by name");
          assert.deepEqual(await block(11), { ok: true, value: null }, "a former member whose pair is still on the board");
          assert.deepEqual(await block(12), { ok: true, value: null }, "a visible member");
          // Probing ids one after another names nobody the blocker couldn't already see. The expected set is written out
          // from the seed, not queried: the active members shown on the leaderboard (1 to 24, less Mia herself, the three
          // who hide, 7, 14 and 21, and the four who left, 11, 13, 16 and 17), and the board's own 7 and 11.
          for (let id = 1; id <= 30; id++) await block(id);
          assert.deepEqual(
            (await rows(`SELECT blocked_id FROM player_blocks WHERE blocker_id = $1 ORDER BY 1`, [MIA])).map((r) => Number(r.blocked_id)),
            [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 18, 19, 20, 22, 23, 24],
          );
          // Blocked before they left (rows put straight in): listed, so the block can be lifted, but without a name.
          await admin.query(`INSERT INTO player_blocks (tenant_id, blocker_id, blocked_id) VALUES (1, $1, 16), (1, $1, 17), (1, $1, 21)`, [MIA]);
          const names = new Map((await listClubBlocks(db, { clubId: 1, playerId: MIA })).map((b) => [b.playerId, b.name]));
          assert.deepEqual([names.get(16), names.get(17), names.get(21), names.get(SIONE)], [null, null, null, "Sione G."]);
          // Mia's own game, older than the feed, is in her "Mine" list (the Arena's myFeed): its players are on her board by name.
          assert.deepEqual(await block(14), NOT_FOUND, "before: hides from the leaderboard, nothing on the board");
          const mineOld = await pair(MIA, 12);
          await challenge("completed", mineOld, [MIA, 12], await pair(14, 15), [14, 15], 70);
          assert.deepEqual(await block(14), { ok: true, value: null }, "after: an opponent in one of Mia's own recent games");
        } finally {
          await admin.query(`DELETE FROM arena_challenges WHERE id = ANY($1::int[])`, [added.challenges]);
          await admin.query(`DELETE FROM arena_pairs WHERE id = ANY($1::int[])`, [added.pairs]);
          await admin.query(`UPDATE club_members SET status = 'active'`);
        }
        // Someone blocked while visible who then hides (and has no Arena words) is listed without a name.
        await admin.query(`TRUNCATE player_blocks`);
        await admin.query(`UPDATE club_members SET status = 'active' WHERE tenant_id = 1 AND user_id = 13`);
        assert.deepEqual(await block(13), { ok: true, value: null });
        await block(SIONE);
        await admin.query(`UPDATE players SET leaderboard_visible = FALSE WHERE id = 13`);
        try {
          const list = await listClubBlocks(db, { clubId: 1, playerId: MIA });
          assert.deepEqual(list.map((b) => [b.playerId, b.name]), [[SIONE, "Sione G."], [13, null]], "no name the card would hide; still listed, so the block can be lifted");
        } finally {
          await admin.query(`UPDATE players SET leaderboard_visible = TRUE WHERE id = 13`);
        }
        await admin.query(`UPDATE club_members SET status = 'disabled' WHERE tenant_id = 1 AND user_id = 13`);
        assert.deepEqual((await listClubBlocks(db, { clubId: 1, playerId: MIA })).map((b) => [b.playerId, b.name]), [[SIONE, "Sione G."], [13, null]], "nor a former member's");
        await admin.query(`TRUNCATE player_blocks`);
      });

      test("blocks listed and lifted; hidden in both directions of a Social block", async () => {
        const block = (blockerId: number, blockedId: unknown) => blockInClub(db, { clubId: 1, blockerId, blockedId });
        await block(MIA, RUA);
        await block(MIA, PETE);

        const list = await listClubBlocks(db, { clubId: 1, playerId: MIA });
        assert.deepEqual(list.map((b) => [b.playerId, b.name]), [[PETE, "Pete G."], [RUA, "Rua G."]], "newest first, by the name the board shows");
        assert.ok(list.every((b) => !Number.isNaN(Date.parse(b.blockedAt))));
        const sorted = (s: ReadonlySet<number>) => [...s].sort((a, b) => a - b);
        assert.deepEqual(sorted((await hiddenFrom(db, { clubId: 1, viewerId: MIA })).all), [PETE, RUA]);
        assert.deepEqual(sorted((await hiddenFrom(db, { clubId: 1, viewerId: RUA })).all), [], "one way: Rua still sees Mia's");
        assert.deepEqual(await listClubBlocks(db, { clubId: club2, playerId: MIA }), [], "another club's list, from this one");

        assert.deepEqual(await unblockInClub(db, { clubId: 1, blockerId: MIA, blockedId: RUA }), { ok: true, value: null });
        assert.deepEqual(await unblockInClub(db, { clubId: 1, blockerId: MIA, blockedId: RUA }), { ok: true, value: null }, "again: the same");
        assert.deepEqual(sorted((await hiddenFrom(db, { clubId: 1, viewerId: MIA })).all), [PETE]);
        // A Social block works both ways: both of the two are hidden from each other here too. Only the blocker lifts it, in Social.
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [MIA, SIONE]);
        const mia = await hiddenFrom(db, { clubId: 1, viewerId: MIA });
        assert.deepEqual([sorted(mia.all), sorted(mia.here), sorted(mia.socialMine)], [[PETE, SIONE], [PETE], [SIONE]]);
        const sione = await hiddenFrom(db, { clubId: 1, viewerId: SIONE });
        assert.deepEqual([sorted(sione.all), sorted(sione.here), sorted(sione.socialMine)], [[MIA], [], []]);

        // Deleting an account takes its blocks with it, both ways (as Social's: lib/social/data-rights.ts).
        await blockInClub(db, { clubId: 1, blockerId: PETE, blockedId: RUA });
        const { forgetSocial } = await import("../lib/social/data-rights.ts");
        await forgetSocial(db as Parameters<typeof forgetSocial>[0], PETE, { carry: false, deleteFiles: async () => {}, listFiles: async () => [] });
        assert.deepEqual(await rows(`SELECT blocker_id, blocked_id FROM player_blocks WHERE $1 IN (blocker_id, blocked_id)`, [PETE]), []);
      });

      test("the club's queue shows an Arena note as it is now; Hide clears it, closes the report and logs it", async () => {
        const { id } = value(await file(MIA, "arena_note", OPEN_NOTE));
        const [item] = await clubQueue(db, { tenantId: 1, viewerId: ADMIN }, { seal });
        assert.deepEqual([item.reportId, item.target.type, item.target.state, item.target.preview, item.authorKnown], [id, "arena_note", "visible", "anyone?", true]);
        assert.deepEqual(await act(db, { playerId: ADMIN, tenantId: 1, platform: false }, id, "hide"), { ok: true, value: { status: "actioned" } });
        assert.equal((await rows(`SELECT note FROM arena_challenges WHERE id = $1`, [OPEN_NOTE]))[0].note, null);
        assert.deepEqual(
          await rows(`SELECT actor_id, target_type, target_id::int AS target_id, action, club_id FROM moderation_actions WHERE report_id = $1`, [id]),
          [{ actor_id: ADMIN, target_type: "arena_note", target_id: OPEN_NOTE, action: "hide", club_id: 1 }],
        );
        const [after] = await clubQueue(db, { tenantId: 1, viewerId: ADMIN }, { seal, handled: true });
        assert.deepEqual([after.target.state, after.target.preview], [null, null], "content removed");
        // A pair's name: Dismiss leaves it; a later Hide takes it off.
        const named = value(await file(MIA, "pair_name", FAST_FOURS));
        assert.deepEqual(await act(db, { playerId: ADMIN, tenantId: 1, platform: false }, named.id, "dismiss"), { ok: true, value: { status: "dismissed" } });
        assert.equal((await rows(`SELECT name FROM arena_pairs WHERE id = $1`, [FAST_FOURS]))[0].name, "Fast Fours");
        const again = value(await file(MIA, "pair_name", FAST_FOURS));
        assert.deepEqual(await act(db, { playerId: ADMIN, tenantId: 1, platform: false }, again.id, "restore"), { ok: false, code: "invalid" }, "nothing to restore");
        assert.deepEqual(await act(db, { playerId: ADMIN, tenantId: 1, platform: false }, again.id, "hide"), { ok: true, value: { status: "actioned" } });
        assert.equal((await rows(`SELECT name FROM arena_pairs WHERE id = $1`, [FAST_FOURS]))[0].name, null);
      });

      test("the platform's queue shows another club's Gallery photo and a player's photo, and takes them down, under row-level security too", async () => {
        // Filed in Hanoi Smash (as its own deployment would), serious so it is the platform's.
        const there = Number(
          (await rows(`INSERT INTO content_reports (reporter_id, target_type, target_id, club_id, reason, severity, queue, due_at) VALUES ($1, 'gallery_photo', $2, $3, 'sexual', 'serious', 'platform', now() + interval '12 hours') RETURNING id`, [NAM, HANOI_PHOTO, club2]))[0].id,
        );
        const avatar = value(await file(MIA, "avatar", RUA, { reason: "hate" }));
        const items = await platformQueue(db, { viewerId: OWNER, platform: true }, { seal });
        const byId = new Map(items.map((i) => [i.reportId, i]));
        assert.deepEqual([byId.get(there)!.target.state, byId.get(there)!.target.preview, byId.get(there)!.target.photoUrl?.startsWith(`https://blob.test/photo/${club2}/`)], ["visible", "At the net", true]);
        assert.deepEqual([byId.get(avatar.id)!.target.state, byId.get(avatar.id)!.target.photoUrl], ["visible", `https://blob.test/av${RUA}`]);
        assert.deepEqual(await act(db, { playerId: OWNER, tenantId: null, platform: true }, there, "remove"), { ok: true, value: { status: "actioned" } });
        assert.equal((await rows(`SELECT status FROM player_photos WHERE id = $1`, [HANOI_PHOTO]))[0].status, "hidden");
        assert.deepEqual(await act(db, { playerId: OWNER, tenantId: null, platform: true }, avatar.id, "hide"), { ok: true, value: { status: "actioned" } });
        assert.equal((await rows(`SELECT avatar_url FROM players WHERE id = $1`, [RUA]))[0].avatar_url, null);
        // A club's admin can't act on another club's report, or on the platform's.
        const hanoiAgain = Number(
          (await rows(`INSERT INTO content_reports (reporter_id, target_type, target_id, club_id, reason, severity, queue, due_at) VALUES ($1, 'pair_name', $2, $3, 'spam', 'normal', 'club', now() + interval '24 hours') RETURNING id`, [NAM, HANOI_PAIR, club2]))[0].id,
        );
        assert.deepEqual(await act(db, { playerId: ADMIN, tenantId: 1, platform: false }, hanoiAgain, "hide"), NOT_FOUND);
        assert.equal((await rows(`SELECT name FROM arena_pairs WHERE id = $1`, [HANOI_PAIR]))[0].name, "Hà Nội Hai");
      });
    });
  }
});
