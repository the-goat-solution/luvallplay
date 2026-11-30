// The status plugin in the iOS shell and the page's side of it (apps/app/src/lib/native/status.ts). Swift isn't compiled here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const swift = read("../ios/App/App/ShellViewController.swift");
const page = read("../../app/src/lib/native/status.ts");

test("the status plugin is named Status and sends what the page reads", () => {
  assert.match(swift, /jsName = "Status"/);
  assert.match(page, /plugin<StatusPlugin>\("Status"\)/);
  assert.match(swift, /notifyListeners\("statusChange"/);
  assert.match(page, /addListener\("statusChange"/);
  for (const key of ["frame", "width", "height", "x", "y", "screen", "window"]) assert.match(swift, new RegExp(`"${key}"`), key);
  assert.match(swift, /statusBarManager/);
});

test("it is registered on every build (not behind the fold flag) and the page starts it in the store app", () => {
  const outside = swift.replace(/#if FOLD_API[\s\S]*?#endif/g, "");
  assert.match(outside, /registerPluginInstance\(status\)/);
  assert.match(read("../../app/src/main.tsx"), /startStatus/);
});
