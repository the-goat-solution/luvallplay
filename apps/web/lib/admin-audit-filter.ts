// The audit log page's filter and paging (W7 7.3), read from the URL. Pure:
// anything unreadable is dropped rather than trusted, so a bad link shows the
// whole log instead of an error.

export const AUDIT_PAGE_SIZE = 50;
export const AUDIT_OUTCOMES = ["ok", "refused", "failed"] as const;
export type AuditOutcomeFilter = (typeof AUDIT_OUTCOMES)[number];

export type AuditFilter = {
  /** Part of the person's name or email, or "script" / "system". */
  actor?: string;
  /** An exact action code ("admin.granted", "POST /admin/shop"). */
  action?: string;
  outcome?: AuditOutcomeFilter;
  /** Club-local dates, YYYY-MM-DD, both ends included. */
  from?: string;
  to?: string;
};

export type AuditQuery = { filter: AuditFilter; page: number };

type Raw = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] ?? "" : v ?? "").trim();

function realDate(s: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : undefined;
}

export function parseAuditQuery(raw: Raw): AuditQuery {
  const filter: AuditFilter = {};
  const actor = one(raw.actor).slice(0, 80);
  if (actor) filter.actor = actor;
  const action = one(raw.action).slice(0, 200);
  if (action) filter.action = action;
  const outcome = one(raw.outcome);
  if ((AUDIT_OUTCOMES as readonly string[]).includes(outcome)) filter.outcome = outcome as AuditOutcomeFilter;
  const from = realDate(one(raw.from));
  const to = realDate(one(raw.to));
  if (from) filter.from = from;
  if (to) filter.to = to;
  // A range typed backwards still finds what the person meant.
  if (filter.from && filter.to && filter.from > filter.to) [filter.from, filter.to] = [filter.to, filter.from];
  const n = Number.parseInt(one(raw.page), 10);
  return { filter, page: Number.isInteger(n) && n >= 1 && n <= 100_000 ? n : 1 };
}

/** The query string for a filter and page; empty parts are left out. */
export function auditQueryString(filter: AuditFilter, page = 1): string {
  const p = new URLSearchParams();
  for (const k of ["actor", "action", "outcome", "from", "to"] as const) if (filter[k]) p.set(k, filter[k]!);
  if (page > 1) p.set("page", String(page));
  const s = p.toString();
  return s ? `?${s}` : "";
}
