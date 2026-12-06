// One post in Community or on a profile: who, where and when (a globe when it is shared with everyone); a match's
// score as the headline, a rank-up, or the person's words; reactions (kudos and four more) and
// comments; and the "···" menu (Report and Block, or Delete for your own).
// A photo opens full screen (PostPhoto.tsx). A link in the words shows its preview card (LinkCard.tsx, C8c), which
// its author can remove from the "···" menu.
import { lazy, Suspense, useId, useState, type CSSProperties } from "react";
import { carouselRatio, shownPhotos } from "./post-photos.ts";
import { Link } from "@tanstack/react-router";
import { OverflowMenu, type MenuItem } from "../../components/OverflowMenu.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Comments } from "./Comments.tsx";
import { KudosLine } from "./KudosLine.tsx";
import { ReactButton } from "./ReactButton.tsx";
import { Tagged } from "./Tagged.tsx";
import { PostPhoto } from "./PostPhoto.tsx";
import { LinkCard } from "./LinkCard.tsx";
import { useSocialActions, useSocialMe } from "./data.ts";
import { canModerate, tagRef } from "./safety.ts";
import { ago, isForEveryone, matchLine, safePhotoUrl, scoreText, type Post } from "./logic.ts";
import { Avatar, PostHeader, usePostClub } from "./PostHeader.tsx";
import { useClubLook } from "../../components/club-look.ts";
import { navV2Enabled } from "../../lib/nav-flag.ts";
import { useSafetyT, useSocialT, useTagsT, useThreadsT } from "./words.ts";
import type { SocialDialogs } from "./Dialogs.tsx";

// Editing your own words in place: its own chunk, fetched on the first "Edit".
const EditBox = lazy(() => import("./EditBox.tsx"));
// Several photos: their carousel is its own chunk, fetched with the first post that has them.
const PhotoCarousel = lazy(() => import("./PhotoCarousel.tsx"));

/** `showClub` is today's head (the new navigation's says it by itself: PostHeader.tsx); `inClub`: on that club's own page. */
export function PostCard({ post, dialogs, showClub, now, openComments = false, inClub = false }: { post: Post; dialogs: SocialDialogs; showClub: boolean; now: number; openComments?: boolean; inClub?: boolean }) {
  const { t, locale, rank } = useSocialT();
  const tt = useTagsT();
  const th = useThreadsT();
  const s = useSafetyT();
  const actions = useSocialActions();
  const me = useSocialMe().data;
  const [open, setOpen] = useState(openComments);
  const [editing, setEditing] = useState(false);
  // Text and photo posts, while they are visible or held, may have their words changed by their author.
  const canEdit = post.mine && (post.kind === "text" || post.kind === "photo") && post.state !== "hidden";
  const photo = safePhotoUrl(post.photoUrl);
  const photos = shownPhotos(post);
  const kudosFailed = actions.kudos.isError && actions.kudos.variables?.post.id === post.id;
  const titleId = useId();
  const commentsId = useId();
  const name = post.author.displayName;
  const v2 = navV2Enabled();
  // A club's post is named by its club and its person (PostHeader.tsx).
  const asClub = v2 && !inClub && !isForEveryone(post);
  const look = useClubLook(usePostClub(post, asClub));

  const menu: MenuItem[] = post.mine
    ? [
        ...(canEdit ? [{ label: th("edit"), onSelect: () => setEditing(true) }] : []),
        ...(canEdit && post.link && post.body !== null ? [{ label: t("link_remove"), onSelect: () => actions.editPost.mutate({ id: post.id, body: post.body ?? "", linkPreview: false }) }] : []),
        { label: t("delete"), danger: true, onSelect: () => dialogs.confirmDelete({ kind: "post", id: post.id }) },
      ]
    : [
        ...(post.tags?.some((g) => g.mine)
          ? [
              { label: tt("tag_remove"), onSelect: () => actions.removeTag.mutate({ postId: post.id }) },
              { label: s("tag_report"), onSelect: () => dialogs.report({ type: "tag", id: tagRef({ postId: post.id }), title: s("tag_report_title"), author: post.author }) },
            ]
          : []),
        { label: t("report"), onSelect: () => dialogs.report({ type: "post", id: post.id, title: t("report_post"), author: post.author }) },
        { label: t("block", { name }), danger: true, onSelect: () => dialogs.block(post.author) },
        ...(post.state === "visible" && canModerate(me, post.club.slug) ? [{ label: s("mod_remove"), danger: true, onSelect: () => dialogs.modRemove({ kind: "post", id: post.id, postId: post.id }) }] : []),
      ];

  return (
    <article ref={look} className={`card stack social-post social-post-${post.kind}`} id={`post-${post.id}`} aria-labelledby={asClub ? `${titleId} ${titleId}-by` : titleId}>
      {v2 ? (
        <PostHeader post={post} now={now} titleId={titleId} inClub={inClub}>
          <OverflowMenu label={t("more")} items={menu} />
        </PostHeader>
      ) : (
        <header className="social-post-head">
          <Avatar name={name} />
          <span className="row-text">
            {post.author.profile === false ? (
              // Their profile is for their own clubs: the name, without a way to a page that isn't there for this person.
              <span className="social-name" id={titleId}>{name}</span>
            ) : (
              <Link to="/community/people/$id" params={{ id: post.author.publicId }} className="social-name" id={titleId}>
                {name}
              </Link>
            )}
            <span className="muted small social-meta">
              {showClub && <>{post.club.name} · </>}
              <Link to="/community/posts/$id" params={{ id: String(post.id) }} className="social-time">
                <time dateTime={post.createdAt}>{ago(post.createdAt, now, t, locale)}</time>
              </Link>
              {isForEveryone(post) && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="social-everyone" title={t("post_everyone")}>
                    <Icon name="globe" size={14} label={t("post_everyone")} />
                  </span>
                </>
              )}
            </span>
          </span>
          <OverflowMenu label={t("more")} items={menu} />
        </header>
      )}

      {post.kind === "match" && (
        <div className="social-match">
          <p className="social-score">{post.match?.score ? scoreText(post.match.score) : t("match_no_score")}</p>
          <p className="social-match-line">{matchLine(post, t)}</p>
        </div>
      )}
      {post.kind === "rank_up" && (
        <p className="social-rank icon-line">
          <Icon name="rankUp" size={22} />
          <span>{t("rank_up", { who: name, rank: rank(post.rankIndex ?? 0) })}</span>
        </p>
      )}
      {photos.length > 1 ? (
        // Until its chunk is here: the same window, so nothing moves when it arrives.
        <Suspense fallback={<div className="social-carousel-window social-carousel-wait" style={{ "--photo-ratio": carouselRatio(photos[0]?.width, photos[0]?.height) } as CSSProperties} aria-busy="true"><span className="visually-hidden">{t("loading")}</span></div>}>
          <PhotoCarousel photos={photos} author={name} />
        </Suspense>
      ) : (
        photo && <PostPhoto key={photo} src={photo} width={post.photoWidth} height={post.photoHeight} author={name} />
      )}
      {post.mine && !!post.photosWaiting && (
        <p className="muted small social-photos-waiting">{post.photosWaiting === 1 ? t("photos_waiting_one") : t("photos_waiting_n", { n: post.photosWaiting })}</p>
      )}
      {editing ? (
        <Suspense fallback={<div className="skeleton social-comments-skeleton" aria-busy="true"><span className="visually-hidden">{t("loading")}</span></div>}>
          <EditBox target={{ kind: "post", id: post.id, postId: post.id }} body={post.body ?? ""} tags={post.tags} allowEmpty={post.kind === "photo"} onDone={() => setEditing(false)} onCancel={() => setEditing(false)} />
        </Suspense>
      ) : (
        post.body && <p className="social-body"><Tagged body={post.body} tags={post.tags} /></p>
      )}
      {post.link && post.state === "visible" && !editing && <LinkCard link={post.link} />}
      {post.edited && !editing && <p className="muted small social-edited" title={th("edited_hint")}>{th("edited")}</p>}
      {post.state === "held" && <p className="notice">{t("state_held")}</p>}
      {post.state === "hidden" && <p className="notice notice-error">{t("state_hidden")}</p>}

      {post.state === "visible" && <KudosLine post={post} />}
      <div className="social-post-actions">
        {post.state === "visible" && <ReactButton post={post} kudos={actions.kudos} />}
        <button type="button" className="social-action" aria-expanded={open} aria-controls={commentsId} onClick={() => setOpen((o) => !o)}>
          <Icon name="comment" size={20} />
          <span>{post.comments === 0 ? t("comments_none_btn") : t(post.comments === 1 ? "comments_one" : "comments_n", { n: post.comments })}</span>
        </button>
      </div>
      {actions.removeTag.isSuccess && actions.removeTag.variables?.postId === post.id && actions.removeTag.variables.commentId === undefined && <p className="muted small" role="status">{tt("tag_removed")}</p>}
      {actions.removeTag.isError && actions.removeTag.variables?.postId === post.id && actions.removeTag.variables.commentId === undefined && <p className="notice notice-error small" role="alert">{tt("tag_remove_failed")}</p>}
      {kudosFailed && <p className="notice notice-error small" role="alert">{t(actions.kudos.variables?.to && actions.kudos.variables.to !== "kudos" ? "reaction_failed" : "kudos_failed")}</p>}
      {actions.editPost.isError && actions.editPost.variables?.id === post.id && actions.editPost.variables.linkPreview === false && <p className="notice notice-error small" role="alert">{t("link_remove_failed")}</p>}
      <div id={commentsId} hidden={!open}>
        {open && <Comments post={post} dialogs={dialogs} now={now} />}
      </div>
    </article>
  );
}
