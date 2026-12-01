// Production migration rehearsal helper (store launch U20). Used by
// .github/workflows/db-migrate-production.yml; nothing here runs on its own.
//
//   node scripts/neon/rehearsal-branch.mjs create --name rehearsal-0029-123-1 --uri-file /tmp/uri
//        Creates a Neon branch as a copy of production's branch (the branch
//        that owns production's endpoint) with its own read-write endpoint, and
//        writes its DIRECT connection string, for production's own role and
//        database, to --uri-file (mode 600). The string is never printed.
//   node scripts/neon/rehearsal-branch.mjs delete --name rehearsal-0029-123-1
//        Deletes that branch if it exists; a missing branch is fine. Only names
//        starting rehearsal- are ever deleted, never a protected branch.
//   node scripts/neon/rehearsal-branch.mjs plan --to 0029 --status-file status.txt
//        Reads `migrate.mjs --status` output and prints, one per line, the
//        pending migrations up to --to as "<tag><TAB><expectations file>".
//        Fails when a pending migration has no expectations file (no guessing).
//   node scripts/neon/rehearsal-branch.mjs restore-point --name restore-0029 [--apply]
//        A restore point: a branch of production's branch at the current point
//        in time, with NO compute endpoint (it costs nothing while it sits there;
//        add one in Neon only when you need to read it). Without --apply it only
//        says what it would do. Refuses a name that already exists. Names must be
//        restore-[a-z0-9-]{1,40}. The weekly housekeeping removes restore-*
//        branches after 7 days unless the name contains "keep".
//
// Env: NEON_API_KEY, NEON_PROJECT_ID, PRODUCTION_DATABASE_HOSTS (production's
// endpoint host: its first label is the endpoint id whose branch is copied, and
// create refuses a copy whose host is one of them). The role and database come
// from PRODUCTION_DATABASE_URL (read only for its user and database name, never
// printed), else NEON_ROLE_NAME / NEON_DATABASE_NAME, else neondb_owner / neondb.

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

const RETRY_TRIES = 5;
const retryable = (status) => status === 423 || status >= 500;
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A Neon call. Retries 423 (project busy) and 5xx with a doubling wait (2s, 4s, ...). */
async function api(fetchImpl, key, method, route, body, sleep = defaultSleep, retry5xx = true) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetchImpl(`${API}${route}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (res.ok) return res.json();
    if ((retry5xx ? retryable(res.status) : res.status === 423) && attempt < RETRY_TRIES) {
      await sleep(2000 * 2 ** (attempt - 1));
      continue;
    }
    let detail = "";
    try {
      const j = JSON.parse(await res.text());
      if (typeof j?.message === "string") detail = `: ${j.message}`;
    } catch {
      /* no JSON body */
    }
    throw new Error(`${method} ${route.replace(/\?.*/, "")} -> ${res.status}${detail}`);
  }
}

/** The role and database the copy is made for: production's own, else NEON_ROLE_NAME / NEON_DATABASE_NAME, else the defaults. */
export function roleAndDatabase(env) {
  const raw = env.PRODUCTION_DATABASE_URL;
  if (raw) {
    try {
      const u = new URL(raw);
      const role = decodeURIComponent(u.username);
      const database = decodeURIComponent(u.pathname.replace(/^\//, ""));
      if (role && database) return { role, database, source: "PRODUCTION_DATABASE_URL" };
    } catch {
      /* fall through */
    }
  }
  if (env.NEON_ROLE_NAME || env.NEON_DATABASE_NAME) {
    return { role: env.NEON_ROLE_NAME || "neondb_owner", database: env.NEON_DATABASE_NAME || "neondb", source: "NEON_ROLE_NAME / NEON_DATABASE_NAME" };
  }
  return { role: "neondb_owner", database: "neondb", source: "defaults (neondb_owner, neondb)" };
}

export function rehearsalName(to, runId, attempt = "") {
  const clean = (v) => String(v).replace(/[^A-Za-z0-9_-]/g, "");
  return `${REHEARSAL_PREFIX}${clean(to)}-${clean(runId)}${attempt === "" ? "" : `-${clean(attempt)}`}`;
}

/** The host of a connection string, lower case ("" when it cannot be read). */
export function hostOf(uri) {
  try {
    return new URL(uri).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** The endpoint id in a host name: its first label without -pooler. */
const bare = (host) => host.split(".")[0].replace(/-pooler$/, "");

/** A connection string with the pooler removed from its host. */
export function directUri(uri) {
  if (!uri) throw new Error("Neon returned no connection string for the new branch.");
  const u = new URL(uri);
  u.hostname = u.hostname.replace("-pooler", "");
  return u.toString();
}

/** Deletes a rehearsal branch by name. Returns true when one was deleted, false when none existed. */
export async function deleteBranchByName({ fetchImpl = fetch, key, project, name, sleep }) {
  if (!name.startsWith(REHEARSAL_PREFIX)) throw new Error(`Only ${REHEARSAL_PREFIX}* branches are deleted here.`);
  const pid = encodeURIComponent(project);
  const { branches } = await api(fetchImpl, key, "GET", `/projects/${pid}/branches`, undefined, sleep);
  const found = (branches ?? []).find((b) => b.name === name);
  if (!found) return false;
  if (isProtected(found)) throw new Error(`${name} is protected; not deleting it.`);
  await api(fetchImpl, key, "DELETE", `/projects/${pid}/branches/${encodeURIComponent(found.id)}`, undefined, sleep);
  return true;
}

/**
 * Creates the copy of the branch that production's endpoint belongs to, for the
 * role and database production uses. Returns { id, name, uri, role, source }.
 */
export async function createBranch({ fetchImpl = fetch, key, project, name, productionHosts = [], role, database, source = "", sleep }) {
  if (!name.startsWith(REHEARSAL_PREFIX)) throw new Error(`A rehearsal branch must be named ${REHEARSAL_PREFIX}*.`);
  const pid = encodeURIComponent(project);
  const prodNames = productionHosts.map((h) => bare(h.trim().toLowerCase())).filter(Boolean);
  if (!prodNames.length) throw new Error("PRODUCTION_DATABASE_HOSTS is needed to find production's branch.");
  const { branches } = await api(fetchImpl, key, "GET", `/projects/${pid}/branches`, undefined, sleep);
  if ((branches ?? []).some((b) => b.name === name)) throw new Error(`A branch named ${name} already exists.`);
  const { endpoints } = await api(fetchImpl, key, "GET", `/projects/${pid}/endpoints`, undefined, sleep);
  const prod = (endpoints ?? []).find((e) => prodNames.includes(String(e.id ?? "").toLowerCase()));
  if (!prod?.branch_id) throw new Error("No endpoint matches PRODUCTION_DATABASE_HOSTS; cannot tell which branch is production.");
  const created = await api(fetchImpl, key, "POST", `/projects/${pid}/branches`, { branch: { name, parent_id: prod.branch_id }, endpoints: [{ type: "read_write" }] }, sleep);
  const id = created?.branch?.id;
  if (!id) throw new Error("Neon did not return the new branch.");
  try {
    const q = new URLSearchParams({ branch_id: id, database_name: database, role_name: role });
    const c = await api(fetchImpl, key, "GET", `/projects/${pid}/connection_uri?${q}`, undefined, sleep);
    const uri = directUri(c?.uri);
    if (prodNames.includes(bare(hostOf(uri)))) throw new Error("The new branch's host is a production host; it was deleted and nothing was rehearsed.");
    return { id, name, uri, role, source };
  } catch (err) {
    // Do not leave a half-made copy behind.
    await deleteBranchByName({ fetchImpl, key, project, name, sleep }).catch(() => {});
    throw err;
  }
}

export const RESTORE_NAME = /^restore-[a-z0-9-]{1,40}$/;

/** The branch that owns production's endpoint: { id, endpointId }. Throws when none matches. */
async function findProductionBranch({ fetchImpl, key, pid, productionHosts, sleep }) {
  const prodNames = productionHosts.map((h) => bare(h.trim().toLowerCase())).filter(Boolean);
  if (!prodNames.length) throw new Error("PRODUCTION_DATABASE_HOSTS is needed to find production's branch.");
  const { endpoints } = await api(fetchImpl, key, "GET", `/projects/${pid}/endpoints`, undefined, sleep);
  const prod = (endpoints ?? []).find((e) => prodNames.includes(String(e.id ?? "").toLowerCase()));
  if (!prod?.branch_id) throw new Error("No endpoint matches PRODUCTION_DATABASE_HOSTS; cannot tell which branch is production.");
  return { id: prod.branch_id, endpointId: prod.id };
}

/**
 * A restore point: a branch of production's branch, now, with no compute
 * endpoint. Without `apply` nothing is created. Returns { created, name, parentId, parentName, id? }.
 */
export async function createRestorePoint({ fetchImpl = fetch, key, project, name, productionHosts = [], apply = false, sleep }) {
  if (!RESTORE_NAME.test(String(name))) throw new Error("A restore point must be named restore-<letters, digits, dashes> (at most 40 after restore-).");
  const pid = encodeURIComponent(project);
  const { branches } = await api(fetchImpl, key, "GET", `/projects/${pid}/branches`, undefined, sleep);
  if ((branches ?? []).some((b) => b.name === name)) throw new Error(`A branch named ${name} already exists.`);
  const parent = await findProductionBranch({ fetchImpl, key, pid, productionHosts, sleep });
  const parentName = (branches ?? []).find((b) => b.id === parent.id)?.name ?? parent.id;
  if (!apply) return { created: false, name, parentId: parent.id, parentName };
  // No "endpoints" key: Neon makes the branch without a compute endpoint.
  // The POST is not retried on a 5xx (only on 423, which Neon sends before it starts): a retry could make a second branch.
  let id;
  try {
    const made = await api(fetchImpl, key, "POST", `/projects/${pid}/branches`, { branch: { name, parent_id: parent.id } }, sleep, false);
    id = made?.branch?.id;
    if (!id) throw new Error("Neon did not return the new branch.");
  } catch (err) {
    // Say whether the branch exists after all, so nobody has to guess.
    let found = "could not check whether it exists; look in the Neon console";
    try {
      const again = await api(fetchImpl, key, "GET", `/projects/${pid}/branches`, undefined, sleep);
      const hit = (again.branches ?? []).find((b) => b.name === name);
      found = hit ? `the branch ${name} DOES exist now (${hit.id}); check it in the Neon console before running this again` : `the branch ${name} does not exist`;
    } catch {
      /* keep the generic text */
    }
    throw new Error(`${err.message}; ${found}.`);
  }
  return { created: true, name, id, parentId: parent.id, parentName };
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
export async function run(argv, env, { fetchImpl = fetch, out = console.log, sleep } = {}) {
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
    if (cmd === "restore-point") {
      const productionHosts = (env.PRODUCTION_DATABASE_HOSTS ?? "").split(",");
      const r = await createRestorePoint({ fetchImpl, key, project, name, productionHosts, apply: argv.includes("--apply"), sleep });
      if (r.created) out(`Created restore point ${r.name} (${r.id}) from ${r.parentName} (${r.parentId}), now, with no compute endpoint.`);
      else out(`Dry run: would create restore point ${r.name} from ${r.parentName} (${r.parentId}), now, with no compute endpoint. Nothing was created.`);
      return 0;
    }
    if (cmd === "create") {
      const file = arg(argv, "uri-file");
      if (!file) throw new Error("--uri-file is required.");
      const productionHosts = (env.PRODUCTION_DATABASE_HOSTS ?? "").split(",");
      const { role, database, source } = roleAndDatabase(env);
      const b = await createBranch({ fetchImpl, key, project, name, productionHosts, role, database, source, sleep });
      writeFileSync(file, b.uri, { mode: 0o600 });
      chmodSync(file, 0o600);
      const pw = new URL(b.uri).password;
      if (pw) out(`::add-mask::${decodeURIComponent(pw)}`);
      out(`Created ${b.name} (${b.id}) for role ${role}, taken from ${source}.`);
      return 0;
    }
    if (cmd === "delete") {
      const gone = await deleteBranchByName({ fetchImpl, key, project, name, sleep });
      out(gone ? `Deleted ${name}.` : `${name} does not exist; nothing to delete.`);
      return 0;
    }
    throw new Error("Usage: rehearsal-branch.mjs <create|delete|plan|restore-point> …");
  } catch (err) {
    out(`rehearsal-branch: ${err.message}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await run(process.argv.slice(2), process.env);
}
