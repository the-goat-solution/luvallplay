import type { Lang } from "@luvallplay/i18n";
import { RUNNABLE_FORMATS, type RotationFormat } from "@luvallplay/core/rotation";
import { rt, type RotationKey } from "@luvallplay/i18n/rotation";
import { Field, SelectField, TextField, kit } from "@/components/admin/kit";
import { SubmitButton } from "@/components/admin/SubmitButton";
import { planNight } from "./actions";
import styles from "./rotation.module.css";

/** What a draft already holds, to plan it again. */
export type PlanDraft = { id: number; format: RotationFormat; title: string; playedOn: string; courts: number; pointsPerMatch: number; rounds: number; playerIds: number[] };

/**
 * The form that plans a night (and plans a draft again when `draft` is given).
 * No JavaScript of its own: the players are a list of checkboxes, the action is
 * a server action. Whatever is wrong comes back as a toast.
 */
export function PlanForm({ lang, members, today, draft }: { lang: Lang; members: { id: number; name: string }[]; today: string; draft?: PlanDraft }) {
  const t = (key: RotationKey, vars?: Record<string, string | number>) => rt(lang, key, vars);
  const picked = new Set(draft?.playerIds ?? []);
  return (
    <form action={planNight} className={styles.plan}>
      {draft && <input type="hidden" name="id" value={draft.id} />}
      <div className={kit.formGrid}>
        <SelectField
          label={t("a_format")}
          hint={t("a_format_hint")}
          name="format"
          defaultValue={draft?.format ?? "americano"}
          options={RUNNABLE_FORMATS.map((f) => ({ value: f, label: t(`a_format_${f}`) }))}
        />
        <TextField label={t("a_name")} hint={t("a_name_hint")} name="title" required maxLength={80} defaultValue={draft?.title ?? ""} />
        <TextField label={t("a_date")} name="playedOn" type="date" required defaultValue={draft?.playedOn ?? today} />
        <TextField label={t("a_courts")} hint={t("a_courts_hint")} name="courts" type="number" inputMode="numeric" min={1} max={12} required defaultValue={draft?.courts ?? 2} />
        <TextField label={t("a_points")} hint={t("a_points_hint")} name="pointsPerMatch" type="number" inputMode="numeric" min={4} max={99} required defaultValue={draft?.pointsPerMatch ?? 24} />
        <TextField label={t("a_rounds")} hint={t("a_rounds_hint")} name="rounds" type="number" inputMode="numeric" min={1} max={40} defaultValue={draft ? draft.rounds : undefined} />
      </div>
      <Field label={t("a_players")} hint={t("a_players_hint")}>
        {members.length === 0 ? (
          <p className={kit.muted}>{t("a_no_members")}</p>
        ) : (
          <ul className={styles.members}>
            {members.map((m) => (
              <li key={m.id}>
                <label className={styles.member}>
                  <input type="checkbox" name="players" value={m.id} defaultChecked={picked.has(m.id)} />
                  <span>{m.name}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </Field>
      <div className={kit.rowActions}>
        <SubmitButton>{draft ? t("a_replan") : t("a_plan")}</SubmitButton>
      </div>
    </form>
  );
}
