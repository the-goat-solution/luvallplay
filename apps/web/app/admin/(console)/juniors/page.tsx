import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { Badge, DataTable, Notice, PageHeader, Section, kit } from "@/components/admin/kit";
import { SubmitButton } from "@/components/admin/SubmitButton";
import adminStyles from "@/components/admin/admin.module.css";
import Link from "next/link";
import { audit, currentAdmin, db, requireAdminActor } from "@/lib/admin-access";
import { requireFreshAdminActor } from "@/lib/admin-step-up";
import { clubClock } from "@/lib/club";
import { getClubToday } from "@/lib/dates";
import { sql } from "@/lib/database";
import { confirmChildDeletion, listDeletionRequests, type PendingDeletion } from "@/lib/juniors/data-rights";
import { juniorsClubId } from "@/lib/juniors/module";
import { notifyGuardianOfDeletion } from "@/lib/juniors/notify";
import { juniorRoster, markJuniorAttendance, rosterDays, type RosterChild } from "@/lib/juniors/roster";
import { adminText } from "@/lib/admin-lang";
import { roleName } from "@/lib/admin-audit-text";
import type { AdminKey } from "@luvallplay/i18n/admin";
import { SAFETY_CHECK_KINDS, SAFETY_CHECK_MAX_YEARS, listStaffSafety, recordSafetyCheck, revokeSafetyCheck, type SafetyStatus } from "@/lib/juniors/safety";

// Admin → Juniors (build plan §6.8; Phase 3b step 6).
//
// The club's side of Juniors. This first part is the safety checks: who has
// one, when it expires, and (for owners) recording or withdrawing one. No
// valid check, no junior roster (lib/juniors/safety.ts).
//
// The page stops while Juniors is off (packages/modules/src/routes.ts) and
// asks again itself, because Juniors fails closed.

export const dynamic = "force-dynamic";

const PATH = "/admin/juniors";
const KIND_LABEL: Record<(typeof SAFETY_CHECK_KINDS)[number], AdminKey> = { "police-vet": "jr_kind_police", "working-with-children": "jr_kind_wwc", other: "jr_kind_other" };
const STATUS: Record<SafetyStatus, { label: AdminKey; tone: "good" | "warn" | "bad" | "default" }> = {
  valid: { label: "jr_st_valid", tone: "good" },
  expires_soon: { label: "jr_st_expires_soon", tone: "warn" },
  expired: { label: "jr_st_expired", tone: "bad" },
  revoked: { label: "jr_st_revoked", tone: "bad" },
  none: { label: "jr_st_none", tone: "default" },
};
const REFUSED: Record<string, AdminKey> = {
  forbidden: "jr_chk_err_forbidden",
  not_staff: "jr_chk_err_not_staff",
  kind_invalid: "jr_chk_err_kind",
  dates_invalid: "jr_chk_err_dates",
  reference_too_long: "jr_chk_err_reference",
  not_found: "jr_chk_err_not_found",
};

function back(kind: "toast" | "toastError", message: string): never {
  revalidatePath(PATH);
  redirect(`${PATH}?${kind}=${encodeURIComponent(message)}`);
}

async function clubToday(): Promise<string> {
  return getClubToday(new Date(), await clubClock()).dateKey;
}

async function record(formData: FormData) {
  "use server";
  const tenantId = await juniorsClubId(db);
  if (tenantId === null) notFound();
  // Recording a check decides who may see children's information: a code from the last few minutes.
  const { ctx } = await requireFreshAdminActor(PATH, "juniors.safety_check.record");
  const { t } = await adminText();
  const userId = Number(formData.get("playerId"));
  const input = { userId, kind: String(formData.get("kind") ?? ""), checkedOn: String(formData.get("startDate") ?? ""), expiresOn: String(formData.get("date") ?? ""), reference: String(formData.get("reference") ?? "") };
  const result = await recordSafetyCheck(db, tenantId, { playerId: ctx.player.id, access: ctx.access }, input, await clubToday());
  if (!result.ok) {
    await audit(ctx, { action: "juniors.safety_check.record.refused", target: String(userId || ""), meta: { reason: result.code } });
    back("toastError", t(REFUSED[result.code] ?? "jr_nothing_changed", { years: SAFETY_CHECK_MAX_YEARS }));
  }
  // Who, which kind and until when: never the club's reference text.
  await audit(ctx, { action: "juniors.safety_check.record", target: String(userId), meta: { playerId: userId, kind: result.value.kind, date: result.value.expiresOn } });
  back("toast", t("jr_chk_recorded"));
}

async function withdraw(formData: FormData) {
  "use server";
  const tenantId = await juniorsClubId(db);
  if (tenantId === null) notFound();
  const { ctx } = await requireFreshAdminActor(PATH, "juniors.safety_check.withdraw");
  const { t } = await adminText();
  const id = Number(formData.get("id"));
  const result = await revokeSafetyCheck(db, tenantId, { playerId: ctx.player.id, access: ctx.access }, id);
  if (!result.ok) {
    await audit(ctx, { action: "juniors.safety_check.withdraw.refused", target: String(id || ""), meta: { reason: result.code } });
    back("toastError", t(REFUSED[result.code] ?? "jr_nothing_changed", { years: SAFETY_CHECK_MAX_YEARS }));
  }
  await audit(ctx, { action: "juniors.safety_check.withdraw", target: String(result.value.userId), meta: { id, playerId: result.value.userId } });
  back("toast", t("jr_chk_withdrawn"));
}

async function mark(formData: FormData) {
  "use server";
  const tenantId = await juniorsClubId(db);
  if (tenantId === null) notFound();
  const { ctx } = await requireAdminActor(PATH);
  const { t } = await adminText();
  const date = String(formData.get("date") ?? "");
  const childId = Number(formData.get("id"));
  const attended = formData.get("on") === "1";
  const result = await markJuniorAttendance(db, tenantId, { playerId: ctx.player.id, access: ctx.access }, { date, childId, attended }, await clubToday());
  const to = `${PATH}?date=${encodeURIComponent(date)}`;
  if (!result.ok) {
    await audit(ctx, { action: "juniors.attendance.refused", target: String(childId || ""), meta: { reason: result.code } });
    revalidatePath(PATH);
    redirect(`${to}&toastError=${encodeURIComponent(t(result.code === "forbidden" ? "jr_att_err_check" : "jr_att_err_booked"))}`);
  }
  // Which child (by id), which day, came or not: never a name.
  await audit(ctx, { action: "juniors.attendance", target: String(childId), meta: { id: childId, date, on: attended } });
  revalidatePath(PATH);
  redirect(`${to}&toast=${encodeURIComponent(t(attended ? "jr_att_here" : "jr_att_removed"))}`);
}

async function confirmDeletion(formData: FormData) {
  "use server";
  const tenantId = await juniorsClubId(db);
  if (tenantId === null) notFound();
  // Deleting a child's information for good: a code from the last few minutes.
  const { ctx } = await requireFreshAdminActor(PATH, "juniors.deletion.confirm");
  const { t } = await adminText();
  const requestId = Number(formData.get("id"));
  const result = await confirmChildDeletion(sql, tenantId, { playerId: ctx.player.id, access: ctx.access }, requestId, await clubToday());
  if (!result.ok) {
    await audit(ctx, { action: "juniors.deletion.confirm.refused", target: `request:${requestId || ""}`, meta: { reason: result.code } });
    const why = t(result.code === "has_bookings" ? "jr_del_err_bookings" : result.code === "forbidden" ? "jr_del_err_forbidden" : "jr_del_err_gone");
    back("toastError", why);
  }
  // The request's own id and nothing about the child: after this there is no child to name.
  await audit(ctx, { action: "juniors.deletion.confirm", target: `request:${requestId}`, meta: { id: requestId } });
  await notifyGuardianOfDeletion(result.value.requestedByUserId).catch((err) => console.error("[juniors] telling the guardian about the deletion failed:", err));
  back("toast", t("jr_del_done"));
}

type Row = { userId: number; name: string; role: string; status: SafetyStatus; kind: string; expiresOn: string | null; checkId: number | null; live: boolean };

export default async function JuniorsAdminPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const tenantId = await juniorsClubId(db);
  if (tenantId === null) notFound();
  const { t, lang } = await adminText();
  const ctx = await currentAdmin();
  const isOwner = ctx?.kind === "player" && ctx.access.role === "owner";
  // Everyone's safety-check status is for the people who run the club. A coach sees the roster, not this.
  const seesSafetyChecks = ctx?.kind === "player" && (ctx.access.role === "owner" || ctx.access.role === "admin");
  const today = await clubToday();
  const staff = seesSafetyChecks ? await listStaffSafety(db, tenantId, today) : [];
  const names = new Map(
    (await db.query(`SELECT id, first_name, last_name FROM players WHERE id = ANY($1::int[])`, [staff.map((s) => s.userId)])).rows.map((r) => [Number(r.id), `${String(r.first_name ?? "")} ${String(r.last_name ?? "")}`.trim() || `#${r.id}`]),
  );
  const rows: Row[] = staff.map((s) => ({
    userId: s.userId,
    name: names.get(s.userId) ?? `#${s.userId}`,
    role: s.role,
    status: s.status,
    kind: s.check ? t(KIND_LABEL[s.check.kind]) : "",
    expiresOn: s.check?.expiresOn ?? null,
    checkId: s.check?.id ?? null,
    live: s.status === "valid" || s.status === "expires_soon",
  }));
  const missing = rows.filter((r) => !r.live).length;

  // Requests from guardians to delete a child's information: for owners and admins to confirm.
  const requests = ctx?.kind === "player" ? await listDeletionRequests(db, tenantId, ctx.access) : null;

  // The roster: only with a role and a safety check that is valid today.
  const actor = ctx?.kind === "player" ? { playerId: ctx.player.id, access: ctx.access } : null;
  const days = actor ? await rosterDays(db, tenantId, actor, today) : null;
  const wanted = (await searchParams).date;
  const date = days?.ok ? (days.value.some((d) => d.date === wanted) ? wanted! : days.value[0]?.date) : undefined;
  const roster = actor && date ? await juniorRoster(db, tenantId, actor, date, today) : null;

  return (
    <div className={adminStyles.page}>
      <PageHeader title={t("nav_juniors")} subtitle={t("jr_sub")} />

      {requests?.ok && requests.value.length > 0 && (
        <Section title={t("jr_del_title")} id="deletion-requests">
          <Notice>
            {t("jr_del_notice")}
          </Notice>
          <DataTable<PendingDeletion>
            caption={t("jr_del_title")}
            rows={requests.value}
            rowKey={(r) => r.id}
            columns={[
              { key: "child", label: t("jr_col_child"), render: (r) => r.childName },
              { key: "guardian", label: t("jr_col_asked_by"), render: (r) => r.guardianName },
              { key: "when", label: t("jr_col_asked_on"), render: (r) => r.requestedAt.slice(0, 10) },
              {
                key: "action",
                label: t("jr_col_action"),
                render: (r) => (
                  <form action={confirmDeletion}>
                    <input type="hidden" name="id" value={r.id} />
                    <SubmitButton loadingText={t("fin_deleting")} className={kit.btn} confirmMessage={t("jr_del_confirm", { name: r.childName })}>
                      {t("jr_del_btn")}
                    </SubmitButton>
                  </form>
                ),
              },
            ]}
          />
        </Section>
      )}

      <Section title={t("jr_roster")} id="roster">
        {!days?.ok ? (
          <Notice>{t("jr_roster_need_check")}</Notice>
        ) : days.value.length === 0 ? (
          <p>{t("jr_roster_none")}</p>
        ) : (
          <>
            <p>
              {days.value.map((d) => (
                <Link key={d.date} href={`${PATH}?date=${d.date}`} className={kit.btn} aria-current={d.date === date ? "page" : undefined} style={{ marginRight: 8 }}>
                  {d.date} ({d.children})
                </Link>
              ))}
            </p>
            {roster?.ok && (
              <DataTable<RosterChild>
                caption={t("jr_roster_caption", { date: roster.value.date })}
                rows={roster.value.children}
                rowKey={(r) => r.childId}
                columns={[
                  { key: "child", label: t("jr_col_child"), render: (r) => `${r.name}${r.birthYear ? ` (${t("jr_born", { year: r.birthYear })})` : ""}` },
                  { key: "guardians", label: t("jr_col_guardians"), render: (r) => r.guardians.map((g) => `${g.name}, ${g.email}${g.phone ? `, ${g.phone}` : ""}`).join("; ") || "—" },
                  { key: "contacts", label: t("jr_col_contacts"), render: (r) => r.emergencyContacts.map((c) => `${c.name}${c.relationship ? ` (${c.relationship})` : ""}: ${c.phone}`).join("; ") || t("jr_none_recorded") },
                  {
                    key: "note",
                    label: t("jr_col_medical"),
                    render: (r) =>
                      !r.hasMedicalNote ? t("common_none") : roster.value.canReadMedicalNotes ? <Link href={`${PATH}/child/${r.childId}/medical`}>{t("jr_read_note")}</Link> : t("jr_note_ask"),
                  },
                  {
                    key: "here",
                    label: t("jr_col_here"),
                    render: (r) => (
                      <form action={mark}>
                        <input type="hidden" name="date" value={roster.value.date} />
                        <input type="hidden" name="id" value={r.childId} />
                        <input type="hidden" name="on" value={r.attended ? "0" : "1"} />
                        <SubmitButton loadingText={t("common_saving")} className={kit.btn}>{r.attended ? t("jr_here_undo") : t("jr_mark_here")}</SubmitButton>
                      </form>
                    ),
                  },
                ]}
              />
            )}
          </>
        )}
      </Section>

      <p>
        <Link href="/admin/juniors/forms">{t("jr_forms_link")}</Link>
      </p>

      {seesSafetyChecks && (
        <>
      <Section title={t("jr_chk_title")} id="safety-checks">
        <p>
          {t("jr_chk_intro")}
        </p>
        {missing > 0 && <Notice>{t(missing === 1 ? "jr_chk_missing_one" : "jr_chk_missing_many", { n: missing })}</Notice>}
        <DataTable<Row>
          caption={t("jr_chk_title")}
          rows={rows}
          rowKey={(r) => r.userId}
          columns={[
            { key: "name", label: t("adm_col_name"), render: (r) => r.name },
            { key: "role", label: t("adm_col_role"), render: (r) => roleName(lang, r.role) },
            { key: "check", label: t("jr_col_check"), render: (r) => r.kind || "—" },
            { key: "expires", label: t("jr_col_expires"), render: (r) => r.expiresOn ?? "—" },
            { key: "status", label: t("ch_col_status"), render: (r) => <Badge tone={STATUS[r.status].tone}>{t(STATUS[r.status].label)}</Badge> },
            {
              key: "action",
              label: t("jr_col_action"),
              render: (r) =>
                isOwner && r.live && r.checkId ? (
                  <form action={withdraw}>
                    <input type="hidden" name="id" value={r.checkId} />
                    <SubmitButton loadingText={t("common_saving")} className={kit.btn} confirmMessage={t("jr_chk_confirm_withdraw", { name: r.name })}>
                      {t("jr_chk_withdraw")}
                    </SubmitButton>
                  </form>
                ) : null,
            },
          ]}
        />
      </Section>

      {isOwner ? (
        <Section title={t("jr_chk_record")} id="record">
          <form action={record} style={{ display: "grid", gap: 12, maxWidth: 420 }}>
            <label>
              {t("jr_f_person")}
              <select name="playerId" required defaultValue="">
                <option value="" disabled>{t("fin_form_choose")}</option>
                {rows.map((r) => (
                  <option key={r.userId} value={r.userId}>{r.name} ({roleName(lang, r.role)})</option>
                ))}
              </select>
            </label>
            <label>
              {t("jr_f_kind")}
              <select name="kind" required defaultValue="police-vet">
                {SAFETY_CHECK_KINDS.map((k) => (
                  <option key={k} value={k}>{t(KIND_LABEL[k])}</option>
                ))}
              </select>
            </label>
            <label>
              {t("jr_f_done_on")}
              <input type="date" name="startDate" max={today} required />
            </label>
            <label>
              {t("jr_f_expires_on")}
              <input type="date" name="date" min={today} required />
            </label>
            <label>
              {t("jr_f_reference")}
              <input name="reference" maxLength={80} autoComplete="off" />
            </label>
            <p>
              <small>{t("jr_new_code")} {t("jr_chk_max_years", { years: SAFETY_CHECK_MAX_YEARS })}</small>
            </p>
            <div>
              <SubmitButton loadingText={t("common_saving")} className={kit.btn}>{t("jr_chk_record_btn")}</SubmitButton>
            </div>
          </form>
        </Section>
      ) : (
        <Notice>{t("jr_chk_err_forbidden")}</Notice>
      )}
        </>
      )}
    </div>
  );
}
