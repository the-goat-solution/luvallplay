// The TEST ribbon of a store test build (lib/test-build.ts, main.tsx).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { showTestRibbon, TEST_RIBBON_LABEL } from "../src/lib/test-build.ts";

function fakeDocument() {
  const children: Record<string, unknown>[] = [];
  const doc = {
    children,
    querySelector: (sel: string) => children.find((c) => sel === `.${c.className}`) ?? null,
    createElement: () => {
      const attrs: Record<string, string> = {};
      return { className: "", textContent: "", attrs, setAttribute: (k: string, v: string) => (attrs[k] = v) };
    },
    body: { appendChild: (el: Record<string, unknown>) => children.push(el) },
  };
  return doc;
}

test("a test build shows one TEST ribbon, labelled for screen readers", () => {
  const doc = fakeDocument();
  const el = showTestRibbon(doc as unknown as Document) as unknown as { className: string; textContent: string; attrs: Record<string, string> };
  assert.equal(el.className, "test-build-ribbon");
  assert.equal(el.textContent, "TEST");
  assert.equal(el.attrs.role, "note");
  assert.equal(el.attrs["aria-label"], TEST_RIBBON_LABEL);
  showTestRibbon(doc as unknown as Document);
  assert.equal(doc.children.length, 1, "shown once");
});

test("the ribbon comes only with VITE_TEST_BUILD=1, never takes a tap, and sits clear of the status bar", () => {
  const main = readFileSync(new URL("../src/main.tsx", import.meta.url), "utf8");
  assert.match(main, /if \(import\.meta\.env\.VITE_TEST_BUILD === "1"\) \{\n\s+void Promise\.all\(\[import\("\.\/lib\/test-build\.ts"\), import\("\.\/styles\/test-build\.css"\)\]\)/);
  const css = readFileSync(new URL("../src/styles/test-build.css", import.meta.url), "utf8");
  assert.match(css, /pointer-events: none/);
  assert.match(css, /position: fixed/);
  assert.match(css, /env\(safe-area-inset-top/);
});
