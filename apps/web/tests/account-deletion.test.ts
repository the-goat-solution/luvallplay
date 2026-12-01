// Store launch U15: deleting an account removes, or unlinks, the data tied to
// it that had no stated reason to stay (Google Play and Apple require it),
// in EVERY club the person has rows in, also under TENANT_SCOPE=enforce
// (lib/account-data.ts, called by both delete paths). What stays for a
// stated reason stays: payment records, the Stripe customer id, moderation
// records and child-safety evidence (rows and files), sms_sends hashes.
// Other people's rows are not touched. Against a real Postgres, with two
// clubs, once as the database owner (off) and once as the app's role (enforce).
// Made-up people only.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";
import { memoryStorage, setPublicStorage, type MemoryStorage } from "../lib/storage.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `account_deletion_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const STORE = "https://store.example/files";
const root = path.resolve(import.meta.dirname, "..");
type TxClient = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; command?: string }>; release(destroy?: Error | boolean): void };
type TestDb = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; connect: () => Promise<TxClient> };

test("both delete paths and the housekeeping job call the account-data pass, every club through runAsClub", () => {
  for (const file of ["lib/app-account.ts", "app/api/profile/delete/route.ts"]) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    // Once before the account goes (a failure stops the deletion), once after (best effort).
    assert.equal(source.match(/forgetAccountData\(sql, /g)?.length, 2, file);
    assert.match(source, /asClub: runAsClub/, file);
    assert.match(source, /avatarKeptForEvidence\(/, file);
  }
  const cron = fs.readFileSync(path.join(root, "app/api/cron/housekeeping/route.ts"), "utf8");
  assert.match(cron, /sweepDeletedAccountPhotos\(sql, \{ clubSlug: club \}\)/);
  assert.match(cron, /sweepDeletedAccountAvatars\(sql\)/);
});

describe("deleting an account removes what it should, in every club", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let account: typeof import("../lib/app-account.ts");
  let website: typeof import("../app/api/profile/delete/route.ts");
  let auth: typeof import("../lib/player-auth.ts");
  let data: typeof import("../lib/account-data.ts");
  let context: typeof import("../lib/tenant-context.ts");
  let club2 = 0;
  const CLUB2 = "hanoi-smash";
  let store: MemoryStorage;
  const MIA = 3; // a seed member of Three Wolves only
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;
  const one = async (text: string, params: unknown[] = []) => (await rows(text, params))[0];
  let n = 0;

  async function person(first: string, last: string, clubs: number[]) {
    const email = `${first.toLowerCase()}.${++n}@deletion.test`;
    const id = Number((await one(`INSERT INTO players (email, first_name, last_name) VALUES ($1, $2, $3) RETURNING id`, [email, first, last])).id);
    for (const club of clubs) await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active')`, [club, id]);
    const token = `deletion-token-${n}-${randomBytes(8).toString("hex")}`;
    await admin.query(`INSERT INTO player_sessions (player_id, token_hash, user_agent, expires_at) VALUES ($1, $2, 'test', now() + interval '60 days')`, [id, createHash("sha256").update(token).digest("hex")]);
    return { id, email, firstName: first, lastName: last, token };
  }
  type Person = Awaited<ReturnType<typeof person>>;
  const asPlayer = (p: Person) => p as unknown as Parameters<typeof account.deleteAccount>[0];

  /** A Gallery photo with its three files in the store. */
  async function gallery(playerId: number, clubId: number, caption: string | null = "my gallery words") {
    const base = `photos/${playerId}/${++n}`;
    const paths = [`${base}-o.jpg`, `${base}-d.jpg`, `${base}-t.jpg`];
    for (const p of paths) store.objects.set(p, { body: Buffer.from("x"), contentType: "image/jpeg" });
    const [o, d, t] = paths.map((p) => `${STORE}/${p}`);
    const r = await one(
      `INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, caption, consent_at)
       VALUES ($1, $2, 'gallery', 'approved', $3, $4, $5, $6, now()) RETURNING id`,
      [clubId, playerId, o, d, t, caption],
    );
    return { id: Number(r.id), paths };
  }
  /** A child_safety report and its sealed evidence (the shape the report path writes; the seal itself isn't opened here). */
  async function evidence(targetType: "gallery_photo" | "avatar", targetId: number, authorId: number, clubId: number | null) {
    const r = await one(
      `INSERT INTO content_reports (reporter_id, target_type, target_id, club_id, reason, severity, queue, due_at)
       VALUES ($1, $2, $3, $4, 'child_safety', 'serious', 'platform', now() + interval '12 hours') RETURNING id`,
      [MIA, targetType, targetId, clubId],
    );
    await admin.query(`INSERT INTO moderation_evidence (report_id, sealed, author_player_id) VALUES ($1, 'v1.m1.c2VhbGVk.c2VhbGVk', $2)`, [r.id, authorId]);
    return Number(r.id);
  }

  /**
   * Zed, a member of both clubs, with a row in every table U15 is about, in
   * both clubs where the table is a club's; Olive, another member of both
   * clubs, with the same rows (none of hers may change); and records that
   * stay for a stated reason.
   */
  async function zedEverywhere() {
    const zed = await person("Zoltan", "Twoclubs", [1, club2]);
    const olive = await person("Olive", "Other", [1, club2]);
    const avatarPath = `avatars/${zed.id}/avatar-${++n}.jpg`;
    store.objects.set(avatarPath, { body: Buffer.from("x"), contentType: "image/jpeg" });
    await admin.query(`UPDATE players SET minigame_name = $2, stripe_customer_id = 'cus_zed', avatar_url = $3 WHERE id = $1`, [zed.id, `MG-Zed-${n}`, `${STORE}/${avatarPath}`]);
    await admin.query(`UPDATE players SET minigame_name = $2 WHERE id = $1`, [olive.id, `MG-Olive-${n}`]);
    for (const p of [zed, olive]) {
      // A code for the email as typed (other letters, spaces) and one as stored.
      await admin.query(`INSERT INTO auth_codes (email, code_hash, link_token_hash, expires_at) VALUES ($1, 'c', $2, now() + interval '10 minutes'), ($3, 'c', $4, now() - interval '1 day')`, [
        p.email, `lt-${p.id}-a`, ` ${p.email.toUpperCase()} `, `lt-${p.id}-b`,
      ]);
      await admin.query(`INSERT INTO push_prefs (player_id, category, enabled) VALUES ($1, 'challenge', true), ($1, 'roster', false)`, [p.id]);
      await admin.query(`INSERT INTO notify_channels (player_id, email, inapp) VALUES ($1, false, true)`, [p.id]);
      await admin.query(`INSERT INTO player_events (player_id, event, detail) VALUES ($1, 'login', 'web'), ($1, 'install', 'ios')`, [p.id]);
      for (const club of [1, club2]) {
        await admin.query(`INSERT INTO casual_play_profiles (tenant_id, email, tier, nickname) VALUES ($1, $2, 1, $3)`, [club, p.email, `${p.firstName}-nick`]);
        await admin.query(`INSERT INTO player_absences (tenant_id, session_date, email) VALUES ($1, current_date + 7, $2), ($1, current_date - 7, $2)`, [club, p.email]);
        await admin.query(`INSERT INTO wv_updates (tenant_id, kind, weights, n, player_id, meta) VALUES ($1, 'checker', '{"v":1}', 40, $2, '{"mode":"live"}')`, [club, p.id]);
        await admin.query(`INSERT INTO wv_labels (tenant_id, player_id, video_name, duration, hits) VALUES ($1, $2, 'rally.mp4', 12.5, '[]')`, [club, p.id]);
        await admin.query(`INSERT INTO api_tokens (tenant_id, player_id, name, scopes, token_hash, prefix) VALUES ($1, $2, 'key', ARRAY['me:read'], $3, 'lp_')`, [club, p.id, `th-${p.id}-${club}`]);
        const hook = await one(`INSERT INTO webhook_endpoints (tenant_id, player_id, url, secret, events) VALUES ($1, $2, 'https://hooks.example/x', 's', ARRAY['booking.created']) RETURNING id`, [club, p.id]);
        await admin.query(`INSERT INTO webhook_deliveries (tenant_id, endpoint_id, event, payload) VALUES ($1, $2, 'booking.created', $3)`, [club, hook.id, JSON.stringify({ email: p.email })]);
      }
    }
    // A Gallery case of the address with other letters and a space, linked only by email (no account link).
    await admin.query(`INSERT INTO casual_play_profiles (tenant_id, email, tier, user_id) VALUES ($1, $2, 2, NULL)`, [club2, ` ${zed.email.toUpperCase()}`]);
    // Blocks both ways, in both clubs; and one between two other people.
    for (const club of [1, club2]) {
      await admin.query(`INSERT INTO player_blocks (tenant_id, blocker_id, blocked_id) VALUES ($1, $2, $3), ($1, $3, $2)`, [club, zed.id, olive.id]);
    }
    await admin.query(`INSERT INTO player_blocks (tenant_id, blocker_id, blocked_id) VALUES (1, $1, $2)`, [MIA, olive.id]);
    // Gallery photos: two of Zed's in each club, one of Olive's in each; one of Zed's is child-safety evidence.
    const zedPhotos = [await gallery(zed.id, 1), await gallery(zed.id, 1, null), await gallery(zed.id, club2), await gallery(zed.id, club2)];
    const olivePhotos = [await gallery(olive.id, 1), await gallery(olive.id, club2)];
    const kept = zedPhotos[3];
    const keptReport = await evidence("gallery_photo", kept.id, zed.id, club2);
    // Records that stay, for a stated reason.
    await admin.query(
      `INSERT INTO memberships (tenant_id, email, plan, first_name, last_name, phone, period_start, period_end, status, day, recurring)
       VALUES (1, $1, 'monthly', 'Zoltan', 'Twoclubs', '021 555 0999', current_date - 10, current_date + 18, 'active', 'friday', TRUE)`,
      [zed.email],
    );
    await admin.query(`INSERT INTO sessions (tenant_id, date) VALUES ($1, current_date - 3) ON CONFLICT DO NOTHING`, [club2]);
    await admin.query(`INSERT INTO bookings (tenant_id, session_date, first_name, last_name, email, status) VALUES ($1, current_date - 3, 'Zoltan', 'Twoclubs', $2, 'confirmed')`, [club2, zed.email]);
    await admin.query(`INSERT INTO shop_orders (tenant_id, player_id, email, name, status, payment_method, total_cents) VALUES (1, $1, $2, 'Zoltan Twoclubs', 'paid', 'card', 2500)`, [zed.id, zed.email]);
    await admin.query(`INSERT INTO sms_sends (purpose, phone_hash, ip_hash) VALUES ('signin', md5('+64215550999'), md5('127.0.0.9'))`);
    return { zed, olive, avatarPath, zedPhotos, olivePhotos, kept, keptReport };
  }
  type World = Awaited<ReturnType<typeof zedEverywhere>>;

  /** Every row of a table, in a stable order. */
  const all = (table: string) => rows(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`);
  const KEPT_TABLES = ["memberships", "bookings", "shop_orders", "sms_sends", "content_reports", "moderation_evidence", "moderation_actions", "player_suspensions"];
  /** Olive's rows (and Mia's block), table by table: none may change. */
  async function othersRows(w: World) {
    const o = w.olive.id;
    const out: Record<string, unknown> = {};
    const q = async (key: string, text: string, params: unknown[]) => (out[key] = await rows(`SELECT to_jsonb(t) AS row FROM (${text}) t ORDER BY to_jsonb(t)::text`, params));
    await q("auth_codes", `SELECT * FROM auth_codes WHERE lower(trim(email)) = $1`, [w.olive.email]);
    for (const t of ["push_prefs", "notify_channels", "player_events", "wv_updates", "wv_labels", "api_tokens", "webhook_endpoints", "player_photos"]) await q(t, `SELECT * FROM ${t} WHERE player_id = $1`, [o]);
    for (const t of ["casual_play_profiles", "player_absences"]) await q(t, `SELECT * FROM ${t} WHERE lower(trim(email)) = $1`, [w.olive.email]);
    await q("player_blocks", `SELECT * FROM player_blocks WHERE blocker_id <> $1 AND blocked_id <> $1`, [w.zed.id]);
    await q("webhook_deliveries", `SELECT d.* FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id = d.endpoint_id WHERE e.player_id = $1`, [o]);
    await q("players", `SELECT * FROM players WHERE id <> $1`, [w.zed.id]);
    out.files = [...store.objects.keys()].filter((p) => !p.includes(`/${w.zed.id}/`)).sort();
    return out;
  }
  /**
   * The records kept for a stated reason, as they are. Their user_id is left
   * out: a deleted account's rows were already unlinked from it before U15
   * (link_account_to_rows, migration 0005); the name, email and phone stay.
   */
  async function keptRecords() {
    const out: Record<string, unknown> = {};
    for (const t of KEPT_TABLES) out[t] = await rows(`SELECT to_jsonb(t) - 'user_id' AS row FROM ${t} t ORDER BY (to_jsonb(t) - 'user_id')::text`);
    return out;
  }
  /** Rows that still tie to Zed, table by table (empty = nothing). */
  async function zedRows(w: World) {
    const z = w.zed.id;
    const e = w.zed.email;
    const count = async (text: string, params: unknown[]) => Number((await one(`SELECT count(*)::int AS n FROM (${text}) t`, params)).n);
    return {
      auth_codes: await count(`SELECT 1 FROM auth_codes WHERE lower(trim(email)) = $1`, [e]),
      push_prefs: await count(`SELECT 1 FROM push_prefs WHERE player_id = $1`, [z]),
      notify_channels: await count(`SELECT 1 FROM notify_channels WHERE player_id = $1`, [z]),
      player_events: await count(`SELECT 1 FROM player_events WHERE player_id = $1`, [z]),
      casual_play_profiles: await count(`SELECT 1 FROM casual_play_profiles WHERE user_id = $1 OR lower(trim(email)) = $2`, [z, e]),
      player_absences: await count(`SELECT 1 FROM player_absences WHERE user_id = $1 OR lower(trim(email)) = $2`, [z, e]),
      wv_updates: await count(`SELECT 1 FROM wv_updates WHERE player_id = $1`, [z]),
      wv_labels: await count(`SELECT 1 FROM wv_labels WHERE player_id = $1`, [z]),
      player_blocks: await count(`SELECT 1 FROM player_blocks WHERE blocker_id = $1 OR blocked_id = $1`, [z]),
      api_tokens: await count(`SELECT 1 FROM api_tokens WHERE player_id = $1`, [z]),
      webhook_endpoints: await count(`SELECT 1 FROM webhook_endpoints WHERE player_id = $1`, [z]),
      webhook_deliveries: await count(`SELECT 1 FROM webhook_deliveries WHERE payload::text LIKE '%' || $1 || '%'`, [e]),
      player_photos: await count(`SELECT 1 FROM player_photos WHERE player_id = $1`, [z]),
    };
  }
  const NOTHING = { auth_codes: 0, push_prefs: 0, notify_channels: 0, player_events: 0, casual_play_profiles: 0, player_absences: 0, wv_updates: 0, wv_labels: 0, player_blocks: 0, api_tokens: 0, webhook_endpoints: 0, webhook_deliveries: 0 };
  /** Runs `fn` with console.error and console.warn caught; answers the lines. */
  async function quietly(fn: () => Promise<unknown>): Promise<string[]> {
    const lines: string[] = [];
    const [error, warn] = [console.error, console.warn];
    console.error = console.warn = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
    try {
      await fn();
    } finally {
      console.error = error;
      console.warn = warn;
    }
    return lines;
  }

  before(async () => {
    assert.ok(BASE_URL, "DATA_GUARD_TEST_URL must be set (DATA_GUARD_REQUIRE_DB=1)");
    const rootDb = new pg.Client({ connectionString: urlFor("postgres") });
    await rootDb.connect();
    await rootDb.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await rootDb.query(`CREATE DATABASE ${NAME}`);
    await rootDb.end();
    admin = new pg.Client({ connectionString: urlFor(NAME) });
    await admin.connect();
    await migrate(admin, { log: () => {} });
    await admin.query(SEED);
    await admin.query(`SELECT setval(pg_get_serial_sequence('players', 'id'), 800000)`);
    club2 = (
      await admin.query(
        `INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
         SELECT $1, 'Hanoi Smash', status, 'VN', 'han', 'Asia/Ho_Chi_Minh', 'VND', languages, sports, payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants WHERE slug = 'three-wolves' RETURNING id`,
        [CLUB2],
      )
    ).rows[0].id;
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    delete process.env.TENANT_SCOPE;
    delete process.env.APP_DATABASE_URL;
    delete process.env.ARENA_TABLE_PREFIX;
    delete process.env.VERCEL_ENV;
    delete process.env.SOCIAL_PILOT_TENANTS;
    delete process.env.RESEND_API_KEY;
    process.env.SOCIAL_AVAILABILITY = "available";
    process.env.MODERATION_KEKS = `m1:${randomBytes(32).toString("base64")}`;
    process.env.CONTACT_INDEX_KEYS = `i1:${randomBytes(32).toString("base64")}`;
    database = await import("../lib/database.ts");
    account = await import("../lib/app-account.ts");
    website = await import("../app/api/profile/delete/route.ts");
    auth = await import("../lib/player-auth.ts");
    data = await import("../lib/account-data.ts");
    context = await import("../lib/tenant-context.ts");
  });
  after(async () => {
    setPublicStorage(null);
    await database?.closeDatabase();
    process.env = saved;
    await admin?.end();
    const rootDb = new pg.Client({ connectionString: urlFor("postgres") });
    await rootDb.connect();
    await rootDb.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await rootDb.end();
  });

  for (const mode of ["off", "enforce"] as const) {
    describe(`TENANT_SCOPE=${mode}`, () => {
      let db: TestDb;
      const options = () => ({ asClub: context.runAsClub });

      before(async () => {
        await database.closeDatabase();
        process.env.TENANT_SCOPE = mode;
        db = { query: (text, params) => database.sql.query(text, params), connect: () => database.sql.connect() };
      });
      beforeEach(async () => {
        store = memoryStorage(STORE);
        setPublicStorage(store);
      });

      test("the connection is what the mode says: under enforce, one club's rows only", async () => {
        const who = (await db.query(`SELECT current_user AS role, current_setting('app.tenant_id', true) AS club`)).rows[0];
        if (mode === "enforce") assert.deepEqual(who, { role: "luvallplay_app", club: "1" });
        else assert.notEqual(who.role, "luvallplay_app");
      });

      test("the app's real delete: nothing of theirs is left in any listed table, in either club; kept records and other people's rows are untouched", async () => {
        const w = await zedEverywhere();
        const kept0 = await keptRecords();
        const others0 = await othersRows(w);
        const wv0 = [Number((await one(`SELECT count(*)::int AS n FROM wv_updates`)).n), Number((await one(`SELECT count(*)::int AS n FROM wv_labels`)).n)];
        const unlinked0 = Number((await one(`SELECT count(*)::int AS n FROM wv_updates WHERE player_id IS NULL`)).n);

        const lines = await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(w.zed)), { ok: true }));
        assert.deepEqual(lines, [`[account] account deletion: 1 Gallery photo(s) kept, files and row, as evidence for a child-safety report: player_photos ids ${w.kept.id}.`]);

        assert.deepEqual(await zedRows(w), { ...NOTHING, player_photos: 1 });
        // The training numbers stay, unlinked from the person.
        assert.deepEqual([Number((await one(`SELECT count(*)::int AS n FROM wv_updates`)).n), Number((await one(`SELECT count(*)::int AS n FROM wv_labels`)).n)], wv0);
        assert.equal(Number((await one(`SELECT count(*)::int AS n FROM wv_updates WHERE player_id IS NULL`)).n), unlinked0 + 2, "one in each club");
        // The account row: the mini-game name goes, the Stripe customer id stays (refunds).
        assert.deepEqual(await one(`SELECT minigame_name, stripe_customer_id, avatar_url, deleted_at IS NOT NULL AS deleted FROM players WHERE id = $1`, [w.zed.id]), {
          minigame_name: null, stripe_customer_id: "cus_zed", avatar_url: null, deleted: true,
        });
        // The evidence photo: row kept (out of every read, their caption replaced by the report it is kept for), files kept.
        assert.deepEqual(await one(`SELECT id, tenant_id, purpose, deleted_at IS NOT NULL AS deleted, caption FROM player_photos WHERE player_id = $1`, [w.zed.id]), {
          id: w.kept.id, tenant_id: club2, purpose: "gallery", deleted: true, caption: `retained-evidence:report:${w.keptReport}`,
        });
        // Their files are gone (avatar and Gallery), except the evidence's three.
        assert.deepEqual([...store.objects.keys()].filter((p) => p.includes(`/${w.zed.id}/`)).sort(), [...w.kept.paths].sort());
        assert.deepEqual(await keptRecords(), kept0);
        assert.deepEqual(await othersRows(w), others0);
        assert.equal(await auth.sessionForToken(w.zed.token), null);
      });

      test("the website's delete path does the same", async () => {
        const w = await zedEverywhere();
        const kept0 = await keptRecords();
        const others0 = await othersRows(w);
        const request = new Request("https://club.test/api/profile/delete", { method: "POST", headers: { cookie: `${auth.PLAYER_COOKIE}=${w.zed.token}`, "content-type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) });
        let res!: Response;
        await quietly(async () => {
          res = await website.POST(request);
        });
        assert.equal(res.status, 200);
        assert.deepEqual(await zedRows(w), { ...NOTHING, player_photos: 1 });
        assert.equal((await one(`SELECT minigame_name FROM players WHERE id = $1`, [w.zed.id])).minigame_name, null);
        assert.deepEqual([...store.objects.keys()].filter((p) => p.includes(`/${w.zed.id}/`)).sort(), [...w.kept.paths].sort());
        assert.deepEqual(await keptRecords(), kept0);
        assert.deepEqual(await othersRows(w), others0);
      });

      test("running it again is a no-op: nothing changes, nothing is reported", async () => {
        const w = await zedEverywhere();
        await quietly(() => account.deleteAccount(asPlayer(w.zed)));
        const snapshot = async () => {
          const out: Record<string, unknown> = {};
          for (const t of [...KEPT_TABLES, "auth_codes", "push_prefs", "notify_channels", "player_events", "casual_play_profiles", "player_absences", "wv_updates", "wv_labels", "player_blocks", "api_tokens", "webhook_endpoints", "webhook_deliveries", "player_photos", "players"]) out[t] = await all(t);
          out.files = [...store.objects.keys()].sort();
          return out;
        };
        const before = await snapshot();
        let again: Awaited<ReturnType<typeof data.forgetAccountData>> | undefined;
        const lines = await quietly(async () => {
          again = await data.forgetAccountData(db, w.zed, options());
        });
        assert.deepEqual(lines, []);
        assert.equal(again!.clubs, Number((await one(`SELECT count(*)::int AS n FROM tenants`)).n));
        assert.deepEqual(again!.removed, {});
        assert.deepEqual(again!.galleryPhotos, 0);
        assert.deepEqual(again!.filesPending, []);
        assert.deepEqual(again!.keptForEvidence, [w.kept.id]);
        assert.deepEqual(await snapshot(), before);
        // And for an account that never had anything.
        const nobody = await person("Nobody", "Here", []);
        const fresh = await data.forgetAccountData(db, nobody, options());
        assert.deepEqual([fresh.removed, fresh.galleryPhotos, fresh.filesPending, fresh.keptForEvidence], [{}, 0, [], []]);
        await assert.rejects(() => data.forgetAccountData(db, { id: 0, email: "x@y.test" }, options()), /account id/);
        await assert.rejects(() => data.forgetAccountData(db, { id: nobody.id, email: "" }, options()), /email/);
      });

      test("a photo store that can't delete doesn't stop the deletion: the rows wait, marked and out of every read, and the housekeeping sweep finishes them; evidence and other accounts' rows are never swept", async () => {
        const w = await zedEverywhere();
        // An account deleted before U15: its Gallery rows were only hidden. The sweep must not touch them (that would be a data change the owner hasn't approved).
        const legacy = await person("Legacy", "Before", [1]);
        const legacyPhoto = await gallery(legacy.id, 1);
        await admin.query(`UPDATE players SET deleted_at = now(), email = 'deleted-' || id || '@deleted.invalid' WHERE id = $1`, [legacy.id]);
        const others0 = await othersRows(w);
        setPublicStorage({ ...store, delete: async (urls) => { throw Object.assign(new Error(`the store said no to ${urls.join(", ")}`), { name: "BlobError", code: "store_down" }); } });
        const lines = await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(w.zed)), { ok: true }));
        // No URL, no id of the person, no email: what failed and how many.
        // One line for each club, on each of the two passes. (The avatar's failure is lib/public-blob.ts's own line, as before U15.)
        const mine = lines.filter((l) => l.startsWith("[account]"));
        assert.deepEqual(mine, [
          "[account] account deletion: the files of 2 Gallery photo(s) couldn't be removed (BlobError (store_down)); the housekeeping job tries again.",
          "[account] account deletion: the files of 1 Gallery photo(s) couldn't be removed (BlobError (store_down)); the housekeeping job tries again.",
          `[account] account deletion: 1 Gallery photo(s) kept, files and row, as evidence for a child-safety report: player_photos ids ${w.kept.id}.`,
          "[account] account deletion: the files of 2 Gallery photo(s) couldn't be removed (BlobError (store_down)); the housekeeping job tries again.",
          "[account] account deletion: the files of 1 Gallery photo(s) couldn't be removed (BlobError (store_down)); the housekeeping job tries again.",
        ]);
        // Everything but the files is done.
        assert.deepEqual({ ...(await zedRows(w)), player_photos: 0 }, { ...NOTHING, player_photos: 0 });
        const waiting = await rows(`SELECT id, tenant_id, deleted_at IS NOT NULL AS deleted, caption FROM player_photos WHERE player_id = $1 AND id <> $2 ORDER BY id`, [w.zed.id, w.kept.id]);
        assert.deepEqual(waiting.map((r) => [r.id, r.deleted, r.caption]), w.zedPhotos.slice(0, 3).map((p) => [p.id, true, data.FILES_PENDING]));
        assert.equal(store.objects.size > 0, true);

        // The store is back: the job's sweep, once for each club, as the cron runs it.
        setPublicStorage(store);
        const swept: Record<string, unknown> = {};
        for (const slug of ["three-wolves", CLUB2]) swept[slug] = await context.runAsClub(slug, () => data.sweepDeletedAccountPhotos(db, { clubSlug: slug }));
        assert.deepEqual(swept, { "three-wolves": { photos: 2, failed: null }, [CLUB2]: { photos: 1, failed: null } });
        // And, once a run, the profile picture: listed in the store, the account deleted.
        assert.deepEqual(await data.sweepDeletedAccountAvatars(db), { files: 1, failed: null });
        assert.equal(store.objects.has(w.avatarPath), false);
        assert.deepEqual((await rows(`SELECT id FROM player_photos WHERE player_id = $1`, [w.zed.id])).map((r) => r.id), [w.kept.id]);
        assert.deepEqual([...store.objects.keys()].filter((p) => p.includes(`/${w.zed.id}/`)).sort(), [...w.kept.paths].sort());
        // Untouched: the evidence (above), the account deleted before U15, other people.
        assert.deepEqual((await rows(`SELECT id, deleted_at FROM player_photos WHERE player_id = $1`, [legacy.id])).map((r) => [r.id, r.deleted_at]), [[legacyPhoto.id, null]]);
        assert.ok(legacyPhoto.paths.every((p) => store.objects.has(p)));
        assert.deepEqual(await othersRows(w), others0);
        // Nothing left: the next sweep does nothing.
        for (const slug of ["three-wolves", CLUB2]) assert.deepEqual(await context.runAsClub(slug, () => data.sweepDeletedAccountPhotos(db, { clubSlug: slug })), { photos: 0, failed: null });
        assert.deepEqual(await data.sweepDeletedAccountAvatars(db), { files: 0, failed: null });
      });

      test("the avatar sweep never touches a live account's pictures, nor a deleted account's that evidence is about; a store that can't is answered, not thrown", async () => {
        const live = await person("Lively", "Here", [1]);
        const keptAccount = await person("Kept", "Evidence", [1]);
        const livePath = `avatars/${live.id}/a-${++n}.jpg`;
        const keptPath = `avatars/${keptAccount.id}/a-${++n}.jpg`;
        for (const p of [livePath, keptPath]) store.objects.set(p, { body: Buffer.from("x"), contentType: "image/jpeg" });
        await evidence("avatar", keptAccount.id, keptAccount.id, null);
        await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [keptAccount.id]);
        assert.deepEqual(await data.sweepDeletedAccountAvatars(db), { files: 0, failed: null });
        assert.ok(store.objects.has(livePath) && store.objects.has(keptPath));
        const lines = await quietly(async () => assert.deepEqual(await data.sweepDeletedAccountAvatars(db, { listFiles: async () => { throw Object.assign(new Error("no"), { name: "BlobError" }); } }), { files: 0, failed: "BlobError" }));
        assert.deepEqual(lines, ["[account] the sweep of deleted accounts' profile pictures failed (BlobError); the next run tries again."]);
      });

      test("a profile picture that child-safety evidence is about: the account loses it, the file stays", async () => {
        const w = await zedEverywhere();
        await evidence("avatar", w.zed.id, w.zed.id, null);
        const lines = await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(w.zed)), { ok: true }));
        assert.ok(lines.includes("[account] account deletion: the profile picture is kept in the store as evidence for a child-safety report."), lines.join("\n"));
        assert.equal((await one(`SELECT avatar_url FROM players WHERE id = $1`, [w.zed.id])).avatar_url, null);
        assert.ok(store.objects.has(w.avatarPath), "the file is still in the store");
      });

      test("a failure in the club pass before the account goes stops the deletion: 500 delete_failed, still signed in; trying again finishes", async () => {
        const w = await zedEverywhere();
        const real = database.sql.connect;
        let fail = true;
        // The first club's transaction fails half way.
        (database.sql as { connect: typeof real }).connect = async () => {
          const client = await real();
          return new Proxy(client, {
            get(target, prop, receiver) {
              if (prop === "query") {
                return (text: unknown, params?: unknown[]) => (fail && typeof text === "string" && /DELETE FROM player_absences/.test(text) ? Promise.reject(Object.assign(new Error("injected"), { code: "XX000" })) : target.query(text as string, params));
              }
              const value = Reflect.get(target, prop, receiver);
              return typeof value === "function" ? value.bind(target) : value;
            },
          });
        };
        try {
          const lines = await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(w.zed)), { ok: false, status: 500, code: "delete_failed" }));
          assert.deepEqual(lines, ["[app-api] account not deleted: its data couldn't be removed: Error (XX000)"]);
          assert.equal((await auth.sessionForToken(w.zed.token))?.player.id, w.zed.id, "still signed in");
          assert.equal((await one(`SELECT deleted_at FROM players WHERE id = $1`, [w.zed.id])).deleted_at, null);
          // That club's transaction rolled back as a whole: its casual-play row, deleted just before, is back.
          assert.equal(Number((await one(`SELECT count(*)::int AS n FROM casual_play_profiles WHERE tenant_id = 1 AND lower(trim(email)) = $1`, [w.zed.email])).n), 1);
          assert.equal(Number((await one(`SELECT count(*)::int AS n FROM player_absences WHERE tenant_id = 1 AND lower(trim(email)) = $1`, [w.zed.email])).n), 2);
        } finally {
          fail = false;
          (database.sql as { connect: typeof real }).connect = real;
        }
        await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(w.zed)), { ok: true }));
        assert.deepEqual(await zedRows(w), { ...NOTHING, player_photos: 1 });
      });
    });
  }
});
