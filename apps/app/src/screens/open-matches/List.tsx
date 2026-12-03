// Open matches (module `polls`, build sheet item 1.6): the club's games that
// need players, soonest first, each a row to its own page, and "Post a match"
// for any member. Reached from the card on the club's Play page (and the polls
// page); without the module, Home. Names, free slots and who may join are the
// server's; this only shows what comes back.
import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { Bones } from "../../components/Skeleton.tsx";
import { Dialog } from "../../components/Dialog.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { useSkeleton } from "../../lib/skeleton-timing.ts";
import { usePlace } from "../me/parts.tsx";
import { usePollsApi } from "../polls/data.ts";
import { useOpenMatchActions, useOpenMatches, useOpenT, type OpenT } from "./data.ts";
import { MatchRow } from "./parts.tsx";
import { DEFAULT_SLOTS, DISCIPLINES, DISCIPLINE_KEY, LEVELS, LEVEL_KEY, SLOT_CHOICES, blankPost, openMatchErrorKey, postBody, type PostForm } from "./logic.ts";
import "../../styles/open-matches.css";
import "../../styles/field-pair.css";

const SLOT_MIN = SLOT_CHOICES[0];
const SLOT_MAX = SLOT_CHOICES[SLOT_CHOICES.length - 1];

export default function OpenMatchesScreen() {
  const { on, known } = usePollsApi();
  const t = useOpenT();
  const list = useOpenMatches();
  const phase = useSkeleton(!list.data && !list.isError);
  const [posting, setPosting] = useState(false);
  if (known && !on) return <Navigate to="/home" replace />;
  const data = list.data;
  return (
    <div className="screen stack" data-screen="open-matches" data-state={data ? "ready" : list.isError ? "error" : "loading"}>
      <h1 className="page-title">{t("title")}</h1>
      <p className="muted small">{t("sub")}</p>
      <div className="actions">
        <button type="button" className="button button-primary" onClick={() => setPosting(true)}>{t("post")}</button>
      </div>
      {list.isError && !data ? (
        <LoadError onRetry={() => void list.refetch()} />
      ) : !data || phase === 1 ? (
        <Bones page="polls" />
      ) : data.matches.length === 0 ? (
        <div className="card stack empty-state">
          <h2>{t("empty_title")}</h2>
          <p className="muted">{t("empty_body")}</p>
        </div>
      ) : (
        <section className="card stack" aria-label={t("title")}>
          <ul className="rows">
            {data.matches.map((m) => <MatchRow key={m.id} m={m} t={t} />)}
          </ul>
        </section>
      )}
      {posting && <PostDialog t={t} onClose={() => setPosting(false)} />}
    </div>
  );
}

/**
 * The form to post a game, in a dialog (a sheet from the bottom on a phone). The date and time are the club's own
 * clock; the server checks the rest. Short fields sit in pairs and the players are a stepper, so a phone shows the
 * whole form without scrolling inside it (a very small screen still scrolls the sheet).
 */
function PostDialog({ t, onClose }: { t: OpenT; onClose: () => void }) {
  const { timezone } = usePlace();
  const { create } = useOpenMatchActions(null);
  const navigate = useNavigate();
  const [f, setF] = useState<PostForm>(blankPost);
  const [local, setLocal] = useState<string | null>(null);
  const set = (patch: Partial<PostForm>) => setF((x) => ({ ...x, ...patch }));
  const slots = Number(f.slots) || DEFAULT_SLOTS;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setLocal(null);
    const r = postBody(f, timezone);
    if ("error" in r) return setLocal(t(r.error));
    create.mutate(r.body, { onSuccess: (data) => void navigate({ to: "/open-matches/$id", params: { id: String(data.match.id) } }) });
  };
  const problem = local ?? (create.isError ? t(openMatchErrorKey(create.error)) : null);
  return (
    <Dialog label={t("post_title")} onClose={onClose} className="open-match-dialog sheet">
      <h2>{t("post_title")}</h2>
      <p className="muted small open-match-lead">{t("post_lead")}</p>
      <form className="stack open-match-form" onSubmit={submit} noValidate>
        <div className="field-pair">
          <label className="field">
            {t("form_date")}
            <input type="date" value={f.date} required onChange={(e) => set({ date: e.target.value })} />
          </label>
          <label className="field">
            {t("form_start")}
            <input type="time" value={f.start} required onChange={(e) => set({ start: e.target.value })} />
          </label>
        </div>
        <div className="open-match-players" role="group" aria-labelledby="open-match-slots-label" aria-describedby="open-match-slots-hint">
          <span className="open-match-players-text">
            <span className="field-label" id="open-match-slots-label">{t("form_slots")}</span>
            <span id="open-match-slots-hint" className="muted small">{t("form_slots_hint")}</span>
          </span>
          <span className="open-match-stepper">
            <button type="button" className="button" aria-label={`${t("form_slots")}: −1`} disabled={slots <= SLOT_MIN} onClick={() => set({ slots: String(slots - 1) })}>−</button>
            <output aria-live="polite" aria-labelledby="open-match-slots-label">{slots}</output>
            <button type="button" className="button" aria-label={`${t("form_slots")}: +1`} disabled={slots >= SLOT_MAX} onClick={() => set({ slots: String(slots + 1) })}>+</button>
          </span>
        </div>
        <div className="field-pair">
          <label className="field">
            {t("form_discipline")}
            <select value={f.discipline} onChange={(e) => set({ discipline: e.target.value })}>
              <option value="">{t("form_any")}</option>
              {DISCIPLINES.map((d) => <option key={d} value={d}>{t(DISCIPLINE_KEY[d])}</option>)}
            </select>
          </label>
          <label className="field">
            {t("form_level")}
            <select value={f.level} onChange={(e) => set({ level: e.target.value })}>
              <option value="">{t("form_any")}</option>
              {LEVELS.map((l) => <option key={l} value={l}>{t(LEVEL_KEY[l])}</option>)}
            </select>
          </label>
        </div>
        <label className="field">
          {t("form_place")}
          <input type="text" value={f.place} maxLength={80} placeholder={t("form_place_hint")} onChange={(e) => set({ place: e.target.value })} />
        </label>
        <label className="field">
          {t("form_note")}
          <textarea value={f.note} maxLength={200} rows={2} onChange={(e) => set({ note: e.target.value })} aria-describedby="open-match-note-hint" />
          <span id="open-match-note-hint" className="visually-hidden">{t("form_note_hint")}</span>
        </label>
        {problem && <p className="notice notice-error" role="alert">{problem}</p>}
        <div className="actions">
          <button type="submit" className="button button-primary" disabled={create.isPending}>
            {create.isPending ? t("form_sending") : t("form_submit")}
          </button>
          <button type="button" className="button" onClick={onClose}>{t("form_cancel")}</button>
        </div>
      </form>
    </Dialog>
  );
}
