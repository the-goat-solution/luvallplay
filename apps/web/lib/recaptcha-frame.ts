// The text-message check for the store app on iPhone (GET /app-check/recaptcha).
//
// Google requires an invisible reCAPTCHA before it texts a sign-in code, and
// Firebase only accepts a check solved on a web (http or https) address. The
// iPhone app's own page is capacitor://localhost, so a check solved there is
// refused ("reCAPTCHA is unsupported for non-HTTP schemes", production, 7 Dec
// 2026). So the app shows this small page of ours in a frame for the moment of
// the check: the check is solved here, on the site's own https address (an
// authorized domain in Firebase), and the token goes back to the app by
// postMessage. The app sends it to POST /api/v1/app/auth/sms/start as before.
//
// Who may use it:
// - Embedding: only the app origins the API already trusts (CORS), by
//   Content-Security-Policy frame-ancestors; every other page is refused.
// - Messages: only a request from one of those origins, from the page that
//   embeds this one, is answered, and only to that origin.
// A reCAPTCHA token proves nothing but "a person just did the check", works
// once, and expires in two minutes.
import { SITE_ORIGINS, allowedOrigins } from "./app-api";

type Env = Record<string, string | undefined>;

/** The origins that may embed the check: the app origins the API trusts, not the public site (it never embeds it). */
export function recaptchaFrameAncestors(env: Env = process.env): string[] {
  return allowedOrigins(env).filter((o) => !SITE_ORIGINS.includes(o));
}

/** The page's security headers: embeddable by the app only, and nothing else loads. */
export function recaptchaFrameHeaders(env: Env = process.env): Record<string, string> {
  const csp = [
    "default-src 'none'",
    "script-src 'unsafe-inline' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/",
    "frame-src https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/",
    "connect-src https://www.google.com/recaptcha/",
    "style-src 'unsafe-inline'",
    "img-src https://www.gstatic.com/recaptcha/ data:",
    `frame-ancestors ${recaptchaFrameAncestors(env).join(" ")}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": csp,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
}

/** The page: loads reCAPTCHA with the site key, then answers one "start" per check. */
export function recaptchaFramePage(siteKey: string | null, env: Env = process.env): string {
  const config = JSON.stringify({ siteKey, origins: recaptchaFrameAncestors(env) }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Check</title>
<style>html,body{margin:0;background:transparent}</style>
</head><body>
<div id="check"></div>
<script>
(function () {
  var config = ${config};
  var widget = null, pending = null, ready = false, queued = null;
  function reply(msg) { if (pending) pending.source.postMessage(Object.assign({ id: pending.id }, msg), pending.origin); pending = null; }
  function run() {
    if (!ready || !queued) return;
    pending = queued; queued = null;
    try {
      if (widget === null) {
        widget = grecaptcha.render("check", { sitekey: config.siteKey, size: "invisible",
          callback: function (token) { reply({ type: "lp-recaptcha:token", token: token }); },
          "error-callback": function () { reply({ type: "lp-recaptcha:error" }); },
          "expired-callback": function () { reply({ type: "lp-recaptcha:error" }); } });
      } else { grecaptcha.reset(widget); }
      grecaptcha.execute(widget);
    } catch (e) { reply({ type: "lp-recaptcha:error" }); }
  }
  window.__lpLoaded = function () { ready = true; run(); };
  window.addEventListener("message", function (event) {
    var data = event.data;
    if (!data || data.type !== "lp-recaptcha:start" || typeof data.id !== "string") return;
    if (event.source !== window.parent || config.origins.indexOf(event.origin) === -1) return;
    queued = { id: data.id, source: event.source, origin: event.origin };
    if (!config.siteKey) { pending = queued; queued = null; reply({ type: "lp-recaptcha:error" }); return; }
    run();
  });
  if (config.siteKey) {
    var s = document.createElement("script");
    s.src = "https://www.google.com/recaptcha/api.js?onload=__lpLoaded&render=explicit";
    s.async = true;
    s.onerror = function () { if (queued) { pending = queued; queued = null; reply({ type: "lp-recaptcha:error" }); } };
    document.head.appendChild(s);
  }
  // Tell the app the page is here; it then sends "start". Nothing secret in it.
  if (window.parent !== window) window.parent.postMessage({ type: "lp-recaptcha:ready" }, "*");
})();
</script>
</body></html>`;
}
