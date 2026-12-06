// The line under a post that says who reacted ("You, Anna and 3 others"), as Facebook does, after the icons of the
// types given most (at most three; kudos alone while every reaction is kudos). A tap opens the list of everyone who
// did, with each person's type (KudosSheet.tsx, fetched on the first tap). Left out until someone other than the
// reader has reacted: the reader's own first reaction then never pushes the button they just tapped down the card.
import { lazy, Suspense, useState } from "react";
import { Icon } from "../../components/Icon.tsx";
import { kudosLine, postReactions, reactionLineShown, type Post } from "./logic.ts";
import { REACTION_ICON } from "./reactions.ts";
import { useSocialT } from "./words.ts";

const KudosSheet = lazy(() => import("./KudosSheet.tsx"));

export function KudosLine({ post }: { post: Pick<Post, "id" | "kudos" | "kudosByMe" | "kudosBy" | "reactions"> }) {
  const { t } = useSocialT();
  const [open, setOpen] = useState(false);
  const line = kudosLine(post, t);
  if (!line || !reactionLineShown(post)) return null;
  return (
    <>
      <button type="button" className="social-kudos-line" aria-haspopup="dialog" aria-label={t("reactions_list_open", { line })} onClick={() => setOpen(true)}>
        <span className="social-reaction-stack" aria-hidden="true">
          {postReactions(post).map((r) => (
            <span key={r} className="social-kudos-heart" data-reaction={r}>
              <Icon name={REACTION_ICON[r]} size={14} />
            </span>
          ))}
        </span>
        <span aria-hidden="true">{line}</span>
      </button>
      {open && (
        <Suspense fallback={null}>
          <KudosSheet postId={post.id} counts={post.reactions} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
