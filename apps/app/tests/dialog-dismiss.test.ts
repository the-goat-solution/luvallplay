// A tap outside a dialog closes it; a tap on the app's navigation closes it and goes there (lib/dialog-dismiss.ts, lib/top-dialog.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { closeTopDialog } from "../src/lib/top-dialog.ts";
import { isTopDialog, navLinkAt, pointOutside } from "../src/lib/dialog-dismiss.ts";

const box = { left: 10, right: 110, top: 100, bottom: 300 };
const link = (r: { left: number; top: number; width: number; height: number }) => ({ getBoundingClientRect: () => ({ ...r, right: r.left + r.width, bottom: r.top + r.height }) });

test("a point on or inside the dialog's box is not outside it", () => {
  assert.equal(pointOutside(50, 150, box), false);
  assert.equal(pointOutside(10, 100, box), false, "its edge is inside");
  assert.equal(pointOutside(9, 150, box), true);
  assert.equal(pointOutside(50, 301, box), true);
});

test("the navigation link under a tap is found by where it lies, empty boxes never match", () => {
  const tabs = [link({ left: 0, top: 800, width: 100, height: 60 }), link({ left: 100, top: 800, width: 100, height: 60 }), link({ left: 0, top: 0, width: 0, height: 0 })];
  const doc = { querySelectorAll: () => tabs } as never;
  assert.equal(navLinkAt(150, 830, doc), tabs[1]);
  assert.equal(navLinkAt(50, 830, doc), tabs[0]);
  assert.equal(navLinkAt(150, 400, doc), null);
  assert.equal(navLinkAt(0, 0, doc), null);
});

test("only the last open dialog is the top one, and Back closes that one", () => {
  const a = { dispatchEvent: () => true }, seen: string[] = [];
  const b = { dispatchEvent: (e: Event) => { seen.push(e.type); return true; } };
  const doc = { querySelectorAll: () => [a, b] } as never;
  assert.equal(isTopDialog(b as never, doc), true);
  assert.equal(isTopDialog(a as never, doc), false);
  assert.equal(closeTopDialog(doc), true);
  assert.deepEqual(seen, ["cancel"]);
  assert.equal(closeTopDialog({ querySelectorAll: () => [] } as never), false);
});
