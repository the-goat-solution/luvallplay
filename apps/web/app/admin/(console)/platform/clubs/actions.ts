"use server";
// The new-club wizard's server actions (lane O). Platform admins only: the
// proxy refuses anyone else on /admin/platform (adminPathAllowed), and each
// action asks again. Create, import and the owner's email need a sign-in code
// from the last five minutes (lib/admin-step-up.ts). Each writes a named
// audit row with counts and choices only (never names or addresses).
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  cleanMapping,
  countryOf,
  draftProblems,
  headerSignature,
  SLUG_RE,
  readDraft,
  slugify,
  stepProblems,
  type DateOrder,
  type Draft,
  type Mapping,
  type Normalised,
  type PlayDay,
} from "@luvallplay/core/onboarding";
import { isOnboardingKey, ot, type OnboardingKey } from "@luvallplay/i18n/onboarding";
import type { Lang } from "@luvallplay/i18n";
import { requireAdminActor } from "@/lib/admin-access";
import { requireFreshAdminActor } from "@/lib/admin-step-up";
import { recordAdminAction } from "@/lib/admin-audit";
import { adminLang } from "@/lib/admin-lang";
import { rateLimit } from "@/lib/security";
import { UploadError, deleteClubFiles, ownClubFile, uploadClubFile } from "@/lib/onboarding/uploads";
import { creationGate, isEvidenceUrl, isReadinessGateId, outsideClubGate } from "@/lib/onboarding/gate";
import { suggestMapping } from "@/lib/onboarding/ai-mapping";
import { SpreadsheetError, readSpreadsheet } from "@/lib/onboarding/spreadsheet";
import {
  abandonOnboarding,
  declineOnboarding,
  getOnboarding,
  listReadinessGates,
  saveAnswers,
  saveImportCounts,
  saveMapping,
  slugAvailable,
  startOnboarding,
  tickReadinessGate,
  untickReadinessGate,
  type Onboarding,
} from "@/lib/onboarding/store";
import { clubHost, createClubFor, importInto, normaliseFor, platformDb, sendApplicantEmail, sendOwnerLink } from "@/lib/onboarding/service";
import type { Analysis, ImportOutcome } from "@/lib/onboarding/types";

const BASE = "/admin/platform/clubs";
const stepUrl = (id: number, step: number) => `${BASE}/${id}?step=${step}`;
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

function back(url: string, kind: "toast" | "toastError", message: string): never {
  revalidatePath(BASE);
  redirect(`${url}${url.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(message)}`);
}

/** A row the wizard may show: not removed, and not an applicant's own draft (theirs until they submit it). */
const wizardRow = (o: Onboarding | null): o is Onboarding => Boolean(o) && o!.status !== "abandoned" && !(o!.source === "self_serve" && o!.status === "draft");

async function loadOr404(id: number): Promise<Onboarding> {
  const o = await getOnboarding(platformDb, id);
  if (!wizardRow(o)) redirect(BASE);
  return o;
}

/**
 * Test plan §3.18: whether creating this club is refused here (gate.ts
 * outsideClubGate: step 11 on production, then the build plan's §11.3
 * readiness gates ticked with evidence). The message, or null.
 */
async function creationRefusal(lang: Lang, country: string): Promise<string | null> {
  const gate = outsideClubGate(process.env, await listReadinessGates(platformDb), country);
  if (gate.allowed) return null;
  if (gate.reason === "before_step_11") return ot(lang, "gate_off");
  return ot(lang, "gates_refused", { gates: gate.open.map((g) => ot(lang, `gate_${g}`)).join("; ") });
}

const languageOf = (d: Draft): "en" | "vi" => (d.club.languages[0] === "vi" ? "vi" : "en");

export async function startClubAction(): Promise<void> {
  const { ctx } = await requireAdminActor(BASE);
  const id = await startOnboarding(platformDb, ctx.player.id, readDraft({}));
  redirect(stepUrl(id, 1));
}

export async function removeClubAction(fd: FormData): Promise<void> {
  const { ctx } = await requireAdminActor(BASE);
  const lang = await adminLang();
  const id = Number(fd.get("id"));
  const o = await getOnboarding(platformDb, id);
  // An applicant's draft is theirs: the console never removes it (housekeeping expires it).
  const ok = o?.source === "console" ? await abandonOnboarding(platformDb, id) : false;
  // A removed draft's logo and font go with it.
  if (ok && o) await deleteClubFiles([o.draft.look.logoUrl, o.draft.look.font?.src], id);
  await recordAdminAction(ctx, { action: "platform.club_removed", target: `onboarding:${id}`, outcome: ok ? "ok" : "refused" });
  back(BASE, ok ? "toast" : "toastError", ot(lang, ok ? "removed" : "err_generic"));
}

// ── 1 Club ────────────────────────────────────────────────────────────────

export async function saveClubAction(fd: FormData): Promise<void> {
  await requireAdminActor(BASE);
  const lang = await adminLang();
  const id = Number(fd.get("id"));
  const o = await loadOr404(id);
  if (o.status !== "draft") redirect(stepUrl(id, 2));
  const name = str(fd, "name");
  // A new country with the old country's usual zone left as it was: the new country's usual zone (any zone can still be picked).
  const pickedCountry = str(fd, "country");
  const pickedZone = str(fd, "timezone");
  const timezone = pickedCountry !== o.draft.club.country && pickedZone === o.draft.club.timezone ? (countryOf(pickedCountry)?.timezone ?? pickedZone) : pickedZone;
  // A typed address must be a well-formed one; a bad one isn't saved (the last good one stays).
  const typedSlug = str(fd, "slug").toLowerCase();
  const slugOk = !typedSlug || (SLUG_RE.test(typedSlug) && typedSlug.length <= 40);
  const draft = readDraft({
    ...o.draft,
    club: {
      ...o.draft.club,
      name,
      shortName: str(fd, "shortName"),
      slug: slugOk ? typedSlug || slugify(str(fd, "shortName") || name) : o.draft.club.slug,
      sport: str(fd, "sport"),
      country: str(fd, "country"),
      timezone,
      city: str(fd, "city"),
      contactEmail: str(fd, "contactEmail"),
      languages: fd.getAll("languages").map(String),
    },
    owner: { name: str(fd, "ownerName"), email: str(fd, "ownerEmail") },
  });
  const next = str(fd, "go") === "next";
  await saveAnswers(platformDb, id, draft, next ? 2 : 1);
  if (!slugOk) back(stepUrl(id, 1), "toastError", ot(lang, "err_slug"));
  if (draft.club.slug && !(await slugAvailable(platformDb, draft.club.slug, id))) back(stepUrl(id, 1), "toastError", ot(lang, "err_slug_taken"));
  const problem = stepProblems(draft, 1)[0];
  if (next && problem) back(stepUrl(id, 1), "toastError", ot(lang, problem.key as OnboardingKey));
  back(stepUrl(id, next ? 2 : 1), "toast", ot(lang, "saved"));
}

// ── 2 Look & play ─────────────────────────────────────────────────────────

export async function saveLookAction(fd: FormData): Promise<void> {
  await requireAdminActor(BASE);
  const lang = await adminLang();
  const id = Number(fd.get("id"));
  const o = await loadOr404(id);
  if (o.status !== "draft") redirect(stepUrl(id, 3));
  const go = str(fd, "go");
  const scheme = str(fd, "scheme");
  // Only this draft's own files in our store are kept (lib/onboarding/uploads.ts).
  let logoUrl = fd.get("removeLogo") || !ownClubFile(o.draft.look.logoUrl, id) ? null : o.draft.look.logoUrl;
  let font = fd.get("removeFont") || !ownClubFile(o.draft.look.font?.src, id) ? null : o.draft.look.font;
  const removed = [fd.get("removeLogo") ? o.draft.look.logoUrl : null, fd.get("removeFont") ? o.draft.look.font?.src : null];
  let uploadProblem: string | null = null;
  const uploadMessage = (err: unknown, kind: "logo_bad_type" | "font_bad_type") =>
    err instanceof UploadError && err.code === "storage_off" ? ot(lang, "upload_off") : ot(lang, "upload_bad", { why: ot(lang, kind) });

  const logo = fd.get("logo");
  if (logo instanceof File && logo.size > 0) {
    try {
      removed.push(logoUrl);
      logoUrl = await uploadClubFile("logo", logo, id);
    } catch (err) {
      removed.pop();
      uploadProblem = uploadMessage(err, "logo_bad_type");
    }
  }
  const fontFile = fd.get("font");
  if (fontFile instanceof File && fontFile.size > 0) {
    try {
      removed.push(font?.src);
      const src = await uploadClubFile("font", fontFile, id);
      font = { family: str(fd, "fontFamily") || fontFile.name.replace(/\.[a-z0-9]+$/i, "").replace(/[^A-Za-z0-9 -]+/g, " ").trim().slice(0, 60) || "Club", src };
    } catch (err) {
      removed.pop();
      uploadProblem = uploadMessage(err, "font_bad_type");
    }
  } else if (font && str(fd, "fontFamily")) font = { ...font, family: str(fd, "fontFamily") };

  const playDays: PlayDay[] = [];
  for (let i = 0; i < 4; i++) {
    const day = str(fd, `day${i}`);
    if (!day) continue;
    playDays.push({ day: day as PlayDay["day"], start: str(fd, `start${i}`), end: str(fd, `end${i}`), venue: str(fd, `venue${i}`), courts: Number(str(fd, `courts${i}`)) || 2 });
  }
  const draft = readDraft({
    ...o.draft,
    look: { scheme: scheme === "own" ? null : scheme, primary: str(fd, "primary"), accent: str(fd, "accent"), logoUrl, font },
    setup: {
      preset: str(fd, "preset"),
      paymentMode: str(fd, "paymentMode"),
      memberships: fd.get("memberships") === "on",
      playDays,
      bankAccountName: str(fd, "bankAccountName"),
      bankAccountNumber: str(fd, "bankAccountNumber"),
    },
  });
  const nextStep = go === "next" ? 3 : go === "back" ? 1 : 2;
  await saveAnswers(platformDb, id, draft, Math.max(nextStep, 2));
  // A replaced or removed file is deleted once the draft no longer names it.
  await deleteClubFiles(removed.filter((u) => u !== draft.look.logoUrl && u !== draft.look.font?.src), id);
  if (uploadProblem) back(stepUrl(id, 2), "toastError", uploadProblem);
  const problem = stepProblems(draft, 2)[0];
  if (go === "next" && problem) back(stepUrl(id, 2), "toastError", ot(lang, problem.key as OnboardingKey));
  back(stepUrl(id, nextStep), "toast", ot(lang, "saved"));
}

// ── 3 Players ─────────────────────────────────────────────────────────────

const ANALYSES_PER_10_MIN = 30;
const IMPORTS_PER_10_MIN = 10;
const OWNER_LINKS_PER_HOUR = 3;

async function readFile(fd: FormData): Promise<{ sheet: Awaited<ReturnType<typeof readSpreadsheet>> } | { error: OnboardingKey }> {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "file_missing" };
  try {
    return { sheet: await readSpreadsheet(file) };
  } catch (err) {
    if (err instanceof SpreadsheetError) return { error: `file_${err.code}` as OnboardingKey };
    console.error("[onboarding] a spreadsheet could not be read:", (err as Error)?.name);
    return { error: "file_unreadable" };
  }
}

function mappingFrom(fd: FormData, columns: number): Mapping | null {
  const raw = fd.get("mapping");
  if (typeof raw !== "string" || !raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? cleanMapping(parsed.map((f) => (f === "" ? null : f)), columns) : null;
  } catch {
    return null;
  }
}

const dateOrderFrom = (fd: FormData): DateOrder | null => {
  const v = fd.get("dateOrder");
  return v === "dmy" || v === "mdy" || v === "ymd" ? v : null;
};

function analysisOf(sheet: { headers: string[]; rows: string[][] }, mapping: Mapping, dateOrder: DateOrder, source: "ai" | "names", n: Normalised): Analysis {
  const examples = sheet.headers.map((_, c) => sheet.rows.map((r) => r[c] ?? "").filter(Boolean).slice(0, 2));
  const keys = (problems: string[]) => problems.filter(isOnboardingKey);
  return {
    ok: true,
    headers: sheet.headers,
    examples,
    mapping,
    dateOrder,
    source,
    counts: { ready: n.rows.length, problems: n.problems.length, notes: n.warnings.length },
    preview: n.rows.slice(0, 8).map((r) => ({
      line: r.line,
      name: `${r.firstName} ${r.lastName}`.trim(),
      email: r.email,
      phone: r.phoneE164 ?? "",
      membership: r.membership,
    })),
    issues: [
      ...n.problems.map((p) => ({ line: p.line, keys: keys(p.problems), blocking: true })),
      ...n.warnings.map((p) => ({ line: p.line, keys: keys(p.problems), blocking: false })),
    ].slice(0, 50),
  };
}

/** Reads the file, suggests (or takes) the mapping, and previews the rows. Writes only the mapping. */
export async function analyseSpreadsheetAction(id: number, fd: FormData): Promise<Analysis> {
  const { ctx } = await requireAdminActor(BASE);
  if (!(await rateLimit(`club-analyse:${ctx.player.id}`, ANALYSES_PER_10_MIN, 600_000))) return { ok: false, error: "file_rate_limited" };
  const o = await getOnboarding(platformDb, id);
  if (!wizardRow(o)) return { ok: false, error: "err_generic" };
  if (o.source === "self_serve" && o.status !== "created") return { ok: false, error: "err_is_application" };
  const read = await readFile(fd);
  if ("error" in read) return { ok: false, error: read.error };
  const { sheet } = read;
  const signature = headerSignature(sheet.headers);
  let mapping = mappingFrom(fd, sheet.headers.length);
  let dateOrder = dateOrderFrom(fd);
  let source: "ai" | "names" = o.mapping?.signature === signature ? o.mapping.source : "names";
  if (!mapping) {
    if (o.mapping?.signature === signature && o.mapping.mapping.length === sheet.headers.length) {
      mapping = o.mapping.mapping;
      dateOrder ??= o.mapping.dateOrder;
    } else {
      const answer = await suggestMapping(sheet);
      console.info(`[onboarding] mapping for onboarding ${id}: ${answer.source}${answer.fallback ? ` (${answer.fallback})` : ""}, ${sheet.headers.length} columns, ${sheet.rows.length} rows`);
      mapping = answer.mapping;
      dateOrder ??= answer.dateOrder;
      source = answer.source;
    }
  }
  dateOrder ??= "dmy";
  await saveMapping(platformDb, id, { signature, mapping, dateOrder, source });
  // Without an email column nothing can be imported: the screen asks for one.
  const n = mapping.includes("email") ? normaliseFor(o.draft, sheet, mapping, dateOrder) : { rows: [], problems: [], warnings: [] };
  return analysisOf(sheet, mapping, dateOrder, source, n);
}

/** Creates the club when it isn't yet, then imports the rows the preview showed. Nobody is emailed. */
export async function importSpreadsheetAction(id: number, fd: FormData): Promise<ImportOutcome> {
  const { ctx, actor } = await requireFreshAdminActor(stepUrl(id, 3), "platform.club_import", `onboarding:${id}`);
  if (!(await rateLimit(`club-import:${ctx.player.id}`, IMPORTS_PER_10_MIN, 600_000))) return { ok: false, error: "file_rate_limited" };
  if (!creationGate().allowed) return { ok: false, error: "gate_off" };
  let o = await getOnboarding(platformDb, id);
  if (!wizardRow(o)) return { ok: false, error: "err_generic" };
  // An application is created by Approve (with its email), never by an import.
  if (o.status !== "draft" && o.status !== "created") return { ok: false, error: "err_is_application" };
  const read = await readFile(fd);
  if ("error" in read) return { ok: false, error: read.error };
  const mapping = mappingFrom(fd, read.sheet.headers.length);
  if (!mapping?.includes("email")) return { ok: false, error: "no_email_column" };
  if (o.status === "draft") {
    const problem = draftProblems(o.draft)[0];
    if (problem) return { ok: false, error: problem.key as OnboardingKey };
    const gates = outsideClubGate(process.env, await listReadinessGates(platformDb), o.draft.club.country);
    if (!gates.allowed && gates.reason === "gates_open") {
      await recordAdminAction(ctx, { action: "platform.club_created", target: `club:${o.draft.club.slug}`, outcome: "refused", reason: "readiness gates open" });
      return { ok: false, error: "gates_refused_short" };
    }
    let made: Awaited<ReturnType<typeof createClubFor>>;
    try {
      made = await createClubFor(actor, o);
    } catch (err) {
      console.error(`[onboarding] creating ${o.draft.club.slug} before its import stopped part way:`, (err as { code?: string })?.code ?? (err as Error)?.name);
      await recordAdminAction(ctx, { action: "platform.club_created", target: `club:${o.draft.club.slug}`, outcome: "failed" });
      return { ok: false, error: "create_failed" };
    }
    if (!made.ok) {
      await recordAdminAction(ctx, { action: "platform.club_created", target: `club:${o.draft.club.slug}`, outcome: "refused", reason: made.reason });
      return { ok: false, error: made.reason === "slug_taken" ? "err_slug_taken" : "err_generic" };
    }
    await recordAdminAction(ctx, { action: "platform.club_created", target: `club:${made.slug}`, outcome: "ok", meta: { sessions: made.sessions, owner: made.owner } });
    o = (await getOnboarding(platformDb, id))!;
  }
  const n = normaliseFor(o.draft, read.sheet, mapping, dateOrderFrom(fd) ?? "dmy");
  try {
    const r = await importInto(o.draft.club.slug, o.clubId!, o.draft.club.timezone, n);
    const counts = { at: new Date().toISOString(), rows: r.rows, newAccounts: r.newAccounts, joined: r.joined, memberships: r.memberships, skipped: n.problems.length + r.skipped.length };
    await saveImportCounts(platformDb, id, counts);
    await recordAdminAction(ctx, { action: "platform.club_import", target: `club:${o.draft.club.slug}`, outcome: "ok", meta: { rows: counts.rows, newAccounts: counts.newAccounts, joined: counts.joined, memberships: counts.memberships, skipped: counts.skipped } });
    console.info(`[onboarding] imported into ${o.draft.club.slug}: ${counts.rows} rows, ${counts.newAccounts} new accounts, ${counts.joined} joined, ${counts.memberships} memberships, ${counts.skipped} skipped`);
    revalidatePath(`${BASE}/${id}`);
    return { ok: true, club: o.draft.club.name, accounts: counts.newAccounts, joined: counts.joined, memberships: counts.memberships, skipped: counts.skipped };
  } catch (err) {
    console.error(`[onboarding] the import into ${o.draft.club.slug} failed and was rolled back:`, (err as { code?: string })?.code ?? (err as Error)?.name);
    await recordAdminAction(ctx, { action: "platform.club_import", target: `club:${o.draft.club.slug}`, outcome: "failed" });
    return { ok: false, error: "err_generic" };
  }
}

// ── 4 Launch ──────────────────────────────────────────────────────────────

export async function createClubAction(fd: FormData): Promise<void> {
  const id = Number(fd.get("id"));
  const { ctx, actor } = await requireFreshAdminActor(stepUrl(id, 4), "platform.club_created", `onboarding:${id}`);
  const lang = await adminLang();
  if (!creationGate().allowed) back(stepUrl(id, 4), "toastError", ot(lang, "gate_off"));
  const o = await loadOr404(id);
  if (o.source === "self_serve" && o.status !== "created") back(stepUrl(id, 4), "toastError", ot(lang, "err_is_application"));
  const problem = draftProblems(o.draft)[0];
  if (problem) back(stepUrl(id, 4), "toastError", ot(lang, problem.key as OnboardingKey));
  if (o.status === "draft") {
    const refused = await creationRefusal(lang, o.draft.club.country);
    if (refused) {
      await recordAdminAction(ctx, { action: "platform.club_created", target: `club:${o.draft.club.slug}`, outcome: "refused", reason: "readiness gates open" });
      back(stepUrl(id, 4), "toastError", refused);
    }
  }
  let made: Awaited<ReturnType<typeof createClubFor>>;
  try {
    made = await createClubFor(actor, o);
  } catch (err) {
    console.error(`[onboarding] creating ${o.draft.club.slug} stopped part way:`, (err as { code?: string })?.code ?? (err as Error)?.name);
    await recordAdminAction(ctx, { action: "platform.club_created", target: `club:${o.draft.club.slug}`, outcome: "failed" });
    back(stepUrl(id, 4), "toastError", ot(lang, "err_generic"));
  }
  if (!made.ok) {
    await recordAdminAction(ctx, { action: "platform.club_created", target: `club:${o.draft.club.slug}`, outcome: "refused", reason: made.reason });
    back(stepUrl(id, 4), "toastError", ot(lang, made.reason === "slug_taken" ? "err_slug_taken" : "err_generic"));
  }
  await recordAdminAction(ctx, { action: "platform.club_created", target: `club:${made.slug}`, outcome: "ok", meta: { sessions: made.sessions, owner: made.owner, again: !made.createdNow } });
  const owner = ot(lang, made.owner === "invited" ? "owner_invited" : made.owner === "granted" ? "owner_granted" : "owner_already", { email: o.draft.owner.email });
  back(stepUrl(id, 4), "toast", `${ot(lang, "created_now", { club: o.draft.club.name })} ${owner}`);
}

export async function emailOwnerAction(fd: FormData): Promise<void> {
  const id = Number(fd.get("id"));
  const { ctx } = await requireFreshAdminActor(stepUrl(id, 4), "platform.club_owner_link", `onboarding:${id}`);
  const lang = await adminLang();
  const o = await loadOr404(id);
  if (o.status !== "created") back(stepUrl(id, 4), "toastError", ot(lang, "err_generic"));
  if (!(await rateLimit(`club-owner-link:${id}`, OWNER_LINKS_PER_HOUR, 3_600_000))) back(stepUrl(id, 4), "toastError", ot(lang, "owner_rate_limited"));
  const d: Draft = o.draft;
  const ownerLang = languageOf(d);
  try {
    await sendOwnerLink({
      to: d.owner.email,
      host: clubHost(d.club.slug),
      lang: ownerLang,
      subject: ot(ownerLang, "owner_email_subject", { club: d.club.name }),
      body: ot(ownerLang, "owner_email_body", { name: d.owner.name || d.owner.email, club: d.club.name }),
      button: ot(ownerLang, "owner_email_button", { club: d.club.shortName || d.club.name }),
    });
  } catch (err) {
    // The error's name or code only: a provider's message can quote the address.
    console.error(`[onboarding] the sign-in link for the owner of onboarding ${id} was not sent:`, (err as { code?: string })?.code ?? (err as Error)?.name ?? "error");
    await recordAdminAction(ctx, { action: "platform.club_owner_link", target: `club:${d.club.slug}`, outcome: "failed" });
    back(stepUrl(id, 4), "toastError", ot(lang, "err_generic"));
  }
  await recordAdminAction(ctx, { action: "platform.club_owner_link", target: `club:${d.club.slug}`, outcome: "ok" });
  back(stepUrl(id, 4), "toast", ot(lang, "owner_sent", { email: d.owner.email }));
}

// ── Applications from the public page (onboarding plan O-4) ──────────────

/**
 * Approves a waiting application: creates the club (the same Create as the
 * wizard, behind the same gates), then emails the applicant, who is its
 * owner, their sign-in link.
 */
export async function approveApplicationAction(fd: FormData): Promise<void> {
  const id = Number(fd.get("id"));
  const { ctx, actor } = await requireFreshAdminActor(BASE, "platform.club_application_approved", `onboarding:${id}`);
  const lang = await adminLang();
  const o = await getOnboarding(platformDb, id);
  if (!o || o.source !== "self_serve" || o.status !== "submitted") back(BASE, "toastError", ot(lang, "err_not_waiting"));
  const d = o.draft;
  const refused = await creationRefusal(lang, d.club.country);
  if (refused) {
    await recordAdminAction(ctx, { action: "platform.club_application_approved", target: `onboarding:${id}`, outcome: "refused", reason: "creation gates closed" });
    back(BASE, "toastError", refused);
  }
  const problem = draftProblems(d)[0];
  if (problem) back(BASE, "toastError", ot(lang, problem.key as OnboardingKey));
  let made: Awaited<ReturnType<typeof createClubFor>>;
  try {
    made = await createClubFor(actor, o);
  } catch (err) {
    console.error(`[onboarding] approving application ${id} stopped part way:`, (err as { code?: string })?.code ?? (err as Error)?.name);
    await recordAdminAction(ctx, { action: "platform.club_application_approved", target: `club:${d.club.slug}`, outcome: "failed" });
    back(BASE, "toastError", ot(lang, "create_failed"));
  }
  if (!made.ok) {
    await recordAdminAction(ctx, { action: "platform.club_application_approved", target: `club:${d.club.slug}`, outcome: "refused", reason: made.reason });
    back(BASE, "toastError", ot(lang, made.reason === "slug_taken" ? "err_slug_taken" : "err_generic"));
  }
  await recordAdminAction(ctx, { action: "platform.club_application_approved", target: `club:${made.slug}`, outcome: "ok", meta: { sessions: made.sessions, owner: made.owner } });
  const applicantLang = languageOf(d);
  try {
    await sendOwnerLink({
      to: d.owner.email,
      host: clubHost(made.slug),
      lang: applicantLang,
      subject: ot(applicantLang, "app_approved_subject", { club: d.club.name }),
      body: ot(applicantLang, "app_approved_body", { name: d.owner.name || d.owner.email, club: d.club.name }),
      button: ot(applicantLang, "owner_email_button", { club: d.club.shortName || d.club.name }),
    });
  } catch (err) {
    console.error(`[onboarding] the approval email for application ${id} was not sent:`, (err as { code?: string })?.code ?? (err as Error)?.name ?? "error");
    await recordAdminAction(ctx, { action: "platform.club_owner_link", target: `club:${made.slug}`, outcome: "failed" });
    back(BASE, "toastError", ot(lang, "approved_email_failed", { club: d.club.name, email: d.owner.email }));
  }
  await recordAdminAction(ctx, { action: "platform.club_owner_link", target: `club:${made.slug}`, outcome: "ok" });
  back(BASE, "toast", ot(lang, "approved_now", { club: d.club.name, email: d.owner.email }));
}

/** Declines a waiting application with a reason, which is emailed to the applicant. Its logo and font are deleted. */
export async function declineApplicationAction(fd: FormData): Promise<void> {
  const { ctx } = await requireAdminActor(BASE);
  const lang = await adminLang();
  const id = Number(fd.get("id"));
  const reason = str(fd, "reason");
  if (!reason || reason.length > 1000) back(BASE, "toastError", ot(lang, "err_reason"));
  const o = await getOnboarding(platformDb, id);
  if (!o || o.source !== "self_serve" || o.status !== "submitted") back(BASE, "toastError", ot(lang, "err_not_waiting"));
  const ok = await declineOnboarding(platformDb, id, reason);
  // The reason stays on the row (review_note), never in the audit log: it can name people.
  await recordAdminAction(ctx, { action: "platform.club_application_declined", target: `onboarding:${id}`, outcome: ok ? "ok" : "refused" });
  if (!ok) back(BASE, "toastError", ot(lang, "err_not_waiting"));
  await deleteClubFiles([o.draft.look.logoUrl, o.draft.look.font?.src], id);
  const d = o.draft;
  const applicantLang = languageOf(d);
  try {
    await sendApplicantEmail({
      to: d.owner.email,
      lang: applicantLang,
      subject: ot(applicantLang, "app_declined_subject", { club: d.club.name }),
      body: ot(applicantLang, "app_declined_body", { name: d.owner.name || d.owner.email, club: d.club.name, reason }),
    });
  } catch (err) {
    console.error(`[onboarding] the decline email for application ${id} was not sent:`, (err as { code?: string })?.code ?? (err as Error)?.name ?? "error");
    back(BASE, "toastError", ot(lang, "declined_email_failed", { email: d.owner.email }));
  }
  back(BASE, "toast", ot(lang, "declined_now", { email: d.owner.email }));
}

// ── The build plan's §11.3 readiness gates (test plan §3.18) ─────────────

/** Ticks a readiness gate with the link to its evidence. A fresh sign-in code: a tick lets clubs be created. */
export async function tickGateAction(fd: FormData): Promise<void> {
  const gate = str(fd, "gate");
  const { ctx } = await requireFreshAdminActor(BASE, "platform.readiness_gate_ticked", `gate:${gate.slice(0, 60)}`);
  const lang = await adminLang();
  const evidence = str(fd, "evidence");
  if (!isReadinessGateId(gate)) back(BASE, "toastError", ot(lang, "err_generic"));
  if (!isEvidenceUrl(evidence)) back(BASE, "toastError", ot(lang, "err_evidence"));
  await tickReadinessGate(platformDb, gate, evidence, ctx.player.id);
  await recordAdminAction(ctx, { action: "platform.readiness_gate_ticked", target: `gate:${gate}`, outcome: "ok" });
  back(BASE, "toast", ot(lang, "gate_saved"));
}

export async function untickGateAction(fd: FormData): Promise<void> {
  const { ctx } = await requireAdminActor(BASE);
  const lang = await adminLang();
  const gate = str(fd, "gate");
  const ok = isReadinessGateId(gate) && (await untickReadinessGate(platformDb, gate));
  await recordAdminAction(ctx, { action: "platform.readiness_gate_unticked", target: `gate:${gate.slice(0, 60)}`, outcome: ok ? "ok" : "refused" });
  back(BASE, ok ? "toast" : "toastError", ot(lang, ok ? "gate_removed" : "err_generic"));
}
