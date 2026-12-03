// The Duo's bar icons are the page's own: the asset catalog matches apps/app/src/components/Icon.tsx, and every icon
// the shell asks the bars for is in it (scripts/nav-icons.mjs writes them).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
// @ts-expect-error a plain script, no types
import { FOLDER, NAV_ICONS, navIconFiles } from "../scripts/nav-icons.mjs";

const files = navIconFiles() as Record<string, string>;

test("the asset catalog holds exactly what the page's icons make (run node apps/native/scripts/nav-icons.mjs)", () => {
  for (const [path, content] of Object.entries(files)) assert.equal(readFileSync(new URL(path, FOLDER), "utf8"), content, path);
  const sets = readdirSync(FOLDER).filter((f) => f.endsWith(".imageset")).sort();
  assert.deepEqual(sets, (NAV_ICONS as string[]).map((n) => `nav-${n}.imageset`).sort());
});

test("every icon the shell sends the system bars is bundled", () => {
  const shell = readFileSync(new URL("../../app/src/screens/Shell.tsx", import.meta.url), "utf8");
  const tabs = /const TAB_ICON_V2[^=]*=\s*\{([^}]*)\}/.exec(shell)?.[1] ?? "";
  const wanted = [...tabs.matchAll(/: "([a-z-]+)"/g), ...shell.matchAll(/bundled\("([a-z-]+)"\)/g)].map((m) => m[1]);
  assert.ok(wanted.length >= 8, `${wanted.length} icons found in Shell.tsx`);
  for (const name of wanted) assert.ok((NAV_ICONS as string[]).includes(name), name);
});
