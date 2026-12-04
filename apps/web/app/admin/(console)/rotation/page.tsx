import { Badge, DataTable, FormPanel, PageHeader, Section } from "@/components/admin/kit";
import adminStyles from "@/components/admin/admin.module.css";
import { AdminLink } from "@/components/admin/AdminLink";
import { rt } from "@luvallplay/i18n/rotation";
import { db, currentAdmin } from "@/lib/admin-access";
import { adminLang } from "@/lib/admin-lang";
import { clubClock } from "@/lib/club";
import { getClubToday } from "@/lib/dates";
import { tenantSlugSetting } from "@/lib/tenant-settings";
import { listForAdmin, listMembers } from "@/lib/rotation/store";
import { PlanForm } from "./PlanForm";
import { STATUS_TONE } from "./tone";

// Admin → Play → Rotating partners (build sheet item 2.3, module round-robin):
// plan a social night where everyone gets a new partner each round, then open
// it to start rounds, enter scores and finish it. Players only follow it in the
// app (the live leaderboard and their next match) and are told when a round
// starts. Club owners and admins only (a coach can't open it, and the actions
// check the role again on the server). Results never change ratings.

export const dynamic = "force-dynamic";

export default async function RotationPage() {
  const lang = await adminLang();
  const ctx = await currentAdmin();
  const row = (await db.query(`SELECT id FROM tenants WHERE slug = $1`, [tenantSlugSetting()])).rows[0];
  const clubId = Number(row?.id);
  const ok = Number.isSafeInteger(clubId) && !!ctx;
  const [nights, members] = ok ? await Promise.all([listForAdmin(db, clubId, ctx.player.id), listMembers(db, clubId)]) : [[], []];
  const t = (key: Parameters<typeof rt>[1], vars?: Parameters<typeof rt>[2]) => rt(lang, key, vars);
  return (
    <div className={adminStyles.page}>
      <PageHeader title={t("a_title")} subtitle={t("a_subtitle")} />
      <FormPanel summary={t("a_new_summary")} title={t("a_new_title")}>
        <PlanForm lang={lang} members={members} today={getClubToday(new Date(), await clubClock()).dateKey} />
      </FormPanel>
      <Section title={t("a_nights")}>
        <DataTable
          caption={t("a_nights")}
          rows={nights}
          rowKey={(n) => n.id}
          empty={t("a_nights_empty")}
          columns={[
            { key: "night", label: t("a_col_night"), render: (n) => <AdminLink href={`/admin/rotation/${n.id}`}>{n.title}</AdminLink> },
            { key: "date", label: t("a_col_date"), render: (n) => n.playedOn },
            { key: "status", label: t("a_col_status"), render: (n) => <Badge tone={STATUS_TONE[n.status]}>{t(`a_status_${n.status}`)}</Badge> },
            { key: "players", label: t("a_col_players"), render: (n) => n.players },
            { key: "rounds", label: t("a_col_rounds"), render: (n) => `${n.roundsStarted} / ${n.roundsPlanned}` },
          ]}
        />
      </Section>
    </div>
  );
}
