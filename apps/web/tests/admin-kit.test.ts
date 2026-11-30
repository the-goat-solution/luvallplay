// Track A step A4: the admin kit (components/admin/kit). Pages move to it as
// they're touched; this keeps the inline styles they replace from growing.
// The form fields (TextField and friends) render the markup pages wrote by
// hand; moving a page to them is checked with the before/after captures
// (scripts/admin-snapshot), as for the Settings page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const WEB = new URL("..", import.meta.url).pathname;

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) files(full, out);
    else if (name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

// Inline style objects in the admin, today. A page that moves a style into the
// kit lowers it; lower this number in the same change. It may never go up.
const INLINE_STYLES_ALLOWED = 289;

test("the admin's inline styles only go down (use the kit: components/admin/kit)", () => {
  const count = [...files(join(WEB, "app/admin")), ...files(join(WEB, "components/admin"))]
    .reduce((n, f) => n + (readFileSync(f, "utf8").match(/style=\{\{/g)?.length ?? 0), 0);
  assert.ok(count <= INLINE_STYLES_ALLOWED, `${count} inline styles in the admin, ${INLINE_STYLES_ALLOWED} allowed: use the kit instead of style={{…}}`);
  assert.equal(count, INLINE_STYLES_ALLOWED, `the admin now has ${count} inline styles: lower INLINE_STYLES_ALLOWED to ${count}`);
});

