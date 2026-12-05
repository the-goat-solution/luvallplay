// The line under a post that says who gave kudos ("You, Anna and 3 others"), as Facebook does; a tap opens the list of
// everyone who did (KudosSheet.tsx, fetched on the first tap). Left out when nobody has.
import { lazy, Suspense, useState } from "react";
import { Icon } from "../../components/Icon.tsx";
import { kudosLine, type Post } from "./logic.ts";
import { useSocialT } from "./words.ts";

const KudosSheet = lazy(() => import("./KudosSheet.tsx"));

export function KudosLine({ post }: { post: Pick<Post, "id" | "kudos" | "kudosByMe" | "kudosBy"> }) {
  const { t } = useSocialT();
  const [open, setOpen] = useState(false);
  const line = kudosLine(post, t);
  if (!line) return null;
  return (
    <>
      <button type="button" className="social-kudos-line" aria-haspopup="dialog" aria-label={t("kudos_list_open", { line })} onClick={() => setOpen(true)}>
        <span className="social-kudos-heart" aria-hidden="true"><Icon name="heart" size={14} /></span>
        <span aria-hidden="true">{line}</span>
      </button>
      {open && (
        <Suspense fallback={null}>
          <KudosSheet postId={post.id} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
