// Community (/community, once the club feed): posts from the person's Social
// clubs, the people they follow, and posts shared with everyone from every
// club, newest first. "All" or "My club" above the list (kept on this device,
// and Home's card follows it). Empty, it says what is true (nothing shared
// yet; confirmed Arena games show up here) and offers the one thing that
// helps: writing the first post. Pull down (or Refresh) for new posts; older
// ones load as the end comes into view. Reached from Home's card.
// With the new navigation (lib/nav-flag.ts) it is a tab: Refresh is an icon
// beside the title, and writing starts from "Share something" (ShareBlock.tsx).
import { useEffect, useRef, useState } from "react";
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
import { ShareBlock } from "./ShareBlock.tsx";
import { navV2Enabled } from "../../lib/nav-flag.ts";
import { useSocialT } from "./words.ts";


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

export function PostList({ data, me, more, dialogs, empty, inClub = false }: { data: FeedPages; me: SocialMe; more: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown }; dialogs: ReturnType<typeof useSocialDialogs>["dialogs"]; empty: React.ReactNode; inClub?: boolean }) {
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
          <PostCard key={p.id} post={p} dialogs={dialogs} now={now} showClub={me.clubs.length > 1 || !mine.has(p.club.slug)} inClub={inClub} />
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
  const v2 = navV2Enabled();
  const write = useRef<HTMLTextAreaElement>(null);
  const [writing, setWriting] = useState(false);
  // /community#write (Home's "Write the first post"): straight to the box.
  const hash = useLocation({ select: (l) => l.hash });
  useEffect(() => {
    if (hash !== "write") return;
    if (v2) setWriting(true);
    else write.current?.focus();
  }, [hash, v2]);
  // (Under the new navigation the box may be put away: opened first, then ShareBlock focuses it.)
  const startWriting = () => {
    if (v2) setWriting(true);
    write.current?.focus();
  };

  // Pull to refresh is the shell's (components/PullToRefresh.tsx), as on every screen: it asks for the feed again.
  // (This screen once had a pull of its own as well, so one pull refreshed twice.)
  const refreshing = feed.isRefetching && !feed.isFetchingNextPage;
  return (
    <section className="screen stack social" data-screen="nav_community" data-state={feed.data ? "ready" : feed.isError ? "error" : "loading"}>
      {v2 ? (
        <div className="social-title">
          <h1 tabIndex={-1}>{t("title")}</h1>
          <button type="button" className="icon-button social-refresh" aria-label={t("refresh")} title={t("refresh")} aria-busy={refreshing || undefined} disabled={feed.isFetching} onClick={() => void feed.refetch()}>
            <Icon name="refresh" size={22} />
          </button>
        </div>
      ) : (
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
      )}
      <p className="muted small social-pull" role="status">{refreshing ? t("refreshing") : ""}</p>
      {element}
      {v2 ? <ShareBlock me={me} inputRef={write} open={writing} onOpen={setWriting} /> : <Composer me={me} inputRef={write} />}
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
                <button type="button" className="button button-primary" onClick={startWriting}>{t("feed_empty_button")}</button>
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
