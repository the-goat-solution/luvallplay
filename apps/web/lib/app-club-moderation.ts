// The players' app's report and block outside Social (store launch U7, Apple
// guideline 1.2): /api/v1/app/clubs/{club}/reports and /blocks. The club is
// the one in the path, which the wrapper has checked is this deployment's
// (lib/app-api.ts); lib/moderation/club-content.ts names it in every query
// and checks the person is an active member of it.
//
// No Social needed: an Arena note, a pair's name, a player's photo and a
// Gallery photo are every member's to report. A report goes to the club's
// own queue only when the club's Moderation module is on (its Admin →
// Moderation is open); otherwise to Luvallplay's moderators, so none waits
// where nobody can see it. A serious one (child safety among them) is always
// the platform's. The platform's moderators are emailed at once about every
// serious report, and about every report from a club with no queue of its own.
import type { BodyOf } from "@luvallplay/api/contract";
import { dueBy, isReportReason, severityOf, type ReportReason } from "@luvallplay/core/social";
import { fail } from "./app-api";
import type { ClubConfig } from "./club-config";
import { enabledModules } from "./club-modules";
import { sql } from "./database";
import type { Player } from "./player-db";
import { sendModerationAlert } from "./moderation/alerts.ts";
import { blockInClub, listClubBlocks, unblockInClub } from "./moderation/club-content.ts";
import { fileReport } from "./moderation/reports.ts";
import { moderationSeal } from "./moderation/seal.ts";

const STATUS: Record<string, number> = { invalid_reason: 400, details_too_long: 400, not_found: 404 };

// A club's id never changes: remembered by slug once read.
const ids = new Map<string, number>();

/**
 * The club's tenants.id. The settings the wrapper hands over carry it, except
 * the built-in club's defaults (tenantId null), which are read by slug.
 */
export async function clubIdOf(club: ClubConfig): Promise<number | null> {
  if (club.tenantId !== null) return club.tenantId;
  const known = ids.get(club.slug);
  if (known !== undefined) return known;
  const row = (await sql.query(`SELECT id FROM tenants WHERE slug = $1`, [club.slug])).rows[0];
  if (!row) return null;
  ids.set(club.slug, Number(row.id));
  return Number(row.id);
}

export async function clubReport(player: Player, club: ClubConfig, body: BodyOf<"safety.report">) {
  const clubId = await clubIdOf(club);
  if (clubId === null) return fail(404, "not_found");
  const clubQueue = (await enabledModules(sql)).has("moderation");
  const r = await fileReport(sql, moderationSeal(), {
    reporterId: player.id,
    targetType: body.targetType,
    targetId: body.targetId,
    reason: body.reason as ReportReason,
    details: body.details ?? null,
    clubId,
    clubQueue,
  });
  // A new serious report is emailed, as moderation.report does. So is every new report made in a club whose own
  // queue is closed (its Moderation module off): it goes to the platform's queue, and without the email nobody
  // would know it is there. Its reason and number only, never words; a failed email doesn't fail the report.
  if (r.ok && isReportReason(body.reason) && (severityOf(body.reason) === "serious" || !clubQueue)) {
    const severity = severityOf(body.reason);
    const told = [{ id: r.value.id, reason: body.reason, dueAt: dueBy(new Date(), severity).toISOString() }];
    await sendModerationAlert(severity === "serious" ? { serious: told, nearing: [], escalated: [] } : { serious: [], nearing: [], escalated: [], filed: told }).catch((e) =>
      console.error(`[moderation] the report email failed: ${(e as Error)?.name ?? "Error"}`),
    );
  }
  if (r.ok || r.code === "duplicate") return { ok: true as const };
  return fail(STATUS[r.code] ?? 400, r.code);
}

export async function clubBlocks(player: Player, club: ClubConfig) {
  const clubId = await clubIdOf(club);
  return { blocked: clubId === null ? [] : await listClubBlocks(sql, { clubId, playerId: player.id }) };
}

export async function clubBlock(player: Player, club: ClubConfig, id: number) {
  const clubId = await clubIdOf(club);
  const r = clubId === null ? null : await blockInClub(sql, { clubId, blockerId: player.id, blockedId: id });
  return r?.ok ? { ok: true as const } : fail(404, "not_found");
}

export async function clubUnblock(player: Player, club: ClubConfig, id: number) {
  const clubId = await clubIdOf(club);
  if (clubId !== null) await unblockInClub(sql, { clubId, blockerId: player.id, blockedId: id });
  return { ok: true as const };
}
