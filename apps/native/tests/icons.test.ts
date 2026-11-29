// The store apps wear Luvallplay's icon and open on its colours, not
// Capacitor's placeholders (TestFlight builds up to 8 shipped the placeholder
// icon and splash: the designed icons were made in apps/app/icons but never
// copied in). apps/app/scripts/icons.mjs makes and copies them all; these
// fail if a project drifts from what it makes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

const at = (rel: string) => new URL(rel, import.meta.url);
const read = (rel: string) => readFileSync(at(rel));
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const pngSize = (b: Buffer) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

// Capacitor's own placeholders (the blue cross on a grid, and on white), as they first shipped.
const PLACEHOLDERS = new Set([
  "29e4777e319de3ee5a52c3a8004ec19d0568414004257e36d7c94a077d71c93b",
  "1b5002b74a5500e697298ced06ca2811ac33f2771f236f3c720ff23243890530",
  "87cb2f2ffe992652bb4fa768c73719a37b5852ab17fbf8e170e888f7a42b0761",
  "5cf98b4451bd99b20df26f9e608a46946118be6b0ae90762f9ca1786a30c76ff",
]);

const IOS_ICONS = "../ios/App/App/Assets.xcassets/AppIcon.appiconset/";
const MADE_IOS = "../../app/icons/ios/AppIcon.appiconset/";

test("iOS: the app icon is Luvallplay's (default, dark and tinted), exactly as icons.mjs makes it", () => {
  assert.deepEqual(readdirSync(at(IOS_ICONS)).sort(), readdirSync(at(MADE_IOS)).sort());
  for (const f of readdirSync(at(MADE_IOS))) assert.equal(sha(read(IOS_ICONS + f)), sha(read(MADE_IOS + f)), f);
  const contents = JSON.parse(read(IOS_ICONS + "Contents.json").toString());
  assert.deepEqual(contents.images.map((i: { appearances?: { value: string }[] }) => i.appearances?.[0]?.value ?? "default").sort(), ["dark", "default", "tinted"]);
  for (const i of contents.images) {
    assert.equal(i.size, "1024x1024");
    assert.deepEqual(pngSize(read(IOS_ICONS + i.filename)), { w: 1024, h: 1024 }, i.filename);
    assert.ok(!PLACEHOLDERS.has(sha(read(IOS_ICONS + i.filename))), `${i.filename} is Capacitor's placeholder`);
  }
});

test("iOS: the launch splash is the mark on Court Green, one 2732px picture the launch screen fills with", () => {
  const dir = "../ios/App/App/Assets.xcassets/Splash.imageset/";
  const contents = JSON.parse(read(dir + "Contents.json").toString());
  assert.deepEqual(contents.images.map((i: { filename: string }) => i.filename), ["splash-2732x2732.png"]);
  const png = read(dir + "splash-2732x2732.png");
  assert.deepEqual(pngSize(png), { w: 2732, h: 2732 });
  assert.ok(!PLACEHOLDERS.has(sha(png)), "Capacitor's placeholder splash");
  assert.match(read("../ios/App/App/Base.lproj/LaunchScreen.storyboard").toString(), /image="Splash"/);
});

test("Android: the launcher icons per density and the adaptive icon (with its themed-icon layer), exactly as icons.mjs makes them", () => {
  const made = "../../app/icons/android/res/";
  const res = "../android/app/src/main/res/";
  for (const dir of readdirSync(at(made))) {
    assert.deepEqual(readdirSync(at(res + dir)).sort(), readdirSync(at(made + dir)).sort(), dir);
    for (const f of readdirSync(at(made + dir))) {
      const b = read(`${res}${dir}/${f}`);
      assert.equal(sha(b), sha(read(`${made}${dir}/${f}`)), `${dir}/${f}`);
      assert.ok(!PLACEHOLDERS.has(sha(b)), `${dir}/${f} is Capacitor's placeholder`);
    }
  }
  assert.match(read(res + "mipmap-anydpi-v26/ic_launcher.xml").toString(), /<monochrome android:drawable="@mipmap\/ic_launcher_monochrome"/);
});

test("Android: the launch screen is the icon on Court Green (12+), the splash pictures on 11 and older", () => {
  const res = "../android/app/src/main/res/";
  const styles = read(res + "values/styles.xml").toString();
  assert.match(styles, /<item name="windowSplashScreenBackground">@color\/ic_launcher_background<\/item>/);
  assert.match(styles, /<item name="windowSplashScreenAnimatedIcon">@mipmap\/ic_launcher_foreground<\/item>/);
  assert.match(styles, /<item name="postSplashScreenTheme">@style\/AppTheme.NoActionBar<\/item>/);
  assert.match(read(res + "values/ic_launcher_background.xml").toString(), /#0E6B4F/i);
  const sizes: Record<string, [number, number]> = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };
  for (const [d, [w, h]] of Object.entries(sizes)) {
    for (const [o, size] of [["port", { w, h }], ["land", { w: h, h: w }]] as const) {
      const png = read(`${res}drawable-${o}-${d}/splash.png`);
      assert.deepEqual(pngSize(png), size, `${o}-${d}`);
      assert.ok(!PLACEHOLDERS.has(sha(png)), `${o}-${d} is Capacitor's placeholder`);
    }
  }
  assert.ok(!PLACEHOLDERS.has(sha(read(res + "drawable/splash.png"))));
});
