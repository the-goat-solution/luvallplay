import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { AdminLink } from "@/components/admin/AdminLink";
import { SubmitButton } from "@/components/admin/SubmitButton";
import adminStyles from "@/components/admin/admin.module.css";
import { formatNz } from "@/components/admin/ui";
import { Badge, EmptyState, Notice, PageHeader, Tabs, kit } from "@/components/admin/kit";
import { attentionCount } from "@/lib/admin-attention";
import { recordAdminAction } from "@/lib/admin-audit";
import { requireFreshAdminActor } from "@/lib/admin-step-up";
import { adminText } from "@/lib/admin-lang";
import type { AdminKey } from "@luvallplay/i18n/admin";
import {
  adminSetFeatured,
  adminSetPhotoStatus,
  listPhotosForAdmin,
  photoStorageBytes,
  type PhotoPurpose,
  type PhotoStatus,
} from "@/lib/photos-db";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "review", label: "ph_tab_review" },
  { key: "approved", label: "ph_tab_approved" },
  { key: "hidden", label: "ph_tab_hidden" },
  { key: "blocked", label: "ph_tab_blocked" },
] as const satisfies readonly { key: string; label: AdminKey }[];
type Tab = (typeof TABS)[number]["key"];

// Free Hobby allowance for Vercel Blob; switch to Cloudflare R2 past ~700 MB
// (System check has the details).
const STORAGE_FREE_BYTES = 1024 * 1024 * 1024;

const LIKELIHOOD: Record<string, AdminKey> = {
  VERY_UNLIKELY: "ph_lk_very_unlikely",
  UNLIKELY: "ph_lk_unlikely",
  POSSIBLE: "ph_lk_possible",
  LIKELY: "ph_lk_likely",
  VERY_LIKELY: "ph_lk_very_likely",
  UNKNOWN: "ph_lk_unknown",
};
const CHECK_LABEL: Record<string, AdminKey> = { adult: "ph_chk_adult", racy: "ph_chk_racy", violence: "ph_chk_violence" };
// A photo uploaded for a post or a listing is reviewed here and never joins the Gallery.
const PURPOSE_LABEL: Record<Exclude<PhotoPurpose, "gallery">, AdminKey> = { social: "ph_for_post", market: "ph_for_listing" };

const STATUSES: readonly PhotoStatus[] = ["approved", "hidden", "rejected"];

async function setStatus(id: number, status: PhotoStatus, tab: Tab) {
  "use server";
  // The id, the status and the tab come from the form's bound arguments: a person can send any. Only a whole
  // number and a known status are written to the audit log, and the photo must be this club's
  // (adminSetPhotoStatus checks it on the row it changes); what it is for comes from that row.
  const photoId = Number.isSafeInteger(id) && id > 0 ? id : 0;
  const to = STATUSES.includes(status) ? status : null;
  const { ctx } = await requireFreshAdminActor("/admin/photos", "photos.status", `photo:${photoId}`);
  const { t } = await adminText();
  const back = (TABS.map((t) => t.key) as string[]).includes(tab) ? tab : "review";
  const changed = photoId && to ? await adminSetPhotoStatus(photoId, to) : null;
  if (!changed || !to) {
    await recordAdminAction(ctx, { action: "photos.status", target: `photo:${photoId}`, outcome: "refused", reason: "not this club's photo", meta: { id: photoId, status: to ?? "invalid" } });
    redirect(`/admin/photos?tab=${back}&toastError=${encodeURIComponent(t("ph_err_not_club"))}`);
  }
  await recordAdminAction(ctx, { action: "photos.status", target: `photo:${photoId}`, outcome: "ok", meta: { id: photoId, status: to } });
  const purpose: PhotoPurpose = changed.purpose;
  revalidatePath("/admin/photos");
  if (purpose === "gallery") {
    revalidatePath("/");
    revalidatePath("/gallery");
  }
  const label = t(
    purpose === "gallery"
      ? to === "approved" ? "ph_done_gal_approved" : to === "rejected" ? "ph_done_blocked" : "ph_done_gal_hidden"
      : to === "approved" ? "ph_done_approved" : to === "rejected" ? "ph_done_blocked" : "ph_done_hidden",
  );
  redirect(`/admin/photos?tab=${back}&toast=${encodeURIComponent(label)}`);
}

async function feature(id: number, on: boolean, tab: Tab) {
  "use server";
  await adminSetFeatured(id, on);
  revalidatePath("/");
  const { t } = await adminText();
  redirect(`/admin/photos?tab=${tab}&toast=${encodeURIComponent(t(on ? "ph_done_featured" : "ph_done_unfeatured"))}`);
}

function mb(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(bytes > 100 * 1024 * 1024 ? 0 : 1)} MB`;
}

export default async function PhotosAdminPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab: rawTab } = await searchParams;
  const { t } = await adminText();
  const tab: Tab = (TABS.map((t) => t.key) as string[]).includes(rawTab ?? "") ? (rawTab as Tab) : "review";
  if (!process.env.POSTGRES_URL) {
    return (
      <div className={adminStyles.page}>
        <PageHeader title={t("nav_photos")} />
        <EmptyState>{t("play_no_db")}</EmptyState>
      </div>
    );
  }
  const [photos, used, toReview] = await Promise.all([listPhotosForAdmin(tab), photoStorageBytes(), attentionCount("photos")]);
  const pct = Math.round((used / STORAGE_FREE_BYTES) * 100);
  const EMPTY: Record<Tab, string> = {
    review: t("ph_empty_review"),
    approved: t("ph_empty_approved"),
    hidden: t("ph_empty_hidden"),
    blocked: t("ph_empty_blocked"),
  };

  return (
    <div className={adminStyles.page}>
      <PageHeader
        title={t("nav_photos")}
        subtitle={t("ph_subtitle")}
      />
      {pct > 70 && (
        <Notice>
          {t("ph_storage_a", { pct, used: mb(used) })}
          <AdminLink href="/admin/setup">{t("nav_system_check")}</AdminLink>
          {t("ph_storage_b")}
        </Notice>
      )}

      <Tabs
        label={t("nav_photos")}
        current={tab}
        items={TABS.map((tb) => ({ key: tb.key, label: t(tb.label), href: `/admin/photos?tab=${tb.key}`, count: tb.key === "review" ? toReview : undefined }))}
      />
      <p className={kit.muted} style={{ fontSize: 13, marginTop: -6 }}>
        <strong>{t("ph_tab_hidden")}</strong>: {t("ph_note_hidden")} <strong>{t("ph_tab_blocked")}</strong>: {t("ph_note_blocked")}
      </p>

      {photos.length === 0 ? (
        <EmptyState>{EMPTY[tab]}</EmptyState>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 14 }}>
          {photos.map((ph) => {
            const checks = ph.safesearch ? Object.entries(ph.safesearch).filter(([k]) => k in CHECK_LABEL) : [];
            return (
              <div key={ph.id} className={kit.section} style={{ padding: 10, marginBottom: 0 }}>
                <a href={ph.displayUrl} target="_blank" rel="noopener">
                  <img
                    src={ph.thumbUrl}
                    alt={ph.caption ?? ""}
                    loading="lazy"
                    style={{
                      width: "100%",
                      aspectRatio: "1 / 1",
                      objectFit: "cover",
                      borderRadius: 6,
                      // Blocked photos are blurred until you choose to open them.
                      filter: ph.status === "rejected" ? "blur(18px)" : undefined,
                    }}
                  />
                </a>
                <div style={{ fontSize: 13, marginTop: 8 }}>
                  <strong>{ph.playerName}</strong> {ph.featured && <Badge tone="warn">{t("ph_featured")}</Badge>}
                  {ph.purpose !== "gallery" && <Badge>{t(PURPOSE_LABEL[ph.purpose])}</Badge>}
                  <span className={kit.sub}>{formatNz(ph.createdAt, true)}</span>
                  {ph.caption && <div style={{ color: "#555", marginTop: 4 }}>&ldquo;{ph.caption}&rdquo;</div>}
                  {checks.length > 0 && (
                    <details style={{ marginTop: 4 }}>
                      <summary className={kit.muted} style={{ cursor: "pointer" }}>
                        {t("ph_why")}
                      </summary>
                      <div className={kit.muted} style={{ marginTop: 4 }}>
                        {t("ph_safety")}{" "}
                        {checks.map(([k, v]) => `${t(CHECK_LABEL[k])} ${LIKELIHOOD[String(v)] ? t(LIKELIHOOD[String(v)]) : String(v).toLowerCase()}`).join(" · ")}
                      </div>
                    </details>
                  )}
                </div>
                <div className={kit.rowActions} style={{ marginTop: 8 }}>
                  {ph.status !== "approved" && (
                    <form action={setStatus.bind(null, ph.id, "approved", tab)}>
                      <SubmitButton
                        className={kit.btn}
                        loadingText={t("common_saving")}
                        confirmMessage={
                          ph.status !== "rejected"
                            ? undefined
                            : ph.purpose === "gallery"
                              ? t("ph_confirm_blocked_gal")
                              : t("ph_confirm_blocked_other")
                        }
                      >
                        {t("ph_approve")}
                      </SubmitButton>
                    </form>
                  )}
                  {ph.status === "approved" && (
                    <>
                      {ph.purpose === "gallery" && (
                        <form action={feature.bind(null, ph.id, !ph.featured, tab)}>
                          <SubmitButton className={kit.btnSecondary} loadingText={t("common_saving")}>
                            {ph.featured ? t("ph_unfeature") : t("ph_feature")}
                          </SubmitButton>
                        </form>
                      )}
                      <form action={setStatus.bind(null, ph.id, "hidden", tab)}>
                        <SubmitButton
                          className={kit.btnSecondary}
                          loadingText={t("common_saving")}
                          confirmMessage={ph.purpose === "gallery" ? t("ph_confirm_hide_gal") : t("ph_confirm_hide_other")}
                        >
                          {t("ph_hide")}
                        </SubmitButton>
                      </form>
                    </>
                  )}
                  {ph.status !== "rejected" && (
                    <form action={setStatus.bind(null, ph.id, "rejected", tab)}>
                      <SubmitButton className={kit.btnDanger} loadingText={t("common_saving")} confirmMessage={t("ph_confirm_block")}>
                        {t("ph_block")}
                      </SubmitButton>
                    </form>
                  )}
                  <AdminLink
                    href={`/admin/inbox?to=${encodeURIComponent(ph.playerEmail)}&subject=${encodeURIComponent(t("ph_msg_subject"))}#new`}
                    className={kit.btnSecondary}
                  >
                    {t("ph_msg_uploader")}
                  </AdminLink>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
