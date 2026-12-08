import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { Badge, Notice, PageHeader, Section, kit } from "@/components/admin/kit";
import { SubmitButton } from "@/components/admin/SubmitButton";
import adminStyles from "@/components/admin/admin.module.css";
import { audit, currentAdmin, db } from "@/lib/admin-access";
import { requireFreshAdminActor } from "@/lib/admin-step-up";
import { juniorsAvailability, juniorsState, switchJuniorsOff, switchJuniorsOn } from "@/lib/juniors/module";
import { SAFEGUARDING_POLICY, SAFEGUARDING_POLICY_VERSION } from "@/lib/juniors/safeguarding-policy";
import { formatNz } from "@/components/admin/ui";
import { adminText } from "@/lib/admin-lang";


// Admin → Juniors → Set up (build plan §6.8; Phase 3b step 2).
//
// Where a club's owner switches Juniors on: they read the safeguarding
// policy, tick that the club acknowledges it, and need a sign-in code from
// the last few minutes. The rules are in lib/juniors/module.ts.
//
// The page is served while Juniors is off (packages/modules/src/routes.ts),
// and doesn't exist at all while Juniors is hidden platform-wide: that is
// every production deployment during Phase 3b.

export const dynamic = "force-dynamic";

const PATH = "/admin/juniors/setup";

function back(kind: "toast" | "toastError", message: string): never {
  revalidatePath(PATH);
  revalidatePath("/", "layout");
  redirect(`${PATH}?${kind}=${encodeURIComponent(message)}`);
}

async function switchOn(formData: FormData) {
  "use server";
  if (juniorsAvailability() === "hidden") notFound();
  const { ctx } = await requireFreshAdminActor(PATH, "juniors.switch_on");
  const { t } = await adminText();
  let message: string;
  try {
    const result = await switchJuniorsOn(db, {
      actor: { playerId: ctx.player.id, access: ctx.access, signedInAt: ctx.signedInAt },
      acknowledged: formData.get("acknowledged") === "1",
      policyVersion: String(formData.get("policyVersion") ?? ""),
    });
    if (!result.ok) {
      // A new code, then straight back here.
      if (result.code === "step_up") redirect(`/login?stepup=1&next=${encodeURIComponent(PATH)}`);
      await audit(ctx, { action: "juniors.switch_on.refused", target: "juniors", meta: { reason: result.code } });
      back("toastError", result.reason);
    }
    // Only what was agreed to and by whom: never anything about a child.
    if (result.changed) await audit(ctx, { action: "juniors.switch_on", target: "juniors", meta: { policyVersion: SAFEGUARDING_POLICY_VERSION } });
    message = result.changed ? t("jr_now_on") : t("mod_no_change");
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) throw err; // redirect()
    console.error("[admin] switching Juniors on failed:", err);
    back("toastError", t("adm_err_generic"));
  }
  back("toast", message);
}

async function switchOff() {
  "use server";
  if (juniorsAvailability() === "hidden") notFound();
  const { ctx } = await requireFreshAdminActor(PATH, "juniors.switch_off");
  const { t } = await adminText();
  let message: string;
  try {
    const result = await switchJuniorsOff(db, { playerId: ctx.player.id, access: ctx.access });
    if (!result.ok) back("toastError", result.reason);
    if (result.changed) await audit(ctx, { action: "juniors.switch_off", target: "juniors" });
    message = result.changed ? t("jr_now_off") : t("mod_no_change");
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) throw err; // redirect()
    console.error("[admin] switching Juniors off failed:", err);
    back("toastError", t("adm_err_generic"));
  }
  back("toast", message);
}

export default async function JuniorsSetupPage() {
  if (juniorsAvailability() === "hidden") notFound();
  const { t, lang } = await adminText();
  const ctx = await currentAdmin();
  const isOwner = ctx?.kind === "player" && ctx.access.role === "owner";
  const canSwitchOff = isOwner || (ctx?.kind === "player" && ctx.access.platformAdmin);
  const state = await juniorsState(db).catch(() => null);
  const mustAcknowledge = state !== null && (!state.on || state.policyOutOfDate);

  return (
    <div className={adminStyles.page}>
      <PageHeader
        title={t("nav_juniors")}
        subtitle={t("jr_setup_sub")}
      >
        {state && <Badge tone={state.on ? "good" : "default"}>{state.on ? t("mod_on") : t("mod_off")}</Badge>}
      </PageHeader>

      {!state && <Notice tone="error">{t("jr_setup_unreadable")}</Notice>}
      {state && !isOwner && <Notice>{t("jr_setup_owner_only")}</Notice>}
      {state?.on && state.acknowledgement && (
        <Notice>
          {t("jr_setup_acked", { version: state.acknowledgement.version, date: formatNz(state.acknowledgement.at) })}
          {state.policyOutOfDate ? ` ${t("jr_setup_changed")}` : ""}
        </Notice>
      )}

      <Section title={t("jr_setup_policy", { version: SAFEGUARDING_POLICY_VERSION })} id="safeguarding">
        <p>{t("jr_setup_by_switching")}</p>
        <ol style={{ display: "grid", gap: 8, paddingLeft: 20 }}>
          {SAFEGUARDING_POLICY.map((p) => (
            <li key={p.id}>{p[lang]}</li>
          ))}
        </ol>
        <p>
          <small>{t("jr_not_legal_setup")}</small>
        </p>

        {state && isOwner && mustAcknowledge && (
          <form action={switchOn} style={{ display: "grid", gap: 12, marginTop: 12 }}>
            <input type="hidden" name="policyVersion" value={SAFEGUARDING_POLICY_VERSION} />
            <label style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
              <input type="checkbox" name="acknowledged" value="1" required />
              <span>{t("jr_setup_ack")}</span>
            </label>
            <p>
              <small>{t("jr_new_code")}</small>
            </p>
            <div>
              <SubmitButton loadingText={t("common_saving")} className={kit.btn}>
                {state.on ? t("jr_setup_ack_btn") : t("jr_setup_on_btn")}
              </SubmitButton>
            </div>
          </form>
        )}
      </Section>

      {state?.enabled && canSwitchOff && (
        <Section title={t("jr_setup_off_title")} id="switch-off">
          <p>{t("jr_setup_off_body")}</p>
          <form action={switchOff}>
            <SubmitButton loadingText={t("common_saving")} className={kit.btn} confirmMessage={t("jr_setup_off_confirm")}>
              {t("jr_setup_off_btn")}
            </SubmitButton>
          </form>
        </Section>
      )}
    </div>
  );
}
