// Selling something (/market/new), and editing a listing (/market/<id>?edit=1,
// screens/market/EditListing.tsx): photos first (1 to 10, the first is the
// cover; each can move earlier or later, or be made the cover in one press; how many are
// in and how many are still uploading is said as it happens), then title, price (in the club's
// currency, typed as the person writes it and read with the club's country
// pack), category, condition, sport, town, how the buyer gets it (delivery, pick-up, a public
// meet-up: any of them, at least one) and description. "No phone
// numbers, emails or links. Buyers ask questions here." A new listing is
// kept on this phone, by account, until it is listed (signing out deletes
// it: lib/offline.ts). Each photo is prepared on the device, uploaded to the
// photo store and checked as it is chosen; one that stalls stops after
// UPLOAD_LIMIT_MS or when its Stop is pressed, and a failed one can be tried
// again with the same file. An edit sends only what changed (market.update);
// the server makes new terms when it should, as the form says.
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { parsePrice } from "@luvallplay/core/marketplace";
import type { MarketKey } from "@luvallplay/i18n/market";
import { storage } from "../../app.ts";
import { Icon } from "../../components/Icon.tsx";
import { useSession } from "../../hooks.tsx";
import { codeOf, useListingPhotoUpload, useMarketActions } from "./data.ts";
import { PageSkeleton } from "../../components/Skeleton.tsx";
import { MarketGate } from "./Gate.tsx";
import { DELIVERY_ICON, deliveryLabel, deliveryWords } from "./Delivery.tsx";
import { deliveryList, deliveryRemoved, draftFromListing, draftIsEmpty, draftKey, editPatch, EMPTY_DRAFT, errorKey, movePhoto, readDraft, safePhoto, sportName, textLength, toggleDelivery, usablePhotoIds, type Draft, type FormPhoto, type Listing, type MarketMe } from "./logic.ts";
import { useMarketT } from "./words.ts";
import { backIfCameFrom } from "../../lib/back.ts";

/** How long one photo may take to prepare, upload and be checked before it is stopped (and can be tried again). */
export const UPLOAD_LIMIT_MS = 90_000;

export default function ListingFormScreen() {
  return (
    <MarketGate need="joined" skeleton={<PageSkeleton />}>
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
  delivery_required: "delivery", delivery_invalid: "delivery",
};

export function ListingForm({ me, editing }: { me: MarketMe; editing?: Listing }) {
  const { t, lang } = useMarketT();
  const id = useId();
  const playerId = useSession().data?.player.id ?? null;
  const navigate = useNavigate();
  const router = useRouter();
  const { create, update } = useMarketActions();
  const uploadPhoto = useListingPhotoUpload();
  // A new listing's draft, kept by account; an edit starts from the listing and keeps nothing on the phone.
  const key = editing || playerId === null ? null : draftKey(playerId);
  const [draft, setDraft] = useState<Draft>(() => (editing ? draftFromListing(editing, lang) : key ? readDraft(storage.get(key)) : EMPTY_DRAFT));
  const [problem, setProblem] = useState<{ code: string; text: string } | null>(null);
  // More photos were chosen than fit: said under the photos until the next choice.
  const [leftOut, setLeftOut] = useState(0);
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  // The files being uploaded or that failed (for Try again), and each upload's way to stop, by the photo's key.
  const files = useRef(new Map<string, File>());
  const stops = useRef(new Map<string, AbortController>());
  const [minPhotos, maxPhotos] = me.limits.photos;
  const club = editing ? (me.clubs.find((c) => c.id === editing.own?.clubId) ?? null) : (me.clubs.find((c) => c.id === draft.clubId) ?? me.clubs[0]);
  const sports = club?.sports ?? [];
  const sport = sports.includes(draft.sport) ? draft.sport : (sports[0] ?? "");
  const uploading = draft.photos.some((p) => p.state === "uploading");
  const kept = draft.photos.filter((p) => p.state !== "failed" && p.state !== "rejected").length;
  const photosOn = me.uploadMode === "token" || me.uploadMode === "presigned";
  const busy = create.isPending || update.isPending;
  // The ways offered: what the server offers (market.me), in its order.
  const ways = deliveryList(me.deliveryOptions ?? ["delivery", "pickup", "meetup"]);
  const delivery = deliveryList(draft.delivery).filter((o) => ways.includes(o));
  // Editing: a way taken away makes new terms (buyers still waiting are asked again); adding one doesn't.
  const taken = editing ? deliveryRemoved(editing.deliveryOptions, delivery) : [];
  const going = draft.photos.filter((p) => p.state === "uploading").length;

  // Kept on this phone as it is typed (photos only once uploaded: a preview of a file still on its way can't be).
  useEffect(() => {
    if (!key) return;
    if (draftIsEmpty(draft)) storage.remove(key);
    else storage.set(key, JSON.stringify({ ...draft, photos: draft.photos.filter((p) => p.id !== null) }));
  }, [draft, key]);
  // Leaving the form stops what is still uploading.
  useEffect(() => () => stops.current.forEach((c) => c.abort()), []);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const setPhoto = (k: string, patch: Partial<FormPhoto>) => setDraft((d) => ({ ...d, photos: d.photos.map((p) => (p.key === k ? { ...p, ...patch } : p)) }));

  /** One photo up (again): stopped by its Stop, by leaving, or after UPLOAD_LIMIT_MS; a failure keeps the file for Try again. */
  const run = async (k: string, file: File, index: number) => {
    if (!club) return;
    const stop = new AbortController();
    stops.current.set(k, stop);
    const timer = window.setTimeout(() => stop.abort(), UPLOAD_LIMIT_MS);
    setPhoto(k, { state: "uploading" });
    try {
      const r = await uploadPhoto(file, { clubId: club.id, index, presigned: me.uploadMode === "presigned", signal: stop.signal });
      if (stop.signal.aborted) throw new Error("stopped");
      files.current.delete(k);
      setPhoto(k, { id: r.id, state: r.status, preview: safePhoto(r.url) ?? "" });
    } catch {
      setPhoto(k, { state: "failed" });
    } finally {
      window.clearTimeout(timer);
      stops.current.delete(k);
    }
  };

  const pick = async (input: HTMLInputElement | null) => {
    const list = input?.files;
    if (!list || !club) return;
    const images = Array.from(list).filter((f) => f.type.startsWith("image/"));
    const chosen = images.slice(0, Math.max(0, maxPhotos - kept));
    setLeftOut(images.length - chosen.length);
    if (problem && FIELD_OF[problem.code] === "photos") setProblem(null);
    if (input) input.value = "";
    const stamp = Date.now();
    const jobs = chosen.map((file, i) => ({ file, photo: { key: `${stamp}-${i}`, preview: "", state: "uploading" as const, id: null } satisfies FormPhoto }));
    for (const job of jobs) files.current.set(job.photo.key, job.file);
    setDraft((d) => ({ ...d, clubId: club.id, photos: [...d.photos.filter((p) => p.state !== "failed" && p.state !== "rejected"), ...jobs.map((j) => j.photo)] }));
    for (const [i, job] of jobs.entries()) await run(job.photo.key, job.file, i);
  };

  const removePhoto = (p: FormPhoto) => {
    stops.current.get(p.key)?.abort();
    files.current.delete(p.key);
    setDraft((d) => ({ ...d, photos: d.photos.filter((x) => x.key !== p.key) }));
  };

  const clear = () => {
    stops.current.forEach((c) => c.abort());
    files.current.clear();
    setDraft(EMPTY_DRAFT);
    setProblem(null);
    setLeftOut(0);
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
      : delivery.length === 0 ? "delivery_required"
      : null;
    if (local) {
      setProblem({ code: local, text: t(errorKey(local)) });
      // The field that is wrong is brought into view and takes the focus (its message is read as an alert).
      const field = FIELD_OF[local];
      window.setTimeout(() => {
        const el = document.querySelector<HTMLElement>(`[data-field="${field}"]`);
        el?.scrollIntoView({ block: "center" });
        (el?.matches("input, select, textarea, button") ? el : el?.querySelector<HTMLElement>("input, select, textarea, button"))?.focus({ preventScroll: true });
      }, 0);
      return;
    }
    setProblem(null);
    const fields = { title: draft.title, description: draft.description, priceMinor: priceMinor as number, category: draft.category, condition: draft.condition, sport, city: draft.city.trim() || null, photoIds, deliveryOptions: delivery };
    const refused = (err: unknown) => {
      const code = codeOf(err) ?? "";
      setProblem({ code, text: t(errorKey(code)) });
    };
    // Editing was opened from the listing: Save goes back to it, as Cancel does.
    const opened = (listingId: number) => void (backIfCameFrom(router, `/market/${listingId}`) || navigate({ to: "/market/$id", params: { id: String(listingId) }, replace: true }));
    if (editing) {
      const patch = editPatch(editing, fields);
      if (Object.keys(patch).length === 0) return opened(editing.id);
      update.mutate({ id: editing.id, patch }, { onSuccess: (listing) => opened(listing.id), onError: refused });
      return;
    }
    create.mutate(
      { clubId: club.id, ...fields },
      {
        onSuccess: (listing) => {
          if (key) storage.remove(key);
          setDraft(EMPTY_DRAFT);
          opened(listing.id);
        },
        onError: refused,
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
        <h1 className="title" id={`${id}-heading`}>{t(editing ? "form_edit_title" : "form_title")}</h1>
        <p className="notice market-rules-line" data-testid="form-rules">
          <Icon name="shield" size={18} />
          <span>{t("form_rules")}</span>
        </p>
        {editing && <p className="muted small" data-testid="form-edit-terms">{t("form_edit_terms")}</p>}

        <fieldset className="stack-tight market-photos-field" aria-describedby={`${id}-photos`} aria-invalid={invalid("photos")} data-field="photos">
          <legend>{t("form_photos_n", { n: kept, max: maxPhotos })}</legend>
          {draft.photos.length > 0 && (
            <ul className="market-form-photos">
              {draft.photos.map((p, i) => (
                <li key={p.key} className="market-form-photo" data-state={p.state} data-photo={p.id ?? undefined}>
                  <span className="market-photo">
                    {safePhoto(p.preview) ? <img src={safePhoto(p.preview) as string} alt="" /> : <Icon name="image" size={24} />}
                    {i === 0 && p.id !== null && <span className="market-club-badge">{t("form_photo_cover")}</span>}
                  </span>
                  {p.state === "uploading" && <span className="market-photo-progress" aria-hidden="true" />}
                  {photoLabel(p) && <span className={`small ${p.state === "failed" || p.state === "rejected" ? "market-over" : "muted"}`} role="status">{photoLabel(p)}</span>}
                  <span className="market-photo-tools">
                    {p.state === "failed" && files.current.has(p.key) && (
                      <button type="button" className="button button-small" onClick={() => void run(p.key, files.current.get(p.key) as File, i)}>
                        {t("form_photo_retry", { n: i + 1 })}
                      </button>
                    )}
                    {p.state !== "uploading" && draft.photos.length > 1 && (
                      <>
                        {i > 0 && p.id !== null && (
                          <button type="button" className="button button-small market-photo-cover" onClick={() => set({ photos: movePhoto(draft.photos, i, 0) })} aria-label={t("form_photo_make_cover_n", { n: i + 1 })}>
                            {t("form_photo_make_cover")}
                          </button>
                        )}
                        <button type="button" className="icon-button" aria-label={t("form_photo_earlier", { n: i + 1 })} disabled={i === 0} onClick={() => set({ photos: movePhoto(draft.photos, i, i - 1) })}>
                          <Icon name="chevronLeft" size={18} />
                        </button>
                        <button type="button" className="icon-button" aria-label={t("form_photo_later", { n: i + 1 })} disabled={i === draft.photos.length - 1} onClick={() => set({ photos: movePhoto(draft.photos, i, i + 1) })}>
                          <Icon name="chevronRight" size={18} />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="icon-button market-photo-remove"
                      aria-label={t(p.state === "uploading" ? "form_photo_cancel" : "form_photo_remove", { n: i + 1 })}
                      onClick={() => removePhoto(p)}
                    >
                      <Icon name="close" size={18} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {photosOn ? (
            <>
              <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void pick(e.target)} data-testid="market-photo-camera" />
              <input ref={library} type="file" accept="image/*" multiple hidden onChange={(e) => void pick(e.target)} data-testid="market-photo-library" />
              <div className="actions">
                <button type="button" className="button" disabled={kept >= maxPhotos} onClick={() => library.current?.click()}>
                  <Icon name="image" size={20} />
                  {t("form_photos_add")}
                </button>
                <button type="button" className="button" disabled={kept >= maxPhotos} onClick={() => camera.current?.click()}>{t("form_photos_take")}</button>
              </div>
            </>
          ) : (
            <p className="muted small">{t("form_photos_off")}</p>
          )}
          {going > 0 && <p className="muted small" role="status" data-testid="form-photos-progress">{going === 1 ? t("form_photos_uploading_one") : t("form_photos_uploading", { n: going })}</p>}
          {leftOut > 0 && <p className="notice" role="status" data-testid="form-photos-left-out">{t("form_photos_left_out", { n: maxPhotos })}</p>}
          {said("photos", t("form_photos_hint", { n: maxPhotos }))}
        </fieldset>

        {!editing && me.clubs.length > 1 && (
          <label className="field">
            <span>{t("form_club")}</span>
            <select value={club?.id ?? ""} disabled={draft.photos.length > 0} onChange={(e) => set({ clubId: Number(e.target.value) })}>
              {me.clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}

        <label className="field">
          <span>{t("field_title")}</span>
          <input data-field="title" value={draft.title} onChange={(e) => set({ title: e.target.value })} aria-invalid={invalid("title")} aria-describedby={`${id}-title`} autoComplete="off" />
          {said("title")}
        </label>

        <label className="field">
          <span>{t("field_price", { currency: club?.currency ?? "" })}</span>
          <input data-field="price" value={draft.price} onChange={(e) => set({ price: e.target.value })} inputMode="decimal" aria-invalid={invalid("price")} aria-describedby={`${id}-price`} autoComplete="off" />
          {said("price", t("form_price_hint", { currency: club?.currency ?? "" }))}
        </label>

        <div className="market-form-row">
          <label className="field">
            <span>{t("field_category")}</span>
            <select data-field="category" value={draft.category} onChange={(e) => set({ category: e.target.value })} aria-invalid={invalid("category")} aria-describedby={`${id}-category`}>
              <option value="">{t("form_choose")}</option>
              {me.categories.map((c) => <option key={c} value={c}>{t(`category_${c}` as MarketKey)}</option>)}
            </select>
            {said("category")}
          </label>
          <label className="field">
            <span>{t("field_condition")}</span>
            <select data-field="condition" value={draft.condition} onChange={(e) => set({ condition: e.target.value })} aria-invalid={invalid("condition")} aria-describedby={`${id}-condition`}>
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

        <fieldset className="stack-tight market-delivery-field" aria-describedby={`${id}-delivery`} aria-invalid={invalid("delivery")} data-field="delivery">
          <legend>{t("field_delivery")}</legend>
          <div className="market-delivery-options">
            {ways.map((o) => (
              <label key={o} className="check-row" data-delivery={o}>
                <input
                  type="checkbox"
                  checked={delivery.includes(o)}
                  onChange={(e) => {
                    set({ delivery: toggleDelivery(delivery, o, e.target.checked) });
                    if (problem && FIELD_OF[problem.code] === "delivery") setProblem(null);
                  }}
                />
                <Icon name={DELIVERY_ICON[o]} size={20} />
                <span className="check-row-text">
                  <strong>{deliveryLabel(o, t)}</strong>
                  <span className="muted small">{t(`delivery_${o}_hint` as "delivery_delivery_hint")}</span>
                </span>
              </label>
            ))}
          </div>
          {said("delivery", t("form_delivery_hint"))}
          {taken.length > 0 && <p className="notice" role="status" data-testid="form-delivery-terms">{t("form_delivery_terms", { ways: deliveryWords(taken, t) })}</p>}
        </fieldset>

        <label className="field">
          <span>{t("field_description")}</span>
          <textarea data-field="description" rows={5} value={draft.description} onChange={(e) => set({ description: e.target.value })} aria-invalid={invalid("description")} aria-describedby={`${id}-description`} />
          {said("description", textLength(draft.description) > me.limits.description - 200 ? t(textLength(draft.description) > me.limits.description ? "over" : "left", { n: Math.abs(me.limits.description - textLength(draft.description)) }) : null)}
        </label>

        {problem && !FIELD_OF[problem.code] && <p className="notice notice-error" role="alert">{problem.text}</p>}
        {!editing && !draftIsEmpty(draft) && <p className="muted small" role="status">{t("form_draft")}</p>}
        <div className="actions">
          {editing ? (
            <>
              <button type="submit" className="button button-primary" disabled={busy}>{busy ? t("form_saving") : t("act_save")}</button>
              <button type="button" className="button button-quiet" disabled={busy} onClick={() => void (backIfCameFrom(router, `/market/${editing.id}`) || navigate({ to: "/market/$id", params: { id: String(editing.id) }, replace: true }))}>{t("cancel")}</button>
            </>
          ) : (
            <>
              <button type="submit" className="button button-primary" disabled={busy}>{busy ? t("form_submitting") : t("act_list")}</button>
              {!draftIsEmpty(draft) && (
                <button type="button" className="button button-quiet" disabled={busy} onClick={clear}>
                  {t("form_clear")}
                </button>
              )}
            </>
          )}
        </div>
      </form>
    </section>
  );
}
