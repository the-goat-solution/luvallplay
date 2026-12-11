// The public "Start your club" pages' rules (/start on the platform host;
// onboarding plan O-4, part 2). The server actions (app/start/actions.ts) are
// thin: they read the cookies, the session and the address, call these, and
// redirect. Everything that decides something is here, with its database,
// limits, captcha and email passed in, so the tests run it with fakes.
//
// - Nothing is open unless selfServeGate (./gate.ts) says so: SELF_SERVE_CLUBS
//   =on, creation allowed, and every readiness gate ticked. Each function
//   asks again; the page shows a "not open yet" page and no form.
// - Signing in here never makes anyone a member of a club: the account is
//   found or made (accountForEmail) without joining the deployment's club,
//   unlike the club site's sign-in (lib/player-db.ts ensurePlayerForEmail).
// - The owner's email is the applicant's own, the one their code went to;
//   the forms never carry it (store.ts submitOnboarding sets it too).
// - Limits (fail closed): sign-in codes 20 a day per address; new
//   applications 20 a day per address and 3 a day per account; one open
//   application per account (the database's partial unique index).
// - The captcha (Turnstile) on submit fails closed on production: no secret
//   there means no submit (strictTurnstile).
// - Nothing of a club is written (no tenants row): approval does that.
//
// No extensionless relative imports: tests load this file directly.
import { countryOf, draftProblems, readDraft, slugify, EMPTY_DRAFT, type Draft, type DraftProblem } from "@luvallplay/core/onboarding";
import type { StartKey } from "@luvallplay/i18n/start";
import { selfServeGate, type SelfServeGate } from "./gate.ts";
import {
  getApplicantOnboarding,
  listReadinessGates,
  saveApplicantAnswers,
  selfServeSlugProblem,
  startSelfServeOnboarding,
  submitOnboarding,
  type Applicant,
  type Db,
  type Onboarding,
} from "./store.ts";

/** The terms an applicant agrees to on submit, stored with the application (club_onboardings.terms_version). */
export const TERMS_VERSION = "2026-12-v1";

const DAY = 86_400_000;
export const START_LIMITS = {
  /** Sign-in codes asked for from /start, per network address. */
  codesPerIpPerDay: 20,
  /** Codes typed on /start, per network address, in 15 minutes. */
  verifiesPerIpPer15Min: 30,
  /** New applications, per network address. */
  startsPerIpPerDay: 20,
  /** New applications, per account. */
  draftsPerPlayerPerDay: 3,
  /** Saves of a step, per account. */
  savesPerPlayerPerHour: 120,
  /** Submits, per account. */
  submitsPerPlayerPerDay: 10,
} as const;

type Env = Record<string, string | undefined>;

/** A rate limit: true within it, false over it, "unavailable" when the shared store can't answer (refused). */
export type Limit = (key: string, limit: number, windowMs: number) => Promise<boolean | "unavailable">;

export type StartDeps = {
  db: Db;
  env: Env;
  limit: Limit;
};

export type Fail = { ok: false; error: StartKey; problems?: DraftProblem[] };

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/** An email as accounts store it, or null when it isn't one. */
export function cleanEmail(raw: string): string | null {
  const e = raw.trim().toLowerCase();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}

/** "vi" when the browser asks for Vietnamese before English, else "en" (the pages' language before any choice). */
export function langFromAcceptLanguage(header: string | null): "en" | "vi" {
  for (const part of (header ?? "").split(",")) {
    const tag = part.split(";")[0].trim().toLowerCase();
    if (tag.startsWith("vi")) return "vi";
    if (tag.startsWith("en")) return "en";
  }
  return "en";
}

/** Is the application open? Never throws: a database that can't answer keeps it closed. */
export async function startGate(deps: Pick<StartDeps, "db" | "env">): Promise<SelfServeGate> {
  if (deps.env.SELF_SERVE_CLUBS?.trim() !== "on") return { allowed: false, reason: "flag_off" };
  try {
    return selfServeGate(deps.env, await listReadinessGates(deps.db));
  } catch {
    return { allowed: false, reason: "flag_off" };
  }
}

async function within(deps: StartDeps, key: string, limit: number, windowMs: number): Promise<Fail | null> {
  const r = await deps.limit(key, limit, windowMs);
  if (r === "unavailable") return { ok: false, error: "err_unavailable" };
  return r === true ? null : { ok: false, error: "err_too_many" };
}

async function closed(deps: StartDeps): Promise<Fail | null> {
  return (await startGate(deps)).allowed ? null : { ok: false, error: "err_closed" };
}

// ── The captcha ────────────────────────────────────────────────────────────

/**
 * Turnstile for this flow only, failing closed on production: without
 * TURNSTILE_SECRET_KEY there, nothing passes (lib/security.ts verifyTurnstile
 * lets everything through when the key is unset). Off production with no key
 * it passes, so previews and local work. With a key: a token is needed, and a
 * check that throws (Cloudflare down) refuses.
 */
export async function strictTurnstile(token: string | undefined, ip: string, env: Env, verify: (token: string, ip: string) => Promise<boolean>): Promise<boolean> {
  if (!env.TURNSTILE_SECRET_KEY?.trim()) return env.VERCEL_ENV !== "production";
  if (!token) return false;
  try {
    return (await verify(token, ip)) === true;
  } catch {
    return false;
  }
}

// ── Signing in ─────────────────────────────────────────────────────────────

export type CodeDeps = StartDeps & {
  issue: (email: string, ip: string) => Promise<{ ok: true; issued: { code: string } } | { ok: false }>;
  send: (email: string, code: string) => Promise<void>;
};

/** Emails a sign-in code. The email is returned cleaned (the page keeps it for the code step). */
export async function requestCode(deps: CodeDeps, input: { email: string; ip: string }): Promise<{ ok: true; email: string } | Fail> {
  const shut = await closed(deps);
  if (shut) return shut;
  const email = cleanEmail(input.email);
  if (!email) return { ok: false, error: "err_email" };
  const over = await within(deps, `start-code-ip:${input.ip}`, START_LIMITS.codesPerIpPerDay, DAY);
  if (over) return over;
  const issued = await deps.issue(email, input.ip);
  if (!issued.ok) return { ok: false, error: "err_too_many" };
  try {
    await deps.send(email, issued.issued.code);
  } catch {
    return { ok: false, error: "err_send" };
  }
  return { ok: true, email };
}

/**
 * The applicant's account for a verified email: found, or made now with no
 * club. Deliberately not ensurePlayerForEmail, which makes a new account a
 * member of the deployment's own club: someone starting their own club
 * hasn't joined that one.
 */
export async function accountForEmail(db: Db, email: string): Promise<number | null> {
  const find = async () => {
    const { rows } = await db.query(`SELECT id FROM players WHERE email = $1 AND deleted_at IS NULL`, [email]);
    return rows[0] ? Number(rows[0].id) : null;
  };
  const found = await find();
  if (found) return found;
  const { rows } = await db.query(
    `INSERT INTO players (email, first_name, last_name, created_via) VALUES ($1, '', '', 'signup') ON CONFLICT (email) DO NOTHING RETURNING id`,
    [email],
  );
  return rows[0] ? Number(rows[0].id) : find();
}

export type VerifyDeps = StartDeps & {
  verify: (email: string, code: string) => Promise<{ ok: true; email: string } | { ok: false; reason: "invalid" | "expired" | "too_many_attempts" }>;
  createSession: (playerId: number) => Promise<string>;
};

/** Checks the typed code and signs the applicant in. Returns the new session's token. */
export async function confirmCode(deps: VerifyDeps, input: { email: string; code: string; ip: string }): Promise<{ ok: true; token: string; playerId: number } | Fail> {
  const shut = await closed(deps);
  if (shut) return shut;
  const email = cleanEmail(input.email);
  if (!email) return { ok: false, error: "err_email" };
  const over = await within(deps, `start-verify-ip:${input.ip}`, START_LIMITS.verifiesPerIpPer15Min, 15 * 60_000);
  if (over) return over;
  const r = await deps.verify(email, input.code);
  if (!r.ok) return { ok: false, error: r.reason === "invalid" ? "err_code_invalid" : r.reason === "expired" ? "err_code_expired" : "err_code_attempts" };
  const playerId = await accountForEmail(deps.db, r.email);
  if (!playerId) return { ok: false, error: "err_generic" };
  return { ok: true, token: await deps.createSession(playerId), playerId };
}

// ── The application ────────────────────────────────────────────────────────

const isUniqueViolation = (err: unknown) => (err as { code?: string })?.code === "23505";

/**
 * The applicant's open application, or a new one. A new one counts against
 * the address's and the account's daily limits; someone who already has one
 * open is just taken back to it.
 */
export async function beginApplication(deps: StartDeps, input: { applicant: Applicant; ip: string }): Promise<{ ok: true; id: number; created: boolean } | Fail> {
  const shut = await closed(deps);
  if (shut) return shut;
  const playerId = input.applicant.playerId;
  const open = await getApplicantOnboarding(deps.db, playerId);
  if (open && (open.status === "draft" || open.status === "submitted")) return { ok: true, id: open.id, created: false };
  const overIp = await within(deps, `start-ip:${input.ip}`, START_LIMITS.startsPerIpPerDay, DAY);
  if (overIp) return overIp;
  const overPlayer = await within(deps, `start-player:${playerId}`, START_LIMITS.draftsPerPlayerPerDay, DAY);
  if (overPlayer) return overPlayer;
  const draft = readDraft({ ...EMPTY_DRAFT, owner: { name: "", email: input.applicant.email } });
  try {
    const r = await startSelfServeOnboarding(deps.db, playerId, draft);
    return { ok: true, id: r.id, created: r.created };
  } catch (err) {
    // Two presses at once: the one open application per account (the partial unique index) already exists.
    const again = await getApplicantOnboarding(deps.db, playerId).catch(() => null);
    if (again && (again.status === "draft" || again.status === "submitted")) return { ok: true, id: again.id, created: false };
    if (!isUniqueViolation(err)) console.error("[start] an application could not be started:", (err as { code?: string })?.code ?? "error");
    return { ok: false, error: "err_generic" };
  }
}

/** The applicant's draft, or why it can't be edited. */
async function ownDraft(deps: StartDeps, applicant: Applicant): Promise<{ ok: true; o: Onboarding } | Fail> {
  const o = await getApplicantOnboarding(deps.db, applicant.playerId);
  if (!o) return { ok: false, error: "err_no_application" };
  if (o.status !== "draft") return { ok: false, error: "err_not_draft" };
  return { ok: true, o };
}

/** A form's fields, as the actions read them (FormData in the app, a plain object in the tests). */
export type Fields = { get: (k: string) => string; getAll: (k: string) => string[] };

export function fieldsOf(fd: { get: (k: string) => unknown; getAll: (k: string) => unknown[] }): Fields {
  return { get: (k) => String(fd.get(k) ?? "").trim(), getAll: (k) => fd.getAll(k).map((v) => String(v)) };
}

/** Step 1's answers over the saved draft. The owner's email is always the applicant's. */
export function clubAnswers(saved: Draft, f: Fields, applicant: Applicant): Draft {
  const name = f.get("name");
  const pickedCountry = f.get("country");
  const pickedZone = f.get("timezone");
  // A new country with the old country's usual zone left as it was: the new country's usual zone.
  const timezone = pickedCountry !== saved.club.country && pickedZone === saved.club.timezone ? (countryOf(pickedCountry)?.timezone ?? pickedZone) : pickedZone;
  const typedSlug = f.get("slug").toLowerCase();
  return readDraft({
    ...saved,
    club: {
      ...saved.club,
      name,
      shortName: f.get("shortName"),
      slug: typedSlug || slugify(f.get("shortName") || name),
      sport: f.get("sport"),
      country: pickedCountry,
      timezone,
      city: f.get("city"),
      contactEmail: "",
      languages: f.getAll("languages"),
    },
    owner: { name: f.get("ownerName"), email: applicant.email },
  });
}

/** Step 2's answers over the saved draft: colours, preset, free or offline payments. No uploads, no play days, no bank details. */
export function lookAnswers(saved: Draft, f: Fields, applicant: Applicant): Draft {
  const scheme = f.get("scheme");
  return readDraft({
    ...saved,
    owner: { ...saved.owner, email: applicant.email },
    look: { scheme: scheme === "own" ? null : scheme, primary: f.get("primary"), accent: f.get("accent"), logoUrl: null, font: null },
    setup: { ...saved.setup, preset: f.get("preset"), paymentMode: f.get("paymentMode") === "offline" ? "offline" : "free", memberships: false, playDays: [], bankAccountName: "", bankAccountNumber: "" },
  });
}

const STEP1 = /^(club|owner)\./;
const STEP2 = /^(look|setup)\./;

export type SaveResult = { ok: true; id: number; problems: DraftProblem[] } | Fail;

async function saveStep(deps: StartDeps, applicant: Applicant, step: 1 | 2, build: (saved: Draft) => Draft, next: boolean): Promise<SaveResult> {
  const shut = await closed(deps);
  if (shut) return shut;
  const over = await within(deps, `start-save:${applicant.playerId}`, START_LIMITS.savesPerPlayerPerHour, 60 * 60_000);
  if (over) return over;
  const own = await ownDraft(deps, applicant);
  if (!own.ok) return own;
  const draft = build(own.o.draft);
  const saved = await saveApplicantAnswers(deps.db, own.o.id, applicant.playerId, draft, next ? step + 1 : step);
  if (!saved) return { ok: false, error: "err_not_draft" };
  const problems = draftProblems(draft).filter((p) => (step === 1 ? STEP1 : STEP2).test(p.field));
  if (step === 1 && !problems.some((p) => p.field === "club.slug")) {
    const slug = await selfServeSlugProblem(deps.db, draft.club.slug, own.o.id);
    if (slug) problems.push({ field: "club.slug", key: slug });
  }
  return { ok: true, id: own.o.id, problems };
}

export function saveClubStep(deps: StartDeps, applicant: Applicant, f: Fields, next: boolean): Promise<SaveResult> {
  return saveStep(deps, applicant, 1, (saved) => clubAnswers(saved, f, applicant), next);
}

export function saveLookStep(deps: StartDeps, applicant: Applicant, f: Fields, next: boolean): Promise<SaveResult> {
  return saveStep(deps, applicant, 2, (saved) => lookAnswers(saved, f, applicant), next);
}

export type SubmitDeps = StartDeps & {
  /** The captcha check (strictTurnstile in the app). */
  captcha: (token: string | undefined, ip: string) => Promise<boolean>;
  /** Runs after the response (next/server after()). */
  later: (fn: () => Promise<unknown>) => void;
  /** Emails the platform admins (./notify.ts tellStaffAboutApplication). */
  tellStaff: (db: Db, id: number) => Promise<unknown>;
};

/** Sends the draft for review: terms agreed, the captcha passed, the answers clean. Then the platform admins are told, after the response. */
export async function sendApplication(deps: SubmitDeps, input: { applicant: Applicant; terms: boolean; captchaToken?: string; ip: string }): Promise<{ ok: true; id: number } | Fail> {
  const shut = await closed(deps);
  if (shut) return shut;
  if (!input.terms) return { ok: false, error: "err_terms" };
  const over = await within(deps, `start-submit:${input.applicant.playerId}`, START_LIMITS.submitsPerPlayerPerDay, DAY);
  if (over) return over;
  if (!(await deps.captcha(input.captchaToken, input.ip))) return { ok: false, error: "err_captcha" };
  const own = await ownDraft(deps, input.applicant);
  if (!own.ok) return own;
  const r = await submitOnboarding(deps.db, own.o.id, input.applicant, TERMS_VERSION);
  if (!r.ok) {
    if (r.reason === "problems") return { ok: false, error: "fix_first", problems: r.problems };
    return { ok: false, error: r.reason === "not_draft" ? "err_not_draft" : r.reason === "not_found" ? "err_no_application" : "err_generic" };
  }
  const id = r.onboarding.id;
  deps.later(async () => {
    try {
      await deps.tellStaff(deps.db, id);
    } catch {
      console.error(`[start] the staff email for application ${id} failed`);
    }
  });
  return { ok: true, id };
}
