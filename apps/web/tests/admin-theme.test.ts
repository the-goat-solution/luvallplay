// Track A step A3: the admin wears the club's colours and logo (lib/admin-theme.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { adminThemeOf, loginThemeOf } from "../lib/admin-theme.ts";

const WEB = new URL("..", import.meta.url).pathname;

test("Three Wolves' admin takes Three Wolves' navy, bronze and logo", () => {
  const t = adminThemeOf(null, "three-wolves");
  assert.deepEqual(t.vars, { "--primary": "#184467", "--on-primary": "#ffffff", "--accent": "#C4892A", "--on-accent": "#0d1b26", "--focus": "#1e5a8a" });
  assert.equal(t.logoUrl, "/uploads/three-wolves-logo-transparent.svg");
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

// W7 7.6: the sign-in page wears the club's colours and name, with no club typed into the page.
test("sign-in: Three Wolves keeps the navy, cream and bronze it has today; another club takes its own", () => {
  const tw = loginThemeOf(null, "three-wolves");
  assert.deepEqual(tw.vars, { "--navy-dark": "#0e2c3f", "--navy-mid": "#1e5a8a", "--navy": "#184467", "--cream": "#fcfbf2", "--bronze-light": "#e2ae60" });
  assert.equal(tw.themeColor, "#0e2c3f");
  assert.equal(tw.logoUrl, adminThemeOf(null, "three-wolves").logoUrl, "the same logo the admin shows");
  const kea = loginThemeOf({ scheme: "sunset-smash" }, "kea-shuttlers");
  assert.notEqual(kea.vars["--navy-dark"], tw.vars["--navy-dark"]);
  assert.equal(kea.logoUrl, null);
  const unsafe = loginThemeOf({ light: { primary: "url(javascript:x)" } }, "kea-shuttlers");
  assert.ok(Object.values(unsafe.vars).every((v) => !/javascript/.test(v)), "an unsafe value is never set");
});

test("sign-in pages: the club's name, logo and colours come from the club, not from the page", () => {
  for (const f of ["app/login/page.tsx", "app/login/details/page.tsx", "components/profile/LoginForm.tsx", "components/profile/DetailsForm.tsx"]) {
    const src = readFileSync(join(WEB, f), "utf8");
    assert.doesNotMatch(src, /Three Wolves|wolf-mark/i, `${f} types no club into the page`);
  }
});

test("the sign-in headings name the club by placeholder, and Three Wolves' own text is unchanged", async () => {
  const { translate } = await import("@luvallplay/i18n");
  const pt = (lang: "en" | "vi", key: "login_title" | "details_title", vars: { clubName: string }) => translate("profile", lang, key, vars);
  assert.equal(pt("en", "login_title", { clubName: "Three Wolves" }), "Sign in to Three Wolves");
  assert.equal(pt("vi", "details_title", { clubName: "Three Wolves" }), "Chào mừng đến Three Wolves");
  assert.equal(pt("en", "login_title", { clubName: "Kea Shuttlers" }), "Sign in to Kea Shuttlers");
  const src = readFileSync(join(WEB, "../../packages/i18n/src/profile.ts"), "utf8");
  assert.doesNotMatch(src, /(login_title|details_title): "[^"]*Three Wolves/);
});
