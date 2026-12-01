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
  draftProblems,
  headerSignature,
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
import { requireAdminActor } from "@/lib/admin-access";
import { requireFreshAdminActor } from "@/lib/admin-step-up";
import { recordAdminAction } from "@/lib/admin-audit";
import { adminLang } from "@/lib/admin-lang";
import { rateLimit } from "@/lib/security";
import { uploadPublicImage } from "@/lib/public-blob";
import { publicStorage } from "@/lib/storage";
import { creationGate } from "@/lib/onboarding/gate";
import { suggestMapping } from "@/lib/onboarding/ai-mapping";
import { SpreadsheetError, readSpreadsheet } from "@/lib/onboarding/spreadsheet";
import { abandonOnboarding, getOnboarding, saveAnswers, saveImportCounts, saveMapping, slugAvailable, startOnboarding, type Onboarding } from "@/lib/onboarding/store";
import { clubHost, createClubFor, importInto, normaliseFor, platformDb, sendOwnerLink } from "@/lib/onboarding/service";
import type { Analysis, ImportOutcome } from "@/lib/onboarding/types";

const BASE = "/admin/platform/clubs";
const stepUrl = (id: number, step: number) => `${BASE}/${id}?step=${step}`;
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

function back(url: string, kind: "toast" | "toastError", message: string): never {
  revalidatePath(BASE);
  redirect(`${url}${url.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(message)}`);
}

async function loadOr404(id: number): Promise<Onboarding> {
  const o = await getOnboarding(platformDb, id);
  if (!o || o.status === "abandoned") redirect(BASE);
  return o;
}

export async function startClubAction(): Promise<void> {
  const { ctx } = await requireAdminActor(BASE);
  const id = await startOnboarding(platformDb, ctx.player.id, readDraft({}));
  redirect(stepUrl(id, 1));
}

export async function removeClubAction(fd: FormData): Promise<void> {
  const { ctx } = await requireAdminActor(BASE);
  const lang = await adminLang();
  const id = Number(fd.get("id"));
  const ok = await abandonOnboarding(platformDb, id);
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
  const draft = readDraft({
    ...o.draft,
    club: {
      ...o.draft.club,
      name,
      shortName: str(fd, "shortName"),
      slug: str(fd, "slug").toLowerCase() || slugify(str(fd, "shortName") || name),
      sport: str(fd, "sport"),
      country: str(fd, "country"),
      timezone: str(fd, "timezone"),
      city: str(fd, "city"),
      contactEmail: str(fd, "contactEmail"),
      languages: fd.getAll("languages").map(String),
    },
    owner: { name: str(fd, "ownerName"), email: str(fd, "ownerEmail") },
  });
  const next = str(fd, "go") === "next";
  await saveAnswers(platformDb, id, draft, next ? 2 : 1);
  if (draft.club.slug && !(await slugAvailable(platformDb, draft.club.slug, id))) back(stepUrl(id, 1), "toastError", ot(lang, "err_slug_taken"));
  const problem = stepProblems(draft, 1)[0];
  if (next && problem) back(stepUrl(id, 1), "toastError", ot(lang, problem.key as OnboardingKey));
  back(stepUrl(id, next ? 2 : 1), "toast", ot(lang, "saved"));
}

// ── 2 Look & play ─────────────────────────────────────────────────────────

const FONT_TYPES: Record<string, string> = { woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf" };
const FONT_MAX_BYTES = 2 * 1024 * 1024;

async function uploadFont(file: File, id: number): Promise<string> {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (!FONT_TYPES[ext] || file.size > FONT_MAX_BYTES) throw new Error("font-type");
  const storage = publicStorage();
  if (!storage.configured()) throw new Error("storage-off");
  const stored = await storage.put(`clubs/new-${id}/font.${ext}`, Buffer.from(await file.arrayBuffer()), { contentType: FONT_TYPES[ext] });
  return stored.url;
}

export async function saveLookAction(fd: FormData): Promise<void> {
  await requireAdminActor(BASE);
  const lang = await adminLang();
  const id = Number(fd.get("id"));
  const o = await loadOr404(id);
  if (o.status !== "draft") redirect(stepUrl(id, 3));
  const go = str(fd, "go");
  const scheme = str(fd, "scheme");
  let logoUrl = fd.get("removeLogo") ? null : o.draft.look.logoUrl;
  let font = fd.get("removeFont") ? null : o.draft.look.font;
  let uploadProblem: string | null = null;

  const logo = fd.get("logo");
  if (logo instanceof File && logo.size > 0) {
    if (!publicStorage().configured()) uploadProblem = ot(lang, "upload_off");
    else {
      try {
        logoUrl = await uploadPublicImage(logo, `clubs/new-${id}`);
      } catch {
        uploadProblem = ot(lang, "upload_bad", { why: ot(lang, "logo_bad_type") });
      }
    }
  }
  const fontFile = fd.get("font");
  if (fontFile instanceof File && fontFile.size > 0) {
    try {
      const src = await uploadFont(fontFile, id);
      font = { family: str(fd, "fontFamily") || fontFile.name.replace(/\.[a-z0-9]+$/i, "").replace(/[^A-Za-z0-9 -]+/g, " ").trim().slice(0, 60) || "Club", src };
    } catch (err) {
      uploadProblem = (err as Error).message === "storage-off" ? ot(lang, "upload_off") : ot(lang, "upload_bad", { why: ot(lang, "font_bad_type") });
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
    setup: { preset: str(fd, "preset"), paymentMode: str(fd, "paymentMode"), memberships: fd.get("memberships") === "on", playDays },
  });
  const nextStep = go === "next" ? 3 : go === "back" ? 1 : 2;
  await saveAnswers(platformDb, id, draft, Math.max(nextStep, 2));
  if (uploadProblem) back(stepUrl(id, 2), "toastError", uploadProblem);
  const problem = stepProblems(draft, 2)[0];
  if (go === "next" && problem) back(stepUrl(id, 2), "toastError", ot(lang, problem.key as OnboardingKey));
  back(stepUrl(id, nextStep), "toast", ot(lang, "saved"));
}

// ── 3 Players ─────────────────────────────────────────────────────────────

const ANALYSES_PER_10_MIN = 30;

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
  if (!(await rateLimit(`club-import:${ctx.player.id}`, ANALYSES_PER_10_MIN, 600_000))) return { ok: false, error: "file_rate_limited" };
  const o = await getOnboarding(platformDb, id);
  if (!o || o.status === "abandoned") return { ok: false, error: "err_generic" };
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
  if (!(await rateLimit(`club-import:${ctx.player.id}`, ANALYSES_PER_10_MIN, 600_000))) return { ok: false, error: "file_rate_limited" };
  if (!creationGate().allowed) return { ok: false, error: "gate_off" };
  let o = await getOnboarding(platformDb, id);
  if (!o || o.status === "abandoned") return { ok: false, error: "err_generic" };
  const read = await readFile(fd);
  if ("error" in read) return { ok: false, error: read.error };
  const mapping = mappingFrom(fd, read.sheet.headers.length);
  if (!mapping?.includes("email")) return { ok: false, error: "no_email_column" };
  if (o.status === "draft") {
    const problem = draftProblems(o.draft)[0];
    if (problem) return { ok: false, error: problem.key as OnboardingKey };
    const made = await createClubFor(actor, o);
    if (!made.ok) return { ok: false, error: made.reason === "slug_taken" ? "err_slug_taken" : "err_generic" };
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
  const problem = draftProblems(o.draft)[0];
  if (problem) back(stepUrl(id, 4), "toastError", ot(lang, problem.key as OnboardingKey));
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
  const d: Draft = o.draft;
  const ownerLang = d.club.languages[0] === "vi" ? "vi" : "en";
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
    console.error("[onboarding] the owner's sign-in link was not sent:", (err as Error)?.message?.slice(0, 120));
    await recordAdminAction(ctx, { action: "platform.club_owner_link", target: `club:${d.club.slug}`, outcome: "failed" });
    back(stepUrl(id, 4), "toastError", ot(lang, "err_generic"));
  }
  await recordAdminAction(ctx, { action: "platform.club_owner_link", target: `club:${d.club.slug}`, outcome: "ok" });
  back(stepUrl(id, 4), "toast", ot(lang, "owner_sent", { email: d.owner.email }));
}
