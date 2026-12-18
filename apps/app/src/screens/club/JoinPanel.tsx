// What a club's invite shows someone signed in who isn't in the club yet (build sheet item 1.2): join (a public club,
// or any club through its invite link), ask to join with an optional note (a request club), their open request with
// Withdraw, or that the club is invite only. The server decides which (clubs.joinState) and checks every action
// again; this only shows what comes back. Loaded with the invite (screens/Invite.tsx), never on the first screen.
import { useId, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useJoinActions, useJoinT, type JoinState } from "./join-data.ts";
import { joinErrorKey, noteLength } from "./join-logic.ts";

const NOTE_MAX = 300;

export default function JoinPanel({ slug, clubName, invite, state, onJoined, apiBase }: { slug: string; clubName: string; invite: string | undefined; state: JoinState; onJoined: () => void; apiBase?: string }) {
  const t = useJoinT();
  const id = useId();
  const { join, withdraw } = useJoinActions(slug, invite, apiBase);
  const [note, setNote] = useState("");
  const failure = [join, withdraw].find((m) => m.isError)?.error;
  const busy = join.isPending || withdraw.isPending;
  const club = { club: clubName };

  const doJoin = () =>
    join.mutate(invite ? { invite } : {}, {
      onSuccess: (s) => {
        if (s.action === "member") onJoined();
      },
    });
  const ask = (e: FormEvent) => {
    e.preventDefault();
    if (noteLength(note) > NOTE_MAX) return;
    join.mutate(note.trim() ? { message: note.trim() } : {});
  };

  const error = failure ? (
    <p className="notice notice-error" role="alert">
      {t(joinErrorKey(failure))}
    </p>
  ) : null;
  const home = (
    <div className="actions">
      <Link to="/home" className="button">{t("go_home")}</Link>
    </div>
  );

  if (state.action === "join") {
    return (
      <div className="stack" data-join="join">
        <p>{t("join_lead", club)}</p>
        {error}
        <div className="actions">
          <button type="button" className="button button-primary" disabled={busy} onClick={doJoin}>
            {join.isPending ? t("joining") : t("join", club)}
          </button>
        </div>
      </div>
    );
  }

  if (state.action === "request") {
    const used = noteLength(note);
    const over = used > NOTE_MAX;
    return (
      <form className="stack" data-join="request" onSubmit={ask} noValidate>
        <p>{t("request_lead", club)}</p>
        <label className="field">
          <span>{t("note_label")}</span>
          <textarea value={note} rows={3} onChange={(e) => setNote(e.target.value)} aria-invalid={over || undefined} aria-describedby={`${id}-note-hint`} />
          <span className="field-hint muted small" id={`${id}-note-hint`} aria-live="polite">
            {used > 0 ? t("note_count", { n: String(used) }) : t("note_hint")}
          </span>
        </label>
        {over && <p className="notice notice-error" role="alert">{t("err_message_too_long")}</p>}
        {error}
        <div className="actions">
          <button type="submit" className="button button-primary" disabled={busy || over}>
            {join.isPending ? t("asking") : t("ask")}
          </button>
        </div>
      </form>
    );
  }

  if (state.action === "pending") {
    return (
      <div className="stack" data-join="pending" role="status">
        <h2 className="title">{t("pending_title")}</h2>
        <p>{t("pending_body")}</p>
        {state.request?.message && <p className="muted small">{t("pending_note", { note: state.request.message })}</p>}
        {error}
        <div className="actions">
          <button type="button" className="button" disabled={busy} onClick={() => withdraw.mutate()}>
            {withdraw.isPending ? t("withdrawing") : t("withdraw")}
          </button>
        </div>
      </div>
    );
  }

  if (state.action === "invite_only") {
    return (
      <div className="stack" data-join="invite_only">
        <h2 className="title">{t("invite_only_title")}</h2>
        <p>{t("invite_only_body", club)}</p>
        {home}
      </div>
    );
  }

  return (
    <div className="stack" data-join="blocked">
      <p>{t("blocked_body", club)}</p>
      {home}
    </div>
  );
}
