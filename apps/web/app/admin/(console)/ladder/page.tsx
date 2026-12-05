import { Badge, ConfirmButton, DataTable, PageHeader, Section, kit } from "@/components/admin/kit";
import adminStyles from "@/components/admin/admin.module.css";
import type { BadgeTone } from "@/components/admin/kit";
import { LADDER_RULES } from "@luvallplay/core/ladder";
import { lt, type LadderKey } from "@luvallplay/i18n/ladder";
import { db, currentAdmin } from "@/lib/admin-access";
import { adminLang } from "@/lib/admin-lang";
import { loadLadder, type ChallengeView, type PairView } from "@/lib/ladder/store";
import { tenantSlugSetting } from "@/lib/tenant-settings";
import { cancelOne, removePair } from "./actions";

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
  const view = ok ? await loadLadder(db, clubId, { playerId: ctx.player.id, admin: true }) : null;
  const pairName = (p: PairView) => p.name ?? t("a_unnamed", { a: p.players[0]?.name ?? t("placeholder_name"), b: p.players[1]?.name ?? t("placeholder_name") });
  const statusText = (c: ChallengeView) =>
    c.status === "lapsed" && c.forfeit ? t("a_status_forfeit") : c.status === "declined" && c.swapped ? t("a_status_declined_place") : t(`a_status_${c.status}` as LadderKey);
  const outcome = (c: ChallengeView) => [c.winner ? pairName(c.winner === "challenger" ? c.challenger : c.defender) : null, c.swapped ? t("a_swapped") : null, c.bonus > 0 ? t("a_bonus", { n: c.bonus }) : null].filter(Boolean).join(" · ");
  const challengeLine = (c: ChallengeView) => t("a_challenge_line", { challenger: pairName(c.challenger), defender: pairName(c.defender), cp: c.challenger.position ?? "-", dp: c.defender.position ?? "-" });
  const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

  return (
    <div className={adminStyles.page}>
      <PageHeader title={t("a_title")} subtitle={t("a_lead")} />
      <p className={kit.muted}>{t("a_rules", { reach: LADDER_RULES.maxReach, respond: LADDER_RULES.respondDays, play: LADDER_RULES.playDays, bonus: LADDER_RULES.winBonus, cooldown: LADDER_RULES.forfeitCooldownDays, free: LADDER_RULES.freeDeclines, window: LADDER_RULES.declineWindowDays, rematch: LADDER_RULES.rematchCooldownDays })}</p>

      <Section title={t("a_ladder")}>
        <DataTable
          caption={t("a_ladder")}
          rows={view?.pairs ?? []}
          rowKey={(p) => p.id}
          empty={t("a_empty")}
          columns={[
            { key: "position", label: t("a_col_position"), render: (p) => p.position },
            { key: "pair", label: t("a_col_pair"), render: (p) => pairName(p) },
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
