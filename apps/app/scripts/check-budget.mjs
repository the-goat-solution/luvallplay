// The performance budget (build plan §4.4): what the first screen needs.
//
// - JavaScript: at most 150 KB gzipped for the app shell (the entry script
//   and the chunks it preloads) plus the Home screen (its chunk and what
//   that imports), because Home is what a signed-in person lands on.
// - CSS: the stylesheets index.html links, gzipped.
// - Fonts: Luvallplay's own (the Latin files of the bundled weights; a
//   browser fetches only the ones the text on screen uses). woff2 is
//   already compressed, so the files' own sizes count.
//
// Other screens are separate chunks and are reported, not counted.
//
//   BUILD_ID=budget pnpm --filter app build && pnpm --filter app budget [dist-dir]
//
// Build with BUILD_ID=budget (CI does): the build's id is in the entry script,
// and a different id each time moves its gzipped size by a few bytes, enough to
// flip a result that sits on the limit (build-id.ts).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";

// js: 152 (was 150) for Home's richer status card and shortcuts, the Duo sideways layout and the pull gestures'
// loader (about 1.6 KB gzipped; the gesture code itself is a separate chunk, loaded on a touch screen only).
// js: 154 (was 152) and css: 17 (was 16) for the top bar's Back on every inner screen, the club's sport mark and the
// Duo's native bars bridge (about 1.6 KB of script and 0.5 KB of styles gzipped).
// js: 155 (was 154) and css: 17.5 (was 17) on main for the focus pages' title bar and their move in and out, the app icon's
// badge, info notes that keep to the screen and the dark-mode contrast fixes.
// js: 159 (owner decisions 1 Dec 2026: 156 for the store additions, then main's own growth on top: 158 after +2, 159 after #301's +1) for what the stores require on the first screen: the Terms
// and Privacy line on sign-in and the legal links (about 1 KB), plus the crash-reporting starter (about 0.4 KB; Sentry
// itself loads later, never on the first screen). Every new screen must still fit.
// js: 159.5 (was 159) for the new navigation's top bar: the megaphone and three-people icons and the Settings link (about 0.3 KB).
// js: 160 (was 159.5) for the new navigation's Home shortcuts into your clubs (large logos) and its two new icons, Clubs and Refresh (about 0.4 KB).
// js: 160.5 (was 160) for the new navigation's Back to the page you came from (its name on the button, its animation
// without history) and the person's picture on the Me tab (about 0.5 KB).
// js: 161.5 (was 160.5) for each club's own look on Home (its tags, shortcuts, next play day and calendar rows wear its
// colours and faces, about 0.7 KB) and what Open matches added to the first screen's routes (about 0.1 KB).
// css: 17.7 (was 17.5) for those looks' styles (about 0.1 KB).
// js: 162 (was 161.5; owner decision 3 Dec 2026) for the ratings routes in the shared API client (about 0.1 KB) on top of
// Community's replies and edits; the rating screens (2.2) stay in their own lazy chunks.
// js: 162.5 (was 162; owner decision 4 Dec 2026) for the rating routes in the shared router and navigation (about 0.2 KB),
// next to the routes the club history and photos pages added; the screens themselves stay in lazy chunks.
// js: 162.6 (was 162.5; owner decision 5 Dec 2026) for the kudos list's route in the shared API client (about 0.1 KB); the
// kudos line and list themselves, and their words, stay in lazy chunks.
// js: 162.7 (was 162.6; owner decision 7 Dec 2026) because the first screen sat 0.006 KB under the limit and a change that
// only removed code (the cash option in the join and renew screens) moved a few bytes of chunk-name hashes in the entry
// script, putting it 0.004 KB over. No code on the first screen grew.
// js: 162.8 (was 162.7; owner decision 9 Dec 2026) for the store version gate (lib/modules.ts: the Marketplace only
// from store version 2.1.3; about 0.1 KB after moving the version read to a chunk of its own), main being at the limit.
// js: 162.9 (was 162.8; owner decision 9 Dec 2026) for the rank badges' dark-page fix (rank-art.ts: the detail on a badge's
// light fills keeps the navy ink, about 0.1 KB of drawing code, which is on the first screen), main being at the limit.
// css: 19 (was 17.7; owner decision 10 Dec 2026) for the app refresh's flat sections and pop blocks, the Community and
// Marketplace v2 screens' shared styles and the Vietnamese cut-off fixes; the 3.0.0 build measured 18.9 KB.
// js: 164 (was 162.9; owner decision 10 Dec 2026) for Home's "posts that involve me" highlights and the Community/Marketplace
// routes in the shared client and router (the 3.0.0 build measured 163.9 KB); the screens themselves stay in lazy chunks.
// js: 164.1 (was 164; owner decision 18 Dec 2026) for the per-club words and terms hook in the shared words code
// (packages/i18n/src/format.ts: a server serving several clubs answers for the club its work runs as; the app never
// sets it). About 0.04 KB gzipped on the first screen; the app's own club-API memory is in a lazy chunk.
const BUDGET_KB = { js: 164.1, css: 19, fonts: 150 };
const dist = path.resolve(import.meta.dirname, "..", process.argv[2] ?? "dist");
const html = readFileSync(path.join(dist, "index.html"), "utf8");
const kb = (file) => gzipSync(readFileSync(path.join(dist, file)), { level: 9 }).length / 1024;
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const shell = new Set();
for (const m of html.matchAll(/<script[^>]+src="\/([^"]+\.js)"/g)) shell.add(m[1]);
for (const m of html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\/([^"]+\.js)"/g)) shell.add(m[1]);
if (shell.size === 0) fail("No entry script found in index.html.");
if (/<script(?![^>]+src=)[^>]*>/.test(html)) fail("index.html has an inline script: the CSP forbids it.");

const assets = readdirSync(path.join(dist, "assets"));
const all = assets.filter((f) => f.endsWith(".js")).map((f) => `assets/${f}`);

/** A chunk and every chunk it imports statically (what the browser must fetch before it runs). */
function withImports(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  const source = readFileSync(path.join(dist, file), "utf8");
  for (const m of source.matchAll(/(?:\bfrom|\bimport)\s*"\.\/([^"]+\.js)"/g)) withImports(`assets/${m[1]}`, seen);
  return seen;
}

const homeChunk = all.find((f) => /^assets\/Home-[^/]+\.js$/.test(f));
if (!homeChunk) fail("No Home chunk found: the first screen must be its own chunk, named Home.");
const first = new Set(shell);
for (const f of withImports(homeChunk)) first.add(f);

const jsKb = [...first].reduce((sum, f) => sum + kb(f), 0);
const lazy = all.filter((f) => !first.has(f)).map((f) => [f, kb(f)]).sort((a, b) => b[1] - a[1]);

const css = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="\/([^"]+\.css)"/g)].map((m) => m[1]);
const cssKb = css.reduce((sum, f) => sum + kb(f), 0);

const fonts = assets.filter((f) => /-latin-\d+-normal-[^.]+\.woff2$/.test(f)).map((f) => `assets/${f}`);
const fontsKb = fonts.reduce((sum, f) => sum + statSync(path.join(dist, f)).size / 1024, 0);

console.log(`First screen JavaScript: ${jsKb.toFixed(1)} KB gzipped (budget ${BUDGET_KB.js} KB)`);
for (const f of first) console.log(`  ${shell.has(f) ? "shell" : "home "}  ${kb(f).toFixed(1).padStart(7)} KB  ${f}`);
for (const [f, size] of lazy) console.log(`  lazy   ${size.toFixed(1).padStart(7)} KB  ${f}`);
console.log(`CSS: ${cssKb.toFixed(1)} KB gzipped (budget ${BUDGET_KB.css} KB): ${css.join(", ")}`);
console.log(`Fonts: ${fontsKb.toFixed(1)} KB in ${fonts.length} Latin woff2 files (budget ${BUDGET_KB.fonts} KB)`);

if (lazy.length < 5) fail(`Only ${lazy.length} lazy chunks: the tab screens must each be their own chunk.`);
if (css.length === 0) fail("No stylesheet found in index.html.");
if (fonts.length === 0) fail("No bundled fonts found.");
const over = [
  ["JavaScript", jsKb, BUDGET_KB.js],
  ["CSS", cssKb, BUDGET_KB.css],
  ["Fonts", fontsKb, BUDGET_KB.fonts],
].filter(([, size, budget]) => size > budget);
for (const [name, size, budget] of over) console.error(`${name} is over budget by ${(size - budget).toFixed(1)} KB.`);
if (over.length) process.exit(1);
