// The shell's `Where` plugin (ShellViewController.swift): iOS asks about location once, in the app's own name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const shell = readFileSync(path.join(root, "ios/App/App/ShellViewController.swift"), "utf8");
const page = readFileSync(path.resolve(root, "../app/src/lib/native/where.ts"), "utf8");

test("every iPhone build registers the plugin under the name the page asks for", () => {
  const outside = shell.split(/#if FOLD_API[\s\S]*?#endif/).join("");
  assert.match(outside, /registerPluginInstance\(WherePlugin\(\)\)/, "not behind the fold flag");
  assert.match(shell, /let jsName = "Where"/);
  assert.match(page, /plugin<WherePlugin>\("Where"\)/);
});

test("it asks only while the app is in use, and says why", () => {
  assert.match(shell, /requestWhenInUseAuthorization\(\)/);
  assert.doesNotMatch(shell, /requestAlwaysAuthorization/);
  assert.match(readFileSync(path.join(root, "ios/App/App/Info.plist"), "utf8"), /NSLocationWhenInUseUsageDescription/);
});
