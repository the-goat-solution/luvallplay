// A small "i" button that opens a short note on tap: the place for a caption, a rule or a reason that a screen doesn't
// need to say all the time. The text stays out of the way until someone wants it, and is there for a screen reader as a
// button that expands it. It closes on a tap outside, Escape, or the button again, and keeps clear of the screen's edge.
//
// Use it for what explains (why, how it counts, what happens next), never for what is needed to act (a price, a date,
// an error): those stay on the page.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon.tsx";

export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // How far the note sits from the button's left edge (px), so the whole note stays on the screen.
  const [shift, setShift] = useState(0);
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  const note = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", away);
    document.addEventListener("pointerdown", away);
    return () => {
      document.removeEventListener("keydown", away);
      document.removeEventListener("pointerdown", away);
    };
  }, [open]);

  // Placed under the button, then moved sideways just enough to stay inside the screen (12px from either edge, and
  // clear of the safe area: the Duo's status column, a rounded corner), wherever the button is in its row.
  useLayoutEffect(() => {
    if (!open || !root.current || !note.current) return;
    const place = () => {
      if (!root.current || !note.current) return;
      const button = root.current.getBoundingClientRect();
      const width = note.current.getBoundingClientRect().width;
      // The page's content edges: its padding already keeps clear of the safe area. Without the shell, the window's.
      const main = root.current.closest(".shell-main") as HTMLElement | null;
      const box = main?.getBoundingClientRect();
      const pad = main ? getComputedStyle(main) : null;
      const edgeLeft = box && pad ? box.left + parseFloat(pad.paddingLeft) - 4 : 12;
      const edgeRight = box && pad ? box.right - parseFloat(pad.paddingRight) + 4 : document.documentElement.clientWidth - 12;
      const min = Math.max(8, edgeLeft);
      const max = Math.min(document.documentElement.clientWidth - 8, edgeRight) - width;
      const left = Math.max(min, Math.min(button.left, max));
      setShift(Math.round(left - button.left));
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);

  return (
    <span className="info-tip" ref={root}>
      <button type="button" className="info-tip-button" aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((o) => !o)}>
        <Icon name="info" size={18} />
      </button>
      {open && (
        <span className="info-tip-note" id={id} role="note" ref={note} style={{ insetInlineStart: `${shift}px` }}>
          {children}
        </span>
      )}
    </span>
  );
}
