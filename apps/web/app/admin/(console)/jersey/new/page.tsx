import { requireAdminActor } from "@/lib/admin-access";
import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import adminStyles from "@/components/admin/admin.module.css";
import { SubmitButton } from "@/components/admin/SubmitButton";
import { sendJerseyRegistrationEmail } from "@/lib/email";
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
import { createJerseyByAdmin } from "@/lib/jersey-db";
import { adminText } from "@/lib/admin-lang";


export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function fail(message: string): never {
  redirect(`/admin/jersey/new?error=${encodeURIComponent(message)}`);
}

async function create(formData: FormData) {
  "use server";
  await requireAdminActor("/admin/jersey");
  const { t } = await adminText();
  const text = (k: string) => String(formData.get(k) ?? "").trim();
  const firstName = text("firstName");
  const lastName = text("lastName");
  const email = text("email");
  const phone = text("phone");
  const size = text("size");

  if (!firstName || !lastName) fail(t("jx_err_names"));
  if (!EMAIL_RE.test(email)) fail(t("jx_err_email"));
  if (phone && phone.length < 6) fail(t("jx_err_phone_new"));
  if (!(JERSEY_SIZES as readonly string[]).includes(size)) fail(t("jx_err_size"));

  const printName = cleanPrintText(formData.get("printName") as string | null);
  const printKind = text("printKind") === "country" ? "country" : "number";
  const numberRaw = text("printNumber");
  const country = cleanPrintText(formData.get("printCountry") as string | null);
  let printNumber: number | null = null;
  if (printName && printKind === "number" && numberRaw !== "") {
    const n = Number(numberRaw);
    if (!Number.isInteger(n) || n < 0 || n > 99) fail(t("jx_err_number"));
    printNumber = n;
  }
  const printCountry = printName && printKind === "country" && country ? country.slice(0, PRINT_COUNTRY_MAX) : null;
  if (!printName && (numberRaw !== "" || country)) {
    fail(t("jx_err_print"));
  }

  const payment = text("payment") === "free" ? "free" : "code";
  const priceModeRaw = text("priceMode");
  const priceMode = priceModeRaw === "early" || priceModeRaw === "standard" ? priceModeRaw : "auto";
  const lang = text("lang") === "vi" ? "vi" : "en";

  const result = await createJerseyByAdmin({
    firstName,
    lastName,
    email,
    phone,
    size,
    printName: printName ? printName.slice(0, PRINT_NAME_MAX) : null,
    printNumber,
    printCountry,
    payment,
    priceMode,
    lang,
  });
  if (!result.ok) fail(t("jx_err_duplicate"));

  const r = result.registration;
  let message: string;
  if (payment === "free") {
    message = t("jx_new_free", { name: `${firstName} ${lastName}` });
  } else {
    message = t("jx_new_coded", { name: `${firstName} ${lastName}`, code: r.refCode ?? "", amount: formatDollars(r.priceCents) });
    if (formData.get("sendEmail") === "on") {
      try {
        await sendJerseyRegistrationEmail({
          to: r.email,
          firstName: r.firstName,
          refCode: r.refCode ?? "",
          priceCents: r.priceCents,
          earlyBird: r.earlyBird,
          lang: r.lang,
          deadline: null,
        });
        message += ` ${t("jx_new_emailed")}`;
      } catch (err) {
        console.error("Jersey admin-add email failed", err);
        message += ` ${t("jx_new_email_failed")}`;
      }
    }
  }
  revalidatePath("/admin/jersey");
  redirect(`/admin/jersey?toast=${encodeURIComponent(message)}`);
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
const box = { border: "1px solid #e3e3e3", borderRadius: 8, padding: "12px 14px", margin: "6px 0 16px" } as const;

export default async function NewJerseyPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { t } = await adminText();
  const { error } = await searchParams;

  return (
    <div className={adminStyles.page}>
      <h1 className={adminStyles.title}>{t("jx_new_title")}</h1>
      <p className={adminStyles.subtitle}>
        {t("jx_new_sub")}
      </p>

      <form action={create} style={{ maxWidth: 560 }}>
        {error ? (
          <div role="alert" style={{ background: "#fdecea", color: "#a12622", padding: "10px 12px", borderRadius: 6, marginBottom: 16, fontSize: 14 }}>
            {error}
          </div>
        ) : null}

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div style={field}>
            <label style={label} htmlFor="firstName">{t("jx_f_first")}</label>
            <input id="firstName" name="firstName" required maxLength={80} style={input} />
          </div>
          <div style={field}>
            <label style={label} htmlFor="lastName">{t("jx_f_last")}</label>
            <input id="lastName" name="lastName" required maxLength={80} style={input} />
          </div>
        </div>
        <div style={field}>
          <label style={label} htmlFor="email">{t("adm_col_email")}</label>
          <input id="email" name="email" type="email" required maxLength={200} style={input} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div style={field}>
            <label style={label} htmlFor="phone">{t("jx_f_phone")}</label>
            <input id="phone" name="phone" type="tel" maxLength={30} style={input} />
          </div>
          <div style={field}>
            <label style={label} htmlFor="size">{t("jx_col_size")}</label>
            <select id="size" name="size" required defaultValue="" style={input}>
              <option value="" disabled>{t("jx_choose_size")}</option>
              {JERSEY_SIZES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>

        <fieldset style={box}>
          <legend style={{ fontSize: 13, fontWeight: 600, padding: "0 6px" }}>{t("jx_print_free", { price: formatDollars(PRINT_CENTS) })}</legend>
          <div style={field}>
            <label style={label} htmlFor="printName">{t("jx_f_print_name")}</label>
            <input id="printName" name="printName" maxLength={PRINT_NAME_MAX} style={input} />
          </div>
          <div style={{ display: "flex", gap: 16, marginBottom: 10, fontSize: 14 }}>
            <label><input type="radio" name="printKind" value="number" defaultChecked /> {t("jx_number")}</label>
            <label><input type="radio" name="printKind" value="country" /> {t("jx_country")}</label>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div>
              <label style={label} htmlFor="printNumber">{t("jx_f_number")}</label>
              <input id="printNumber" name="printNumber" type="number" min={0} max={99} style={input} />
            </div>
            <div>
              <label style={label} htmlFor="printCountry">{t("jx_country")}</label>
              <input id="printCountry" name="printCountry" maxLength={PRINT_COUNTRY_MAX} style={input} />
            </div>
          </div>
        </fieldset>

        <fieldset style={box}>
          <legend style={{ fontSize: 13, fontWeight: 600, padding: "0 6px" }}>{t("jx_payment")}</legend>
          <label style={{ display: "block", fontSize: 14, marginBottom: 8 }}>
            <input type="radio" name="payment" value="code" defaultChecked /> <strong>{t("jx_pay_code")}</strong>: {t("jx_pay_code_note")}
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, margin: "0 0 8px 22px" }}>
            <div>
              <label style={label} htmlFor="priceMode">{t("jx_col_price")}</label>
              <select id="priceMode" name="priceMode" defaultValue="auto" style={input}>
                <option value="auto">{t("jx_price_auto")}</option>
                <option value="early">{t("jx_early_bird")} {formatDollars(EARLY_BIRD_CENTS)}</option>
                <option value="standard">{t("jx_standard")} {formatDollars(STANDARD_CENTS)}</option>
              </select>
            </div>
            <div>
              <label style={label} htmlFor="lang">{t("jx_email_lang")}</label>
              <select id="lang" name="lang" defaultValue="en" style={input}>
                <option value="en">English</option>
                <option value="vi">Tiếng Việt</option>
              </select>
            </div>
          </div>
          <label style={{ display: "block", fontSize: 13, margin: "0 0 12px 22px" }}>
            <input type="checkbox" name="sendEmail" defaultChecked /> {t("jx_send_email")}
          </label>
          <label style={{ display: "block", fontSize: 14 }}>
            <input type="radio" name="payment" value="free" /> <strong>{t("jx_free")}</strong>: {t("jx_pay_free_note")}
          </label>
        </fieldset>

        <p style={{ fontSize: 13, color: "#666", margin: "0 0 16px" }}>
          {t("jx_new_note")}
        </p>

        <div style={{ display: "flex", gap: 10 }}>
          <SubmitButton
            loadingText={t("adm_adding")}
            style={{ padding: "8px 16px", borderRadius: 6, border: "1px solid var(--primary, #1a2a4a)", background: "var(--primary, #1a2a4a)", color: "var(--on-primary, #fff)", fontSize: 14 }}
          >
            {t("jx_add_short")}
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
