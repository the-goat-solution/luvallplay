import { adminText } from "@/lib/admin-lang";
import { AdminLink } from "@/components/admin/AdminLink";
import { EmptyState, PageHeader, kit } from "@/components/admin/kit";
import adminStyles from "@/components/admin/admin.module.css";

// The 404 page, inside the admin frame (W7 7.1): a page that isn't there, or
// a record that doesn't exist (notFound() in a page), keeps the menu, the
// club's colours and the person's language. An unknown address under /admin
// reaches it through [...missing]/page.tsx.

export default async function AdminNotFound() {
  const { t } = await adminText();
  return (
    <div className={adminStyles.page}>
      <PageHeader title={t("err404_title")} />
      <EmptyState>{t("err404_body")}</EmptyState>
      <p>
        <AdminLink href="/admin" className={kit.btn}>
          {t("err_back_to_today")}
        </AdminLink>
      </p>
    </div>
  );
}
