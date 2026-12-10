// The players' app's Marketplace (/api/v1/app/market/…, Marketplace plan,
// Task 4): lib/marketplace/** in the contract's shape (packages/api,
// "market.*"), and the access checks every `market.*` route passes to appRoute.
//
// Access is asked by the wrapper right after the session and BEFORE the
// limiter, the path, the query and the body (lib/app-api.ts, `access`):
// - `marketGate`: 404 module_off without the Marketplace (no club of the
//   person's has it on, on this deployment's switch); 403 suspended when
//   suspended from it (scope `market` or `all`).
// - `marketMeGate`: the same, but a suspended person is let through to
//   market.me, which tells them so.
// Reporting and blocking are the shared moderation.* endpoints
// (lib/social/app-social.ts, `moderationGate`: Social or the Marketplace).
//
// The libraries ask marketAccess again themselves; that second look is what
// they decide by. Anything the person can't see is 404 not_found, the same
// answer, body included, as an id nobody has (the wrapper gives the same for
// a path id that can't be valid).
import { after } from "next/server";
import { CATEGORIES, CONDITIONS, DELIVERY_OPTIONS, MARKET_LIMITS, MARKET_RULES_VERSION, SEARCH_INPUT_MAX, TRADE_LIMITS } from "@luvallplay/core/marketplace";
import { type AccessAsk, AppApiError, type AppSession, fail } from "../app-api";
import { sql } from "../database";
import type { Player } from "../player-db";
import { publicBlobUploadMode } from "../public-blob.ts";
import { safetyContactOf } from "../social/app-social.ts";
import { registerSocialPhoto, socialPhotoUploadAnswer } from "../social/photos.ts";
import { browse, getListing, type BrowseQuery } from "./browse.ts";
import { commit, confirmBuyer, declineBuyer, releaseBuyer, withdraw } from "./commitments.ts";
import { contactFor } from "./contact.ts";
import { createListing, markSold, removeListing, renewListing, updateListing } from "./listings.ts";
import { MARKET_NAME_MAX, joinMarket, marketAccess, type MarketAccess } from "./members.ts";
import { myListings } from "./mine.ts";
import { listNotices, markNoticeRead } from "./notices.ts";
import { memberProfile, memberRatingsPage, myProfile } from "./profile.ts";
import { answer, ask, listQuestions } from "./questions.ts";
import { tellAboutTrade, type TradeEvent } from "./trade-notify.ts";
import { confirmTrade, disputeTrade, editTradeRating, getTrade, listTrades, rateTrade, tradeOpenedBy, tradesOfListings, type TradeChange } from "./trades.ts";

export type MarketOn = Extract<MarketAccess, { ok: true }>;

/** The access check of every `market.*` endpoint but market.me. */
export async function marketGate({ player }: AccessAsk): Promise<MarketOn | AppApiError> {
  const access = await marketAccess(sql, player.id);
  if (access.ok) return access;
  return access.code === "suspended" ? fail(403, "suspended") : fail(404, "module_off");
}

/**
 * For writes that publish or reveal something (photos, edit, renew, answer,
 * confirm, contact): marketGate, and joined under the current rules (403
 * not_member otherwise, as create, ask and commit already answer). The ways
 * out stay on marketGate, so nobody is stuck: withdraw, decline, release,
 * mark sold, remove. Security review, 8 Dec 2026: someone who never joined
 * (never said they are 18 or over) could upload photos, and a member whose
 * rules went out of date could still answer, confirm or edit.
 */
export async function marketMemberGate(ask: AccessAsk): Promise<MarketOn | AppApiError> {
  const access = await marketGate(ask);
  if (access instanceof AppApiError) return access;
  return access.member && access.rulesCurrent ? access : fail(403, "not_member");
}

/** market.me's: someone suspended is answered (access "suspended"), anyone without the Marketplace isn't. */
export async function marketMeGate({ player }: AccessAsk): Promise<MarketAccess | AppApiError> {
  const access = await marketAccess(sql, player.id);
  return access.ok || access.code === "suspended" ? access : fail(404, "module_off");
}

/**
 * The limiter's key for writes that share one count: the buyer's commit and
 * withdraw, and the seller's confirm, decline and release. They count under
 * the first one's id, the key appRoute would give that endpoint on its own
 * (the contract gives each group the same limit).
 */
export const marketKey = (id: "market.commit" | "market.confirm") => (ip: string, session: AppSession | null) =>
  `app:${id}:${session ? `p${session.player.id}` : ip}`;

/** A library refusal as the contract's error: 400 unless listed. */
function refuse(code: string, statuses: Record<string, number>): AppApiError {
  return fail(statuses[code] ?? 400, code);
}
const NOT_FOUND = () => fail(404, "not_found");

// ── Joining ─────────────────────────────────────────────────────────────────

export async function marketMe(access: MarketAccess, player: Player) {
  const on = access.ok ? access : null;
  const clubs = on
    ? (await sql.query(`SELECT id, slug, name, currency, sports FROM tenants WHERE id = ANY($1::int[]) ORDER BY id`, [on.clubIds])).rows.map((r) => ({
        id: Number(r.id),
        slug: String(r.slug),
        name: String(r.name),
        currency: String(r.currency),
        sports: Array.isArray(r.sports) ? r.sports.map(String) : [],
      }))
    : [];
  const member = on?.member
    ? (await sql.query(`SELECT public_id, display_name, created_at FROM market_members WHERE player_id = $1`, [player.id])).rows.map((r) => ({
        publicId: String(r.public_id),
        displayName: String(r.display_name),
        joinedAt: new Date(r.created_at as string | Date).toISOString(),
      }))[0] ?? null
    : null;
  return {
    access: on ? ("on" as const) : ("suspended" as const),
    member,
    rulesVersion: MARKET_RULES_VERSION,
    rulesCurrent: on?.rulesCurrent ?? false,
    clubs,
    limits: {
      ...MARKET_LIMITS,
      title: [...MARKET_LIMITS.title],
      photos: [...MARKET_LIMITS.photos],
      displayName: MARKET_NAME_MAX,
      ratingComment: TRADE_LIMITS.comment,
      tradeConfirmDays: TRADE_LIMITS.confirmDays,
      tradeRatingDays: TRADE_LIMITS.ratingDays,
      ratingEditHours: TRADE_LIMITS.editHours,
      search: SEARCH_INPUT_MAX,
    },
    categories: [...CATEGORIES],
    conditions: [...CONDITIONS],
    deliveryOptions: [...DELIVERY_OPTIONS],
    // The app's photo picker needs the store's handshake flavour, as the Gallery learns it from photos.list.
    uploadMode: publicBlobUploadMode(),
    // Luvallplay's published safety contact, for Settings, as social.me gives it (a club may have the Marketplace and no Social).
    ...safetyContactOf(process.env),
  };
}

export async function marketJoin(player: Player, body: { adultConfirmed: boolean; rulesVersion: string; displayName?: string }) {
  const r = await joinMarket(sql, player.id, body);
  return r.ok ? { member: r.value } : refuse(r.code, { module_off: 404, suspended: 403, rules_outdated: 409 });
}

// ── Listings ────────────────────────────────────────────────────────────────

/** A page's cursor from the query: both halves or neither (400 bad_request otherwise). */
function cursorOk(query: { before?: string; beforeId?: number } | undefined): boolean {
  return (query?.before === undefined) === (query?.beforeId === undefined);
}

export async function marketBrowse(player: Player, query: (Omit<BrowseQuery, "category"> & { category?: string }) | undefined) {
  if (!cursorOk(query)) return fail(400, "bad_request");
  // browse checks every filter itself: an unknown category, sport or town gives an empty page.
  return browse(sql, player.id, (query ?? {}) as BrowseQuery);
}

const LISTING_STATUS: Record<string, number> = { not_member: 403, photo_not_found: 404, not_found: 404, too_many_active: 409, committed: 409, renewals_used: 409 };

export async function marketCreate(player: Player, body: Record<string, unknown> & { clubId: number; photoIds: number[] }) {
  // The body's schema has no field for a club's own listing, and createListing never reads one.
  const r = await createListing(sql, player.id, body);
  return r.ok ? { listing: r.value } : refuse(r.code, LISTING_STATUS);
}

export async function marketListing(player: Player, id: number) {
  const r = await getListing(sql, player.id, id);
  if (!r.ok) return NOT_FOUND();
  // The person's own trade on it (they sold it, or it was sold to them): what the listing's screen offers next.
  const trade = (await tradesOfListings(sql, player.id, [id])).get(id) ?? null;
  return { listing: { ...r.value, trade } };
}

export async function marketUpdate(player: Player, id: number, body: Record<string, unknown>) {
  // Only the fields the schema names (it is strict); a field sent as undefined isn't one.
  const patch = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
  const r = await updateListing(sql, player.id, id, patch);
  return r.ok ? { listing: r.value } : refuse(r.code, LISTING_STATUS);
}

export async function marketRenew(player: Player, id: number) {
  const r = await renewListing(sql, player.id, id);
  return r.ok ? { listing: r.value } : refuse(r.code, LISTING_STATUS);
}

export async function marketSold(player: Player, id: number) {
  const r = await markSold(sql, player.id, id);
  if (!r.ok) return NOT_FOUND();
  // Sold to a confirmed buyer: the sale's trade is open, and the buyer is asked whether they got it.
  const tradeId = await tradeOpenedBy(sql, player.id, id);
  if (tradeId === null) return { ok: true as const, trade: null };
  tellTradeLater({ type: "opened", tradeId });
  const trade = await getTrade(sql, player.id, tradeId);
  return { ok: true as const, trade: trade.ok ? trade.value : null };
}

export async function marketRemove(player: Player, id: number) {
  const r = await removeListing(sql, player.id, id);
  return r.ok ? { ok: true as const } : NOT_FOUND();
}

export async function marketMine(player: Player) {
  return { listings: await myListings(sql, player.id) };
}

/** "My profile": the person's own listings in groups, and their reputation. */
export async function marketProfile(player: Player) {
  return myProfile(sql, player.id);
}

// ── Members ─────────────────────────────────────────────────────────────────

export async function marketMember(player: Player, publicId: string) {
  const r = await memberProfile(sql, player.id, publicId);
  return r.ok ? r.value : NOT_FOUND();
}

export async function marketMemberRatings(player: Player, publicId: string, query: { as?: string; before?: string; beforeId?: number } | undefined) {
  if (!cursorOk(query)) return fail(400, "bad_request");
  const r = await memberRatingsPage(sql, player.id, publicId, query ?? {});
  return r.ok ? r.value : NOT_FOUND();
}

// ── Trades and trade ratings ────────────────────────────────────────────────

/** Tells the other person of a trade, after the answer is sent (nobody waits for it). Not for a preview's test tables. */
export function tellTradeLater(event: TradeEvent): void {
  if (!process.env.POSTGRES_URL) return;
  const work = () => tellAboutTrade(sql, event).then(() => undefined);
  try {
    after(work);
  } catch {
    // outside a request
    void work();
  }
}

const TRADE_STATUS: Record<string, number> = { forbidden: 403, not_member: 403, not_found: 404, not_open: 409, already_rated: 409, not_editable: 409 };

/** The trade as it is now, and the notices of what this call changed (each sent once: trade-notify.ts). */
function traded(r: TradeChange) {
  const { trade, changed } = r;
  if (changed.disputed) tellTradeLater({ type: "disputed", tradeId: trade.id });
  if (changed.completed) tellTradeLater({ type: "completed", tradeId: trade.id });
  if (changed.ratingId !== null) tellTradeLater({ type: "rated", ratingId: changed.ratingId });
  return { trade };
}

export async function marketTrades(player: Player) {
  return { trades: await listTrades(sql, player.id) };
}

export async function marketTrade(player: Player, id: number) {
  const r = await getTrade(sql, player.id, id);
  return r.ok ? { trade: r.value } : NOT_FOUND();
}

export async function marketTradeConfirm(player: Player, id: number) {
  const r = await confirmTrade(sql, player.id, id);
  return r.ok ? traded(r.value) : refuse(r.code, TRADE_STATUS);
}

export async function marketTradeDispute(player: Player, id: number) {
  const r = await disputeTrade(sql, player.id, id);
  return r.ok ? traded(r.value) : refuse(r.code, TRADE_STATUS);
}

export async function marketTradeRate(player: Player, id: number, body: { stars: number; comment?: string | null }) {
  // Only the two fields the schema names are read; who is rated comes from the trade.
  const r = await rateTrade(sql, player.id, id, { stars: body.stars, comment: body.comment });
  return r.ok ? traded(r.value) : refuse(r.code, TRADE_STATUS);
}

export async function marketTradeRateEdit(player: Player, id: number, body: { stars: number; comment?: string | null }) {
  const r = await editTradeRating(sql, player.id, id, { stars: body.stars, comment: body.comment });
  return r.ok ? traded(r.value) : refuse(r.code, TRADE_STATUS);
}

// ── Questions ───────────────────────────────────────────────────────────────

export async function marketQuestions(player: Player, id: number) {
  const r = await listQuestions(sql, player.id, id);
  return r.ok ? { questions: r.value } : NOT_FOUND();
}

export async function marketAsk(player: Player, id: number, body: string) {
  const r = await ask(sql, player.id, id, body);
  return r.ok ? { question: r.value } : refuse(r.code, { not_member: 403, not_found: 404, rate_limited: 429 });
}

export async function marketAnswer(player: Player, questionId: number, body: string) {
  const r = await answer(sql, player.id, questionId, body);
  return r.ok ? { question: r.value } : refuse(r.code, { not_found: 404, already_answered: 409 });
}

// ── Buying ──────────────────────────────────────────────────────────────────

export async function marketCommit(player: Player, listingId: number, body: { termsVersion: number; consentToShareEmail: boolean }) {
  const r = await commit(sql, player.id, listingId, body);
  return r.ok
    ? { commitment: r.value }
    : refuse(r.code, { not_member: 403, not_found: 404, not_active: 409, terms_changed: 409, already: 409, too_many_open: 409 });
}

export async function marketWithdraw(player: Player, commitmentId: number) {
  const r = await withdraw(sql, player.id, commitmentId);
  return r.ok ? { ok: true as const } : NOT_FOUND();
}

export async function marketConfirm(player: Player, commitmentId: number) {
  const r = await confirmBuyer(sql, player.id, commitmentId);
  return r.ok ? { ok: true as const } : refuse(r.code, { not_found: 404, taken: 409, terms_changed: 409 });
}

export async function marketDecline(player: Player, commitmentId: number) {
  const r = await declineBuyer(sql, player.id, commitmentId);
  return r.ok ? { ok: true as const } : NOT_FOUND();
}

export async function marketRelease(player: Player, listingId: number) {
  const r = await releaseBuyer(sql, player.id, listingId);
  return r.ok ? { ok: true as const } : NOT_FOUND();
}

/** The other person's email, for the two people only. The wrapper sends it with Cache-Control: no-store. */
export async function marketContact(player: Player, listingId: number) {
  const r = await contactFor(sql, player.id, listingId);
  return r.ok ? r.value : NOT_FOUND();
}

// ── Notices ─────────────────────────────────────────────────────────────────

export async function marketNotices(player: Player) {
  return { notices: await listNotices(sql, player.id) };
}

export async function marketNoticeRead(player: Player, id: number) {
  const r = await markNoticeRead(sql, player.id, id);
  return r.ok ? { ok: true as const } : NOT_FOUND();
}

// ── A listing's photo ───────────────────────────────────────────────────────

/** The club must be one where the person has the Marketplace (the library checks membership only). */
const marketClub = (access: MarketOn, clubId: number) => access.clubIds.includes(clubId);

export async function marketPhotoUpload(request: Request, player: Player, access: MarketOn, clubId: number, body: unknown) {
  if (!marketClub(access, clubId)) return fail(403, "not_member");
  const r = await socialPhotoUploadAnswer(sql, request, player.id, { clubId, purpose: "market" }, body);
  // The library answers in the contract's codes (lib/social/photos.ts); a store's message never reaches here.
  if (r.status !== 200) return fail(r.status, String(r.json.error ?? "invalid"));
  return r.json;
}

export async function marketPhotoAdd(player: Player, access: MarketOn, clubId: number, body: { url: string; width: number | null; height: number | null; bytes: number }) {
  if (!marketClub(access, clubId)) return fail(403, "not_member");
  const r = await registerSocialPhoto(sql, player.id, { clubId, purpose: "market", ...body });
  return r.ok ? r.value : refuse(r.code, { invalid: 400, not_member: 403, rate_limited: 429, duplicate: 409 });
}
