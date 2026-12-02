// The iPhone Duo fold in the iOS shell: the native plugin, the build flag that
// turns it on, and the page's side of it. Swift isn't compiled here (the macOS
// CI job does that), so these hold the pieces together.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const swift = read("../ios/App/App/ShellViewController.swift");

test("the fold plugin is named Fold, as the page asks for it, and sends what the page reads", () => {
  assert.match(swift, /jsName = "Fold"/);
  assert.match(read("../../app/src/lib/native/fold.ts"), /plugin<FoldPlugin>\("Fold"\)/);
  assert.match(swift, /notifyListeners\("foldChange"/);
  assert.match(read("../../app/src/lib/native/fold.ts"), /addListener\("foldChange"/);
  for (const key of ["divisions", "width", "height", "x", "y"]) assert.match(swift, new RegExp(`"${key}"`), key);
  assert.match(swift, /reservedRegions\(kind: \.division\)/);
});

test("all the fold code needs the iOS 27.1 SDK, so it compiles only under FOLD_API; an older Xcode builds the shell as before", () => {
  const guarded = swift.split("#if FOLD_API").length - 1;
  // The stored plugin, the code that registers it and reads the regions, and the plugin's classes.
  assert.equal(guarded, 3);
  assert.equal(swift.split("#endif").length - 1, 3);
  // Nothing of the fold API outside the guards.
  const outside = swift.replace(/#if FOLD_API[\s\S]*?#endif/g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(outside, /reservedRegions|FoldPlugin|FoldProbeView/);
  assert.match(read("../ios/App/App/SceneDelegate.swift"), /rootViewController = ShellViewController\(\)/);
});

test("the Swift file is in the Xcode project, in the app's sources", () => {
  const pbx = read("../ios/App/App.xcodeproj/project.pbxproj");
  assert.match(pbx, /ShellViewController\.swift in Sources/);
  assert.match(pbx, /path = ShellViewController\.swift/);
  assert.equal(pbx.match(/A1B2C3D40000000000E10004/g)?.length, 3, "file reference, group and build file");
  assert.equal(pbx.match(/A1B2C3D40000000000E10005/g)?.length, 2, "build file and sources phase");
});

test("the iOS workflows pick Xcode with one script and pass FOLD_API only when it was set", () => {
  const script = (sdk: string) => execFileSync("bash", [new URL("../scripts/select-xcode.sh", import.meta.url).pathname, "--sdk", sdk]).toString().trim();
  assert.deepEqual(["iphoneos26.2", "iphoneos27.0", "iphoneos27.1", "iphoneos27.2", "iphoneos28.0", ""].map(script), ["0", "0", "1", "1", "1", "0"]);
  for (const file of ["../../../.github/workflows/ios-release.yml", "../../../.github/workflows/ci.yml"]) {
    const w = read(file);
    assert.match(w, /apps\/native\/scripts\/select-xcode\.sh/, file);
    assert.match(w, /\$\{FOLD_API:\+'SWIFT_ACTIVE_COMPILATION_CONDITIONS=\$\(inherited\) FOLD_API'\}/, file);
    assert.match(w, /vars\.IOS_RUNNER \|\| 'xcode-27'/, file);
  }
  assert.doesNotMatch(read("../scripts/select-xcode.sh"), /FOLD_API=\$READY/, "a 0 would count as set");
  // App Store Connect takes only iOS 27 SDK builds from April 2027: an older Xcode stops the build.
  assert.match(read("../scripts/select-xcode.sh"), /\[ "\$MAJOR" -ge 27 \]/);
});

test("on iPhone Duo's outer display the app stays upright; the inner display, other iPhones and iPads turn as before", () => {
  const nav = read("../ios/App/App/Nav.swift");
  // The outer display is told by size, as "is this a Duo" is (the first of window-class.ts DUO_DISPLAYS), no fold API.
  assert.match(nav, /static func isDuoOuterScreen\(size: CGSize\) -> Bool/);
  assert.match(nav, /let outer = duoDisplays\[0\]/);
  assert.match(read("../../app/src/lib/window-class.ts"), /DUO_DISPLAYS[^=]*=\s*\[\[466, 678\], \[669, 951\]\]/, "the outer display comes first");
  assert.match(nav, /static let duoDisplays: \[\(CGFloat, CGFloat\)\] = \[\(466, 678\), \(669, 951\)\]/);
  // The rule: portrait there, else Capacitor's own answer (Info.plist's list), so nothing else changes.
  assert.match(swift, /override var supportedInterfaceOrientations: UIInterfaceOrientationMask \{\s*onDuoOuterDisplay \? \.portrait : super\.supportedInterfaceOrientations\s*\}/);
  assert.match(swift, /NavPlugin\.isDuoOuterScreen\(size: screen\.bounds\.size\)/);
  assert.match(swift, /viewIfLoaded\?\.window\?\.windowScene\?\.screen/, "the screen the app's window scene is on now");
  // On a Duo the window's root is Nav's tab bar controller, which asks its delegate: it gives the shell's answer.
  assert.match(nav, /func tabBarControllerSupportedInterfaceOrientations\(_ tabBarController: UITabBarController\) -> UIInterfaceOrientationMask \{\s*host\?\.supportedInterfaceOrientations/);
  // Moving between the displays (layout follows every change of screen or size): UIKit is told, and a sideways app turns upright.
  const lock = swift.match(/private func updateOrientationLock\(\) \{[\s\S]*?\n {4}\}\n/)?.[0] ?? "";
  assert.match(lock, /guard outer != lockedUpright else \{ return \}/, "only when the display changes");
  assert.match(lock, /setNeedsUpdateOfSupportedInterfaceOrientations\(\)/);
  assert.match(lock, /root\.setNeedsUpdateOfSupportedInterfaceOrientations\(\)/, "the window's root too (the tab bar controller on a Duo)");
  assert.match(lock, /if outer \{\s*scene\.requestGeometryUpdate\(UIWindowScene\.GeometryPreferences\.iOS\(interfaceOrientations: \.portrait\)\)/);
  assert.match(lock, /#available\(iOS 16\.0, \*\)/);
  assert.match(swift, /override func viewDidLayoutSubviews\(\) \{[^}]*updateOrientationLock\(\)/);
  assert.match(swift, /override func viewDidAppear\(_ animated: Bool\) \{[^}]*updateOrientationLock\(\)/);
  // Not under FOLD_API: it is on every build, like Nav.
  const outside = swift.replace(/#if FOLD_API[\s\S]*?#endif/g, "");
  assert.match(outside, /updateOrientationLock\(\)/);
  assert.match(outside, /override var supportedInterfaceOrientations/);
  // Info.plist keeps the superset: iPhone portrait and both landscapes, iPad all four.
  const plist = read("../ios/App/App/Info.plist");
  const list = (key: string) =>
    [...(plist.match(new RegExp(`<key>${key}</key>\\s*<array>([\\s\\S]*?)</array>`))?.[1] ?? "").matchAll(/<string>(\w+)<\/string>/g)].map((m) => m[1]);
  assert.deepEqual(list("UISupportedInterfaceOrientations"), ["UIInterfaceOrientationPortrait", "UIInterfaceOrientationLandscapeLeft", "UIInterfaceOrientationLandscapeRight"]);
  assert.deepEqual(list("UISupportedInterfaceOrientations~ipad"), [
    "UIInterfaceOrientationPortrait",
    "UIInterfaceOrientationPortraitUpsideDown",
    "UIInterfaceOrientationLandscapeLeft",
    "UIInterfaceOrientationLandscapeRight",
  ]);
  // The app delegate doesn't narrow it: the root view controller's answer is the rule.
  assert.doesNotMatch(read("../ios/App/App/AppDelegate.swift"), /supportedInterfaceOrientationsFor/);
});
