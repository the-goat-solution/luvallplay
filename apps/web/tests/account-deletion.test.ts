// Store launch U15: deleting an account removes, or unlinks, the data tied to
// it that had no stated reason to stay (Google Play and Apple require it),
// in EVERY club the person has rows in, also under TENANT_SCOPE=enforce
// (lib/account-data.ts, called by both delete paths). What stays for a
// stated reason stays: payment records, the Stripe customer id, moderation
// records and child-safety evidence (rows and files), sms_sends hashes,
// future-dated absences (roster capacity for a kept, paid membership) until
// their day passes. Other people's rows are not touched. Against a real
// Postgres, with two clubs, once as the database owner (off) and once as the
// app's role (enforce). Made-up people only.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";
import { runMerge, type Q } from "../lib/player-merge.ts";
import { moderationSeal } from "../lib/moderation/seal.ts";
import { memoryStorage, setPublicStorage, type MemoryStorage } from "../lib/storage.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `account_deletion_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const STORE = "https://store.example/files";
const root = path.resolve(import.meta.dirname, "..");
const KEYS = { MODERATION_KEKS: `m1:${randomBytes(32).toString("base64")}`, CONTACT_INDEX_KEYS: `i1:${randomBytes(32).toString("base64")}` };
const seal = moderationSeal(KEYS);
type TxClient = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; command?: string }>; release(destroy?: Error | boolean): void };
type TestDb = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; connect: () => Promise<TxClient> };

test("both delete paths and the housekeeping job call the account-data pass, every club through runAsClub", () => {
  for (const file of ["lib/app-account.ts", "app/api/profile/delete/route.ts"]) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    // Once before the account goes (a failure stops the deletion), once after (best effort, the final pass).
    assert.equal(source.match(/forgetAccountData\(sql, /g)?.length, 1, file);
    assert.equal(source.match(/finishAccountData\(sql, player, \{ asClub: runAsClub \}\)/g)?.length, 1, file);
    assert.match(source, /forgetAvatar\(sql, /, file);
    assert.doesNotMatch(source, /deletePublicBlobs\(\[avatar\]\)/, file);
  }
  const cron = fs.readFileSync(path.join(root, "app/api/cron/housekeeping/route.ts"), "utf8");
  assert.match(cron, /sweepDeletedAccounts\(sql, \{ asClub: runAsClub, apply \}\)/);
  // A sweep that failed shows as a failed run (503), as a club's half-failed job does.
  assert.match(cron, /cronStatus\(\[\.\.\.clubs, \{ club: "deleted-accounts", ran: true, result: \{ failed: deletedAccounts\.failed\.length > 0 \} \}\]\)/);
  // No sweep by listing the store's folders: a merge moves a picture's URL onto a live account (review, U15 round 1).
  const lib = fs.readFileSync(path.join(root, "lib/account-data.ts"), "utf8");
  assert.doesNotMatch(lib, /\.list\(|listFiles|sweepDeletedAccountAvatars/);
});

test("public-blob logs a failed delete by the error's name and code only: no URL, no account id", async () => {
  const { deletePublicBlobs } = await import("../lib/public-blob.ts");
  const store = memoryStorage(STORE);
  setPublicStorage({ ...store, delete: async (urls) => { throw Object.assign(new Error(`no to ${urls.join(", ")}`), { name: "BlobError", code: "store_down" }); } });
  const lines: string[] = [];
  const real = console.error;
  console.error = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  try {
    await deletePublicBlobs([`${STORE}/avatars/4242/a.jpg`]);
  } finally {
    console.error = real;
    setPublicStorage(null);
  }
  assert.deepEqual(lines, ["[blob] delete failed: BlobError (store_down)"]);
});

test("a profile picture: the real type is read from the bytes, and only a positive reject by the image check refuses it", async () => {
  const { checkAvatar, sniffImageType } = await import("../lib/app-account.ts");
  const { TEST_JPEG } = await import("../lib/photo-moderation.ts");
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
  const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x24, 0, 0, 0]), Buffer.from("WEBPVP8 "), Buffer.alloc(16)]);
  assert.equal(sniffImageType(TEST_JPEG), "image/jpeg");
  assert.equal(sniffImageType(png), "image/png");
  assert.equal(sniffImageType(webp), "image/webp");
  for (const not of [Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"), Buffer.from("<!doctype html><script>1</script>"), Buffer.from("GIF89a"), Buffer.from("RIFF0000WAVE"), Buffer.alloc(0)]) {
    assert.equal(sniffImageType(not), null);
  }

  type Verdict = Awaited<ReturnType<Parameters<typeof checkAvatar>[1] & {}>>;
  const says = (v: Verdict) => async () => v;
  let asked = 0;
  // Not an image, whatever the data URL or the browser called it: refused before the check is asked.
  assert.deepEqual(await checkAvatar(Buffer.from("<html>"), async () => (asked++, { status: "approved", safesearch: null, reason: "checked" })), { ok: false, status: 400, code: "bad_type" });
  assert.equal(asked, 0);
  assert.deepEqual(await checkAvatar(Buffer.concat([TEST_JPEG, Buffer.alloc(2 * 1024 * 1024)]), says({ status: "approved", safesearch: null, reason: "checked" })), { ok: false, status: 400, code: "too_large" });
  // The type stored and served is the real one (a PNG sent as image/jpeg is kept as a PNG).
  assert.deepEqual(await checkAvatar(png, says({ status: "approved", safesearch: {}, reason: "checked" })), { ok: true, type: "image/png", ext: "png" });
  assert.deepEqual(await checkAvatar(TEST_JPEG, says({ status: "rejected", safesearch: { adult: "VERY_LIKELY" }, reason: "checked" })), { ok: false, status: 400, code: "not_allowed" });
  // Unsure, failed, or not set up: taken as before. A missing GOOGLE_VISION_ENABLED must not stop every upload.
  const taken = { ok: true, type: "image/jpeg", ext: "jpg" };
  assert.deepEqual(await checkAvatar(TEST_JPEG, says({ status: "needs_review", safesearch: { racy: "POSSIBLE" }, reason: "checked" })), taken);
  assert.deepEqual(await checkAvatar(TEST_JPEG, says({ status: "needs_review", safesearch: null, reason: "error", detail: "quota" })), taken);
  assert.deepEqual(await checkAvatar(TEST_JPEG, says({ status: "needs_review", safesearch: null, reason: "not_configured" })), taken);
  const was = process.env.GOOGLE_VISION_ENABLED;
  delete process.env.GOOGLE_VISION_ENABLED;
  try {
    assert.deepEqual(await checkAvatar(TEST_JPEG), taken, "with the real check and no GOOGLE_VISION_ENABLED");
  } finally {
    if (was !== undefined) process.env.GOOGLE_VISION_ENABLED = was;
  }
  // Both ways in use it: the app's route (savePhoto) and the website's.
  const web = fs.readFileSync(new URL("../app/api/profile/avatar/route.ts", import.meta.url), "utf8");
  assert.match(web, /await checkAvatar\(bytes\)/);
  assert.ok(web.indexOf("checkAvatar(bytes)") < web.indexOf("publicStorage().put("), "checked before it is stored");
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
  let housekeeping: typeof import("../lib/housekeeping.ts");
  let club2 = 0;
  const CLUB2 = "hanoi-smash";
  const CLUBS = ["three-wolves", CLUB2];
  let store: MemoryStorage;
  const MIA = 3; // a seed member of Three Wolves only
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;
  const one = async (text: string, params: unknown[] = []) => (await rows(text, params))[0];
  const count = async (text: string, params: unknown[] = []) => Number((await one(`SELECT count(*)::int AS n FROM (${text}) t`, params)).n);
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
  /** A profile picture: its file in the store, the account pointing at it. */
  async function avatar(playerId: number) {
    const p = `avatars/${playerId}/avatar-${++n}.jpg`;
    store.objects.set(p, { body: Buffer.from("x"), contentType: "image/jpeg" });
    await admin.query(`UPDATE players SET avatar_url = $2 WHERE id = $1`, [playerId, `${STORE}/${p}`]);
    return p;
  }
  /** A child_safety report and, unless told not to, its sealed evidence, as the report path writes them (lib/moderation/reports.ts). */
  async function childSafety(targetType: "gallery_photo" | "avatar", targetId: number, authorId: number, clubId: number | null, { sealed = true, content = {} as Record<string, string | null> } = {}) {
    const r = await one(
      `INSERT INTO content_reports (reporter_id, target_type, target_id, club_id, reason, severity, queue, due_at)
       VALUES ($1, $2, $3, $4, 'child_safety', 'serious', 'platform', now() + interval '12 hours') RETURNING id`,
      [MIA, targetType, targetId, clubId],
    );
    const id = Number(r.id);
    if (sealed) await admin.query(`INSERT INTO moderation_evidence (report_id, sealed, author_player_id) VALUES ($1, $2, $3)`, [id, seal.sealEvidence(id, JSON.stringify({ targetType, targetId, content })), authorId]);
    return id;
  }

  /** One club's open games in zedEverywhere: Zed's upcoming and played ones, and Olive's that Zed joined. */
  type Games = { posted: number; played: number; joined: number };

  /**
   * Zed, a member of both clubs, with a row in every table U15 is about, in
   * both clubs where the table is a club's; Olive, another member of both
   * clubs, with the same rows (none of hers may change), and two rows filed
   * under Zed's address but linked to Olive's account; and records that stay
   * for a stated reason.
   */
  async function zedEverywhere({ evidence = true } = {}) {
    const zed = await person("Zoltan", "Twoclubs", [1, club2]);
    const olive = await person("Olive", "Other", [1, club2]);
    const avatarPath = await avatar(zed.id);
    await admin.query(`UPDATE players SET minigame_name = $2, stripe_customer_id = 'cus_zed' WHERE id = $1`, [zed.id, `MG-Zed-${n}`]);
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
    // Polls, lineups, join requests and open games, in both clubs: Zed's and Olive's rows in each.
    const games: Games[] = [];
    for (const club of [1, club2]) {
      const poll = await one(`INSERT INTO polls (tenant_id, title, created_by) VALUES ($1, 'Which time?', $2) RETURNING id`, [club, olive.id]);
      const option = await one(`INSERT INTO poll_options (tenant_id, poll_id, position, starts_at) VALUES ($1, $2, 1, now() + interval '2 days') RETURNING id`, [club, poll.id]);
      await admin.query(`INSERT INTO poll_votes (tenant_id, poll_id, option_id, player_id, answer) VALUES ($1, $2, $3, $4, 'yes'), ($1, $2, $3, $5, 'maybe')`, [club, poll.id, option.id, zed.id, olive.id]);
      const lineup = await one(`INSERT INTO poll_lineups (tenant_id, poll_id, option_id, courts, per_court, created_by) VALUES ($1, $2, $3, 1, 4, $4) RETURNING id`, [club, poll.id, option.id, olive.id]);
      await admin.query(
        `INSERT INTO poll_lineup_entries (tenant_id, lineup_id, player_id, status, court, source, joined_at) VALUES ($1, $2, $3, 'playing', 1, 'yes', now()), ($1, $2, $4, 'playing', 1, 'yes', now())`,
        [club, lineup.id, zed.id, olive.id],
      );
      await admin.query(
        `INSERT INTO club_join_requests (tenant_id, player_id, status, message, decided_by, decided_at) VALUES ($1, $2, 'declined', 'Zed asks', $3, now()), ($1, $2, 'pending', 'Zed again', NULL, NULL), ($1, $3, 'pending', 'Olive asks', NULL, NULL)`,
        [club, zed.id, olive.id],
      );
      const game = async (by: number, when: string, joiner: number | null) => {
        const g = await one(
          `INSERT INTO open_matches (tenant_id, created_by, starts_at, slots, filled, place, note) VALUES ($1, $2, now() + $3::interval, 4, $4, 'Hall 1', 'Bring shuttles') RETURNING id`,
          [club, by, when, joiner ? 2 : 1],
        );
        for (const p of joiner ? [by, joiner] : [by]) await admin.query(`INSERT INTO open_match_players (tenant_id, match_id, player_id) VALUES ($1, $2, $3)`, [club, g.id, p]);
        return Number(g.id);
      };
      games.push({ posted: await game(zed.id, "3 days", olive.id), played: await game(zed.id, "-3 days", null), joined: await game(olive.id, "4 days", zed.id) });
      // A result Olive entered in a game with Zed, which Zed disputed with a note: the note is Zed's words.
      const joinedGame = games[games.length - 1].joined;
      const res = await one(
        `INSERT INTO match_results (tenant_id, open_match_id, sport, discipline, rules, games, games_a, games_b, winner, played_on, status, confirmation_required, entered_by, disputed_by, disputed_at, dispute_note)
         VALUES ($1, $2, 'badminton', 'singles', '{}'::jsonb, '[[21,10],[21,10]]'::jsonb, 2, 0, 'a', current_date, 'disputed', false, $3, $4, now(), 'That was 21-17') RETURNING id`,
        [club, joinedGame, olive.id, zed.id],
      );
      await admin.query(`INSERT INTO match_result_players (tenant_id, result_id, player_id, side) VALUES ($1, $2, $3, 'a'), ($1, $2, $4, 'b')`, [club, res.id, olive.id, zed.id]);
    }
    // Filed under Zed's address in other letters, linked to no account: Zed's.
    await admin.query(`INSERT INTO casual_play_profiles (tenant_id, email, tier, user_id) VALUES ($1, $2, 2, NULL)`, [club2, ` ${zed.email.toUpperCase()}`]);
    // Filed under Zed's address but linked to Olive's account (an address she had, or an admin's link): hers, never touched.
    const borrowed = [
      await one(`INSERT INTO casual_play_profiles (tenant_id, email, tier, user_id) VALUES (1, $1, 1, $2) RETURNING *`, [` ${zed.email.toUpperCase()}`, olive.id]),
      await one(`INSERT INTO player_absences (tenant_id, session_date, email, user_id) VALUES ($1, current_date - 14, $2, $3) RETURNING *`, [club2, zed.email, olive.id]),
    ];
    // Blocks both ways, in both clubs; and one between two other people.
    for (const club of [1, club2]) {
      await admin.query(`INSERT INTO player_blocks (tenant_id, blocker_id, blocked_id) VALUES ($1, $2, $3), ($1, $3, $2)`, [club, zed.id, olive.id]);
    }
    await admin.query(`INSERT INTO player_blocks (tenant_id, blocker_id, blocked_id) VALUES (1, $1, $2)`, [MIA, olive.id]);
    // Gallery photos: two of Zed's in each club, one of Olive's in each; one of Zed's is child-safety evidence.
    const zedPhotos = [await gallery(zed.id, 1), await gallery(zed.id, 1, null), await gallery(zed.id, club2), await gallery(zed.id, club2)];
    const olivePhotos = [await gallery(olive.id, 1), await gallery(olive.id, club2)];
    const kept = zedPhotos[3];
    const keptReport = evidence ? await childSafety("gallery_photo", kept.id, zed.id, club2, { content: { caption: null, displayUrl: `${STORE}/${kept.paths[1]}` } }) : 0;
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
    return { zed, olive, avatarPath, zedPhotos, olivePhotos, kept, keptReport, borrowed, games };
  }
  type World = Awaited<ReturnType<typeof zedEverywhere>>;

  /** Every row of a table, in a stable order. */
  const all = (table: string) => rows(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`);
  const KEPT_TABLES = ["memberships", "bookings", "shop_orders", "sms_sends", "content_reports", "moderation_evidence", "moderation_actions", "player_suspensions"];
  /** Olive's rows (and Mia's block, and the two rows filed under Zed's address but Olive's), table by table: none may change. */
  async function othersRows(w: World) {
    const o = w.olive.id;
    const out: Record<string, unknown> = {};
    const q = async (key: string, text: string, params: unknown[]) => (out[key] = await rows(`SELECT to_jsonb(t) AS row FROM (${text}) t ORDER BY to_jsonb(t)::text`, params));
    await q("auth_codes", `SELECT * FROM auth_codes WHERE lower(trim(email)) = $1`, [w.olive.email]);
    for (const t of ["push_prefs", "notify_channels", "player_events", "wv_updates", "wv_labels", "api_tokens", "webhook_endpoints", "player_photos"]) await q(t, `SELECT * FROM ${t} WHERE player_id = $1`, [o]);
    for (const t of ["casual_play_profiles", "player_absences"]) await q(t, `SELECT * FROM ${t} WHERE lower(trim(email)) = $1 OR user_id = $2`, [w.olive.email, o]);
    await q("player_blocks", `SELECT * FROM player_blocks WHERE blocker_id <> $1 AND blocked_id <> $1`, [w.zed.id]);
    await q("webhook_deliveries", `SELECT d.* FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id = d.endpoint_id WHERE e.player_id = $1`, [o]);
    for (const t of ["poll_votes", "poll_lineup_entries", "club_join_requests", "open_match_players"]) await q(t, `SELECT * FROM ${t} WHERE player_id = $1`, [o]);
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
  /** Rows that still tie to Zed, table by table (zero = nothing). Future absences are counted on their own: they stay, for a reason. */
  async function zedRows(w: World) {
    const z = w.zed.id;
    const e = w.zed.email;
    const mine = `(user_id = $1 OR (user_id IS NULL AND lower(trim(email)) = $2))`;
    return {
      auth_codes: await count(`SELECT 1 FROM auth_codes WHERE lower(trim(email)) = $1`, [e]),
      push_prefs: await count(`SELECT 1 FROM push_prefs WHERE player_id = $1`, [z]),
      notify_channels: await count(`SELECT 1 FROM notify_channels WHERE player_id = $1`, [z]),
      player_events: await count(`SELECT 1 FROM player_events WHERE player_id = $1`, [z]),
      casual_play_profiles: await count(`SELECT 1 FROM casual_play_profiles WHERE ${mine}`, [z, e]),
      past_absences: await count(`SELECT 1 FROM player_absences WHERE ${mine} AND session_date < current_date`, [z, e]),
      future_absences: await count(`SELECT 1 FROM player_absences WHERE user_id = $1 AND session_date >= current_date`, [z]),
      wv_updates: await count(`SELECT 1 FROM wv_updates WHERE player_id = $1`, [z]),
      wv_labels: await count(`SELECT 1 FROM wv_labels WHERE player_id = $1`, [z]),
      player_blocks: await count(`SELECT 1 FROM player_blocks WHERE blocker_id = $1 OR blocked_id = $1`, [z]),
      api_tokens: await count(`SELECT 1 FROM api_tokens WHERE player_id = $1`, [z]),
      webhook_endpoints: await count(`SELECT 1 FROM webhook_endpoints WHERE player_id = $1`, [z]),
      webhook_deliveries: await count(`SELECT 1 FROM webhook_deliveries WHERE payload::text LIKE '%' || $1 || '%'`, [e]),
      player_photos: await count(`SELECT 1 FROM player_photos WHERE player_id = $1`, [z]),
      poll_votes: await count(`SELECT 1 FROM poll_votes WHERE player_id = $1`, [z]),
      poll_lineup_entries: await count(`SELECT 1 FROM poll_lineup_entries WHERE player_id = $1`, [z]),
      club_join_requests: await count(`SELECT 1 FROM club_join_requests WHERE player_id = $1`, [z]),
      // Games they joined (their own games' rows go with the game record).
      open_games_joined: await count(`SELECT 1 FROM open_match_players p JOIN open_matches m ON m.id = p.match_id WHERE p.player_id = $1 AND m.created_by <> $1`, [z]),
      // Their own games: no words of theirs left, and none still on.
      open_game_words: await count(`SELECT 1 FROM open_matches WHERE created_by = $1 AND (place IS NOT NULL OR note IS NOT NULL)`, [z]),
      open_games_still_on: await count(`SELECT 1 FROM open_matches WHERE created_by = $1 AND starts_at > now() AND cancelled_at IS NULL`, [z]),
      // Words they wrote on a game result (the note of a dispute).
      result_notes: await count(`SELECT 1 FROM match_results WHERE disputed_by = $1 AND dispute_note IS NOT NULL`, [z]),
    };
  }
  // After a deletion: the future absences stay (one in each club, linked to the deleted account until the day passes), the evidence photo stays.
  const DONE = { auth_codes: 0, push_prefs: 0, notify_channels: 0, player_events: 0, casual_play_profiles: 0, past_absences: 0, future_absences: 2, wv_updates: 0, wv_labels: 0, player_blocks: 0, api_tokens: 0, webhook_endpoints: 0, webhook_deliveries: 0, player_photos: 1, poll_votes: 0, poll_lineup_entries: 0, club_join_requests: 0, open_games_joined: 0, open_game_words: 0, open_games_still_on: 0, result_notes: 0 };
  /** The other side of the open games: Olive's game gets its slot back, a played game isn't marked cancelled. */
  async function checkGames(w: World) {
    for (const g of w.games) {
      assert.deepEqual(await one(`SELECT filled, place, cancelled_at IS NULL AS on FROM open_matches WHERE id = $1`, [g.joined]), { filled: 1, place: "Hall 1", on: true });
      assert.deepEqual(await one(`SELECT cancelled_at IS NULL AS on FROM open_matches WHERE id = $1`, [g.posted]), { on: false });
      assert.deepEqual(await one(`SELECT cancelled_at IS NULL AS on FROM open_matches WHERE id = $1`, [g.played]), { on: true });
    }
  }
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
  /** Replaces `sql.connect` so a statement can fail; answers the undo. */
  function failing(fail: (text: string, params: unknown[] | undefined) => boolean): () => void {
    const real = database.sql.connect;
    (database.sql as { connect: typeof real }).connect = async () => {
      const client = await real();
      return new Proxy(client, {
        get(target, prop, receiver) {
          if (prop === "query") {
            return (text: unknown, params?: unknown[]) => (typeof text === "string" && fail(text, params) ? Promise.reject(Object.assign(new Error("injected"), { code: "XX000" })) : target.query(text as string, params));
          }
          const value = Reflect.get(target, prop, receiver);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    };
    return () => {
      (database.sql as { connect: typeof real }).connect = real;
    };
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
    Object.assign(process.env, KEYS);
    database = await import("../lib/database.ts");
    account = await import("../lib/app-account.ts");
    website = await import("../app/api/profile/delete/route.ts");
    auth = await import("../lib/player-auth.ts");
    data = await import("../lib/account-data.ts");
    context = await import("../lib/tenant-context.ts");
    housekeeping = await import("../lib/housekeeping.ts");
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
      const sweep = (apply: boolean) => data.sweepDeletedAccounts(db, { asClub: context.runAsClub, apply });

      before(async () => {
        await database.closeDatabase();
        process.env.TENANT_SCOPE = mode;
        db = { query: (text, params) => database.sql.query(text, params), connect: () => database.sql.connect() };
      });
      beforeEach(async () => {
        store = memoryStorage(STORE);
        setPublicStorage(store);
        // Every test starts with no waiting files: another test's are swept first.
        await quietly(() => sweep(true));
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
        const wv0 = [await count(`SELECT 1 FROM wv_updates`), await count(`SELECT 1 FROM wv_labels`)];
        const unlinked0 = [await count(`SELECT 1 FROM wv_updates WHERE player_id IS NULL`), await count(`SELECT 1 FROM wv_labels WHERE player_id IS NULL AND video_name = ''`)];

        const lines = await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(w.zed)), { ok: true }));
        // The picture's file stays too: child-safety evidence names Zed as its author (the Gallery photo's).
        assert.deepEqual(lines, [
          `[account] account deletion: 1 Gallery photo(s) kept, files and row, as evidence for a child-safety report: player_photos ids ${w.kept.id}.`,
          "[account] account deletion: the profile picture's file is kept: a child-safety report or another account refers to it.",
        ]);

        assert.deepEqual(await zedRows(w), DONE);
        await checkGames(w);
        // The future absences: still under the address the kept membership is matched by, linked to the deleted account.
        assert.equal(await count(`SELECT 1 FROM player_absences WHERE user_id = $1 AND email = $2 AND session_date = current_date + 7`, [w.zed.id, w.zed.email]), 2);
        // The training numbers stay, unlinked from the person; the labelling set loses its video's name.
        assert.deepEqual([await count(`SELECT 1 FROM wv_updates`), await count(`SELECT 1 FROM wv_labels`)], wv0);
        assert.deepEqual([await count(`SELECT 1 FROM wv_updates WHERE player_id IS NULL`), await count(`SELECT 1 FROM wv_labels WHERE player_id IS NULL AND video_name = ''`)], [unlinked0[0] + 2, unlinked0[1] + 2]);
        // The account row: the mini-game name goes, the Stripe customer id stays (refunds).
        assert.deepEqual(await one(`SELECT minigame_name, stripe_customer_id, avatar_url, deleted_at IS NOT NULL AS deleted FROM players WHERE id = $1`, [w.zed.id]), {
          minigame_name: null, stripe_customer_id: "cus_zed", avatar_url: null, deleted: true,
        });
        // The evidence photo: row kept (out of every read, their caption replaced by the report it is kept for), files kept.
        assert.deepEqual(await one(`SELECT id, tenant_id, purpose, deleted_at IS NOT NULL AS deleted, caption FROM player_photos WHERE player_id = $1`, [w.zed.id]), {
          id: w.kept.id, tenant_id: club2, purpose: "gallery", deleted: true, caption: `retained-evidence:report:${w.keptReport}`,
        });
        // Their Gallery files are gone, except the evidence's three; the picture's file stays (above).
        assert.deepEqual([...store.objects.keys()].filter((p) => p.includes(`/${w.zed.id}/`)).sort(), [...w.kept.paths, w.avatarPath].sort());
        assert.deepEqual(await keptRecords(), kept0);
        // Olive's rows, the two filed under Zed's address but linked to her included, are as they were.
        assert.deepEqual(await othersRows(w), others0);
        assert.equal(await count(`SELECT 1 FROM casual_play_profiles WHERE user_id = $1 AND tenant_id = 1`, [w.olive.id]), 2);
        assert.equal(await count(`SELECT 1 FROM player_absences WHERE user_id = $1 AND session_date = current_date - 14`, [w.olive.id]), 1);
        assert.equal(await auth.sessionForToken(w.zed.token), null);
      });

      test("\"Download my data\" holds their poll answers, lineup places, join requests and open games, and nothing anyone else wrote", async () => {
        const w = await zedEverywhere();
        const { collectPlayerData } = await import("../lib/player-export.ts");
        const { getPlayerById } = await import("../lib/player-db.ts");
        const data = (await collectPlayerData((await getPlayerById(w.zed.id))!)) as {
          pollAnswers: { answer: string }[];
          lineupPlaces: { status: string }[];
          clubRequests: { message: string }[];
          openGames: { posted: { note: string }[]; joined: Record<string, unknown>[] };
        };
        // Under enforce the connection reaches this club's rows only, as for the rest of the download.
        const clubs = mode === "enforce" ? 1 : 2;
        assert.deepEqual(data.pollAnswers.map((r) => r.answer), Array(clubs).fill("yes"));
        assert.deepEqual(data.lineupPlaces.map((r) => r.status), Array(clubs).fill("playing"));
        assert.equal(data.clubRequests.length, clubs * 2);
        assert.equal(data.openGames.posted.length, clubs * 2);
        assert.equal(data.openGames.joined.length, clubs);
        assert.doesNotMatch(JSON.stringify([data.pollAnswers, data.lineupPlaces, data.clubRequests, data.openGames.joined]), /Olive|Bring shuttles/);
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
        assert.deepEqual(await zedRows(w), DONE);
        assert.equal((await one(`SELECT minigame_name FROM players WHERE id = $1`, [w.zed.id])).minigame_name, null);
        assert.deepEqual([...store.objects.keys()].filter((p) => p.includes(`/${w.zed.id}/`)).sort(), [...w.kept.paths, w.avatarPath].sort());
        assert.deepEqual(await keptRecords(), kept0);
        assert.deepEqual(await othersRows(w), others0);
      });

      test("future absences go once their day has passed: the housekeeping rule, for deleted accounts only", async () => {
        const w = await zedEverywhere();
        await quietly(() => account.deleteAccount(asPlayer(w.zed)));
        const others0 = await othersRows(w);
        const later = new Date(Date.now() + 30 * 86_400_000);
        const dry = await context.runAsClub(CLUB2, () => housekeeping.runHousekeeping(db, { scope: "club", clubSlug: CLUB2, now: later }));
        // Every deleted account's future absence in that club (earlier tests' too), and nothing deleted: a dry run only counts.
        const due = await count(`SELECT 1 FROM player_absences WHERE tenant_id = $1 AND user_id IN (SELECT id FROM players WHERE deleted_at IS NOT NULL)`, [club2]);
        assert.ok(due >= 1);
        assert.deepEqual(dry.filter((r) => r.id === "deleted_account_absences").map((r) => [r.matched, r.deleted]), [[due, 0]], "a dry run only counts");
        assert.equal((await zedRows(w)).future_absences, 2);
        for (const slug of CLUBS) await context.runAsClub(slug, () => housekeeping.runHousekeeping(db, { scope: "club", clubSlug: slug, apply: true, now: later }));
        assert.equal((await zedRows(w)).future_absences, 0);
        // Olive's absences (a live account), the one past and the one future in each club, are untouched.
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
          again = await data.forgetAccountData(db, w.zed, { ...options(), final: true });
        });
        assert.deepEqual(lines, []);
        assert.equal(again!.clubs, await count(`SELECT 1 FROM tenants`));
        assert.deepEqual(again!.removed, {});
        assert.deepEqual(again!.galleryPhotos, 0);
        assert.deepEqual(again!.filesPending, []);
        assert.deepEqual(again!.keptForEvidence, [w.kept.id]);
        assert.deepEqual(await snapshot(), before);
        // And for an account that never had anything.
        const nobody = await person("Nobody", "Here", []);
        const fresh = await data.forgetAccountData(db, nobody, { ...options(), final: true });
        assert.deepEqual([fresh.removed, fresh.galleryPhotos, fresh.filesPending, fresh.keptForEvidence], [{}, 0, [], []]);
        await assert.rejects(() => data.forgetAccountData(db, { id: 0, email: "x@y.test" }, options()), /account id/);
        await assert.rejects(() => data.forgetAccountData(db, { id: nobody.id, email: "" }, options()), /email/);
      });

      test("notification choices go only in the final pass, after the account row is scrubbed: a failed deletion can't switch emails back on", async () => {
        const w = await zedEverywhere();
        await quietly(() => data.forgetAccountData(db, w.zed, options()));
        assert.deepEqual(await rows(`SELECT email, inapp FROM notify_channels WHERE player_id = $1`, [w.zed.id]), [{ email: false, inapp: true }]);
        assert.equal(await count(`SELECT 1 FROM push_prefs WHERE player_id = $1`, [w.zed.id]), 2);
        await quietly(() => data.forgetAccountData(db, w.zed, { ...options(), final: true }));
        assert.equal(await count(`SELECT 1 FROM notify_channels WHERE player_id = $1`, [w.zed.id]), 0);
        assert.equal(await count(`SELECT 1 FROM push_prefs WHERE player_id = $1`, [w.zed.id]), 0);
      });

      test("a photo store that can't delete doesn't stop the deletion: the rows wait, out of every read, and the housekeeping sweep finishes them; the profile picture only when the owner has switched removals on", async () => {
        const w = await zedEverywhere({ evidence: false });
        // An account deleted before U15: its Gallery rows were only hidden. The sweep must not touch them (that would be a data change the owner hasn't approved).
        const legacy = await person("Legacy", "Before", [1]);
        const legacyPhoto = await gallery(legacy.id, 1);
        const legacyAvatar = await avatar(legacy.id);
        await admin.query(`UPDATE players SET deleted_at = now(), email = 'deleted-' || id || '@deleted.invalid' WHERE id = $1`, [legacy.id]);
        const others0 = await othersRows(w);
        setPublicStorage({ ...store, delete: async (urls) => { throw Object.assign(new Error(`the store said no to ${urls.join(", ")}`), { name: "BlobError", code: "store_down" }); } });
        const lines = await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(w.zed)), { ok: true }));
        // No URL, no id of the person, no email: what failed and how many. One line for each club, on each of the two passes.
        assert.deepEqual(lines, [
          "[account] account deletion: the files of 2 Gallery photo(s) couldn't be removed (BlobError (store_down)); the housekeeping job tries again.",
          "[account] account deletion: the files of 2 Gallery photo(s) couldn't be removed (BlobError (store_down)); the housekeeping job tries again.",
          "[account] account deletion: the profile picture's file couldn't be removed (BlobError (store_down)); the housekeeping job tries again.",
          "[account] account deletion: the files of 2 Gallery photo(s) couldn't be removed (BlobError (store_down)); the housekeeping job tries again.",
          "[account] account deletion: the files of 2 Gallery photo(s) couldn't be removed (BlobError (store_down)); the housekeeping job tries again.",
        ]);
        // Everything but the files is done. The waiting rows: four Gallery photos, and the profile picture's URL recorded for the retry.
        assert.deepEqual({ ...(await zedRows(w)), player_photos: 0 }, { ...DONE, player_photos: 0 });
        const waiting = await rows(`SELECT id, deleted_at IS NOT NULL AS deleted, caption, display_url FROM player_photos WHERE player_id = $1 ORDER BY id`, [w.zed.id]);
        assert.deepEqual(waiting.map((r) => [r.deleted, r.caption]), [...w.zedPhotos.map(() => [true, data.FILES_PENDING]), [true, data.AVATAR_PENDING]]);
        assert.equal(waiting[4].display_url, `${STORE}/${w.avatarPath}`);

        // The store is back. Count only (HOUSEKEEPING_APPLY off): the Gallery files go (the person's own deletion, finished), the picture is only counted.
        setPublicStorage(store);
        assert.deepEqual(await sweep(false), { photos: 4, avatars: { deleted: 0, waiting: 1, protected: 0 }, failed: [] });
        assert.ok(store.objects.has(w.avatarPath), "counted, not removed");
        assert.deepEqual(await sweep(true), { photos: 0, avatars: { deleted: 1, waiting: 0, protected: 0 }, failed: [] });
        assert.deepEqual(await rows(`SELECT id FROM player_photos WHERE player_id = $1`, [w.zed.id]), []);
        assert.deepEqual([...store.objects.keys()].filter((p) => p.includes(`/${w.zed.id}/`)), []);
        // Untouched: the account deleted before U15 (rows and both files), other people.
        assert.deepEqual((await rows(`SELECT id, deleted_at FROM player_photos WHERE player_id = $1`, [legacy.id])).map((r) => [r.id, r.deleted_at]), [[legacyPhoto.id, null]]);
        assert.ok([...legacyPhoto.paths, legacyAvatar].every((p) => store.objects.has(p)));
        assert.deepEqual(await othersRows(w), others0);
        // Nothing left: the next sweep does nothing.
        assert.deepEqual(await sweep(true), { photos: 0, avatars: { deleted: 0, waiting: 0, protected: 0 }, failed: [] });
      });

      for (const sealed of [true, false]) {
        test(`a profile picture a child-safety report is about (${sealed ? "with" : "without"} sealed evidence): the account loses it, the file stays`, async () => {
          const w = await zedEverywhere({ evidence: false });
          await childSafety("avatar", w.zed.id, w.zed.id, null, { sealed, content: { avatarUrl: `${STORE}/${w.avatarPath}` } });
          const lines = await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(w.zed)), { ok: true }));
          assert.ok(lines.includes("[account] account deletion: the profile picture's file is kept: a child-safety report or another account refers to it."), lines.join("\n"));
          assert.equal((await one(`SELECT avatar_url FROM players WHERE id = $1`, [w.zed.id])).avatar_url, null);
          assert.ok(store.objects.has(w.avatarPath), "the file is still in the store");
          assert.deepEqual(await sweep(true), { photos: 0, avatars: { deleted: 0, waiting: 0, protected: 0 }, failed: [] });
          assert.ok(store.objects.has(w.avatarPath));
        });
      }

      test("sealed avatar evidence that can't be opened: the picture's file is kept AND recorded, so the retry asks again every run; the line says why, by the error's name only", async () => {
        const w = await zedEverywhere({ evidence: false });
        // Evidence about someone else's picture, sealed under a key this deployment doesn't hold (rotated away).
        const other = moderationSeal({ MODERATION_KEKS: `m9:${randomBytes(32).toString("base64")}` });
        const report = Number((await one(`INSERT INTO content_reports (reporter_id, target_type, target_id, reason, severity, queue, due_at) VALUES ($1, 'avatar', $2, 'child_safety', 'serious', 'platform', now()) RETURNING id`, [w.olive.id, MIA])).id);
        await admin.query(`INSERT INTO moderation_evidence (report_id, sealed, author_player_id) VALUES ($1, $2, $3)`, [report, other.sealEvidence(report, JSON.stringify({ targetType: "avatar", targetId: MIA, content: { avatarUrl: "https://elsewhere.example/a.jpg" } })), MIA]);
        try {
          const lines = await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(w.zed)), { ok: true }));
          const said = lines.filter((l) => l.includes("profile picture"));
          assert.equal(said.length, 1, lines.join("\n"));
          assert.match(said[0], /^\[account\] account deletion: the profile picture's file is kept for retry: evidence could not be opened \([A-Za-z]+( \([^()]*\))?\)\.$/);
          assert.ok(!said[0].includes(String(w.zed.id)) && !said[0].includes("store.example"));
          assert.ok(store.objects.has(w.avatarPath));
          assert.deepEqual((await rows(`SELECT display_url FROM player_photos WHERE caption = $1 AND player_id = $2`, [data.AVATAR_PENDING, w.zed.id])).map((r) => r.display_url), [`${STORE}/${w.avatarPath}`]);
          // While it can't be opened, every run asks again and keeps the file.
          assert.deepEqual(await sweep(true), { photos: 0, avatars: { deleted: 0, waiting: 0, protected: 1 }, failed: [] });
          assert.ok(store.objects.has(w.avatarPath));
        } finally {
          await admin.query(`DELETE FROM moderation_evidence WHERE report_id = $1`, [report]);
          await admin.query(`DELETE FROM content_reports WHERE id = $1`, [report]);
        }
        // Once nothing unopenable is left (the key is back, or the evidence is dealt with), the retry finishes.
        assert.deepEqual(await sweep(true), { photos: 0, avatars: { deleted: 1, waiting: 0, protected: 0 }, failed: [] });
        assert.equal(store.objects.has(w.avatarPath), false);
      });

      test("the final pass failing is logged as needing action, by the account id only; running it again finishes", async () => {
        const w = await zedEverywhere({ evidence: false });
        const undo = failing((text) => /DELETE FROM notify_channels/.test(text));
        let lines: string[] = [];
        try {
          lines = await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(w.zed)), { ok: true }));
        } finally {
          undo();
        }
        assert.deepEqual(lines.filter((l) => l.includes("final pass")), [
          `[account] account deletion: the final pass failed (Error (XX000)); needs action: run it again for account id ${w.zed.id} (until then its notification choices stay and its future absences aren't linked to it).`,
        ]);
        assert.equal(await count(`SELECT 1 FROM notify_channels WHERE player_id = $1`, [w.zed.id]), 1);
        await data.finishAccountData(db, w.zed, options());
        assert.deepEqual(await zedRows(w), { ...DONE, player_photos: 0 });
      });

      test("a merge: the kept account's picture (the duplicate's file) and evidence about it survive the duplicate's retirement, the sweep, and a recorded retry", async () => {
        const kept = await person("Kim", "Kept", [1]);
        const dupe = await person("Kim", "Duplicate", [1]);
        const dupeAvatar = await avatar(dupe.id);
        const url = `${STORE}/${dupeAvatar}`;
        await admin.query("BEGIN");
        await runMerge(((text, params) => admin.query(text, params as unknown[])) as Q, kept.email, dupe.email);
        await admin.query("COMMIT");
        // The duplicate is retired (deleted_at), the kept account has its picture.
        assert.deepEqual(await one(`SELECT (SELECT deleted_at IS NOT NULL FROM players WHERE id = $1) AS retired, (SELECT avatar_url FROM players WHERE id = $2) AS kept_avatar`, [dupe.id, kept.id]), { retired: true, kept_avatar: url });
        assert.deepEqual(await sweep(true), { photos: 0, avatars: { deleted: 0, waiting: 0, protected: 0 }, failed: [] });
        assert.ok(store.objects.has(dupeAvatar), "nothing was recorded for it: the sweep doesn't look");
        // A retry recorded for that URL (as a failed deletion would): the live account points at it, so it stays.
        await admin.query(
          `INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, caption, consent_at, deleted_at, bytes)
           VALUES (1, $1, 'gallery', 'hidden', $2, $2, $2, $3, now(), now(), 0)`,
          [dupe.id, url, data.AVATAR_PENDING],
        );
        assert.deepEqual(await sweep(true), { photos: 0, avatars: { deleted: 0, waiting: 0, protected: 1 }, failed: [] });
        assert.ok(store.objects.has(dupeAvatar));
        // Evidence about the kept account's picture; then the kept account is deleted while the store fails: the file stays, by the report.
        await childSafety("avatar", kept.id, kept.id, null, { content: { avatarUrl: url } });
        setPublicStorage({ ...store, delete: async () => { throw Object.assign(new Error("no"), { name: "BlobError" }); } });
        await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(kept)), { ok: true }));
        setPublicStorage(store);
        assert.deepEqual(await sweep(true), { photos: 0, avatars: { deleted: 0, waiting: 0, protected: 1 }, failed: [] });
        assert.ok(store.objects.has(dupeAvatar), "the evidence's picture is still in the store");
        await admin.query(`DELETE FROM player_photos WHERE caption = $1 AND player_id = $2`, [data.AVATAR_PENDING, dupe.id]);
      });

      // ---- An auto-renewing membership is set to stop before the account goes ----

      /** A fake payment provider with one running subscription per club given; a recurring membership of `who` on each. */
      async function autoRenewing(who: Person, clubs: number[]) {
        const { fakeProvider } = await import("../lib/payments/fake-provider.ts");
        const { setPaymentsProvider } = await import("../lib/payments/index.ts");
        // Its own id: subscription ids are unique in memberships, across tests.
        const provider = fakeProvider({ id: `fake${++n}` });
        const subs: string[] = [];
        for (const club of clubs) {
          const { subscriptionId } = await provider.subscriptions!.startLater({ customerId: "cus_deletion", price: { priceId: "price_monthly" }, paymentMethodId: "pm_1", firstChargeAt: Date.now() + 86_400_000, metadata: {} });
          subs.push(subscriptionId);
          await admin.query(
            `INSERT INTO memberships (tenant_id, email, plan, first_name, last_name, period_start, period_end, status, day, recurring, stripe_subscription_id)
             VALUES ($1, $2, 'monthly', $3, $4, current_date - 10, current_date + 18, 'active', 'wednesday', TRUE, $5)`,
            [club, who.email, who.firstName, who.lastName, subscriptionId],
          );
        }
        setPaymentsProvider(provider);
        const state = async () => ({
          provider: await Promise.all(subs.map(async (id) => (await provider.subscriptions!.get(id)).cancelAtPeriodEnd)),
          rows: (await rows(`SELECT cancel_at_period_end FROM memberships WHERE stripe_subscription_id = ANY($1::text[]) ORDER BY id`, [subs])).map((r) => r.cancel_at_period_end),
        });
        return { provider, subs, state, done: () => setPaymentsProvider(null) };
      }
      const stillThere = async (who: Person) => one(`SELECT deleted_at IS NULL AS live, email, (SELECT count(*)::int FROM player_sessions WHERE player_id = $1) AS sessions FROM players WHERE id = $1`, [who.id]);

      test("an auto-renewing membership is set to end with its paid period before the account goes, in every club; the payment record stays", async () => {
        const zed = await person("Zara", "Renews", [1, club2]);
        const renewing = await autoRenewing(zed, [1, club2]);
        try {
          await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(zed)), { ok: true }));
          assert.deepEqual(await renewing.state(), { provider: [true, true], rows: [true, true] }, "no more charges, and the rows say so");
          assert.equal((await stillThere(zed)).live, false);
          assert.equal(await count(`SELECT 1 FROM memberships WHERE stripe_subscription_id = ANY($1::text[]) AND email = $2`, [renewing.subs, zed.email]), 2, "the memberships are payment records: kept, with their email");
        } finally {
          renewing.done();
        }
      });

      test("the payment provider can't stop the renewal: nothing is deleted (500 delete_failed, still signed in); trying again finishes", async () => {
        for (const path of ["app", "website"] as const) {
          const zed = await person("Zeno", "Charged", [1]);
          const renewing = await autoRenewing(zed, [1]);
          const working = renewing.provider.subscriptions!.setCancelAtPeriodEnd;
          renewing.provider.subscriptions!.setCancelAtPeriodEnd = async () => {
            throw Object.assign(new Error(`no such subscription for ${zed.email}`), { name: "StripeConnectionError" });
          };
          const del = async () => {
            if (path === "app") return account.deleteAccount(asPlayer(zed));
            const res = await website.POST(new Request("https://club.test/api/profile/delete", { method: "POST", headers: { cookie: `${auth.PLAYER_COOKIE}=${zed.token}`, "content-type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) }));
            return res.status === 200 ? { ok: true } : { ok: false, status: res.status, code: ((await res.json()) as { error: string }).error };
          };
          try {
            const lines = await quietly(async () => assert.deepEqual(await del(), { ok: false, status: 500, code: "delete_failed" }));
            // The error's name only: its message can name the person.
            assert.deepEqual(lines, [`[${path === "app" ? "app-api" : "profile"}] account not deleted: its auto-renewing membership couldn't be set to stop: StripeConnectionError`]);
            assert.deepEqual(await stillThere(zed), { live: true, email: zed.email, sessions: 1 }, "the account is as it was, still signed in");
            assert.deepEqual(await renewing.state(), { provider: [false], rows: [false] });
            // The provider is back: the same request finishes.
            renewing.provider.subscriptions!.setCancelAtPeriodEnd = working;
            await quietly(async () => assert.deepEqual(await del(), { ok: true }));
            assert.deepEqual(await renewing.state(), { provider: [true], rows: [true] });
            assert.equal((await stillThere(zed)).live, false);
          } finally {
            renewing.done();
          }
        }
      });

      test("a membership already ending, a one-time one, and a subscription that has ended or is gone: nothing to stop, the deletion goes through", async () => {
        const zed = await person("Zoe", "Ending", [1]);
        const renewing = await autoRenewing(zed, [1]);
        try {
          // Already set to stop (and the row says so): not asked again.
          await renewing.provider.subscriptions!.setCancelAtPeriodEnd(renewing.subs[0], true);
          await admin.query(`UPDATE memberships SET cancel_at_period_end = TRUE WHERE stripe_subscription_id = $1`, [renewing.subs[0]]);
          // A subscription the provider no longer has, and a one-time membership.
          await admin.query(
            `INSERT INTO memberships (tenant_id, email, plan, first_name, last_name, period_start, period_end, status, day, recurring, stripe_subscription_id)
             VALUES (1, $1, 'monthly', 'Zoe', 'Ending', current_date - 10, current_date + 18, 'active', 'friday', TRUE, $2),
                    (1, $1, 'monthly', 'Zoe', 'Ending', current_date - 40, current_date - 12, 'active', 'friday', FALSE, NULL)`,
            [zed.email, `sub_long_gone_${++n}`],
          );
          let asked = 0;
          const real = renewing.provider.subscriptions!.setCancelAtPeriodEnd;
          renewing.provider.subscriptions!.setCancelAtPeriodEnd = async (id, cancel) => {
            asked++;
            return real(id, cancel);
          };
          await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(zed)), { ok: true }));
          assert.equal(asked, 0);
          assert.equal((await stillThere(zed)).live, false);
        } finally {
          renewing.done();
        }
      });

      test("a failing club doesn't stop the others: every club is gone through, then 500 delete_failed, still signed in; trying again finishes", async () => {
        const w = await zedEverywhere();
        // Club 1's transaction fails half way; the other club's goes through.
        const undo = failing((text, params) => /DELETE FROM player_absences/.test(text) && Number(params?.[1]) === 1);
        try {
          const lines = await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(w.zed)), { ok: false, status: 500, code: "delete_failed" }));
          // The other club went through (its evidence photo was kept), then the one failure answers.
          assert.deepEqual(lines, [
            `[account] account deletion: 1 Gallery photo(s) kept, files and row, as evidence for a child-safety report: player_photos ids ${w.kept.id}.`,
            "[app-api] account not deleted: its data couldn't be removed: Error (XX000)",
          ]);
          assert.equal((await auth.sessionForToken(w.zed.token))?.player.id, w.zed.id, "still signed in");
          assert.equal((await one(`SELECT deleted_at FROM players WHERE id = $1`, [w.zed.id])).deleted_at, null);
          // Club 1 rolled back as a whole: its casual-play row, deleted just before, is back.
          assert.equal(await count(`SELECT 1 FROM casual_play_profiles WHERE tenant_id = 1 AND user_id = $1`, [w.zed.id]), 1);
          // The other club was done.
          assert.equal(await count(`SELECT 1 FROM casual_play_profiles WHERE tenant_id = $2 AND (user_id = $1 OR lower(trim(email)) = $3)`, [w.zed.id, club2, w.zed.email]), 0);
          assert.equal(await count(`SELECT 1 FROM api_tokens WHERE tenant_id = $2 AND player_id = $1`, [w.zed.id, club2]), 0);
          // The notification choices are as they were: nothing switched emails back on.
          assert.deepEqual(await rows(`SELECT email, inapp FROM notify_channels WHERE player_id = $1`, [w.zed.id]), [{ email: false, inapp: true }]);
          assert.equal(await count(`SELECT 1 FROM push_prefs WHERE player_id = $1`, [w.zed.id]), 2);
        } finally {
          undo();
        }
        await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(w.zed)), { ok: true }));
        assert.deepEqual(await zedRows(w), DONE);
      });
    });
  }
});
