// The rules of an availability poll. A club admin offers 2 to 4 times (each
// a start, an optional end and an optional number of places); members answer
// yes, maybe or no for each time and can change their answers while the poll
// is open; the admin sees which time suits most people.
import { cleanText } from "../social/rules.ts";

/** What a member can answer for one time. */
export const POLL_ANSWERS = ["yes", "maybe", "no"] as const;
export type PollAnswer = (typeof POLL_ANSWERS)[number];

/** Shared with the database's checks (migration 0040) and the API's schemas. */
export const POLL_LIMITS = { minOptions: 2, maxOptions: 4, title: 120, capacity: 500 } as const;

export type Result<T, C extends string> = { ok: true; value: T } | { ok: false; code: C };

export type NewPollInput = {
  title: string;
  options: { startsAt: string; endsAt?: string | null; capacity?: number | null }[];
  closesAt?: string | null;
};

export type NewPollOption = { position: number; startsAt: string; endsAt: string | null; capacity: number | null };
export type NewPoll = { title: string; options: NewPollOption[]; closesAt: string | null };

export type NewPollError =
  | "title_required"
  | "title_too_long"
  | "too_few_options"
  | "too_many_options"
  | "option_invalid"
  | "option_in_past"
  | "duplicate_option"
  | "end_before_start"
  | "capacity_invalid"
  | "closes_invalid"
  | "closes_in_past"
  | "closes_after_options";

/** An ISO time as the database gives it back (UTC, milliseconds), or null when it isn't a time. */
function isoTime(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

const fail = <C extends string>(code: C): { ok: false; code: C } => ({ ok: false, code });

/**
 * A new poll as it is saved, or the first thing wrong with it. The times are
 * put in time order (position 1 is the earliest). Every time must be after
 * `now`; a closing time, when there is one, must be after `now` and no later
 * than the last time's start (answers about a time that has begun are no use).
 */
export function checkNewPoll(input: NewPollInput, now: Date): Result<NewPoll, NewPollError> {
  const title = cleanText(input.title, POLL_LIMITS.title);
  if (!title.ok) return fail(title.code === "required" ? "title_required" : "title_too_long");
  const raw = Array.isArray(input.options) ? input.options : [];
  if (raw.length < POLL_LIMITS.minOptions) return fail("too_few_options");
  if (raw.length > POLL_LIMITS.maxOptions) return fail("too_many_options");

  const options: Omit<NewPollOption, "position">[] = [];
  for (const o of raw) {
    const startsAt = isoTime(o?.startsAt);
    if (!startsAt) return fail("option_invalid");
    if (Date.parse(startsAt) <= now.getTime()) return fail("option_in_past");
    let endsAt: string | null = null;
    if (o.endsAt !== undefined && o.endsAt !== null) {
      endsAt = isoTime(o.endsAt);
      if (!endsAt || Date.parse(endsAt) <= Date.parse(startsAt)) return fail("end_before_start");
    }
    const capacity = o.capacity ?? null;
    if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > POLL_LIMITS.capacity)) return fail("capacity_invalid");
    if (options.some((x) => x.startsAt === startsAt)) return fail("duplicate_option");
    options.push({ startsAt, endsAt, capacity });
  }
  options.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));

  let closesAt: string | null = null;
  if (input.closesAt !== undefined && input.closesAt !== null) {
    closesAt = isoTime(input.closesAt);
    if (!closesAt) return fail("closes_invalid");
    if (Date.parse(closesAt) <= now.getTime()) return fail("closes_in_past");
    if (Date.parse(closesAt) > Date.parse(options[options.length - 1].startsAt)) return fail("closes_after_options");
  }
  return { ok: true, value: { title: title.text, options: options.map((o, i) => ({ position: i + 1, ...o })), closesAt } };
}

/** Open until an admin closes it, or until its closing time comes. A closed poll never opens again. */
export function isPollOpen(poll: { closedAt: string | null; closesAt: string | null }, now: Date): boolean {
  if (poll.closedAt) return false;
  return !poll.closesAt || Date.parse(poll.closesAt) > now.getTime();
}

export type VoteInput = { optionId: number; answer: PollAnswer };
export type VoteError = "poll_closed" | "no_votes" | "unknown_option" | "invalid_answer" | "duplicate_option" | "option_started";

/**
 * A member's answers as they are saved (one per time, each replacing what
 * they answered before), or the first thing wrong with them. Answers are
 * only taken while the poll is open, and only for a time still ahead.
 */
export function checkVotes(
  poll: { closedAt: string | null; closesAt: string | null; options: readonly { id: number; startsAt: string }[] },
  votes: readonly VoteInput[],
  now: Date,
): Result<VoteInput[], VoteError> {
  if (!isPollOpen(poll, now)) return fail("poll_closed");
  if (votes.length === 0) return fail("no_votes");
  const seen = new Set<number>();
  for (const v of votes) {
    const option = poll.options.find((o) => o.id === v.optionId);
    if (!option) return fail("unknown_option");
    if (!(POLL_ANSWERS as readonly string[]).includes(v.answer)) return fail("invalid_answer");
    if (seen.has(v.optionId)) return fail("duplicate_option");
    seen.add(v.optionId);
    if (Date.parse(option.startsAt) <= now.getTime()) return fail("option_started");
  }
  return { ok: true, value: votes.map((v) => ({ optionId: v.optionId, answer: v.answer })) };
}

export type TallyOption = { id: number; position: number; startsAt: string; capacity: number | null };
export type Tally<O extends TallyOption = TallyOption> = O & {
  yes: number;
  maybe: number;
  no: number;
  /** Places left once everyone who said yes comes (negative: more said yes than fit); null without a capacity. */
  spotsLeft: number | null;
};

/** How many answered yes, maybe and no for each time, in the poll's own order. */
export function tallyOptions<O extends TallyOption>(options: readonly O[], votes: readonly { optionId: number; answer: PollAnswer }[]): Tally<O>[] {
  return options.map((o) => {
    const mine = votes.filter((v) => v.optionId === o.id);
    const yes = mine.filter((v) => v.answer === "yes").length;
    return {
      ...o,
      yes,
      maybe: mine.filter((v) => v.answer === "maybe").length,
      no: mine.filter((v) => v.answer === "no").length,
      spotsLeft: o.capacity === null ? null : o.capacity - yes,
    };
  });
}

export type Ranked<O extends TallyOption = TallyOption> = Tally<O> & {
  /** 1 for the time that suits most people; times level on every count share a rank. */
  rank: number;
  /** Ranked first with at least one yes: the time to pick. Several can be best when they are level. */
  best: boolean;
};

const compare = (a: Tally, b: Tally) => b.yes - a.yes || b.maybe - a.maybe || a.no - b.no;

/**
 * The overlap summary: the times ordered by who can come. Most yes first,
 * then most maybe, then fewest no; level times go in time order and share a
 * rank.
 */
export function rankOptions<O extends TallyOption>(tally: readonly Tally<O>[]): Ranked<O>[] {
  const sorted = [...tally].sort((a, b) => compare(a, b) || Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.position - b.position);
  const ranked: Ranked<O>[] = [];
  sorted.forEach((o, i) => {
    const rank = i > 0 && compare(sorted[i - 1], o) === 0 ? ranked[i - 1].rank : i + 1;
    ranked.push({ ...o, rank, best: rank === 1 && o.yes > 0 });
  });
  return ranked;
}

/**
 * Whether a person sees who gave an answer, or only the count. The club's
 * own rule for showing a member to other members, as the player card and the
 * leaderboard use it: someone hidden from the leaderboard is a number only.
 * Club admins see every member (they do in Admin already); everyone sees
 * their own name. Only members of the club are ever asked about: the caller
 * never lists anyone outside it, and a junior has no account, so never votes.
 */
export function voterNameShown(input: { viewerId: number; voterId: number; viewerIsAdmin: boolean; voterVisible: boolean }): boolean {
  return input.viewerIsAdmin || input.viewerId === input.voterId || input.voterVisible;
}
