// The TEST ribbon of a store test build (apps/native/scripts/build-web.mjs,
// NATIVE_TEST_BUILD=1; ios-release.yml with server "test"). Such a build
// talks to the test copy of the clubs, never the live ones, so every screen
// says so: a corner ribbon that never takes a tap, and a line for screen
// readers. Its look is in styles/test-build.css (no inline styles: CSP),
// loaded beside it by main.tsx.

export const TEST_RIBBON_LABEL = "Test build: test clubs and made-up data, not the live app";

export function showTestRibbon(doc: Document): HTMLElement {
  const existing = doc.querySelector<HTMLElement>(".test-build-ribbon");
  if (existing) return existing;
  const el = doc.createElement("div");
  el.className = "test-build-ribbon";
  el.setAttribute("role", "note");
  el.setAttribute("aria-label", TEST_RIBBON_LABEL);
  el.textContent = "TEST";
  doc.body.appendChild(el);
  return el;
}
