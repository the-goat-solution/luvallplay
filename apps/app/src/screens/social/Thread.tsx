// A post's comments as threads (build sheet item C6): each top-level comment with its replies one step in, a "Reply"
// button, "Edit" in place for your own, an "edited" mark, and "This comment was removed." where a comment's parent is
// gone. Lazy: Comments.tsx fetches this only when a post's comments are opened.
import { lazy, Suspense, useId, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { toTokens, type Picked } from "@luvallplay/core/social";
import { OverflowMenu } from "../../components/OverflowMenu.tsx";
import { codeOf, useSocialActions, useSocialMe } from "./data.ts";
import { ago, errorKey, tagErrorKey, textLength, type Comment, type Post } from "./logic.ts";
import { LazyTagBox } from "./LazyTagBox.tsx";
import { Tagged } from "./Tagged.tsx";
import { repliedTo, threadsOf } from "./thread.ts";
import { useSafetyT, useSocialT, useTagsT, useThreadsT } from "./words.ts";
import { canModerate, tagRef } from "./safety.ts";
import type { SocialDialogs } from "./Dialogs.tsx";
import "../../styles/social-threads.css";

const EditBox = lazy(() => import("./EditBox.tsx"));

type Props = { post: Post; comments: readonly Comment[]; dialogs: SocialDialogs; now: number };
type Open = { replying: number | null; setReplying: (id: number | null) => void; editing: number | null; setEditing: (id: number | null) => void };

export default function Thread({ post, comments, dialogs, now }: Props) {
  const th = useThreadsT();
  const [replying, setReplying] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const open: Open = { replying, setReplying, editing, setEditing };
  return (
    <ul className="rows social-comment-list">
      {threadsOf(comments).map((thread) => (
        <li key={thread.id} className="social-thread">
          {thread.top ? <CommentRow c={thread.top} {...{ post, comments, dialogs, now }} {...open} /> : <p className="muted small social-comment-gone">{th("comment_removed")}</p>}
          {thread.replies.length > 0 && (
            <ul className="rows social-replies" aria-label={thread.top ? th("replies_group", { name: thread.top.author.displayName }) : th("replies_group_removed")}>
              {thread.replies.map((r) => (
                <li key={r.id} className="social-reply">
                  <CommentRow c={r} reply {...{ post, comments, dialogs, now }} {...open} />
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

function CommentRow({ c, reply = false, post, comments, dialogs, now, replying, setReplying, editing, setEditing }: Props & Open & { c: Comment; reply?: boolean }) {
  const { t, locale } = useSocialT();
  const tt = useTagsT();
  const th = useThreadsT();
  const s = useSafetyT();
  const actions = useSocialActions();
  const me = useSocialMe().data;
  const replyButton = useRef<HTMLButtonElement>(null);
  const answered = reply ? repliedTo(c, comments) : null;
  const canReply = post.state === "visible" && c.state === "visible";
  const isEditing = editing === c.id;
  // Focus comes back to the row's own button, or to the row itself when the button is gone (a saved edit shows the words again).
  const closeEdit = () => { setEditing(null); window.setTimeout(() => document.querySelector<HTMLElement>(`#comment-${c.id} button`)?.focus(), 0); };
  const closeReply = () => { setReplying(null); window.setTimeout(() => replyButton.current?.focus(), 0); };

  return (
    <div className={`row social-comment${reply ? " social-comment-reply" : ""}`} id={`comment-${c.id}`}>
      <span className="row-text">
        <span className="small">
          {c.author.profile === false ? (
            <span className="social-name">{c.author.displayName}</span>
          ) : (
            <Link to="/community/people/$id" params={{ id: c.author.publicId }} className="social-name">{c.author.displayName}</Link>
          )}
          <span className="muted"> · <time dateTime={c.createdAt}>{ago(c.createdAt, now, t, locale)}</time></span>
          {c.edited && <span className="muted social-edited" title={th("edited_hint")}> · {th("edited")}</span>}
        </span>
        {reply && <span className="muted small social-replying">{answered ? th("replying_to", { name: answered }) : th("replying_to_comment")}</span>}
        {isEditing ? (
          <Suspense fallback={<span className="skeleton social-comments-skeleton" aria-busy="true"><span className="visually-hidden">{t("loading")}</span></span>}>
            <EditBox target={{ kind: "comment", id: c.id, postId: post.id }} body={c.body} tags={c.tags} onDone={closeEdit} onCancel={closeEdit} />
          </Suspense>
        ) : (
          <span className="social-comment-body"><Tagged body={c.body} tags={c.tags} /></span>
        )}
        {c.state !== "visible" && <span className="muted small">{t(c.state === "held" ? "state_held" : "state_hidden")}</span>}
        {canReply && !isEditing && (
          <span>
            <button ref={replyButton} type="button" className="button button-quiet button-small" aria-expanded={replying === c.id} aria-label={th("reply_to", { name: c.author.displayName })} onClick={() => setReplying(replying === c.id ? null : c.id)}>
              {th("reply")}
            </button>
          </span>
        )}
        {replying === c.id && canReply && <ReplyBox post={post} c={c} onDone={closeReply} onCancel={closeReply} />}
      </span>
      {!isEditing && (
        <OverflowMenu
          label={t("more")}
          items={
            c.mine
              ? [
                  ...(c.state !== "hidden" ? [{ label: th("edit"), onSelect: () => { setReplying(null); setEditing(c.id); } }] : []),
                  { label: t("delete"), danger: true, onSelect: () => dialogs.confirmDelete({ kind: "comment", id: c.id, postId: post.id }) },
                ]
              : [
                  ...(c.tags?.some((g) => g.mine)
                    ? [
                        { label: tt("tag_remove"), onSelect: () => actions.removeTag.mutate({ postId: post.id, commentId: c.id }) },
                        { label: s("tag_report"), onSelect: () => dialogs.report({ type: "tag", id: tagRef({ postId: post.id, commentId: c.id }), title: s("tag_report_title"), author: c.author }) },
                      ]
                    : []),
                  { label: t("report"), onSelect: () => dialogs.report({ type: "comment", id: c.id, title: t("report_comment"), author: c.author }) },
                  { label: t("block", { name: c.author.displayName }), danger: true, onSelect: () => dialogs.block(c.author) },
                  ...(c.state === "visible" && canModerate(me, post.club.slug) ? [{ label: s("mod_remove"), danger: true, onSelect: () => dialogs.modRemove({ kind: "comment" as const, id: c.id, postId: post.id }) }] : []),
                ]
          }
        />
      )}
    </div>
  );
}

/** The box under a comment: "Replying to NAME", the words, send. A reply to a reply hangs under the top-level comment (the server does that). */
function ReplyBox({ post, c, onDone, onCancel }: { post: Post; c: Comment; onDone: () => void; onCancel: () => void }) {
  const { t } = useSocialT();
  const tt = useTagsT();
  const th = useThreadsT();
  const actions = useSocialActions();
  const max = useSocialMe().data?.limits.comment ?? 300;
  const [draft, setDraft] = useState("");
  const [picks, setPicks] = useState<Picked[]>([]);
  const hintId = useId();
  const left = max - textLength(toTokens(draft, picks).body);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body || left < 0 || actions.comment.isPending) return;
    actions.comment.mutate({ postId: post.id, body: toTokens(body, picks).body, parentId: c.id }, { onSuccess: onDone });
  };
  const code = actions.comment.isError ? codeOf(actions.comment.error) : undefined;
  const tagKey = tagErrorKey(code);

  return (
    <form className="social-edit" onSubmit={submit} onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) { e.stopPropagation(); onCancel(); } }}>
      <p className="muted small social-replying">{th("replying_to", { name: c.author.displayName })}</p>
      <label className="field">
        <span className="visually-hidden">{th("reply_label")}</span>
        {/* The words box takes focus once, as it comes on the screen. */}
        <LazyTagBox value={draft} onChange={setDraft} picks={picks} onPicks={setPicks} scope={{ postId: post.id }} inputRef={(el) => { if (el && !el.dataset.focused) { el.dataset.focused = "1"; el.focus(); } }} placeholder={th("reply_label")} rows={2} required aria-invalid={left < 0 || undefined} aria-describedby={hintId} />
        <span className={`field-hint small ${left < 0 ? "social-over" : "muted"}`} id={hintId} aria-live="polite">
          {left < 0 ? t("compose_over", { n: -left }) : left <= 30 ? t("compose_left", { n: left }) : ""}
        </span>
      </label>
      {actions.comment.isError && <p className="notice notice-error" role="alert">{tagKey ? tt(tagKey) : t(errorKey(code))}</p>}
      <div className="social-edit-actions">
        <button type="submit" className="button button-small" disabled={actions.comment.isPending || !draft.trim() || left < 0}>{th(actions.comment.isPending ? "reply_sending" : "reply_send")}</button>
        <button type="button" className="button button-quiet button-small" onClick={onCancel}>{th("reply_cancel")}</button>
      </div>
    </form>
  );
}
