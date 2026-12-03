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
import { DISCIPLINES, DISCIPLINE_KEY, LEVELS, LEVEL_KEY, SLOT_CHOICES, blankPost, openMatchErrorKey, postBody, type PostForm } from "./logic.ts";
import "../../styles/open-matches.css";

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

/** The form to post a game, in a dialog. The date and time are the club's own clock; the server checks the rest. */
function PostDialog({ t, onClose }: { t: OpenT; onClose: () => void }) {
  const { timezone } = usePlace();
  const { create } = useOpenMatchActions(null);
  const navigate = useNavigate();
  const [f, setF] = useState<PostForm>(blankPost);
  const [local, setLocal] = useState<string | null>(null);
  const set = (patch: Partial<PostForm>) => setF((x) => ({ ...x, ...patch }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setLocal(null);
    const r = postBody(f, timezone);
    if ("error" in r) return setLocal(t(r.error));
    create.mutate(r.body, { onSuccess: (data) => void navigate({ to: "/open-matches/$id", params: { id: String(data.match.id) } }) });
  };
  const problem = local ?? (create.isError ? t(openMatchErrorKey(create.error)) : null);
  return (
    <Dialog label={t("post_title")} onClose={onClose} className="open-match-dialog">
      <h2>{t("post_title")}</h2>
      <p className="muted small">{t("post_lead")}</p>
      <form className="stack" onSubmit={submit} noValidate>
        <label className="field">
          {t("form_date")}
          <input type="date" value={f.date} required onChange={(e) => set({ date: e.target.value })} />
        </label>
        <label className="field">
          {t("form_start")}
          <input type="time" value={f.start} required onChange={(e) => set({ start: e.target.value })} />
        </label>
        <label className="field">
          {t("form_slots")}
          <select value={f.slots} onChange={(e) => set({ slots: e.target.value })} aria-describedby="open-match-slots-hint">
            {SLOT_CHOICES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <span id="open-match-slots-hint" className="field-hint muted small">{t("form_slots_hint")}</span>
        </label>
        <label className="field">
          {t("form_place")}
          <input type="text" value={f.place} maxLength={80} onChange={(e) => set({ place: e.target.value })} aria-describedby="open-match-place-hint" />
          <span id="open-match-place-hint" className="field-hint muted small">{t("form_place_hint")}</span>
        </label>
        <label className="field">
          {t("form_level")}
          <select value={f.level} onChange={(e) => set({ level: e.target.value })}>
            <option value="">{t("form_any")}</option>
            {LEVELS.map((l) => <option key={l} value={l}>{t(LEVEL_KEY[l])}</option>)}
          </select>
        </label>
        <label className="field">
          {t("form_discipline")}
          <select value={f.discipline} onChange={(e) => set({ discipline: e.target.value })}>
            <option value="">{t("form_any")}</option>
            {DISCIPLINES.map((d) => <option key={d} value={d}>{t(DISCIPLINE_KEY[d])}</option>)}
          </select>
        </label>
        <label className="field">
          {t("form_note")}
          <textarea value={f.note} maxLength={200} rows={2} onChange={(e) => set({ note: e.target.value })} aria-describedby="open-match-note-hint" />
          <span id="open-match-note-hint" className="field-hint muted small">{t("form_note_hint")}</span>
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
