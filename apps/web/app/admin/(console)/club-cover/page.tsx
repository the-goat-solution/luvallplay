import { Notice, PageHeader, Section } from "@/components/admin/kit";
import adminStyles from "@/components/admin/admin.module.css";
import { db } from "@/lib/admin-access";
import { adminText } from "@/lib/admin-lang";
import { readCoverState } from "@/lib/club-cover";
import { tenantSlugSetting } from "@/lib/tenant-settings";
import { CoverForm } from "./CoverForm";

// Admin → Club cover (build sheet C3): the picture across the top of the club's page in the players' app.
//
// Club owners and admins only (a platform admin counts): adminPathAllowed lets a coach open only the play-day pages,
// and the route this page posts to (app/api/admin/club-cover) checks the role again on the server, in SQL, for the
// club this deployment serves. The players' app only displays the cover; it has no way to set it.
// No notice goes to anyone when the cover changes (docs/NOTIFICATIONS.md): it only changes a picture other people see.

export const dynamic = "force-dynamic";

export default async function ClubCoverPage() {
  const { t } = await adminText();
  const { rows } = await db.query(`SELECT id FROM tenants WHERE slug = $1`, [tenantSlugSetting()]);
  const clubId = Number(rows[0]?.id);
  const state = Number.isSafeInteger(clubId) ? await readCoverState(db, clubId) : { current: null, lastRefused: null };
  return (
    <div className={adminStyles.page}>
      <PageHeader title={t("cvr_title")} subtitle={t("cvr_subtitle")} />
      {state.lastRefused && <Notice tone="warn">{t(state.lastRefused.status === "rejected" ? "cvr_last_rejected" : "cvr_last_not_checked")}</Notice>}
      <Section title={t("cvr_current")}>
        <CoverForm current={state.current ? { url: state.current.url, alt: state.current.alt } : null} />
      </Section>
    </div>
  );
}
