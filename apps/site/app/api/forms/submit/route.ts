import { NextResponse, type NextRequest } from "next/server";
import { dbConfigured } from "@/lib/db";
import { allowRate, parseSubmission, rateBucket, saveSubmission, verifyTurnstile } from "@/lib/forms";
import { isProductionDeployment } from "@/lib/site";
import { isLang } from "@/lib/types";

export const runtime = "nodejs";

// A plain HTML form posts here and is redirected to a result page, so every
// form works without JavaScript.
export async function POST(req: NextRequest) {
  const form = await req.formData();
  const localeField = form.get("locale");
  const lang = typeof localeField === "string" && isLang(localeField) ? localeField : "en";
  const to = (status: string) => NextResponse.redirect(new URL(`/${lang}/thanks?status=${status}`, req.url), 303);

  const parsed = parseSubmission(form);
  // A bot that fills the honeypot is told all is well, and nothing is stored.
  if (!parsed.ok) return to(parsed.reason === "spam" ? "pending" : "error");
  if (!dbConfigured()) return to("error");

  const ip = req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  try {
    if (!(await allowRate(rateBucket(ip)))) return to("rate");
    const turnstile = form.get("cf-turnstile-response");
    if (!(await verifyTurnstile(typeof turnstile === "string" ? turnstile : null, ip))) return to("error");
    const saved = await saveSubmission(parsed.value);
    if (saved.mail === "failed") return to("error");
    if (saved.status === "already-confirmed") return to("confirmed");
    // Email is captured, not sent, on previews. On the live site it only is when no email key is set yet: the details
    // are saved and the team follows up, but the person must not be told a link is on its way, or that this is a preview.
    if (saved.mail === "captured") return to(isProductionDeployment() ? "received" : "pending-preview");
    return to("pending");
  } catch (err) {
    console.error("[forms] submit failed", err);
    return to("error");
  }
}
