// The public delete-account flow (Google Play asks for one on the web):
// email → 6-digit code → typed confirmation, against the players' app API
// (apps/web, /api/v1/app/..., contract in packages/api).
//
// Who can be deleted: only the person who proved the code. The API deletes
// whoever the session token belongs to, and the only token this flow ever
// holds is the one the API gave back for the email and code just proved. It
// lives in the closure below (memory only: never storage, never a cookie,
// never returned to the caller), is dropped when another code is asked for,
// and is used for one delete.
import type { Lang } from "./types";

type Env = Record<string, string | undefined>;

/** The API's production host (the same one the store app uses). NEXT_PUBLIC_APP_API_BASE overrides it, e.g. for a preview. */
export const DEFAULT_APP_API_BASE = "https://www.threewolvesbadminton.org";
// The contract's prefix (packages/api API_PREFIX); tests/delete-account.test.ts pins the paths against it.
const PREFIX = "/api/v1/app";

export function appApiBase(env: Env = {}): string {
  const own = (env.NEXT_PUBLIC_APP_API_BASE ?? "").trim().replace(/\/+$/, "");
  return own || DEFAULT_APP_API_BASE;
}

/** The word the person types to confirm, in their language. (The API's own literal is sent whatever they typed.) */
export function confirmWordFor(lang: Lang): string {
  // Chinese readers type the English word until the delete-account page is translated (ZH_LEGAL_APPROVED, lib/zh-flags.ts): change both together.
  return lang === "vi" ? "XOÁ" : "DELETE";
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

/** Typed with or without capitals, tone marks or spaces around it ("xoá", "xóa" and "xoa" are one word). */
export function confirmWordMatches(lang: Lang, typed: string): boolean {
  const typedPlain = plain(typed);
  return typedPlain !== "" && typedPlain === plain(confirmWordFor(lang));
}

/**
 * Whether the page offers the web form. The code email needs the API's bot check when the API has one, and that
 * check has its own key: the site key of the API's Turnstile widget (allowed on luvallplay.com), NOT the one the
 * site's own forms use. A production build without it can only fail with 403 captcha, so it offers the app
 * and email instead.
 */
export function deleteMode(env: Env): { mode: "form"; siteKey: string | undefined } | { mode: "fallback" } {
  const siteKey = (env.NEXT_PUBLIC_APP_TURNSTILE_SITE_KEY ?? "").trim() || undefined;
  if (!siteKey && env.NODE_ENV === "production") return { mode: "fallback" };
  return { mode: "form", siteKey };
}

/** "Send me a code" needs an email and, when a check is on the page, its token. */
export function canSendCode(input: { email: string; siteKey: string | undefined; token: string }): boolean {
  return input.email.trim() !== "" && (!input.siteKey || input.token !== "");
}

export type StepResult = { ok: true } | { ok: false; code: string };

type Fetch = typeof fetch;

export function createDeleteFlow(base: string, fetchFn: Fetch = (...args) => fetch(...args)) {
  let email = "";
  let asked = false;
  let token: string | null = null;

  async function call(path: string, body: unknown, bearer?: string): Promise<{ status: number; body: Record<string, unknown> } | null> {
    try {
      const res = await fetchFn(`${base}${PREFIX}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
        body: JSON.stringify(body),
        // The token goes in a header, not a cookie: nothing of luvallplay.com's is sent, nothing is kept.
        credentials: "omit",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return { status: res.status, body: json };
    } catch {
      return null;
    }
  }

  const codeOf = (r: { status: number; body: Record<string, unknown> } | null): string => {
    if (!r) return "offline";
    if (typeof r.body.error === "string") return r.body.error === "rate_limited" ? "too_many" : r.body.error;
    return r.status === 429 ? "too_many" : "failed";
  };

  return {
    /** Sends the 6-digit code. A new request starts over: whoever was proved before is no longer. */
    async requestCode(input: { email: string; lang: Lang; turnstileToken: string | null }): Promise<StepResult> {
      token = null;
      asked = false;
      const address = input.email.trim();
      const r = await call("/auth/email/start", { email: address, lang: input.lang, turnstileToken: input.turnstileToken });
      if (!r || r.status !== 200 || r.body.ok !== true) return { ok: false, code: codeOf(r) };
      email = address;
      asked = true;
      return { ok: true };
    },

    /** Proves the code for the email it was sent to. */
    async verifyCode(code: string): Promise<StepResult> {
      token = null;
      if (!asked) return { ok: false, code: "not_verified" };
      const r = await call("/auth/email/verify", { email, code: code.trim() });
      if (!r || r.status !== 200 || r.body.ok !== true || typeof r.body.token !== "string" || !r.body.token) return { ok: false, code: codeOf(r) };
      token = r.body.token;
      return { ok: true };
    },

    /** Deletes the account of the person who proved the code, once. The caller has already had the confirmation typed. */
    async deleteAccount(): Promise<StepResult> {
      if (!token) return { ok: false, code: "not_verified" };
      const bearer = token;
      const r = await call("/account/delete", { confirm: "DELETE" }, bearer);
      if (r && r.status === 200 && r.body.ok === true) {
        token = null;
        asked = false;
        return { ok: true };
      }
      // The session ended: nothing left to try again with. Anything else (the club's last owner, offline) can be tried again.
      if (r?.status === 401) token = null;
      return { ok: false, code: r?.status === 401 ? "not_verified" : codeOf(r) };
    },
  };
}

export type DeleteFlow = ReturnType<typeof createDeleteFlow>;
