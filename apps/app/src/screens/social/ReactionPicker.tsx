// The list of reaction types (build sheet C8a), opened from the arrow beside the reaction button or by holding it
// (ReactButton.tsx). One row of toggle buttons, each an icon with its word under it; the one the person gave is pressed,
// and choosing it again takes it back. Arrow keys move along the row, Escape (or a tap outside) closes it and puts focus
// back on the arrow. Its own chunk: the feed carries none of it until someone opens it.
import { useEffect, useRef, type KeyboardEvent } from "react";
import { REACTIONS, type Reaction } from "@luvallplay/core/social";
import { Icon } from "../../components/Icon.tsx";
import { REACTION_ICON, REACTION_WORD } from "./reactions.ts";
import { useSocialT } from "./words.ts";

export default function ReactionPicker({ id, mine, onPick, onClose }: { id: string; mine: Reaction | null; onPick: (r: Reaction) => void; onClose: (refocus: boolean) => void }) {
  const { t } = useSocialT();
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const buttons = [...(box.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    (buttons[REACTIONS.indexOf(mine ?? "kudos")] ?? buttons[0])?.focus({ preventScroll: true });
    // A tap anywhere but the button and its arrow (their own clicks decide) closes the list.
    const outside = (e: PointerEvent) => {
      if (!box.current?.parentElement?.contains(e.target as Node)) close.current(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
    // Focus goes in once, when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKey = (e: KeyboardEvent) => {
    const buttons = [...(box.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close.current(true);
    } else if (step !== 0) {
      e.preventDefault();
      const dir = rtl && (e.key === "ArrowRight" || e.key === "ArrowLeft") ? -step : step;
      buttons[(at + dir + buttons.length) % buttons.length]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      buttons[e.key === "Home" ? 0 : buttons.length - 1]?.focus();
    } else if (e.key === "Tab") {
      close.current(false);
    }
  };

  return (
    <div ref={box} id={id} className="reaction-picker" role="group" aria-label={t("reaction_picker")} onKeyDown={onKey}>
      {REACTIONS.map((r) => (
        <button key={r} type="button" className="reaction-option" data-reaction={r} aria-pressed={mine === r} onClick={() => onPick(r)}>
          <span className="reaction-option-icon" aria-hidden="true">
            <Icon name={REACTION_ICON[r]} size={22} />
          </span>
          <span className="reaction-option-word">{t(REACTION_WORD[r])}</span>
        </button>
      ))}
    </div>
  );
}
