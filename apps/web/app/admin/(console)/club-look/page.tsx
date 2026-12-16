import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { Field, Notice, PageHeader, Section, TextField, kit } from "@/components/admin/kit";
import { SubmitButton } from "@/components/admin/SubmitButton";
import adminStyles from "@/components/admin/admin.module.css";
import { audit, requireAdminActor } from "@/lib/admin-access";
import { adminText } from "@/lib/admin-lang";
import { LISTING_CITY_MAX, readLookState, setClubListing, setClubLook, type ListingResult, type LookChoice, type LookResult } from "@/lib/club-look";
import { sql } from "@/lib/database";
import { tenantSlugSetting } from "@/lib/tenant-settings";
import type { AdminKey } from "@luvallplay/i18n/admin";
import { LookPicker } from "../platform/clubs/[id]/LookPicker";

// Admin → Look & listing: the club's colours, and whether it is in the app's club finder (Clubs tab, "find a club").
//
// Club owners and admins only (a platform admin counts): adminPathAllowed lets a coach open only the play-day pages, each
// action below checks the sign-in again (requireAdminActor), and lib/club-look.ts checks the role again in SQL, for the club
// this deployment serves. The club is never read from the request. Both forms save into tenants.theme without touching
// the rest of it (logo, cover, fonts, the club's address). No notice goes to anyone (docs/NOTIFICATIONS.md).
// The colour picker is the new-club wizard's own (platform/clubs/[id]/LookPicker): the 12 schemes, or the club's own two colours.

export const dynamic = "force-dynamic";
const PATH = "/admin/club-look";

function back(param: "toast" | "toastError", message: string): never {
  redirect(`${PATH}?${param}=${encodeURIComponent(message)}`);
}

const LOOK_ERRORS: Record<Exclude<LookResult, { ok: true }>["code"], AdminKey> = {
  forbidden: "lk_err_forbidden",
  not_found: "lk_err_generic",
  bad_scheme: "lk_err_colours",
  bad_colours: "lk_err_colours",
};
const LISTING_ERRORS: Record<Exclude<ListingResult, { ok: true }>["code"], AdminKey> = {
  forbidden: "lk_err_forbidden",
  not_found: "lk_err_generic",
  bad_city: "lk_err_city",
  not_listable: "lk_err_not_listable",
};

async function saveLook(formData: FormData) {
  "use server";
  const { ctx } = await requireAdminActor(PATH);
  const { t } = await adminText();
  const club = await readLookState(sql, tenantSlugSetting());
  if (!club) back("toastError", t("lk_err_generic"));
  const scheme = String(formData.get("scheme") ?? "");
  const choice: LookChoice =
    scheme === "own"
      ? { kind: "own", primary: String(formData.get("primary") ?? ""), accent: String(formData.get("accent") ?? "") }
      : { kind: "scheme", scheme };
  const result = await setClubLook(sql, { clubId: club.clubId, actorId: ctx.player.id, choice });
  if (!result.ok) back("toastError", t(LOOK_ERRORS[result.code]));
  await audit(ctx, { action: "club.look_set", target: `club:${club.slug}`, meta: { scheme: choice.kind === "scheme" ? choice.scheme : "own" } });
  revalidatePath(PATH);
  back("toast", t("lk_look_saved"));
}

async function saveListing(formData: FormData) {
  "use server";
  const { ctx } = await requireAdminActor(PATH);
  const { t } = await adminText();
  const club = await readLookState(sql, tenantSlugSetting());
  if (!club) back("toastError", t("lk_err_generic"));
  // A checkbox: sent as "on" when ticked, absent when not.
  const listed = formData.get("listed") === "on";
  const result = await setClubListing(sql, { clubId: club.clubId, actorId: ctx.player.id, listed, city: String(formData.get("city") ?? "") });
  if (!result.ok) back("toastError", t(LISTING_ERRORS[result.code]));
  await audit(ctx, { action: "club.listing_set", target: `club:${club.slug}`, meta: { listed } });
  revalidatePath(PATH);
  back("toast", t(listed ? "lk_listing_saved_on" : "lk_listing_saved_off"));
}

export default async function ClubLookPage() {
  const { t, lang } = await adminText();
  const club = await readLookState(sql, tenantSlugSetting());
  if (!club) {
    return (
      <div className={adminStyles.page}>
        <PageHeader title={t("lk_title")} subtitle={t("lk_subtitle")} />
        <Notice tone="error">{t("lk_err_generic")}</Notice>
      </div>
    );
  }
  // A private or inactive club is never listed (lib/app-club-directory.ts); one already listed can still be taken out.
  const blocked: AdminKey | null = club.private ? "lk_private_note" : club.status !== "active" ? "lk_inactive_note" : null;
  const locked = blocked !== null && !club.listed;
  return (
    <div className={adminStyles.page}>
      <PageHeader title={t("lk_title")} subtitle={t("lk_subtitle")} />
      <Section title={t("lk_colours_title")}>
        <p className={kit.sub}>{t("lk_colours_hint")}</p>
        <form action={saveLook}>
          <LookPicker lang={lang} scheme={club.scheme === "own" ? null : club.scheme} primary={club.primary} accent={club.accent} clubName={club.name} logoUrl={club.logoUrl} disabled={false} />
          <div className={kit.rowActions}>
            <SubmitButton className={kit.btn} loadingText={t("common_saving")}>{t("lk_save_look")}</SubmitButton>
          </div>
        </form>
      </Section>
      <Section title={t("lk_listing_title")}>
        <p className={kit.sub}>{t("lk_listing_hint")}</p>
        {blocked && <Notice>{t(blocked)}</Notice>}
        <form action={saveListing} className={kit.formGrid}>
          <Field label={t("lk_f_listed")}>
            <input type="checkbox" name="listed" defaultChecked={club.listed} disabled={locked} />
          </Field>
          <TextField label={t("lk_f_city")} hint={t("lk_f_city_hint")} name="city" defaultValue={club.city} maxLength={LISTING_CITY_MAX} autoComplete="off" disabled={locked} />
          <SubmitButton className={kit.btn} loadingText={t("common_saving")} disabled={locked}>{t("lk_save_listing")}</SubmitButton>
        </form>
        <p className={kit.sub}>{club.hasPlace ? t("lk_place_set") : t("lk_place_missing")}</p>
      </Section>
    </div>
  );
}
