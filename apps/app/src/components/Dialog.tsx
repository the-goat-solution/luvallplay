// The app's modal: a native <dialog> that opens with its content and closes
// with Escape. Shared by every screen (the Arena, membership, the calendar,
// the shop), so it stays small and imports nothing of theirs. Its styles (and
// every sheet's place) come with it: styles/dialog.css.
import { useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { isTopDialog, navLinkAt, pointOutside } from "../lib/dialog-dismiss.ts";
import "../styles/dialog.css";

/**
 * Taps outside close a dialog (its backdrop, and on the phone the page behind it), and a tap on the app's navigation
 * closes it and goes there. `enabled` false (a payment in progress, a moment that can't be dismissed) turns both off;
 * Escape and Back still ask the dialog's own onClose. Shared with the bespoke dialogs (GetTheApp).
 */
export function useDismissOutside(ref: RefObject<HTMLDialogElement | null>, onClose: () => void, enabled = true) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const d = ref.current;
    if (!d || !enabled) return;
    let startedOutside = false;
    const outside = (e: MouseEvent) => e.target === d && pointOutside(e.clientX, e.clientY, d.getBoundingClientRect());
    const down = (e: PointerEvent) => { startedOutside = outside(e); };
    const click = (e: MouseEvent) => {
      const began = startedOutside;
      startedOutside = false;
      // A press that began inside (a text drag that ended on the backdrop) or a keyboard "click" (no position) is not a tap outside.
      if (!began || e.detail === 0 || !outside(e) || !isTopDialog(d)) return;
      const link = navLinkAt(e.clientX, e.clientY);
      close.current();
      if (!link) return;
      // Press the link once the dialog is gone (the page is inert until then); give up if it stayed (its onClose said no).
      const t0 = performance.now();
      const press = () => {
        if (!d.isConnected || !d.open) link.click();
        else if (performance.now() - t0 < 400) requestAnimationFrame(press);
      };
      requestAnimationFrame(press);
    };
    d.addEventListener("pointerdown", down);
    d.addEventListener("click", click);
    return () => {
      d.removeEventListener("pointerdown", down);
      d.removeEventListener("click", click);
    };
  }, [ref, enabled]);
  // A new page (a link inside the dialog, Back, a notification) closes it too: it belongs to the page it was opened on.
  const path = useRouterState({ select: (s) => s.location.pathname });
  const opened = useRef(path);
  useEffect(() => {
    if (path === opened.current) return;
    opened.current = path;
    if (enabled) close.current();
  }, [path, enabled]);
}

/**
 * A modal <dialog> that opens with its content and closes with Escape. On
 * closing, focus goes back to what opened it: the browser would do that on
 * close(), but React has already taken the dialog out of the page by then.
 */
export function Dialog({ label, onClose, children, className, dismissOutside = true }: { label: string; onClose: () => void; children: ReactNode; className?: string; dismissOutside?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useDismissOutside(ref, onClose, dismissOutside);
  useEffect(() => {
    const d = ref.current;
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    if (d && !d.open) d.showModal();
    return () => {
      d?.close();
      if (opener?.isConnected && !d?.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog ref={ref} className={`dialog${className ? ` ${className}` : ""}`} aria-label={label} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="stack">{children}</div>
    </dialog>
  );
}
