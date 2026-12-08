import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ConfirmButton, DataTable, PageHeader, Section, Toolbar, kit } from "@/components/admin/kit";
import { SubmitButton } from "@/components/admin/SubmitButton";
import adminStyles from "@/components/admin/admin.module.css";
import { currentAdmin, db } from "@/lib/admin-access";
import { requireFreshAdminActor } from "@/lib/admin-step-up";
import { RoleError, listAdmins, normalizeEmail, setPlatformAdmin } from "@/lib/admin-roles";
import { formatNz } from "@/components/admin/ui";
import { adminText } from "@/lib/admin-lang";

// Platform → Admins: Luvallplay staff, who have admin rights for every club.
// Only platform admins see this page (lib/admin-roles.ts adminPathAllowed).
// Accounts only (no invites): the person signs in once first.

export const dynamic = "force-dynamic";

const PATH = "/admin/platform/admins";

function back(kind: "toast" | "toastError", message: string): never {
  revalidatePath(PATH);
  redirect(`${PATH}?${kind}=${encodeURIComponent(message)}`);
}

async function addPlatformAdmin(formData: FormData) {
  "use server";
  // Platform grants need a code entered in the last five minutes (H8).
  const { actor } = await requireFreshAdminActor(PATH, "platform.granted");
  const { t } = await adminText();
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const { rows } = await db.query(`SELECT id FROM players WHERE email = $1 AND deleted_at IS NULL;`, [email]);
  if (!rows[0]) back("toastError", t("pa_err_no_account"));
  let added = false;
  try {
    added = await setPlatformAdmin(db, actor, Number(rows[0].id), true);
  } catch (err) {
    back(
      "toastError",
      err instanceof RoleError && err.code === "forbidden"
        ? t("pa_err_forbidden")
        : err instanceof RoleError && err.code === "review_account"
          ? t("pa_err_review")
          : t("pa_err_generic"),
    );
  }
  back("toast", t(added ? "pa_now" : "pa_already", { email }));
}

async function removePlatformAdmin(formData: FormData) {
  "use server";
  const playerId = Number(formData.get("playerId"));
  const { actor } = await requireFreshAdminActor(PATH, "platform.removed", `player:${playerId}`);
  const { t } = await adminText();
  try {
    await setPlatformAdmin(db, actor, playerId, false);
  } catch (err) {
    const msg =
      err instanceof RoleError
        ? err.code === "self"
          ? t("pa_err_self")
          : err.code === "last_owner"
            ? t("pa_err_last")
            : t("pa_err_forbidden")
        : t("pa_err_generic");
    back("toastError", msg);
  }
  back("toast", t("pa_removed"));
}

export default async function PlatformAdminsPage() {
  const { t } = await adminText();
  const ctx = await currentAdmin();
  const me = ctx?.kind === "player" ? ctx.player.id : null;
  const platform = (await listAdmins(db)).admins.filter((a) => a.platformAdmin);
  return (
    <div className={adminStyles.page}>
      <PageHeader title={t("nav_platform_staff")} subtitle={t("pa_subtitle")} />
      <Section title={t("pa_add_title")} id="add">
        <form action={addPlatformAdmin}>
          <Toolbar>
            <label className={kit.field}>
              {t("pa_email_label")}
              <input className={kit.input} type="email" name="email" required autoComplete="off" style={{ minWidth: 240 }} />
            </label>
            <SubmitButton loadingText={t("adm_adding")} className={kit.btn}>
              {t("adm_add")}
            </SubmitButton>
          </Toolbar>
        </form>
      </Section>
      <Section title={t("pa_list", { n: platform.length })} id="list">
        <DataTable
          rows={platform}
          rowKey={(a) => a.playerId}
          empty={t("pa_none")}
          columns={[
            { key: "name", label: t("adm_col_name"), render: (a) => <strong>{a.name || "—"}</strong> },
            { key: "email", label: t("adm_col_email"), render: (a) => a.email },
            { key: "since", label: t("adm_col_since"), render: (a) => (a.grantedAt ? formatNz(a.grantedAt) : "—") },
            {
              key: "x",
              label: "",
              render: (a) =>
                a.playerId === me || platform.length <= 1 ? (
                  <span className={kit.muted}>{a.playerId === me ? t("pa_you") : t("pa_last")}</span>
                ) : (
                  <form action={removePlatformAdmin}>
                    <input type="hidden" name="playerId" value={a.playerId} />
                    <ConfirmButton confirm={t("pa_remove_confirm", { name: a.name || a.email })}>{t("play_remove")}</ConfirmButton>
                  </form>
                ),
            },
          ]}
        />
      </Section>
    </div>
  );
}
