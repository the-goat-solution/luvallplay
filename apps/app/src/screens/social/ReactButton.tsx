// The reaction button under a post (build sheet C8a). A tap gives kudos, or takes back whatever the person gave, as the
// one kudos button always did. The other types: the arrow beside it opens the list (ReactionPicker.tsx, its own chunk,
// fetched on the first open), and so does pressing and holding the button, as people expect from other apps. The arrow
// is the way for everyone who can't or doesn't hold: a keyboard, a switch, a screen reader.
import { lazy, Suspense, useId, useRef, useState } from "react";
import { Icon } from "../../components/Icon.tsx";
import type { useSocialActions } from "./data.ts";
import { myReaction, reactionAfter, reactionsCount, type Post } from "./logic.ts";
import { REACTION_ICON, REACTION_WORD } from "./reactions.ts";
import { useSocialT } from "./words.ts";
import type { Reaction } from "@luvallplay/core/social";

const ReactionPicker = lazy(() => import("./ReactionPicker.tsx"));

/** How long a press must be held to open the list instead of giving kudos. */
const HOLD_MS = 450;

/** `kudos`: the card's own reaction action (data.ts useSocialActions), so the card says when one is refused. */
export function ReactButton({ post, kudos }: { post: Post; kudos: ReturnType<typeof useSocialActions>["kudos"] }) {
  const { t } = useSocialT();
  const [picking, setPicking] = useState(false);
  const listId = useId();
  const more = useRef<HTMLButtonElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  // A press being held, and whether it was held long enough to open the list (then its click gives nothing).
  const hold = useRef<{ timer: number | null; opened: boolean }>({ timer: null, opened: false });
  const mine = myReaction(post);
  const shown: Reaction = mine ?? "kudos";
  const count = reactionsCount(post, t);
  const busy = kudos.isPending;

  const act = (chosen: Reaction | null) => kudos.mutate({ post, to: reactionAfter(mine, chosen) });
  const stopHold = () => {
    if (hold.current.timer !== null) window.clearTimeout(hold.current.timer);
    hold.current.timer = null;
  };

  return (
    <div className="social-react">
      <button
        ref={main}
        type="button"
        className="social-action social-kudos social-react-main"
        data-reaction={shown}
        aria-pressed={mine !== null}
        aria-label={`${mine ? t("reaction_mine", { name: t(REACTION_WORD[mine]) }) : t("kudos_give")} (${count})`}
        // Not `disabled` while the last tap is on its way: that would drop the keyboard's focus. A tap meanwhile does nothing.
        aria-disabled={busy || undefined}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          stopHold();
          hold.current.opened = false;
          hold.current.timer = window.setTimeout(() => {
            hold.current.timer = null;
            hold.current.opened = true;
            setPicking(true);
          }, HOLD_MS);
        }}
        onPointerUp={stopHold}
        onPointerLeave={stopHold}
        onPointerCancel={stopHold}
        // A held finger would otherwise open the phone's own menu (or select the count) instead of the list.
        onContextMenu={(e) => {
          if (hold.current.timer !== null || hold.current.opened) e.preventDefault();
        }}
        onClick={() => {
          if (hold.current.opened) {
            hold.current.opened = false;
            return;
          }
          setPicking(false);
          if (!busy) act(null);
        }}
      >
        <Icon name={REACTION_ICON[shown]} size={20} />
        <span aria-hidden="true">{post.kudos}</span>
      </button>
      <button
        ref={more}
        type="button"
        className="social-action social-react-more"
        aria-label={t("reaction_more")}
        title={t("reaction_more")}
        aria-haspopup="true"
        aria-expanded={picking}
        aria-controls={picking ? listId : undefined}
        onClick={() => setPicking((p) => !p)}
      >
        <Icon name="chevronDown" size={18} />
      </button>
      {picking && (
        <Suspense fallback={null}>
          <ReactionPicker
            id={listId}
            mine={mine}
            onPick={(r) => {
              setPicking(false);
              if (!busy) act(r);
              main.current?.focus({ preventScroll: true });
            }}
            onClose={(refocus) => {
              setPicking(false);
              if (refocus) more.current?.focus({ preventScroll: true });
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
