"use client";
// The web way to delete an account: email → 6-digit code → typed confirmation.
// The steps are in lib/delete-account.ts, which holds the session token in
// memory for the single delete call (this component never sees it).
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { appApiBase, canSendCode, confirmWordFor, confirmWordMatches, createDeleteFlow } from "@/lib/delete-account";
import { t } from "@/lib/messages";
import type { Lang } from "@/lib/types";

type Step = "email" | "code" | "confirm" | "done";
type TurnstileApi = { render(el: HTMLElement, options: { sitekey: string; language?: string; callback?: (token: string) => void; "expired-callback"?: () => void; "error-callback"?: () => void }): string; reset(id?: string): void; getResponse(id?: string): string | undefined };
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const API_BASE = appApiBase({ NEXT_PUBLIC_APP_API_BASE: process.env.NEXT_PUBLIC_APP_API_BASE });

function loadTurnstile(): Promise<TurnstileApi> {
  return new Promise((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const script = document.querySelector<HTMLScriptElement>("script[data-turnstile-explicit]") ?? Object.assign(document.createElement("script"), { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", async: true });
    script.dataset.turnstileExplicit = "1";
    script.addEventListener("load", () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile"))));
    // Blocked (an ad blocker, a firewall): say so instead of waiting for a check that never comes.
    script.addEventListener("error", () => {
      script.remove();
      reject(new Error("turnstile"));
    });
    if (!script.isConnected) document.head.appendChild(script);
  });
}

/** The API's bot check (its own widget, `siteKey`): its token is needed for each code sent. */
function Check({ lang, siteKey, onWidget, onToken, onBlocked }: { lang: Lang; siteKey: string; onWidget: (id: string) => void; onToken: (token: string) => void; onBlocked: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let live = true;
    loadTurnstile().then(
      (api) => {
        if (!live || el.childElementCount) return;
        onWidget(api.render(el, { sitekey: siteKey, language: lang, callback: onToken, "expired-callback": () => onToken(""), "error-callback": () => onToken("") }));
      },
      () => live && onBlocked(),
    );
    return () => {
      live = false;
    };
  }, [lang, siteKey, onWidget, onToken, onBlocked]);
  return <div ref={box} />;
}

export function DeleteAccountForm({ lang, siteKey }: { lang: Lang; siteKey: string | undefined }) {
  const m = t(lang).del;
  const flow = useMemo(() => createDeleteFlow(API_BASE), []);
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [widget, setWidget] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [blocked, setBlocked] = useState(false);
  const markBlocked = useCallback(() => setBlocked(true), []);
  const heading = useRef<HTMLHeadingElement>(null);
  const word = confirmWordFor(lang);
  const errors = m.errors as Record<string, string>;
  const say = (c: string) => setError(errors[c] ?? errors.failed ?? null);

  // Each step is a new place on the page: keyboard and screen reader users land on its heading.
  useEffect(() => heading.current?.focus(), [step]);

  async function sendCode(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await flow.requestCode({ email, lang, turnstileToken: token || null });
    // A token is good for one code: a fresh check for the next.
    if (siteKey && widget) window.turnstile?.reset(widget);
    setToken("");
    setBusy(false);
    if (r.ok) setStep("code");
    else say(r.code);
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await flow.verifyCode(code);
    setBusy(false);
    if (r.ok) setStep("confirm");
    else say(r.code);
  }

  async function remove(e: FormEvent) {
    e.preventDefault();
    if (!confirmWordMatches(lang, typed)) return say("confirm");
    setBusy(true);
    setError(null);
    const r = await flow.deleteAccount();
    setBusy(false);
    if (r.ok) {
      setCode("");
      setTyped("");
      setStep("done");
    } else say(r.code);
  }

  const alert = error ? <p className="form-error" role="alert">{error}</p> : null;
  if (step === "done") {
    return (
      <div className="card form" role="status">
        <h2 className="h-small" tabIndex={-1} ref={heading}>{m.doneTitle}</h2>
        <p>{m.doneBody}</p>
      </div>
    );
  }
  if (step === "code") {
    return (
      <form className="card form" onSubmit={verify} noValidate>
        <h2 className="h-small" tabIndex={-1} ref={heading}>{m.step2}</h2>
        <p>{m.codeSent(email.trim())}</p>
        <label className="field">
          <span>{m.codeLabel}</span>
          <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
        </label>
        {alert}
        <button className="btn btn-primary btn-lg" type="submit" disabled={busy || code.length < 6}>{busy ? m.checking : m.check}</button>
        <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => { setStep("email"); setCode(""); setError(null); }}>{m.differentEmail}</button>
      </form>
    );
  }
  if (step === "confirm") {
    return (
      <form className="card form" onSubmit={remove} noValidate>
        <h2 className="h-small" tabIndex={-1} ref={heading}>{m.step3}</h2>
        <p>{m.confirmLead(email.trim())}</p>
        <label className="field">
          <span>{m.confirmLabel(word)}</span>
          <input name="confirm" autoComplete="off" autoCapitalize="characters" spellCheck={false} lang={lang} required value={typed} onChange={(e) => setTyped(e.target.value)} />
        </label>
        {alert}
        <button className="btn btn-primary btn-lg btn-danger" type="submit" disabled={busy || !confirmWordMatches(lang, typed)}>{busy ? m.deleting : m.confirmButton}</button>
      </form>
    );
  }
  return (
    <form className="card form" onSubmit={sendCode} noValidate>
      <h2 className="h-small" tabIndex={-1} ref={heading}>{m.step1}</h2>
      <p>{m.webLead}</p>
      <label className="field">
        <span>{m.emailLabel}</span>
        <input type="email" name="email" autoComplete="email" inputMode="email" autoCapitalize="none" required maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      {siteKey ? <Check lang={lang} siteKey={siteKey} onWidget={setWidget} onToken={setToken} onBlocked={markBlocked} /> : null}
      {blocked ? <p className="form-error" role="alert">{errors.captcha_blocked}</p> : null}
      {alert}
      <button className="btn btn-primary btn-lg" type="submit" disabled={busy || !canSendCode({ email, siteKey, token })}>{busy ? m.sending : m.sendCode}</button>
    </form>
  );
}
