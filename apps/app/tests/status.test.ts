// The status column of iPhone Duo's displays, as the store app's page sees it (lib/native/status.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyStatus, startStatus, statusFrom, type StatusPlugin, type StatusReport } from "../src/lib/native/status.ts";

const root = () => {
  const attrs = new Map<string, string>();
  const props = new Map<string, string>();
  return {
    attrs, props,
    style: { setProperty: (k: string, v: string) => void props.set(k, v), removeProperty: (k: string) => void props.delete(k) } as unknown as CSSStyleDeclaration,
    setAttribute: (k: string, v: string) => void attrs.set(k, v),
    removeAttribute: (k: string) => void attrs.delete(k),
  };
};
// The outer display (458 × 667pt) with the status in an 83pt column on the right, 165pt tall; then a live activity makes it 210pt.
const quiet: StatusReport = { width: 458, height: 667, frame: { x: 375, y: 0, width: 83, height: 165 } };
const grown: StatusReport = { ...quiet, frame: { ...quiet.frame, height: 210 } };

test("a column on the trailing side gives its bottom, and grows with the status", () => {
  assert.deepEqual(statusFrom(quiet), { bottom: 165 });
  assert.deepEqual(statusFrom(grown), { bottom: 210 });
});

test("an ordinary iPhone's bar across the top, no status, or no screen: not a column", () => {
  assert.deepEqual(statusFrom({ width: 390, height: 844, frame: { x: 0, y: 0, width: 390, height: 47 } }), { bottom: null });
  assert.deepEqual(statusFrom({ ...quiet, frame: { x: 0, y: 0, width: 83, height: 165 } }), { bottom: null }, "a column on the leading side isn't where the capsules are");
  assert.deepEqual(statusFrom({ ...quiet, frame: { x: 375, y: 0, width: 0, height: 0 } }), { bottom: null });
  assert.deepEqual(statusFrom({ width: 0, height: 0, frame: quiet.frame }), { bottom: null });
  assert.deepEqual(statusFrom({ ...quiet, frame: { x: 375, y: 0, width: 83, height: 667 } }), { bottom: null }, "a full-height strip isn't a status");
});

test("applyStatus sets <html> and takes it away when the column goes", () => {
  const r = root();
  applyStatus(statusFrom(grown), r);
  assert.equal(r.attrs.get("data-status"), "rail");
  assert.equal(r.props.get("--status-bottom"), "210px");
  applyStatus({ bottom: null }, r);
  assert.equal(r.attrs.has("data-status"), false);
  assert.equal(r.props.has("--status-bottom"), false);
});

test("startStatus follows the shell's reports, and does nothing without the plugin", async () => {
  startStatus(root(), undefined);
  const r = root();
  let listener: ((x: StatusReport) => void) | undefined;
  const native: StatusPlugin = { get: async () => quiet, addListener: (_e, l) => { listener = l; return { remove: async () => {} }; } };
  startStatus(r, native);
  await new Promise((done) => setTimeout(done));
  assert.equal(r.props.get("--status-bottom"), "165px");
  listener?.(grown);
  assert.equal(r.props.get("--status-bottom"), "210px");
});
