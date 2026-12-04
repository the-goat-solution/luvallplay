// Changing your own words in place: a comment, a reply or a post (build sheet item C6). The words come back in the same
// box as when they were written, with the "@" picker, and go through the same checks on the server as new ones.
// Lazy: it is fetched the first time someone taps "Edit" (see Thread.tsx and PostCard.tsx), never on the first screen.
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { toTokens, type Picked } from "@luvallplay/core/social";
import { codeOf, useSocialActions, useSocialMe } from "./data.ts";
import { errorKey, tagErrorKey, textLength, type Tag } from "./logic.ts";
import { LazyTagBox } from "./LazyTagBox.tsx";
import { fromTokens } from "./thread.ts";
import { useSafetyT, useSocialT, useTagsT, useThreadsT } from "./words.ts";
import "../../styles/social-threads.css";

export type EditTarget = { kind: "comment" | "post"; id: number; postId: number };

export default function EditBox({ target, body, tags, allowEmpty = false, onDone, onCancel }: { target: EditTarget; body: string; tags?: readonly Tag[]; allowEmpty?: boolean; onDone: () => void; onCancel: () => void }) {
  const { t } = useSocialT();
  const tt = useTagsT();
  const th = useThreadsT();
  const s = useSafetyT();
  const actions = useSocialActions();
  const me = useSocialMe().data;
  const max = (target.kind === "post" ? me?.limits.post : me?.limits.comment) ?? 300;
  const someone = tt("someone");
  const start = useMemo(() => fromTokens(body, tags, someone), [body, tags, someone]);
  const [draft, setDraft] = useState(start.text);
  const [picks, setPicks] = useState<Picked[]>(start.picks);
  const box = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();
  const mutation = target.kind === "post" ? actions.editPost : actions.editComment;
  const left = max - textLength(toTokens(draft, picks).body);
  const empty = !draft.trim();

  // Focus goes to the words, at the end, as the box opens.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if ((empty && !allowEmpty) || left < 0 || mutation.isPending) return;
    const words = toTokens(draft.trim(), picks).body;
    const done = { onSuccess: onDone };
    if (target.kind === "post") actions.editPost.mutate({ id: target.id, body: words }, done);
    else actions.editComment.mutate({ id: target.id, postId: target.postId, body: words }, done);
  };

  const error = mutation.isError ? codeOf(mutation.error) : undefined;
  const tagKey = tagErrorKey(error);
  const errorText = !mutation.isError ? null : error === "not_found" ? th("edit_gone") : error === "under_review" ? s("err_under_review") : tagKey ? tt(tagKey) : t(errorKey(error));

  return (
    <form className="social-edit" onSubmit={submit} onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) { e.stopPropagation(); onCancel(); } }}>
      <label className="field">
        <span className="visually-hidden">{th(target.kind === "post" ? "edit_post_label" : "edit_comment_label")}</span>
        <LazyTagBox value={draft} onChange={setDraft} picks={picks} onPicks={setPicks} scope={{ postId: target.postId }} inputRef={box} rows={3} required={!allowEmpty} aria-invalid={left < 0 || undefined} aria-describedby={hintId} />
        <span className={`field-hint small ${left < 0 ? "social-over" : "muted"}`} id={hintId} aria-live="polite">
          {left < 0 ? t("compose_over", { n: -left }) : left <= 30 ? t("compose_left", { n: left }) : ""}
        </span>
      </label>
      {errorText && <p className="notice notice-error" role="alert">{errorText}</p>}
      <div className="social-edit-actions">
        <button type="submit" className="button button-small" disabled={mutation.isPending || (empty && !allowEmpty) || left < 0}>{th(mutation.isPending ? "edit_saving" : "edit_save")}</button>
        <button type="button" className="button button-quiet button-small" onClick={onCancel}>{th("edit_cancel")}</button>
      </div>
    </form>
  );
}
