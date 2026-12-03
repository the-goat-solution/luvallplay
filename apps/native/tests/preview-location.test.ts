// The location permission belongs to the preview app alone: the store app declares none (its privacy notice says the
// app doesn't ask for your location), and the preview build adds iOS's text and Android's extra manifest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error a plain script, no types
import { KEY, WHY, plistWithLocation, stringsWithLocation } from "../scripts/preview-location.mjs";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

test("the store app's own files ask for no location", () => {
  for (const file of ["../ios/App/App/Info.plist", "../ios/App/App/en.lproj/InfoPlist.strings", "../ios/App/App/vi.lproj/InfoPlist.strings"]) {
    assert.doesNotMatch(read(file), /NSLocation/, file);
  }
  assert.doesNotMatch(read("../android/app/src/main/AndroidManifest.xml"), /LOCATION/);
});

test("iOS: the preview build adds the text in both languages, once", () => {
  const plist = plistWithLocation(read("../ios/App/App/Info.plist"));
  assert.ok(plist.includes(`<key>${KEY}</key>\n\t<string>${WHY.en}</string>`));
  assert.match(plist, /<\/dict>\n<\/plist>\n$/);
  assert.equal(plistWithLocation(plist), plist);
  for (const lang of ["en", "vi"]) {
    const strings = stringsWithLocation(read(`../ios/App/App/${lang}.lproj/InfoPlist.strings`), lang);
    assert.ok(strings.endsWith(`"${KEY}" = "${WHY[lang]}";\n`));
    assert.equal(stringsWithLocation(strings, lang), strings);
  }
  assert.throws(() => plistWithLocation("<plist></plist>"), /doesn't end as expected/);
  assert.match(read("../../../.github/workflows/ios-release.yml"), /node apps\/native\/scripts\/preview-location\.mjs/);
});

test("Android: only the preview app takes the extra manifest, approximate on Android 12 and later", () => {
  const gradle = read("../android/app/build.gradle");
  assert.match(gradle, /if \(System\.getenv\("NATIVE_VARIANT"\) == "preview"\) \{\s*sourceSets \{\s*debug\.manifest\.srcFile\("src\/preview\/AndroidManifest\.xml"\)\s*release\.manifest\.srcFile\("src\/preview\/AndroidManifest\.xml"\)/);
  const extra = read("../android/app/src/preview/AndroidManifest.xml");
  assert.deepEqual(
    [...extra.matchAll(/<uses-permission android:name="([^"]+)"(?: android:maxSdkVersion="(\d+)")?/g)].map((m) => [m[1], m[2] ?? ""]),
    [["android.permission.ACCESS_COARSE_LOCATION", ""], ["android.permission.ACCESS_FINE_LOCATION", "30"]],
  );
});
