// The look the app is given with a club and with every club it lists (lib/app-club-look.ts): a file stored as a path
// is answered at the address the app reached the server by; a full address is left as it is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appClubTheme } from "../lib/app-club-look.ts";

const origin = "https://reached.example.test";

test("Three Wolves' own logo and fonts are given at the address asked", () => {
  const theme = appClubTheme(null, "three-wolves", origin);
  assert.equal(theme.logoUrl, `${origin}/uploads/three-wolves-logo-transparent.svg`);
  assert.ok(theme.fonts.length > 0);
  for (const f of theme.fonts) assert.ok(f.src.startsWith(`${origin}/`), f.src);
});

test("a full address is kept, a club with no logo has none, and nothing else of its record goes along", () => {
  const stored = { scheme: "sunset-smash", logoUrl: "https://cdn.example.test/logo.png", directory: { listed: true, city: "Napier" } };
  const theme = appClubTheme(stored, "another-club", origin);
  assert.equal(theme.logoUrl, "https://cdn.example.test/logo.png");
  assert.deepEqual(Object.keys(theme).sort(), ["artSet", "dark", "fonts", "light", "logoUrl", "scheme"]);
  assert.equal(appClubTheme({ scheme: "sunset-smash" }, "another-club", origin).logoUrl, null);
});
