// The notification kinds and types live in packages/core/src/notices.ts. Everything
// that has to know about them is checked here, so adding a notification (or a kind)
// in one place and forgetting another fails the build, not a person's phone.
// See docs/NOTIFICATIONS.md. No database.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { NOTICE_TYPES, PUSH_KINDS, PUSH_KINDS_DEFAULT_ON, isNoticeType } from "@luvallplay/core/notices";
import { pushKindSchema } from "@luvallplay/api/schemas";
import { PUSH_CATEGORIES } from "../lib/push/devices.ts";

const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
const en = read("../../../packages/i18n/src/app-en.ts");
const vi = read("../../../packages/i18n/src/app-vi.ts");

test("one list of kinds: the server, the API, the database and the Settings screen agree", () => {
  assert.deepEqual([...PUSH_CATEGORIES], [...PUSH_KINDS]);
  assert.deepEqual([...pushKindSchema.options].sort(), [...PUSH_KINDS].sort());
  const settings = read("../../app/src/screens/settings/Notifications.tsx");
  const schema = read("../../../packages/db/schema.ts");
  const check = schema.match(/push_prefs_category_check", sql`([^`]+)`/)?.[1] ?? "";
  for (const kind of PUSH_KINDS) {
    assert.ok(settings.includes(`["${kind}", "push_kind_${kind}"]`), `Settings has no switch for "${kind}"`);
    assert.ok(en.includes(`push_kind_${kind}:`), `English label push_kind_${kind} is missing`);
    assert.ok(vi.includes(`push_kind_${kind}:`), `Vietnamese label push_kind_${kind} is missing`);
    assert.ok(check.includes(`'${kind}'::text`), `push_prefs_category_check in packages/db/schema.ts doesn't allow "${kind}"`);
    // Turning push on starts every kind on.
    assert.ok(new RegExp(`\\b${kind}: true\\b`).test(settings.slice(settings.indexOf("mutateAsync"))), `turning push on doesn't switch "${kind}" on`);
  }
  assert.ok(PUSH_KINDS_DEFAULT_ON.every((k) => (PUSH_KINDS as readonly string[]).includes(k)));
});

test("the newest migration allows every kind (the CHECK is rewritten whenever a kind is added)", () => {
  const files = fs.readdirSync(new URL("../../../packages/db/migrations/", import.meta.url)).filter((f) => /^\d{4}_.*push.*kind.*\.sql$/.test(f)).sort();
  const sql = read(`../../../packages/db/migrations/${files.at(-1)}`);
  for (const kind of PUSH_KINDS) assert.ok(sql.includes(`'${kind}'`), `${files.at(-1)} doesn't allow "${kind}"`);
  const dump = read("../../../docs/schema/production.sql");
  for (const kind of PUSH_KINDS) assert.ok(dump.match(/push_prefs_category_check[^\n]+/)?.[0].includes(`'${kind}'::text`), `docs/schema/production.sql doesn't allow "${kind}"`);
});

test("every type belongs to a real kind, has a picture the app draws, and a known tone", () => {
  const icons = read("../../app/src/components/Icon.tsx");
  for (const [type, style] of Object.entries(NOTICE_TYPES)) {
    assert.ok((PUSH_KINDS as readonly string[]).includes(style.kind), `${type}: unknown kind ${style.kind}`);
    assert.ok(new RegExp(`^  ["]?${style.icon}["]?: \\[`, "m").test(icons), `${type}: the app has no "${style.icon}" icon`);
    assert.ok(["primary", "accent", "heart"].includes(style.tone), `${type}: unknown tone`);
  }
  // Each plain kind is also a type, so its notice has a banner even without a more specific type.
  for (const kind of PUSH_KINDS.filter((k) => k !== "social")) assert.ok(isNoticeType(kind), `kind "${kind}" has no notice type of its own`);
  // Every kind is reachable: at least one type sends it.
  for (const kind of PUSH_KINDS) assert.ok(Object.values(NOTICE_TYPES).some((s) => s.kind === kind), `no type uses kind "${kind}"`);
  assert.equal(isNoticeType("nope"), false);
  assert.equal(isNoticeType("toString"), false);
});
