// iOS only asks where the phone is when the app says why. The preview app does (the new navigation's club search,
// only after its "Use my location" button); the store app doesn't, and its privacy notice says so. So the text is
// added to the iOS project when the preview app is built (NATIVE_VARIANT=preview, .github/workflows/ios-release.yml),
// never committed to it. Android's permission is in android/app/src/preview/AndroidManifest.xml.
//
//   NATIVE_VARIANT=preview node apps/native/scripts/preview-location.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { variantOf } from "./variant.mjs";

export const KEY = "NSLocationWhenInUseUsageDescription";
export const WHY = {
  en: "Luvallplay uses your location to sort clubs from nearest to farthest. It stays on your phone.",
  // DRAFT: natural Vietnamese written without a native speaker; needs native review before submission.
  vi: "Luvallplay dùng vị trí của bạn để xếp các câu lạc bộ từ gần đến xa. Vị trí chỉ nằm trên điện thoại của bạn.",
};

/** Info.plist with the text in it (unchanged when it is there already). */
export function plistWithLocation(plist) {
  if (plist.includes(`<key>${KEY}</key>`)) return plist;
  const out = plist.replace(/\n<\/dict>\s*<\/plist>\s*$/, `\n\t<key>${KEY}</key>\n\t<string>${WHY.en}</string>\n</dict>\n</plist>\n`);
  if (out === plist) throw new Error("Info.plist doesn't end as expected: the location text was not added.");
  return out;
}

/** An InfoPlist.strings with the text in it (unchanged when it is there already). */
export function stringsWithLocation(strings, lang) {
  if (strings.includes(`"${KEY}"`)) return strings;
  return `${strings.replace(/\n*$/, "\n")}"${KEY}" = "${WHY[lang]}";\n`;
}

function main() {
  if (variantOf().variant !== "preview") return console.log("The store app: no location text.");
  const edit = (file, change) => {
    const url = new URL(`../ios/App/App/${file}`, import.meta.url);
    writeFileSync(url, change(readFileSync(url, "utf8")));
  };
  edit("Info.plist", plistWithLocation);
  for (const lang of Object.keys(WHY)) edit(`${lang}.lproj/InfoPlist.strings`, (s) => stringsWithLocation(s, lang));
  console.log("Preview app: added the location text.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
