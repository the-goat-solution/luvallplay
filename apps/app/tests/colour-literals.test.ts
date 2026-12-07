// D0.9: colours come from the design tokens (packages/ui tokens.css and system.css), never as literals in the
// app's source. A literal colour (#rrggbb, rgb(), rgba(), hsl(), hsla()) may only appear where it is drawn outside
// CSS, or where no token can stand in, and each such file is listed below with its exact count and one reason.
// Adding a literal anywhere else fails this test; so does a stale entry (the count must match), so the list
// can only shrink or be argued for in review. Named keywords (black, white) are not counted: the few that exist
// are the Apple button, the photo viewer, masks and the white disc behind a club's logo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const SRC = path.resolve(import.meta.dirname, "..", "src");
const LITERAL = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|\b(?:rgb|hsl)a?\(/g;

/** file (relative to apps/app/src) -> how many literals it may hold, and why they can't be tokens. */
const ALLOWED: Record<string, { count: number; reason: string }> = {
  "Frame.tsx": { count: 2, reason: "The browser's <meta name=theme-color> takes a plain colour, not a CSS variable: Luvallplay's court-green and net-navy, until a club's look replaces them." },
  "lib/achievement-picture.ts": { count: 6, reason: "Canvas share picture: ctx.fillStyle can't read var(); white overlays and the fallback blues for a browser that can't resolve color-mix()." },
  "lib/rank-picture.ts": { count: 11, reason: "Canvas rank picture: ctx.fillStyle can't read var(); the probe colour, the rgb() it returns and the fallback for each token." },
  "lib/native/nav.ts": { count: 1, reason: "Native tab bar bridge: a canvas probe resets fillStyle to a known colour before reading a CSS colour back as #rrggbb." },
  "styles/dialog.css": { count: 3, reason: "The get-the-app sheet: pure-black scrim and the app icon's drop shadow and hairline (white 12%); no semantic token is pure black or white." },
  "styles/composer-photos.css": { count: 1, reason: "Fallback inside var(--shadow-1, ...). Removing it moves a lazy stylesheet's file name, which tips the first-screen JS budget (zero headroom) by under a byte; take it out with the next budget change." },
};

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return files(full);
    return /\.(?:css|tsx?)$/.test(e.name) ? [full] : [];
  });
}

/** The code of a file without its comments, so an example colour in a doc comment doesn't count. */
function code(file: string, source: string): string {
  const noBlock = source.replace(/\/\*[\s\S]*?\*\//g, "");
  return file.endsWith(".css") ? noBlock : noBlock.replace(/(^|\s)\/\/.*$/gm, "$1");
}

const found = new Map<string, number>();
for (const file of files(SRC)) {
  const n = (code(file, readFileSync(file, "utf8")).match(LITERAL) ?? []).length;
  if (n > 0) found.set(path.relative(SRC, file).split(path.sep).join("/"), n);
}

test("no literal colour in apps/app/src outside the allow-list (use a token from packages/ui)", () => {
  const stray = [...found].filter(([file]) => !ALLOWED[file]).map(([file, n]) => `${file}: ${n}`);
  assert.deepEqual(stray, [], "Use var(--token) (see packages/ui/src/tokens.css and system.css), or add the file to ALLOWED with a reason.");
});

test("each allow-listed file holds exactly the literals it is allowed (no growth, no stale entry)", () => {
  for (const [file, { count, reason }] of Object.entries(ALLOWED)) {
    assert.ok(reason.length > 20, `${file}: give a reason`);
    assert.equal(found.get(file) ?? 0, count, `${file}: has ${found.get(file) ?? 0} literal colours, the allow-list says ${count}`);
  }
});
