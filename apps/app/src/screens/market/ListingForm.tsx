// Selling something (/market/new): photos first (1 to 6, the first is the
// cover), then title, price (in the club's currency, typed as the person
// writes it and read with the club's country pack), category, condition,
// sport, town and description. "No phone numbers, emails or links. Buyers
// ask questions here." What's typed is kept on this phone until it is
// listed, so closing the app loses nothing. Each photo is prepared on the
// device, uploaded to the photo store and checked as it is chosen; the
// listing goes once they have.
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { parsePrice } from "@luvallplay/core/marketplace";
import type { MarketKey } from "@luvallplay/i18n/market";
import { storage } from "../../app.ts";
import { Icon } from "../../components/Icon.tsx";
import { useWho } from "../../hooks.tsx";
import { codeOf, useListingPhotoUpload, useMarketActions } from "./data.ts";
import { MarketGate, MarketSkeleton } from "./Gate.tsx";
import { draftIsEmpty, EMPTY_DRAFT, errorKey, readDraft, sportName, textLength, usablePhotoIds, type Draft, type FormPhoto, type MarketMe } from "./logic.ts";
import { useMarketT } from "./words.ts";

export default function ListingFormScreen() {
  const { t } = useMarketT();
  return (
    <MarketGate need="joined" skeleton={<MarketSkeleton title={t("form_title")} kind="card" />}>
      {(me) => <ListingForm me={me} />}
    </MarketGate>
  );
}

/** Which field a refusal belongs under, so it is said there (aria-invalid, aria-describedby). */
const FIELD_OF: Record<string, keyof Draft> = {
  title_required: "title", title_too_long: "title", banned_item: "title", not_allowed: "title",
  price_invalid: "price", category_invalid: "category", condition_invalid: "condition", sport_invalid: "sport",
  city_invalid: "city", description_too_long: "description",
  photos_required: "photos", too_many_photos: "photos", photo_not_found: "photos", photos_wait: "photos",
};

function ListingForm({ me }: { me: MarketMe }) {
  const { t, lang } = useMarketT();
  const id = useId();
  const who = useWho();
  const navigate = useNavigate();
  const { create } = useMarketActions();
  const uploadPhoto = useListingPhotoUpload();
  const key = `market.draft.${who ?? ""}`;
  const [draft, setDraft] = useState<Draft>(() => readDraft(storage.get(key)));
  const [problem, setProblem] = useState<{ code: string; text: string } | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const [minPhotos, maxPhotos] = me.limits.photos;
  const club = me.clubs.find((c) => c.id === draft.clubId) ?? me.clubs[0];
  const sports = club?.sports ?? [];
  const sport = sports.includes(draft.sport) ? draft.sport : (sports[0] ?? "");
  const uploading = draft.photos.some((p) => p.state === "uploading");
  const photosOn = me.uploadMode === "token" || me.uploadMode === "presigned";

  // Kept on this phone as it is typed (photos only once uploaded: a preview of a file still on its way can't be).
  useEffect(() => {
    if (draftIsEmpty(draft)) storage.remove(key);
    else storage.set(key, JSON.stringify({ ...draft, photos: draft.photos.filter((p) => p.id !== null) }));
  }, [draft, key]);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const setPhoto = (k: string, patch: Partial<FormPhoto>) => setDraft((d) => ({ ...d, photos: d.photos.map((p) => (p.key === k ? { ...p, ...patch } : p)) }));

  const pick = async (files: FileList | null) => {
    if (!files || !club) return;
    const room = maxPhotos - draft.photos.filter((p) => p.state !== "failed" && p.state !== "rejected").length;
    const chosen = Array.from(files).filter((f) => f.type.startsWith("image/")).slice(0, Math.max(0, room));
    const jobs = chosen.map((file, i) => ({ file, photo: { key: `${Date.now()}-${i}`, preview: "", state: "uploading" as const, id: null } satisfies FormPhoto }));
    setDraft((d) => ({ ...d, clubId: club.id, photos: [...d.photos.filter((p) => p.state !== "failed" && p.state !== "rejected"), ...jobs.map((j) => j.photo)] }));
    for (const [i, job] of jobs.entries()) {
      try {
        const r = await uploadPhoto(job.file, { clubId: club.id, index: i, presigned: me.uploadMode === "presigned" });
        setPhoto(job.photo.key, { id: r.id, state: r.status, preview: r.url });
      } catch {
        setPhoto(job.photo.key, { state: "failed" });
      }
    }
    if (camera.current) camera.current.value = "";
    if (library.current) library.current.value = "";
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!club) return;
    if (uploading) return setProblem({ code: "photos_wait", text: t("err_photos_wait") });
    const photoIds = usablePhotoIds(draft.photos);
    const priceMinor = draft.price.trim() === "" ? null : parsePrice(draft.price, club.currency, lang);
    const local =
      textLength(draft.title) < me.limits.title[0] ? "title_required"
      : textLength(draft.title) > me.limits.title[1] ? "title_too_long"
      : priceMinor === null || priceMinor > me.limits.priceMax ? "price_invalid"
      : !draft.category ? "category_invalid"
      : !draft.condition ? "condition_invalid"
      : textLength(draft.description) > me.limits.description ? "description_too_long"
      : photoIds.length < minPhotos ? "photos_required"
      : null;
    if (local) return setProblem({ code: local, text: t(errorKey(local)) });
    setProblem(null);
    create.mutate(
      {
        clubId: club.id,
        title: draft.title,
        description: draft.description,
        priceMinor: priceMinor as number,
        category: draft.category,
        condition: draft.condition,
        sport,
        city: draft.city.trim() || null,
        photoIds,
      },
      {
        onSuccess: (listing) => {
          storage.remove(key);
          setDraft(EMPTY_DRAFT);
          void navigate({ to: "/market/$id", params: { id: String(listing.id) }, replace: true });
        },
        onError: (err) => {
          const code = codeOf(err) ?? "";
          setProblem({ code, text: t(errorKey(code)) });
        },
      },
    );
  };

  const errorFor = (field: keyof Draft) => (problem && FIELD_OF[problem.code] === field ? problem.text : null);
  const invalid = (field: keyof Draft) => (errorFor(field) ? true : undefined);
  const said = (field: keyof Draft, hint?: ReactNode) => {
    const e = errorFor(field);
    return (
      <span className="field-hint small" id={`${id}-${field}`}>
        {e ? <span className="market-over" role="alert">{e}</span> : <span className="muted">{hint}</span>}
      </span>
    );
  };
  const photoLabel = (p: FormPhoto) =>
    p.state === "uploading" ? t("form_photo_uploading") : p.state === "needs_review" ? t("form_photo_review") : p.state === "failed" ? t("form_photo_failed") : p.state === "rejected" ? t("form_photo_refused") : null;

  return (
    <section className="screen stack market" data-screen="nav_market" data-state="ready">
      <form className="card stack market-form" onSubmit={submit} noValidate aria-labelledby={`${id}-heading`}>
        <h1 className="title" id={`${id}-heading`}>{t("form_title")}</h1>
        <p className="notice market-rules-line" data-testid="form-rules">
          <Icon name="shield" size={18} />
          <span>{t("form_rules")}</span>
        </p>

        <fieldset className="stack-tight market-photos-field" aria-describedby={`${id}-photos`} aria-invalid={invalid("photos")}>
          <legend>{t("form_photos")}</legend>
          {draft.photos.length > 0 && (
            <ul className="market-form-photos">
              {draft.photos.map((p, i) => (
                <li key={p.key} className="market-form-photo" data-state={p.state}>
                  <span className="market-photo">
                    {p.preview ? <img src={p.preview} alt="" /> : <Icon name="image" size={24} />}
                    {i === 0 && p.id !== null && <span className="market-club-badge">{t("form_photo_cover")}</span>}
                  </span>
                  {photoLabel(p) && <span className={`small ${p.state === "failed" || p.state === "rejected" ? "market-over" : "muted"}`} role="status">{photoLabel(p)}</span>}
                  <button type="button" className="icon-button market-photo-remove" aria-label={t("form_photo_remove", { n: i + 1 })} disabled={p.state === "uploading"} onClick={() => set({ photos: draft.photos.filter((x) => x.key !== p.key) })}>
                    <Icon name="close" size={18} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {photosOn ? (
            <>
              <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void pick(e.target.files)} data-testid="market-photo-camera" />
              <input ref={library} type="file" accept="image/*" multiple hidden onChange={(e) => void pick(e.target.files)} data-testid="market-photo-library" />
              <div className="actions">
                <button type="button" className="button" disabled={uploading || draft.photos.length >= maxPhotos} onClick={() => library.current?.click()}>
                  <Icon name="image" size={20} />
                  {t("form_photos_add")}
                </button>
                <button type="button" className="button" disabled={uploading || draft.photos.length >= maxPhotos} onClick={() => camera.current?.click()}>{t("form_photos_take")}</button>
              </div>
            </>
          ) : (
            <p className="muted small">{t("form_photos_off")}</p>
          )}
          {said("photos", t("form_photos_hint", { n: maxPhotos }))}
        </fieldset>

        {me.clubs.length > 1 && (
          <label className="field">
            <span>{t("form_club")}</span>
            <select value={club?.id ?? ""} disabled={draft.photos.length > 0} onChange={(e) => set({ clubId: Number(e.target.value) })}>
              {me.clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}

        <label className="field">
          <span>{t("field_title")}</span>
          <input value={draft.title} onChange={(e) => set({ title: e.target.value })} aria-invalid={invalid("title")} aria-describedby={`${id}-title`} autoComplete="off" />
          {said("title")}
        </label>

        <label className="field">
          <span>{t("field_price", { currency: club?.currency ?? "" })}</span>
          <input value={draft.price} onChange={(e) => set({ price: e.target.value })} inputMode="decimal" aria-invalid={invalid("price")} aria-describedby={`${id}-price`} autoComplete="off" />
          {said("price", t("form_price_hint", { currency: club?.currency ?? "" }))}
        </label>

        <div className="market-form-row">
          <label className="field">
            <span>{t("field_category")}</span>
            <select value={draft.category} onChange={(e) => set({ category: e.target.value })} aria-invalid={invalid("category")} aria-describedby={`${id}-category`}>
              <option value="">{t("form_choose")}</option>
              {me.categories.map((c) => <option key={c} value={c}>{t(`category_${c}` as MarketKey)}</option>)}
            </select>
            {said("category")}
          </label>
          <label className="field">
            <span>{t("field_condition")}</span>
            <select value={draft.condition} onChange={(e) => set({ condition: e.target.value })} aria-invalid={invalid("condition")} aria-describedby={`${id}-condition`}>
              <option value="">{t("form_choose")}</option>
              {me.conditions.map((c) => <option key={c} value={c}>{t(`condition_${c}` as MarketKey)}</option>)}
            </select>
            {said("condition")}
          </label>
        </div>

        <div className="market-form-row">
          {sports.length > 1 && (
            <label className="field">
              <span>{t("field_sport")}</span>
              <select value={sport} onChange={(e) => set({ sport: e.target.value })} aria-invalid={invalid("sport")} aria-describedby={`${id}-sport`}>
                {sports.map((s) => <option key={s} value={s}>{sportName(s, lang)}</option>)}
              </select>
              {said("sport")}
            </label>
          )}
          <label className="field">
            <span>{t("field_city")}</span>
            <input value={draft.city} onChange={(e) => set({ city: e.target.value })} aria-invalid={invalid("city")} aria-describedby={`${id}-city`} autoComplete="address-level2" />
            {said("city", t("field_city_hint"))}
          </label>
        </div>

        <label className="field">
          <span>{t("field_description")}</span>
          <textarea rows={5} value={draft.description} onChange={(e) => set({ description: e.target.value })} aria-invalid={invalid("description")} aria-describedby={`${id}-description`} />
          {said("description", textLength(draft.description) > me.limits.description - 200 ? t(textLength(draft.description) > me.limits.description ? "over" : "left", { n: Math.abs(me.limits.description - textLength(draft.description)) }) : null)}
        </label>

        {problem && !FIELD_OF[problem.code] && <p className="notice notice-error" role="alert">{problem.text}</p>}
        {!draftIsEmpty(draft) && <p className="muted small" role="status">{t("form_draft")}</p>}
        <div className="actions">
          <button type="submit" className="button button-primary" disabled={create.isPending}>{create.isPending ? t("form_submitting") : t("act_list")}</button>
          {!draftIsEmpty(draft) && (
            <button type="button" className="button button-quiet" disabled={create.isPending || uploading} onClick={() => { setDraft(EMPTY_DRAFT); setProblem(null); }}>
              {t("form_clear")}
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
