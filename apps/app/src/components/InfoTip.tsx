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
  const [align, setAlign] = useState<"start" | "end">("start");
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

  // Opens toward the side with room: the note is as wide as the screen allows, so it is placed from the button's near edge.
  useLayoutEffect(() => {
    if (!open || !root.current || !note.current) return;
    const button = root.current.getBoundingClientRect();
    const width = note.current.getBoundingClientRect().width;
    setAlign(button.left + width > window.innerWidth - 12 ? "end" : "start");
  }, [open]);

  return (
    <span className="info-tip" ref={root}>
      <button type="button" className="info-tip-button" aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((o) => !o)}>
        <Icon name="info" size={18} />
      </button>
      {open && (
        <span className="info-tip-note" id={id} role="note" data-align={align} ref={note}>
          {children}
        </span>
      )}
    </span>
  );
}
