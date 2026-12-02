// Which column of a club's spreadsheet is which of our fields: asked of a
// small Claude model, with the column-name matcher as the floor and the
// fallback (lane O; docs/superpowers/plans/2026-12-02-club-onboarding.md §3).
//
// What leaves the server: the header row (a heading that isn't made of usual
// heading words is masked) and at most five rows with every email, name and
// digit masked, dates kept only in the columns the matcher already took for
// membership dates (packages/core/src/onboarding/sheet.ts maskedSample).
// Nothing else. The key is ANTHROPIC_API_KEY (server only);
// unset, or any failure (timeout, refusal, rate limit, an answer that doesn't
// parse), and the matcher answers instead. The admin can change every column
// before anything is imported, whichever answered.
//
// Server only. Tests pass their own client: no test calls the API.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod/v4";
import {
  IMPORT_FIELDS,
  cleanMapping,
  matchByNames,
  maskedSample,
  sniffDateOrder,
  type DateOrder,
  type Mapping,
  type Sheet,
} from "@luvallplay/core/onboarding";

/** The small, fast model the owner asked for. */
export const MAPPING_MODEL = "claude-haiku-5-5";
const TIMEOUT_MS = 8_000;

export type MappingSource = "ai" | "names";
export type MappingAnswer = { mapping: Mapping; dateOrder: DateOrder; source: MappingSource; /** Why the AI didn't answer, in a word, for the log (never shown with data). */ fallback?: string };

const Answer = z.object({
  columns: z.array(
    z.object({
      index: z.number().int(),
      field: z.enum([...IMPORT_FIELDS, "none"]),
    }),
  ),
  date_order: z.enum(["dmy", "mdy", "ymd"]),
});

/** The part of the Anthropic client this file uses (so a test can stand in for it). */
export type MappingClient = {
  messages: {
    parse: (body: Anthropic.MessageCreateParamsNonStreaming & { output_config: { format: ReturnType<typeof zodOutputFormat> } }, options?: { timeout?: number; maxRetries?: number }) => Promise<{
      stop_reason: string | null;
      parsed_output: unknown;
    }>;
  };
};

const SYSTEM = [
  "You map the columns of a sports club's member spreadsheet to the fields of a club app.",
  "The cell values are masked: words keep their first letter, emails only their shape, and digits are 9s except in membership date columns. Judge by the headers and the shapes.",
  "Fields: email (the member's email address), first_name, last_name, full_name (one column with the whole name; use it only when there are no separate first and last name columns), phone, membership_plan (monthly, quarterly, term...), membership_day (the weekday the membership is for), membership_start (start or joined date), membership_end (expiry, paid until, renewal date), or none.",
  "Use each field at most once. Any other column (notes, gender, emergency contacts, payments, ids) is none.",
  "date_order: the order of day, month and year in the date columns (dmy if they can't be told apart).",
].join("\n");

let defaultClient: MappingClient | null = null;
function clientFromEnv(env: Record<string, string | undefined>): MappingClient | null {
  if (!env.ANTHROPIC_API_KEY?.trim()) return null;
  defaultClient ??= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY.trim() }) as unknown as MappingClient;
  return defaultClient;
}

/**
 * The mapping for a sheet: the AI's when it answers well, else the matcher's.
 * The AI's answer is cleaned (known fields, each once) and the email column
 * falls back to the matcher's when the AI named none.
 */
export async function suggestMapping(sheet: Sheet, opts: { client?: MappingClient | null; env?: Record<string, string | undefined> } = {}): Promise<MappingAnswer> {
  const byNames = matchByNames(sheet.headers, sheet.rows.slice(0, 20));
  const dateCols = byNames.flatMap((f, c) => (f === "membership_start" || f === "membership_end" ? [c] : []));
  const dates = sheet.rows.slice(0, 200).flatMap((r) => dateCols.map((c) => r[c] ?? ""));
  const sniffed = sniffDateOrder(dates);
  // The dates themselves settle it when both defaults give the same answer (a day above 12, a year first).
  const clear = sniffed === sniffDateOrder(dates, "mdy");
  const fallback = (why: string): MappingAnswer => ({ mapping: byNames, dateOrder: sniffed, source: "names", fallback: why });

  const client = opts.client === undefined ? clientFromEnv(opts.env ?? process.env) : opts.client;
  if (!client) return fallback("no-key");
  if (!sheet.headers.length) return fallback("empty");

  const sample = maskedSample(sheet, new Set(dateCols));
  const table = [sample.headers, ...sample.rows].map((r, i) => `${i === 0 ? "header" : `row ${i}`}: ${JSON.stringify(r)}`).join("\n");
  try {
    const response = await client.messages.parse(
      {
        model: MAPPING_MODEL,
        max_tokens: 2_000,
        system: SYSTEM,
        output_config: { effort: "low", format: zodOutputFormat(Answer) } as never,
        messages: [{ role: "user", content: `Columns are numbered from 0.\n${table}` }],
      },
      { timeout: TIMEOUT_MS, maxRetries: 1 },
    );
    if (response.stop_reason === "refusal") return fallback("refusal");
    const parsed = Answer.safeParse(response.parsed_output);
    if (!parsed.success) return fallback("unparsed");
    const raw: unknown[] = sheet.headers.map(() => null);
    for (const c of parsed.data.columns) if (c.index >= 0 && c.index < raw.length && c.field !== "none") raw[c.index] = c.field;
    const mapping = cleanMapping(raw, sheet.headers.length);
    // The address is the one field an import can't do without: the matcher's wins where the AI found none.
    if (!mapping.includes("email")) {
      const c = byNames.indexOf("email");
      if (c >= 0 && mapping[c] === null) mapping[c] = "email";
    }
    // The AI judged the order from five masked rows; the matcher saw more of them. A clear sniff wins.
    const dateOrder = clear ? sniffed : parsed.data.date_order;
    return { mapping, dateOrder, source: "ai" };
  } catch (err) {
    const why = err instanceof Anthropic.RateLimitError ? "rate-limited" : err instanceof Anthropic.APIConnectionTimeoutError ? "timeout" : err instanceof Anthropic.APIError ? `api-${err.status ?? "error"}` : "error";
    return fallback(why);
  }
}
