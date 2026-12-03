// What a card confirmation's outcome means, decided apart from the screen. Stripe
// resolves (not rejects) with { error: { type: "api_connection_error" } } when the
// connection drops, and then the charge may have gone through: so anything that
// is not plainly the card's own refusal is "ambiguous", and the intent is looked
// at again before the person is told to try once more.
export type StripeError = { type?: string; decline_code?: string; message?: string };
export type Intent = { id: string; status: string };
export type Confirmed = { error?: StripeError; paymentIntent?: Intent; setupIntent?: Intent };
export type PayMode = "payment" | "setup";

/** "card": the card was refused or the form is incomplete (say Stripe's words, let them fix it). "network": we can't know what happened. */
export function classifyConfirmError(error: StripeError | undefined): "card" | "network" {
  if (!error) return "card";
  if (error.decline_code || error.type === "card_error" || error.type === "validation_error") return "card";
  return "network";
}

/** After an ambiguous failure: did the payment (or the saved card) go through anyway? Processing counts for a payment: the money is on its way. */
export function afterAmbiguous(status: string | undefined, mode: PayMode): "done" | "retry" {
  if (status === "succeeded") return "done";
  return mode === "payment" && status === "processing" ? "done" : "retry";
}

export type Settled = { kind: "done"; id: string | undefined } | { kind: "card"; message: string | undefined } | { kind: "network"; cause?: unknown };

/**
 * Confirms, and settles what is not clear. `confirm` and `retrieve` are Stripe's calls
 * (they may reject); nothing here throws.
 */
export async function settleConfirm(mode: PayMode, confirm: () => Promise<Confirmed>, retrieve: () => Promise<Confirmed>): Promise<Settled> {
  let result: Confirmed | undefined;
  let cause: unknown;
  try {
    result = await confirm();
  } catch (e) {
    cause = e; // a rejection: the connection dropped
  }
  if (result && !result.error) return { kind: "done", id: result.setupIntent?.id ?? result.paymentIntent?.id };
  if (result?.error && classifyConfirmError(result.error) === "card") return { kind: "card", message: result.error.message };
  cause ??= result?.error;
  try {
    const again = await retrieve();
    const intent = mode === "setup" ? again.setupIntent : again.paymentIntent;
    if (!again.error && intent && afterAmbiguous(intent.status, mode) === "done") return { kind: "done", id: intent.id };
  } catch {
    // Can't look either: the person is told to check before trying again.
  }
  return { kind: "network", cause };
}
