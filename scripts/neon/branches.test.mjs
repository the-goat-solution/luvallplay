// Neon branch clean-up and storage watch (W11 tasks 11.1 and 11.2). The Neon
// API is a mock: nothing here reaches a real service.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isProtected, selectStale, run, usageVerdict } from "./branches.mjs";

const NOW = Date.parse("2026-12-08T12:00:00Z");
const day = 86_400_000;
const ago = (d) => new Date(NOW - d * day).toISOString();
const br = (name, ageDays, extra = {}) => ({ id: `br-${name}`, name, created_at: ago(ageDays), primary: false, default: false, ...extra });

test("main is protected", () => {
  assert.equal(isProtected(br("main", 90)), true);
  assert.equal(isProtected(br("MAIN", 90)), true);
});

test("the primary (or default) branch is protected, whatever its name", () => {
  assert.equal(isProtected(br("production", 90, { primary: true })), true);
  assert.equal(isProtected(br("production", 90, { default: true })), true);
  assert.equal(isProtected(br("ci-looks-stale", 90, { primary: true })), true);
});

test("tw-test is protected", () => {
  assert.equal(isProtected(br("tw-test", 90)), true);
});

test("any name containing keep is protected", () => {
  assert.equal(isProtected(br("rehearsal-keep-me", 90)), true);
  assert.equal(isProtected(br("ci-KEEP", 90)), true);
  assert.equal(isProtected(br("rehearsal-1", 90)), false);
});

test("only rehearsal-*, restore-*, copy-* and ci-* older than 7 days are selected", () => {
  const branches = [
    br("rehearsal-phase-3", 8),
    br("restore-0021", 7.5),
    br("copy-x", 30),
    br("ci-123", 9),
    br("ci-new", 6),
    br("pre-0020", 90), // an owner's restore point: not a housekeeping name
    br("feature-x", 90),
    br("tw-test", 90),
    br("main", 90, { primary: true }),
    br("restore-keep-0019", 90),
    br("copy-primary", 90, { primary: true }),
  ];
  const names = selectStale(branches, NOW).map((b) => b.name).sort();
  assert.deepEqual(names, ["ci-123", "copy-x", "rehearsal-phase-3", "restore-0021"]);
});

test("a branch with no readable age is never selected", () => {
  assert.deepEqual(selectStale([{ id: "b", name: "ci-1", created_at: "garbage" }, { id: "c", name: "ci-2" }], NOW), []);
});

function mockNeon(branches, project = { synthetic_storage_size: 100 * 1024 * 1024 }) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? "GET";
    calls.push({ method, url: String(url), auth: init.headers?.Authorization });
    const u = new URL(url);
    if (method === "GET" && u.pathname.endsWith("/branches")) return Response.json({ branches });
    if (method === "GET" && /\/projects\/[^/]+$/.test(u.pathname)) return Response.json({ project });
    if (method === "DELETE") return Response.json({ branch: {} });
    return new Response("nope", { status: 404 });
  };
  return { fetchImpl, calls };
}
const env = { NEON_API_KEY: "test-key", NEON_PROJECT_ID: "proj-1" };
const sink = () => {
  const lines = [];
  return { lines, out: (s) => lines.push(s) };
};

test("dry run lists but never deletes", async () => {
  const { fetchImpl, calls } = mockNeon([br("ci-1", 10), br("main", 99, { primary: true })]);
  const { lines, out } = sink();
  const code = await run([], env, { fetchImpl, now: NOW, out });
  assert.equal(code, 0);
  assert.equal(calls.filter((c) => c.method === "DELETE").length, 0);
  assert.match(lines.join("\n"), /dry run/i);
  assert.match(lines.join("\n"), /ci-1/);
});

test("--apply deletes only the stale housekeeping branches", async () => {
  const { fetchImpl, calls } = mockNeon([br("ci-1", 10), br("restore-keep", 40), br("tw-test", 40), br("main", 99, { primary: true }), br("restore-a", 8)]);
  const { out } = sink();
  const code = await run(["--apply"], env, { fetchImpl, now: NOW, out });
  assert.equal(code, 0);
  const del = calls.filter((c) => c.method === "DELETE").map((c) => c.url);
  assert.deepEqual(del.sort(), [
    "https://console.neon.tech/api/v2/projects/proj-1/branches/br-ci-1",
    "https://console.neon.tech/api/v2/projects/proj-1/branches/br-restore-a",
  ]);
  assert.ok(calls.every((c) => c.auth === "Bearer test-key"));
});

test("no key means no call and a failure", async () => {
  const { fetchImpl, calls } = mockNeon([]);
  const { out } = sink();
  const code = await run(["--apply"], {}, { fetchImpl, now: NOW, out });
  assert.equal(code, 2);
  assert.equal(calls.length, 0);
});

test("a failed delete makes the run fail but the others still go", async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push(`${init.method ?? "GET"} ${url}`);
    if ((init.method ?? "GET") === "GET") return Response.json({ branches: [br("ci-1", 10), br("ci-2", 10)] });
    return String(url).endsWith("br-ci-1") ? new Response("boom", { status: 500 }) : Response.json({});
  };
  const { out } = sink();
  const code = await run(["--apply"], env, { fetchImpl, now: NOW, out });
  assert.equal(code, 1);
  assert.equal(calls.filter((c) => c.startsWith("DELETE")).length, 2);
});

test("usage verdict: fails at 80% of the 512 MiB Free quota", () => {
  const quota = 512 * 1024 * 1024;
  assert.equal(usageVerdict(quota * 0.79).fail, false);
  assert.equal(usageVerdict(quota * 0.8).fail, true);
  assert.equal(usageVerdict(quota).percent, 100);
});

test("--usage reports size and the 10 biggest tables, and fails at 80%", async () => {
  const quota = 512 * 1024 * 1024;
  const tables = Array.from({ length: 12 }, (_, i) => ({ name: `t${i}`, bytes: (12 - i) * 1000 }));
  for (const [size, want] of [[quota * 0.5, 0], [quota * 0.85, 1]]) {
    const { fetchImpl } = mockNeon([], { synthetic_storage_size: size });
    const { lines, out } = sink();
    const code = await run(["--usage"], env, { fetchImpl, now: NOW, out, tableSizes: async () => tables });
    assert.equal(code, want);
    const text = lines.join("\n");
    assert.match(text, /\bt0\b/);
    assert.match(text, /\bt9\b/);
    assert.doesNotMatch(text, /\bt10\b/);
  }
});

test("--usage never deletes, even with --apply", async () => {
  const { fetchImpl, calls } = mockNeon([br("ci-1", 10)]);
  const { out } = sink();
  await run(["--usage", "--apply"], env, { fetchImpl, now: NOW, out, tableSizes: async () => [] });
  assert.equal(calls.filter((c) => c.method === "DELETE").length, 0);
});
