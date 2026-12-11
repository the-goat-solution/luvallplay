// May a club be created (and players imported into it) here, now?
//
// Three gates, each pure (env and rows in, a verdict out), so the tests run
// them directly:
//
// 1. creationGate: the rule from the audit and the build plan (§9.2, lane T):
//    no second club's rows in the shared production database until Phase 3
//    step 11 is live and quiet, that is TENANT_SCOPE=enforce with the app's
//    own login (APP_DATABASE_URL). It is the rule the seeds follow
//    (scripts/db/seed-five-foxes.mjs stepElevenLive). Off production
//    (previews, local) a club may be created. Drafts, uploads and the
//    import's preview are never gated: they write nothing of a club.
//
// 2. outsideClubGate (test plan §3.18): the platform console refuses to
//    create a club other than the built-in one until a platform admin has
//    ticked each of the build plan's §11.3 readiness gates with a link to its
//    evidence (READINESS_GATES below; the ticks are platform_readiness_gates,
//    migration 0070). Every club the console creates is such a club: the
//    built-in club already exists, so its address is never free. Enforced on
//    production; off production only with REQUIRE_READINESS_GATES=on (so
//    previews and local keep the wizard working end to end).
//
// 3. selfServeGate: the public "Start your club" application (onboarding plan
//    O-4) is open only when SELF_SERVE_CLUBS=on (off by default, everywhere),
//    creation is allowed (1), and every readiness gate is ticked with
//    evidence, wherever it runs.
type Env = Record<string, string | undefined>;

export type CreationGate = { allowed: true } | { allowed: false; reason: "before_step_11" };

export function creationGate(env: Env = process.env): CreationGate {
  if (env.VERCEL_ENV !== "production") return { allowed: true };
  const enforced = env.TENANT_SCOPE?.trim() === "enforce" && Boolean(env.APP_DATABASE_URL?.trim());
  return enforced ? { allowed: true } : { allowed: false, reason: "before_step_11" };
}

// ── The build plan's §11.3 readiness gates ──────────────────────────────────

export const READINESS_GATE_IDS = ["legal_pack", "accounts_domains_trademark", "ip_licence_audit", "cost_model_metering", "vietnam_counsel"] as const;
export type ReadinessGateId = (typeof READINESS_GATE_IDS)[number];

export type ReadinessGate = {
  id: ReadinessGateId;
  /** §11.3's name for it. The screens use the onboarding namespace's gate_<id> and gate_<id>_d. */
  title: string;
  /** One line: what must be true. */
  what: string;
  /** What counts as its evidence. */
  evidence: string;
  /** "all": before any outside club. "vietnam": also before a club in Vietnam (§11.3's extra gate). */
  scope: "all" | "vietnam";
};

/** Build plan §11.3, in its order. The four hard gates, then the extra one for Vietnam. */
export const READINESS_GATES: readonly ReadinessGate[] = [
  {
    id: "legal_pack",
    title: "1. Legal pack, reviewed by a lawyer",
    what: "The NZ company formed; club, player, privacy, data-processing, acceptable-use, safeguarding and partner terms; complaints and spam-law compliance; insurance quotes; the conflict declared in the first club's minutes.",
    evidence: "Signed documents and minutes, listed on the release checklist",
    scope: "all",
  },
  {
    id: "accounts_domains_trademark",
    title: "2. Accounts, domains and trademark",
    what: "Every production account in company ownership with two or more owners, hardware-key two-factor, a shared vault and a break-glass runbook; the domains registered; a trademark search and filings in NZ, Australia and Vietnam.",
    evidence: "Account ownership table, domain registrations, trademark search report and filing receipts",
    scope: "all",
  },
  {
    id: "ip_licence_audit",
    title: "3. IP and licence audit",
    what: "Font licences settled, a CI licence report for every dependency, artwork and photo permissions, and Vision's consent wording, retention and opt-out.",
    evidence: "Audit report, CI licence check, consent text in the app",
    scope: "all",
  },
  {
    id: "cost_model_metering",
    title: "4. Cost model, metering and limits",
    what: "A cost-per-club and per-active-player model, usage metered per club from day one, fair-use limits set from the model, and a usage dashboard with alerts.",
    evidence: "Model spreadsheet, metering tests, limits table",
    scope: "all",
  },
  {
    id: "vietnam_counsel",
    title: "Vietnam: counsel, legal pack and trademark",
    what: "Vietnamese counsel has reviewed the §11.4 points, the legal pack exists in Vietnamese, and the Vietnamese trademark is filed.",
    evidence: "Counsel's written review, the Vietnamese documents and the filing receipt",
    scope: "vietnam",
  },
];

export function isReadinessGateId(v: string): v is ReadinessGateId {
  return (READINESS_GATE_IDS as readonly string[]).includes(v);
}

/** A gate as ticked (platform_readiness_gates). */
export type TickedGate = { gate: string; evidenceUrl: string; tickedBy: number | null; tickedAt: string };

/** An evidence link a tick may carry: an https address, at most 500 characters. */
export function isEvidenceUrl(v: string): boolean {
  if (v.length > 500 || !v.startsWith("https://")) return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && Boolean(u.hostname) && !u.username && !u.password;
  } catch {
    return false;
  }
}

/**
 * The gates still open for a club in `country` (all four hard gates, and the
 * Vietnam gate for a club in Vietnam; with no country, the four). A tick only
 * counts with a good evidence link.
 */
export function openReadinessGates(ticked: readonly TickedGate[], country?: string): ReadinessGateId[] {
  const done = new Set(ticked.filter((t) => isEvidenceUrl(t.evidenceUrl)).map((t) => t.gate));
  return READINESS_GATES.filter((g) => (g.scope === "all" || country === "VN") && !done.has(g.id)).map((g) => g.id);
}

/** Whether the console's create path checks the readiness gates here: on production always, elsewhere with REQUIRE_READINESS_GATES=on. */
export function readinessRequired(env: Env = process.env): boolean {
  return env.VERCEL_ENV === "production" || env.REQUIRE_READINESS_GATES?.trim() === "on";
}

/**
 * An owner's decision to open before the readiness gates are ticked
 * (READINESS_GATES_WAIVED=on). It ticks nothing and records no evidence: the
 * gates stay open on the console, and this setting is the only thing that lets
 * outside clubs be applied for and approved. Remove it to close them again.
 */
export function gatesWaived(env: Env): boolean {
  return env.READINESS_GATES_WAIVED?.trim() === "on";
}

export type OutsideClubGate = CreationGate | { allowed: false; reason: "gates_open"; open: ReadinessGateId[] };

/** Test plan §3.18: may the console (or an approval) create this outside club? creationGate first, then the readiness gates. */
export function outsideClubGate(env: Env, ticked: readonly TickedGate[], country: string): OutsideClubGate {
  const base = creationGate(env);
  if (!base.allowed || !readinessRequired(env) || gatesWaived(env)) return base;
  const open = openReadinessGates(ticked, country);
  return open.length ? { allowed: false, reason: "gates_open", open } : { allowed: true };
}

export type SelfServeGate = { allowed: true } | { allowed: false; reason: "flag_off" | "before_step_11" } | { allowed: false; reason: "gates_open"; open: ReadinessGateId[] };

/**
 * Is the public "Start your club" application open? SELF_SERVE_CLUBS=on (off
 * by default), creationGate, and the four hard readiness gates ticked with
 * evidence, on every deployment. (A club in Vietnam also needs the Vietnam
 * gate when it is approved: outsideClubGate with its country.)
 */
export function selfServeGate(env: Env, ticked: readonly TickedGate[]): SelfServeGate {
  if (env.SELF_SERVE_CLUBS?.trim() !== "on") return { allowed: false, reason: "flag_off" };
  const base = creationGate(env);
  if (!base.allowed || gatesWaived(env)) return base;
  const open = openReadinessGates(ticked);
  return open.length ? { allowed: false, reason: "gates_open", open } : { allowed: true };
}
