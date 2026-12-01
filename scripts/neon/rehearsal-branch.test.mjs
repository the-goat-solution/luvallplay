// Rehearsal branch helper (store launch U20). The Neon API is a mock: nothing
// here reaches a real service.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createBranch, deleteBranchByName, directUri, planMigrations, rehearsalName, run } from "./rehearsal-branch.mjs";

const SECRET_URI = "postgresql://owner:s3cret@ep-copy-1-pooler.ap-southeast-2.aws.neon.tech/neondb?sslmode=require";
const env = { NEON_API_KEY: "k", NEON_PROJECT_ID: "proj-1" };

function mockNeon({ branches = [{ id: "br-main", name: "main", primary: true }], createStatus = 201, deleteStatus = 200, uri = SECRET_URI } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? "GET";
    const u = new URL(url);
    calls.push({ method, path: u.pathname, body: init.body ? JSON.parse(init.body) : undefined, auth: init.headers?.Authorization });
    if (method === "GET") return Response.json({ branches });
    if (method === "POST") {
      if (createStatus !== 201) return new Response("no", { status: createStatus });
      return Response.json({ branch: { id: "br-new", name: "x" }, connection_uris: [{ connection_uri: uri }] }, { status: 201 });
    }
    if (method === "DELETE") return new Response("{}", { status: deleteStatus });
    return new Response("nope", { status: 404 });
  };
  return { fetchImpl, calls };
}

test("name: rehearsal-<to>-<run id>, nothing odd in it", () => {
  assert.equal(rehearsalName("0029", 123456), "rehearsal-0029-123456");
  assert.equal(rehearsalName("00 29;", "1/2"), "rehearsal-0029-12");
});

test("create copies the primary branch with a read-write endpoint and returns the DIRECT uri", async () => {
  const { fetchImpl, calls } = mockNeon();
  const b = await createBranch({ fetchImpl, key: "k", project: "proj-1", name: "rehearsal-0029-1" });
  assert.equal(b.id, "br-new");
  assert.ok(!b.uri.includes("-pooler"));
  assert.match(b.uri, /ep-copy-1\.ap-southeast-2/);
  const post = calls.find((c) => c.method === "POST");
  assert.equal(post.path, "/api/v2/projects/proj-1/branches");
  assert.equal(post.body.branch.parent_id, "br-main");
  assert.equal(post.body.branch.name, "rehearsal-0029-1");
  assert.deepEqual(post.body.endpoints, [{ type: "read_write" }]);
  assert.ok(calls.every((c) => c.auth === "Bearer k"));
});

test("create refuses names that are not rehearsal-*, an existing name, and no primary", async () => {
  await assert.rejects(createBranch({ fetchImpl: mockNeon().fetchImpl, key: "k", project: "p", name: "main" }), /rehearsal-/);
  const dup = mockNeon({ branches: [{ id: "a", name: "rehearsal-x-1" }, { id: "m", name: "main", primary: true }] });
  await assert.rejects(createBranch({ fetchImpl: dup.fetchImpl, key: "k", project: "p", name: "rehearsal-x-1" }), /already exists/);
  const none = mockNeon({ branches: [{ id: "a", name: "foo" }] });
  await assert.rejects(createBranch({ fetchImpl: none.fetchImpl, key: "k", project: "p", name: "rehearsal-x-2" }), /primary/);
});

test("a copy whose host is a production host is deleted and refused", async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? "GET";
    calls.push(method);
    if (method === "GET") {
      const created = calls.includes("POST");
      return Response.json({ branches: [{ id: "br-main", name: "main", primary: true }, ...(created ? [{ id: "br-new", name: "rehearsal-x-1" }] : [])] });
    }
    if (method === "POST") return Response.json({ branch: { id: "br-new" }, connection_uris: [{ connection_uri: SECRET_URI }] }, { status: 201 });
    return new Response("{}");
  };
  await assert.rejects(createBranch({ fetchImpl, key: "k", project: "p", name: "rehearsal-x-1", productionHosts: ["ep-copy-1.ap-southeast-2.aws.neon.tech"] }), /production host/);
  assert.ok(calls.includes("DELETE"));
});

test("directUri needs a uri", () => {
  assert.throws(() => directUri({ connection_uris: [] }), /no connection string/);
});

test("delete removes the named rehearsal branch, and a missing one is fine", async () => {
  const m = mockNeon({ branches: [{ id: "br-r", name: "rehearsal-0029-1" }] });
  assert.equal(await deleteBranchByName({ fetchImpl: m.fetchImpl, key: "k", project: "p", name: "rehearsal-0029-1" }), true);
  assert.deepEqual(m.calls.filter((c) => c.method === "DELETE").map((c) => c.path), ["/api/v2/projects/p/branches/br-r"]);
  const none = mockNeon({ branches: [] });
  assert.equal(await deleteBranchByName({ fetchImpl: none.fetchImpl, key: "k", project: "p", name: "rehearsal-0029-1" }), false);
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
  const failing = mockNeon({ createStatus: 500 });
  const dir = mkdtempSync(path.join(tmpdir(), "rb-"));
  const file = path.join(dir, "uri");
  assert.equal(await run(["create", "--name", "rehearsal-0029-9", "--uri-file", file], env, { fetchImpl: failing.fetchImpl, out }), 1);
  const del = mockNeon({ branches: [{ id: "br-r", name: "rehearsal-0029-9" }] });
  assert.equal(await run(["delete", "--name", "rehearsal-0029-9"], env, { fetchImpl: del.fetchImpl, out }), 0);
  assert.equal(del.calls.filter((c) => c.method === "DELETE").length, 1);
  assert.doesNotMatch(lines.join("\n"), /s3cret|neon\.tech/);
});

test("run create writes the uri to a private file and prints no secret", async () => {
  const lines = [];
  const dir = mkdtempSync(path.join(tmpdir(), "rb-"));
  const file = path.join(dir, "uri");
  const { fetchImpl } = mockNeon();
  assert.equal(await run(["create", "--name", "rehearsal-0029-2", "--uri-file", file], env, { fetchImpl, out: (s) => lines.push(s) }), 0);
  assert.match(readFileSync(file, "utf8"), /^postgresql:\/\/owner:s3cret@ep-copy-1\./);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.doesNotMatch(lines.join("\n"), /s3cret|neon\.tech/);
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
