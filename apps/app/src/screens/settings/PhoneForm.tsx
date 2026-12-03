// Adding or changing the mobile number (the sunset plan's D3: members do it
// themselves in the app, as on the website's My profile). The number is saved
// as typed, like the website's details form; a new number isn't confirmed.
// Loaded only when someone opens it (Account.tsx), so Settings' own chunk
// carries none of it.
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { useT } from "../../hooks.tsx";
import { useSavePhone, type Profile } from "./data.ts";
import { checkPhone } from "./phone.ts";

type T = ReturnType<typeof useT>;

export function PhoneForm({ p, t, onDone }: { p: Profile; t: T; onDone: (saved: boolean) => void }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const save = useSavePhone();
  const [value, setValue] = useState(p.phone ?? "");
  const [error, setError] = useState<string | null>(null);
  // Opening the form puts the cursor in the field.
  useEffect(() => input.current?.focus(), []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const check = checkPhone(value, p.phone);
    if (!check.ok) {
      if (check.problem === "unchanged") onDone(false);
      else setError(t("acc_phone_invalid"));
      return;
    }
    setError(null);
    save.mutate(check.phone, {
      onSuccess: () => onDone(true),
      onError: (err) => setError((err as { code?: string }).code === "invalid_number" ? t("acc_phone_invalid") : t("error_generic")),
    });
  };
  const describedBy = error ? `${id}-hint ${id}-error` : `${id}-hint`;
  return (
    <form className="card stack" aria-labelledby={`${id}-title`} onSubmit={submit} noValidate>
      <h2 id={`${id}-title`}>{p.phone ? t("acc_phone_change") : t("acc_phone_add")}</h2>
      <label className="field">
        <span>{t("acc_phone")}</span>
        <input
          ref={input}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          maxLength={30}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) setError(null);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        />
        <span id={`${id}-hint`} className="muted small field-hint">{t("acc_phone_hint")}</span>
      </label>
      {error && <p id={`${id}-error`} className="notice notice-error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" className="button button-primary" disabled={save.isPending}>
          {save.isPending ? t("acc_saving") : t("acc_save")}
        </button>
        <button type="button" className="button button-quiet" onClick={() => onDone(false)} disabled={save.isPending}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}
