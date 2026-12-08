// Google's invisible reCAPTCHA v2, which Google requires before it texts a
// sign-in code (the website's useRecaptcha does the same). The browser only
// solves the check; our server sends the text. The script is added to the page
// only when the person chooses the phone (`useRecaptcha(siteKey)` with a key),
// and its key comes from the server (`auth.methods`), never from the build.
//
// The iPhone app's page is capacitor://localhost, and Firebase refuses a check
// solved on an address that isn't http or https ("reCAPTCHA is unsupported for
// non-HTTP schemes"). There the check is solved in the API server's own page,
// /app-check/recaptcha, shown in a frame over the app for that moment; it sends
// the token back by postMessage (apps/web/lib/recaptcha-frame.ts).
import { useCallback, useEffect, useRef } from "react";

type Grecaptcha = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => number;
  execute: (id: number) => void;
  reset: (id: number) => void;
};
declare global {
  interface Window {
    grecaptcha?: Grecaptcha;
    __lpRecaptchaLoaded?: () => void;
  }
}

const SCRIPT = "https://www.google.com/recaptcha/api.js?onload=__lpRecaptchaLoaded&render=explicit";
let loading: Promise<Grecaptcha> | null = null;

/** The script, once per page; tried again after a failed load (offline). */
function loadRecaptcha(): Promise<Grecaptcha> {
  if (window.grecaptcha?.render) return Promise.resolve(window.grecaptcha);
  loading ??= new Promise((resolve, reject) => {
    window.__lpRecaptchaLoaded = () => (window.grecaptcha ? resolve(window.grecaptcha) : reject(new Error("recaptcha")));
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error("recaptcha"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** Whether this page's own address can't be used for the check (the iPhone app's capacitor://). */
export function needsFrameCheck(protocol: string = globalThis.location?.protocol ?? "https:"): boolean {
  return !/^https?:$/.test(protocol);
}

/** The server page that solves the check for the app (on `host`, the app's home API), or null when there is no https server to ask. */
export function frameCheckUrl(host: string): string | null {
  return /^https:\/\/[^\s/]+$/.test(host) ? `${host}/app-check/recaptcha` : null;
}

type FrameMessage = { type?: unknown; id?: unknown; token?: unknown };

/**
 * One check through the server's page: a full-screen, see-through frame (so a
 * picture challenge, when Google asks for one, has room), removed as soon as
 * there is an answer. Answers only from that frame, for this check.
 */
export function frameCheck(url: string, timeoutMs = 120_000): Promise<string> {
  const origin = new URL(url).origin;
  const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const frame = document.createElement("iframe");
  frame.src = url;
  frame.title = "Check";
  frame.setAttribute("style", "position:fixed;inset:0;width:100%;height:100%;border:0;background:transparent;z-index:2147483647");
  return new Promise<string>((resolve, reject) => {
    const done = (err: Error | null, token?: string) => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      frame.remove();
      if (err) reject(err);
      else resolve(token as string);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== frame.contentWindow) return;
      const data = (event.data ?? {}) as FrameMessage;
      if (data.type === "lp-recaptcha:ready") frame.contentWindow?.postMessage({ type: "lp-recaptcha:start", id }, origin);
      else if (data.id !== id) return;
      else if (data.type === "lp-recaptcha:token" && typeof data.token === "string" && data.token) done(null, data.token);
      else if (data.type === "lp-recaptcha:error") done(new Error("recaptcha"));
    };
    const timer = setTimeout(() => done(new Error("recaptcha")), timeoutMs);
    window.addEventListener("message", onMessage);
    frame.onerror = () => done(new Error("recaptcha"));
    document.body.appendChild(frame);
  });
}

/**
 * `getToken()` solves the check for one text and returns its token (a token
 * works once). With no `siteKey` nothing is loaded; the script starts loading
 * as soon as there is one, so the first tap isn't slow. In the iPhone app
 * (needsFrameCheck) the check runs in `homeHost`'s /app-check/recaptcha page.
 */
export function useRecaptcha(siteKey: string | null, homeHost = "") {
  const holder = useRef<HTMLDivElement | null>(null);
  const widget = useRef<number | null>(null);
  const pending = useRef<{ resolve: (token: string) => void; reject: (err: Error) => void } | null>(null);

  useEffect(() => {
    if (siteKey && !needsFrameCheck()) loadRecaptcha().catch(() => {});
  }, [siteKey]);
  // The widget lives in its own element outside the form, so it survives the form's steps.
  useEffect(
    () => () => {
      holder.current?.remove();
      holder.current = null;
      widget.current = null;
    },
    [],
  );

  return useCallback(async (): Promise<string> => {
    if (!siteKey) throw new Error("recaptcha");
    if (needsFrameCheck()) {
      const url = frameCheckUrl(homeHost);
      if (!url) throw new Error("recaptcha");
      return frameCheck(url);
    }
    const g = await loadRecaptcha();
    if (!holder.current) {
      holder.current = document.createElement("div");
      document.body.appendChild(holder.current);
    }
    if (widget.current === null) {
      widget.current = g.render(holder.current, {
        sitekey: siteKey,
        size: "invisible",
        callback: (token: string) => pending.current?.resolve(token),
        "error-callback": () => pending.current?.reject(new Error("recaptcha")),
        "expired-callback": () => pending.current?.reject(new Error("recaptcha")),
      });
    } else {
      g.reset(widget.current);
    }
    return new Promise<string>((resolve, reject) => {
      pending.current = { resolve, reject };
      g.execute(widget.current as number);
    });
  }, [siteKey, homeHost]);
}
