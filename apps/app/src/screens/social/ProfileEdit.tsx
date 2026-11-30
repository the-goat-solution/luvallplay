// Editing one's own Social profile (social.updateProfile), from one's own
// page: display name, a short bio, who can see my posts. Each problem is
// said under its own field (checked here first as the server checks:
// core's cleanText and screenText; the server's answer is placed the same
// way), and only what changed is sent.
import { useId, useRef, useState, type FormEvent } from "react";
import { cleanText, screenText } from "@luvallplay/core/social";
import { codeOf, useSocialActions } from "./data.ts";
import { errorKey, textLength, type Person, type SocialMe } from "./logic.ts";
import type { SocialKey } from "@luvallplay/i18n/social";
import { useSocialT } from "./words.ts";

type Field = "name" | "bio";
type Problems = Partial<Record<Field | "form", SocialKey>>;

/** What the server would refuse in one field, or null. */
function problemOf(field: Field, raw: string, max: number): SocialKey | null {
  if (field === "bio" && !raw.trim()) return null;
  if (textLength(raw) > max) return field === "name" ? "err_name_too_long" : "err_bio_too_long";
  const clean = cleanText(raw, max);
  if (!clean.ok) return field === "name" ? "err_name_required" : null;
  return screenText(clean.text) === "ok" ? null : "err_not_allowed";
}

export function ProfileEdit({ person, me, onDone }: { person: Person; me: SocialMe; onDone: (saved: boolean) => void }) {
  const { t } = useSocialT();
  const id = useId();
  const { updateProfile } = useSocialActions();
  const [name, setName] = useState(person.displayName);
  const [bio, setBio] = useState(person.bio ?? "");
  const [visibility, setVisibility] = useState<"club" | "everyone">(person.visibility ?? "club");
  const [problems, setProblems] = useState<Problems>({});
  const nameRef = useRef<HTMLInputElement>(null);
  const bioRef = useRef<HTMLTextAreaElement>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found: Problems = {};
    const nameProblem = problemOf("name", name, me.limits.displayName);
    const bioProblem = problemOf("bio", bio, me.limits.bio);
    if (nameProblem) found.name = nameProblem;
    if (bioProblem) found.bio = bioProblem;
    setProblems(found);
    if (found.name) return nameRef.current?.focus();
    if (found.bio) return bioRef.current?.focus();
    const patch: { displayName?: string; bio?: string | null; visibility?: "club" | "everyone" } = {};
    if (name.trim() !== person.displayName) patch.displayName = name.trim();
    if ((bio.trim() || null) !== (person.bio ?? null)) patch.bio = bio.trim() || null;
    if (visibility !== person.visibility) patch.visibility = visibility;
    if (Object.keys(patch).length === 0) return onDone(false);
    updateProfile.mutate(patch, {
      onSuccess: () => onDone(true),
      onError: (err) => {
        const code = codeOf(err);
        const key = errorKey(code);
        // Where the server's refusal belongs: the name's and the bio's own codes; "not allowed" is the name's when it changed (checked first).
        const field: Field | "form" = code === "name_required" || code === "name_too_long" ? "name" : code === "bio_too_long" ? "bio" : code === "not_allowed" ? (patch.displayName !== undefined ? "name" : patch.bio !== undefined ? "bio" : "form") : "form";
        setProblems({ [field]: key });
        if (field === "name") nameRef.current?.focus();
        if (field === "bio") bioRef.current?.focus();
      },
    });
  };

  const bioLeft = me.limits.bio - textLength(bio);
  return (
    <form className="stack social-edit" onSubmit={submit} noValidate aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t("edit_title")}</h2>
      <label className="field">
        <span>{t("join_name")}</span>
        <input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" aria-invalid={!!problems.name || undefined} aria-describedby={`${id}-name-hint${problems.name ? ` ${id}-name-err` : ""}`} />
        <span className="field-hint muted small" id={`${id}-name-hint`}>{t("join_name_hint", { n: me.limits.displayName })}</span>
        {problems.name && <span className="small social-over" id={`${id}-name-err`}>{t(problems.name)}</span>}
      </label>
      <label className="field">
        <span>{t("edit_bio")}</span>
        <textarea ref={bioRef} value={bio} onChange={(e) => setBio(e.target.value)} rows={3} aria-invalid={!!problems.bio || undefined} aria-describedby={`${id}-bio-hint${problems.bio ? ` ${id}-bio-err` : ""}`} />
        <span className={`field-hint small ${bioLeft < 0 ? "social-over" : "muted"}`} id={`${id}-bio-hint`} aria-live="polite">
          {bioLeft < 0 ? t("compose_over", { n: -bioLeft }) : t("edit_bio_hint", { n: me.limits.bio })}
        </span>
        {problems.bio && <span className="small social-over" id={`${id}-bio-err`}>{t(problems.bio)}</span>}
      </label>
      <fieldset className="stack-tight">
        <legend>{t("join_who")}</legend>
        {(["club", "everyone"] as const).map((v) => (
          <label key={v} className="choice choice-card">
            <input type="radio" name={`${id}-visibility`} value={v} checked={visibility === v} onChange={() => setVisibility(v)} />
            <span className="row-text">
              <span>{t(v === "club" ? "visibility_club" : "visibility_everyone")}</span>
              <span className="muted small">{t(v === "club" ? "visibility_club_hint" : "visibility_everyone_hint")}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {problems.form && <p className="notice notice-error" role="alert">{t(problems.form)}</p>}
      <div className="actions">
        <button type="submit" className="button button-primary" disabled={updateProfile.isPending}>
          {updateProfile.isPending ? t("edit_saving") : t("edit_save")}
        </button>
        <button type="button" className="button" onClick={() => onDone(false)}>{t("cancel")}</button>
      </div>
    </form>
  );
}
