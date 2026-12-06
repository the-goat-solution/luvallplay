import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Field, Notice, PageHeader, Section, TextAreaField, TextField, kit } from "@/components/admin/kit";
import { AdminLink } from "@/components/admin/AdminLink";
import { SubmitButton } from "@/components/admin/SubmitButton";
import adminStyles from "@/components/admin/admin.module.css";
import { audit } from "@/lib/admin-access";
import { requireFreshAdminActor } from "@/lib/admin-step-up";
import {
  PLAN_IDS,
  loadClubSetting,
  listPricingPlansForAdmin,
  saveClubSetting,
  savePricingPlan,
} from "@/lib/business-config";
import { PRICES, SESSION_CAPACITY, type PlanId } from "@/lib/constants";
import type { CmsPricingPlan } from "@/lib/pricing-plans";
import { clubCurrencyCode, weekdayName } from "@/lib/club-brand";
import { DEFAULT_ROUNDS, MAX_ROUNDS } from "@/lib/mini-game";
import { getDefaultRoundsSetting, saveDefaultRounds } from "@/lib/mini-game-setup";
import { adminText } from "@/lib/admin-lang";
import { admin, at, type AdminKey } from "@luvallplay/i18n/admin";
import type { Lang } from "@luvallplay/i18n";

type T = Awaited<ReturnType<typeof adminText>>["t"];

// Admin → Settings: the club's business config, moved out of Sanity into the
// database (Phase 2 PR 6). Pricing plans (names, descriptions, prices,
// features, Stripe price ids) and session settings. Full club admins only
// (lib/admin-roles.ts); the proxy also records every change in the audit log.
// Both forms change what members pay or can book, so each save needs a code
// entered in the last five minutes (lib/admin-step-up.ts).

export const dynamic = "force-dynamic";
const PATH = "/admin/settings";

/** "Monthly (Friday)" from a plan id like "fridayMonthly": the weekday comes from the id, not from a list typed here. */
function planLabel(id: PlanId, lang: Lang): string {
  const day = (d: string) => (`weekday_${d}` in admin.en ? at(lang, `weekday_${d}` as AdminKey) : weekdayName(d));
  const m = /^([a-z]+)(Monthly|Quarterly)$/.exec(id);
  return m ? at(lang, m[2] === "Monthly" ? "set_plan_monthly" : "set_plan_quarterly", { day: day(m[1]) }) : day(id);
}

function back(param: "toast" | "toastError", message: string): never {
  redirect(`${PATH}?${param}=${encodeURIComponent(message)}`);
}

const text = (max: number) => z.string().max(max).default("");
const planSchemaFor = (t: T) => z.object({
  planId: z.enum(PLAN_IDS as [PlanId, ...PlanId[]]),
  nameEn: text(80),
  nameVi: text(80),
  descEn: text(300),
  descVi: text(300),
  periodEn: text(40),
  periodVi: text(40),
  price: z.union([z.literal(""), z.coerce.number().min(0).max(10000)]),
  featured: z.enum(["on"]).optional(),
  featuresEn: text(2000),
  featuresVi: text(2000),
  stripePriceId: z.union([z.literal(""), z.string().regex(/^price_[A-Za-z0-9]{6,}$/, t("set_err_price_id"))]),
  sort: z.coerce.number().int().min(0).max(100),
});

const lines = (s: string) => s.split(/\r?\n/).map((l) => l.trim());

async function savePlan(formData: FormData) {
  "use server";
  // The refusal row names the plan only when it is one of ours (never free text).
  const planId = String(formData.get("planId") ?? "");
  const { ctx } = await requireFreshAdminActor(PATH, "settings.pricing_plan_saved", (PLAN_IDS as string[]).includes(planId) ? planId : undefined);
  const { t, lang } = await adminText();
  const parsed = planSchemaFor(t).safeParse(Object.fromEntries(formData));
  if (!parsed.success) back("toastError", parsed.error.issues[0]?.message ?? t("set_err_form"));
  const p = parsed.data;
  const en = lines(p.featuresEn);
  const vi = lines(p.featuresVi);
  const n = Math.max(en.length, vi.length);
  await savePricingPlan(
    {
      planId: p.planId,
      name: { en: p.nameEn, vi: p.nameVi },
      description: { en: p.descEn, vi: p.descVi },
      periodLabel: { en: p.periodEn, vi: p.periodVi },
      priceNzd: p.price === "" ? null : p.price,
      featured: p.featured === "on",
      features: Array.from({ length: n }, (_, i) => ({ en: en[i] ?? "", vi: vi[i] ?? "" })),
      stripePriceId: p.stripePriceId || null,
      sort: p.sort,
    },
    ctx.kind === "player" ? ctx.player.id : null,
  );
  await audit(ctx, { action: "settings.pricing_plan_saved", target: p.planId, meta: { price: p.price, stripePriceId: p.stripePriceId || null } });
  revalidatePath("/");
  revalidatePath(PATH);
  back("toast", t("set_plan_saved", { plan: planLabel(p.planId, lang) }));
}

const settingsSchemaFor = (t: T) => z.object({
  maxCasualSpots: z.union([z.literal(""), z.coerce.number().int().min(1).max(200)]),
  bookingLockDays: z.union([z.literal(""), z.coerce.number().int().min(0).max(365)]),
  miniGameRounds: z.union([z.literal(""), z.coerce.number().int().min(1, t("set_err_rounds_min")).max(MAX_ROUNDS, t("set_err_rounds_max", { max: MAX_ROUNDS }))]).optional(),
  // A checkbox: sent as "on" when ticked, absent when not.
  weeklyRecap: z.enum(["on"]).optional(),
});

async function saveSettings(formData: FormData) {
  "use server";
  const { ctx } = await requireFreshAdminActor(PATH, "settings.club_saved", "club_settings");
  const { t } = await adminText();
  const parsed = settingsSchemaFor(t).safeParse(Object.fromEntries(formData));
  if (!parsed.success) back("toastError", parsed.error.issues[0]?.message ?? t("set_err_form"));
  const actor = ctx.kind === "player" ? ctx.player.id : null;
  const spots = parsed.data.maxCasualSpots === "" ? null : parsed.data.maxCasualSpots;
  const lock = parsed.data.bookingLockDays === "" ? null : parsed.data.bookingLockDays;
  await saveClubSetting("max_casual_spots", spots, actor);
  await saveClubSetting("booking_lock_days", lock, actor);
  const rounds = parsed.data.miniGameRounds === "" || parsed.data.miniGameRounds === undefined ? null : parsed.data.miniGameRounds;
  await saveDefaultRounds(rounds, actor);
  // The weekly recap post (build sheet item 2.5): off unless ticked.
  const recap = parsed.data.weeklyRecap === "on";
  await saveClubSetting("weekly_recap", recap, actor);
  await audit(ctx, { action: "settings.club_saved", target: "club_settings", meta: { max_casual_spots: spots, booking_lock_days: lock, mini_game_rounds: rounds, weekly_recap: recap } });
  revalidatePath("/");
  revalidatePath(PATH);
  back("toast", t("set_saved"));
}

const loc = (v: { en?: string; vi?: string } | undefined, k: "en" | "vi") => v?.[k] ?? "";

function PlanForm({ plan, t, lang }: { plan: CmsPricingPlan & { sort: number }; t: T; lang: Lang }) {
  const label = planLabel(plan.planId, lang);
  return (
    <form action={savePlan} style={{ borderTop: "1px solid #eee", paddingTop: 12, marginTop: 12 }}>
      <input type="hidden" name="planId" value={plan.planId} />
      <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>{label}</h3>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
        <TextField label={t("set_f_name_en")} name="nameEn" defaultValue={loc(plan.name, "en")} />
        <TextField label={t("set_f_name_vi")} name="nameVi" defaultValue={loc(plan.name, "vi")} />
        <TextField label={t("set_f_desc_en")} name="descEn" defaultValue={loc(plan.description, "en")} />
        <TextField label={t("set_f_desc_vi")} name="descVi" defaultValue={loc(plan.description, "vi")} />
        <TextField label={t("set_f_period_en")} name="periodEn" defaultValue={loc(plan.periodLabel, "en")} />
        <TextField label={t("set_f_period_vi")} name="periodVi" defaultValue={loc(plan.periodLabel, "vi")} />
        <TextField label={t("set_f_price", { code: clubCurrencyCode() })} name="price" inputMode="decimal" defaultValue={plan.priceNzd ?? ""} placeholder={String(PRICES[plan.planId])} />
        <TextField label={t("set_f_stripe_price")} name="stripePriceId" defaultValue={plan.stripePriceId ?? ""} placeholder="price_…" />
        <TextField label={t("set_f_order")} name="sort" inputMode="numeric" defaultValue={plan.sort} />
        <label style={{ alignSelf: "end" }}><input type="checkbox" name="featured" defaultChecked={Boolean(plan.featured)} /> {t("ph_featured")}</label>
        <TextAreaField label={t("set_f_features_en")} name="featuresEn" rows={5} defaultValue={(plan.features ?? []).map((f) => f.en ?? "").join("\n")} />
        <TextAreaField label={t("set_f_features_vi")} name="featuresVi" rows={5} defaultValue={(plan.features ?? []).map((f) => f.vi ?? "").join("\n")} />
      </div>
      <p style={{ color: "#666", fontSize: 12, margin: "6px 0" }}>{t("set_plan_note")}</p>
      <SubmitButton className={kit.btn} loadingText={t("common_saving")}>{t("set_save_plan", { plan: label })}</SubmitButton>
    </form>
  );
}

export default async function SettingsPage() {
  const { t, lang } = await adminText();
  const plans = await listPricingPlansForAdmin();
  const spots = await loadClubSetting<number>("max_casual_spots");
  const lock = await loadClubSetting<number>("booking_lock_days");
  const rounds = { value: await getDefaultRoundsSetting() };
  const recap = await loadClubSetting<boolean>("weekly_recap");
  return (
    <div className={adminStyles.page}>
      <PageHeader title={t("nav_pricing_settings")} subtitle={t("set_subtitle")} />
      <p>
        <AdminLink href="/admin/settings/modules">{t("set_modules_link")}</AdminLink> {t("set_modules_what")}
      </p>
      {!plans && <Notice>{t("set_no_tables")}</Notice>}
      {plans && (
        <>
          <Section title={t("set_session_title")}>
            <form action={saveSettings} style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
              <TextField label={t("set_f_capacity")} name="maxCasualSpots" inputMode="numeric" defaultValue={spots.value ?? ""} placeholder={String(SESSION_CAPACITY)} />
              <TextField label={t("set_f_lock")} name="bookingLockDays" inputMode="numeric" defaultValue={lock.value ?? ""} />
              <TextField
                label={t("set_f_rounds", { max: MAX_ROUNDS })}
                hint={t("set_f_rounds_hint")}
                name="miniGameRounds"
                type="number"
                min={1}
                max={MAX_ROUNDS}
                inputMode="numeric"
                defaultValue={rounds.value ?? ""}
                placeholder={String(DEFAULT_ROUNDS)}
              />
              <Field label={t("set_f_recap")} hint={t("set_f_recap_hint")}>
                <input type="checkbox" name="weeklyRecap" defaultChecked={recap.value === true} />
              </Field>
              <SubmitButton className={kit.btn} loadingText={t("common_saving")}>{t("set_save")}</SubmitButton>
            </form>
          </Section>
          <Section title={t("set_plans_title")}>
            <div>{plans.map((p) => <PlanForm key={p.planId} plan={p} t={t} lang={lang} />)}</div>
          </Section>
        </>
      )}
    </div>
  );
}
