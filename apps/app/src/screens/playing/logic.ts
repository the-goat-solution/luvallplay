// How the person plays: the small rules of the form and the card, pure so they are tested (tests/playing.test.ts).
import type { BodyOf } from "@luvallplay/api/contract";
import type { PlayerProfileKey } from "@luvallplay/i18n/player-profile";

/** The four questions, in the order they are asked, each with its answers (the server's words). */
export const QUESTIONS = [
  { field: "level", answers: ["beginner", "improver", "intermediate", "advanced", "competitive"] },
  { field: "side", answers: ["left", "right", "front", "back", "either"] },
  { field: "style", answers: ["attacking", "defensive", "all_round", "net_player"] },
  { field: "discipline", answers: ["singles", "doubles", "mixed"] },
] as const;

export type Field = (typeof QUESTIONS)[number]["field"];
/** What the person has chosen: any answer may be empty. */
export type Answers = Record<Field, string | null>;

export const NO_ANSWERS: Answers = { level: null, side: null, style: null, discipline: null };

/** The answers a stored profile holds (none for a person who has not filled one in). */
export function answersOf(profile: (Partial<Answers> & { sideChoice?: string | null }) | null | undefined): Answers {
  return { level: profile?.level ?? null, side: profile?.sideChoice ?? profile?.side ?? null, style: profile?.style ?? null, discipline: profile?.discipline ?? null };
}

/** Tapping a choice picks it; tapping the chosen one again clears it (nothing is required). */
export function choose(answers: Answers, field: Field, answer: string): Answers {
  return { ...answers, [field]: answers[field] === answer ? null : answer };
}

export const hasAnswer = (a: Answers): boolean => QUESTIONS.some((q) => a[q.field] !== null);
export const sameAnswers = (a: Answers, b: Answers): boolean => QUESTIONS.every((q) => a[q.field] === b[q.field]);

/** The words key of a choice's label, a question's title, and a level's hint. */
export const answerKey = (field: Field, answer: string) => `${field}_${answer}` as PlayerProfileKey;
export const legendKey = (field: Field) => `${field}_legend` as PlayerProfileKey;
export const levelHintKey = (level: string) => `level_${level}_hint` as PlayerProfileKey;
/** A sport's name key (the sport's slug has hyphens, the words' keys underscores). */
export const sportKey = (sport: string) => `sport_${sport.replace(/-/g, "_")}` as PlayerProfileKey;

/** Whether the Save button works: onboarding needs at least one answer (Skip is the way out), an edit needs a change (clearing everything is a change). */
export function canSave(mode: "onboarding" | "edit", answers: Answers, initial: Answers): boolean {
  return mode === "onboarding" ? hasAnswer(answers) : !sameAnswers(answers, initial);
}

/** The request body for a save: every answer, null for one left empty (the server clears it). */
export function saveBody(sport: string, answers: Answers): BodyOf<"account.savePlaying"> {
  // The words are the chips' own (QUESTIONS); the server checks them again and refuses any other.
  return { sport, level: answers.level, side: answers.side, style: answers.style, discipline: answers.discipline } as BodyOf<"account.savePlaying">;
}

/** What My profile's card shows: one line per question, or nothing when no question is answered. */
export function summaryRows(answers: Answers): { field: Field; answer: string | null }[] | null {
  return hasAnswer(answers) ? QUESTIONS.map((q) => ({ field: q.field, answer: answers[q.field] })) : null;
}
