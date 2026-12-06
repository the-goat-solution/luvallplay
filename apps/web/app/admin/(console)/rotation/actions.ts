"use server";
// What the rotating-partner pages' forms do (build sheet item 2.3, module
// `round-robin`). Club owners and admins only: requireAdminActor checks the
// role for this page on the server (a coach can't open it), and the middleware
// has already stopped the path while the module is off for the club.
//
// Every action ends in a redirect back to the page with a toast (`?toast=` or
// `?toastError=`). Starting a round and finishing the night tell the players
// (lib/rotation/notify.ts, docs/NOTIFICATIONS.md), once, after the change
// committed, and only from the call that made it. Planning, planning again,
// scoring and cancelling a draft tell nobody: a draft is the admin's, and a
// score is read on the leaderboard. A Mexicano round is made from the standings
// (and a King of the Court round from the wins and losses) at the moment it is
// started, so the notice always follows the stored round.
import { after } from "next/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { rt, type RotationKey } from "@luvallplay/i18n/rotation";
import { audit, requireAdminActor } from "@/lib/admin-access";
import { adminLang } from "@/lib/admin-lang";
import { enabledModules } from "@/lib/club-modules";
import { sql } from "@/lib/database";
import { tenantSlugSetting } from "@/lib/tenant-settings";
import { tellAboutRotation, type RotationEvent } from "@/lib/rotation/notify";
import { cancelDraft, finishEvent, saveDraft, scoreMatch, startRound } from "@/lib/rotation/store";

const LIST = "/admin/rotation";

/** A whole number from a form field; undefined for an empty or non-numeric one (the rules then refuse it). */
const num = (v: FormDataEntryValue | null): number | undefined => {
  const s = String(v ?? "").trim();
  return /^-?\d{1,9}$/.test(s) ? Number(s) : undefined;
};

/** The deployment's club. The pages are only reachable for it (the middleware), so this never guesses. */
async function clubId(): Promise<number | null> {
  const row = (await sql.query(`SELECT id FROM tenants WHERE slug = $1`, [tenantSlugSetting()])).rows[0];
  return row ? Number(row.id) : null;
}

/** Tells people after the answer is sent, and only for a change that this call made. Never throws. */
function tell(event: RotationEvent): void {
  const work = async () => {
    await tellAboutRotation(sql, event, { moduleOn: async () => (await enabledModules(sql)).has("round-robin") });
  };
  try {
    after(work);
  } catch {
    void work();
  }
}

type Result = { kind: "toast" | "toastError"; key: RotationKey; vars?: Record<string, number> };

async function back(path: string, r: Result): Promise<never> {
  const lang = await adminLang();
  revalidatePath(LIST);
  revalidatePath(path);
  redirect(`${path}?${r.kind}=${encodeURIComponent(rt(lang, r.key, r.vars))}`);
}

const refusal = (code: string): Result => ({ kind: "toastError", key: (`err_${code}` in ERR ? `err_${code}` : "err_failed") as RotationKey });
/** The error keys a code can map to (anything else is the general message). */
const ERR: Record<string, true> = {
  err_title_required: true,
  err_title_too_long: true,
  err_players_invalid: true,
  err_players_duplicate: true,
  err_courts_invalid: true,
  err_points_invalid: true,
  err_rounds_invalid: true,
  err_date_invalid: true,
  err_not_members: true,
  err_format_unsupported: true,
  err_not_found: true,
  err_not_draft: true,
  err_not_startable: true,
  err_round_open: true,
  err_no_more_rounds: true,
  err_not_live: true,
  err_round_not_live: true,
  err_score_invalid: true,
  err_total_mismatch: true,
  err_result_locked: true,
};

const idOf = (formData: FormData): number | null => {
  const id = num(formData.get("id"));
  return id !== undefined && id > 0 ? id : null;
};

/** Plans a night (no `id`) or plans a draft again (`id`). */
export async function planNight(formData: FormData): Promise<void> {
  const { ctx } = await requireAdminActor(LIST);
  const club = await clubId();
  const id = idOf(formData);
  if (club === null) return void (await back(LIST, { kind: "toastError", key: "err_failed" }));
  const rounds = String(formData.get("rounds") ?? "").trim();
  const result = await saveDraft(sql, club, ctx.player.id, {
    ...(id !== null ? { id } : {}),
    format: String(formData.get("format") ?? "americano"),
    title: formData.get("title"),
    playedOn: String(formData.get("playedOn") ?? ""),
    courts: num(formData.get("courts")),
    pointsPerMatch: num(formData.get("pointsPerMatch")),
    rounds: rounds === "" ? undefined : num(formData.get("rounds")),
    players: formData.getAll("players").map((v) => num(v) ?? 0),
  });
  if (!result.ok) return void (await back(id !== null ? `${LIST}/${id}` : LIST, refusal(result.code)));
  await audit(ctx, { action: id !== null ? "rotation.replanned" : "rotation.planned", target: `rotation:${result.value.id}`, meta: { players: formData.getAll("players").length } });
  return void (await back(`${LIST}/${result.value.id}`, { kind: "toast", key: id !== null ? "done_replanned" : "done_planned" }));
}

/** Starts the next round and tells the players. */
export async function startNextRound(formData: FormData): Promise<void> {
  const { ctx } = await requireAdminActor(LIST);
  const club = await clubId();
  const id = idOf(formData);
  if (club === null || id === null) return void (await back(LIST, { kind: "toastError", key: "err_failed" }));
  const path = `${LIST}/${id}`;
  // "Add a round" on a Mexicano night that has played every planned round keeps it going.
  const result = await startRound(sql, club, id, { extend: String(formData.get("extend") ?? "") === "1" });
  if (!result.ok) return void (await back(path, refusal(result.code)));
  await audit(ctx, { action: "rotation.round_started", target: `rotation:${id}`, meta: { round: result.value.round } });
  tell({ type: "roundStarted", clubId: club, clubSlug: tenantSlugSetting(), eventId: id, round: result.value.round, actorId: ctx.player.id });
  return void (await back(path, { kind: "toast", key: "done_started", vars: { n: result.value.round } }));
}

/** Saves one match's score (or corrects it). */
export async function saveScore(formData: FormData): Promise<void> {
  const { ctx } = await requireAdminActor(LIST);
  const club = await clubId();
  const id = idOf(formData);
  const round = num(formData.get("round"));
  const court = num(formData.get("court"));
  if (club === null || id === null || round === undefined || court === undefined) return void (await back(LIST, { kind: "toastError", key: "err_failed" }));
  const path = `${LIST}/${id}`;
  const result = await scoreMatch(sql, club, id, { round, court, scoreA: num(formData.get("scoreA")), scoreB: num(formData.get("scoreB")), scoredBy: ctx.player.id });
  if (!result.ok) return void (await back(path, refusal(result.code)));
  await audit(ctx, { action: "rotation.score_saved", target: `rotation:${id}`, meta: { round, court } });
  return void (await back(path, result.value.roundDone ? { kind: "toast", key: "done_round_done", vars: { n: round } } : { kind: "toast", key: "done_scored" }));
}

/** Ends the night and tells the players where they came out. */
export async function finishNight(formData: FormData): Promise<void> {
  const { ctx } = await requireAdminActor(LIST);
  const club = await clubId();
  const id = idOf(formData);
  if (club === null || id === null) return void (await back(LIST, { kind: "toastError", key: "err_failed" }));
  const path = `${LIST}/${id}`;
  const result = await finishEvent(sql, club, id);
  if (!result.ok) return void (await back(path, refusal(result.code)));
  if (result.value.changed) {
    await audit(ctx, { action: "rotation.finished", target: `rotation:${id}` });
    tell({ type: "finished", clubId: club, clubSlug: tenantSlugSetting(), eventId: id, actorId: ctx.player.id });
  }
  return void (await back(path, { kind: "toast", key: "done_finished" }));
}

/** Cancels a night that has not started. Nobody was told about it, so nobody is told. */
export async function cancelNight(formData: FormData): Promise<void> {
  const { ctx } = await requireAdminActor(LIST);
  const club = await clubId();
  const id = idOf(formData);
  if (club === null || id === null) return void (await back(LIST, { kind: "toastError", key: "err_failed" }));
  const result = await cancelDraft(sql, club, id);
  if (!result.ok) return void (await back(`${LIST}/${id}`, refusal(result.code)));
  if (result.value.changed) await audit(ctx, { action: "rotation.cancelled", target: `rotation:${id}` });
  return void (await back(LIST, { kind: "toast", key: "done_cancelled" }));
}
