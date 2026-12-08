// The first sign-in of a brand-new account: a name and, if they like, a
// mobile number, as on the website's /login/details. Skippable (the reminder
// stays until a name is saved). The number is saved as the website saves it
// (POST /account/phone; the sunset plan's parity gap G2).
// After the name, a second, skippable step: how they play (level, side, style, what they play; build sheet item 1.1,
// screens/playing). It is its own chunk, fetched only once the name is saved, so this screen stays as small as before.
import { lazy, Suspense, useId, useState, type FormEvent } from "react";
import { useRouter, useSearch } from "@tanstack/react-router";
import { store } from "../app.ts";
import { appNext } from "../lib/next-path.ts";
import { useCurrentClub, useT } from "../hooks.tsx";
import { useSaveDetails, useSavePhone } from "./settings/data.ts";
import { checkPhone } from "./settings/phone.ts";

const PlayingForm = lazy(() => import("./playing/PlayingForm.tsx"));

export default function Welcome() {
  const { config } = useCurrentClub();
  const t = useT(config);
  const router = useRouter();
  const id = useId();
  // The screen asked for before sign-in, if any (lib/next-path.ts); Home otherwise.
  const { next } = useSearch({ from: "/shell/welcome" });
  const after = appNext(next);
  const save = useSaveDetails();
  const savePhone = useSavePhone();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState(false);
  const [step, setStep] = useState<"name" | "playing">("name");
  const busy = save.isPending || savePhone.isPending;
  const leave = () => router.history.replace(after);
  // The name is saved: on to how they play (which they may skip), then where they were going.
  const done = () => {
    store.set({ needsDetails: false });
    setStep("playing");
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    // An empty number is no number: nothing to save. A number that can't be a mobile is said before anything is sent.
    const number = phone.trim() ? checkPhone(phone, null) : null;
    if (number && !number.ok) {
      setPhoneError(true);
      return;
    }
    save.mutate(
      { firstName: firstName.trim(), lastName: lastName.trim(), displayName: null },
      {
        onSuccess: () => {
          if (!number?.ok) return done();
          savePhone.mutate(number.phone, { onSuccess: done, onError: (err) => setPhoneError((err as { code?: string }).code === "invalid_number") });
        },
      },
    );
  };
  if (step === "playing") {
    return (
      <div className="screen" data-screen="welcome-playing">
        <Suspense fallback={null}>
          <PlayingForm mode="onboarding" onDone={leave} onLeave={leave} />
        </Suspense>
      </div>
    );
  }
  return (
    <div className="screen" data-screen="welcome">
      <form className="card stack narrow" onSubmit={submit} aria-labelledby="welcome-title" noValidate>
        <h1 id="welcome-title">{t("name_step_title")}</h1>
        <p className="muted">{t("name_step_lead")}</p>
        <label className="field">
          <span>{t("acc_first_name")}</span>
          <input value={firstName} onChange={(e) => setFirstName(e.target.value)} required maxLength={60} autoComplete="given-name" autoFocus />
        </label>
        <label className="field">
          <span>{t("acc_last_name")}</span>
          <input value={lastName} onChange={(e) => setLastName(e.target.value)} maxLength={60} autoComplete="family-name" />
        </label>
        <label className="field">
          <span>{t("name_step_phone")}</span>
          <input
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            maxLength={30}
            placeholder="021 123 4567"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setPhoneError(false);
            }}
            aria-invalid={phoneError || undefined}
            aria-describedby={phoneError ? `${id}-phone-error` : undefined}
          />
        </label>
        {phoneError && <p id={`${id}-phone-error`} className="notice notice-error" role="alert">{t("acc_phone_invalid")}</p>}
        {(save.isError || (savePhone.isError && !phoneError)) && <p className="notice notice-error" role="alert">{t("error_generic")}</p>}
        <div className="actions">
          <button type="submit" className="button button-primary" disabled={busy || !firstName.trim()}>
            {busy ? t("acc_saving") : t("name_step_save")}
          </button>
          <a href={after} className="button button-quiet" onClick={(e) => { e.preventDefault(); router.history.replace(after); }}>{t("getapp_later")}</a>
        </div>
      </form>
    </div>
  );
}
