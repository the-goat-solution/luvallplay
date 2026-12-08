// Sign-in: email or phone (a switch on the form), then the 6-digit code (the
// same codes as the web); in the iOS store app also Sign in with Apple
// (screens/signin/AppleSignIn.tsx).
// Phone: a New Zealand mobile, a text sent through api.auth.smsStart after
// Google's invisible reCAPTCHA (lib/recaptcha.ts; its key and whether texts are
// on at all come from api.auth.methods, so without them there is no switch).
// A number with no account yet is confirmed first, then asks for an email:
// that email's code is verified together with the number's `phoneProof`.
import { useClubLook } from "../components/club-look.ts";
import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate, useRouter, useSearch } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HOME_HOST, api, store } from "../app.ts";
import { appNext } from "../lib/next-path.ts";
import { signInErrorKey as errorKey } from "../lib/signin-errors.ts";
import { smsErrorKey } from "../lib/sms-errors.ts";
import { useRecaptcha } from "../lib/recaptcha.ts";
import { formatSmsNumber, smsNumberFromLocal } from "@luvallplay/core/phone";
import type { AppKey } from "@luvallplay/i18n/app";
import type { Vars } from "@luvallplay/i18n/format";
import { useNs } from "../lib/ns-words.ts";
import { signinPhone, type SigninPhoneKey } from "@luvallplay/i18n/signin-phone";
import { LuvallplayMark, Notice, OnLuvallplay, useLook } from "../Frame.tsx";
import { OutsideLink } from "../components/OutsideLink.tsx";
import { Turnstile } from "../components/Turnstile.tsx";
import { legalUrls } from "../lib/legal.ts";
import { platform, plugin } from "../lib/native/platform.ts";
import { hideNav } from "../lib/native/nav.ts";
import "../styles/signin.css";

// Sign in with Apple: the store app on iPhone and iPad only (its shell has the
// plugin). Its button, code and words are their own chunk, never loaded elsewhere.
const AppleSignIn = lazy(() => import("./signin/AppleSignIn.tsx"));
const offersApple = () => platform() === "ios" && !!plugin("SignInWithApple");

// Read here as the build writes it in: without a site key the check, and its code, are left out of the build.
const TURNSTILE_SITE_KEY: string | undefined = import.meta.env.VITE_TURNSTILE_SITE_KEY || undefined;
import { useLang, useT, type ClubConfig } from "../hooks.tsx";

const RESEND_WAIT_S = 30;

type SignInKey = AppKey | SigninPhoneKey;

/**
 * The form itself; `club` is set on a club's invite link (the club to open
 * after sign-in), `next` is the screen asked for before sign-in (Home if none).
 */
export function SignInForm({ club, next }: { club?: string; next?: string }) {
  const appT = useT();
  const lang = useLang();
  // The app's words, and the phone's own (@luvallplay/i18n/signin-phone: they load with this screen, not the first one).
  const phoneT = useNs("signinPhone", signinPhone);
  const t = useMemo(() => (key: SignInKey, vars?: Vars) => (Object.hasOwn(signinPhone.en, key) ? phoneT(key as SigninPhoneKey, vars) : appT(key as AppKey, vars)), [appT, phoneT]);
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  // Email or phone (a text message): the same code step after either.
  const [method, setMethod] = useState<"email" | "phone">("email");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"enter" | "code">("enter");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SignInKey | null>(null);
  // "Send a new code": after a pause (the email may just be slow), and said when sent.
  const [resendAt, setResendAt] = useState(0);
  const [wait, setWait] = useState(0);
  const [resent, setResent] = useState(false);
  // The bot check's token (components/Turnstile.tsx): needed for each code sent while a site key is built in.
  const [human, setHuman] = useState("");
  const [check, setCheck] = useState(0);
  const needsCheck = !!TURNSTILE_SITE_KEY && !human;
  /** The token for one "send my code", then a fresh check for the next. */
  const takeCheck = () => {
    const token = human || null;
    if (TURNSTILE_SITE_KEY) {
      setHuman("");
      setCheck((n) => n + 1);
    }
    return token;
  };
  // Text-message sign-in: offered only while the server has it on (`recaptchaSiteKey`, GET /auth/methods),
  // and its check (lib/recaptcha.ts) loads only once the phone is chosen.
  const methods = useQuery({ queryKey: ["auth-methods"], queryFn: ({ signal }) => api.auth.methods({ signal }), staleTime: 5 * 60_000, retry: 1 });
  const siteKey = methods.data?.recaptchaSiteKey || null;
  // A number with no account yet: its email is asked for next, and this proof (from the text code) joins the two.
  const [phoneProof, setPhoneProof] = useState<string | null>(null);
  const offersPhone = !!siteKey && !phoneProof;
  const getRecaptcha = useRecaptcha(method === "phone" ? siteKey : null, HOME_HOST);
  const [sessionInfo, setSessionInfo] = useState("");
  const [sentTo, setSentTo] = useState("");
  const typedPhone = smsNumberFromLocal(phone);
  useEffect(() => {
    // By the clock, not by counting ticks: right again after the phone slept or the tab was away.
    const tick = () => setWait(Math.max(0, Math.ceil((resendAt - Date.now()) / 1000)));
    tick();
    if (resendAt <= Date.now()) return;
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [resendAt]);

  /** Sends the code by the chosen method; true if it went. */
  async function sendTo(): Promise<boolean> {
    if (method === "phone") {
      if (!typedPhone) {
        setError("signin_err_phone");
        return false;
      }
      try {
        const token = await getRecaptcha();
        const started = await api.auth.smsStart({ phone: typedPhone, recaptchaToken: token, purpose: "login" });
        setSessionInfo(started.sessionInfo);
        setSentTo(formatSmsNumber(started.phone));
      } catch (err) {
        // The check itself failing (script blocked, offline) isn't an ApiError.
        setError(err instanceof Error && err.message === "recaptcha" ? "signin_err_captcha" : smsErrorKey(err, "signin_err_phone"));
        return false;
      }
    } else {
      try {
        await api.auth.emailStart({ email, lang, turnstileToken: takeCheck() });
      } catch (err) {
        setError(errorKey(err, "signin_err_invalid_email"));
        return false;
      }
    }
    return true;
  }

  async function resend() {
    setBusy(true);
    setError(null);
    setResent(false);
    if (await sendTo()) {
      setCode("");
      setResent(true);
      setResendAt(Date.now() + RESEND_WAIT_S * 1000);
    }
    setBusy(false);
  }

  async function sendCode(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    if (await sendTo()) {
      setResent(false);
      setResendAt(Date.now() + RESEND_WAIT_S * 1000);
      setStep("code");
    }
    setBusy(false);
  }

  /** A new session, by code or by Apple: kept, then on to the screen asked for. */
  async function signedIn(session: { token: string; needsDetails: boolean }) {
    queryClient.clear();
    store.set({ token: session.token, needsDetails: session.needsDetails, ...(club ? { club } : {}) });
    // A brand-new account gives its name first, then goes on to the screen asked for.
    if (session.needsDetails) await navigate({ to: "/welcome", search: next ? { next } : {} });
    else router.history.push(appNext(next));
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (method === "phone") {
        const res = await api.auth.smsVerify({ sessionInfo, code, purpose: "login" });
        if (res.needsEmail && res.phoneProof) {
          // A number with no account yet: it's confirmed; now the email it will belong to (code sent there next).
          setPhoneProof(res.phoneProof);
          setMethod("email");
          setStep("enter");
          setCode("");
          setBusy(false);
          return;
        }
        if (!res.token) throw new Error("no session");
        await signedIn({ token: res.token, needsDetails: !!res.needsDetails });
      } else {
        await signedIn(await api.auth.emailVerify({ email, code, ...(phoneProof ? { phoneProof } : {}) }));
      }
    } catch (err) {
      setError(errorKey(err, "signin_err_code"));
      setBusy(false);
    }
  }

  const sentLabel = method === "phone" ? sentTo : email.trim();
  if (step === "enter") {
    return (
      <form className="card stack" onSubmit={sendCode} noValidate>
        <h2 className="title">{t("signin_title")}</h2>
        {offersApple() && (
          <Suspense fallback={null}>
            <AppleSignIn t={t} disabled={busy} onSession={signedIn} />
          </Suspense>
        )}
        {offersPhone && (
          <div className="segmented" role="group" aria-label={t("signin_method_label")}>
            {(["email", "phone"] as const).map((m) => (
              <button key={m} type="button" aria-pressed={method === m} disabled={busy} onClick={() => { setMethod(m); setError(null); }}>
                {t(m === "email" ? "signin_method_email" : "signin_method_phone")}
              </button>
            ))}
          </div>
        )}
        <p className="muted">{phoneProof ? t("signin_needs_email") : method === "phone" ? t("signin_lead_phone") : t("signin_lead")}</p>
        {method === "phone" ? (
          <label className="field">
            <span>{t("signin_phone")}</span>
            <span className="phone-input">
              <span className="phone-prefix" aria-hidden="true">+64</span>
              <input type="tel" name="phone" autoComplete="tel-national" inputMode="tel" required aria-describedby="signin-phone-hint" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </span>
            <span id="signin-phone-hint" className="muted small field-hint">{t("signin_phone_hint")}</span>
          </label>
        ) : (
          <label className="field">
            <span>{t("signin_email")}</span>
            <input type="email" name="email" autoComplete="email" inputMode="email" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
        )}
        {method === "email" && TURNSTILE_SITE_KEY && <Turnstile onToken={setHuman} lang={lang} resetKey={check} />}
        {error && <Notice tone="error">{t(error)}</Notice>}
        <button className="button button-primary" type="submit" disabled={busy || (method === "phone" ? !phone.trim() : !email.trim() || needsCheck)}>
          {busy ? t("signin_sending") : t(method === "phone" ? "signin_send_text" : "signin_send")}
        </button>
        <TermsLine />
      </form>
    );
  }
  return (
    <form className="card stack" onSubmit={verify} noValidate>
      <h2 className="title">{t(method === "phone" ? "signin_code_title_phone" : "signin_code_title")}</h2>
      <p className="muted">{method === "phone" ? t("signin_code_lead_phone", { phone: sentLabel }) : t("signin_code_lead", { email: sentLabel })}</p>
      <label className="field">
        <span>{t("signin_code")}</span>
        <input className="code-input" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
      </label>
      {error && <Notice tone="error">{t(error)}</Notice>}
      {resent && !error && <Notice>{method === "phone" ? t("signin_resent_phone", { phone: sentLabel }) : t("signin_resent", { email: sentLabel })}</Notice>}
      <button className="button button-primary" type="submit" disabled={busy || code.length < 6}>
        {busy ? t("signin_verifying") : t("signin_verify")}
      </button>
      {method === "email" && TURNSTILE_SITE_KEY && wait === 0 && <Turnstile onToken={setHuman} lang={lang} resetKey={check} />}
      <button className="button button-quiet" type="button" disabled={busy || wait > 0 || (method === "email" && needsCheck)} onClick={() => void resend()}>
        {wait > 0 ? t("signin_resend_wait", { s: wait }) : t("signin_resend")}
      </button>
      <button className="button button-quiet" type="button" onClick={() => { setStep("enter"); setCode(""); setError(null); }}>
        {t(method === "phone" ? "signin_change_phone" : "signin_change_email")}
      </button>
    </form>
  );
}

/** "By continuing you agree to the Terms and the Privacy policy": the two are links to luvallplay.com in the person's language. */
function TermsLine() {
  const t = useT();
  const urls = legalUrls(useLang());
  const [before, rest = ""] = t("signin_terms", { terms: "\u0000", privacy: "\u0001" }).split("\u0000");
  const [between, after = ""] = rest.split("\u0001");
  return (
    <p className="muted small">
      {before}
      <OutsideLink href={urls.terms}>{t("signin_terms_link")}</OutsideLink>
      {between}
      <OutsideLink href={urls.privacy}>{t("signin_privacy_link")}</OutsideLink>
      {after}
    </p>
  );
}

/** Under Luvallplay's own sign-in: the website's "What you can do" page, in the person's language (build sheet 3.4). */
function WhatYouCanDoLink() {
  const t = useT();
  const urls = legalUrls(useLang());
  return (
    <p className="muted small" style={{ textAlign: "center" }}>
      <OutsideLink href={urls.whatYouCanDo}>{t("signin_what_you_can_do")}</OutsideLink>
    </p>
  );
}

/** A full-page frame for signed-out screens. With `club`, it wears that club's look and name. */
export function SignedOutPage({ club, lead, children }: { club: ClubConfig | null; lead?: string; children: React.ReactNode }) {
  const t = useT(club);
  useLook(club, t("signin_title"));
  // A club's sign-in and invite wear its faces too (components/club-look.ts).
  const look = useClubLook(club);
  // No system bars over a signed-out page (nav.ts HIDDEN_NAV): the ones the signed-in app raised go.
  useEffect(() => void hideNav(), []);
  return (
    <div ref={look} className="signed-out">
      <header className="signed-out-head">
        {club ? (
          <>
            {club.theme.logoUrl && <img className="club-logo" src={club.theme.logoUrl} alt="" width={72} height={72} />}
            <h1>{club.club.name}</h1>
            {lead && <p className="tagline">{lead}</p>}
          </>
        ) : (
          <>
            <LuvallplayMark size={88} brand />
            <h1>{t("brand")}</h1>
            <p className="tagline">{t("brand_tagline")}</p>
          </>
        )}
      </header>
      <main className="signed-out-main">{children}</main>
      <footer className="signed-out-foot">{club ? <OnLuvallplay /> : <WhatYouCanDoLink />}</footer>
    </div>
  );
}

export function SignInScreen() {
  const { next } = useSearch({ from: "/signin" });
  return (
    <SignedOutPage club={null}>
      <SignInForm next={next} />
    </SignedOutPage>
  );
}
