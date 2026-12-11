"use server";
// The public "Start your club" pages' server actions (onboarding plan O-4,
// part 2). Thin: they read the cookies, the session and the caller's address,
// call the rules in lib/onboarding/start.ts, and redirect back to /start with
// a message key. Each rule asks the gate again (selfServeGate): with the
// application closed, every action refuses.
import { after } from "next/server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { st } from "@luvallplay/i18n/start";
import { getCurrentPlayer, createPlayerSession, endPlayerSession, issueEmailCode, verifyEmailCode, PLAYER_COOKIE, playerCookieOptions } from "@/lib/player-auth";
import { PLAYER_HINT_COOKIE } from "@/lib/player-cookies";
import { rateLimit, verifyTurnstile } from "@/lib/security";
import { platformDb, sendStartCodeEmail } from "@/lib/onboarding/service";
import { tellStaffAboutApplication } from "@/lib/onboarding/notify";
import type { Applicant } from "@/lib/onboarding/store";
import {
  beginApplication,
  confirmCode,
  fieldsOf,
  requestCode,
  saveClubStep,
  saveLookStep,
  sendApplication,
  strictTurnstile,
  type Fail,
  type StartDeps,
} from "@/lib/onboarding/start";
import { START_EMAIL_COOKIE, START_LANG_COOKIE, startLang } from "./lang";

const BASE = "/start";

function deps(): StartDeps {
  return {
    db: platformDb,
    env: process.env,
    // These limits fail closed: a shared store that can't answer refuses (lib/security.ts).
    limit: (key, limit, windowMs) => rateLimit(key, limit, windowMs, undefined, { failClosed: true }),
  };
}

async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

function go(params: Record<string, string | number | undefined> = {}): never {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
  const s = q.toString();
  redirect(s ? `${BASE}?${s}` : BASE);
}

function fail(r: Fail, step?: number): never {
  go({ step, e: r.error, p: r.problems?.map((p) => p.key).join(",") });
}

async function applicant(): Promise<Applicant> {
  const player = await getCurrentPlayer();
  if (!player) go({ e: "err_signin" });
  return { playerId: player.id, email: player.email.trim().toLowerCase() };
}

/** The pending email between the two sign-in screens: httpOnly, this path only, ten minutes (the code's life). */
const pendingCookie = (maxAge: number) => ({ httpOnly: true, secure: playerCookieOptions().secure, sameSite: "lax" as const, path: BASE, maxAge });

// ── Language ───────────────────────────────────────────────────────────────

export async function setLangAction(fd: FormData): Promise<void> {
  const lang = fd.get("lang") === "vi" ? "vi" : "en";
  (await cookies()).set(START_LANG_COOKIE, lang, { httpOnly: false, sameSite: "lax", path: BASE, maxAge: 365 * 86_400 });
  const step = Number(fd.get("step")) || undefined;
  go({ step });
}

// ── Signing in ─────────────────────────────────────────────────────────────

export async function sendCodeAction(fd: FormData): Promise<void> {
  const lang = await startLang();
  const r = await requestCode(
    {
      ...deps(),
      issue: issueEmailCode,
      send: async (to, code) => {
        if (process.env.NODE_ENV !== "production" && !process.env.RESEND_API_KEY) {
          // Local development without email: print the code instead of sending.
          console.log(`[start] sign-in code for ${to}: ${code}`);
          return;
        }
        await sendStartCodeEmail({ to, lang, code, subject: st(lang, "email_subject", { code }), body: st(lang, "email_body", { code }) });
      },
    },
    { email: String(fd.get("email") ?? ""), ip: await clientIp() },
  );
  if (!r.ok) fail(r);
  (await cookies()).set(START_EMAIL_COOKIE, r.email, pendingCookie(10 * 60));
  go();
}

export async function verifyCodeAction(fd: FormData): Promise<void> {
  const store = await cookies();
  const email = store.get(START_EMAIL_COOKIE)?.value ?? "";
  if (!email) go({ e: "err_code_expired" });
  const ua = (await headers()).get("user-agent");
  const r = await confirmCode(
    { ...deps(), verify: verifyEmailCode, createSession: (playerId) => createPlayerSession(playerId, ua) },
    { email, code: String(fd.get("code") ?? ""), ip: await clientIp() },
  );
  if (!r.ok) fail(r);
  // A new sign-in on this device replaces the session it had.
  await endPlayerSession(store.get(PLAYER_COOKIE)?.value);
  store.set(PLAYER_COOKIE, r.token, playerCookieOptions());
  store.set(PLAYER_HINT_COOKIE, "1", { ...playerCookieOptions(), httpOnly: false });
  store.set(START_EMAIL_COOKIE, "", pendingCookie(0));
  go();
}

export async function changeEmailAction(): Promise<void> {
  (await cookies()).set(START_EMAIL_COOKIE, "", pendingCookie(0));
  go();
}

export async function signOutAction(): Promise<void> {
  const store = await cookies();
  await endPlayerSession(store.get(PLAYER_COOKIE)?.value);
  store.set(PLAYER_COOKIE, "", playerCookieOptions(0));
  store.set(PLAYER_HINT_COOKIE, "", { ...playerCookieOptions(0), httpOnly: false });
  go();
}

// ── The application ────────────────────────────────────────────────────────

export async function beginAction(): Promise<void> {
  const r = await beginApplication(deps(), { applicant: await applicant(), ip: await clientIp() });
  if (!r.ok) fail(r);
  go({ step: 1 });
}

const goOn = (fd: FormData) => String(fd.get("go") ?? "next");

export async function saveClubAction(fd: FormData): Promise<void> {
  const next = goOn(fd) === "next";
  const r = await saveClubStep(deps(), await applicant(), fieldsOf(fd), next);
  if (!r.ok) fail(r, 1);
  const p = r.problems.map((x) => x.key).join(",");
  if (r.problems.length) go({ step: 1, m: next ? undefined : "saved", e: next ? "fix_first" : undefined, p });
  go({ step: next ? 2 : 1, m: next ? undefined : "saved" });
}

export async function saveLookAction(fd: FormData): Promise<void> {
  const go_ = goOn(fd);
  const r = await saveLookStep(deps(), await applicant(), fieldsOf(fd), go_ === "next");
  if (!r.ok) fail(r, 2);
  if (go_ === "back") go({ step: 1 });
  const p = r.problems.map((x) => x.key).join(",");
  if (r.problems.length) go({ step: 2, m: go_ === "next" ? undefined : "saved", e: go_ === "next" ? "fix_first" : undefined, p });
  go({ step: go_ === "next" ? 3 : 2, m: go_ === "next" ? undefined : "saved" });
}

export async function submitAction(fd: FormData): Promise<void> {
  const r = await sendApplication(
    {
      ...deps(),
      captcha: (token, ip) => strictTurnstile(token, ip, process.env, verifyTurnstile),
      later: (fn) => after(fn),
      tellStaff: (db, id) => tellStaffAboutApplication(db, id),
    },
    {
      applicant: await applicant(),
      terms: fd.get("terms") === "on",
      captchaToken: String(fd.get("turnstile") || fd.get("cf-turnstile-response") || "") || undefined,
      ip: await clientIp(),
    },
  );
  if (!r.ok) fail(r, 3);
  go();
}
