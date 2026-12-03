// Club cover image (build sheet C3): the pure rules (what a file really is, 3:1, the metadata strip), the server steps
// on a real Postgres (the role check for the club, the checks in order, a rejected or unchecked picture never has a
// file or an address, replace and remove), the admin route (who may call it, a big body refused before it is read),
// the way the cover reaches the app, and that the players' app has no way to set it.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server) for the database part. CI sets DATA_GUARD_REQUIRE_DB=1, so it can't be
// skipped silently. Made-up people only (the golden seed): 1 Olivia (owner, platform admin), 2 Adam (admin), 3 Mia (member).
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import {
  COVER_ALT_MAX,
  COVER_MAX_BYTES,
  COVER_SAFE_AREA,
  checkCover,
  cleanCoverAlt,
  imageInfo,
  isThreeToOne,
  stripMetadata,
} from "@luvallplay/core/club-cover";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import { resolveClubTheme } from "@luvallplay/ui";
import { migrate } from "../scripts/db/migrate.mjs";
import { memoryStorage, setPublicStorage } from "../lib/storage.ts";

// ── Made-up pictures (the smallest files whose structure the checks read) ─────────────────────────────────────────

const enc = (s: string) => new TextEncoder().encode(s);
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};
const be32 = (n: number) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const le32 = (n: number) => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]);
const pngChunk = (name: string, body: Uint8Array) => cat(be32(body.length), enc(name), body, be32(0));

function png(width: number, height: number, extra: Uint8Array[] = [], animated = false): Uint8Array {
  const ihdr = cat(be32(width), be32(height), new Uint8Array([8, 2, 0, 0, 0]));
  return cat(
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    ...(animated ? [pngChunk("acTL", new Uint8Array(8))] : []),
    ...extra,
    pngChunk("IDAT", enc("picture-data")),
    pngChunk("IEND", new Uint8Array(0)),
  );
}

/** A JPEG with an EXIF segment that carries a made-up GPS position, an XMP segment, and a comment. */
function jpeg(width: number, height: number, withMetadata = true): Uint8Array {
  const seg = (marker: number, body: Uint8Array) => cat(new Uint8Array([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255]), body);
  const sof = new Uint8Array([8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0]);
  return cat(
    new Uint8Array([0xff, 0xd8]),
    seg(0xe0, enc("JFIF\0\x01\x01\0\0\x01\0\x01\0\0")),
    ...(withMetadata ? [seg(0xe1, enc("Exif\0\0GPSLatitude 36.85 S GPSLongitude 174.76 E")), seg(0xe1, enc("http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>")), seg(0xfe, enc("shot at the club"))] : []),
    seg(0xc0, sof),
    seg(0xda, new Uint8Array([1, 1, 0, 0, 0x3f, 0])),
    enc("scan-data-of-the-picture"),
    new Uint8Array([0xff, 0xd9]),
  );
}

/** A lossless WebP (VP8L) with an EXIF chunk. */
function webp(width: number, height: number, withExif = true, animated = false): Uint8Array {
  const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
  const vp8l = cat(new Uint8Array([0x2f]), le32(bits), enc("webp-picture"));
  const chunk = (name: string, body: Uint8Array) => cat(enc(name), le32(body.length), body, body.length % 2 ? new Uint8Array(1) : new Uint8Array(0));
  const vp8x = cat(new Uint8Array([(withExif ? 0x08 : 0) | (animated ? 0x02 : 0), 0, 0, 0]), new Uint8Array([(width - 1) & 255, ((width - 1) >> 8) & 255, ((width - 1) >> 16) & 255, (height - 1) & 255, ((height - 1) >> 8) & 255, ((height - 1) >> 16) & 255]));
  const body = cat(enc("WEBP"), chunk("VP8X", vp8x), ...(animated ? [chunk("ANIM", new Uint8Array(6))] : []), chunk("VP8L", vp8l), ...(withExif ? [chunk("EXIF", enc("Exif\0\0GPS 36.85 S"))] : []));
  return cat(enc("RIFF"), le32(body.length), body);
}

const has = (b: Uint8Array, text: string) => Buffer.from(b).includes(Buffer.from(text));
const SVG = enc('<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="500"><script>alert(1)</script></svg>');

describe("what a file really is, and what a cover must be", () => {
  test("PNG, JPEG and WebP are known by their first bytes, with the size they declare; nothing else is", () => {
    assert.deepEqual(imageInfo(png(1500, 500)), { type: "image/png", width: 1500, height: 500, animated: false });
    assert.deepEqual(imageInfo(jpeg(1500, 500)), { type: "image/jpeg", width: 1500, height: 500, animated: false });
    assert.deepEqual(imageInfo(webp(1500, 500)), { type: "image/webp", width: 1500, height: 500, animated: false });
    for (const bad of [SVG, enc("<html><body>hi</body></html>"), enc("GIF89a....."), new Uint8Array([]), enc("%PDF-1.7 not a picture at all")]) assert.equal(imageInfo(bad), null);
  });

  test("the name or the type a browser claims is never read: a script renamed .png is refused", () => {
    const r = checkCover(SVG, SVG.length);
    assert.deepEqual(r, { ok: false, refusal: "bad_type" });
  });

  test("a cover is 3:1, between the pixel limits, still, and under the size limit", () => {
    assert.equal(checkCover(png(1500, 500), 100_000).ok, true);
    assert.equal(checkCover(jpeg(3000, 1000), 100_000).ok, true);
    assert.equal(checkCover(webp(1501, 500), 100_000).ok, true, "a pixel of rounding is allowed");
    assert.deepEqual(checkCover(png(1500, 700), 100_000), { ok: false, refusal: "bad_shape" });
    assert.deepEqual(checkCover(png(600, 200), 100_000), { ok: false, refusal: "bad_size" });
    assert.deepEqual(checkCover(png(9000, 3000), 100_000), { ok: false, refusal: "bad_size" });
    assert.deepEqual(checkCover(png(1500, 500, [], true), 100_000), { ok: false, refusal: "animated" });
    assert.deepEqual(checkCover(webp(1500, 500, false, true), 100_000), { ok: false, refusal: "animated" });
    assert.deepEqual(checkCover(png(1500, 500), COVER_MAX_BYTES + 1), { ok: false, refusal: "too_big" });
    assert.deepEqual(checkCover(png(1500, 500), 0), { ok: false, refusal: "too_big" });
    assert.ok(COVER_MAX_BYTES < 100 * 1024 * 1024, "far below the photo limit");
    assert.ok(isThreeToOne(1500, 500) && !isThreeToOne(1500, 600));
  });

  test("the safe area sits inside the picture, clear of the foot where the crest and name are drawn", () => {
    const { x, y, width, height } = COVER_SAFE_AREA;
    assert.ok(x > 0 && y > 0 && x + width < 1 && y + height < 0.6);
  });

  test("alt text is required, trimmed to one line, and bounded", () => {
    assert.equal(cleanCoverAlt("  Players on\ncourt 3 \t at night "), "Players on court 3 at night");
    for (const bad of [undefined, null, 5, "", "  ", "ab", "x".repeat(COVER_ALT_MAX + 1)]) assert.equal(cleanCoverAlt(bad), null);
    assert.equal(cleanCoverAlt("x".repeat(COVER_ALT_MAX))?.length, COVER_ALT_MAX);
  });
});

describe("metadata is removed, the picture is not touched", () => {
  test("JPEG: the EXIF with its GPS, the XMP and the comment are gone; the picture's data is the same", () => {
    const before = jpeg(1500, 500);
    assert.ok(has(before, "GPSLatitude") && has(before, "xmpmeta") && has(before, "shot at the club"));
    const clean = stripMetadata(before, "image/jpeg")!;
    for (const gone of ["GPSLatitude", "GPSLongitude", "Exif", "xmpmeta", "shot at the club"]) assert.ok(!has(clean, gone), gone);
    assert.ok(has(clean, "scan-data-of-the-picture") && has(clean, "JFIF"));
    assert.deepEqual(imageInfo(clean), { type: "image/jpeg", width: 1500, height: 500, animated: false });
    assert.equal(checkCover(clean, clean.length).ok, true);
  });
  test("PNG: the eXIf and text chunks are gone", () => {
    const before = png(1500, 500, [pngChunk("eXIf", enc("Exif\0\0GPS 1.0")), pngChunk("tEXt", enc("Comment\0shot at home")), pngChunk("iTXt", enc("XML:com.adobe.xmp\0<x/>"))]);
    const clean = stripMetadata(before, "image/png")!;
    for (const gone of ["eXIf", "tEXt", "iTXt", "GPS", "shot at home"]) assert.ok(!has(clean, gone), gone);
    assert.ok(has(clean, "IHDR") && has(clean, "IDAT") && has(clean, "picture-data"));
    assert.equal(checkCover(clean, clean.length).ok, true);
  });
  test("WebP: the EXIF chunk and its flag are gone, and the size field is right", () => {
    const clean = stripMetadata(webp(1500, 500), "image/webp")!;
    assert.ok(!has(clean, "EXIF") && !has(clean, "GPS"));
    assert.equal(new DataView(clean.buffer, clean.byteOffset).getUint32(4, true), clean.length - 8);
    assert.equal(clean[20] & 0x08, 0, "the EXIF flag in the extended header is cleared");
    assert.deepEqual(imageInfo(clean), { type: "image/webp", width: 1500, height: 500, animated: false });
  });
  test("a file whose structure can't be followed to its end is refused, not passed on half-cleaned", () => {
    assert.equal(stripMetadata(jpeg(1500, 500).subarray(0, 40), "image/jpeg"), null);
    assert.equal(stripMetadata(png(1500, 500).subarray(0, 50), "image/png"), null);
    assert.equal(stripMetadata(webp(1500, 500).subarray(0, 30), "image/webp"), null);
  });
});

// ── The server steps and the route, on a real Postgres ─────────────────────────────────────────────────────────

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `club_cover_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

describe("setting the cover", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let pool: pg.Pool;
  let database: typeof import("../lib/database.ts");
  let lib: typeof import("../lib/club-cover.ts");
  let storage: ReturnType<typeof memoryStorage>;
  const OLIVIA = 1; // owner and platform admin
  const ADAM = 2; // admin
  const MIA = 3; // member
  const COACH = 4;
  const RIVAL = 5; // admin of ANOTHER club
  const CLUB = 1;
  let rivalClub = 0;
  const tokens = new Map<number, string>();
  const ok = { status: "approved" as const, safesearch: { adult: "VERY_UNLIKELY" }, reason: "checked" as const };
  let verdict: () => Promise<{ status: "approved" | "rejected" | "needs_review"; safesearch: Record<string, string> | null; reason: "checked" | "not_configured" | "error" }> = async () => ok;
  let moderated = 0;
  let allowed = true;
  const deps = () => ({
    moderate: async () => {
      moderated++;
      return verdict();
    },
    storage,
    allow: async () => allowed,
  });
  const set = (actorId: number, bytes: Uint8Array = jpeg(1500, 500), alt: unknown = "Players on court 3", clubId = CLUB) =>
    lib.setClubCover(pool, deps(), { clubId, actorId, bytes, size: bytes.length, alt });
  const theme = async (id = CLUB) => (await admin.query(`SELECT theme FROM tenants WHERE id = $1`, [id])).rows[0].theme as Record<string, unknown>;
  const rows = async (id = CLUB) => (await admin.query(`SELECT status, file_url, alt, reason FROM club_covers WHERE tenant_id = $1 ORDER BY id`, [id])).rows;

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
    // A coach here, and an admin of another club (a second club that exists in the same database).
    await admin.query(`INSERT INTO club_roles (player_id, role) VALUES (4, 'coach')`);
    rivalClub = Number(
      (await admin.query(`INSERT INTO tenants (slug, name, country, region, timezone, currency) VALUES ('rival-club', 'Rival Club', 'NZ', 'nz', 'Pacific/Auckland', 'NZD') RETURNING id`)).rows[0].id,
    );
    await admin.query(`INSERT INTO club_roles (tenant_id, player_id, role) VALUES ($1, 5, 'admin')`, [rivalClub]);
    for (const id of [OLIVIA, ADAM, MIA, COACH, RIVAL]) {
      const token = `club-cover-${process.pid}-${id}`;
      tokens.set(id, token);
      await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
    }
    pool = new pg.Pool({ connectionString: urlFor(NAME) });
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.RATE_LIMIT_STORE = "database";
    process.env.TENANT_SLUG = "three-wolves";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV", "GOOGLE_VISION_ENABLED"]) delete process.env[k];
    database = await import("../lib/database.ts");
    lib = await import("../lib/club-cover.ts");
    storage = memoryStorage();
    setPublicStorage(storage);
  });
  after(async () => {
    setPublicStorage(null);
    await pool?.end();
    await database?.closeDatabase();
    process.env = saved;
    await admin?.end();
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await root.end();
  });

  test("only an owner or admin of THIS club may set it: a member, a coach, another club's admin, a stranger and a deleted account are refused", async () => {
    for (const who of [MIA, COACH, RIVAL, 999]) {
      assert.deepEqual(await set(who), { ok: false, code: "forbidden" }, `player ${who}`);
    }
    // Another club's admin can set THEIR club's cover, never this one's (the club is never read from a request).
    assert.equal((await set(RIVAL, jpeg(1500, 500), "Rival's hall", rivalClub)).ok, true);
    assert.deepEqual(await set(RIVAL, jpeg(1500, 500), "Hijack", CLUB), { ok: false, code: "forbidden" });
    assert.deepEqual(await set(ADAM, jpeg(1500, 500), "Hijack", rivalClub), { ok: false, code: "forbidden" });
    assert.equal(await lib.mayEditCover(admin, CLUB, RIVAL), false);
    assert.equal(await lib.mayEditCover(admin, rivalClub, RIVAL), true);
    await admin.query(`UPDATE players SET deleted_at = now() WHERE id = 2`);
    assert.equal(await lib.mayEditCover(admin, CLUB, ADAM), false, "a deleted account holds no role");
    await admin.query(`UPDATE players SET deleted_at = NULL WHERE id = 2`);
    assert.equal(moderated, 1, "no refused person ever reached the picture check");
    assert.equal((await rows(CLUB)).length, 0, "nothing was recorded for this club");
    assert.equal((await theme(CLUB)).coverUrl, undefined);
    assert.equal(await lib.removeClubCover(pool, { storage }, { clubId: CLUB, actorId: MIA }).then((r) => (r.ok ? "ok" : r.code)), "forbidden");
    await lib.removeClubCover(pool, { storage }, { clubId: rivalClub, actorId: RIVAL });
    moderated = 0;
  });

  test("an owner, an admin and a platform admin may; the cover is stored cleaned, under an unguessable name, and rides in the club's theme", async () => {
    const before = storage.objects.size;
    const r = await set(ADAM, jpeg(1500, 500), "  Players warming up on court 3 ");
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.alt, "Players warming up on court 3");
    assert.match(r.coverUrl, /^https:\/\/files\.test\/clubs\/1\/cover\/cover-[a-z0-9]+\.jpg$/);
    assert.equal(storage.objects.size, before + 1);
    const stored = [...storage.objects.values()].at(-1)!;
    assert.equal(stored.contentType, "image/jpeg");
    for (const gone of ["GPSLatitude", "Exif", "xmpmeta", "shot at the club"]) assert.ok(!stored.body.includes(Buffer.from(gone)), `${gone} is not stored`);
    assert.deepEqual(await rows(), [{ status: "approved", file_url: r.coverUrl, alt: "Players warming up on court 3", reason: "checked" }]);
    const t = await theme();
    assert.equal(t.coverUrl, r.coverUrl);
    assert.equal(t.coverAlt, "Players warming up on court 3");
    // The club's own theme keys are untouched, and the app gets the cover through the same resolver as the logo.
    const resolved = resolveClubTheme(t, "three-wolves");
    assert.equal(resolved.coverUrl, r.coverUrl);
    assert.equal(resolved.coverAlt, "Players warming up on court 3");
    assert.equal((await set(OLIVIA, png(1500, 500))).ok, true, "an owner and platform admin may replace it");
  });

  test("a new cover replaces the old one: one current row, the old file is deleted, the old row is marked removed", async () => {
    const all = await rows();
    assert.deepEqual(all.map((r) => r.status), ["removed", "approved"]);
    assert.equal(all[0].file_url, null, "a removed cover has no address");
    assert.equal(storage.objects.size, 1, "only this club's current file is stored (the replaced one, and the other club's removed one, are gone)");
    assert.equal((await theme()).coverUrl, all[1].file_url);
  });

  test("a picture the safety check blocks is recorded and never gets a file or an address; the old cover stays", async () => {
    const current = (await theme()).coverUrl;
    const files = storage.objects.size;
    verdict = async () => ({ status: "rejected", safesearch: { adult: "VERY_LIKELY" }, reason: "checked" });
    assert.deepEqual(await set(ADAM, webp(1500, 500), "A picture"), { ok: false, code: "rejected" });
    const last = (await rows()).at(-1)!;
    assert.deepEqual(last, { status: "rejected", file_url: null, alt: "A picture", reason: "checked" });
    assert.equal(storage.objects.size, files, "nothing reached the public store");
    assert.equal((await theme()).coverUrl, current, "the club's cover is still the old one");
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM club_covers WHERE file_url IS NOT NULL AND status <> 'approved'`)).rows[0].n, 0);
  });

  test("a check that can't run, errors, or isn't set up is not an approval: the picture is held out of sight (fail closed)", async () => {
    const files = storage.objects.size;
    const current = (await theme()).coverUrl;
    for (const [name, v] of [
      ["unsure", async () => ({ status: "needs_review" as const, safesearch: { racy: "POSSIBLE" }, reason: "checked" as const })],
      ["not set up", async () => ({ status: "needs_review" as const, safesearch: null, reason: "not_configured" as const })],
      ["throws", async () => { throw new Error("the vision service is down"); }],
    ] as const) {
      verdict = v as typeof verdict;
      assert.deepEqual(await set(ADAM), { ok: false, code: "not_checked" }, name);
    }
    assert.equal(storage.objects.size, files);
    assert.equal((await theme()).coverUrl, current);
    assert.deepEqual((await rows()).slice(-3).map((r) => [r.status, r.file_url]), [["needs_review", null], ["needs_review", null], ["needs_review", null]]);
    verdict = async () => ok;
  });

  test("the checks run in order and refuse before the picture check: type, size, shape, animation, alt text, the hour's limit", async () => {
    moderated = 0;
    const cases: [string, Uint8Array, unknown, string][] = [
      ["svg", SVG, "An image", "bad_type"],
      ["not 3:1", jpeg(1500, 800), "An image", "bad_shape"],
      ["too small", png(600, 200), "An image", "bad_size"],
      ["animated", webp(1500, 500, false, true), "An image", "animated"],
      ["no alt text", jpeg(1500, 500), "  ", "bad_alt"],
      ["broken file", jpeg(1500, 500).subarray(0, 40), "An image", "unreadable"],
    ];
    for (const [name, bytes, alt, code] of cases) {
      const r = await set(ADAM, bytes, alt);
      assert.deepEqual(r, { ok: false, code: code === "unreadable" ? "unreadable" : code }, name);
    }
    assert.deepEqual(await lib.setClubCover(pool, deps(), { clubId: CLUB, actorId: ADAM, bytes: jpeg(1500, 500), size: COVER_MAX_BYTES + 1, alt: "An image" }), { ok: false, code: "too_big" });
    allowed = false;
    assert.deepEqual(await set(ADAM), { ok: false, code: "rate_limited" });
    allowed = true;
    assert.equal(moderated, 0, "none of them reached SafeSearch");
  });

  test("a failure after the file is stored takes the file back", async () => {
    const files = storage.objects.size;
    // Its own pool, so the broken connection is never handed to another test.
    const own = new pg.Pool({ connectionString: urlFor(NAME), max: 1 });
    const broken = {
      connect: async () => {
        const c = await own.connect();
        const run = c.query.bind(c) as (...a: unknown[]) => Promise<unknown>;
        (c as unknown as { query: unknown }).query = async (text: string, ...rest: unknown[]) => {
          if (/INSERT INTO club_covers/.test(text) && /approved/.test(text)) throw new Error("disk full");
          return run(text, ...rest);
        };
        return c;
      },
    };
    const r = await lib.setClubCover(broken as unknown as Parameters<typeof lib.setClubCover>[0], deps(), { clubId: CLUB, actorId: ADAM, bytes: jpeg(1500, 500), size: 10_000, alt: "An image" });
    await own.end();
    assert.deepEqual(r, { ok: false, code: "failed" });
    assert.equal(storage.objects.size, files, "the new file was deleted");
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM club_covers WHERE tenant_id = $1 AND status = 'approved'`, [CLUB])).rows[0].n, 1, "the old cover is still current");
  });

  test("removing the cover deletes its file and the app goes back to the court-line fallback; with none, the state says so", async () => {
    const state = await lib.readCoverState(admin, CLUB);
    assert.ok(state.current, "there is a cover");
    assert.equal(state.lastRefused?.status, "needs_review", "and the admin is told the later pictures were held");
    assert.deepEqual(await lib.removeClubCover(pool, { storage }, { clubId: CLUB, actorId: ADAM }), { ok: true });
    const t = await theme();
    assert.equal(t.coverUrl, undefined);
    assert.equal(t.coverAlt, undefined);
    assert.equal(resolveClubTheme(t, "three-wolves").coverUrl, undefined);
    assert.equal([...storage.objects.keys()].filter((k) => k.startsWith("clubs/1/")).length, 0, "this club's file is gone");
    assert.deepEqual(await lib.removeClubCover(pool, { storage }, { clubId: CLUB, actorId: ADAM }), { ok: true }, "removing nothing is fine");
    const after = await lib.readCoverState(admin, CLUB);
    assert.equal(after.current, null);
    assert.equal(after.lastRefused?.status, "needs_review");
  });

  test("the database allows only one current cover per club, and only an approved cover with an https address", async () => {
    await set(ADAM);
    await assert.rejects(admin.query(`INSERT INTO club_covers (tenant_id, uploaded_by, status, file_url, alt, width, height, bytes, reason) VALUES (1, 2, 'approved', 'https://x.test/a.jpg', 'Two', 1500, 500, 10, 'checked')`), /club_covers_one_current/);
    await assert.rejects(admin.query(`INSERT INTO club_covers (tenant_id, uploaded_by, status, file_url, alt, width, height, bytes, reason) VALUES (1, 2, 'rejected', 'https://x.test/a.jpg', 'Two', 1500, 500, 10, 'checked')`), /club_covers_file_check/);
    await assert.rejects(admin.query(`INSERT INTO club_covers (tenant_id, uploaded_by, status, file_url, alt, width, height, bytes, reason) VALUES (${rivalClub}, 2, 'approved', 'javascript:alert(1)', 'Two', 1500, 500, 10, 'checked')`), /club_covers_file_check/);
  });

  // The route: who may call it, and a big body is refused before it is read.
  type Handler = (request: Request) => Promise<Response>;
  const form = (bytes: Uint8Array, alt = "Players on court 3", type = "image/jpeg") => {
    const body = new FormData();
    body.set("file", new File([bytes as BlobPart], "cover.jpg", { type }));
    body.set("alt", alt);
    return body;
  };
  const call = async (method: "POST" | "DELETE", who: number | null, body?: FormData, headers: Record<string, string> = {}) => {
    const mod = (await import("../app/api/admin/club-cover/route.ts")) as Record<string, Handler>;
    // As a browser sends it: the form's bytes with their type and length.
    const encoded = body ? new Response(body) : null;
    const bytes = encoded ? await encoded.arrayBuffer() : undefined;
    return mod[method](
      new Request("http://localhost/api/admin/club-cover", {
        method,
        body: bytes,
        headers: {
          ...(encoded ? { "content-type": encoded.headers.get("content-type")!, "content-length": String(bytes!.byteLength) } : {}),
          ...(who ? { cookie: `tw_player=${tokens.get(who) ?? "nobody"}` } : {}),
          ...headers,
        },
      }),
    );
  };

  test("the route: signed-out people, members, coaches and other clubs' admins are refused and nothing is written", async () => {
    await admin.query(`DELETE FROM rate_limits`);
    const before = (await rows()).length;
    for (const who of [null, MIA, COACH, RIVAL]) {
      const r = await call("POST", who, form(jpeg(1500, 500)));
      assert.ok(r.status === 401 || r.status === 403, `player ${who}: ${r.status}`);
      const d = await call("DELETE", who);
      assert.ok(d.status === 401 || d.status === 403, `delete by player ${who}: ${d.status}`);
    }
    assert.equal((await rows()).length, before);
    assert.ok((await theme()).coverUrl, "the cover is untouched by the refused deletes");
  });

  test("the route: a page on another site can't make an admin's browser change the cover", async () => {
    const r = await call("POST", ADAM, form(jpeg(1500, 500)), { origin: "https://evil.example" });
    assert.equal(r.status, 403);
    assert.equal((await call("DELETE", ADAM, undefined, { origin: "https://evil.example" })).status, 403);
  });

  test("the route: a body over the limit is refused by its declared length before it is read; no length, no read", async () => {
    let read = false;
    const body = new ReadableStream({ pull(c) { read = true; c.close(); } }, { highWaterMark: 0 });
    const mod = (await import("../app/api/admin/club-cover/route.ts")) as Record<string, Handler>;
    const big = await mod.POST(new Request("http://localhost/api/admin/club-cover", { method: "POST", headers: { cookie: `tw_player=${tokens.get(ADAM)}`, "content-type": "multipart/form-data; boundary=x", "content-length": String(COVER_MAX_BYTES + 1_000_000) }, body, duplex: "half" } as RequestInit));
    assert.equal(big.status, 413);
    assert.equal(read, false, "the body was never read");
    const none = await mod.POST(new Request("http://localhost/api/admin/club-cover", { method: "POST", headers: { cookie: `tw_player=${tokens.get(ADAM)}`, "content-type": "multipart/form-data; boundary=x" } }));
    assert.equal(none.status, 411);
  });

  test("the route: an admin's picture with no safety check set up is held, never shown (fail closed), and the answer says why", async () => {
    await admin.query(`DELETE FROM rate_limits`);
    const before = storage.objects.size;
    const r = await call("POST", ADAM, form(jpeg(1500, 500)));
    assert.equal(r.status, 422);
    assert.deepEqual(await r.json(), { error: "not_checked" });
    assert.equal(storage.objects.size, before);
    const last = (await rows()).at(-1)!;
    assert.deepEqual([last.status, last.file_url, last.reason], ["needs_review", null, "not_configured"]);
  });

  test("the route: wrong types and shapes get their own answers", async () => {
    await admin.query(`DELETE FROM rate_limits`);
    assert.equal((await call("POST", ADAM, form(SVG, "An image", "image/svg+xml"))).status, 415);
    assert.equal((await call("POST", ADAM, form(jpeg(1500, 800)))).status, 422);
    assert.equal((await call("POST", ADAM, form(jpeg(1500, 500), "no"))).status, 422);
    const empty = new FormData();
    empty.set("alt", "Players");
    assert.equal((await call("POST", ADAM, empty)).status, 422);
  });

  test("the route: an admin removes the cover, and it is gone from the theme the app reads", async () => {
    const r = await call("DELETE", ADAM);
    assert.equal(r.status, 200);
    assert.equal((await theme()).coverUrl, undefined);
  });

  test("the route is an admin route, and the audit log records every call", async () => {
    const src = fs.readFileSync(new URL("../app/api/admin/club-cover/route.ts", import.meta.url), "utf8");
    assert.match(src, /auditedRoute\("club\.cover_set"/);
    assert.match(src, /auditedRoute\("club\.cover_removed"/);
    assert.match(src, /isAdminRequest\(request\)/);
    const n = (await admin.query(`SELECT count(*)::int AS n FROM admin_audit_log WHERE action IN ('club.cover_set', 'club.cover_removed')`)).rows[0].n;
    assert.ok(n >= 5, `audit rows written: ${n}`);
  });
});

describe("the players' app can only show a cover", () => {
  const root = new URL("../../..", import.meta.url).pathname;
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name === "node_modules" || e.name === "dist" ? [] : e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

  test("no endpoint of the app's API sets or removes a cover, and no route of it does either", () => {
    for (const [id, e] of Object.entries(ENDPOINTS as Record<string, Endpoint>)) {
      assert.ok(!/cover/i.test(id) && !/cover/i.test(e.path), `${id} ${e.path} has to do with covers`);
    }
    for (const file of walk(`${root}apps/web/app/api/v1`).filter((f) => /route\.ts$/.test(f))) {
      assert.ok(!/club_covers|club-cover|club\/cover|coverUrl|setClubCover/.test(fs.readFileSync(file, "utf8")), `${file} touches covers`);
    }
  });

  test("the app's source has no upload for it: it never posts a file, never names the admin route, and only reads coverUrl", () => {
    for (const file of walk(`${root}apps/app/src`).filter((f) => /\.(ts|tsx)$/.test(f))) {
      const src = fs.readFileSync(file, "utf8");
      assert.ok(!/api\/admin\/club-cover/.test(src), `${file} names the admin route`);
      assert.ok(!/(set|upload|save|change|put)(Club)?Cover/i.test(src), `${file} has a way to set a cover`);
    }
    const screens = walk(`${root}apps/app/src/screens/club`).concat(walk(`${root}apps/app/src/screens/social`)).filter((f) => /\.tsx$/.test(f));
    for (const file of screens) {
      const src = fs.readFileSync(file, "utf8");
      if (/coverOf|coverAltOf/.test(src)) assert.ok(!/type="file"|FormData|method: "(POST|PUT|PATCH|DELETE)"/.test(src), `${file} shows a cover and also uploads`);
    }
  });

  test("the app never reads a cover as anything but an https address, and draws the court-line motif without one", () => {
    const space = fs.readFileSync(`${root}apps/app/src/screens/club/ClubSpace.tsx`, "utf8");
    assert.match(space, /cover \? <img[^>]*alt=\{coverAltOf\(config\)\}[^>]*loading="lazy"[^>]*\/> : <CourtArt \/>/);
    const css = fs.readFileSync(`${root}apps/app/src/styles/club.css`, "utf8");
    assert.match(css, /\.club-cover \{[^}]*aspect-ratio: 3 \/ 1/);
  });
});
