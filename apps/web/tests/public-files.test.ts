// Unit U17 (8.4): file names under public/ have no spaces. A space becomes
// %20 in URLs, which breaks in emails, native web views and CSS url().
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { REDIRECTS } from "../lib/redirects.ts";

const WEB = new URL("..", import.meta.url).pathname;
const PUBLIC = join(WEB, "public");

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) files(full, out);
    else out.push(relative(PUBLIC, full));
  }
  return out;
}

// Emails already sent point at this URL (CLUB_EMAIL_LOGO_PATH in lib/constants.ts),
// so the file cannot be renamed without breaking the logo in every one of them.
const LEGACY_EMAIL_LOGO = new Set(["uploads/Three wolves logo.png"]);

test("public/ has no file or folder names with spaces", () => {
  const offenders = files(PUBLIC).filter((f) => /\s/.test(f) && !LEGACY_EMAIL_LOGO.has(f));
  assert.deepEqual(offenders, []);
});

test("the legacy email logo is still on disk, so its allowance is not stale", () => {
  assert.ok(files(PUBLIC).includes("uploads/Three wolves logo.png"));
});

test("the old logo URL redirects to the renamed file, for tenant themes saved before the rename", () => {
  const r = REDIRECTS.find((x) => x.source === "/uploads/Three%20wolves%20logo%20transparent.svg");
  assert.ok(r, "redirect exists");
  assert.equal(r.destination, "/uploads/three-wolves-logo-transparent.svg");
});
