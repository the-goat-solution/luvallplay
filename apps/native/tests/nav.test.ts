// The Nav plugin in the iOS shell (iPhone Duo's own tab bar and top bar) and the page's side of it
// (apps/app/src/lib/native/nav.ts). Swift isn't compiled here (the macOS CI job does that).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const nav = read("../ios/App/App/Nav.swift");
const shell = read("../ios/App/App/ShellViewController.swift");
const page = read("../../app/src/lib/native/nav.ts");

test("the plugin is named Nav, as the page asks for it, with the methods and events the page uses", () => {
  assert.match(nav, /jsName = "Nav"/);
  assert.match(page, /plugin<NavPlugin>\("Nav"\)/);
  for (const method of ["get", "set"]) {
    assert.match(nav, new RegExp(`CAPPluginMethod\\(name: "${method}"`), method);
    assert.match(nav, new RegExp(`@objc func ${method}\\(_ call: CAPPluginCall\\)`), method);
  }
  for (const event of ["tabSelected", "messagesTapped", "profileTapped", "navChange"]) {
    assert.match(nav, new RegExp(`notifyListeners\\("${event}"`), `Swift sends ${event}`);
    assert.match(page, new RegExp(`"${event}"`), `the page listens to ${event}`);
  }
  // What `set` reads and what the reports hold.
  for (const key of ["tabs", "selected", "messages", "profile", "visible", "label", "symbol", "badge", "initials", "avatarUrl", "available", "insets", "top", "bottom", "leading", "trailing"]) {
    assert.match(nav, new RegExp(`"${key}"`), key);
  }
});

test("it uses the system's controls and builds them only on a Duo", () => {
  assert.match(nav, /UITabBar\(\)/);
  assert.match(nav, /UINavigationBar\(\)/);
  assert.match(nav, /UIBarButtonItem\(customView:/);
  assert.match(nav, /UIImage\(systemName:/);
  assert.match(nav, /additionalSafeAreaInsets/);
  // The same two displays the page's seat logic knows (apps/app/src/lib/window-class.ts DUO_DISPLAYS).
  const pageDisplays = read("../../app/src/lib/window-class.ts").match(/DUO_DISPLAYS[^=]*=\s*\[\[(\d+), (\d+)\], \[(\d+), (\d+)\]\]/)?.slice(1).map(Number);
  assert.deepEqual(pageDisplays, [466, 678, 669, 951]);
  assert.match(nav, /duoDisplays: \[\(CGFloat, CGFloat\)\] = \[\(466, 678\), \(669, 951\)\]/);
  assert.match(nav, /guard let config = config, available,/, "nothing is built where this isn't a Duo");
});

test("it is registered on every build (not behind the fold flag), told when the shell lays out and of the fold", () => {
  const outside = shell.replace(/#if FOLD_API[\s\S]*?#endif/g, "");
  assert.match(outside, /registerPluginInstance\(nav\)/);
  assert.match(outside, /nav\.hostDidLayout\(\)/);
  assert.match(shell, /fold\.onChange = \{ \[weak self\] report in self\?\.nav\.foldChanged\(report\) \}/);
  assert.doesNotMatch(nav, /FOLD_API|reservedRegions/, "no fold API in this file: it gets the fold from the Fold plugin's report");
});

test("the Swift file is in the Xcode project, in the app's sources, once", () => {
  const pbx = read("../ios/App/App.xcodeproj/project.pbxproj");
  assert.match(pbx, /Nav\.swift in Sources/);
  assert.match(pbx, /path = Nav\.swift/);
  assert.equal(pbx.match(/A1B2C3D40000000000E10008/g)?.length, 3, "file reference, group and build file");
  assert.equal(pbx.match(/A1B2C3D40000000000E10009/g)?.length, 2, "build file and sources phase");
});
