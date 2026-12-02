// Community (/community, once the club feed): posts from the person's Social
// clubs, the people they follow, and posts shared with everyone from every
// club, newest first. "All" or "My club" above the list (kept on this device,
// and Home's card follows it). Empty, it says what is true (nothing shared
// yet; confirmed Arena games show up here) and offers the one thing that
// helps: writing the first post. Pull down (or Refresh) for new posts; older
// ones load as the end comes into view. Reached from Home's card.
import { useEffect, useRef, useState, type TouchEvent } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { Composer } from "./Composer.tsx";
import { useFeed, useFeedScope, useNow } from "./data.ts";
import { useSocialDialogs } from "./Dialogs.tsx";
import { Bones, PageSkeleton } from "../../components/Skeleton.tsx";
import { SocialGate } from "./Gate.tsx";
import type { FeedPages, FeedScope, SocialMe } from "./logic.ts";
import { PostCard } from "./PostCard.tsx";
import { useSocialT } from "./words.ts";

const PULL_PX = 72;

export default function FeedScreen() {
  return (
    <SocialGate need="joined" skeleton={<PageSkeleton />}>
      {(me) => <Feed me={me} />}
    </SocialGate>
  );
}

/** Older posts load when the end of the list comes into view (the button does the same by hand). */
export function useLoadMore(more: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = end.current;
    if (!el || !more.hasNextPage || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !more.isFetchingNextPage) void more.fetchNextPage();
    }, { rootMargin: "400px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [more.hasNextPage, more.isFetchingNextPage]); // eslint-disable-line react-hooks/exhaustive-deps
  return end;
}

export function PostList({ data, me, more, dialogs, empty }: { data: FeedPages; me: SocialMe; more: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown }; dialogs: ReturnType<typeof useSocialDialogs>["dialogs"]; empty: React.ReactNode }) {
  const { t } = useSocialT();
  const now = useNow();
  const end = useLoadMore(more);
  const posts = data.pages.flatMap((p) => p.posts);
  const mine = new Set(me.clubs.map((c) => c.slug));
  if (posts.length === 0) return <>{empty}</>;
  return (
    <>
      <div className="stack social-posts">
        {posts.map((p) => (
          <PostCard key={p.id} post={p} dialogs={dialogs} now={now} showClub={me.clubs.length > 1 || !mine.has(p.club.slug)} />
        ))}
      </div>
      <div ref={end} className="social-more">
        {more.hasNextPage ? (
          <button type="button" className="button" disabled={more.isFetchingNextPage} onClick={() => void more.fetchNextPage()}>
            {more.isFetchingNextPage ? t("older_loading") : t("older")}
          </button>
        ) : (
          <p className="muted small">{t("end")}</p>
        )}
      </div>
    </>
  );
}

/** All, or My club (My clubs with several): which posts the feed and Home's card show, kept on this device. */
export function ScopeFilter({ me }: { me: SocialMe }) {
  const { t } = useSocialT();
  const [scope, setFeedScope] = useFeedScope();
  const options: [FeedScope, string][] = [["all", t("scope_all")], ["club", t(me.clubs.length > 1 ? "scope_clubs" : "scope_club")]];
  return (
    <div className="segmented social-scope" role="group" aria-label={t("scope_label")}>
      {options.map(([value, label]) => (
        <button key={value} type="button" aria-pressed={scope === value} onClick={() => setFeedScope(value)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Feed({ me }: { me: SocialMe }) {
  const { t } = useSocialT();
  const [scope] = useFeedScope();
  const feed = useFeed({ scope });
  const { dialogs, element } = useSocialDialogs();
  const [pull, setPull] = useState(0);
  const start = useRef<number | null>(null);
  const write = useRef<HTMLTextAreaElement>(null);
  // /community#write (Home's "Write the first post"): straight to the box.
  const hash = useLocation({ select: (l) => l.hash });
  useEffect(() => {
    if (hash === "write") write.current?.focus();
  }, [hash]);

  // Pull to refresh: from the top of the page, a drag down past PULL_PX. The page is scrolled by
  // the shell (its content, or on iPhone Duo's outer display the shell itself), not the window.
  const onTouchStart = (e: TouchEvent) => {
    let scrolled = window.scrollY;
    for (let el = e.currentTarget.parentElement; el; el = el.parentElement) scrolled += el.scrollTop;
    start.current = scrolled <= 0 ? e.touches[0].clientY : null;
  };
  const onTouchMove = (e: TouchEvent) => {
    if (start.current !== null) setPull(Math.max(0, e.touches[0].clientY - start.current));
  };
  const onTouchEnd = () => {
    if (pull >= PULL_PX) void feed.refetch();
    start.current = null;
    setPull(0);
  };

  const refreshing = feed.isRefetching && !feed.isFetchingNextPage;
  return (
    <section className="screen stack social" data-screen="nav_community" data-state={feed.data ? "ready" : feed.isError ? "error" : "loading"} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
      <div className="card-head social-head">
        <h1 tabIndex={-1}>{t("title")}</h1>
        <div className="actions">
          {me.profile && (
            <Link to="/community/people/$id" params={{ id: me.profile.publicId }} className="button button-small">
              {t("my_profile")}
            </Link>
          )}
          <button type="button" className="button button-quiet button-small" disabled={feed.isFetching} onClick={() => void feed.refetch()}>
            {t("refresh")}
          </button>
        </div>
      </div>
      <p className="muted small social-pull" role="status">{refreshing ? t("refreshing") : pull >= PULL_PX ? t("pull_hint") : ""}</p>
      {element}
      <Composer me={me} inputRef={write} />
      <ScopeFilter me={me} />
      {!feed.data ? (
        feed.isError ? (
          <LoadError onRetry={() => void feed.refetch()} />
        ) : (
          <Bones spec="C201 C201" />
        )
      ) : (
        <PostList
          data={feed.data}
          me={me}
          more={feed}
          dialogs={dialogs}
          empty={
            <div className="card stack empty-state">
              <span className="empty-icon"><Icon name="rackets" size={28} /></span>
              <h2>{t("feed_empty")}</h2>
              <p className="muted">{t(scope === "club" ? "feed_empty_club_hint" : "feed_empty_hint")}</p>
              <div>
                <button type="button" className="button button-primary" onClick={() => write.current?.focus()}>{t("feed_empty_button")}</button>
              </div>
            </div>
          }
        />
      )}
      <p className="small">
        <Link to="/community/rules">{t("rules_link")}</Link>
      </p>
    </section>
  );
}
