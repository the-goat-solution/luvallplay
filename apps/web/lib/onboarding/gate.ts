// May a club be created (and players imported into it) here, now?
//
// The rule from the audit and the build plan (§9.2, lane T): no second
// club's rows in the shared production database until Phase 3 step 11 is live
// and quiet, that is TENANT_SCOPE=enforce with the app's own login
// (APP_DATABASE_URL). It is the rule the seeds follow (scripts/db/
// seed-five-foxes.mjs stepElevenLive). Off production (previews, local) a
// club may be created. Drafts, uploads and the import's preview are never
// gated: they write nothing of a club.
type Env = Record<string, string | undefined>;

export type CreationGate = { allowed: true } | { allowed: false; reason: "before_step_11" };

export function creationGate(env: Env = process.env): CreationGate {
  if (env.VERCEL_ENV !== "production") return { allowed: true };
  const enforced = env.TENANT_SCOPE?.trim() === "enforce" && Boolean(env.APP_DATABASE_URL?.trim());
  return enforced ? { allowed: true } : { allowed: false, reason: "before_step_11" };
}
