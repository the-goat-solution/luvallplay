// A post's comments, oldest first, and the box to add one. Each comment has
// the same "···" menu as a post. On a post shared with everyone the box says
// that its comments are seen by everyone too; a commenter whose profile isn't
// open to the reader is named without a link.
import { useId, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { toTokens, type Picked } from "@luvallplay/core/social";
import { LoadError } from "../../components/LoadError.tsx";
import { OverflowMenu } from "../../components/OverflowMenu.tsx";
import { codeOf, useComments, useSocialActions, useSocialMe } from "./data.ts";
import { ago, errorKey, isForEveryone, tagErrorKey, textLength, type Post } from "./logic.ts";
import { LazyTagBox } from "./LazyTagBox.tsx";
import { Tagged } from "./Tagged.tsx";
import { useSocialT, useTagsT } from "./words.ts";
import type { SocialDialogs } from "./Dialogs.tsx";

export function Comments({ post, dialogs, now }: { post: Post; dialogs: SocialDialogs; now: number }) {
  const { t, locale } = useSocialT();
  const tt = useTagsT();
  const comments = useComments(post.id, true);
  const actions = useSocialActions();
  const max = useSocialMe().data?.limits.comment ?? 300;
  const [draft, setDraft] = useState("");
  const [picks, setPicks] = useState<Picked[]>([]);
  const hintId = useId();
  const everyoneId = useId();
  // Counted as the server counts (code points after spaces are tidied), not by the box's UTF-16 maxLength.
  const left = max - textLength(toTokens(draft, picks).body);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body || left < 0) return;
    actions.comment.mutate({ postId: post.id, body: toTokens(body, picks).body }, { onSuccess: () => { setDraft(""); setPicks([]); } });
  };

  return (
    <section className="stack social-comments" aria-label={t("comments_title")}>
      {!comments.data ? (
        comments.isError ? <LoadError compact onRetry={() => void comments.refetch()} /> : <div className="skeleton social-comments-skeleton" aria-busy="true"><span className="visually-hidden">{t("loading")}</span></div>
      ) : comments.data.length === 0 ? (
        <p className="muted small">{t("comments_none")}</p>
      ) : (
        <ul className="rows social-comment-list">
          {comments.data.map((c) => (
            <li key={c.id} className="row social-comment">
              <span className="row-text">
                <span className="small">
                  {c.author.profile === false ? (
                    <span className="social-name">{c.author.displayName}</span>
                  ) : (
                    <Link to="/community/people/$id" params={{ id: c.author.publicId }} className="social-name">{c.author.displayName}</Link>
                  )}
                  <span className="muted"> · <time dateTime={c.createdAt}>{ago(c.createdAt, now, t, locale)}</time></span>
                </span>
                <span className="social-comment-body"><Tagged body={c.body} tags={c.tags} /></span>
                {c.state !== "visible" && <span className="muted small">{t(c.state === "held" ? "state_held" : "state_hidden")}</span>}
              </span>
              <OverflowMenu
                label={t("more")}
                items={
                  c.mine
                    ? [{ label: t("delete"), danger: true, onSelect: () => dialogs.confirmDelete({ kind: "comment", id: c.id, postId: post.id }) }]
                    : [
                        ...(c.tags?.some((g) => g.mine) ? [{ label: tt("tag_remove"), onSelect: () => actions.removeTag.mutate({ postId: post.id, commentId: c.id }) }] : []),
                        { label: t("report"), onSelect: () => dialogs.report({ type: "comment", id: c.id, title: t("report_comment"), author: c.author }) },
                        { label: t("block", { name: c.author.displayName }), danger: true, onSelect: () => dialogs.block(c.author) },
                      ]
                }
              />
            </li>
          ))}
        </ul>
      )}
      {actions.removeTag.isSuccess && actions.removeTag.variables?.commentId !== undefined && <p className="muted small" role="status">{tt("tag_removed")}</p>}
      {actions.removeTag.isError && actions.removeTag.variables?.commentId !== undefined && <p className="notice notice-error small" role="alert">{tt("tag_remove_failed")}</p>}
      {post.state === "visible" && (
        <form className="social-comment-form" onSubmit={submit}>
          <label className="field">
            <span className="visually-hidden">{t("comment_label")}</span>
            <LazyTagBox value={draft} onChange={setDraft} picks={picks} onPicks={setPicks} scope={{ postId: post.id }} placeholder={t("comment_label")} rows={2} required aria-invalid={left < 0 || undefined} aria-describedby={isForEveryone(post) ? `${hintId} ${everyoneId}` : hintId} />
            <span className={`field-hint small ${left < 0 ? "social-over" : "muted"}`} id={hintId} aria-live="polite">
              {left < 0 ? t("compose_over", { n: -left }) : left <= 30 ? t("compose_left", { n: left }) : ""}
            </span>
            {isForEveryone(post) && <span className="field-hint small muted" id={everyoneId}>{t("comments_everyone_hint")}</span>}
          </label>
          {actions.comment.isError && <p className="notice notice-error" role="alert">{(() => { const code = codeOf(actions.comment.error); const key = tagErrorKey(code); return key ? tt(key) : t(errorKey(code)); })()}</p>}
          <div>
            <button type="submit" className="button button-small" disabled={actions.comment.isPending || !draft.trim() || left < 0}>
              {actions.comment.isPending ? t("comment_sending") : t("comment_send")}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
