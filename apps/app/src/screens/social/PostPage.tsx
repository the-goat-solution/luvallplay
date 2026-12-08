// One post on its own page (/community/posts/<id>), with its comments open:
// where Home's card, "See your post" after posting, and a post's time link
// lead. A post the person can't see (held or hidden when it isn't theirs,
// another club's, a blocked or suspended author, deleted) reads exactly like
// an id nobody has, as everywhere in Social (Review Focus 6).
import { useState } from "react";
import { Link, useNavigate, useParams, useRouter } from "@tanstack/react-router";
import { LoadError } from "../../components/LoadError.tsx";
import { useNow, useOnePost } from "./data.ts";
import { BlockedNotice, useSocialDialogs } from "./Dialogs.tsx";
import { PageSkeleton } from "../../components/Skeleton.tsx";
import { Missing, SocialGate } from "./Gate.tsx";
import type { SocialMe } from "./logic.ts";
import { PostCard } from "./PostCard.tsx";
import { useSocialT } from "./words.ts";
import { navV2 } from "../../lib/nav-v2-load.ts";

export default function PostPageScreen() {
  const { id = "" } = useParams({ strict: false }) as { id?: string };
  return (
    <SocialGate need="joined" skeleton={<PageSkeleton />}>
      {(me) => <OnePost key={id} id={id} me={me} />}
    </SocialGate>
  );
}

function OnePost({ id, me }: { id: string; me: SocialMe }) {
  const { t } = useSocialT();
  const navigate = useNavigate();
  const router = useRouter();
  const now = useNow();
  const postId = /^[1-9][0-9]{0,15}$/.test(id) ? Number(id) : null;
  const valid = postId !== null && Number.isSafeInteger(postId);
  const post = useOnePost(postId ?? 0, valid);
  const [blocked, setBlocked] = useState<string | null>(null);
  const { dialogs, element } = useSocialDialogs({
    onBlocked: (who) => setBlocked(who.displayName),
    // Their own post, deleted from its page: back to the page it was opened from, else to the feed.
    onDeleted: (ask) => {
      if (ask.kind !== "post") return;
      if (navV2 && router.history.canGoBack()) router.history.back();
      else void navigate({ to: "/community", replace: true });
    },
  });

  if (blocked) return <BlockedNotice name={blocked} />;
  if (!valid || (post.error as { status?: number } | null)?.status === 404 || post.data === null) return <Missing text={t("post_missing")} />;
  if (!post.data) {
    return post.isError ? (
      <section className="screen stack" data-screen="nav_community" data-state="error">
        <LoadError onRetry={() => void post.refetch()} />
      </section>
    ) : (
      <PageSkeleton />
    );
  }
  const mine = new Set(me.clubs.map((c) => c.slug));
  return (
    <section className="screen stack social" data-screen="nav_community" data-state="ready">
      <h1 className="visually-hidden" tabIndex={-1}>{t("post_title")}</h1>
      {element}
      <PostCard post={post.data} dialogs={dialogs} now={now} showClub={me.clubs.length > 1 || !mine.has(post.data.club.slug)} openComments />
    </section>
  );
}
