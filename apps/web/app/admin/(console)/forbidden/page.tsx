import { adminText } from "@/lib/admin-lang";
import { navLabel } from "@luvallplay/i18n/admin";
import { AdminLink } from "@/components/admin/AdminLink";
import { EmptyState, PageHeader, kit } from "@/components/admin/kit";
import adminStyles from "@/components/admin/admin.module.css";

// The 403 page, inside the admin frame (W7 7.1). proxy.ts serves it with a 403
// status, in place, to a signed-in person whose account has no access to the
// page they asked for. Nothing here is the club's by name: the frame shows it.

export const dynamic = "force-dynamic";

export default async function ForbiddenPage() {
  const { t, lang } = await adminText();
  const where = `${navLabel(lang, "Club", true)} → ${navLabel(lang, "Admins")}`;
  return (
    <div className={adminStyles.page}>
      <PageHeader title={t("err403_title")} />
      <EmptyState>{t("err403_body", { where })}</EmptyState>
      <p>
        <AdminLink href="/profile" className={kit.btn}>
          {t("shell_my_profile")}
        </AdminLink>
      </p>
    </div>
  );
}
