// The website's payment routes (create-payment-intent, create-subscription,
// create-donation-intent, create-donation-subscription, admin
// cancel-membership) answer a bad body with 400 and the validation issues,
// written the way zod 3 wrote them: `{ error: "[\n  {\n    \"code\": ..." }`
// (recorded in tests/golden/stripe-requests.json). zod 4 names, words and
// orders its issues differently, so `parseBody` puts them back in zod 3's
// form, for the kinds of issue those routes' schemas can raise: a wrong
// type or a missing field, an integer, min/max on strings, numbers and
// arrays, email and regex formats without a custom message, and enums.
// Anything else keeps zod 4's code and message.
import type { z } from "zod";

/** What `schema.parse` threw before zod 4: its message is zod 3's issues, as JSON. */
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
        out.push({ code: issue.code, [limitKey]: limit, type: issue.origin, inclusive, exact, message: sizeMessage(issue.code, issue.origin, limit, inclusive, exact), path });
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
