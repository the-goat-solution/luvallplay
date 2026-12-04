// Google's invisible reCAPTCHA v2, which Google requires before it texts a
// sign-in code (the website's useRecaptcha does the same). The browser only
// solves the check; our server sends the text. The script is added to the page
// only when the person chooses the phone (`useRecaptcha(siteKey)` with a key),
// and its key comes from the server (`auth.methods`), never from the build.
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

/**
 * `getToken()` solves the check for one text and returns its token (a token
 * works once). With no `siteKey` nothing is loaded; the script starts loading
 * as soon as there is one, so the first tap isn't slow.
 */
export function useRecaptcha(siteKey: string | null) {
  const holder = useRef<HTMLDivElement | null>(null);
  const widget = useRef<number | null>(null);
  const pending = useRef<{ resolve: (token: string) => void; reject: (err: Error) => void } | null>(null);

  useEffect(() => {
    if (siteKey) loadRecaptcha().catch(() => {});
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
  }, [siteKey]);
}
