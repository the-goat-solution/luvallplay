// The gates in front of creating a club (lib/onboarding/gate.ts): step 11 on
// production (creationGate), the build plan's §11.3 readiness gates ticked
// with evidence (test plan §3.18: outsideClubGate), and the public "Start
// your club" application, off by default (selfServeGate). Pure: no database.
// Also the reserved addresses of a public application, the staff email's
// words, and that every create path asks the gates.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { onboarding } from "@luvallplay/i18n/onboarding";
import { RESERVED_SLUGS as HOST_SLUGS, readDraft } from "@luvallplay/core/onboarding";
import {
  READINESS_GATES,
  READINESS_GATE_IDS,
  creationGate,
  isEvidenceUrl,
  isReadinessGateId,
  openReadinessGates,
  outsideClubGate,
  readinessRequired,
  selfServeGate,
  type TickedGate,
} from "../lib/onboarding/gate.ts";
import { RESERVED_SLUGS, type Onboarding } from "../lib/onboarding/store.ts";
import { applicationAlertText, staffRecipients } from "../lib/onboarding/notify.ts";
import { CLUB_SLUG } from "../lib/constants.ts";

const tick = (gate: string, evidenceUrl = `https://docs.example/${gate}`): TickedGate => ({ gate, evidenceUrl, tickedBy: 1, tickedAt: "2026-12-10T00:00:00.000Z" });
const FOUR = ["legal_pack", "accounts_domains_trademark", "ip_licence_audit", "cost_model_metering"];
const ALL = [...FOUR, "vietnam_counsel"].map((g) => tick(g));
const PROD_STEP_11 = { VERCEL_ENV: "production", TENANT_SCOPE: "enforce", APP_DATABASE_URL: "postgres://x" };

test("§11.3's gates, in its order: the four hard gates, then Vietnam's", () => {
  assert.deepEqual(READINESS_GATES.map((g) => g.id), [...FOUR, "vietnam_counsel"]);
  assert.deepEqual([...READINESS_GATE_IDS], READINESS_GATES.map((g) => g.id));
  assert.deepEqual(READINESS_GATES.map((g) => g.scope), ["all", "all", "all", "all", "vietnam"]);
  for (const g of READINESS_GATES) assert.ok(g.title && g.what.length > 40 && g.evidence, g.id);
  assert.ok(isReadinessGateId("legal_pack"));
  assert.equal(isReadinessGateId("anything"), false);
});

test("every gate has its words in English and Vietnamese", () => {
  for (const g of READINESS_GATE_IDS) {
    for (const key of [`gate_${g}`, `gate_${g}_d`]) {
      assert.ok((onboarding.en as Record<string, string>)[key], `en ${key}`);
      assert.ok((onboarding.vi as Record<string, string>)[key], `vi ${key}`);
    }
  }
});

test("an evidence link is an https address, nothing else", () => {
  assert.ok(isEvidenceUrl("https://drive.example/folder/legal-pack"));
  for (const bad of ["", "http://x.example/a", "javascript:alert(1)", "https://", "https://user:pw@x.example/", `https://x.example/${"a".repeat(500)}`, "ftp://x"]) assert.equal(isEvidenceUrl(bad), false, bad);
});

test("open gates: the four for any club, Vietnam's too for a club in Vietnam; a tick without good evidence doesn't count", () => {
  assert.deepEqual(openReadinessGates([]), FOUR);
  assert.deepEqual(openReadinessGates([], "VN"), [...FOUR, "vietnam_counsel"]);
  assert.deepEqual(openReadinessGates(FOUR.map((g) => tick(g)), "NZ"), []);
  assert.deepEqual(openReadinessGates(FOUR.map((g) => tick(g)), "VN"), ["vietnam_counsel"]);
  assert.deepEqual(openReadinessGates([tick("legal_pack", "http://insecure.example")]), FOUR);
  assert.deepEqual(openReadinessGates(ALL, "VN"), []);
});

test("creationGate is unchanged: production only once step 11 is live", () => {
  assert.deepEqual(creationGate({}), { allowed: true });
  assert.deepEqual(creationGate({ VERCEL_ENV: "production" }), { allowed: false, reason: "before_step_11" });
  assert.deepEqual(creationGate(PROD_STEP_11), { allowed: true });
});

test("§3.18: production refuses an outside club until every gate is ticked; previews and local keep working unless asked", () => {
  assert.equal(readinessRequired({}), false);
  assert.equal(readinessRequired({ VERCEL_ENV: "preview" }), false);
  assert.equal(readinessRequired({ VERCEL_ENV: "production" }), true);
  assert.equal(readinessRequired({ REQUIRE_READINESS_GATES: "on" }), true);
  assert.deepEqual(outsideClubGate({}, [], "NZ"), { allowed: true }, "local: the wizard works end to end");
  assert.deepEqual(outsideClubGate({ VERCEL_ENV: "preview", REQUIRE_READINESS_GATES: "on" }, [], "NZ"), { allowed: false, reason: "gates_open", open: FOUR });
  assert.deepEqual(outsideClubGate({ VERCEL_ENV: "production" }, ALL, "NZ"), { allowed: false, reason: "before_step_11" }, "step 11 first");
  assert.deepEqual(outsideClubGate(PROD_STEP_11, [], "NZ"), { allowed: false, reason: "gates_open", open: FOUR });
  assert.deepEqual(outsideClubGate(PROD_STEP_11, FOUR.slice(0, 3).map((g) => tick(g)), "NZ"), { allowed: false, reason: "gates_open", open: ["cost_model_metering"] });
  assert.deepEqual(outsideClubGate(PROD_STEP_11, FOUR.map((g) => tick(g)), "NZ"), { allowed: true });
  assert.deepEqual(outsideClubGate(PROD_STEP_11, FOUR.map((g) => tick(g)), "VN"), { allowed: false, reason: "gates_open", open: ["vietnam_counsel"] });
  assert.deepEqual(outsideClubGate(PROD_STEP_11, ALL, "VN"), { allowed: true });
});

test("the public application is off by default, everywhere, whatever is ticked", () => {
  for (const env of [{}, { VERCEL_ENV: "preview" }, PROD_STEP_11, { SELF_SERVE_CLUBS: "yes" }, { SELF_SERVE_CLUBS: "ON" }]) {
    assert.deepEqual(selfServeGate(env, ALL), { allowed: false, reason: "flag_off" }, JSON.stringify(env));
  }
  assert.deepEqual(selfServeGate({ SELF_SERVE_CLUBS: "on" }, []), { allowed: false, reason: "gates_open", open: FOUR }, "the gates count off production too");
  assert.deepEqual(selfServeGate({ SELF_SERVE_CLUBS: "on", VERCEL_ENV: "production" }, ALL), { allowed: false, reason: "before_step_11" });
  assert.deepEqual(selfServeGate({ SELF_SERVE_CLUBS: "on", ...PROD_STEP_11 }, FOUR.map((g) => tick(g))), { allowed: true });
  assert.deepEqual(selfServeGate({ SELF_SERVE_CLUBS: " on " }, FOUR.map((g) => tick(g))), { allowed: true });
});

test("a public application can't ask for the platform's own addresses or the built-in club's", () => {
  for (const slug of ["admin", "api", "www", "app", "mail", "start", "support", "luvallplay", "login", "terms", "privacy", CLUB_SLUG]) assert.ok(RESERVED_SLUGS.has(slug), slug);
  for (const slug of HOST_SLUGS) assert.ok(RESERVED_SLUGS.has(slug), `${slug} (the core list) is kept too`);
  assert.equal(RESERVED_SLUGS.has("kea-shuttlers"), false);
});

test("the staff email names the club and its address, never the applicant", () => {
  const o: Onboarding = {
    id: 7,
    draft: readDraft({ club: { name: "Kea Shuttlers", slug: "kea-shuttlers", country: "NZ" }, owner: { name: "Aroha Ngata", email: "aroha@kea.example" } }),
    step: 4,
    status: "submitted",
    source: "self_serve",
    clubId: null,
    applicantPlayerId: 3,
    submittedAt: "2026-12-10T00:00:00.000Z",
    termsVersion: "2026-12",
    reviewNote: null,
    mapping: null,
    lastImport: null,
    updatedAt: "2026-12-10T00:00:00.000Z",
  };
  const text = applicationAlertText(o, "kea-shuttlers.luvallplay.com");
  assert.equal(text.subject, "Club application #7: Kea Shuttlers");
  assert.match(text.lines.join(" "), /kea-shuttlers\.luvallplay\.com/);
  assert.doesNotMatch(JSON.stringify(text), /aroha|Ngata/i);
});

test("every path that creates a club asks the gates: Create, the import's Create, and Approve", () => {
  const src = readFileSync(new URL("../app/admin/(console)/platform/clubs/actions.ts", import.meta.url), "utf8");
  const body = (name: string) => {
    const at = src.indexOf(`export async function ${name}(`);
    assert.ok(at >= 0, name);
    const next = src.indexOf("\nexport async function ", at + 1);
    return src.slice(at, next === -1 ? undefined : next);
  };
  for (const name of ["createClubAction", "importSpreadsheetAction", "approveApplicationAction"]) {
    const b = body(name);
    assert.match(b, /creationGate\(\)|creationRefusal\(/, `${name}: step 11`);
    assert.match(b, /creationRefusal\(|outsideClubGate\(/, `${name}: the readiness gates`);
    assert.ok(b.indexOf("createClubFor(") > Math.max(b.indexOf("creationRefusal("), b.indexOf("outsideClubGate(")), `${name}: the gates come before Create`);
  }
  assert.match(body("tickGateAction"), /requireFreshAdminActor/, "a tick needs a fresh sign-in code");
  assert.match(body("tickGateAction"), /isEvidenceUrl\(/);
  assert.match(body("approveApplicationAction"), /requireFreshAdminActor/);
  assert.match(body("approveApplicationAction"), /sendOwnerLink\(/, "the applicant is emailed");
  assert.match(body("declineApplicationAction"), /sendApplicantEmail\(/, "the applicant is emailed the reason");
  for (const name of ["approveApplicationAction", "declineApplicationAction", "tickGateAction", "untickGateAction"]) assert.match(body(name), /recordAdminAction\(/, `${name} is audited`);
});

test("migration 0070 is additive and safe on the live table", () => {
  const text = readFileSync(new URL("../../../packages/db/migrations/0070_self_serve_clubs.sql", import.meta.url), "utf8");
  const code = text.replace(/^--.*$/gm, "");
  assert.doesNotMatch(code, /DROP (TABLE|COLUMN)|UPDATE |DELETE FROM|ALTER COLUMN|TRUNCATE/i, "no row or column changes");
  assert.match(code, /ADD COLUMN source text DEFAULT 'console' NOT NULL/, "a constant default: no rewrite");
  // Every constraint added to the existing table is NOT VALID, then validated on its own.
  const added = [...code.matchAll(/ALTER TABLE club_onboardings ADD CONSTRAINT (\w+)[^;]*;/g)];
  assert.ok(added.length >= 5);
  for (const [stmt, name] of added) {
    assert.match(stmt, /NOT VALID;$/, name);
    assert.match(code, new RegExp(`ALTER TABLE club_onboardings VALIDATE CONSTRAINT ${name};`), name);
  }
  assert.doesNotMatch(code, /SET (LOCAL )?lock_timeout/, "the runner's 3 s lock_timeout applies");
  assert.match(code, /GRANT SELECT, INSERT, UPDATE, DELETE ON platform_readiness_gates TO luvallplay_app/);
});

test("the owner's waiver opens both gates with nothing ticked, and only when it says 'on'", async () => {
  const { gatesWaived } = await import("../lib/onboarding/gate.ts");
  const prod = { VERCEL_ENV: "production", TENANT_SCOPE: "enforce", APP_DATABASE_URL: "x", SELF_SERVE_CLUBS: "on" };
  assert.equal(outsideClubGate(prod, [], "NZ").allowed, false);
  assert.equal(selfServeGate(prod, []).allowed, false);
  const waived = { ...prod, READINESS_GATES_WAIVED: "on" };
  assert.equal(gatesWaived(waived), true);
  assert.equal(outsideClubGate(waived, [], "VN").allowed, true);
  assert.equal(selfServeGate(waived, []).allowed, true);
  for (const v of ["", "off", "true", "1", "ON "]) assert.equal(gatesWaived({ READINESS_GATES_WAIVED: v }), v === "ON " ? false : false);
  // It does not override the other conditions: the flag off, or before step 11.
  assert.equal(selfServeGate({ ...waived, SELF_SERVE_CLUBS: "" }, []).allowed, false);
  assert.equal(selfServeGate({ ...waived, TENANT_SCOPE: "" }, []).allowed, false);
});

test("staffRecipients: admins plus the hello inbox, once each; the env can change or silence it", () => {
  assert.deepEqual(staffRecipients(["a@x.test"], {}), ["a@x.test", "hello@luvallplay.com"]);
  assert.deepEqual(staffRecipients(["Hello@Luvallplay.com", "a@x.test"], {}), ["Hello@Luvallplay.com", "a@x.test"]);
  assert.deepEqual(staffRecipients(["a@x.test"], { START_ALERT_EMAIL: "ops@x.test" }), ["a@x.test", "ops@x.test"]);
  assert.deepEqual(staffRecipients(["a@x.test"], { START_ALERT_EMAIL: "off" }), ["a@x.test"]);
  assert.deepEqual(staffRecipients([], {}), ["hello@luvallplay.com"]);
});
