// Club onboarding (lane O): its words in English and Vietnamese
// (packages/i18n/src/onboarding.ts), and every key the screens build from a
// value (a field, a preset, a day, a row's problem, a file's error) exists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { onboarding, ot, isOnboardingKey } from "@luvallplay/i18n/onboarding";
import { IMPORT_FIELDS, ONBOARDING_SPORTS, PRESETS, WEEKDAYS, draftProblems, normaliseRows, cleanMapping, readDraft } from "@luvallplay/core/onboarding";
import { at } from "@luvallplay/i18n/admin";
import { COLOR_SCHEMES } from "@luvallplay/ui";
import { auditLabel } from "../lib/admin-audit-labels.ts";

test("Vietnamese has exactly the English keys, none empty, with the same {placeholders}", () => {
  assert.deepEqual(Object.keys(onboarding.vi).sort(), Object.keys(onboarding.en).sort());
  const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
  for (const [key, en] of Object.entries(onboarding.en)) {
    const vi = (onboarding.vi as Record<string, string>)[key];
    assert.ok(vi.trim(), `${key} is empty in Vietnamese`);
    assert.equal(ph(vi), ph(en), `${key} placeholders`);
  }
});

test("every key the screens build from a value exists", () => {
  const built = [
    ...IMPORT_FIELDS.map((f) => `field_${f}`),
    ...PRESETS.flatMap((p) => [`preset_${p}`, `preset_${p}_d`]),
    ...WEEKDAYS.map((d) => `day_${d}`),
    ...ONBOARDING_SPORTS.map((s) => `sport_${s}`),
    ...["empty", "too_big", "unpacks_too_big", "too_many_rows", "too_many_columns", "old_excel", "unreadable", "wrong_type", "missing", "rate_limited"].map((e) => `file_${e}`),
    ...["dmy", "mdy", "ymd"].map((o) => `order_${o}`),
    ...COLOR_SCHEMES.map((s) => `scheme_${s.id}`),
    "create_failed",
    "owner_rate_limited",
  ];
  assert.deepEqual(built.filter((k) => !isOnboardingKey(k)), []);
});

test("every problem the rules can report has words", () => {
  const empty = readDraft({ club: { contactEmail: "nope", slug: "x" }, look: { scheme: null }, setup: { playDays: [{ day: "monday", start: "20:00", end: "19:00" }] } });
  for (const p of draftProblems(empty)) assert.ok(isOnboardingKey(p.key), p.key);
  assert.ok(isOnboardingKey("err_slug_reserved") && isOnboardingKey("err_slug_taken"));
  const rows = normaliseRows(
    [["", "", "x", "y", "z", "q"], ["a", "not-email", "", "", "", ""], ["a", "a@b.co", "1", "Weekly", "40/40/2026", "Funday"], ["a", "a@b.co", "", "", "", ""]],
    cleanMapping(["full_name", "email", "phone", "membership_plan", "membership_end", "membership_day"], 6),
    { hints: { dateOrder: "dmy" }, callingCode: "64", membershipDays: ["tuesday"], cycleDays: { monthly: 28, quarterly: 84 }, memberships: true },
  );
  for (const r of [...rows.problems, ...rows.warnings]) for (const k of r.problems) assert.ok(isOnboardingKey(k), k);
  assert.ok(isOnboardingKey("row_deleted_account") && isOnboardingKey("row_memberships_off") && isOnboardingKey("row_end_before_start"));
});

test("messages are filled and follow the language", () => {
  assert.equal(ot("en", "import_button", { n: 12 }), "Import 12 players");
  assert.equal(ot("vi", "import_button", { n: 12 }), "Nhập 12 người chơi");
  assert.equal(at("vi", "nav_new_clubs"), "Câu lạc bộ mới");
  for (const code of ["platform.club_created", "platform.club_import", "platform.club_owner_link", "platform.club_removed", "platform.club_application_approved", "platform.club_application_declined", "platform.readiness_gate_ticked", "platform.readiness_gate_unticked"]) assert.notEqual(auditLabel(code), code, code);
});
