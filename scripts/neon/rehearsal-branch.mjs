// Production migration rehearsal helper (store launch U20). Used by
// .github/workflows/db-migrate-production.yml; nothing here runs on its own.
//
//   node scripts/neon/rehearsal-branch.mjs create --name rehearsal-0029-123 --uri-file /tmp/uri
//        Creates a Neon branch (a copy of the primary/production branch with its
//        own read-write endpoint) and writes its DIRECT connection string to
//        --uri-file (mode 600). The string is never printed. Prints the branch id.
//   node scripts/neon/rehearsal-branch.mjs delete --name rehearsal-0029-123
//        Deletes that branch if it exists; a missing branch is fine. Only names
//        starting rehearsal- are ever deleted, never a protected branch.
//   node scripts/neon/rehearsal-branch.mjs plan --to 0029 --status-file status.txt
//        Reads `migrate.mjs --status` output and prints, one per line, the
//        pending migrations up to --to as "<tag><TAB><expectations file>".
//        Fails when a pending migration has no expectations file (no guessing).
//
// Env: NEON_API_KEY, NEON_PROJECT_ID; optional PRODUCTION_DATABASE_HOSTS (a
// comma list: create refuses a branch whose host is one of them).

import { chmodSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isProtected } from "./branches.mjs";

const API = "https://console.neon.tech/api/v2";
export const REHEARSAL_PREFIX = "rehearsal-";

/** Expectations whose description does not name the migration tag. */
const EXPECTATION_OVERRIDES = {
  "0021_club_plan_ids": "2026-11-a2-club-plan-ids.json",
  "0022_players_contact_sealed": "2026-11-pii-phone-sealed.json",
};

const here = path.dirname(fileURLToPath(import.meta.url));
export const EXPECTATIONS_DIR = path.resolve(here, "../../apps/web/scripts/data-guard/expectations");

async function api(fetchImpl, key, method, route, body) {
  const res = await fetchImpl(`${API}${route}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) throw new Error(`${method} ${route.replace(/\?.*/, "")} -> ${res.status}`);
  return res.json();
}

export function rehearsalName(to, runId) {
  return `${REHEARSAL_PREFIX}${String(to).replace(/[^A-Za-z0-9_-]/g, "")}-${String(runId).replace(/[^A-Za-z0-9_-]/g, "")}`;
}

/** The host of a connection string, lower case ("" when it cannot be read). */
export function hostOf(uri) {
  try {
    return new URL(uri).hostname.toLowerCase();
  } catch {
    return "";
  }
}

const bare = (host) => host.split(".")[0].replace(/-pooler$/, "");

/** The direct (not pooled) connection string of a created branch, or throws. */
export function directUri(created) {
  const uris = (created?.connection_uris ?? []).map((u) => u?.connection_uri).filter(Boolean);
  if (!uris.length) throw new Error("Neon returned no connection string for the new branch.");
  const u = new URL(uris[0]);
  u.hostname = u.hostname.replace("-pooler", "");
  return u.toString();
}

/** Creates the copy. Returns { id, name, uri }. */
export async function createBranch({ fetchImpl = fetch, key, project, name, productionHosts = [] }) {
  if (!name.startsWith(REHEARSAL_PREFIX)) throw new Error(`A rehearsal branch must be named ${REHEARSAL_PREFIX}*.`);
  const pid = encodeURIComponent(project);
  const { branches } = await api(fetchImpl, key, "GET", `/projects/${pid}/branches`);
  if ((branches ?? []).some((b) => b.name === name)) throw new Error(`A branch named ${name} already exists.`);
  const parent = (branches ?? []).find((b) => b.primary || b.default);
  if (!parent) throw new Error("No primary branch found to copy.");
  const created = await api(fetchImpl, key, "POST", `/projects/${pid}/branches`, {
    branch: { name, parent_id: parent.id },
    endpoints: [{ type: "read_write" }],
  });
  const id = created?.branch?.id;
  if (!id) throw new Error("Neon did not return the new branch.");
  const uri = directUri(created);
  const host = bare(hostOf(uri));
  if (productionHosts.map((h) => bare(h.trim().toLowerCase())).filter(Boolean).includes(host)) {
    // Never hand the workflow production's own address as "the copy".
    await deleteBranchByName({ fetchImpl, key, project, name });
    throw new Error("The new branch's host is a production host; it was deleted and nothing was rehearsed.");
  }
  return { id, name, uri };
}

/** Deletes a rehearsal branch by name. Returns true when one was deleted, false when none existed. */
export async function deleteBranchByName({ fetchImpl = fetch, key, project, name }) {
  if (!name.startsWith(REHEARSAL_PREFIX)) throw new Error(`Only ${REHEARSAL_PREFIX}* branches are deleted here.`);
  const pid = encodeURIComponent(project);
  const { branches } = await api(fetchImpl, key, "GET", `/projects/${pid}/branches`);
  const found = (branches ?? []).find((b) => b.name === name);
  if (!found) return false;
  if (isProtected(found)) throw new Error(`${name} is protected; not deleting it.`);
  await api(fetchImpl, key, "DELETE", `/projects/${pid}/branches/${encodeURIComponent(found.id)}`);
  return true;
}

/** tag -> expectations file name (not the .production one: a copy has no live traffic). */
export function expectationsByTag(dir = EXPECTATIONS_DIR) {
  const files = readdirSync(dir).filter((f) => f.endsWith(".json") && !f.endsWith(".production.json"));
  const map = new Map(Object.entries(EXPECTATION_OVERRIDES));
  for (const f of files) {
    const description = JSON.parse(readFileSync(path.join(dir, f), "utf8")).description ?? "";
    for (const m of description.matchAll(/\b(\d{4}_[a-z0-9_]+)\b/g)) {
      if (!map.has(m[1])) map.set(m[1], f);
    }
  }
  return map;
}

/** Pending migrations up to and including `to`, each with its expectations file. Throws when one has none. */
export function planMigrations(statusText, to, dir = EXPECTATIONS_DIR) {
  const rows = statusText
    .split("\n")
    .map((l) => l.trim().match(/^(applied|pending)\s+(\d{4}_\S+)$/))
    .filter(Boolean)
    .map((m) => ({ state: m[1], tag: m[2] }));
  const at = rows.findIndex((r) => r.tag.startsWith(`${to}_`) || r.tag === to);
  if (at === -1) throw new Error(`No migration ${to} in the status list.`);
  const pending = rows.slice(0, at + 1).filter((r) => r.state === "pending");
  const map = expectationsByTag(dir);
  const missing = pending.filter((r) => !map.has(r.tag)).map((r) => r.tag);
  if (missing.length) throw new Error(`No data guard expectations file for: ${missing.join(", ")}. Add one before rehearsing.`);
  return pending.map((r) => ({ tag: r.tag, expectations: map.get(r.tag) }));
}

function arg(argv, name) {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? undefined : argv[i + 1];
}

/** Returns the exit code. */
export async function run(argv, env, { fetchImpl = fetch, out = console.log } = {}) {
  const [cmd] = argv;
  try {
    if (cmd === "plan") {
      const to = arg(argv, "to");
      const file = arg(argv, "status-file");
      if (!to || !file) throw new Error("Usage: plan --to <number> --status-file <file>");
      for (const p of planMigrations(readFileSync(file, "utf8"), to)) out(`${p.tag}\t${p.expectations}`);
      return 0;
    }
    const key = env.NEON_API_KEY;
    const project = env.NEON_PROJECT_ID;
    if (!key || !project) {
      out("NEON_API_KEY and NEON_PROJECT_ID are required.");
      return 2;
    }
    const name = arg(argv, "name");
    if (!name) throw new Error("--name is required.");
    if (cmd === "create") {
      const file = arg(argv, "uri-file");
      if (!file) throw new Error("--uri-file is required.");
      const productionHosts = (env.PRODUCTION_DATABASE_HOSTS ?? "").split(",");
      const b = await createBranch({ fetchImpl, key, project, name, productionHosts });
      writeFileSync(file, b.uri, { mode: 0o600 });
      chmodSync(file, 0o600);
      out(`Created ${b.name} (${b.id}).`);
      return 0;
    }
    if (cmd === "delete") {
      const gone = await deleteBranchByName({ fetchImpl, key, project, name });
      out(gone ? `Deleted ${name}.` : `${name} does not exist; nothing to delete.`);
      return 0;
    }
    throw new Error("Usage: rehearsal-branch.mjs <create|delete|plan> …");
  } catch (err) {
    out(`rehearsal-branch: ${err.message}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await run(process.argv.slice(2), process.env);
}
