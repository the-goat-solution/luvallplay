// The card step: Stripe's Payment Element in the club's look, then the
// payment (or, for "setup", saving a card without charging). 3-D Secure is
// handled by Stripe in place; only redirect-type methods leave the page.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useCurrentClub, useT } from "../hooks.tsx";
import { loadStripe, type Stripe, type StripeElements } from "../lib/stripe.ts";
import { publicAppUrl } from "../lib/native/public-url.ts";
import { settleConfirm } from "../lib/payment.ts";

function appearance() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    theme: document.documentElement.dataset.theme === "dark" ? "night" : "stripe",
    variables: { colorPrimary: v("--primary"), colorText: v("--ink"), colorBackground: v("--surface-raised"), colorDanger: v("--danger"), borderRadius: "8px" },
  };
}

export function CardPayment({
  clientSecret,
  label,
  mode = "payment",
  returnPath,
  onDone,
  onBusy,
}: {
  clientSecret: string;
  /** The button, e.g. "Pay $45.00". */
  label: string;
  mode?: "payment" | "setup";
  /** Where Stripe returns to after a redirect-type method (in this app). */
  returnPath: string;
  /** The payment (or the saved card) went through: its id. */
  onDone: (intentId: string | undefined) => void;
  /** True while a payment is being confirmed: the parent keeps its Cancel from closing the form under it. */
  onBusy?: (busy: boolean) => void;
}) {
  const { config } = useCurrentClub();
  const t = useT(config);
  const box = useRef<HTMLDivElement>(null);
  const stripe = useRef<{ stripe: Stripe; elements: StripeElements } | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The card form itself couldn't be loaded (Stripe unreachable): said out loud, with Try again.
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const key = config?.club.stripeKey ?? null;
  useEffect(() => {
    onBusy?.(busy);
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onBusy?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!key) return;
    let element: { destroy(): void } | null = null;
    let gone = false;
    setFailed(false);
    loadStripe(key)
      .then((s) => {
        if (gone || !box.current) return;
        const elements = s.elements({ clientSecret, appearance: appearance() });
        const payment = elements.create("payment");
        payment.on("ready", () => setReady(true));
        payment.on("loaderror", () => !gone && setFailed(true));
        payment.mount(box.current);
        element = payment;
        stripe.current = { stripe: s, elements };
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
      element?.destroy();
    };
  }, [key, clientSecret, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!key) return <p className="notice notice-error" role="alert">{t("card_unavailable")}</p>;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const s = stripe.current;
    if (!s) return;
    setBusy(true);
    setError(null);
    const args = { elements: s.elements, confirmParams: { return_url: publicAppUrl(returnPath) }, redirect: "if_required" as const };
    // Stripe says "api_connection_error" by resolving, not rejecting, and then the charge may have gone through:
    // settleConfirm looks at the payment again before anyone is told to try once more (lib/payment.ts).
    const settled = await settleConfirm(
      mode,
      () => (mode === "setup" ? s.stripe.confirmSetup(args) : s.stripe.confirmPayment(args)),
      () => (mode === "setup" ? s.stripe.retrieveSetupIntent(clientSecret) : s.stripe.retrievePaymentIntent(clientSecret)),
    );
    setBusy(false);
    if (settled.kind === "done") return onDone(settled.id);
    if (settled.kind === "card") return setError(settled.message ?? t("error_generic"));
    console.error("card confirmation failed without an answer", settled.cause);
    setError(t(mode === "setup" ? "card_network_setup" : "card_network"));
  };

  return (
    <form className="stack card-payment" onSubmit={submit}>
      {failed && (
        <div className="notice notice-error stack-tight" role="alert">
          <span>{t("card_unavailable")}</span>
          <div><button type="button" className="button button-small" onClick={() => { setReady(false); setAttempt((n) => n + 1); }}>{t("retry")}</button></div>
        </div>
      )}
      <div className="stack-tight" style={failed ? { display: "none" } : undefined}>
        <span className="label">{t("card_lbl")}</span>
        {!ready && <p className="muted small" role="status">{t("card_loading")}</p>}
        <div ref={box} className="card-element" />
        <p className="muted small">{t("card_hint")}</p>
      </div>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      <button type="submit" className="button button-primary" disabled={!ready || busy || failed} aria-busy={busy}>
        {busy ? t("processing") : label}
      </button>
    </form>
  );
}
