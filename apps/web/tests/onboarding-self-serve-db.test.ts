// A club's application from the public "Start your club" page (onboarding
// plan O-4; migration 0070) against a real Postgres (DATA_GUARD_TEST_URL), in
// its own onboarding_ss_* database, migrated and seeded with the golden data:
//
// - an applicant has one open application; their draft reserves no address;
// - submit checks the answers and the address (reserved, taken), makes the
//   owner's email the applicant's own, and writes NO tenants row;
// - a submitted application reserves its address; approve is the existing
//   Create (now also for 'submitted'); decline keeps the reason;
// - stale drafts expire (only applicants' unsubmitted ones), with their files;
// - the readiness gates are ticked, re-ticked and unticked;
// - every platform admin is emailed about a new application, nobody else.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import pg from "pg";
import { MODULES } from "@luvallplay/modules";
import { readDraft } from "@luvallplay/core/onboarding";
import { migrate } from "../scripts/db/migrate.mjs";
import { createClub, type CreateDeps } from "../lib/onboarding/create-club.ts";
import {
  declineOnboarding,
  expireStaleDrafts,
  getApplicantOnboarding,
  getOnboarding,
  listOnboardings,
  listReadinessGates,
  listSubmitted,
  saveApplicantAnswers,
  selfServeSlugProblem,
  slugAvailable,
  startOnboarding,
  startSelfServeOnboarding,
  submitOnboarding,
  tickReadinessGate,
  untickReadinessGate,
  type Db,
} from "../lib/onboarding/store.ts";
import { tellStaffAboutApplication } from "../lib/onboarding/notify.ts";
import { expireSelfServeDrafts } from "../lib/housekeeping.ts";
import { openReadinessGates } from "../lib/onboarding/gate.ts";
import { CLUB_SLUG } from "../lib/constants.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `onboarding_ss_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const MODS = MODULES.map((m) => ({ id: m.id, core: m.core, requires: m.requires, payments: m.payments, paymentModes: m.paymentModes, availability: m.availability }));

describe("self-serve club applications on a migrated database", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  let db: Db;
  const urlFor = (name: string) => Object.assign(new URL(BASE_URL!), { pathname: `/${name}` }).toString();
  const one = async (text: string, params: unknown[] = []) => (await c.query(text, params)).rows[0];
  const n = async (text: string, params: unknown[] = []) => Number((await one(text, params)).n);
  const account = async (email: string) => Number((await one(`INSERT INTO players (email, first_name) VALUES ($1, 'Test') RETURNING id`, [email])).id);

  const draft = readDraft({
    club: { name: "Kiwi Smashers", shortName: "Kiwi", slug: "kiwi-smashers", sport: "badminton", country: "NZ", city: "Napier", timezone: "Pacific/Auckland" },
    owner: { name: "Rua Tane", email: "someone-else@example.com" },
    look: { scheme: "court-green", logoUrl: "https://store.example/clubs/new-1/logo.png" },
    setup: { preset: "social", paymentMode: "free", playDays: [{ day: "thursday", start: "19:00", end: "21:00", venue: "Hall", courts: 2 }] },
  });

  let alice = 0;
  let bob = 0;
  before(async () => {
    assert.ok(BASE_URL, "DATA_GUARD_TEST_URL must be set (DATA_GUARD_REQUIRE_DB=1)");
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${NAME}`);
    await admin.end();
    c = new pg.Client({ connectionString: urlFor(NAME) });
    await c.connect();
    await migrate(c, { log: () => {} });
    await c.query(SEED);
    db = c as unknown as Db;
    alice = await account("alice.applicant@example.com");
    bob = await account("bob.applicant@example.com");
  });

  after(async () => {
    await c?.end();
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.end();
  });

  let id = 0;
  test("an applicant has one open application, and their draft reserves no address", async () => {
    const first = await startSelfServeOnboarding(db, alice, draft);
    assert.equal(first.created, true);
    id = first.id;
    const again = await startSelfServeOnboarding(db, alice, readDraft({}));
    assert.deepEqual(again, { id, created: false }, "the same application, not a second one");
    const [x, y] = await Promise.all([startSelfServeOnboarding(db, bob, readDraft({})), startSelfServeOnboarding(db, bob, readDraft({}))]);
    assert.equal(x.id, y.id, "two presses at once make one row");
    assert.equal(await n(`SELECT count(*) AS n FROM club_onboardings WHERE applicant_player_id = $1`, [bob]), 1);
    const o = await getApplicantOnboarding(db, alice);
    assert.equal(o?.source, "self_serve");
    assert.equal(o?.status, "draft");
    assert.equal(o?.applicantPlayerId, alice);
    assert.ok(await slugAvailable(db, "kiwi-smashers", null), "an unsubmitted public draft holds nothing");
    assert.equal(await saveApplicantAnswers(db, id, bob, readDraft({}), 2), false, "only the applicant saves their draft");
    assert.ok(await saveApplicantAnswers(db, id, alice, draft, 2));
    assert.equal((await listOnboardings(db)).some((r) => r.id === id), false, "the console's list doesn't show applicants' drafts");
  });

  test("the address: reserved words and the built-in club's are refused, a console draft's is taken", async () => {
    assert.equal(await selfServeSlugProblem(db, "start", id), "err_slug_reserved");
    assert.equal(await selfServeSlugProblem(db, CLUB_SLUG, id), "err_slug_reserved");
    assert.equal(await selfServeSlugProblem(db, "x", id), "err_slug");
    assert.equal(await selfServeSlugProblem(db, "kiwi-smashers", id), null);
    const consoleDraft = await startOnboarding(c, 1, readDraft({ club: { name: "Console Club", slug: "console-club" } }));
    assert.equal(await selfServeSlugProblem(db, "console-club", id), "err_slug_taken");
    assert.ok(consoleDraft > 0);
  });

  test("submit: checks the answers, makes the owner's email the applicant's, and writes no club", async () => {
    const tenants = await n(`SELECT count(*) AS n FROM tenants`);
    const applicant = { playerId: alice, email: "alice.applicant@example.com" };
    assert.deepEqual(await submitOnboarding(db, id, { playerId: bob, email: "bob.applicant@example.com" }, "2026-12"), { ok: false, reason: "not_found" }, "only the applicant submits");
    assert.deepEqual(await submitOnboarding(db, id, applicant, " "), { ok: false, reason: "terms" });
    await saveApplicantAnswers(db, id, alice, readDraft({ ...draft, club: { ...draft.club, slug: "support" } }), 3);
    const reserved = await submitOnboarding(db, id, applicant, "2026-12");
    assert.equal(reserved.ok, false);
    assert.deepEqual(!reserved.ok && reserved.reason === "problems" && reserved.problems.map((p) => p.key), ["err_slug_reserved"]);
    await saveApplicantAnswers(db, id, alice, draft, 3);
    const r = await submitOnboarding(db, id, applicant, "2026-12");
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.onboarding.status, "submitted");
    assert.equal(r.onboarding.draft.owner.email, "alice.applicant@example.com", "the owner is the applicant, by their verified email");
    assert.equal(r.onboarding.termsVersion, "2026-12");
    assert.ok(r.onboarding.submittedAt);
    assert.equal(await n(`SELECT count(*) AS n FROM tenants`), tenants, "no tenants row");
    assert.deepEqual(await submitOnboarding(db, id, applicant, "2026-12"), { ok: false, reason: "not_draft" }, "once");
    assert.equal(await slugAvailable(db, "kiwi-smashers", null), false, "a submitted application holds its address");
    assert.deepEqual((await listSubmitted(db)).map((o) => o.id), [id]);
    assert.equal(await saveApplicantAnswers(db, id, alice, readDraft({}), 2), false, "a submitted application can't be edited");
    // The database refuses a submitted console row, whatever the code does.
    await assert.rejects(c.query(`UPDATE club_onboardings SET status = 'submitted', submitted_at = now(), terms_version = 'x' WHERE source = 'console' AND status = 'draft'`), /club_onboardings_submitted_check/);
  });

  test("every platform admin is emailed about it, with no applicant's details; a draft tells nobody", async () => {
    await c.query(`INSERT INTO platform_admins (player_id) VALUES (1) ON CONFLICT DO NOTHING`);
    const sent: { to: string; subject: string }[] = [];
    const deps = { staffEmails: async () => ["staff@luvallplay.test"], send: async (m: { to: string; subject: string }) => void sent.push(m), host: (s: string) => `${s}.luvallplay.com` };
    assert.equal(await tellStaffAboutApplication(db, id, deps), 1);
    assert.deepEqual(sent.map((m) => [m.to, m.subject]), [["staff@luvallplay.test", `Club application #${id}: Kiwi Smashers`]]);
    const bobs = (await getApplicantOnboarding(db, bob))!.id;
    assert.equal(await tellStaffAboutApplication(db, bobs, deps), 0, "an unsubmitted draft tells nobody");
  });

  test("approve is the existing Create: the club, linked to the application", async () => {
    const deps: CreateDeps = { db, withClub: async (_slug, fn) => fn(db), modules: MODS, today: () => "2026-12-10", inviteOwner: async () => "invited" };
    const r = await createClub(deps, (await getOnboarding(db, id))!, { scheme: "court-green" });
    assert.ok(r.ok, JSON.stringify(r));
    const o = await getOnboarding(db, id);
    assert.equal(o?.status, "created");
    assert.equal(o?.clubId, r.tenantId);
    assert.equal(o?.source, "self_serve");
    assert.equal((await one(`SELECT status FROM tenants WHERE id = $1`, [r.tenantId])).status, "setup");
    assert.ok((await listOnboardings(db)).some((x) => x.id === id), "the console lists it once created");
    assert.deepEqual(await listSubmitted(db), []);
    assert.equal(await declineOnboarding(db, id, "late"), false, "a created club can't be declined");
  });

  test("decline keeps the reason; a declined application frees the address and lets the applicant start again", async () => {
    const bobs = (await getApplicantOnboarding(db, bob))!.id;
    await saveApplicantAnswers(db, bobs, bob, readDraft({ ...draft, club: { ...draft.club, name: "Bob Club", slug: "bob-club" } }), 3);
    assert.ok((await submitOnboarding(db, bobs, { playerId: bob, email: "bob.applicant@example.com" }, "2026-12")).ok);
    assert.equal(await declineOnboarding(db, bobs, "  "), false, "a reason is needed");
    assert.ok(await declineOnboarding(db, bobs, "We can't verify the club yet."));
    const o = await getOnboarding(db, bobs);
    assert.equal(o?.status, "declined");
    assert.equal(o?.reviewNote, "We can't verify the club yet.");
    assert.ok(await slugAvailable(db, "bob-club", null));
    assert.equal((await getApplicantOnboarding(db, bob))?.status, "declined", "their latest application, when none is open");
    const again = await startSelfServeOnboarding(db, bob, readDraft({}));
    assert.equal(again.created, true, "a new application after a decline");
  });

  test("stale drafts expire: only applicants' unsubmitted ones, with their files, and only when applied", async () => {
    const carol = await account("carol.applicant@example.com");
    const stale = (await startSelfServeOnboarding(db, carol, draft)).id;
    await c.query(`UPDATE club_onboardings SET updated_at = now() - interval '31 days' WHERE id = $1`, [stale]);
    // A console draft and a declined application as old are kept.
    await c.query(`UPDATE club_onboardings SET updated_at = now() - interval '90 days' WHERE source = 'console' OR status = 'declined'`);
    const dry = await expireSelfServeDrafts(db, { apply: false });
    assert.deepEqual([dry.matched, dry.deleted], [1, 0]);
    assert.ok(await getOnboarding(db, stale), "a dry run deletes nothing");
    const deleted: [string[], number][] = [];
    const real = await expireSelfServeDrafts(db, { apply: true, deleteFiles: async (urls, onboardingId) => void deleted.push([urls, onboardingId]) });
    assert.deepEqual([real.matched, real.deleted], [1, 1]);
    assert.deepEqual(deleted, [[["https://store.example/clubs/new-1/logo.png"], stale]]);
    assert.equal(await getOnboarding(db, stale), null);
    assert.equal(await n(`SELECT count(*) AS n FROM club_onboardings WHERE source = 'console' OR status = 'declined'`), 2, "the others are kept");
    assert.deepEqual(await expireStaleDrafts(db, 30), [], "nothing left to expire");
  });

  test("the readiness gates: ticked with evidence, re-ticked, unticked", async () => {
    assert.deepEqual(await listReadinessGates(db), []);
    await tickReadinessGate(db, "legal_pack", "https://docs.example/legal", 1);
    await tickReadinessGate(db, "legal_pack", "https://docs.example/legal-v2", 1);
    const [g] = await listReadinessGates(db);
    assert.deepEqual([g.gate, g.evidenceUrl, g.tickedBy], ["legal_pack", "https://docs.example/legal-v2", 1]);
    assert.deepEqual(openReadinessGates(await listReadinessGates(db)), ["accounts_domains_trademark", "ip_licence_audit", "cost_model_metering"]);
    await assert.rejects(tickReadinessGate(db, "ip_licence_audit", "http://insecure.example", 1), /platform_readiness_gates_evidence_url_check/);
    assert.ok(await untickReadinessGate(db, "legal_pack"));
    assert.equal(await untickReadinessGate(db, "legal_pack"), false);
    assert.deepEqual(await listReadinessGates(db), []);
  });
});
