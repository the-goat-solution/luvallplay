// Rehearsal branch helper (store launch U20). The Neon API is a mock: nothing
// here reaches a real service.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createBranch, createRestorePoint, deleteBranchByName, directUri, planMigrations, rehearsalName, roleAndDatabase, run } from "./rehearsal-branch.mjs";

const SECRET_URI = "postgresql://prod_role:s3cret@ep-copy-1-pooler.ap-southeast-2.aws.neon.tech/proddb?sslmode=require";
const PROD_HOST = "ep-prod-1.ap-southeast-2.aws.neon.tech";
const env = { NEON_API_KEY: "k", NEON_PROJECT_ID: "proj-1", PRODUCTION_DATABASE_HOSTS: PROD_HOST };
const noSleep = async () => {};

/** statuses: per "METHOD path-suffix" a list of statuses to answer before success. */
function mockNeon({ branches = [{ id: "br-main", name: "main", primary: true }], endpoints = [{ id: "ep-prod-1", branch_id: "br-prod" }], uri = SECRET_URI, failures = {} } = {}) {
  const calls = [];
  const left = { ...failures };
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? "GET";
    const u = new URL(url);
    calls.push({ method, path: u.pathname, search: u.search, body: init.body ? JSON.parse(init.body) : undefined, auth: init.headers?.Authorization });
    const fk = Object.keys(left).find((k) => `${method} ${u.pathname}`.endsWith(k) && left[k].length);
    if (fk) {
      const status = left[fk].shift();
      return new Response(JSON.stringify({ message: `Neon says ${status}` }), { status });
    }
    if (method === "GET" && u.pathname.endsWith("/branches")) return Response.json({ branches });
    if (method === "GET" && u.pathname.endsWith("/endpoints")) return Response.json({ endpoints });
    if (method === "GET" && u.pathname.endsWith("/connection_uri")) return Response.json({ uri });
    if (method === "POST") return Response.json({ branch: { id: "br-new", name: "x" } }, { status: 201 });
    if (method === "DELETE") return new Response("{}", { status: 200 });
    return new Response("nope", { status: 404 });
  };
  return { fetchImpl, calls };
}
const base = { key: "k", project: "proj-1", productionHosts: [PROD_HOST], role: "prod_role", database: "proddb", sleep: noSleep };

test("name: rehearsal-<to>-<run id>-<attempt>, nothing odd in it", () => {
  assert.equal(rehearsalName("0029", 123456, 2), "rehearsal-0029-123456-2");
  assert.equal(rehearsalName("00 29;", "1/2"), "rehearsal-0029-12");
});

test("role and database: from the production url, else the vars, else the defaults", () => {
  assert.deepEqual(roleAndDatabase({ PRODUCTION_DATABASE_URL: "postgresql://my_role:pw@h.example/mydb?sslmode=require" }), { role: "my_role", database: "mydb", source: "PRODUCTION_DATABASE_URL" });
  assert.deepEqual(roleAndDatabase({ NEON_ROLE_NAME: "r", NEON_DATABASE_NAME: "d" }), { role: "r", database: "d", source: "NEON_ROLE_NAME / NEON_DATABASE_NAME" });
  const d = roleAndDatabase({ PRODUCTION_DATABASE_URL: "not a url" });
  assert.equal(d.role, "neondb_owner");
  assert.equal(d.database, "neondb");
  assert.match(d.source, /defaults/);
});

test("create copies production's branch (found by its endpoint), asks for the uri for production's role and database, and returns it DIRECT", async () => {
  const { fetchImpl, calls } = mockNeon();
  const b = await createBranch({ ...base, fetchImpl, name: "rehearsal-0029-1-1" });
  assert.equal(b.id, "br-new");
  assert.ok(!b.uri.includes("-pooler"));
  assert.match(b.uri, /ep-copy-1\.ap-southeast-2/);
  const post = calls.find((c) => c.method === "POST");
  assert.equal(post.path, "/api/v2/projects/proj-1/branches");
  assert.equal(post.body.branch.parent_id, "br-prod");
  assert.equal(post.body.branch.name, "rehearsal-0029-1-1");
  assert.deepEqual(post.body.endpoints, [{ type: "read_write" }]);
  const get = calls.find((c) => c.path.endsWith("/connection_uri"));
  const q = new URLSearchParams(get.search);
  assert.equal(q.get("branch_id"), "br-new");
  assert.equal(q.get("database_name"), "proddb");
  assert.equal(q.get("role_name"), "prod_role");
  assert.ok(calls.every((c) => c.auth === "Bearer k"));
});

test("a pooled production host still finds the endpoint", async () => {
  const { fetchImpl, calls } = mockNeon();
  await createBranch({ ...base, fetchImpl, name: "rehearsal-x-1", productionHosts: ["ep-prod-1-pooler.ap-southeast-2.aws.neon.tech"] });
  assert.equal(calls.find((c) => c.method === "POST").body.branch.parent_id, "br-prod");
});

test("create fails when no endpoint matches production, with nothing created", async () => {
  const { fetchImpl, calls } = mockNeon({ endpoints: [{ id: "ep-other", branch_id: "br-x" }] });
  await assert.rejects(createBranch({ ...base, fetchImpl, name: "rehearsal-x-1" }), /No endpoint matches/);
  assert.equal(calls.filter((c) => c.method === "POST").length, 0);
  await assert.rejects(createBranch({ ...base, fetchImpl, name: "rehearsal-x-1", productionHosts: [] }), /PRODUCTION_DATABASE_HOSTS/);
});

test("create refuses names that are not rehearsal-* and an existing name", async () => {
  await assert.rejects(createBranch({ ...base, fetchImpl: mockNeon().fetchImpl, name: "main" }), /rehearsal-/);
  const dup = mockNeon({ branches: [{ id: "a", name: "rehearsal-x-1" }] });
  await assert.rejects(createBranch({ ...base, fetchImpl: dup.fetchImpl, name: "rehearsal-x-1" }), /already exists/);
});

test("a copy whose host is a production host is deleted and refused", async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? "GET";
    const p = new URL(url).pathname;
    calls.push(method);
    if (method === "GET" && p.endsWith("/branches")) return Response.json({ branches: calls.includes("POST") ? [{ id: "br-new", name: "rehearsal-x-1" }] : [] });
    if (method === "GET" && p.endsWith("/endpoints")) return Response.json({ endpoints: [{ id: "ep-prod-1", branch_id: "br-prod" }] });
    if (method === "GET") return Response.json({ uri: `postgresql://u:p@${PROD_HOST}/d` });
    if (method === "POST") return Response.json({ branch: { id: "br-new" } }, { status: 201 });
    return new Response("{}");
  };
  await assert.rejects(createBranch({ ...base, fetchImpl, name: "rehearsal-x-1" }), /production host/);
  assert.ok(calls.includes("DELETE"));
});

test("directUri needs a uri", () => {
  assert.throws(() => directUri(undefined), /no connection string/);
});

test("423 and 5xx are retried with a doubling wait, then it works", async () => {
  const waits = [];
  const m = mockNeon({ failures: { "POST /api/v2/projects/proj-1/branches": [423, 503], "GET /api/v2/projects/proj-1/endpoints": [500] } });
  const b = await createBranch({ ...base, fetchImpl: m.fetchImpl, name: "rehearsal-x-1", sleep: async (ms) => waits.push(ms) });
  assert.equal(b.id, "br-new");
  assert.deepEqual(waits, [2000, 2000, 4000]);
  assert.equal(m.calls.filter((c) => c.method === "POST").length, 3);
});

test("a 4xx is not retried, and the error carries Neon's message but no secret", async () => {
  const m = mockNeon({ failures: { "POST /api/v2/projects/proj-1/branches": [400] } });
  await assert.rejects(createBranch({ ...base, fetchImpl: m.fetchImpl, name: "rehearsal-x-1" }), (e) => /-> 400: Neon says 400/.test(e.message) && !/s3cret/.test(e.message));
  assert.equal(m.calls.filter((c) => c.method === "POST").length, 1);
});

test("giving up after 5 tries reports the last status and message", async () => {
  const m = mockNeon({ failures: { "GET /api/v2/projects/proj-1/endpoints": [423, 423, 423, 423, 423] } });
  await assert.rejects(createBranch({ ...base, fetchImpl: m.fetchImpl, name: "rehearsal-x-1" }), /-> 423: Neon says 423/);
  assert.equal(m.calls.filter((c) => c.path.endsWith("/endpoints")).length, 5);
});

test("delete removes the named rehearsal branch (retried when busy), and a missing one is fine", async () => {
  const m = mockNeon({ branches: [{ id: "br-r", name: "rehearsal-0029-1" }], failures: { "DELETE /api/v2/projects/p/branches/br-r": [423] } });
  assert.equal(await deleteBranchByName({ fetchImpl: m.fetchImpl, key: "k", project: "p", name: "rehearsal-0029-1", sleep: noSleep }), true);
  assert.equal(m.calls.filter((c) => c.method === "DELETE").length, 2);
  const none = mockNeon({ branches: [] });
  assert.equal(await deleteBranchByName({ fetchImpl: none.fetchImpl, key: "k", project: "p", name: "rehearsal-0029-1", sleep: noSleep }), false);
  assert.equal(none.calls.filter((c) => c.method === "DELETE").length, 0);
});

test("delete never touches a non-rehearsal or protected branch", async () => {
  const m = mockNeon({ branches: [{ id: "br-main", name: "main", primary: true }, { id: "k", name: "rehearsal-keep-1" }] });
  await assert.rejects(deleteBranchByName({ fetchImpl: m.fetchImpl, key: "k", project: "p", name: "main" }), /only/i);
  await assert.rejects(deleteBranchByName({ fetchImpl: m.fetchImpl, key: "k", project: "p", name: "rehearsal-keep-1" }), /protected/);
  assert.equal(m.calls.filter((c) => c.method === "DELETE").length, 0);
});

test("run: a failed create exits 1, the later delete (by name) still works, and no secret is printed", async () => {
  const lines = [];
  const out = (s) => lines.push(s);
  const failing = mockNeon({ failures: { "POST /api/v2/projects/proj-1/branches": [400] } });
  const file = path.join(mkdtempSync(path.join(tmpdir(), "rb-")), "uri");
  assert.equal(await run(["create", "--name", "rehearsal-0029-9-1", "--uri-file", file], env, { fetchImpl: failing.fetchImpl, out, sleep: noSleep }), 1);
  const del = mockNeon({ branches: [{ id: "br-r", name: "rehearsal-0029-9-1" }] });
  assert.equal(await run(["delete", "--name", "rehearsal-0029-9-1"], env, { fetchImpl: del.fetchImpl, out, sleep: noSleep }), 0);
  assert.equal(del.calls.filter((c) => c.method === "DELETE").length, 1);
  assert.doesNotMatch(lines.join("\n"), /s3cret|neon\.tech/);
});

test("run create writes the uri to a private file; the only line with the password is the mask command", async () => {
  const lines = [];
  const file = path.join(mkdtempSync(path.join(tmpdir(), "rb-")), "uri");
  const { fetchImpl } = mockNeon();
  const withProd = { ...env, PRODUCTION_DATABASE_URL: "postgresql://prod_role:pw@ep-prod-1.ap-southeast-2.aws.neon.tech/proddb" };
  assert.equal(await run(["create", "--name", "rehearsal-0029-2-1", "--uri-file", file], withProd, { fetchImpl, out: (s) => lines.push(s), sleep: noSleep }), 0);
  assert.match(readFileSync(file, "utf8"), /^postgresql:\/\/prod_role:s3cret@ep-copy-1\./);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.ok(lines.includes("::add-mask::s3cret"));
  const rest = lines.filter((l) => !l.startsWith("::add-mask::")).join("\n");
  assert.doesNotMatch(rest, /s3cret|neon\.tech/);
  assert.match(rest, /PRODUCTION_DATABASE_URL/);
});

test("run without a key makes no call", async () => {
  const m = mockNeon();
  assert.equal(await run(["delete", "--name", "rehearsal-1"], {}, { fetchImpl: m.fetchImpl, out() {} }), 2);
  assert.equal(m.calls.length, 0);
});

test("plan: pending migrations up to --to, each with its expectations; later ones are left out", () => {
  const status = ["applied  0027_social_photo_files", "applied  0028_notify_channels", "pending  0029_club_content_reports", "pending  0030_later"].join("\n");
  assert.deepEqual(planMigrations(status, "0029"), [{ tag: "0029_club_content_reports", expectations: "2026-12-club-content-reports.json" }]);
  const both = ["applied  0027_social_photo_files", "pending  0028_notify_channels", "pending  0029_club_content_reports"].join("\n");
  assert.deepEqual(planMigrations(both, "0029").map((p) => p.expectations), ["2026-12-notify-channels.json", "2026-12-club-content-reports.json"]);
});

test("plan: production's run to 0030 (0028, 0029 and 0030 pending) has an expectations file for each", () => {
  const status = ["applied  0026_moderation_photo_lookup", "applied  0027_social_photo_files", "pending  0028_notify_channels", "pending  0029_club_content_reports", "pending  0030_player_identities"].join("\n");
  assert.deepEqual(planMigrations(status, "0030"), [
    { tag: "0028_notify_channels", expectations: "2026-12-notify-channels.json" },
    { tag: "0029_club_content_reports", expectations: "2026-12-club-content-reports.json" },
    { tag: "0030_player_identities", expectations: "2026-12-player-identities.json" },
  ]);
});

test("plan: the Marketplace's run to 0035 (0031 to 0035 pending, renumbered on merge) finds each one's own expectations file", () => {
  const status = ["applied  0030_player_identities", "pending  0031_marketplace", "pending  0032_market_notices", "pending  0033_market_after_review", "pending  0034_market_forget_photos", "pending  0035_market_security_review"].join("\n");
  assert.deepEqual(planMigrations(status, "0035"), [
    { tag: "0031_marketplace", expectations: "2026-12-marketplace.json" },
    { tag: "0032_market_notices", expectations: "2026-12-market-notices.json" },
    { tag: "0033_market_after_review", expectations: "2026-12-market-after-review.json" },
    { tag: "0034_market_forget_photos", expectations: "2026-12-market-forget-photos.json" },
    { tag: "0035_market_security_review", expectations: "2026-12-market-security-review.json" },
  ]);
});

test("plan: new clubs (0036) after the Marketplace already on production finds its own expectations file", () => {
  const status = ["applied  0034_market_forget_photos", "applied  0035_market_security_review", "pending  0036_club_onboardings"].join("\n");
  assert.deepEqual(planMigrations(status, "0036"), [{ tag: "0036_club_onboardings", expectations: "2026-12-club-onboardings.json" }]);
});

test("plan: Community across clubs (0038) finds its own expectations file", () => {
  const status = ["applied  0036_club_onboardings", "pending  0038_social_post_visibility"].join("\n");
  assert.deepEqual(planMigrations(status, "0038"), [{ tag: "0038_social_post_visibility", expectations: "2026-12-social-post-visibility.json" }]);
});

test("plan: nothing pending is an empty plan; an unknown --to and a migration without expectations fail", () => {
  assert.deepEqual(planMigrations("applied  0029_club_content_reports", "0029"), []);
  assert.throws(() => planMigrations("applied  0029_club_content_reports", "0099"), /No migration 0099/);
  assert.throws(() => planMigrations("pending  0030_no_such_expectations", "0030"), /No data guard expectations file for: 0030_no_such_expectations/);
});

test("plan via run reads a status file", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "rb-"));
  const f = path.join(dir, "s.txt");
  writeFileSync(f, "applied  0028_notify_channels\npending  0029_club_content_reports\n");
  const lines = [];
  assert.equal(await run(["plan", "--to", "0029", "--status-file", f], {}, { out: (s) => lines.push(s) }), 0);
  assert.deepEqual(lines, ["0029_club_content_reports\t2026-12-club-content-reports.json"]);
});

test("restore point: dry run says what it would do and creates nothing", async () => {
  const { fetchImpl, calls } = mockNeon({ branches: [{ id: "br-prod", name: "main", primary: true }] });
  const r = await createRestorePoint({ ...base, fetchImpl, name: "restore-0029" });
  assert.deepEqual(r, { created: false, name: "restore-0029", parentId: "br-prod", parentName: "main" });
  assert.ok(calls.every((c) => c.method === "GET"));
});

test("restore point: apply makes a branch of production's branch with no endpoints", async () => {
  const { fetchImpl, calls } = mockNeon();
  const r = await createRestorePoint({ ...base, fetchImpl, name: "restore-0029", apply: true });
  assert.equal(r.created, true);
  assert.equal(r.id, "br-new");
  const posts = calls.filter((c) => c.method === "POST");
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].body, { branch: { name: "restore-0029", parent_id: "br-prod" } });
  assert.ok(!("endpoints" in posts[0].body));
  assert.ok(!calls.some((c) => c.path.endsWith("/connection_uri")));
});

test("restore point: bad names, an existing name and an unknown production are refused before anything is created", async () => {
  for (const bad of ["rehearsal-1", "restore-", "restore-UPPER", "restore-a_b", "restore-" + "a".repeat(41), "main", "restore-0029; x"]) {
    const { fetchImpl, calls } = mockNeon();
    await assert.rejects(createRestorePoint({ ...base, fetchImpl, name: bad, apply: true }), /must be named restore-/, bad);
    assert.equal(calls.length, 0);
  }
  await createRestorePoint({ ...base, fetchImpl: mockNeon().fetchImpl, name: "restore-" + "a".repeat(40) });
  const exists = mockNeon({ branches: [{ id: "br-9", name: "restore-0029" }] });
  await assert.rejects(createRestorePoint({ ...base, fetchImpl: exists.fetchImpl, name: "restore-0029", apply: true }), /already exists/);
  assert.ok(!exists.calls.some((c) => c.method === "POST"));
  const none = mockNeon({ endpoints: [{ id: "ep-other", branch_id: "br-x" }] });
  await assert.rejects(createRestorePoint({ ...base, fetchImpl: none.fetchImpl, name: "restore-0029", apply: true }), /No endpoint matches/);
  assert.ok(!none.calls.some((c) => c.method === "POST"));
});

test("restore point via run: dry run by default, --apply creates, output has no secret", async () => {
  const lines = [];
  const dry = mockNeon();
  assert.equal(await run(["restore-point", "--name", "restore-0029"], env, { fetchImpl: dry.fetchImpl, out: (s) => lines.push(s), sleep: noSleep }), 0);
  assert.match(lines[0], /^Dry run: would create restore point restore-0029/);
  assert.ok(!dry.calls.some((c) => c.method === "POST"));
  const real = mockNeon();
  assert.equal(await run(["restore-point", "--name", "restore-0029", "--apply"], env, { fetchImpl: real.fetchImpl, out: (s) => lines.push(s), sleep: noSleep }), 0);
  assert.match(lines[1], /^Created restore point restore-0029 \(br-new\)/);
  assert.ok(!lines.join("\n").includes("s3cret"));
  assert.equal(await run(["restore-point", "--name", "nope", "--apply"], env, { fetchImpl: mockNeon().fetchImpl, out: (s) => lines.push(s), sleep: noSleep }), 1);
});

test("restore point: a 5xx on the POST is not retried; the error says whether the branch exists after all", async () => {
  for (const [exists, re] of [[false, /does not exist/], [true, /DOES exist now \(br-late\)/]]) {
    const { fetchImpl, calls } = mockNeon();
    let posted = false;
    const wrapped = async (url, init = {}) => {
      if ((init.method ?? "GET") === "POST") {
        posted = true;
        calls.push({ method: "POST", path: new URL(url).pathname });
        return new Response(JSON.stringify({ message: "gateway timeout" }), { status: 504 });
      }
      if (posted && exists && new URL(url).pathname.endsWith("/branches")) return Response.json({ branches: [{ id: "br-late", name: "restore-0029" }] });
      return fetchImpl(url, init);
    };
    await assert.rejects(createRestorePoint({ ...base, fetchImpl: wrapped, name: "restore-0029", apply: true }), (err) => {
      assert.match(err.message, /504: gateway timeout/);
      assert.match(err.message, re);
      return true;
    });
    assert.equal(calls.filter((c) => c.method === "POST").length, 1);
  }
});

test("restore point: a 423 (project busy) on the POST is still retried", async () => {
  const { fetchImpl, calls } = mockNeon({ failures: { "POST /api/v2/projects/proj-1/branches": [423] } });
  const r = await createRestorePoint({ ...base, fetchImpl, name: "restore-0029", apply: true });
  assert.equal(r.created, true);
  assert.equal(calls.filter((c) => c.method === "POST").length, 2);
});
