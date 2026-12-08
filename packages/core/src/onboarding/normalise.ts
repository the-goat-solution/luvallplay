// One spreadsheet row → the person and membership it describes, or the
// reasons it can't be imported. Pure: the same answer for the preview and
// the import, so what the admin saw is what is written.
import { WEEKDAYS, type Weekday } from "./countries.ts";
import type { DateOrder, ImportField, Mapping } from "./fields.ts";

export type ImportRow = {
  /** 1-based, counting the header as row 1 (as the spreadsheet shows it). */
  line: number;
  email: string;
  firstName: string;
  lastName: string;
  /** As written, trimmed (players.phone). */
  phone: string | null;
  /** E.164 (players.phone_e164), or null. */
  phoneE164: string | null;
  membership: { plan: "monthly" | "quarterly"; day: Weekday; start: string; end: string } | null;
};

/** A row that can't be imported, with the message keys (the onboarding namespace's row_*). */
export type RowProblem = { line: number; problems: string[] };

export type Normalised = { rows: ImportRow[]; problems: RowProblem[]; warnings: RowProblem[] };

const EMAIL_RE = /^[^\s@<>"(),;:]+@[^\s@<>"(),;:]+\.[^\s@<>"(),;:]{2,}$/;

/** "  Jane.DOE@Example.com " → "jane.doe@example.com", or null when it isn't an address. */
export function normaliseEmail(raw: string): string | null {
  const v = raw.trim().replace(/^mailto:/i, "").toLowerCase();
  return EMAIL_RE.test(v) && v.length <= 254 ? v : null;
}

/** "jANE", "o'CONNOR" → "Jane", "O'Connor"; already mixed case is kept ("McKenzie", "van der Berg"). */
export function normaliseName(raw: string): string {
  const v = raw.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!v) return "";
  const shouting = v === v.toUpperCase() || v === v.toLowerCase();
  if (!shouting) return v;
  return v.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());
}

/** "Jane Mary Doe" → first "Jane Mary", last "Doe"; "Doe, Jane" → first "Jane", last "Doe". */
export function splitFullName(raw: string): { first: string; last: string } {
  const v = raw.trim().replace(/\s+/g, " ");
  if (v.includes(",")) {
    const [last, ...rest] = v.split(",");
    return { first: normaliseName(rest.join(" ")), last: normaliseName(last) };
  }
  const parts = v.split(" ");
  if (parts.length === 1) return { first: normaliseName(parts[0]), last: "" };
  return { first: normaliseName(parts.slice(0, -1).join(" ")), last: normaliseName(parts[parts.length - 1]) };
}

/**
 * A phone number as written the local way or the international way →
 * E.164, using the club's calling code for local numbers ("021 123 4567" in
 * NZ → "+64211234567"). Null when it can't be a phone number.
 */
export function normalisePhone(raw: string, callingCode: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let digits = trimmed.replace(/[^\d]/g, "");
  if (!digits) return null;
  if (trimmed.startsWith("+")) {
    // international already
  } else if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = callingCode + digits.slice(1);
  else if (!digits.startsWith(callingCode) || digits.length <= 9) digits = callingCode + digits;
  if (digits.length < 8 || digits.length > 15) return null;
  return `+${digits}`;
}

const valid = (y: number, m: number, d: number) => {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
};
const key = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * A date as a spreadsheet holds it → "YYYY-MM-DD", or null. Takes ISO dates,
 * "3/2/2026" in the given order, "3 Feb 2026", "Feb 3, 2026", two-digit
 * years (2000s), and Excel's serial day numbers (from the 1900 system).
 */
export function normaliseDate(raw: string, order: DateOrder): string | null {
  const v = raw.trim();
  if (!v) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(v);
  if (m) return valid(+m[1], +m[2], +m[3]) ? key(+m[1], +m[2], +m[3]) : null;
  m = /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})$/.exec(v);
  if (m) {
    let [a, b, c] = [+m[1], +m[2], +m[3]];
    let y: number, mo: number, d: number;
    if (m[1].length === 4 || order === "ymd") [y, mo, d] = [a, b, c];
    else if (order === "mdy") [mo, d, y] = [a, b, c];
    else [d, mo, y] = [a, b, c];
    if (y < 100) y += 2000;
    [a, b, c] = [y, mo, d];
    return valid(a, b, c) ? key(a, b, c) : null;
  }
  m = /^(\d{1,2})\s+([A-Za-z]{3,})\.?,?\s+(\d{2,4})$/.exec(v) ?? null;
  if (m) {
    const mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
    const y = +m[3] < 100 ? +m[3] + 2000 : +m[3];
    return mo && valid(y, mo, +m[1]) ? key(y, mo, +m[1]) : null;
  }
  m = /^([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{2,4})$/.exec(v);
  if (m) {
    const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
    const y = +m[3] < 100 ? +m[3] + 2000 : +m[3];
    return mo && valid(y, mo, +m[2]) ? key(y, mo, +m[2]) : null;
  }
  if (/^\d{5}(\.\d+)?$/.test(v)) {
    // Excel serial day: day 1 is 1900-01-01, and Excel counts a 29 Feb 1900 that never was.
    const serial = Math.floor(Number(v));
    if (serial < 20000 || serial > 80000) return null;
    return new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000).toISOString().slice(0, 10);
  }
  return null;
}

/** "Monthly", "1 month", "Quarterly", "3 months", "term" → our plan; null when it says neither. */
export function normalisePlan(raw: string): "monthly" | "quarterly" | null {
  const v = raw.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (!v) return null;
  if (/quarter|3\s*-?\s*months?|\bterm\b|\bq\b|quy|3 thang/.test(v)) return "quarterly";
  if (/month|\b1\s*-?\s*m|\bm\b|thang/.test(v)) return "monthly";
  return null;
}

/** "Tue", "Tuesdays", "thứ ba" → "tuesday"; null when it isn't a weekday. */
export function normaliseDay(raw: string): Weekday | null {
  const v = raw.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (!v) return null;
  const vi: Record<string, Weekday> = { "thu hai": "monday", "thu ba": "tuesday", "thu tu": "wednesday", "thu nam": "thursday", "thu sau": "friday", "thu bay": "saturday", "chu nhat": "sunday" };
  for (const [k, day] of Object.entries(vi)) if (v.startsWith(k)) return day;
  return WEEKDAYS.find((d) => v.startsWith(d.slice(0, 3))) ?? null;
}

const addDays = (k: string, n: number) => new Date(Date.parse(`${k}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export type NormaliseOptions = {
  hints: { dateOrder: DateOrder };
  callingCode: string;
  /** The club's membership days: a membership with no day of its own takes the first. */
  membershipDays: readonly Weekday[];
  cycleDays: { monthly: number; quarterly: number };
  /** Whether the club has memberships at all; without, membership columns are ignored (and say so). */
  memberships: boolean;
  /** The row number of the first data row as the spreadsheet shows it (default 2: right under the header). */
  firstLine?: number;
};

/** Every data row (headers excluded) through the mapping. Rows with no value at all are left out silently. */
export function normaliseRows(data: readonly (readonly string[])[], mapping: Mapping, o: NormaliseOptions): Normalised {
  const col = (f: ImportField) => mapping.indexOf(f);
  const cell = (r: readonly string[], f: ImportField) => {
    const c = col(f);
    return c >= 0 ? String(r[c] ?? "").trim() : "";
  };
  const rows: ImportRow[] = [];
  const problems: RowProblem[] = [];
  const warnings: RowProblem[] = [];
  const seen = new Map<string, number>();
  data.forEach((r, i) => {
    const line = i + (o.firstLine ?? 2);
    if (!r.some((c) => String(c ?? "").trim())) return;
    const bad: string[] = [];
    const warn: string[] = [];
    const rawEmail = cell(r, "email");
    const email = normaliseEmail(rawEmail);
    if (!rawEmail) bad.push("row_no_email");
    else if (!email) bad.push("row_bad_email");
    else if (seen.has(email)) bad.push("row_duplicate");
    let first = normaliseName(cell(r, "first_name"));
    let last = normaliseName(cell(r, "last_name"));
    if (!first && !last && cell(r, "full_name")) ({ first, last } = splitFullName(cell(r, "full_name")));
    if (!first && !last) warn.push("row_no_name");
    const rawPhone = cell(r, "phone");
    const phoneE164 = rawPhone ? normalisePhone(rawPhone, o.callingCode) : null;
    if (rawPhone && !phoneE164) warn.push("row_bad_phone");

    let membership: ImportRow["membership"] = null;
    const rawPlan = cell(r, "membership_plan");
    const rawStart = cell(r, "membership_start");
    const rawEnd = cell(r, "membership_end");
    if (rawPlan || rawStart || rawEnd) {
      if (!o.memberships) warn.push("row_memberships_off");
      else {
        const plan = rawPlan ? normalisePlan(rawPlan) : "monthly";
        const start = rawStart ? normaliseDate(rawStart, o.hints.dateOrder) : null;
        const endGiven = rawEnd ? normaliseDate(rawEnd, o.hints.dateOrder) : null;
        const rawDay = cell(r, "membership_day");
        const day = rawDay ? normaliseDay(rawDay) : (o.membershipDays[0] ?? null);
        if (!plan) bad.push("row_bad_plan");
        if ((rawStart && !start) || (rawEnd && !endGiven)) bad.push("row_bad_date");
        if (rawDay && !day) bad.push("row_bad_day");
        else if (day && !o.membershipDays.includes(day)) bad.push("row_day_not_played");
        if (plan && day && !bad.length) {
          const cycle = o.cycleDays[plan];
          // One date given: the other follows from the plan's cycle.
          const s = start ?? (endGiven ? addDays(endGiven, -(cycle - 1)) : null);
          const e = endGiven ?? (s ? addDays(s, cycle - 1) : null);
          if (!s || !e) bad.push("row_bad_date");
          else if (e < s) bad.push("row_end_before_start");
          else membership = { plan, day, start: s, end: e };
        }
      }
    }
    if (bad.length) {
      problems.push({ line, problems: bad });
      return;
    }
    if (warn.length) warnings.push({ line, problems: warn });
    seen.set(email!, line);
    rows.push({ line, email: email!, firstName: first, lastName: last, phone: rawPhone ? rawPhone.slice(0, 40) : null, phoneE164, membership });
  });
  return { rows, problems, warnings };
}
