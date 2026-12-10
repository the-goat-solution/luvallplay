// A club's own contact address, for its own Marketplace listings (the
// buyer of a club's listing is given it: contact.ts; a club can list only
// with one: listings.ts and Admin -> Club listings).
//
// The address the club's emails use, by the same rule as parseClubConfig
// (@luvallplay/core/club-config): tenants.terms.contact_email when it is a
// valid address; otherwise, for the built-in club only (Three Wolves, whose
// settings predate the column and have no Admin field for it), the built-in
// club's brand's address (lib/club-brand.ts BUILT_IN_BRAND, the club's
// public inbox). Any other club without one has none, and can't list. Never
// an admin's own login email.
//
// No database imports: libraries and tests share it.
import { BUILT_IN_BRAND } from "../club-brand.ts";

/** A contact address as parseClubConfig accepts one: no spaces, angle brackets or quotes. */
export const CLUB_EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/** The built-in club and its address (lib/club-config.ts DEFAULT_CLUB_CONFIG). */
export const BUILT_IN_CONTACT = { slug: BUILT_IN_BRAND.slug, email: BUILT_IN_BRAND.contactEmail } as const;

/**
 * SQL for the contact address of the tenants row aliased `t`, or NULL.
 * `regexParam`, `slugParam` and `emailParam` are the caller's parameters
 * holding CLUB_EMAIL.source, BUILT_IN_CONTACT.slug and BUILT_IN_CONTACT.email.
 */
export function clubContactSql(t: string, regexParam: string, slugParam: string, emailParam: string): string {
  for (const p of [regexParam, slugParam, emailParam]) if (!/^\$[1-9][0-9]*$/.test(p)) throw new Error(`clubContactSql: "${p}" is not a parameter like $1.`);
  if (!/^[a-z_][a-z0-9_]*$/.test(t)) throw new Error(`clubContactSql: "${t}" is not a table alias.`);
  const stored = `btrim(${t}.terms->>'contact_email')`;
  return `(CASE WHEN ${stored} ~ ${regexParam} THEN left(${stored}, 120) WHEN ${t}.slug = ${slugParam} AND ${emailParam}::text ~ ${regexParam} THEN ${emailParam}::text END)`;
}

/** The address for a tenants row as read (terms and slug), or null: clubContactSql's rule in code. */
export function clubContactOf(row: { terms?: unknown; slug?: unknown } | null | undefined): string | null {
  if (!row) return null;
  const terms = row.terms && typeof row.terms === "object" ? (row.terms as Record<string, unknown>) : {};
  const stored = typeof terms.contact_email === "string" ? terms.contact_email.trim() : "";
  if (CLUB_EMAIL.test(stored)) return stored.slice(0, 120);
  return row.slug === BUILT_IN_CONTACT.slug && CLUB_EMAIL.test(BUILT_IN_CONTACT.email) ? BUILT_IN_CONTACT.email : null;
}
