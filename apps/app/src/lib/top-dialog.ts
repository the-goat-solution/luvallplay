// Back with a sheet or dialog open closes it first, as Escape does (Android's back button: lib/native/shell.ts; the Duo's
// system Back: Shell.tsx).

/** Closes the sheet or dialog on top, as Escape does. False when none is open. */
export function closeTopDialog(doc: Pick<Document, "querySelectorAll"> = document): boolean {
  const open = [...doc.querySelectorAll("dialog[open]")];
  const top = open[open.length - 1];
  if (!top) return false;
  // The same event Escape sends: the dialog's own handler decides (some can't be dismissed).
  top.dispatchEvent(new Event("cancel", { cancelable: true }));
  return true;
}

// A tap outside the open dialog closes it, and a tap on the app's navigation closes it AND goes there. A modal <dialog>
// makes the rest of the page inert, so a tap on the tab bar lands on the dialog's own backdrop, never on the link:
// we find the link by where the tap fell, close the dialog, then press the link ourselves (components/Dialog.tsx).

/** What counts as the app's navigation: the tab bar / side nav, and the links in the header (Back, search, messages, profile). */
export const NAV_LINKS = ".shell-nav a[href], .shell-head a[href]";

type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

/** True when the point lies outside the box (a click on the dialog's own padding is inside it). */
export function pointOutside(x: number, y: number, box: Box): boolean {
  return x < box.left || x > box.right || y < box.top || y > box.bottom;
}

/** The navigation link under the point, found by geometry because the inert page can't be hit. Null when none. */
export function navLinkAt(x: number, y: number, doc: Pick<Document, "querySelectorAll"> = document): HTMLElement | null {
  for (const el of doc.querySelectorAll<HTMLElement>(NAV_LINKS)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && !pointOutside(x, y, r)) return el;
  }
  return null;
}

/** Whether this dialog is the one on top (the last open): only that one answers a tap outside. */
export function isTopDialog(dialog: Element, doc: Pick<Document, "querySelectorAll"> = document): boolean {
  const open = [...doc.querySelectorAll("dialog[open]")];
  return open[open.length - 1] === dialog;
}
