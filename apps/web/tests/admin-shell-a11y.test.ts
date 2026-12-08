// W7 7.5: the admin frame's accessibility basics, pinned so they stay: small
// text readable on the sidebar, a way past the menu, the page's language, the
// closed phone menu out of the tab order, and focus rings on every control.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { admin, at } from "@luvallplay/i18n/admin";

const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const css = read("components/admin/shell/shell.module.css");
const shell = read("components/admin/shell/AdminShell.tsx");

function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** The `color:` of a rule's first declaration block, by its selector. */
const colorOf = (selector: string): string => {
  const m = new RegExp(`\\n\\${selector}\\s*\\{[^}]*?\\bcolor:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  assert.ok(m, `${selector} has a colour`);
  return m![1];
};

test("the sidebar's small text is readable (WCAG AA, 4.5:1) on its grey", () => {
  const SIDEBAR = "#f6f7f9";
  for (const sel of [".brandSub", ".groupLabel", ".who", ".item", ".footerLink"]) {
    assert.ok(contrast(colorOf(sel), SIDEBAR) >= 4.5, `${sel} ${colorOf(sel)} on ${SIDEBAR}: ${contrast(colorOf(sel), SIDEBAR).toFixed(2)}:1`);
  }
});

test("the frame has a skip link, a labelled menu, a main landmark to land on, and the person's language", () => {
  assert.match(shell, /href="#admin-main"/, "skip link");
  assert.match(shell, /<main[^>]*id="admin-main"[^>]*tabIndex=\{-1\}/, "the skip link's target");
  assert.match(shell, /<nav[^>]*aria-label=\{at\(tl, "shell_main_menu"\)\}/, "the menu is a named landmark");
  assert.match(shell, /className=\{s\.shell\}[^>]*lang=\{tl === "zh" \? "zh-Hans" : lang\}/, "the frame says which language it is in (Chinese is zh-Hans)");
  assert.match(css, /\.skipLink\b[\s\S]*?:focus/, "the skip link shows when focused");
  for (const k of ["shell_skip", "shell_main_menu", "shell_new_tab", "shell_new_count"] as const) {
    assert.ok(k in admin.en, k);
    assert.notEqual(at("vi", k, { n: 3 }), at("en", k, { n: 3 }), `${k} is translated`);
  }
});

test("on a phone the closed menu can't be tabbed into, and every control shows a focus ring", () => {
  assert.match(css, /@media \(max-width: 900px\)[\s\S]*\.sidebar\s*\{[^}]*visibility:\s*hidden/, "closed menu is hidden from the keyboard");
  assert.match(css, /\.sidebarOpen\s*\{[^}]*visibility:\s*visible/);
  for (const sel of [".item", ".footerLink", ".menuButton", ".closeButton", ".brandLink"]) {
    assert.match(css, new RegExp(`\\${sel}:focus-visible`), `${sel} has a focus ring`);
  }
  assert.match(shell, /\.focus\(\)/, "focus moves into the menu when it opens and back when it closes");
});

test("a count badge never speaks English to a Vietnamese reader", () => {
  const kit = read("components/admin/kit/index.tsx");
  assert.doesNotMatch(kit, /aria-label=\{`\$\{n\} new`\}/);
});
