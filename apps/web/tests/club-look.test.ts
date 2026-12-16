// Admin → Look & listing (lib/club-look.ts): the club's colours and its place in the app's club finder, set by its own
// owner or admin. Two layers: the rules and the statements the code sends (a fake database, always runs), and the
// statements on a real Postgres (the merge into tenants.theme, the role check for THIS club, the privacy guard).
//
// The Postgres part needs DATA_GUARD_TEST_URL's server; CI sets DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
// Made-up people only (the golden seed): 1 Olivia (owner, platform admin), 2 Adam (admin), 3 Mia (member), 5 Rival (admin of another club).
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import pg from "pg";
import { COLOR_SCHEMES, resolveClubTheme } from "@luvallplay/ui";
import { migrate } from "../scripts/db/migrate.mjs";
import { LISTING_CITY_MAX, listingPatch, lookPatch, readLookState, setClubListing, setClubLook } from "../lib/club-look.ts";

// ── The rules ────────────────────────────────────────────────────────────────────────────────────────────────────

test("a scheme is stored by its id, and only a scheme that exists", () => {
  assert.deepEqual(lookPatch({ kind: "scheme", scheme: "cherry-net" }), { scheme: "cherry-net" });
  for (const s of COLOR_SCHEMES) assert.deepEqual(lookPatch({ kind: "scheme", scheme: s.id }), { scheme: s.id });
  for (const bad of ["", "nope", "COURT-GREEN", "own", "__proto__"]) assert.equal(lookPatch({ kind: "scheme", scheme: bad }), null, bad);
});

test("the club's own two colours are stored as readable light and dark maps, as the wizard stores them", () => {
  const patch = lookPatch({ kind: "own", primary: "#be123c", accent: "#fcd34d" });
  assert.ok(patch && typeof patch.light === "object" && typeof patch.dark === "object");
  assert.equal("scheme" in patch, false);
  // The theme resolves with those colours laid over the default scheme.
  const theme = resolveClubTheme(patch, "any-club");
  assert.equal(theme.scheme, null);
  assert.ok(theme.light.primary);
});

test("own colours must both be six-digit hex colours", () => {
  for (const [primary, accent] of [["", "#fcd34d"], ["#be123c", ""], ["red", "#fcd34d"], ["#be123", "#fcd34d"], ["#be123cff", "#fcd34d"], ["#gg0000", "#fcd34d"]]) {
    assert.equal(lookPatch({ kind: "own", primary, accent }), null, `${primary} ${accent}`);
  }
});

test("listing needs a city; unlisting never does, and keeps the city that was there", () => {
  assert.deepEqual(listingPatch({ listed: true, city: "  Quận 3,   Thành phố Hồ Chí Minh " }), { listed: true, city: "Quận 3, Thành phố Hồ Chí Minh" });
  assert.equal(listingPatch({ listed: true, city: "" }), null);
  assert.equal(listingPatch({ listed: true, city: "   " }), null);
  assert.equal(listingPatch({ listed: true, city: "x".repeat(LISTING_CITY_MAX + 1) }), null);
  assert.deepEqual(listingPatch({ listed: true, city: "x".repeat(LISTING_CITY_MAX) })?.listed, true);
  assert.deepEqual(listingPatch({ listed: false, city: "" }), { listed: false });
  assert.deepEqual(listingPatch({ listed: false, city: "Hanoi" }), { listed: false, city: "Hanoi" });
  assert.equal(listingPatch({ listed: false, city: "x".repeat(LISTING_CITY_MAX + 1) }), null);
});

// ── What the code sends (a fake database) ───────────────────────────────────────────────────────────────────────────

type Call = { text: string; params: unknown[] };
function fake(opts: { mayEdit: boolean; updated?: boolean; tenant?: Record<string, unknown> | null }) {
  const calls: Call[] = [];
  return {
    calls,
    db: {
      query: async (text: string, params: unknown[] = []) => {
        calls.push({ text, params });
        if (/FROM players p WHERE p\.id/.test(text)) return { rows: [{ ok: opts.mayEdit }] };
        if (/^\s*UPDATE tenants/.test(text)) return { rows: opts.updated === false ? [] : [{ id: 1 }] };
        if (/FROM tenants WHERE slug/.test(text)) return { rows: opts.tenant ? [opts.tenant] : [] };
        throw new Error(`unexpected statement: ${text}`);
      },
    },
  };
}
const writes = (f: ReturnType<typeof fake>) => f.calls.filter((c) => /^\s*UPDATE tenants/.test(c.text));

describe("what is sent", () => {
  test("a person without the role writes nothing, for either form", async () => {
    const f = fake({ mayEdit: false });
    assert.deepEqual(await setClubLook(f.db, { clubId: 1, actorId: 3, choice: { kind: "scheme", scheme: "cherry-net" } }), { ok: false, code: "forbidden" });
    assert.deepEqual(await setClubListing(f.db, { clubId: 1, actorId: 3, listed: true, city: "Hanoi" }), { ok: false, code: "forbidden" });
    assert.equal(writes(f).length, 0);
  });

  test("a bad choice is refused before anything is written", async () => {
    const f = fake({ mayEdit: true });
    assert.deepEqual(await setClubLook(f.db, { clubId: 1, actorId: 1, choice: { kind: "scheme", scheme: "nope" } }), { ok: false, code: "bad_scheme" });
    assert.deepEqual(await setClubLook(f.db, { clubId: 1, actorId: 1, choice: { kind: "own", primary: "x", accent: "#fff000" } }), { ok: false, code: "bad_colours" });
    assert.deepEqual(await setClubListing(f.db, { clubId: 1, actorId: 1, listed: true, city: "" }), { ok: false, code: "bad_city" });
    assert.equal(writes(f).length, 0);
  });

  test("the colours merge into the theme and drop the keys the other choice leaves behind", async () => {
    const f = fake({ mayEdit: true });
    assert.deepEqual(await setClubLook(f.db, { clubId: 7, actorId: 1, choice: { kind: "scheme", scheme: "cherry-net" } }), { ok: true });
    const [w] = writes(f);
    assert.match(w.text, /COALESCE\(theme, '\{\}'::jsonb\) - 'scheme' - 'light' - 'dark'\) \|\| \$2::jsonb/);
    assert.deepEqual(w.params, [7, JSON.stringify({ scheme: "cherry-net" })]);
  });

  test("listing merges into the directory entry only, and asks for an active, non-private club", async () => {
    const f = fake({ mayEdit: true });
    assert.deepEqual(await setClubListing(f.db, { clubId: 7, actorId: 1, listed: true, city: "Hanoi" }), { ok: true });
    const [w] = writes(f);
    assert.match(w.text, /jsonb_set\(COALESCE\(theme, '\{\}'::jsonb\), '\{directory\}', COALESCE\(theme -> 'directory', '\{\}'::jsonb\) \|\| \$2::jsonb\)/);
    assert.match(w.text, /status = 'active'/);
    assert.match(w.text, /<> 'private'/);
    assert.deepEqual(w.params, [7, JSON.stringify({ listed: true, city: "Hanoi" })]);
  });

  test("a private or inactive club can't be listed, but can always be taken out", async () => {
    const blocked = fake({ mayEdit: true, updated: false });
    assert.deepEqual(await setClubListing(blocked.db, { clubId: 1, actorId: 1, listed: true, city: "Hanoi" }), { ok: false, code: "not_listable" });
    const off = fake({ mayEdit: true });
    assert.deepEqual(await setClubListing(off.db, { clubId: 1, actorId: 1, listed: false, city: "" }), { ok: true });
    assert.doesNotMatch(writes(off)[0].text, /status = 'active'/);
  });

  test("the page's state: a scheme, the club's own colours, the default, and the listing", async () => {
    const row = (theme: unknown, extra: Record<string, unknown> = {}) => ({ id: 3, slug: "one-day", name: "One day", status: "active", privacy: "public", theme, ...extra });
    const read = async (theme: unknown, extra?: Record<string, unknown>) => (await readLookState(fake({ mayEdit: true, tenant: row(theme, extra) }).db, "one-day"))!;
    assert.equal((await read({ scheme: "cherry-net" })).scheme, "cherry-net");
    assert.equal((await read({})).scheme, "court-green", "a theme naming no scheme shows the default");
    assert.equal((await read(null)).scheme, "court-green");
    assert.equal((await read({ scheme: "gone" })).scheme, "court-green", "an unknown scheme falls back as the app does");
    const own = await read({ light: { primary: "#112233", accent: "#445566" } });
    assert.deepEqual([own.scheme, own.primary, own.accent], ["own", "#112233", "#445566"]);
    const listed = await read({ logoUrl: "https://x.test/l.png", directory: { listed: true, city: "Hanoi", address: "Hall 1", latitude: 21, longitude: 105 } });
    assert.deepEqual([listed.listed, listed.city, listed.hasPlace, listed.logoUrl], [true, "Hanoi", true, "https://x.test/l.png"]);
    const bare = await read({ directory: { listed: "yes", address: "Hall 1" } });
    assert.deepEqual([bare.listed, bare.hasPlace], [false, false], "only a real true lists; an address without a position is not a place");
    assert.equal((await read({}, { privacy: "private" })).private, true);
    assert.equal(await readLookState(fake({ mayEdit: true, tenant: null }).db, "none"), null);
  });
});

// ── The statements on a real Postgres ──────────────────────────────────────────────────────────────────────────────

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `club_look_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");

describe("setting the look and the listing", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  let admin: pg.Client;
  const OLIVIA = 1;
  const ADAM = 2;
  const MIA = 3;
  const RIVAL = 5;
  const CLUB = 1;
  let rivalClub = 0;
  type StoredTheme = { scheme?: string; light?: unknown; dark?: unknown; logoUrl?: string; coverUrl?: string; directory?: { listed?: boolean; city?: string; address?: string } };
  const theme = async (id = CLUB) => (await admin.query(`SELECT theme FROM tenants WHERE id = $1`, [id])).rows[0].theme as StoredTheme;
  const reset = async (value: unknown) => admin.query(`UPDATE tenants SET theme = $2::jsonb, status = 'active' WHERE id = $1`, [CLUB, JSON.stringify(value)]);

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
    rivalClub = Number(
      (await admin.query(`INSERT INTO tenants (slug, name, country, region, timezone, currency) VALUES ('rival-club', 'Rival Club', 'NZ', 'nz', 'Pacific/Auckland', 'NZD') RETURNING id`)).rows[0].id,
    );
    await admin.query(`INSERT INTO club_roles (tenant_id, player_id, role) VALUES ($1, 5, 'admin')`, [rivalClub]);
  });
  after(async () => {
    await admin?.end();
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await root.end();
  });

  test("only an owner or admin of THIS club may change it: a member, another club's admin and a stranger are refused", async () => {
    await reset({ scheme: "court-green" });
    for (const who of [MIA, RIVAL, 999]) {
      assert.deepEqual(await setClubLook(admin, { clubId: CLUB, actorId: who, choice: { kind: "scheme", scheme: "cherry-net" } }), { ok: false, code: "forbidden" }, `look ${who}`);
      assert.deepEqual(await setClubListing(admin, { clubId: CLUB, actorId: who, listed: true, city: "Hanoi" }), { ok: false, code: "forbidden" }, `listing ${who}`);
    }
    assert.deepEqual(await theme(), { scheme: "court-green" });
    assert.equal((await setClubLook(admin, { clubId: CLUB, actorId: ADAM, choice: { kind: "scheme", scheme: "cherry-net" } })).ok, true);
    assert.equal((await setClubLook(admin, { clubId: CLUB, actorId: OLIVIA, choice: { kind: "scheme", scheme: "cherry-net" } })).ok, true);
    // The rival's admin can change their own club, never this one.
    assert.equal((await setClubLook(admin, { clubId: rivalClub, actorId: RIVAL, choice: { kind: "scheme", scheme: "aurora" } })).ok, true);
    assert.deepEqual((await theme(CLUB)).scheme, "cherry-net");
  });

  test("the colours change and everything else in the theme stays: logo, cover, address, listing", async () => {
    await reset({ scheme: "court-green", logoUrl: "https://x.test/logo.png", coverUrl: "https://x.test/cover.webp", coverAlt: "Players", directory: { listed: true, city: "Hanoi", address: "Hall 1", latitude: 21, longitude: 105 } });
    assert.equal((await setClubLook(admin, { clubId: CLUB, actorId: OLIVIA, choice: { kind: "scheme", scheme: "cherry-net" } })).ok, true);
    const t = await theme();
    assert.equal(t.scheme, "cherry-net");
    assert.equal(t.logoUrl, "https://x.test/logo.png");
    assert.equal(t.coverUrl, "https://x.test/cover.webp");
    assert.deepEqual(t.directory, { listed: true, city: "Hanoi", address: "Hall 1", latitude: 21, longitude: 105 });
    assert.equal(resolveClubTheme(t, "one-day").scheme, "cherry-net");
  });

  test("own colours replace a scheme, and a scheme replaces own colours: no stale keys left over", async () => {
    await reset({ scheme: "cherry-net", logoUrl: "https://x.test/logo.png" });
    assert.equal((await setClubLook(admin, { clubId: CLUB, actorId: OLIVIA, choice: { kind: "own", primary: "#112233", accent: "#ddeeff" } })).ok, true);
    let t = await theme();
    assert.equal("scheme" in t, false);
    assert.ok(t.light && t.dark);
    assert.equal(t.logoUrl, "https://x.test/logo.png");
    assert.equal(resolveClubTheme(t, "one-day").scheme, null);
    assert.equal((await setClubLook(admin, { clubId: CLUB, actorId: OLIVIA, choice: { kind: "scheme", scheme: "aurora" } })).ok, true);
    t = await theme();
    assert.deepEqual([t.scheme, "light" in t, "dark" in t], ["aurora", false, false]);
    assert.equal(resolveClubTheme(t, "one-day").scheme, "aurora");
  });

  test("listing a club whose theme is empty works, and the finder's own condition then holds", async () => {
    // tenants.theme is NOT NULL (an empty object is "no look yet"), so the empty case is {}.
    await admin.query(`UPDATE tenants SET theme = '{}'::jsonb, status = 'active' WHERE id = $1`, [CLUB]);
    assert.deepEqual(await setClubListing(admin, { clubId: CLUB, actorId: OLIVIA, listed: true, city: "  Hanoi " }), { ok: true });
    assert.deepEqual((await theme()).directory, { listed: true, city: "Hanoi" });
    // The condition lib/app-club-directory.ts lists by.
    const hit = await admin.query(`SELECT 1 FROM tenants WHERE id = $1 AND status = 'active' AND theme #> '{directory,listed}' = 'true'::jsonb`, [CLUB]);
    assert.equal(hit.rowCount, 1);
  });

  test("unlisting keeps the city and the address; listing again needs no retyping of the address", async () => {
    await reset({ directory: { listed: true, city: "Hanoi", address: "Hall 1", latitude: 21, longitude: 105 } });
    assert.deepEqual(await setClubListing(admin, { clubId: CLUB, actorId: ADAM, listed: false, city: "Hanoi" }), { ok: true });
    assert.deepEqual((await theme()).directory, { listed: false, city: "Hanoi", address: "Hall 1", latitude: 21, longitude: 105 });
    assert.deepEqual(await setClubListing(admin, { clubId: CLUB, actorId: ADAM, listed: true, city: "Hanoi" }), { ok: true });
    assert.equal((await theme()).directory?.address, "Hall 1");
  });

  test("a private club, or one that isn't active, can't be listed; a listed one can always be taken out", async () => {
    await reset({});
    await admin.query(`UPDATE tenants SET privacy = 'private' WHERE id = $1`, [CLUB]);
    assert.deepEqual(await setClubListing(admin, { clubId: CLUB, actorId: OLIVIA, listed: true, city: "Hanoi" }), { ok: false, code: "not_listable" });
    assert.equal((await theme()).directory, undefined);
    await admin.query(`UPDATE tenants SET privacy = 'public', status = 'suspended' WHERE id = $1`, [CLUB]);
    assert.deepEqual(await setClubListing(admin, { clubId: CLUB, actorId: OLIVIA, listed: true, city: "Hanoi" }), { ok: false, code: "not_listable" });
    await admin.query(`UPDATE tenants SET theme = $2::jsonb WHERE id = $1`, [CLUB, JSON.stringify({ directory: { listed: true, city: "Hanoi" } })]);
    assert.equal((await setClubListing(admin, { clubId: CLUB, actorId: OLIVIA, listed: false, city: "Hanoi" })).ok, true);
    assert.equal((await theme()).directory?.listed, false);
    await admin.query(`UPDATE tenants SET status = 'active' WHERE id = $1`, [CLUB]);
  });

  test("readLookState reads what was stored", async () => {
    await reset({ scheme: "cherry-net", directory: { listed: true, city: "Hanoi" } });
    const s = await readLookState(admin, (await admin.query(`SELECT slug FROM tenants WHERE id = $1`, [CLUB])).rows[0].slug);
    assert.deepEqual([s?.scheme, s?.listed, s?.city, s?.hasPlace, s?.private], ["cherry-net", true, "Hanoi", false, false]);
  });
});
