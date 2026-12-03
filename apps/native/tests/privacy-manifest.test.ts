// The iOS privacy manifest says what the 1.0 store build collects, and every
// line of it is backed by a row of the data map (docs/store/data-map.json),
// which names the code that stores the data. Store plan Task 1.3.
//
// EXPECTED_TYPES is the answer, checked by hand against the map: change it
// only together with the manifest, the map and docs/store/app-privacy-apple.md.
//
// Left out on purpose:
// - NSPrivacyCollectedDataTypeHealth. Only Juniors stores health data (a
//   child's medical note, junior_medical_notes, sealed). Juniors is hidden in
//   the 1.0 store build (owner decision D1), so the build collects none. Add
//   it in the release that shows Juniors in the app.
// - Location, contacts, audio, browsing and search history, credit info,
//   advertising data: the code collects none of them. (Card details are
//   declared: Stripe's form runs inside the app.) Vision reads the camera on the phone and
//   uploads no frames or video.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const REPO = new URL("../../../", import.meta.url);

const EXPECTED_TYPES: Record<string, { linked: boolean }> = {
  NSPrivacyCollectedDataTypeName: { linked: true },
  NSPrivacyCollectedDataTypeEmailAddress: { linked: true },
  NSPrivacyCollectedDataTypePhoneNumber: { linked: true },
  NSPrivacyCollectedDataTypePhotosorVideos: { linked: true },
  NSPrivacyCollectedDataTypeGameplayContent: { linked: true },
  NSPrivacyCollectedDataTypeCustomerSupport: { linked: true },
  NSPrivacyCollectedDataTypeOtherUserContent: { linked: true },
  NSPrivacyCollectedDataTypePurchaseHistory: { linked: true },
  NSPrivacyCollectedDataTypeUserID: { linked: true },
  NSPrivacyCollectedDataTypeDeviceID: { linked: true },
  NSPrivacyCollectedDataTypeProductInteraction: { linked: true },
  // Card details typed into Stripe's form inside the app (Stripe Elements in
  // the WebView): the stores count what third-party code in the app collects.
  NSPrivacyCollectedDataTypePaymentInfo: { linked: true },
  // The Social 18+ confirmation, declared as Play's "Other info" too.
  NSPrivacyCollectedDataTypeOtherDataTypes: { linked: true },
  // Sentry crash and diagnostic reports (store plan W4), scrubbed of the
  // person: not linked. W4 checks this against Sentry's own SDK manifest.
  NSPrivacyCollectedDataTypeCrashData: { linked: false },
  NSPrivacyCollectedDataTypeOtherDiagnosticData: { linked: false },
  // Sentry's own manifest (sentry-cocoa 9.28.0, shipped in @sentry/capacitor 4.6.0)
  // declares Performance Data as well, not linked, App Functionality. We send
  // none (no tracing, no app-hang or start-up timing), but the declaration
  // follows the SDK's so the two never disagree (store plan Task 4.1).
  NSPrivacyCollectedDataTypePerformanceData: { linked: false },
};

type Collected = { type: string; linked: boolean; tracking: boolean; purposes: string[] };

/** The collected-data entries of the manifest: a small reader for this one plist's shape. */
function collected(plist: string): Collected[] {
  const block = /<key>NSPrivacyCollectedDataTypes<\/key>\s*<array>([\s\S]*?)<\/array>\s*<key>NSPrivacyAccessedAPITypes/.exec(plist);
  assert.ok(block, "the manifest has NSPrivacyCollectedDataTypes");
  return [...block[1].matchAll(/<dict>([\s\S]*?)<\/dict>/g)].map(([, d]) => {
    const value = (key: string) => new RegExp(`<key>${key}</key>\\s*<(true|false)/>`).exec(d)?.[1];
    const purposes = /<key>NSPrivacyCollectedDataTypePurposes<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(d)?.[1] ?? "";
    return {
      type: /<key>NSPrivacyCollectedDataType<\/key>\s*<string>([^<]+)<\/string>/.exec(d)?.[1] ?? "",
      linked: value("NSPrivacyCollectedDataTypeLinked") === "true",
      tracking: value("NSPrivacyCollectedDataTypeTracking") !== "false",
      purposes: [...purposes.matchAll(/<string>([^<]+)<\/string>/g)].map((m) => m[1]),
    };
  });
}

type Field = { id: string; apple: string[]; linked: boolean; inStoreBuild: boolean; sources: string[]; processors: string[] };
type DataMap = { processors: { id: string; name: string }[]; fields: Field[] };

const plist = read("../ios/App/App/PrivacyInfo.xcprivacy");
const entries = collected(plist);
const map = JSON.parse(read("../../../docs/store/data-map.json")) as DataMap;

test("the manifest declares exactly the expected data types, each once", () => {
  const types = entries.map((e) => e.type);
  assert.equal(new Set(types).size, types.length, "a type is listed twice");
  assert.deepEqual([...types].sort(), Object.keys(EXPECTED_TYPES).sort());
});

test("nothing is used for tracking, every purpose is App Functionality, and linked is as expected", () => {
  assert.match(plist, /<key>NSPrivacyTracking<\/key>\s*<false\/>/);
  assert.match(plist, /<key>NSPrivacyTrackingDomains<\/key>\s*<array\/>/);
  for (const e of entries) {
    assert.equal(e.tracking, false, `${e.type} must not be tracking`);
    assert.deepEqual(e.purposes, ["NSPrivacyCollectedDataTypePurposeAppFunctionality"], e.type);
    assert.equal(e.linked, EXPECTED_TYPES[e.type]?.linked, `${e.type}: linked`);
  }
});

test("health data is not declared while Juniors is hidden in the store build", () => {
  assert.doesNotMatch(plist, /NSPrivacyCollectedDataTypeHealth/);
  const health = map.fields.filter((f) => f.apple.includes("NSPrivacyCollectedDataTypeHealth"));
  assert.ok(health.length > 0, "the map still records the Juniors medical note");
  for (const f of health) assert.equal(f.inStoreBuild, false, `${f.id} must stay out of the store build`);
});

test("every declared type is justified by a data-map row in the store build, linked the same way", () => {
  for (const e of entries) {
    const rows = map.fields.filter((f) => f.inStoreBuild && f.apple.includes(e.type));
    assert.ok(rows.length > 0, `${e.type}: no data-map row in the store build`);
    assert.equal(rows.some((f) => f.linked), e.linked, `${e.type}: the map's rows say linked=${rows.some((f) => f.linked)}`);
  }
  // And the other way round: a store-build row with an Apple type is declared.
  const declared = new Set(entries.map((e) => e.type));
  for (const f of map.fields.filter((f) => f.inStoreBuild)) {
    for (const type of f.apple) assert.ok(declared.has(type), `${f.id} says ${type}, which the manifest doesn't declare`);
  }
});

test("every data-map row names source files that exist and processors that are listed", () => {
  const processors = new Set(map.processors.map((p) => p.id));
  const ids = map.fields.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length, "a field id is used twice");
  for (const f of map.fields) {
    assert.ok(f.sources.length > 0, `${f.id}: no source file`);
    for (const file of f.sources) assert.ok(existsSync(new URL(file, REPO)), `${f.id}: ${file} doesn't exist`);
    for (const p of f.processors) assert.ok(processors.has(p), `${f.id}: processor ${p} isn't in the processors list`);
  }
});

test("the required-reason APIs Sentry's iOS SDK uses are declared (its manifest is not merged for a static library)", () => {
  // sentry-cocoa 9.28.0 PrivacyInfo.xcprivacy: UserDefaults CA92.1, SystemBootTime 35F9.1, FileTimestamp C617.1.
  for (const [category, reason] of [
    ["NSPrivacyAccessedAPICategoryUserDefaults", "CA92.1"],
    ["NSPrivacyAccessedAPICategorySystemBootTime", "35F9.1"],
    ["NSPrivacyAccessedAPICategoryFileTimestamp", "C617.1"],
  ]) {
    assert.match(plist, new RegExp(`<string>${category}</string>\\s*<key>NSPrivacyAccessedAPITypeReasons</key>\\s*<array>(?:<string>[^<]+</string>)*<string>${reason.replace(".", "\\.")}</string>`), `${category} ${reason}`);
  }
});

test("Sentry is in the data map for the store build, not linked, and its code is named", () => {
  const row = map.fields.find((f) => f.id === "diagnostics.crash");
  assert.ok(row);
  assert.equal(row.inStoreBuild, true);
  assert.equal(row.linked, false);
  assert.ok(row.apple.includes("NSPrivacyCollectedDataTypePerformanceData"));
  assert.ok(row.sources.includes("packages/core/src/crash-config.ts"));
});
