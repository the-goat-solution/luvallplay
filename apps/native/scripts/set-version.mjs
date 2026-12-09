// Bumps the store version for both apps at once: package.json is the one source of truth.
// Android reads it from there (android/app/build.gradle); the iOS project keeps a copy
// (MARKETING_VERSION) for local Xcode builds, which this rewrites. CI overrides both anyway.
//   pnpm --filter native version:set 2.1.4
import { readFileSync, writeFileSync } from "node:fs";

const next = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(next ?? "")) {
  console.error("Usage: pnpm --filter native version:set <major.minor.patch>");
  process.exit(1);
}
const at = (f) => new URL(`../${f}`, import.meta.url);

const pkgFile = at("package.json");
const pkg = readFileSync(pkgFile, "utf8");
writeFileSync(pkgFile, pkg.replace(/("version":\s*")[^"]+(")/, `$1${next}$2`));

const pbxFile = at("ios/App/App.xcodeproj/project.pbxproj");
writeFileSync(pbxFile, readFileSync(pbxFile, "utf8").replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${next};`));

console.log(`Store version is now ${next} (package.json, iOS project; Android reads package.json).`);
console.log("Remember the update policy's `latest` per store (apps/web/lib/app-version-policy.ts) once each store has it live.");
