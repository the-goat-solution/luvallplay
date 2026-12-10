"use server";
// What the Club listings page's forms do (Marketplace plan, Task 6).
//
// Every action is a step-up action: a sign-in code entered in the last five
// minutes (audit H8, lib/admin-step-up.ts), or nothing is done and the
// person goes to the code screen. Every action writes an audit row after it
// runs (lib/admin-audit.ts) through marketAuditRecord: the listing (and
// buyer or photo) by id, the outcome and the refusal's code. A form naming
// no listing, or a malformed id, is audited as `listing:invalid` and does
// nothing; confirm and decline audit the listing of the commitment named
// (the library's answer), never an id the form sent. Never the
// listing's words, its price, a buyer's name or an email. The middleware's
// own row keeps only allow-listed fields (`id`, `category`, `price`: no
// words either).
//
// The person is re-checked by the library on every write (lib/marketplace/
// club.ts, listings.ts, commitments.ts): an owner or admin of this club
// now, not suspended from the Marketplace, while the club has it. The club
// is always this deployment's own: the form names a listing, never a club.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { MARKET_LIMITS, parsePrice } from "@luvallplay/core/marketplace";
import { mk, type MarketKey } from "@luvallplay/i18n/market";
import { recordAdminAction } from "@/lib/admin-audit";
import { requireFreshAdminActor } from "@/lib/admin-step-up";
import { adminLang } from "@/lib/admin-lang";
import { sql } from "@/lib/database";
import { publicBlobConfigured, uploadPublicImage } from "@/lib/public-blob";
import { registerSocialPhoto, SOCIAL_PHOTO_FOLDERS } from "@/lib/social/photos";
import { clubAdmin, clubHasContact, clubSeller, createClubListing, markClubListingSold, removeClubListing, renewClubListing, updateClubListing } from "@/lib/marketplace/listings";
import { confirmClubBuyer, declineClubBuyer, releaseClubBuyer } from "@/lib/marketplace/commitments";
import { clubContact, marketAuditRecord, type MarketAuditAction } from "@/lib/marketplace/club";
import type { Contact } from "@/lib/marketplace/contact";
import type { Result } from "@/lib/moderation/result";
import { defaultTenantSlug } from "@/lib/tenant-members";
import { deploymentClubId } from "../moderation/act";

const PATH = "/admin/marketplace";
const ID = /^[1-9][0-9]{0,15}$/;
const FIELDS = ["title", "description", "category", "condition", "sport", "city"] as const;

async function back(kind: "toast" | "toastError", key: MarketKey): Promise<never> {
  const lang = await adminLang();
  revalidatePath(PATH);
  redirect(`${PATH}?${kind}=${encodeURIComponent(mk(lang, key))}`);
}

/** The answer as a toast: done, or the refusal's words (unknown codes read as "invalid"). */
async function answer(result: Result<unknown, string>, done: MarketKey): Promise<never> {
  if (result.ok) return back("toast", done);
  const key = `err_${result.code}` as MarketKey;
  return back("toastError", ERRORS.includes(key) ? key : "err_invalid");
}
const ERRORS: MarketKey[] = [
  "err_title_required",
  "err_title_too_long",
  "err_description_too_long",
  "err_price_invalid",
  "err_category_invalid",
  "err_condition_invalid",
  "err_sport_invalid",
  "err_photos_required",
  "err_too_many_photos",
  "err_delivery_required",
  "err_delivery_invalid",
  "err_banned_item",
  "err_not_allowed",
  "err_city_invalid",
  "err_too_many_active",
  "err_photo_not_found",
  "err_invalid",
  "err_forbidden",
  "err_no_contact",
  "err_not_found",
  "err_committed",
  "err_renewals_used",
  "err_taken",
  "err_terms_changed",
  "err_no_store",
  "err_upload",
];

const idOf = (formData: FormData, name: string): number | null => {
  const raw = String(formData.get(name) ?? "");
  return ID.test(raw) ? Number(raw) : null;
};

/**
 * The club, the person (fresh code), and the audit row's writer, for one
 * action on a listing (`listing:new` only for a listing being made; a
 * missing or malformed id is `listing:invalid`). `target` overrides what the
 * step-up refusal names (confirm and decline name the commitment: the
 * listing is the library's answer).
 */
async function begin(action: MarketAuditAction, listingId: number | null, target?: string) {
  const { ctx } = await requireFreshAdminActor(PATH, action, target ?? marketAuditRecord(action, listingId, { ok: true, value: null }).target);
  const clubId = await deploymentClubId(defaultTenantSlug());
  const audit = (result: Result<unknown, string>, id: number | null = listingId, ids: { commitmentId?: number; photoId?: number } = {}) =>
    recordAdminAction(ctx, marketAuditRecord(action, id, result, ids));
  return { ctx, clubId: clubId ?? 0, audit };
}

const INVALID = { ok: false, code: "invalid" } as const;

/** The club's currency and the admin's language, for reading a typed price. */
async function priceOf(raw: FormDataEntryValue | null, clubId: number): Promise<number> {
  const currency = (await sql.query(`SELECT currency FROM tenants WHERE id = $1`, [clubId])).rows[0]?.currency;
  const parsed = typeof raw === "string" && typeof currency === "string" ? parsePrice(raw, currency, await adminLang()) : null;
  // Unreadable: a value checkListing refuses as price_invalid.
  return parsed ?? -1;
}

/**
 * The photos chosen, in the form's order (the first is the cover), then the
 * new files, each uploaded to the admin's own listing-photo folder,
 * registered and checked as the app's are. Null with the refusal's key.
 */
async function photosOf(formData: FormData, actorId: number, clubId: number): Promise<{ ids: number[] } | { error: MarketKey }> {
  const ids = formData.getAll("photo").map(String).filter((v) => ID.test(v)).map(Number);
  const files = formData.getAll("upload").filter((f): f is File => typeof f === "object" && f !== null && "size" in f && (f as File).size > 0);
  if (files.length === 0) return { ids };
  if (!publicBlobConfigured()) return { error: "err_no_store" };
  for (const file of files.slice(0, MARKET_LIMITS.photos[1])) {
    try {
      const url = await uploadPublicImage(file, `${SOCIAL_PHOTO_FOLDERS.market}/${actorId}`);
      const made = await registerSocialPhoto(sql, actorId, { clubId, purpose: "market", url, width: null, height: null, bytes: file.size }, { allowed: (db, p, c) => clubAdmin(db, p, c) });
      if (!made.ok || made.value.status === "rejected") return { error: "err_upload" };
      ids.push(made.value.id);
    } catch (e) {
      console.error(`[market] a club listing photo couldn't be uploaded (${e instanceof Error ? e.name : "unknown"})`);
      return { error: "err_upload" };
    }
  }
  return { ids };
}

export async function createAction(formData: FormData): Promise<void> {
  const { ctx, clubId, audit } = await begin("market.create", null);
  // The upload is the person's own work: only for someone who may act for the club, and only once the
  // club has the contact address a listing needs (checked as createClubListing does), so no file is stored for nothing.
  if (!(await clubSeller(sql, ctx.player.id, clubId))) {
    await audit({ ok: false, code: "forbidden" });
    return back("toastError", "err_forbidden");
  }
  if (!(await clubHasContact(sql, clubId))) {
    await audit({ ok: false, code: "no_contact" });
    return back("toastError", "err_no_contact");
  }
  const photos = await photosOf(formData, ctx.player.id, clubId);
  if ("error" in photos) {
    await audit({ ok: false, code: photos.error.slice(4) });
    return back("toastError", photos.error);
  }
  const input = Object.fromEntries(FIELDS.map((f) => [f, String(formData.get(f) ?? "")]));
  const result = await createClubListing(sql, ctx.player.id, clubId, { ...input, priceMinor: await priceOf(formData.get("price"), clubId), photoIds: photos.ids, deliveryOptions: formData.getAll("delivery").map(String) });
  await audit(result, result.ok ? result.value.id : null);
  return answer(result, "done_create");
}

export async function updateAction(formData: FormData): Promise<void> {
  const id = idOf(formData, "id");
  const { ctx, clubId, audit } = await begin("market.update", id);
  if (id === null) {
    await audit(INVALID);
    return back("toastError", "err_invalid");
  }
  if (!(await clubSeller(sql, ctx.player.id, clubId))) {
    await audit({ ok: false, code: "forbidden" });
    return back("toastError", "err_forbidden");
  }
  const photos = await photosOf(formData, ctx.player.id, clubId);
  if ("error" in photos) {
    await audit({ ok: false, code: photos.error.slice(4) });
    return back("toastError", photos.error);
  }
  const patch: Record<string, unknown> = Object.fromEntries(FIELDS.map((f) => [f, String(formData.get(f) ?? "")]));
  patch.priceMinor = await priceOf(formData.get("price"), clubId);
  patch.photoIds = photos.ids;
  // The boxes ticked, as they are: none ticked is refused (delivery_required), never read as "leave it".
  patch.deliveryOptions = formData.getAll("delivery").map(String);
  const result = await updateClubListing(sql, ctx.player.id, clubId, id, patch);
  await audit(result);
  return answer(result, "done_update");
}

export async function renewAction(formData: FormData): Promise<void> {
  const id = idOf(formData, "id");
  const { ctx, clubId, audit } = await begin("market.renew", id);
  if (id === null) {
    await audit(INVALID);
    return back("toastError", "err_invalid");
  }
  const result = await renewClubListing(sql, ctx.player.id, clubId, id);
  await audit(result);
  return answer(result, "done_renew");
}

export async function soldAction(formData: FormData): Promise<void> {
  const id = idOf(formData, "id");
  const { ctx, clubId, audit } = await begin("market.sold", id);
  if (id === null) {
    await audit(INVALID);
    return back("toastError", "err_invalid");
  }
  const result = await markClubListingSold(sql, ctx.player.id, clubId, id);
  await audit(result);
  return answer(result, "done_sold");
}

export async function removeAction(formData: FormData): Promise<void> {
  const id = idOf(formData, "id");
  const { ctx, clubId, audit } = await begin("market.remove", id);
  if (id === null) {
    await audit(INVALID);
    return back("toastError", "err_invalid");
  }
  const result = await removeClubListing(sql, ctx.player.id, clubId, id);
  await audit(result);
  return answer(result, "done_remove");
}

// Confirm and decline name a commitment; the listing audited is the commitment's own, as the library answers it.
export async function confirmAction(formData: FormData): Promise<void> {
  const commitmentId = idOf(formData, "commitmentId");
  const { ctx, clubId, audit } = await begin("market.confirm", null, `commitment:${commitmentId ?? "invalid"}`);
  if (commitmentId === null) {
    await audit(INVALID);
    return back("toastError", "err_invalid");
  }
  const result = await confirmClubBuyer(sql, ctx.player.id, clubId, commitmentId);
  await audit(result, result.ok ? result.value.listingId : null, { commitmentId });
  return answer(result, "done_confirm");
}

export async function declineAction(formData: FormData): Promise<void> {
  const commitmentId = idOf(formData, "commitmentId");
  const { ctx, clubId, audit } = await begin("market.decline", null, `commitment:${commitmentId ?? "invalid"}`);
  if (commitmentId === null) {
    await audit(INVALID);
    return back("toastError", "err_invalid");
  }
  const result = await declineClubBuyer(sql, ctx.player.id, clubId, commitmentId);
  await audit(result, result.ok ? result.value.listingId : null, { commitmentId });
  return answer(result, "done_decline");
}

export async function releaseAction(formData: FormData): Promise<void> {
  const id = idOf(formData, "id");
  const { ctx, clubId, audit } = await begin("market.release", id);
  if (id === null) {
    await audit(INVALID);
    return back("toastError", "err_invalid");
  }
  const result = await releaseClubBuyer(sql, ctx.player.id, clubId, id);
  await audit(result);
  return answer(result, "done_release");
}

export type ContactState = { ok: true; contact: Contact } | { ok: false; message: string } | null;

/**
 * The contact button (the club's side): the confirmed buyer's email for the
 * admin pressing it, logged as a reveal (that admin, that buyer). Answered
 * to the page as data (the button builds the mailto: link), never in an
 * address or a log.
 */
export async function contactAction(_state: ContactState, formData: FormData): Promise<ContactState> {
  const id = idOf(formData, "id");
  const { ctx, clubId, audit } = await begin("market.contact", id);
  if (id === null) {
    await audit(INVALID);
    return { ok: false, message: mk(await adminLang(), "err_not_found") };
  }
  const result = await clubContact(sql, ctx.player.id, clubId, id);
  await audit(result);
  if (result.ok) return { ok: true, contact: result.value };
  return { ok: false, message: mk(await adminLang(), result.code === "forbidden" ? "err_forbidden" : "err_not_found") };
}
