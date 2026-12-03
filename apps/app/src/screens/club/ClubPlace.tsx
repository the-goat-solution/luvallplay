// The club page's "Where" (About.tsx): where the club plays, as an address, a small map with its pin, and "Open in
// maps". Members only read it, and see nothing at all while the club has none. The club's owners and admins set it:
// they type the address, pick the right match (looked up through our server: apps/web/lib/geocode.ts), check the pin
// on the map, then save; they can change or remove it later. `canEdit` is the server's answer, and the server checks
// every write again (apps/web/lib/app-club-place.ts).
import { lazy, Suspense, useId, useState, type FormEvent } from "react";
import { Dialog } from "../../components/Dialog.tsx";
import { Icon } from "../../components/Icon.tsx";
import { MAP_ON } from "../../lib/map-flag.ts";
import { useSettled } from "./settled.ts";
import { placeQuery, useClubPlace, usePlaceSearch, useSetPlace, type ClubPlace as Place } from "./place-data.ts";
import { useClubPageT } from "./words.ts";

const PlaceMap = lazy(() => import("./ClubMap.tsx").then((m) => ({ default: m.PlaceMap })));
const MapChoice = lazy(() => import("../me/DaySheets.tsx").then((m) => ({ default: m.MapChoice })));

function MapWindow({ place, label }: { place: Place; label: string }) {
  if (!MAP_ON) return null;
  return (
    <Suspense fallback={<div className="place-map" aria-hidden="true" />}>
      <PlaceMap latitude={place.latitude} longitude={place.longitude} label={label} />
    </Suspense>
  );
}

/** Owners and admins: type, pick a match, check the pin, save. */
function PlaceEditor({ slug, apiBase, clubName, onDone }: { slug: string; apiBase?: string; clubName: string; onDone: (said: string) => void }) {
  const w = useClubPageT();
  const id = useId();
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Place | null>(null);
  const settled = useSettled(q, 450);
  const search = usePlaceSearch(slug, picked ? "" : settled, apiBase);
  const save = useSetPlace(slug, apiBase);
  const typing = q.trim() !== settled.trim();
  const results = search.data?.results ?? [];
  const asked = settled.trim().length >= 3;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!picked) return;
    save.mutate(picked, { onSuccess: () => onDone(w("club_place_saved")) });
  };

  if (picked) {
    return (
      <form className="stack" onSubmit={submit}>
        <p className="heading">{w("club_place_confirm")}</p>
        <MapWindow place={picked} label={w("club_place_map", { club: clubName })} />
        <label className="field">
          {w("club_place_search")}
          <input type="text" value={picked.address} maxLength={200} required onChange={(e) => setPicked({ ...picked, address: e.target.value })} />
        </label>
        {save.isError && <p className="notice notice-error" role="alert">{w("club_place_error")}</p>}
        <div className="actions">
          <button type="submit" className="button button-primary" disabled={save.isPending || !picked.address.trim()}>
            {save.isPending ? w("club_place_saving") : w("club_place_save")}
          </button>
          <button type="button" className="button button-quiet" onClick={() => setPicked(null)}>{w("club_place_back")}</button>
        </div>
      </form>
    );
  }

  return (
    <div className="stack">
      <label className="field">
        {w("club_place_search")}
        <input
          type="search"
          value={q}
          maxLength={120}
          autoComplete="street-address"
          enterKeyHint="search"
          onChange={(e) => setQ(e.target.value)}
          aria-describedby={`${id}-hint`}
          aria-controls={`${id}-results`}
        />
        <span className="field-hint muted small" id={`${id}-hint`}>{w("club_place_search_hint")}</span>
      </label>
      <div id={`${id}-results`} aria-live="polite" aria-busy={search.isFetching || typing}>
        {asked && !typing && (search.isFetching ? (
          <p className="muted small">{w("club_place_searching")}</p>
        ) : search.isError ? (
          <p className="notice notice-error" role="alert">{w("club_place_unavailable")}</p>
        ) : search.data && results.length === 0 ? (
          <p className="muted small">{w("club_place_none")}</p>
        ) : results.length > 0 ? (
          <ul className="pick-list place-results" aria-label={w("club_place_results")}>
            {results.map((r) => (
              <li key={`${r.latitude},${r.longitude},${r.address}`}>
                <button type="button" className="button pick-row" onClick={() => setPicked(r)}>
                  <Icon name="pin" size={18} />
                  <span className="place-result-text">{r.address}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null)}
      </div>
    </div>
  );
}

export default function ClubPlace({ slug, clubName, apiBase }: { slug: string; clubName: string; apiBase?: string }) {
  const w = useClubPageT();
  const id = useId();
  const query = useClubPlace(slug, apiBase);
  const remove = useSetPlace(slug, apiBase);
  const [editing, setEditing] = useState(false);
  const [maps, setMaps] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const data = query.data;
  // Not read yet, or not answered: nothing (the page has more to show). A member with no place set: nothing either.
  // Without the map (a region that may not use it) there is no lookup either: nothing to set.
  if (!data || (!data.place && (!data.canEdit || !MAP_ON))) return null;
  const { place, canEdit } = data;
  const done = (text: string) => {
    setEditing(false);
    setSaid(text);
  };
  const drop = () => {
    setConfirmRemove(false);
    setSaid(null);
    remove.mutate(null, { onSuccess: () => setSaid(w("club_place_removed")) });
  };

  return (
    <section className="card stack club-place" aria-labelledby={`${id}-title`} data-section="where">
      <div className="club-place-head">
        <h2 id={`${id}-title`}>{w("club_where")}</h2>
        {canEdit && !editing && place && (
          <div className="actions">
            <button type="button" className="button button-small" onClick={() => { setSaid(null); setEditing(true); }}>{w("club_place_change")}</button>
            <button type="button" className="button button-small button-quiet" disabled={remove.isPending} onClick={() => setConfirmRemove(true)}>{w("club_place_remove")}</button>
          </div>
        )}
      </div>

      {editing ? (
        <>
          <PlaceEditor slug={slug} apiBase={apiBase} clubName={clubName} onDone={done} />
          <div><button type="button" className="button button-quiet" onClick={() => setEditing(false)}>{w("club_place_cancel")}</button></div>
        </>
      ) : place ? (
        <>
          <p className="club-place-address">
            <Icon name="pin" size={18} />
            <span>{place.address}</span>
          </p>
          <MapWindow place={place} label={w("club_place_map", { club: clubName })} />
          <div className="actions">
            <button type="button" className="button" onClick={() => setMaps(true)}>
              {w("club_place_open")}
              <Icon name="external" size={16} />
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted small">{w("club_place_lead")}</p>
          <div className="actions">
            <button type="button" className="button button-primary" onClick={() => { setSaid(null); setEditing(true); }}>{w("club_place_set")}</button>
          </div>
        </>
      )}

      {said && <p className="notice" role="status">{said}</p>}
      {remove.isError && <p className="notice notice-error" role="alert">{w("club_place_error")}</p>}

      {maps && place && (
        <Suspense fallback={null}>
          <MapChoice place={placeQuery(place)} onClose={() => setMaps(false)} />
        </Suspense>
      )}
      {confirmRemove && (
        <Dialog label={w("club_place_remove")} onClose={() => setConfirmRemove(false)}>
          <p>{w("club_place_remove_confirm")}</p>
          <div className="actions">
            <button type="button" className="button button-danger" onClick={drop}>{w("club_place_remove_yes")}</button>
            <button type="button" className="button" onClick={() => setConfirmRemove(false)}>{w("club_place_remove_no")}</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
