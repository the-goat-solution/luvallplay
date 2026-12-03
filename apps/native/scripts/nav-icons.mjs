// The icons of the iPhone Duo's system bars (ios/App/App/Nav.swift): the page's own (apps/app/src/components/Icon.tsx),
// written as template vector images in the app's asset catalog, so the bars on a Duo draw what every other screen draws.
// Run after changing one of these icons: `node apps/native/scripts/nav-icons.mjs` (tests/nav-icons.test.ts checks).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** The tabs' and top buttons' icons under the new navigation (screens/Shell.tsx TAB_ICON_V2 and its three buttons). */
export const NAV_ICONS = ["home", "people", "crest", "trophy", "user", "search", "megaphone", "gear"];

const at = (path) => new URL(path, import.meta.url);
export const FOLDER = at("../ios/App/App/Assets.xcassets/NavIcons/");

/** The page's icons, as Icon.tsx writes them (plain strings in an object literal). */
export function pageIcons() {
  const source = readFileSync(at("../../app/src/components/Icon.tsx"), "utf8");
  const literal = /const ICONS = (\{[\s\S]*?\n\}) as const;/.exec(source)?.[1];
  if (!literal) throw new Error("ICONS not found in Icon.tsx");
  return new Function(`return ${literal}`)();
}

const shape = (d) => {
  const [kind, ...n] = d.split(" ");
  if (kind === "c") return `<circle cx="${n[0]}" cy="${n[1]}" r="${n[2]}"/>`;
  if (kind === "e") return `<ellipse cx="${n[0]}" cy="${n[1]}" rx="${n[2]}" ry="${n[3]}" transform="rotate(${n[4]} ${n[0]} ${n[1]})"/>`;
  return `<path d="${d}"/>`;
};

/** Every file of the folder, by its path in it. */
export function navIconFiles(icons = pageIcons()) {
  const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
  const info = { author: "xcode", version: 1 };
  const files = { "Contents.json": json({ info }) };
  for (const name of NAV_ICONS) {
    if (!icons[name]) throw new Error(`No icon "${name}" in Icon.tsx`);
    const set = `nav-${name}.imageset`;
    files[`${set}/Contents.json`] = json({
      images: [{ filename: `nav-${name}.svg`, idiom: "universal" }],
      info,
      properties: { "preserves-vector-representation": true, "template-rendering-intent": "template" },
    });
    files[`${set}/nav-${name}.svg`] =
      `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[name].map(shape).join("")}</svg>\n`;
  }
  return files;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  rmSync(FOLDER, { recursive: true, force: true });
  for (const [path, content] of Object.entries(navIconFiles())) {
    const file = new URL(path, FOLDER);
    mkdirSync(new URL(".", file), { recursive: true });
    writeFileSync(file, content);
  }
  console.log(`Wrote ${NAV_ICONS.length} icons.`);
}
