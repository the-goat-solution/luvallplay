// A small "i" button that opens a short note on tap: the place for a caption, a rule or a reason that a screen doesn't
// need to say all the time. The text stays out of the way until someone wants it, and is there for a screen reader as a
// button that expands it. It closes on a tap outside, Escape, or the button
// again, and keeps clear of the screen's edge, a sheet's foot and the tab bar (lib/popup-place.ts: it opens upward
// when there's no room below).
//
// Use it for what explains (why, how it counts, what happens next), never for what is needed to act (a price, a date,
// an error): those stay on the page.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon.tsx";
import { placePopup } from "../lib/popup-place.ts";

export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  const note = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== "Escape") return;
        // Escape closes the note only, not the sheet it sits in.
        e.preventDefault();
        setOpen(false);
        root.current?.querySelector("button")?.focus({ preventScroll: true });
      } else if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", away);
    document.addEventListener("pointerdown", away);
    return () => {
      document.removeEventListener("keydown", away);
      document.removeEventListener("pointerdown", away);
    };
  }, [open]);

  // Under the button, or over it when there's no room below (a sheet's foot, the tab bar), moved sideways just enough
  // to stay inside the page's content edges or the dialog (lib/popup-place.ts); again when the window or a box moves.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => root.current && note.current && placePopup(root.current.firstElementChild ?? root.current, note.current, "start");
    place();
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
    };
  }, [open]);

  return (
    <span className="info-tip" ref={root}>
      <button type="button" className="info-tip-button" aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((o) => !o)}>
        <Icon name="info" size={18} />
      </button>
      {/* A popover (the top layer, where the browser has it): no card's stacking or scrolling box can cover or cut it. */}
      {open && (
        <span className="info-tip-note" id={id} role="note" ref={note} popover="manual">
          {children}
        </span>
      )}
    </span>
  );
}
