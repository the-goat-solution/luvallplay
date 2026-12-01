"use client";
// The web way to delete an account: email → 6-digit code → typed confirmation.
// The steps are in lib/delete-account.ts, which holds the session token in
// memory for the single delete call (this component never sees it).
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { appApiBase, confirmWordFor, confirmWordMatches, createDeleteFlow } from "@/lib/delete-account";
import { t } from "@/lib/messages";
import type { Lang } from "@/lib/types";

type Step = "email" | "code" | "confirm" | "done";
type TurnstileApi = { render(el: HTMLElement, options: { sitekey: string; language?: string }): string; reset(id?: string): void; getResponse(id?: string): string | undefined };
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

// Read here as the build writes it in, as the app does.
const SITE_KEY: string | undefined = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || undefined;
const API_BASE = appApiBase({ NEXT_PUBLIC_APP_API_BASE: process.env.NEXT_PUBLIC_APP_API_BASE });

/** The bot check the sign-in code needs when the API has one on (the same Cloudflare widget as the site's forms). */
function loadTurnstile(): Promise<TurnstileApi> {
  return new Promise((resolve) => {
    if (window.turnstile) return resolve(window.turnstile);
    const script = document.querySelector<HTMLScriptElement>("script[data-turnstile-explicit]") ?? Object.assign(document.createElement("script"), { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", async: true });
    script.dataset.turnstileExplicit = "1";
    script.addEventListener("load", () => window.turnstile && resolve(window.turnstile));
    if (!script.isConnected) document.head.appendChild(script);
  });
}

function Check({ lang, onWidget }: { lang: Lang; onWidget: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!SITE_KEY || !el) return;
    let live = true;
    void loadTurnstile().then((api) => {
      if (live && !el.childElementCount) onWidget(api.render(el, { sitekey: SITE_KEY, language: lang }));
    });
    return () => {
      live = false;
    };
  }, [lang, onWidget]);
  return SITE_KEY ? <div ref={box} /> : null;
}

export function DeleteAccountForm({ lang }: { lang: Lang }) {
  const m = t(lang).del;
  const flow = useMemo(() => createDeleteFlow(API_BASE), []);
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [widget, setWidget] = useState<string | null>(null);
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
    const token = (SITE_KEY && widget ? window.turnstile?.getResponse(widget) : "") || null;
    const r = await flow.requestCode({ email, lang, turnstileToken: token });
    if (SITE_KEY && widget) window.turnstile?.reset(widget);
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
      <Check lang={lang} onWidget={setWidget} />
      {alert}
      <button className="btn btn-primary btn-lg" type="submit" disabled={busy || !email.trim()}>{busy ? m.sending : m.sendCode}</button>
    </form>
  );
}
