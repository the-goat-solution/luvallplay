"use server";
// What the pairs ladder page's buttons do (build sheet item 2.8, module `polls`).
// Club owners and admins only: requireAdminActor checks the role for this page on
// the server, and the middleware has already stopped the path while the module is
// off for the club. An admin can take a pair off the ladder or cancel a challenge
// (even an accepted one); both tell the people affected, once, after the change
// committed (lib/ladder/notify.ts, docs/NOTIFICATIONS.md). An admin can also END THE
// SEASON (the final table is saved, ladder points go to zero, places are kept, every
// player on the ladder is told) and set the suggested date for it; nothing ends a
// season by itself. Everything else on the ladder is the players' own, in the app.
import { after } from "next/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { lt, type LadderKey } from "@luvallplay/i18n/ladder";
import { audit, requireAdminActor } from "@/lib/admin-access";
import { adminLang } from "@/lib/admin-lang";
import { enabledModules } from "@/lib/club-modules";
import { sql } from "@/lib/database";
import { tellAboutLadder, type LadderNotifyEvent } from "@/lib/ladder/notify";
import { cancelChallenge, endSeason, leavePair, saveSeasonEndSetting, type Db, type LadderEvent, type Pool } from "@/lib/ladder/store";
import { tenantSlugSetting } from "@/lib/tenant-settings";

const LIST = "/admin/ladder";
const pool = sql as unknown as Pool & Db;

const num = (v: FormDataEntryValue | null): number | null => {
  const s = String(v ?? "").trim();
  return /^\d{1,9}$/.test(s) && Number(s) > 0 ? Number(s) : null;
};

/** The deployment's club. The page is only reachable for it (the middleware), so this never guesses. */
async function clubId(): Promise<number | null> {
  const row = (await sql.query(`SELECT id FROM tenants WHERE slug = $1`, [tenantSlugSetting()])).rows[0];
  return row ? Number(row.id) : null;
}

/** Tells people after the answer is sent, for what this call changed. Never throws. */
function tell(club: number, events: readonly LadderEvent[]): void {
  const work = async () => {
    for (const e of events) await tellAboutLadder(sql, { ...e, clubId: club, clubSlug: tenantSlugSetting() } as LadderNotifyEvent, { moduleOn: async () => (await enabledModules(sql)).has("polls") });
  };
  try {
    after(work);
  } catch {
    void work();
  }
}

async function back(kind: "toast" | "toastError", key: LadderKey): Promise<never> {
  const lang = await adminLang();
  revalidatePath(LIST);
  redirect(`${LIST}?${kind}=${encodeURIComponent(lt(lang, key))}`);
}

const refusal = (code: string): LadderKey => (code === "not_found" ? "err_not_found" : code === "not_pending" ? "err_not_pending" : "err_failed");

/** Takes a pair off the ladder (the pairs below move up, its challenges are cancelled) and tells the players. */
export async function removePair(formData: FormData): Promise<void> {
  const { ctx } = await requireAdminActor(LIST);
  const club = await clubId();
  const id = num(formData.get("id"));
  if (club === null || id === null) return void (await back("toastError", "err_failed"));
  const result = await leavePair(pool, club, { playerId: ctx.player.id, admin: true }, id);
  if (!result.ok) return void (await back("toastError", refusal(result.code)));
  if (result.value.changed) {
    await audit(ctx, { action: "ladder.pair_removed", target: `ladder_pair:${id}` });
    tell(club, result.value.events);
  }
  return void (await back("toast", "toast_removed"));
}

/** Cancels a challenge (a pending or an accepted one: its game is cancelled too) and tells the players. */
export async function cancelOne(formData: FormData): Promise<void> {
  const { ctx } = await requireAdminActor(LIST);
  const club = await clubId();
  const id = num(formData.get("id"));
  if (club === null || id === null) return void (await back("toastError", "err_failed"));
  const result = await cancelChallenge(pool, club, { playerId: ctx.player.id, admin: true }, id);
  if (!result.ok) return void (await back("toastError", refusal(result.code)));
  if (result.value.changed) {
    await audit(ctx, { action: "ladder.challenge_cancelled", target: `ladder_challenge:${id}` });
    tell(club, result.value.events);
  }
  return void (await back("toast", "toast_cancelled"));
}

const refusalOfSeason = (code: string): LadderKey => (code === "stale" ? "err_season_stale" : code === "empty" ? "err_season_empty" : "err_failed");

/**
 * Ends the season, only when the admin typed the confirmation word and the page they confirmed on is still current
 * (`after` is the latest season it showed; another season ended since, a double tap or a second admin, refuses and changes
 * nothing). Saves the final table, then tells every player on it once.
 */
export async function endTheSeason(formData: FormData): Promise<void> {
  const { ctx } = await requireAdminActor(LIST);
  const club = await clubId();
  if (club === null) return void (await back("toastError", "err_failed"));
  const lang = await adminLang();
  const typed = String(formData.get("confirm") ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  if (typed !== lt(lang, "a_season_word").toLowerCase()) return void (await back("toastError", "err_season_word"));
  const afterRaw = String(formData.get("after") ?? "").trim();
  const after = afterRaw === "" ? null : num(afterRaw);
  if (afterRaw !== "" && after === null) return void (await back("toastError", "err_failed"));
  const result = await endSeason(pool, club, ctx.player.id, after);
  if (!result.ok) return void (await back("toastError", refusalOfSeason(result.code)));
  await audit(ctx, { action: "ladder.season_ended", target: `ladder_season:${result.value.seasonId}` });
  tell(club, result.value.events);
  return void (await back("toast", "toast_season"));
}

/** Saves the suggested date the club's season ends (month and day). A reminder only: nothing runs on it. */
export async function saveSeasonDate(formData: FormData): Promise<void> {
  const { ctx } = await requireAdminActor(LIST);
  const club = await clubId();
  const month = num(formData.get("month"));
  const day = num(formData.get("day"));
  if (club === null || month === null || day === null) return void (await back("toastError", "err_invalid"));
  if (!(await saveSeasonEndSetting(pool, club, ctx.player.id, month, day))) return void (await back("toastError", "err_invalid"));
  await audit(ctx, { action: "ladder.season_date_saved", target: `ladder_season_end:${month}-${day}` });
  return void (await back("toast", "toast_season_date"));
}
