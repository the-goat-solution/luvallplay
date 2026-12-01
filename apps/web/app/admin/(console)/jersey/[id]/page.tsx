import { requireAdminActor } from "@/lib/admin-access";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import adminStyles from "@/components/admin/admin.module.css";
import { SubmitButton } from "@/components/admin/SubmitButton";
import {
  EARLY_BIRD_CENTS,
  JERSEY_SIZES,
  PRINT_CENTS,
  PRINT_COUNTRY_MAX,
  PRINT_NAME_MAX,
  STANDARD_CENTS,
  cleanPrintText,
  formatDollars,
} from "@/lib/jersey";
import { getJerseyRegistration, updateJerseyRegistration } from "@/lib/jersey-db";
import { adminText } from "@/lib/admin-lang";
import type { AdminKey } from "@luvallplay/i18n/admin";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function fail(id: number, message: string): never {
  redirect(`/admin/jersey/${id}?error=${encodeURIComponent(message)}`);
}

async function save(id: number, formData: FormData) {
  "use server";
  await requireAdminActor("/admin/jersey");
  const { t } = await adminText();
  const text = (k: string) => String(formData.get(k) ?? "").trim();
  const firstName = text("firstName");
  const lastName = text("lastName");
  const email = text("email");
  const phone = text("phone");
  const size = text("size");

  if (!firstName || !lastName) fail(id, t("jx_err_names"));
  if (!EMAIL_RE.test(email)) fail(id, t("jx_err_email"));
  if (phone && phone.length < 6) fail(id, t("jx_err_phone_edit"));
  if (!(JERSEY_SIZES as readonly string[]).includes(size)) fail(id, t("jx_err_size"));

  // The printing option: a name (required if printing) plus an optional
  // number or country.
  const printName = cleanPrintText(formData.get("printName") as string | null);
  const printKind = text("printKind") === "country" ? "country" : "number";
  const numberRaw = text("printNumber");
  const country = cleanPrintText(formData.get("printCountry") as string | null);
  let printNumber: number | null = null;
  if (printName && printKind === "number" && numberRaw !== "") {
    const n = Number(numberRaw);
    if (!Number.isInteger(n) || n < 0 || n > 99) fail(id, t("jx_err_number"));
    printNumber = n;
  }
  const printCountry = printName && printKind === "country" && country ? country.slice(0, PRINT_COUNTRY_MAX) : null;
  if (!printName && (numberRaw !== "" || country)) {
    fail(id, t("jx_err_print"));
  }

  const result = await updateJerseyRegistration(id, {
    firstName,
    lastName,
    email,
    phone,
    size,
    printName: printName ? printName.slice(0, PRINT_NAME_MAX) : null,
    printNumber,
    printCountry,
  });
  if (!result.ok) {
    fail(
      id,
      result.reason === "duplicate_email"
        ? t("jx_err_duplicate")
        : t("jx_err_gone"),
    );
  }
  revalidatePath("/admin/jersey");
  redirect(`/admin/jersey?toast=${encodeURIComponent(t("jx_done_saved", { name: `${firstName} ${lastName}` }))}`);
}

const input = {
  width: "100%",
  padding: "8px 10px",
  borderRadius: 6,
  border: "1px solid #ccc",
  fontSize: 14,
  boxSizing: "border-box",
} as const;
const label = { display: "block", fontSize: 12, fontWeight: 600, color: "#555", marginBottom: 4 } as const;
const field = { marginBottom: 14 } as const;

export default async function EditJerseyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { t } = await adminText();
  const { id: idRaw } = await params;
  const { error } = await searchParams;
  const id = Number(idRaw);
  if (!process.env.POSTGRES_URL || !Number.isSafeInteger(id) || id <= 0) notFound();
  const r = await getJerseyRegistration(id);
  if (!r) notFound();

  const kind = r.printCountry ? "country" : "number";
  const base = r.earlyBird ? EARLY_BIRD_CENTS : STANDARD_CENTS;

  return (
    <div className={adminStyles.page}>
      <h1 className={adminStyles.title}>{t("jx_edit_title", { code: r.refCode ?? t("jx_free_entry") })}</h1>
      <p className={adminStyles.subtitle}>
        {t("jx_edit_sub", { status: r.status, name: `${r.firstName} ${r.lastName}` })}
      </p>

      <form action={save.bind(null, r.id)} style={{ maxWidth: 560 }}>
        {error ? (
          <div role="alert" style={{ background: "#fdecea", color: "#a12622", padding: "10px 12px", borderRadius: 6, marginBottom: 16, fontSize: 14 }}>
            {error}
          </div>
        ) : null}

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div style={field}>
            <label style={label} htmlFor="firstName">{t("jx_f_first")}</label>
            <input id="firstName" name="firstName" required maxLength={80} defaultValue={r.firstName} style={input} />
          </div>
          <div style={field}>
            <label style={label} htmlFor="lastName">{t("jx_f_last")}</label>
            <input id="lastName" name="lastName" required maxLength={80} defaultValue={r.lastName} style={input} />
          </div>
        </div>
        <div style={field}>
          <label style={label} htmlFor="email">{t("adm_col_email")}</label>
          <input id="email" name="email" type="email" required maxLength={200} defaultValue={r.email} style={input} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div style={field}>
            <label style={label} htmlFor="phone">{t("jx_f_phone")}</label>
            <input id="phone" name="phone" type="tel" maxLength={30} defaultValue={r.phone} style={input} />
          </div>
          <div style={field}>
            <label style={label} htmlFor="size">{t("jx_col_size")}</label>
            <select id="size" name="size" defaultValue={r.size} style={input}>
              {JERSEY_SIZES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>

        <fieldset style={{ border: "1px solid #e3e3e3", borderRadius: 8, padding: "12px 14px", margin: "6px 0 16px" }}>
          <legend style={{ fontSize: 13, fontWeight: 600, padding: "0 6px" }}>{t("jx_print", { price: formatDollars(PRINT_CENTS) })}</legend>
          <div style={field}>
            <label style={label} htmlFor="printName">{t("jx_f_print_name")}</label>
            <input id="printName" name="printName" maxLength={PRINT_NAME_MAX} defaultValue={r.printName ?? ""} style={input} />
          </div>
          <div style={{ display: "flex", gap: 16, marginBottom: 10, fontSize: 14 }}>
            <label><input type="radio" name="printKind" value="number" defaultChecked={kind === "number"} /> {t("jx_number")}</label>
            <label><input type="radio" name="printKind" value="country" defaultChecked={kind === "country"} /> {t("jx_country")}</label>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div>
              <label style={label} htmlFor="printNumber">{t("jx_f_number")}</label>
              <input id="printNumber" name="printNumber" type="number" min={0} max={99} defaultValue={r.printNumber ?? ""} style={input} />
            </div>
            <div>
              <label style={label} htmlFor="printCountry">{t("jx_country")}</label>
              <input id="printCountry" name="printCountry" maxLength={PRINT_COUNTRY_MAX} defaultValue={r.printCountry ?? ""} style={input} />
            </div>
          </div>
        </fieldset>

        <p style={{ fontSize: 13, color: "#666", margin: "0 0 16px" }}>
          {r.paidBy === "free" ? t("jx_free_note") : null}
          {r.paidBy === "free"
            ? null
            : t("jx_price_note", {
                base: `${formatDollars(base)}${r.earlyBird ? ` (${t("jx_early_bird").toLowerCase()})` : ""}`,
                withPrint: formatDollars(base + PRINT_CENTS),
                now: formatDollars(r.priceCents),
                paid: r.status === "paid" && r.paidCents !== null ? t("jx_already_paid", { amount: formatDollars(r.paidCents) }) : "",
              })}
        </p>

        <div style={{ display: "flex", gap: 10 }}>
          <SubmitButton
            loadingText={t("common_saving")}
            style={{ padding: "8px 16px", borderRadius: 6, border: "1px solid var(--primary, #1a2a4a)", background: "var(--primary, #1a2a4a)", color: "var(--on-primary, #fff)", fontSize: 14 }}
          >
            {t("jx_save_changes")}
          </SubmitButton>
          <Link
            href="/admin/jersey"
            style={{ padding: "8px 16px", borderRadius: 6, border: "1px solid #ccc", background: "#fff", color: "#333", fontSize: 14, textDecoration: "none" }}
          >
            {t("common_cancel")}
          </Link>
        </div>
      </form>
    </div>
  );
}
