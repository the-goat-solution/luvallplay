// Puts the Firebase project's iOS file where the iOS build looks for it
// (ios/App/App/GoogleService-Info.plist), from the GOOGLE_SERVICE_INFO_PLIST
// setting: the file's contents as they are, or their base64. The file is never
// in the repository (ios/.gitignore).
//
// - Setting not there: nothing is written and the build goes on with push
//   notifications off (a debug build, a pull request).
// - Setting there but not this app's file: it stops, so a release can't go
//   out with the wrong project's file.
//
//   GOOGLE_SERVICE_INFO_PLIST=… pnpm --filter native google-service-info
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { APP_ID } from "./write-google-services.mjs";

export { APP_ID };
export const PLIST_PATH = path.resolve(import.meta.dirname, "..", "ios", "App", "App", "GoogleService-Info.plist");

/** The value of a string key in an XML property list, or undefined. */
function plistString(xml, key) {
  const m = xml.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`));
  return m?.[1]?.trim();
}

/** The file's text when `raw` is a GoogleService-Info.plist for this app, else an explanation. Never echoes the contents. */
export function readGoogleServiceInfo(raw) {
  const text = (raw ?? "").trim();
  if (!text) return { ok: false, empty: true, problem: "GOOGLE_SERVICE_INFO_PLIST isn't set." };
  for (const candidate of [text, Buffer.from(text, "base64").toString("utf8")]) {
    const xml = candidate.trim();
    if (!/^<\?xml[\s\S]*<plist[\s\S]*<\/plist>$/.test(xml)) continue;
    if (!plistString(xml, "PROJECT_ID") || !plistString(xml, "GOOGLE_APP_ID") || !plistString(xml, "BUNDLE_ID")) {
      return { ok: false, problem: "GOOGLE_SERVICE_INFO_PLIST isn't a GoogleService-Info.plist file (no project, app id or bundle id in it)." };
    }
    if (plistString(xml, "BUNDLE_ID") !== APP_ID) return { ok: false, problem: `GOOGLE_SERVICE_INFO_PLIST is for another app: its bundle id isn't ${APP_ID}.` };
    return { ok: true, text: `${xml}\n` };
  }
  return { ok: false, problem: "GOOGLE_SERVICE_INFO_PLIST isn't a property list (paste the file's contents, or their base64)." };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = readGoogleServiceInfo(process.env.GOOGLE_SERVICE_INFO_PLIST);
  if (result.ok) {
    mkdirSync(path.dirname(PLIST_PATH), { recursive: true });
    writeFileSync(PLIST_PATH, result.text, { mode: 0o600 });
    console.log("GoogleService-Info.plist written: this iOS build has push notifications.");
  } else if (result.empty) {
    console.log("::notice title=Push notifications::GOOGLE_SERVICE_INFO_PLIST isn't set: this iOS build has no push notifications.");
  } else {
    console.error(`✗ ${result.problem}`);
    process.exit(1);
  }
}
