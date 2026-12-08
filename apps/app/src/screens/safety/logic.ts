// Report and block outside Social (store launch U7, Apple 1.2): what the
// "···" offers wherever another player's words or pictures appear in the
// club's own screens. Pure: no React, no I/O (tests/safety.test.ts).
//
// - An Arena challenge: report its note, report a pair's name, block a
//   player. Never your own pair's note or name, you, or your partner.
// - A player's card (from the Leaderboard): report their photo, block them;
//   once blocked, unblock. Nothing on your own card.
// A block is one way and quiet: their notes, pair name and photo are hidden
// from you in this club (the server leaves them out).
import type { AppKey } from "@luvallplay/i18n/app-en";

/** What the server takes (core's CLUB_TARGET_TYPES; tested equal). */
export const CLUB_TARGETS = ["arena_note", "pair_name", "avatar", "gallery_photo"] as const;
export type ClubTarget = (typeof CLUB_TARGETS)[number];

type Person = { playerId: number; name: string };
export type SafetyAsk =
  | { kind: "report"; type: ClubTarget; id: number; title: string; block: Person | null }
  | ({ kind: "block" } & Person)
  | ({ kind: "unblock" } & Person)
  /** Blocked in the club feed (Social): lifted only there, so this opens Settings. */
  | { kind: "social" };
export type SafetyItem = { label: string; ask: SafetyAsk; danger?: boolean };
type T = (key: AppKey, vars?: Record<string, string | number>) => string;

/** A blocked player's name, or "a player" when the server no longer names them (hidden from the board, or gone). */
export function blockedName(b: { name: string | null }, t: T): string {
  return b.name ?? t("sf_someone");
}

type PairLike = { id: number; name: string | null; players: readonly { id: number; name: string }[] };
type ChallengeLike = { id: number; note: string | null; posting: PairLike; accepting: PairLike | null };

const has = (s: string | null | undefined): s is string => !!s && s.trim() !== "";
const yours = (p: PairLike, meId: number | null) => meId !== null && p.players.some((x) => x.id === meId);

/** A pair that isn't yours: report its name (if it has one), block either player. */
export function pairItems(pair: PairLike, meId: number | null, t: T): SafetyItem[] {
  if (yours(pair, meId)) return [];
  const items: SafetyItem[] = [];
  if (has(pair.name)) items.push({ label: t("sf_report_pair", { name: pair.name }), ask: { kind: "report", type: "pair_name", id: pair.id, title: t("sf_report_pair_title"), block: null } });
  // A singles side names its one player twice: offer to block them once.
  for (const p of pair.players.filter((x, i, all) => all.findIndex((y) => y.id === x.id) === i)) items.push({ label: t("sf_block", { name: p.name }), ask: { kind: "block", playerId: p.id, name: p.name }, danger: true });
  return items;
}

/** An Arena challenge: its note (when the pair that posted it isn't yours), then each pair's items, reports before blocks. */
export function challengeItems(c: ChallengeLike, meId: number | null, t: T): SafetyItem[] {
  const note: SafetyItem[] =
    has(c.note) && !yours(c.posting, meId) ? [{ label: t("sf_report_note"), ask: { kind: "report", type: "arena_note", id: c.id, title: t("sf_report_note"), block: null } }] : [];
  const pairs = [c.posting, c.accepting].filter((p): p is PairLike => p !== null).flatMap((p) => pairItems(p, meId, t));
  return [...note, ...pairs.filter((i) => i.ask.kind === "report"), ...pairs.filter((i) => i.ask.kind !== "report")];
}

/** A player's card: report their photo (then offer to block), block or unblock. */
export function cardItems(card: { id: number; name: string; avatarUrl: string | null; isMe: boolean; blocked?: boolean; blockedInSocial?: boolean }, t: T): SafetyItem[] {
  if (card.isMe) return [];
  const who = { playerId: card.id, name: card.name };
  const items: SafetyItem[] = [];
  if (has(card.avatarUrl)) {
    const title = t("sf_report_photo", { name: card.name });
    items.push({ label: title, ask: { kind: "report", type: "avatar", id: card.id, title, block: card.blocked ? null : who } });
  }
  items.push(
    card.blocked
      ? { label: t("sf_unblock", { name: card.name }), ask: { kind: "unblock", ...who } }
      : card.blockedInSocial
        ? { label: t("sf_social_blocked"), ask: { kind: "social" } }
        : { label: t("sf_block", { name: card.name }), ask: { kind: "block", ...who }, danger: true },
  );
  return items;
}
