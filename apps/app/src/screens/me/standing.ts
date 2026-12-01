// What Me's membership cards say about when it renews or ends. A past-due
// membership won't renew by itself until the bill is paid, so it says
// "last payment didn't go through" and shows no date.
export function standingKind(m: { status: string; autoRenews: boolean }): "past_due" | "starts" | "renews" | "ends" {
  if (m.status === "past_due") return "past_due";
  if (m.status === "upcoming") return "starts";
  return m.autoRenews ? "renews" : "ends";
}
