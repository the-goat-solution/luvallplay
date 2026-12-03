// A club's own font files are worn: a theme that gives them but names no font stack still leads with them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveClubTheme } from "@luvallplay/ui";

const fonts = [{ family: "Club Face", src: "https://example.test/face.woff2", weight: 400, style: "normal" }];

test("a club's font file leads both roles when the theme names no stack of its own", () => {
  const plain = resolveClubTheme({ scheme: "court-green" }, "another-club");
  const own = resolveClubTheme({ scheme: "court-green", fonts }, "another-club");
  for (const mode of ["light", "dark"] as const) {
    for (const token of ["font-display", "font-text"] as const) assert.equal(own[mode][token], `'Club Face', ${plain[mode][token]}`);
    assert.equal(own[mode].primary, plain[mode].primary);
  }
});

test("a stack the theme names itself is kept", () => {
  const own = resolveClubTheme({ light: { "font-display": "'Chosen', serif" }, fonts }, "another-club");
  assert.equal(own.light["font-display"], "'Chosen', serif");
  assert.match(own.light["font-text"], /^'Club Face', /);
});

test("a club with no font file keeps the scheme's stacks, and Three Wolves its own", () => {
  assert.doesNotMatch(resolveClubTheme({ scheme: "sunset-smash" }, "five-foxes").light["font-text"], /Club Face/);
  assert.match(resolveClubTheme({}, "three-wolves").light["font-display"], /Copperplate/);
});
