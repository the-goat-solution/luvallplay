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
  for (const event of ["tabSelected", "backTapped", "searchTapped", "messagesTapped", "profileTapped", "navChange"]) {
    assert.match(nav, new RegExp(`notifyListeners\\("${event}"`), `Swift sends ${event}`);
    assert.match(page, new RegExp(`"${event}"`), `the page listens to ${event}`);
  }
  // What `set` reads and what the reports hold.
  for (const key of ["tabs", "selected", "title", "focus", "active", "tint", "background", "barTop", "back", "search", "icon", "messages", "profile", "visible", "label", "symbol", "badge", "initials", "avatarUrl", "available", "insets", "top", "bottom", "leading", "trailing"]) {
    assert.match(nav, new RegExp(`"${key}"`), key);
  }
});

test("it is the system's own containers, not bars of its own: a tab bar controller of navigation controllers hosting the web view", () => {
  // Apple's guidance for iPhone Duo: system containers adapt (the vertical tab bar, the safe areas); a hand-made bar can't.
  assert.match(nav, /UITabBarController\(\)/);
  assert.match(nav, /UINavigationController\(rootViewController:/);
  assert.match(nav, /UITabBarControllerDelegate/);
  assert.match(nav, /window\.rootViewController = tabs/);
  assert.match(nav, /page\.addChild\(web\)/, "the web view is hosted inside the selected page");
  assert.match(nav, /UIBarButtonItem\(/);
  assert.match(nav, /UIImage\(systemName:/);
  assert.doesNotMatch(nav, /UITabBar\(\)|UINavigationBar\(\)|window\.addSubview|additionalSafeAreaInsets/, "no bar drawn over the page, no safe area faked");
  // The same two displays the page's seat logic knows (apps/app/src/lib/window-class.ts DUO_DISPLAYS).
  const pageDisplays = read("../../app/src/lib/window-class.ts").match(/DUO_DISPLAYS[^=]*=\s*\[\[(\d+), (\d+)\], \[(\d+), (\d+)\]\]/)?.slice(1).map(Number);
  assert.deepEqual(pageDisplays, [466, 678, 669, 951]);
  assert.match(nav, /duoDisplays: \[\(CGFloat, CGFloat\)\] = \[\(466, 678\), \(669, 951\)\]/);
  assert.match(nav, /guard let config = config, available,/, "nothing is built where this isn't a Duo");
});

test("it is registered on every build (not behind the fold flag) and told when the shell lays out", () => {
  const outside = shell.replace(/#if FOLD_API[\s\S]*?#endif/g, "");
  assert.match(outside, /registerPluginInstance\(nav\)/);
  assert.match(outside, /nav\.hostDidLayout\(\)/);
  assert.doesNotMatch(nav, /FOLD_API|reservedRegions/, "no fold API in this file: the system containers handle the hinge");
});

test("the Swift file is in the Xcode project, in the app's sources, once", () => {
  const pbx = read("../ios/App/App.xcodeproj/project.pbxproj");
  assert.match(pbx, /Nav\.swift in Sources/);
  assert.match(pbx, /path = Nav\.swift/);
  assert.equal(pbx.match(/A1B2C3D40000000000E10008/g)?.length, 3, "file reference, group and build file");
  assert.equal(pbx.match(/A1B2C3D40000000000E10009/g)?.length, 2, "build file and sources phase");
});
