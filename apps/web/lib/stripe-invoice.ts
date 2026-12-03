// Which subscription a Stripe invoice belongs to.
//
// Stripe moved this between API versions, and a webhook endpoint receives the
// shape of the version it was created with, which need not be the SDK's:
//
//   older versions     invoice.subscription
//                      invoice.subscription_details.metadata
//   2025 "basil" on    invoice.parent.subscription_details.subscription
//                      invoice.parent.subscription_details.metadata
//
// Reading only one of them means a subscription's invoice looks like a
// one-off: the membership is never activated and a renewal never extends it.
// Everything that asks goes through here, so both shapes are read everywhere.

type SubscriptionRef = string | { id: string } | null;
type SubscriptionDetails = { subscription?: SubscriptionRef; metadata?: Record<string, string> | null } | null;

/** The parts of an invoice read here, in either shape (a Stripe.Invoice fits). */
export type InvoiceSubscriptionShape = {
  subscription?: SubscriptionRef;
  subscription_details?: SubscriptionDetails;
  parent?: { subscription_details?: SubscriptionDetails } | null;
};

/** The id of the invoice's subscription, or null when it isn't a subscription's invoice. */
export function invoiceSubscriptionId(invoice: InvoiceSubscriptionShape): string | null {
  const ref = invoice.subscription ?? invoice.parent?.subscription_details?.subscription ?? null;
  if (!ref) return null;
  return typeof ref === "string" ? ref : (ref.id ?? null);
}

/** The subscription's metadata as copied onto the invoice (plan, day, …), or null. */
export function invoiceSubscriptionMetadata(invoice: InvoiceSubscriptionShape): Record<string, string> | null {
  return invoice.parent?.subscription_details?.metadata ?? invoice.subscription_details?.metadata ?? null;
}
