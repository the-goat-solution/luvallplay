import { Badge, ConfirmButton, DataTable, PageHeader, Section, TextField, kit } from "@/components/admin/kit";
import adminStyles from "@/components/admin/admin.module.css";
import type { BadgeTone } from "@/components/admin/kit";
import { LADDER_RULES, nextSeasonEnd } from "@luvallplay/core/ladder";
import { getClubToday } from "@/lib/dates";
import { clubClock } from "@/lib/club";
import { lt, type LadderKey } from "@luvallplay/i18n/ladder";
import { db, currentAdmin } from "@/lib/admin-access";
import { adminLang } from "@/lib/admin-lang";
import { loadLadder, loadSeasons, seasonEndSetting, type ChallengeView, type PairView } from "@/lib/ladder/store";
import { tenantSlugSetting } from "@/lib/tenant-settings";
import { cancelOne, endTheSeason, removePair, saveSeasonDate } from "./actions";

// Admin → Play → Pairs ladder (build sheet item 2.8, module polls): the club's
// ladder, the pairs waiting for a partner's answer, the challenges going and the
// last ones decided. Players register pairs, challenge and answer in the app and
// the ladder moves when a challenge game's result is validated; this page is to
// look and, when something is wrong, to take a pair off the ladder or cancel a
// challenge (the people affected are told). Club owners and admins only.

export const dynamic = "force-dynamic";

const TONE: Record<ChallengeView["status"], BadgeTone> = { pending: "default", accepted: "good", declined: "warn", lapsed: "warn", played: "owner", expired: "warn", cancelled: "warn" };

export default async function LadderPage() {
  const lang = await adminLang();
  const ctx = await currentAdmin();
  const row = (await db.query(`SELECT id FROM tenants WHERE slug = $1`, [tenantSlugSetting()])).rows[0];
  const clubId = Number(row?.id);
  const ok = Number.isSafeInteger(clubId) && !!ctx;
  const t = (key: LadderKey, vars?: Parameters<typeof lt>[2]) => lt(lang, key, vars);
  const viewer = ok ? { playerId: ctx.player.id, admin: true } : null;
  const view = viewer ? await loadLadder(db, clubId, viewer) : null;
  const seasons = viewer ? await loadSeasons(db, clubId, viewer, 5) : [];
  const endSetting = ok ? await seasonEndSetting(db, clubId) : LADDER_RULES.seasonEnd;
  const suggested = nextSeasonEnd(getClubToday(new Date(), await clubClock()).dateKey, endSetting);
  const confirmWord = t("a_season_word");
  const pairName = (p: PairView) => p.name ?? t("a_unnamed", { a: p.players[0]?.name ?? t("placeholder_name"), b: p.players[1]?.name ?? t("placeholder_name") });
  const day0 = (iso: string | null) => (iso ? iso.slice(0, 10) : "");
  const statusText = (c: ChallengeView) =>
    c.status === "lapsed" && c.forfeit ? t("a_status_forfeit") : c.status === "declined" && c.swapped ? t("a_status_declined_place") : t(`a_status_${c.status}` as LadderKey);
  const outcome = (c: ChallengeView) => [c.winner ? pairName(c.winner === "challenger" ? c.challenger : c.defender) : null, c.swapped ? t("a_swapped") : null, c.bonus > 0 ? t("a_bonus", { n: c.bonus }) : null].filter(Boolean).join(" · ");
  const challengeLine = (c: ChallengeView) => t("a_challenge_line", { challenger: pairName(c.challenger), defender: pairName(c.defender), cp: c.challenger.position ?? "-", dp: c.defender.position ?? "-" });
  const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

  return (
    <div className={adminStyles.page}>
      <PageHeader title={t("a_title")} subtitle={t("a_lead")} />
      <p className={kit.muted}>{t("a_rules_pause", { max: LADDER_RULES.pauseMaxDays, times: LADDER_RULES.pausesPerYear, grace: LADDER_RULES.pauseGraceDays })}</p>
      <p className={kit.muted}>{t("a_rules", { reach: LADDER_RULES.maxReach, respond: LADDER_RULES.respondDays, play: LADDER_RULES.playDays, bonus: LADDER_RULES.winBonus, cooldown: LADDER_RULES.forfeitCooldownDays, free: LADDER_RULES.freeDeclines, window: LADDER_RULES.declineWindowDays, rematch: LADDER_RULES.rematchCooldownDays })}</p>

      <Section title={t("a_ladder")}>
        <DataTable
          caption={t("a_ladder")}
          rows={view?.pairs ?? []}
          rowKey={(p) => p.id}
          empty={t("a_empty")}
          columns={[
            { key: "position", label: t("a_col_position"), render: (p) => p.position },
            {
              key: "pair",
              label: t("a_col_pair"),
              render: (p) => (
                <>
                  {pairName(p)}
                  {p.pausedUntil && <> <Badge tone="warn">{t("a_paused", { date: day0(p.pausedUntil) })}</Badge></>}
                </>
              ),
            },
            { key: "record", label: t("a_col_record"), render: (p) => `${p.wins} / ${p.losses}` },
            { key: "points", label: t("a_col_points"), render: (p) => p.points },
            {
              key: "remove",
              label: "",
              render: (p) => (
                <form action={removePair}>
                  <input type="hidden" name="id" value={p.id} />
                  <ConfirmButton tone="danger" confirm={t("a_remove_confirm")}>{t("a_remove")}</ConfirmButton>
                </form>
              ),
            },
          ]}
        />
      </Section>

      {view && view.pending.length > 0 && (
        <Section title={t("a_pending")}>
          <DataTable
            caption={t("a_pending")}
            rows={view.pending}
            rowKey={(p) => p.id}
            empty={t("a_empty")}
            columns={[
              { key: "pair", label: t("a_col_pair"), render: (p) => pairName(p) },
              {
                key: "remove",
                label: "",
                render: (p) => (
                  <form action={removePair}>
                    <input type="hidden" name="id" value={p.id} />
                    <ConfirmButton tone="danger" confirm={t("a_remove_confirm")}>{t("a_remove")}</ConfirmButton>
                  </form>
                ),
              },
            ]}
          />
        </Section>
      )}

      <Section title={t("a_open")}>
        <DataTable
          caption={t("a_open")}
          rows={view?.open ?? []}
          rowKey={(c) => c.id}
          empty={t("a_open_none")}
          columns={[
            { key: "line", label: t("a_col_challenge"), render: (c) => challengeLine(c) },
            { key: "status", label: t("a_col_status"), render: (c) => <Badge tone={TONE[c.status]}>{statusText(c)}</Badge> },
            { key: "due", label: t("a_col_due"), render: (c) => day(c.status === "accepted" ? c.playBy : c.respondBy) },
            { key: "game", label: "", render: (c) => (c.openMatchId !== null ? t("a_game", { id: c.openMatchId }) : "") },
            {
              key: "cancel",
              label: "",
              render: (c) => (
                <form action={cancelOne}>
                  <input type="hidden" name="id" value={c.id} />
                  <ConfirmButton tone="danger" confirm={t("a_cancel_confirm")}>{t("a_cancel")}</ConfirmButton>
                </form>
              ),
            },
          ]}
        />
      </Section>

      <Section title={t("a_season")}>
        <p className={kit.muted}>{t("a_season_lead")}</p>
        <p className={kit.muted}>{t("a_season_suggest", { date: suggested })}</p>
        <form action={saveSeasonDate}>
          <TextField label={t("a_season_month")} name="month" type="number" inputMode="numeric" min={1} max={12} defaultValue={endSetting.month} required />
          <TextField label={t("a_season_day")} name="day" type="number" inputMode="numeric" min={1} max={31} defaultValue={endSetting.day} required />
          <button type="submit" className={kit.btnSecondary}>{t("a_season_save")}</button>
        </form>
        {(view?.pairs.length ?? 0) > 0 && (
          <form action={endTheSeason}>
            <input type="hidden" name="after" value={seasons[0]?.id ?? ""} />
            <p className={kit.muted}>{t("a_season_end_help", { n: view?.pairs.length ?? 0 })}</p>
            <TextField label={t("a_season_type", { word: confirmWord })} name="confirm" type="text" autoComplete="off" autoCapitalize="characters" spellCheck={false} required />
            <ConfirmButton tone="danger" confirm={t("a_season_confirm", { n: view?.pairs.length ?? 0 })}>{t("a_season_end")}</ConfirmButton>
          </form>
        )}
        <h3>{t("a_season_past")}</h3>
        {seasons.length === 0 ? (
          <p className={kit.muted}>{t("a_season_none")}</p>
        ) : (
          seasons.map((s) => (
            <DataTable
              key={s.id}
              caption={t("a_season_ended", { date: day0(s.endedAt) })}
              rows={s.lines}
              rowKey={(l) => l.pairId}
              empty={t("a_empty")}
              columns={[
                { key: "position", label: t("a_col_position"), render: (l) => l.position },
                { key: "pair", label: t("a_col_pair"), render: (l) => l.name ?? t("a_unnamed", { a: l.players[0]?.name ?? t("placeholder_name"), b: l.players[1]?.name ?? t("placeholder_name") }) },
                { key: "points", label: t("a_col_points"), render: (l) => l.points },
              ]}
            />
          ))
        )}
      </Section>

      <Section title={t("a_recent")}>
        <DataTable
          caption={t("a_recent")}
          rows={view?.recent ?? []}
          rowKey={(c) => c.id}
          empty={t("a_recent_none")}
          columns={[
            { key: "line", label: t("a_col_challenge"), render: (c) => challengeLine(c) },
            { key: "status", label: t("a_col_status"), render: (c) => <Badge tone={TONE[c.status]}>{statusText(c)}</Badge> },
            { key: "outcome", label: "", render: (c) => outcome(c) },
            { key: "date", label: t("a_col_due"), render: (c) => day(c.settledAt) },
          ]}
        />
      </Section>
    </div>
  );
}
