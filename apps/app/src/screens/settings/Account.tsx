// Settings' account cards: picture, details, privacy and the person's data,
// as on the website's Settings page. The mobile number is added or changed in
// its own small form under the details (PhoneForm.tsx, loaded when opened), as
// the website saves it; confirming it by text isn't part of the app.
import { lazy, Suspense, useEffect, useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { useCurrentClub, useT } from "../../hooks.tsx";
import { squarePhoto } from "../../lib/photo.ts";
import { useDeleteAccount, useDownloadData, usePhoto, useProfile, useSaveDetails, useSavePrivacy, type Profile } from "./data.ts";
import { LoadError } from "../../components/LoadError.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import { Icon } from "../../components/Icon.tsx";
import { InfoTip } from "../../components/InfoTip.tsx";

type T = ReturnType<typeof useT>;

const PhoneForm = lazy(() => import("./PhoneForm.tsx").then((m) => ({ default: m.PhoneForm })));
// The switch for wider skill-rating boards (N1): Compete's words and sheet, so a chunk of its own.
const WideSwitch = lazy(() => import("../compete/WideSwitch.tsx"));

type PhoneEditing = { open: boolean; saved: boolean; button: RefObject<HTMLButtonElement | null>; start: () => void };

function initials(p: Profile): string {
  return `${p.firstName.trim()[0] ?? p.email[0] ?? "?"}${p.lastName.trim()[0] ?? ""}`.toUpperCase();
}

function Photo({ p, t }: { p: Profile; t: T }) {
  const { save, remove } = usePhoto();
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const busy = save.isPending || remove.isPending;
  const choose = async (file: File | undefined) => {
    if (!file) return;
    setMessage(null);
    let image: string;
    try {
      image = await squarePhoto(file);
    } catch {
      setMessage({ ok: false, text: t("av_bad_photo") });
      return;
    }
    save.mutate(image, {
      onSuccess: () => setMessage({ ok: true, text: t("av_saved") }),
      onError: (err) => setMessage({ ok: false, text: (err as { code?: string }).code === "not_configured" ? t("av_not_configured") : t("av_failed") }),
    });
  };
  return (
    <section className="card stack" aria-labelledby="photo-title">
      <h2 id="photo-title">{t("av_title")}<InfoTip label={t("info_label")}>{t("av_sub")}</InfoTip></h2>
      <div className="photo-row">
        <div className="avatar" aria-hidden="true">
          {p.avatarUrl ? <img src={p.avatarUrl} alt="" width={64} height={64} /> : initials(p)}
        </div>
        <div className="actions">
          <button type="button" className="button" disabled={busy} onClick={() => input.current?.click()}>
            {p.avatarUrl ? t("av_change") : t("av_add")}
          </button>
          {p.avatarUrl && (
            <button
              type="button"
              className="button button-quiet"
              disabled={busy}
              onClick={() => remove.mutate(undefined, { onSuccess: () => setMessage({ ok: true, text: t("av_removed") }), onError: () => setMessage({ ok: false, text: t("av_failed") }) })}
            >
              {t("av_remove")}
            </button>
          )}
        </div>
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/heic" className="visually-hidden" tabIndex={-1} aria-hidden="true" onChange={(e) => void choose(e.target.files?.[0]).finally(() => (e.target.value = ""))} />
      {message && <p className={`notice${message.ok ? "" : " notice-error"}`} role={message.ok ? "status" : "alert"}>{message.text}</p>}
    </section>
  );
}

function Details({ p, t, phone }: { p: Profile; t: T; phone: PhoneEditing }) {
  const save = useSaveDetails();
  const id = useId();
  const [form, setForm] = useState({ firstName: p.firstName, lastName: p.lastName, displayName: p.customDisplayName ? p.displayName : "" });
  const [saved, setSaved] = useState(false);
  useEffect(() => setSaved(false), [form]);
  const dirty = form.firstName !== p.firstName || form.lastName !== p.lastName || form.displayName !== (p.customDisplayName ? p.displayName : "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({ firstName: form.firstName.trim(), lastName: form.lastName.trim(), displayName: form.displayName.trim() || null }, { onSuccess: () => setSaved(true) });
  };
  return (
    <form className="card stack" aria-labelledby={`${id}-title`} onSubmit={submit}>
      <h2 id={`${id}-title`}>{t("acc_details")}<InfoTip label={t("info_label")}>{t("acc_display_name_hint", { name: p.defaultDisplayName })} {t("acc_email_locked")}</InfoTip></h2>
      <label className="field">
        <span>{t("acc_first_name")}</span>
        <input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required maxLength={60} autoComplete="given-name" />
      </label>
      <label className="field">
        <span>{t("acc_last_name")}</span>
        <input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} maxLength={60} autoComplete="family-name" />
      </label>
      <label className="field">
        <span>{t("acc_display_name")}</span>
        <input value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} maxLength={40} placeholder={p.defaultDisplayName} autoComplete="nickname" />
      </label>
      <dl className="facts">
        <div>
          <dt>{t("acc_email")}</dt>
          <dd>
            {p.email}
          </dd>
        </div>
        <div>
          <dt>{t("acc_phone")}</dt>
          <dd>
            {p.phone ?? <span className="muted">{t("acc_phone_none")}</span>}
            {p.phone && <span className="muted small field-hint">{p.phoneVerified ? <><Icon name="check" size={14} /> {t("acc_phone_confirmed")}</> : t("acc_phone_unconfirmed")}</span>}
            {!phone.open && (
              <button type="button" ref={phone.button} className="button button-quiet" onClick={phone.start}>
                {p.phone ? t("acc_phone_change") : t("acc_phone_add")}
              </button>
            )}
            {phone.saved && <span className="muted icon-line" role="status"><Icon name="check" size={16} />{t("acc_phone_saved")}</span>}
          </dd>
        </div>
      </dl>
      {save.isError && <p className="notice notice-error" role="alert">{t("error_generic")}</p>}
      <div className="actions">
        <button type="submit" className="button button-primary" disabled={save.isPending || !dirty || !form.firstName.trim()}>
          {save.isPending ? t("acc_saving") : t("acc_save")}
        </button>
        {saved && !dirty && <span className="muted icon-line" role="status"><Icon name="check" size={16} />{t("acc_saved")}</span>}
      </div>
    </form>
  );
}

function Privacy({ p, t }: { p: Profile; t: T }) {
  const save = useSavePrivacy();
  const id = useId();
  // The switch moves the moment it's touched and goes back if the change is refused.
  const [on, setOn] = useState(p.leaderboardVisible);
  const change = (next: boolean) => {
    setOn(next);
    save.mutate(next, { onError: () => setOn(!next) });
  };
  return (
    <section className="card stack" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t("acc_privacy")}<InfoTip label={t("info_label")}>{t("acc_leaderboard_hint")}</InfoTip></h2>
      <label className="choice">
        <input type="checkbox" checked={on} onChange={(e) => change(e.target.checked)} />
        <span>{t("acc_leaderboard_toggle")}</span>
      </label>
      {save.isError && <p className="notice notice-error" role="alert">{t("error_generic")}</p>}
      <Suspense fallback={null}>
        <WideSwitch on={p.globalBoards === true} />
      </Suspense>
    </section>
  );
}

function YourData({ t }: { t: T }) {
  const download = useDownloadData();
  const remove = useDeleteAccount();
  const id = useId();
  const [deleting, setDeleting] = useState(false);
  // The question is read out, and the keyboard doesn't land on "Yes".
  const question = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (deleting) question.current?.focus();
  }, [deleting]);
  const lastOwner = (remove.error as { code?: string } | null)?.code === "last_owner";
  return (
    <section className="card stack" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t("acc_data")}<InfoTip label={t("info_label")}>{t("acc_download_hint")}</InfoTip></h2>
      <div className="actions">
        <button type="button" className="button" disabled={download.isPending} onClick={() => download.mutate()}>
          {download.isPending ? t("loading") : t("acc_download")}
        </button>
        {!deleting && (
          <button type="button" className="button button-quiet button-danger" onClick={() => setDeleting(true)}>
            {t("acc_delete")}
          </button>
        )}
      </div>
      {download.isError && <p className="notice notice-error" role="alert">{t("error_generic")}</p>}
      {deleting && (
        <form
          className="stack delete-confirm"
          onSubmit={(e) => {
            e.preventDefault();
            remove.mutate();
          }}
        >
          <p ref={question} tabIndex={-1}>{t("acc_delete_confirm")}</p>
          {remove.isError && <p className="notice notice-error" role="alert">{lastOwner ? t("acc_delete_last_owner") : t("error_generic")}</p>}
          <div className="actions">
            <button type="submit" className="button button-danger" disabled={remove.isPending}>
              {remove.isPending ? t("loading") : t("acc_delete_yes")}
            </button>
            <button type="button" className="button button-quiet" onClick={() => { setDeleting(false); remove.reset(); }}>
              {t("cancel")}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/**
 * The account cards, once the account has loaded (a quiet line until then): the person's picture and details
 * ("profile"), or their privacy and their data ("privacy"), which My profile shows further down, after the preferences.
 */
export function AccountCards({ part }: { part: "profile" | "photo" | "details" | "privacy" }) {
  const { config } = useCurrentClub();
  const t = useT(config);
  const profile = useProfile();
  const phoneButton = useRef<HTMLButtonElement>(null);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [phoneSaved, setPhoneSaved] = useState(false);
  // Closing the number's form gives the keyboard back to the button that opened it.
  const closed = useRef(false);
  useEffect(() => {
    if (!phoneOpen && closed.current) phoneButton.current?.focus();
  }, [phoneOpen]);
  const phone: PhoneEditing = {
    open: phoneOpen,
    saved: phoneSaved,
    button: phoneButton,
    start: () => {
      setPhoneSaved(false);
      setPhoneOpen(true);
    },
  };
  const done = (saved: boolean) => {
    closed.current = true;
    setPhoneSaved(saved);
    setPhoneOpen(false);
  };
  if (!profile.data) {
    if (profile.isError) return part === "privacy" || part === "photo" ? null : <LoadError onRetry={() => void profile.refetch()} />;
    return <Bones spec={part === "privacy" ? "C120 C172" : part === "photo" ? "C132" : "C132 C511"} />;
  }
  const p = profile.data;
  if (part === "photo") return <Photo p={p} t={t} />;
  return (
    part === "profile" || part === "details" ? (
      <>
        {part === "profile" && <Photo p={p} t={t} />}
        <Details p={p} t={t} phone={phone} />
        {phoneOpen && (
          <Suspense fallback={<p className="muted" role="status">{t("loading")}</p>}>
            <PhoneForm p={p} t={t} onDone={done} />
          </Suspense>
        )}
      </>
    ) : (
      <>
        <Privacy p={p} t={t} />
        <YourData t={t} />
      </>
    )
  );
}
