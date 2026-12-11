// The public "Start your club" pages (onboarding plan O-4, part 2): the rules
// the server actions call (lib/onboarding/start.ts), against an in-memory
// stand-in for the platform tables, with fake limits, captcha and email:
//
// - closed gate: every action refuses, nothing is read or written;
// - signing in finds or makes the account and joins NO club;
// - the owner's email is the applicant's own, whatever the form says;
// - limits: codes per address, new applications per address and per account,
//   a limit store that can't answer refuses;
// - one open application per account (also when the database's index wins);
// - the terms must be agreed; the captcha fails closed on production;
// - submitting writes no tenants row and tells the staff after the response.
// Also the words: English and Vietnamese have the same keys and placeholders.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { start, st, isStartKey } from "@luvallplay/i18n/start";
import {
  START_LIMITS,
  TERMS_VERSION,
  accountForEmail,
  beginApplication,
  clubAnswers,
  cleanEmail,
  confirmCode,
  fieldsOf,
  langFromAcceptLanguage,
  lookAnswers,
  requestCode,
  saveClubStep,
  saveLookStep,
  sendApplication,
  startGate,
  strictTurnstile,
  type Limit,
  type StartDeps,
  type SubmitDeps,
} from "../lib/onboarding/start.ts";
import { EMPTY_DRAFT, readDraft } from "@luvallplay/core/onboarding";
import type { Db } from "../lib/onboarding/store.ts";

// ── An in-memory stand-in for the tables the flow touches ─────────────────

type Row = Record<string, unknown>;

function fakeDb(opts: { gates?: string[]; tenants?: string[]; players?: { id: number; email: string; deleted?: boolean }[]; uniqueRace?: boolean } = {}) {
  const queries: string[] = [];
  const onboardings: Row[] = [];
  const players = (opts.players ?? []).map((p) => ({ ...p }));
  let nextId = 100;
  let nextPlayer = 500;
  const gates = (opts.gates ?? ["legal_pack", "accounts_domains_trademark", "ip_licence_audit", "cost_model_metering"]).map((g) => ({
    gate: g,
    evidence_url: `https://docs.example/${g}`,
    ticked_by: 1,
    ticked_at: "2026-12-10T00:00:00Z",
  }));
  const tenants = new Set(opts.tenants ?? []);
  const open = (r: Row) => r.source === "self_serve" && (r.status === "draft" || r.status === "submitted");
  const db: Db = {
    async query(text: string, params: unknown[] = []) {
      queries.push(text);
      const q = text.replace(/\s+/g, " ").trim();
      if (q.startsWith("SELECT gate, evidence_url")) return { rows: gates };
      if (q.startsWith("SELECT id FROM players")) {
        const p = players.find((x) => x.email === params[0] && !x.deleted);
        return { rows: p ? [{ id: p.id }] : [] };
      }
      if (q.startsWith("INSERT INTO players")) {
        if (players.some((x) => x.email === params[0])) return { rows: [] };
        const id = nextPlayer++;
        players.push({ id, email: String(params[0]) });
        return { rows: [{ id }] };
      }
      if (q.startsWith("INSERT INTO club_onboardings")) {
        const player = Number(params[1]);
        if (opts.uniqueRace) {
          opts.uniqueRace = false;
          onboardings.push({ id: nextId++, answers: JSON.parse(String(params[0])), source: "self_serve", applicant_player_id: player, status: "draft", step: 1, updated_at: new Date().toISOString() });
          throw Object.assign(new Error("duplicate key"), { code: "23505" });
        }
        if (onboardings.some((r) => r.applicant_player_id === player && open(r))) return { rows: [] };
        const id = nextId++;
        onboardings.push({ id, answers: JSON.parse(String(params[0])), source: "self_serve", applicant_player_id: player, status: "draft", step: 1, updated_at: new Date().toISOString() });
        return { rows: [{ id }] };
      }
      if (q.includes("FROM club_onboardings WHERE source = 'self_serve' AND applicant_player_id = $1")) {
        const mine = onboardings.filter((r) => r.applicant_player_id === params[0] && r.status !== "abandoned");
        mine.sort((a, b) => Number(open(b)) - Number(open(a)) || Number(b.id) - Number(a.id));
        return { rows: mine.slice(0, 1).map(rowOut) };
      }
      if (q.includes("FROM club_onboardings WHERE id = $1")) {
        return { rows: onboardings.filter((r) => r.id === params[0]).map(rowOut) };
      }
      if (q.startsWith("UPDATE club_onboardings SET answers = $3::jsonb, step")) {
        const r = onboardings.find((x) => x.id === params[0] && x.applicant_player_id === params[1] && x.status === "draft");
        if (!r) return { rows: [] };
        r.answers = JSON.parse(String(params[2]));
        r.step = Math.max(Number(r.step), Math.min(Number(params[3]), 4));
        return { rows: [{ id: r.id }] };
      }
      if (q.startsWith("SELECT EXISTS (SELECT 1 FROM tenants")) {
        const slug = params[0];
        const taken = tenants.has(String(slug)) || onboardings.some((r) => r.status === "submitted" && (r.answers as { club: { slug: string } }).club.slug === slug && r.id !== params[1]);
        return { rows: [{ taken }] };
      }
      if (q.startsWith("UPDATE club_onboardings SET answers = $3::jsonb, status = 'submitted'")) {
        const r = onboardings.find((x) => x.id === params[0] && x.applicant_player_id === params[1] && x.status === "draft");
        if (!r) return { rows: [] };
        Object.assign(r, { answers: JSON.parse(String(params[2])), status: "submitted", submitted_at: new Date().toISOString(), terms_version: params[3], step: 4 });
        return { rows: [rowOut(r)] };
      }
      throw new Error(`fake db: unexpected query ${q.slice(0, 80)}`);
    },
  };
  function rowOut(r: Row): Row {
    return { club_id: null, submitted_at: null, terms_version: null, review_note: null, import_mapping: null, last_import: null, ...r };
  }
  return { db, queries, onboardings, players };
}

const OPEN_ENV = { SELF_SERVE_CLUBS: "on" };
const allow: Limit = async () => true;

function deps(f: ReturnType<typeof fakeDb>, extra: Partial<StartDeps> = {}): StartDeps {
  return { db: f.db, env: OPEN_ENV, limit: allow, ...extra };
}

/** A limit that counts per key, like the real one. */
function counting(): { limit: Limit; keys: string[] } {
  const counts = new Map<string, number>();
  const keys: string[] = [];
  return {
    keys,
    limit: async (key, limit) => {
      keys.push(key);
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return n <= limit;
    },
  };
}

const form = (fields: Record<string, string | string[]>) =>
  fieldsOf({
    get: (k) => {
      const v = fields[k];
      return Array.isArray(v) ? v[0] : v;
    },
    getAll: (k) => {
      const v = fields[k];
      return v === undefined ? [] : Array.isArray(v) ? v : [v];
    },
  });

const ME = { playerId: 7, email: "owner@example.com" };
const CLUB = { name: "Kiwi Smashers", shortName: "Kiwi", slug: "kiwi-smashers", sport: "badminton", country: "NZ", timezone: "Pacific/Auckland", city: "Napier", languages: ["en"], ownerName: "Rua", ownerEmail: "attacker@example.com" };
const LOOK = { scheme: "court-green", preset: "social", paymentMode: "offline" };

function submitDeps(f: ReturnType<typeof fakeDb>, extra: Partial<SubmitDeps> = {}) {
  const later: (() => Promise<unknown>)[] = [];
  const told: number[] = [];
  const d: SubmitDeps = {
    ...deps(f),
    captcha: async () => true,
    later: (fn) => later.push(fn),
    tellStaff: async (_db, id) => told.push(id),
    ...extra,
  };
  return { d, later, told };
}

async function readyDraft(f: ReturnType<typeof fakeDb>, who = ME) {
  const begun = await beginApplication(deps(f), { applicant: who, ip: "1.1.1.1" });
  assert.ok(begun.ok);
  assert.ok((await saveClubStep(deps(f), who, form(CLUB), true)).ok);
  assert.ok((await saveLookStep(deps(f), who, form(LOOK), true)).ok);
  return begun.id;
}

// ── The gate ──────────────────────────────────────────────────────────────

describe("closed: every action refuses and nothing is written", () => {
  test("the flag off (the default), a gate not ticked, or production before step 11", async () => {
    for (const [env, gates] of [
      [{}, undefined],
      [{ SELF_SERVE_CLUBS: "off" }, undefined],
      [OPEN_ENV, ["legal_pack"]],
      [{ ...OPEN_ENV, VERCEL_ENV: "production" }, undefined],
    ] as const) {
      const f = fakeDb({ gates: gates ? [...gates] : undefined });
      assert.equal((await startGate({ db: f.db, env })).allowed, false, JSON.stringify(env));
      const d = deps(f, { env });
      const s = submitDeps(f, { env });
      const results = [
        await requestCode({ ...d, issue: async () => assert.fail("no code"), send: async () => assert.fail("no email") }, { email: "a@b.co", ip: "1" }),
        await confirmCode({ ...d, verify: async () => assert.fail("no check"), createSession: async () => assert.fail("no session") }, { email: "a@b.co", code: "123456", ip: "1" }),
        await beginApplication(d, { applicant: ME, ip: "1" }),
        await saveClubStep(d, ME, form(CLUB), true),
        await saveLookStep(d, ME, form(LOOK), true),
        await sendApplication(s.d, { applicant: ME, terms: true, ip: "1" }),
      ];
      for (const r of results) assert.deepEqual(r, { ok: false, error: "err_closed" });
      assert.equal(f.onboardings.length, 0);
      assert.ok(f.queries.every((q) => /^\s*SELECT gate, evidence_url/.test(q)), "only the gates were read");
    }
  });

  test("the flag off never asks the database; a database that can't answer keeps it closed", async () => {
    const f = fakeDb();
    assert.deepEqual(await startGate({ db: f.db, env: {} }), { allowed: false, reason: "flag_off" });
    assert.equal(f.queries.length, 0);
    const broken: Db = { query: async () => Promise.reject(new Error("down")) };
    assert.equal((await startGate({ db: broken, env: OPEN_ENV })).allowed, false);
  });

  test("open: the flag, creation allowed and the four hard gates", async () => {
    assert.deepEqual(await startGate({ db: fakeDb().db, env: OPEN_ENV }), { allowed: true });
  });
});

// ── Signing in ────────────────────────────────────────────────────────────

describe("signing in", () => {
  test("a code is emailed to a cleaned address, at most 20 a day from one network address", async () => {
    const f = fakeDb();
    const c = counting();
    const sent: string[] = [];
    const d = { ...deps(f, { limit: c.limit }), issue: async () => ({ ok: true as const, issued: { code: "123456" } }), send: async (to: string) => void sent.push(to) };
    assert.deepEqual(await requestCode(d, { email: "  Owner@Example.COM ", ip: "9.9.9.9" }), { ok: true, email: "owner@example.com" });
    assert.deepEqual(sent, ["owner@example.com"]);
    assert.deepEqual(await requestCode(d, { email: "not an email", ip: "9.9.9.9" }), { ok: false, error: "err_email" });
    for (let i = 1; i < START_LIMITS.codesPerIpPerDay; i++) assert.ok((await requestCode(d, { email: `p${i}@example.com`, ip: "9.9.9.9" })).ok);
    assert.deepEqual(await requestCode(d, { email: "late@example.com", ip: "9.9.9.9" }), { ok: false, error: "err_too_many" });
    assert.ok((await requestCode(d, { email: "other@example.com", ip: "8.8.8.8" })).ok, "another address has its own count");
    assert.ok(c.keys.every((k) => k.startsWith("start-code-ip:")));
  });

  test("the per-email code limit, a failed send, and a limit store that can't answer", async () => {
    const f = fakeDb();
    const base = deps(f);
    assert.deepEqual(await requestCode({ ...base, issue: async () => ({ ok: false as const }), send: async () => {} }, { email: "a@b.co", ip: "1" }), { ok: false, error: "err_too_many" });
    assert.deepEqual(
      await requestCode({ ...base, issue: async () => ({ ok: true as const, issued: { code: "1" } }), send: async () => Promise.reject(new Error("smtp")) }, { email: "a@b.co", ip: "1" }),
      { ok: false, error: "err_send" },
    );
    const down = deps(f, { limit: async () => "unavailable" });
    assert.deepEqual(await requestCode({ ...down, issue: async () => assert.fail("no code"), send: async () => {} }, { email: "a@b.co", ip: "1" }), { ok: false, error: "err_unavailable" });
  });

  test("a right code makes the account with no club, and a session; wrong codes say why", async () => {
    const f = fakeDb();
    const sessions: number[] = [];
    const d = { ...deps(f), verify: async (email: string, code: string) => (code === "123456" ? { ok: true as const, email } : { ok: false as const, reason: "invalid" as const }), createSession: async (id: number) => (sessions.push(id), "tok") };
    assert.deepEqual(await confirmCode(d, { email: "new@example.com", code: "000000", ip: "1" }), { ok: false, error: "err_code_invalid" });
    const r = await confirmCode(d, { email: "New@Example.com", code: "123456", ip: "1" });
    assert.ok(r.ok);
    assert.equal(r.token, "tok");
    assert.deepEqual(f.players.map((p) => p.email), ["new@example.com"]);
    assert.deepEqual(sessions, [r.playerId]);
    // Nobody joined a club: no membership, role or tenant row was touched.
    assert.ok(f.queries.every((q) => !/club_members|club_roles|tenants/.test(q)), "no club is joined");
    // Signing in again finds the same account.
    const again = await confirmCode(d, { email: "new@example.com", code: "123456", ip: "1" });
    assert.ok(again.ok && again.playerId === r.playerId);
    for (const [reason, error] of [["expired", "err_code_expired"], ["too_many_attempts", "err_code_attempts"]] as const) {
      assert.deepEqual(await confirmCode({ ...d, verify: async () => ({ ok: false as const, reason }) }, { email: "a@b.co", code: "1", ip: "1" }), { ok: false, error });
    }
  });

  test("an existing account is used as it is; a deleted one's email can't be signed into here", async () => {
    const f = fakeDb({ players: [{ id: 42, email: "member@example.com" }, { id: 43, email: "gone@example.com", deleted: true }] });
    assert.equal(await accountForEmail(f.db, "member@example.com"), 42);
    assert.equal(await accountForEmail(f.db, "gone@example.com"), null);
    assert.equal(f.players.length, 2);
  });

  test("the club site's own sign-in is not used here (it joins the deployment's club)", () => {
    const src = readFileSync(new URL("../lib/onboarding/start.ts", import.meta.url), "utf8") + readFileSync(new URL("../app/start/actions.ts", import.meta.url), "utf8");
    assert.doesNotMatch(src, /ensurePlayerForEmail\(|joinClub\(|\/api\/auth\/email/);
  });
});

// ── The application ───────────────────────────────────────────────────────

describe("one application, the applicant's own", () => {
  test("starting: one open application per account; pressing again goes back to it", async () => {
    const f = fakeDb();
    const a = await beginApplication(deps(f), { applicant: ME, ip: "1" });
    const b = await beginApplication(deps(f), { applicant: ME, ip: "1" });
    assert.ok(a.ok && a.created && b.ok && !b.created && a.id === b.id);
    assert.equal(f.onboardings.length, 1);
    assert.equal((f.onboardings[0].answers as { owner: { email: string } }).owner.email, ME.email);
  });

  test("two presses at once: the database's index answers, and the applicant is taken to the one that won", async () => {
    const f = fakeDb({ uniqueRace: true });
    const r = await beginApplication(deps(f), { applicant: ME, ip: "1" });
    assert.ok(r.ok && !r.created);
    assert.equal(r.id, f.onboardings[0].id);
  });

  test("new applications: 3 a day per account, 20 a day per network address", async () => {
    const f = fakeDb();
    const c = counting();
    const d = deps(f, { limit: c.limit });
    // Each new application is declined before the next, so each start makes a new one.
    for (let i = 0; i < START_LIMITS.draftsPerPlayerPerDay; i++) {
      const r = await beginApplication(d, { applicant: ME, ip: "1" });
      assert.ok(r.ok && r.created, `start ${i + 1}`);
      f.onboardings.at(-1)!.status = "declined";
    }
    assert.deepEqual(await beginApplication(d, { applicant: ME, ip: "1" }), { ok: false, error: "err_too_many" });
    let ipBlocked = false;
    for (let p = 1; p <= START_LIMITS.startsPerIpPerDay + 1; p++) {
      const r = await beginApplication(d, { applicant: { playerId: 1000 + p, email: `p${p}@example.com` }, ip: "2.2.2.2" });
      if (!r.ok) {
        assert.equal(r.error, "err_too_many");
        assert.equal(p, START_LIMITS.startsPerIpPerDay + 1);
        ipBlocked = true;
      }
    }
    assert.ok(ipBlocked);
    assert.deepEqual(await beginApplication(deps(f, { limit: async () => "unavailable" }), { applicant: { playerId: 9, email: "z@example.com" }, ip: "3" }), { ok: false, error: "err_unavailable" });
  });

  test("an open application is not counted again", async () => {
    const f = fakeDb();
    const c = counting();
    const d = deps(f, { limit: c.limit });
    for (let i = 0; i < 10; i++) assert.ok((await beginApplication(d, { applicant: ME, ip: "1" })).ok);
    assert.equal(c.keys.length, 2, "only the first start was counted (address and account)");
  });

  test("the owner's email is always the applicant's: the form can't change it", async () => {
    const f = fakeDb();
    await readyDraft(f);
    const saved = readDraft(f.onboardings[0].answers);
    assert.equal(saved.owner.email, ME.email);
    assert.equal(saved.owner.name, "Rua");
    assert.equal(clubAnswers(EMPTY_DRAFT, form(CLUB), ME).owner.email, ME.email);
    assert.equal(lookAnswers({ ...EMPTY_DRAFT, owner: { name: "", email: "x@y.z" } }, form(LOOK), ME).owner.email, ME.email);
  });

  test("step 2 keeps to free or offline, with no uploads, play days or bank details", () => {
    const d = lookAnswers(
      readDraft({ look: { logoUrl: "https://files.example/logo.png" }, setup: { playDays: [{ day: "monday", start: "18:00", end: "20:00" }], bankAccountNumber: "12-3456" } }),
      form({ ...LOOK, paymentMode: "online", logoUrl: "https://evil.example/x.png" }),
      ME,
    );
    assert.equal(d.setup.paymentMode, "free");
    assert.equal(d.look.logoUrl, null);
    assert.equal(d.look.font, null);
    assert.deepEqual(d.setup.playDays, []);
    assert.equal(d.setup.bankAccountNumber, "");
  });

  test("any country and any time zone; a new country brings its usual zone", () => {
    const d = clubAnswers(EMPTY_DRAFT, form({ ...CLUB, country: "BR", timezone: EMPTY_DRAFT.club.timezone }), ME);
    assert.equal(d.club.country, "BR");
    assert.equal(d.club.timezone, "America/Sao_Paulo");
    const z = clubAnswers(EMPTY_DRAFT, form({ ...CLUB, country: "BR", timezone: "America/Manaus" }), ME);
    assert.equal(z.club.timezone, "America/Manaus");
  });

  test("step 1 reports a reserved or taken address; it is saved, and submit refuses it", async () => {
    const f = fakeDb({ tenants: ["kiwi-smashers"] });
    assert.ok((await beginApplication(deps(f), { applicant: ME, ip: "1" })).ok);
    const taken = await saveClubStep(deps(f), ME, form(CLUB), true);
    assert.ok(taken.ok);
    assert.deepEqual(taken.problems.map((p) => p.key), ["err_slug_taken"]);
    const reserved = await saveClubStep(deps(f), ME, form({ ...CLUB, slug: "start" }), true);
    assert.ok(reserved.ok);
    assert.deepEqual(reserved.problems.map((p) => p.key), ["err_slug_reserved"]);
    assert.ok((await saveLookStep(deps(f), ME, form(LOOK), true)).ok);
    const s = submitDeps(f);
    const r = await sendApplication(s.d, { applicant: ME, terms: true, ip: "1" });
    assert.ok(!r.ok && r.error === "fix_first");
    assert.deepEqual(r.problems?.map((p) => p.key), ["err_slug_reserved"]);
    assert.equal(f.onboardings[0].status, "draft");
  });

  test("someone else's draft is never theirs to save", async () => {
    const f = fakeDb();
    await beginApplication(deps(f), { applicant: ME, ip: "1" });
    assert.deepEqual(await saveClubStep(deps(f), { playerId: 8, email: "other@example.com" }, form(CLUB), true), { ok: false, error: "err_no_application" });
    assert.equal(readDraft(f.onboardings[0].answers).club.name, "");
  });
});

describe("submitting", () => {
  test("the terms must be agreed", async () => {
    const f = fakeDb();
    await readyDraft(f);
    const s = submitDeps(f);
    assert.deepEqual(await sendApplication(s.d, { applicant: ME, terms: false, ip: "1" }), { ok: false, error: "err_terms" });
    assert.equal(f.onboardings[0].status, "draft");
  });

  test("the captcha refuses: nothing is sent", async () => {
    const f = fakeDb();
    await readyDraft(f);
    const s = submitDeps(f, { captcha: async () => false });
    assert.deepEqual(await sendApplication(s.d, { applicant: ME, terms: true, ip: "1" }), { ok: false, error: "err_captcha" });
    assert.equal(f.onboardings[0].status, "draft");
    assert.equal(s.later.length, 0);
  });

  test("sent: the terms' version and the applicant's email are stored, no tenants row, staff told after the response", async () => {
    const f = fakeDb();
    const id = await readyDraft(f);
    const s = submitDeps(f);
    const r = await sendApplication(s.d, { applicant: ME, terms: true, captchaToken: "tok", ip: "1" });
    assert.deepEqual(r, { ok: true, id });
    const row = f.onboardings[0];
    assert.equal(row.status, "submitted");
    assert.equal(row.terms_version, TERMS_VERSION);
    assert.equal(readDraft(row.answers).owner.email, ME.email);
    assert.ok(f.queries.every((q) => !/INSERT INTO tenants|UPDATE tenants|club_members|club_roles/.test(q)), "nothing of a club is written");
    assert.deepEqual(s.told, [], "not before the response");
    for (const fn of s.later) await fn();
    assert.deepEqual(s.told, [id]);
    // A second submit, and edits after sending, are refused.
    assert.deepEqual(await sendApplication(s.d, { applicant: ME, terms: true, ip: "1" }), { ok: false, error: "err_not_draft" });
    assert.deepEqual(await saveClubStep(deps(f), ME, form(CLUB), true), { ok: false, error: "err_not_draft" });
    // And a new start goes back to the waiting one.
    const again = await beginApplication(deps(f), { applicant: ME, ip: "1" });
    assert.ok(again.ok && !again.created && again.id === id);
  });

  test("a failing staff email never fails the submit", async () => {
    const f = fakeDb();
    await readyDraft(f);
    const s = submitDeps(f, { tellStaff: async () => Promise.reject(new Error("smtp")) });
    assert.ok((await sendApplication(s.d, { applicant: ME, terms: true, ip: "1" })).ok);
    for (const fn of s.later) await fn();
  });

  test("submits are limited per account; no application: say so", async () => {
    const f = fakeDb();
    const s = submitDeps(f, { limit: async (key) => !key.startsWith("start-submit:") });
    assert.deepEqual(await sendApplication(s.d, { applicant: ME, terms: true, ip: "1" }), { ok: false, error: "err_too_many" });
    const none = submitDeps(f);
    assert.deepEqual(await sendApplication(none.d, { applicant: ME, terms: true, ip: "1" }), { ok: false, error: "err_no_application" });
  });
});

describe("the captcha fails closed on production", () => {
  const yes = async () => true;
  test("production without a secret: refused, whatever the token", async () => {
    assert.equal(await strictTurnstile("tok", "1", { VERCEL_ENV: "production" }, yes), false);
    assert.equal(await strictTurnstile("tok", "1", { VERCEL_ENV: "production", TURNSTILE_SECRET_KEY: "  " }, yes), false);
  });
  test("with a secret: a token is needed, and Cloudflare must say yes; a failed check refuses", async () => {
    const env = { VERCEL_ENV: "production", TURNSTILE_SECRET_KEY: "secret" };
    assert.equal(await strictTurnstile(undefined, "1", env, yes), false);
    assert.equal(await strictTurnstile("tok", "1", env, yes), true);
    assert.equal(await strictTurnstile("tok", "1", env, async () => false), false);
    assert.equal(await strictTurnstile("tok", "1", env, async () => Promise.reject(new Error("down"))), false);
  });
  test("off production without a secret: passes (previews and local)", async () => {
    assert.equal(await strictTurnstile(undefined, "1", { VERCEL_ENV: "preview" }, yes), true);
    assert.equal(await strictTurnstile(undefined, "1", {}, yes), true);
  });
});

describe("the words and the page's choices", () => {
  test("Vietnamese has exactly the English keys, none empty, with the same {placeholders}", () => {
    assert.deepEqual(Object.keys(start.vi).sort(), Object.keys(start.en).sort());
    const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    for (const [key, en] of Object.entries(start.en)) {
      const vi = (start.vi as Record<string, string>)[key];
      assert.ok(vi.trim(), `${key} is empty in Vietnamese`);
      assert.equal(ph(vi), ph(en), `${key} placeholders`);
    }
  });

  test("every error the rules can return has words", async () => {
    const src = readFileSync(new URL("../lib/onboarding/start.ts", import.meta.url), "utf8") + readFileSync(new URL("../app/start/actions.ts", import.meta.url), "utf8");
    const keys = new Set([...src.matchAll(/"((?:err|fix)_[a-z_]+)"/g)].map((m) => m[1]));
    assert.ok(keys.size >= 10);
    for (const k of keys) assert.ok(isStartKey(k), k);
    assert.equal(st("vi", "code_lead", { email: "a@b.co" }).includes("a@b.co"), true);
    assert.equal(isStartKey("constructor"), false);
  });

  test("emails are cleaned; the browser's language picks Vietnamese only when it comes first", () => {
    assert.equal(cleanEmail(" A@B.co "), "a@b.co");
    assert.equal(cleanEmail("a@b"), null);
    assert.equal(langFromAcceptLanguage("vi-VN,vi;q=0.9,en;q=0.8"), "vi");
    assert.equal(langFromAcceptLanguage("en-NZ,vi;q=0.5"), "en");
    assert.equal(langFromAcceptLanguage(null), "en");
  });

  test("the terms' version is a short fixed string", () => {
    assert.match(TERMS_VERSION, /^\d{4}-\d{2}-v\d+$/);
  });
});
