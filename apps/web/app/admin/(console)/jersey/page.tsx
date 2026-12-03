import { requireAdminActor } from "@/lib/admin-access";
import { CLUB_TIME_ZONE } from "@/lib/constants";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { AdminLink } from "@/components/admin/AdminLink";
import adminStyles from "@/components/admin/admin.module.css";
import { JerseyExport } from "@/components/admin/JerseyExport";
import { SubmitButton } from "@/components/admin/SubmitButton";
import { sendJerseyPaidEmail } from "@/lib/email";
import {
  EARLY_BIRD_LIMIT,
  FLAG_LABEL,
  JERSEY_SIZES,
  formatDollars,
  jerseyClosesAt,
  jerseyOpensAt,
} from "@/lib/jersey";
import {
  getJerseyRegistration,
  listJerseyRegistrations,
  markJerseyPaid,
  markJerseyUnpaid,
  setJerseyStatus,
  type JerseyRegistration,
} from "@/lib/jersey-db";
import { clubLocale } from "@/lib/club-brand";
import { adminText } from "@/lib/admin-lang";
import type { AdminKey } from "@luvallplay/i18n/admin";

type T = Awaited<ReturnType<typeof adminText>>["t"];

export const dynamic = "force-dynamic";

function back(param: "toast" | "toastError", message: string): never {
  redirect(`/admin/jersey?${param}=${encodeURIComponent(message)}`);
}

async function markPaid(id: number) {
  "use server";
  await requireAdminActor("/admin/jersey");
  const { t } = await adminText();
  const reg = await getJerseyRegistration(id);
  if (!reg || !(await markJerseyPaid(id, null))) back("toastError", t("jx_err_mark_paid"));
  try {
    await sendJerseyPaidEmail({
      to: reg.email,
      firstName: reg.firstName,
      refCode: reg.refCode ?? "",
      paidCents: reg.priceCents,
      priceCents: reg.priceCents,
      lang: reg.lang,
    });
  } catch (err) {
    console.error("Jersey paid email failed", err);
  }
  revalidatePath("/admin/jersey");
  back("toast", t("jx_done_paid", { name: `${reg.firstName} ${reg.lastName}` }));
}

async function markUnpaid(id: number) {
  "use server";
  await requireAdminActor("/admin/jersey");
  const ok = await markJerseyUnpaid(id);
  revalidatePath("/admin/jersey");
  const { t } = await adminText();
  if (!ok) back("toastError", t("jx_err_unpaid"));
  back("toast", t("jx_done_unpaid"));
}

async function setStatus(id: number, status: "cancelled" | "released") {
  "use server";
  await requireAdminActor("/admin/jersey");
  await setJerseyStatus(id, status);
  revalidatePath("/admin/jersey");
  const { t } = await adminText();
  back("toast", t(status === "cancelled" ? "jx_done_cancelled" : "jx_done_released"));
}

const nzFull = (d: Date) =>
  new Intl.DateTimeFormat(clubLocale(), { timeZone: CLUB_TIME_ZONE, dateStyle: "full", timeStyle: "short" }).format(d);

const nz = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat(clubLocale(), { timeZone: CLUB_TIME_ZONE, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso))
    : "";

const btn = { padding: "3px 8px", borderRadius: 6, border: "1px solid #ccc", background: "#fff", color: "#333", fontSize: 12 } as const;
const btnPrimary = { ...btn, border: "1px solid var(--primary, #1a2a4a)", background: "var(--primary, #1a2a4a)", color: "var(--on-primary, #fff)" } as const;
const cell = { padding: "6px 8px", verticalAlign: "top" } as const;

const STATUS_STYLE: Record<string, { bg: string; fg: string; label: AdminKey }> = {
  paid: { bg: "#e3f4e8", fg: "#1a7a3c", label: "jx_st_paid" },
  pending: { bg: "#fff4e5", fg: "#8a4b00", label: "jx_st_pending" },
  released: { bg: "#eee", fg: "#666", label: "jx_st_released" },
  cancelled: { bg: "#eee", fg: "#666", label: "jx_st_cancelled" },
};

const FLAG_KEY: Record<string, AdminKey> = {
  same_ip: "jx_flag_same_ip",
  same_device: "jx_flag_same_device",
  same_phone: "jx_flag_same_phone",
  same_name: "jx_flag_same_name",
  underpaid: "jx_flag_underpaid",
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ border: "1px solid #e3e3e3", borderRadius: 8, padding: "10px 14px", minWidth: 120 }}>
      <div style={{ fontSize: 12, color: "#666" }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: "var(--primary, #1a2a4a)" }}>{value}</div>
    </div>
  );
}

function Row({ r, t }: { r: JerseyRegistration; t: T }) {
  const free = r.paidBy === "free";
  const st = free ? { bg: "#e8f0fb", fg: "#1f4f8f", label: t("jx_free") } : { ...STATUS_STYLE[r.status], label: t(STATUS_STYLE[r.status].label) };
  const live = r.status === "pending" || r.status === "paid";
  return (
    <tr style={{ borderBottom: "1px solid #eee", opacity: live ? 1 : 0.6 }}>
      <td style={{ ...cell, fontFamily: "monospace", fontWeight: 700 }}>{r.refCode ?? "—"}</td>
      <td style={cell}>
        {r.firstName} {r.lastName}
        <div style={{ color: "#666", fontSize: 12 }}>{r.email}<br />{r.phone}</div>
      </td>
      <td style={cell}>
        {r.size}
        {r.printName ? <div style={{ fontSize: 12, color: "#666" }}>{r.printName}{r.printNumber !== null ? ` #${r.printNumber}` : r.printCountry ? ` · ${r.printCountry}` : ""}</div> : null}
      </td>
      <td style={cell}>
        {free ? t("jx_free") : formatDollars(r.priceCents)}
        {r.earlyBird ? <div style={{ fontSize: 12, color: "#9e6d1f" }}>{t("jx_early_bird")}</div> : null}
      </td>
      <td style={cell}>
        <span style={{ background: st.bg, color: st.fg, fontSize: 12, fontWeight: 600, padding: "2px 8px", borderRadius: 999, whiteSpace: "nowrap" }}>
          {st.label}
        </span>
        {free ? (
          <div style={{ fontSize: 12, color: "#666" }}>{t("jx_no_payment")} · {nz(r.paidAt)}</div>
        ) : r.status === "paid" ? (
          <div style={{ fontSize: 12, color: "#666" }}>
            {r.paidCents !== null ? formatDollars(r.paidCents) : ""} · {r.paidBy === "auto" ? t("jx_bank_match") : t("jx_by_admin")} · {nz(r.paidAt)}
          </div>
        ) : r.status === "pending" && r.expiresAt ? (
          <div style={{ fontSize: 12, color: "#666" }}>{t("jx_hold_until", { when: nz(r.expiresAt) })}</div>
        ) : null}
      </td>
      <td style={{ ...cell, fontSize: 12, color: "#b45309" }}>
        {r.flags.map((f) => (
          <div key={f}>⚠ {FLAG_KEY[f] ? t(FLAG_KEY[f]) : (FLAG_LABEL[f] ?? f)}</div>
        ))}
      </td>
      <td style={cell}>{nz(r.createdAt)}</td>
      <td style={{ ...cell, whiteSpace: "nowrap" }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <AdminLink href={`/admin/jersey/${r.id}`} style={{ ...btn, textDecoration: "none", display: "inline-block" }}>
            {t("common_edit")}
          </AdminLink>
          {r.status === "pending" || r.status === "released" ? (
            <form action={markPaid.bind(null, r.id)}>
              <SubmitButton loadingText={t("common_saving")} style={btnPrimary} confirmMessage={t("jx_confirm_paid", { name: `${r.firstName} ${r.lastName}` })}>
                {t("jx_mark_paid")}
              </SubmitButton>
            </form>
          ) : null}
          {r.status === "paid" && !free ? (
            <form action={markUnpaid.bind(null, r.id)}>
              <SubmitButton loadingText={t("common_saving")} style={btn} confirmMessage={t("jx_confirm_unpaid", { name: `${r.firstName} ${r.lastName}` })}>
                {t("jx_undo_paid")}
              </SubmitButton>
            </form>
          ) : null}
          {r.status === "pending" ? (
            <form action={setStatus.bind(null, r.id, "released")}>
              <SubmitButton loadingText={t("common_saving")} style={btn} confirmMessage={t("jx_confirm_release")}>{t("jx_release")}</SubmitButton>
            </form>
          ) : null}
          {r.status === "pending" || r.status === "released" || free ? (
            <form action={setStatus.bind(null, r.id, "cancelled")}>
              <SubmitButton loadingText={t("common_saving")} style={btn} confirmMessage={t("jx_confirm_cancel", { name: r.firstName })}>{t("common_cancel")}</SubmitButton>
            </form>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

export default async function JerseyAdminPage() {
  const { t } = await adminText();
  const hasDb = Boolean(process.env.POSTGRES_URL);
  const regs = hasDb ? await listJerseyRegistrations() : [];
  const live = regs.filter((r) => r.status === "pending" || r.status === "paid");
  const free = live.filter((r) => r.paidBy === "free");
  const paid = regs.filter((r) => r.status === "paid" && r.paidBy !== "free");
  const pending = regs.filter((r) => r.status === "pending");
  const early = live.filter((r) => r.earlyBird).length;
  const sum = (list: JerseyRegistration[], f: (r: JerseyRegistration) => number) => list.reduce((t, r) => t + f(r), 0);
  const received = sum(paid, (r) => r.paidCents ?? r.priceCents);
  const outstanding = sum(pending, (r) => r.priceCents);
  const flagged = live.filter((r) => r.flags.length > 0).length;

  return (
    <div className={adminStyles.page}>
      <h1 className={adminStyles.title}>{t("jx_title")}</h1>
      <p className={adminStyles.subtitle}>
        {t("jx_subtitle", { opens: nzFull(jerseyOpensAt()), closes: nzFull(jerseyClosesAt()) })}
      </p>

      {!hasDb ? (
        <p>{t("play_no_db")}</p>
      ) : (
        <>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
            <Stat label={t("jx_stat_registered")} value={String(live.length)} />
            <Stat label={t("jx_stat_early")} value={`${early} / ${EARLY_BIRD_LIMIT}`} />
            <Stat label={t("jx_st_paid")} value={`${paid.length} (${formatDollars(received)})`} />
            <Stat label={t("jx_free")} value={String(free.length)} />
            <Stat label={t("jx_stat_awaiting")} value={`${pending.length} (${formatDollars(outstanding)})`} />
            <Stat label={t("jx_stat_flagged")} value={String(flagged)} />
          </div>
          <div style={{ fontSize: 13, color: "#555", marginBottom: 16 }}>
            {t("jx_sizes")}{" "}
            {JERSEY_SIZES.map((s) => `${s} ${live.filter((r) => r.size === s).length}`).join(" · ")}
          </div>
          <div style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
            <AdminLink
              href="/admin/jersey/new"
              style={{ padding: "7px 14px", borderRadius: 7, border: "1px solid var(--primary, #1a2a4a)", background: "var(--primary, #1a2a4a)", color: "var(--on-primary, #fff)", fontSize: 13, fontWeight: 600, textDecoration: "none", display: "inline-block" }}
            >
              {t("jx_add")}
            </AdminLink>
            <JerseyExport />
          </div>

          <div className={adminStyles.tableWrap}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "2px solid #ddd" }}>
                  {[t("jx_col_code"), t("jx_col_person"), t("jx_col_size"), t("jx_col_price"), t("ch_col_status"), t("jx_col_flags"), t("jx_col_registered"), ""].map((h, i) => (
                    <th key={i} style={{ padding: "6px 8px" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {regs.length === 0 ? (
                  <tr><td colSpan={8} style={{ padding: "10px 8px", color: "#888" }}>{t("jx_none")}</td></tr>
                ) : (
                  regs.map((r) => <Row key={r.id} r={r} t={t} />)
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
