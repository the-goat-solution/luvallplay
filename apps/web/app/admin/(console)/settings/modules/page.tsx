import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { MODULES, type ModuleGroup } from "@luvallplay/modules";
import { canManageAdmins } from "@luvallplay/auth";
import { Badge, Notice, PageHeader, Section, kit } from "@/components/admin/kit";
import { SubmitButton } from "@/components/admin/SubmitButton";
import adminStyles from "@/components/admin/admin.module.css";
import { currentAdmin, db } from "@/lib/admin-access";
import { requireFreshAdminActor } from "@/lib/admin-step-up";
import { recordAdminAction, type AuditOutcome } from "@/lib/admin-audit";
import { listClubModules, setClubModule, setModuleLock, type ModuleRow } from "@/lib/club-modules";
import { adminText } from "@/lib/admin-lang";
import type { AdminKey } from "@luvallplay/i18n/admin";

// Admin → Settings → Modules (build plan §6.2.3; Phase 3 step 5).
//
// The minimal switch: every module, whether it is on, and a button. Club
// owners and platform admins change them; other admins can see the list.
// The rules live in the registry (lib/club-modules.ts → canTurnOn /
// canTurnOff): the core never switches, a needed module comes first, a
// module others depend on stays, and a platform lock holds for owners.
// Switching a module off hides it and keeps its data. Every change is in the
// audit log with its outcome ("module.switch", "module.lock").
// Luvallplay staff (platform admins) can also lock a module on or off for the
// club, with a reason the owners see, and unlock it.
// The setup wizard and presets are Phase 6.

export const dynamic = "force-dynamic";

const PATH = "/admin/settings/modules";

const GROUP_TITLE: Record<ModuleGroup, AdminKey> = {
  core: "mod_group_core",
  run: "mod_group_run",
  money: "mod_group_money",
  engage: "mod_group_engage",
  global: "mod_group_global",
};
const GROUP_ORDER: ModuleGroup[] = ["core", "run", "money", "engage", "global"];

function back(kind: "toast" | "toastError", message: string): never {
  revalidatePath(PATH);
  // The site's sections, tabs and menus follow the switches: refresh every page.
  revalidatePath("/", "layout");
  redirect(`${PATH}?${kind}=${encodeURIComponent(message)}`);
}

async function switchModule(formData: FormData) {
  "use server";
  const moduleId = String(formData.get("moduleId") ?? "");
  // A sensitive action: needs a code entered in the last five minutes (H8).
  const { ctx } = await requireFreshAdminActor(PATH, "module.switch", `module:${moduleId}`);
  const { t, lang } = await adminText();
  if (!canManageAdmins(ctx.access)) back("toastError", t("mod_err_owners"));
  const on = formData.get("on") === "1";
  const name = MODULES.find((m) => m.id === moduleId)?.name[lang] ?? moduleId;
  // The switch's own audit row, with what happened (the proxy's row only says someone tried).
  const record = (outcome: AuditOutcome, extra: { reason?: string; changed?: boolean } = {}) =>
    recordAdminAction(ctx, { action: "module.switch", target: `module:${moduleId}`, outcome, reason: extra.reason, meta: { on, ...(extra.changed === undefined ? {} : { changed: extra.changed }) } });
  let message: string;
  try {
    const result = await setClubModule(db, {
      moduleId,
      on,
      actor: ctx.access.platformAdmin ? "platform-admin" : "owner",
      actorPlayerId: ctx.player.id,
    });
    if (!result.ok) {
      await record("refused", { reason: result.reason });
      back("toastError", result.reason);
    }
    await record("ok", { changed: result.changed });
    message = result.changed ? t(on ? "mod_now_on" : "mod_now_off", { name }) : t("mod_no_change");
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) throw err; // redirect()
    console.error("[admin] module switch failed:", err);
    await record("failed");
    back("toastError", t("adm_err_generic"));
  }
  back("toast", message);
}

// Luvallplay staff only: lock a module on or off for the club, or unlock it.
async function lockModule(formData: FormData) {
  "use server";
  const moduleId = String(formData.get("moduleId") ?? "");
  const { ctx } = await requireFreshAdminActor(PATH, "module.lock", `module:${moduleId}`);
  const { t, lang } = await adminText();
  if (!ctx.access.platformAdmin) back("toastError", t("mod_err_staff"));
  const raw = String(formData.get("lock") ?? "");
  const lock = raw === "on" || raw === "off" ? raw : null;
  const name = MODULES.find((m) => m.id === moduleId)?.name[lang] ?? moduleId;
  const record = (outcome: AuditOutcome, extra: { reason?: string; changed?: boolean } = {}) =>
    recordAdminAction(ctx, { action: "module.lock", target: `module:${moduleId}`, outcome, reason: extra.reason, meta: { lock: lock ?? "unlocked", ...(extra.changed === undefined ? {} : { changed: extra.changed }) } });
  let message: string;
  try {
    const result = await setModuleLock(db, { moduleId, lock, reason: String(formData.get("reason") ?? ""), actor: "platform-admin", actorPlayerId: ctx.player.id });
    if (!result.ok) {
      await record("refused", { reason: result.reason });
      back("toastError", result.reason);
    }
    await record("ok", { changed: result.changed });
    message = !result.changed ? t("mod_no_change") : lock ? t(lock === "on" ? "mod_locked_on" : "mod_locked_off", { name }) : t("mod_unlocked", { name });
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) throw err; // redirect()
    console.error("[admin] module lock failed:", err);
    await record("failed");
    back("toastError", t("adm_err_generic"));
  }
  back("toast", message);
}

export default async function ModulesPage() {
  const { t, lang } = await adminText();
  const ctx = await currentAdmin();
  const canSwitch = ctx?.kind === "player" && canManageAdmins(ctx.access);
  const isStaff = ctx?.kind === "player" && ctx.access.platformAdmin;
  const rows = await listClubModules(db).catch(() => null);
  const state = new Map<string, ModuleRow>((rows ?? []).map((r) => [r.id, r]));

  return (
    <div className={adminStyles.page}>
      <PageHeader
        title={t("mod_title")}
        subtitle={t("mod_subtitle")}
      />
      {!rows && <Notice>{t("mod_unreadable")}</Notice>}
      {rows && !canSwitch && <Notice>{t("mod_readonly")}</Notice>}

      {GROUP_ORDER.map((group) => {
        // A module the platform keeps hidden isn't offered to clubs yet.
        const modules = MODULES.filter((m) => m.group === group && m.availability !== "hidden");
        if (modules.length === 0) return null;
        return (
          <Section key={group} title={t(GROUP_TITLE[group])}>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
              {modules.map((m) => {
                const s = state.get(m.id);
                const on = m.core ? true : (s?.enabled ?? true);
                const lockedForMe = Boolean(s?.locked) && !isStaff;
                return (
                  <li key={m.id} style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
                    <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <strong>{m.name[lang]}</strong>
                      <Badge tone={on ? "good" : "default"}>{on ? t("mod_on") : t("mod_off")}</Badge>
                      {s?.locked && <Badge>{t("mod_locked_by")}{s.lockReason ? `: ${s.lockReason}` : ""}</Badge>}
                      {m.requires?.length ? <small>{t("mod_needs", { list: m.requires.map((d) => MODULES.find((x) => x.id === d)?.name[lang] ?? d).join(", ") })}</small> : null}
                    </span>
                    {rows && isStaff && !m.core && (
                      <form action={lockModule} style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                        <input type="hidden" name="moduleId" value={m.id} />
                        {s?.locked ? (
                          <input type="hidden" name="lock" value="" />
                        ) : (
                          <>
                            <select name="lock" defaultValue="off" aria-label={t("mod_lock_aria", { name: m.name[lang] })} className={kit.input}>
                              <option value="off">{t("mod_lock_off")}</option>
                              <option value="on">{t("mod_lock_on")}</option>
                            </select>
                            <input name="reason" placeholder={t("mod_lock_why")} maxLength={200} required className={kit.input} />
                          </>
                        )}
                        <SubmitButton loadingText={t("common_saving")} className={kit.btn}>
                          {s?.locked ? t("mod_unlock") : t("mod_lock")}
                        </SubmitButton>
                      </form>
                    )}
                    {rows && canSwitch && !m.core && !lockedForMe && (
                      <form action={switchModule}>
                        <input type="hidden" name="moduleId" value={m.id} />
                        <input type="hidden" name="on" value={on ? "0" : "1"} />
                        <SubmitButton loadingText={t("common_saving")} className={kit.btn}>
                          {on ? t("mod_switch_off") : t("mod_switch_on")}
                        </SubmitButton>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          </Section>
        );
      })}
    </div>
  );
}
