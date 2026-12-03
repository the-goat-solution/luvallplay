// What the import screen's server actions answer (plain data, for the
// browser). Types only.
import type { DateOrder, ImportField } from "@luvallplay/core/onboarding";
import type { OnboardingKey } from "@luvallplay/i18n/onboarding";

export type PreviewRow = {
  line: number;
  name: string;
  email: string;
  phone: string;
  membership: { plan: "monthly" | "quarterly"; day: string; start: string; end: string } | null;
};

export type Analysis =
  | { ok: false; error: OnboardingKey }
  | {
      ok: true;
      headers: string[];
      /** Up to two values of each column, to recognise it by. */
      examples: string[][];
      mapping: (ImportField | null)[];
      dateOrder: DateOrder;
      source: "ai" | "names";
      counts: { ready: number; problems: number; notes: number };
      preview: PreviewRow[];
      /** Rows that can't be imported, then rows with a note (at most 50). */
      issues: { line: number; keys: OnboardingKey[]; blocking: boolean }[];
    };

export type ImportOutcome =
  | { ok: false; error: OnboardingKey }
  | { ok: true; club: string; accounts: number; joined: number; memberships: number; skipped: number };
