// The website's payment routes (create-payment-intent, create-subscription,
// create-donation-intent, create-donation-subscription, admin
// cancel-membership) answer a bad body with 400 and the validation issues,
// written the way zod 3 wrote them: `{ error: "[\n  {\n    \"code\": ..." }`
// (recorded in tests/golden/stripe-requests.json). zod 4 names, words and
// orders its issues differently, so `parseBody` puts them back in zod 3's
// form, for the kinds of issue those routes' schemas can raise: a wrong
// type or a missing field, an integer, min/max on strings, numbers and
// arrays, email and regex formats, and enums. tests/zod3-issues.test.ts pins
// the result against answers recorded from zod 3.25.76.
//
// Only for those five schemas, and schemas like them. Limits:
// - Messages are zod 3's defaults. A custom message given to a check
//   (`.min(1, "…")`) is not kept: zod 4 doesn't say whether a message is
//   the default, so a schema with custom messages must not use this.
// - InvalidBodyError is not a z.ZodError (`instanceof z.ZodError` is false)
//   and its `issues` are zod 3-shaped plain objects. The five routes only
//   read `message`.
// - Where zod 3 and 4 accept different values there is no zod 3 answer to
//   copy, so the closest zod 3 wording is used: ±Infinity (zod 3 accepted
//   it as a number) gets zod 3's `.finite()` refusal, "Number must be
//   finite"; an integer beyond ±2^53 (zod 3's `.int()` accepted it) gets
//   "Number must be less than or equal to 9007199254740991" (or greater
//   than or equal to -9007199254740991).
// - zod 4 stops at a failed `.int()`, so a value that is also out of range
//   (-1.5 for `.int().positive()`) gets one issue where zod 3 gave two.
// - Limits are numbers; a bigint limit is written with String() like any
//   other.
// Any other kind of issue keeps zod 4's code and message.
import type { z } from "zod";

/** What `schema.parse` threw before zod 4: its message is zod 3's issues, as JSON. Not a z.ZodError. */
export class InvalidBodyError extends Error {
  readonly issues: Record<string, unknown>[];
  constructor(issues: Record<string, unknown>[]) {
    super(JSON.stringify(issues, null, 2));
    this.name = "ZodError";
    this.issues = issues;
  }
}

/** `schema.parse(data)`; a refusal throws an InvalidBodyError worded as zod 3 did. */
export function parseBody<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const parsed = schema.safeParse(data, { reportInput: true });
  if (parsed.success) return parsed.data;
  throw new InvalidBodyError(zod3Issues(parsed.error.issues));
}

/** zod 3's name for the type of a value (its getParsedType). */
function parsedType(v: unknown): string {
  switch (typeof v) {
    case "undefined": return "undefined";
    case "string": return "string";
    case "number": return Number.isNaN(v) ? "nan" : "number";
    case "boolean": return "boolean";
    case "function": return "function";
    case "bigint": return "bigint";
    case "symbol": return "symbol";
    default:
      if (Array.isArray(v)) return "array";
      if (v === null) return "null";
      if (v instanceof Promise) return "promise";
      if (v instanceof Map) return "map";
      if (v instanceof Set) return "set";
      if (v instanceof Date) return "date";
      return "object";
  }
}

const typeMessage = (expected: string, received: string) => (received === "undefined" ? "Required" : `Expected ${expected}, received ${received}`);

function sizeMessage(code: "too_small" | "too_big", type: string, limit: unknown, inclusive: boolean, exact: boolean): string {
  if (type === "array") {
    if (exact) return `Array must contain exactly ${limit} element(s)`;
    return code === "too_small" ? `Array must contain ${inclusive ? "at least" : "more than"} ${limit} element(s)` : `Array must contain ${inclusive ? "at most" : "less than"} ${limit} element(s)`;
  }
  if (type === "string") {
    if (exact) return `String must contain exactly ${limit} character(s)`;
    return code === "too_small" ? `String must contain ${inclusive ? "at least" : "over"} ${limit} character(s)` : `String must contain ${inclusive ? "at most" : "under"} ${limit} character(s)`;
  }
  if (type === "number") {
    if (exact) return `Number must be exactly ${limit}`;
    return code === "too_small" ? `Number must be ${inclusive ? "greater than or equal to " : "greater than "}${limit}` : `Number must be ${inclusive ? "less than or equal to" : "less than"} ${limit}`;
  }
  return "Invalid input";
}

/** zod 4 issues (parsed with `reportInput: true`) in zod 3's form, key order included. */
export function zod3Issues(issues: readonly z.core.$ZodIssue[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  // zod 3 stopped at a value of the wrong type; zod 4 can still run that
  // field's length checks on it (an array where a string was expected).
  const wrongType = new Set<string>();
  for (const issue of issues) {
    const at = JSON.stringify(issue.path);
    if (wrongType.has(at)) continue;
    const path = issue.path;
    const input = (issue as { input?: unknown }).input;
    switch (issue.code) {
      case "invalid_type": {
        if (issue.expected === "int") {
          out.push({ code: "invalid_type", expected: "integer", received: "float", message: "Expected integer, received float", path });
          break;
        }
        wrongType.add(at);
        if (typeof input === "number" && !Number.isNaN(input) && !Number.isFinite(input)) {
          // ±Infinity: zod 4 refuses it as a number; the nearest zod 3 words are .finite()'s.
          out.push({ code: "not_finite", message: "Number must be finite", path });
          break;
        }
        const received = parsedType(input);
        out.push({ code: "invalid_type", expected: issue.expected, received, path, message: typeMessage(issue.expected, received) });
        break;
      }
      case "too_small":
      case "too_big": {
        const limitKey = issue.code === "too_small" ? "minimum" : "maximum";
        const limit = issue.code === "too_small" ? issue.minimum : issue.maximum;
        const inclusive = issue.inclusive ?? false;
        const exact = issue.exact ?? false;
        // "int": zod 4's safe-integer range on .int(); zod 3 only had number limits.
        const type = issue.origin === "int" ? "number" : issue.origin;
        out.push({ code: issue.code, [limitKey]: limit, type, inclusive, exact, message: sizeMessage(issue.code, type, limit, inclusive, exact), path });
        break;
      }
      case "invalid_format": {
        const v3 = { email: "Invalid email", regex: "Invalid", url: "Invalid url" } as Record<string, string>;
        if (issue.format in v3) out.push({ validation: issue.format, code: "invalid_string", message: v3[issue.format], path });
        else out.push({ code: issue.code, path, message: issue.message });
        break;
      }
      case "invalid_value": {
        // z.enum: zod 3 told a value of another type apart from a string it doesn't list.
        const options = issue.values;
        const joined = options.map((o) => (typeof o === "string" ? `'${o}'` : String(o))).join(" | ");
        if (typeof input === "string") {
          out.push({ received: input, code: "invalid_enum_value", options, path, message: `Invalid enum value. Expected ${joined}, received '${input}'` });
        } else {
          const received = parsedType(input);
          out.push({ expected: joined, received, code: "invalid_type", path, message: typeMessage(joined, received) });
        }
        break;
      }
      default:
        out.push({ code: issue.code, path, message: issue.message });
    }
  }
  return out;
}
