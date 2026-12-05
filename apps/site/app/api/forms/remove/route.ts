import { NextResponse, type NextRequest } from "next/server";
import { langOr } from "@/lib/types";
import { removeSubmission } from "@/lib/forms";

export const runtime = "nodejs";

// The link in the email. A GET shows a page with a button; only the button's
// POST changes anything, so mail scanners that open links can't trigger it.
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("t") ?? "";
  const lang = langOr(req.nextUrl.searchParams.get("l"));
  return NextResponse.redirect(new URL(`/${lang}/thanks?status=remove&t=${encodeURIComponent(token)}`, req.url), 303);
}

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const token = form.get("t");
  let lang: string | null = null;
  try {
    lang = typeof token === "string" && token ? await removeSubmission(token) : null;
  } catch (err) {
    console.error("[forms] remove failed", err);
  }
  const fallback = langOr(form.get("locale"));
  return NextResponse.redirect(new URL(`/${lang ?? fallback}/thanks?status=${lang ? "removed" : "invalid"}`, req.url), 303);
}
