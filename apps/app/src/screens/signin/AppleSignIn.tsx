// The "Sign in with Apple" button on the sign-in screen: the store app on
// iPhone and iPad only, and only when the server says it is set up
// (`auth.methods`). Its own chunk, loaded only there (SignIn.tsx), with its
// own words (@luvallplay/i18n/signin-apple), so no other first screen pays
// for it.
//
// The button follows Apple's Human Interface Guidelines: Apple's logo and
// title in the system font, black on light surfaces and white on dark, the
// same height, width and corner radius as the email button, above it so
// nobody has to scroll to find it. Closing Apple's sheet is not an error.
import { useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@luvallplay/api/client";
import { signinApple, type SigninAppleKey } from "@luvallplay/i18n/signin-apple";
import type { ResponseOf } from "@luvallplay/api/contract";
import { api } from "../../app.ts";
import { Notice } from "../../Frame.tsx";
import { askApple } from "../../lib/native/apple.ts";
import { signInErrorKey } from "../../lib/signin-errors.ts";
import type { T } from "../../lib/messages.ts";
import type { Lang } from "@luvallplay/i18n/format";

type Session = ResponseOf<"auth.apple">;

// Apple's logo (simple-icons, CC0), drawn in the button's text colour.
const LOGO = "M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701";

const APPLE_CODES: Record<string, SigninAppleKey> = {
  apple_no_email: "apple_err_no_email",
  apple_other_account: "apple_err_other_account",
  not_available: "apple_err_unavailable",
  apple_invalid: "apple_err_failed",
};

export default function AppleSignIn({ lang, t, disabled, onSession }: { lang: Lang; t: T; disabled: boolean; onSession: (session: Session) => Promise<void> }) {
  const words = signinApple[lang];
  const methods = useQuery({ queryKey: ["auth-methods"], queryFn: ({ signal }) => api.auth.methods({ signal }), staleTime: 5 * 60_000, retry: 1 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const shown = !!methods.data?.apple;
  const label = busy ? words.apple_signing_in : words.apple_button;
  // The title on one line, at Apple's size when it fits; a pixel smaller at a time when it doesn't.
  useLayoutEffect(() => {
    const el = button.current;
    const text = el?.querySelector("span");
    if (!el || !text) return;
    const fit = () => {
      el.style.fontSize = "";
      let size = parseFloat(getComputedStyle(el).fontSize);
      while (text.scrollWidth > text.clientWidth + 0.5 && size > 12) el.style.fontSize = `${--size}px`;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [shown, label]);
  // Not set up on this server (or it can't be asked): no button, and the email sign-in is as before.
  if (!shown) return null;

  async function signIn() {
    setBusy(true);
    setError(null);
    const asked = await askApple();
    if (!asked.ok) {
      // Closed by the person: back as it was, nothing said.
      if (!asked.canceled) setError(words.apple_err_failed);
      setBusy(false);
      return;
    }
    try {
      await onSession(await api.auth.apple(asked.body));
    } catch (err) {
      const own = err instanceof ApiError ? APPLE_CODES[err.code] : undefined;
      setError(own ? words[own] : t(signInErrorKey(err, "error_generic")));
      setBusy(false);
    }
  }

  return (
    <>
      <button ref={button} className="button button-apple" type="button" onClick={() => void signIn()} disabled={busy || disabled} aria-busy={busy || undefined} data-signin="apple">
        <svg className="apple-logo" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
          <path d={LOGO} fill="currentColor" />
        </svg>
        <span>{label}</span>
      </button>
      {error && <Notice tone="error">{error}</Notice>}
      <p className="signin-or" aria-hidden="true">
        <span>{words.apple_or}</span>
      </p>
    </>
  );
}
