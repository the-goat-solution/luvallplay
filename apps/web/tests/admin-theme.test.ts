// Track A step A3: the admin wears the club's colours and logo (lib/admin-theme.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { adminThemeOf } from "../lib/admin-theme.ts";

const WEB = new URL("..", import.meta.url).pathname;

test("Three Wolves' admin takes Three Wolves' navy, bronze and logo", () => {
  const t = adminThemeOf(null, "three-wolves");
  assert.deepEqual(t.vars, { "--primary": "#184467", "--on-primary": "#ffffff", "--accent": "#C4892A", "--on-accent": "#0d1b26", "--focus": "#1e5a8a" });
  assert.equal(t.logoUrl, "/uploads/Three%20wolves%20logo%20transparent.svg");
});

test("another club takes its own scheme or imported brand, and never Three Wolves'", () => {
  const sunset = adminThemeOf({ scheme: "sunset-smash", logoUrl: "https://kea.example/logo.svg" }, "kea-shuttlers");
  assert.equal(sunset.vars["--primary"], "#c2410c");
  assert.equal(sunset.logoUrl, "https://kea.example/logo.svg");
  const plain = adminThemeOf(null, "kea-shuttlers");
  assert.equal(plain.vars["--primary"], "#0e6b4f", "no theme stored: Luvallplay's Court Green");
  assert.equal(plain.logoUrl, null, "no logo stored: the club's name alone");
  const imported = adminThemeOf({ light: { primary: "#123456", accent: "url(javascript:x)" } }, "kea-shuttlers");
  assert.equal(imported.vars["--primary"], "#123456");
  assert.notEqual(imported.vars["--accent"], "url(javascript:x)", "an unsafe value is never set");
});

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) files(full, out);
    else if (/\.(css|tsx?)$/.test(name)) out.push(full);
  }
  return out;
}

test("the admin's navy is only ever a fallback for the club's colour", () => {
  const offenders: string[] = [];
  for (const file of [...files(join(WEB, "app/admin")), ...files(join(WEB, "components/admin"))]) {
    readFileSync(file, "utf8").split("\n").forEach((line, i) => {
      // The finance page's body text (--ink) stays the admin's dark ink.
      if (/--ink:\s*#1a2a4a/.test(line)) return;
      const bare = line.replace(/var\(--[a-z-]+,\s*#1a2a4a\)/gi, "");
      if (/#1a2a4a/i.test(bare)) offenders.push(`${relative(WEB, file)}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(offenders, [], "use var(--primary, #1a2a4a) (or --focus, --on-primary): the club's colour, today's navy as the fallback");
});
